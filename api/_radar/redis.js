/**
 * api/_radar/redis.js
 * Zero-dependency Upstash Redis REST client + 60s warm-container memory cache.
 * Falls back cleanly to ephemeral in-memory store when UPSTASH_REDIS_REST_URL is not yet configured.
 */

const memStore = new Map(); // fallback ephemeral store
const warmCache = new Map(); // 60s hot read cache (cuts Upstash cmds ~4x)

export function isRedisConfigured() {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

function memGetEntry(key) {
  const entry = memStore.get(key);
  if (!entry) return null;
  if (entry.exp && Date.now() > entry.exp) {
    memStore.delete(key);
    return null;
  }
  return entry;
}

function runMemoryCmd(args) {
  const op = String(args[0] || '').toUpperCase();
  const key = String(args[1] || '');

  if (op === 'GET') {
    const e = memGetEntry(key);
    return e && e.type === 'str' ? e.val : null;
  }
  if (op === 'SET') {
    const val = String(args[2] ?? '');
    let exSec = null;
    let nx = false;
    for (let i = 3; i < args.length; i++) {
      const tok = String(args[i]).toUpperCase();
      if (tok === 'EX' && args[i + 1]) { exSec = Number(args[i + 1]); i++; }
      else if (tok === 'NX') nx = true;
    }
    if (nx && memGetEntry(key)) return null;
    memStore.set(key, { type: 'str', val, exp: exSec ? Date.now() + exSec * 1000 : null });
    return 'OK';
  }
  if (op === 'DEL') {
    let count = 0;
    for (let i = 1; i < args.length; i++) {
      if (memStore.delete(String(args[i]))) count++;
    }
    return count;
  }
  if (op === 'EXPIRE') {
    const e = memGetEntry(key);
    if (!e) return 0;
    e.exp = Date.now() + Number(args[2] || 0) * 1000;
    return 1;
  }
  if (op === 'INCR') {
    const e = memGetEntry(key);
    const next = (e ? Number(e.val) || 0 : 0) + 1;
    memStore.set(key, { type: 'str', val: String(next), exp: e?.exp || null });
    return next;
  }
  if (op === 'INCRBYFLOAT') {
    const e = memGetEntry(key);
    const next = (e ? Number(e.val) || 0 : 0) + Number(args[2] || 0);
    memStore.set(key, { type: 'str', val: String(next), exp: e?.exp || null });
    return String(next);
  }
  if (op === 'SADD') {
    let e = memGetEntry(key);
    if (!e || e.type !== 'set') { e = { type: 'set', val: new Set(), exp: null }; memStore.set(key, e); }
    let added = 0;
    for (let i = 2; i < args.length; i++) {
      const m = String(args[i]);
      if (!e.val.has(m)) { e.val.add(m); added++; }
    }
    return added;
  }
  if (op === 'SREM') {
    const e = memGetEntry(key);
    if (!e || e.type !== 'set') return 0;
    let rem = 0;
    for (let i = 2; i < args.length; i++) {
      if (e.val.delete(String(args[i]))) rem++;
    }
    return rem;
  }
  if (op === 'SMEMBERS') {
    const e = memGetEntry(key);
    return e && e.type === 'set' ? Array.from(e.val) : [];
  }
  if (op === 'SCARD') {
    const e = memGetEntry(key);
    return e && e.type === 'set' ? e.val.size : 0;
  }
  if (op === 'SISMEMBER') {
    const e = memGetEntry(key);
    return e && e.type === 'set' && e.val.has(String(args[2])) ? 1 : 0;
  }
  if (op === 'HSET') {
    let e = memGetEntry(key);
    if (!e || e.type !== 'hash') { e = { type: 'hash', val: {}, exp: null }; memStore.set(key, e); }
    let added = 0;
    for (let i = 2; i < args.length; i += 2) {
      const f = String(args[i]);
      if (!(f in e.val)) added++;
      e.val[f] = String(args[i + 1] ?? '');
    }
    return added;
  }
  if (op === 'HDEL') {
    const e = memGetEntry(key);
    if (!e || e.type !== 'hash') return 0;
    let rem = 0;
    for (let i = 2; i < args.length; i++) {
      const f = String(args[i]);
      if (f in e.val) { delete e.val[f]; rem++; }
    }
    return rem;
  }
  if (op === 'HGET') {
    const e = memGetEntry(key);
    return e && e.type === 'hash' && String(args[2]) in e.val ? e.val[String(args[2])] : null;
  }
  if (op === 'HGETALL') {
    const e = memGetEntry(key);
    if (!e || e.type !== 'hash') return [];
    const out = [];
    for (const [k, v] of Object.entries(e.val)) out.push(k, v);
    return out;
  }
  if (op === 'ZADD') {
    let e = memGetEntry(key);
    if (!e || e.type !== 'zset') { e = { type: 'zset', val: new Map(), exp: null }; memStore.set(key, e); }
    let added = 0;
    for (let i = 2; i < args.length; i += 2) {
      const score = Number(args[i]);
      const member = String(args[i + 1]);
      if (!e.val.has(member)) added++;
      e.val.set(member, score);
    }
    return added;
  }
  if (op === 'ZREMRANGEBYSCORE') {
    const e = memGetEntry(key);
    if (!e || e.type !== 'zset') return 0;
    const min = args[2] === '-inf' ? -Infinity : Number(args[2]);
    const max = args[3] === '+inf' ? Infinity : Number(args[3]);
    let rem = 0;
    for (const [m, s] of e.val.entries()) {
      if (s >= min && s <= max) { e.val.delete(m); rem++; }
    }
    return rem;
  }
  if (op === 'ZRANGE') {
    const e = memGetEntry(key);
    if (!e || e.type !== 'zset') return [];
    const sorted = Array.from(e.val.entries()).sort((a, b) => a[1] - b[1]);
    const start = Number(args[2] || 0);
    const stop = Number(args[3] ?? -1);
    const endIdx = stop < 0 ? sorted.length + stop + 1 : stop + 1;
    return sorted.slice(start, endIdx).map(([m]) => m);
  }
  if (op === 'ZRANGEBYSCORE') {
    const e = memGetEntry(key);
    if (!e || e.type !== 'zset') return [];
    const min = args[2] === '-inf' ? -Infinity : Number(args[2]);
    const max = args[3] === '+inf' ? Infinity : Number(args[3]);
    return Array.from(e.val.entries())
      .filter(([, s]) => s >= min && s <= max)
      .sort((a, b) => a[1] - b[1])
      .map(([m]) => m);
  }
  if (op === 'ZINCRBY') {
    let e = memGetEntry(key);
    if (!e || e.type !== 'zset') { e = { type: 'zset', val: new Map(), exp: null }; memStore.set(key, e); }
    const inc = Number(args[2] || 0);
    const member = String(args[3]);
    const next = (e.val.get(member) || 0) + inc;
    e.val.set(member, next);
    return String(next);
  }
  if (op === 'ZREVRANGE') {
    const e = memGetEntry(key);
    if (!e || e.type !== 'zset') return [];
    const sorted = Array.from(e.val.entries()).sort((a, b) => b[1] - a[1]);
    const start = Number(args[2] || 0);
    const stop = Number(args[3] ?? -1);
    const withScores = String(args[4] || '').toUpperCase() === 'WITHSCORES';
    const slice = sorted.slice(start, stop < 0 ? sorted.length + stop + 1 : stop + 1);
    if (!withScores) return slice.map(([m]) => m);
    const out = [];
    for (const [m, s] of slice) out.push(m, String(s));
    return out;
  }
  if (op === 'LPUSH') {
    let e = memGetEntry(key);
    if (!e || e.type !== 'list') { e = { type: 'list', val: [], exp: null }; memStore.set(key, e); }
    for (let i = 2; i < args.length; i++) e.val.unshift(String(args[i]));
    return e.val.length;
  }
  if (op === 'LTRIM') {
    const e = memGetEntry(key);
    if (!e || e.type !== 'list') return 'OK';
    const start = Number(args[2] || 0);
    const stop = Number(args[3] ?? -1);
    e.val = e.val.slice(start, stop < 0 ? e.val.length + stop + 1 : stop + 1);
    return 'OK';
  }
  if (op === 'LRANGE') {
    const e = memGetEntry(key);
    if (!e || e.type !== 'list') return [];
    const start = Number(args[2] || 0);
    const stop = Number(args[3] ?? -1);
    return e.val.slice(start, stop < 0 ? e.val.length + stop + 1 : stop + 1);
  }
  return null;
}

export async function redisCmd(...args) {
  if (!isRedisConfigured()) {
    return runMemoryCmd(args);
  }
  const url = process.env.UPSTASH_REDIS_REST_URL.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Upstash HTTP ${res.status}: ${txt.slice(0, 140)}`);
  }
  const data = await res.json();
  if (data.error) throw new Error(`Upstash error: ${data.error}`);
  return data.result;
}

export async function redisPipeline(commands) {
  if (!Array.isArray(commands) || commands.length === 0) return [];
  if (!isRedisConfigured()) {
    return commands.map((c) => runMemoryCmd(c));
  }
  const url = `${process.env.UPSTASH_REDIS_REST_URL.replace(/\/$/, '')}/pipeline`;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(7000)
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Upstash pipeline HTTP ${res.status}: ${txt.slice(0, 140)}`);
  }
  const arr = await res.json();
  return Array.isArray(arr) ? arr.map((r) => (r && !r.error ? r.result : null)) : [];
}

/**
 * Parse HGETALL flat array [k1, v1, k2, v2] (or object) into a clean JS object.
 */
export function parseHash(raw) {
  if (!raw) return {};
  if (!Array.isArray(raw) && typeof raw === 'object') return raw;
  const out = {};
  for (let i = 0; i < raw.length; i += 2) {
    out[raw[i]] = raw[i + 1];
  }
  return out;
}

export async function getHash(key) {
  const raw = await redisCmd('HGETALL', key);
  return parseHash(raw);
}

export async function getJson(key) {
  const raw = await redisCmd('GET', key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function setJson(key, obj, ttlSec) {
  const str = JSON.stringify(obj);
  if (ttlSec) return redisCmd('SET', key, str, 'EX', ttlSec);
  return redisCmd('SET', key, str);
}

/**
 * Warm-container 60s in-memory read-through cache (eliminates redundant Upstash reads).
 */
export async function cachedRead(cacheKey, ttlMs, loader) {
  const hit = warmCache.get(cacheKey);
  if (hit && Date.now() < hit.exp) return hit.val;
  const val = await loader();
  warmCache.set(cacheKey, { val, exp: Date.now() + ttlMs });
  return val;
}

export function invalidateCache(cacheKey) {
  warmCache.delete(cacheKey);
}

export function todayKeyUtc() {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

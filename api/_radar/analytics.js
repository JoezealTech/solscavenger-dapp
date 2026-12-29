/**
 * api/_radar/analytics.js
 * Lightweight $0 Upstash Redis dual-app telemetry tracker for:
 *   1. @ScavengerRadarBot (users, groups, scans, bundles, wallets, buy-bots, checkouts, paid SOL)
 *   2. SolScavenger Web + @SolScavengersbot (web events, rent bot users, wallet audits, approvals)
 * Designed for minimal Redis command overhead (1 single HTTP /pipeline per event, non-blocking).
 */

import { redisCmd, redisPipeline, todayKeyUtc } from './redis.js';

const MAX_FEED_ITEMS = 25;

/**
 * Record a Radar bot interaction in 1 batched Redis pipeline.
 */
export async function trackRadarEvent({ userId, chatId, isGroup = false, chatTitle = '', event = 'msg', meta = '' }) {
  try {
    const day = todayKeyUtc();
    const uid = String(userId || chatId || 'anon');
    const cid = String(chatId || uid);
    const ts = Date.now();

    const cmds = [
      ['SADD', 'm:radar:users', uid],
      ['SADD', `m:radar:dau:${day}`, uid],
      ['EXPIRE', `m:radar:dau:${day}`, 86400 * 14],
      ['INCR', `m:radar:ev:${event}`],
      ['INCR', `m:radar:ev:${event}:${day}`],
      ['EXPIRE', `m:radar:ev:${event}:${day}`, 86400 * 14]
    ];

    if (isGroup && cid.startsWith('-')) {
      cmds.push(['HSET', 'm:radar:groups', cid, (chatTitle || `Group ${cid}`).slice(0, 48)]);
    }

    if (event === 'scan' && meta) {
      cmds.push(['ZINCRBY', `m:radar:top_tokens:${day}`, 1, String(meta).slice(0, 64)]);
      cmds.push(['EXPIRE', `m:radar:top_tokens:${day}`, 86400 * 7]);
    }

    const feedEntry = JSON.stringify({
      app: 'radar',
      ev: event,
      uid: uid.slice(-4),
      grp: isGroup ? (chatTitle || cid).slice(0, 22) : '',
      meta: String(meta || '').slice(0, 40),
      ts
    });
    cmds.push(['LPUSH', 'm:activity:feed', feedEntry]);
    cmds.push(['LTRIM', 'm:activity:feed', 0, MAX_FEED_ITEMS - 1]);

    await redisPipeline(cmds);
  } catch {
    // Analytics must never interrupt user commands
  }
}

/**
 * Record confirmed SOL payment revenue for Radar.
 */
export async function trackRadarRevenue({ tierId, solAmount, userId, txSig }) {
  try {
    const day = todayKeyUtc();
    const sol = Number(solAmount || 0);
    const feedEntry = JSON.stringify({
      app: 'radar',
      ev: 'PAID',
      uid: String(userId || '').slice(-4),
      meta: `${tierId} +${sol.toFixed(4)} SOL`,
      tx: String(txSig || '').slice(0, 12),
      ts: Date.now()
    });
    await redisPipeline([
      ['INCR', 'm:radar:paid_count'],
      ['INCR', `m:radar:paid_count:${day}`],
      ['EXPIRE', `m:radar:paid_count:${day}`, 86400 * 30],
      ['INCRBYFLOAT', 'm:radar:rev_sol', sol.toFixed(6)],
      ['INCRBYFLOAT', `m:radar:rev_sol:${day}`, sol.toFixed(6)],
      ['EXPIRE', `m:radar:rev_sol:${day}`, 86400 * 30],
      ['LPUSH', 'm:activity:feed', feedEntry],
      ['LTRIM', 'm:activity:feed', 0, MAX_FEED_ITEMS - 1]
    ]);
  } catch {
    // ignore
  }
}

/**
 * Record an @SolScavengersbot (Rent Bot) interaction.
 */
export async function trackRentBotEvent({ userId, chatId, isGroup = false, chatTitle = '', event = 'scan', meta = '' }) {
  try {
    const day = todayKeyUtc();
    const uid = String(userId || chatId || 'anon');
    const cid = String(chatId || uid);
    const feedEntry = JSON.stringify({
      app: 'rent_bot',
      ev: event,
      uid: uid.slice(-4),
      grp: isGroup ? (chatTitle || cid).slice(0, 22) : '',
      meta: String(meta || '').slice(0, 40),
      ts: Date.now()
    });

    const cmds = [
      ['SADD', 'm:rent:users', uid],
      ['SADD', `m:rent:dau:${day}`, uid],
      ['EXPIRE', `m:rent:dau:${day}`, 86400 * 14],
      ['INCR', `m:rent:ev:${event}`],
      ['INCR', `m:rent:ev:${event}:${day}`],
      ['EXPIRE', `m:rent:ev:${event}:${day}`, 86400 * 14],
      ['LPUSH', 'm:activity:feed', feedEntry],
      ['LTRIM', 'm:activity:feed', 0, MAX_FEED_ITEMS - 1]
    ];
    if (isGroup && cid.startsWith('-')) {
      cmds.push(['HSET', 'm:rent:groups', cid, (chatTitle || `Group ${cid}`).slice(0, 48)]);
    }
    await redisPipeline(cmds);
  } catch {
    // ignore
  }
}

/**
 * Record a SolScavenger.com Web App event (page view / wallet scan / claim).
 */
export async function trackWebEvent({ event = 'visit', source = '' }) {
  try {
    const day = todayKeyUtc();
    const feedEntry = JSON.stringify({
      app: 'web',
      ev: event,
      meta: String(source || '').slice(0, 40),
      ts: Date.now()
    });
    await redisPipeline([
      ['INCR', `m:web:ev:${event}`],
      ['INCR', `m:web:ev:${event}:${day}`],
      ['EXPIRE', `m:web:ev:${event}:${day}`, 86400 * 14],
      ['LPUSH', 'm:activity:feed', feedEntry],
      ['LTRIM', 'm:activity:feed', 0, MAX_FEED_ITEMS - 1]
    ]);
  } catch {
    // ignore
  }
}

/**
 * Dynamically bound Telegram admin IDs (allows /admin <password> unlock without manual @userinfobot!)
 */
export async function isDynamicAdmin(userId) {
  if (!userId) return false;
  const hit = await redisCmd('SISMEMBER', 'admin:tg_ids', String(userId));
  return Number(hit) === 1;
}

export async function addDynamicAdmin(userId) {
  await redisCmd('SADD', 'admin:tg_ids', String(userId));
}

export async function getAllAdminChatIds(envAdminSet) {
  const dyn = (await redisCmd('SMEMBERS', 'admin:tg_ids')) || [];
  const merged = new Set([...Array.from(envAdminSet || []), ...(Array.isArray(dyn) ? dyn : [])]);
  return Array.from(merged);
}

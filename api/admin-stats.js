/**
 * api/admin-stats.js
 * Authenticated Dual-App Command Center API for https://solscavenger.com/build (#10 of 12 Vercel Hobby slots).
 *
 * Security:
 * - Password verified via constant-time crypto.timingSafeEqual against ADMIN_DASHBOARD_PASSWORD
 * - Issues 24h HMAC-SHA256 signed session tokens (stateless, zero DB secret exposure)
 * - Every GET/POST stats or admin action requires valid Authorization: Bearer <token>
 * - Zero secrets or private keys ever returned
 */

import crypto from 'crypto';
import { TREASURY_WALLET, LIMITS, RADAR_BOT_USERNAME, SOLSCAVENGER_BOT_USERNAME } from './_radar/config.js';
import { redisCmd, redisPipeline, parseHash, isRedisConfigured, todayKeyUtc } from './_radar/redis.js';
import { rpcCall, fetchSolPriceUsd } from './_radar/scanner.js';
import { getActiveSponsor, setActiveSponsor, clearAllSponsors, getLifetimeSeatsRemaining } from './_radar/payments.js';

function getSecret() {
  return String(process.env.ADMIN_DASHBOARD_PASSWORD || '').trim();
}

function getSigningKey() {
  return crypto
    .createHash('sha256')
    .update(`scavenger-build-v1:${getSecret()}:${process.env.HELIUS_WEBHOOK_SECRET || ''}`)
    .digest();
}

function signToken(expMs) {
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp: expMs })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(authHeader) {
  const raw = String(authHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (!raw || !raw.includes('.')) return false;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return false;
  const expected = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('base64url');
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return parsed?.role === 'admin' && Number(parsed?.exp) > Date.now();
  } catch {
    return false;
  }
}

function checkPassword(given) {
  const expected = getSecret();
  const cand = String(given || '').trim();
  if (!expected || !cand || expected.length !== cand.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(cand));
}

async function fetchTreasurySnapshot() {
  try {
    const [balRes, sigsRes, solPriceUsd] = await Promise.all([
      rpcCall('getBalance', [TREASURY_WALLET, { commitment: 'confirmed' }], 5000),
      rpcCall('getSignaturesForAddress', [TREASURY_WALLET, { limit: 6 }], 5000),
      fetchSolPriceUsd()
    ]);
    const sol = Number(balRes?.value || 0) / 1e9;
    const recentTxs = (Array.isArray(sigsRes) ? sigsRes : []).map((s) => ({
      sig: s.signature,
      time: s.blockTime ? s.blockTime * 1000 : null,
      err: Boolean(s.err)
    }));
    return { wallet: TREASURY_WALLET, sol, usd: sol * solPriceUsd, solPriceUsd, recentTxs };
  } catch {
    return { wallet: TREASURY_WALLET, sol: null, usd: null, solPriceUsd: 60, recentTxs: [] };
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

  // POST action=login -> issue 24h HMAC token
  if (req.method === 'POST' && body?.action === 'login') {
    if (!getSecret()) {
      return res.status(503).json({ ok: false, error: 'ADMIN_DASHBOARD_PASSWORD is not configured.' });
    }
    if (!checkPassword(body.password)) {
      return res.status(401).json({ ok: false, error: 'Invalid access key.' });
    }
    const exp = Date.now() + 24 * 3600 * 1000;
    return res.status(200).json({ ok: true, token: signToken(exp), expiresAt: exp });
  }

  // All other routes require valid Bearer session token
  if (!getSecret() || !verifyToken(req.headers.authorization)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  // Admin write actions (Set Sponsor / Clear Sponsor)
  if (req.method === 'POST') {
    if (body?.action === 'clear_sponsor') {
      await clearAllSponsors();
      return res.status(200).json({ ok: true, message: 'Sponsor slot cleared.' });
    }
    if (body?.action === 'set_sponsor') {
      const text = String(body.text || '').trim().slice(0, 72);
      const url = String(body.url || '').trim();
      const hours = Math.max(1, Math.min(720, Number(body.hours || 24)));
      if (text.length < 6 || !/^https:\/\//i.test(url)) {
        return res.status(400).json({ ok: false, error: 'Provide ad text (6-72 chars) and an https:// URL.' });
      }
      const saved = await setActiveSponsor({ text, url, durationHours: hours, bookedBy: 'web_admin', replaceExisting: true });
      return res.status(200).json({ ok: true, sponsor: saved });
    }
    return res.status(400).json({ ok: false, error: 'Unknown action' });
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const day = todayKeyUtc();

  const [pipe, treasury, activeSponsor, seats] = await Promise.all([
    redisPipeline([
      // 0..9 Radar metrics
      ['SCARD', 'm:radar:users'],
      ['SCARD', `m:radar:dau:${day}`],
      ['HGETALL', 'm:radar:groups'],
      ['GET', 'm:radar:ev:scan'],
      ['GET', `m:radar:ev:scan:${day}`],
      ['GET', 'm:radar:ev:bundle'],
      ['GET', `m:radar:ev:bundle:${day}`],
      ['GET', 'm:radar:ev:checkout'],
      ['GET', 'm:radar:paid_count'],
      ['GET', 'm:radar:rev_sol'],
      // 10..15 Rent Bot + Web metrics
      ['SCARD', 'm:rent:users'],
      ['SCARD', `m:rent:dau:${day}`],
      ['HGETALL', 'm:rent:groups'],
      ['GET', 'm:rent:ev:scan'],
      ['GET', `m:rent:ev:scan:${day}`],
      ['GET', 'm:rent:ev:approvals'],
      // 16..17 Web visits
      ['GET', 'm:web:ev:visit'],
      ['GET', `m:web:ev:visit:${day}`],
      // 18..22 Infra & Top tokens & Activity Feed
      ['SCARD', 'wh:smart'],
      ['SCARD', 'wh:buybot:free'],
      ['GET', `helius:day:${day}`],
      ['ZREVRANGE', `m:radar:top_tokens:${day}`, 0, 4, 'WITHSCORES'],
      ['LRANGE', 'm:activity:feed', 0, 24],
      // 23..26 Memo Preview & Web Claim funnel metrics
      ['GET', 'm:web:ev:memo_preview'],
      ['GET', `m:web:ev:memo_preview:${day}`],
      ['GET', 'm:web:ev:claim_success'],
      ['GET', `m:web:ev:claim_success:${day}`]
    ]),
    fetchTreasurySnapshot(),
    getActiveSponsor(),
    getLifetimeSeatsRemaining()
  ]);

  const radarGroups = parseHash(pipe[2]);
  const rentGroups = parseHash(pipe[12]);

  const topRaw = Array.isArray(pipe[21]) ? pipe[21] : [];
  const topTokens = [];
  for (let i = 0; i < topRaw.length; i += 2) {
    topTokens.push({ mint: topRaw[i], scans: Number(topRaw[i + 1] || 0) });
  }

  const feed = (Array.isArray(pipe[22]) ? pipe[22] : [])
    .map((s) => { try { return JSON.parse(s); } catch { return null; } })
    .filter(Boolean);

  return res.status(200).json({
    ok: true,
    generatedAt: Date.now(),
    dayUtc: day,
    treasury,
    radar: {
      bot: `@${RADAR_BOT_USERNAME}`,
      totalUsers: Number(pipe[0] || 0),
      activeToday: Number(pipe[1] || 0),
      groupsCount: Object.keys(radarGroups).length,
      groups: Object.entries(radarGroups).map(([id, title]) => ({ id, title })),
      scansTotal: Number(pipe[3] || 0),
      scansToday: Number(pipe[4] || 0),
      bundlesTotal: Number(pipe[5] || 0),
      bundlesToday: Number(pipe[6] || 0),
      checkoutsStarted: Number(pipe[7] || 0),
      paidOrders: Number(pipe[8] || 0),
      revenueSol: Number(pipe[9] || 0),
      topTokens,
      activeSponsor,
      lifetimeSeats: seats
    },
    solscavenger: {
      webUrl: 'https://solscavenger.com',
      rentBot: `@${SOLSCAVENGER_BOT_USERNAME}`,
      webVisitsTotal: Number(pipe[16] || 0),
      webVisitsToday: Number(pipe[17] || 0),
      memoPreviewsTotal: Number(pipe[23] || 0),
      memoPreviewsToday: Number(pipe[24] || 0),
      webClaimsTotal: Number(pipe[25] || 0),
      webClaimsToday: Number(pipe[26] || 0),
      rentBotUsers: Number(pipe[10] || 0),
      rentBotActiveToday: Number(pipe[11] || 0),
      rentBotGroups: Object.keys(rentGroups).length,
      walletAuditsTotal: Number(pipe[13] || 0),
      walletAuditsToday: Number(pipe[14] || 0),
      approvalScansTotal: Number(pipe[15] || 0)
    },
    infra: {
      redisConnected: isRedisConfigured(),
      smartWalletsTracked: Number(pipe[18] || 0),
      freeBuyBotsActive: Number(pipe[19] || 0),
      freeBuyBotsCap: LIMITS.FREE_BUYBOT_TOKENS_GLOBAL,
      heliusEventsToday: Number(pipe[20] || 0),
      heliusDailyCap: LIMITS.HELIUS_DAILY_EVENT_CAP
    },
    feed
  });
}

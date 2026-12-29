/**
 * api/helius-webhook.js
 * Unified Helius Enhanced Webhook receiver (#9 of 12 on Vercel Hobby plan).
 *
 * Routes:
 *   POST /api/helius-webhook?stream=smart   -> Smart-Money wallet tracking + 5-min Multi-Wallet Confluence
 *   POST /api/helius-webhook?stream=buybot  -> Live Group Buy-Bot alerts + per-token credit circuit breaker
 *   POST /api/helius-webhook?stream=pay     -> Instant non-custodial SOL payment settlement on TREASURY_WALLET
 *
 * Auth: Authorization: Bearer <HELIUS_WEBHOOK_SECRET>
 * Always returns HTTP 200 OK quickly so Helius never triggers 3x retries or 24h auto-disable.
 */

import { handleSmartStream, handleBuyBotStream } from './_radar/helius.js';
import { handlePayStream } from './_radar/payments.js';

export default async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      service: 'Scavenger Radar Helius Webhook Receiver',
      streams: ['smart', 'buybot', 'pay'],
      authProtected: Boolean(process.env.HELIUS_WEBHOOK_SECRET)
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const secret = process.env.HELIUS_WEBHOOK_SECRET;
  if (secret) {
    const authHeader = String(req.headers.authorization || '').trim();
    if (authHeader !== `Bearer ${secret}` && authHeader !== secret) {
      return res.status(401).json({ ok: false, error: 'Invalid webhook authorization' });
    }
  }

  const stream = String(req.query?.stream || 'smart').toLowerCase();
  const token = process.env.TELEGRAM_RADAR_TOKEN || '';
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '[]') : (req.body || []);
  const events = Array.isArray(body) ? body : [body];

  try {
    let summary = {};
    if (stream === 'pay') {
      summary = await handlePayStream(events, token);
    } else if (stream === 'buybot') {
      summary = await handleBuyBotStream(events, token);
    } else {
      summary = await handleSmartStream(events, token);
    }
    return res.status(200).json({ ok: true, stream, count: events.length, summary });
  } catch (err) {
    console.error(`[helius-webhook:${stream}] error:`, err?.message || err);
    // Return 200 to prevent Helius retry-storm / 24h free-tier auto-disable
    return res.status(200).json({ ok: false, stream, handledError: err?.message || 'error' });
  }
}

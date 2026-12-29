/**
 * api/radar.js
 * @ScavengerRadarBot — Real-Time Solana Bundle/Insider Scanner, Smart-Money Confluence & Group Buy-Bot
 * Serverless Vercel Function (#8 of 12 on Hobby plan).
 *
 * GET  /api/radar                -> Health & configuration status
 * GET  /api/radar?check=<MINT>   -> Live JSON forensic scan preview (0 Helius credits via DexScreener+RugCheck)
 * POST /api/radar                -> Telegram Bot API webhook receiver (messages & inline callbacks)
 */

import { RADAR_BOT_USERNAME, TREASURY_WALLET, BASE58_ADDR_RE } from './_radar/config.js';
import { isRedisConfigured } from './_radar/redis.js';
import { scanToken } from './_radar/scanner.js';
import { handleCallbackQuery, handleMessage } from './_radar/commands.js';

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const checkMint = String(req.query?.check || '').trim();
    if (checkMint && BASE58_ADDR_RE.test(checkMint)) {
      try {
        const result = await scanToken(checkMint);
        return res.status(200).json({ ok: true, result });
      } catch (err) {
        return res.status(500).json({ ok: false, error: err?.message || 'Scan failed' });
      }
    }

    return res.status(200).json({
      ok: true,
      service: 'Scavenger Radar Telegram Bot',
      bot: `@${RADAR_BOT_USERNAME}`,
      configured: Boolean(process.env.TELEGRAM_RADAR_TOKEN),
      redisConfigured: isRedisConfigured(),
      treasuryWallet: TREASURY_WALLET
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  // Optional webhook secret header verification
  const expectedSecret = process.env.TELEGRAM_RADAR_SECRET;
  if (expectedSecret) {
    const got = req.headers['x-telegram-bot-api-secret-token'];
    if (got !== expectedSecret) {
      return res.status(401).json({ ok: false, error: 'Unauthorized webhook secret' });
    }
  }

  const token = process.env.TELEGRAM_RADAR_TOKEN;
  if (!token) {
    return res.status(200).json({ ok: false, error: 'TELEGRAM_RADAR_TOKEN not set' });
  }

  const update = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

  try {
    if (update.callback_query) {
      await handleCallbackQuery(token, update.callback_query);
    } else if (update.message || update.edited_message) {
      await handleMessage(token, update.message || update.edited_message);
    }
  } catch (err) {
    console.error('[radar] update error:', err?.message || err);
  }

  // Always return 200 OK quickly so Telegram never retries infinitely
  return res.status(200).json({ ok: true });
}

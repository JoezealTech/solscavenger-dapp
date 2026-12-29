/**
 * api/x-capi.js
 * Server-side X Ads Conversion API (CAPI) relay for SolScavenger.
 *
 * Security:
 * - Reads X_PIXEL_TOKEN strictly from server-side Vercel env vars (never exposed to client JS).
 * - Validates Origin against solscavenger.com / preview deployments.
 * - Forwards Site Visit / Landing Page View / Funnel conversions with twclid + IP + User-Agent
 *   directly to https://ads-api.x.com/12/measurement/conversions/{pixelId}.
 */

import crypto from 'crypto';
import { trackWebEvent } from './_radar/analytics.js';

const ALLOWED_ORIGINS = [
  'https://solscavenger.com',
  'https://www.solscavenger.com'
];

const DEFAULT_PIXEL_ID = 'rhafq';
const DEFAULT_EVENT_ID = 'tw-rhafq-rog16';

function resolveAllowedOrigin(originHeader) {
  if (!originHeader) return 'https://solscavenger.com';
  const clean = String(originHeader).trim();
  if (ALLOWED_ORIGINS.includes(clean)) return clean;
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)) return clean;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return clean;
  return null;
}

function getClientIp(req) {
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  const realIp = req.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket?.remoteAddress || '';
}

export default async function handler(req, res) {
  const originHeader = req.headers?.origin;
  const allowedOrigin = resolveAllowedOrigin(originHeader);
  if (originHeader && !allowedOrigin) {
    return res.status(403).json({ ok: false, error: 'Origin not permitted.' });
  }

  res.setHeader('Access-Control-Allow-Origin', allowedOrigin || 'https://solscavenger.com');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed. Use POST.' });
  }

  const pixelToken = (process.env.X_PIXEL_TOKEN || '').trim();
  const pixelId = (process.env.X_PIXEL_ID || process.env.VITE_X_PIXEL_ID || DEFAULT_PIXEL_ID).trim();

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const rawEventId = typeof body.event_id === 'string' && body.event_id.trim()
    ? body.event_id.trim()
    : (process.env.X_EVENT_ID || DEFAULT_EVENT_ID);

  const eventSourceUrl = typeof body.event_source_url === 'string' && body.event_source_url.startsWith('http')
    ? body.event_source_url.slice(0, 512)
    : 'https://solscavenger.com/';

  const eventType = typeof body.event_type === 'string' ? body.event_type.trim() : 'site_visit';

  // Log lightweight telemetry metrics into unified Upstash Redis analytics for /build dashboard
  if (eventType === 'memo_preview') {
    await trackWebEvent({
      event: 'memo_preview',
      source: String(body.wallet || body.source || eventSourceUrl).slice(0, 44)
    });
    return res.status(200).json({ ok: true, tracked: 'memo_preview' });
  }

  if (eventType === 'claim_success') {
    await trackWebEvent({
      event: 'claim_success',
      source: `+${Number(body.solAmount || 0).toFixed(4)} SOL (${Number(body.itemCount || 0)} accs)`
    });
    if (!pixelToken) {
      return res.status(200).json({ ok: true, tracked: 'claim_success' });
    }
  } else {
    await trackWebEvent({ event: 'visit', source: eventSourceUrl.replace(/^https?:\/\/[^/]+/i, '') || '/' });
    if (!pixelToken) {
      return res.status(503).json({
        ok: false,
        error: 'X_PIXEL_TOKEN is not configured in server environment variables.'
      });
    }
  }

  const conversionId = typeof body.conversion_id === 'string' && body.conversion_id.trim()
    ? body.conversion_id.trim().slice(0, 128)
    : `sc-${crypto.randomBytes(8).toString('hex')}`;

  const twclid = typeof body.twclid === 'string' && body.twclid.trim()
    ? body.twclid.trim().slice(0, 128)
    : '';

  const ipAddress = getClientIp(req);
  const userAgent = String(req.headers?.['user-agent'] || '').slice(0, 512);

  const identifier = {};
  if (twclid) identifier.twclid = twclid;
  if (ipAddress && userAgent) {
    identifier.ip_address = ipAddress;
    identifier.user_agent = userAgent;
  }

  if (Object.keys(identifier).length === 0) {
    return res.status(400).json({ ok: false, error: 'No valid visitor identifier available.' });
  }

  const payload = {
    conversions: [
      {
        conversion_time: new Date().toISOString(),
        event_id: rawEventId,
        event_source_url: eventSourceUrl,
        conversion_id: conversionId,
        identifiers: [identifier]
      }
    ]
  };

  try {
    const endpoint = `https://ads-api.x.com/12/measurement/conversions/${encodeURIComponent(pixelId)}`;
    const xRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'X-Pixel-Token': pixelToken,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000)
    });

    const text = await xRes.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text.slice(0, 300) };
    }

    return res.status(xRes.ok ? 200 : xRes.status).json({
      ok: xRes.ok,
      xStatus: xRes.status,
      eventId: rawEventId,
      conversionId,
      response: parsed
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err?.message || 'Failed to send conversion event to X Ads API.'
    });
  }
}

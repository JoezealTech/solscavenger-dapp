/**
 * api/_radar/telegram.js
 * Production Telegram Bot API client with HTML helpers, 429 retry_after handling,
 * and per-group anti-spam rate limiting (<= 18 msg/min/group).
 */

import { redisCmd } from './redis.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function shortAddr(addr, head = 4, tail = 4) {
  if (!addr || addr.length < head + tail + 3) return addr || '';
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

export function fmtUsd(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '$0';
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  if (v >= 0.01) return `$${v.toFixed(4)}`;
  if (v >= 0.0001) return `$${v.toFixed(6)}`;
  return `$${v.toExponential(2)}`;
}

export function fmtPrice(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '$0.00';
  if (v >= 100) return `$${v.toFixed(2)}`;
  if (v >= 1) return `$${v.toFixed(4)}`;
  if (v >= 0.001) return `$${v.toFixed(6)}`;
  // Compact zero-count notation like $0.0₅421 (Rick / Phanes style)
  const s = v.toFixed(12).replace(/0+$/, '');
  const m = s.match(/^0\.(0+)(\d+)/);
  if (m && m[1].length >= 4) {
    const subDigits = '₀₁₂₃₄₅₆₇₈₉';
    const sub = String(m[1].length)
      .split('')
      .map((d) => subDigits[Number(d)] || d)
      .join('');
    return `$0.0${sub}${m[2].slice(0, 4)}`;
  }
  return `$${s.slice(0, 10)}`;
}

export function fmtPct(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '0%';
  const sign = v > 0 ? '+' : '';
  return `${sign}${v.toFixed(1)}%`;
}

export function fmtAge(createdMs) {
  if (!createdMs || !Number.isFinite(createdMs)) return 'N/A';
  const diffSec = Math.max(0, Math.floor((Date.now() - createdMs) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 48) return `${hr}h ${min % 60}m`;
  const days = Math.floor(hr / 24);
  if (days < 60) return `${days}d`;
  return `${Math.floor(days / 30)}mo`;
}

export async function tgApi(token, method, payload, attempt = 0) {
  if (!token) throw new Error('TELEGRAM_RADAR_TOKEN is not configured');
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(9000)
  });

  const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));

  if (res.status === 429 && attempt < 1) {
    const waitSec = Math.min(3, Number(data?.parameters?.retry_after || 1));
    await new Promise((r) => setTimeout(r, waitSec * 1000));
    return tgApi(token, method, payload, attempt + 1);
  }

  if (!data?.ok && !/message is not modified/i.test(String(data?.description || ''))) {
    console.error(`[radar-tg] ${method} failed:`, data?.error_code, data?.description);
  }

  return data;
}

/**
 * Enforce <= 18 msg/min per Telegram group chat so bots never get throttled/kicked.
 */
export async function allowGroupSend(chatId) {
  const idNum = Number(chatId);
  if (!Number.isFinite(idNum) || idNum > 0) return true; // DMs have positive chatId
  const bucket = Math.floor(Date.now() / 60000);
  const key = `rl:grp:${chatId}:${bucket}`;
  const count = await redisCmd('INCR', key);
  if (count === 1) await redisCmd('EXPIRE', key, 90);
  return Number(count) <= 18;
}

export async function sendHtml(token, chatId, text, replyMarkup, extra = {}) {
  const allowed = await allowGroupSend(chatId);
  if (!allowed) return { ok: false, skipped: 'group_rate_limit' };
  const payload = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return tgApi(token, 'sendMessage', payload);
}

export async function sendPhotoHtml(token, chatId, photoUrl, caption, replyMarkup, extra = {}) {
  const allowed = await allowGroupSend(chatId);
  if (!allowed) return { ok: false, skipped: 'group_rate_limit' };
  const payload = {
    chat_id: chatId,
    photo: photoUrl,
    caption,
    parse_mode: 'HTML',
    ...extra
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  const res = await tgApi(token, 'sendPhoto', payload);
  // Automatic graceful fallback to clean HTML text if Telegram cannot fetch photo URL
  if (!res?.ok) {
    return sendHtml(token, chatId, caption, replyMarkup, extra);
  }
  return res;
}

export async function editHtml(token, chatId, messageId, text, replyMarkup) {
  const payload = {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  const res = await tgApi(token, 'editMessageText', payload);
  // If original message was a photo caption, fallback to editMessageCaption or send new message
  if (!res?.ok && /there is no text in the message/i.test(String(res?.description || ''))) {
    return sendHtml(token, chatId, text, replyMarkup);
  }
  return res;
}

export async function answerCb(token, callbackQueryId, text = '', showAlert = false) {
  const payload = { callback_query_id: callbackQueryId };
  if (text) payload.text = text;
  if (showAlert) payload.show_alert = true;
  return tgApi(token, 'answerCallbackQuery', payload);
}

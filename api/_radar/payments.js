/**
 * api/_radar/payments.js
 * 100% Non-Custodial, Automated On-Chain SOL Payment & Settlement Engine.
 * - Generates unique 6-decimal micro-SOL payment amount + Solana Pay memo
 * - Auto-settles via Helius Webhook #2 (TRANSFER on RADAR_TREASURY_WALLET)
 * - Includes rate-limited /verify <tx_sig> RPC fallback + permanent replay lock
 * - Tracks 20% partner/caller referral earnings automatically
 */

import crypto from 'crypto';
import { TIERS, TREASURY_WALLET, LIMITS, getAdminIds } from './config.js';
import { redisCmd, getJson, setJson, getHash, invalidateCache } from './redis.js';
import { trackRadarRevenue, getAllAdminChatIds } from './analytics.js';
import { rpcCall } from './scanner.js';
import { sendHtml, escapeHtml } from './telegram.js';

const MEMO_PROGRAM_IDS = new Set([
  'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
  'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo'
]);

export async function getSubscription(targetId) {
  const h = await getHash(`sub:${targetId}`);
  const expiresAt = Number(h?.expiresAt || 0);
  const isPro = expiresAt > Date.now();
  return {
    tier: isPro ? (h.tier || 'pro_dm') : 'free',
    isPro,
    adFree: isPro && h.adFree === '1',
    maxWallets: isPro ? Number(h.maxWallets || LIMITS.PRO_WALLETS) : LIMITS.FREE_WALLETS,
    expiresAt,
    expiresLabel: isPro
      ? (expiresAt - Date.now() > 365 * 86400 * 1000 * 2 ? 'LIFETIME' : new Date(expiresAt).toISOString().slice(0, 10))
      : 'None'
  };
}

export async function getActiveSponsor() {
  const now = Date.now();
  await redisCmd('ZREMRANGEBYSCORE', 'sponsor:queue', 0, now);
  const active = await redisCmd('ZRANGE', 'sponsor:queue', 0, 0);
  if (!Array.isArray(active) || active.length === 0) return null;
  try {
    return JSON.parse(active[0]);
  } catch {
    return null;
  }
}

export async function clearAllSponsors() {
  await redisCmd('DEL', 'sponsor:queue');
}

export async function setActiveSponsor({ text, url, durationHours = 24, bookedBy = '', replaceExisting = false }) {
  if (replaceExisting) {
    await redisCmd('DEL', 'sponsor:queue');
  }
  const now = Date.now();
  const current = replaceExisting ? null : await getActiveSponsor();
  const startTs = current && current.endTs > now ? current.endTs : now;
  const endTs = startTs + durationHours * 3600 * 1000;
  const payload = JSON.stringify({ text, url, bookedBy, startedAt: startTs, endTs });
  await redisCmd('ZADD', 'sponsor:queue', endTs, payload);
  return { text, url, startTs, endTs, queued: startTs > now };
}

export async function getLifetimeSeatsRemaining() {
  const sold = Number(await redisCmd('GET', 'lifetime:sold')) || 0;
  return { sold, cap: 20, remaining: Math.max(0, 20 - sold) };
}

/**
 * Create a 30-minute unique micro-SOL checkout intent.
 * Uses 6-decimal rounded micro-SOL tag (+0.000001 to +0.009999 SOL) so wallets never truncate it.
 */
export async function createPaymentIntent({ chatId, userId, tierId, sponsorText = '', sponsorUrl = '' }) {
  const tier = TIERS[tierId];
  if (!tier) throw new Error(`Unknown tier: ${tierId}`);

  const baseLamports = Math.round(tier.sol * 1e9);
  const intentId = crypto.randomBytes(5).toString('hex');
  const memo = `SR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  // Reserve a unique micro-lamport amount (step of 1000 lamports = 0.000001 SOL)
  let lamports = baseLamports;
  let reserved = false;
  for (let i = 0; i < 8; i++) {
    const tag = (1 + Math.floor(Math.random() * 9998)) * 1000;
    const candidate = baseLamports + tag;
    const ok = await redisCmd('SET', `pay:amt:${candidate}`, intentId, 'EX', 1800, 'NX');
    if (ok === 'OK') {
      lamports = candidate;
      reserved = true;
      break;
    }
  }
  if (!reserved) {
    lamports = baseLamports + (Date.now() % 9000) * 1000 + 1000;
    await redisCmd('SET', `pay:amt:${lamports}`, intentId, 'EX', 1800);
  }

  const intent = {
    id: intentId,
    chatId: String(chatId),
    userId: String(userId),
    targetId: tierId === 'group_pro' ? String(chatId) : String(userId),
    tierId,
    label: tier.label,
    lamports,
    memo,
    sponsorText: sponsorText || '',
    sponsorUrl: sponsorUrl || '',
    createdAt: Date.now()
  };

  await Promise.all([
    setJson(`pay:intent:${intentId}`, intent, 1800),
    redisCmd('SET', `pay:memo:${memo}`, intentId, 'EX', 1800)
  ]);

  return intent;
}

/**
 * Atomically settle a verified on-chain payment (idempotent via permanent pay:tx:<sig> lock).
 */
export async function settlePayment(intent, txSig, token) {
  // Permanent replay guard
  const locked = await redisCmd('SET', `pay:tx:${txSig}`, intent.id, 'NX');
  if (locked !== 'OK') {
    return { ok: false, reason: 'already_settled' };
  }

  const tier = TIERS[intent.tierId];
  if (!tier) return { ok: false, reason: 'invalid_tier' };

  await redisCmd('DEL', `pay:amt:${intent.lamports}`, `pay:memo:${intent.memo}`, `pay:intent:${intent.id}`);

  let confirmMsg = '';

  if (intent.tierId === 'sponsor_24h' || intent.tierId === 'sponsor_72h') {
    if (intent.sponsorText && intent.sponsorUrl) {
      await setActiveSponsor({
        text: intent.sponsorText,
        url: intent.sponsorUrl,
        durationHours: tier.durationHours || 24,
        bookedBy: intent.userId
      });
      confirmMsg = [
        `✅ <b>SPONSOR FOOTER ACTIVATED!</b>`,
        ``,
        `🔥 <b>Live Slot:</b> ${escapeHtml(intent.sponsorText)}`,
        `⏱️ <b>Duration:</b> <code>${tier.durationHours}h</code>`,
        `🔗 <a href="https://solscan.io/tx/${txSig}">Verified on Solscan ↗</a>`
      ].join('\n');
    } else {
      // Allow buyer to submit copy right after payment
      await setJson(`sponsor:credit:${intent.userId}`, { hours: tier.durationHours || 24, txSig }, 86400 * 7);
      confirmMsg = [
        `✅ <b>SPONSOR PAYMENT CONFIRMED (${tier.durationHours}h)!</b>`,
        ``,
        `Now send your clean-token footer copy:`,
        `<code>/setad $TICKER - Clean Scan | https://dexscreener.com/solana/...</code>`,
        ``,
        `🔗 <a href="https://solscan.io/tx/${txSig}">Verified on Solscan ↗</a>`
      ].join('\n');
    }
  } else {
    const existing = await getSubscription(intent.targetId);
    const baseMs = Math.max(Date.now(), existing.expiresAt || 0);
    const nextExpiry = baseMs + (tier.durationDays || 30) * 86400 * 1000;

    if (intent.tierId === 'lifetime') {
      await redisCmd('INCR', 'lifetime:sold');
    }

    await redisCmd(
      'HSET',
      `sub:${intent.targetId}`,
      'tier', intent.tierId,
      'expiresAt', String(nextExpiry),
      'adFree', '1',
      'maxWallets', String(tier.maxWallets || LIMITS.PRO_WALLETS),
      'lastTx', txSig
    );
    invalidateCache(`sub:${intent.targetId}`);

    confirmMsg = [
      `✅ <b>PAYMENT CONFIRMED — ${escapeHtml(tier.label.toUpperCase())} UNLOCKED!</b>`,
      ``,
      `• <b>Wallet Limit:</b> <code>${tier.maxWallets || LIMITS.PRO_WALLETS}</code> smart wallets`,
      `• <b>Status:</b> Real-time confluence &amp; ad-free scans active`,
      `• <b>Valid Until:</b> <code>${intent.tierId === 'lifetime' ? 'LIFETIME' : new Date(nextExpiry).toISOString().slice(0, 10)}</code>`,
      `• <b>Receipt:</b> <a href="https://solscan.io/tx/${txSig}">Solscan TX ↗</a>`
    ].join('\n');
  }

  // Credit 20% instant referral reward if user was referred
  const referrerId = await redisCmd('GET', `ref:by:${intent.userId}`);
  if (referrerId && String(referrerId) !== String(intent.userId)) {
    const rewardSol = (intent.lamports / 1e9) * (LIMITS.REFERRAL_SPLIT_PCT / 100);
    await redisCmd('INCRBYFLOAT', `ref:earned:${referrerId}`, rewardSol.toFixed(6));
    if (token) {
      await sendHtml(
        token,
        referrerId,
        `💰 <b>REFERRAL REWARD EARNED!</b>\nYour referral just upgraded (<code>${escapeHtml(tier.label)}</code>).\n\n• <b>Earned (${LIMITS.REFERRAL_SPLIT_PCT}%):</b> <code>+${rewardSol.toFixed(4)} SOL</code>\n• Use <code>/ref</code> to view your total &amp; set your payout wallet.`
      ).catch(() => {});
    }
  }

  if (token) {
    await sendHtml(token, intent.chatId, confirmMsg).catch(() => {});
  }

  // Record revenue & ping all bound admin Telegram accounts immediately!
  const solPaid = intent.lamports / 1e9;
  await trackRadarRevenue({ tierId: intent.tierId, solAmount: solPaid, userId: intent.userId, txSig });
  if (token) {
    const admins = await getAllAdminChatIds(getAdminIds());
    for (const admId of admins) {
      await sendHtml(
        token,
        admId,
        `💰 <b>NEW SOL PAYMENT RECEIVED!</b>\n▸ <b>Plan:</b> ${escapeHtml(tier.label)}\n▸ <b>Amount:</b> <code>+${solPaid.toFixed(6)} SOL</code>\n▸ <b>User:</b> <code>${intent.userId}</code>\n▸ <a href="https://solscan.io/tx/${txSig}">Solscan TX ↗</a>`
      ).catch(() => {});
    }
  }

  return { ok: true, intent, txSig };
}

function extractMemoFromEnhancedTx(tx) {
  const instructions = tx?.instructions || [];
  for (const ix of instructions) {
    if (MEMO_PROGRAM_IDS.has(ix?.programId) && ix?.data) {
      const m = String(ix.data).match(/SR-[A-F0-9]{6}/i);
      if (m) return m[0].toUpperCase();
    }
  }
  const desc = String(tx?.description || '');
  const m = desc.match(/SR-[A-F0-9]{6}/i);
  return m ? m[0].toUpperCase() : null;
}

/**
 * Automatic Helius Webhook #2 settlement handler (TRANSFER events touching RADAR_TREASURY_WALLET).
 */
export async function handlePayStream(events, token) {
  let settled = 0;
  for (const tx of events) {
    const sig = tx?.signature;
    if (!sig || tx?.transactionError) continue;

    const transfers = Array.isArray(tx?.nativeTransfers) ? tx.nativeTransfers : [];
    const incoming = transfers.filter((t) => t?.toUserAccount === TREASURY_WALLET && Number(t?.amount) > 0);
    if (incoming.length === 0) continue;

    const totalLamports = incoming.reduce((s, t) => s + Number(t.amount || 0), 0);
    const memo = extractMemoFromEnhancedTx(tx);

    let intentId = null;
    if (memo) intentId = await redisCmd('GET', `pay:memo:${memo}`);
    if (!intentId) intentId = await redisCmd('GET', `pay:amt:${totalLamports}`);
    if (!intentId) continue;

    const intent = await getJson(`pay:intent:${intentId}`);
    if (!intent) continue;
    // Ensure paid amount covers at least 99% of invoiced lamports
    if (totalLamports < Math.floor(intent.lamports * 0.99)) continue;

    const res = await settlePayment(intent, sig, token);
    if (res.ok) settled++;
  }
  return { settled };
}

/**
 * Manual /verify <tx_signature> RPC fallback (10 Helius credits, rate-limited 1/15s/user).
 */
export async function verifyTxManually(txSig, userId, token) {
  const rl = await redisCmd('SET', `rl:verify:${userId}`, '1', 'EX', 15, 'NX');
  if (rl !== 'OK') {
    return { ok: false, message: '⏳ Please wait 15 seconds between verification attempts.' };
  }

  const already = await redisCmd('GET', `pay:tx:${txSig}`);
  if (already) {
    return { ok: false, message: '✅ This transaction has already been credited!' };
  }

  const tx = await rpcCall('getTransaction', [
    txSig,
    { maxSupportedTransactionVersion: 0, encoding: 'jsonParsed', commitment: 'confirmed' }
  ], 8000);

  if (!tx) {
    return { ok: false, message: '❌ Transaction not found yet on Solana Mainnet. Wait 5–10 seconds and try again.' };
  }
  if (tx?.meta?.err) {
    return { ok: false, message: '❌ That transaction failed on-chain.' };
  }
  if (tx.blockTime && Date.now() / 1000 - tx.blockTime > 86400) {
    return { ok: false, message: '❌ Transaction is older than 24 hours.' };
  }

  const keys = (tx?.transaction?.message?.accountKeys || []).map((k) => (typeof k === 'string' ? k : k?.pubkey));
  const idx = keys.indexOf(TREASURY_WALLET);
  if (idx < 0) {
    return { ok: false, message: `❌ Transaction did not send SOL to treasury wallet <code>${TREASURY_WALLET}</code>.` };
  }

  const delta = Number(tx?.meta?.postBalances?.[idx] || 0) - Number(tx?.meta?.preBalances?.[idx] || 0);
  if (delta <= 0) {
    return { ok: false, message: '❌ No positive SOL transfer to treasury wallet detected in that transaction.' };
  }

  // Extract memo if present
  let memo = null;
  for (const ix of tx?.transaction?.message?.instructions || []) {
    if (MEMO_PROGRAM_IDS.has(ix?.programId) && typeof ix?.parsed === 'string') {
      const m = ix.parsed.match(/SR-[A-F0-9]{6}/i);
      if (m) { memo = m[0].toUpperCase(); break; }
    }
  }

  let intentId = memo ? await redisCmd('GET', `pay:memo:${memo}`) : null;
  if (!intentId) intentId = await redisCmd('GET', `pay:amt:${delta}`);

  if (!intentId) {
    return {
      ok: false,
      message: `⚠️ Found <code>${(delta / 1e9).toFixed(6)} SOL</code> transfer to treasury, but no matching active checkout invoice.\n\nIf this was a donation, thank you! 💚 For Pro upgrades, run <code>/upgrade</code> first and send the exact shown amount.`
    };
  }

  const intent = await getJson(`pay:intent:${intentId}`);
  if (!intent) {
    return { ok: false, message: '❌ Invoice expired. Contact support with your TX signature.' };
  }
  if (delta < Math.floor(intent.lamports * 0.99)) {
    return {
      ok: false,
      message: `❌ Underpayment detected: received <code>${(delta / 1e9).toFixed(6)} SOL</code>, expected <code>${(intent.lamports / 1e9).toFixed(6)} SOL</code>.`
    };
  }

  const settled = await settlePayment(intent, txSig, token);
  if (!settled.ok) {
    return { ok: false, message: '✅ This transaction was already settled!' };
  }
  return { ok: true, message: '✅ Transaction verified and activated!' };
}

/**
 * One-tap "I've Paid — Check Now" scanner: inspects the latest 10 incoming txs
 * on TREASURY_WALLET and settles the user's pending intent automatically (no TX hash paste needed!).
 */
export async function checkIntentOnChain(intentId, userId, token) {
  const rl = await redisCmd('SET', `rl:chkpay:${userId}`, '1', 'EX', 10, 'NX');
  if (rl !== 'OK') {
    return { ok: false, message: '⏳ Please wait 10 seconds before checking again.' };
  }

  const intent = await getJson(`pay:intent:${intentId}`);
  if (!intent) {
    return {
      ok: false,
      message: 'ℹ️ This invoice was either already activated or expired.\nCheck your plan with <code>/status</code> or tap <code>/upgrade</code> for a fresh invoice.'
    };
  }

  try {
    const sigs = await rpcCall('getSignaturesForAddress', [TREASURY_WALLET, { limit: 8 }], 6000);
    if (!Array.isArray(sigs) || sigs.length === 0) {
      return { ok: false, message: '⏳ No incoming SOL transfer seen yet. Wait 10 seconds after sending and tap Check Now again.' };
    }

    const minAllowed = Math.floor(intent.lamports * 0.99);
    const createdSec = Math.floor((intent.createdAt || Date.now() - 1800000) / 1000) - 60;

    for (const s of sigs) {
      if (s?.err || !s?.signature) continue;
      if (s.blockTime && s.blockTime < createdSec) break;
      const already = await redisCmd('GET', `pay:tx:${s.signature}`);
      if (already) continue;

      const tx = await rpcCall(
        'getTransaction',
        [s.signature, { maxSupportedTransactionVersion: 0, encoding: 'jsonParsed', commitment: 'confirmed' }],
        5000
      ).catch(() => null);
      if (!tx || tx?.meta?.err) continue;

      const keys = (tx?.transaction?.message?.accountKeys || []).map((k) => (typeof k === 'string' ? k : k?.pubkey));
      const idx = keys.indexOf(TREASURY_WALLET);
      if (idx < 0) continue;

      const delta = Number(tx?.meta?.postBalances?.[idx] || 0) - Number(tx?.meta?.preBalances?.[idx] || 0);
      if (delta < minAllowed) continue;

      // Match either memo or exact micro-lamport tag (within +/- 500 lamports)
      let memoMatch = false;
      for (const ix of tx?.transaction?.message?.instructions || []) {
        if (MEMO_PROGRAM_IDS.has(ix?.programId) && typeof ix?.parsed === 'string') {
          if (ix.parsed.toUpperCase().includes(intent.memo)) { memoMatch = true; break; }
        }
      }
      const amtMatch = Math.abs(delta - intent.lamports) <= 500;
      if (!memoMatch && !amtMatch) continue;

      const res = await settlePayment(intent, s.signature, token);
      if (res.ok) {
        return { ok: true, message: '✅ Payment detected on-chain and activated!' };
      }
    }
  } catch (err) {
    return { ok: false, message: `⚠️ RPC check busy — try again in 5s or use <code>/verify &lt;tx_signature&gt;</code>.` };
  }

  return {
    ok: false,
    message: `⏳ Payment of <code>${(intent.lamports / 1e9).toFixed(6)} SOL</code> not confirmed on Solana yet.\nWait 5–10 seconds after sending, then tap <b>Check Now</b> again (or paste <code>/verify &lt;tx_signature&gt;</code>).`
  };
}

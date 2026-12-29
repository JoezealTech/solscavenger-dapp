/**
 * api/_radar/helius.js
 * Real-time Helius Enhanced Webhook engine:
 * - Zero-RPC balance-change swap parser (works across Pump.fun, Raydium, Meteora, Orca, Jupiter)
 * - Serverless 5-minute Multi-Wallet Confluence detector (Upstash Redis ZSET pipeline)
 * - Daily credit circuit breakers (25k global events/day, 1.5k swaps/day per free buy-bot)
 * - Debounced Helius webhook address sync (saves 100-credit PUT calls)
 */

import { QUOTE_MINTS, LIMITS, TIERS, BLOCKED_TRACK_WALLETS, getHeliusApiKey } from './config.js';
import {
  redisCmd,
  redisPipeline,
  getHash,
  cachedRead,
  todayKeyUtc
} from './redis.js';
import { fetchSolPriceUsd, getQuickTokenMeta } from './scanner.js';
import { getActiveSponsor, getSubscription } from './payments.js';
import { buildBuyAlertCard, buildSmartWalletAlertCard } from './cards.js';
import { sendHtml } from './telegram.js';

/**
 * Parse a Helius Enhanced Transaction into a clean BUY / SELL swap object using
 * nativeBalanceChanges + tokenBalanceChanges (0 extra RPC calls!).
 */
export function parseSwapEvent(tx, watchedWalletsSet = null) {
  if (!tx || tx.transactionError) return null;
  const sig = tx.signature;
  if (!sig) return null;

  const accountData = Array.isArray(tx.accountData) ? tx.accountData : [];
  const feePayer = tx.feePayer || '';

  // Aggregate per-owner native SOL delta and per-mint token delta
  const ownerSol = new Map();
  const ownerTokens = new Map(); // owner -> Map(mint -> uiDelta)

  for (const acc of accountData) {
    if (acc?.account && Number.isFinite(acc.nativeBalanceChange) && acc.nativeBalanceChange !== 0) {
      ownerSol.set(acc.account, (ownerSol.get(acc.account) || 0) + acc.nativeBalanceChange / 1e9);
    }
    if (Array.isArray(acc?.tokenBalanceChanges)) {
      for (const tc of acc.tokenBalanceChanges) {
        const owner = tc?.userAccount;
        const mint = tc?.mint;
        const rawAmt = Number(tc?.rawTokenAmount?.tokenAmount || 0);
        const dec = Number(tc?.rawTokenAmount?.decimals || 0);
        if (!owner || !mint || !rawAmt) continue;
        const uiDelta = rawAmt / Math.pow(10, dec);
        if (mint === 'So11111111111111111111111111111111111111112') {
          ownerSol.set(owner, (ownerSol.get(owner) || 0) + uiDelta);
          continue;
        }
        if (!ownerTokens.has(owner)) ownerTokens.set(owner, new Map());
        const m = ownerTokens.get(owner);
        m.set(mint, (m.get(mint) || 0) + uiDelta);
      }
    }
  }

  // Fallback to tokenTransfers if accountData lacked tokenBalanceChanges
  if (ownerTokens.size === 0 && Array.isArray(tx.tokenTransfers)) {
    for (const tr of tx.tokenTransfers) {
      const mint = tr?.mint;
      const amt = Number(tr?.tokenAmount || 0);
      if (!mint || !amt || QUOTE_MINTS.has(mint)) continue;
      if (tr.toUserAccount) {
        if (!ownerTokens.has(tr.toUserAccount)) ownerTokens.set(tr.toUserAccount, new Map());
        const m = ownerTokens.get(tr.toUserAccount);
        m.set(mint, (m.get(mint) || 0) + amt);
      }
      if (tr.fromUserAccount) {
        if (!ownerTokens.has(tr.fromUserAccount)) ownerTokens.set(tr.fromUserAccount, new Map());
        const m = ownerTokens.get(tr.fromUserAccount);
        m.set(mint, (m.get(mint) || 0) - amt);
      }
    }
  }

  // Pick the primary actor: prefer a watched wallet, else feePayer, else first owner with token change
  let actor = null;
  if (watchedWalletsSet && watchedWalletsSet.size > 0) {
    for (const w of ownerTokens.keys()) {
      if (watchedWalletsSet.has(w)) { actor = w; break; }
    }
  }
  if (!actor && feePayer && ownerTokens.has(feePayer)) actor = feePayer;
  if (!actor) actor = ownerTokens.keys().next().value || null;
  if (!actor) return null;

  const tokMap = ownerTokens.get(actor);
  if (!tokMap) return null;

  // Pick the non-quote mint with largest absolute delta
  let bestMint = null;
  let bestDelta = 0;
  for (const [mint, delta] of tokMap.entries()) {
    if (QUOTE_MINTS.has(mint)) continue;
    if (Math.abs(delta) > Math.abs(bestDelta)) {
      bestMint = mint;
      bestDelta = delta;
    }
  }
  if (!bestMint || bestDelta === 0) return null;

  const solDelta = ownerSol.get(actor) || 0;
  const side = bestDelta > 0 ? 'BUY' : 'SELL';
  const solAmount = Math.abs(solDelta);

  // Ignore tiny dust swaps (< 0.01 SOL)
  if (solAmount < 0.01) return null;

  return {
    sig,
    actor,
    mint: bestMint,
    side,
    solAmount,
    tokenAmount: Math.abs(bestDelta),
    timestampMs: tx.timestamp ? Number(tx.timestamp) * 1000 : Date.now()
  };
}

/**
 * Debounced Helius Webhook address synchronization (100 credits/PUT — only called when address set changes).
 */
export async function syncWebhookAddresses(stream = 'smart') {
  const apiKey = getHeliusApiKey();
  if (!apiKey) return { ok: false, skipped: 'no_helius_key' };

  const webhookId =
    stream === 'smart'
      ? process.env.HELIUS_SMART_WEBHOOK_ID
      : stream === 'buybot_vip'
      ? process.env.HELIUS_BUYBOT_VIP_WEBHOOK_ID
      : process.env.HELIUS_BUYBOT_WEBHOOK_ID;

  if (!webhookId) return { ok: false, skipped: 'no_webhook_id' };

  const lock = await redisCmd('SET', `wh:sync:lock:${stream}`, '1', 'EX', 10, 'NX');
  if (lock !== 'OK') return { ok: true, debounced: true };

  const setKey =
    stream === 'smart'
      ? 'wh:smart'
      : stream === 'buybot_vip'
      ? 'wh:buybot:vip'
      : 'wh:buybot:free';

  const addresses = (await redisCmd('SMEMBERS', setKey)) || [];
  const baseUrl = `https://solscavenger.com/api/helius-webhook?stream=${stream === 'smart' ? 'smart' : 'buybot'}`;

  const body = {
    webhookURL: baseUrl,
    transactionTypes: ['SWAP'],
    accountAddresses: addresses.slice(0, 100000),
    webhookType: 'enhanced'
  };
  if (process.env.HELIUS_WEBHOOK_SECRET) {
    body.authHeader = `Bearer ${process.env.HELIUS_WEBHOOK_SECRET}`;
  }

  const res = await fetch(`https://api.helius.xyz/v0/webhooks/${webhookId}?api-key=${apiKey}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    return { ok: false, status: res.status, error: txt.slice(0, 160) };
  }
  return { ok: true, count: addresses.length };
}

/**
 * Process Helius Webhook #1 (`smart` stream): Smart-Money wallet tracking + 5-min Multi-Wallet Confluence.
 */
export async function handleSmartStream(events, token) {
  const day = todayKeyUtc();
  const dayCount = await redisCmd('INCR', `helius:day:${day}`);
  if (dayCount === 1) await redisCmd('EXPIRE', `helius:day:${day}`, 172800);
  if (Number(dayCount) > LIMITS.HELIUS_DAILY_EVENT_CAP) {
    return { processed: 0, circuitBreaker: true };
  }

  const watchedList = await cachedRead('wh:smart', 60000, () => redisCmd('SMEMBERS', 'wh:smart'));
  const watchedSet = new Set(Array.isArray(watchedList) ? watchedList : []);
  const solPriceUsd = await fetchSolPriceUsd();

  let alertsSent = 0;
  let confluencesFired = 0;

  for (const tx of events) {
    const swap = parseSwapEvent(tx, watchedSet);
    if (!swap || BLOCKED_TRACK_WALLETS.has(swap.actor)) continue;
    // Ignore noisy tiny swaps (< 0.5 SOL) so smart-money alerts stay high-signal
    if (swap.solAmount < 0.5) continue;

    // Retry dedupe
    const fresh = await redisCmd('SET', `dedupe:tx:${swap.sig}`, '1', 'EX', 300, 'NX');
    if (fresh !== 'OK') continue;

    const subscribers = await cachedRead(`subs:w:${swap.actor}`, 60000, () =>
      redisCmd('SMEMBERS', `subs:w:${swap.actor}`)
    );
    const tokenMeta = await getQuickTokenMeta(swap.mint);
    const usdAmount = swap.solAmount * solPriceUsd;

    // 1. Direct Smart-Wallet Follower Fan-out (respects per-chat Pause + 15s anti-flood cooldown)
    if (Array.isArray(subscribers) && subscribers.length > 0) {
      for (const chatId of subscribers) {
        const paused = await redisCmd('GET', `alerts:paused:${chatId}`);
        if (paused === '1') continue;

        const cooldown = await redisCmd('SET', `rl:smart:${chatId}`, '1', 'EX', 15, 'NX');
        if (cooldown !== 'OK') continue;

        const labels = await cachedRead(`cfg:w:${chatId}`, 60000, () => getHash(`cfg:w:${chatId}`));
        const label = labels?.[swap.actor] || '';
        const card = buildSmartWalletAlertCard({
          wallet: swap.actor,
          label,
          side: swap.side,
          token: tokenMeta,
          solAmount: swap.solAmount,
          usdAmount,
          txSig: swap.sig
        });
        await sendHtml(token, chatId, card.text, card.reply_markup).catch(() => {});
        alertsSent++;
      }
    }

    // 2. Serverless 5-Minute Multi-Wallet Confluence Detection (BUYs only!)
    if (swap.side === 'BUY') {
      const confKey = `conf:g:${swap.mint}`;
      const cutoff = swap.timestampMs - LIMITS.CONFLUENCE_WINDOW_MS;
      const pipeRes = await redisPipeline([
        ['ZADD', confKey, swap.timestampMs, swap.actor],
        ['ZREMRANGEBYSCORE', confKey, 0, cutoff],
        ['ZRANGE', confKey, 0, -1],
        ['EXPIRE', confKey, 600]
      ]);

      const uniqueWallets = Array.isArray(pipeRes?.[2]) ? pipeRes[2] : [];
      if (uniqueWallets.length >= LIMITS.CONFLUENCE_MIN_WALLETS) {
        const firedLock = await redisCmd(
          'SET',
          `conf:fired:${swap.mint}:${uniqueWallets.length}`,
          '1',
          'EX',
          900,
          'NX'
        );
        if (firedLock === 'OK') {
          const confCard = buildSmartWalletAlertCard({
            wallet: swap.actor,
            label: '',
            side: 'BUY',
            token: tokenMeta,
            solAmount: swap.solAmount,
            usdAmount,
            txSig: swap.sig,
            isConfluence: true,
            confluenceCount: uniqueWallets.length,
            confluenceWallets: uniqueWallets
          });

          const confSubs = await cachedRead('subs:confluence', 60000, () =>
            redisCmd('SMEMBERS', 'subs:confluence')
          );
          for (const chatId of Array.isArray(confSubs) ? confSubs : []) {
            const paused = await redisCmd('GET', `alerts:paused:${chatId}`);
            if (paused === '1') continue;
            // Strict Pro gating: real-time 3-wallet confluence is PRO / LIFETIME / GROUP PRO only!
            const sub = await cachedRead(`sub:${chatId}`, 60000, () => getSubscription(chatId));
            if (!sub?.isPro) continue;
            await sendHtml(token, chatId, confCard.text, confCard.reply_markup).catch(() => {});
          }
          // Optional public Intel channel teaser broadcast
          if (process.env.RADAR_INTEL_CHANNEL_ID) {
            await sendHtml(token, process.env.RADAR_INTEL_CHANNEL_ID, confCard.text, confCard.reply_markup).catch(() => {});
          }
          confluencesFired++;
        }
      }
    }
  }

  return { alertsSent, confluencesFired };
}

/**
 * Process Helius Webhook #3/#4 (`buybot` stream): Live Group Buy-Bot alerts + per-token circuit breaker.
 */
export async function handleBuyBotStream(events, token) {
  const day = todayKeyUtc();
  const dayCount = await redisCmd('INCR', `helius:day:${day}`);
  if (dayCount === 1) await redisCmd('EXPIRE', `helius:day:${day}`, 172800);
  if (Number(dayCount) > LIMITS.HELIUS_DAILY_EVENT_CAP) {
    return { sent: 0, circuitBreaker: true };
  }

  const [solPriceUsd, sponsor] = await Promise.all([fetchSolPriceUsd(), getActiveSponsor()]);
  let sent = 0;

  for (const tx of events) {
    const swap = parseSwapEvent(tx);
    if (!swap || swap.side !== 'BUY') continue;

    const fresh = await redisCmd('SET', `dedupe:tx:${swap.sig}`, '1', 'EX', 300, 'NX');
    if (fresh !== 'OK') continue;

    const groups = await cachedRead(`subs:t:${swap.mint}`, 60000, () =>
      redisCmd('SMEMBERS', `subs:t:${swap.mint}`)
    );
    if (!Array.isArray(groups) || groups.length === 0) continue;

    // Per-token free-tier credit guard (1,500 swaps/day max on free buybot webhook)
    const tokKey = `helius:tok:${swap.mint}:${day}`;
    const tokCount = await redisCmd('INCR', tokKey);
    if (tokCount === 1) await redisCmd('EXPIRE', tokKey, 172800);

    const isVip = await cachedRead(`wh:buybot:vip:${swap.mint}`, 60000, () =>
      redisCmd('SISMEMBER', 'wh:buybot:vip', swap.mint)
    );

    if (!isVip && Number(tokCount) > LIMITS.FREE_BUYBOT_DAILY_SWAP_CAP) {
      // Auto-evict high-volume free token to protect Helius free-tier quota & upsell Group Pro
      const evicted = await redisCmd('SREM', 'wh:buybot:free', swap.mint);
      if (Number(evicted) > 0) {
        await syncWebhookAddresses('buybot_free').catch(() => {});
        for (const chatId of groups) {
          await sendHtml(
            token,
            chatId,
            `🔥 <b>HIGH VOLUME ALERT!</b>\nYour token passed the Free Buy-Bot daily limit (<code>${LIMITS.FREE_BUYBOT_DAILY_SWAP_CAP}</code> swaps/day).\n\nUpgrade to <b>Group Pro (${TIERS.group_pro.sol} SOL/mo)</b> with <code>/upgrade</code> inside this group for uncapped alerts &amp; zero sponsor footers.`
          ).catch(() => {});
        }
      }
      continue;
    }

    const tokenMeta = await getQuickTokenMeta(swap.mint);
    const usdSpent = swap.solAmount * solPriceUsd;

    for (const chatId of groups) {
      const cfg = await cachedRead(`cfg:t:${chatId}:${swap.mint}`, 60000, () =>
        getHash(`cfg:t:${chatId}:${swap.mint}`)
      );
      const minUsd = Number(cfg?.minBuyUsd || 15);
      if (usdSpent < minUsd) continue;

      const sub = await cachedRead(`sub:${chatId}`, 60000, () => getSubscription(chatId));
      const card = buildBuyAlertCard({
        token: tokenMeta,
        buyer: swap.actor,
        solSpent: swap.solAmount,
        usdSpent,
        tokenAmount: swap.tokenAmount,
        txSig: swap.sig,
        sponsor,
        adFree: Boolean(sub?.adFree)
      });

      await sendHtml(token, chatId, card.text, card.reply_markup).catch(() => {});
      sent++;
    }
  }

  return { sent };
}

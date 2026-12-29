/**
 * api/_radar/commands.js
 * Complete Novice-Friendly Telegram Command & Callback Router for @ScavengerRadarBot.
 * Implements all 10 Pro UX audit fixes:
 * - Zero silent DM black holes (warm novice helper fallback)
 * - Guided zero-command input prompts (Track Wallet, Check Rent, Setup Buy-Bot)
 * - Non-destructive alert scan callbacks (cb:scan:, cb:scanbd:)
 * - 2-step Clear All confirmation + 1-tap Stop Buy-Bot (cb:stopbb:)
 * - Group Pro DM protection + Founding Lifetime 20-seat enforcement
 * - Admin /clearad kill-switch + hardened HTTPS-only /setad + unified /status card
 */

import {
  RADAR_BANNER_URL,
  RADAR_BOT_USERNAME,
  BASE58_ADDR_RE,
  TX_SIG_RE,
  DEMO_TOKEN_MINT,
  LIMITS,
  TIERS,
  BLOCKED_TRACK_WALLETS,
  getStarterWallets,
  getAdminIds
} from './config.js';
import {
  redisCmd,
  getHash,
  getJson,
  isRedisConfigured,
  invalidateCache,
  todayKeyUtc
} from './redis.js';
import { scanToken, deepBundleAudit, fetchSolPriceUsd } from './scanner.js';
import {
  getSubscription,
  getActiveSponsor,
  setActiveSponsor,
  clearAllSponsors,
  getLifetimeSeatsRemaining,
  createPaymentIntent,
  verifyTxManually,
  checkIntentOnChain
} from './payments.js';
import { syncWebhookAddresses } from './helius.js';
import {
  buildWelcomeCard,
  buildQuickStartCard,
  buildTokenScanCard,
  buildSmartWalletsMenuCard,
  buildConfluenceInfoCard,
  buildBuyBotInfoCard,
  buildRentMenuCard,
  buildStatusCard,
  buildGuideCard,
  buildRentBridgeCard,
  buildUpgradeMenuCard,
  buildCheckoutCard,
  buildSponsorMenuCard,
  buildDonateCard,
  buildReferralCard
} from './cards.js';
import { sendHtml, sendPhotoHtml, editHtml, answerCb, escapeHtml, shortAddr } from './telegram.js';
import {
  trackRadarEvent,
  isDynamicAdmin,
  addDynamicAdmin
} from './analytics.js';

import { auditSolanaWallet } from '../telegram.js';
import crypto from 'crypto';

function verifyAdminPassword(candidate) {
  const expected = String(process.env.ADMIN_DASHBOARD_PASSWORD || '').trim();
  const given = String(candidate || '').trim();
  if (!expected || !given || expected.length !== given.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given));
}

async function isAuthorizedAdmin(userId) {
  if (getAdminIds().has(String(userId))) return true;
  return isDynamicAdmin(userId);
}
function isGroupChat(chat) {
  return chat?.type === 'group' || chat?.type === 'supergroup';
}

async function runTokenScanAndSend({ token, chatId, mint, messageId = null, isGroup = false, forceRefresh = false, tab = 'ov', bundleAudit = null }) {
  const [scan, sub, sponsor] = await Promise.all([
    scanToken(mint, { forceRefresh }),
    getSubscription(chatId),
    getActiveSponsor()
  ]);

  if (scan.notToken) {
    const msg = [
      `⚠️ <b>That looks like a wallet address, not a Solana token</b>`,
      `<code>${escapeHtml(mint)}</code>`,
      ``,
      `Tap below to check trapped SOL rent or track its whale trades:`
    ].join('\n');
    const kb = {
      inline_keyboard: [
        [
          { text: '🧹 Check Trapped SOL Rent', callback_data: `cb:rent:${mint}` },
          { text: '🎯 Track Smart Wallet', callback_data: `cb:trk:${mint}` }
        ],
        [{ text: '🏠 Main Menu', callback_data: 'cb:home' }]
      ]
    };
    if (messageId) return editHtml(token, chatId, messageId, msg, kb);
    return sendHtml(token, chatId, msg, kb);
  }

  const card = buildTokenScanCard(scan, { tab, bundleAudit, sponsor, adFree: Boolean(sub?.adFree), isGroup });
  if (messageId) return editHtml(token, chatId, messageId, card.text, card.reply_markup);
  return sendHtml(token, chatId, card.text, card.reply_markup);
}

async function checkBundleRateLimit(userId) {
  const sub = await getSubscription(userId);
  if (sub.isPro) return true;
  const rl = await redisCmd('SET', `rl:bundle:${userId}`, '1', 'EX', 20, 'NX');
  return rl === 'OK';
}

async function addTrackedWallet({ chatId, userId, wallet, label }) {
  if (BLOCKED_TRACK_WALLETS.has(wallet)) {
    return {
      ok: false,
      msg: `⚠️ <b>Cannot track protocol / exchange hot wallet</b> (<code>${shortAddr(wallet)}</code>).\nHigh-frequency AMM/CEX addresses generate hundreds of swaps/sec. Please paste an individual trader wallet instead.`
    };
  }

  const sub = await getSubscription(userId);
  const current = await getHash(`cfg:w:${chatId}`);
  const count = Object.keys(current).length;

  if (!current[wallet] && count >= sub.maxWallets) {
    return {
      ok: false,
      msg: `🔒 <b>Wallet limit reached</b> (<code>${count}/${sub.maxWallets}</code>).\n\nUpgrade to <b>Pro (${TIERS.pro_dm.sol} SOL/mo)</b> with <code>/upgrade</code> to track up to <b>${TIERS.pro_dm.maxWallets} smart wallets</b> + real-time confluence pings.`
    };
  }

  const cleanLabel = (label || `Wallet ${shortAddr(wallet)}`).slice(0, 28);
  await Promise.all([
    redisCmd('HSET', `cfg:w:${chatId}`, wallet, cleanLabel),
    redisCmd('SADD', `subs:w:${wallet}`, String(chatId)),
    redisCmd('SADD', 'subs:confluence', String(chatId)),
    redisCmd('DEL', `alerts:paused:${chatId}`)
  ]);
  invalidateCache(`cfg:w:${chatId}`);
  invalidateCache(`subs:w:${wallet}`);
  invalidateCache('subs:confluence');

  const addedToWh = await redisCmd('SADD', 'wh:smart', wallet);
  invalidateCache('wh:smart');
  if (Number(addedToWh) > 0) {
    await syncWebhookAddresses('smart').catch(() => {});
  }

  return {
    ok: true,
    msg: `✅ <b>Now Tracking Smart Wallet!</b>\n▸ <b>Label:</b> ${escapeHtml(cleanLabel)}\n▸ <b>Address:</b> <code>${wallet}</code>\n▸ <b>Slots Used:</b> <code>${current[wallet] ? count : count + 1}/${sub.maxWallets}</code>\n\n<i>Alerts trigger on swaps ≥ 0.5 SOL (max 1 every 15s). Pause anytime with <code>/stop</code>.</i>`
  };
}

async function untrackWallet({ chatId, wallet }) {
  await Promise.all([
    redisCmd('HDEL', `cfg:w:${chatId}`, wallet),
    redisCmd('SREM', `subs:w:${wallet}`, String(chatId))
  ]);
  invalidateCache(`cfg:w:${chatId}`);
  invalidateCache(`subs:w:${wallet}`);
  const remaining = Number(await redisCmd('SCARD', `subs:w:${wallet}`)) || 0;
  if (remaining === 0) {
    await redisCmd('SREM', 'wh:smart', wallet);
    invalidateCache('wh:smart');
    await syncWebhookAddresses('smart').catch(() => {});
  }
}

async function clearAllWallets({ chatId }) {
  const current = await getHash(`cfg:w:${chatId}`);
  const wallets = Object.keys(current);
  await Promise.all([
    redisCmd('DEL', `cfg:w:${chatId}`),
    redisCmd('SREM', 'subs:confluence', String(chatId)),
    redisCmd('SET', `alerts:paused:${chatId}`, '1')
  ]);
  invalidateCache(`cfg:w:${chatId}`);
  invalidateCache('subs:confluence');
  let whChanged = false;
  for (const w of wallets) {
    await redisCmd('SREM', `subs:w:${w}`, String(chatId));
    invalidateCache(`subs:w:${w}`);
    const rem = Number(await redisCmd('SCARD', `subs:w:${w}`)) || 0;
    if (rem === 0) {
      await redisCmd('SREM', 'wh:smart', w);
      whChanged = true;
    }
  }
  if (whChanged) {
    invalidateCache('wh:smart');
    await syncWebhookAddresses('smart').catch(() => {});
  }
  return wallets.length;
}

async function addBuyBot({ chatId, userId, mint, minBuyUsd = 15, isGroup = false }) {
  const sub = await getSubscription(chatId);
  const isVip = Boolean(sub?.isPro);

  if (!isVip) {
    const freeCount = Number(await redisCmd('SCARD', 'wh:buybot:free')) || 0;
    const exists = Number(await redisCmd('SISMEMBER', 'wh:buybot:free', mint)) === 1;
    if (!exists && freeCount >= LIMITS.FREE_BUYBOT_TOKENS_GLOBAL) {
      return {
        ok: false,
        msg: `⚠️ Free Buy-Bot pool is currently full (<code>${LIMITS.FREE_BUYBOT_TOKENS_GLOBAL}/${LIMITS.FREE_BUYBOT_TOKENS_GLOBAL}</code>).\n\nUpgrade to <b>Group Pro (${TIERS.group_pro.sol} SOL/mo)</b> with <code>/upgrade</code> inside your group for a dedicated VIP slot.`,
        reply_markup: { inline_keyboard: [[{ text: '🏠 Main Menu', callback_data: 'cb:home' }]] }
      };
    }
  }

  const parsedMin = Number(minBuyUsd);
  const effectiveMin = Math.max(5, Number.isFinite(parsedMin) && parsedMin > 0 ? parsedMin : 15);
  const floorNote = Number.isFinite(parsedMin) && parsedMin > 0 && parsedMin < 5 ? ' (min floor is $5)' : '';

  await Promise.all([
    redisCmd('SADD', `subs:t:${mint}`, String(chatId)),
    redisCmd('HSET', `cfg:t:${chatId}:${mint}`, 'minBuyUsd', String(effectiveMin), 'addedBy', String(userId))
  ]);
  invalidateCache(`subs:t:${mint}`);
  invalidateCache(`cfg:t:${chatId}:${mint}`);

  const whKey = isVip ? 'wh:buybot:vip' : 'wh:buybot:free';
  const added = await redisCmd('SADD', whKey, mint);
  if (Number(added) > 0) {
    await syncWebhookAddresses(isVip ? 'buybot_vip' : 'buybot_free').catch(() => {});
  }

  return {
    ok: true,
    msg: [
      `🔔 <b>LIVE BUY-BOT ACTIVATED (${isGroup ? 'THIS GROUP' : 'PERSONAL DM'})!</b>`,
      `▸ <b>Token CA:</b> <code>${mint}</code>`,
      `▸ <b>Min Buy Filter:</b> <code>$${effectiveMin}</code>${floorNote}`,
      `▸ <b>Tier:</b> <code>${isVip ? 'GROUP PRO (Ad-Free, Uncapped)' : `FREE (Up to ${LIMITS.FREE_BUYBOT_DAILY_SWAP_CAP} swaps/day)`}</code>`,
      ``,
      `<i>Tap Stop Buy-Bot below anytime to turn it off.</i>`
    ].join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: '🛑 Stop Buy-Bot', callback_data: `cb:stopbb:${mint}` }],
        [{ text: '🏠 Main Menu', callback_data: 'cb:home' }]
      ]
    }
  };
}

async function stopBuyBot({ chatId, mint }) {
  await Promise.all([
    redisCmd('SREM', `subs:t:${mint}`, String(chatId)),
    redisCmd('DEL', `cfg:t:${chatId}:${mint}`)
  ]);
  invalidateCache(`subs:t:${mint}`);
  invalidateCache(`cfg:t:${chatId}:${mint}`);
  const rem = Number(await redisCmd('SCARD', `subs:t:${mint}`)) || 0;
  if (rem === 0) {
    await redisCmd('SREM', 'wh:buybot:free', mint);
    await redisCmd('SREM', 'wh:buybot:vip', mint);
    await syncWebhookAddresses('buybot_free').catch(() => {});
  }
}

async function sendWalletsControlPanel({ token, chatId, userId, messageId = null }) {
  const [wallets, sub, pausedFlag] = await Promise.all([
    getHash(`cfg:w:${chatId}`),
    getSubscription(userId),
    redisCmd('GET', `alerts:paused:${chatId}`)
  ]);
  const card = buildSmartWalletsMenuCard({
    wallets,
    maxWallets: sub.maxWallets,
    isPaused: pausedFlag === '1',
    isPro: sub.isPro
  });
  if (messageId) return editHtml(token, chatId, messageId, card.text, card.reply_markup);
  return sendHtml(token, chatId, card.text, card.reply_markup);
}

async function sendUnifiedStatus({ token, chatId, userId }) {
  const isAdmin = await isAuthorizedAdmin(userId);
  const [sub, wallets, pausedFlag] = await Promise.all([
    getSubscription(userId),
    getHash(`cfg:w:${chatId}`),
    redisCmd('GET', `alerts:paused:${chatId}`)
  ]);

  let adminStats = null;
  if (isAdmin) {
    const day = todayKeyUtc();
    const [dayEvents, smartCount, freeBbCount, seats] = await Promise.all([
      redisCmd('GET', `helius:day:${day}`),
      redisCmd('SCARD', 'wh:smart'),
      redisCmd('SCARD', 'wh:buybot:free'),
      getLifetimeSeatsRemaining()
    ]);
    adminStats = {
      redisOk: isRedisConfigured(),
      dayEvents: Number(dayEvents || 0),
      smartCount: Number(smartCount || 0),
      freeBbCount: Number(freeBbCount || 0),
      lifetimeSold: seats.sold
    };
  }

  const card = buildStatusCard({
    sub,
    walletCount: Object.keys(wallets).length,
    isPaused: pausedFlag === '1',
    isAdmin,
    adminStats
  });
  return sendHtml(token, chatId, card.text, card.reply_markup);
}

async function handleSponsorCopySubmission({ token, chatId, userId, argRest }) {
  const isAdmin = await isAuthorizedAdmin(userId);
  const credit = await getJson(`sponsor:credit:${userId}`);
  if (!isAdmin && !credit) {
    return sendHtml(
      token,
      chatId,
      `🔒 Book a sponsor slot first with <code>/sponsor</code> (starts at <b>${TIERS.sponsor_24h.sol} SOL</b>).`,
      { inline_keyboard: [[{ text: `🔥 Book Ad (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:menu:sponsor' }]] }
    );
  }
  const [adText, adUrl] = argRest.split('|').map((s) => (s || '').trim());
  if (!adText || adText.length < 6 || !adUrl || !/^https:\/\//i.test(adUrl)) {
    return sendHtml(
      token,
      chatId,
      `⚠️ Please use an <b>HTTPS</b> link and at least 6 characters of text:\n<code>/setad $TICKER - Clean Scan | https://dexscreener.com/solana/...</code>`
    );
  }
  const hours = credit?.hours || 24;
  const saved = await setActiveSponsor({
    text: adText.slice(0, 72),
    url: adUrl,
    durationHours: hours,
    bookedBy: String(userId),
    replaceExisting: isAdmin
  });
  if (credit) await redisCmd('DEL', `sponsor:credit:${userId}`);

  const whenText = saved.queued
    ? `⏳ <b>Queued!</b> Your ${hours}h slot will automatically go live at <code>${new Date(saved.startTs).toISOString().slice(0, 16)} UTC</code>.`
    : `🔥 <b>Sponsor Footer is LIVE NOW for ${hours}h!</b>`;

  return sendHtml(token, chatId, `${whenText}\n<a href="${escapeHtml(adUrl)}">${escapeHtml(adText.slice(0, 72))}</a>`);
}

/**
 * Handle inline button callbacks (`cb:...`)
 */
export async function handleCallbackQuery(token, cbQuery) {
  const data = String(cbQuery?.data || '');
  const chatId = cbQuery?.message?.chat?.id;
  const messageId = cbQuery?.message?.message_id;
  const userId = cbQuery?.from?.id || chatId;
  const isGroup = isGroupChat(cbQuery?.message?.chat);

  if (!chatId) return;

  const chatTitle = cbQuery?.message?.chat?.title || '';
  if (data.startsWith('cb:pay:')) {
    trackRadarEvent({ userId, chatId, isGroup, chatTitle, event: 'checkout', meta: data.split(':')[2] });
  } else if (data.startsWith('cb:demo:') || data.startsWith('cb:scan:') || data.startsWith('cb:ref:')) {
    trackRadarEvent({ userId, chatId, isGroup, chatTitle, event: 'scan', meta: data.split(':')[2] });
  } else if (data.startsWith('cb:tab:bd:') || data.startsWith('cb:scanbd:')) {
    trackRadarEvent({ userId, chatId, isGroup, chatTitle, event: 'bundle', meta: data.split(':').pop() });
  } else if (data === 'cb:menu:upgrade' || data === 'cb:menu:sponsor' || data === 'cb:menu:donate') {
    trackRadarEvent({ userId, chatId, isGroup, chatTitle, event: data.split(':')[2] });
  }

  if (data === 'cb:home') {
    await answerCb(token, cbQuery.id);
    const sub = await getSubscription(userId);
    const welcome = buildWelcomeCard(RADAR_BOT_USERNAME, sub);
    return sendPhotoHtml(token, chatId, RADAR_BANNER_URL, welcome.caption, welcome.reply_markup);
  }

  // Guided zero-command input prompts (novices just paste the address!)
  if (data.startsWith('cb:ask:')) {
    const mode = data.split(':')[2];
    await redisCmd('SET', `await:input:${chatId}`, mode, 'EX', 120);
    await answerCb(token, cbQuery.id);
    if (mode === 'track') {
      return sendHtml(
        token,
        chatId,
        `🎯 <b>Paste the Solana wallet address you want to track</b> (optional label after a space).\n\n<i>Example:</i> <code>AVAZvHLR2PcWpDf8BXY4rVxNHYRBytycHkcB5z5QNXYm Whale1</code>\n<i>(No slash command needed — expires in 2 mins.)</i>`
      );
    }
    if (mode === 'rent') {
      return sendHtml(
        token,
        chatId,
        `🧹 <b>Paste your public Solana wallet address</b> to check trapped SOL rent read-only:\n\n<i>(100% read-only — never share private keys or seed phrases.)</i>`
      );
    }
    if (mode === 'buybot') {
      return sendHtml(
        token,
        chatId,
        `🔔 <b>Paste the Solana Token Address (CA)</b> you want live buy alerts for:\n\n<i>(You can turn it off anytime with 1 tap.)</i>`
      );
    }
  }

  // Non-destructive scan buttons from live Buy-Bot / Whale Alert cards (preserves original alert!)
  if (data.startsWith('cb:scan:')) {
    const mint = data.split(':')[2];
    await answerCb(token, cbQuery.id, 'Scanning token live...');
    return runTokenScanAndSend({ token, chatId, mint, messageId: null, isGroup, tab: 'ov' });
  }

  if (data.startsWith('cb:scanbd:')) {
    const mint = data.split(':')[2];
    const allowed = await checkBundleRateLimit(userId);
    if (!allowed) {
      return answerCb(token, cbQuery.id, `Free tier: 1 Activity/Bundle check every 20s. Upgrade Pro (${TIERS.pro_dm.sol} SOL/mo) for unlimited!`, true);
    }
    await answerCb(token, cbQuery.id, 'Checking recent slots & insider clusters...');
    const bundleAudit = await deepBundleAudit(mint);
    return runTokenScanAndSend({ token, chatId, mint, messageId: null, isGroup, tab: 'bd', bundleAudit });
  }

  // 4-Tab in-place token terminal switcher: cb:tab:<ov|sf|bd|tr>:<mint>
  if (data.startsWith('cb:tab:')) {
    const [, , tab, mint] = data.split(':');
    if (tab === 'bd') {
      const allowed = await checkBundleRateLimit(userId);
      if (!allowed) {
        return answerCb(token, cbQuery.id, `Free tier: 1 check every 20s. Upgrade Pro (${TIERS.pro_dm.sol} SOL/mo) for unlimited!`, true);
      }
      await answerCb(token, cbQuery.id, 'Running slot & insider cluster audit...');
      const bundleAudit = await deepBundleAudit(mint);
      return runTokenScanAndSend({ token, chatId, mint, messageId, isGroup, tab: 'bd', bundleAudit });
    }
    await answerCb(token, cbQuery.id);
    return runTokenScanAndSend({ token, chatId, mint, messageId, isGroup, tab });
  }

  if (data.startsWith('cb:demo:') || data.startsWith('cb:ref:')) {
    const mint = data.split(':')[2];
    const isRefresh = data.startsWith('cb:ref:');
    await answerCb(token, cbQuery.id, isRefresh ? 'Refreshing live Solana data...' : 'Scanning live Solana token...');
    return runTokenScanAndSend({
      token,
      chatId,
      mint,
      messageId: isRefresh ? messageId : null,
      isGroup,
      forceRefresh: isRefresh,
      tab: 'ov'
    });
  }

  if (data.startsWith('cb:chkpay:')) {
    const intentId = data.split(':')[2];
    await answerCb(token, cbQuery.id, 'Checking Solana Mainnet for your transfer...');
    const res = await checkIntentOnChain(intentId, userId, token);
    return sendHtml(token, chatId, res.message);
  }

  if (data.startsWith('cb:bb:')) {
    const mint = data.split(':')[2];
    await answerCb(token, cbQuery.id, 'Activating Live Buy-Bot...');
    const res = await addBuyBot({ chatId, userId, mint, minBuyUsd: 15, isGroup });
    return sendHtml(token, chatId, res.msg, res.reply_markup);
  }

  if (data.startsWith('cb:stopbb:')) {
    const mint = data.split(':')[2];
    await stopBuyBot({ chatId, mint });
    await answerCb(token, cbQuery.id, '🛑 Buy-Bot stopped!');
    return sendHtml(token, chatId, `🛑 <b>Buy-Bot stopped</b> for <code>${mint}</code>.`, {
      inline_keyboard: [[{ text: '🏠 Main Menu', callback_data: 'cb:home' }]]
    });
  }

  if (data.startsWith('cb:trk:')) {
    const wallet = data.split(':')[2];
    await answerCb(token, cbQuery.id, 'Adding smart wallet...');
    const res = await addTrackedWallet({ chatId, userId, wallet, label: '' });
    return sendHtml(token, chatId, res.msg, {
      inline_keyboard: [[{ text: '🎯 Open Smart Wallets', callback_data: 'cb:menu:wallets' }]]
    });
  }

  if (data.startsWith('cb:rent:')) {
    const addr = data.split(':')[2];
    await answerCb(token, cbQuery.id, 'Inspecting empty accounts read-only...');
    try {
      const audit = await auditSolanaWallet(addr);
      const card = buildRentBridgeCard(audit);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    } catch (err) {
      return sendHtml(token, chatId, `⚠️ Rent scan failed: <code>${escapeHtml(err?.message || 'RPC busy')}</code>`);
    }
  }

  if (data === 'cb:mute') {
    await redisCmd('SET', `alerts:paused:${chatId}`, '1');
    await answerCb(token, cbQuery.id, '🔕 All Smart-Money alerts paused!', true);
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  if (data === 'cb:unmute') {
    await redisCmd('DEL', `alerts:paused:${chatId}`);
    await answerCb(token, cbQuery.id, '🔔 Smart-Money alerts resumed!', true);
    return sendWalletsControlPanel({ token, chatId, userId, messageId });
  }

  if (data.startsWith('cb:untrk:')) {
    const wallet = data.split(':')[2];
    await untrackWallet({ chatId, wallet });
    await answerCb(token, cbQuery.id, `❌ Untracked ${shortAddr(wallet)}`);
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  // 2-step Clear All confirmation so Pro users never wipe 50 wallets by accident
  if (data === 'cb:clearw') {
    await answerCb(token, cbQuery.id);
    return editHtml(
      token,
      chatId,
      messageId,
      `⚠️ <b>Clear ALL tracked wallets &amp; pause alerts?</b>\n\nThis will remove every wallet from your tracking list.`,
      {
        inline_keyboard: [
          [
            { text: '✅ Yes, Clear All', callback_data: 'cb:clearw:yes' },
            { text: '⬅️ Cancel', callback_data: 'cb:menu:wallets' }
          ]
        ]
      }
    );
  }

  if (data === 'cb:clearw:yes') {
    const removed = await clearAllWallets({ chatId });
    await answerCb(token, cbQuery.id, `🗑️ Cleared ${removed} wallets & paused alerts.`, true);
    return sendWalletsControlPanel({ token, chatId, userId, messageId });
  }

  if (data === 'cb:starter') {
    await answerCb(token, cbQuery.id, 'Importing curated Solana traders...');
    const sub = await getSubscription(userId);
    const starters = getStarterWallets();
    const limit = sub.isPro ? starters.length : LIMITS.FREE_WALLETS;
    let added = 0;
    for (const s of starters.slice(0, limit)) {
      const r = await addTrackedWallet({ chatId, userId, wallet: s.address, label: s.label });
      if (r.ok) added++;
    }
    if (added === 0) {
      await sendHtml(
        token,
        chatId,
        `ℹ️ Your wallet slots are already full (<code>${sub.maxWallets}/${sub.maxWallets}</code>). Remove a wallet or upgrade Pro for 50 slots.`
      );
    }
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  if (data.startsWith('cb:menu:')) {
    const section = data.split(':')[2];
    await answerCb(token, cbQuery.id);
    if (section === 'quickstart') {
      const card = buildQuickStartCard();
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (section === 'wallets') {
      return sendWalletsControlPanel({ token, chatId, userId });
    }
    if (section === 'conf') {
      const [sub, pausedFlag] = await Promise.all([
        getSubscription(userId),
        redisCmd('GET', `alerts:paused:${chatId}`)
      ]);
      const card = buildConfluenceInfoCard(sub, pausedFlag === '1');
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (section === 'buybot') {
      const card = buildBuyBotInfoCard(RADAR_BOT_USERNAME, isGroup);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (section === 'rent') {
      const card = buildRentMenuCard();
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (section === 'guide') {
      const card = buildGuideCard();
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (section === 'status') {
      return sendUnifiedStatus({ token, chatId, userId });
    }
    if (section === 'upgrade') {
      const [sub, solPrice, seats] = await Promise.all([
        getSubscription(userId),
        fetchSolPriceUsd(),
        getLifetimeSeatsRemaining()
      ]);
      const card = buildUpgradeMenuCard(sub, solPrice, seats, isGroup);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (section === 'sponsor') {
      const [sponsor, solPrice] = await Promise.all([getActiveSponsor(), fetchSolPriceUsd()]);
      const card = buildSponsorMenuCard(sponsor, solPrice);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (section === 'donate') {
      const card = buildDonateCard(isGroup);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (section === 'ref') {
      const [count, earned] = await Promise.all([
        redisCmd('SCARD', `ref:users:${userId}`),
        redisCmd('GET', `ref:earned:${userId}`)
      ]);
      const card = buildReferralCard(userId, { count: Number(count || 0), earnedSol: Number(earned || 0) });
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
  }

  if (data.startsWith('cb:pay:')) {
    const tierId = data.split(':')[2];
    if (!TIERS[tierId]) return answerCb(token, cbQuery.id, 'Invalid plan', true);

    // Prevent admins from accidentally buying Group Pro inside their DM instead of their group!
    if (tierId === 'group_pro' && !isGroup) {
      await answerCb(token, cbQuery.id, 'Run /upgrade inside your Telegram group to link Group Pro!', true);
      return sendHtml(
        token,
        chatId,
        `🔔 <b>Group Pro must be activated inside your Telegram group</b> so we know which chat to unlock.\n\n1️⃣ Tap <b>Add Bot to Your Group</b> below.\n2️⃣ Inside your group, send <code>/upgrade</code> and tap <b>Upgrade This Group (${TIERS.group_pro.sol} SOL)</b>.`,
        {
          inline_keyboard: [
            [{ text: '➕ Pick Group Now', url: `https://t.me/${RADAR_BOT_USERNAME}?startgroup=true` }],
            [{ text: '⬅️ Back to Plans', callback_data: 'cb:menu:upgrade' }]
          ]
        }
      );
    }

    if (tierId === 'lifetime') {
      const seats = await getLifetimeSeatsRemaining();
      if (seats.remaining <= 0) {
        return answerCb(token, cbQuery.id, 'All 20 Founding Lifetime seats are sold out!', true);
      }
    }

    await answerCb(token, cbQuery.id, 'Generating exact SOL checkout invoice...');
    const [intent, solPrice] = await Promise.all([
      createPaymentIntent({ chatId, userId, tierId }),
      fetchSolPriceUsd()
    ]);
    const card = buildCheckoutCard(intent, solPrice, isGroup);
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  return answerCb(token, cbQuery.id);
}

/**
 * Handle incoming Telegram messages & slash commands
 */
export async function handleMessage(token, message) {
  const chatId = message?.chat?.id;
  const userId = message?.from?.id || chatId;
  const rawText = String(message?.text || message?.caption || '').trim();
  const isGroup = isGroupChat(message?.chat);

  if (!chatId || !rawText) return;

  const chatTitle = message?.chat?.title || '';
  const parts = rawText.split(/\s+/);
  const cmdRaw = parts[0].toLowerCase().replace(/@[a-z0-9_]+$/i, '');
  const argRest = rawText.slice(parts[0].length).trim();

  // Lightweight live telemetry tracking (1 batched Redis pipeline)
  if (cmdRaw === '/start') {
    trackRadarEvent({ userId, chatId, isGroup, chatTitle, event: 'start', meta: argRest.slice(0, 20) });
  } else if (cmdRaw === '/check' || cmdRaw === '/ca' || cmdRaw === '/scan') {
    trackRadarEvent({ userId, chatId, isGroup, chatTitle, event: 'scan', meta: argRest.slice(0, 44) });
  } else if (cmdRaw === '/buybot') {
    trackRadarEvent({ userId, chatId, isGroup, chatTitle, event: 'buybot', meta: argRest.slice(0, 44) });
  } else if (cmdRaw === '/track') {
    trackRadarEvent({ userId, chatId, isGroup, chatTitle, event: 'track', meta: argRest.slice(0, 44) });
  }

  // /admin [password] — Password-protected Telegram admin bind & live dual-app summary
  if (cmdRaw === '/admin') {
    if (argRest && !isGroup && verifyAdminPassword(argRest)) {
      await addDynamicAdmin(userId);
      return sendHtml(
        token,
        chatId,
        `🔐 <b>Admin Access Unlocked!</b>\n\nYour Telegram account (<code>${userId}</code>) is now authorized for:\n• <code>/admin</code> — Live dual-app dashboard\n• <code>/setad</code> &amp; <code>/clearad</code> — Manage sponsor footer\n• Instant SOL payment notifications\n\nWeb Command Center: <a href="https://solscavenger.com/build">solscavenger.com/build</a>`
      );
    }
    const okAdmin = await isAuthorizedAdmin(userId);
    if (!okAdmin) {
      return sendHtml(token, chatId, `🔒 Admin-only. In DM, send <code>/admin &lt;password&gt;</code> or open <a href="https://solscavenger.com/build">solscavenger.com/build</a>.`);
    }
    return sendUnifiedStatus({ token, chatId, userId });
  }

  // Check if user is answering a guided zero-command prompt (Track / Rent / Buy-Bot)
  if (!rawText.startsWith('/')) {
    const pendingMode = await redisCmd('GET', `await:input:${chatId}`);
    if (pendingMode) {
      await redisCmd('DEL', `await:input:${chatId}`);
      const addrMatch = rawText.match(BASE58_ADDR_RE);
      if (addrMatch) {
        const addr = addrMatch[1];
        if (pendingMode === 'track') {
          const label = rawText.replace(addr, '').trim();
          const res = await addTrackedWallet({ chatId, userId, wallet: addr, label });
          return sendHtml(token, chatId, res.msg, {
            inline_keyboard: [[{ text: '🎯 Open Smart Wallets', callback_data: 'cb:menu:wallets' }]]
          });
        }
        if (pendingMode === 'rent') {
          try {
            const audit = await auditSolanaWallet(addr);
            const card = buildRentBridgeCard(audit);
            return sendHtml(token, chatId, card.text, card.reply_markup);
          } catch (err) {
            return sendHtml(token, chatId, `⚠️ Rent scan failed: <code>${escapeHtml(err?.message || 'RPC busy')}</code>`);
          }
        }
        if (pendingMode === 'buybot') {
          const res = await addBuyBot({ chatId, userId, mint: addr, minBuyUsd: 15, isGroup });
          return sendHtml(token, chatId, res.msg, res.reply_markup);
        }
      }
    }
  }

  // /start [ref_<id> | ca_<mint> | sponsor | upgrade | donate]
  if (cmdRaw === '/start') {
    if (argRest.startsWith('ref_')) {
      const refId = argRest.slice(4).trim();
      if (refId && refId !== String(userId)) {
        const set = await redisCmd('SET', `ref:by:${userId}`, refId, 'NX');
        if (set === 'OK') await redisCmd('SADD', `ref:users:${refId}`, String(userId));
      }
    }
    if (argRest.startsWith('ca_')) {
      const mint = argRest.slice(3).trim();
      if (BASE58_ADDR_RE.test(mint)) {
        return runTokenScanAndSend({ token, chatId, mint, isGroup });
      }
    }
    if (argRest === 'sponsor') {
      const [sponsor, solPrice] = await Promise.all([getActiveSponsor(), fetchSolPriceUsd()]);
      const card = buildSponsorMenuCard(sponsor, solPrice);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (argRest === 'upgrade') {
      const [sub, solPrice, seats] = await Promise.all([
        getSubscription(userId),
        fetchSolPriceUsd(),
        getLifetimeSeatsRemaining()
      ]);
      const card = buildUpgradeMenuCard(sub, solPrice, seats, isGroup);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (argRest === 'donate') {
      const card = buildDonateCard(isGroup);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }

    const sub = await getSubscription(userId);
    const welcome = buildWelcomeCard(RADAR_BOT_USERNAME, sub);
    return sendPhotoHtml(token, chatId, RADAR_BANNER_URL, welcome.caption, welcome.reply_markup);
  }

  if (cmdRaw === '/help' || cmdRaw === '/guide') {
    const card = buildGuideCard();
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  if (cmdRaw === '/check' || cmdRaw === '/ca' || cmdRaw === '/scan') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) {
      return sendHtml(
        token,
        chatId,
        `🔍 Simply paste any Solana <b>Token Address (CA)</b> right here, or try our live demo:`,
        { inline_keyboard: [[{ text: '🔍 Try Live Demo ($BONK)', callback_data: `cb:demo:${DEMO_TOKEN_MINT}` }]] }
      );
    }
    return runTokenScanAndSend({ token, chatId, mint: match[1], isGroup });
  }

  if (cmdRaw === '/bundle') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendHtml(token, chatId, `🔬 Usage: <code>/bundle &lt;Token_CA&gt;</code>`);
    const allowed = await checkBundleRateLimit(userId);
    if (!allowed) {
      return sendHtml(token, chatId, `⏳ Free tier allows 1 Slot/Bundle check every 20s. Upgrade Pro (<code>${TIERS.pro_dm.sol} SOL/mo</code>) for unlimited checks!`);
    }
    const bundleAudit = await deepBundleAudit(match[1]);
    return runTokenScanAndSend({ token, chatId, mint: match[1], isGroup, tab: 'bd', bundleAudit });
  }

  if (cmdRaw === '/track') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) {
      await redisCmd('SET', `await:input:${chatId}`, 'track', 'EX', 120);
      return sendHtml(token, chatId, `🎯 Paste any public Solana wallet address you want to track (optional label after a space):`);
    }
    const wallet = match[1];
    const label = argRest.replace(wallet, '').trim();
    const res = await addTrackedWallet({ chatId, userId, wallet, label });
    return sendHtml(token, chatId, res.msg, {
      inline_keyboard: [[{ text: '🎯 Open Smart Wallets', callback_data: 'cb:menu:wallets' }]]
    });
  }

  if (cmdRaw === '/stop' || cmdRaw === '/mute' || cmdRaw === '/pause') {
    await redisCmd('SET', `alerts:paused:${chatId}`, '1');
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  if (cmdRaw === '/resume' || cmdRaw === '/unmute') {
    await redisCmd('DEL', `alerts:paused:${chatId}`);
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  if (cmdRaw === '/untrack') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendWalletsControlPanel({ token, chatId, userId });
    await untrackWallet({ chatId, wallet: match[1] });
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  if (cmdRaw === '/wallets') {
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  if (cmdRaw === '/starter') {
    const sub = await getSubscription(userId);
    const starters = getStarterWallets();
    const limit = sub.isPro ? starters.length : LIMITS.FREE_WALLETS;
    for (const s of starters.slice(0, limit)) {
      await addTrackedWallet({ chatId, userId, wallet: s.address, label: s.label });
    }
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  if (cmdRaw === '/buybot') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) {
      const card = buildBuyBotInfoCard(RADAR_BOT_USERNAME, isGroup);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    const mint = match[1];
    const minStr = argRest.replace(mint, '').trim();
    const minBuyUsd = Number(minStr) || 15;
    const res = await addBuyBot({ chatId, userId, mint, minBuyUsd, isGroup });
    return sendHtml(token, chatId, res.msg, res.reply_markup);
  }

  if (cmdRaw === '/stopbuybot') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendHtml(token, chatId, `Usage: <code>/stopbuybot &lt;Token_CA&gt;</code>`);
    await stopBuyBot({ chatId, mint: match[1] });
    return sendHtml(token, chatId, `🛑 Buy-Bot stopped for <code>${match[1]}</code>.`);
  }

  if (cmdRaw === '/rent') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) {
      const card = buildRentMenuCard();
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    try {
      const audit = await auditSolanaWallet(match[1]);
      const card = buildRentBridgeCard(audit);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    } catch (err) {
      return sendHtml(token, chatId, `⚠️ Rent scan failed: <code>${escapeHtml(err?.message || 'RPC error')}</code>`);
    }
  }

  if (cmdRaw === '/upgrade' || cmdRaw === '/pro') {
    const [sub, solPrice, seats] = await Promise.all([
      getSubscription(userId),
      fetchSolPriceUsd(),
      getLifetimeSeatsRemaining()
    ]);
    const card = buildUpgradeMenuCard(sub, solPrice, seats, isGroup);
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  if (cmdRaw === '/sponsor' || cmdRaw === '/advertise') {
    if (argRest.includes('|')) {
      return handleSponsorCopySubmission({ token, chatId, userId, argRest });
    }
    const [sponsor, solPrice] = await Promise.all([getActiveSponsor(), fetchSolPriceUsd()]);
    const card = buildSponsorMenuCard(sponsor, solPrice);
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  if (cmdRaw === '/setad') {
    return handleSponsorCopySubmission({ token, chatId, userId, argRest });
  }

  // Admin-only instant sponsor kill-switch
  if (cmdRaw === '/clearad' || cmdRaw === '/removead') {
    const okAdmin = await isAuthorizedAdmin(userId);
    if (!okAdmin) {
      return sendHtml(token, chatId, `🔒 Admin-only command.`);
    }
    await clearAllSponsors();
    return sendHtml(token, chatId, `🗑️ <b>Sponsor footer cleared immediately!</b> Slot is now open.`);
  }

  if (cmdRaw === '/donate' || cmdRaw === '/tip') {
    const card = buildDonateCard(isGroup);
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  if (cmdRaw === '/ref' || cmdRaw === '/referral') {
    const [count, earned] = await Promise.all([
      redisCmd('SCARD', `ref:users:${userId}`),
      redisCmd('GET', `ref:earned:${userId}`)
    ]);
    const card = buildReferralCard(userId, { count: Number(count || 0), earnedSol: Number(earned || 0) });
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  if (cmdRaw === '/setpayout') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendHtml(token, chatId, `Usage: <code>/setpayout &lt;your_SOL_wallet&gt;</code>`);
    await redisCmd('SET', `ref:payout:${userId}`, match[1]);
    return sendHtml(token, chatId, `✅ Partner referral payout wallet saved:\n<code>${match[1]}</code>`);
  }

  if (cmdRaw === '/verify') {
    const sigMatch = argRest.match(TX_SIG_RE);
    if (!sigMatch) return sendHtml(token, chatId, `Usage: <code>/verify &lt;Solana_TX_Signature&gt;</code>`);
    const res = await verifyTxManually(sigMatch[1], userId, token);
    return sendHtml(token, chatId, res.message);
  }

  if (cmdRaw === '/status') {
    return sendUnifiedStatus({ token, chatId, userId });
  }

  // Auto-detect bare Solana CA pasted in DMs or Groups (zero spam)
  const trimmedMatch = rawText.match(/^([1-9A-HJ-NP-Za-km-z]{32,44})$/);
  if (trimmedMatch) {
    trackRadarEvent({ userId, chatId, isGroup, chatTitle, event: 'scan', meta: trimmedMatch[1] });
    return runTokenScanAndSend({ token, chatId, mint: trimmedMatch[1], isGroup });
  }

  // In DMs: check if message contains a CA; otherwise give a friendly novice helper (never stay silent!)
  if (!isGroup) {
    if (!rawText.startsWith('/')) {
      const anyMatch = rawText.match(BASE58_ADDR_RE);
      if (anyMatch) {
        return runTokenScanAndSend({ token, chatId, mint: anyMatch[1], isGroup: false });
      }
    }
    return sendHtml(
      token,
      chatId,
      `👋 <b>Need a hand?</b>\n\nPaste any <b>Solana Token Address (CA)</b> from DexScreener or Pump.fun to scan it instantly — or tap a quick button below:`,
      {
        inline_keyboard: [
          [
            { text: '🧭 Start Here (30s Guide)', callback_data: 'cb:menu:quickstart' },
            { text: '🔍 Try Demo ($BONK)', callback_data: `cb:demo:${DEMO_TOKEN_MINT}` }
          ],
          [
            { text: '🏠 Main Menu', callback_data: 'cb:home' },
            { text: '📚 Commands', callback_data: 'cb:menu:guide' }
          ]
        ]
      }
    );
  }
}

/**
 * api/_radar/commands.js
 * Complete interactive Telegram command & inline callback router for @ScavengerRadarBot.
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
  createPaymentIntent,
  verifyTxManually,
  checkIntentOnChain
} from './payments.js';
import { syncWebhookAddresses } from './helius.js';
import {
  buildWelcomeCard,
  buildTokenScanCard,
  buildSmartWalletsMenuCard,
  buildConfluenceInfoCard,
  buildBuyBotInfoCard,
  buildRentMenuCard,
  buildGuideCard,
  buildRentBridgeCard,
  buildUpgradeMenuCard,
  buildCheckoutCard,
  buildSponsorMenuCard,
  buildDonateCard,
  buildReferralCard
} from './cards.js';
import { sendHtml, sendPhotoHtml, editHtml, answerCb, escapeHtml, shortAddr } from './telegram.js';
import { auditSolanaWallet } from '../telegram.js';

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
      `⚠️ <b>Not a recognized Solana token mint</b>`,
      `<code>${escapeHtml(mint)}</code>`,
      ``,
      `If this is a <b>wallet address</b>, tap below to check trapped SOL rent or track its trades:`
    ].join('\n');
    const kb = {
      inline_keyboard: [
        [
          { text: '🧹 Scan Wallet Rent (/rent)', callback_data: `cb:rent:${mint}` },
          { text: '🎯 Track Smart Wallet', callback_data: `cb:trk:${mint}` }
        ]
      ]
    };
    if (messageId) return editHtml(token, chatId, messageId, msg, kb);
    return sendHtml(token, chatId, msg, kb);
  }

  const card = buildTokenScanCard(scan, { tab, bundleAudit, sponsor, adFree: Boolean(sub?.adFree), isGroup });
  if (messageId) return editHtml(token, chatId, messageId, card.text, card.reply_markup);
  return sendHtml(token, chatId, card.text, card.reply_markup);
}

async function addTrackedWallet({ chatId, userId, wallet, label }) {
  if (BLOCKED_TRACK_WALLETS.has(wallet)) {
    return {
      ok: false,
      msg: `⚠️ <b>Cannot track protocol / exchange hot wallet</b> (<code>${shortAddr(wallet)}</code>).\nHigh-frequency AMM/CEX addresses generate hundreds of swaps/sec. Please track an individual trader wallet instead.`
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
    msg: `✅ <b>Tracking Smart Wallet</b>\n• <b>Label:</b> ${escapeHtml(cleanLabel)}\n• <b>Address:</b> <code>${wallet}</code>\n• <b>Slots Used:</b> <code>${current[wallet] ? count : count + 1}/${sub.maxWallets}</code>\n\n<i>Alerts filter swaps ≥ 0.5 SOL (max 1 every 15s). Pause anytime with <code>/stop</code>.</i>`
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

async function addBuyBot({ chatId, userId, mint, minBuyUsd = 15 }) {
  const sub = await getSubscription(chatId);
  const isVip = Boolean(sub?.isPro);

  if (!isVip) {
    const freeCount = Number(await redisCmd('SCARD', 'wh:buybot:free')) || 0;
    const exists = Number(await redisCmd('SISMEMBER', 'wh:buybot:free', mint)) === 1;
    if (!exists && freeCount >= LIMITS.FREE_BUYBOT_TOKENS_GLOBAL) {
      return {
        ok: false,
        msg: `⚠️ Free Buy-Bot pool is currently at capacity (<code>${LIMITS.FREE_BUYBOT_TOKENS_GLOBAL}/${LIMITS.FREE_BUYBOT_TOKENS_GLOBAL}</code>).\n\nUpgrade this group to <b>Group Pro (${TIERS.group_pro.sol} SOL/mo)</b> with <code>/upgrade</code> for an instant dedicated VIP slot.`
      };
    }
  }

  await Promise.all([
    redisCmd('SADD', `subs:t:${mint}`, String(chatId)),
    redisCmd('HSET', `cfg:t:${chatId}:${mint}`, 'minBuyUsd', String(Math.max(5, Number(minBuyUsd) || 15)), 'addedBy', String(userId))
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
      `🔔 <b>LIVE BUY-BOT ACTIVATED!</b>`,
      `• <b>Token CA:</b> <code>${mint}</code>`,
      `• <b>Min Buy Filter:</b> <code>$${Math.max(5, Number(minBuyUsd) || 15)}</code>`,
      `• <b>Tier:</b> <code>${isVip ? 'GROUP PRO (Ad-Free, Uncapped)' : 'FREE (Up to 1,500 swaps/day)'}</code>`,
      ``,
      `<i>Stop anytime with <code>/stopbuybot ${mint}</code>.</i>`
    ].join('\n')
  };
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

  if (data === 'cb:home') {
    await answerCb(token, cbQuery.id);
    const sub = await getSubscription(userId);
    const welcome = buildWelcomeCard(RADAR_BOT_USERNAME, sub);
    return sendPhotoHtml(token, chatId, RADAR_BANNER_URL, welcome.caption, welcome.reply_markup);
  }

  if (data.startsWith('cb:demo_bnd:')) {
    const mint = data.split(':')[2];
    await answerCb(token, cbQuery.id, 'Running live slot-level bundle audit on $BONK...');
    const bundleAudit = await deepBundleAudit(mint);
    return runTokenScanAndSend({ token, chatId, mint, isGroup, tab: 'bd', bundleAudit });
  }

  // 4-Tab in-place token terminal switcher: cb:tab:<ov|sf|bd|tr>:<mint>
  if (data.startsWith('cb:tab:')) {
    const [, , tab, mint] = data.split(':');
    if (tab === 'bd') {
      const sub = await getSubscription(userId);
      if (!sub.isPro) {
        const rl = await redisCmd('SET', `rl:bundle:${userId}`, '1', 'EX', 20, 'NX');
        if (rl !== 'OK') {
          return answerCb(token, cbQuery.id, 'Free tier: 1 Deep Bundle audit every 20s. Upgrade Pro (0.10 SOL/mo) for unlimited!', true);
        }
      }
      await answerCb(token, cbQuery.id, 'Running slot-level bundle & sniper audit...');
      const bundleAudit = await deepBundleAudit(mint);
      return runTokenScanAndSend({ token, chatId, mint, messageId, isGroup, tab: 'bd', bundleAudit });
    }
    await answerCb(token, cbQuery.id);
    return runTokenScanAndSend({ token, chatId, mint, messageId, isGroup, tab });
  }

  if (data.startsWith('cb:demo:') || data.startsWith('cb:ref:')) {
    const mint = data.split(':')[2];
    const isRefresh = data.startsWith('cb:ref:');
    await answerCb(token, cbQuery.id, isRefresh ? 'Refreshing live Solana data...' : 'Scanning $BONK live...');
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

  if (data.startsWith('cb:bnd:')) {
    const mint = data.split(':')[2];
    await answerCb(token, cbQuery.id, 'Running slot-level bundle & insider audit...');
    const bundleAudit = await deepBundleAudit(mint);
    return runTokenScanAndSend({ token, chatId, mint, messageId, isGroup, tab: 'bd', bundleAudit });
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
    const res = await addBuyBot({ chatId, userId, mint, minBuyUsd: 15 });
    return sendHtml(token, chatId, res.msg);
  }

  if (data.startsWith('cb:trk:')) {
    const wallet = data.split(':')[2];
    await answerCb(token, cbQuery.id, 'Adding smart wallet...');
    const res = await addTrackedWallet({ chatId, userId, wallet, label: '' });
    return sendHtml(token, chatId, res.msg);
  }

  if (data.startsWith('cb:rent:')) {
    const addr = data.split(':')[2];
    await answerCb(token, cbQuery.id, 'Inspecting empty SPL accounts read-only...');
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

  if (data === 'cb:clearw') {
    const removed = await clearAllWallets({ chatId });
    await answerCb(token, cbQuery.id, `🗑️ Cleared ${removed} wallets & paused alerts.`, true);
    return sendWalletsControlPanel({ token, chatId, userId, messageId });
  }

  if (data === 'cb:starter') {
    await answerCb(token, cbQuery.id, 'Importing curated Solana traders...');
    const sub = await getSubscription(userId);
    const starters = getStarterWallets();
    const limit = sub.isPro ? starters.length : LIMITS.FREE_WALLETS;
    for (const s of starters.slice(0, limit)) {
      await addTrackedWallet({ chatId, userId, wallet: s.address, label: s.label });
    }
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  if (data.startsWith('cb:menu:')) {
    const section = data.split(':')[2];
    await answerCb(token, cbQuery.id);
    if (section === 'wallets') {
      return sendWalletsControlPanel({ token, chatId, userId });
    }
    if (section === 'conf') {
      const sub = await getSubscription(userId);
      const card = buildConfluenceInfoCard(sub);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }
    if (section === 'buybot') {
      const card = buildBuyBotInfoCard(RADAR_BOT_USERNAME);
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
      const day = todayKeyUtc();
      const [dayEvents, smartCount, freeBbCount, sub, pausedFlag, wallets] = await Promise.all([
        redisCmd('GET', `helius:day:${day}`),
        redisCmd('SCARD', 'wh:smart'),
        redisCmd('SCARD', 'wh:buybot:free'),
        getSubscription(userId),
        redisCmd('GET', `alerts:paused:${chatId}`),
        getHash(`cfg:w:${chatId}`)
      ]);
      const msg = [
        `📊 <b>𝗦𝗖𝗔𝗩𝗘𝗡𝗚𝗘𝗥 𝗥𝗔𝗗𝗔𝗥 — 𝗠𝗬 𝗦𝗧𝗔𝗧𝗨𝗦</b>`,
        `━━━━━━━━━━━━━━━━━━━━━━`,
        `<blockquote>⚡ <b>𝗔𝗖𝗖𝗢𝗨𝗡𝗧 &amp; 𝗧𝗜𝗘𝗥</b>`,
        `▸ <b>𝗣𝗹𝗮𝗻:</b> <code>${sub.tier.toUpperCase()}</code> (Expires: <code>${sub.expiresLabel}</code>)`,
        `▸ <b>𝗦𝗺𝗮𝗿𝘁 𝗪𝗮𝗹𝗹𝗲𝘁𝘀:</b> <code>${Object.keys(wallets).length}/${sub.maxWallets}</code>`,
        `▸ <b>𝗔𝗹𝗲𝗿𝘁𝘀:</b> ${pausedFlag === '1' ? '🔕 <code>PAUSED</code>' : '🔔 <code>ACTIVE</code>'}`,
        `▸ <b>𝟯-𝗪𝗮𝗹𝗹𝗲𝘁 𝗖𝗼𝗻𝗳𝗹𝘂𝗲𝗻𝗰𝗲:</b> ${sub.isPro ? '🟢 <code>UNLOCKED</code>' : '🔒 <code>PRO ONLY</code>'}`,
        `▸ <b>𝗔𝗱-𝗙𝗿𝗲𝗲 𝗦𝗰𝗮𝗻𝘀:</b> ${sub.adFree ? '✅ <code>YES</code>' : '🆓 <code>NO</code>'}</blockquote>`,
        ``,
        `<blockquote>📡 <b>𝗡𝗘𝗧𝗪𝗢𝗥𝗞 𝗛𝗘𝗔𝗟𝗧𝗛</b>`,
        `▸ <b>𝗥𝗲𝗱𝗶𝘀:</b> ${isRedisConfigured() ? '🟢 Upstash Connected' : '🟡 Preview Mode'}`,
        `▸ <b>𝗚𝗹𝗼𝗯𝗮𝗹 𝗪𝗮𝗹𝗹𝗲𝘁𝘀 / 𝗕𝘂𝘆-𝗕𝗼𝘁𝘀:</b> <code>${Number(smartCount || 0)}</code> / <code>${Number(freeBbCount || 0)}</code>`,
        `▸ <b>𝗗𝗮𝗶𝗹𝘆 𝗘𝘃𝗲𝗻𝘁𝘀:</b> <code>${Number(dayEvents || 0)}/${LIMITS.HELIUS_DAILY_EVENT_CAP}</code></blockquote>`
      ].join('\n');
      return sendHtml(token, chatId, msg, {
        inline_keyboard: [
          [
            { text: '🎯 𝗦𝗺𝗮𝗿𝘁 𝗪𝗮𝗹𝗹𝗲𝘁𝘀', callback_data: 'cb:menu:wallets' },
            { text: '⭐ 𝗨𝗽𝗴𝗿𝗮𝗱𝗲 𝗣𝗿𝗼', callback_data: 'cb:menu:upgrade' }
          ],
          [{ text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }]
        ]
      });
    }
    if (section === 'upgrade') {
      const [sub, solPrice] = await Promise.all([getSubscription(userId), fetchSolPriceUsd()]);
      const card = buildUpgradeMenuCard(sub, solPrice);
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

  const parts = rawText.split(/\s+/);
  const cmdRaw = parts[0].toLowerCase().replace(/@[a-z0-9_]+$/i, '');
  const argRest = rawText.slice(parts[0].length).trim();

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
      const [sub, solPrice] = await Promise.all([getSubscription(userId), fetchSolPriceUsd()]);
      const card = buildUpgradeMenuCard(sub, solPrice);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    }

    const sub = await getSubscription(userId);
    const welcome = buildWelcomeCard(RADAR_BOT_USERNAME, sub);
    return sendPhotoHtml(token, chatId, RADAR_BANNER_URL, welcome.caption, welcome.reply_markup);
  }

  if (cmdRaw === '/help') {
    const card = buildGuideCard();
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  // /check <CA> or /ca <CA> or /scan <CA>
  if (cmdRaw === '/check' || cmdRaw === '/ca' || cmdRaw === '/scan') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) {
      return sendHtml(token, chatId, `🔍 Usage: <code>/check &lt;Solana_Token_CA&gt;</code>\nOr simply paste any token contract address directly.`);
    }
    return runTokenScanAndSend({ token, chatId, mint: match[1], isGroup });
  }

  // /bundle <CA>
  if (cmdRaw === '/bundle') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendHtml(token, chatId, `🔬 Usage: <code>/bundle &lt;Solana_Token_CA&gt;</code>`);
    const mint = match[1];
    const bundleAudit = await deepBundleAudit(mint);
    return runTokenScanAndSend({ token, chatId, mint, isGroup, tab: 'bd', bundleAudit });
  }

  // /track <wallet> [label]
  if (cmdRaw === '/track') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendHtml(token, chatId, `🎯 Usage: <code>/track &lt;SOL_wallet&gt; [Label]</code>`);
    const wallet = match[1];
    const label = argRest.replace(wallet, '').trim();
    const res = await addTrackedWallet({ chatId, userId, wallet, label });
    return sendHtml(token, chatId, res.msg);
  }

  // /stop or /mute — Instant kill switch for all alerts
  if (cmdRaw === '/stop' || cmdRaw === '/mute' || cmdRaw === '/pause') {
    await redisCmd('SET', `alerts:paused:${chatId}`, '1');
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  // /resume or /unmute
  if (cmdRaw === '/resume' || cmdRaw === '/unmute') {
    await redisCmd('DEL', `alerts:paused:${chatId}`);
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  // /untrack <wallet>
  if (cmdRaw === '/untrack') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendHtml(token, chatId, `Usage: <code>/untrack &lt;SOL_wallet&gt;</code>`);
    await untrackWallet({ chatId, wallet: match[1] });
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  // /wallets
  if (cmdRaw === '/wallets') {
    return sendWalletsControlPanel({ token, chatId, userId });
  }

  // /starter
  if (cmdRaw === '/starter') {
    const sub = await getSubscription(userId);
    const starters = getStarterWallets();
    const limit = sub.isPro ? starters.length : LIMITS.FREE_WALLETS;
    let added = 0;
    for (const s of starters.slice(0, limit)) {
      const r = await addTrackedWallet({ chatId, userId, wallet: s.address, label: s.label });
      if (r.ok) added++;
    }
    return sendHtml(token, chatId, `🎯 Imported <code>${added}</code> curated Solana smart wallets! Use <code>/wallets</code> to view them.`);
  }

  // /buybot <CA> [minUsd]
  if (cmdRaw === '/buybot') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendHtml(token, chatId, `🔔 Usage: <code>/buybot &lt;Token_CA&gt; [minBuyUsd]</code>\nExample: <code>/buybot ${DEMO_TOKEN_MINT} 25</code>`);
    const mint = match[1];
    const minStr = argRest.replace(mint, '').trim();
    const minBuyUsd = Number(minStr) || 15;
    const res = await addBuyBot({ chatId, userId, mint, minBuyUsd });
    return sendHtml(token, chatId, res.msg);
  }

  // /stopbuybot <CA>
  if (cmdRaw === '/stopbuybot') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendHtml(token, chatId, `Usage: <code>/stopbuybot &lt;Token_CA&gt;</code>`);
    const mint = match[1];
    await Promise.all([
      redisCmd('SREM', `subs:t:${mint}`, String(chatId)),
      redisCmd('DEL', `cfg:t:${chatId}:${mint}`)
    ]);
    invalidateCache(`subs:t:${mint}`);
    const rem = Number(await redisCmd('SCARD', `subs:t:${mint}`)) || 0;
    if (rem === 0) {
      await redisCmd('SREM', 'wh:buybot:free', mint);
      await redisCmd('SREM', 'wh:buybot:vip', mint);
      await syncWebhookAddresses('buybot_free').catch(() => {});
    }
    return sendHtml(token, chatId, `🛑 Buy-Bot stopped for <code>${mint}</code>.`);
  }

  // /rent <wallet> (Warm read-only bridge to SolScavenger.com)
  if (cmdRaw === '/rent') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendHtml(token, chatId, `🧹 Usage: <code>/rent &lt;public_SOL_wallet&gt;</code>\nInspects empty SPL accounts read-only (no wallet connect).`);
    try {
      const audit = await auditSolanaWallet(match[1]);
      const card = buildRentBridgeCard(audit);
      return sendHtml(token, chatId, card.text, card.reply_markup);
    } catch (err) {
      return sendHtml(token, chatId, `⚠️ Rent scan failed: <code>${escapeHtml(err?.message || 'RPC error')}</code>`);
    }
  }

  // /upgrade
  if (cmdRaw === '/upgrade' || cmdRaw === '/pro') {
    const [sub, solPrice] = await Promise.all([getSubscription(userId), fetchSolPriceUsd()]);
    const card = buildUpgradeMenuCard(sub, solPrice);
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  // /sponsor
  if (cmdRaw === '/sponsor' || cmdRaw === '/advertise') {
    const [sponsor, solPrice] = await Promise.all([getActiveSponsor(), fetchSolPriceUsd()]);
    const card = buildSponsorMenuCard(sponsor, solPrice);
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  // /setad <Text> | <URL> (for paid sponsor credit or admin)
  if (cmdRaw === '/setad') {
    const isAdmin = getAdminIds().has(String(userId));
    const credit = await getJson(`sponsor:credit:${userId}`);
    if (!isAdmin && !credit) {
      return sendHtml(token, chatId, `🔒 Book a sponsor slot first with <code>/sponsor</code>.`);
    }
    const [adText, adUrl] = argRest.split('|').map((s) => (s || '').trim());
    if (!adText || !adUrl || !/^https?:\/\//i.test(adUrl)) {
      return sendHtml(token, chatId, `Usage: <code>/setad $TICKER - Clean Scan | https://dexscreener.com/solana/...</code>`);
    }
    const hours = credit?.hours || 24;
    await setActiveSponsor({ text: adText.slice(0, 72), url: adUrl, durationHours: hours, bookedBy: String(userId) });
    if (credit) await redisCmd('DEL', `sponsor:credit:${userId}`);
    return sendHtml(token, chatId, `🔥 <b>Sponsor Footer Live for ${hours}h!</b>\n<a href="${escapeHtml(adUrl)}">${escapeHtml(adText.slice(0, 72))}</a>`);
  }

  // /donate or /tip
  if (cmdRaw === '/donate' || cmdRaw === '/tip') {
    const card = buildDonateCard(isGroup);
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  // /ref
  if (cmdRaw === '/ref' || cmdRaw === '/referral') {
    const [count, earned] = await Promise.all([
      redisCmd('SCARD', `ref:users:${userId}`),
      redisCmd('GET', `ref:earned:${userId}`)
    ]);
    const card = buildReferralCard(userId, { count: Number(count || 0), earnedSol: Number(earned || 0) });
    return sendHtml(token, chatId, card.text, card.reply_markup);
  }

  // /setpayout <SOL_wallet>
  if (cmdRaw === '/setpayout') {
    const match = argRest.match(BASE58_ADDR_RE);
    if (!match) return sendHtml(token, chatId, `Usage: <code>/setpayout &lt;your_SOL_wallet&gt;</code>`);
    await redisCmd('SET', `ref:payout:${userId}`, match[1]);
    return sendHtml(token, chatId, `✅ Partner referral payout wallet saved:\n<code>${match[1]}</code>`);
  }

  // /verify <tx_signature>
  if (cmdRaw === '/verify') {
    const sigMatch = argRest.match(TX_SIG_RE);
    if (!sigMatch) return sendHtml(token, chatId, `Usage: <code>/verify &lt;Solana_TX_Signature&gt;</code>`);
    const res = await verifyTxManually(sigMatch[1], userId, token);
    return sendHtml(token, chatId, res.message);
  }

  // /status (quick health & quota snapshot)
  if (cmdRaw === '/status') {
    const day = todayKeyUtc();
    const [dayEvents, smartCount, freeBbCount, sub] = await Promise.all([
      redisCmd('GET', `helius:day:${day}`),
      redisCmd('SCARD', 'wh:smart'),
      redisCmd('SCARD', 'wh:buybot:free'),
      getSubscription(userId)
    ]);
    const msg = [
      `📡 <b>SCAVENGER RADAR — SYSTEM STATUS</b>`,
      `<blockquote>• <b>State Store:</b> ${isRedisConfigured() ? '🟢 Upstash Redis Connected' : '🟡 In-Memory Preview (Add Upstash Env)'}`,
      `• <b>Plan:</b> <code>${sub.tier.toUpperCase()}</code> (${sub.expiresLabel})`,
      `• <b>Smart Wallets Monitored:</b> <code>${Number(smartCount || 0)}</code>`,
      `• <b>Free Buy-Bots Active:</b> <code>${Number(freeBbCount || 0)}/${LIMITS.FREE_BUYBOT_TOKENS_GLOBAL}</code>`,
      `• <b>Daily Webhook Events:</b> <code>${Number(dayEvents || 0)}/${LIMITS.HELIUS_DAILY_EVENT_CAP}</code></blockquote>`
    ].join('\n');
    return sendHtml(token, chatId, msg);
  }

  // Auto-detect bare Solana CA pasted in DMs (or groups ONLY if exact bare CA, zero spam)
  const trimmedMatch = rawText.match(/^([1-9A-HJ-NP-Za-km-z]{32,44})$/);
  if (trimmedMatch) {
    return runTokenScanAndSend({ token, chatId, mint: trimmedMatch[1], isGroup });
  }

  // In DMs, also catch text containing a CA
  if (!isGroup && !rawText.startsWith('/')) {
    const anyMatch = rawText.match(BASE58_ADDR_RE);
    if (anyMatch) {
      return runTokenScanAndSend({ token, chatId, mint: anyMatch[1], isGroup: false });
    }
  }
}

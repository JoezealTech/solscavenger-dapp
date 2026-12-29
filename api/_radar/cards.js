/**
 * api/_radar/cards.js
 * Cyber-Terminal 2026 UI for @ScavengerRadarBot — Novice-Friendly + Pro Power:
 * - Bold Unicode cyber headers (𝗦𝗖𝗔𝗩𝗘𝗡𝗚𝗘𝗥 𝗥𝗔𝗗𝗔𝗥) paired with crisp, accessible button & body text
 * - Clean 10-button Main Menu + dedicated 30s Beginner Quick-Start tour
 * - Plain-English safety/bundle explanations, Buy/Sell flow bar, 10-block safety meter
 * - Zero destructive alert overwrites, 2-step Clear All confirmation, 1-tap Stop Buy-Bot
 * - Native copy_text buttons (CA, Wallet, Exact SOL, Memo, Ref Link) + live Mini-App /pay QR with countdown
 */

import {
  SITE_URL,
  RADAR_BOT_USERNAME,
  SOLSCAVENGER_BOT_USERNAME,
  INTEL_CHANNEL_URL,
  TREASURY_WALLET,
  DEMO_TOKEN_MINT,
  TIERS,
  LIMITS,
  buildAffiliateButtons
} from './config.js';
import { escapeHtml, shortAddr, fmtUsd, fmtPrice, fmtPct, fmtAge } from './telegram.js';

// Bold Cyber Display Header font (used strictly on short 1-4 word titles for cyber punch + full cross-device readability)
export function cBold(str) {
  let out = '';
  for (const ch of String(str || '')) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) out += String.fromCodePoint(0x1d5d4 + (code - 65));
    else if (code >= 97 && code <= 122) out += String.fromCodePoint(0x1d5ee + (code - 97));
    else if (code >= 48 && code <= 57) out += String.fromCodePoint(0x1d7ec + (code - 48));
    else out += ch;
  }
  return out;
}

function scoreMeter(score) {
  const filled = Math.max(0, Math.min(10, Math.round(score / 10)));
  return `${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)}`;
}

function pressureBar(buys, sells) {
  const total = Number(buys || 0) + Number(sells || 0);
  if (total <= 0) return { bar: '⬜⬜⬜⬜⬜⬜⬜⬜', buyPct: 50 };
  const buyPct = Math.round((Number(buys || 0) / total) * 100);
  const g = Math.max(0, Math.min(8, Math.round((buyPct / 100) * 8)));
  return { bar: `${'🟩'.repeat(g)}${'🟥'.repeat(8 - g)}`, buyPct };
}

function dexBadge(dexId) {
  const d = String(dexId || '').toLowerCase();
  if (d.includes('pump')) return '💊 Pump';
  if (d.includes('raydium')) return '⚡ Raydium';
  if (d.includes('meteora')) return '☄️ Meteora';
  if (d.includes('orca')) return '🐋 Orca';
  return `🌐 ${escapeHtml(dexId || 'Solana')}`;
}

function whaleBuyBar(solAmount) {
  const blocks = Math.max(1, Math.min(16, Math.round(Number(solAmount || 0) * 1.5)));
  const icon = solAmount >= 10 ? '🟣' : solAmount >= 3 ? '🟢' : '🟩';
  return icon.repeat(blocks);
}

function buyerTierLabel(solAmount) {
  if (solAmount >= 20) return '🐳 MEGA WHALE';
  if (solAmount >= 5) return '🦈 WHALE BUY';
  if (solAmount >= 1.5) return '💎 SMART BUY';
  return '⚡ LIVE BUY';
}

function buildSponsorLine(sponsor) {
  if (sponsor && sponsor.text && sponsor.url) {
    return `🔥 <b>Sponsored:</b> <a href="${escapeHtml(sponsor.url)}">${escapeHtml(sponsor.text)}</a>`;
  }
  return `📡 <i>Powered by</i> <a href="https://t.me/${RADAR_BOT_USERNAME}">@${RADAR_BOT_USERNAME}</a> · 🔥 <a href="https://t.me/${RADAR_BOT_USERNAME}?start=sponsor">Book Ad (${TIERS.sponsor_24h.sol} SOL)</a>`;
}

function buildPayUrl({ amount, memo = '', label = 'Scavenger Radar', mode = 'checkout', exp = 0 }) {
  const q = new URLSearchParams({
    to: TREASURY_WALLET,
    amount: String(amount),
    label,
    mode
  });
  if (memo) q.set('memo', memo);
  if (exp) q.set('exp', String(exp));
  return `${SITE_URL}/pay?${q.toString()}`;
}

function payButton(text, url, isGroup = false) {
  return isGroup ? { text, url } : { text, web_app: { url } };
}

function buildTabBar(mint, activeTab) {
  const tab = (id, label) => ({
    text: activeTab === id ? `◈ ${label}` : label,
    callback_data: `cb:tab:${id}:${mint}`
  });
  return [
    tab('ov', '📊 Overview'),
    tab('sf', '🛡️ Safety'),
    tab('bd', '🔬 Activity'),
    tab('tr', '⚡ Trade')
  ];
}

/**
 * 1. Crisp Novice-First Cyber Main Menu (sent with /radar-banner.jpg)
 * Clean 10-button layout — obvious first actions + clear Free vs Pro tiers.
 */
export function buildWelcomeCard(botUsername = RADAR_BOT_USERNAME, subInfo = { isPro: false, tier: 'free', maxWallets: LIMITS.FREE_WALLETS }) {
  const isPro = Boolean(subInfo?.isPro);
  const tierBadge = isPro
    ? (subInfo.tier === 'lifetime' ? '👑 LIFETIME PRO' : '⭐ PRO ACTIVE')
    : '🆓 FREE TIER';

  const caption = [
    `📡 <b>${cBold('SCAVENGER RADAR')}</b>  ┃  <code>${tierBadge}</code>`,
    `<i>Solana Rug Scanner, Whale Tracker &amp; Group Buy-Bot — Zero Wallet Connect</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>⚡ <b>What You Can Do Here (100% Read-Only)</b>`,
    `🔍 <b>Scan Any Token</b> — Paste a Solana Token Address (CA) to spot rugs &amp; insiders <i>(Free)</i>`,
    `🎯 <b>Track Whales</b> — Live alerts when top wallets buy <code>0.5+ SOL</code> <i>(Free: 2 · Pro: 50)</i>`,
    `🚨 <b>3-Wallet Confluence</b> — Instant ping when 3 smart wallets buy the same coin <i>(${isPro ? 'Active' : 'Pro'})</i>`,
    `🔔 <b>Group Buy-Bot</b> — Free live buy alerts for your Solana Telegram group</blockquote>`,
    ``,
    `👇 <b>New here?</b> Tap <b>Start Here (30s Guide)</b> or paste any Solana Token Address below:`
  ].join('\n');

  const keyboard = {
    inline_keyboard: [
      [
        { text: '🧭 Start Here (30s Guide)', callback_data: 'cb:menu:quickstart' },
        { text: '🔍 Try Demo ($BONK)', callback_data: `cb:demo:${DEMO_TOKEN_MINT}` }
      ],
      [
        { text: '🎯 Smart Wallets', callback_data: 'cb:menu:wallets' },
        { text: isPro ? '🚨 Confluence ✅' : '🚨 Confluence 🔒', callback_data: 'cb:menu:conf' }
      ],
      [
        { text: '🔔 Group Buy-Bot', callback_data: 'cb:menu:buybot' },
        { text: '🧹 Check Trapped SOL', callback_data: 'cb:menu:rent' }
      ],
      [
        { text: `⭐ Pro (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:menu:upgrade' },
        { text: `🔥 Book Ad (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:menu:sponsor' }
      ],
      [
        { text: '📊 My Status & 20% Ref', callback_data: 'cb:menu:status' },
        { text: '💚 Donate / Tip', callback_data: 'cb:menu:donate' }
      ],
      [
        { text: '➕ Add Bot to Your Group', url: `https://t.me/${botUsername}?startgroup=true` }
      ]
    ]
  };

  return { caption, reply_markup: keyboard };
}

/**
 * 1B. Beginner 30-Second Quick-Start Tour (Zero Jargon!)
 */
export function buildQuickStartCard() {
  const lines = [
    `🧭 <b>${cBold('30-SECOND BEGINNER GUIDE')}</b>`,
    `<i>Never used a Solana scanner bot before? Start in 3 simple steps:</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>1️⃣ <b>Check Any Coin Before Buying (Free)</b>`,
    `Copy a Solana <b>Token Address (CA)</b> from DexScreener, Pump.fun, or X and paste it right into this chat. You'll instantly see if the dev can rug, freeze selling, or holds too much supply.</blockquote>`,
    ``,
    `<blockquote>2️⃣ <b>Follow Smart Traders Automatically</b>`,
    `Tap <b>🎯 Smart Wallets</b> to watch profitable Solana wallets. You'll get a clean alert whenever they buy <code>0.5+ SOL</code> — and you can pause alerts in 1 tap anytime.</blockquote>`,
    ``,
    `<blockquote>3️⃣ <b>Check Trapped SOL Rent (Read-Only)</b>`,
    `Every memecoin you buy and sell locks <code>~0.002 SOL</code> in an empty account. Tap <b>🧹 Check My Wallet</b> and paste your <b>public</b> address — no wallet connect needed.</blockquote>`,
    ``,
    `🛡️ <b>Safety Rule:</b> This bot is 100% read-only. Never share your seed phrase or private key anywhere.`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🔍 Try Live Demo ($BONK)', callback_data: `cb:demo:${DEMO_TOKEN_MINT}` },
          { text: '🧹 Check My Wallet', callback_data: 'cb:ask:rent' }
        ],
        [
          { text: '🎯 Open Smart Wallets', callback_data: 'cb:menu:wallets' },
          { text: '📚 All Commands', callback_data: 'cb:menu:guide' }
        ],
        [{ text: '🏠 Main Menu', callback_data: 'cb:home' }]
      ]
    }
  };
}

/**
 * 2. 4-Tab Cyber-Terminal Token Forensic Card (/check <CA>)
 * Plain-English novice explanations built right into Safety & Activity tabs.
 */
export function buildTokenScanCard(scan, { tab = 'ov', bundleAudit = null, sponsor = null, adFree = false, isGroup = false } = {}) {
  const dexUrl = `https://dexscreener.com/solana/${scan.pairAddress || scan.mint}`;
  const rugUrl = `https://rugcheck.xyz/tokens/${scan.mint}`;
  const bubbleUrl = `https://app.bubblemaps.io/sol/token/${scan.mint}`;
  const solscanUrl = `https://solscan.io/token/${scan.mint}`;

  const ch5 = scan.change5m >= 0 ? `🟢 ${fmtPct(scan.change5m)}` : `🔴 ${fmtPct(scan.change5m)}`;
  const ch1 = scan.change1h >= 0 ? `🟢 ${fmtPct(scan.change1h)}` : `🔴 ${fmtPct(scan.change1h)}`;
  const ch24 = scan.change24h >= 0 ? `🟢 ${fmtPct(scan.change24h)}` : `🔴 ${fmtPct(scan.change24h)}`;

  const mintLine = scan.mintAuth ? '🔴 Active (Dev can print more)' : '🟢 Revoked (Fixed supply)';
  const freezeLine = scan.freezeAuth ? '🔴 Active (Dev can block sells)' : '🟢 Revoked (Safe to sell)';
  const mintShort = scan.mintAuth ? '🔴 Active' : '🟢 Revoked';
  const freezeShort = scan.freezeAuth ? '🔴 Active' : '🟢 Revoked';

  const lpLine = Number.isFinite(scan.lpLockedPct)
    ? (scan.lpLockedPct >= 90 ? `🟢 ${scan.lpLockedPct.toFixed(0)}% Locked` : `🟡 ${scan.lpLockedPct.toFixed(0)}% Locked`)
    : '⚪ Unverified';
  const top10Line = Number.isFinite(scan.top10Pct)
    ? (scan.top10Pct >= 40 ? `🔴 ${scan.top10Pct.toFixed(1)}% (Concentrated)` : scan.top10Pct >= 25 ? `🟡 ${scan.top10Pct.toFixed(1)}%` : `🟢 ${scan.top10Pct.toFixed(1)}%`)
    : '⚪ N/A';
  const top10Short = Number.isFinite(scan.top10Pct)
    ? (scan.top10Pct >= 40 ? `🔴 ${scan.top10Pct.toFixed(1)}%` : scan.top10Pct >= 25 ? `🟡 ${scan.top10Pct.toFixed(1)}%` : `🟢 ${scan.top10Pct.toFixed(1)}%`)
    : '⚪ N/A';
  const insiderLine = scan.insiderNodes >= 8
    ? `🔴 ${scan.insiderNodes} linked wallets`
    : scan.insiderNodes >= 3
    ? `🟡 ${scan.insiderNodes} linked wallets`
    : `🟢 ${scan.insiderNodes} clusters`;

  const pBar = pressureBar(scan.buys24h, scan.sells24h);
  const volMcRatio = scan.marketCap > 0 ? ((scan.vol24h / scan.marketCap) * 100).toFixed(0) : '0';

  const socialLinks = [
    `<a href="${dexUrl}">📊 DexScreener</a>`,
    `<a href="${rugUrl}">🛡️ RugCheck</a>`,
    `<a href="${bubbleUrl}">🫧 Bubbles</a>`,
    `<a href="${solscanUrl}">🔎 Solscan</a>`,
    ...(scan.socials || []).map((s) => `<a href="${escapeHtml(s.url)}">${escapeHtml(s.type)}</a>`)
  ].join(' · ');

  const lines = [
    `${scan.safety.badge} <b><a href="${dexUrl}">${escapeHtml(scan.name)} ($${escapeHtml(scan.symbol)})</a></b>  ┃  ${dexBadge(scan.dexId)}`,
    `<code>${scan.mint}</code>`,
    `━━━━━━━━━━━━━━━━━━━━━━`
  ];

  if (tab === 'sf') {
    lines.push(
      `<blockquote>🛡️ <b>${cBold('SAFETY & RUG AUDIT')}</b>`,
      `<code>${scoreMeter(scan.safety.score)}</code>  <b>${scan.safety.score}/100 ${scan.safety.grade}</b>`,
      `▸ <b>Mint Auth:</b> ${mintLine}`,
      `▸ <b>Freeze Auth:</b> ${freezeLine}`,
      `▸ <b>Liquidity Lock:</b> ${lpLine}`,
      `▸ <b>Top 10 Holders:</b> ${top10Line}`,
      `▸ <b>Insider Graph:</b> ${insiderLine}`,
      `▸ <b>Token Type:</b> <code>${escapeHtml(scan.tokenProgram || 'SPL')}</code>`,
      ...(scan.safety.flags.length > 0
        ? [`⚠️ <b>Warnings:</b> <i>${escapeHtml(scan.safety.flags.join(' · '))}</i>`]
        : [`✅ <b>Result:</b> <i>No major automated rug flags found</i>`]),
      `</blockquote>`
    );
  } else if (tab === 'bd' && bundleAudit) {
    lines.push(
      `<blockquote>🔬 <b>${cBold('RECENT SLOT & INSIDER CHECK')}</b>`,
      `▸ <b>Verdict:</b> ${bundleAudit.badge} <code>${escapeHtml(bundleAudit.verdict)}</code>`,
      `▸ <b>Recent Txns Checked:</b> <code>${bundleAudit.analyzedTx}</code>`,
      `▸ <b>Peak Txns in 1 Slot:</b> <code>${bundleAudit.sameSlotPeak} txns</code>`,
      `▸ <b>Multi-Tx Slots (3+):</b> <code>${bundleAudit.bundledSlots} slots</code>`,
      `▸ <b>Linked Insider Wallets:</b> <code>${bundleAudit.insiderNodes} nodes / ${bundleAudit.insiderEdges} links</code>`,
      `💡 <i>On brand-new coins, high same-slot counts can mean coordinated snipers; on huge active coins, high traffic is normal.</i></blockquote>`
    );
  } else if (tab === 'tr') {
    lines.push(
      `<blockquote>⚡ <b>${cBold('QUICK TRADE ROUTING')}</b>`,
      `▸ <b>Price:</b> <code>${fmtPrice(scan.priceUsd)}</code>  ┃  <b>MCap:</b> <code>${fmtUsd(scan.marketCap)}</code>`,
      `▸ <b>Safety:</b> ${scan.safety.badge} <code>${scan.safety.score}/100 ${scan.safety.grade}</code>  ┃  <b>Liq:</b> <code>${fmtUsd(scan.liquidityUsd)}</code>`,
      `💡 <i>Tap Copy CA or open a partner trading app below (Axiom &amp; Terminal open referral signup with fee discounts/cashback; Trojan &amp; GMGN pre-load this token).</i></blockquote>`
    );
  } else {
    lines.push(
      `<blockquote>📊 <b>${cBold('LIVE MARKET SNAPSHOT')}</b>`,
      `▸ <b>MCap:</b> <code>${fmtUsd(scan.marketCap)}</code>  ┃  <b>Price:</b> <code>${fmtPrice(scan.priceUsd)}</code>`,
      `▸ <b>Liq:</b>  <code>${fmtUsd(scan.liquidityUsd)}</code>  ┃  <b>Age:</b>   <code>${fmtAge(scan.pairCreatedAt)}</code>`,
      `▸ <b>Vol 1h/24h:</b> <code>${fmtUsd(scan.vol1h)}</code> / <code>${fmtUsd(scan.vol24h)}</code> (<code>${volMcRatio}%</code> MC)`,
      `▸ <b>5m:</b> <code>${ch5}</code>  <b>1h:</b> <code>${ch1}</code>  <b>24h:</b> <code>${ch24}</code>`,
      `▸ <b>24h Flow:</b> ${pBar.bar} <code>${pBar.buyPct}% Buys</code> (<code>${scan.buys24h}B/${scan.sells24h}S</code>)</blockquote>`,
      ``,
      `<blockquote>🛡️ <b>${cBold('SAFETY SNAPSHOT')}</b>  <code>${scoreMeter(scan.safety.score)}</code> <b>${scan.safety.score}/100</b>`,
      `▸ <b>Mint:</b> ${mintShort} · <b>Freeze:</b> ${freezeShort} · <b>Top 10:</b> ${top10Short}`,
      `▸ <b>LP:</b> ${lpLine} · <b>Insiders:</b> ${insiderLine}</blockquote>`
    );
  }

  lines.push(``, `${socialLinks}`);

  if (!isGroup && scan.isDeadOrRugged) {
    lines.push(``);
    lines.push(`🧹 <i>Rugged or stuck in dead coins? Tap <b>Check Trapped SOL</b> in the menu to see how much SOL rent you can reclaim read-only.</i>`);
  }

  if (!adFree) {
    lines.push(``);
    lines.push(buildSponsorLine(sponsor));
  }

  const affRows = buildAffiliateButtons(scan.mint);
  const keyboardRows = [
    buildTabBar(scan.mint, tab),
    ...(tab === 'tr'
      ? [
          ...affRows,
          [
            { text: '📋 Copy Token CA', copy_text: { text: scan.mint } },
            { text: '🔔 Add Buy-Bot', callback_data: `cb:bb:${scan.mint}` }
          ]
        ]
      : [
          affRows[0],
          affRows[1],
          [
            { text: '📋 Copy CA', copy_text: { text: scan.mint } },
            { text: '🔄 Refresh', callback_data: `cb:ref:${scan.mint}` },
            { text: '🔔 Buy-Bot', callback_data: `cb:bb:${scan.mint}` }
          ]
        ])
  ];

  if (!isGroup) {
    keyboardRows.push([
      { text: '🏠 Main Menu', callback_data: 'cb:home' },
      { text: '⭐ Upgrade Pro', callback_data: 'cb:menu:upgrade' }
    ]);
  }

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboardRows } };
}

/**
 * 3. Dedicated Confluence Alpha Screen (Strict PRO Gating + Honest Sample Preview)
 */
export function buildConfluenceInfoCard(subInfo, isPaused = false) {
  const isPro = Boolean(subInfo?.isPro);
  const lines = [
    `🚨 <b>${cBold('3-WALLET CONFLUENCE')}</b>  ┃  <code>${isPro ? '🟢 UNLOCKED' : '🔒 PRO ONLY'}</code>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>⚡ <b>What Is Confluence? (Plain English)</b>`,
    `• One trader buying a coin can be luck. When <b>3 different profitable wallets</b> all buy the <i>same coin</i> within <b>5 minutes</b>, it's a high-conviction signal.`,
    `• Pro members get an instant <b>&lt;2s ping</b> straight to Telegram.</blockquote>`,
    ``,
    `<blockquote>📊 <b>ILLUSTRATIVE SAMPLE SIGNAL</b>`,
    `🚨 <b>CONFLUENCE (3 WALLETS) — $EXAMPLE</b>`,
    `▸ <b>Window:</b> <code>2m 14s</code>  ┃  <b>Entry MC:</b> <code>$62.4K</code>`,
    `▸ <b>Safety:</b> 🟢 <code>88/100 CLEAN</code>  ┃  <b>Insiders:</b> 🟢 <code>0 clusters</code></blockquote>`,
    ``,
    isPro
      ? (isPaused
          ? `🔕 <b>Pro is active, but your alerts are currently PAUSED.</b> Tap Smart Wallets to resume.`
          : `✅ <b>Your Pro Confluence alerts are ACTIVE!</b> Add smart wallets anytime under Smart Wallets.`)
      : `🔒 <b>Locked on Free Tier.</b> Unlock instant 3-Wallet Confluence + 50 smart wallets + ad-free scans for just <b><code>${TIERS.pro_dm.sol} SOL/mo</code></b>.`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        ...(isPro
          ? [[{ text: '🎯 Open Smart Wallets', callback_data: 'cb:menu:wallets' }]]
          : [
              [{ text: `⚡ Unlock Pro (${TIERS.pro_dm.sol} SOL/mo)`, callback_data: 'cb:pay:pro_dm' }],
              [{ text: `👑 Founding Lifetime (${TIERS.lifetime.sol} SOL)`, callback_data: 'cb:pay:lifetime' }]
            ]),
        [{ text: '🏠 Main Menu', callback_data: 'cb:home' }]
      ]
    }
  };
}

/**
 * 4. Dedicated Group Buy-Bot Setup Card (Clear Free vs Group Pro caps)
 */
export function buildBuyBotInfoCard(botUsername = RADAR_BOT_USERNAME, isGroup = false) {
  const lines = [
    `🔔 <b>${cBold('LIVE GROUP BUY-BOT')}</b>`,
    `<i>Real-time whale bars, market cap &amp; buyer alerts for any Solana Telegram group</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>⚡ <b>2-Step Group Setup (10 Seconds)</b>`,
    `1️⃣ Tap <b>Add Bot to Your Group</b> below and pick your Solana chat.`,
    `2️⃣ Inside that group, run:`,
    `<code>/buybot &lt;Token_CA&gt; 25</code> <i>(alerts on buys ≥ $25; min floor $5)</i></blockquote>`,
    ``,
    `<blockquote>📊 <b>Free vs Group Pro</b>`,
    `🆓 <b>Free Group:</b> Up to <code>${LIMITS.FREE_BUYBOT_DAILY_SWAP_CAP}</code> swaps/day (${LIMITS.FREE_BUYBOT_TOKENS_GLOBAL} global free slots) · subtle footer`,
    `⭐ <b>Group Pro (<code>${TIERS.group_pro.sol} SOL/mo</code>):</b> Uncapped swaps + Zero Sponsor Footers + Group Confluence</blockquote>`,
    ``,
    `<i>Note: To buy Group Pro for a specific group, run <code>/upgrade</code> inside that group chat.</i>`
  ];

  const rows = [
    [{ text: '➕ Add Bot to Your Group', url: `https://t.me/${botUsername}?startgroup=true` }],
    ...(isGroup
      ? [[{ text: `🔔 Upgrade This Group (${TIERS.group_pro.sol} SOL)`, callback_data: 'cb:pay:group_pro' }]]
      : [[{ text: '🔔 Setup Personal DM Buy-Bot', callback_data: 'cb:ask:buybot' }]]),
    [
      { text: `🔥 Book Ad (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:menu:sponsor' },
      { text: '🏠 Main Menu', callback_data: 'cb:home' }
    ]
  ];

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

/**
 * 5. Dedicated Read-Only Rent Scanner Card (Guided Zero-Command Input!)
 */
export function buildRentMenuCard() {
  const lines = [
    `🧹 <b>${cBold('READ-ONLY SOL RENT SCANNER')}</b>`,
    `<i>See how much SOL is locked in your empty token accounts — zero wallet connect</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>💎 <b>Why Is SOL Stuck?</b>`,
    `• Every Solana token you buy &amp; sell leaves an empty storage account holding <code>~0.00204 SOL</code> in refundable rent.`,
    `• Active traders often have <b>0.05 – 0.80+ SOL</b> sitting idle on-chain.</blockquote>`,
    ``,
    `👇 Tap <b>Check My Wallet</b> below to simply paste your public address, or test a sample wallet first:`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🧹 Check My Wallet (Paste)', callback_data: 'cb:ask:rent' },
          { text: '🔍 Try Sample Wallet', callback_data: 'cb:rent:vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg' }
        ],
        [
          { text: '🚀 Open SolScavenger.com', url: `${SITE_URL}/?utm_source=radar_bot&utm_medium=telegram` },
          { text: '🤖 Rent Bot', url: `https://t.me/${SOLSCAVENGER_BOT_USERNAME}` }
        ],
        [{ text: '🏠 Main Menu', callback_data: 'cb:home' }]
      ]
    }
  };
}

/**
 * 6. Unified Status & Account Card (shared by /status and cb:menu:status)
 */
export function buildStatusCard({ sub, walletCount, isPaused, isAdmin = false, adminStats = null }) {
  const lines = [
    `📊 <b>${cBold('MY ACCOUNT & STATUS')}</b>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>⚡ <b>Your Plan &amp; Limits</b>`,
    `▸ <b>Plan:</b> <code>${sub.tier.toUpperCase()}</code> (Expires: <code>${sub.expiresLabel}</code>)`,
    `▸ <b>Smart Wallets:</b> <code>${walletCount}/${sub.maxWallets}</code>`,
    `▸ <b>Live Alerts:</b> ${isPaused ? '🔕 <code>PAUSED</code>' : '🔔 <code>ACTIVE</code>'}`,
    `▸ <b>3-Wallet Confluence:</b> ${sub.isPro ? '🟢 <code>UNLOCKED</code>' : '🔒 <code>PRO ONLY</code>'}`,
    `▸ <b>Deep Bundle Check:</b> ${sub.isPro ? '🟢 <code>Unlimited</code>' : '⏳ <code>1 per 20s</code>'}`,
    `▸ <b>Ad-Free Scans:</b> ${sub.adFree ? '✅ <code>YES</code>' : '🆓 <code>Free (Sponsor Footer)</code>'}</blockquote>`
  ];

  if (isAdmin && adminStats) {
    lines.push(
      ``,
      `<blockquote>🛠️ <b>Admin System Telemetry</b>`,
      `▸ <b>State Store:</b> ${adminStats.redisOk ? '🟢 Upstash Redis' : '🟡 In-Memory'}`,
      `▸ <b>Global Wallets / Free Buy-Bots:</b> <code>${adminStats.smartCount}</code> / <code>${adminStats.freeBbCount}/${LIMITS.FREE_BUYBOT_TOKENS_GLOBAL}</code>`,
      `▸ <b>Daily Webhook Events:</b> <code>${adminStats.dayEvents}/${LIMITS.HELIUS_DAILY_EVENT_CAP}</code>`,
      `▸ <b>Founding Lifetime Sold:</b> <code>${adminStats.lifetimeSold}/20</code></blockquote>`
    );
  }

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🎯 Smart Wallets', callback_data: 'cb:menu:wallets' },
          { text: '💰 Refer & Earn 20%', callback_data: 'cb:menu:ref' }
        ],
        [
          { text: isPaused ? '🔔 Resume Alerts' : '🔕 Pause Alerts', callback_data: isPaused ? 'cb:unmute' : 'cb:mute' },
          { text: `⭐ Upgrade (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:menu:upgrade' }
        ],
        [
          { text: '📚 Command Guide', callback_data: 'cb:menu:guide' },
          { text: '🏠 Main Menu', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 7. Dedicated Guide & Commands Card
 */
export function buildGuideCard() {
  const lines = [
    `📚 <b>${cBold('COMMAND & FEATURE GUIDE')}</b>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>🔍 <b>Token &amp; Wallet Scans</b>`,
    `▸ Paste any Token Address (CA) → Instant 4-Tab Scan`,
    `▸ <code>/check &lt;CA&gt;</code> — Price, Safety, Insiders &amp; Quick Buy`,
    `▸ <code>/bundle &lt;CA&gt;</code> — Recent Slot &amp; Insider Cluster Check`,
    `▸ <code>/rent &lt;wallet&gt;</code> — Read-Only Trapped SOL Rent Check</blockquote>`,
    ``,
    `<blockquote>🎯 <b>Smart Money &amp; Buy-Bot</b>`,
    `▸ <code>/wallets</code> — Manage, Add, Remove or Pause Alerts`,
    `▸ <code>/track &lt;wallet&gt; [Name]</code> — Track a whale wallet`,
    `▸ <code>/stop</code> / <code>/resume</code> — Instant Pause or Resume alerts`,
    `▸ <code>/buybot &lt;CA&gt; [minUsd]</code> — Live Group Buy-Bot</blockquote>`,
    ``,
    `<blockquote>💎 <b>Plans, Sponsors &amp; Earnings</b>`,
    `▸ <code>/upgrade</code> — Pro (<code>${TIERS.pro_dm.sol} SOL</code>) &amp; Lifetime (<code>${TIERS.lifetime.sol} SOL</code>)`,
    `▸ <code>/sponsor</code> — Book 24h Ad Footer (<code>${TIERS.sponsor_24h.sol} SOL</code>)`,
    `▸ <code>/ref</code> — Your 20% SOL Partner Referral Link`,
    `▸ <code>/verify &lt;tx&gt;</code> — Manual SOL Payment Check</blockquote>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🧭 30s Beginner Tour', callback_data: 'cb:menu:quickstart' },
          { text: '🔍 Live Demo ($BONK)', callback_data: `cb:demo:${DEMO_TOKEN_MINT}` }
        ],
        [{ text: '🏠 Main Menu', callback_data: 'cb:home' }]
      ]
    }
  };
}

/**
 * 8. Live Group Buy-Bot Alert Card (Non-destructive cb:scan: button!)
 */
export function buildBuyAlertCard({ token, buyer, solSpent, usdSpent, tokenAmount, txSig, sponsor = null, adFree = false }) {
  const dexUrl = `https://dexscreener.com/solana/${token.pairAddress || token.mint}`;
  const txUrl = `https://solscan.io/tx/${txSig}`;
  const buyerUrl = `https://solscan.io/account/${buyer}`;

  const lines = [
    `${buyerTierLabel(solSpent)}  ┃  <b><a href="${dexUrl}">$${escapeHtml(token.symbol)}</a></b>`,
    whaleBuyBar(solSpent),
    ``,
    `<blockquote>▸ <b>Spent:</b> <code>${solSpent.toFixed(3)} SOL</code> (<code>${fmtUsd(usdSpent)}</code>)`,
    ...(tokenAmount > 0 ? [`▸ <b>Got:</b>   <code>${Number(tokenAmount).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${escapeHtml(token.symbol)}</code>`] : []),
    `▸ <b>Buyer:</b> <a href="${buyerUrl}"><code>${shortAddr(buyer)}</code></a>  ┃  <a href="${txUrl}">TX ↗</a>`,
    `▸ <b>MCap:</b>  <code>${fmtUsd(token.marketCap)}</code>  ┃  <b>Liq:</b> <code>${fmtUsd(token.liquidityUsd)}</code></blockquote>`
  ];

  if (!adFree) {
    lines.push(buildSponsorLine(sponsor));
  }

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        ...buildAffiliateButtons(token.mint),
        [
          { text: '📋 Copy CA', copy_text: { text: token.mint } },
          { text: '🔍 Scan Token', callback_data: `cb:scan:${token.mint}` }
        ]
      ]
    }
  };
}

/**
 * 9. Smart-Money Single Wallet & Multi-Wallet Confluence Alert Cards (Non-destructive buttons!)
 */
export function buildSmartWalletAlertCard({ wallet, label, side, token, solAmount, usdAmount, txSig, isConfluence = false, confluenceCount = 1, confluenceWallets = [] }) {
  const dexUrl = `https://dexscreener.com/solana/${token.pairAddress || token.mint}`;
  const txUrl = `https://solscan.io/tx/${txSig}`;
  const walletUrl = `https://solscan.io/account/${wallet}`;

  const header = isConfluence
    ? `🚨 <b>${cBold(`CONFLUENCE (${confluenceCount} WALLETS)`)}  ┃  <a href="${dexUrl}">$${escapeHtml(token.symbol)}</a></b>`
    : `${side === 'BUY' ? '🎯' : '📤'} <b>${cBold(`SMART MONEY ${side}`)}  ┃  <a href="${dexUrl}">$${escapeHtml(token.symbol)}</a></b>`;

  const lines = [
    header,
    `<code>${token.mint}</code>`,
    ``,
    `<blockquote>⚡ <b>${cBold('SIGNAL BREAKDOWN')}</b>`,
    ...(isConfluence
      ? [
          `▸ <b>Wallets (5m):</b> <code>${confluenceCount} unique smart wallets</code>`,
          `▸ <b>Latest Buy:</b> <b>${escapeHtml(label || shortAddr(wallet))}</b> (<code>${solAmount.toFixed(3)} SOL</code> / <code>${fmtUsd(usdAmount)}</code>)`
        ]
      : [
          `▸ <b>Wallet:</b> <a href="${walletUrl}"><b>${escapeHtml(label || shortAddr(wallet))}</b></a>`,
          `▸ <b>Size:</b>   <code>${solAmount.toFixed(3)} SOL</code> (<code>${fmtUsd(usdAmount)}</code>)`
        ]),
    `▸ <b>MCap:</b>   <code>${fmtUsd(token.marketCap)}</code>  ┃  <b>Liq:</b> <code>${fmtUsd(token.liquidityUsd)}</code>`,
    `▸ <b>Age:</b>    <code>${fmtAge(token.pairCreatedAt)}</code>  ┃  <a href="${txUrl}">Solscan TX ↗</a></blockquote>`
  ];

  if (isConfluence && confluenceWallets.length > 0) {
    lines.push(`<i>Cluster: ${confluenceWallets.slice(0, 5).map((w) => `<code>${shortAddr(w)}</code>`).join(' · ')}</i>`);
  }

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        ...buildAffiliateButtons(token.mint),
        [
          { text: '📋 Copy CA', copy_text: { text: token.mint } },
          { text: '🔍 Full Scan', callback_data: `cb:scan:${token.mint}` },
          { text: '🔬 Activity', callback_data: `cb:scanbd:${token.mint}` }
        ],
        [
          { text: '🔕 Pause Alerts', callback_data: 'cb:mute' },
          { text: '❌ Untrack Wallet', callback_data: `cb:untrk:${wallet}` }
        ]
      ]
    }
  };
}

/**
 * 10. Smart-Money Control Panel (Guided Add Wallet + 2-Step Clear All + Pause/Resume)
 */
export function buildSmartWalletsMenuCard({ wallets = {}, maxWallets = 2, isPaused = false, isPro = false }) {
  const entries = Object.entries(wallets);
  const statusBadge = isPaused ? '🔕 PAUSED' : '🔔 ACTIVE';

  const listLines =
    entries.length > 0
      ? entries.map(([w, lbl], i) => `▸ ${i + 1}. <b>${escapeHtml(lbl)}</b> — <code>${shortAddr(w)}</code>`)
      : ['<i>No wallets tracked yet. Tap "Track a Wallet" or "Import Top Traders" below.</i>'];

  const lines = [
    `🎯 <b>${cBold('SMART-MONEY CONTROL')}</b>  ┃  <code>${statusBadge}</code>`,
    `Plan: <code>${isPro ? '⭐ PRO' : '🆓 FREE'}</code> · Slots: <code>${entries.length}/${maxWallets}</code> · Confluence: <code>${isPro ? '✅ ON' : '🔒 PRO'}</code>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>👛 <b>Tracked Wallets</b> <i>(alerts on swaps ≥ 0.5 SOL · max 1 every 15s)</i>`,
    ...listLines,
    `</blockquote>`,
    ``,
    `💡 <i>Tap any button below — no slash commands needed. Send <code>/stop</code> anytime to silence alerts.</i>`
  ];

  const rows = [];
  for (let i = 0; i < Math.min(entries.length, 6); i += 2) {
    const row = [];
    for (let j = i; j < Math.min(i + 2, entries.length); j++) {
      const [w, lbl] = entries[j];
      row.push({ text: `❌ ${String(lbl).slice(0, 14)}`, callback_data: `cb:untrk:${w}` });
    }
    rows.push(row);
  }

  rows.push([
    { text: '➕ Track a Wallet (Paste)', callback_data: 'cb:ask:track' },
    { text: '🎯 Import Top Traders', callback_data: 'cb:starter' }
  ]);

  rows.push([
    isPaused
      ? { text: '🔔 Resume Alerts', callback_data: 'cb:unmute' }
      : { text: '🔕 Pause All Alerts', callback_data: 'cb:mute' },
    ...(entries.length > 0
      ? [{ text: '🗑️ Clear All Wallets', callback_data: 'cb:clearw' }]
      : [{ text: '🚨 About Confluence', callback_data: 'cb:menu:conf' }])
  ]);

  rows.push([
    { text: `⭐ Unlock 50 Wallets (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:menu:upgrade' },
    { text: '🏠 Main Menu', callback_data: 'cb:home' }
  ]);

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

/**
 * 11. Read-Only /rent Result Card
 */
export function buildRentBridgeCard(audit) {
  const solscanUrl = `https://solscan.io/account/${audit.address}`;
  const claimUrl = `${SITE_URL}/?wallet=${encodeURIComponent(audit.address)}&utm_source=radar_bot&utm_medium=telegram`;

  const lines = [
    `🧹 <b>${cBold('READ-ONLY RENT REPORT')}</b>`,
    `👛 <a href="${solscanUrl}"><code>${audit.address}</code></a>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>💎 <b>Verified On-Chain Balance</b>`,
    `▸ <b>Empty Accounts:</b>   <code>${audit.emptyCount}</code> (of ${audit.totalTokenAccounts} total)`,
    `▸ <b>Reclaimable SOL:</b>  <code>${audit.netSol.toFixed(4)} SOL</code> (<code>~${fmtUsd(audit.netUsd)}</code>)`,
    `▸ <b>Token Approvals:</b>  <code>${audit.approvals.length}</code>`,
    `▸ <b>0-SOL Gasless:</b>    ${audit.isGaslessEligible ? '⚡ Eligible (can claim with 0 SOL)' : 'Standard'}</blockquote>`,
    ``,
    audit.emptyCount > 0
      ? `🛡️ <i>First time? Test a burner wallet with 0.05 SOL first and verify every instruction in Phantom before signing.</i>`
      : `✅ <i>This wallet is already clean — zero empty token accounts found.</i>`
  ];

  const rows = [];
  if (audit.emptyCount > 0) {
    rows.push([{ text: `⚡ Reclaim ${audit.netSol.toFixed(4)} SOL on SolScavenger`, url: claimUrl }]);
  }
  rows.push([
    { text: '🔎 Verify on Solscan', url: solscanUrl },
    { text: '🏠 Main Menu', callback_data: 'cb:home' }
  ]);

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

/**
 * 12. Pro Upgrade & Feature Comparison Menu Card (with Real Founding Seat Counter!)
 */
export function buildUpgradeMenuCard(subInfo, solPriceUsd = 60, seats = { remaining: 20, cap: 20 }, isGroup = false) {
  const statusLine = subInfo?.isPro
    ? `✅ <b>Active Plan:</b> <code>${escapeHtml(subInfo.tier.toUpperCase())}</code> (Expires: <code>${subInfo.expiresLabel}</code>)`
    : `🆓 <b>Current Plan:</b> <code>FREE</code> (<code>${LIMITS.FREE_WALLETS}</code> wallets · Confluence 🔒)`;

  const usd = (s) => fmtUsd(s * solPriceUsd);
  const seatsLabel = seats.remaining > 0 ? `${seats.remaining}/${seats.cap} seats left` : 'SOLD OUT';

  const lines = [
    `⭐ <b>${cBold('UPGRADE TO PRO')}</b>`,
    statusLine,
    `<i>Up to 10× cheaper than Cielo ($59/mo) &amp; RayBot (0.5–3 SOL/mo).</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>⚡ <b>Pro Trader — <code>${TIERS.pro_dm.sol} SOL/mo</code> (~${usd(TIERS.pro_dm.sol)})</b>`,
    `▸ Track up to <b>${TIERS.pro_dm.maxWallets} smart wallets</b> (vs 2 Free)`,
    `▸ Unlock instant <b>&lt;2s 3-Wallet Confluence Signals</b>`,
    `▸ <b>Unlimited</b> Slot/Bundle checks (0s cooldown) + <b>Ad-Free</b> scans</blockquote>`,
    ``,
    `<blockquote>👑 <b>Founding Lifetime — <code>${TIERS.lifetime.sol} SOL</code> (~${usd(TIERS.lifetime.sol)})</b>`,
    `▸ <b>100 smart wallets FOREVER</b> · <code>${seatsLabel}</code></blockquote>`,
    ``,
    `<blockquote>🔔 <b>Group Pro Buy-Bot — <code>${TIERS.group_pro.sol} SOL/mo</code> (~${usd(TIERS.group_pro.sol)})</b>`,
    `▸ Uncapped live group buys + <b>Zero Sponsor Footers</b></blockquote>`
  ];

  const rows = [
    [{ text: `⚡ Buy Pro Monthly (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:pay:pro_dm' }],
    ...(seats.remaining > 0
      ? [[{ text: `👑 Founding Lifetime (${TIERS.lifetime.sol} SOL · ${seats.remaining} left)`, callback_data: 'cb:pay:lifetime' }]]
      : []),
    [{ text: isGroup ? `🔔 Upgrade This Group (${TIERS.group_pro.sol} SOL)` : `🔔 Group Pro (${TIERS.group_pro.sol} SOL — Run in Group)`, callback_data: 'cb:pay:group_pro' }],
    [
      { text: `🔥 Book Ad (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:menu:sponsor' },
      { text: '🏠 Main Menu', callback_data: 'cb:home' }
    ]
  ];

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

/**
 * 13. Automated On-Chain SOL Checkout Invoice Card (with Copy Memo + Expiry Countdown + Exact 6-Decimal Note!)
 */
export function buildCheckoutCard(intent, solPriceUsd = 60, isGroup = false) {
  const exactSol = (intent.lamports / 1e9).toFixed(6);
  const approxUsd = fmtUsd((intent.lamports / 1e9) * solPriceUsd);
  const expMs = (intent.createdAt || Date.now()) + 1800 * 1000;
  const payUrl = buildPayUrl({
    amount: exactSol,
    memo: intent.memo,
    label: intent.label,
    mode: 'checkout',
    exp: expMs
  });

  const lines = [
    `🧾 <b>${cBold('AUTOMATED SOL CHECKOUT')}</b>`,
    `Plan: <b>${escapeHtml(intent.label)}</b>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>💎 <b>Step 1 — Send the EXACT SOL Amount</b>`,
    `▸ <b>Exact Amount:</b> <code>${exactSol}</code> SOL (<code>~${approxUsd}</code>)`,
    `▸ <b>Treasury Wallet:</b>`,
    `<code>${TREASURY_WALLET}</code>`,
    `▸ <b>Memo (Optional):</b> <code>${intent.memo}</code>`,
    `💡 <i>Why the extra decimals? Those tiny digits auto-match your order so you don't need to wait for support!</i></blockquote>`,
    ``,
    `<blockquote>⚡ <b>Step 2 — Instant Activation</b>`,
    `▸ Unlocks automatically in <b>5–15s</b>, OR tap <b>"✅ I've Paid — Check Now"</b> right below.</blockquote>`,
    ``,
    `<i>⏱️ Expires in 30 minutes · 100% direct SOL transfer (zero wallet connect).</i>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [payButton(`⚡ Open QR / Pay ${exactSol} SOL`, payUrl, isGroup)],
        [
          { text: '📋 Copy Wallet', copy_text: { text: TREASURY_WALLET } },
          { text: `📋 Copy ${exactSol}`, copy_text: { text: exactSol } }
        ],
        [
          { text: `📋 Copy Memo (${intent.memo})`, copy_text: { text: intent.memo } }
        ],
        [{ text: "✅ I've Paid — Check Now", callback_data: `cb:chkpay:${intent.id}` }],
        [
          { text: '🔎 Solscan', url: `https://solscan.io/account/${TREASURY_WALLET}` },
          { text: '⬅️ Plans', callback_data: 'cb:menu:upgrade' },
          { text: '🏠 Menu', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 14. B2B Clean-Token Sponsor Footer Booking Card
 */
export function buildSponsorMenuCard(activeSponsor, solPriceUsd = 60) {
  const usd = (s) => fmtUsd(s * solPriceUsd);
  const lines = [
    `🔥 <b>${cBold('BOOK A SPONSOR AD SLOT')}</b>`,
    `<i>Reach active Solana traders inside /check scans &amp; group alerts — 50× cheaper than DexScreener ($299).</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>📊 <b>Exclusive Packages (1 Sponsor Active at a Time)</b>`,
    `▸ 🔥 <b>24h Founding Slot:</b> <code>${TIERS.sponsor_24h.sol} SOL</code> (~${usd(TIERS.sponsor_24h.sol)})`,
    `▸ 🚀 <b>72h Featured Pack:</b> <code>${TIERS.sponsor_72h.sol} SOL</code> (~${usd(TIERS.sponsor_72h.sol)})</blockquote>`,
    ``,
    `<blockquote>🛡️ <b>How It Works</b>`,
    `1️⃣ Tap a package below and pay straight in SOL.`,
    `2️⃣ Once confirmed, send your ad line (HTTPS link required):`,
    `<code>/setad $TICKER - Clean Scan | https://dexscreener.com/...</code></blockquote>`,
    ``,
    activeSponsor
      ? `🟡 <b>Currently Live:</b> ${escapeHtml(activeSponsor.text)} <i>(new bookings queue right after!)</i>`
      : `🟢 <b>Status:</b> Slot is <b>OPEN NOW</b> for immediate placement!`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: `🔥 Book 24h Slot (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:pay:sponsor_24h' }],
        [{ text: `🚀 Book 72h Pack (${TIERS.sponsor_72h.sol} SOL)`, callback_data: 'cb:pay:sponsor_72h' }],
        [
          { text: '📢 Intel Feed', url: INTEL_CHANNEL_URL },
          { text: '🏠 Main Menu', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 15. Donate / Tip Card
 */
export function buildDonateCard(isGroup = false) {
  const lines = [
    `💚 <b>${cBold('SUPPORT SCAVENGER RADAR')}</b>`,
    `<i>Help keep our free Solana scanners &amp; RPC nodes fast for everyone.</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>💎 <b>Public SOL / USDC Treasury Address</b>`,
    `<code>${TREASURY_WALLET}</code>`,
    ``,
    `▸ Tap <b>Copy Treasury Address</b> or pick a quick Solana Pay QR preset below.`,
    `▸ 100% non-custodial public receiving wallet only.</blockquote>`
  ];

  const tipBtn = (amt) =>
    payButton(
      `💚 Tip ${amt} SOL`,
      buildPayUrl({ amount: amt, label: `Tip ${amt} SOL`, mode: 'donate' }),
      isGroup
    );

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: '📋 Copy Treasury Address', copy_text: { text: TREASURY_WALLET } }],
        [tipBtn('0.02'), tipBtn('0.05')],
        [tipBtn('0.10'), tipBtn('0.25')],
        [
          { text: '🔎 Verify on Solscan', url: `https://solscan.io/account/${TREASURY_WALLET}` },
          { text: '🏠 Main Menu', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 16. Partner / Caller 20% Instant SOL Referral Dashboard
 */
export function buildReferralCard(userId, stats = { count: 0, earnedSol: 0 }, botUsername = RADAR_BOT_USERNAME) {
  const refLink = `https://t.me/${botUsername}?start=ref_${userId}`;
  const proKickback = (TIERS.pro_dm.sol * (LIMITS.REFERRAL_SPLIT_PCT / 100)).toFixed(3);
  const lifeKickback = (TIERS.lifetime.sol * (LIMITS.REFERRAL_SPLIT_PCT / 100)).toFixed(3);

  const lines = [
    `💰 <b>${cBold(`PARTNER REFERRALS (${LIMITS.REFERRAL_SPLIT_PCT}%)`)}</b>`,
    `<i>Earn <b>${LIMITS.REFERRAL_SPLIT_PCT}% SOL</b> on every Pro, Group Pro, Lifetime, or Sponsor upgrade from your link.</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>🔗 <b>Your Personal Link</b>`,
    `<code>${refLink}</code>`,
    ``,
    `▸ 👥 <b>Referred Users:</b> <code>${stats.count}</code>`,
    `▸ 💎 <b>Earned SOL:</b>     <code>${Number(stats.earnedSol || 0).toFixed(4)} SOL</code>`,
    `▸ ⚡ <b>Rewards:</b> <code>${proKickback} SOL</code>/Pro · <code>${lifeKickback} SOL</code>/Lifetime`,
    `▸ 📅 <b>Payouts:</b> Sent weekly on-chain (min <code>0.05 SOL</code>)</blockquote>`,
    ``,
    `👛 Set payout wallet: <code>/setpayout &lt;SOL_wallet&gt;</code>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: '📋 Copy Referral Link', copy_text: { text: refLink } }],
        [{ text: '📤 Share on Telegram', url: `https://t.me/share/url?url=${encodeURIComponent(refLink)}&text=${encodeURIComponent('Free real-time Solana rug, insider & whale scanner on Telegram (zero wallet connect):')}` }],
        [
          { text: '⭐ Pro Plans', callback_data: 'cb:menu:upgrade' },
          { text: '🏠 Main Menu', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

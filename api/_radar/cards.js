/**
 * api/_radar/cards.js
 * Next-Level 2026 Terminal-Grade Telegram UI (Trojan + GMGN + Phanes + Bot API copy_text + Mini-App Checkout).
 * - Zero invalid `solana:` button URLs (100% compliant HTTPS / Telegram Mini App / native copy_text!)
 * - In-place 4-tab token terminal (Overview | Safety | Bundle | Trade) — zero chat spam!
 * - Buy/Sell pressure bars, 10-block safety meters, whale bars & instant 1-tap clipboard copy buttons.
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
  return `📡 <i>Powered by</i> <a href="https://t.me/${RADAR_BOT_USERNAME}">@${RADAR_BOT_USERNAME}</a> · <a href="https://t.me/${RADAR_BOT_USERNAME}?start=sponsor">Book Ad (${TIERS.sponsor_24h.sol} SOL)</a>`;
}

function buildPayUrl({ amount, memo = '', label = 'Scavenger Radar', mode = 'checkout' }) {
  const q = new URLSearchParams({
    to: TREASURY_WALLET,
    amount: String(amount),
    label,
    mode
  });
  if (memo) q.set('memo', memo);
  return `${SITE_URL}/pay?${q.toString()}`;
}

function payButton(text, url, isGroup = false) {
  // Telegram Mini App slide-up checkout in DMs; standard HTTPS checkout link in Groups
  return isGroup ? { text, url } : { text, web_app: { url } };
}

function buildTabBar(mint, activeTab) {
  const tab = (id, label) => ({
    text: activeTab === id ? `● ${label}` : label,
    callback_data: `cb:tab:${id}:${mint}`
  });
  return [
    tab('ov', '📊 Overview'),
    tab('sf', '🛡️ Safety'),
    tab('bd', '🔬 Bundle'),
    tab('tr', '⚡ Trade')
  ];
}

/**
 * 1. Branded Visual Welcome Dashboard (sent with /radar-banner.jpg)
 */
export function buildWelcomeCard(botUsername = RADAR_BOT_USERNAME, isPro = false) {
  const tierTag = isPro ? '⭐ PRO ACTIVE' : 'FREE TIER';
  const caption = [
    `📡 <b>SCAVENGER RADAR</b>  ·  <code>${tierTag}</code>`,
    `<i>Real-Time Solana Terminal · Zero Custody · No Private Keys</i>`,
    ``,
    `<blockquote><b>⚡ Interactive Terminal Capabilities</b>`,
    `• <b>Paste any Token CA</b> → 4-Tab Forensic, Safety &amp; Bundle Card`,
    `• <b>Smart-Money Radar</b> → Live whale swaps &amp; 3-wallet confluence`,
    `• <b>Free Group Buy-Bot</b> → Live whale-bar alerts for communities`,
    `• <b>Read-Only Rent Check</b> → Inspect trapped SOL via <code>/rent</code></blockquote>`,
    ``,
    `<b>Quick Pricing (5×–10× Lower Than Cielo &amp; RayBot)</b>`,
    `⭐ Pro: <code>${TIERS.pro_dm.sol} SOL/mo</code> · 👑 Lifetime: <code>${TIERS.lifetime.sol} SOL</code> · 🔥 24h Ad: <code>${TIERS.sponsor_24h.sol} SOL</code>`,
    ``,
    `<i>Paste any Solana CA below or tap a button to explore.</i>`
  ].join('\n');

  const keyboard = {
    inline_keyboard: [
      [
        { text: '🔍 Live Demo ($BONK)', callback_data: `cb:demo:${DEMO_TOKEN_MINT}` },
        { text: '🎯 Smart Wallets', callback_data: 'cb:menu:wallets' }
      ],
      [
        { text: `⭐ Buy Pro (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:menu:upgrade' },
        { text: `🔥 Book Ad (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:menu:sponsor' }
      ],
      [
        { text: '💰 Refer & Earn 20%', callback_data: 'cb:menu:ref' },
        { text: '💚 Donate / Tip SOL', callback_data: 'cb:menu:donate' }
      ],
      [
        { text: '➕ Add to Group', url: `https://t.me/${botUsername}?startgroup=true` },
        { text: '🧹 Rent Bot', url: `https://t.me/${SOLSCAVENGER_BOT_USERNAME}` }
      ]
    ]
  };

  return { caption, reply_markup: keyboard };
}

/**
 * 2. Next-Level 4-Tab Interactive Token Terminal (/check <CA>)
 * Tabs: 'ov' (Overview), 'sf' (Safety), 'bd' (Bundle), 'tr' (Trade)
 */
export function buildTokenScanCard(scan, { tab = 'ov', bundleAudit = null, sponsor = null, adFree = false, isGroup = false } = {}) {
  const dexUrl = `https://dexscreener.com/solana/${scan.pairAddress || scan.mint}`;
  const rugUrl = `https://rugcheck.xyz/tokens/${scan.mint}`;
  const bubbleUrl = `https://app.bubblemaps.io/sol/token/${scan.mint}`;
  const solscanUrl = `https://solscan.io/token/${scan.mint}`;

  const ch5 = scan.change5m >= 0 ? `🟢 ${fmtPct(scan.change5m)}` : `🔴 ${fmtPct(scan.change5m)}`;
  const ch1 = scan.change1h >= 0 ? `🟢 ${fmtPct(scan.change1h)}` : `🔴 ${fmtPct(scan.change1h)}`;
  const ch24 = scan.change24h >= 0 ? `🟢 ${fmtPct(scan.change24h)}` : `🔴 ${fmtPct(scan.change24h)}`;

  const mintLine = scan.mintAuth ? '🔴 Active' : '🟢 Revoked';
  const freezeLine = scan.freezeAuth ? '🔴 Active' : '🟢 Revoked';
  const lpLine = Number.isFinite(scan.lpLockedPct)
    ? (scan.lpLockedPct >= 90 ? `🟢 ${scan.lpLockedPct.toFixed(0)}% Locked` : `🟡 ${scan.lpLockedPct.toFixed(0)}% Locked`)
    : '⚪ Unverified';
  const top10Line = Number.isFinite(scan.top10Pct)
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
    `<a href="${dexUrl}">DexScreener</a>`,
    `<a href="${rugUrl}">RugCheck</a>`,
    `<a href="${bubbleUrl}">Bubblemaps</a>`,
    `<a href="${solscanUrl}">Solscan</a>`,
    ...(scan.socials || []).map((s) => `<a href="${escapeHtml(s.url)}">${escapeHtml(s.type)}</a>`)
  ].join(' · ');

  const lines = [
    `${scan.safety.badge} <b><a href="${dexUrl}">${escapeHtml(scan.name)} ($${escapeHtml(scan.symbol)})</a></b>  ·  ${dexBadge(scan.dexId)}`,
    `<code>${scan.mint}</code>`,
    ``
  ];

  if (tab === 'sf') {
    lines.push(
      `<blockquote><b>🛡️ DEEP FORENSIC &amp; HOLDER AUDIT</b>`,
      `<code>${scoreMeter(scan.safety.score)}</code>  <b>${scan.safety.score}/100 ${scan.safety.grade}</b>`,
      `• <b>Mint Auth:</b>   ${mintLine}`,
      `• <b>Freeze Auth:</b> ${freezeLine}`,
      `• <b>LP Status:</b>   ${lpLine}`,
      `• <b>Top 10 Hold:</b> ${top10Line}`,
      `• <b>Insiders:</b>    ${insiderLine}`,
      `• <b>Program:</b>     <code>${escapeHtml(scan.tokenProgram || 'SPL')}</code>`,
      ...(scan.safety.flags.length > 0
        ? [`• <b>Alerts:</b> <i>${escapeHtml(scan.safety.flags.join(' · '))}</i>`]
        : [`• <b>Alerts:</b> <i>✅ Clean — zero automated danger flags</i>`]),
      `</blockquote>`
    );
  } else if (tab === 'bd' && bundleAudit) {
    lines.push(
      `<blockquote><b>🔬 SLOT-LEVEL BUNDLE &amp; SNIPER AUDIT</b>`,
      `• <b>Verdict:</b>       ${bundleAudit.badge} <code>${escapeHtml(bundleAudit.verdict)}</code>`,
      `• <b>Sampled Txns:</b>  <code>${bundleAudit.analyzedTx}</code>`,
      `• <b>Same-Slot Peak:</b> <code>${bundleAudit.sameSlotPeak} txns</code>`,
      `• <b>Bundled Slots:</b>  <code>${bundleAudit.bundledSlots} slots (3+ buys)</code>`,
      `• <b>Insider Graph:</b>  <code>${bundleAudit.insiderNodes} nodes / ${bundleAudit.insiderEdges} links</code>`,
      `<i>Same-slot peaks of 5+ txns often signal Jito bundle launches.</i></blockquote>`
    );
  } else if (tab === 'tr') {
    lines.push(
      `<blockquote><b>⚡ ONE-TAP ZERO-CUSTODY EXECUTION</b>`,
      `• <b>Price:</b> <code>${fmtPrice(scan.priceUsd)}</code>  |  <b>MCap:</b> <code>${fmtUsd(scan.marketCap)}</code>`,
      `• <b>Safety:</b> ${scan.safety.badge} <code>${scan.safety.score}/100 ${scan.safety.grade}</code>  |  <b>Liq:</b> <code>${fmtUsd(scan.liquidityUsd)}</code>`,
      `• Tap <b>Copy CA</b> below or trade via your preferred terminal with fee discounts/cashback:</blockquote>`
    );
  } else {
    // Default 'ov' — High-impact Overview Terminal
    lines.push(
      `<blockquote><b>📊 LIVE MARKET TERMINAL</b>`,
      `• <b>MCap:</b> <code>${fmtUsd(scan.marketCap)}</code>  |  <b>Price:</b> <code>${fmtPrice(scan.priceUsd)}</code>`,
      `• <b>Liq:</b>  <code>${fmtUsd(scan.liquidityUsd)}</code>  |  <b>Age:</b>   <code>${fmtAge(scan.pairCreatedAt)}</code>`,
      `• <b>Vol 1h/24h:</b> <code>${fmtUsd(scan.vol1h)}</code> / <code>${fmtUsd(scan.vol24h)}</code> (<code>${volMcRatio}%</code> MC)`,
      `• <b>5m:</b> <code>${ch5}</code>  <b>1h:</b> <code>${ch1}</code>  <b>24h:</b> <code>${ch24}</code>`,
      `• <b>24h Flow:</b> ${pBar.bar} <code>${pBar.buyPct}% B</code> (<code>${scan.buys24h}B/${scan.sells24h}S</code>)</blockquote>`,
      ``,
      `<blockquote><b>🛡️ SAFETY SNAPSHOT</b>  <code>${scoreMeter(scan.safety.score)}</code> <b>${scan.safety.score}/100</b>`,
      `• <b>Mint:</b> ${mintLine} · <b>Freeze:</b> ${freezeLine} · <b>Top 10:</b> ${top10Line}`,
      `• <b>LP:</b> ${lpLine} · <b>Insiders:</b> ${insiderLine}</blockquote>`
    );
  }

  lines.push(``, `🔗 ${socialLinks}`);

  if (!isGroup && scan.isDeadOrRugged) {
    lines.push(``);
    lines.push(`🧹 <i>Caught in dead tokens? Check trapped SOL rent read-only with <code>/rent &lt;wallet&gt;</code>.</i>`);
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
            { text: '📋 Copy CA', copy_text: { text: scan.mint } },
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
      { text: '🏠 Menu', callback_data: 'cb:home' },
      { text: '🧹 Rent Check', url: `https://t.me/${SOLSCAVENGER_BOT_USERNAME}` }
    ]);
  }

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboardRows } };
}

/**
 * 3. Live Group Buy-Bot Alert Card
 */
export function buildBuyAlertCard({ token, buyer, solSpent, usdSpent, tokenAmount, txSig, sponsor = null, adFree = false }) {
  const dexUrl = `https://dexscreener.com/solana/${token.pairAddress || token.mint}`;
  const txUrl = `https://solscan.io/tx/${txSig}`;
  const buyerUrl = `https://solscan.io/account/${buyer}`;

  const lines = [
    `${buyerTierLabel(solSpent)} — <b><a href="${dexUrl}">$${escapeHtml(token.symbol)}</a></b>`,
    whaleBuyBar(solSpent),
    ``,
    `<blockquote>• <b>Spent:</b> <code>${solSpent.toFixed(3)} SOL</code> (<code>${fmtUsd(usdSpent)}</code>)`,
    ...(tokenAmount > 0 ? [`• <b>Got:</b>   <code>${Number(tokenAmount).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${escapeHtml(token.symbol)}</code>`] : []),
    `• <b>Buyer:</b> <a href="${buyerUrl}"><code>${shortAddr(buyer)}</code></a>  |  <a href="${txUrl}">TX ↗</a>`,
    `• <b>MCap:</b>  <code>${fmtUsd(token.marketCap)}</code>  |  <b>Liq:</b> <code>${fmtUsd(token.liquidityUsd)}</code></blockquote>`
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
          { text: '🔍 Scan Token', callback_data: `cb:ref:${token.mint}` }
        ]
      ]
    }
  };
}

/**
 * 4. Smart-Money Single Wallet & Multi-Wallet Confluence Alert Cards
 */
export function buildSmartWalletAlertCard({ wallet, label, side, token, solAmount, usdAmount, txSig, isConfluence = false, confluenceCount = 1, confluenceWallets = [] }) {
  const dexUrl = `https://dexscreener.com/solana/${token.pairAddress || token.mint}`;
  const txUrl = `https://solscan.io/tx/${txSig}`;
  const walletUrl = `https://solscan.io/account/${wallet}`;

  const header = isConfluence
    ? `🚨 <b>CONFLUENCE SIGNAL (${confluenceCount} SMART WALLETS) — <a href="${dexUrl}">$${escapeHtml(token.symbol)}</a></b>`
    : `${side === 'BUY' ? '🎯' : '📤'} <b>SMART MONEY ${side} — <a href="${dexUrl}">$${escapeHtml(token.symbol)}</a></b>`;

  const lines = [
    header,
    `<code>${token.mint}</code>`,
    ``,
    `<blockquote><b>⚡ Signal Breakdown</b>`,
    ...(isConfluence
      ? [
          `• <b>Wallets in 5m Window:</b> <code>${confluenceCount} unique tracked wallets</code>`,
          `• <b>Latest Trigger:</b> <b>${escapeHtml(label || shortAddr(wallet))}</b> (<code>${solAmount.toFixed(3)} SOL</code> / <code>${fmtUsd(usdAmount)}</code>)`
        ]
      : [
          `• <b>Wallet:</b> <a href="${walletUrl}"><b>${escapeHtml(label || shortAddr(wallet))}</b></a>`,
          `• <b>Size:</b>   <code>${solAmount.toFixed(3)} SOL</code> (<code>${fmtUsd(usdAmount)}</code>)`
        ]),
    `• <b>MCap:</b>   <code>${fmtUsd(token.marketCap)}</code>  |  <b>Liq:</b> <code>${fmtUsd(token.liquidityUsd)}</code>`,
    `• <b>Age:</b>    <code>${fmtAge(token.pairCreatedAt)}</code>  |  <a href="${txUrl}">Solscan TX ↗</a></blockquote>`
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
          { text: '🔍 Full Scan', callback_data: `cb:ref:${token.mint}` },
          { text: '🔬 Bundle', callback_data: `cb:tab:bd:${token.mint}` }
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
 * 4B. Smart-Money Control Panel (Manage, Pause, Resume, Untrack, Clear All)
 */
export function buildSmartWalletsMenuCard({ wallets = {}, maxWallets = 2, isPaused = false, isPro = false }) {
  const entries = Object.entries(wallets);
  const statusBadge = isPaused ? '🔕 PAUSED' : '🔔 ACTIVE';

  const listLines =
    entries.length > 0
      ? entries.map(([w, lbl], i) => `${i + 1}. <b>${escapeHtml(lbl)}</b> — <code>${shortAddr(w)}</code>`)
      : ['<i>No smart wallets tracked yet.</i>'];

  const lines = [
    `🎯 <b>SMART-MONEY CONTROL PANEL</b>  ·  <code>${statusBadge}</code>`,
    `Slots Used: <code>${entries.length}/${maxWallets}</code> (${isPro ? 'PRO' : 'FREE'} · min alert: <code>0.5+ SOL</code>)`,
    ``,
    `<blockquote><b>Tracked Wallets</b>`,
    ...listLines,
    `</blockquote>`,
    ``,
    `<i>Add custom wallet: <code>/track &lt;SOL_wallet&gt; [Label]</code></i>`,
    `<i>Instant stop anytime: <code>/stop</code> or tap <b>Pause Alerts</b> below.</i>`
  ];

  const rows = [];

  // Per-wallet 1-tap remove buttons (up to 6 shown cleanly)
  for (let i = 0; i < Math.min(entries.length, 6); i += 2) {
    const row = [];
    for (let j = i; j < Math.min(i + 2, entries.length); j++) {
      const [w, lbl] = entries[j];
      row.push({ text: `❌ ${String(lbl).slice(0, 14)}`, callback_data: `cb:untrk:${w}` });
    }
    rows.push(row);
  }

  rows.push([
    isPaused
      ? { text: '🔔 Resume Alerts', callback_data: 'cb:unmute' }
      : { text: '🔕 Pause All Alerts', callback_data: 'cb:mute' },
    entries.length > 0
      ? { text: '🗑️ Clear All Wallets', callback_data: 'cb:clearw' }
      : { text: '🎯 Import Top Traders', callback_data: 'cb:starter' }
  ]);

  if (entries.length > 0 && entries.length < maxWallets) {
    rows.push([{ text: '🎯 Import Curated Traders', callback_data: 'cb:starter' }]);
  }

  rows.push([
    { text: `⭐ Unlock 50 Wallets (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:menu:upgrade' },
    { text: '🏠 Main Menu', callback_data: 'cb:home' }
  ]);

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

/**
 * 5. Read-Only /rent Card (Warm Handoff to SolScavenger.com)
 */
export function buildRentBridgeCard(audit) {
  const solscanUrl = `https://solscan.io/account/${audit.address}`;
  const claimUrl = `${SITE_URL}/?wallet=${encodeURIComponent(audit.address)}&utm_source=radar_bot&utm_medium=telegram`;

  const lines = [
    `🧹 <b>READ-ONLY SOL RENT INSPECTION</b>`,
    `👛 <a href="${solscanUrl}"><code>${audit.address}</code></a>`,
    ``,
    `<blockquote><b>💎 Verified On-Chain Balance</b>`,
    `• <b>Empty Token Accounts:</b> <code>${audit.emptyCount}</code> (of ${audit.totalTokenAccounts} total)`,
    `• <b>Net Reclaimable SOL:</b>  <code>${audit.netSol.toFixed(4)} SOL</code> (<code>~${fmtUsd(audit.netUsd)}</code>)`,
    `• <b>Active Delegate Approvals:</b> <code>${audit.approvals.length}</code>`,
    `• <b>0-SOL Gasless Eligible:</b> ${audit.isGaslessEligible ? '⚡ Yes' : 'Standard'}</blockquote>`,
    ``,
    audit.emptyCount > 0
      ? `<i>First time? Test with a burner wallet holding 0.05 SOL first and verify every instruction in Phantom/Solflare before signing.</i>`
      : `✅ <i>This wallet is already clean — zero empty token accounts detected.</i>`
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
 * 6. Pro Upgrade / Undercut Pricing Menu Card
 */
export function buildUpgradeMenuCard(subInfo, solPriceUsd = 60) {
  const statusLine = subInfo?.isPro
    ? `✅ <b>Active Plan:</b> <code>${escapeHtml(subInfo.tier.toUpperCase())}</code> (Expires: <code>${subInfo.expiresLabel}</code>)`
    : `🆓 <b>Current Plan:</b> <code>FREE</code> (${LIMITS.FREE_WALLETS} wallets · standard scans)`;

  const usd = (s) => fmtUsd(s * solPriceUsd);

  const lines = [
    `⭐ <b>SCAVENGER RADAR — PRO &amp; GROUP PLANS</b>`,
    statusLine,
    `<i>Up to 10× cheaper than Cielo (\$59/mo) &amp; RayBot (0.5–3 SOL/mo).</i>`,
    ``,
    `<blockquote><b>⚡ Pro Trader — <code>${TIERS.pro_dm.sol} SOL/mo</code> (~${usd(TIERS.pro_dm.sol)})</b>`,
    `• Track up to <b>${TIERS.pro_dm.maxWallets} smart wallets</b> in real time`,
    `• Instant <b>&lt;2s 3-Wallet Confluence Signals</b>`,
    `• Ad-free scans + unlimited Deep Bundle audits</blockquote>`,
    ``,
    `<blockquote><b>👑 Founding Lifetime Pass — <code>${TIERS.lifetime.sol} SOL</code> (~${usd(TIERS.lifetime.sol)})</b>`,
    `• Strictly capped at <b>20 Founding seats</b> (100 wallets forever)</blockquote>`,
    ``,
    `<blockquote><b>🔔 Group Pro Buy-Bot — <code>${TIERS.group_pro.sol} SOL/mo</code> (~${usd(TIERS.group_pro.sol)})</b>`,
    `• Uncapped live group Buy-Bot + <b>zero sponsor footers</b></blockquote>`,
    ``,
    `<i>100% direct SOL checkout — auto-activates in seconds.</i>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: `⚡ Buy Pro Monthly (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:pay:pro_dm' }],
        [{ text: `👑 Founding Lifetime (${TIERS.lifetime.sol} SOL)`, callback_data: 'cb:pay:lifetime' }],
        [{ text: `🔔 Group Pro Buy-Bot (${TIERS.group_pro.sol} SOL)`, callback_data: 'cb:pay:group_pro' }],
        [
          { text: `🔥 Book Ad (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:menu:sponsor' },
          { text: '🏠 Main Menu', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 7. Automated On-Chain SOL Checkout Invoice Card (100% Telegram-Valid Mini-App + copy_text + Instant Check!)
 */
export function buildCheckoutCard(intent, solPriceUsd = 60, isGroup = false) {
  const exactSol = (intent.lamports / 1e9).toFixed(6);
  const approxUsd = fmtUsd((intent.lamports / 1e9) * solPriceUsd);
  const payUrl = buildPayUrl({
    amount: exactSol,
    memo: intent.memo,
    label: intent.label,
    mode: 'checkout'
  });

  const lines = [
    `🧾 <b>AUTOMATED SOL CHECKOUT</b>`,
    `Plan: <b>${escapeHtml(intent.label)}</b>`,
    ``,
    `<blockquote><b>Step 1 — Send EXACT SOL Amount</b>`,
    `• <b>Exact Amount:</b> <code>${exactSol}</code> SOL (<code>~${approxUsd}</code>)`,
    `• <b>Treasury Wallet:</b>`,
    `<code>${TREASURY_WALLET}</code>`,
    `• <b>Memo (Optional):</b> <code>${intent.memo}</code></blockquote>`,
    ``,
    `<blockquote><b>Step 2 — Instant Activation</b>`,
    `• Auto-unlocks in <b>5–15s</b> via Helius, OR tap <b>"✅ I've Paid — Check Now"</b> right below!`,
    `• You can also send <code>/verify &lt;tx_signature&gt;</code> anytime.</blockquote>`,
    ``,
    `<i>Invoice valid for 30 minutes · 100% non-custodial direct SOL transfer.</i>`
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
 * 8. B2B Clean-Token Sponsor Footer Booking Card
 */
export function buildSponsorMenuCard(activeSponsor, solPriceUsd = 60) {
  const usd = (s) => fmtUsd(s * solPriceUsd);
  const lines = [
    `🔥 <b>BOOK A CLEAN-TOKEN SPONSOR SLOT</b>`,
    `<i>Reach active Solana traders inside /check scans &amp; group alerts — 50× cheaper than DexScreener (\$299).</i>`,
    ``,
    `<blockquote><b>📊 Exclusive Footer Packages (1 Sponsor Active at a Time)</b>`,
    `• <b>24h Founding Slot:</b> <code>${TIERS.sponsor_24h.sol} SOL</code> (~${usd(TIERS.sponsor_24h.sol)})`,
    `• <b>72h Featured Pack:</b> <code>${TIERS.sponsor_72h.sol} SOL</code> (~${usd(TIERS.sponsor_72h.sol)})</blockquote>`,
    ``,
    `<blockquote><b>🛡️ Clean-Token Policy</b>`,
    `• Tokens must pass automated Mint/Freeze &amp; low-bundle checks.`,
    `• Right after payment, set your live footer with:`,
    `<code>/setad $TICKER - Clean Scan | https://dexscreener.com/...</code></blockquote>`,
    ``,
    activeSponsor
      ? `🟢 <b>Currently Live:</b> ${escapeHtml(activeSponsor.text)}`
      : `🟢 <b>Status:</b> Slot is <b>OPEN NOW</b> for immediate placement!`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: `🔥 Book 24h Slot (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:pay:sponsor_24h' }],
        [{ text: `🚀 Book 72h Pack (${TIERS.sponsor_72h.sol} SOL)`, callback_data: 'cb:pay:sponsor_72h' }],
        [
          { text: '📢 Intel Proof Feed', url: INTEL_CHANNEL_URL },
          { text: '🏠 Main Menu', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 9. Donate / Tip Card (100% Valid HTTPS Mini-App QR + Native copy_text!)
 */
export function buildDonateCard(isGroup = false) {
  const lines = [
    `💚 <b>SUPPORT SCAVENGER RADAR &amp; OPEN-SOURCE TOOLS</b>`,
    `<i>Keep our free read-only scanners, bundle checks &amp; RPC nodes fast for everyone.</i>`,
    ``,
    `<blockquote><b>Direct Public SOL / USDC Treasury Address</b>`,
    `<code>${TREASURY_WALLET}</code>`,
    ``,
    `• Tap <b>Copy Treasury Address</b> or pick a quick Solana Pay QR preset below.`,
    `• 100% non-custodial — public receiving wallet only.</blockquote>`,
    ``,
    `<i>Thank you for backing independent Solana builders!</i>`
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
 * 10. Partner / Caller 20% Instant SOL Referral Dashboard
 */
export function buildReferralCard(userId, stats = { count: 0, earnedSol: 0 }, botUsername = RADAR_BOT_USERNAME) {
  const refLink = `https://t.me/${botUsername}?start=ref_${userId}`;
  const proKickback = (TIERS.pro_dm.sol * (LIMITS.REFERRAL_SPLIT_PCT / 100)).toFixed(3);
  const lifeKickback = (TIERS.lifetime.sol * (LIMITS.REFERRAL_SPLIT_PCT / 100)).toFixed(3);

  const lines = [
    `💰 <b>PARTNER &amp; CALLER REFERRAL PROGRAM (${LIMITS.REFERRAL_SPLIT_PCT}%)</b>`,
    `<i>Earn <b>${LIMITS.REFERRAL_SPLIT_PCT}% SOL</b> on every Pro sub, Group Pro, Sponsor Slot, or Lifetime Pass referred by your link.</i>`,
    ``,
    `<blockquote><b>Your Personal Referral Link</b>`,
    `<code>${refLink}</code>`,
    ``,
    `• <b>Referred Users:</b>  <code>${stats.count}</code>`,
    `• <b>Accrued Rewards:</b> <code>${Number(stats.earnedSol || 0).toFixed(4)} SOL</code>`,
    `• <b>Payouts:</b> <code>${proKickback} SOL</code>/Pro · <code>${lifeKickback} SOL</code>/Lifetime</blockquote>`,
    ``,
    `<i>Drop this in your alpha chat or X bio. Set payout wallet with <code>/setpayout &lt;SOL_wallet&gt;</code>.</i>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: '📋 Copy Referral Link', copy_text: { text: refLink } }],
        [{ text: '📤 Share on Telegram', url: `https://t.me/share/url?url=${encodeURIComponent(refLink)}&text=${encodeURIComponent('Free real-time Solana bundle, rug & smart-money scanner on Telegram (zero wallet connect):')}` }],
        [
          { text: '⭐ Pro Plans', callback_data: 'cb:menu:upgrade' },
          { text: '🏠 Main Menu', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

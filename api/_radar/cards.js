/**
 * api/_radar/cards.js
 * Pro Terminal-Grade Telegram HTML Card Formatters (Rick / Phanes / Cielo / RayBot style).
 * Uses native Telegram <blockquote>, <blockquote expandable>, aligned <code> blocks,
 * visual risk meters, whale buy bars, 2x2 Quick-Buy affiliate buttons, and dynamic sponsor footers.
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
  return `📡 <i>Powered by</i> <a href="https://t.me/${RADAR_BOT_USERNAME}">@${RADAR_BOT_USERNAME}</a> · <a href="https://t.me/${RADAR_BOT_USERNAME}?start=sponsor">Book Ad Slot</a>`;
}

/**
 * 1. Branded Visual Welcome Dashboard (sent with /radar-banner.jpg)
 */
export function buildWelcomeCard(botUsername = RADAR_BOT_USERNAME, isPro = false) {
  const tierTag = isPro ? '⭐ PRO ACTIVE' : 'FREE TIER';
  const caption = [
    `📡 <b>SCAVENGER RADAR</b>  ·  <code>${tierTag}</code>`,
    `<i>Real-Time Solana Intelligence · Zero Custody · No Private Keys</i>`,
    ``,
    `<blockquote><b>⚡ What You Can Do Instantly</b>`,
    `• <b>Paste any Token CA</b> → Instant Bundle, Insider &amp; Rug Scan`,
    `• <b>Smart-Money Alerts</b> → Real-time whale buys &amp; 3-wallet confluence`,
    `• <b>Free Group Buy-Bot</b> → Live buy cards for any Solana community`,
    `• <b>Read-Only Rent Check</b> → Inspect trapped SOL with <code>/rent</code></blockquote>`,
    ``,
    `<b>Terminal Commands</b>`,
    `🔍 <code>/check &lt;CA&gt;</code> · 🔬 <code>/bundle &lt;CA&gt;</code> · 🎯 <code>/track &lt;wallet&gt;</code>`,
    `🔔 <code>/buybot &lt;CA&gt;</code> · 🧹 <code>/rent &lt;wallet&gt;</code> · ⭐ <code>/upgrade</code>`,
    ``,
    `<i>Paste a Solana token contract address below or tap a button to start.</i>`
  ].join('\n');

  const keyboard = {
    inline_keyboard: [
      [
        { text: '🔍 Live Demo Scan ($BONK)', callback_data: `cb:demo:${DEMO_TOKEN_MINT}` },
        { text: '🎯 Import Smart Wallets', callback_data: 'cb:starter' }
      ],
      [
        { text: '⭐ Upgrade Pro (SOL)', callback_data: 'cb:menu:upgrade' },
        { text: '🔥 Book Ad Slot', callback_data: 'cb:menu:sponsor' }
      ],
      [
        { text: '💰 Refer & Earn 20%', callback_data: 'cb:menu:ref' },
        { text: '💚 Donate / Tip SOL', callback_data: 'cb:menu:donate' }
      ],
      [
        { text: '➕ Add Bot to Group', url: `https://t.me/${botUsername}?startgroup=true` },
        { text: '🧹 Reclaim Rent', url: `https://t.me/${SOLSCAVENGER_BOT_USERNAME}` }
      ]
    ]
  };

  return { caption, reply_markup: keyboard };
}

/**
 * 2. Pro Token Forensic Scan Card (/check <CA>) — Rick / Phanes terminal style
 */
export function buildTokenScanCard(scan, { sponsor = null, adFree = false, isGroup = false } = {}) {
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

  const socialLinks = [
    `<a href="${dexUrl}">DexScreener</a>`,
    `<a href="${rugUrl}">RugCheck</a>`,
    `<a href="${bubbleUrl}">Bubblemaps</a>`,
    `<a href="${solscanUrl}">Solscan</a>`,
    ...scan.socials.map((s) => `<a href="${escapeHtml(s.url)}">${escapeHtml(s.type)}</a>`)
  ].join(' · ');

  const lines = [
    `${scan.safety.badge} <b><a href="${dexUrl}">${escapeHtml(scan.name)} ($${escapeHtml(scan.symbol)})</a></b>  ·  ${dexBadge(scan.dexId)}`,
    `<code>${scan.mint}</code>`,
    ``,
    `<blockquote><b>📊 Market Overview</b>`,
    `• <b>MCap:</b> <code>${fmtUsd(scan.marketCap)}</code>  |  <b>Price:</b> <code>${fmtPrice(scan.priceUsd)}</code>`,
    `• <b>Liq:</b>  <code>${fmtUsd(scan.liquidityUsd)}</code>  |  <b>Age:</b> <code>${fmtAge(scan.pairCreatedAt)}</code>`,
    `• <b>Vol 1h / 24h:</b> <code>${fmtUsd(scan.vol1h)}</code> / <code>${fmtUsd(scan.vol24h)}</code>`,
    `• <b>5m:</b> <code>${ch5}</code>  <b>1h:</b> <code>${ch1}</code>  <b>24h:</b> <code>${ch24}</code>`,
    `• <b>24h Txns:</b> <code>${scan.buys24h}B / ${scan.sells24h}S</code></blockquote>`,
    ``,
    `<blockquote expandable><b>🛡️ Forensic &amp; Bundle Audit</b>  (<code>${scan.safety.score}/100 ${scan.safety.grade}</code>)`,
    `<code>${scoreMeter(scan.safety.score)}</code>`,
    `• <b>Mint Auth:</b> ${mintLine}  |  <b>Freeze:</b> ${freezeLine}`,
    `• <b>LP Status:</b> ${lpLine}  |  <b>Top 10:</b> ${top10Line}`,
    `• <b>Insiders:</b>  ${insiderLine}`,
    ...(scan.safety.flags.length > 0
      ? [`• <b>Flags:</b> <i>${escapeHtml(scan.safety.flags.join(' · '))}</i>`]
      : [`• <b>Flags:</b> <i>No major automated risk flags detected</i>`]),
    `<i>Heuristic snapshot — tap Deep Bundle for same-slot sniper check.</i></blockquote>`,
    ``,
    `🔗 ${socialLinks}`
  ];

  // Warm non-spammy rent recovery hook ONLY when scanning rugged/dead tokens in DM
  if (!isGroup && scan.isDeadOrRugged) {
    lines.push(``);
    lines.push(`🧹 <i>Stuck in dead memes? Each empty token account locks ~0.002 SOL. Run <code>/rent &lt;your_wallet&gt;</code> read-only (no connect).</i>`);
  }

  if (!adFree) {
    lines.push(``);
    lines.push(buildSponsorLine(sponsor));
  }

  const keyboard = {
    inline_keyboard: [
      ...buildAffiliateButtons(scan.mint),
      [
        { text: '🔬 Deep Bundle Check', callback_data: `cb:bnd:${scan.mint}` },
        { text: '🔄 Refresh', callback_data: `cb:ref:${scan.mint}` }
      ],
      [
        { text: '🔔 Add Group Buy-Bot', callback_data: `cb:bb:${scan.mint}` },
        ...(isGroup
          ? [{ text: '📡 Open Radar DM', url: `https://t.me/${RADAR_BOT_USERNAME}?start=ca_${scan.mint}` }]
          : [{ text: '🧹 Check Trapped Rent', url: `https://t.me/${SOLSCAVENGER_BOT_USERNAME}` }])
      ]
    ]
  };

  return { text: lines.join('\n'), reply_markup: keyboard };
}

/**
 * 3. On-Demand Deep Bundle Audit Card
 */
export function buildDeepBundleCard(audit, symbol = 'TOKEN') {
  const lines = [
    `${audit.badge} <b>DEEP BUNDLE &amp; SNIPER AUDIT — $${escapeHtml(symbol)}</b>`,
    `<code>${audit.mint}</code>`,
    ``,
    `<blockquote><b>🔬 Slot-Level Forensics</b>`,
    `• <b>Verdict:</b> <code>${escapeHtml(audit.verdict)}</code>`,
    `• <b>Sampled Txns:</b> <code>${audit.analyzedTx}</code>`,
    `• <b>Peak Txns in Same Slot:</b> <code>${audit.sameSlotPeak}</code>`,
    `• <b>Multi-Buy Bundled Slots (3+):</b> <code>${audit.bundledSlots}</code>`,
    `• <b>RugCheck Insider Graph:</b> <code>${audit.insiderNodes} nodes / ${audit.insiderEdges} links</code></blockquote>`,
    ``,
    `<i>Tip: Same-slot peaks of 5+ txns often indicate coordinated Jito bundle launches. Always verify before sizing in.</i>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        ...buildAffiliateButtons(audit.mint),
        [
          { text: '⬅️ Back to Token Scan', callback_data: `cb:ref:${audit.mint}` },
          { text: '🫧 Open Bubblemaps', url: `https://app.bubblemaps.io/sol/token/${audit.mint}` }
        ]
      ]
    }
  };
}

/**
 * 4. Live Group Buy-Bot Alert Card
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
          { text: '🔍 Scan Token', callback_data: `cb:ref:${token.mint}` },
          { text: '📊 Chart', url: dexUrl }
        ]
      ]
    }
  };
}

/**
 * 5. Smart-Money Single Wallet & Multi-Wallet Confluence Alert Cards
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
          { text: '🔍 Full Forensic Scan', callback_data: `cb:ref:${token.mint}` },
          { text: '🔬 Deep Bundle', callback_data: `cb:bnd:${token.mint}` }
        ]
      ]
    }
  };
}

/**
 * 6. Read-Only /rent Card (Warm Handoff to SolScavenger.com)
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
    { text: '🛡️ Full Rent Bot', url: `https://t.me/${SOLSCAVENGER_BOT_USERNAME}` }
  ]);

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

/**
 * 7. Pro Upgrade / Pricing Menu Card
 */
export function buildUpgradeMenuCard(subInfo, solPriceUsd = 60) {
  const statusLine = subInfo?.isPro
    ? `✅ <b>Active Plan:</b> <code>${escapeHtml(subInfo.tier.toUpperCase())}</code> (Expires: <code>${subInfo.expiresLabel}</code>)`
    : `🆓 <b>Current Plan:</b> <code>FREE</code> (${LIMITS.FREE_WALLETS} wallets · standard scans)`;

  const usd = (s) => fmtUsd(s * solPriceUsd);

  const lines = [
    `⭐ <b>SCAVENGER RADAR — PRO &amp; GROUP PLANS</b>`,
    statusLine,
    ``,
    `<blockquote><b>⚡ Pro Trader — <code>${TIERS.pro_dm.sol} SOL/mo</code> (${usd(TIERS.pro_dm.sol)})</b>`,
    `• Track up to <b>${TIERS.pro_dm.maxWallets} smart wallets</b> in real time`,
    `• Instant <b>&lt;2s 3-Wallet Confluence Signals</b>`,
    `• Ad-free scans + unlimited Deep Bundle audits</blockquote>`,
    ``,
    `<blockquote><b>👑 Founding Lifetime Pass — <code>${TIERS.lifetime.sol} SOL</code> (${usd(TIERS.lifetime.sol)})</b>`,
    `• Strictly capped at <b>20 Founding seats</b> (100 wallets forever)</blockquote>`,
    ``,
    `<blockquote><b>🔔 Group Pro Buy-Bot — <code>${TIERS.group_pro.sol} SOL/mo</code> (${usd(TIERS.group_pro.sol)})</b>`,
    `• Uncapped live group Buy-Bot + <b>zero sponsor footers</b></blockquote>`,
    ``,
    `<i>100% non-custodial SOL checkout directly to our treasury wallet. Auto-activates in seconds.</i>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: `⚡ Buy Pro Monthly (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:pay:pro_dm' }],
        [{ text: `👑 Founding Lifetime Pass (${TIERS.lifetime.sol} SOL)`, callback_data: 'cb:pay:lifetime' }],
        [{ text: `🔔 Group Pro Buy-Bot (${TIERS.group_pro.sol} SOL)`, callback_data: 'cb:pay:group_pro' }],
        [
          { text: '🔥 Book Sponsor Footer', callback_data: 'cb:menu:sponsor' },
          { text: '💰 Earn 20% Referrals', callback_data: 'cb:menu:ref' }
        ]
      ]
    }
  };
}

/**
 * 8. Automated On-Chain SOL Checkout Invoice Card
 */
export function buildCheckoutCard(intent, solPriceUsd = 60) {
  const exactSol = (intent.lamports / 1e9).toFixed(6);
  const approxUsd = fmtUsd((intent.lamports / 1e9) * solPriceUsd);
  const solanaPayUrl = `solana:${TREASURY_WALLET}?amount=${exactSol}&memo=${encodeURIComponent(intent.memo)}&label=${encodeURIComponent('Scavenger Radar')}`;

  const lines = [
    `🧾 <b>AUTOMATED SOL CHECKOUT</b>`,
    `Plan: <b>${escapeHtml(intent.label)}</b>`,
    ``,
    `<blockquote><b>Step 1 — Send EXACT SOL Amount</b>`,
    `• <b>Amount:</b> <code>${exactSol}</code> SOL (<code>~${approxUsd}</code>)`,
    `• <b>To Wallet:</b>`,
    `<code>${TREASURY_WALLET}</code>`,
    `• <b>Optional Memo:</b> <code>${intent.memo}</code></blockquote>`,
    ``,
    `<blockquote><b>Step 2 — Instant Auto-Activation</b>`,
    `• Our Helius listener detects your exact amount &amp; unlocks automatically within <b>5–15 seconds</b>.`,
    `• Or send <code>/verify &lt;tx_signature&gt;</code> right after sending for instant manual confirmation.</blockquote>`,
    ``,
    `<i>Invoice expires in 30 minutes · 100% direct to public treasury (zero custody).</i>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: `⚡ Pay ${exactSol} SOL (Solana Pay)`, url: solanaPayUrl }],
        [
          { text: '🔎 View Treasury on Solscan', url: `https://solscan.io/account/${TREASURY_WALLET}` },
          { text: '⬅️ Back to Plans', callback_data: 'cb:menu:upgrade' }
        ]
      ]
    }
  };
}

/**
 * 9. B2B Clean-Token Sponsor Footer Booking Card
 */
export function buildSponsorMenuCard(activeSponsor, solPriceUsd = 60) {
  const usd = (s) => fmtUsd(s * solPriceUsd);
  const lines = [
    `🔥 <b>BOOK A CLEAN-TOKEN SPONSOR SLOT</b>`,
    `<i>Reach active Solana traders directly inside /check scans &amp; free-tier group alerts.</i>`,
    ``,
    `<blockquote><b>📊 Packages (Only 1 Exclusive Slot Live at a Time)</b>`,
    `• <b>24h Founding Slot:</b> <code>${TIERS.sponsor_24h.sol} SOL</code> (${usd(TIERS.sponsor_24h.sol)})`,
    `• <b>72h Featured Pack:</b> <code>${TIERS.sponsor_72h.sol} SOL</code> (${usd(TIERS.sponsor_72h.sol)})</blockquote>`,
    ``,
    `<blockquote><b>🛡️ Strict Clean-Token Integrity Policy</b>`,
    `• Only tokens passing automated Mint/Freeze &amp; low-bundle checks are accepted.`,
    `• Format: <code>/sponsor &lt;TokenName&gt; | &lt;https://dexscreener.com/...&gt;</code></blockquote>`,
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
        [{ text: '📢 Intel Proof Feed', url: INTEL_CHANNEL_URL }]
      ]
    }
  };
}

/**
 * 10. Donate / Tip Card (Direct Public Wallet Address)
 */
export function buildDonateCard() {
  const lines = [
    `💚 <b>SUPPORT SCAVENGER RADAR &amp; OPEN-SOURCE TOOLS</b>`,
    `<i>Keep our free read-only scanners, bundle checks &amp; RPC nodes fast for everyone.</i>`,
    ``,
    `<blockquote><b>Direct Public SOL / USDC Treasury Address</b>`,
    `<code>${TREASURY_WALLET}</code>`,
    ``,
    `• Tap the address above to copy, or use a 1-tap Solana Pay tip button below.`,
    `• 100% non-custodial — public receiving address only.</blockquote>`,
    ``,
    `<i>Thank you for backing independent Solana builders!</i>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: '☕ Tip 0.1 SOL', url: `solana:${TREASURY_WALLET}?amount=0.1&label=Scavenger%20Radar%20Tip` },
          { text: '⚡ Tip 0.25 SOL', url: `solana:${TREASURY_WALLET}?amount=0.25&label=Scavenger%20Radar%20Tip` }
        ],
        [
          { text: '💎 Tip 0.5 SOL', url: `solana:${TREASURY_WALLET}?amount=0.5&label=Scavenger%20Radar%20Tip` },
          { text: '🐳 Tip 1.0 SOL', url: `solana:${TREASURY_WALLET}?amount=1.0&label=Scavenger%20Radar%20Tip` }
        ],
        [{ text: '🔎 Verify Treasury on Solscan', url: `https://solscan.io/account/${TREASURY_WALLET}` }]
      ]
    }
  };
}

/**
 * 11. Partner / Caller 20% Instant SOL Referral Dashboard
 */
export function buildReferralCard(userId, stats = { count: 0, earnedSol: 0 }, botUsername = RADAR_BOT_USERNAME) {
  const refLink = `https://t.me/${botUsername}?start=ref_${userId}`;
  const lines = [
    `💰 <b>PARTNER &amp; CALLER REFERRAL PROGRAM (${LIMITS.REFERRAL_SPLIT_PCT}%)</b>`,
    `<i>Earn <b>${LIMITS.REFERRAL_SPLIT_PCT}% SOL</b> on every Pro sub, Group Pro, or Founding Pass referred by your link.</i>`,
    ``,
    `<blockquote><b>Your Personal Referral Link</b>`,
    `<code>${refLink}</code>`,
    ``,
    `• <b>Referred Users:</b> <code>${stats.count}</code>`,
    `• <b>Accrued Rewards:</b> <code>${Number(stats.earnedSol || 0).toFixed(4)} SOL</code>`,
    `• <b>Payouts:</b> <code>0.10 SOL</code> per Pro sub · <code>0.30 SOL</code> per Lifetime pass</blockquote>`,
    ``,
    `<i>Tip: Drop this link in your Telegram alpha group or X bio. Set your payout address with <code>/setpayout &lt;SOL_wallet&gt;</code>.</i>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: '📤 Share Referral Link', url: `https://t.me/share/url?url=${encodeURIComponent(refLink)}&text=${encodeURIComponent('Free real-time Solana bundle, rug & smart-money scanner on Telegram (zero wallet connect):')}` }],
        [{ text: '⭐ View Pro Plans', callback_data: 'cb:menu:upgrade' }]
      ]
    }
  };
}

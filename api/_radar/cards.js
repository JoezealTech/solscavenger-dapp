/**
 * api/_radar/cards.js
 * Elite Cyber-Terminal 2026 Telegram UI for @ScavengerRadarBot:
 * - Bold Unicode Crypto Typography (𝗦𝗮𝗻𝘀-𝗕𝗼𝗹𝗱 + ꜱᴍᴀʟʟ-ᴄᴀᴘꜱ + crisp ◈ / ▸ / ━━ frames)
 * - Rich visual emojis, Buy/Sell pressure bars, 10-block safety meters & whale buy bars
 * - Full 14-button Main Menu dashboard so users never have to type commands
 * - Crystal-clear ✅ FREE vs 🔒 PRO / 👑 LIFETIME / 🔔 GROUP PRO feature gating
 * - 100% Telegram-valid HTTPS Mini-App QR Checkout + native 1-tap copy_text buttons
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

// Futuristic Bold Crypto Font converter (Unicode Mathematical Sans-Serif Bold — renders crisp on iOS/Android/Desktop!)
export function cBold(str) {
  let out = '';
  for (const ch of String(str || '')) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) out += String.fromCodePoint(0x1d5d4 + (code - 65));      // A-Z -> 𝗔-𝗭
    else if (code >= 97 && code <= 122) out += String.fromCodePoint(0x1d5ee + (code - 97)); // a-z -> 𝗮-𝘇
    else if (code >= 48 && code <= 57) out += String.fromCodePoint(0x1d7ec + (code - 48));  // 0-9 -> 𝟬-𝟵
    else out += ch;
  }
  return out;
}

const SMALL_CAPS_MAP = {
  a:'ᴀ',b:'ʙ',c:'ᴄ',d:'ᴅ',e:'ᴇ',f:'ꜰ',g:'ɢ',h:'ʜ',i:'ɪ',j:'ᴊ',k:'ᴋ',l:'ʟ',m:'ᴍ',
  n:'ɴ',o:'ᴏ',p:'ᴘ',q:'ǫ',r:'ʀ',s:'ꜱ',t:'ᴛ',u:'ᴜ',v:'ᴠ',w:'ᴡ',x:'x',y:'ʏ',z:'ᴢ'
};
export function cSmall(str) {
  return String(str || '')
    .toLowerCase()
    .split('')
    .map((ch) => SMALL_CAPS_MAP[ch] || ch)
    .join('');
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
  if (d.includes('pump')) return '💊 𝗣𝘂𝗺𝗽';
  if (d.includes('raydium')) return '⚡ 𝗥𝗮𝘆𝗱𝗶𝘂𝗺';
  if (d.includes('meteora')) return '☄️ 𝗠𝗲𝘁𝗲𝗼𝗿𝗮';
  if (d.includes('orca')) return '🐋 𝗢𝗿𝗰𝗮';
  return `🌐 ${escapeHtml(dexId || 'Solana')}`;
}

function whaleBuyBar(solAmount) {
  const blocks = Math.max(1, Math.min(16, Math.round(Number(solAmount || 0) * 1.5)));
  const icon = solAmount >= 10 ? '🟣' : solAmount >= 3 ? '🟢' : '🟩';
  return icon.repeat(blocks);
}

function buyerTierLabel(solAmount) {
  if (solAmount >= 20) return '🐳 𝗠𝗘𝗚𝗔 𝗪𝗛𝗔𝗟𝗘';
  if (solAmount >= 5) return '🦈 𝗪𝗛𝗔𝗟𝗘 𝗕𝗨𝗬';
  if (solAmount >= 1.5) return '💎 𝗦𝗠𝗔𝗥𝗧 𝗕𝗨𝗬';
  return '⚡ 𝗟𝗜𝗩𝗘 𝗕𝗨𝗬';
}

function buildSponsorLine(sponsor) {
  if (sponsor && sponsor.text && sponsor.url) {
    return `🔥 <b>${cSmall('sponsored')}:</b> <a href="${escapeHtml(sponsor.url)}">${escapeHtml(sponsor.text)}</a>`;
  }
  return `📡 <i>${cSmall('powered by')}</i> <a href="https://t.me/${RADAR_BOT_USERNAME}">@${RADAR_BOT_USERNAME}</a> · 🔥 <a href="https://t.me/${RADAR_BOT_USERNAME}?start=sponsor">${cBold('Book Ad')} (${TIERS.sponsor_24h.sol} SOL)</a>`;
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
    tab('bd', '🔬 Bundle'),
    tab('tr', '⚡ Trade')
  ];
}

/**
 * 1. Elite Cyber-Terminal Main Menu Dashboard (sent with /radar-banner.jpg)
 * Rich 14-button interactive control grid + clear Free vs Pro tier badge
 */
export function buildWelcomeCard(botUsername = RADAR_BOT_USERNAME, subInfo = { isPro: false, tier: 'free', maxWallets: LIMITS.FREE_WALLETS }) {
  const isPro = Boolean(subInfo?.isPro);
  const tierBadge = isPro
    ? (subInfo.tier === 'lifetime' ? '👑 𝗟𝗜𝗙𝗘𝗧𝗜𝗠𝗘 𝗣𝗥𝗢' : '⭐ 𝗣𝗥𝗢 𝗔𝗖𝗧𝗜𝗩𝗘')
    : '🆓 𝗙𝗥𝗘𝗘 𝗧𝗜𝗘𝗥';

  const caption = [
    `📡 <b>${cBold('SCAVENGER RADAR')}</b>  ┃  <code>${tierBadge}</code>`,
    `<i>${cSmall('solana alpha, bundle & smart-money terminal · zero custody')}</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>⚡ <b>${cBold('LIVE CAPABILITIES')}</b>`,
    `🔍 <b>𝗖𝗔 𝗙𝗼𝗿𝗲𝗻𝘀𝗶𝗰𝘀</b> — Mint, Freeze, LP &amp; Top-10 <code>✅ FREE</code>`,
    `🔬 <b>𝗕𝘂𝗻𝗱𝗹𝗲 𝗦𝗻𝗶𝗽𝗲𝗿</b> — Same-slot Jito cluster scan <code>${isPro ? '✅ UNLIMITED' : '⏳ 1/20s'}</code>`,
    `🎯 <b>𝗦𝗺𝗮𝗿𝘁 𝗪𝗮𝗹𝗹𝗲𝘁𝘀</b> — Live whale buys (<code>${subInfo?.maxWallets || LIMITS.FREE_WALLETS}</code> slots) <code>${isPro ? '⭐ PRO' : '🆓 2 MAX'}</code>`,
    `🚨 <b>𝟯-𝗪𝗮𝗹𝗹𝗲𝘁 𝗖𝗼𝗻𝗳𝗹𝘂𝗲𝗻𝗰𝗲</b> — &lt;2s multi-whale alerts <code>${isPro ? '✅ ACTIVE' : '🔒 PRO'}</code>`,
    `🔔 <b>𝗚𝗿𝗼𝘂𝗽 𝗕𝘂𝘆-𝗕𝗼𝘁</b> — Live community buy alerts <code>✅ FREE</code></blockquote>`,
    ``,
    `💎 <b>${cBold('UNBEATABLE PRICING')}</b> <i>(${cSmall('10x cheaper than cielo/raybot')})</i>`,
    `▸ ⭐ 𝗣𝗿𝗼: <code>${TIERS.pro_dm.sol} SOL/mo</code>  ·  👑 𝗟𝗶𝗳𝗲𝘁𝗶𝗺𝗲: <code>${TIERS.lifetime.sol} SOL</code>`,
    `▸ 🔔 𝗚𝗿𝗼𝘂𝗽 𝗣𝗿𝗼: <code>${TIERS.group_pro.sol} SOL/mo</code>  ·  🔥 𝟮𝟰𝗵 𝗔𝗱: <code>${TIERS.sponsor_24h.sol} SOL</code>`,
    ``,
    `👇 <b>${cBold('Paste any Solana CA')}</b> <i>or tap a terminal button below:</i>`
  ].join('\n');

  const keyboard = {
    inline_keyboard: [
      [
        { text: '🔍 𝗦𝗰𝗮𝗻 𝗗𝗲𝗺𝗼 ($BONK)', callback_data: `cb:demo:${DEMO_TOKEN_MINT}` },
        { text: '🔬 𝗧𝗲𝘀𝘁 𝗕𝘂𝗻𝗱𝗹𝗲 𝗦𝗰𝗮𝗻', callback_data: `cb:demo_bnd:${DEMO_TOKEN_MINT}` }
      ],
      [
        { text: '🎯 𝗦𝗺𝗮𝗿𝘁 𝗪𝗮𝗹𝗹𝗲𝘁𝘀', callback_data: 'cb:menu:wallets' },
        { text: isPro ? '🚨 𝗖𝗼𝗻𝗳𝗹𝘂𝗲𝗻𝗰𝗲 ✅' : '🚨 𝗖𝗼𝗻𝗳𝗹𝘂𝗲𝗻𝗰𝗲 🔒', callback_data: 'cb:menu:conf' }
      ],
      [
        { text: '🔔 𝗚𝗿𝗼𝘂𝗽 𝗕𝘂𝘆-𝗕𝗼𝘁', callback_data: 'cb:menu:buybot' },
        { text: '🧹 𝗥𝗲𝗻𝘁 𝗦𝗰𝗮𝗻𝗻𝗲𝗿', callback_data: 'cb:menu:rent' }
      ],
      [
        { text: `⭐ 𝗕𝘂𝘆 𝗣𝗿𝗼 (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:menu:upgrade' },
        { text: `👑 𝗟𝗶𝗳𝗲𝘁𝗶𝗺𝗲 (${TIERS.lifetime.sol} SOL)`, callback_data: 'cb:pay:lifetime' }
      ],
      [
        { text: `🔥 𝗕𝗼𝗼𝗸 𝗔𝗱 (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:menu:sponsor' },
        { text: '💰 𝗥𝗲𝗳𝗲𝗿 & 𝗘𝗮𝗿𝗻 20%', callback_data: 'cb:menu:ref' }
      ],
      [
        { text: '📊 𝗠𝘆 𝗦𝘁𝗮𝘁𝘂𝘀', callback_data: 'cb:menu:status' },
        { text: '💚 𝗗𝗼𝗻𝗮𝘁𝗲 / 𝗧𝗶𝗽', callback_data: 'cb:menu:donate' }
      ],
      [
        { text: '➕ 𝗔𝗱𝗱 𝘁𝗼 𝗚𝗿𝗼𝘂𝗽', url: `https://t.me/${botUsername}?startgroup=true` },
        { text: '❓ 𝗚𝘂𝗶𝗱𝗲 & 𝗖𝗺𝗱𝘀', callback_data: 'cb:menu:guide' }
      ]
    ]
  };

  return { caption, reply_markup: keyboard };
}

/**
 * 2. 4-Tab Cyber-Terminal Token Forensic Card (/check <CA>)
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
    ? `🔴 ${scan.insiderNodes} linked`
    : scan.insiderNodes >= 3
    ? `🟡 ${scan.insiderNodes} linked`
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
    `${scan.safety.badge} <b><a href="${dexUrl}">${cBold(scan.name)} ($${cBold(scan.symbol)})</a></b>  ┃  ${dexBadge(scan.dexId)}`,
    `<code>${scan.mint}</code>`,
    `━━━━━━━━━━━━━━━━━━━━━━`
  ];

  if (tab === 'sf') {
    lines.push(
      `<blockquote>🛡️ <b>${cBold('FORENSIC & HOLDER AUDIT')}</b>`,
      `<code>${scoreMeter(scan.safety.score)}</code>  <b>${scan.safety.score}/100 ${cBold(scan.safety.grade)}</b>`,
      `▸ <b>𝗠𝗶𝗻𝘁 𝗔𝘂𝘁𝗵:</b>   ${mintLine}`,
      `▸ <b>𝗙𝗿𝗲𝗲𝘇𝗲 𝗔𝘂𝘁𝗵:</b> ${freezeLine}`,
      `▸ <b>𝗟𝗣 𝗦𝘁𝗮𝘁𝘂𝘀:</b>   ${lpLine}`,
      `▸ <b>𝗧𝗼𝗽 𝟭𝟬 𝗛𝗼𝗹𝗱:</b> ${top10Line}`,
      `▸ <b>𝗜𝗻𝘀𝗶𝗱𝗲𝗿𝘀:</b>    ${insiderLine}`,
      `▸ <b>𝗣𝗿𝗼𝗴𝗿𝗮𝗺:</b>     <code>${escapeHtml(scan.tokenProgram || 'SPL')}</code>`,
      ...(scan.safety.flags.length > 0
        ? [`⚠️ <b>𝗙𝗹𝗮𝗴𝘀:</b> <i>${escapeHtml(scan.safety.flags.join(' · '))}</i>`]
        : [`✅ <b>𝗦𝘁𝗮𝘁𝘂𝘀:</b> <i>Clean — zero automated danger flags</i>`]),
      `</blockquote>`
    );
  } else if (tab === 'bd' && bundleAudit) {
    lines.push(
      `<blockquote>🔬 <b>${cBold('SLOT-LEVEL BUNDLE & SNIPER AUDIT')}</b>`,
      `▸ <b>𝗩𝗲𝗿𝗱𝗶𝗰𝘁:</b>       ${bundleAudit.badge} <code>${escapeHtml(bundleAudit.verdict)}</code>`,
      `▸ <b>𝗦𝗮𝗺𝗽𝗹𝗲𝗱 𝗧𝘅𝗻𝘀:</b>  <code>${bundleAudit.analyzedTx}</code>`,
      `▸ <b>𝗦𝗮𝗺𝗲-𝗦𝗹𝗼𝘁 𝗣𝗲𝗮𝗸:</b> <code>${bundleAudit.sameSlotPeak} txns</code>`,
      `▸ <b>𝗕𝘂𝗻𝗱𝗹𝗲𝗱 𝗦𝗹𝗼𝘁𝘀:</b> <code>${bundleAudit.bundledSlots} slots (3+ buys)</code>`,
      `▸ <b>𝗜𝗻𝘀𝗶𝗱𝗲𝗿 𝗚𝗿𝗮𝗽𝗵:</b> <code>${bundleAudit.insiderNodes} nodes / ${bundleAudit.insiderEdges} links</code>`,
      `💡 <i>Same-slot peaks ≥ 5 txns often indicate coordinated Jito bundle launches.</i></blockquote>`
    );
  } else if (tab === 'tr') {
    lines.push(
      `<blockquote>⚡ <b>${cBold('ZERO-CUSTODY QUICK EXECUTION')}</b>`,
      `▸ <b>𝗣𝗿𝗶𝗰𝗲:</b> <code>${fmtPrice(scan.priceUsd)}</code>  ┃  <b>𝗠𝗖𝗮𝗽:</b> <code>${fmtUsd(scan.marketCap)}</code>`,
      `▸ <b>𝗦𝗮𝗳𝗲𝘁𝘆:</b> ${scan.safety.badge} <code>${scan.safety.score}/100</code>  ┃  <b>𝗟𝗶𝗾:</b> <code>${fmtUsd(scan.liquidityUsd)}</code>`,
      `💡 <i>Tap Copy CA or route straight into your terminal with fee discounts/cashback:</i></blockquote>`
    );
  } else {
    lines.push(
      `<blockquote>📊 <b>${cBold('LIVE MARKET TERMINAL')}</b>`,
      `▸ <b>𝗠𝗖𝗮𝗽:</b> <code>${fmtUsd(scan.marketCap)}</code>  ┃  <b>𝗣𝗿𝗶𝗰𝗲:</b> <code>${fmtPrice(scan.priceUsd)}</code>`,
      `▸ <b>𝗟𝗶𝗾:</b>  <code>${fmtUsd(scan.liquidityUsd)}</code>  ┃  <b>𝗔𝗴𝗲:</b>   <code>${fmtAge(scan.pairCreatedAt)}</code>`,
      `▸ <b>𝗩𝗼𝗹 𝟭𝗵/𝟮𝟰𝗵:</b> <code>${fmtUsd(scan.vol1h)}</code> / <code>${fmtUsd(scan.vol24h)}</code> (<code>${volMcRatio}%</code> MC)`,
      `▸ <b>𝟱𝗺:</b> <code>${ch5}</code>  <b>𝟭𝗵:</b> <code>${ch1}</code>  <b>𝟮𝟰𝗵:</b> <code>${ch24}</code>`,
      `▸ <b>𝗙𝗹𝗼𝘄:</b> ${pBar.bar} <code>${pBar.buyPct}% B</code> (<code>${scan.buys24h}B/${scan.sells24h}S</code>)</blockquote>`,
      ``,
      `<blockquote>🛡️ <b>${cBold('SAFETY SNAPSHOT')}</b>  <code>${scoreMeter(scan.safety.score)}</code> <b>${scan.safety.score}/100</b>`,
      `▸ <b>𝗠𝗶𝗻𝘁:</b> ${mintLine} · <b>𝗙𝗿𝗲𝗲𝘇𝗲:</b> ${freezeLine} · <b>𝗧𝗼𝗽 𝟭𝟬:</b> ${top10Line}`,
      `▸ <b>𝗟𝗣:</b> ${lpLine} · <b>𝗜𝗻𝘀𝗶𝗱𝗲𝗿𝘀:</b> ${insiderLine}</blockquote>`
    );
  }

  lines.push(``, `${socialLinks}`);

  if (!isGroup && scan.isDeadOrRugged) {
    lines.push(``);
    lines.push(`🧹 <i>Rugged or stuck in dead coins? Inspect trapped SOL rent read-only via <code>/rent &lt;wallet&gt;</code>.</i>`);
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
            { text: '📋 𝗖𝗼𝗽𝘆 𝗖𝗔', copy_text: { text: scan.mint } },
            { text: '🔔 𝗔𝗱𝗱 𝗕𝘂𝘆-𝗕𝗼𝘁', callback_data: `cb:bb:${scan.mint}` }
          ]
        ]
      : [
          affRows[0],
          affRows[1],
          [
            { text: '📋 𝗖𝗼𝗽𝘆 𝗖𝗔', copy_text: { text: scan.mint } },
            { text: '🔄 𝗥𝗲𝗳𝗿𝗲𝘀𝗵', callback_data: `cb:ref:${scan.mint}` },
            { text: '🔔 𝗕𝘂𝘆-𝗕𝗼𝘁', callback_data: `cb:bb:${scan.mint}` }
          ]
        ])
  ];

  if (!isGroup) {
    keyboardRows.push([
      { text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' },
      { text: '⭐ 𝗨𝗽𝗴𝗿𝗮𝗱𝗲 𝗣𝗿𝗼', callback_data: 'cb:menu:upgrade' }
    ]);
  }

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboardRows } };
}

/**
 * 3. Dedicated Confluence Alpha Screen (Strict PRO Gating Showcase!)
 */
export function buildConfluenceInfoCard(subInfo) {
  const isPro = Boolean(subInfo?.isPro);
  const lines = [
    `🚨 <b>${cBold('3-WALLET CONFLUENCE ENGINE')}</b>  ┃  <code>${isPro ? '🟢 UNLOCKED' : '🔒 PRO ONLY'}</code>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>⚡ <b>${cBold('HOW IT PRINTS ALPHA')}</b>`,
    `• Monitors tracked high-winrate Solana wallets in real time.`,
    `• The second <b>3+ unique smart wallets</b> buy the <i>same token</i> inside a <b>5-minute window</b>, you get an instant <b>&lt;2s ping</b> before CT notices!</blockquote>`,
    ``,
    `<blockquote>📊 <b>${cBold('LIVE EXAMPLE SIGNAL')}</b>`,
    `🚨 <b>CONFLUENCE (3 SMART WALLETS) — $TOKEN</b>`,
    `▸ <b>Window:</b> <code>2m 14s</code>  ┃  <b>Entry MC:</b> <code>$62.4K</code>`,
    `▸ <b>Safety:</b> 🟢 <code>88/100 CLEAN</code>  ┃  <b>Bundle:</b> 🟢 <code>0%</code></blockquote>`,
    ``,
    isPro
      ? `✅ <b>Your Pro Plan is ACTIVE!</b> Make sure you have smart wallets added under <b>🎯 Smart Wallets</b> and alerts unpaused.`
      : `🔒 <b>Locked on Free Tier.</b> Unlock instant 3-Wallet Confluence + 50 custom wallets + ad-free scans for just <b><code>${TIERS.pro_dm.sol} SOL/mo</code></b>!`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        ...(isPro
          ? [[{ text: '🎯 Manage Smart Wallets', callback_data: 'cb:menu:wallets' }]]
          : [
              [{ text: `⚡ 𝗨𝗻𝗹𝗼𝗰𝗸 𝗣𝗿𝗼 (${TIERS.pro_dm.sol} SOL/mo)`, callback_data: 'cb:pay:pro_dm' }],
              [{ text: `👑 𝗙𝗼𝘂𝗻𝗱𝗶𝗻𝗴 𝗟𝗶𝗳𝗲𝘁𝗶𝗺𝗲 (${TIERS.lifetime.sol} SOL)`, callback_data: 'cb:pay:lifetime' }]
            ]),
        [{ text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }]
      ]
    }
  };
}

/**
 * 4. Dedicated Group Buy-Bot Setup Card
 */
export function buildBuyBotInfoCard(botUsername = RADAR_BOT_USERNAME) {
  const lines = [
    `🔔 <b>${cBold('LIVE SOLANA GROUP BUY-BOT')}</b>`,
    `<i>${cSmall('real-time whale bars, mcap & buyer tags for any community')}</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>⚡ <b>${cBold('2-STEP SETUP (10 SECONDS)')}</b>`,
    `1️⃣ Tap <b>Add Bot to Group</b> below and pick your Solana chat.`,
    `2️⃣ Inside your group, send:`,
    `<code>/buybot &lt;Token_CA&gt; 25</code> <i>(alerts on buys ≥ $25)</i></blockquote>`,
    ``,
    `<blockquote>📊 <b>${cBold('FREE vs GROUP PRO')}</b>`,
    `🆓 <b>𝗙𝗿𝗲𝗲 𝗚𝗿𝗼𝘂𝗽:</b> Up to <code>${LIMITS.FREE_BUYBOT_DAILY_SWAP_CAP}</code> swaps/day · subtle footer`,
    `⭐ <b>𝗚𝗿𝗼𝘂𝗽 𝗣𝗿𝗼 (<code>${TIERS.group_pro.sol} SOL/mo</code>):</b> <b>Uncapped swaps</b> + <b>Zero Ads</b> + Group Confluence</blockquote>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: '➕ 𝗔𝗱𝗱 𝗕𝗼𝘁 𝘁𝗼 𝗬𝗼𝘂𝗿 𝗚𝗿𝗼𝘂𝗽', url: `https://t.me/${botUsername}?startgroup=true` }],
        [{ text: `🔔 𝗨𝗽𝗴𝗿𝗮𝗱𝗲 𝗚𝗿𝗼𝘂𝗽 𝗣𝗿𝗼 (${TIERS.group_pro.sol} SOL)`, callback_data: 'cb:pay:group_pro' }],
        [
          { text: `🔥 𝗕𝗼𝗼𝗸 𝗔𝗱 (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:menu:sponsor' },
          { text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 5. Dedicated Read-Only Rent Scanner Card (Warm Funnel into SolScavenger.com)
 */
export function buildRentMenuCard() {
  const lines = [
    `🧹 <b>${cBold('READ-ONLY SOL RENT SCANNER')}</b>`,
    `<i>${cSmall('check trapped sol without connecting a wallet')}</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>💎 <b>${cBold('HOW MUCH SOL IS STUCK?')}</b>`,
    `• Every Solana memecoin you bought &amp; sold leaves a dormant token account locking <code>~0.00204 SOL</code>.`,
    `• Active traders often have <b>0.05 – 0.80+ SOL</b> trapped on-chain.`,
    `• Run <code>/rent &lt;your_public_wallet&gt;</code> right here to check <b>100% read-only</b>!</blockquote>`,
    ``,
    `🛡️ <i>Zero private keys · Verify every account on Solscan before reclaiming on SolScavenger.com.</i>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔍 𝗧𝗲𝘀𝘁 𝗗𝗲𝗺𝗼 𝗥𝗲𝗻𝘁 𝗦𝗰𝗮𝗻', callback_data: 'cb:rent:vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg' }],
        [
          { text: '🚀 𝗢𝗽𝗲𝗻 𝗦𝗼𝗹𝗦𝗰𝗮𝘃𝗲𝗻𝗴𝗲𝗿.𝗰𝗼𝗺', url: `${SITE_URL}/?utm_source=radar_bot&utm_medium=telegram` },
          { text: '🤖 𝗥𝗲𝗻𝘁 𝗕𝗼𝘁', url: `https://t.me/${SOLSCAVENGER_BOT_USERNAME}` }
        ],
        [{ text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }]
      ]
    }
  };
}

/**
 * 6. Dedicated Guide & Commands Card
 */
export function buildGuideCard() {
  const lines = [
    `📚 <b>${cBold('SCAVENGER RADAR — COMMAND GUIDE')}</b>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>🔍 <b>${cBold('SCANNING & FORENSICS')}</b>`,
    `▸ Paste any CA → Instant 4-Tab Terminal`,
    `▸ <code>/check &lt;CA&gt;</code> — Market + Safety + Insiders`,
    `▸ <code>/bundle &lt;CA&gt;</code> — Same-Slot Jito Bundle Audit`,
    `▸ <code>/rent &lt;wallet&gt;</code> — Read-Only Trapped SOL Check</blockquote>`,
    ``,
    `<blockquote>🎯 <b>${cBold('SMART MONEY & BUY-BOT')}</b>`,
    `▸ <code>/wallets</code> — Open Smart-Money Control Panel`,
    `▸ <code>/track &lt;wallet&gt; [Name]</code> — Track a whale wallet`,
    `▸ <code>/stop</code> / <code>/resume</code> — Instant Pause / Resume alerts`,
    `▸ <code>/buybot &lt;CA&gt; [minUsd]</code> — Live Group Buy-Bot</blockquote>`,
    ``,
    `<blockquote>💎 <b>${cBold('PRO, SPONSORS & EARNINGS')}</b>`,
    `▸ <code>/upgrade</code> — Pro (<code>${TIERS.pro_dm.sol} SOL</code>) &amp; Lifetime (<code>${TIERS.lifetime.sol} SOL</code>)`,
    `▸ <code>/sponsor</code> — Book 24h Ad Footer (<code>${TIERS.sponsor_24h.sol} SOL</code>)`,
    `▸ <code>/ref</code> — 20% SOL Partner Referral Dashboard`,
    `▸ <code>/verify &lt;tx&gt;</code> — Manual TX Payment Verification</blockquote>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🔍 𝗟𝗶𝘃𝗲 𝗗𝗲𝗺𝗼 ($BONK)', callback_data: `cb:demo:${DEMO_TOKEN_MINT}` },
          { text: '⭐ 𝗕𝘂𝘆 𝗣𝗿𝗼', callback_data: 'cb:menu:upgrade' }
        ],
        [{ text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }]
      ]
    }
  };
}

/**
 * 7. Live Group Buy-Bot Alert Card
 */
export function buildBuyAlertCard({ token, buyer, solSpent, usdSpent, tokenAmount, txSig, sponsor = null, adFree = false }) {
  const dexUrl = `https://dexscreener.com/solana/${token.pairAddress || token.mint}`;
  const txUrl = `https://solscan.io/tx/${txSig}`;
  const buyerUrl = `https://solscan.io/account/${buyer}`;

  const lines = [
    `${buyerTierLabel(solSpent)}  ┃  <b><a href="${dexUrl}">$${cBold(token.symbol)}</a></b>`,
    whaleBuyBar(solSpent),
    ``,
    `<blockquote>▸ <b>𝗦𝗽𝗲𝗻𝘁:</b> <code>${solSpent.toFixed(3)} SOL</code> (<code>${fmtUsd(usdSpent)}</code>)`,
    ...(tokenAmount > 0 ? [`▸ <b>𝗚𝗼𝘁:</b>   <code>${Number(tokenAmount).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${escapeHtml(token.symbol)}</code>`] : []),
    `▸ <b>𝗕𝘂𝘆𝗲𝗿:</b> <a href="${buyerUrl}"><code>${shortAddr(buyer)}</code></a>  ┃  <a href="${txUrl}">TX ↗</a>`,
    `▸ <b>𝗠𝗖𝗮𝗽:</b>  <code>${fmtUsd(token.marketCap)}</code>  ┃  <b>𝗟𝗶𝗾:</b> <code>${fmtUsd(token.liquidityUsd)}</code></blockquote>`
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
          { text: '📋 𝗖𝗼𝗽𝘆 𝗖𝗔', copy_text: { text: token.mint } },
          { text: '🔍 𝗦𝗰𝗮𝗻 𝗧𝗼𝗸𝗲𝗻', callback_data: `cb:ref:${token.mint}` }
        ]
      ]
    }
  };
}

/**
 * 8. Smart-Money Single Wallet & Multi-Wallet Confluence Alert Cards
 */
export function buildSmartWalletAlertCard({ wallet, label, side, token, solAmount, usdAmount, txSig, isConfluence = false, confluenceCount = 1, confluenceWallets = [] }) {
  const dexUrl = `https://dexscreener.com/solana/${token.pairAddress || token.mint}`;
  const txUrl = `https://solscan.io/tx/${txSig}`;
  const walletUrl = `https://solscan.io/account/${wallet}`;

  const header = isConfluence
    ? `🚨 <b>${cBold(`CONFLUENCE (${confluenceCount} WALLETS)`)}  ┃  <a href="${dexUrl}">$${cBold(token.symbol)}</a></b>`
    : `${side === 'BUY' ? '🎯' : '📤'} <b>${cBold(`SMART MONEY ${side}`)}  ┃  <a href="${dexUrl}">$${cBold(token.symbol)}</a></b>`;

  const lines = [
    header,
    `<code>${token.mint}</code>`,
    ``,
    `<blockquote>⚡ <b>${cBold('SIGNAL BREAKDOWN')}</b>`,
    ...(isConfluence
      ? [
          `▸ <b>𝗪𝗮𝗹𝗹𝗲𝘁𝘀 (𝟱𝗺):</b> <code>${confluenceCount} unique smart wallets</code>`,
          `▸ <b>𝗧𝗿𝗶𝗴𝗴𝗲𝗿:</b> <b>${escapeHtml(label || shortAddr(wallet))}</b> (<code>${solAmount.toFixed(3)} SOL</code> / <code>${fmtUsd(usdAmount)}</code>)`
        ]
      : [
          `▸ <b>𝗪𝗮𝗹𝗹𝗲𝘁:</b> <a href="${walletUrl}"><b>${escapeHtml(label || shortAddr(wallet))}</b></a>`,
          `▸ <b>𝗦𝗶𝘇𝗲:</b>   <code>${solAmount.toFixed(3)} SOL</code> (<code>${fmtUsd(usdAmount)}</code>)`
        ]),
    `▸ <b>𝗠𝗖𝗮𝗽:</b>   <code>${fmtUsd(token.marketCap)}</code>  ┃  <b>𝗟𝗶𝗾:</b> <code>${fmtUsd(token.liquidityUsd)}</code>`,
    `▸ <b>𝗔𝗴𝗲:</b>    <code>${fmtAge(token.pairCreatedAt)}</code>  ┃  <a href="${txUrl}">Solscan TX ↗</a></blockquote>`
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
          { text: '📋 𝗖𝗼𝗽𝘆 𝗖𝗔', copy_text: { text: token.mint } },
          { text: '🔍 𝗙𝘂𝗹𝗹 𝗦𝗰𝗮𝗻', callback_data: `cb:ref:${token.mint}` },
          { text: '🔬 𝗕𝘂𝗻𝗱𝗹𝗲', callback_data: `cb:tab:bd:${token.mint}` }
        ],
        [
          { text: '🔕 𝗣𝗮𝘂𝘀𝗲 𝗔𝗹𝗲𝗿𝘁𝘀', callback_data: 'cb:mute' },
          { text: '❌ 𝗨𝗻𝘁𝗿𝗮𝗰𝗸 𝗪𝗮𝗹𝗹𝗲𝘁', callback_data: `cb:untrk:${wallet}` }
        ]
      ]
    }
  };
}

/**
 * 9. Smart-Money Control Panel (Manage, Pause, Resume, Untrack, Clear All)
 */
export function buildSmartWalletsMenuCard({ wallets = {}, maxWallets = 2, isPaused = false, isPro = false }) {
  const entries = Object.entries(wallets);
  const statusBadge = isPaused ? '🔕 𝗣𝗔𝗨𝗦𝗘𝗗' : '🔔 𝗔𝗖𝗧𝗜𝗩𝗘';

  const listLines =
    entries.length > 0
      ? entries.map(([w, lbl], i) => `▸ ${i + 1}. <b>${escapeHtml(lbl)}</b> — <code>${shortAddr(w)}</code>`)
      : ['<i>No smart wallets tracked yet. Tap below to import or run /track.</i>'];

  const lines = [
    `🎯 <b>${cBold('SMART-MONEY CONTROL PANEL')}</b>  ┃  <code>${statusBadge}</code>`,
    `Plan: <code>${isPro ? '⭐ PRO' : '🆓 FREE'}</code>  ·  Slots: <code>${entries.length}/${maxWallets}</code>  ·  Confluence: <code>${isPro ? '✅ ON' : '🔒 PRO'}</code>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>👛 <b>${cBold('TRACKED WALLETS')}</b> <i>(min alert ≥ 0.5 SOL · 15s anti-flood)</i>`,
    ...listLines,
    `</blockquote>`,
    ``,
    `➕ <b>Add custom:</b> <code>/track &lt;SOL_wallet&gt; [Label]</code>`,
    `🛑 <b>Instant mute:</b> <code>/stop</code> or tap <b>Pause Alerts</b> below.`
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
    isPaused
      ? { text: '🔔 𝗥𝗲𝘀𝘂𝗺𝗲 𝗔𝗹𝗲𝗿𝘁𝘀', callback_data: 'cb:unmute' }
      : { text: '🔕 𝗣𝗮𝘂𝘀𝗲 𝗔𝗹𝗹 𝗔𝗹𝗲𝗿𝘁𝘀', callback_data: 'cb:mute' },
    entries.length > 0
      ? { text: '🗑️ 𝗖𝗹𝗲𝗮𝗿 𝗔𝗹𝗹', callback_data: 'cb:clearw' }
      : { text: '🎯 𝗜𝗺𝗽𝗼𝗿𝘁 𝗧𝗿𝗮𝗱𝗲𝗿𝘀', callback_data: 'cb:starter' }
  ]);

  if (entries.length > 0 && entries.length < maxWallets) {
    rows.push([{ text: '🎯 𝗜𝗺𝗽𝗼𝗿𝘁 𝗖𝘂𝗿𝗮𝘁𝗲𝗱 𝗧𝗿𝗮𝗱𝗲𝗿𝘀', callback_data: 'cb:starter' }]);
  }

  rows.push([
    { text: `⭐ 𝗨𝗻𝗹𝗼𝗰𝗸 50 (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:menu:upgrade' },
    { text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }
  ]);

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

/**
 * 10. Read-Only /rent Result Card
 */
export function buildRentBridgeCard(audit) {
  const solscanUrl = `https://solscan.io/account/${audit.address}`;
  const claimUrl = `${SITE_URL}/?wallet=${encodeURIComponent(audit.address)}&utm_source=radar_bot&utm_medium=telegram`;

  const lines = [
    `🧹 <b>${cBold('READ-ONLY SOL RENT INSPECTION')}</b>`,
    `👛 <a href="${solscanUrl}"><code>${audit.address}</code></a>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>💎 <b>${cBold('VERIFIED ON-CHAIN BALANCE')}</b>`,
    `▸ <b>𝗘𝗺𝗽𝘁𝘆 𝗔𝗰𝗰𝗼𝘂𝗻𝘁𝘀:</b>  <code>${audit.emptyCount}</code> (of ${audit.totalTokenAccounts} total)`,
    `▸ <b>𝗥𝗲𝗰𝗹𝗮𝗶𝗺𝗮𝗯𝗹𝗲 𝗦𝗢𝗟:</b> <code>${audit.netSol.toFixed(4)} SOL</code> (<code>~${fmtUsd(audit.netUsd)}</code>)`,
    `▸ <b>𝗔𝗰𝘁𝗶𝘃𝗲 𝗔𝗽𝗽𝗿𝗼𝘃𝗮𝗹𝘀:</b> <code>${audit.approvals.length}</code>`,
    `▸ <b>𝟬-𝗦𝗢𝗟 𝗚𝗮𝘀𝗹𝗲𝘀𝘀:</b>    ${audit.isGaslessEligible ? '⚡ Eligible' : 'Standard'}</blockquote>`,
    ``,
    audit.emptyCount > 0
      ? `🛡️ <i>First time? Test a burner wallet with 0.05 SOL first and verify every instruction in Phantom before signing.</i>`
      : `✅ <i>This wallet is already clean — zero empty token accounts detected.</i>`
  ];

  const rows = [];
  if (audit.emptyCount > 0) {
    rows.push([{ text: `⚡ 𝗥𝗲𝗰𝗹𝗮𝗶𝗺 ${audit.netSol.toFixed(4)} SOL ↗`, url: claimUrl }]);
  }
  rows.push([
    { text: '🔎 𝗦𝗼𝗹𝘀𝗰𝗮𝗻', url: solscanUrl },
    { text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }
  ]);

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

/**
 * 11. Pro Upgrade & Feature Comparison Menu Card
 */
export function buildUpgradeMenuCard(subInfo, solPriceUsd = 60) {
  const statusLine = subInfo?.isPro
    ? `✅ <b>𝗔𝗰𝘁𝗶𝘃𝗲 𝗣𝗹𝗮𝗻:</b> <code>${escapeHtml(subInfo.tier.toUpperCase())}</code> (Expires: <code>${subInfo.expiresLabel}</code>)`
    : `🆓 <b>𝗖𝘂𝗿𝗿𝗲𝗻𝘁 𝗣𝗹𝗮𝗻:</b> <code>FREE</code> (<code>${LIMITS.FREE_WALLETS}</code> wallets · Confluence 🔒)`;

  const usd = (s) => fmtUsd(s * solPriceUsd);

  const lines = [
    `⭐ <b>${cBold('SCAVENGER RADAR — PRO PLANS')}</b>`,
    statusLine,
    `<i>${cSmall('5x–10x cheaper than cielo ($59/mo) & raybot (0.5–3 sol/mo)')}</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>⚡ <b>${cBold('PRO TRADER')} — <code>${TIERS.pro_dm.sol} SOL/mo</code> (~${usd(TIERS.pro_dm.sol)})</b>`,
    `▸ 🎯 Track <b>${TIERS.pro_dm.maxWallets} smart wallets</b> (vs 2 Free)`,
    `▸ 🚨 Unlock <b>&lt;2s 3-Wallet Confluence Signals</b>`,
    `▸ 🔬 <b>Unlimited</b> Deep Bundle audits (0s cooldown)`,
    `▸ 🧹 <b>100% Ad-Free</b> scans</blockquote>`,
    ``,
    `<blockquote>👑 <b>${cBold('FOUNDING LIFETIME')} — <code>${TIERS.lifetime.sol} SOL</code> (~${usd(TIERS.lifetime.sol)})</b>`,
    `▸ <b>100 smart wallets FOREVER</b> · Capped at 20 seats!</blockquote>`,
    ``,
    `<blockquote>🔔 <b>${cBold('GROUP PRO BUY-BOT')} — <code>${TIERS.group_pro.sol} SOL/mo</code> (~${usd(TIERS.group_pro.sol)})</b>`,
    `▸ Uncapped swaps + <b>Zero Sponsor Footers</b> + Group Confluence</blockquote>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: `⚡ 𝗕𝘂𝘆 𝗣𝗿𝗼 𝗠𝗼𝗻𝘁𝗵𝗹𝘆 (${TIERS.pro_dm.sol} SOL)`, callback_data: 'cb:pay:pro_dm' }],
        [{ text: `👑 𝗙𝗼𝘂𝗻𝗱𝗶𝗻𝗴 𝗟𝗶𝗳𝗲𝘁𝗶𝗺𝗲 (${TIERS.lifetime.sol} SOL)`, callback_data: 'cb:pay:lifetime' }],
        [{ text: `🔔 𝗚𝗿𝗼𝘂𝗽 𝗣𝗿𝗼 𝗕𝘂𝘆-𝗕𝗼𝘁 (${TIERS.group_pro.sol} SOL)`, callback_data: 'cb:pay:group_pro' }],
        [
          { text: `🔥 𝗕𝗼𝗼𝗸 𝗔𝗱 (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:menu:sponsor' },
          { text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 12. Automated On-Chain SOL Checkout Invoice Card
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
    `🧾 <b>${cBold('AUTOMATED SOL CHECKOUT')}</b>`,
    `Plan: <b>${escapeHtml(intent.label)}</b>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>💎 <b>${cBold('STEP 1 — SEND EXACT SOL')}</b>`,
    `▸ <b>𝗔𝗺𝗼𝘂𝗻𝘁:</b> <code>${exactSol}</code> SOL (<code>~${approxUsd}</code>)`,
    `▸ <b>𝗧𝗿𝗲𝗮𝘀𝘂𝗿𝘆 𝗪𝗮𝗹𝗹𝗲𝘁:</b>`,
    `<code>${TREASURY_WALLET}</code>`,
    `▸ <b>𝗠𝗲𝗺𝗼 (Optional):</b> <code>${intent.memo}</code></blockquote>`,
    ``,
    `<blockquote>⚡ <b>${cBold('STEP 2 — INSTANT UNLOCK')}</b>`,
    `▸ Auto-activates in <b>5–15s</b> via Helius, OR tap <b>"✅ I've Paid — Check Now"</b> below!`,
    `▸ Manual backup: <code>/verify &lt;tx_signature&gt;</code></blockquote>`,
    ``,
    `<i>⏱️ Expires in 30m · 100% direct to public treasury (zero custody).</i>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [payButton(`⚡ 𝗢𝗽𝗲𝗻 𝗤𝗥 / 𝗣𝗮𝘆 ${exactSol} SOL`, payUrl, isGroup)],
        [
          { text: '📋 𝗖𝗼𝗽𝘆 𝗪𝗮𝗹𝗹𝗲𝘁', copy_text: { text: TREASURY_WALLET } },
          { text: `📋 𝗖𝗼𝗽𝘆 ${exactSol}`, copy_text: { text: exactSol } }
        ],
        [{ text: "✅ 𝗜'𝘃𝗲 𝗣𝗮𝗶𝗱 — 𝗖𝗵𝗲𝗰𝗸 𝗡𝗼𝘄", callback_data: `cb:chkpay:${intent.id}` }],
        [
          { text: '🔎 𝗦𝗼𝗹𝘀𝗰𝗮𝗻', url: `https://solscan.io/account/${TREASURY_WALLET}` },
          { text: '⬅️ 𝗣𝗹𝗮𝗻𝘀', callback_data: 'cb:menu:upgrade' },
          { text: '🏠 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 13. B2B Clean-Token Sponsor Footer Booking Card
 */
export function buildSponsorMenuCard(activeSponsor, solPriceUsd = 60) {
  const usd = (s) => fmtUsd(s * solPriceUsd);
  const lines = [
    `🔥 <b>${cBold('BOOK A CLEAN-TOKEN SPONSOR SLOT')}</b>`,
    `<i>${cSmall('50x cheaper than dexscreener ($299) — reach active solana traders')}</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>📊 <b>${cBold('EXCLUSIVE PACKAGES (1 SLOT LIVE)')}</b>`,
    `▸ 🔥 <b>𝟮𝟰𝗵 𝗙𝗼𝘂𝗻𝗱𝗶𝗻𝗴 𝗦𝗹𝗼𝘁:</b> <code>${TIERS.sponsor_24h.sol} SOL</code> (~${usd(TIERS.sponsor_24h.sol)})`,
    `▸ 🚀 <b>𝟳𝟮𝗵 𝗙𝗲𝗮𝘁𝘂𝗿𝗲𝗱 𝗣𝗮𝗰𝗸:</b> <code>${TIERS.sponsor_72h.sol} SOL</code> (~${usd(TIERS.sponsor_72h.sol)})</blockquote>`,
    ``,
    `<blockquote>🛡️ <b>${cBold('CLEAN-TOKEN INTEGRITY RULE')}</b>`,
    `▸ Only tokens passing Mint/Freeze &amp; low-bundle scans accepted.`,
    `▸ After payment, activate live footer via:`,
    `<code>/setad $TICKER - Clean Scan | https://dexscreener.com/...</code></blockquote>`,
    ``,
    activeSponsor
      ? `🟢 <b>𝗖𝘂𝗿𝗿𝗲𝗻𝘁𝗹𝘆 𝗟𝗶𝘃𝗲:</b> ${escapeHtml(activeSponsor.text)}`
      : `🟢 <b>𝗦𝘁𝗮𝘁𝘂𝘀:</b> Slot is <b>OPEN NOW</b> for immediate placement!`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: `🔥 𝗕𝗼𝗼𝗸 24h 𝗦𝗹𝗼𝘁 (${TIERS.sponsor_24h.sol} SOL)`, callback_data: 'cb:pay:sponsor_24h' }],
        [{ text: `🚀 𝗕𝗼𝗼𝗸 72h 𝗣𝗮𝗰𝗸 (${TIERS.sponsor_72h.sol} SOL)`, callback_data: 'cb:pay:sponsor_72h' }],
        [
          { text: '📢 𝗜𝗻𝘁𝗲𝗹 𝗙𝗲𝗲𝗱', url: INTEL_CHANNEL_URL },
          { text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 14. Donate / Tip Card
 */
export function buildDonateCard(isGroup = false) {
  const lines = [
    `💚 <b>${cBold('SUPPORT SCAVENGER RADAR')}</b>`,
    `<i>${cSmall('back independent open-source solana builders')}</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>💎 <b>${cBold('PUBLIC SOL / USDC TREASURY')}</b>`,
    `<code>${TREASURY_WALLET}</code>`,
    ``,
    `▸ Tap <b>Copy Treasury Address</b> or pick a 1-tap Solana Pay QR below.`,
    `▸ 100% non-custodial public receiving wallet only.</blockquote>`
  ];

  const tipBtn = (amt) =>
    payButton(
      `💚 𝗧𝗶𝗽 ${amt} SOL`,
      buildPayUrl({ amount: amt, label: `Tip ${amt} SOL`, mode: 'donate' }),
      isGroup
    );

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: '📋 𝗖𝗼𝗽𝘆 𝗧𝗿𝗲𝗮𝘀𝘂𝗿𝘆 𝗔𝗱𝗱𝗿𝗲𝘀𝘀', copy_text: { text: TREASURY_WALLET } }],
        [tipBtn('0.02'), tipBtn('0.05')],
        [tipBtn('0.10'), tipBtn('0.25')],
        [
          { text: '🔎 𝗦𝗼𝗹𝘀𝗰𝗮𝗻', url: `https://solscan.io/account/${TREASURY_WALLET}` },
          { text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

/**
 * 15. Partner / Caller 20% Instant SOL Referral Dashboard
 */
export function buildReferralCard(userId, stats = { count: 0, earnedSol: 0 }, botUsername = RADAR_BOT_USERNAME) {
  const refLink = `https://t.me/${botUsername}?start=ref_${userId}`;
  const proKickback = (TIERS.pro_dm.sol * (LIMITS.REFERRAL_SPLIT_PCT / 100)).toFixed(3);
  const lifeKickback = (TIERS.lifetime.sol * (LIMITS.REFERRAL_SPLIT_PCT / 100)).toFixed(3);

  const lines = [
    `💰 <b>${cBold(`PARTNER REFERRAL ENGINE (${LIMITS.REFERRAL_SPLIT_PCT}%)`)}</b>`,
    `<i>${cSmall('earn instant sol on every pro, group pro, lifetime & sponsor upgrade')}</i>`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `<blockquote>🔗 <b>${cBold('YOUR PERSONAL LINK')}</b>`,
    `<code>${refLink}</code>`,
    ``,
    `▸ 👥 <b>𝗥𝗲𝗳𝗲𝗿𝗿𝗲𝗱 𝗨𝘀𝗲𝗿𝘀:</b> <code>${stats.count}</code>`,
    `▸ 💎 <b>𝗘𝗮𝗿𝗻𝗲𝗱 𝗦𝗢𝗟:</b>     <code>${Number(stats.earnedSol || 0).toFixed(4)} SOL</code>`,
    `▸ ⚡ <b>𝗣𝗮𝘆𝗼𝘂𝘁𝘀:</b> <code>${proKickback} SOL</code>/Pro · <code>${lifeKickback} SOL</code>/Lifetime</blockquote>`,
    ``,
    `👛 Set payout wallet: <code>/setpayout &lt;SOL_wallet&gt;</code>`
  ];

  return {
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: '📋 𝗖𝗼𝗽𝘆 𝗥𝗲𝗳𝗲𝗿𝗿𝗮𝗹 𝗟𝗶𝗻𝗸', copy_text: { text: refLink } }],
        [{ text: '📤 𝗦𝗵𝗮𝗿𝗲 𝗼𝗻 𝗧𝗲𝗹𝗲𝗴𝗿𝗮𝗺', url: `https://t.me/share/url?url=${encodeURIComponent(refLink)}&text=${encodeURIComponent('Free real-time Solana bundle, rug & smart-money scanner on Telegram (zero wallet connect):')}` }],
        [
          { text: '⭐ 𝗣𝗿𝗼 𝗣𝗹𝗮𝗻𝘀', callback_data: 'cb:menu:upgrade' },
          { text: '🏠 𝗠𝗮𝗶𝗻 𝗠𝗲𝗻𝘂', callback_data: 'cb:home' }
        ]
      ]
    }
  };
}

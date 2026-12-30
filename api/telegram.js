/**
 * api/telegram.js
 * @SolScavengersbot — Non-Custodial Solana Rent-Checker & Token Approval Scanner Bot
 *
 * Serverless Vercel webhook for Telegram DMs & Solana community group chats.
 * - Visual banner card on /start + clean visual status badges
 * - Interactive inline buttons (Try Demo Scan, Safety & Fees, Refresh Scan, Approvals Scan)
 * - Zero custody: only inspects public base58 Solana wallet addresses
 * - Scans SPL Token + Token-2022 empty accounts (~0.00203928 SOL each) & active delegate approvals
 * - Detects 0-SOL wallets eligible for atomic Gasless Fee Sponsorship
 */

import { trackRentBotEvent } from './_radar/analytics.js';

const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const BASE58_ADDR_RE = /\b([1-9A-HJ-NP-Za-km-z]{32,44})\b/;
const SITE_URL = 'https://solscavenger.com';
const BOT_BANNER_URL = `${SITE_URL}/bot-banner.jpg`;
const DEMO_WALLET = 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg';
const DEFAULT_BOT_USERNAME = 'SolScavengersbot';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function shortAddr(addr) {
  if (!addr || addr.length < 10) return addr || '';
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

function getRpcUrl() {
  return (
    process.env.RPC_MAINNET ||
    process.env.HELIUS_RPC_URL ||
    process.env.VITE_RPC_MAINNET ||
    'https://api.mainnet-beta.solana.com'
  );
}

function getFeePercent() {
  const raw = Number(process.env.VITE_FEE_PERCENT ?? 20);
  if (!Number.isFinite(raw)) return 20;
  return Math.max(0, Math.min(50, raw));
}

async function rpcCall(rpcUrl, method, params) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(9000)
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || 'RPC error');
  return json.result;
}

async function fetchSolPriceUsd() {
  try {
    const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd', {
      signal: AbortSignal.timeout(3500)
    });
    if (res.ok) {
      const data = await res.json();
      const price = Number(data?.solana?.usd);
      if (Number.isFinite(price) && price > 0) return price;
    }
  } catch {
    // fallback below
  }
  return 145;
}

export async function auditSolanaWallet(address) {
  const rpcUrl = getRpcUrl();

  const [balRes, splRes, t22Res, solPriceUsd, minSplRent] = await Promise.all([
    rpcCall(rpcUrl, 'getBalance', [address, { commitment: 'confirmed' }]),
    rpcCall(rpcUrl, 'getTokenAccountsByOwner', [address, { programId: TOKEN_PROGRAM_ID }, { encoding: 'jsonParsed' }]),
    rpcCall(rpcUrl, 'getTokenAccountsByOwner', [address, { programId: TOKEN_2022_PROGRAM_ID }, { encoding: 'jsonParsed' }]),
    fetchSolPriceUsd(),
    rpcCall(rpcUrl, 'getMinimumBalanceForRentExemption', [165]).catch(() => 754475)
  ]);

  const solBalance = (balRes?.value || 0) / 1e9;
  const minRent165 = Number(minSplRent || 754475);
  const WSOL_MINT = 'So11111111111111111111111111111111111111112';
  const allAccounts = [
    ...(Array.isArray(splRes?.value) ? splRes.value.map((a) => ({ ...a, program: 'SPL' })) : []),
    ...(Array.isArray(t22Res?.value) ? t22Res.value.map((a) => ({ ...a, program: 'Token-2022' })) : [])
  ];

  let emptyCount = 0;
  let emptyLamports = 0;
  let excessRentCount = 0;
  let excessRentLamports = 0;
  let wsolCount = 0;
  let wsolLamports = 0;
  const approvals = [];

  for (const item of allAccounts) {
    const info = item?.account?.data?.parsed?.info;
    if (!info) continue;

    const amountStr = String(info?.tokenAmount?.amount ?? '0');
    const state = info?.state || 'initialized';
    const isNative = Boolean(info?.isNative) || info?.mint === WSOL_MINT;
    const lamports = Number(item?.account?.lamports || minRent165);
    const space = Number(item?.account?.space || item?.account?.data?.space || 165);

    if (isNative && state !== 'frozen' && lamports > 0) {
      wsolCount += 1;
      wsolLamports += lamports;
    } else if (amountStr === '0' && state !== 'frozen' && !isNative) {
      emptyCount += 1;
      emptyLamports += lamports;
    } else if (amountStr !== '0' && state !== 'frozen' && !isNative && space === 165 && (lamports - minRent165) >= 10000) {
      excessRentCount += 1;
      excessRentLamports += (lamports - minRent165);
    }

    if (info.delegate) {
      approvals.push({
        pubkey: item.pubkey,
        mint: info.mint || '',
        delegate: info.delegate,
        amountUi: info?.delegatedAmount?.uiAmountString || String(info?.delegatedAmount?.amount || '0'),
        program: item.program
      });
    }
  }

  const feePct = getFeePercent();
  const feeableLamports = emptyLamports + excessRentLamports;
  const totalReclaimLamports = feeableLamports + wsolLamports;
  const grossSol = totalReclaimLamports / 1e9;
  const netSol = (wsolLamports / 1e9) + (feeableLamports / 1e9) * (1 - feePct / 100);
  const netUsd = netSol * solPriceUsd;

  return {
    address,
    solBalance,
    totalTokenAccounts: allAccounts.length,
    emptyCount,
    excessRentCount,
    excessRentSol: excessRentLamports / 1e9,
    wsolCount,
    wsolSol: wsolLamports / 1e9,
    grossSol,
    netSol,
    netUsd,
    solPriceUsd,
    feePct,
    isGaslessEligible: solBalance < 0.00001 && (emptyCount > 0 || excessRentCount > 0 || wsolCount > 0),
    approvals
  };
}

function buildWelcomeMessage(botUsername) {
  const caption = [
    `🟢 <b>SOLSCAVENGER</b>  ·  <code>Solana Mainnet</code>`,
    `<i>Non-Custodial Rent Recovery &amp; Wallet Security Scanner</i>`,
    ``,
    `👇 <b>Paste any public Solana wallet address</b> to instantly check:`,
    `💎 <b>Locked SOL Rent</b> — empty SPL &amp; Token-2022 accounts (<code>~0.00204 SOL</code> each)`,
    `🛡️ <b>Token Approvals</b> — active smart-contract delegate spenders`,
    `⚡ <b>0-SOL Gasless Check</b> — reclaim even with <code>0.0000 SOL</code> balance`,
    ``,
    `<b>Quick Commands</b>`,
    `🔍 <code>/scan &lt;address&gt;</code> — Full rent &amp; security audit`,
    `🛡️ <code>/approvals &lt;address&gt;</code> — Delegate approval scan`,
    `🔐 <code>/safety</code> — Non-custodial security &amp; fee details`,
    ``,
    `<i>Read-only public inspection. Never share seed phrases or private keys.</i>`
  ].join('\n');

  const keyboard = {
    inline_keyboard: [
      [
        { text: '🚀 Launch SolScavenger', url: `${SITE_URL}/?utm_source=telegram&utm_medium=bot&utm_campaign=start` },
        { text: '🔍 Try Live Demo Scan', callback_data: `scan:${DEMO_WALLET}` }
      ],
      [
        { text: '🛡️ Revoke Approvals (0%)', url: `${SITE_URL}/?nav=tools&tool=revoke&utm_source=telegram&utm_medium=bot` },
        { text: '🔐 Safety & Fees', callback_data: 'safety' }
      ],
      [
        { text: '💰 Earn 20% Referrals', url: `${SITE_URL}/?nav=rewards&utm_source=telegram&utm_medium=bot` },
        { text: '➕ Add to Group', url: `https://t.me/${botUsername}?startgroup=true` }
      ],
      [
        { text: '📡 Scavenger Radar (CA & Whale Bot)', url: `https://t.me/${process.env.TELEGRAM_RADAR_USERNAME || 'ScavengerRadarBot'}` }
      ]
    ]
  };

  return { text: caption, reply_markup: keyboard };
}

function buildSafetyMessage() {
  const feePct = getFeePercent();
  const text = [
    `🔐 <b>SOLSCAVENGER SECURITY &amp; TRANSPARENCY</b>`,
    ``,
    `✅ <b>100% Non-Custodial:</b> This bot only reads public on-chain data. SolScavenger never asks for seed phrases or private keys.`,
    `⚙️ <b>Native Solana Instructions:</b> Closures execute official SPL Token &amp; Token-2022 <code>CloseAccount</code> instructions signed inside your own wallet (Phantom, Solflare, Backpack, Ledger).`,
    `🧹 <b>Zero-Balance Filter:</b> 1-Click Reclaim strictly closes accounts with an exact balance of <code>0</code> — active tokens &amp; NFTs are never touched.`,
    `⚡ <b>0-SOL Gasless Sponsorship:</b> Drained wallets with <code>0 SOL</code> can still reclaim rent via atomic gas sponsorship.`,
    `💎 <b>Fee Structure:</b> Transparent <code>${feePct}%</code> protocol fee on recovered rent (<code>${100 - feePct}%</code> net straight to your wallet). Approval revokes &amp; cNFT burns are <b>0% fee</b>.`
  ].join('\n');

  return {
    text,
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🚀 Open SolScavenger', url: `${SITE_URL}/?utm_source=telegram&utm_medium=bot&utm_campaign=safety` },
          { text: '🔍 Try Live Demo Scan', callback_data: `scan:${DEMO_WALLET}` }
        ]
      ]
    }
  };
}

export function formatAuditReport(audit, mode = 'full') {
  const solscanUrl = `https://solscan.io/account/${audit.address}`;
  const claimUrl = `${SITE_URL}/w/${encodeURIComponent(audit.address)}?utm_source=telegram&utm_medium=bot&utm_campaign=audit`;
  const revokeUrl = `${SITE_URL}/?nav=tools&tool=revoke&utm_source=telegram&utm_medium=bot&utm_campaign=approvals`;
  const refUrl = `${SITE_URL}/?nav=rewards&utm_source=telegram&utm_medium=bot&utm_campaign=share`;

  if (mode === 'approvals') {
    const lines = [
      `🛡️ <b>SOLSCAVENGER SECURITY SCAN</b>`,
      `👛 Wallet: <a href="${solscanUrl}"><code>${escapeHtml(shortAddr(audit.address))}</code></a>`,
      ``
    ];

    if (audit.approvals.length === 0) {
      lines.push(`✅ <b>Status:</b> Clean — <code>0</code> active token delegate approvals found.`);
      lines.push(`<i>Scanned ${audit.totalTokenAccounts} SPL &amp; Token-2022 accounts on Solana Mainnet.</i>`);
    } else {
      lines.push(`⚠️ <b>Status:</b> <code>${audit.approvals.length}</code> active delegate ${audit.approvals.length === 1 ? 'approval' : 'approvals'} detected`);
      lines.push(``);
      for (const app of audit.approvals.slice(0, 6)) {
        lines.push(`• <code>${escapeHtml(shortAddr(app.mint))}</code> (${app.program}) → Spender <code>${escapeHtml(shortAddr(app.delegate))}</code>`);
      }
      if (audit.approvals.length > 6) {
        lines.push(`<i>+ ${audit.approvals.length - 6} more active approvals</i>`);
      }
      lines.push(``);
      lines.push(`Revoke unused approvals on-chain for <b>0% protocol fee</b>.`);
    }

    return {
      text: lines.join('\n'),
      reply_markup: {
        inline_keyboard: [
          [
            { text: audit.approvals.length > 0 ? `🛡️ Revoke ${audit.approvals.length} Approvals (0% Fee)` : '🛡️ Open Security Guard', url: revokeUrl }
          ],
          [
            { text: '💎 Full Rent Audit', callback_data: `scan:${audit.address}` },
            { text: '🔎 Solscan', url: solscanUrl }
          ]
        ]
      }
    };
  }

  const lines = [
    `🟢 <b>SOLSCAVENGER WALLET AUDIT</b>`,
    `👛 Wallet: <a href="${solscanUrl}"><code>${escapeHtml(shortAddr(audit.address))}</code></a>  ·  <code>${audit.solBalance.toFixed(4)} SOL</code>`,
    ``
  ];

  const hasReclaimable = audit.emptyCount > 0 || (audit.excessRentCount || 0) > 0 || (audit.wsolCount || 0) > 0;
  if (hasReclaimable) {
    if (audit.emptyCount > 0) {
      lines.push(`📦 <b>Empty Token Accounts:</b> <code>${audit.emptyCount}</code> <i>(of ${audit.totalTokenAccounts} scanned)</i>`);
    }
    if ((audit.excessRentCount || 0) > 0) {
      lines.push(`💧 <b>Excess Rent Refunds:</b> <code>${audit.excessRentCount}</code> active ${audit.excessRentCount === 1 ? 'account' : 'accounts'} <i>(keeps tokens safe)</i>`);
    }
    if ((audit.wsolCount || 0) > 0) {
      lines.push(`🟡 <b>Stuck Wrapped SOL (wSOL):</b> <code>+${(audit.wsolSol || 0).toFixed(4)} SOL</code> <i>(0% fee unwrap)</i>`);
    }
    lines.push(`💎 <b>Net Reclaimable SOL:</b> <code>+${audit.netSol.toFixed(4)} SOL</code> <i>(~$${audit.netUsd.toFixed(2)} USD)</i>`);
    if (audit.isGaslessEligible) {
      lines.push(`⚡ <b>0-SOL Gasless:</b> Eligible — reclaim without depositing gas first`);
    }
  } else {
    lines.push(`✅ <b>Empty Accounts &amp; Excess Rent:</b> <code>0</code> — wallet is clean`);
    lines.push(`🔥 <i>Tip: Burn dead rugpulls or sweep sub-$3 dust to SOL on SolScavenger.</i>`);
  }

  lines.push(``);
  if (audit.approvals.length > 0) {
    lines.push(`⚠️ <b>Security Check:</b> <code>${audit.approvals.length}</code> active token ${audit.approvals.length === 1 ? 'approval' : 'approvals'} found <i>(0% fee to revoke)</i>`);
  } else {
    lines.push(`🛡️ <b>Security Check:</b> <code>0</code> active delegate approvals (Clean)`);
  }

  lines.push(``);
  lines.push(`<i>Non-custodial • Also scans OpenBook/Serum Auto-Settle (~0.0234 SOL/market) on connect</i>`);

  const rows = [];
  if (hasReclaimable) {
    rows.push([{ text: `⚡ Reclaim +${audit.netSol.toFixed(4)} SOL Now`, url: claimUrl }]);
  } else {
    rows.push([{ text: '🔥 Open Dust Sweeper & Burner', url: claimUrl }]);
  }

  if (audit.approvals.length > 0) {
    rows.push([{ text: `🛡️ Revoke ${audit.approvals.length} Approvals (0% Fee)`, url: revokeUrl }]);
  }

  rows.push([
    { text: '🔄 Refresh Scan', callback_data: `scan:${audit.address}` },
    { text: '🛡️ Approvals', callback_data: `approvals:${audit.address}` }
  ]);

  rows.push([
    { text: '🔎 View on Solscan', url: solscanUrl },
    { text: '💰 Earn 20% Referrals', url: refUrl }
  ]);

  rows.push([
    { text: '📡 Scavenger Radar (CA & Whale Bot)', url: `https://t.me/${process.env.TELEGRAM_RADAR_USERNAME || 'ScavengerRadarBot'}` },
    { text: '📖 Open-Source Code', url: 'https://github.com/JoezealTech/solscavenger-dapp' }
  ]);

  return {
    text: lines.join('\n'),
    reply_markup: { inline_keyboard: rows }
  };
}

async function tgApi(token, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000)
  });
  return res.json().catch(() => ({ ok: false }));
}

async function sendWelcomeCard(botToken, chatId, replyTo, isPrivate, botUsername) {
  const welcome = buildWelcomeMessage(botUsername);
  const photoRes = await tgApi(botToken, 'sendPhoto', {
    chat_id: chatId,
    reply_to_message_id: isPrivate ? undefined : replyTo,
    photo: BOT_BANNER_URL,
    caption: welcome.text,
    parse_mode: 'HTML',
    reply_markup: welcome.reply_markup
  });

  if (!photoRes?.ok) {
    await tgApi(botToken, 'sendMessage', {
      chat_id: chatId,
      reply_to_message_id: isPrivate ? undefined : replyTo,
      text: welcome.text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: welcome.reply_markup
    });
  }
}

export default async function handler(req, res) {
  // Health check / dry-run preview / idempotent webhook registration
  if (req.method === 'GET') {
    if (req.query?.register === '1') {
      const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      if (!token) {
        return res.status(503).json({ ok: false, error: 'TELEGRAM_BOT_TOKEN not configured.' });
      }
      const secret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
      const [me, hook, cmds] = await Promise.all([
        tgApi(token, 'getMe', {}),
        tgApi(token, 'setWebhook', {
          url: `${SITE_URL}/api/telegram`,
          allowed_updates: ['message', 'edited_message', 'callback_query'],
          drop_pending_updates: true,
          ...(secret ? { secret_token: secret } : {})
        }),
        tgApi(token, 'setMyCommands', {
          commands: [
            { command: 'scan', description: 'Check locked SOL rent & active approvals for a wallet' },
            { command: 'approvals', description: 'Scan SPL & Token-2022 delegate spenders (0% fee revoke)' },
            { command: 'safety', description: 'Non-custodial security model & fee transparency' },
            { command: 'help', description: 'Show commands & quick links' }
          ]
        })
      ]);
      return res.status(200).json({
        ok: Boolean(me?.ok && hook?.ok && cmds?.ok),
        username: me?.result?.username ? `@${me.result.username}` : null,
        webhookSet: Boolean(hook?.ok),
        commandsSet: Boolean(cmds?.ok),
        webhookDescription: hook?.description || null
      });
    }

    const previewAddr = typeof req.query?.audit === 'string' ? req.query.audit.trim() : '';
    if (previewAddr && BASE58_ADDR_RE.test(previewAddr)) {
      try {
        const audit = await auditSolanaWallet(previewAddr);
        const report = formatAuditReport(audit, req.query?.mode === 'approvals' ? 'approvals' : 'full');
        return res.status(200).json({ ok: true, audit, report });
      } catch (err) {
        return res.status(500).json({ ok: false, error: err?.message || 'Audit failed' });
      }
    }

    return res.status(200).json({
      ok: true,
      bot: `@${DEFAULT_BOT_USERNAME}`,
      configured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      webhook: `${SITE_URL}/api/telegram`
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) {
    return res.status(503).json({ ok: false, error: 'TELEGRAM_BOT_TOKEN is not configured.' });
  }

  const expectedSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (expectedSecret) {
    const incomingSecret = req.headers?.['x-telegram-bot-api-secret-token'] || '';
    if (incomingSecret !== expectedSecret) {
      return res.status(401).json({ ok: false, error: 'Invalid Telegram webhook secret.' });
    }
  }

  const update = req.body;
  const botUsername = (process.env.TELEGRAM_BOT_USERNAME || DEFAULT_BOT_USERNAME).replace(/^@/, '');

  // Handle Interactive Inline Button Taps (callback_query)
  if (update?.callback_query) {
    const cb = update.callback_query;
    const chatId = cb.message?.chat?.id;
    const data = String(cb.data || '');

    try {
      await tgApi(botToken, 'answerCallbackQuery', {
        callback_query_id: cb.id,
        text: data === 'safety' ? 'Loading security details...' : 'Scanning Solana Mainnet...'
      });

      if (!chatId) return res.status(200).json({ ok: true, ignored: true });

      if (data === 'safety') {
        const safety = buildSafetyMessage();
        await tgApi(botToken, 'sendMessage', {
          chat_id: chatId,
          text: safety.text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
          reply_markup: safety.reply_markup
        });
        return res.status(200).json({ ok: true, action: 'cb_safety' });
      }

      if (data.startsWith('scan:') || data.startsWith('approvals:')) {
        const isApprovals = data.startsWith('approvals:');
        const addr = data.split(':')[1] || '';
        if (BASE58_ADDR_RE.test(addr)) {
          await tgApi(botToken, 'sendChatAction', { chat_id: chatId, action: 'typing' });
          const audit = await auditSolanaWallet(addr);
          const report = formatAuditReport(audit, isApprovals ? 'approvals' : 'full');
          await tgApi(botToken, 'sendMessage', {
            chat_id: chatId,
            text: report.text,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            reply_markup: report.reply_markup
          });
          return res.status(200).json({ ok: true, action: isApprovals ? 'cb_approvals' : 'cb_scan' });
        }
      }

      return res.status(200).json({ ok: true, action: 'cb_noop' });
    } catch (err) {
      return res.status(200).json({ ok: false, error: err?.message || 'Callback error' });
    }
  }

  const msg = update?.message || update?.edited_message;
  if (!msg || !msg.chat?.id || typeof msg.text !== 'string') {
    return res.status(200).json({ ok: true, ignored: true });
  }

  const chatId = msg.chat.id;
  const replyTo = msg.message_id;
  const rawText = msg.text.trim();
  const isPrivate = msg.chat.type === 'private';
  const lower = rawText.toLowerCase();

  try {
    if (lower.startsWith('/start') || lower.startsWith('/help')) {
      if (lower.startsWith('/start')) {
        const startPayload = rawText
          .replace(/^\/start(@\w+)?\s*/i, '')
          .trim()
          .replace(/^(memo_|scan_|w_)/i, '');
        if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(startPayload)) {
          await tgApi(botToken, 'sendChatAction', { chat_id: chatId, action: 'typing' });
          const audit = await auditSolanaWallet(startPayload);
          await trackRentBotEvent({
            userId: msg?.from?.id || chatId,
            chatId,
            isGroup: !isPrivate,
            chatTitle: msg?.chat?.title || '',
            event: 'memo_tg_scan',
            meta: `${audit.emptyCount} empty`
          });
          const report = formatAuditReport(audit, 'full');
          await tgApi(botToken, 'sendMessage', {
            chat_id: chatId,
            reply_to_message_id: isPrivate ? undefined : replyTo,
            text: report.text,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            reply_markup: report.reply_markup
          });
          return res.status(200).json({ ok: true, action: 'start_autoscan', address: startPayload });
        }
      }
      await trackRentBotEvent({ userId: msg?.from?.id || chatId, chatId, isGroup: !isPrivate, chatTitle: msg?.chat?.title || '', event: 'start' });
      await sendWelcomeCard(botToken, chatId, replyTo, isPrivate, botUsername);
      return res.status(200).json({ ok: true, action: 'welcome' });
    }

    if (lower.startsWith('/safety') || lower.startsWith('/fees')) {
      const safety = buildSafetyMessage();
      await tgApi(botToken, 'sendMessage', {
        chat_id: chatId,
        reply_to_message_id: isPrivate ? undefined : replyTo,
        text: safety.text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: safety.reply_markup
      });
      return res.status(200).json({ ok: true, action: 'safety' });
    }

    const isApprovalsCmd = lower.startsWith('/approvals') || lower.startsWith('/revoke');
    const isScanCmd = lower.startsWith('/scan') || lower.startsWith('/audit') || lower.startsWith('/check');

    const stripped = rawText.replace(/^\/\w+(@\w+)?\s*/i, '').trim();
    const match = stripped.match(BASE58_ADDR_RE);

    if (isScanCmd || isApprovalsCmd) {
      if (!match) {
        await tgApi(botToken, 'sendMessage', {
          chat_id: chatId,
          reply_to_message_id: isPrivate ? undefined : replyTo,
          text: `🔍 Please include a valid public Solana wallet address.\nExample: <code>${isApprovalsCmd ? '/approvals' : '/scan'} ${DEMO_WALLET}</code>`,
          parse_mode: 'HTML'
        });
        return res.status(200).json({ ok: true, action: 'usage_hint' });
      }
    } else if (!isPrivate) {
      return res.status(200).json({ ok: true, ignored: true });
    } else if (!match) {
      await sendWelcomeCard(botToken, chatId, replyTo, isPrivate, botUsername);
      return res.status(200).json({ ok: true, action: 'fallback_welcome' });
    }

    const address = match[1];
    await tgApi(botToken, 'sendChatAction', { chat_id: chatId, action: 'typing' });

    const audit = await auditSolanaWallet(address);
    await trackRentBotEvent({
      userId: msg?.from?.id || chatId,
      chatId,
      isGroup: !isPrivate,
      chatTitle: msg?.chat?.title || '',
      event: isApprovalsCmd ? 'approvals' : 'scan',
      meta: `${audit.emptyCount} empty`
    });
    const report = formatAuditReport(audit, isApprovalsCmd ? 'approvals' : 'full');

    await tgApi(botToken, 'sendMessage', {
      chat_id: chatId,
      reply_to_message_id: isPrivate ? undefined : replyTo,
      text: report.text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: report.reply_markup
    });

    return res.status(200).json({ ok: true, action: isApprovalsCmd ? 'approvals' : 'scan', address });
  } catch (err) {
    await tgApi(botToken, 'sendMessage', {
      chat_id: chatId,
      reply_to_message_id: isPrivate ? undefined : replyTo,
      text: `⚠️ Could not inspect that Solana address right now (RPC timeout or invalid account). Please try again in a moment.`,
      parse_mode: 'HTML'
    }).catch(() => {});
    return res.status(200).json({ ok: false, error: err?.message || 'Handler error' });
  }
}

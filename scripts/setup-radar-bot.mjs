/**
 * scripts/setup-radar-bot.mjs
 * One-command setup utility for @ScavengerRadarBot:
 *   1. Registers Telegram webhook -> https://solscavenger.com/api/radar
 *   2. Configures all Telegram slash commands cleanly
 *   3. Optionally provisions the 3 Helius Free Enhanced Webhooks (smart, buybot_free, pay)
 *
 * Usage:
 *   $env:TELEGRAM_RADAR_TOKEN="123456:ABC..."
 *   $env:HELIUS_API_KEY="your-helius-key"             # optional (for real-time webhooks)
 *   $env:HELIUS_WEBHOOK_SECRET="random-secret-string" # optional
 *   node scripts/setup-radar-bot.mjs
 */

import { TREASURY_WALLET, getStarterWallets } from '../api/_radar/config.js';

const TOKEN = process.env.TELEGRAM_RADAR_TOKEN;
const SECRET = process.env.TELEGRAM_RADAR_SECRET || '';
const HELIUS_KEY = process.env.HELIUS_API_KEY || '';
const HELIUS_SECRET = process.env.HELIUS_WEBHOOK_SECRET || '';
const SITE = 'https://solscavenger.com';

if (!TOKEN) {
  console.error('❌ Missing TELEGRAM_RADAR_TOKEN env var.');
  console.error('Example (PowerShell): $env:TELEGRAM_RADAR_TOKEN="123:ABC"; node scripts/setup-radar-bot.mjs');
  process.exit(1);
}

async function tg(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return res.json();
}

async function main() {
  const me = await tg('getMe', {});
  if (!me.ok) {
    console.error('❌ Invalid TELEGRAM_RADAR_TOKEN:', me);
    process.exit(1);
  }
  console.log(`✅ Connected to Telegram bot: @${me.result.username} (${me.result.first_name})`);

  const webhookPayload = {
    url: `${SITE}/api/radar`,
    allowed_updates: ['message', 'edited_message', 'callback_query'],
    drop_pending_updates: true
  };
  if (SECRET) webhookPayload.secret_token = SECRET;

  const wh = await tg('setWebhook', webhookPayload);
  console.log('✅ setWebhook:', wh);

  const commands = [
    { command: 'start', description: 'Open Scavenger Radar dashboard' },
    { command: 'check', description: 'Scan any Solana token CA (bundle, rug, insiders)' },
    { command: 'bundle', description: 'Deep slot-level sniper & bundle audit' },
    { command: 'track', description: 'Track a smart-money wallet in real time' },
    { command: 'wallets', description: 'View your tracked smart wallets' },
    { command: 'starter', description: 'Import curated top Solana smart wallets' },
    { command: 'buybot', description: 'Activate free Live Buy-Bot in this group' },
    { command: 'stopbuybot', description: 'Stop Live Buy-Bot for a token' },
    { command: 'rent', description: 'Read-only check of trapped SOL rent' },
    { command: 'upgrade', description: 'Pro Trader & Group Pro plans (SOL)' },
    { command: 'sponsor', description: 'Book a clean-token 24h/72h sponsor slot' },
    { command: 'donate', description: 'Support Scavenger Radar (SOL/USDC)' },
    { command: 'ref', description: 'Partner & caller 20% SOL referral link' },
    { command: 'verify', description: 'Manually verify a SOL payment TX' },
    { command: 'status', description: 'Check Radar system & quota status' },
    { command: 'help', description: 'Show all commands' }
  ];

  const cmdRes = await tg('setMyCommands', { commands });
  console.log('✅ setMyCommands:', cmdRes);

  if (HELIUS_KEY) {
    console.log('\n--- Provisioning Helius Free Enhanced Webhooks (3 / 5 slots) ---');
    const authHeader = HELIUS_SECRET ? `Bearer ${HELIUS_SECRET}` : undefined;
    const starterAddrs = getStarterWallets().map((w) => w.address);

    const defs = [
      {
        envName: 'HELIUS_SMART_WEBHOOK_ID',
        webhookURL: `${SITE}/api/helius-webhook?stream=smart`,
        transactionTypes: ['SWAP'],
        accountAddresses: starterAddrs,
        webhookType: 'enhanced',
        ...(authHeader ? { authHeader } : {})
      },
      {
        envName: 'HELIUS_BUYBOT_WEBHOOK_ID',
        webhookURL: `${SITE}/api/helius-webhook?stream=buybot`,
        transactionTypes: ['SWAP'],
        accountAddresses: ['DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'],
        webhookType: 'enhanced',
        ...(authHeader ? { authHeader } : {})
      },
      {
        envName: 'HELIUS_PAY_WEBHOOK_ID',
        webhookURL: `${SITE}/api/helius-webhook?stream=pay`,
        transactionTypes: ['TRANSFER'],
        accountAddresses: [TREASURY_WALLET],
        webhookType: 'enhanced',
        ...(authHeader ? { authHeader } : {})
      }
    ];

    for (const def of defs) {
      const { envName, ...payload } = def;
      const r = await fetch(`https://api.helius.xyz/v0/webhooks?api-key=${HELIUS_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await r.json().catch(() => ({}));
      if (r.ok && json.webhookID) {
        console.log(`✅ ${envName}=${json.webhookID}`);
      } else {
        console.warn(`⚠️ Could not auto-create ${envName}:`, r.status, json);
      }
    }
  } else {
    console.log('\nℹ️ Tip: Re-run with HELIUS_API_KEY set to auto-provision the 3 Helius real-time webhooks.');
  }
}

main().catch((err) => {
  console.error('❌ Setup error:', err);
  process.exit(1);
});

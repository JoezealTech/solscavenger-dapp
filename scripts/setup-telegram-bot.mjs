/**
 * scripts/setup-telegram-bot.mjs
 * Registers the @SolScavengerBot webhook on Vercel + sets official slash commands in Telegram.
 *
 * Usage:
 *   $env:TELEGRAM_BOT_TOKEN="123456:ABC..."
 *   node scripts/setup-telegram-bot.mjs
 */

const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
const secret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
const webhookUrl = (process.env.TELEGRAM_WEBHOOK_URL || 'https://solscavenger.com/api/telegram').trim();

if (!token) {
  console.error('Error: Set TELEGRAM_BOT_TOKEN in your environment first.');
  process.exit(1);
}

async function tg(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return res.json();
}

const me = await tg('getMe', {});
if (!me.ok) {
  console.error('Invalid TELEGRAM_BOT_TOKEN:', me);
  process.exit(1);
}
console.log(`Authenticated as @${me.result.username} (${me.result.first_name})`);

const hookPayload = {
  url: webhookUrl,
  allowed_updates: ['message', 'edited_message'],
  drop_pending_updates: true,
  ...(secret ? { secret_token: secret } : {})
};
const hookRes = await tg('setWebhook', hookPayload);
console.log('setWebhook:', hookRes);

const cmdRes = await tg('setMyCommands', {
  commands: [
    { command: 'scan', description: 'Check locked SOL rent & active approvals for a wallet' },
    { command: 'approvals', description: 'Scan SPL & Token-2022 delegate spenders (0% fee revoke)' },
    { command: 'safety', description: 'Non-custodial security model & fee transparency' },
    { command: 'help', description: 'Show commands & quick links' }
  ]
});
console.log('setMyCommands:', cmdRes);

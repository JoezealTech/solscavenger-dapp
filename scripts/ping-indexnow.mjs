/**
 * ping-indexnow.mjs
 * Submits all canonical SolScavenger URLs to the IndexNow API (Bing, ChatGPT Search,
 * DuckDuckGo, Yandex, Seznam) for near-instant indexing after deployment.
 */

const HOST = 'solscavenger.com';
const KEY = '9f4c2a8e7b1d6035a2e9c4f81d7b3a60';
const KEY_LOCATION = `https://${HOST}/${KEY}.txt`;

const URL_LIST = [
  `https://${HOST}/`,
  `https://${HOST}/llms.txt`,
  `https://${HOST}/sol-incinerator-alternative`,
  `https://${HOST}/claimyoursol-alternative`,
  `https://${HOST}/bonkbot-rent-recovery`,
  `https://${HOST}/trojan-bot-rent-recovery`,
  `https://${HOST}/photon-rent-recovery`,
  `https://${HOST}/bullx-rent-recovery`,
  `https://${HOST}/solana-dust-sweeper`,
  `https://${HOST}/openbook-rent-recovery`,
  `https://${HOST}/revoke-solana-approvals`,
  `https://${HOST}/burn-solana-tokens`,
  `https://${HOST}/gasless-solana-rent-recovery`
];

async function run() {
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: HOST,
      key: KEY,
      keyLocation: KEY_LOCATION,
      urlList: URL_LIST
    })
  });

  console.log(`[IndexNow] Status: ${res.status} ${res.statusText}`);
  const text = await res.text();
  if (text) console.log(`[IndexNow] Response: ${text.slice(0, 300)}`);
  if (!res.ok && res.status !== 202) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error('[IndexNow] Error:', err.message);
  process.exitCode = 1;
});

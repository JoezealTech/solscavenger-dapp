/**
 * api/cron/x-autopost.js
 * X-compliant daily auto-poster for @solscavenger0 via official X API v2 (OAuth 1.0a).
 *
 * Anti-ban & compliance design:
 * - Runs at most 1x/day via Vercel Cron (14:00 UTC / peak CT hours) — ~30 posts/mo (well under 500/mo Free tier).
 * - Original posts ONLY (never auto-replies, auto-DMs, auto-likes, or mass mentions).
 * - Checks live 24h on-chain protocol activity on Solana Mainnet to share genuine proof when claims happen;
 *   otherwise rotates through 14 unique, non-duplicate educational Solana wallet tips.
 * - Protected by CRON_SECRET so unauthorized callers cannot trigger posts.
 * - Supports ?dryRun=1 (with valid secret) to preview the exact tweet text without posting.
 */

import crypto from 'crypto';

const X_TWEETS_ENDPOINT = 'https://api.x.com/2/tweets';
const DEFAULT_FEE_WALLET = 'Axes8aiMjmkdt8aLt1DwVVQHZfv4Wr3wukxqnteHggd9';

const ROTATING_POSTS = [
  `Every Solana memecoin you traded on Pumpfun, Bonkbot, or Photon left ~0.00204 SOL locked in an empty token account.\n\nPaste your public address on solscavenger.com to check your trapped SOL read-only before connecting.`,
  `Have an old Solana trading bot wallet sitting at 0.000000 SOL?\n\nSolScavenger sponsors network gas atomically so you can still reclaim locked rent from empty SPL & Token-2022 accounts with 0 SOL in your wallet.\n\nsolscavenger.com/gasless-solana-rent-recovery`,
  `Most Solana traders know about ~0.00204 SOL token rent — few know about Serum & OpenBook DEX OpenOrders accounts.\n\nEach forgotten market account locks ~0.02336 SOL (11x normal rent). Scan all 6 DEX versions in 1 click:\n\nsolscavenger.com/openbook-rent-recovery`,
  `Quick Solana wallet hygiene check:\n\n1. Audit your public address read-only (no connect needed)\n2. Close empty 0-balance SPL & Token-2022 accounts\n3. Revoke stale token delegate approvals (0% fee)\n\nsolscavenger.com`,
  `Traded 300+ coins on Bonkbot, Trojan, or BullX?\n\nEach sold token leaves ~0.00204 SOL stranded on-chain — that's ~0.60+ SOL sitting idle in empty accounts.\n\nPreview your wallet read-only first:\nsolscavenger.com/bonkbot-rent-recovery`,
  `Wallet full of $0.30 memecoin dust and dead airdrops?\n\nSolScavenger's Jupiter v1 Dust Sweeper swaps sub-$3 dust into SOL AND closes the emptied accounts to unlock their ~0.00204 SOL rent deposits on top.\n\nsolscavenger.com/solana-dust-sweeper`,
  `Worried about old DeFi dApp approvals on your Solana wallet?\n\nScan your SPL & Token-2022 accounts for active delegate spenders and revoke them on-chain in 1 click (0% fee):\n\nsolscavenger.com/revoke-solana-approvals`,
  `Not sure how much SOL is locked in your Phantom, Solflare, or Backpack wallet?\n\nYou don't even have to connect to check — paste your public address into the Read-Only Audit on solscavenger.com for an instant count.`,
  `Closing empty 0-balance Solana token accounts does NOT affect past or future airdrops.\n\nAirdrops track your wallet's main public key & history — if a token is sent later, Solana simply creates a fresh account.\n\nsolscavenger.com`,
  `Stuck with zero-liquidity rugpulls or spam cNFTs cluttering your Solana wallet?\n\nPro Mode on SolScavenger lets you burn worthless tokens, spam NFTs, and Bubblegum cNFTs cleanly in batched transactions.\n\nsolscavenger.com/burn-solana-tokens`,
  `Need to consolidate tokens from an old burner wallet into your main Solana wallet?\n\nUse SolScavenger's Mass Send tool to batch-transfer SPL tokens + SOL and close emptied accounts in one flow:\n\nsolscavenger.com/?nav=tools&tool=mass-send`,
  `Active Trojan on Solana trader?\n\nExporting old bot keys into Phantom/Solflare locally and sweeping dormant empty accounts often unlocks 0.2 to 2.0+ SOL in forgotten rent deposits.\n\nGuide: solscavenger.com/trojan-bot-rent-recovery`,
  `Photon & BullX traders: rapid memecoin sniping leaves hundreds of 0-balance SPL accounts behind.\n\nAudit any public Solana address read-only in 3 seconds on solscavenger.com to see what's trapped on-chain.`,
  `Share SolScavenger with your Solana trading group and earn 20% of protocol fees automatically via on-chain referral tracking.\n\nGrab your link inside the Rewards tab:\nsolscavenger.com/?nav=rewards`
];

function pctEncode(str) {
  return encodeURIComponent(String(str)).replace(/[!'()*]/g, (c) =>
    '%' + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

function buildOAuth1Header({ method, url, apiKey, apiSecret, accessToken, accessTokenSecret }) {
  const oauthParams = {
    oauth_consumer_key: apiKey,
    oauth_nonce: crypto.randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_token: accessToken,
    oauth_version: '1.0'
  };

  const paramString = Object.keys(oauthParams)
    .sort()
    .map((k) => `${pctEncode(k)}=${pctEncode(oauthParams[k])}`)
    .join('&');

  const baseString = [
    method.toUpperCase(),
    pctEncode(url),
    pctEncode(paramString)
  ].join('&');

  const signingKey = `${pctEncode(apiSecret)}&${pctEncode(accessTokenSecret)}`;
  const signature = crypto
    .createHmac('sha1', signingKey)
    .update(baseString)
    .digest('base64');

  const headerParams = { ...oauthParams, oauth_signature: signature };
  const headerStr = Object.keys(headerParams)
    .sort()
    .map((k) => `${pctEncode(k)}="${pctEncode(headerParams[k])}"`)
    .join(', ');

  return `OAuth ${headerStr}`;
}

async function fetchRecent24hActivity(feeWallet) {
  try {
    const rpcUrl =
      process.env.HELIUS_RPC_URL ||
      process.env.SOLANA_RPC_URL ||
      'https://api.mainnet-beta.solana.com';

    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getSignaturesForAddress',
        params: [feeWallet, { limit: 40 }]
      }),
      signal: AbortSignal.timeout(7000)
    });

    if (!res.ok) return null;
    const json = await res.json();
    const sigs = Array.isArray(json?.result) ? json.result : [];
    const cutoff = Math.floor(Date.now() / 1000) - 86400;
    const recent = sigs.filter((s) => !s.err && (s.blockTime || 0) >= cutoff);

    if (recent.length === 0) return null;
    return {
      txCount: recent.length,
      latestSig: recent[0].signature
    };
  } catch {
    return null;
  }
}

function getDayOfYearUTC(date = new Date()) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const now = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.floor((now - start) / 86400000);
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  // Verify Vercel Cron secret (always required when CRON_SECRET is set)
  const expectedSecret = process.env.CRON_SECRET;
  const authHeader = req.headers?.authorization || '';
  const querySecret = req.query?.secret || '';
  if (expectedSecret) {
    const valid = authHeader === `Bearer ${expectedSecret}` || querySecret === expectedSecret;
    if (!valid) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }
  } else if (process.env.VERCEL_ENV === 'production') {
    return res.status(503).json({
      ok: false,
      error: 'CRON_SECRET is not configured in Vercel environment variables.'
    });
  }

  const dryRun = req.query?.dryRun === '1' || req.query?.dryRun === 'true';

  const apiKey = process.env.X_API_KEY;
  const apiSecret = process.env.X_API_SECRET;
  const accessToken = process.env.X_ACCESS_TOKEN;
  const accessTokenSecret = process.env.X_ACCESS_TOKEN_SECRET;

  const feeWallet = process.env.VITE_FEE_WALLET || process.env.FEE_WALLET || DEFAULT_FEE_WALLET;
  const activity = await fetchRecent24hActivity(feeWallet);

  let tweetText;
  let source;
  if (activity && activity.txCount >= 1) {
    source = 'onchain_24h_activity';
    const label = activity.txCount === 1 ? '1 on-chain rent recovery tx' : `${activity.txCount} on-chain rent recovery txs`;
    tweetText = `Live on Solana Mainnet: ${label} settled through SolScavenger in the last 24h.\n\nLatest tx: https://solscan.io/tx/${activity.latestSig}\n\nAudit your own wallet read-only first:\nsolscavenger.com`;
  } else {
    source = 'daily_educational_rotation';
    const idx = getDayOfYearUTC() % ROTATING_POSTS.length;
    tweetText = ROTATING_POSTS[idx];
  }

  if (dryRun) {
    return res.status(200).json({
      ok: true,
      dryRun: true,
      source,
      chars: tweetText.length,
      configured: Boolean(apiKey && apiSecret && accessToken && accessTokenSecret),
      tweetText
    });
  }

  if (!apiKey || !apiSecret || !accessToken || !accessTokenSecret) {
    return res.status(503).json({
      ok: false,
      configured: false,
      error: 'Missing X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, or X_ACCESS_TOKEN_SECRET env vars in Vercel.'
    });
  }

  try {
    const auth = buildOAuth1Header({
      method: 'POST',
      url: X_TWEETS_ENDPOINT,
      apiKey,
      apiSecret,
      accessToken,
      accessTokenSecret
    });

    const xRes = await fetch(X_TWEETS_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: auth,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: tweetText }),
      signal: AbortSignal.timeout(10000)
    });

    const xData = await xRes.json().catch(() => ({}));
    if (!xRes.ok) {
      return res.status(xRes.status).json({
        ok: false,
        source,
        xStatus: xRes.status,
        xError: xData
      });
    }

    return res.status(200).json({
      ok: true,
      source,
      tweetId: xData?.data?.id || null,
      tweetText
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Failed to publish post to X API v2'
    });
  }
}

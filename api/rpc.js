/**
 * Server-side Solana JSON-RPC proxy (/api/rpc).
 * Allows moving the premium Helius/QuickNode RPC URL to server-only `RPC_MAINNET`
 * and setting `VITE_USE_RPC_PROXY=true` so no API key is shipped in browser JS.
 */

const ALLOWED_ORIGINS = [
  'https://solscavenger.com',
  'https://www.solscavenger.com'
];

const ALLOWED_METHODS = new Set([
  'getAccountInfo',
  'getMultipleAccounts',
  'getBalance',
  'getLatestBlockhash',
  'getTokenAccountsByOwner',
  'getParsedTokenAccountsByOwner',
  'getParsedAccountInfo',
  'getProgramAccounts',
  'getAddressLookupTable',
  'simulateTransaction',
  'sendTransaction',
  'getSignatureStatuses',
  'getAssetsByOwner',
  'getAsset',
  'getAssetProof'
]);

function resolveAllowedOrigin(originHeader) {
  if (!originHeader) return 'https://solscavenger.com';
  const clean = String(originHeader).trim();
  if (ALLOWED_ORIGINS.includes(clean)) return clean;
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)) return clean;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return clean;
  return null;
}

export default async function handler(req, res) {
  const originHeader = req.headers?.origin;
  const allowedOrigin = resolveAllowedOrigin(originHeader);
  if (originHeader && !allowedOrigin) {
    return res.status(403).json({ error: 'Origin not permitted.' });
  }

  res.setHeader('Access-Control-Allow-Origin', allowedOrigin || 'https://solscavenger.com');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Solana-Client');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const body = req.body;
  const requests = Array.isArray(body) ? body : [body];
  if (requests.length === 0 || requests.length > 25) {
    return res.status(400).json({ error: 'Invalid JSON-RPC request batch.' });
  }

  for (const item of requests) {
    if (!item || typeof item.method !== 'string' || !ALLOWED_METHODS.has(item.method)) {
      return res.status(403).json({ error: `RPC method not permitted: ${item?.method || 'unknown'}` });
    }
  }

  const rpcUrl =
    process.env.RPC_MAINNET ||
    process.env.VITE_RPC_MAINNET ||
    'https://api.mainnet-beta.solana.com';

  try {
    const upstream = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const text = await upstream.text();
    res.status(upstream.status);
    res.setHeader('Content-Type', 'application/json');
    return res.end(text);
  } catch (err) {
    return res.status(502).json({ error: err?.message || 'Upstream Solana RPC unreachable.' });
  }
}

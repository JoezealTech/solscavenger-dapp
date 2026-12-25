const MIN_REIMBURSEMENT_LAMPORTS = 10000;
const MIN_SPONSOR_BALANCE_LAMPORTS = 15000;
const B58_CHARS = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

const ALLOWED_ORIGINS = [
  'https://solscavenger.com',
  'https://www.solscavenger.com'
];

function resolveAllowedOrigin(originHeader) {
  if (!originHeader) return 'https://solscavenger.com';
  const clean = String(originHeader).trim();
  if (ALLOWED_ORIGINS.includes(clean)) return clean;
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)) return clean;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return clean;
  return null;
}

function encodeBase58(buffer) {
  const digits = [0];
  for (let i = 0; i < buffer.length; i++) {
    for (let j = 0; j < digits.length; j++) digits[j] <<= 8;
    digits[0] += buffer[i];
    let carry = 0;
    for (let j = 0; j < digits.length; j++) {
      digits[j] += carry;
      carry = (digits[j] / 58) | 0;
      digits[j] %= 58;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  for (let i = 0; buffer[i] === 0 && i < buffer.length - 1; i++) digits.push(0);
  return digits.reverse().map(d => B58_CHARS[d]).join('');
}

function decodeBase58(str) {
  const map = {};
  for (let i = 0; i < B58_CHARS.length; i++) map[B58_CHARS[i]] = i;
  const bytes = [0];
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (!(c in map)) throw new Error('Non-base58 char');
    for (let j = 0; j < bytes.length; j++) bytes[j] *= 58;
    bytes[0] += map[c];
    let carry = 0;
    for (let j = 0; j < bytes.length; j++) {
      bytes[j] += carry;
      carry = bytes[j] >> 8;
      bytes[j] &= 0xff;
    }
    while (carry) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let i = 0; str[i] === '1' && i < str.length - 1; i++) bytes.push(0);
  return Buffer.from(bytes.reverse());
}

function resolveSponsorPublicKey() {
  if (process.env.SPONSOR_PUBLIC_KEY && process.env.SPONSOR_PUBLIC_KEY.trim()) {
    return process.env.SPONSOR_PUBLIC_KEY.trim();
  }
  if (process.env.SPONSOR_SECRET_KEY) {
    try {
      const trimmed = process.env.SPONSOR_SECRET_KEY.trim();
      if (trimmed.startsWith('[')) {
        const arr = Uint8Array.from(JSON.parse(trimmed));
        if (arr.length === 64) {
          return encodeBase58(arr.subarray(32));
        }
      } else {
        const decoded = decodeBase58(trimmed);
        if (decoded.length === 64) {
          return encodeBase58(decoded.subarray(32));
        }
      }
    } catch (e) {
      console.warn('Failed to derive public key from SPONSOR_SECRET_KEY:', e.message);
    }
  }
  return null;
}

export default async function handler(req, res) {
  const allowedOrigin = resolveAllowedOrigin(req.headers?.origin);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const sponsorPublicKey = resolveSponsorPublicKey();
  if (!sponsorPublicKey) {
    return res.status(200).json({
      success: true,
      sponsorPublicKey: null,
      isGaslessAvailable: false,
      sponsorBalanceLamports: 0,
      sponsorBalanceSol: 0,
      reimbursementLamports: MIN_REIMBURSEMENT_LAMPORTS
    });
  }

  const rpcUrl =
    process.env.RPC_MAINNET ||
    process.env.VITE_RPC_MAINNET ||
    'https://api.mainnet-beta.solana.com';

  let balance = 0;
  try {
    const rpcRes = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'sponsor-bal',
        method: 'getBalance',
        params: [sponsorPublicKey, { commitment: 'confirmed' }]
      })
    });

    if (rpcRes.ok) {
      const data = await rpcRes.json();
      balance = data?.result?.value || 0;
    }
  } catch (err) {
    console.warn('RPC balance query error:', err.message);
  }

  const isAvailable = balance >= MIN_SPONSOR_BALANCE_LAMPORTS;

  return res.status(200).json({
    success: true,
    sponsorPublicKey,
    isGaslessAvailable: isAvailable,
    sponsorBalanceLamports: balance,
    sponsorBalanceSol: balance / 1e9,
    reimbursementLamports: MIN_REIMBURSEMENT_LAMPORTS
  });
}

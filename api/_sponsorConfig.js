import { Connection, Keypair } from '@solana/web3.js';
import bs58 from 'bs58';

export const MIN_REIMBURSEMENT_LAMPORTS = 10000; // 0.00001 SOL baseline
export const MIN_SPONSOR_BALANCE_LAMPORTS = 15000; // Minimum sponsor balance to sponsor next tx

const ALLOWED_ORIGINS = [
  'https://solscavenger.com',
  'https://www.solscavenger.com'
];

export function resolveAllowedOrigin(originHeader) {
  if (!originHeader) return 'https://solscavenger.com';
  const clean = String(originHeader).trim();
  if (ALLOWED_ORIGINS.includes(clean)) return clean;
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)) return clean;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return clean;
  return null;
}

export function getSponsorKeypair() {
  const envKey = process.env.SPONSOR_SECRET_KEY;
  if (!envKey || !envKey.trim()) {
    return null;
  }
  try {
    const trimmed = envKey.trim();
    if (trimmed.startsWith('[')) {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(trimmed)));
    }
    const decoded = bs58.decode(trimmed);
    if (decoded.length === 64) {
      return Keypair.fromSecretKey(decoded);
    }
    if (decoded.length === 32) {
      return Keypair.fromSeed(decoded);
    }
  } catch (e) {
    console.warn('Failed to parse SPONSOR_SECRET_KEY from env:', e.message);
  }
  return null;
}

export function getRpcUrl() {
  return (
    process.env.RPC_MAINNET ||
    process.env.VITE_RPC_MAINNET ||
    'https://api.mainnet-beta.solana.com'
  );
}

export function getRpcConnection() {
  return new Connection(getRpcUrl(), 'confirmed');
}

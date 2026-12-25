/**
 * SOLSCAVENGER - Protocol Configuration
 *
 * All sensitive values are loaded from .env (VITE_ prefix).
 * Never hardcode wallet addresses, API keys, or secrets here.
 *
 * IMPORTANT: Public Solana RPCs work directly from browser IPs, whereas
 * datacenter IPs (Vercel) are blocked by public endpoints. If you set
 * VITE_USE_RPC_PROXY=true alongside server-side RPC_MAINNET (Helius/QuickNode),
 * requests route through /api/rpc without exposing keys in client JS.
 */

export function parseFeePercent(raw, fallback = 20) {
  if (raw === undefined || raw === null) return fallback;
  const trimmed = String(raw).trim();
  if (trimmed === '') return fallback;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(50, parsed));
}

const getMainnetRpc = () => {
  if (import.meta.env.VITE_USE_RPC_PROXY === 'true' && typeof window !== 'undefined') {
    return `${window.location.origin}/api/rpc`;
  }
  const envRpc = import.meta.env.VITE_RPC_MAINNET;
  if (envRpc && envRpc.startsWith('http')) {
    return envRpc;
  }
  return 'https://api.mainnet-beta.solana.com';
};

export const CONFIG = {
  // Fee wallet loaded from .env — receives protocol fee on Pro Mode asset burns
  // (Empty token account closures via 1-Click / Reclaim carry 0% fee)
  SERVICE_FEE_WALLET: import.meta.env.VITE_FEE_WALLET || '',

  // Platform burn fee percentage (empty account claims are always 0%)
  SERVICE_FEE_PERCENT: parseFeePercent(import.meta.env.VITE_FEE_PERCENT, 20),

  // Max accounts per transaction batch (Solana 1232-byte MTU safe limit: 5 for burns with ATA+mint)
  BATCH_SIZE: Number(import.meta.env.VITE_BATCH_SIZE) || 5,

  // Priority fee microLamports for fast finality
  PRIORITY_FEE_MICRO_LAMPORTS: Number(import.meta.env.VITE_PRIORITY_FEE) || 50000,

  // Optional X / Twitter Ads Pixel ID
  X_PIXEL_ID: import.meta.env.VITE_X_PIXEL_ID || '',

  // RPC Endpoints
  RPC_ENDPOINTS: {
    mainnet: getMainnetRpc(),
    mainnet_fallbacks: [
      'https://api.mainnet-beta.solana.com',
      'https://rpc.ankr.com/solana',
    ],
    devnet: import.meta.env.VITE_RPC_DEVNET || 'https://api.devnet.solana.com',
  },

  DEFAULT_NETWORK: import.meta.env.VITE_DEFAULT_NETWORK || 'mainnet',
};

/**
 * api/_radar/config.js
 * Central configuration, pricing tiers, affiliate deep-links, and curated smart-wallet starter pack.
 * 100% Non-Custodial — ONLY public wallet addresses are ever stored here.
 */

export const SITE_URL = 'https://solscavenger.com';
export const RADAR_BANNER_URL = `${SITE_URL}/radar-banner.jpg`;
export const SOLSCAVENGER_BOT_USERNAME = process.env.TELEGRAM_BOT_USERNAME || 'SolScavengersbot';
export const RADAR_BOT_USERNAME = process.env.TELEGRAM_RADAR_USERNAME || 'ScavengerRadarBot';
export const INTEL_CHANNEL_URL = process.env.RADAR_INTEL_CHANNEL_URL || 'https://x.com/solscavenger0';

// Public receiving wallet ONLY (never store private keys here!)
export const TREASURY_WALLET =
  process.env.RADAR_TREASURY_WALLET ||
  process.env.VITE_FEE_WALLET ||
  'Axes8aiMjmkdt8aLt1DwVVQHZfv4Wr3wukxqnteHggd9';

// Base58 Solana address/mint regex & tx signature regex
export const BASE58_ADDR_RE = /\b([1-9A-HJ-NP-Za-km-z]{32,44})\b/;
export const TX_SIG_RE = /\b([1-9A-HJ-NP-Za-km-z]{80,92})\b/;

// Native & stablecoin mints to ignore as "bought token" targets
export const QUOTE_MINTS = new Set([
  'So11111111111111111111111111111111111111112', // wSOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',  // mSOL
  'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn'  // jitoSOL
]);

export const DEMO_TOKEN_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'; // BONK (always live & clean demo)

// Ultra-competitive undercut pricing (5x-10x cheaper than Cielo/RayBot/DexScreener!)
export const TIERS = {
  pro_dm: {
    id: 'pro_dm',
    label: 'Pro Trader (30 Days)',
    sol: Number(process.env.RADAR_PRICE_PRO_SOL || 0.10),
    durationDays: 30,
    maxWallets: 50,
    description: '50 custom smart wallets, real-time <2s confluence pings, ad-free scans & unlimited deep bundle checks.'
  },
  lifetime: {
    id: 'lifetime',
    label: 'Founding Lifetime Pro (20-Seat Cap)',
    sol: Number(process.env.RADAR_PRICE_LIFETIME_SOL || 0.45),
    durationDays: 3650,
    maxWallets: 100,
    description: 'Permanent Founding Pro access (100 wallets, real-time confluence, priority features). Strictly capped at 20 seats.'
  },
  group_pro: {
    id: 'group_pro',
    label: 'Group Pro Buy-Bot (30 Days)',
    sol: Number(process.env.RADAR_PRICE_GROUP_SOL || 0.15),
    durationDays: 30,
    maxWallets: 50,
    description: 'Uncapped live Buy-Bot, zero sponsor footers, custom buy thresholds & group confluence alerts.'
  },
  sponsor_24h: {
    id: 'sponsor_24h',
    label: '24h Clean-Token Sponsor Footer',
    sol: Number(process.env.RADAR_PRICE_SPONSOR_24H_SOL || 0.10),
    durationHours: 24,
    description: '1 clean verified footer slot across /check scans & free-tier group alerts for 24 hours (clean tokens only).'
  },
  sponsor_72h: {
    id: 'sponsor_72h',
    label: '72h Clean-Token Sponsor Pack',
    sol: Number(process.env.RADAR_PRICE_SPONSOR_72H_SOL || 0.25),
    durationHours: 72,
    description: '72-hour verified sponsor footer rotation across all /check cards & free alerts.'
  }
};

export const LIMITS = {
  FREE_WALLETS: 2,
  PRO_WALLETS: 50,
  FREE_BUYBOT_TOKENS_GLOBAL: 30,
  HELIUS_DAILY_EVENT_CAP: Number(process.env.RADAR_HELIUS_DAILY_CAP || 25000),
  FREE_BUYBOT_DAILY_SWAP_CAP: Number(process.env.RADAR_FREE_BUYBOT_DAILY_CAP || 1500),
  CONFLUENCE_WINDOW_MS: 5 * 60 * 1000, // 5 minutes
  CONFLUENCE_MIN_WALLETS: 3,
  REFERRAL_SPLIT_PCT: 20
};

// Known high-frequency DEX/AMM/program/exchange authorities that must NEVER be tracked as "smart wallets"
export const BLOCKED_TRACK_WALLETS = new Set([
  '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1', // Raydium V4 AMM Authority
  'H6ARHf6YXhGYeQfUzQNGk6rDNnLBQKrenN712K4AQJEG', // Pyth Oracle
  'GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE', // Coinbase Hot
  '2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S', // Binance Hot
  'ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ', // MEXC Hot
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', // Raydium Program
  'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',  // Jupiter V6
  '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'   // Pump.fun Program
]);

// Curated human-paced public Solana trader wallets (NEVER AMM or CEX hot wallets!)
// Can be overridden via RADAR_STARTER_WALLETS JSON env var
export function getStarterWallets() {
  if (process.env.RADAR_STARTER_WALLETS) {
    try {
      const parsed = JSON.parse(process.env.RADAR_STARTER_WALLETS);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through to defaults
    }
  }
  return [
    { address: 'AVAZvHLR2PcWpDf8BXY4rVxNHYRBytycHkcB5z5QNXYm', label: 'Ansem Public' },
    { address: 'suqh5sHtr8HyJ7q8scBimULPkPpA557prMG47xCHQfK', label: 'Cupsey Trench' },
    { address: 'DNfuF1L62WWyW3pNakVkyGGFzVVhj4Yr52jSmdTyeBHm', label: 'Gake Alpha' },
    { address: '4Be9CvxqHW6BYiRAxW9Q3xu1ycTMWaL5z8NX4HR3ha7t', label: 'Mitch Trench' },
    { address: 'Ez2jp3rwXUbaPv7GHZpHLaE55X84qK96iQ8W91a2B1kP', label: 'Solana Whale Watch' }
  ];
}

export function getRpcUrl() {
  if (process.env.RPC_MAINNET) return process.env.RPC_MAINNET;
  if (process.env.HELIUS_RPC_URL) return process.env.HELIUS_RPC_URL;
  if (process.env.HELIUS_API_KEY) {
    return `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;
  }
  return process.env.VITE_RPC_MAINNET || 'https://api.mainnet-beta.solana.com';
}

export function getHeliusApiKey() {
  if (process.env.HELIUS_API_KEY) return process.env.HELIUS_API_KEY.trim();
  const rpc = process.env.RPC_MAINNET || process.env.HELIUS_RPC_URL || '';
  const m = rpc.match(/[?&]api-key=([^&]+)/i);
  return m ? m[1].trim() : '';
}

export function getAdminIds() {
  return new Set(
    String(process.env.RADAR_ADMIN_IDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

/**
 * Verified Dec 2026 Solana Affiliate Quick-Buy URLs (BullX permanently removed).
 * Set env vars to activate your exact referral codes:
 *   AFFILIATE_TROJAN_CODE   (e.g. "solscavenger")
 *   AFFILIATE_AXIOM_CODE    (e.g. "solscavenger")
 *   AFFILIATE_GMGN_CODE     (e.g. "solscavenger")
 *   AFFILIATE_TERMINAL_CODE (e.g. "solscavenger")
 */
export function buildAffiliateButtons(mint) {
  const trojanRef = (process.env.AFFILIATE_TROJAN_CODE || '').trim();
  const axiomRef = (process.env.AFFILIATE_AXIOM_CODE || '').trim();
  const gmgnRef = (process.env.AFFILIATE_GMGN_CODE || '').trim();
  const terminalRef = (process.env.AFFILIATE_TERMINAL_CODE || '').trim();

  const trojanUrl = trojanRef
    ? `https://t.me/solana_trojanbot?start=r-${encodeURIComponent(trojanRef)}-${mint}`
    : `https://t.me/solana_trojanbot?start=r-solscavenger-${mint}`;

  // Axiom requires landing on /@code to bind the 60-min signup cookie
  const axiomUrl = axiomRef
    ? `https://axiom.trade/@${encodeURIComponent(axiomRef)}`
    : `https://axiom.trade/token/${mint}`;

  const gmgnUrl = gmgnRef
    ? `https://t.me/gmgnaibot?start=i_${encodeURIComponent(gmgnRef)}_sol_${mint}`
    : `https://gmgn.ai/sol/token/${mint}`;

  // Terminal (formerly Padre) — up to 35% cashback for traders
  const terminalUrl = terminalRef
    ? `https://trade.padre.gg/rk/${encodeURIComponent(terminalRef)}`
    : `https://trade.padre.gg/trade/solana/${mint}`;

  return [
    [
      { text: '⚡ Trojan (-10% | TG)', url: trojanUrl },
      { text: '🌐 Axiom (-10%)', url: axiomUrl }
    ],
    [
      { text: '📊 GMGN (TG)', url: gmgnUrl },
      { text: '🚀 Terminal (35% Back)', url: terminalUrl }
    ]
  ];
}

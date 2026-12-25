/**
 * walletConnect.js — Lightweight WalletConnect v2 integration for Solana.
 * Uses @walletconnect/universal-provider to generate a QR-scannable URI.
 * Wallets that support WalletConnect (Phantom mobile, Trust, Solflare mobile, etc.)
 * can scan the QR and authorize the connection without any browser extension.
 *
 * Project ID: get a free one at https://cloud.walletconnect.com
 * We embed a fallback public ID so the app works out-of-the-box.
 */

// Public WalletConnect Project ID — replace with your own from cloud.walletconnect.com
const WC_PROJECT_ID = import.meta.env.VITE_WC_PROJECT_ID || '771d40e9a792ddedf7f959a9de0a1469';

const WC_METADATA = {
  name: 'SolScavenger',
  description: 'Reclaim trapped SOL from empty Solana token accounts. Find it. Reclaim it.',
  url: typeof window !== 'undefined' ? window.location.origin : 'https://solscavenger.com',
  icons: ['https://solscavenger.com/solscavenger-logo.jpg', 'https://solscavenger.com/apple-touch-icon.png']
};

const SOLANA_MAINNET_CHAIN = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';

let _provider = null;
let _initPromise = null;

export async function getWCProvider() {
  if (_provider) return _provider;
  if (_initPromise) return _initPromise;

  _initPromise = (async () => {
    try {
      const { default: UniversalProvider } = await import('@walletconnect/universal-provider');
      const p = await UniversalProvider.init({
        projectId: WC_PROJECT_ID,
        metadata: WC_METADATA,
        relayUrl: 'wss://relay.walletconnect.com'
      });
      _provider = p;
      return p;
    } catch (err) {
      _initPromise = null;
      throw err;
    }
  })();

  return _initPromise;
}

/**
 * Connect via WalletConnect.
 * Returns { uri, approval } where:
 *   - uri: the wc:// URI to show as a QR code
 *   - approval: promise that resolves to { publicKey: string } when wallet scans & approves
 */
export async function connectViaWalletConnect() {
  const provider = await getWCProvider();

  // Disconnect any stale session first
  try {
    if (provider.session) {
      await provider.disconnect();
    }
  } catch (e) { /* ignore */ }

  const { uri, approval } = await provider.client.connect({
    requiredNamespaces: {
      solana: {
        methods: ['solana_signTransaction', 'solana_signMessage'],
        chains: [SOLANA_MAINNET_CHAIN],
        events: ['accountsChanged']
      }
    }
  });

  return {
    uri,
    approval: async () => {
      const session = await approval();
      const accounts = session.namespaces?.solana?.accounts || [];
      const addressEntry = accounts[0]; // Format: "solana:chainId:address"
      const address = addressEntry?.split(':')[2];
      if (!address) throw new Error('WalletConnect: no Solana account returned by wallet');
      return { publicKey: address, session, provider };
    }
  };
}

export function disconnectWC() {
  if (_provider?.session) {
    try { _provider.disconnect(); } catch (e) {}
  }
}

import { createAppKit } from '@reown/appkit/react';
import { SolanaAdapter } from '@reown/appkit-adapter-solana/react';
import { solana, solanaDevnet } from '@reown/appkit/networks';

// 1. Get projectId from env or use verified production fallback
export const projectId = import.meta.env.VITE_WC_PROJECT_ID || '771d40e9a792ddedf7f959a9de0a1469';

// 2. Metadata for dApp identity in Reown modal and wallet requests
export const metadata = {
  name: 'SolScavenger',
  description: 'Reclaim Trapped SOL from Empty Token Accounts. Find it. Reclaim it.',
  url: typeof window !== 'undefined' ? window.location.origin : 'https://solscavenger.com',
  icons: ['https://solscavenger.com/apple-touch-icon.png', 'https://solscavenger.com/android-chrome-192x192.png']
};

// 3. Solana Adapter
export const solanaAdapter = new SolanaAdapter();

// 4. Create and export AppKit modal instance
export const appKit = createAppKit({
  adapters: [solanaAdapter],
  networks: [solana, solanaDevnet],
  metadata,
  projectId,
  features: {
    analytics: true,
    email: false,
    socials: []
  },
  themeMode: 'dark',
  themeVariables: {
    '--w3m-font-family': "'VT323', monospace",
    '--w3m-accent': '#00ffa3',
    '--w3m-border-radius-master': '10px',
    '--w3m-color-mix': '#0d1117',
    '--w3m-color-mix-strength': 20
  }
});

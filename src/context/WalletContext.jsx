import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import * as solanaWeb3 from '@solana/web3.js';
import { useAppKit, useAppKitAccount, useAppKitProvider, useDisconnect } from '@reown/appkit/react';
import { CONFIG } from '../config';
import { trackAdEvent } from '../utils/analytics';

const WalletContext = createContext(null);

export function isMobileBrowser() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  return isIos || isAndroid || /Mobi|Mobile/i.test(ua);
}

const ensurePk = (key) => {
  if (!key) return null;
  if (key instanceof solanaWeb3.PublicKey) return key;
  if (typeof key === 'object' && key.toBase58) return new solanaWeb3.PublicKey(key.toBase58());
  return new solanaWeb3.PublicKey(String(key));
};

export const SUPPORTED_WALLETS = [
  {
    id: 'phantom',
    name: 'Phantom',
    iconUrl: '/wallets/phantom.svg',
    downloadUrl: 'https://phantom.app/',
    getDeepLink: (url) => {
      const cleanUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
      const ref = typeof window !== 'undefined' ? window.location.origin : '';
      return `https://phantom.app/ul/browse/${encodeURIComponent(cleanUrl)}?ref=${encodeURIComponent(ref)}`;
    },
    getProvider: () => {
      if (typeof window === 'undefined') return null;
      if (window.phantom?.solana?.isPhantom) return window.phantom.solana;
      if (window.solana?.isPhantom) return window.solana;
      return null;
    }
  },
  {
    id: 'solflare',
    name: 'Solflare',
    iconUrl: '/wallets/solflare.svg',
    downloadUrl: 'https://solflare.com/',
    getDeepLink: (url) => {
      const cleanUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
      const ref = typeof window !== 'undefined' ? window.location.origin : '';
      return `https://solflare.com/ul/v1/browse/${encodeURIComponent(cleanUrl)}?ref=${encodeURIComponent(ref)}`;
    },
    getProvider: () => {
      if (typeof window === 'undefined') return null;
      return window.solflare?.isSolflare ? window.solflare : null;
    }
  },
  {
    id: 'backpack',
    name: 'Backpack',
    iconUrl: '/wallets/backpack.png',
    downloadUrl: 'https://backpack.app/',
    getDeepLink: (url) => {
      const cleanUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
      return `https://backpack.app/ul/v1/browse/${encodeURIComponent(cleanUrl)}`;
    },
    getProvider: () => {
      if (typeof window === 'undefined') return null;
      return window.backpack?.isBackpack ? window.backpack : null;
    }
  },
  {
    id: 'exodus',
    name: 'Exodus',
    iconUrl: 'https://www.exodus.com/brand/img/exodus-symbol.svg',
    downloadUrl: 'https://www.exodus.com/download/',
    getDeepLink: (url) => `https://exodus.com/ul/v1/browse/${encodeURIComponent(url)}`,
    getProvider: () => {
      if (typeof window === 'undefined') return null;
      return window.exodus?.solana || (window.solana?.isExodus ? window.solana : null);
    }
  },
  {
    id: 'trustwallet',
    name: 'Trust Wallet',
    iconUrl: 'https://trustwallet.com/assets/images/favicon.png',
    downloadUrl: 'https://trustwallet.com/',
    getDeepLink: (url) => {
      const cleanUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
      return `https://link.trustwallet.com/open_url?coin_id=501&url=${encodeURIComponent(cleanUrl)}`;
    },
    getProvider: () => {
      if (typeof window === 'undefined') return null;
      return window.trustwallet?.solana || window.trustWallet?.solana || null;
    }
  },
  {
    id: 'okx',
    name: 'OKX Wallet',
    iconUrl: 'https://static.okx.com/cdn/assets/imgs/247/58E6F066B3864CD7.png',
    downloadUrl: 'https://www.okx.com/web3',
    getDeepLink: (url) => `https://www.okx.com/download?deeplink=${encodeURIComponent(url)}`,
    getProvider: () => {
      if (typeof window === 'undefined') return null;
      return window.okxwallet?.solana || null;
    }
  },
  {
    id: 'coinbase',
    name: 'Coinbase Wallet',
    iconUrl: '/wallets/coinbase.svg',
    downloadUrl: 'https://www.coinbase.com/wallet',
    getDeepLink: (url) => {
      const cleanUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
      return `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(cleanUrl)}`;
    },
    getProvider: () => {
      if (typeof window === 'undefined') return null;
      return window.coinbaseSolana || null;
    }
  },
  {
    id: 'glow',
    name: 'Glow',
    iconUrl: 'https://glow.app/favicon.ico',
    downloadUrl: 'https://glow.app/',
    getDeepLink: (url) => {
      const cleanUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
      return `https://glow.app/open?url=${encodeURIComponent(cleanUrl)}`;
    },
    getProvider: () => {
      if (typeof window === 'undefined') return null;
      if (window.glowSolana) return window.glowSolana;
      if (window.glow?.solana) return window.glow.solana;
      return null;
    }
  },
  {
    id: 'nightly',
    name: 'Nightly',
    iconUrl: 'https://nightly.app/logo.png',
    downloadUrl: 'https://nightly.app/',
    getDeepLink: (url) => {
      const cleanUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
      return `https://nightly.app/open?url=${encodeURIComponent(cleanUrl)}`;
    },
    getProvider: () => {
      if (typeof window === 'undefined') return null;
      return window.nightly?.solana || null;
    }
  },
  {
    // Catch-all for Slope, Clover, SafePal, Coin98, and any other
    // wallet that injects into window.solana but isn't specifically listed above.
    id: 'other',
    name: 'Other Wallet',
    iconUrl: '',
    downloadUrl: 'https://solana.com/ecosystem/explore?categories=wallet',
    getDeepLink: () => null,
    getProvider: () => {
      if (typeof window === 'undefined') return null;
      // Only return window.solana if it's not already claimed by a named wallet
      const sol = window.solana;
      if (!sol) return null;
      const alreadyClaimed =
        sol.isPhantom || sol.isSolflare || (sol.isExodus) || sol.isCoinbaseWallet;
      return alreadyClaimed ? null : sol;
    }
  },
  {
    // WalletConnect / Reown
    id: 'walletconnect',
    name: 'WalletConnect / Reown',
    iconUrl: 'https://avatars.githubusercontent.com/u/37784886?s=200&v=4',
    downloadUrl: 'https://reown.com/',
    getDeepLink: () => null,
    isWalletConnect: true,
    getProvider: () => null
  }
];

export function WalletProvider({ children }) {
  const { open: openAppKit, close: closeAppKit } = useAppKit();
  const { address: appKitAddress, isConnected: appKitConnected } = useAppKitAccount();
  const { walletProvider: appKitWalletProvider } = useAppKitProvider('solana');
  const { disconnect: appKitDisconnect } = useDisconnect();

  const [walletConnected, setWalletConnected] = useState(false);
  const [publicKey, setPublicKey] = useState(null);
  const [walletProvider, setWalletProvider] = useState(null);
  const [activeWalletId, setActiveWalletId] = useState(null);
  const [activeNetwork, setActiveNetwork] = useState(CONFIG.DEFAULT_NETWORK);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [connection, setConnection] = useState(null);

  // Prevent multiple auto-connect races on SPA rerenders / back-navigation
  const hasAutoConnected = useRef(false);
  // Track registered event listeners to avoid duplicates
  const providerListeners = useRef(null);

  // Initialize RPC connection whenever network changes
  useEffect(() => {
    const rpcUrl = CONFIG.RPC_ENDPOINTS[activeNetwork] || CONFIG.RPC_ENDPOINTS.mainnet;
    setConnection(new solanaWeb3.Connection(rpcUrl, 'confirmed'));
  }, [activeNetwork]);

  // Eager re-connect on page load if user previously connected or arrived via mobile deep link
  useEffect(() => {
    const tryAutoConnect = async () => {
      if (hasAutoConnected.current) return;

      let pendingMobile = null;
      try { pendingMobile = localStorage.getItem('si_pending_mobile_connect'); } catch (e) {}

      let lastWalletId = null;
      try { lastWalletId = pendingMobile || localStorage.getItem('si_last_wallet'); } catch (e) {}

      if (!lastWalletId || lastWalletId === 'watch-only') {
        // Detect if opened directly inside Phantom, Solflare, or Backpack in-app browser
        if (typeof window !== 'undefined') {
          if (window.phantom?.solana?.isPhantom || window.solana?.isPhantom) {
            lastWalletId = 'phantom';
          } else if (window.solflare?.isSolflare || window.solana?.isSolflare) {
            lastWalletId = 'solflare';
          } else if (window.backpack?.isBackpack) {
            lastWalletId = 'backpack';
          }
        }
      }

      if (!lastWalletId || lastWalletId === 'watch-only') return;

      const walletMeta = SUPPORTED_WALLETS.find(w => w.id === lastWalletId);
      if (walletMeta) {
        const provider = walletMeta.getProvider();
        if (provider && provider.connect) {
          try {
            hasAutoConnected.current = true;
            const resp = await provider.connect(pendingMobile ? undefined : { onlyIfTrusted: true });
            const key = resp?.publicKey || provider?.publicKey;
            if (key) {
              setPublicKey(ensurePk(key));
              setWalletProvider(provider);
              setActiveWalletId(walletMeta.id);
              setWalletConnected(true);
              try { localStorage.setItem('si_last_wallet', walletMeta.id); } catch (e) {}
            }
          } catch (err) {
            hasAutoConnected.current = false;
            console.log('[Wallet] Auto-connect skipped/cancelled:', err.message);
            if (!pendingMobile) {
              try { localStorage.removeItem('si_last_wallet'); } catch (e) {}
            }
          } finally {
            if (pendingMobile) {
              try { localStorage.removeItem('si_pending_mobile_connect'); } catch (e) {}
            }
          }
        }
      }
    };

    tryAutoConnect();
    // Only re-run when provider injects itself (first load)
    window.addEventListener('solana#initialized', tryAutoConnect, { once: true });
    window.addEventListener('phantom#initialized', tryAutoConnect, { once: true });

    return () => {
      window.removeEventListener('solana#initialized', tryAutoConnect);
      window.removeEventListener('phantom#initialized', tryAutoConnect);
    };
  }, []);

  // Register wallet event listeners safely (handles wallets that don't support .on())
  const registerProviderEvents = useCallback((provider, walletId) => {
    if (!provider) return;
    // Clean up previous listeners if we're switching wallets
    if (providerListeners.current) {
      const { prev, onDisconnect, onAccountChanged } = providerListeners.current;
      try { if (prev?.off) { prev.off('disconnect', onDisconnect); prev.off('accountChanged', onAccountChanged); } } catch (e) {}
    }

    const onDisconnect = () => {
      setWalletConnected(false);
      setPublicKey(null);
      setWalletProvider(null);
      setActiveWalletId(null);
      hasAutoConnected.current = false;
      try { localStorage.removeItem('si_last_wallet'); } catch (e) {}
    };
    const onAccountChanged = (newKey) => {
      if (newKey) setPublicKey(ensurePk(newKey));
      else onDisconnect();
    };

    try {
      if (typeof provider.on === 'function') {
        provider.on('disconnect', onDisconnect);
        provider.on('accountChanged', onAccountChanged);
        providerListeners.current = { prev: provider, onDisconnect, onAccountChanged };
      } else if (typeof provider.once === 'function') {
        // Some wallets (Glow, Nightly) only expose .once
        provider.once('disconnect', onDisconnect);
      }
    } catch (e) {
      console.warn('[Wallet] Event listener registration failed (non-fatal):', e.message);
    }
  }, []);

  const connectWallet = useCallback(async (walletId) => {
    const walletMeta = SUPPORTED_WALLETS.find(w => w.id === walletId);
    if (!walletMeta) throw new Error('Unsupported wallet');

    let provider = walletMeta.getProvider();
    if (!provider) {
      if (isMobileBrowser() && typeof walletMeta.getDeepLink === 'function') {
        try {
          localStorage.setItem('si_pending_mobile_connect', walletMeta.id);
          localStorage.setItem('si_last_wallet', walletMeta.id);
        } catch (e) {}
        const deepLink = walletMeta.getDeepLink(window.location.href);
        if (deepLink) { window.location.href = deepLink; return; }
      }
      window.open(walletMeta.downloadUrl, '_blank');
      return;
    }

    let resp = null;
    // If already connected with an active public key, reuse it
    if (provider.isConnected && provider.publicKey) {
      resp = { publicKey: provider.publicKey };
    } else {
      try {
        resp = await provider.connect();
      } catch (firstErr) {
        // Code 4001 = user rejected — propagate immediately
        if (firstErr?.code === 4001 || firstErr?.message?.includes('User rejected')) throw firstErr;

        if (provider.publicKey) {
          // Wallet already has a key (was already approved but connect() threw)
          resp = { publicKey: provider.publicKey };
        } else if (walletId === 'phantom') {
          // Try alternate Phantom provider injection
          const altProvider =
            (window.solana?.isPhantom && window.solana !== provider ? window.solana : null) ||
            (window.phantom?.solana?.isPhantom && window.phantom.solana !== provider ? window.phantom.solana : null);
          if (altProvider) {
            console.log('[Wallet] Retrying with alternate Phantom provider...');
            resp = await altProvider.connect();
            provider = altProvider;
          } else {
            throw firstErr;
          }
        } else {
          throw firstErr;
        }
      }
    }

    const rawKey = resp?.publicKey || provider.publicKey;
    if (!rawKey) {
      // Some wallets (Solflare) return { publicKey: null } on a second silent-connect attempt
      throw new Error('Wallet closed without granting access. Please try again.');
    }
    const pk = ensurePk(rawKey);

    setPublicKey(pk);
    setWalletProvider(provider);
    setActiveWalletId(walletMeta.id);
    setWalletConnected(true);
    setIsModalOpen(false);
    hasAutoConnected.current = true;
    try { localStorage.setItem('si_last_wallet', walletMeta.id); } catch {}
    trackAdEvent('WalletConnect', { wallet: walletMeta.id });

    registerProviderEvents(provider, walletMeta.id);
    return pk;
  }, [registerProviderEvents]);

  // Synchronize Reown AppKit connection state with SolScavenger WalletContext
  useEffect(() => {
    if (appKitConnected && appKitAddress) {
      try {
        const pk = ensurePk(appKitAddress);
        // Keep the same object if the address didn't change, so the scan isn't restarted
        setPublicKey(prev => (prev && prev.equals?.(pk) ? prev : pk));
        setWalletConnected(true);
        const provider = appKitWalletProvider || (window.phantom?.solana?.isPhantom ? window.phantom.solana : null) || window.solana;
        setWalletProvider(provider);
        setActiveWalletId('reown');
        if (activeWalletId !== 'reown') {
          trackAdEvent('WalletConnect', { wallet: 'reown' });
        }
        try { localStorage.setItem('si_last_wallet', 'reown'); } catch {}
      } catch (err) {
        console.warn('[WalletContext] Failed to parse Reown address:', err);
      }
    } else if (!appKitConnected && activeWalletId === 'reown') {
      setWalletConnected(false);
      setPublicKey(null);
      setWalletProvider(null);
      setActiveWalletId(null);
      try { localStorage.removeItem('si_last_wallet'); } catch (e) {}
    }
  }, [appKitConnected, appKitAddress, appKitWalletProvider, activeWalletId]);

  const connectReadOnlyAddress = useCallback((addressStr) => {
    try {
      const clean = addressStr.trim();
      const pk = new solanaWeb3.PublicKey(clean);
      setPublicKey(pk);
      setWalletProvider(null);
      setActiveWalletId('watch-only');
      setWalletConnected(true);
      setIsModalOpen(false);
      return pk;
    } catch (err) {
      throw new Error('Invalid Solana address. Please check and try again.');
    }
  }, []);

  const disconnectWallet = useCallback(async () => {
    try {
      if (appKitConnected) {
        await appKitDisconnect();
      }
    } catch (e) {}
    if (walletProvider && walletProvider.disconnect) {
      try { walletProvider.disconnect(); } catch (e) {}
    }
    // Also clean up any active WalletConnect session (lazy — only if module was loaded)
    try {
      import('../utils/walletConnect.js').then(m => m.disconnectWC()).catch(() => {});
    } catch (e) {}
    setWalletConnected(false);
    setPublicKey(null);
    setWalletProvider(null);
    setActiveWalletId(null);
    hasAutoConnected.current = false;
    try { localStorage.removeItem('si_last_wallet'); } catch (e) {}
  }, [appKitConnected, appKitDisconnect, walletProvider]);

  const openModal = useCallback(() => {
    try {
      openAppKit({ view: 'Connect' });
    } catch (err) {
      console.warn('[WalletContext] openAppKit fallback:', err);
      setIsModalOpen(true);
    }
  }, [openAppKit]);

  const closeModal = useCallback(() => {
    try {
      closeAppKit();
    } catch (err) {}
    setIsModalOpen(false);
  }, [closeAppKit]);

  return (
    <WalletContext.Provider
      value={{
        walletConnected,
        publicKey,
        walletProvider: walletProvider || appKitWalletProvider,
        getProvider: () => walletProvider || appKitWalletProvider || (window.phantom?.solana?.isPhantom ? window.phantom.solana : null) || window.solana,
        activeWalletId,
        activeNetwork,
        setActiveNetwork,
        connection,
        isModalOpen,
        openModal,
        closeModal,
        openAppKit,
        closeAppKit,
        connectWallet,
        connectReadOnlyAddress,
        disconnectWallet
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used within WalletProvider');
  return ctx;
}

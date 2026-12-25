import React, { useState, useRef, useEffect } from 'react';
import { useWallet, SUPPORTED_WALLETS, isMobileBrowser } from '../context/WalletContext';
import { useLanguage } from '../context/LanguageContext';
import { sound } from '../sound';

// Generic wallet icon — shown when a wallet's CDN icon fails to load
const FALLBACK_ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%2386efac'%3E%3Cpath d='M19 7H18V6a3 3 0 00-3-3H5a3 3 0 00-3 3v12a3 3 0 003 3h14a1 1 0 001-1V8a1 1 0 00-1-1zm-1 9h-2a2 2 0 010-4h2v4zM5 5h10a1 1 0 010 2H5a1 1 0 010-2z'/%3E%3C/svg%3E";

// WalletConnect blue icon inline to avoid CDN dep
const WC_ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96' fill='none'%3E%3Crect width='96' height='96' rx='24' fill='%233B99FC'/%3E%3Cpath d='M26.9 37.8c11.6-11.3 30.4-11.3 42 0l1.4 1.4c.6.6.6 1.5 0 2l-4.8 4.7c-.3.3-.7.3-1 0l-1.9-1.9c-8.1-7.9-21.3-7.9-29.4 0l-2 1.9c-.3.3-.7.3-1 0l-4.8-4.7c-.6-.6-.6-1.5 0-2l1.5-1.4zm51.8 9.6 4.3 4.2c.6.6.6 1.5 0 2L64.8 71.5c-.6.6-1.5.6-2 0L51 59.9c-.1-.1-.4-.1-.5 0L38.8 71.5c-.6.6-1.5.6-2 0L18.6 53.6c-.6-.6-.6-1.5 0-2l4.3-4.2c.6-.6 1.5-.6 2 0l11.7 11.5c.1.1.4.1.5 0l11.7-11.5c.6-.6 1.5-.6 2 0l11.7 11.5c.1.1.4.1.5 0l11.7-11.5c.5-.7 1.4-.7 2 0z' fill='white'/%3E%3C/svg%3E";

// Map wallet error codes → user-friendly messages (no raw technical strings shown to user)
function friendlyError(err, walletId) {
  const code = err?.code;
  const msg = (err?.message || '').toLowerCase();

  if (code === 4001 || msg.includes('user rejected') || msg.includes('cancelled') || msg.includes('rejected')) {
    return 'Connection was cancelled. Please approve the request in your wallet.';
  }
  if (msg.includes('unexpected error') || code === -32603) {
    return walletId === 'phantom'
      ? 'Phantom is locked — click the Phantom icon in your toolbar to unlock it, then try again.'
      : 'Wallet reported an error. Please unlock your wallet extension and try again.';
  }
  if (code === -32002 || msg.includes('already pending') || msg.includes('already processing')) {
    return 'A connection request is already open in your wallet. Check your wallet extension.';
  }
  if (msg.includes('closed without granting') || msg.includes('did not provide') || msg.includes('no public key')) {
    return 'Wallet closed without connecting. Please try again and approve the connection.';
  }
  if (msg.includes('not ready') || msg.includes('not loaded')) {
    return 'Wallet is still loading. Wait a moment and try again.';
  }
  if (msg.includes('timed out') || msg.includes('timeout')) {
    return 'Connection timed out. Make sure your wallet is unlocked and try again.';
  }
  if (msg.includes('walletconnect') || msg.includes('pairing')) {
    return 'WalletConnect pairing failed. Please try again or use a different connection method.';
  }
  // Don't expose raw error messages to the user — just give a friendly prompt
  return 'Could not connect. Please make sure your wallet is unlocked and try again.';
}

const CONNECT_TIMEOUT_MS = 30000;

// Wallets shown in the compact grid (extensions + popular ones)
const GRID_WALLET_IDS = ['phantom', 'solflare', 'backpack', 'exodus', 'trustwallet', 'okx', 'coinbase', 'glow', 'nightly', 'other'];

// Generate a simple QR code image using the free api.qrserver.com service
function qrUrl(text) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(text)}&bgcolor=ffffff&color=000000&margin=0`;
}

export default function WalletModal() {
  const { isModalOpen, closeModal, connectWallet, connectReadOnlyAddress, walletConnected, publicKey, activeWalletId, openAppKit } = useWallet();
  const { t } = useLanguage();
  const [connectingId, setConnectingId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [manualAddr, setManualAddr] = useState('');
  const [wcUri, setWcUri] = useState('');
  const [wcCopied, setWcCopied] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const isMobile = isMobileBrowser();
  const timeoutRef = useRef(null);

  // Clear error when modal re-opens
  useEffect(() => {
    if (isModalOpen) { setErrorMsg(''); setWcUri(''); setWcCopied(false); setShowAudit(false); }
  }, [isModalOpen]);

  if (!isModalOpen) return null;

  const clearConnectTimeout = () => {
    if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null; }
  };

  const handleSelect = async (wallet) => {
    setErrorMsg('');
    sound.playTick();

    // ── WalletConnect / Reown flow ──
    if (wallet.isWalletConnect) {
      closeModal();
      if (openAppKit) {
        openAppKit({ view: 'Connect' });
      }
      return;
    }

    // ── Standard wallet extension flow ──
    const provider = wallet.getProvider();

    if (!provider) {
      // Not installed — open deep link on mobile, download page on desktop
      if (isMobile && typeof wallet.getDeepLink === 'function') {
        const deepLink = wallet.getDeepLink(window.location.href);
        if (deepLink) {
          try {
            localStorage.setItem('si_pending_mobile_connect', wallet.id);
            localStorage.setItem('si_last_wallet', wallet.id);
          } catch (e) {}
          window.location.href = deepLink;
          return;
        }
      }
      window.open(wallet.downloadUrl, '_blank');
      return;
    }

    try {
      setConnectingId(wallet.id);
      clearConnectTimeout();
      timeoutRef.current = setTimeout(() => {
        setConnectingId(null);
        setErrorMsg('Connection timed out. Make sure your wallet is unlocked and approve the request.');
      }, CONNECT_TIMEOUT_MS);

      await connectWallet(wallet.id);
      clearConnectTimeout();
      sound.playConnect();
    } catch (err) {
      clearConnectTimeout();
      console.warn('[WalletModal] Connect error:', err);
      sound.playError();
      setErrorMsg(friendlyError(err, wallet.id));
    } finally {
      clearConnectTimeout();
      setConnectingId(null);
    }
  };

  const handleManualAudit = (e) => {
    e.preventDefault();
    if (!manualAddr.trim()) return;
    try {
      connectReadOnlyAddress(manualAddr.trim());
      sound.playConnect();
    } catch (err) {
      sound.playError();
      setErrorMsg(err.message || 'Invalid Solana address.');
    }
  };

  const copyWcUri = () => {
    if (!wcUri) return;
    navigator.clipboard.writeText(wcUri).then(() => { setWcCopied(true); setTimeout(() => setWcCopied(false), 2000); }).catch(() => {});
  };

  // Build wallet lists
  const gridWallets = SUPPORTED_WALLETS.filter(w => GRID_WALLET_IDS.includes(w.id));
  const wcWallet = SUPPORTED_WALLETS.find(w => w.id === 'walletconnect');

  // Shorten address for display
  const shortAddr = publicKey ? `${String(publicKey).slice(0, 4)}...${String(publicKey).slice(-4)}` : '';
  const activeWalletName = SUPPORTED_WALLETS.find(w => w.id === activeWalletId)?.name || activeWalletId || '';

  return (
    <div className="si-modal-overlay active" onClick={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="si-modal-box wallet-modal-box">

        {/* ── Header ── */}
        <div className="si-modal-header">
          <div>
            <span className="font-header text-fun" style={{ fontSize: '12px' }}>
              {walletConnected ? 'WALLET CONNECTED' : t('wallet_modal_title')}
            </span>
            <div style={{ fontSize: '10px', color: '#a1a1aa', marginTop: '3px' }}>
              {walletConnected ? `Connected via ${activeWalletName}` : t('wallet_modal_sub')}
            </div>
          </div>
          <button className="si-modal-close" onClick={closeModal}>&times;</button>
        </div>

        {/* ── Connected indicator ── */}
        {walletConnected && publicKey && (
          <div className="wallet-connected-pill">
            <span className="wallet-connected-dot" />
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px' }}>{shortAddr}</span>
            <span style={{ opacity: 0.6, fontSize: '9px', marginLeft: '4px' }}>· {activeWalletName}</span>
          </div>
        )}

        {/* ── Error banner ── */}
        {errorMsg && (
          <div className="wallet-error-banner">
            <span style={{ fontWeight: 'bold' }}>!</span>
            <span>{errorMsg}</span>
          </div>
        )}

        {/* ── Mobile hint ── */}
        {isMobile && !walletConnected && (
          <div style={{
            padding: '7px 10px',
            background: 'rgba(148, 228, 72, 0.07)',
            border: '1px solid rgba(148, 228, 72, 0.2)',
            borderRadius: '5px',
            fontSize: '10px',
            color: '#a7f3d0',
            lineHeight: '1.5',
            marginBottom: '0.5rem'
          }}>
            Tap your wallet below to open it. If not installed, you'll be taken to the app store.
          </div>
        )}

        {/* ── WalletConnect QR panel (shown after clicking WC) ── */}
        {wcUri && (
          <div className="wc-qr-panel">
            <div className="wc-qr-title">SCAN WITH YOUR MOBILE WALLET</div>
            <img className="wc-qr-img" src={qrUrl(wcUri)} alt="WalletConnect QR Code" />
            <div className="wc-qr-sub">
              Open Phantom, Solflare, Trust, or any WalletConnect-compatible wallet<br />
              and scan this QR code to connect.
            </div>
            <button className="wc-copy-btn" onClick={copyWcUri}>
              {wcCopied ? 'COPIED!' : 'COPY LINK'}
            </button>
            <button
              onClick={() => { setWcUri(''); setConnectingId(null); }}
              style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', fontSize: '10px', cursor: 'pointer' }}
            >
              Cancel
            </button>
          </div>
        )}

        {/* ── Compact wallet grid ── */}
        {!wcUri && (
          <>
            <button
              className="si-btn-box"
              style={{
                width: '100%',
                padding: '9px 12px',
                background: 'rgba(0, 255, 163, 0.1)',
                border: '1px solid #00ffa3',
                color: '#00ffa3',
                borderRadius: '7px',
                marginBottom: '0.65rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                fontFamily: 'var(--font-header)',
                fontSize: '10px',
                cursor: 'pointer'
              }}
              onClick={() => {
                closeModal();
                if (openAppKit) openAppKit({ view: 'Connect' });
              }}
            >
              <img src="https://avatars.githubusercontent.com/u/37784886?s=200&v=4" style={{ width: '16px', height: '16px', borderRadius: '4px' }} alt="Reown" />
              <span>OPEN REOWN APPKIT (ALL WALLETS & QR)</span>
            </button>

            <div style={{ fontSize: '9px', color: 'rgba(255,255,255,0.4)', fontFamily: 'var(--font-header)', marginTop: '0.25rem', marginBottom: '0.25rem' }}>
              SELECT WALLET
            </div>
            <div className="wallet-options-grid">
              {gridWallets.map(wallet => {
                const isDetected = Boolean(wallet.getProvider());
                const isBusy = connectingId === wallet.id;
                // Skip 'other' unless we detect something
                if (wallet.id === 'other' && !isDetected) return null;

                return (
                  <button
                    key={wallet.id}
                    className={`wallet-grid-btn ${isDetected ? 'detected' : ''} ${isBusy ? 'busy' : ''}`}
                    onClick={() => handleSelect(wallet)}
                    disabled={!!connectingId}
                    title={wallet.name}
                  >
                    <img
                      src={wallet.iconUrl || FALLBACK_ICON}
                      alt={wallet.name}
                      className="wallet-grid-icon"
                      onError={(e) => { e.currentTarget.src = FALLBACK_ICON; }}
                    />
                    <span className="wallet-grid-name">
                      {wallet.id === 'other' ? 'OTHER' : wallet.name.toUpperCase().split(' ')[0]}
                    </span>
                    {isBusy && <span className="wallet-grid-badge">...</span>}
                    {!isBusy && isDetected && <span className="wallet-grid-badge">READY</span>}
                    {!isBusy && !isDetected && isMobile && <span className="wallet-grid-badge">OPEN</span>}
                    {!isBusy && !isDetected && !isMobile && <span className="wallet-grid-badge" style={{ color: 'rgba(255,255,255,0.3)' }}>GET</span>}
                  </button>
                );
              })}
            </div>

            {/* ── WalletConnect full-width row ── */}
            {!isMobile && wcWallet && (
              <div className="wallet-options-list" style={{ marginTop: '0.4rem' }}>
                <button
                  className={`wallet-item-btn ${connectingId === 'walletconnect' ? 'busy' : ''}`}
                  onClick={() => handleSelect(wcWallet)}
                  disabled={!!connectingId}
                >
                  <div className="wallet-item-left">
                    <img src={WC_ICON} alt="WalletConnect" className="wallet-item-icon" />
                    <div>
                      <span className="wallet-item-name font-header">WalletConnect</span>
                      <div style={{ fontSize: '9px', color: 'rgba(255,255,255,0.45)', marginTop: '2px' }}>
                        Scan QR with any mobile wallet
                      </div>
                    </div>
                  </div>
                  <div>
                    {connectingId === 'walletconnect' ? (
                      <span className="badge-busy font-header">LOADING...</span>
                    ) : (
                      <span style={{ fontSize: '9px', color: '#93c5fd', fontFamily: 'var(--font-header)' }}>QR →</span>
                    )}
                  </div>
                </button>
              </div>
            )}
          </>
        )}

        {/* ── Audit / Watch-only toggle ── */}
        <div style={{ marginTop: '0.85rem' }}>
          <button
            onClick={() => setShowAudit(v => !v)}
            style={{
              background: 'none',
              border: 'none',
              color: 'rgba(255,255,255,0.4)',
              fontSize: '9px',
              fontFamily: 'var(--font-header)',
              cursor: 'pointer',
              letterSpacing: '0.05em',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              width: '100%',
              justifyContent: 'center',
              padding: '4px 0'
            }}
          >
            <span style={{ flex: 1, height: '1px', background: 'rgba(255,255,255,0.1)', display: 'block' }} />
            {showAudit ? '▲' : '▼'} AUDIT ANY ADDRESS (WATCH-ONLY)
            <span style={{ flex: 1, height: '1px', background: 'rgba(255,255,255,0.1)', display: 'block' }} />
          </button>

          {showAudit && (
            <form onSubmit={handleManualAudit} style={{ display: 'flex', gap: '7px', marginTop: '0.6rem' }}>
              <input
                type="text"
                placeholder="Paste any Solana address..."
                value={manualAddr}
                onChange={(e) => setManualAddr(e.target.value)}
                autoFocus
                style={{
                  flex: 1,
                  background: 'rgba(0,0,0,0.4)',
                  border: '1px solid rgba(255,255,255,0.15)',
                  borderRadius: '4px',
                  padding: '7px 9px',
                  color: '#fff',
                  fontSize: '10px',
                  fontFamily: 'var(--font-mono)',
                  outline: 'none'
                }}
              />
              <button
                type="submit"
                className="font-header"
                style={{
                  background: '#34d399',
                  color: '#022c22',
                  border: 'none',
                  borderRadius: '4px',
                  padding: '7px 12px',
                  fontSize: '9px',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                AUDIT
              </button>
            </form>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="wallet-modal-footer font-header" style={{ marginTop: '0.75rem' }}>
          <span>{t('wallet_footer')}</span>
        </div>
      </div>
    </div>
  );
}

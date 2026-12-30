import React, { useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { sound } from '../sound';
import { botShield } from '../utils/botShield';

export default function FunMode({
  accounts = [],
  solPriceUsd,
  feePercent = 20,
  isScanning,
  gaslessAvailable = false,
  onClaim,
  onReScan,
  onSwitchToPro,
  auditAddress = '',
  auditResult = null,
  auditLoading = false,
  auditError = null,
  onAuditAddressChange,
  onRunAudit,
  onConnectWallet,
  onOpenMultiWallet,
}) {
  const { walletConnected, activeWalletId, publicKey, openModal } = useWallet();
  const isWatchOnly = walletConnected && activeWalletId === 'watch-only';
  const previewAddr = publicKey?.toBase58 ? publicKey.toBase58() : '';
  const [activeTab, setActiveTab] = useState('claim');
  const [showAccountsList, setShowAccountsList] = useState(false);
  const [showAuditBar, setShowAuditBar] = useState(true);
  const [botTrap, setBotTrap] = useState('');
  const [lastAuditTime, setLastAuditTime] = useState(0);
  const [auditValidationError, setAuditValidationError] = useState('');

  const claimableAccounts = accounts.filter(a => !a.hasOpenOrders && !a.isJupiterOrder && !a.requiresExternalAction);
  const excessRentCount = claimableAccounts.filter(a => a.isExcessRent || a.type === 'excess_rent').length;
  const wsolCount = claimableAccounts.filter(a => a.isWsol || a.type === 'wsol').length;
  const stakeCount = claimableAccounts.filter(a => a.isStake || a.type === 'stake').length;
  const dexCount = claimableAccounts.filter(a => a.isSerum || a.type === 'serum').length;
  const emptyAccountCount = claimableAccounts.length - excessRentCount - wsolCount - stakeCount - dexCount;

  const totalReclaimableSol = claimableAccounts.length > 0
    ? claimableAccounts.reduce((sum, a) => sum + (a.lamports || 754475), 0) / 1e9
    : 0;
  const feeableReclaimableSol = claimableAccounts
    .filter(a => !a.zeroFee && !a.isWsol && !a.isStake)
    .reduce((sum, a) => sum + (a.lamports || 754475), 0) / 1e9;

  const parsedFeePct = Number(feePercent);
  const effectiveFeePct = Number.isFinite(parsedFeePct) ? Math.max(0, Math.min(50, parsedFeePct)) : 20;
  const protocolFeeSol = feeableReclaimableSol * (effectiveFeePct / 100);
  const userNetSol = Math.max(0, totalReclaimableSol - protocolFeeSol);
  const currentSolPrice = solPriceUsd || 145;
  const totalUsd = userNetSol * currentSolPrice;
  const auditNetSol = auditResult ? auditResult.sol * (1 - effectiveFeePct / 100) : 0;

  const handleAction = () => {
    sound.playTick();
    if (!walletConnected || isWatchOnly) {
      if (onConnectWallet) onConnectWallet();
      else openModal();
    } else if (claimableAccounts.length > 0) {
      onClaim(claimableAccounts);
    } else {
      onReScan();
    }
  };

  const handleTabChange = (tab) => {
    sound.playTick();
    setActiveTab(tab);
  };

  const handleAuditSubmit = (e) => {
    e.preventDefault();
    sound.playTick();

    if (botTrap) return;

    const now = Date.now();
    if (now - lastAuditTime < 2000 || !botShield.canExecute('audit')) {
      setAuditValidationError('Please wait a moment between wallet audits.');
      return;
    }

    const trimmed = (auditAddress || '').trim();
    const base58Regex = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
    if (!trimmed) {
      setAuditValidationError('Please enter a Solana address.');
      return;
    }
    if (!base58Regex.test(trimmed)) {
      setAuditValidationError('Invalid Solana base58 address.');
      sound.playError();
      return;
    }

    setAuditValidationError('');
    setLastAuditTime(now);
    if (onRunAudit) onRunAudit(trimmed);
  };

  return (
    <div
      style={{
        width: '100%',
        maxWidth: '760px',
        margin: '1.25rem auto 1.5rem',
        padding: '0 0.75rem'
      }}
    >
      {/* Read-Only Hero Scanner Bar (Zero Wallet Connect Required) */}
      {!walletConnected && showAuditBar && (
        <div
          style={{
            marginBottom: '0.85rem',
            background: '#13190E',
            border: '1px solid rgba(148, 228, 72, 0.35)',
            borderRadius: '8px',
            padding: '0.85rem 1rem',
            fontFamily: 'var(--font-ui)',
            boxShadow: '0 6px 20px rgba(0, 0, 0, 0.25)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '0.55rem', fontSize: '11.5px' }}>
            <span style={{ color: '#94E448', fontWeight: 700, letterSpacing: '0.05em' }}>
              READ-ONLY SCANNER · NO WALLET CONNECT
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              {onOpenMultiWallet && (
                <button
                  type="button"
                  onClick={() => { sound.playTick(); onOpenMultiWallet(); }}
                  style={{ background: 'none', border: 'none', padding: 0, color: '#38bdf8', textDecoration: 'underline', fontWeight: 600, cursor: 'pointer', fontSize: '11.5px' }}
                >
                  Scan up to 20 Wallets
                </button>
              )}
              <a
                href="https://github.com/JoezealTech/solscavenger-dapp"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'rgba(255, 255, 255, 0.72)', textDecoration: 'underline', fontWeight: 500 }}
              >
                Open-Source on GitHub
              </a>
            </div>
          </div>

          <form onSubmit={handleAuditSubmit} style={{ display: 'flex', gap: '8px', position: 'relative' }}>
            <div style={{ position: 'absolute', left: '-9999px', opacity: 0, height: 0, width: 0, pointerEvents: 'none' }} aria-hidden="true">
              <input
                type="text"
                name="hp_bot_trap_field"
                tabIndex="-1"
                value={botTrap}
                onChange={(e) => setBotTrap(e.target.value)}
                autoComplete="off"
              />
            </div>
            <input
              id="wallet-audit-input"
              type="text"
              value={auditAddress}
              onChange={(e) => {
                setAuditValidationError('');
                if (onAuditAddressChange) onAuditAddressChange(e.target.value);
              }}
              placeholder="Paste any public Solana address to inspect dormant accounts..."
              autoComplete="off"
              spellCheck="false"
              style={{
                flex: 1,
                background: '#0B1008',
                border: '1px solid rgba(255, 255, 255, 0.16)',
                borderRadius: '6px',
                padding: '10px 12px',
                color: '#FFFFFF',
                fontSize: '12.5px',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                outline: 'none',
                minWidth: 0
              }}
            />
            <button
              type="submit"
              disabled={auditLoading || !auditAddress.trim()}
              style={{
                padding: '10px 18px',
                borderRadius: '6px',
                border: 'none',
                background: '#94E448',
                color: '#0a1508',
                fontSize: '12px',
                fontWeight: 700,
                cursor: auditLoading ? 'wait' : 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {auditLoading ? 'Scanning...' : 'Scan'}
            </button>
          </form>

          {(auditValidationError || auditError) && (
            <div style={{ marginTop: '8px', fontSize: '12px', color: '#fca5a5' }}>
              {auditValidationError || auditError}
            </div>
          )}

          {auditResult && !auditError && (
            <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '12.5px' }}>
              {auditResult.count === 0 ? (
                <span style={{ color: '#86efac' }}>Clean wallet — 0 empty accounts found.</span>
              ) : (
                <>
                  <span style={{ color: '#FFFFFF' }}>
                    Found <strong style={{ color: '#94E448' }}>{auditResult.count} empty accounts</strong> —{' '}
                    <strong style={{ color: '#94E448' }}>{auditNetSol.toFixed(4)} SOL</strong> net (~${(auditNetSol * currentSolPrice).toFixed(2)})
                  </span>
                  <button
                    type="button"
                    onClick={() => { sound.playTick(); if (onConnectWallet) onConnectWallet(); else openModal(); }}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: 'none',
                      background: '#94E448',
                      color: '#0a1508',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Connect to Claim
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Folder-style Flush Top-Left Tabs */}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '2px' }}>
        <button
          onClick={() => handleTabChange('claim')}
          className="font-header"
          style={{
            padding: '12px 26px',
            borderRadius: '6px 6px 0 0',
            border: activeTab === 'claim' ? '1px solid #94E448' : '1px solid rgba(255, 255, 255, 0.14)',
            borderBottom: 'none',
            background: activeTab === 'claim' ? '#94E448' : '#13190E',
            color: activeTab === 'claim' ? '#0a1508' : '#FFFFFF',
            fontSize: '12px',
            fontWeight: 700,
            letterSpacing: '0.06em',
            cursor: 'pointer',
            transition: 'background 0.15s ease, color 0.15s ease'
          }}
        >
          CLAIM
        </button>
        <button
          onClick={() => handleTabChange('info')}
          className="font-header"
          style={{
            padding: '12px 24px',
            borderRadius: '6px 6px 0 0',
            border: activeTab === 'info' ? '1px solid #94E448' : '1px solid rgba(255, 255, 255, 0.14)',
            borderBottom: 'none',
            background: activeTab === 'info' ? '#94E448' : '#13190E',
            color: activeTab === 'info' ? '#0a1508' : '#FFFFFF',
            fontSize: '12px',
            fontWeight: 700,
            letterSpacing: '0.06em',
            cursor: 'pointer',
            transition: 'background 0.15s ease, color 0.15s ease'
          }}
        >
          INFO
        </button>
      </div>

      {/* Main Minimal Card Container */}
      <div
        style={{
          background: '#13190E',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          borderRadius: '0 8px 8px 8px',
          padding: '2.75rem 1.75rem 2.5rem',
          minHeight: '420px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          boxShadow: '0 10px 32px rgba(0, 0, 0, 0.35)'
        }}
      >
        {activeTab === 'claim' && (
          <div style={{ width: '100%', maxWidth: '420px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            {/* Read-Only Preview Verification Banner */}
            {isWatchOnly && previewAddr && (
              <div
                style={{
                  width: '100%',
                  marginBottom: '1.1rem',
                  background: 'rgba(148, 228, 72, 0.08)',
                  border: '1px solid rgba(148, 228, 72, 0.35)',
                  borderRadius: '8px',
                  padding: '0.65rem 0.85rem',
                  fontFamily: 'var(--font-ui)',
                  textAlign: 'center'
                }}
              >
                <div style={{ color: '#94E448', fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.06em', marginBottom: '4px' }}>
                  READ-ONLY ON-CHAIN PREVIEW · NO WALLET CONNECTED
                </div>
                <div style={{ fontSize: '11.5px', color: 'rgba(255, 255, 255, 0.78)', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px' }}>
                  <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: '#FFFFFF' }}>
                    {previewAddr.slice(0, 6)}...{previewAddr.slice(-4)}
                  </span>
                  <a
                    href={`https://solscan.io/account/${previewAddr}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: '#94E448', textDecoration: 'underline' }}
                  >
                    Verify on Solscan
                  </a>
                  <a
                    href={`https://t.me/SolScavengersbot?start=${previewAddr}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: '#94E448', textDecoration: 'underline' }}
                  >
                    Check in Telegram
                  </a>
                  <a
                    href="https://github.com/JoezealTech/solscavenger-dapp"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'rgba(255, 255, 255, 0.78)', textDecoration: 'underline' }}
                  >
                    Open-Source GitHub
                  </a>
                </div>
              </div>
            )}

            {/* Overline Label */}
            <div
              className="font-header"
              style={{
                fontSize: '11px',
                color: '#94E448',
                letterSpacing: '0.22em',
                marginBottom: '0.85rem'
              }}
            >
              {isScanning ? 'SCANNING WALLET' : 'UNCLAIMED SOL'}
            </div>

            {/* Crisp Hero Readout */}
            <div
              className="font-header"
              style={{
                fontSize: 'clamp(1.75rem, 4vw, 2.35rem)',
                color: '#FFFFFF',
                lineHeight: 1.2,
                letterSpacing: '0.04em'
              }}
            >
              {!walletConnected
                ? '??? SOL'
                : isScanning
                ? '... SOL'
                : `${userNetSol.toFixed(4)} SOL`}
            </div>

            {/* Connected Sub-line (only when connected) */}
            {walletConnected && !isScanning && (
              <div style={{ fontFamily: 'var(--font-ui)', fontSize: '13px', color: 'rgba(255, 255, 255, 0.6)', marginTop: '0.5rem' }}>
                {claimableAccounts.length > 0
                  ? `${[
                      emptyAccountCount > 0 ? `${emptyAccountCount} empty ${emptyAccountCount === 1 ? 'account' : 'accounts'}` : '',
                      excessRentCount > 0 ? `${excessRentCount} excess rent ${excessRentCount === 1 ? 'refund' : 'refunds'}` : '',
                      wsolCount > 0 ? `${wsolCount} stuck wSOL` : '',
                      stakeCount > 0 ? `${stakeCount} idle stake` : '',
                      dexCount > 0 ? `${dexCount} DEX ${dexCount === 1 ? 'order' : 'orders'}` : ''
                    ].filter(Boolean).join(' + ')} • ~$${totalUsd.toFixed(2)} USD net`
                  : 'No reclaimable rent found'}
              </div>
            )}

            {/* Center Focal SolScavenger Chest Emblem (when unconnected or 0 accounts) */}
            {(!walletConnected || claimableAccounts.length === 0) && (
              <div style={{ margin: '2rem 0 2.15rem', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                <img
                  src="/solscavenger-icon.png"
                  alt="SolScavenger Vault"
                  style={{
                    width: '164px',
                    height: '164px',
                    objectFit: 'contain',
                    borderRadius: '24px',
                    filter: 'drop-shadow(0 0 24px rgba(148, 228, 72, 0.22))'
                  }}
                />
              </div>
            )}

            {/* Connected Accounts Summary (only when connected & claimableAccounts > 0) */}
            {walletConnected && claimableAccounts.length > 0 && (
              <div style={{ width: '100%', margin: '1.5rem 0 1.5rem', fontFamily: 'var(--font-ui)' }}>
                {effectiveFeePct > 0 && (
                  <div style={{ fontSize: '12px', color: 'rgba(255, 255, 255, 0.5)', marginBottom: '0.65rem' }}>
                    Includes {effectiveFeePct}% protocol fee ({protocolFeeSol.toFixed(4)} SOL)
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowAccountsList(!showAccountsList)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#94E448',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    marginBottom: showAccountsList ? '0.65rem' : 0
                  }}
                >
                  {showAccountsList ? 'Hide reclaim list' : `View ${claimableAccounts.length} reclaimable ${claimableAccounts.length === 1 ? 'item' : 'items'}`}
                </button>

                {showAccountsList && (
                  <div style={{
                    maxHeight: '140px',
                    overflowY: 'auto',
                    background: 'rgba(8, 12, 6, 0.85)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    borderRadius: '8px',
                    padding: '6px 10px',
                    textAlign: 'left',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: '11.5px'
                  }}>
                    {claimableAccounts.map((acc, idx) => {
                      const keyStr = acc.pubkey?.toBase58 ? acc.pubkey.toBase58() : String(acc.id || '');
                      const tag = acc.isWsol
                        ? 'STUCK wSOL · 0% FEE'
                        : acc.isStake
                        ? 'IDLE STAKE · 0% FEE'
                        : acc.isExcessRent
                        ? 'RENT REFUND'
                        : acc.isSerum
                        ? (acc.canAutoSettle ? 'DEX AUTO-SETTLE' : 'DEX ORDER')
                        : 'EMPTY';
                      return (
                        <div key={acc.id || idx} style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          padding: '4px 0',
                          borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                          color: 'rgba(255, 255, 255, 0.78)'
                        }}>
                          <span>#{idx + 1} [{tag}] {keyStr.slice(0, 5)}...{keyStr.slice(-5)}</span>
                          <span style={{ color: '#94E448' }}>+{((acc.lamports || 754475) / 1e9).toFixed(5)} SOL</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Single Bold Primary CTA */}
            <button
              onClick={handleAction}
              disabled={isScanning}
              className="font-header"
              style={{
                width: '100%',
                maxWidth: '340px',
                padding: '15px 22px',
                borderRadius: '8px',
                border: 'none',
                background: !walletConnected || claimableAccounts.length > 0 ? '#94E448' : 'rgba(255, 255, 255, 0.12)',
                color: !walletConnected || claimableAccounts.length > 0 ? '#0a1508' : '#FFFFFF',
                fontSize: '12.5px',
                fontWeight: 700,
                letterSpacing: '0.03em',
                cursor: isScanning ? 'wait' : 'pointer',
                transition: 'transform 0.12s ease, opacity 0.15s ease'
              }}
            >
              {!walletConnected
                ? 'Connect Wallet'
                : isScanning
                ? 'Scanning...'
                : isWatchOnly && claimableAccounts.length > 0
                ? `Connect Wallet to Claim ${userNetSol.toFixed(4)} SOL`
                : isWatchOnly
                ? 'Connect Wallet'
                : claimableAccounts.length > 0
                ? `Claim ${userNetSol.toFixed(4)} SOL`
                : 'Re-Scan Wallet'}
            </button>

            {/* Secondary action only if connected & 0 reclaimable accounts */}
            {walletConnected && !isScanning && claimableAccounts.length === 0 && onSwitchToPro && (
              <button
                type="button"
                onClick={() => { sound.playTick(); onSwitchToPro(); }}
                style={{
                  marginTop: '0.85rem',
                  background: 'transparent',
                  border: 'none',
                  color: '#94E448',
                  fontFamily: 'var(--font-ui)',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Burn spam tokens in Advanced Mode →
              </button>
            )}
          </div>
        )}

        {/* Clean INFO Tab */}
        {activeTab === 'info' && (
          <div style={{ width: '100%', maxWidth: '580px', fontFamily: 'var(--font-ui)', textAlign: 'left' }}>
            <h2 style={{ fontSize: '17px', fontWeight: 700, color: '#FFFFFF', marginBottom: '0.5rem' }}>
              How Solana Rent Recovery Works
            </h2>
            <p style={{ fontSize: '13.5px', color: 'rgba(255, 255, 255, 0.72)', lineHeight: 1.6, marginBottom: '1.15rem' }}>
              Every SPL &amp; Token-2022 account locks ~0.00204 SOL in refundable storage rent (and ~0.0234 SOL for OpenBook DEX markets). Closing empty 0-balance accounts releases that SOL directly back to your wallet.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px', color: 'rgba(255, 255, 255, 0.72)', lineHeight: 1.55 }}>
              <div><strong style={{ color: '#94E448' }}>Non-Custodial:</strong> Only empty zero-balance accounts are closed via native Solana CloseAccount instructions signed in your wallet.</div>
              <div><strong style={{ color: '#94E448' }}>0-SOL Gasless:</strong> Wallets with 0 SOL can still reclaim rent via atomic gas sponsorship{gaslessAvailable ? ' (currently active)' : ''}.</div>
              <div><strong style={{ color: '#94E448' }}>Airdrop Safe:</strong> Closing empty accounts does not affect past or future airdrop eligibility.</div>
              <div><strong style={{ color: '#94E448' }}>Fee Structure:</strong> Transparent {effectiveFeePct}% protocol service fee ({100 - effectiveFeePct}% net credited directly to your wallet).</div>
            </div>
          </div>
        )}
      </div>

      {/* Slim Single-Line Footer Strip Below Card (Matching Sol-Incinerator Restraint) */}
      <div
        style={{
          marginTop: '0.85rem',
          background: '#13190E',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          borderRadius: '8px',
          padding: '0.7rem 1rem',
          textAlign: 'center',
          fontFamily: 'var(--font-ui)',
          fontSize: '12.5px',
          color: 'rgba(255, 255, 255, 0.7)'
        }}
      >
        <span style={{ color: '#94E448', fontWeight: 700 }}>1-CLICK</span> mode simplifies claiming rent. Use{' '}
        <button
          type="button"
          onClick={() => { sound.playTick(); if (onSwitchToPro) onSwitchToPro(); }}
          style={{ background: 'none', border: 'none', padding: 0, color: '#94E448', fontWeight: 700, cursor: 'pointer', fontSize: 'inherit' }}
        >
          ADVANCED
        </button>{' '}
        mode for burns
        {!walletConnected && (
          <>
            {' '}·{' '}
            <button
              type="button"
              onClick={() => { sound.playTick(); setShowAuditBar(!showAuditBar); }}
              style={{ background: 'none', border: 'none', padding: 0, color: '#FFFFFF', textDecoration: 'underline', cursor: 'pointer', fontSize: 'inherit' }}
            >
              {showAuditBar ? 'Hide read-only audit' : 'Audit wallet read-only'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

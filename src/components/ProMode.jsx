import React, { useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { useLanguage } from '../context/LanguageContext';
import { sound } from '../sound';

export default function ProMode({
  accounts = [],
  tokens = [],
  nfts = [],
  domains = [],
  cnfts = [],
  selectedIds = new Set(),
  solPriceUsd = 145,
  feePercent = 20,
  proTab: propProTab,
  onProTabChange,
  onToggleAccount,
  onSelectItems,
  onDeselectItems,
  onClaim,
  onBurn,
  onReScan,
  lpTokens = [],
  unknownTokens = [],
  isDevMode = false,
  initialSearchTerm = '',
  onToggleNetwork
}) {
  const { activeNetwork } = useWallet();
  const { t } = useLanguage();
  const [localProTab, setLocalProTab] = useState(isDevMode ? 'lp' : 'tokens');
  const proTab = propProTab || localProTab;
  const setProTab = onProTabChange || setLocalProTab;
  const [searchTerm, setSearchTerm] = useState(initialSearchTerm || '');
  const [displayCurrency, setDisplayCurrency] = useState('SOL'); // 'SOL' | 'USD'
  const [usingLedger, setUsingLedger] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'table'
  const [mobileQueueOpen, setMobileQueueOpen] = useState(false);

  const handleTabChange = (tab) => {
    sound.playTick();
    if (onDeselectItems) {
      onDeselectItems(activeList);
    }
    setProTab(tab);
    setSearchTerm('');
  };

  const clusterQuery = activeNetwork === 'devnet' ? '?cluster=devnet' : '';

  // Determine active dataset based on current tab
  const getActiveList = () => {
    switch (proTab) {
      case 'tokens': return tokens;
      case 'lp': return lpTokens;
      case 'unknown': return unknownTokens;
      case 'nfts': return nfts;
      case 'domains': return domains;
      case 'cnfts': return cnfts;
      case 'accounts': return accounts;
      default: return tokens;
    }
  };

  const activeList = getActiveList();

  const filteredItems = activeList.filter(item => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    const id = (item.id || '').toLowerCase();
    const mint = (item.mint || '').toLowerCase();
    const name = (item.name || '').toLowerCase();
    const symbol = (item.symbol || '').toLowerCase();
    return id.includes(term) || mint.includes(term) || name.includes(term) || symbol.includes(term);
  });

  const selectedCurrentItems = activeList.filter(item => selectedIds.has(item.id));
  const isAllSelected = filteredItems.length > 0 && filteredItems.every(i => selectedIds.has(i.id));

  // Calculation Engine (0% protocol fee on Stuck wSOL unwrap, Native Stake withdrawal, and cNFT burns)
  const totalSelectedLamports = proTab === 'cnfts'
    ? 0
    : selectedCurrentItems.reduce((sum, i) => sum + (i.lamports !== undefined && i.lamports !== null ? i.lamports : 754475), 0);
  const feeableSelectedLamports = proTab === 'cnfts'
    ? 0
    : selectedCurrentItems
        .filter(i => !i.zeroFee && !i.isWsol && !i.isStake && !i.isJupiterOrder)
        .reduce((sum, i) => sum + (i.lamports !== undefined && i.lamports !== null ? i.lamports : 754475), 0);
  const totalGrossSol = totalSelectedLamports / 1e9;
  const parsedFeePct = Number(feePercent);
  const feePct = proTab === 'cnfts'
    ? 0
    : (Number.isFinite(parsedFeePct) ? parsedFeePct : 20);
  const totalFeeLamports = Math.floor(feeableSelectedLamports * (feePct / 100));
  const totalFeeSol = totalFeeLamports / 1e9;
  const totalNetLamports = totalSelectedLamports - totalFeeLamports;
  const totalNetSol = totalNetLamports / 1e9;

  const totalNetUsd = totalNetSol * (solPriceUsd || 145);

  const handleRowClick = (itemId) => {
    sound.playTick();
    onToggleAccount(itemId);
  };

  const handleSelectAll = () => {
    sound.playTick();
    onSelectItems(filteredItems);
  };

  const handleDeselectAll = () => {
    sound.playTick();
    onDeselectItems(filteredItems);
  };

  const handleCopyMint = (e, mint) => {
    e.stopPropagation();
    if (!mint) return;
    try {
      navigator.clipboard.writeText(mint);
      setCopiedId(mint);
      sound.playTick();
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      console.warn('Clipboard copy failed:', err);
    }
  };

  const handleExecute = () => {
    if (selectedCurrentItems.length === 0) return;
    if (proTab === 'accounts') {
      sound.playClaim();
      if (onClaim) onClaim(selectedCurrentItems);
    } else {
      sound.playBurn();
      if (onBurn) onBurn(selectedCurrentItems, proTab, { usingLedger });
      else if (onClaim) onClaim(selectedCurrentItems);
    }
  };

  const formatBalance = (amount, decimals, uiAmount) => {
    if (uiAmount !== undefined && uiAmount !== null && !isNaN(uiAmount)) {
      if (uiAmount >= 1e9) return (uiAmount / 1e9).toFixed(2) + 'B';
      if (uiAmount >= 1e6) return (uiAmount / 1e6).toFixed(2) + 'M';
      if (uiAmount >= 1e3) return uiAmount.toLocaleString(undefined, { maximumFractionDigits: 2 });
      return uiAmount.toLocaleString(undefined, { maximumFractionDigits: Math.min(decimals || 2, 4) });
    }
    const num = Number(amount || 0);
    if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
    if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
    return String(amount || 0);
  };

  const formatShortAddress = (addr) => {
    if (!addr) return '';
    if (addr.length <= 10) return addr;
    return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
  };

  return (
    <div className="si-incinerator-container">
      {/* ── 1. RETRO PILL TABS BAR ── */}
      <div className="si-incinerator-tabs-row" role="tablist">
        <button
          className={`si-pill-tab font-header ${proTab === 'accounts' ? 'active' : ''}`}
          onClick={() => handleTabChange('accounts')}
          role="tab"
          aria-selected={proTab === 'accounts'}
        >
          <img
            src="/tools/Incinerator.png"
            alt=""
            style={{ width: '15px', height: '15px', imageRendering: 'pixelated', verticalAlign: 'middle', marginRight: '6px' }}
          />
          RECLAIM {accounts.length > 0 && <span className="si-pill-badge">({accounts.length})</span>}
        </button>
        <button
          className={`si-pill-tab font-header ${proTab === 'tokens' ? 'active' : ''}`}
          onClick={() => handleTabChange('tokens')}
          role="tab"
          aria-selected={proTab === 'tokens'}
        >
          <img
            src="/tools/Burning.png"
            alt=""
            style={{ width: '15px', height: '15px', imageRendering: 'pixelated', verticalAlign: 'middle', marginRight: '6px' }}
          />
          TOKENS {tokens.length > 0 && <span className="si-pill-badge">({tokens.length})</span>}
        </button>
        <button
          className={`si-pill-tab font-header ${proTab === 'nfts' ? 'active' : ''}`}
          onClick={() => handleTabChange('nfts')}
          role="tab"
          aria-selected={proTab === 'nfts'}
        >
          <img
            src="/tools/TaxLoss.png"
            alt=""
            style={{ width: '15px', height: '15px', imageRendering: 'pixelated', verticalAlign: 'middle', marginRight: '6px' }}
          />
          NFTS {nfts.length > 0 && <span className="si-pill-badge">({nfts.length})</span>}
        </button>
        <button
          className={`si-pill-tab font-header ${proTab === 'cnfts' ? 'active' : ''}`}
          onClick={() => handleTabChange('cnfts')}
          role="tab"
          aria-selected={proTab === 'cnfts'}
        >
          <img
            src="/tools/Revoke.png"
            alt=""
            style={{ width: '15px', height: '15px', imageRendering: 'pixelated', verticalAlign: 'middle', marginRight: '6px' }}
          />
          CNFTS {cnfts.length > 0 && <span className="si-pill-badge">({cnfts.length})</span>}
        </button>
        <button
          className={`si-pill-tab font-header ${proTab === 'domains' ? 'active' : ''}`}
          onClick={() => handleTabChange('domains')}
          role="tab"
          aria-selected={proTab === 'domains'}
        >
          <img
            src="/tools/Profile.png"
            alt=""
            style={{ width: '15px', height: '15px', imageRendering: 'pixelated', verticalAlign: 'middle', marginRight: '6px' }}
          />
          DOMAINS {domains.length > 0 && <span className="si-pill-badge">({domains.length})</span>}
        </button>
        {(isDevMode || lpTokens.length > 0) && (
          <button
            className={`si-pill-tab font-header ${proTab === 'lp' ? 'active' : ''}`}
            onClick={() => handleTabChange('lp')}
            role="tab"
            aria-selected={proTab === 'lp'}
            style={{
              borderColor: proTab === 'lp' ? '#f97316' : 'rgba(249, 115, 22, 0.45)',
              color: proTab === 'lp' ? '#ffedd5' : '#fb923c'
            }}
          >
            <img
              src="/tools/Swap.png"
              alt=""
              style={{ width: '15px', height: '15px', imageRendering: 'pixelated', verticalAlign: 'middle', marginRight: '6px' }}
            />
            LP TOKENS {lpTokens.length > 0 && <span className="si-pill-badge" style={{ background: '#ea580c', color: '#fff' }}>({lpTokens.length})</span>}
          </button>
        )}
        {(isDevMode || unknownTokens.length > 0) && (
          <button
            className={`si-pill-tab font-header ${proTab === 'unknown' ? 'active' : ''}`}
            onClick={() => handleTabChange('unknown')}
            role="tab"
            aria-selected={proTab === 'unknown'}
            style={{
              borderColor: proTab === 'unknown' ? '#f97316' : 'rgba(249, 115, 22, 0.45)',
              color: proTab === 'unknown' ? '#ffedd5' : '#fb923c'
            }}
          >
            UNKNOWN {unknownTokens.length > 0 && <span className="si-pill-badge" style={{ background: '#ea580c', color: '#fff' }}>({unknownTokens.length})</span>}
          </button>
        )}
      </div>

      {/* ── DEV MODE NOTIFICATION & CONTROL BANNER ── */}
      {isDevMode && (
        <div style={{
          background: 'rgba(30, 41, 20, 0.85)',
          border: '1px solid rgba(249, 115, 22, 0.5)',
          borderRadius: '10px',
          padding: '10px 14px',
          marginBottom: '1rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{
              background: '#ea580c',
              color: '#fff',
              fontSize: '10px',
              fontWeight: 800,
              padding: '3px 8px',
              borderRadius: '4px',
              letterSpacing: '0.06em',
              fontFamily: 'var(--font-header)'
            }}>
              DEV MODE ACTIVE
            </span>
            <div style={{ fontSize: '11px', color: 'rgba(255, 255, 255, 0.85)', lineHeight: 1.4 }}>
              <strong>LP Tokens &amp; Unparsed Accounts Unlocked.</strong> Token creators can burn Raydium/Orca/Meteora LP tokens to permanently lock liquidity or reclaim pool rent.
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '10px', color: 'rgba(255,255,255,0.5)', fontFamily: 'var(--font-header)' }}>RPC NETWORK:</span>
            <button
              onClick={() => {
                sound.playTick();
                if (onToggleNetwork) onToggleNetwork();
              }}
              style={{
                padding: '4px 10px',
                fontSize: '10px',
                fontWeight: 700,
                borderRadius: '5px',
                border: '1px solid rgba(148, 228, 72, 0.4)',
                background: activeNetwork === 'devnet' ? '#94E448' : '#1D2617',
                color: activeNetwork === 'devnet' ? '#0a1508' : '#94E448',
                cursor: 'pointer',
                fontFamily: 'var(--font-header)'
              }}
              title="Click to toggle network"
            >
              {activeNetwork === 'devnet' ? 'DEVNET' : 'MAINNET-BETA'}
            </button>
          </div>
        </div>
      )}

      {/* ── 2. OLIVE SEARCH INPUT PILL ── */}
      <div className="si-incinerator-search-wrap">
        <div className="si-incinerator-search-box">
          <svg className="si-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#84cc16" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            type="text"
            className="si-incinerator-search-input font-header"
            placeholder="SEARCH . . ."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button
              className="si-search-clear font-header"
              onClick={() => setSearchTerm('')}
              title="Clear search"
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* ── 3. MAIN TWO-COLUMN LAYOUT: CARDS GRID ON LEFT, STICKY BURNING ON RIGHT ── */}
      <div className="si-incinerator-layout">
        {/* LEFT COLUMN: Controls + Grid / Table of Items */}
        <section className="si-incinerator-main-col">
          {/* Action Bar: Select All / Deselect All / Re-scan / View Mode */}
          <div className="si-incinerator-ctrl-bar">
            <div className="si-ctrl-left">
              <button
                className="si-ctrl-btn font-header"
                onClick={handleSelectAll}
                disabled={filteredItems.length === 0}
              >
                SELECT ALL ({filteredItems.length})
              </button>
              <button
                className="si-ctrl-btn font-header"
                onClick={handleDeselectAll}
                disabled={selectedCurrentItems.length === 0}
              >
                DESELECT ALL
              </button>
              {onReScan && (
                <button
                  className="si-ctrl-btn font-header"
                  onClick={() => { sound.playTick(); onReScan(); }}
                  title="Refresh from Solana blockchain"
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ marginRight: '4px', verticalAlign: 'middle' }}>
                    <polyline points="23 4 23 10 17 10"/>
                    <polyline points="1 20 1 14 7 14"/>
                    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
                  </svg>
                  RE-SCAN
                </button>
              )}
            </div>

            <div className="si-ctrl-right">
              <button
                className={`si-ctrl-btn font-header ${viewMode === 'grid' ? 'active' : ''}`}
                onClick={() => { sound.playTick(); setViewMode('grid'); }}
                title="Cards Grid View"
              >
                GRID
              </button>
              <button
                className={`si-ctrl-btn font-header ${viewMode === 'table' ? 'active' : ''}`}
                onClick={() => { sound.playTick(); setViewMode('table'); }}
                title="Table View"
              >
                TABLE
              </button>
            </div>
          </div>

          {/* Warning Notices removed per user request */}

          {proTab === 'cnfts' && (
            <div className="si-incinerator-alert" style={{ borderColor: 'rgba(59, 130, 246, 0.4)', background: 'rgba(59, 130, 246, 0.08)', color: '#93C5FD' }}>
              <span className="si-alert-dot" style={{ background: '#60A5FA' }}></span>
              <span>
                <strong>cNFT NOTICE:</strong> Compressed NFTs live in state Merkle trees and do not possess standard ~0.00204 SOL SPL token accounts.
              </span>
            </div>
          )}

          {/* Hidden SOL Hunter Callout (Stuck wSOL, Deactivated Stake, Jupiter Limit/DCA) */}
          {proTab === 'accounts' && accounts.some(a => a.isWsol || a.isStake || a.isJupiterOrder) && (() => {
            const wsolItems = accounts.filter(a => a.isWsol);
            const stakeItems = accounts.filter(a => a.isStake);
            const jupItems = accounts.filter(a => a.isJupiterOrder);
            const directSol = [...wsolItems, ...stakeItems].reduce((s, a) => s + (a.solRent || 0), 0);
            return (
              <div style={{
                marginBottom: '0.85rem',
                padding: '0.85rem 1rem',
                borderRadius: '4px',
                border: '1px solid rgba(251, 191, 36, 0.5)',
                background: 'rgba(120, 53, 15, 0.28)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
              }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2" style={{ flexShrink: 0, marginTop: '2px' }}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="font-header" style={{ fontSize: '9px', color: '#fbbf24', marginBottom: '4px', letterSpacing: '0.04em' }}>
                    HIDDEN SOL HUNTER DETECTED (0% PROTOCOL FEE ON PRINCIPAL)
                  </div>
                  <div style={{ fontSize: '12px', color: '#fde68a', lineHeight: '1.6' }}>
                    {wsolItems.length > 0 && <span>Found <strong style={{ color: '#fbbf24' }}>{wsolItems.length} stuck wSOL {wsolItems.length === 1 ? 'account' : 'accounts'}</strong> (1-click unwrap to native SOL, 0% fee). </span>}
                    {stakeItems.length > 0 && <span>Found <strong style={{ color: '#d8b4fe' }}>{stakeItems.length} idle/deactivated native Stake {stakeItems.length === 1 ? 'account' : 'accounts'}</strong> (1-click withdraw, 0% fee). </span>}
                    {jupItems.length > 0 && (
                      <span>
                        Found <strong style={{ color: '#7dd3fc' }}>{jupItems.length} open Jupiter Limit/DCA {jupItems.length === 1 ? 'order' : 'orders'}</strong> —{' '}
                        <a href={jupItems[0].manageUrl || 'https://jup.ag/limit'} target="_blank" rel="noopener noreferrer" style={{ color: '#7dd3fc', textDecoration: 'underline' }}>
                          close on jup.ag
                        </a>{' '}
                        to recover locked deposits.
                      </span>
                    )}
                  </div>
                </div>
                {directSol > 0 && (
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div className="font-header" style={{ fontSize: '13px', color: '#fbbf24' }}>+{directSol.toFixed(4)} SOL</div>
                    <div style={{ fontSize: '10px', color: 'rgba(255,255,255,0.5)' }}>0% fee</div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Excess Rent Refund Callout (2026 Solana Rent Reduction — WithdrawExcessLamports) */}
          {proTab === 'accounts' && accounts.some(a => a.isExcessRent) && (() => {
            const excessItems = accounts.filter(a => a.isExcessRent);
            const totalExcessSol = excessItems.reduce((s, a) => s + (a.solRent || 0), 0);
            const totalExcessUsd = (totalExcessSol * (solPriceUsd || 145)).toFixed(2);
            return (
              <div style={{
                marginBottom: '0.85rem',
                padding: '0.85rem 1rem',
                borderRadius: '4px',
                border: '1px solid rgba(56, 189, 248, 0.5)',
                background: 'rgba(12, 74, 110, 0.3)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
              }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" style={{ flexShrink: 0, marginTop: '2px' }}><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="font-header" style={{ fontSize: '9px', color: '#38bdf8', marginBottom: '4px', letterSpacing: '0.04em' }}>
                    SOLANA RENT REFUND DETECTED (KEEPS TOKENS SAFE)
                  </div>
                  <div style={{ fontSize: '12px', color: '#bae6fd', lineHeight: '1.6' }}>
                    Found <strong style={{ color: '#38bdf8' }}>{excessItems.length} active token {excessItems.length === 1 ? 'account' : 'accounts'}</strong> with{' '}
                    <strong style={{ color: '#38bdf8' }}>+{totalExcessSol.toFixed(4)} SOL (≈ ${totalExcessUsd})</strong> in withdrawable excess rent.
                    Reclaiming withdraws only the surplus SOL — your tokens stay 100% untouched.
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div className="font-header" style={{ fontSize: '13px', color: '#38bdf8' }}>+{totalExcessSol.toFixed(4)} SOL</div>
                  <div style={{ fontSize: '10px', color: 'rgba(255,255,255,0.5)' }}>rent refund</div>
                </div>
              </div>
            );
          })()}

          {/* OpenBook Mega-Rent Callout — shown when high-value DEX accounts are detected */}
          {proTab === 'accounts' && accounts.some(a => a.isSerum) && (() => {
            const serumAccounts = accounts.filter(a => a.isSerum);
            const totalSerumSol = serumAccounts.reduce((s, a) => s + (a.solRent || 0.02334), 0);
            const totalSerumUsd = (totalSerumSol * (solPriceUsd || 145)).toFixed(2);
            const cleanCount = serumAccounts.filter(a => a.isClean).length;
            const autoSettleCount = serumAccounts.filter(a => a.canAutoSettle).length;
            const openOrdersCount = serumAccounts.filter(a => a.hasOpenOrders).length;
            return (
              <div style={{
                marginBottom: '1rem',
                padding: '0.875rem 1rem',
                borderRadius: '4px',
                border: '1px solid rgba(16, 185, 129, 0.5)',
                background: 'rgba(6, 78, 59, 0.35)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
              }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" style={{ flexShrink: 0, marginTop: '2px' }}><path d="M6 3h12l4 6-10 12L2 9z"/></svg>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="font-header" style={{ fontSize: '9px', color: '#34d399', marginBottom: '4px', letterSpacing: '0.04em' }}>
                    OPENBOOK / SERUM MEGA-RENT DETECTED
                  </div>
                  <div style={{ fontSize: '12px', color: '#a7f3d0', lineHeight: '1.6' }}>
                    Found <strong style={{ color: '#34d399' }}>{serumAccounts.length} OpenBook/Serum</strong> order account{serumAccounts.length !== 1 ? 's' : ''} locking{' '}
                    <strong style={{ color: '#34d399' }}>{totalSerumSol.toFixed(4)} SOL (≈ ${totalSerumUsd})</strong>.{' '}
                    {cleanCount > 0 && <span><strong style={{ color: '#10b981' }}>{cleanCount} ready to close instantly.</strong> </span>}
                    {autoSettleCount > 0 && <span><strong style={{ color: '#34d399' }}>{autoSettleCount} ready for 1-click Auto-Settle + Close</strong> (returns settled tokens + SOL rent in 1 tx). </span>}
                    {openOrdersCount > 0 && <span style={{ color: '#fcd34d' }}>{openOrdersCount} have active limit orders (cancel on DEX first).</span>}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div className="font-header" style={{ fontSize: '13px', color: '#34d399' }}>+{totalSerumSol.toFixed(4)} SOL</div>
                  <div style={{ fontSize: '10px', color: 'rgba(255,255,255,0.5)' }}>mega-rent</div>
                </div>
              </div>
            );
          })()}

          {/* ── CARD GRID VIEW (COMPETITOR MATCH) ── */}
          {filteredItems.length === 0 ? (
            <div className="si-incinerator-empty-box">
              <div className="font-header si-empty-title">
                {proTab === 'accounts' ? 'NO EMPTY ACCOUNTS DETECTED' : `NO ${proTab.toUpperCase()} DETECTED`}
              </div>
              <div className="si-empty-desc font-header">
                {searchTerm
                  ? `No items matching "${searchTerm}" found in your wallet.`
                  : proTab === 'accounts'
                  ? 'Your wallet currently does not hold any 0-balance token accounts.'
                  : `Your wallet currently does not hold any burnable ${proTab}.`}
              </div>
              {proTab === 'accounts' && !searchTerm && (
                <button
                  className="si-btn-burning-burn font-header"
                  style={{ marginTop: '1.25rem', width: 'auto', padding: '12px 24px', fontSize: '11px' }}
                  onClick={() => handleTabChange('tokens')}
                >
                  BURN VALUELESS TOKENS FOR SOL
                </button>
              )}
            </div>
          ) : viewMode === 'grid' ? (
            <div className="si-incinerator-grid">
              {filteredItems.map(item => {
                const isSelected = selectedIds.has(item.id);
                const shortMint = formatShortAddress(item.mint || item.id);
                const isCopied = copiedId === (item.mint || item.id);

                return (
                  <div
                    key={item.id}
                    className={`si-token-card-circle ${isSelected ? 'is-marked' : ''}`}
                    onClick={() => handleRowClick(item.id)}
                  >
                    {/* Big Circular Avatar with MARKED FOR BURN Overlay */}
                    <div className="si-circle-avatar-wrap">
                      {item.isWsol ? (
                        <div className="si-circle-avatar-dex font-header" style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          height: '100%',
                          background: '#451a03',
                          border: '2px solid #fbbf24',
                          borderRadius: '50%',
                          color: '#fde68a',
                          fontSize: '9px',
                          fontWeight: 'bold',
                          textAlign: 'center',
                          lineHeight: '1.2'
                        }}>
                          <span style={{ fontSize: '11px' }}>wSOL</span>
                          <span>UNWRAP</span>
                        </div>
                      ) : item.isStake ? (
                        <div className="si-circle-avatar-dex font-header" style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          height: '100%',
                          background: '#2e1065',
                          border: '2px solid #c084fc',
                          borderRadius: '50%',
                          color: '#e9d5ff',
                          fontSize: '9px',
                          fontWeight: 'bold',
                          textAlign: 'center',
                          lineHeight: '1.2'
                        }}>
                          <span style={{ fontSize: '11px' }}>STAKE</span>
                          <span>0% FEE</span>
                        </div>
                      ) : item.isJupiterOrder ? (
                        <div className="si-circle-avatar-dex font-header" style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          height: '100%',
                          background: '#0c4a6e',
                          border: '2px solid #7dd3fc',
                          borderRadius: '50%',
                          color: '#bae6fd',
                          fontSize: '9px',
                          fontWeight: 'bold',
                          textAlign: 'center',
                          lineHeight: '1.2'
                        }}>
                          <span style={{ fontSize: '11px' }}>JUP</span>
                          <span>ORDER</span>
                        </div>
                      ) : item.isExcessRent ? (
                        <div className="si-circle-avatar-dex font-header" style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          height: '100%',
                          background: '#082f49',
                          border: '2px solid #38bdf8',
                          borderRadius: '50%',
                          color: '#7dd3fc',
                          fontSize: '9px',
                          fontWeight: 'bold',
                          textAlign: 'center',
                          lineHeight: '1.2'
                        }}>
                          <span style={{ fontSize: '11px' }}>RENT</span>
                          <span>REFUND</span>
                        </div>
                      ) : item.isSerum ? (
                        <div className="si-circle-avatar-dex font-header" style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          height: '100%',
                          background: item.hasOpenOrders ? '#3b1202' : '#043828',
                          border: item.hasOpenOrders ? '2px solid #f59e0b' : '2px solid #10b981',
                          borderRadius: '50%',
                          color: item.hasOpenOrders ? '#fcd34d' : '#34d399',
                          fontSize: '9px',
                          fontWeight: 'bold',
                          textAlign: 'center',
                          lineHeight: '1.2'
                        }}>
                          <span style={{ fontSize: '11px' }}>{item.hasOpenOrders ? '!' : 'DEX'}</span>
                          <span>{item.hasOpenOrders ? 'OPEN ORD' : item.canAutoSettle ? 'SETTLE+CLS' : 'ORDER'}</span>
                        </div>
                      ) : item.type === 'domain' ? (
                        <div className="si-circle-avatar-dex font-header" style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          height: '100%',
                          background: '#151336',
                          border: '2px solid #818cf8',
                          borderRadius: '50%',
                          color: '#c7d2fe',
                          fontSize: '10px',
                          fontWeight: 'bold',
                          textAlign: 'center'
                        }}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
                          <span>.SOL</span>
                        </div>
                      ) : proTab === 'lp' ? (
                        <div className="si-circle-avatar-dex font-header" style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          height: '100%',
                          background: '#351608',
                          border: '2px solid #ea580c',
                          borderRadius: '50%',
                          color: '#fdba74',
                          fontSize: '10px',
                          fontWeight: 'bold',
                          textAlign: 'center'
                        }}>
                          <span style={{ fontSize: '13px' }}>LP</span>
                          <span>POOL</span>
                        </div>
                      ) : proTab === 'unknown' ? (
                        <div className="si-circle-avatar-dex font-header" style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          height: '100%',
                          background: '#201a15',
                          border: '2px solid #b45309',
                          borderRadius: '50%',
                          color: '#fde68a',
                          fontSize: '9px',
                          fontWeight: 'bold',
                          textAlign: 'center'
                        }}>
                          <span style={{ fontSize: '11px' }}>RAW</span>
                          <span>SPL</span>
                        </div>
                      ) : item.logoURI ? (
                        <img
                          src={item.logoURI}
                          alt={item.name || 'Token'}
                          className="si-circle-avatar-img"
                          onError={(e) => {
                            // Fallback to pixel failed placeholder
                            e.currentTarget.style.display = 'none';
                            const fallback = e.currentTarget.nextElementSibling;
                            if (fallback) fallback.style.display = 'flex';
                          }}
                        />
                      ) : null}

                      {/* Pixel Art "FAILED TO LOAD" Fallback */}
                      <div
                        className="si-circle-avatar-fallback font-header"
                        style={{ display: (item.logoURI || item.isWsol || item.isStake || item.isJupiterOrder || item.isExcessRent || item.isSerum || item.type === 'domain' || proTab === 'lp' || proTab === 'unknown') ? 'none' : 'flex' }}
                      >
                        <div className="si-fallback-line">METADATA</div>
                        <div className="si-fallback-line">FAILED</div>
                        <div className="si-fallback-line">TO LOAD</div>
                      </div>

                      {/* Translucent Purple "MARKED FOR BURN" Overlay */}
                      {isSelected && (
                        <div className="si-marked-overlay font-header">
                          <span className="si-marked-word">MARKED</span>
                          <span className="si-marked-word">FOR</span>
                          <span className="si-marked-word">{proTab === 'accounts' ? 'CLAIM' : 'BURN'}</span>
                        </div>
                      )}
                    </div>

                    {/* Token / NFT Details Below Circle */}
                    <div className="si-card-details">
                      {/* Name in Lavender Pixel Font */}
                      <div className="si-card-name font-header" title={item.name || item.symbol || shortMint}>
                        {item.isSerum
                          ? (item.program || 'SERUM DEX')
                          : item.type === 'domain'
                          ? item.name
                          : (item.name || item.symbol || shortMint)}
                      </div>

                      {/* Mint Pill with DexScreener/Solscan link & Copy */}
                      <div
                        className="si-card-mint-pill font-header"
                        onClick={(e) => handleCopyMint(e, item.mint || item.id)}
                        title={item.isSerum ? 'Market Address' : 'Click to copy mint address'}
                      >
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke={item.isSerum ? '#10b981' : '#34d399'} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="11" cy="11" r="8"></circle>
                          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                        </svg>
                        <span className="si-mint-pill-addr">{shortMint}</span>
                        <span className="si-mint-pill-copy" style={{ color: isCopied ? '#84cc16' : '#10b981', display: 'inline-flex', alignItems: 'center' }}>
                          {isCopied ? (
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                          ) : (
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                          )}
                        </span>
                      </div>

                      {/* Balance / Account Type */}
                      <div className="si-card-balance font-header">
                        {proTab === 'nfts'
                          ? '1 NFT'
                          : proTab === 'cnfts'
                          ? '1 cNFT'
                          : proTab === 'domains'
                          ? 'DOMAIN'
                          : proTab === 'lp'
                          ? `${formatBalance(item.amount, item.decimals, item.uiAmount)} LP SHARES`
                          : proTab === 'unknown'
                          ? `${formatBalance(item.amount, item.decimals, item.uiAmount)} UNPARSED`
                          : item.isWsol
                          ? 'UNWRAPS TO SOL · 0% FEE'
                          : item.isStake
                          ? 'WITHDRAW SOL · 0% FEE'
                          : item.isJupiterOrder
                          ? 'CLOSE ON JUP.AG'
                          : item.isExcessRent
                          ? 'KEEPS TOKENS SAFE'
                          : item.isSerum
                          ? (item.hasOpenOrders ? 'CANCEL ORDERS FIRST' : item.canAutoSettle ? '1-CLICK SETTLE+CLOSE' : 'READY TO CLOSE')
                          : proTab === 'accounts'
                          ? '0 BALANCE'
                          : `${formatBalance(item.amount, item.decimals, item.uiAmount)} ${item.symbol || ''}`}
                      </div>

                      {/* USD Price / SOL Rent */}
                      <div className="si-card-price font-header">
                        {proTab === 'cnfts'
                          ? '0.00 SOL (0 RENT)'
                          : item.priceUsd !== null && item.priceUsd !== undefined
                          ? `$ ${(item.priceUsd * (item.uiAmount || 1)).toFixed(2)}`
                          : proTab === 'accounts'
                          ? `+${(item.solRent || 0.00204).toFixed(5)} SOL`
                          : proTab === 'domains'
                          ? `+${(item.solRent || 0.002).toFixed(5)} SOL`
                          : `<$ 0.01`}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Table View (Alternative) */
            <div className="si-table-wrapper">
              <table className="si-table has-items">
                <thead>
                  <tr>
                    <th className="si-col-check">
                      <input
                        type="checkbox"
                        checked={isAllSelected}
                        onChange={(e) => (e.target.checked ? handleSelectAll() : handleDeselectAll())}
                      />
                    </th>
                    <th>ITEM</th>
                    <th>MINT</th>
                    {proTab === 'tokens' && <th>BALANCE</th>}
                    <th>RECOVERABLE RENT</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map(item => {
                    const isChecked = selectedIds.has(item.id);
                    const shortMint = formatShortAddress(item.mint || item.id);
                    const rentSol = proTab === 'cnfts' ? 0 : (item.solRent !== undefined && item.solRent !== null ? item.solRent : 0.00203928);
                    const netItemSol = rentSol * (1 - feePct / 100);

                    return (
                      <tr
                        key={item.id}
                        style={{
                          cursor: 'pointer',
                          background: isChecked ? 'rgba(148, 228, 72, 0.07)' : undefined,
                          borderLeft: isChecked ? '3px solid var(--text-fun)' : '3px solid transparent'
                        }}
                        onClick={() => handleRowClick(item.id)}
                      >
                        <td className="si-col-check">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleRowClick(item.id)}
                            onClick={(e) => e.stopPropagation()}
                          />
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {item.isSerum ? (
                              <div style={{ width: '22px', height: '22px', borderRadius: '50%', background: item.hasUnsettled ? '#451a03' : '#064e3b', border: `1px solid ${item.hasUnsettled ? '#f59e0b' : '#10b981'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', fontWeight: 'bold', color: item.hasUnsettled ? '#f59e0b' : '#10b981' }}>{item.hasUnsettled ? '!' : 'DEX'}</div>
                            ) : item.type === 'domain' ? (
                              <div style={{ width: '22px', height: '22px', borderRadius: '50%', background: '#1e1b4b', border: '1px solid #818cf8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '9px', fontWeight: 'bold', color: '#818cf8' }}>SOL</div>
                            ) : item.logoURI ? (
                              <img src={item.logoURI} alt="" style={{ width: '22px', height: '22px', borderRadius: '50%' }} />
                            ) : (
                              <div style={{ width: '22px', height: '22px', borderRadius: '50%', background: '#1c2415', border: '1px solid #3b501a' }}></div>
                            )}
                            <span className="font-header" style={{ fontSize: '10px', color: item.isSerum ? '#34d399' : '#c084fc' }}>
                              {item.isSerum ? `${item.program || 'Serum DEX'}` : (item.name || item.symbol || shortMint)}
                            </span>
                          </div>
                        </td>
                        <td>
                          <a
                            href={`https://solscan.io/token/${item.mint}${clusterQuery}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: '#34d399', textDecoration: 'none' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {shortMint}
                          </a>
                        </td>
                        {proTab === 'tokens' && (
                          <td style={{ color: '#e879f9', fontFamily: 'var(--font-header)', fontSize: '10px' }}>
                            {formatBalance(item.amount, item.decimals, item.uiAmount)}
                          </td>
                        )}
                        <td>
                          {proTab === 'cnfts' ? (
                            <div style={{ color: '#84cc16', fontWeight: 600, fontSize: '10px' }}>
                              0.00 SOL (SPAM PURGE)
                            </div>
                          ) : (
                            <>
                              <div style={{ color: 'var(--text-fun)', fontWeight: 600 }}>
                                +{rentSol.toFixed(5)} SOL
                              </div>
                              <div style={{ fontSize: '10px', color: '#86efac' }}>
                                Net: +{netItemSol.toFixed(5)} SOL
                              </div>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Jupiter Trusted Tokens Underlined Link (matching competitor) */}
          <div className="si-jupiter-link-container">
            <a
              href="https://station.jup.ag/docs/token-list/token-list-api"
              target="_blank"
              rel="noreferrer"
              className="si-jupiter-link font-header"
            >
              Jupiter Trusted Tokens
            </a>
          </div>
        </section>

        {/* ── RIGHT COLUMN: STICKY "BURNING" SIDEBAR (COMPETITOR MATCH) ── */}
        <aside className="si-burning-sidebar">
          {/* Header */}
          <div className="si-burning-header">
            <h2 className="si-burning-title font-header">BURNING</h2>
            <button
              className="si-burning-close-btn font-header"
              onClick={handleDeselectAll}
              title="Clear selection"
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>
          <div className="si-burning-subtitle font-header">
            SolScavenger Incinerator
          </div>

          {/* Scrollable list of marked items */}
          <div className="si-burning-items-list">
            {selectedCurrentItems.length === 0 ? (
              <div className="si-burning-empty-msg font-header">
                NO ITEMS MARKED
                <div style={{ fontSize: '9px', marginTop: '6px', color: 'rgba(255, 255, 255, 0.5)', lineHeight: '1.4' }}>
                  Click any card on the left to mark it for incineration.
                </div>
              </div>
            ) : (
              selectedCurrentItems.map(item => {
                const shortMint = formatShortAddress(item.mint || item.id);
                return (
                  <div key={item.id} className="si-burning-item-row">
                    <div className="si-burning-thumb">
                      {item.isSerum ? (
                        <div style={{ width: '100%', height: '100%', borderRadius: '4px', background: item.hasUnsettled ? '#451a03' : '#064e3b', border: `1px solid ${item.hasUnsettled ? '#f59e0b' : '#10b981'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 'bold', color: item.hasUnsettled ? '#f59e0b' : '#10b981' }}>
                          {item.hasUnsettled ? '!' : 'DEX'}
                        </div>
                      ) : item.type === 'domain' ? (
                        <div style={{ width: '100%', height: '100%', borderRadius: '4px', background: '#1e1b4b', border: '1px solid #818cf8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 'bold', color: '#818cf8' }}>
                          SOL
                        </div>
                      ) : item.logoURI ? (
                        <img src={item.logoURI} alt="" className="si-burning-thumb-img" />
                      ) : (
                        <div className="si-burning-thumb-fallback font-header">
                          FAILED<br/>TO LOAD
                        </div>
                      )}
                    </div>
                    <div className="si-burning-item-details">
                      <div className="si-burning-item-name font-header">
                        {item.isSerum
                          ? (item.program || 'SERUM DEX')
                          : item.type === 'domain'
                          ? item.name
                          : (item.name || item.symbol || shortMint)}
                      </div>
                      <div className="si-burning-item-amt font-header">
                        {proTab === 'cnfts'
                          ? '1 cNFT (0 SOL RENT)'
                          : item.isSerum
                          ? `+${(item.solRent || 0.02336).toFixed(5)} SOL`
                          : proTab === 'nfts'
                          ? '1 NFT'
                          : proTab === 'accounts'
                          ? `+${(item.solRent || 0.00204).toFixed(5)} SOL`
                          : `${formatBalance(item.amount, item.decimals, item.uiAmount)} ${item.symbol || ''}`}
                      </div>
                    </div>
                    <button
                      className="si-burning-remove-btn font-header"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleAccount(item.id);
                      }}
                      title="Unmark"
                    >
                      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                      </svg>
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Stats Breakdown with green border matching competitor */}
          <div className="si-burning-stats-box bordered">
            <div className="si-burning-stat-line">
              <span className="font-header si-burning-stat-key">ITEMS SELECTED:</span>
              <span className="font-header si-burning-stat-val">{selectedCurrentItems.length}</span>
            </div>
            {feePct > 0 && selectedCurrentItems.length > 0 && (
              <div className="si-burning-stat-line">
                <span className="font-header si-burning-stat-key">PROTOCOL FEE ({feePct}%):</span>
                <span className="font-header si-burning-stat-val" style={{ color: 'rgba(255,255,255,0.65)' }}>
                  -{totalFeeSol.toFixed(4)} SOL
                </span>
              </div>
            )}
            <div className="si-burning-stat-line">
              <span className="font-header si-burning-stat-key">NET TO WALLET:</span>
              <span className="font-header si-burning-stat-val" style={{ color: '#84cc16' }}>
                {proTab === 'cnfts' ? '0.0000 (0 RENT)' : `${totalNetSol.toFixed(4)} SOL`}
              </span>
            </div>
          </div>

          {proTab === 'cnfts' && (
            <div style={{
              margin: '8px 0',
              padding: '8px 10px',
              background: 'rgba(132, 204, 22, 0.08)',
              border: '1px solid rgba(132, 204, 22, 0.25)',
              borderRadius: '4px',
              fontSize: '9px',
              color: '#bef264',
              lineHeight: '1.4'
            }}>
              <strong>cNFTs carry 0 SOL rent</strong> (stored on Merkle trees). Burning them permanently destroys spam graphics from your wallet gallery.
            </div>
          )}

          {/* Display Currency Preview Toggle (SOL / USD) */}
          <div className="si-burning-currency-section">
            <div className="si-currency-label font-header">
              ESTIMATED NET VALUE:
            </div>
            <div
              className="si-currency-control bordered"
              onClick={() => { sound.playTick(); setDisplayCurrency(prev => (prev === 'SOL' ? 'USD' : 'SOL')); }}
              style={{ cursor: 'pointer' }}
              title="Click to toggle SOL / USD estimate"
            >
              <span className="si-currency-val font-header">
                {proTab === 'cnfts'
                  ? '0.0000'
                  : displayCurrency === 'USD'
                  ? `$${totalNetUsd.toFixed(2)}`
                  : totalNetSol.toFixed(4)}
              </span>
              <div className="si-currency-pill font-header">
                <span className="si-sol-symbol">{displayCurrency === 'USD' ? '$' : '≡'}</span>
                <span>{displayCurrency}</span>
                <span className="si-dropdown-caret">⇄</span>
              </div>
            </div>
          </div>

          {/* Ledger Toggle Switch */}
          <div className="si-burning-ledger-row">
            <span className="font-header si-ledger-title">Using Ledger?</span>
            <div className="si-ledger-toggle-group font-header">
              <span className={`si-ledger-label ${!usingLedger ? 'is-active' : ''}`}>No</span>
              <button
                type="button"
                className={`si-ledger-switch ${usingLedger ? 'is-on' : 'is-off'}`}
                onClick={() => { sound.playTick(); setUsingLedger(prev => !prev); }}
                role="switch"
                aria-checked={usingLedger}
                title="Limit batch size to 5 for Ledger safety"
              >
                <span className="si-switch-circle"></span>
              </button>
              <span className={`si-ledger-label ${usingLedger ? 'is-active' : ''}`}>Yes</span>
            </div>
          </div>

          {/* Big Lime-Green BURN Button */}
          <button
            className="si-btn-burning-action font-header"
            disabled={selectedCurrentItems.length === 0}
            onClick={handleExecute}
          >
            {proTab === 'accounts' ? 'RECLAIM' : proTab === 'cnfts' ? 'PURGE cNFTS (0 RENT)' : proTab === 'lp' ? 'BURN LP TOKENS' : proTab === 'unknown' ? 'PURGE UNKNOWN ACCOUNTS' : 'BURN'}
          </button>
        </aside>
      </div>

      {/* ── 4. MOBILE STICKY FLOATING BAR (MATCHES Screenshot 2026-09-07 215407.png) ── */}
      {selectedCurrentItems.length > 0 && (
        <div className="si-mobile-floating-bar font-header">
          <div className="si-mobile-floating-left">
            <div className="si-mobile-floating-count font-header">
              {selectedCurrentItems.length} {selectedCurrentItems.length === 1 ? 'item' : 'items'} queued
            </div>
            <div className="si-mobile-floating-sol font-header">
              {proTab === 'cnfts' ? (
                <span style={{ fontSize: '10px', color: '#84cc16' }}>0.00 SOL (0 RENT)</span>
              ) : (
                <>
                  <span>{totalNetSol.toFixed(4)}</span>
                  <svg className="si-sol-grad-icon" width="16" height="13" viewBox="0 0 397 311" fill="none">
                    <path d="M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1l62.7-62.7z" fill="url(#sol_grad_1)"/>
                    <path d="M64.6 3.8C67 1.4 70.3 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1L64.6 3.8z" fill="url(#sol_grad_2)"/>
                    <path d="M333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1l-62.7-62.7z" fill="url(#sol_grad_3)"/>
                    <defs>
                      <linearGradient id="sol_grad_1" x1="363.8" y1="319.4" x2="77.3" y2="216.5" gradientUnits="userSpaceOnUse">
                        <stop stopColor="#00FFA3"/><stop offset="1" stopColor="#DC1FFF"/>
                      </linearGradient>
                      <linearGradient id="sol_grad_2" x1="363.8" y1="85.3" x2="77.3" y2="-17.6" gradientUnits="userSpaceOnUse">
                        <stop stopColor="#00FFA3"/><stop offset="1" stopColor="#DC1FFF"/>
                      </linearGradient>
                      <linearGradient id="sol_grad_3" x1="42.2" y1="202.4" x2="328.7" y2="99.5" gradientUnits="userSpaceOnUse">
                        <stop stopColor="#00FFA3"/><stop offset="1" stopColor="#DC1FFF"/>
                      </linearGradient>
                    </defs>
                  </svg>
                </>
              )}
            </div>
          </div>
          <button
            className="si-mobile-view-queue-btn font-header"
            onClick={() => { sound.playTick(); setMobileQueueOpen(true); }}
          >
            VIEW QUEUE
          </button>
        </div>
      )}

      {/* ── 5. MOBILE QUEUE BOTTOM SHEET (MATCHES Screenshot 2026-09-07 215439.png) ── */}
      {mobileQueueOpen && (
        <div className="si-mobile-queue-backdrop" onClick={() => setMobileQueueOpen(false)}>
          <div className="si-mobile-queue-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="si-mobile-sheet-header">
              <h2 className="si-burning-title font-header">BURNING</h2>
              <div className="si-mobile-sheet-actions">
                <button
                  className="si-mobile-action-icon-btn font-header"
                  onClick={() => setMobileQueueOpen(false)}
                  title="Collapse queue"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#84cc16" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </button>
                <button
                  className="si-mobile-action-icon-btn font-header"
                  onClick={() => {
                    handleDeselectAll();
                    setMobileQueueOpen(false);
                  }}
                  title="Clear all"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
              </div>
            </div>
            <div className="si-burning-subtitle font-header">
              SolScavenger Incinerator
            </div>

            {/* Scrollable list of items */}
            <div className="si-burning-items-list" style={{ maxHeight: '230px' }}>
              {selectedCurrentItems.map(item => {
                const shortMint = formatShortAddress(item.mint || item.id);
                return (
                  <div key={item.id} className="si-burning-item-row">
                    <div className="si-burning-thumb">
                      {item.logoURI ? (
                        <img src={item.logoURI} alt="" className="si-burning-thumb-img" />
                      ) : (
                        <div className="si-burning-thumb-fallback font-header">
                          METADATA<br/>FAILED<br/>TO LOAD
                        </div>
                      )}
                    </div>
                    <div className="si-burning-item-details">
                      <div className="si-burning-item-name font-header" style={{ color: '#84cc16' }}>
                        {item.name || item.symbol || shortMint}
                      </div>
                      <div className="si-burning-item-amt font-header" style={{ color: '#84cc16' }}>
                        {proTab === 'cnfts'
                          ? '1 cNFT (0 SOL RENT)'
                          : proTab === 'nfts'
                          ? '1 NFT'
                          : proTab === 'accounts'
                          ? '0 SOL'
                          : `${formatBalance(item.amount, item.decimals, item.uiAmount)} ${item.symbol || ''}`}
                      </div>
                    </div>
                    <button
                      className="si-burning-remove-btn font-header"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleAccount(item.id);
                      }}
                      title="Unmark"
                    >
                      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                      </svg>
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Stats Breakdown Box with full green border */}
            <div className="si-burning-stats-box bordered">
              <div className="si-burning-stat-line">
                <span className="font-header si-burning-stat-key">ITEMS SELECTED:</span>
                <span className="font-header si-burning-stat-val">{selectedCurrentItems.length}</span>
              </div>
              <div className="si-burning-stat-line">
                <span className="font-header si-burning-stat-key">SOL AVAILABLE:</span>
                <span className="font-header si-burning-stat-val" style={{ color: '#ffffff' }}>
                  {proTab === 'cnfts' ? '0.0000 (0 RENT)' : totalNetSol.toFixed(4)}
                </span>
              </div>
            </div>

            {/* Display Currency Preview Toggle */}
            <div className="si-burning-currency-section">
              <div className="si-currency-label font-header">ESTIMATED NET VALUE:</div>
              <div
                className="si-currency-control bordered"
                onClick={() => { sound.playTick(); setDisplayCurrency(prev => (prev === 'SOL' ? 'USD' : 'SOL')); }}
                style={{ cursor: 'pointer' }}
              >
                <span className="si-currency-val font-header">
                  {proTab === 'cnfts'
                    ? '0.0000'
                    : displayCurrency === 'USD'
                    ? `$${totalNetUsd.toFixed(2)}`
                    : totalNetSol.toFixed(4)}
                </span>
                <div className="si-currency-pill font-header">
                  <span className="si-sol-symbol">{displayCurrency === 'USD' ? '$' : '≡'}</span>
                  <span>{displayCurrency}</span>
                  <span className="si-dropdown-caret">⇄</span>
                </div>
              </div>
            </div>

            {/* Ledger Toggle */}
            <div className="si-burning-ledger-row">
              <span className="font-header si-ledger-title">Using Ledger?</span>
              <div className="si-ledger-toggle-group font-header">
                <span className={`si-ledger-label ${!usingLedger ? 'is-active' : ''}`}>No</span>
                <button
                  type="button"
                  className={`si-ledger-switch ${usingLedger ? 'is-on' : 'is-off'}`}
                  onClick={() => { sound.playTick(); setUsingLedger(prev => !prev); }}
                  role="switch"
                  aria-checked={usingLedger}
                >
                  <span className="si-switch-circle"></span>
                </button>
                <span className={`si-ledger-label ${usingLedger ? 'is-active' : ''}`}>Yes</span>
              </div>
            </div>

            {/* Burn Button */}
            <button
              className="si-btn-burning-action font-header"
              disabled={selectedCurrentItems.length === 0}
              onClick={() => {
                setMobileQueueOpen(false);
                handleExecute();
              }}
            >
              {proTab === 'accounts' ? 'RECLAIM' : proTab === 'cnfts' ? 'PURGE cNFTS (0 RENT)' : 'BURN'}
            </button>
          </div>
        </div>
      )}

      {/* Retro Hint Box */}
      <div className="si-hint-box" style={{ marginTop: '1.5rem' }}>
        <p className="font-header" style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.75)', lineHeight: '1.6' }}>
          {t('pro_mode_hint')}
        </p>
      </div>
    </div>
  );
}

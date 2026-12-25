import React from 'react';
import { useWallet } from '../context/WalletContext';

export default function ExecutionModal({
  isOpen,
  actionType = 'claim', // 'claim' | 'burn'
  assetType = 'accounts', // 'accounts' | 'tokens' | 'nfts' | 'domains' | 'cnfts'
  progress,
  statusText,
  subText,
  txLogs,
  isFinished,
  onClose
}) {
  const { activeNetwork } = useWallet();
  if (!isOpen) return null;

  const clusterQuery = activeNetwork === 'devnet' ? '?cluster=devnet' : '';
  const isBurn = actionType === 'burn';

  const modalTitle = isBurn
    ? `INCINERATING ${assetType ? assetType.toUpperCase() : 'ASSETS'}`
    : 'CLAIMING VACANT ACCOUNTS';

  const modalSubtitle = isBurn
    ? `PERMANENT ON-CHAIN DESTRUCTION & SOL RECOVERY • ${activeNetwork.toUpperCase()}`
    : `SOLANA ${activeNetwork.toUpperCase()} • NON-CUSTODIAL RENT RECLAIM`;

  const step3Label = isBurn ? 'INCINERATED' : 'RECLAIMED';

  return (
    <div className="si-modal-overlay active">
      <div className={`si-modal-box execution-modal-box ${isBurn ? 'exec-modal-burn' : ''}`}>
        {/* Header */}
        <div className="si-modal-header exec-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span className="exec-header-dot"></span>
            <div>
              <span
                className="font-header"
                style={{
                  fontSize: '13px',
                  letterSpacing: '0.05em',
                  color: isBurn ? '#FF7043' : 'var(--text-fun)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                {isBurn ? (
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#FF7043" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="var(--text-fun)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="4" width="20" height="16" rx="2"/>
                    <circle cx="12" cy="12" r="3"/>
                    <path d="M12 2v2M12 20v2M2 12h2M20 12h2"/>
                  </svg>
                )}
                {modalTitle}
              </span>
              <div style={{ fontSize: '10px', color: '#a1a1aa', marginTop: '2px' }}>
                {modalSubtitle}
              </div>
            </div>
          </div>
          {isFinished && (
            <button className="si-modal-close" onClick={onClose} title="Close">
              &times;
            </button>
          )}
        </div>

        <div className="si-modal-body" style={{ textAlign: 'center' }}>
          {/* Progress Bar with Percentage */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', fontSize: '9px' }} className="font-header">
            <span style={{ color: 'var(--text-muted)' }}>BATCH PROGRESS</span>
            <span style={{ color: isBurn ? '#FF7043' : 'var(--text-fun)' }}>{progress}%</span>
          </div>
          <div className="si-progress-track">
            <div className="si-progress-bar" style={{ width: `${progress}%` }}></div>
          </div>

          {/* Current Status Callout */}
          <div className="exec-status-banner">
            <div className="font-header exec-status-title" style={{ fontSize: '12px', color: '#FFF' }}>
              {!isFinished && <span className="exec-spinner-inline"></span>}
              {statusText || (isBurn ? 'INCINERATING ASSETS...' : 'CLAIMING SOL DEPOSITS...')}
            </div>
            <p className="exec-status-desc" style={{ fontSize: '12px', color: '#cbd5e1', marginTop: '0.4rem', lineHeight: '1.4' }}>
              {subText}
            </p>
          </div>

          {/* Visual Step Tracker */}
          <div className="exec-steps-container font-header">
            <div className={`exec-step-badge ${isFinished ? 'done' : 'active'}`}>
              <span className="exec-step-num">
                {isFinished ? (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5">
                    <polyline points="20 6 9 17 4 12"/>
                  </svg>
                ) : '1'}
              </span>
              <span>WALLET</span>
            </div>
            <div className="exec-step-arrow">&rarr;</div>
            <div className={`exec-step-badge ${isFinished ? 'done' : progress > 0 ? 'active' : 'pending'}`}>
              <span className="exec-step-num">
                {isFinished ? (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5">
                    <polyline points="20 6 9 17 4 12"/>
                  </svg>
                ) : '2'}
              </span>
              <span>SOLANA</span>
            </div>
            <div className="exec-step-arrow">&rarr;</div>
            <div className={`exec-step-badge ${isFinished ? 'done' : 'pending'}`}>
              <span className="exec-step-num">
                {isFinished ? (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5">
                    <polyline points="20 6 9 17 4 12"/>
                  </svg>
                ) : '3'}
              </span>
              <span>{step3Label}</span>
            </div>
          </div>

          {/* Live Activity Terminal */}
          <div className="si-tx-log exec-terminal-log">
            <div className="exec-log-header font-header">
              <span>ACTIVITY LOG</span>
              <span style={{ color: isFinished ? (isBurn ? '#FF7043' : 'var(--text-fun)') : '#fbbf24' }}>
                {isFinished ? 'COMPLETE' : 'PROCESSING'}
              </span>
            </div>
            {txLogs.length === 0 ? (
              <div className="exec-awaiting-box">
                <span className="exec-pulse-dot" style={{ background: isBurn ? '#FF5722' : undefined }}></span>
                <span style={{ color: '#e2e8f0' }}>Waiting for wallet approval...</span>
                <div style={{ fontSize: '11px', color: '#71717a', marginTop: '4px' }}>
                  Please confirm the transaction prompt in your wallet extension.
                </div>
              </div>
            ) : (
              txLogs.map((log, idx) => (
                <div key={idx} className="exec-log-entry">
                  {log.type === 'success' ? (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <span style={{ color: isBurn ? '#FFB74D' : 'var(--text-fun)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                          <polyline points="20 6 9 17 4 12"/>
                        </svg>
                        {log.message}
                      </span>
                      {log.signature && (
                        <a
                          href={`https://solscan.io/tx/${log.signature}${clusterQuery}`}
                          target="_blank"
                          rel="noreferrer"
                          className="exec-solscan-link font-header"
                        >
                          <span>SOLSCAN</span>
                          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                        </a>
                      )}
                    </div>
                  ) : log.type === 'warning' ? (
                    <div style={{ color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                        <line x1="12" y1="9" x2="12" y2="13"/>
                        <line x1="12" y1="17" x2="12.01" y2="17"/>
                      </svg>
                      {log.message}
                    </div>
                  ) : (
                    <div style={{ color: '#EF4444', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                        <line x1="18" y1="6" x2="6" y2="18"/>
                        <line x1="6" y1="6" x2="18" y2="18"/>
                      </svg>
                      {log.message}
                    </div>
                  )}

                </div>
              ))
            )}
          </div>

          {isFinished && (
            <button
              className={`${isBurn ? 'si-btn-burn' : 'si-btn-primary'} font-header`}
              style={{ marginTop: '1.25rem', width: '100%' }}
              onClick={onClose}
            >
              DONE &bull; VIEW RECLAIMED SOL
            </button>
          )}
        </div>
      </div>
    </div>
  );
}


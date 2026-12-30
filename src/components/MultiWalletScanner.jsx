import React, { useState } from 'react';
import * as solanaWeb3 from '@solana/web3.js';
import { useWallet } from '../context/WalletContext';
import { CONFIG } from '../config';
import { sound } from '../sound';
import { scanSingleWalletPortfolio } from '../utils/hiddenSol';

const MAX_WALLETS = 20;
const DEMO_WALLETS = [
  'An88co3Nzes9BpRf2s1jBopQo51yauJ5eiaPbY6xUXnn',
  'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg',
  '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
];

export default function MultiWalletScanner({ solPriceUsd = 145, onInspectWallet }) {
  const { publicKey, connection } = useWallet();
  const [rawInput, setRawInput] = useState('');
  const [results, setResults] = useState([]);
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedShare, setCopiedShare] = useState(false);

  const parseAddresses = (text) => {
    const tokens = String(text || '')
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const valid = [];
    const seen = new Set();
    const invalid = [];

    for (const tok of tokens) {
      if (seen.has(tok)) continue;
      try {
        const pk = new solanaWeb3.PublicKey(tok);
        const b58 = pk.toBase58();
        if (!seen.has(b58)) {
          seen.add(b58);
          valid.push(b58);
        }
      } catch {
        invalid.push(tok);
      }
    }
    return { valid: valid.slice(0, MAX_WALLETS), invalid, overflow: valid.length > MAX_WALLETS };
  };

  const handleAddConnected = () => {
    sound.playTick();
    if (!publicKey) return;
    const addr = publicKey.toBase58();
    if (rawInput.includes(addr)) return;
    setRawInput((prev) => (prev.trim() ? `${prev.trim()}\n${addr}` : addr));
  };

  const handleLoadDemo = () => {
    sound.playTick();
    setRawInput(DEMO_WALLETS.join('\n'));
    setErrorMsg('');
  };

  const handleScanPortfolio = async (e) => {
    if (e) e.preventDefault();
    sound.playTick();
    setErrorMsg('');

    const { valid, invalid, overflow } = parseAddresses(rawInput);
    if (valid.length === 0) {
      setErrorMsg('Paste at least 1 valid Solana public wallet address (Base58).');
      sound.playError();
      return;
    }
    if (overflow) {
      setErrorMsg(`Scanning the first ${MAX_WALLETS} unique wallets (maximum per batch).`);
    } else if (invalid.length > 0) {
      setErrorMsg(`Skipped ${invalid.length} invalid ${invalid.length === 1 ? 'entry' : 'entries'}.`);
    }

    setIsScanning(true);
    setResults([]);
    setProgress({ done: 0, total: valid.length });

    try {
      const rpcUrl = connection?.rpcEndpoint || CONFIG.RPC_ENDPOINTS?.mainnet || 'https://api.mainnet-beta.solana.com';
      const scanConn = connection || new solanaWeb3.Connection(rpcUrl, 'confirmed');
      const minSplRent = await scanConn.getMinimumBalanceForRentExemption(165).catch(() => 754475);

      const collected = [];
      const BATCH_SIZE = 3;
      for (let i = 0; i < valid.length; i += BATCH_SIZE) {
        const batch = valid.slice(i, i + BATCH_SIZE);
        const batchOut = await Promise.all(
          batch.map((addr) =>
            scanSingleWalletPortfolio(scanConn, addr, minSplRent, solPriceUsd).catch((err) => ({
              address: addr,
              error: err?.message || 'RPC timeout',
              solBalance: 0,
              emptyCount: 0,
              emptySol: 0,
              excessRentCount: 0,
              excessRentSol: 0,
              wsolCount: 0,
              wsolSol: 0,
              dexCount: 0,
              dexSol: 0,
              stakeCount: 0,
              stakeSol: 0,
              jupiterCount: 0,
              jupiterSol: 0,
              approvalCount: 0,
              totalReclaimSol: 0,
              totalReclaimUsd: 0
            }))
          )
        );
        collected.push(...batchOut);
        const sorted = [...collected].sort((a, b) => b.totalReclaimSol - a.totalReclaimSol);
        setResults(sorted);
        setProgress({ done: Math.min(i + batch.length, valid.length), total: valid.length });
      }
      sound.playScanComplete();
    } catch (err) {
      setErrorMsg(err?.message || 'Portfolio scan failed. Please try again.');
      sound.playError();
    } finally {
      setIsScanning(false);
    }
  };

  const totals = results.reduce(
    (acc, r) => ({
      sol: acc.sol + (r.totalReclaimSol || 0),
      usd: acc.usd + (r.totalReclaimUsd || 0),
      empty: acc.empty + (r.emptyCount || 0),
      excess: acc.excess + (r.excessRentCount || 0),
      wsol: acc.wsol + (r.wsolCount || 0),
      dex: acc.dex + (r.dexCount || 0),
      stake: acc.stake + (r.stakeCount || 0),
      jup: acc.jup + (r.jupiterCount || 0),
      approvals: acc.approvals + (r.approvalCount || 0)
    }),
    { sol: 0, usd: 0, empty: 0, excess: 0, wsol: 0, dex: 0, stake: 0, jup: 0, approvals: 0 }
  );

  const shareText = `Scanned ${results.length} Solana ${results.length === 1 ? 'wallet' : 'wallets'} read-only on @solscavenger0 (zero wallet connect) — uncovered +${totals.sol.toFixed(4)} SOL (~$${totals.usd.toFixed(2)}) in hidden rent, excess refunds, stuck wSOL & DEX orders!\n\nAudit all your sniper & main wallets at once: https://solscavenger.com/?nav=tools&tool=multi-wallet`;

  const handleCopyShare = async () => {
    sound.playTick();
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2200);
    } catch {}
  };

  const handleExportCsv = () => {
    sound.playTick();
    const header = 'Address,Reclaimable_SOL,Reclaimable_USD,Empty_Accounts,Excess_Rent_Accounts,Stuck_wSOL_Accounts,OpenBook_DEX_Accounts,Idle_Stake_Accounts,Jupiter_Orders,Active_Approvals';
    const rows = results.map((r) => [
      r.address,
      r.totalReclaimSol.toFixed(6),
      r.totalReclaimUsd.toFixed(2),
      r.emptyCount,
      r.excessRentCount,
      r.wsolCount,
      r.dexCount,
      r.stakeCount,
      r.jupiterCount,
      r.approvalCount
    ].join(','));
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solscavenger-portfolio-audit-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ maxWidth: '920px', margin: '0 auto' }}>
      <div
        style={{
          background: '#13190E',
          border: '1px solid rgba(148, 228, 72, 0.35)',
          borderRadius: '8px',
          padding: '1.25rem',
          marginBottom: '1rem'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px', marginBottom: '0.75rem' }}>
          <div>
            <div className="font-header" style={{ fontSize: '12px', color: '#94E448', letterSpacing: '0.06em', marginBottom: '4px' }}>
              MULTI-WALLET HIDDEN SOL PORTFOLIO SCANNER (UP TO {MAX_WALLETS} WALLETS)
            </div>
            <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.72)', margin: 0, lineHeight: 1.5 }}>
              Paste all your Phantom, Trojan, BonkBot, Axiom, and burner public addresses at once. 100% read-only (zero wallet connect) — uncovers empty accounts, 2026 excess rent refunds, stuck wSOL, OpenBook/Serum auto-settle orders, idle stake, and Jupiter orders.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {publicKey && (
              <button
                type="button"
                className="si-btn-box font-header"
                style={{ fontSize: '9px', padding: '7px 10px' }}
                onClick={handleAddConnected}
              >
                + ADD MY WALLET
              </button>
            )}
            <button
              type="button"
              className="si-btn-box font-header"
              style={{ fontSize: '9px', padding: '7px 10px', borderColor: 'rgba(56,189,248,0.4)', color: '#7dd3fc' }}
              onClick={handleLoadDemo}
            >
              TRY 3-WALLET DEMO
            </button>
          </div>
        </div>

        <form onSubmit={handleScanPortfolio}>
          <textarea
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            rows={5}
            placeholder={'Paste up to 20 public Solana wallet addresses (one per line or comma-separated)...\nExample:\nAn88co3Nzes9BpRf2s1jBopQo51yauJ5eiaPbY6xUXnn\nvines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg'}
            spellCheck="false"
            style={{
              width: '100%',
              background: '#0B1008',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: '6px',
              padding: '12px',
              color: '#FFFFFF',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: '12px',
              lineHeight: 1.5,
              resize: 'vertical',
              outline: 'none',
              marginBottom: '10px'
            }}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ fontSize: '12px', color: errorMsg ? '#fcd34d' : 'rgba(255,255,255,0.55)' }}>
              {errorMsg || 'Read-only public RPC inspection. Never enter private keys or seed phrases.'}
            </div>
            <button
              type="submit"
              disabled={isScanning || !rawInput.trim()}
              className="font-header"
              style={{
                padding: '11px 22px',
                borderRadius: '6px',
                border: 'none',
                background: '#94E448',
                color: '#0a1508',
                fontSize: '11px',
                fontWeight: 700,
                cursor: isScanning ? 'wait' : 'pointer'
              }}
            >
              {isScanning ? `SCANNING ${progress.done}/${progress.total}...` : 'SCAN ALL WALLETS'}
            </button>
          </div>
        </form>
      </div>

      {/* Summary & Leaderboard */}
      {results.length > 0 && (
        <div
          style={{
            background: '#13190E',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: '8px',
            padding: '1.25rem'
          }}
        >
          {/* Grand Total Strip */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px', paddingBottom: '1rem', borderBottom: '1px solid rgba(255,255,255,0.08)', marginBottom: '1rem' }}>
            <div>
              <div className="font-header" style={{ fontSize: '10px', color: '#94E448', letterSpacing: '0.12em', marginBottom: '4px' }}>
                TOTAL HIDDEN SOL ACROSS {results.length} {results.length === 1 ? 'WALLET' : 'WALLETS'}
              </div>
              <div className="font-header" style={{ fontSize: '26px', color: '#FFFFFF' }}>
                +{totals.sol.toFixed(4)} SOL{' '}
                <span style={{ fontSize: '14px', color: '#94E448' }}>(~${totals.usd.toFixed(2)} USD)</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px', fontSize: '11px', color: 'rgba(255,255,255,0.72)' }}>
                <span>Empty: <strong style={{ color: '#fff' }}>{totals.empty}</strong></span>
                <span>· Excess Rent: <strong style={{ color: '#38bdf8' }}>{totals.excess}</strong></span>
                <span>· Stuck wSOL: <strong style={{ color: '#fbbf24' }}>{totals.wsol}</strong></span>
                <span>· OpenBook DEX: <strong style={{ color: '#34d399' }}>{totals.dex}</strong></span>
                <span>· Idle Stake: <strong style={{ color: '#c084fc' }}>{totals.stake}</strong></span>
                {totals.jup > 0 && <span>· Jupiter Orders: <strong style={{ color: '#7dd3fc' }}>{totals.jup}</strong></span>}
                {totals.approvals > 0 && <span>· Active Approvals: <strong style={{ color: '#fca5a5' }}>{totals.approvals}</strong></span>}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <a
                href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-header"
                style={{
                  padding: '9px 14px',
                  borderRadius: '6px',
                  background: '#94E448',
                  color: '#0a1508',
                  fontSize: '10px',
                  fontWeight: 700,
                  textDecoration: 'none'
                }}
              >
                SHARE ON X
              </a>
              <button
                type="button"
                className="si-btn-box font-header"
                style={{ fontSize: '9.5px', padding: '9px 12px' }}
                onClick={handleCopyShare}
              >
                {copiedShare ? 'COPIED' : 'COPY REPORT'}
              </button>
              <button
                type="button"
                className="si-btn-box font-header"
                style={{ fontSize: '9.5px', padding: '9px 12px' }}
                onClick={handleExportCsv}
              >
                EXPORT CSV
              </button>
            </div>
          </div>

          {/* Ranked Per-Wallet Cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {results.map((r, idx) => (
              <div
                key={r.address}
                style={{
                  background: '#0B1008',
                  border: r.totalReclaimSol > 0 ? '1px solid rgba(148, 228, 72, 0.28)' : '1px solid rgba(255,255,255,0.08)',
                  borderRadius: '6px',
                  padding: '12px 14px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px'
                }}
              >
                <div style={{ minWidth: '220px', flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '5px', flexWrap: 'wrap' }}>
                    <span className="font-header" style={{ fontSize: '10px', color: '#94E448' }}>#{idx + 1}</span>
                    <a
                      href={`https://solscan.io/account/${r.address}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12.5px', color: '#FFFFFF', textDecoration: 'underline' }}
                    >
                      {r.address.slice(0, 8)}...{r.address.slice(-6)}
                    </a>
                    <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.45)' }}>
                      ({r.solBalance.toFixed(4)} SOL bal)
                    </span>
                  </div>

                  {r.error ? (
                    <div style={{ fontSize: '11.5px', color: '#fca5a5' }}>Scan error: {r.error}</div>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '11px' }}>
                      {r.emptyCount > 0 && (
                        <span style={{ padding: '2px 7px', borderRadius: '4px', background: 'rgba(148,228,72,0.14)', color: '#94E448' }}>
                          {r.emptyCount} Empty (+{r.emptySol.toFixed(4)} SOL)
                        </span>
                      )}
                      {r.excessRentCount > 0 && (
                        <span style={{ padding: '2px 7px', borderRadius: '4px', background: 'rgba(56,189,248,0.16)', color: '#7dd3fc' }}>
                          {r.excessRentCount} Rent Refund (+{r.excessRentSol.toFixed(4)} SOL)
                        </span>
                      )}
                      {r.wsolCount > 0 && (
                        <span style={{ padding: '2px 7px', borderRadius: '4px', background: 'rgba(251,191,36,0.16)', color: '#fcd34d' }}>
                          {r.wsolCount} Stuck wSOL (+{r.wsolSol.toFixed(4)} SOL)
                        </span>
                      )}
                      {r.dexCount > 0 && (
                        <span style={{ padding: '2px 7px', borderRadius: '4px', background: 'rgba(16,185,129,0.18)', color: '#34d399' }}>
                          {r.dexCount} OpenBook DEX (+{r.dexSol.toFixed(4)} SOL)
                        </span>
                      )}
                      {r.stakeCount > 0 && (
                        <span style={{ padding: '2px 7px', borderRadius: '4px', background: 'rgba(192,132,252,0.18)', color: '#d8b4fe' }}>
                          {r.stakeCount} Idle Stake (+{r.stakeSol.toFixed(4)} SOL)
                        </span>
                      )}
                      {r.jupiterCount > 0 && (
                        <span style={{ padding: '2px 7px', borderRadius: '4px', background: 'rgba(56,189,248,0.12)', color: '#bae6fd' }}>
                          {r.jupiterCount} Jupiter Order{r.jupiterCount > 1 ? 's' : ''}
                        </span>
                      )}
                      {r.approvalCount > 0 && (
                        <span style={{ padding: '2px 7px', borderRadius: '4px', background: 'rgba(248,113,113,0.15)', color: '#fca5a5' }}>
                          {r.approvalCount} Open Approval{r.approvalCount > 1 ? 's' : ''}
                        </span>
                      )}
                      {r.totalReclaimSol === 0 && r.jupiterCount === 0 && (
                        <span style={{ color: 'rgba(255,255,255,0.45)' }}>Clean — 0 hidden SOL detected</span>
                      )}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ textAlign: 'right' }}>
                    <div className="font-header" style={{ fontSize: '14px', color: r.totalReclaimSol > 0 ? '#94E448' : 'rgba(255,255,255,0.4)' }}>
                      +{r.totalReclaimSol.toFixed(4)} SOL
                    </div>
                    <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.5)' }}>
                      ~${r.totalReclaimUsd.toFixed(2)} USD
                    </div>
                  </div>
                  <button
                    type="button"
                    className="font-header"
                    onClick={() => {
                      sound.playTick();
                      if (onInspectWallet) onInspectWallet(r.address);
                    }}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '6px',
                      border: 'none',
                      background: r.totalReclaimSol > 0 ? '#94E448' : 'rgba(255,255,255,0.12)',
                      color: r.totalReclaimSol > 0 ? '#0a1508' : '#FFFFFF',
                      fontSize: '9.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {r.totalReclaimSol > 0 ? 'OPEN & CLAIM' : 'INSPECT'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

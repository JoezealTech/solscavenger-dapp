import React, { useState, useEffect, useRef } from 'react';
import * as solanaWeb3 from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction
} from '@solana/spl-token';
import { useWallet } from '../context/WalletContext';
import { sound } from '../sound';
import { scanDustTokens, getJupiterSwapInstructions } from '../utils/dustSweeper';
import { trackAdEvent } from '../utils/analytics';
import MultiWalletScanner from './MultiWalletScanner';

const TOKEN_PROGRAM_ID = new solanaWeb3.PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new solanaWeb3.PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

// Helper to build SPL / Token-2022 Revoke Instruction (Opcode 5)
function createRevokeInstruction(accountPubkey, ownerPubkey, programId = TOKEN_PROGRAM_ID) {
  return new solanaWeb3.TransactionInstruction({
    programId,
    keys: [
      { pubkey: accountPubkey, isSigner: false, isWritable: true },
      { pubkey: ownerPubkey, isSigner: true, isWritable: false }
    ],
    data: new Uint8Array([5]) // Opcode 5 = Revoke
  });
}

function createCloseAccountIx(accountPubkey, destinationPubkey, ownerPubkey, programId = TOKEN_PROGRAM_ID) {
  const isT22 = programId?.equals?.(TOKEN_2022_PROGRAM_ID) || String(programId).includes('Tokenz');
  return new solanaWeb3.TransactionInstruction({
    programId: isT22 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: new solanaWeb3.PublicKey(accountPubkey), isSigner: false, isWritable: true },
      { pubkey: new solanaWeb3.PublicKey(destinationPubkey), isSigner: false, isWritable: true },
      { pubkey: new solanaWeb3.PublicKey(ownerPubkey), isSigner: true, isWritable: false }
    ],
    data: new Uint8Array([9]) // Opcode 9 = CloseAccount
  });
}

export default function ToolsView({
  onLaunchClaim,
  onLaunchBurner,
  onOpenRewards,
  onReScan,
  onInspectWallet,
  tokens = [],
  onOpenDocs,
  solPriceUsd = 145,
  initialTab = 'all'
}) {
  const { walletConnected, publicKey, connection, getProvider, openModal } = useWallet();
  const [activeTab, setActiveTab] = useState(initialTab || 'all');
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  if (initialTab && initialTab !== prevInitialTab) {
    setPrevInitialTab(initialTab);
    setActiveTab(initialTab);
  }

  // Revoke Approvals State
  const [delegatedAccounts, setDelegatedAccounts] = useState([]);
  const [isScanningApprovals, setIsScanningApprovals] = useState(false);
  const [revokingId, setRevokingId] = useState(null);
  const [revokeSuccessMsg, setRevokeSuccessMsg] = useState('');

  // Mass Send State
  const [recipientAddress, setRecipientAddress] = useState('');
  const [solToSend, setSolToSend] = useState('');
  const [closeAfterSend, setCloseAfterSend] = useState(true);
  const [selectedTokensToSend, setSelectedTokensToSend] = useState(new Set());
  const [isSending, setIsSending] = useState(false);
  const [sendErrorMsg, setSendErrorMsg] = useState('');
  const [sendLogs, setSendLogs] = useState([]);

  // Jupiter Swap State
  const [swapFrom, setSwapFrom] = useState('SOL');
  const [swapTo, setSwapTo] = useState('USDC');
  const [swapAmount, setSwapAmount] = useState('0.1');
  const [isSwapping, setIsSwapping] = useState(false);
  const [swapSuccessMsg, setSwapSuccessMsg] = useState('');

  // Dust Sweeper State
  const [dustThreshold, setDustThreshold] = useState(3.0);
  const [dustItems, setDustItems] = useState([]);
  const [dustScanProgress, setDustScanProgress] = useState({ scanned: 0, total: 0 });
  const [isDustScanning, setIsDustScanning] = useState(false);
  const [isDustSweeping, setIsDustSweeping] = useState(false);
  const [dustScanDone, setDustScanDone] = useState(false);
  const [dustSweepLog, setDustSweepLog] = useState([]);
  const [dustSweepDone, setDustSweepDone] = useState(false);
  const dustAbortRef = useRef(false);

  // Scan for approvals when wallet is connected
  useEffect(() => {
    if (!walletConnected || !publicKey || !connection) {
      return;
    }

    let cancelled = false;
    const scanApprovals = async () => {
      setIsScanningApprovals(true);
      try {
        const programs = [
          { id: TOKEN_PROGRAM_ID, label: 'SPL' },
          { id: TOKEN_2022_PROGRAM_ID, label: 'Token-2022' }
        ];
        const activeDelegations = [];

        for (const prog of programs) {
          try {
            const resp = await connection.getParsedTokenAccountsByOwner(publicKey, {
              programId: prog.id
            });
            for (const item of (resp?.value || [])) {
              const info = item.account.data?.parsed?.info;
              if (info?.delegate && info?.delegatedAmount && Number(info.delegatedAmount.amount) > 0) {
                activeDelegations.push({
                  pubkey: item.pubkey,
                  mint: info.mint,
                  delegate: info.delegate,
                  amount: info.delegatedAmount.uiAmount || info.delegatedAmount.amount,
                  decimals: info.tokenAmount?.decimals || 0,
                  programId: prog.id,
                  programLabel: prog.label
                });
              }
            }
          } catch (progErr) {
            console.warn(`Error scanning delegations for ${prog.label}:`, progErr);
          }
        }
        if (!cancelled) setDelegatedAccounts(activeDelegations);
      } catch (err) {
        console.warn('Error scanning delegations:', err);
      } finally {
        if (!cancelled) setIsScanningApprovals(false);
      }
    };

    scanApprovals();
    return () => { cancelled = true; };
  }, [walletConnected, publicKey, connection]);

  const visibleDelegatedAccounts = walletConnected ? delegatedAccounts : [];

  // Handle Revoke Approval
  const handleRevoke = async (delegation) => {
    if (!walletConnected || !publicKey) {
      openModal();
      return;
    }

    sound.playBurn();
    setRevokingId(delegation.pubkey.toBase58());
    setRevokeSuccessMsg('');

    try {
      const provider = getProvider();
      const tx = new solanaWeb3.Transaction();
      
      // Set Compute Budget
      tx.add(solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({ units: 150000 }));
      tx.add(createRevokeInstruction(delegation.pubkey, publicKey, delegation.programId));

      const { blockhash } = await connection.getLatestBlockhash('confirmed');
      tx.recentBlockhash = blockhash;
      tx.feePayer = publicKey;

      let signature;
      if (typeof provider.signAndSendTransaction === 'function') {
        const res = await provider.signAndSendTransaction(tx);
        signature = res?.signature || res;
      } else {
        const signed = await provider.signTransaction(tx);
        signature = await connection.sendRawTransaction(signed.serialize());
      }

      sound.playFinalSuccess();
      setRevokeSuccessMsg(`Successfully revoked approval for ${delegation.mint.slice(0, 6)}... (Tx: ${String(signature).slice(0, 8)}...)`);
      setDelegatedAccounts(prev => prev.filter(d => !d.pubkey.equals(delegation.pubkey)));
    } catch (err) {
      console.error('Revoke error:', err);
      sound.playError();
      alert(`Revoke failed: ${err.message || 'Cancelled'}`);
    } finally {
      setRevokingId(null);
    }
  };

  // Handle Batch Mass Send (Tokens + Optional SOL + Optional Empty Account Rent Reclaim)
  const toggleTokenToSend = (tokenId) => {
    sound.playTick();
    setSelectedTokensToSend(prev => {
      const next = new Set(prev);
      if (next.has(tokenId)) next.delete(tokenId);
      else next.add(tokenId);
      return next;
    });
  };

  const handleMassSend = async () => {
    if (!walletConnected || !publicKey) {
      openModal();
      return;
    }
    setSendErrorMsg('');
    setSendLogs([]);

    const trimmedDest = (recipientAddress || '').trim();
    if (!trimmedDest) {
      setSendErrorMsg('Please enter a destination Solana wallet address.');
      return;
    }

    let recipientPk;
    try {
      recipientPk = new solanaWeb3.PublicKey(trimmedDest);
    } catch {
      setSendErrorMsg('Invalid base58 Solana destination address.');
      return;
    }

    if (recipientPk.equals(publicKey)) {
      setSendErrorMsg('Destination address must be different from your connected wallet.');
      return;
    }

    const chosenTokens = tokens.filter(t => selectedTokensToSend.has(t.id));
    const parsedSol = solToSend ? Number(solToSend) : 0;
    const solLamports = Number.isFinite(parsedSol) && parsedSol > 0 ? Math.floor(parsedSol * 1e9) : 0;

    if (chosenTokens.length === 0 && solLamports <= 0) {
      setSendErrorMsg('Select at least one token or enter a positive SOL amount to transfer.');
      return;
    }

    const provider = getProvider?.() ||
      (window.phantom?.solana?.isPhantom ? window.phantom.solana : null) ||
      window.solana;
    if (!provider) {
      setSendErrorMsg('No Solana wallet provider detected.');
      return;
    }

    setIsSending(true);
    sound.playClaim();

    // Batch max 3 tokens per transaction to stay safely under 1232-byte Solana MTU
    const TOKEN_BATCH = 3;
    const tokenBatches = [];
    for (let i = 0; i < chosenTokens.length; i += TOKEN_BATCH) {
      tokenBatches.push(chosenTokens.slice(i, i + TOKEN_BATCH));
    }
    if (tokenBatches.length === 0 && solLamports > 0) {
      tokenBatches.push([]);
    }

    let completedBatches = 0;
    for (let b = 0; b < tokenBatches.length; b++) {
      const batch = tokenBatches[b];
      const isLastBatch = b === tokenBatches.length - 1;

      try {
        const tx = new solanaWeb3.Transaction();
        tx.add(solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({ units: 350000 }));

        for (const tok of batch) {
          const isT22 = tok.program === 'Token-2022' || String(tok.programId || '').includes('Tokenz');
          const progPk = isT22 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
          const mintPk = new solanaWeb3.PublicKey(tok.mint);
          const sourceAta = tok.pubkey instanceof solanaWeb3.PublicKey
            ? tok.pubkey
            : new solanaWeb3.PublicKey(tok.id);
          const destAta = getAssociatedTokenAddressSync(mintPk, recipientPk, true, progPk);

          tx.add(
            createAssociatedTokenAccountIdempotentInstruction(
              publicKey,
              destAta,
              recipientPk,
              mintPk,
              progPk
            )
          );
          tx.add(
            createTransferCheckedInstruction(
              sourceAta,
              mintPk,
              destAta,
              publicKey,
              BigInt(String(tok.amount)),
              Number(tok.decimals || 0),
              [],
              progPk
            )
          );
          if (closeAfterSend) {
            tx.add(createCloseAccountIx(sourceAta, publicKey, publicKey, progPk));
          }
        }

        if (isLastBatch && solLamports > 0) {
          tx.add(
            solanaWeb3.SystemProgram.transfer({
              fromPubkey: publicKey,
              toPubkey: recipientPk,
              lamports: solLamports
            })
          );
        }

        const { blockhash } = await connection.getLatestBlockhash('confirmed');
        tx.recentBlockhash = blockhash;
        tx.feePayer = publicKey;

        let sig;
        if (typeof provider.signAndSendTransaction === 'function') {
          const res = await provider.signAndSendTransaction(tx);
          sig = res?.signature || res;
        } else {
          const signed = await provider.signTransaction(tx);
          sig = await connection.sendRawTransaction(signed.serialize(), { maxRetries: 3 });
        }

        const sigStr = typeof sig === 'string' ? sig : String(sig);
        completedBatches++;
        sound.playBatchSuccess();
        setSendLogs(prev => [
          ...prev,
          {
            type: 'success',
            message: `Batch ${b + 1}/${tokenBatches.length} confirmed (${batch.length} token${batch.length === 1 ? '' : 's'}${isLastBatch && solLamports > 0 ? ` + ${(solLamports / 1e9).toFixed(4)} SOL` : ''})`,
            signature: sigStr
          }
        ]);
      } catch (err) {
        sound.playError();
        const msg = err?.message || String(err);
        setSendLogs(prev => [
          ...prev,
          {
            type: 'error',
            message: msg.includes('User rejected') || err?.code === 4001
              ? 'Transfer cancelled in wallet.'
              : `Batch ${b + 1} failed: ${msg.slice(0, 90)}`
          }
        ]);
        break;
      }
    }

    if (completedBatches > 0) {
      sound.playFinalSuccess();
      trackAdEvent('MassSendSuccess', { batches: completedBatches, tokens: chosenTokens.length });
      setSelectedTokensToSend(new Set());
      if (onReScan) setTimeout(() => onReScan(), 2500);
    }
    setIsSending(false);
  };

  // Handle Jupiter Swap
  const handleSwap = async () => {
    if (!walletConnected || !publicKey) {
      openModal();
      return;
    }
    setIsSwapping(true);
    sound.playTick();
    try {
      window.open(`https://jup.ag/swap/${swapFrom}-${swapTo}?inAmount=${swapAmount}`, '_blank');
      setSwapSuccessMsg(`Jupiter Swap window launched for ${swapAmount} ${swapFrom} → ${swapTo}`);
      sound.playBatchSuccess();
    } catch {
      sound.playError();
    } finally {
      setIsSwapping(false);
    }
  };

  // ── Dust Scanner ──────────────────────────────────────────────────────────
  const handleScanDust = async () => {
    if (!walletConnected || !publicKey) { openModal(); return; }
    if (!tokens || tokens.length === 0) {
      alert('No token accounts found in wallet. Please connect a wallet with tokens first.');
      return;
    }
    sound.playScan();
    setIsDustScanning(true);
    setDustScanDone(false);
    setDustItems([]);
    setDustSweepLog([]);
    setDustSweepDone(false);
    setDustScanProgress({ scanned: 0, total: tokens.length });
    dustAbortRef.current = false;

    try {
      const sweepable = await scanDustTokens(
        tokens,
        dustThreshold,
        typeof solPriceUsd !== 'undefined' ? solPriceUsd : 145,
        (scanned, total) => setDustScanProgress({ scanned, total })
      );
      setDustItems(sweepable);
      setDustScanDone(true);
      if (sweepable.length > 0) sound.playScanComplete();
    } catch (err) {
      console.error('Dust scan error:', err);
      sound.playError();
    } finally {
      setIsDustScanning(false);
    }
  };

  // ── Dust Sweeper (Jupiter swap each token → wSOL → unwrap, then close account) ──
  const handleSweepDust = async () => {
    if (!walletConnected || !publicKey) { openModal(); return; }
    if (dustItems.length === 0) return;

    const provider = getProvider?.() ||
      (window.phantom?.solana?.isPhantom ? window.phantom.solana : null) ||
      window.solana;
    if (!provider) { alert('No Solana wallet provider found.'); return; }

    setIsDustSweeping(true);
    setDustSweepLog([]);
    setDustSweepDone(false);
    sound.playBurn();

    let completed = 0;
    let totalOutLamports = 0;

    for (const token of dustItems) {
      if (dustAbortRef.current) break;
      const shortMint = `${token.mint.slice(0, 6)}...${token.mint.slice(-4)}`;

      try {
        setDustSweepLog(prev => [...prev, { type: 'info', message: `Swapping ${shortMint} (≈$${token.valueUsd.toFixed(3)})...` }]);

        // Get fresh instructions from Jupiter (quote may have expired)
        const freshInstructions = await getJupiterSwapInstructions(
          token.jupiterQuote,
          publicKey.toBase58()
        );
        if (!freshInstructions) {
          setDustSweepLog(prev => [...prev, { type: 'warning', message: `No route for ${shortMint} — skipped.` }]);
          continue;
        }

        // Deserialize Jupiter instructions (Swap API v1 schema)
        const deserializeIx = (ixData) => {
          if (!ixData) return null;
          return new solanaWeb3.TransactionInstruction({
            programId: new solanaWeb3.PublicKey(ixData.programId),
            keys: ixData.accounts.map(a => ({
              pubkey: new solanaWeb3.PublicKey(a.pubkey),
              isSigner: a.isSigner,
              isWritable: a.isWritable,
            })),
            data: Buffer.from(ixData.data, 'base64'),
          });
        };

        const swapIx = deserializeIx(freshInstructions.swapInstruction);
        if (!swapIx) {
          setDustSweepLog(prev => [...prev, { type: 'warning', message: `Invalid swap instruction for ${shortMint} — skipped.` }]);
          continue;
        }

        const baseIxs = [];
        const cbIxs = (freshInstructions.computeBudgetInstructions || []).map(deserializeIx).filter(Boolean);
        if (cbIxs.length > 0) {
          baseIxs.push(...cbIxs);
        } else {
          baseIxs.push(solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({ units: 350000 }));
          baseIxs.push(solanaWeb3.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50000 }));
        }
        for (const setupIx of (freshInstructions.setupInstructions || [])) {
          const ix = deserializeIx(setupIx);
          if (ix) baseIxs.push(ix);
        }
        baseIxs.push(swapIx);
        for (const otherIx of (freshInstructions.otherInstructions || [])) {
          const ix = deserializeIx(otherIx);
          if (ix) baseIxs.push(ix);
        }
        if (freshInstructions.cleanupInstruction) {
          const cIx = deserializeIx(freshInstructions.cleanupInstruction);
          if (cIx) baseIxs.push(cIx);
        } else if (Array.isArray(freshInstructions.cleanupInstructions)) {
          for (const cleanIx of freshInstructions.cleanupInstructions) {
            const cIx = deserializeIx(cleanIx);
            if (cIx) baseIxs.push(cIx);
          }
        }

        // Append CloseAccount for emptied dust ATA so user recovers ~0.00204 SOL rent on top
        const closeSourceIx = (token.pubkey || token.id)
          ? createCloseAccountIx(token.pubkey || token.id, publicKey, publicKey, token.programId)
          : null;

        // Resolve Address Lookup Tables for VersionedTransaction (v0) routes
        const altAddresses = freshInstructions.addressLookupTableAddresses || [];
        const lookupTableAccounts = [];
        for (const addr of altAddresses) {
          try {
            const res = await connection.getAddressLookupTable(new solanaWeb3.PublicKey(addr));
            if (res?.value) lookupTableAccounts.push(res.value);
          } catch {
            // ignore failed ALT lookup
          }
        }

        const { blockhash } = await connection.getLatestBlockhash('confirmed');
        const buildVersioned = (ixList) => {
          const msgV0 = new solanaWeb3.TransactionMessage({
            payerKey: publicKey,
            recentBlockhash: blockhash,
            instructions: ixList,
          }).compileToV0Message(lookupTableAccounts);
          return new solanaWeb3.VersionedTransaction(msgV0);
        };

        let vTx = buildVersioned(closeSourceIx ? [...baseIxs, closeSourceIx] : baseIxs);
        if (closeSourceIx) {
          try {
            const sim = await connection.simulateTransaction(vTx, { sigVerify: false });
            if (sim?.value?.err) {
              // e.g. Token-2022 transfer fee left 1 unit remainder — keep swap without CloseAccount
              vTx = buildVersioned(baseIxs);
            }
          } catch {
            // keep built transaction
          }
        }

        let sig;
        if (typeof provider.signAndSendTransaction === 'function') {
          const res = await provider.signAndSendTransaction(vTx);
          sig = res?.signature || res;
        } else {
          const signed = await provider.signTransaction(vTx);
          sig = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: true, maxRetries: 3 });
        }

        const sigStr = typeof sig === 'string' ? sig : String(sig);
        totalOutLamports += token.outLamports || 0;
        completed++;
        sound.playBatchSuccess();
        setDustSweepLog(prev => [...prev, {
          type: 'success',
          message: `Swapped ${shortMint} → +${token.outSol.toFixed(5)} SOL`,
          signature: sigStr
        }]);
      } catch (err) {
        const msg = err?.message || String(err);
        if (msg.includes('User rejected') || msg.includes('cancelled') || err?.code === 4001) {
          setDustSweepLog(prev => [...prev, { type: 'warning', message: `Cancelled by user — stopping sweep.` }]);
          break;
        }
        setDustSweepLog(prev => [...prev, { type: 'error', message: `Failed ${shortMint}: ${msg.slice(0, 80)}` }]);
      }
    }

    if (completed > 0) {
      sound.playFinalSuccess();
      trackAdEvent('DustSweepSuccess', { count: completed, solOut: Number((totalOutLamports / 1e9).toFixed(5)) });
      setDustSweepLog(prev => [...prev, {
        type: 'success',
        message: `Done! Swept ${completed} token${completed > 1 ? 's' : ''} → +${(totalOutLamports / 1e9).toFixed(5)} SOL recovered.`
      }]);
    }
    setDustSweepDone(true);
    setIsDustSweeping(false);
    // Refresh the global token list after sweep
    if (completed > 0 && onReScan) setTimeout(() => { onReScan(); }, 2000);
  };

  return (
    <div className="si-container si-tools-view">
      {/* Sub-navigation tabs */}
      <div className="si-tools-nav">
        <button
          className={`si-btn-nav font-header ${activeTab === 'all' ? 'active' : ''}`}
          onClick={() => { sound.playTick(); setActiveTab('all'); }}
        >
          ALL TOOLS
        </button>
        <button
          className={`si-btn-nav font-header ${activeTab === 'multi-wallet' ? 'active' : ''}`}
          onClick={() => { sound.playTick(); setActiveTab('multi-wallet'); }}
          style={{ position: 'relative' }}
        >
          MULTI-WALLET
          <span style={{
            position: 'absolute', top: '-6px', right: '-6px',
            background: '#38bdf8', color: '#04121d',
            fontSize: '7px', padding: '1px 4px', borderRadius: '3px',
            fontFamily: 'var(--font-header)', lineHeight: '1.4', fontWeight: 800
          }}>20X</span>
        </button>
        <button
          className={`si-btn-nav font-header ${activeTab === 'cleanser' ? 'active' : ''}`}
          onClick={() => { sound.playTick(); setActiveTab('cleanser'); }}
        >
          CLEANSER
        </button>
        <button
          className={`si-btn-nav font-header ${activeTab === 'revoke' ? 'active' : ''}`}
          onClick={() => { sound.playTick(); setActiveTab('revoke'); }}
        >
          REVOKE
        </button>
        <button
          className={`si-btn-nav font-header ${activeTab === 'tax' ? 'active' : ''}`}
          onClick={() => { sound.playTick(); setActiveTab('tax'); }}
        >
          TAX HARVEST
        </button>
        <button
          className={`si-btn-nav font-header ${activeTab === 'mass-send' ? 'active' : ''}`}
          onClick={() => { sound.playTick(); setActiveTab('mass-send'); }}
        >
          MASS SEND
        </button>
        <button
          className={`si-btn-nav font-header ${activeTab === 'swap' ? 'active' : ''}`}
          onClick={() => { sound.playTick(); setActiveTab('swap'); }}
        >
          SWAP
        </button>
        <button
          className={`si-btn-nav font-header ${activeTab === 'bots' ? 'active' : ''}`}
          onClick={() => { sound.playTick(); setActiveTab('bots'); }}
        >
          BOT SWEEPER
        </button>
        <button
          className={`si-btn-nav font-header ${activeTab === 'dust' ? 'active' : ''}`}
          onClick={() => { sound.playTick(); setActiveTab('dust'); }}
          style={{ position: 'relative' }}
        >
          DUST SWEEPER
          <span style={{
            position: 'absolute', top: '-6px', right: '-6px',
            background: '#FF6B00', color: '#fff',
            fontSize: '7px', padding: '1px 4px', borderRadius: '3px',
            fontFamily: 'var(--font-header)', lineHeight: '1.4'
          }}>NEW</span>
        </button>
      </div>

      {/* 1. ALL TOOLS CATEGORIZED HUBS (Matching Sol-Incinerator natural pixel art structure) */}
      {activeTab === 'all' && (
        <div className="si-tools-categories-grid">

          {/* 1. Category: BURN */}
          <div className="si-category-panel">
            <div className="si-category-title">
              <span>BURN</span>
              <span className="si-tool-badge-pill">RENT &amp; CLEANSE</span>
            </div>
            <div className="si-category-items">
              {/* Incinerator */}
              <div
                className="si-tool-item-row"
                onClick={() => { sound.playTick(); onLaunchClaim(); }}
              >
                <img
                  src="/tools/Incinerator.png"
                  alt="Incinerator"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">incinerator</span>
                    <span className="si-tool-badge-pill">UP TO +0.0234 SOL</span>
                  </div>
                  <p className="si-tool-desc">
                    Claim locked SOL rent from empty token accounts and burn unwanted tokens or NFTs directly to your wallet.
                  </p>
                  <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                    <button
                      className="si-tool-action-btn"
                      onClick={(e) => { e.stopPropagation(); sound.playTick(); onLaunchClaim(); }}
                    >
                      RECLAIM RENT
                    </button>
                    <button
                      className="si-tool-action-btn"
                      style={{ background: 'transparent', borderColor: 'rgba(255,255,255,0.2)', color: 'rgba(255,255,255,0.8)' }}
                      onClick={(e) => { e.stopPropagation(); sound.playTick(); onLaunchBurner(); }}
                    >
                      PRO MODE
                    </button>
                  </div>
                </div>
              </div>

              {/* Multi-Wallet Portfolio Scanner */}
              <div
                className="si-tool-item-row"
                onClick={() => { sound.playTick(); setActiveTab('multi-wallet'); }}
              >
                <img
                  src="/tools/Profile.png"
                  alt="Multi-Wallet Scanner"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">multi-wallet hunter</span>
                    <span className="si-tool-badge-pill" style={{ background: 'rgba(56,189,248,0.18)', color: '#7dd3fc' }}>UP TO 20 WALLETS</span>
                  </div>
                  <p className="si-tool-desc">
                    Paste up to 20 Phantom, Trojan, BonkBot &amp; burner addresses at once (zero connect) to rank hidden rent, excess refunds, stuck wSOL, OpenBook DEX &amp; idle stake.
                  </p>
                  <button
                    className="si-tool-action-btn"
                    onClick={(e) => { e.stopPropagation(); sound.playTick(); setActiveTab('multi-wallet'); }}
                  >
                    SCAN PORTFOLIO
                  </button>
                </div>
              </div>

              {/* Burning */}
              <div
                className="si-tool-item-row"
                onClick={() => { sound.playTick(); onLaunchBurner(); }}
              >
                <img
                  src="/tools/Burning.png"
                  alt="Burning"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">burning</span>
                    <span className="si-tool-badge-pill">CLEANSER</span>
                  </div>
                  <p className="si-tool-desc">
                    Permanently incinerate junk tokens, rugpulls, spam NFTs, cNFTs, and close non-empty accounts to purge wallet clutter.
                  </p>
                  <button
                    className="si-tool-action-btn"
                    onClick={(e) => { e.stopPropagation(); sound.playTick(); onLaunchBurner(); }}
                  >
                    LAUNCH BURNER
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Category: SWAP */}
          <div className="si-category-panel">
            <div className="si-category-title">
              <span>SWAP</span>
              <span className="si-tool-badge-pill">JUPITER PROTOCOL</span>
            </div>
            <div className="si-category-items">
              {/* Swap */}
              <div
                className="si-tool-item-row"
                onClick={() => { sound.playTick(); setActiveTab('swap'); }}
              >
                <img
                  src="/tools/Swap.png"
                  alt="Swap"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">swap</span>
                    <span className="si-tool-badge-pill">DEX AGGREGATOR</span>
                  </div>
                  <p className="si-tool-desc">
                    Swap any Solana token seamlessly with the lowest slippage and deepest liquidity routing powered by Jupiter.
                  </p>
                  <button
                    className="si-tool-action-btn"
                    onClick={(e) => { e.stopPropagation(); sound.playTick(); setActiveTab('swap'); }}
                  >
                    OPEN SWAP
                  </button>
                </div>
              </div>

              {/* Autocompounder / Dust Sweeper */}
              <div
                className="si-tool-item-row"
                onClick={() => { sound.playTick(); setActiveTab('dust'); }}
              >
                <img
                  src="/tools/Autocompounder.png"
                  alt="Autocompounder"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">autocompounder</span>
                    <span className="si-tool-badge-pill" style={{ borderColor: 'rgba(255,107,0,0.5)', color: '#FF8C00', background: 'rgba(255,107,0,0.15)' }}>
                      DUST-TO-SOL [NEW]
                    </span>
                  </div>
                  <p className="si-tool-desc">
                    Batch convert low-value token dust (&lt; $3) into SOL via Jupiter in one click, then close accounts to reclaim rent.
                  </p>
                  <button
                    className="si-tool-action-btn"
                    style={{ borderColor: 'rgba(255,107,0,0.5)', color: '#FF8C00' }}
                    onClick={(e) => { e.stopPropagation(); sound.playTick(); setActiveTab('dust'); }}
                  >
                    SWEEP DUST
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Category: REWARDS & TAX */}
          <div className="si-category-panel">
            <div className="si-category-title">
              <span>REWARDS</span>
              <span className="si-tool-badge-pill">EARN &amp; FILE</span>
            </div>
            <div className="si-category-items">
              {/* Rewards */}
              <div
                className="si-tool-item-row"
                onClick={() => {
                  sound.playTick();
                  if (onOpenRewards) onOpenRewards();
                }}
              >
                <img
                  src="/tools/Rewards.png"
                  alt="Rewards"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">rewards</span>
                    <span className="si-tool-badge-pill">REFERRAL HUB</span>
                  </div>
                  <p className="si-tool-desc">
                    Generate your custom referral link, share on X, and track real-time commission earnings deposited straight to your wallet.
                  </p>
                  <button
                    className="si-tool-action-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      sound.playTick();
                      if (onOpenRewards) onOpenRewards();
                    }}
                  >
                    REFERRAL HUB
                  </button>
                </div>
              </div>

              {/* Tax Loss */}
              <div
                className="si-tool-item-row"
                onClick={() => { sound.playTick(); setActiveTab('tax'); }}
              >
                <img
                  src="/tools/TaxLoss.png"
                  alt="Tax Loss"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">tax loss</span>
                    <span className="si-tool-badge-pill">TAX SHIELD</span>
                  </div>
                  <p className="si-tool-desc">
                    Dispose of dead, illiquid meme coins on-chain to generate verifiable capital loss records for annual tax deductions.
                  </p>
                  <button
                    className="si-tool-action-btn"
                    onClick={(e) => { e.stopPropagation(); sound.playTick(); setActiveTab('tax'); }}
                  >
                    HARVEST LOSSES
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 4. Category: TRANSFER */}
          <div className="si-category-panel">
            <div className="si-category-title">
              <span>TRANSFER</span>
              <span className="si-tool-badge-pill">BATCH OPERATIONS</span>
            </div>
            <div className="si-category-items">
              {/* Sender */}
              <div
                className="si-tool-item-row"
                onClick={() => { sound.playTick(); setActiveTab('mass-send'); }}
              >
                <img
                  src="/tools/Sender.png"
                  alt="Sender"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">sender</span>
                    <span className="si-tool-badge-pill">MASS SEND</span>
                  </div>
                  <p className="si-tool-desc">
                    Send multiple tokens, NFTs, or SOL payments across multiple wallets or sweep entire portfolio in a single transaction.
                  </p>
                  <button
                    className="si-tool-action-btn"
                    onClick={(e) => { e.stopPropagation(); sound.playTick(); setActiveTab('mass-send'); }}
                  >
                    OPEN MASS SEND
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 5. Category: SECURITY */}
          <div className="si-category-panel">
            <div className="si-category-title">
              <span>SECURITY</span>
              <span className="si-tool-badge-pill">WALLET PROTECTION</span>
            </div>
            <div className="si-category-items">
              {/* Revoke */}
              <div
                className="si-tool-item-row"
                onClick={() => { sound.playTick(); setActiveTab('revoke'); }}
              >
                <img
                  src="/tools/Revoke.png"
                  alt="Revoke"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">revoke</span>
                    <span className="si-tool-badge-pill">APPROVAL GUARD</span>
                  </div>
                  <p className="si-tool-desc">
                    Scan your wallet for unauthorized token delegations and revoke active smart contract allowances to protect against drainers.
                  </p>
                  <button
                    className="si-tool-action-btn"
                    onClick={(e) => { e.stopPropagation(); sound.playTick(); setActiveTab('revoke'); }}
                  >
                    CHECK APPROVALS
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 6. Category: PROFILE & GUIDES */}
          <div className="si-category-panel">
            <div className="si-category-title">
              <span>PROFILE</span>
              <span className="si-tool-badge-pill">INSIGHTS &amp; DOCS</span>
            </div>
            <div className="si-category-items">
              {/* Profile / Bot Sweeper */}
              <div
                className="si-tool-item-row"
                onClick={() => { sound.playTick(); setActiveTab('bots'); }}
              >
                <img
                  src="/tools/Profile.png"
                  alt="Profile"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">profile</span>
                    <span className="si-tool-badge-pill">BOT RECOVERY</span>
                  </div>
                  <p className="si-tool-desc">
                    Inspect wallet metrics and follow step-by-step guides for Bonkbot, Trojan, Photon, Maestro, and BullX bot cleanup.
                  </p>
                  <button
                    className="si-tool-action-btn"
                    onClick={(e) => { e.stopPropagation(); sound.playTick(); setActiveTab('bots'); }}
                  >
                    VIEW BOT GUIDES
                  </button>
                </div>
              </div>

              {/* Blog / Docs */}
              <div
                className="si-tool-item-row"
                onClick={() => {
                  sound.playTick();
                  if (onOpenDocs) onOpenDocs('overview');
                }}
              >
                <img
                  src="/tools/Blog.png"
                  alt="Blog"
                  className="si-tool-pixel-icon"
                />
                <div className="si-tool-info">
                  <div className="si-tool-name-row">
                    <span className="si-tool-name">blog</span>
                    <span className="si-tool-badge-pill">DOCUMENTATION</span>
                  </div>
                  <p className="si-tool-desc">
                    Official technical documentation, rent exemption formulas, and guides to understanding Solana account rent mechanics.
                  </p>
                  <button
                    className="si-tool-action-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      sound.playTick();
                      if (onOpenDocs) onOpenDocs('overview');
                    }}
                  >
                    READ GUIDES
                  </button>
                </div>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* 2. CLEANSER (MASS TOKEN & NFT BURNER) */}
      {activeTab === 'cleanser' && (
        <div className="si-card-panel" style={{ padding: '2.5rem 1.75rem', textAlign: 'center', maxWidth: '720px', margin: '0 auto' }}>
          <div className="si-subtool-header-row" style={{ justifyContent: 'center' }}>
            <img src="/tools/Burning.png" alt="Burning" className="si-subtool-pixel-icon" />
            <div style={{ textAlign: 'left' }}>
              <div className="si-tool-badge font-header" style={{ display: 'inline-block', marginBottom: '0.4rem', fontSize: '9px', padding: '3px 8px' }}>
                CLEANSER
              </div>
              <h2 className="font-header text-white" style={{ fontSize: '1.2rem', margin: 0, letterSpacing: '0.03em' }}>
                MASS TOKEN &amp; NFT BURNER
              </h2>
            </div>
          </div>
          <p style={{ color: 'var(--text-muted)', fontSize: '13px', lineHeight: '1.7', maxWidth: '540px', margin: '0 auto 1.75rem' }}>
            Incinerate worthless tokens, rugpulls, spam NFTs, cNFTs, and expired domains to purge wallet clutter forever. Every burned account refunds its locked rent deposit directly back to you.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '1rem', textAlign: 'left', marginBottom: '2rem' }}>
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', padding: '1rem', borderRadius: '4px' }}>
              <div className="font-header text-fun" style={{ fontSize: '9px', marginBottom: '0.5rem', lineHeight: '1.4' }}>JUNK TOKENS</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                Burn zero-liquidity rugs &amp; meme coins and reclaim ~0.00204 SOL rent per mint.
              </div>
            </div>
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', padding: '1rem', borderRadius: '4px' }}>
              <div className="font-header text-fun" style={{ fontSize: '9px', marginBottom: '0.5rem', lineHeight: '1.4' }}>SPAM NFTs &amp; cNFTs</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                Purge unsolicited airdrops, phishing scam NFTs, and compressed cNFT clutter.
              </div>
            </div>
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', padding: '1rem', borderRadius: '4px' }}>
              <div className="font-header text-fun" style={{ fontSize: '9px', marginBottom: '0.5rem', lineHeight: '1.4' }}>EXPIRED DOMAINS</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                Close old Bonfida / SNS domain accounts and unlock 0.002–0.008 SOL each.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap', rowGap: '8px' }}>
            <button
              className="si-btn-primary font-header"
              onClick={onLaunchBurner}
              style={{
                padding: '14px 32px',
                fontSize: '10px',
                background: '#FF3E00',
                color: '#FFF',
                border: 'none',
                borderRadius: '4px',
                cursor: 'pointer',
                boxShadow: '0 0 18px rgba(255, 62, 0, 0.45)',
                whiteSpace: 'nowrap',
                letterSpacing: '0.06em'
              }}
            >
              LAUNCH BURNER
            </button>
            <button
              className="si-btn-nav font-header"
              onClick={() => { sound.playTick(); setActiveTab('all'); }}
              style={{ padding: '14px 20px', fontSize: '9px', whiteSpace: 'nowrap' }}
            >
              ALL TOOLS
            </button>
          </div>
        </div>
      )}

      {/* 3. REVOKE APPROVALS SUB-TOOL */}
      {activeTab === 'revoke' && (
        <div className="si-card-panel" style={{ padding: '2rem', textAlign: 'left' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
            <div className="si-subtool-header-row" style={{ margin: 0 }}>
              <img src="/tools/Revoke.png" alt="Revoke" className="si-subtool-pixel-icon" />
              <div>
                <h2 className="font-header text-fun" style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
                  REVOKE TOKEN APPROVALS
                </h2>
                <p style={{ color: 'var(--text-muted)', fontSize: '13px', margin: 0 }}>
                  Inspect and revoke authorized delegates on your SPL token accounts to prevent malicious smart contract draining.
                </p>
              </div>
            </div>
            {!walletConnected && (
              <button className="si-btn-nav font-header" onClick={openModal}>
                CONNECT WALLET
              </button>
            )}
          </div>

          {revokeSuccessMsg && (
            <div className="si-docs-alert info" style={{ marginBottom: '1.5rem' }}>
              <p>{revokeSuccessMsg}</p>
            </div>
          )}

          {isScanningApprovals ? (
            <div style={{ textAlign: 'center', padding: '3rem 0', color: 'var(--text-muted)' }}>
              <div className="si-terminal-spinner" style={{ margin: '0 auto 1rem' }}></div>
              Scanning token accounts for active delegations...
            </div>
          ) : !walletConnected ? (
            <div style={{ textAlign: 'center', padding: '3rem 0', color: 'var(--text-muted)' }}>
              Please connect your Solana wallet to scan for active delegations.
            </div>
          ) : visibleDelegatedAccounts.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3.5rem 1rem', background: 'var(--bg-input)', borderRadius: '4px', border: '1px solid var(--border-white)' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.75rem', color: 'var(--text-fun)' }}>
                <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                  <path d="m9 12 2 2 4-4"/>
                </svg>
              </div>
              <h3 className="font-header text-fun" style={{ fontSize: '12px', marginBottom: '0.5rem' }}>
                YOUR WALLET IS SECURE!
              </h3>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px', maxWidth: '480px', margin: '0 auto' }}>
                No active token approvals or delegated spenders were found on your token accounts. No dApp has permission to transfer tokens from your wallet without a signature.
              </p>
            </div>
          ) : (
            <div className="si-delegation-list">
              <div style={{ marginBottom: '1rem', color: '#FFF', fontSize: '13px' }}>
                Found <strong>{visibleDelegatedAccounts.length}</strong> active approval{visibleDelegatedAccounts.length > 1 ? 's' : ''}:
              </div>
              {visibleDelegatedAccounts.map((del, idx) => (
                <div key={idx} className="si-delegation-row">
                  <div>
                    <div style={{ fontWeight: '600', color: '#FFF' }}>Token Mint: {del.mint.slice(0, 6)}...{del.mint.slice(-6)}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Spender Delegate: {del.delegate.slice(0, 8)}...{del.delegate.slice(-8)}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-fun)' }}>Approved Allowance: {del.amount}</div>
                  </div>
                  <button
                    className="si-btn-nav font-header"
                    style={{ borderColor: '#FF5C5C', color: '#FF5C5C' }}
                    onClick={() => handleRevoke(del)}
                    disabled={revokingId === del.pubkey.toBase58()}
                  >
                    {revokingId === del.pubkey.toBase58() ? 'REVOKING...' : 'REVOKE'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. TAX LOSS HARVESTER SUB-TOOL */}
      {activeTab === 'tax' && (
        <div className="si-card-panel" style={{ padding: '2rem', textAlign: 'left' }}>
          <div className="si-subtool-header-row">
            <img src="/tools/TaxLoss.png" alt="Tax Loss" className="si-subtool-pixel-icon" />
            <div>
              <h2 className="font-header text-fun" style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
                TAX LOSS HARVESTER
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px', margin: 0 }}>
                Dispose of completely dead, illiquid meme coins and rugpulls to establish an immutable on-chain record of total capital loss for tax deduction purposes.
              </p>
            </div>
          </div>

          <div className="si-docs-alert info" style={{ marginBottom: '1.5rem' }}>
            <div className="si-docs-alert-title font-header">TAX HARVESTING MECHANISM</div>
            <p>
              When a coin loses 100% of its value and liquidity is pulled, you cannot sell it on a DEX. Burning or formally disposing of the asset for 1 lamport establishes a verifiable on-chain closing transaction, allowing your accountant or tax software to deduct the original cost basis against other capital gains.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '1rem', marginTop: '1.5rem' }}>
            <button className="si-btn-nav font-header active" onClick={onLaunchBurner}>
              SELECT TOKENS IN PRO MODE
            </button>
            <button
              className="si-btn-nav font-header"
              onClick={() => onOpenDocs('tax-loss-harvester')}
            >
              READ TAX GUIDE
            </button>
          </div>
        </div>
      )}

      {/* 4. MASS SEND SUB-TOOL */}
      {activeTab === 'mass-send' && (
        <div className="si-card-panel" style={{ padding: '2rem', textAlign: 'left' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
            <div className="si-subtool-header-row" style={{ margin: 0 }}>
              <img src="/tools/Sender.png" alt="Sender" className="si-subtool-pixel-icon" />
              <div>
                <h2 className="font-header text-fun" style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
                  MASS SEND &amp; WALLET CONSOLIDATOR
                </h2>
                <p style={{ color: 'var(--text-muted)', fontSize: '13px', margin: 0 }}>
                  Batch-transfer tokens and SOL to a destination wallet — and optionally close the emptied token accounts in the same transaction to reclaim ~0.00204 SOL each.
                </p>
              </div>
            </div>
            {!walletConnected && (
              <button className="si-btn-nav font-header" onClick={openModal}>
                CONNECT WALLET
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '660px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '10px', color: 'var(--text-muted)', marginBottom: '4px' }} className="font-header">
                  DESTINATION SOLANA ADDRESS
                </label>
                <input
                  type="text"
                  placeholder="Enter base58 recipient public key..."
                  value={recipientAddress}
                  onChange={(e) => { setSendErrorMsg(''); setRecipientAddress(e.target.value); }}
                  className="si-docs-search-input"
                  style={{ width: '100%', fontSize: '12px', padding: '10px 12px', fontFamily: 'var(--font-mono)' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '10px', color: 'var(--text-muted)', marginBottom: '4px' }} className="font-header">
                  OPTIONAL SOL AMOUNT
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  placeholder="0.00 SOL"
                  value={solToSend}
                  onChange={(e) => { setSendErrorMsg(''); setSolToSend(e.target.value); }}
                  className="si-docs-search-input"
                  style={{ width: '100%', fontSize: '12px', padding: '10px 12px' }}
                />
              </div>
            </div>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '12px', color: '#86efac' }}>
              <input
                type="checkbox"
                checked={closeAfterSend}
                onChange={(e) => setCloseAfterSend(e.target.checked)}
                style={{ accentColor: '#94E448' }}
              />
              <span>Close emptied token accounts after transfer (+0.00204 SOL rent returned per token)</span>
            </label>

            {walletConnected && (
              <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', borderRadius: '6px', padding: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '8px' }}>
                  <span className="font-header" style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
                    WALLET TOKENS ({selectedTokensToSend.size} / {tokens.length} SELECTED)
                  </span>
                  {tokens.length > 0 && (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="si-btn-nav font-header"
                        style={{ fontSize: '8px', padding: '4px 10px' }}
                        onClick={() => { sound.playTick(); setSelectedTokensToSend(new Set(tokens.map(t => t.id))); }}
                      >
                        SELECT ALL
                      </button>
                      <button
                        type="button"
                        className="si-btn-nav font-header"
                        style={{ fontSize: '8px', padding: '4px 10px' }}
                        onClick={() => { sound.playTick(); setSelectedTokensToSend(new Set()); }}
                      >
                        CLEAR
                      </button>
                    </div>
                  )}
                </div>

                {tokens.length === 0 ? (
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '0.75rem 0' }}>
                    No positive-balance fungible tokens detected in this wallet. You can still send SOL above.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '220px', overflowY: 'auto' }}>
                    {tokens.map(tok => {
                      const checked = selectedTokensToSend.has(tok.id);
                      return (
                        <div
                          key={tok.id}
                          onClick={() => toggleTokenToSend(tok.id)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '7px 10px',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            background: checked ? 'rgba(148, 228, 72, 0.1)' : 'rgba(255,255,255,0.02)',
                            border: checked ? '1px solid rgba(148, 228, 72, 0.4)' : '1px solid rgba(255,255,255,0.06)'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleTokenToSend(tok.id)}
                              onClick={(e) => e.stopPropagation()}
                              style={{ accentColor: '#94E448' }}
                            />
                            <span className="font-header" style={{ fontSize: '10px', color: '#fff' }}>
                              {tok.symbol || tok.name || `${tok.mint.slice(0, 6)}...${tok.mint.slice(-4)}`}
                            </span>
                          </div>
                          <span style={{ fontSize: '12px', color: 'var(--text-fun)', fontFamily: 'var(--font-mono)' }}>
                            {tok.uiAmount ?? tok.amount}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {sendErrorMsg && (
              <div style={{ fontSize: '12px', color: '#FF5C5C', background: 'rgba(255, 92, 92, 0.1)', padding: '8px 12px', borderRadius: '4px' }}>
                {sendErrorMsg}
              </div>
            )}

            <button
              className="si-btn-nav font-header active"
              style={{ alignSelf: 'flex-start', padding: '12px 22px', fontSize: '10px' }}
              disabled={isSending}
              onClick={handleMassSend}
            >
              {!walletConnected
                ? 'CONNECT WALLET TO SEND'
                : isSending
                ? 'SIGNING & SENDING...'
                : `SEND SELECTED (${selectedTokensToSend.size} TOKENS${Number(solToSend) > 0 ? ` + ${solToSend} SOL` : ''})`}
            </button>

            {sendLogs.length > 0 && (
              <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', borderRadius: '4px', padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {sendLogs.map((log, i) => (
                  <div key={i} style={{ fontSize: '12px', color: log.type === 'success' ? '#86efac' : '#FF5C5C', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span>{log.message}</span>
                    {log.signature && (
                      <a
                        href={`https://solscan.io/tx/${log.signature}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: 'var(--text-fun)', textDecoration: 'underline', flexShrink: 0 }}
                      >
                        Solscan
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. JUPITER SWAP SUB-TOOL */}
      {activeTab === 'swap' && (
        <div className="si-card-panel" style={{ padding: '2rem', textAlign: 'left' }}>
          <div className="si-subtool-header-row">
            <img src="/tools/Swap.png" alt="Swap" className="si-subtool-pixel-icon" />
            <div>
              <h2 className="font-header text-fun" style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
                JUPITER TOKEN SWAP
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px', margin: 0 }}>
                Instantly swap your reclaimed SOL or wallet tokens using Jupiter&apos;s decentralized liquidity aggregator.
              </p>
            </div>
          </div>

          <div style={{ maxWidth: '450px', background: 'var(--bg-input)', padding: '1.5rem', borderRadius: '4px', border: '1px solid var(--border-white)' }}>
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', fontSize: '10px', color: 'var(--text-muted)', marginBottom: '4px' }} className="font-header">
                YOU PAY
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="number"
                  value={swapAmount}
                  onChange={(e) => setSwapAmount(e.target.value)}
                  className="si-docs-search-input"
                  style={{ flex: 1, fontSize: '14px', padding: '8px 12px' }}
                />
                <select
                  value={swapFrom}
                  onChange={(e) => setSwapFrom(e.target.value)}
                  className="si-docs-search-input"
                  style={{ width: '100px', cursor: 'pointer' }}
                >
                  <option value="SOL">SOL</option>
                  <option value="USDC">USDC</option>
                  <option value="USDT">USDT</option>
                  <option value="BONK">BONK</option>
                  <option value="JUP">JUP</option>
                </select>
              </div>
            </div>

            <div style={{ textAlign: 'center', margin: '0.5rem 0' }}>
              <button
                className="si-footer-icon-btn"
                onClick={() => {
                  const temp = swapFrom;
                  setSwapFrom(swapTo);
                  setSwapTo(temp);
                }}
                title="Reverse Pairs"
              >
                ⇅
              </button>
            </div>

            <div style={{ marginBottom: '1.5rem' }}>
              <label style={{ display: 'block', fontSize: '10px', color: 'var(--text-muted)', marginBottom: '4px' }} className="font-header">
                YOU RECEIVE
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  readOnly
                  value="Best route on Jupiter"
                  className="si-docs-search-input"
                  style={{ flex: 1, fontSize: '13px', padding: '8px 12px', color: 'var(--text-muted)' }}
                />
                <select
                  value={swapTo}
                  onChange={(e) => setSwapTo(e.target.value)}
                  className="si-docs-search-input"
                  style={{ width: '100px', cursor: 'pointer' }}
                >
                  <option value="USDC">USDC</option>
                  <option value="SOL">SOL</option>
                  <option value="USDT">USDT</option>
                  <option value="BONK">BONK</option>
                  <option value="JUP">JUP</option>
                </select>
              </div>
            </div>

            <button
              className="si-btn-nav font-header active"
              style={{ width: '100%', padding: '12px' }}
              onClick={handleSwap}
              disabled={isSwapping}
            >
              {isSwapping ? 'FETCHING JUPITER QUOTE...' : 'SWAP VIA JUPITER'}
            </button>
          </div>

          {swapSuccessMsg && (
            <p style={{ marginTop: '1rem', color: 'var(--text-fun)', fontSize: '13px' }}>
              {swapSuccessMsg}
            </p>
          )}
        </div>
      )}

      {/* 6. BOT SWEEPER SUB-TOOL */}
      {activeTab === 'bots' && (
        <div className="si-card-panel" style={{ padding: '2rem', textAlign: 'left' }}>
          <div className="si-subtool-header-row">
            <img src="/tools/Profile.png" alt="Profile" className="si-subtool-pixel-icon" />
            <div>
              <h2 className="font-header text-fun" style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
                TRADING BOT WALLET SWEEPER
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px', margin: 0 }}>
                Did you know Telegram and Web trading bots lock 0.00204 SOL for every single token you ever bought and sold? Follow the guides below to connect your bot wallet and reclaim your SOL!
              </p>
            </div>
          </div>

          <div className="si-docs-grid-cards">
            <div className="si-docs-card">
              <h3 className="font-header" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="11" width="18" height="10" rx="2"/>
                  <circle cx="12" cy="5" r="2"/>
                  <path d="M12 7v4"/>
                  <line x1="8" y1="16" x2="8.01" y2="16"/>
                  <line x1="16" y1="16" x2="16.01" y2="16"/>
                </svg>
                BONKBOT
              </h3>
              <p>In Telegram: Settings &rarr; Wallets &rarr; Export Private Key. Import to Phantom & connect to SOLSCAVENGER.</p>
              <button
                className="si-btn-nav font-header"
                style={{ marginTop: '1rem', width: '100%' }}
                onClick={() => onOpenDocs('bonkbot')}
              >
                VIEW BONKBOT GUIDE
              </button>
            </div>

            <div className="si-docs-card">
              <h3 className="font-header" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                  <line x1="12" y1="8" x2="12" y2="14"/>
                </svg>
                TROJAN ON SOLANA
              </h3>
              <p>In Telegram: /wallets &rarr; Export Key &rarr; Import to Solflare or Phantom to claim locked rent.</p>
              <button
                className="si-btn-nav font-header"
                style={{ marginTop: '1rem', width: '100%' }}
                onClick={() => onOpenDocs('trojan')}
              >
                VIEW TROJAN GUIDE
              </button>
            </div>

            <div className="si-docs-card">
              <h3 className="font-header" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
                </svg>
                PHOTON
              </h3>
              <p>In Photon web app: Account &rarr; Wallets &rarr; Export Private Key &rarr; Connect to SOLSCAVENGER.</p>
              <button
                className="si-btn-nav font-header"
                style={{ marginTop: '1rem', width: '100%' }}
                onClick={() => onOpenDocs('photon')}
              >
                VIEW PHOTON GUIDE
              </button>
            </div>

            <div className="si-docs-card">
              <h3 className="font-header" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/>
                  <polyline points="16 7 22 7 22 13"/>
                </svg>
                BULLX
              </h3>
              <p>In BullX web app: Settings &rarr; Wallet Management &rarr; Export Key &rarr; Reclaim accumulated rent.</p>
              <button
                className="si-btn-nav font-header"
                style={{ marginTop: '1rem', width: '100%' }}
                onClick={() => onOpenDocs('bullx')}
              >
                VIEW BULLX GUIDE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7. DUST-TO-SOL SWEEPER SUB-TOOL */}
      {activeTab === 'dust' && (
        <div className="si-card-panel" style={{ padding: '2rem', textAlign: 'left' }}>
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
            <div className="si-subtool-header-row" style={{ margin: 0 }}>
              <img src="/tools/Autocompounder.png" alt="Dust Sweeper" className="si-subtool-pixel-icon" style={{ borderColor: 'rgba(255,107,0,0.4)' }} />
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.25rem' }}>
                  <h2 className="font-header" style={{ fontSize: '1rem', color: '#FF8C00', margin: 0 }}>DUST-TO-SOL SWEEPER</h2>
                  <span className="si-tool-badge font-header" style={{ background: 'rgba(255,107,0,0.2)', color: '#FF8C00', borderColor: 'rgba(255,107,0,0.4)', fontSize: '8px' }}>POWERED BY JUPITER</span>
                </div>
                <p style={{ color: 'var(--text-muted)', fontSize: '13px', maxWidth: '580px', lineHeight: '1.6', margin: 0 }}>
                  Detects all low-value tokens (&lt; threshold) in your wallet. Fetches live Jupiter swap quotes and
                  converts every piece of dust into SOL — then closes the empty accounts to reclaim their
                  <strong style={{ color: 'var(--text-fun)' }}> ~0.00204 SOL rent</strong> on top.
                </p>
              </div>
            </div>
            {!walletConnected && (
              <button className="si-btn-nav font-header" onClick={openModal}>CONNECT WALLET</button>
            )}
          </div>

          {/* How it works info boxes */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem', marginBottom: '1.75rem' }}>
            {[
              { icon: '01', label: 'SCAN TOKENS', desc: 'Fetches live Jupiter quotes for every token below your threshold' },
              { icon: '02', label: 'SWAP TO SOL', desc: 'Each token is swapped into wSOL via Jupiter\'s best route' },
              { icon: '03', label: 'CLOSE + CLAIM', desc: 'Empty accounts are closed and their 0.00204 SOL rent is returned' },
            ].map(step => (
              <div key={step.label} style={{ background: 'var(--bg-input)', border: '1px solid rgba(255,107,0,0.25)', padding: '1rem', borderRadius: '4px' }}>
                <div className="font-header" style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>{step.icon}</div>
                <div className="font-header" style={{ fontSize: '8px', color: '#FF8C00', marginBottom: '0.4rem' }}>{step.label}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: '1.5' }}>{step.desc}</div>
              </div>
            ))}
          </div>

          {/* Settings row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem', background: 'var(--bg-input)', padding: '1rem', borderRadius: '4px', border: '1px solid var(--border-white)' }}>
            <div>
              <label className="font-header" style={{ display: 'block', fontSize: '9px', color: 'var(--text-muted)', marginBottom: '4px' }}>DUST THRESHOLD (USD)</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="number"
                  min="0.10"
                  max="20"
                  step="0.50"
                  value={dustThreshold}
                  onChange={e => setDustThreshold(Math.max(0.1, Math.min(20, Number(e.target.value))))}
                  className="si-docs-search-input"
                  style={{ width: '80px', fontSize: '13px', padding: '6px 10px' }}
                />
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>per token</span>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
              <button
                className="si-btn-nav font-header active"
                style={{ padding: '10px 20px', fontSize: '9px', borderColor: '#FF8C00', color: '#FF8C00', whiteSpace: 'nowrap' }}
                onClick={handleScanDust}
                disabled={isDustScanning || isDustSweeping || !walletConnected}
              >
                {isDustScanning
                  ? `SCANNING... (${dustScanProgress.scanned}/${dustScanProgress.total})`
                  : 'SCAN FOR DUST'}
              </button>
              {dustScanDone && dustItems.length > 0 && !isDustSweeping && !dustSweepDone && (
                <button
                  className="si-btn-nav font-header active"
                  style={{ padding: '10px 20px', fontSize: '9px', background: 'rgba(255,107,0,0.15)', borderColor: '#FF6B00', color: '#FF8C00', whiteSpace: 'nowrap' }}
                  onClick={handleSweepDust}
                >
                  SWEEP {dustItems.length} TOKEN{dustItems.length > 1 ? 'S' : ''} → SOL
                </button>
              )}
              {(dustScanDone || dustSweepDone) && (
                <button
                  className="si-btn-nav font-header"
                  style={{ padding: '10px 16px', fontSize: '9px', whiteSpace: 'nowrap' }}
                  onClick={() => { setDustItems([]); setDustScanDone(false); setDustSweepDone(false); setDustSweepLog([]); }}
                >
                  RESET
                </button>
              )}
            </div>
          </div>

          {/* Scan progress bar */}
          {isDustScanning && (
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                <span className="font-header" style={{ fontSize: '9px', color: 'var(--text-muted)' }}>FETCHING JUPITER QUOTES...</span>
                <span className="font-header" style={{ fontSize: '9px', color: 'var(--text-fun)' }}>{dustScanProgress.scanned}/{dustScanProgress.total}</span>
              </div>
              <div style={{ height: '4px', background: 'var(--bg-input)', borderRadius: '2px', overflow: 'hidden' }}>
                <div style={{
                  height: '100%',
                  width: `${dustScanProgress.total > 0 ? Math.round((dustScanProgress.scanned / dustScanProgress.total) * 100) : 0}%`,
                  background: '#FF8C00',
                  transition: 'width 0.3s ease',
                  borderRadius: '2px'
                }} />
              </div>
            </div>
          )}

          {/* Scan results: summary + token list */}
          {dustScanDone && !isDustScanning && (() => {
            const RENT = 0.00203928;
            const totalOut = dustItems.reduce((s, t) => s + (t.outSol || 0), 0);
            const totalRent = dustItems.length * RENT;
            const grandTotal = totalOut + totalRent;
            const solUsd = typeof solPriceUsd !== 'undefined' ? solPriceUsd : 145;

            return (
              <>
                {dustItems.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2.5rem 1rem', background: 'var(--bg-input)', borderRadius: '4px', border: '1px solid var(--border-white)', marginBottom: '1.5rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.75rem' }}>
                      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#94E448" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>
                    </div>
                    <div className="font-header" style={{ fontSize: '10px', color: 'var(--text-fun)', marginBottom: '0.5rem' }}>NO SWEEPABLE DUST FOUND</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      All tokens in your wallet are above the ${dustThreshold.toFixed(2)} USD threshold, or have no liquid Jupiter route.
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Summary banner */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.75rem', marginBottom: '1.5rem' }}>
                      {[
                        { label: 'DUST TOKENS', value: dustItems.length, color: '#FF8C00' },
                        { label: 'FROM SWAPS', value: `+${totalOut.toFixed(5)} SOL`, color: '#FF8C00' },
                        { label: 'FROM RENT', value: `+${totalRent.toFixed(5)} SOL`, color: 'var(--text-fun)' },
                        { label: 'TOTAL RECOVERY', value: `+${grandTotal.toFixed(5)} SOL`, color: 'var(--text-fun)', highlight: true },
                        { label: 'USD VALUE', value: `≈ $${(grandTotal * solUsd).toFixed(2)}`, color: 'var(--text-fun)' },
                      ].map(stat => (
                        <div key={stat.label} style={{
                          background: stat.highlight ? 'rgba(148,228,72,0.07)' : 'var(--bg-input)',
                          border: `1px solid ${stat.highlight ? 'rgba(148,228,72,0.3)' : 'rgba(255,107,0,0.3)'}`,
                          padding: '0.75rem', borderRadius: '4px', textAlign: 'center'
                        }}>
                          <div className="font-header" style={{ fontSize: '7px', color: 'var(--text-muted)', marginBottom: '4px' }}>{stat.label}</div>
                          <div className="font-header" style={{ fontSize: '11px', color: stat.color }}>{stat.value}</div>
                        </div>
                      ))}
                    </div>

                    {/* Token rows */}
                    <div style={{ marginBottom: '1.5rem' }}>
                      <div className="font-header" style={{ fontSize: '9px', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>SWEEPABLE TOKENS ({dustItems.length})</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '280px', overflowY: 'auto', paddingRight: '4px' }}>
                        {dustItems.map((item, idx) => (
                          <div key={item.id || idx} style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                            background: 'var(--bg-input)', border: '1px solid var(--border-white)',
                            padding: '8px 12px', borderRadius: '4px', fontSize: '12px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
                              {item.logoURI && (
                                <img src={item.logoURI} alt="" style={{ width: '20px', height: '20px', borderRadius: '50%', flexShrink: 0 }} onError={e => { e.target.style.display = 'none'; }} />
                              )}
                              <div style={{ minWidth: 0 }}>
                                <div className="font-header" style={{ fontSize: '9px', color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {item.symbol || item.name || `${item.mint.slice(0, 6)}...${item.mint.slice(-4)}`}
                                </div>
                                <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                                  {item.mint.slice(0, 8)}...{item.mint.slice(-6)}
                                </div>
                              </div>
                            </div>
                            <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: '8px' }}>
                              <div className="font-header" style={{ fontSize: '10px', color: '#FF8C00' }}>≈ +{item.outSol.toFixed(5)} SOL</div>
                              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>${item.valueUsd.toFixed(3)}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </>
            );
          })()}

          {/* Sweep execution log */}
          {(isDustSweeping || dustSweepLog.length > 0) && (
            <div style={{ marginTop: '1rem' }}>
              <div className="font-header" style={{ fontSize: '9px', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>SWEEP LOG</div>
              <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', borderRadius: '4px', padding: '1rem', maxHeight: '240px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {dustSweepLog.map((log, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: '8px', fontSize: '11px', lineHeight: '1.6' }}>
                    <span style={{
                      color: log.type === 'success' ? 'var(--text-fun)' : log.type === 'error' ? '#FF5C5C' : log.type === 'warning' ? '#FCD34D' : 'var(--text-muted)',
                      flexShrink: 0, fontFamily: 'var(--font-header)', fontSize: '8px', paddingTop: '2px'
                    }}>
                      {log.type === 'success' ? '[OK]' : log.type === 'error' ? '[ERR]' : log.type === 'warning' ? '[WARN]' : '>'}
                    </span>
                    <span style={{ color: log.type === 'success' ? '#c4f08c' : log.type === 'error' ? '#FF5C5C' : log.type === 'warning' ? '#FCD34D' : 'var(--text-muted)' }}>
                      {log.message}
                      {log.signature && (
                        <a
                          href={`https://solscan.io/tx/${log.signature}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ marginLeft: '6px', color: 'var(--text-fun)', textDecoration: 'underline', fontSize: '10px' }}
                        >
                          [view tx]
                        </a>
                      )}
                    </span>
                  </div>
                ))}
                {isDustSweeping && (
                  <div style={{ display: 'flex', gap: '8px', fontSize: '11px', color: 'var(--text-muted)', alignItems: 'center' }}>
                    <div className="si-terminal-spinner" style={{ width: '10px', height: '10px', flexShrink: 0 }} />
                    Processing next token...
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Disclaimer */}
          <p style={{ marginTop: '1.5rem', fontSize: '11px', color: 'var(--text-muted)', lineHeight: '1.6', borderTop: '1px solid var(--border-white)', paddingTop: '1rem' }}>
            <strong>Note:</strong> Dust Sweeper uses Jupiter&apos;s public API for all swap quotes and routing.
            All transactions are signed locally by your wallet — SolScavenger never has custody of your tokens.
            Illiquid tokens with no Jupiter route are automatically skipped. Standard Solana network fees apply per swap transaction.
          </p>
        </div>
      )}

      {/* MULTI-WALLET PORTFOLIO SCANNER (UP TO 20 WALLETS READ-ONLY) */}
      {activeTab === 'multi-wallet' && (
        <MultiWalletScanner
          solPriceUsd={solPriceUsd}
          onInspectWallet={onInspectWallet}
        />
      )}
    </div>
  );
}

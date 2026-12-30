import React, { useState, useEffect, useCallback, useRef } from 'react';
import * as solanaWeb3 from '@solana/web3.js';
import { AccountLayout, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { useWallet } from './context/WalletContext';
import { CONFIG } from './config';
import { sound } from './sound';
import { createBubblegumBurnInstruction } from './utils/bubblegum';
import { captureIncomingRef, getIncomingRef, getMyRefCode, getMyRefLink, buildRefMemoIx } from './utils/referral';
import { initAdTracking, trackAdEvent, trackServerEvent } from './utils/analytics';

import Header from './components/Header';
import SubHeader from './components/SubHeader';
import FunMode from './components/FunMode';
import ProMode from './components/ProMode';
import ToolsView from './components/ToolsView';
import RewardsView from './components/RewardsView';
import DocsView from './components/DocsView';
import WalletModal from './components/WalletModal';
import ExecutionModal from './components/ExecutionModal';
import SuccessOverlay from './components/SuccessOverlay';
import ShareCardModal from './components/ShareCardModal';
import Footer from './components/Footer';
import { fetchTokenMetadata, fetchDasAssets } from './utils/tokenMetadata';
import {
  fetchDexOpenOrdersAccounts,
  createCloseSerumOpenOrdersIx,
  createCloseOpenBookV2Ix,
  buildSerumAutoSettleAndCloseIxs
} from './utils/dexAccounts';
import {
  fetchHiddenStakeAndJupiterAccounts,
  createWithdrawStakeIx
} from './utils/hiddenSol';
import { getSnsDomainsForOwner } from '@bonfida/spl-name-service';
import { getSponsorInfo, relaySponsoredTransaction } from './utils/gaslessSponsor';

const TOKEN_PROGRAM_ID = new solanaWeb3.PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022_PROGRAM_ID = new solanaWeb3.PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

const ensurePk = (key) => {
  if (!key) return null;
  if (key instanceof solanaWeb3.PublicKey) return key;
  if (typeof key === 'object' && key.toBase58) return new solanaWeb3.PublicKey(key.toBase58());
  return new solanaWeb3.PublicKey(String(key));
};

// Official CloseAccount instruction builder (supports both SPL Token and Token-2022)
function createCloseAccountIx(accountPubkey, destinationPubkey, ownerPubkey, programId) {
  const acc = ensurePk(accountPubkey);
  const dest = ensurePk(destinationPubkey);
  const owner = ensurePk(ownerPubkey);
  const isToken2022 = programId?.equals?.(TOKEN_2022_PROGRAM_ID) || String(programId).includes('Tokenz');
  const prog = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;

  return new solanaWeb3.TransactionInstruction({
    keys: [
      { pubkey: acc, isSigner: false, isWritable: true },
      { pubkey: dest, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false }
    ],
    programId: prog,
    data: new Uint8Array([9]) // Opcode 9 = CloseAccount in both SPL Token and Token-2022
  });
}

// Official WithdrawExcessLamports instruction builder (Opcode 38 in SPL Token & Token-2022)
// Reclaims excess rent SOL from active token accounts after Solana rent reductions WITHOUT closing or touching tokens.
function createWithdrawExcessLamportsIx(accountPubkey, destinationPubkey, ownerPubkey, programId) {
  const acc = ensurePk(accountPubkey);
  const dest = ensurePk(destinationPubkey);
  const owner = ensurePk(ownerPubkey);
  const isToken2022 = programId?.equals?.(TOKEN_2022_PROGRAM_ID) || String(programId).includes('Tokenz');
  const prog = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;

  return new solanaWeb3.TransactionInstruction({
    keys: [
      { pubkey: acc, isSigner: false, isWritable: true },
      { pubkey: dest, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false }
    ],
    programId: prog,
    data: new Uint8Array([38]) // Opcode 38 = WithdrawExcessLamports
  });
}

// Reliable Burn instruction builder (works for both SPL Token and Token-2022)
function createBurnIx(accountPubkey, mintPubkey, ownerPubkey, amountBigInt, programId) {
  const acc = ensurePk(accountPubkey);
  const mint = ensurePk(mintPubkey);
  const owner = ensurePk(ownerPubkey);
  const prog = ensurePk(programId) || TOKEN_PROGRAM_ID;

  const data = new Uint8Array(9);
  data[0] = 8; // Opcode 8 = Burn in SPL Token and Token-2022
  const view = new DataView(data.buffer);
  const MAX_U64 = 18446744073709551615n;
  let amt = 1n;
  try {
    const cleanStr = String(amountBigInt || '1').trim();
    amt = BigInt(cleanStr);
  } catch (e) {
    amt = 1n;
  }
  if (amt > MAX_U64) amt = MAX_U64;
  if (amt < 1n) amt = 1n;
  view.setBigUint64(1, amt, true);

  return new solanaWeb3.TransactionInstruction({
    keys: [
      { pubkey: acc, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false }
    ],
    programId: prog,
    data
  });
}

// Solana Name Service (SNS) Delete instruction builder (returns domain rent to user)
const NAME_PROGRAM_ID = new solanaWeb3.PublicKey("namesLPneWeCrBtEioAZWbmrqNYCvnvAbvejY8hhZ13");
function createDeleteNameRegistryIx(nameAccountPubkey, ownerPubkey, refundTargetPubkey) {
  const nameAcc = ensurePk(nameAccountPubkey);
  const owner = ensurePk(ownerPubkey);
  const refundTarget = ensurePk(refundTargetPubkey);

  return new solanaWeb3.TransactionInstruction({
    keys: [
      { pubkey: nameAcc, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
      { pubkey: refundTarget, isSigner: false, isWritable: true }
    ],
    programId: NAME_PROGRAM_ID,
    data: new Uint8Array([2]) // Opcode 2 = Delete Name Registry in SNS
  });
}

// Metaplex Token Metadata Program ID for 1/1 NFT incineration
const METADATA_PROGRAM_ID = new solanaWeb3.PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

function createMetaplexBurnNftIx(tokenAccountPubkey, mintPubkey, ownerPubkey) {
  const tokenAccount = ensurePk(tokenAccountPubkey);
  const mint = ensurePk(mintPubkey);
  const owner = ensurePk(ownerPubkey);

  const [metadataPda] = solanaWeb3.PublicKey.findProgramAddressSync(
    [Buffer.from('metadata'), METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    METADATA_PROGRAM_ID
  );
  const [masterEditionPda] = solanaWeb3.PublicKey.findProgramAddressSync(
    [Buffer.from('metadata'), METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer(), Buffer.from('edition')],
    METADATA_PROGRAM_ID
  );

  return new solanaWeb3.TransactionInstruction({
    programId: METADATA_PROGRAM_ID,
    keys: [
      { pubkey: metadataPda, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: tokenAccount, isSigner: false, isWritable: true },
      { pubkey: masterEditionPda, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: new Uint8Array([29]) // Opcode 29 = BurnNft
  });
}

// Human-readable simulation error diagnostic parser
function parseSimulationError(err, logs) {
  const logsArr = Array.isArray(logs) ? logs : [];
  const logsStr = logsArr.join('\n');

  if (logsStr.includes('0x11') || logsStr.includes('Account is frozen') || logsStr.includes('AccountFrozen')) {
    return 'Token account is frozen by mint authority and cannot be burned or closed.';
  }
  if (logsStr.includes('AccountNotFound') || logsStr.includes('Account does not exist')) {
    return 'Account was already closed or does not exist on-chain. Please click RE-SCAN.';
  }
  if (logsStr.includes('0x3') || logsStr.includes('NonNativeHasBalance')) {
    return 'Account has a positive token balance. Please burn tokens before closing.';
  }
  if (logsStr.includes('insufficient funds') || logsStr.includes('0x1')) {
    return 'Wallet has insufficient SOL to pay network gas fees (~0.00005 SOL required).';
  }
  if (logsStr.includes('Rent-exempt reserve balance insufficient') || logsStr.includes('insufficient lamports for rent')) {
    return 'Rent-exempt reserve balance requirement failed on fee transfer.';
  }
  if (logsStr.includes('0x4') || logsStr.includes('Owner does not match')) {
    return 'Wallet is not the owner or authority for this account.';
  }

  const failedLog = logsArr.find(l => l.includes('failed:') || l.includes('Error:'));
  if (failedLog) {
    return failedLog.replace(/^Program [^ ]+ /, '').trim();
  }

  if (typeof err === 'string') return err;
  if (err?.message) return err.message;
  return 'Transaction simulation failed on Solana network.';
}

function readInitialRouteFromUrl() {
  if (typeof window === 'undefined') {
    return { nav: 'reclaim', mode: 'fun', proTab: 'accounts', toolsTab: 'all', docsSection: 'overview', searchTerm: '' };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const rawNav = (params.get('nav') || '').trim().toLowerCase();
    const rawTool = (params.get('tool') || '').trim().toLowerCase();
    const rawDoc = (params.get('doc') || params.get('section') || '').trim().toLowerCase();
    const rawMode = (params.get('mode') || '').trim().toLowerCase();
    const burnMint = (params.get('burn') || '').trim();

    if (burnMint) {
      return { nav: 'reclaim', mode: 'pro', proTab: 'tokens', toolsTab: 'all', docsSection: 'overview', searchTerm: burnMint };
    }

    const validNavs = new Set(['reclaim', 'tools', 'rewards', 'docs']);
    const validTools = new Set(['all', 'multi-wallet', 'cleanser', 'revoke', 'tax', 'mass-send', 'swap', 'bots', 'dust']);
    const validModes = new Set(['fun', 'pro', 'dev']);

    const nav = validNavs.has(rawNav) ? rawNav : (rawTool ? 'tools' : rawDoc ? 'docs' : 'reclaim');
    const mode = validModes.has(rawMode) ? rawMode : 'fun';
    const proTab = mode === 'dev' ? 'lp' : mode === 'pro' ? 'tokens' : 'accounts';
    const toolsTab = validTools.has(rawTool) ? rawTool : 'all';
    const docsSection = rawDoc || 'overview';

    return { nav, mode, proTab, toolsTab, docsSection, searchTerm: '' };
  } catch {
    return { nav: 'reclaim', mode: 'fun', proTab: 'accounts', toolsTab: 'all', docsSection: 'overview', searchTerm: '' };
  }
}

export default function App() {
  const {
    walletConnected,
    publicKey,
    walletProvider,
    activeWalletId,
    connection,
    openModal,
    connectReadOnlyAddress,
    activeNetwork,
    setActiveNetwork
  } = useWallet();

  const initialRoute = readInitialRouteFromUrl();
  const [currentNav, setCurrentNav] = useState(initialRoute.nav);
  const [currentMode, setCurrentMode] = useState(initialRoute.mode); // 'fun' | 'pro' | 'dev'
  const [proTab, setProTab] = useState(initialRoute.proTab); // 'accounts' | 'tokens' | 'lp' | 'unknown' | 'nfts' | 'domains' | 'cnfts'
  const [proSearchTerm] = useState(initialRoute.searchTerm);
  const [toolsTab, setToolsTab] = useState(initialRoute.toolsTab);
  const [docsSection, setDocsSection] = useState(initialRoute.docsSection);
  const [accounts, setAccounts] = useState([]);
  const [tokenAccounts, setTokenAccounts] = useState([]);
  const [lpAccounts, setLpAccounts] = useState([]);
  const [unknownAccounts, setUnknownAccounts] = useState([]);
  const [nftAccounts, setNftAccounts] = useState([]);
  const [domainAccounts, setDomainAccounts] = useState([]);
  const [cnftAccounts, setCnftAccounts] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isScanning, setIsScanning] = useState(false);
  const [solPriceUsd, setSolPriceUsd] = useState(145.00);
  const [gaslessAvailable, setGaslessAvailable] = useState(false);
  const [, setRefVersion] = useState(0);

  // Track recently claimed/burned IDs so a post-action re-scan doesn't
  // repopulate the list with stale RPC data (Solana eventual consistency).
  const recentlyProcessedIds = useRef(new Set());
  const processedIdsExpiry = useRef(null);
  const scanSessionIdRef = useRef(0);
  const memoTrackedRef = useRef(false);

  const handleOpenDocs = (section) => {
    sound.playTick();
    setDocsSection(section || 'overview');
    setCurrentNav('docs');
  };

  // Execution Modal State
  const [execModalOpen, setExecModalOpen] = useState(false);
  const [execActionType, setExecActionType] = useState('claim'); // 'claim' | 'burn'
  const [execAssetType, setExecAssetType] = useState('accounts'); // 'accounts' | 'tokens' | 'nfts' | 'domains' | 'cnfts'
  const [execProgress, setExecProgress] = useState(0);
  const [execStatusText, setExecStatusText] = useState('');
  const [execSubText, setExecSubText] = useState('');
  const [txLogs, setTxLogs] = useState([]);
  const [isFinished, setIsFinished] = useState(false);

  // Success overlay state
  const [showSuccess, setShowSuccess] = useState(false);
  const [successSol, setSuccessSol] = useState('0');
  const [successItemCount, setSuccessItemCount] = useState(1);

  // Share Card Modal state
  const [showShareCard, setShowShareCard] = useState(false);

  // Wallet Health Score — pre-connect read-only audit
  const [auditAddress, setAuditAddress] = useState('');
  const [auditResult, setAuditResult] = useState(null); // { count, sol, usd } | null
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState(null);

  // Referral & campaign attribution — capture incoming ref / UTM / twclid & check gasless sponsor on load
  useEffect(() => {
    captureIncomingRef();
    initAdTracking();
    getSponsorInfo()
      .then(info => setGaslessAvailable(Boolean(info?.isGaslessAvailable)))
      .catch(() => {});
  }, []);
  const myRefCode = getMyRefCode(publicKey);
  const myRefLink = getMyRefLink(publicKey);

  // Fetch live SOL Price
  useEffect(() => {
    fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd')
      .then(r => r.json())
      .then(data => {
        if (data.solana?.usd) setSolPriceUsd(data.solana.usd);
      })
      .catch(() => {});
  }, []);

  // Auto-audit wallet if passed via clean /w/<WALLET> route or ?wallet=<WALLET> query param
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const pathMatch = window.location.pathname.match(/^\/w\/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/);
      const targetWallet = (pathMatch ? pathMatch[1] : (params.get('wallet') || '')).trim();
      if (targetWallet && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(targetWallet)) {
        if (!memoTrackedRef.current) {
          memoTrackedRef.current = true;
          trackServerEvent('memo_preview', {
            wallet: targetWallet,
            source: pathMatch ? 'w_link' : (params.get('ref') || 'url_wallet')
          });
        }
        if (!walletConnected && connectReadOnlyAddress) {
          connectReadOnlyAddress(targetWallet);
        }
      }
    } catch (e) {}
  }, [walletConnected, connectReadOnlyAddress]);

  /**
   * Wallet Health Score — read-only pre-connect audit.
   * Counts empty SPL/Token-2022 accounts (balance === 0) for any address
   * without requiring a wallet signature.
   */
  const runQuickAudit = useCallback(async (addressStr) => {
    setAuditError(null);
    setAuditResult(null);
    const trimmed = (addressStr || '').trim();
    if (!trimmed) return;
    let pk;
    try {
      pk = new solanaWeb3.PublicKey(trimmed);
    } catch {
      setAuditError('Invalid Solana address');
      return;
    }
    setAuditLoading(true);
    try {
      const rpcUrl = CONFIG.RPC_ENDPOINTS.mainnet || 'https://api.mainnet-beta.solana.com';
      const conn = new solanaWeb3.Connection(rpcUrl, 'confirmed');
      const TOKEN_PROGRAM = new solanaWeb3.PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
      const TOKEN_2022 = new solanaWeb3.PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

      const [spl, t22, minSplRent] = await Promise.all([
        conn.getTokenAccountsByOwner(pk, { programId: TOKEN_PROGRAM }).catch(() => ({ value: [] })),
        conn.getTokenAccountsByOwner(pk, { programId: TOKEN_2022 }).catch(() => ({ value: [] })),
        conn.getMinimumBalanceForRentExemption(165).catch(() => 754475)
      ]);

      let emptyCount = 0;
      let totalLamports = 0;
      const RENT = minSplRent || 754475;
      const WSOL_MINT_STR = 'So11111111111111111111111111111111111111112';

      for (const acct of [...(spl.value || []), ...(t22.value || [])]) {
        // Check balance via raw account data (offset 64 = amount as u64 LE)
        const data = acct.account?.data;
        let amount = 0n;
        let dataLen = 165;
        let mintStr = '';
        if (Buffer.isBuffer(data) && data.length >= 72) {
          amount = data.readBigUInt64LE(64);
          dataLen = data.length;
          try { mintStr = new solanaWeb3.PublicKey(data.slice(0, 32)).toBase58(); } catch {}
        } else if (data instanceof Uint8Array && data.length >= 72) {
          const view = new DataView(data.buffer, data.byteOffset);
          amount = view.getBigUint64(64, true);
          dataLen = data.length;
          try { mintStr = new solanaWeb3.PublicKey(data.slice(0, 32)).toBase58(); } catch {}
        }
        const acctLamports = acct.account?.lamports || RENT;
        if (mintStr === WSOL_MINT_STR && acctLamports > 0) {
          emptyCount++;
          totalLamports += acctLamports;
        } else if (amount === 0n) {
          emptyCount++;
          totalLamports += acctLamports;
        } else if (dataLen === 165 && mintStr !== WSOL_MINT_STR && (acctLamports - RENT) >= 10000) {
          emptyCount++;
          totalLamports += (acctLamports - RENT);
        }
      }

      const totalSol = totalLamports / 1e9;
      const price = solPriceUsd || 145;
      setAuditResult({ count: emptyCount, sol: totalSol, usd: (totalSol * price).toFixed(2) });
      trackAdEvent('WalletAudit', { emptyCount, sol: Number(totalSol.toFixed(4)) });
    } catch {
      setAuditError('Could not reach Solana RPC — try again');
    } finally {
      setAuditLoading(false);
    }
  }, [solPriceUsd]);

  // Scan wallet when connected (Accounts, Tokens, NFTs, cNFTs, Domains)
  // OPTIMIZED: Staged Progressive Scanning
  // - Stage 1 (Sub-second): Fetch SPL & Token-2022 accounts -> immediate display of empty accounts & tokens
  // - Stage 2 (Background): DEX OpenOrders, DAS cNFTs, SNS domains, and metadata enrich in the background without blocking the UI
  const scanWallet = useCallback(async (attempt = 0) => {
    if (!walletConnected || !publicKey || !connection) return;

    const sessionId = ++scanSessionIdRef.current;
    setIsScanning(true);
    if (attempt === 0) sound.playScan();

    const withTimeout = (promise, ms, fallbackValue) => {
      let timer;
      const timeoutPromise = new Promise(resolve => {
        timer = setTimeout(() => resolve(fallbackValue), ms);
      });
      return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
    };

    try {
      console.log('Scanning wallet (Stage 1: Fast Token Scan):', publicKey.toBase58(), 'RPC:', connection.rpcEndpoint);
      const emptyFound = [];
      const tokensFound = [];
      const nftsFound = [];

      const fetchAccounts = async (programId, name) => {
        // 1. Try getParsedTokenAccountsByOwner with fast timeout
        try {
          const res = await withTimeout(
            connection.getParsedTokenAccountsByOwner(publicKey, { programId }),
            8000,
            null
          );
          if (res?.value) {
            console.log(`${name} found ${res.value.length} parsed accounts on ${connection.rpcEndpoint}`);
            return { type: 'parsed', value: res.value };
          }
        } catch (parsedErr) {
          console.warn(`getParsedTokenAccountsByOwner note on ${connection.rpcEndpoint}:`, parsedErr.message);
        }

        // 2. Fallback to standard getTokenAccountsByOwner
        try {
          const res = await withTimeout(
            connection.getTokenAccountsByOwner(publicKey, { programId }),
            6000,
            null
          );
          if (res?.value) {
            console.log(`${name} found ${res.value.length} raw token accounts on ${connection.rpcEndpoint}`);
            return { type: 'raw', value: res.value };
          }
        } catch (rawErr) {
          console.warn(`getTokenAccountsByOwner failed on ${connection.rpcEndpoint}:`, rawErr.message);
        }

        // 3. Fallback RPCs
        for (const fallbackUrl of (CONFIG.RPC_ENDPOINTS.mainnet_fallbacks || [])) {
          if (fallbackUrl === connection.rpcEndpoint) continue;
          try {
            const fallbackConn = new solanaWeb3.Connection(fallbackUrl, 'confirmed');
            const res = await withTimeout(
              fallbackConn.getTokenAccountsByOwner(publicKey, { programId }),
              5000,
              null
            );
            if (res?.value) {
              console.log(`${name} recovered via fallback ${fallbackUrl}: ${res.value.length} accounts`);
              return { type: 'raw', value: res.value };
            }
          } catch (fallbackErr) {
            console.warn(`Fallback ${fallbackUrl} failed for ${name}:`, fallbackErr.message);
          }
        }

        // All sources failed/timed out — flag it so we don't mistake it for an empty wallet
        return { type: 'raw', value: [], failed: true };
      };

      // STAGE 1: Fast SPL, Token-2022, and dynamic Solana 2026 rent-exempt floor scan
      const [splRes, t22Res, minSplRent] = await Promise.all([
        fetchAccounts(TOKEN_PROGRAM_ID, 'SPL Token Program'),
        fetchAccounts(TOKEN_2022_PROGRAM_ID, 'Token-2022 Program'),
        withTimeout(connection.getMinimumBalanceForRentExemption(165).catch(() => 754475), 3500, 754475)
      ]);

      if (sessionId !== scanSessionIdRef.current) return;

      // If the SPL fetch failed entirely (common on first connect with a cold RPC),
      // retry automatically instead of showing an empty "nothing to claim" state.
      if (splRes.failed && attempt < 2) {
        console.warn(`[Scan] Token fetch failed, auto-retrying (attempt ${attempt + 1})...`);
        setTimeout(() => {
          if (sessionId === scanSessionIdRef.current) scanWallet(attempt + 1);
        }, 1200 * (attempt + 1));
        return;
      }

      const minRentBySpace = new Map([[165, minSplRent || 754475]]);
      const extraSpaces = new Set();
      for (const item of [...(splRes.value || []), ...(t22Res.value || [])]) {
        const sp = Number(item?.account?.space || item?.account?.data?.space || (Buffer.isBuffer(item?.account?.data) ? item.account.data.length : 165));
        if (sp > 165 && !minRentBySpace.has(sp)) extraSpaces.add(sp);
      }
      if (extraSpaces.size > 0) {
        await Promise.all(
          Array.from(extraSpaces).slice(0, 12).map(async (sp) => {
            const mr = await withTimeout(connection.getMinimumBalanceForRentExemption(sp).catch(() => 0), 2500, 0);
            if (mr > 0) minRentBySpace.set(sp, mr);
          })
        );
      }

      const WSOL_MINT_ADDR = 'So11111111111111111111111111111111111111112';

      const processTokenResult = (result, progLabel, progId) => {
        const items = result.value || [];
        for (const item of items) {
          const pubkey = item.pubkey;
          const lamports = item.account.lamports || minSplRent || 754475;
          const solRent = lamports / solanaWeb3.LAMPORTS_PER_SOL;
          const space = Number(
            item?.account?.space ||
            item?.account?.data?.space ||
            (Buffer.isBuffer(item?.account?.data) ? item.account.data.length : 165)
          );

          let mintStr = '';
          let rawAmount = '0';
          let decimals = 0;
          let uiAmount = 0;
          let isFrozen = false;
          let isNative = false;
          let closeAuth = null;

          if (result.type === 'parsed' && item.account.data?.parsed?.info) {
            const info = item.account.data.parsed.info;
            mintStr = info.mint;
            rawAmount = String(info.tokenAmount?.amount || '0');
            decimals = Number(info.tokenAmount?.decimals ?? 0);
            uiAmount = info.tokenAmount?.uiAmount ?? (Number(rawAmount) / Math.pow(10, decimals));
            isFrozen = info.state === 'frozen';
            isNative = Boolean(info.isNative) || mintStr === WSOL_MINT_ADDR;
            closeAuth = info.closeAuthority;
          } else if (item.account.data) {
            try {
              const dataBuf = Buffer.isBuffer(item.account.data) ? item.account.data : Buffer.from(item.account.data);
              const slice165 = dataBuf.slice(0, 165);
              if (slice165.length < 165) continue;
              const decoded = AccountLayout.decode(slice165);
              mintStr = decoded.mint.toBase58();
              rawAmount = decoded.amount.toString();
              isFrozen = decoded.state === 2; // 2 = Frozen
              isNative = decoded.isNativeOption === 1 || mintStr === WSOL_MINT_ADDR;
              closeAuth = decoded.closeAuthorityOption === 1 ? decoded.closeAuthority.toBase58() : null;
              decimals = rawAmount === '1' ? 0 : 9;
              uiAmount = rawAmount === '0' ? 0 : rawAmount === '1' ? 1 : Number(rawAmount) / 1e9;
            } catch (decodeErr) {
              console.warn('Account decode error:', decodeErr.message);
              continue;
            }
          }

          if (isFrozen) continue;

          // Detect Stuck Wrapped SOL (wSOL) accounts — CloseAccount atomically unwraps 100% of wSOL + rent (0% fee)
          if (isNative && lamports > 0) {
            if (!closeAuth || closeAuth === publicKey.toBase58()) {
              emptyFound.push({
                id: pubkey.toBase58(),
                pubkey: pubkey,
                accountPubkey: pubkey,
                mint: mintStr || WSOL_MINT_ADDR,
                type: 'wsol',
                isWsol: true,
                zeroFee: true,
                name: 'Stuck Wrapped SOL (wSOL)',
                program: progLabel,
                programId: progId,
                lamports,
                solRent
              });
            }
            continue;
          }

          // Detect 2026 Excess Rent Refund on active non-native token accounts (WithdrawExcessLamports, Opcode 38)
          const isZeroBal = rawAmount === '0' || BigInt(rawAmount) === 0n;
          if (!isZeroBal && !isNative) {
            const minRequired = minRentBySpace.get(space);
            if (minRequired && lamports - minRequired >= 10000) {
              const excessLamports = lamports - minRequired;
              emptyFound.push({
                id: `excess:${pubkey.toBase58()}`,
                pubkey: pubkey,
                accountPubkey: pubkey,
                mint: mintStr,
                type: 'excess_rent',
                isExcessRent: true,
                name: 'Excess Rent Refund',
                program: progLabel,
                programId: progId,
                space,
                minRentLamports: minRequired,
                lamports: excessLamports,
                solRent: excessLamports / solanaWeb3.LAMPORTS_PER_SOL
              });
            }
          }

          if (closeAuth && closeAuth !== publicKey.toBase58()) continue;

          if (isZeroBal) {
            emptyFound.push({
              id: pubkey.toBase58(),
              pubkey: pubkey,
              mint: mintStr,
              type: 'account',
              program: progLabel,
              programId: progId,
              lamports,
              solRent
            });
          } else if (decimals === 0 && rawAmount === '1') {
            nftsFound.push({
              id: pubkey.toBase58(),
              pubkey: pubkey,
              mint: mintStr,
              type: 'nft',
              amount: '1',
              decimals: 0,
              program: progLabel,
              programId: progId,
              lamports,
              solRent
            });
          } else {
            tokensFound.push({
              id: pubkey.toBase58(),
              pubkey: pubkey,
              mint: mintStr,
              type: 'token',
              amount: rawAmount,
              uiAmount,
              decimals,
              program: progLabel,
              programId: progId,
              lamports,
              solRent
            });
          }
        }
      };

      processTokenResult(splRes, 'SPL', TOKEN_PROGRAM_ID);
      processTokenResult(t22Res, 'Token-2022', TOKEN_2022_PROGRAM_ID);

      const processed = recentlyProcessedIds.current;
      const filteredEmpty = processed.size > 0 ? emptyFound.filter(a => !processed.has(a.id)) : emptyFound;
      const filteredTokens = processed.size > 0 ? tokensFound.filter(a => !processed.has(a.id)) : tokensFound;
      const filteredNfts = processed.size > 0 ? nftsFound.filter(a => !processed.has(a.id)) : nftsFound;

      const isLp = (t) => {
        const sym = (t.symbol || '').toUpperCase();
        const name = (t.name || '').toUpperCase();
        return sym.includes('LP') || sym.includes('-LP') || sym.endsWith('LP') ||
               name.includes('LP') || name.includes('LIQUIDITY') || name.includes('POOL') ||
               name.includes('RAYDIUM') || name.includes('ORCA') || name.includes('METEORA') ||
               Boolean(t.isLpToken);
      };

      const isUnknown = (t) => {
        if (isLp(t)) return false;
        const hasMeta = (t.name && t.name !== t.mint?.slice(0, 8) && !t.name.toLowerCase().includes('unknown')) || (t.symbol && t.symbol !== 'UNKNOWN') || t.logoURI;
        return !hasMeta;
      };

      const lpsFound = filteredTokens.filter(isLp);
      const unknownsFound = filteredTokens.filter(isUnknown);
      const regularTokensFound = filteredTokens.filter(t => !isLp(t) && !isUnknown(t));

      // Instantly populate user-facing state for Stage 1 (Fast Reclaim)
      setAccounts(filteredEmpty);
      setTokenAccounts(regularTokensFound);
      setLpAccounts(lpsFound);
      setUnknownAccounts(unknownsFound);
      setNftAccounts(filteredNfts);
      setSelectedIds(new Set(filteredEmpty.map(a => a.id)));

      // End initial scanning spinner immediately — UI pops up in <1 second!
      setIsScanning(false);
      sound.playScanComplete();

      console.log(`[Stage 1 Done] Found ${filteredEmpty.length} empty accounts, ${regularTokensFound.length} tokens, ${filteredNfts.length} standard NFTs.`);

      // STAGE 2: Background Enrichment (DEX, DAS cNFTs, Domains, Metadata)
      (async () => {
        // A. DEX OpenOrders Scan (Serum / OpenBook)
        try {
          const dexAccounts = await withTimeout(
            fetchDexOpenOrdersAccounts(connection, publicKey).catch(() => []),
            4000,
            []
          );
          if (sessionId === scanSessionIdRef.current && dexAccounts?.length > 0) {
            setAccounts(prev => {
              const existingIds = new Set(prev.map(a => a.id));
              const newDex = [];
              for (const dexAcct of dexAccounts) {
                if (!existingIds.has(dexAcct.id) && !recentlyProcessedIds.current.has(dexAcct.id)) {
                  newDex.push({
                    id: dexAcct.id,
                    pubkey: dexAcct.pubkey,
                    type: 'serum',
                    isSerum: true,
                    mint: dexAcct.marketStr,
                    market: dexAcct.market,
                    marketStr: dexAcct.marketStr,
                    program: dexAcct.program,
                    programId: dexAcct.programId,
                    isOpenBookV2: dexAcct.isOpenBookV2,
                    lamports: dexAcct.lamports,
                    solRent: dexAcct.solRent,
                    isClean: dexAcct.isClean,
                    hasUnsettled: dexAcct.hasUnsettled,
                    hasOpenOrders: dexAcct.hasOpenOrders,
                    canAutoSettle: dexAcct.canAutoSettle,
                    baseTokenFree: dexAcct.baseTokenFree,
                    baseTokenTotal: dexAcct.baseTokenTotal,
                    quoteTokenFree: dexAcct.quoteTokenFree,
                    quoteTokenTotal: dexAcct.quoteTokenTotal
                  });
                }
              }
              return newDex.length > 0 ? [...prev, ...newDex] : prev;
            });
            // Auto-select clean AND auto-settleable DEX accounts (never auto-select active open limit orders)
            const autoSelectDexIds = dexAccounts
              .filter(d => !d.hasOpenOrders && !recentlyProcessedIds.current.has(d.id))
              .map(d => d.id);
            if (autoSelectDexIds.length > 0) {
              setSelectedIds(prev => {
                const next = new Set(prev);
                autoSelectDexIds.forEach(id => next.add(id));
                return next;
              });
            }
          }
        } catch (dexErr) {
          console.warn('DEX background scan:', dexErr.message);
        }

        // A2. Hidden SOL Hunter: Idle/Deactivated Native Stake + Jupiter Limit Order / DCA Accounts
        try {
          const hiddenRes = await withTimeout(
            fetchHiddenStakeAndJupiterAccounts(connection, publicKey).catch(() => ({ stakeAccounts: [], jupiterAccounts: [] })),
            4500,
            { stakeAccounts: [], jupiterAccounts: [] }
          );
          if (sessionId === scanSessionIdRef.current) {
            const incomingHidden = [
              ...(hiddenRes?.stakeAccounts || []),
              ...(hiddenRes?.jupiterAccounts || [])
            ].filter(a => !recentlyProcessedIds.current.has(a.id));

            if (incomingHidden.length > 0) {
              setAccounts(prev => {
                const existingIds = new Set(prev.map(x => x.id));
                const additions = incomingHidden.filter(x => !existingIds.has(x.id));
                return additions.length > 0 ? [...prev, ...additions] : prev;
              });
              const autoSelectStakeIds = (hiddenRes?.stakeAccounts || [])
                .filter(a => !recentlyProcessedIds.current.has(a.id))
                .map(a => a.id);
              if (autoSelectStakeIds.length > 0) {
                setSelectedIds(prev => {
                  const next = new Set(prev);
                  autoSelectStakeIds.forEach(id => next.add(id));
                  return next;
                });
              }
            }
          }
        } catch (hiddenErr) {
          console.warn('Hidden SOL (Stake/Jupiter) background scan:', hiddenErr.message);
        }

        // B. DAS API Query (cNFTs & Rich Metadata)
        try {
          const dasResult = await withTimeout(
            fetchDasAssets(connection.rpcEndpoint, publicKey).catch(() => ({ standardNfts: new Map(), cnfts: [] })),
            4500,
            { standardNfts: new Map(), cnfts: [] }
          );
          if (sessionId === scanSessionIdRef.current && dasResult) {
            let hiddenCnftIds = new Set();
            try {
              const raw = localStorage.getItem('solscavenger_hidden_cnfts') || localStorage.getItem('solpurge_hidden_cnfts');
              if (raw) hiddenCnftIds = new Set(JSON.parse(raw));
            } catch (e) {}

            const filteredCnfts = (dasResult.cnfts || []).filter(a => !hiddenCnftIds.has(a.id) && !recentlyProcessedIds.current.has(a.id));
            if (filteredCnfts.length > 0) {
              setCnftAccounts(filteredCnfts);
            }

            if (dasResult.standardNfts?.size > 0) {
              setNftAccounts(prev => prev.map(nft => {
                const dasMeta = dasResult.standardNfts.get(nft.mint);
                return dasMeta ? {
                  ...nft,
                  name: dasMeta.name || nft.name,
                  symbol: dasMeta.symbol || nft.symbol,
                  logoURI: dasMeta.logoURI || nft.logoURI,
                  collection: dasMeta.collection || nft.collection
                } : nft;
              }));

              setTokenAccounts(prev => {
                const toMove = [];
                const remaining = [];
                for (const tok of prev) {
                  const dasMeta = dasResult.standardNfts.get(tok.mint);
                  if (dasMeta) {
                    toMove.push({
                      ...tok,
                      type: 'nft',
                      name: dasMeta.name || tok.name,
                      symbol: dasMeta.symbol || tok.symbol,
                      logoURI: dasMeta.logoURI || tok.logoURI,
                      collection: dasMeta.collection || tok.collection
                    });
                  } else {
                    remaining.push(tok);
                  }
                }
                if (toMove.length > 0) {
                  setNftAccounts(nfts => [...nfts, ...toMove]);
                }
                return remaining;
              });
            }
          }
        } catch (dasErr) {
          console.warn('DAS background scan:', dasErr.message);
        }

        // C. Solana Name Service (.sol Domains)
        try {
          const snsResult = await withTimeout(
            getSnsDomainsForOwner(connection, publicKey).catch(() => []),
            3500,
            []
          );
          if (sessionId === scanSessionIdRef.current && snsResult?.length > 0) {
            const snsDomains = snsResult.filter(e => e?.key && e?.domain).map(entry => ({
              id: entry.key.toBase58(),
              pubkey: entry.key,
              type: 'domain',
              mint: entry.key.toBase58(),
              name: entry.domain,
              lamports: 2000000,
              solRent: 0.002
            }));
            if (snsDomains.length > 0) {
              setDomainAccounts(prev => {
                const existing = new Set(prev.map(d => d.id));
                const newDoms = snsDomains.filter(d => !existing.has(d.id));
                return newDoms.length > 0 ? [...prev, ...newDoms] : prev;
              });
            }
          }
        } catch (snsErr) {
          console.warn('SNS background scan:', snsErr.message);
        }

        // D. Token Metadata & Price Enrichment
        try {
          const tokensToEnrich = regularTokensFound.slice(0, 100);
          for (const item of tokensToEnrich) {
            if (!item.mint) continue;
            fetchTokenMetadata(item.mint).then(meta => {
              if (sessionId !== scanSessionIdRef.current) return;
              if (meta && (meta.name || meta.symbol || meta.logoURI)) {
                const updater = t => t.mint === item.mint ? {
                  ...t,
                  name: meta.name || t.name,
                  symbol: meta.symbol || t.symbol,
                  logoURI: meta.logoURI || t.logoURI,
                  priceUsd: meta.priceUsd !== null && meta.priceUsd !== undefined ? meta.priceUsd : t.priceUsd
                } : t;
                setTokenAccounts(prev => prev.map(updater));
                setLpAccounts(prev => prev.map(updater));
                setUnknownAccounts(prev => prev.map(updater));
              }
            }).catch(() => {});
          }
        } catch (metaErr) {}
      })();

    } catch (err) {
      console.error('Scan error:', err);
      sound.playError();
      setIsScanning(false);
    }
  }, [walletConnected, publicKey, connection]);

  useEffect(() => {
    if (walletConnected && publicKey && connection) {
      scanWallet();
    } else {
      setAccounts([]);
      setTokenAccounts([]);
      setNftAccounts([]);
      setDomainAccounts([]);
      setCnftAccounts([]);
      setSelectedIds(new Set());
    }
  }, [walletConnected, publicKey, scanWallet]);


  // Selection handlers for Pro Mode
  const toggleAccount = (id, force) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (force === true) next.add(id);
      else if (force === false) next.delete(id);
      else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectItems = (items) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      (items || []).forEach(i => next.add(i.id));
      return next;
    });
  };

  const deselectItems = (items) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      (items || []).forEach(i => next.delete(i.id));
      return next;
    });
  };

  // ── Helper: sign, broadcast and confirm ──────────────────────────────────
  // Primary: provider.signAndSendTransaction (Phantom's official native method)
  // Fallback: provider.signTransaction + connection.sendRawTransaction
  const signAndBroadcastTx = async (tx, userPubkey, batchNum, count, actionDesc, options = {}) => {
    let signature;
    const isGasless = Boolean(options?.isGasless && options?.sponsorPublicKey);

    // STEP 1: Always set a fresh recent blockhash and feePayer
    const { blockhash } = await connection.getLatestBlockhash('confirmed');
    tx.recentBlockhash = blockhash;
    tx.feePayer = isGasless ? ensurePk(options.sponsorPublicKey) : userPubkey;

    // STEP 2: Optional pre-sign simulation — advisory only (skipped for gasless relayer)
    if (!isGasless) {
      setExecSubText('Preparing transaction...');
      try {
        const simResult = await Promise.race([
          connection.simulateTransaction(tx, { sigVerify: false, commitment: 'confirmed' }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('sim_timeout')), 6000))
        ]);
        if (simResult.value?.err) {
          const logs = simResult.value.logs || [];
          console.warn('[Pre-sim advisory]:', simResult.value.err, logs);
          const parsedErr = parseSimulationError(simResult.value.err, logs);
          // Only abort on definitive, unrecoverable on-chain errors
          if (
            parsedErr.includes('frozen') ||
            parsedErr.includes('already closed') ||
            parsedErr.includes('does not exist')
          ) {
            throw new Error(`Simulation failed: ${parsedErr}`);
          }
          // For all other sim errors (rate limits, RPC issues) — log and continue
          console.warn('[Non-fatal sim warning, proceeding to wallet approval]:', parsedErr);
        } else {
          console.log('[Pre-sim passed]');
        }
      } catch (simErr) {
        if (simErr.message?.startsWith('Simulation failed:')) throw simErr;
        // Network errors, timeouts, rate limits — just warn and continue
        console.warn('[Pre-sim skipped (network)]:', simErr.message);
      }
    }

    // STEP 3: Wallet approval & execution
    const provider = walletProvider
      || (window.phantom?.solana?.isPhantom ? window.phantom.solana : null)
      || window.solana;

    if (!provider) {
      throw new Error('No Solana wallet provider found. Please connect your wallet.');
    }

    if (isGasless) {
      setExecSubText(`Approve 0 SOL gasless ${actionDesc} in your wallet...`);
      if (typeof provider.signTransaction !== 'function') {
        throw new Error('Your connected wallet does not support partial signing required for gasless sponsorship.');
      }
      console.log(`[Batch ${batchNum}] Requesting gasless signTransaction...`);
      const signed = await provider.signTransaction(tx);
      setExecSubText('Relaying via SolScavenger Gasless Sponsor...');
      signature = await relaySponsoredTransaction(signed);
      console.log(`[Batch ${batchNum}] Gasless broadcast succeeded:`, signature);
    } else if (typeof provider.signAndSendTransaction === 'function') {
      try {
        console.log(`[Batch ${batchNum}] Requesting signAndSendTransaction...`);
        const res = await provider.signAndSendTransaction(tx);
        signature = res?.signature || res;
        console.log(`[Batch ${batchNum}] signAndSendTransaction succeeded:`, signature);
      } catch (sendErr) {
        console.warn(`[Batch ${batchNum}] signAndSendTransaction warning:`, sendErr);
        if (sendErr?.code === 4001 || sendErr?.message?.includes('User rejected') || sendErr?.message?.includes('cancelled')) {
          throw sendErr;
        }
        // Fallback: try signTransaction + sendRawTransaction
        if (typeof provider.signTransaction === 'function') {
          console.log(`[Batch ${batchNum}] Trying fallback signTransaction...`);
          const signed = await provider.signTransaction(tx);
          setExecSubText('Broadcasting to Solana network...');
          signature = await connection.sendRawTransaction(signed.serialize(), {
            skipPreflight: true,
            maxRetries: 5
          });
          console.log(`[Batch ${batchNum}] Broadcasted via sendRawTransaction:`, signature);
        } else {
          throw sendErr;
        }
      }
    } else if (typeof provider.signTransaction === 'function') {
      console.log(`[Batch ${batchNum}] Requesting signTransaction...`);
      const signed = await provider.signTransaction(tx);
      setExecSubText('Broadcasting to Solana network...');
      signature = await connection.sendRawTransaction(signed.serialize(), {
        skipPreflight: true,
        maxRetries: 5
      });
      console.log(`[Batch ${batchNum}] Broadcasted via sendRawTransaction:`, signature);
    } else if (typeof provider.sendTransaction === 'function') {
      signature = await provider.sendTransaction(tx, connection, { skipPreflight: true });
    } else {
      throw new Error('Connected wallet does not support signing transactions.');
    }

    const sigStr = typeof signature === 'string' ? signature : (signature?.signature || String(signature));
    setExecSubText('Confirming on Solana blockchain...');

    // STEP 4: Poll for on-chain confirmation
    const startPoll = Date.now();
    while (Date.now() - startPoll < 30000) {
      try {
        const statusRes = await connection.getSignatureStatuses([sigStr]);
        const status = statusRes?.value?.[0];
        if (status) {
          if (status.err) throw new Error(`On-chain transaction failed: ${JSON.stringify(status.err)}`);
          if (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized') break;
        }
      } catch (pollErr) {
        if (pollErr.message?.includes('On-chain transaction failed')) throw pollErr;
      }
      await new Promise(r => setTimeout(r, 800));
    }

    return { signature: sigStr, confirmed: true };
  };


  // ── 1. NORMAL CLAIM: Closes ALL vacant accounts in ONE single transaction ──

  // Only batches into multiple transactions when > 15 accounts (Solana tx size limit)
  const handleClaim = async (targetsToClaim) => {
    if (!targetsToClaim || targetsToClaim.length === 0) return;

    if (!walletConnected || !publicKey || activeWalletId === 'watch-only') {
      sound.playTick();
      openModal();
      return;
    }

    const userPubkey = ensurePk(publicKey);

    // Pre-flight balance check
    let currentBalance = 0;
    let isGaslessActive = false;
    let sponsorInfo = null;
    try {
      currentBalance = await connection.getBalance(userPubkey);
      if (currentBalance < 5000) {
        // Zero or near-zero SOL detected — check SolScavenger Gasless Sponsorship
        sponsorInfo = await getSponsorInfo();
        if (sponsorInfo.isGaslessAvailable && sponsorInfo.sponsorPublicKey) {
          isGaslessActive = true;
          console.log('[Gasless Claim] 0 SOL detected. Gasless Sponsorship active via', sponsorInfo.sponsorPublicKey);
        } else {
          alert(`Your wallet has ${(currentBalance / 1e9).toFixed(5)} SOL. SolScavenger Gasless Sponsorship pool is currently refilling. Solana requires ~0.0001 SOL to pay network gas before rent is credited. Please deposit a tiny amount and try again.`);
          return;
        }
      }
    } catch (balErr) {
      console.warn('Could not check user balance before claim:', balErr);
    }

    setExecActionType('claim');
    setExecAssetType('accounts');
    setExecModalOpen(true);
    setIsFinished(false);
    setExecProgress(0);
    setTxLogs([]);

    // Order items so Excess Rent Refund, Stuck wSOL, Idle Stake & empty CloseAccount execute FIRST in the same tx
    // (this lets low-SOL wallets self-fund temporary ATAs required for Serum/OpenBook auto-settle!)
    const sortedTargets = [...targetsToClaim].sort((a, b) => {
      const rank = (x) => (
        x.isExcessRent || x.type === 'excess_rent' || x.isWsol || x.type === 'wsol' || x.isStake || x.type === 'stake'
          ? 0
          : (x.isSerum || x.type === 'serum' ? 2 : 1)
      );
      return rank(a) - rank(b);
    });

    // Split into batches: safe limit of 4 if auto-settle DEX is present, 6 for clean DEX, or 10 for SPL
    const hasAutoSettleDex = sortedTargets.some(t => (t.isSerum || t.type === 'serum') && t.canAutoSettle);
    const MAX_PER_TX = hasAutoSettleDex ? 4 : sortedTargets.some(t => t.isSerum || t.type === 'serum') ? 6 : 10;
    const batches = [];
    for (let i = 0; i < sortedTargets.length; i += MAX_PER_TX) {
      batches.push(sortedTargets.slice(i, i + MAX_PER_TX));
    }

    const totalCount = sortedTargets.length;
    const isSingleTx = batches.length === 1;

    setExecStatusText(isSingleTx
      ? `CLOSING ${totalCount} ${totalCount === 1 ? 'ACCOUNT' : 'ACCOUNTS'} — 1 TRANSACTION...`
      : `CLOSING ${totalCount} ACCOUNTS IN ${batches.length} TRANSACTIONS...`
    );
    setExecSubText(`Please approve in your wallet — ${isSingleTx ? '1 single signature required' : `${batches.length} signatures required (too many accounts for 1 tx)`}...`);

    let completed = 0;
    let totalLamportsToUser = 0;

    let feeWalletPubkey = null;
    const feeStr = (CONFIG.SERVICE_FEE_WALLET || '').trim();
    const feePct = CONFIG.SERVICE_FEE_PERCENT;
    const isMainnet = connection.rpcEndpoint?.includes('mainnet') || !connection.rpcEndpoint?.includes('devnet');
    if (feeStr && feePct > 0 && isMainnet) {
      try { feeWalletPubkey = ensurePk(feeStr); } catch {}
    }
    const incomingRef = getIncomingRef();

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      const batchNum = i + 1;
      const count = batch.length;

      if (!isSingleTx) {
        setExecStatusText(`SIGNING TRANSACTION ${batchNum} OF ${batches.length}...`);
        setExecSubText(`Approve in your wallet to close ${count} accounts...`);
      }

      try {
        // ── Pre-verify each account on-chain before building tx ──
        // Phantom rejects (-32603) if any referenced account is closed or has non-zero balance.
        // We fetch fresh on-chain state and skip any invalid accounts.
        const verifiedBatch = [];
        for (const item of batch) {
          try {
            const pk = ensurePk(item.accountPubkey || item.pubkey || item.id);
            if (item.type === 'jupiter_order' || item.isJupiterOrder || item.requiresExternalAction) {
              setTxLogs(prev => [...prev, {
                type: 'warning',
                message: `Skipped ${item.program || 'Jupiter Order'} (${pk.toBase58().slice(0, 8)}...) — cancel or close directly on jup.ag.`
              }]);
              continue;
            }

            if (item.type === 'stake' || item.isStake) {
              const acctInfo = await connection.getAccountInfo(pk, 'confirmed');
              if (!acctInfo || (acctInfo.lamports || 0) <= 5000) continue;
              verifiedBatch.push({
                ...item,
                pubkey: pk,
                zeroFee: true,
                lamports: acctInfo.lamports
              });
              continue;
            }

            if (item.type === 'wsol' || item.isWsol) {
              const acctInfo = await connection.getAccountInfo(pk, 'confirmed');
              if (!acctInfo || (acctInfo.lamports || 0) <= 0) continue;
              verifiedBatch.push({
                ...item,
                pubkey: pk,
                zeroFee: true,
                lamports: acctInfo.lamports
              });
              continue;
            }

            if (item.type === 'excess_rent' || item.isExcessRent) {
              const acctInfo = await connection.getAccountInfo(pk, 'confirmed');
              if (!acctInfo) continue;
              const minReq = item.minRentLamports || await connection.getMinimumBalanceForRentExemption(acctInfo.data?.length || 165).catch(() => 754475);
              const freshExcess = Math.max(0, (acctInfo.lamports || 0) - minReq);
              if (freshExcess < 5000) {
                console.warn(`Excess rent on ${pk.toBase58()} already withdrawn, skipping.`);
                continue;
              }
              verifiedBatch.push({
                ...item,
                pubkey: pk,
                lamports: freshExcess
              });
              continue;
            }

            if (item.type === 'serum' || item.isSerum) {
              // For Serum / OpenBook DEX OpenOrders account
              const acctInfo = await connection.getAccountInfo(pk, 'confirmed');
              if (!acctInfo) {
                console.warn(`DEX account ${pk.toBase58()} not found on-chain — already closed, skipping.`);
                continue;
              }
              // Only skip if orders are actively locked on the orderbook (cannot auto-settle without CancelOrder)
              if (item.hasOpenOrders) {
                console.warn(`DEX account ${pk.toBase58()} has active open limit orders — cancel on DEX first, skipping.`);
                setTxLogs(prev => [...prev, {
                  type: 'warning',
                  message: `Skipped DEX account ${pk.toBase58().slice(0, 8)}...${pk.toBase58().slice(-8)} — has active open orders on the book. Cancel open orders on DEX first.`
                }]);
                continue;
              }
              if (item.hasUnsettled && !item.canAutoSettle) {
                setTxLogs(prev => [...prev, {
                  type: 'warning',
                  message: `Skipped DEX account ${pk.toBase58().slice(0, 8)}...${pk.toBase58().slice(-8)} — has unsettled funds. Please settle on DEX first.`
                }]);
                continue;
              }
              verifiedBatch.push({
                ...item,
                lamports: acctInfo.lamports || item.lamports || 23357760
              });
              continue;
            }


            const acctInfo = await connection.getParsedAccountInfo(pk, 'confirmed');
            const data = acctInfo?.value?.data?.parsed;
            if (!acctInfo?.value) {
              console.warn(`Account ${pk.toBase58()} not found on-chain — already closed, skipping.`);
              continue; // skip already-closed accounts
            }
            const tokenAmt = data?.info?.tokenAmount?.amount;
            if (tokenAmt !== undefined && String(tokenAmt) !== '0') {
              console.warn(`Account ${pk.toBase58()} has non-zero balance (${tokenAmt}) — cannot close, skipping.`);
              continue; // skip accounts with balance
            }
            const closeAuth = data?.info?.closeAuthority;
            if (closeAuth && closeAuth !== userPubkey.toBase58()) {
              console.warn(`Account ${pk.toBase58()} has third-party close authority (${closeAuth}) — skipping.`);
              continue;
            }
            verifiedBatch.push({
              ...item,
              lamports: acctInfo.value.lamports || item.lamports || 2039280
            });
          } catch (verifyErr) {
            console.warn('Could not verify account, including anyway:', verifyErr.message);
            verifiedBatch.push(item);
          }
        }

        if (verifiedBatch.length === 0) {
          throw new Error('All accounts in this batch are already closed or cannot be closed by this wallet.');
        }

        // Build atomic reclaim transaction (Excess Rent Refund + CloseAccount + Auto-Settle DEX + protocol fee)
        let tx = new solanaWeb3.Transaction();

        let batchRent = 0;
        let feeableRent = 0;
        let ataCreationCost = 0;
        for (const item of verifiedBatch) {
          const itemLamports = item.lamports || (item.isSerum ? 23357760 : 754475);
          batchRent += itemLamports;
          if (!item.zeroFee && !item.isWsol && !item.isStake) {
            feeableRent += itemLamports;
          }
          if (item.type === 'stake' || item.isStake) {
            tx.add(createWithdrawStakeIx(
              item.accountPubkey || item.pubkey,
              userPubkey,
              itemLamports
            ));
          } else if (item.type === 'wsol' || item.isWsol) {
            tx.add(createCloseAccountIx(
              item.accountPubkey || item.pubkey,
              userPubkey,
              userPubkey,
              item.programId
            ));
          } else if (item.type === 'excess_rent' || item.isExcessRent) {
            tx.add(createWithdrawExcessLamportsIx(
              item.accountPubkey || item.pubkey,
              userPubkey,
              userPubkey,
              item.programId
            ));
          } else if (item.type === 'serum' || item.isSerum) {
            if (item.isOpenBookV2) {
              tx.add(createCloseOpenBookV2Ix(
                item.pubkey || item.id,
                userPubkey
              ));
            } else if (item.canAutoSettle) {
              const { instructions, ataCreationLamports } = await buildSerumAutoSettleAndCloseIxs(
                connection,
                item,
                userPubkey
              );
              instructions.forEach(ix => tx.add(ix));
              ataCreationCost += ataCreationLamports;
            } else {
              tx.add(createCloseSerumOpenOrdersIx(
                item.pubkey || item.id,
                userPubkey,
                userPubkey,
                item.market,
                item.programId
              ));
            }
          } else {
            tx.add(createCloseAccountIx(
              item.pubkey || item.id,
              userPubkey,
              userPubkey,
              item.programId
            ));
          }
        }

        // If user started with 0 SOL and this batch is gasless, add reimbursement transfer
        const useGaslessForThisBatch = isGaslessActive && currentBalance < 5000 && sponsorInfo?.sponsorPublicKey;
        const claimReimburseLamports = Math.max(sponsorInfo?.reimbursementLamports || 10000, 12000);
        const gasEstimate = useGaslessForThisBatch ? claimReimburseLamports : 5000;

        // Protocol service fee (20% ONLY on feeable rent — 0% fee on wSOL unwrap & Native Stake principal!)
        const netRentBase = Math.max(0, feeableRent - ataCreationCost - gasEstimate);
        const feeLamports = Math.floor(netRentBase * (feePct / 100));
        const applyProtocolFee = Boolean(
          feeWalletPubkey &&
          !feeWalletPubkey.equals(userPubkey) &&
          isMainnet &&
          feeLamports > 0 &&
          (currentBalance + batchRent - ataCreationCost) >= (feeLamports + gasEstimate + 10000)
        );

        if (applyProtocolFee) {
          tx.add(solanaWeb3.SystemProgram.transfer({
            fromPubkey: userPubkey,
            toPubkey: feeWalletPubkey,
            lamports: feeLamports
          }));
          if (incomingRef) {
            tx.add(buildRefMemoIx(myRefCode || userPubkey.toBase58().slice(0, 7), userPubkey, incomingRef));
          }
        }

        if (useGaslessForThisBatch) {
          const sponsorPk = ensurePk(sponsorInfo.sponsorPublicKey);
          tx.add(solanaWeb3.SystemProgram.transfer({
            fromPubkey: userPubkey,
            toPubkey: sponsorPk,
            lamports: claimReimburseLamports
          }));
        }

        const vCount = verifiedBatch.length;
        const { signature: sigStr } = await signAndBroadcastTx(
          tx,
          userPubkey,
          batchNum,
          vCount,
          'close',
          { isGasless: useGaslessForThisBatch, sponsorPublicKey: sponsorInfo?.sponsorPublicKey }
        );

        completed++;
        const netToUser = Math.max(0, batchRent - ataCreationCost - (applyProtocolFee ? feeLamports : 0) - gasEstimate);
        totalLamportsToUser += netToUser;
        currentBalance += netToUser;
        setExecProgress(Math.round((completed / batches.length) * 100));

        sound.playBatchSuccess();
        setTxLogs(prev => [
          ...prev,
          {
            type: 'success',
            message: (useGaslessForThisBatch ? '[Gasless 0 SOL] ' : '') + (isSingleTx
              ? `Closed ${vCount} ${vCount === 1 ? 'account' : 'accounts'} in 1 transaction`
              : `Tx ${batchNum}/${batches.length}: Closed ${vCount} accounts`),
            signature: sigStr
          }
        ]);

        // Remove closed accounts from state
        const closedIds = new Set(verifiedBatch.map(a => a.id));
        setAccounts(prev => prev.filter(a => !closedIds.has(a.id)));
        setSelectedIds(prev => {
          const next = new Set(prev);
          verifiedBatch.forEach(a => next.delete(a.id));
          return next;
        });

      } catch (err) {
        console.error(`Tx ${batchNum} claim error full:`, err, 'code:', err?.code, 'msg:', err?.message);
        sound.playError();

        // Show the REAL error — don't hide it behind a generic message
        let displayError = err.message || String(err) || 'Unknown error';
        if (displayError.includes('User rejected') || displayError.includes('Transaction rejected') || err.code === 4001) {
          displayError = 'Transaction cancelled in your wallet.';
        } else if (displayError.includes('On-chain error')) {
          // Parse known Solana program errors
          if (displayError.includes('InsufficientFunds') || displayError.includes('0x1')) {
            displayError = 'Insufficient SOL for transaction fees. Please top up your wallet with a small amount of SOL.';
          } else if (displayError.includes('NonNativeHasBalance') || displayError.includes('0x3')) {
            displayError = 'Account still has a token balance and cannot be closed. Please re-scan.';
          } else if (displayError.includes('AccountFrozen') || displayError.includes('0x11')) {
            displayError = 'Account is frozen by mint authority and cannot be closed.';
          } else if (displayError.includes('AccountNotFound')) {
            displayError = 'Account was already closed. Please click RE-SCAN to refresh.';
          } else {
            displayError = `On-chain tx failed. ${displayError}`;
          }
        }
        // Note: -32603 no longer masks the real error

        setTxLogs(prev => [...prev, { type: 'error', message: `Failed: ${displayError}` }]);
        break;
      }
    }

    // Show accurate net SOL credited to user after protocol fee and network gas
    const solReclaimed = (totalLamportsToUser / 1e9).toFixed(4);
    if (completed > 0) {
      sound.playFinalSuccess();
      trackAdEvent('ReclaimSuccess', {
        solAmount: Number(solReclaimed),
        itemCount: targetsToClaim.length
      });
      trackServerEvent('claim_success', {
        solAmount: Number(solReclaimed),
        itemCount: targetsToClaim.length
      });
      setExecStatusText(isSingleTx ? `RECLAIMED +${solReclaimed} SOL — 1 TX!` : `RECLAIMED +${solReclaimed} SOL!`);
      setExecSubText('Vacant accounts and rent refunds claimed. SOL credited to your wallet.');
      setSuccessSol(solReclaimed);
      setSuccessItemCount(targetsToClaim.length);
      setIsFinished(true);

      // Register processed IDs so the re-scan filters out stale RPC data.
      // The set expires after 10s to allow normal scanning to resume.
      targetsToClaim.forEach(a => recentlyProcessedIds.current.add(a.id));
      if (processedIdsExpiry.current) clearTimeout(processedIdsExpiry.current);
      processedIdsExpiry.current = setTimeout(() => {
        recentlyProcessedIds.current = new Set();
      }, 10000);

      setTimeout(() => {
        setExecModalOpen(false);
        setShowSuccess(true);
        // Delay the re-scan by 3s to let the Solana RPC settle
        setTimeout(() => scanWallet(), 3000);
      }, 1500);
    } else {
      sound.playError();
      setExecStatusText('CLAIM CANCELLED');
      setExecSubText('No accounts were closed.');
      setIsFinished(true);
    }
  };

  // ── 2. BURN: Incinerates tokens, NFTs, and domains, and reclaims rent deposits ──
  const handleBurn = async (targetsToBurn, assetType = 'tokens', options = {}) => {
    if (!targetsToBurn || targetsToBurn.length === 0) return;

    if (!walletConnected || !publicKey || activeWalletId === 'watch-only') {
      sound.playTick();
      openModal();
      return;
    }

    const userPubkey = ensurePk(publicKey);
    const isCnftBurn = assetType === 'cnfts';

    // Pre-flight balance check
    let currentBalance = 0;
    let isGaslessActive = false;
    let sponsorInfo = null;
    try {
      currentBalance = await connection.getBalance(userPubkey);
      if (currentBalance < 5000) {
        if (!isCnftBurn) {
          sponsorInfo = await getSponsorInfo();
          if (sponsorInfo.isGaslessAvailable && sponsorInfo.sponsorPublicKey) {
            isGaslessActive = true;
            console.log('[Gasless Burn] 0 SOL detected. Gasless Sponsorship active via', sponsorInfo.sponsorPublicKey);
          }
        }
        if (!isGaslessActive) {
          alert(`Your wallet currently has ${(currentBalance / 1e9).toFixed(5)} SOL. Solana requires a fraction of a cent (~0.0001 SOL) to pay the initial network gas fee before closed rent can be credited. Please deposit a tiny amount of SOL to your wallet and try again.`);
          return;
        }
      }
    } catch (balErr) {
      console.warn('Could not check user balance before burn:', balErr);
    }

    setExecActionType('burn');
    setExecAssetType(assetType);

    let feeWalletPubkey = null;
    const feeStr = (CONFIG.SERVICE_FEE_WALLET || '').trim();
    const feePct = isCnftBurn ? 0 : CONFIG.SERVICE_FEE_PERCENT;
    const isMainnet = connection.rpcEndpoint?.includes('mainnet') || !connection.rpcEndpoint?.includes('devnet');

    if (feeStr && feePct > 0 && isMainnet && !isCnftBurn) {
      try { feeWalletPubkey = ensurePk(feeStr); } catch {}
    }

    // Burn batches:
    // 1 for cNFTs (due to Merkle proof size).
    // For standard NFTs & tokens: each item requires 2 instructions (createBurnIx + createCloseAccountIx)
    // and 2 unique public keys (token account + mint), totaling ~115 bytes per item.
    // Setting batch size to 5 (4 for Ledger) guarantees wire size stays ~750 bytes, far below Solana's 1232-byte MTU,
    // completely preventing "transaction is too large 1328>1232" errors.
    const isLedger = Boolean(options?.usingLedger);
    const isNft = assetType === 'nfts';
    const isDomain = assetType === 'domains';
    const batchSize = isCnftBurn ? 1 : isNft ? (isLedger ? 4 : 5) : isDomain ? (isLedger ? 4 : 5) : (isLedger ? 4 : 5);
    const batches = [];
    for (let i = 0; i < targetsToBurn.length; i += batchSize) {
      batches.push(targetsToBurn.slice(i, i + batchSize));
    }

    setExecModalOpen(true);
    setIsFinished(false);
    setExecProgress(0);
    setTxLogs([]);

    let completed = 0;
    let totalLamportsReclaimed = 0; // gross (before fee deduction)
    let totalLamportsToUser = 0;   // net — what user actually receives (shown in success overlay)

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      const batchNum = i + 1;
      const count = batch.length;
      const assetLabel = isCnftBurn ? 'cNFT' : assetType === 'nfts' ? 'NFT' : assetType === 'domains' ? 'domain' : 'token';

      // ── cNFT Burn Branch (Bubblegum Program) ──
      if (isCnftBurn) {
        const cnft = batch[0];
        setExecStatusText(`PURGING cNFT ${batchNum} OF ${batches.length}...`);
        setExecSubText(`Approve transaction in your wallet to permanently incinerate ${cnft.name || 'cNFT'}...`);

        try {
          const burnIx = await createBubblegumBurnInstruction({
            connection,
            assetId: cnft.id || cnft.mint,
            userPubkey
          });

          let tx = new solanaWeb3.Transaction();
          tx.add(solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }));
          tx.add(solanaWeb3.ComputeBudgetProgram.setComputeUnitPrice({
            microLamports: CONFIG.PRIORITY_FEE_MICRO_LAMPORTS || 35000
          }));
          tx.add(burnIx);

          const { signature: sig } = await signAndBroadcastTx(tx, userPubkey, batchNum, 1, 'burn');

          completed++;
          setExecProgress(Math.round((completed / batches.length) * 100));
          sound.playBatchSuccess();
          setTxLogs(prev => [
            ...prev,
            {
              type: 'success',
              message: `Purged ${cnft.name || 'cNFT'} from wallet gallery`,
              signature: sig
            }
          ]);

          const burnedIds = new Set(batch.map(a => a.id));
          setCnftAccounts(prev => prev.filter(a => !burnedIds.has(a.id)));
          setSelectedIds(prev => {
            const next = new Set(prev);
            batch.forEach(a => next.delete(a.id));
            return next;
          });
        } catch (cnftErr) {
          console.error(`cNFT Burn error for ${cnft.id}:`, cnftErr);
          sound.playError();
          let errMsg = cnftErr.message || 'Cancelled';
          if (errMsg.includes('User rejected') || errMsg.includes('cancelled') || cnftErr.code === 4001) {
            errMsg = 'Transaction was cancelled in your wallet.';
            setTxLogs(prev => [
              ...prev,
              {
                type: 'error',
                message: `cNFT ${cnft.name || cnft.id.slice(0, 6)}: ${errMsg}`
              }
            ]);
            break;
          }

          // Handle zero-canopy spam traps or transactions exceeding 1,232 bytes (Solana MTU limit)
          if (
            errMsg.includes('too large') ||
            errMsg.includes('1328') ||
            errMsg.includes('1232') ||
            errMsg.includes('SPAM_TRAP') ||
            errMsg.includes('zero-canopy') ||
            errMsg.includes('packet')
          ) {
            // Permanently hide this unburnable scam asset in localStorage
            try {
              const raw = localStorage.getItem('solscavenger_hidden_cnfts') || localStorage.getItem('solpurge_hidden_cnfts');
              const list = raw ? JSON.parse(raw) : [];
              if (!list.includes(cnft.id)) {
                list.push(cnft.id);
                localStorage.setItem('solscavenger_hidden_cnfts', JSON.stringify(list));
              }
            } catch (e) {}

            // Remove from state and selection immediately
            setCnftAccounts(prev => prev.filter(a => a.id !== cnft.id));
            setSelectedIds(prev => {
              const next = new Set(prev);
              next.delete(cnft.id);
              return next;
            });

            setTxLogs(prev => [
              ...prev,
              {
                type: 'warning',
                message: `cNFT ${cnft.name || cnft.id.slice(0, 6)}: Zero-canopy scam trap (tree depth exceeds Solana packet limit). Automatically hidden from gallery.`
              }
            ]);
            continue;
          }

          if (errMsg.includes('proof')) {
            errMsg = 'Unable to fetch Merkle proof for this cNFT. It may already be burned.';
          }

          setTxLogs(prev => [
            ...prev,
            {
              type: 'error',
              message: `cNFT ${cnft.name || cnft.id.slice(0, 6)}: ${errMsg}`
            }
          ]);
          break;
        }
        continue;
      }

      // ── Standard Tokens / NFTs / Domains Branch ──
      setExecStatusText(`INCINERATING BATCH ${batchNum} OF ${batches.length}...`);
      setExecSubText(`Approve transaction in your wallet to burn ${count} ${assetLabel}${count === 1 ? '' : 's'}...`);

      try {
        // ── Fix 1: Verify on-chain lamports before building tx ──
        // Stale scan data can have 0 lamports; fetch real values fresh.
        const verifiedBatch = [];
        for (const item of batch) {
          try {
            let targetPk = ensurePk(item.pubkey);
            // If item has no pubkey or pubkey equals mint, resolve user's ATA
            if (!targetPk || targetPk.toString() === item.mint) {
              try {
                targetPk = getAssociatedTokenAddressSync(
                  ensurePk(item.mint),
                  userPubkey,
                  true,
                  ensurePk(item.programId) || TOKEN_PROGRAM_ID
                );
              } catch (e) {
                targetPk = ensurePk(item.pubkey || item.id);
              }
            }

            const info = await connection.getAccountInfo(targetPk, 'confirmed');
            if (!info) {
              console.warn(`Burn: Account ${targetPk.toBase58()} already closed — skipping.`);
              continue;
            }
            verifiedBatch.push({
              ...item,
              pubkey: targetPk,
              lamports: info.lamports || item.lamports || 2039280
            });
          } catch (verErr) {
            // If RPC fails just use stale lamports — don't block the user
            console.warn('Burn: Could not verify lamports for', item.id, '— using cached value:', verErr.message);
            verifiedBatch.push(item);
          }
        }

        if (verifiedBatch.length === 0) {
          throw new Error('All accounts in this batch are already closed.');
        }

        let tx = new solanaWeb3.Transaction();
        const useGaslessForThisBatch = isGaslessActive && currentBalance < 5000 && sponsorInfo?.sponsorPublicKey;
        const cuUnits = useGaslessForThisBatch ? 200000 : 500000;
        const cuMicroLamports = useGaslessForThisBatch
          ? 10000
          : (CONFIG.PRIORITY_FEE_MICRO_LAMPORTS || 35000);

        // Compute budget for burn instructions
        tx.add(solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({ units: cuUnits }));
        tx.add(solanaWeb3.ComputeBudgetProgram.setComputeUnitPrice({
          microLamports: cuMicroLamports
        }));

        // Add Burn & Close instructions
        let batchRent = 0;
        for (const item of verifiedBatch) {
          batchRent += (item.lamports || 2039280);

          if (item.type === 'domain') {
            // SNS domain record: delete registry to recover domain rent
            tx.add(createDeleteNameRegistryIx(item.pubkey || item.id, userPubkey, userPubkey));
          } else if (item.type === 'nft') {
            // Fix 2: Token-2022 NFTs can have transfer hooks — skip Burn opcode to avoid
            // simulation failures; just close the account and recover the rent.
            // Fix 3: Normalize amount to String before BigInt parse.
            const isT22Nft = String(item.programId || '').includes('Tokenz') ||
              (item.program === 'Token-2022');
            const hasBalance = item.amount && String(item.amount) !== '0' && BigInt(String(item.amount || '0')) > 0n;
            if (!isT22Nft && hasBalance) {
              const nftAmt = String(item.amount || '1');
              tx.add(createBurnIx(item.pubkey, item.mint, userPubkey, nftAmt, item.programId));
            }
            tx.add(createCloseAccountIx(item.pubkey, userPubkey, userPubkey, item.programId));
          } else if (item.type === 'account') {
            // Empty token account: only close
            tx.add(createCloseAccountIx(item.pubkey, userPubkey, userPubkey, item.programId));
          } else {
            // Standard fungible / meme / rug / spam token
            // Fix 3: Normalize amount to String before BigInt parse.
            const rawAmt = String(item.amount || '0');
            try {
              if (rawAmt && BigInt(rawAmt) > 0n) {
                tx.add(createBurnIx(item.pubkey, item.mint, userPubkey, rawAmt, item.programId));
              }
            } catch (amtErr) {
              console.warn('Amount parse error for', item.id, '— skipping Burn, will just Close:', amtErr.message);
            }
            tx.add(createCloseAccountIx(item.pubkey, userPubkey, userPubkey, item.programId));
          }
        }

        // Fix 4: Net rent base for fee calculation — subtract compute budget overhead (~5000 lamports)
        const TX_GAS_ESTIMATE = 5000;
        const netRentBase = Math.max(0, batchRent - TX_GAS_ESTIMATE);
        const feeLamports = Math.floor(netRentBase * (feePct / 100));
        // Note: CloseAccount instructions execute BEFORE this transfer in the same atomic tx,
        // so batchRent is already credited to userPubkey when SystemProgram.transfer runs.
        const canAffordFee = (currentBalance + batchRent) >= (feeLamports + 45000);
        const incomingRef = getIncomingRef();

        if (feeWalletPubkey && !feeWalletPubkey.equals(userPubkey) && isMainnet && canAffordFee && feeLamports > 0) {
          tx.add(solanaWeb3.SystemProgram.transfer({
            fromPubkey: userPubkey,
            toPubkey: feeWalletPubkey,
            lamports: feeLamports
          }));
          if (incomingRef) {
            tx.add(buildRefMemoIx(myRefCode || userPubkey.toBase58().slice(0, 7), userPubkey, incomingRef));
          }
        }

        const { blockhash } = await connection.getLatestBlockhash('confirmed');
        tx.recentBlockhash = blockhash;
        tx.feePayer = userPubkey;

        // Dynamic MTU safety check: ensure wire size never exceeds 1200 bytes (Solana MTU max 1232)
        try {
          const wireMsg = tx.serializeMessage();
          const estWireBytes = 1 + 64 + wireMsg.length;
          console.log(`[Batch ${batchNum}/${batches.length}] Estimated wire size: ${estWireBytes} / 1232 bytes (${verifiedBatch.length} items)`);
          if (estWireBytes > 1200 && verifiedBatch.length > 1) {
            console.warn(`[Batch wire size (${estWireBytes} bytes) exceeds safe threshold! Splitting batch dynamically...]`);
            const splitPoint = Math.ceil(verifiedBatch.length / 2);
            const keepItems = verifiedBatch.slice(0, splitPoint);
            const deferredItems = verifiedBatch.slice(splitPoint);
            batches.splice(i + 1, 0, deferredItems);
            verifiedBatch.length = 0;
            verifiedBatch.push(...keepItems);

            batchRent = 0;
            const txRebuilt = new solanaWeb3.Transaction();
            txRebuilt.add(solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({ units: cuUnits }));
            txRebuilt.add(solanaWeb3.ComputeBudgetProgram.setComputeUnitPrice({
              microLamports: cuMicroLamports
            }));
            for (const item of keepItems) {
              batchRent += (item.lamports || 2039280);
              if (item.type === 'domain') {
                txRebuilt.add(createDeleteNameRegistryIx(item.pubkey || item.id, userPubkey, userPubkey));
              } else if (item.type === 'nft') {
                const isT22 = String(item.programId || '').includes('Tokenz') || (item.program === 'Token-2022');
                const hasBal = item.amount && String(item.amount) !== '0' && BigInt(String(item.amount || '0')) > 0n;
                if (!isT22 && hasBal) {
                  txRebuilt.add(createBurnIx(item.pubkey, item.mint, userPubkey, String(item.amount || '1'), item.programId));
                }
                txRebuilt.add(createCloseAccountIx(item.pubkey, userPubkey, userPubkey, item.programId));
              } else if (item.type === 'account') {
                txRebuilt.add(createCloseAccountIx(item.pubkey, userPubkey, userPubkey, item.programId));
              } else {
                const rawAmt = String(item.amount || '0');
                if (rawAmt && BigInt(rawAmt) > 0n) {
                  txRebuilt.add(createBurnIx(item.pubkey, item.mint, userPubkey, rawAmt, item.programId));
                }
                txRebuilt.add(createCloseAccountIx(item.pubkey, userPubkey, userPubkey, item.programId));
              }
            }
            const splitNetBase = Math.max(0, batchRent - TX_GAS_ESTIMATE);
            const splitFee = Math.floor(splitNetBase * (feePct / 100));
            if (feeWalletPubkey && !feeWalletPubkey.equals(userPubkey) && isMainnet && (currentBalance + batchRent) >= (splitFee + 45000) && splitFee > 0) {
              txRebuilt.add(solanaWeb3.SystemProgram.transfer({
                fromPubkey: userPubkey,
                toPubkey: feeWalletPubkey,
                lamports: splitFee
              }));
              if (incomingRef) {
                txRebuilt.add(buildRefMemoIx(myRefCode || userPubkey.toBase58().slice(0, 7), userPubkey, incomingRef));
              }
            }
            txRebuilt.recentBlockhash = blockhash;
            txRebuilt.feePayer = userPubkey;
            tx = txRebuilt;
          }
        } catch (sizeErr) {
          console.warn('Wire size check warning:', sizeErr.message);
        }

        // Pre-flight simulation — advisory only, non-blocking on production.
        // Self-healing: if the fee transfer or frozen account causes simulation to fail, rebuild and retry.
        try {
          const simRes = await Promise.race([
            connection.simulateTransaction(tx),
            new Promise((_, rej) => setTimeout(() => rej(new Error('sim_timeout')), 6000))
          ]);
          if (simRes.value?.err) {
            console.warn(`Burn simulation warning for batch ${batchNum}:`, simRes.value.err, simRes.value.logs);
            const logsStr = (simRes.value.logs || []).join('\n');
            const hasFeeIx = feeWalletPubkey && tx.instructions.some(ix => ix.programId.equals(solanaWeb3.SystemProgram.programId) && ix.data.length > 0);
            
            // Self-heal 1: Remove fee if fee causes failure
            if (hasFeeIx) {
              const txNoFee = new solanaWeb3.Transaction();
              tx.instructions.forEach(ix => {
                if (!ix.programId.equals(solanaWeb3.SystemProgram.programId) || ix.data.length === 0) {
                  txNoFee.add(ix);
                }
              });
              txNoFee.recentBlockhash = blockhash;
              txNoFee.feePayer = userPubkey;
              try {
                const simNoFee = await connection.simulateTransaction(txNoFee);
                if (!simNoFee.value?.err) {
                  console.log('Burn simulation self-healed by removing fee transfer.');
                  tx = txNoFee;
                }
              } catch (e) {}
            }

            // Self-heal 2: If frozen by Metaplex/Token-2022, rebuild with CloseAccount only
            if (logsStr.includes('0x11') || logsStr.includes('frozen') || logsStr.includes('AccountFrozen')) {
              console.log('Burn simulation detected frozen token account — self-healing with CloseAccount only...');
              const txCloseOnly = new solanaWeb3.Transaction();
              txCloseOnly.add(solanaWeb3.ComputeBudgetProgram.setComputeUnitLimit({ units: 500000 }));
              verifiedBatch.forEach(itm => {
                txCloseOnly.add(createCloseAccountIx(itm.pubkey, userPubkey, userPubkey, itm.programId));
              });
              txCloseOnly.recentBlockhash = blockhash;
              txCloseOnly.feePayer = userPubkey;
              try {
                const simClose = await connection.simulateTransaction(txCloseOnly);
                if (!simClose.value?.err) {
                  tx = txCloseOnly;
                }
              } catch (e) {}
            }
          }
        } catch (simErr) {
          // Timeout or network error — just log and proceed to wallet signing
          console.warn(`[Burn pre-sim skipped (batch ${batchNum})]:`, simErr.message);
        }

        // If user started with 0 SOL and this batch is gasless, add reimbursement transfer
        const burnReimburseLamports = Math.max(sponsorInfo?.reimbursementLamports || 10000, 15000);
        if (useGaslessForThisBatch) {
          const sponsorPk = ensurePk(sponsorInfo.sponsorPublicKey);
          tx.add(solanaWeb3.SystemProgram.transfer({
            fromPubkey: userPubkey,
            toPubkey: sponsorPk,
            lamports: burnReimburseLamports
          }));
        }

        // Sign and broadcast
        const { signature: sigStr } = await signAndBroadcastTx(
          tx,
          userPubkey,
          batchNum,
          count,
          'burn',
          { isGasless: useGaslessForThisBatch, sponsorPublicKey: sponsorInfo?.sponsorPublicKey }
        );

        completed++;
        totalLamportsReclaimed += batchRent;
        // Fix 5: Track net-to-user separately (what user actually gains after fee and gas)
        const activeFeeLamports = Math.floor(Math.max(0, batchRent - TX_GAS_ESTIMATE) * (feePct / 100));
        const netToUser = batchRent - (canAffordFee ? activeFeeLamports : 0) - (useGaslessForThisBatch ? burnReimburseLamports : TX_GAS_ESTIMATE);
        totalLamportsToUser += Math.max(0, netToUser);
        // Fix 6: Subtract tx gas from speculative balance for accurate multi-batch fee checks
        currentBalance += netToUser;
        setExecProgress(Math.round((completed / batches.length) * 100));

        sound.playBatchSuccess();
        setTxLogs(prev => [
          ...prev,
          {
            type: 'success',
            message: `Batch ${batchNum}: Incinerated ${count} ${assetLabel}${count === 1 ? '' : 's'}`,
            signature: sigStr
          }
        ]);

        // Remove from state immediately
        const burnedIds = new Set(batch.map(a => a.id));
        setTokenAccounts(prev => prev.filter(a => !burnedIds.has(a.id)));
        setLpAccounts(prev => prev.filter(a => !burnedIds.has(a.id)));
        setUnknownAccounts(prev => prev.filter(a => !burnedIds.has(a.id)));
        setNftAccounts(prev => prev.filter(a => !burnedIds.has(a.id)));
        setDomainAccounts(prev => prev.filter(a => !burnedIds.has(a.id)));
        setSelectedIds(prev => {
          const next = new Set(prev);
          batch.forEach(a => next.delete(a.id));
          return next;
        });

      } catch (err) {
        console.error(`Batch ${batchNum} burn error:`, err);
        sound.playError();

        let displayError = err.message || 'Cancelled';
        if (displayError.includes('User rejected') || displayError.includes('cancelled') || err.code === 4001) {
          displayError = 'Transaction was cancelled in your wallet.';
        } else if (displayError.includes('too large') || displayError.includes('1232')) {
          displayError = 'Transaction exceeded Solana packet limit (1232 bytes). Batch size automatically capped at 5 items.';
        } else if (displayError.includes('Unexpected error') || err.code === -32603) {
          displayError = 'Wallet simulation was rejected. Please ensure your wallet has ~0.0001 SOL for network gas and retry.';
        }

        setTxLogs(prev => [
          ...prev,
          {
            type: 'error',
            message: `Batch ${batchNum} failed: ${displayError}`
          }
        ]);
        break;
      }
    }

    // Fix 5: Show net SOL received by user (after fee deduction and gas), not gross batchRent
    const solNetToUser = (totalLamportsToUser / 1e9).toFixed(4);
    if (completed > 0) {
      sound.playFinalSuccess();
      trackAdEvent('BurnSuccess', {
        solAmount: Number(solNetToUser),
        itemCount: targetsToBurn.length,
        assetType
      });
      setExecStatusText(
        isCnftBurn
          ? `PURGED ${completed} cNFT${completed > 1 ? 's' : ''}!`
          : `INCINERATED & RECLAIMED +${solNetToUser} SOL!`
      );
      setExecSubText(
        isCnftBurn
          ? 'Compressed spam NFTs permanently removed from wallet gallery.'
          : 'Assets incinerated and rent deposits returned to your wallet.'
      );
      setSuccessSol(solNetToUser);
      setSuccessItemCount(targetsToBurn.length);
      setIsFinished(true);

      // Register processed IDs so the re-scan filters out stale RPC data.
      targetsToBurn.forEach(a => recentlyProcessedIds.current.add(a.id));
      if (processedIdsExpiry.current) clearTimeout(processedIdsExpiry.current);
      processedIdsExpiry.current = setTimeout(() => {
        recentlyProcessedIds.current = new Set();
      }, 10000);

      setTimeout(() => {
        setExecModalOpen(false);
        setShowSuccess(true);
        // Delay the re-scan by 3s to let the Solana RPC settle
        setTimeout(() => scanWallet(), 3000);
      }, 1500);
    } else {
      sound.playError();
      setExecStatusText('TRANSACTION CANCELLED');
      setExecSubText('No assets were burned.');
      setIsFinished(true);
    }
  };

  const getSubHeaderTitle = () => {
    if (currentNav === 'rewards') return 'REWARDS & REFERRALS';
    if (currentNav === 'tools') return 'TOOLS & CLEANERS';
    if (currentNav === 'docs') return 'DOCUMENTATION & LEGAL';
    if (currentMode === 'dev') return 'DEVELOPER LP & STORAGE CLEANER';
    return currentMode === 'pro' ? 'ADVANCED CLEANER' : 'RECLAIM SOL';
  };

  const handleModeChange = (mode) => {
    sound.playModeSwitch();
    setCurrentMode(mode);
    if (mode === 'dev') {
      setCurrentNav('reclaim');
      setProTab('lp');
    }
  };

  const handleNavChange = (nav, sub) => {
    sound.playModeSwitch();
    setCurrentNav(nav);
    if (nav === 'tools') {
      if (sub) setToolsTab(sub);
      else setToolsTab('all');
    }
    if (nav === 'docs' && sub) {
      setDocsSection(sub);
    }
  };

  return (
    <>
      <Header currentNav={currentNav} onNavChange={handleNavChange} onOpenShareCard={() => setShowShareCard(true)} myRefLink={myRefLink} myRefCode={myRefCode} />


      {/* SubHeader is hidden in docs, rewards, and root 1-click view */}
      {currentNav !== 'docs' && currentNav !== 'rewards' && (currentNav !== 'reclaim' || currentMode !== 'fun') && (
        <SubHeader
          title={getSubHeaderTitle()}
          onBack={() => {
            if (currentNav === 'tools' || currentNav === 'rewards') {
              setCurrentNav('reclaim');
            } else if (currentMode === 'pro' || currentMode === 'dev') {
              setCurrentMode('fun');
            } else {
              setCurrentNav('reclaim');
            }
          }}
        />
      )}

      <main className="si-main">
        {currentNav === 'docs' ? (
          <DocsView
            initialSection={docsSection}
            onBack={() => setCurrentNav('reclaim')}
          />
        ) : currentNav === 'rewards' ? (
          <RewardsView
            onBack={() => setCurrentNav('reclaim')}
            solPriceUsd={solPriceUsd}
            onRefCodeChange={() => setRefVersion(v => v + 1)}
          />
        ) : currentNav === 'tools' ? (
          <ToolsView
            initialTab={toolsTab}
            onLaunchClaim={() => { setCurrentNav('reclaim'); setCurrentMode('fun'); }}
            onLaunchBurner={() => {
              setCurrentNav('reclaim');
              setCurrentMode('pro');
              setProTab('tokens');
              setSelectedIds(new Set());
            }}
            onOpenRewards={() => setCurrentNav('rewards')}
            onReScan={scanWallet}
            onInspectWallet={(addr) => {
              try {
                if (connectReadOnlyAddress) connectReadOnlyAddress(addr);
                setCurrentNav('reclaim');
                setCurrentMode('fun');
              } catch {}
            }}
            tokens={tokenAccounts}
            solPriceUsd={solPriceUsd}
            onOpenDocs={handleOpenDocs}
          />
        ) : currentMode === 'fun' ? (
          <FunMode
            accounts={accounts}
            solPriceUsd={solPriceUsd}
            feePercent={CONFIG.SERVICE_FEE_PERCENT}
            isScanning={isScanning}
            gaslessAvailable={gaslessAvailable}
            onClaim={handleClaim}
            onReScan={scanWallet}
            auditAddress={auditAddress}
            auditResult={auditResult}
            auditLoading={auditLoading}
            auditError={auditError}
            onAuditAddressChange={setAuditAddress}
            onRunAudit={runQuickAudit}
            onConnectWallet={openModal}
            onOpenMultiWallet={() => {
              setCurrentNav('tools');
              setToolsTab('multi-wallet');
            }}
            onSwitchToPro={() => {
              setCurrentNav('reclaim');
              setCurrentMode('pro');
              setProTab('tokens');
              setSelectedIds(new Set());
            }}
          />
        ) : (
          <ProMode
            key={proSearchTerm || 'default'}
            accounts={accounts}
            tokens={tokenAccounts}
            lpTokens={lpAccounts}
            unknownTokens={unknownAccounts}
            nfts={nftAccounts}
            domains={domainAccounts}
            cnfts={cnftAccounts}
            selectedIds={selectedIds}
            solPriceUsd={solPriceUsd}
            feePercent={CONFIG.SERVICE_FEE_PERCENT}
            proTab={proTab}
            isDevMode={currentMode === 'dev'}
            initialSearchTerm={proSearchTerm}
            onToggleNetwork={() => setActiveNetwork(activeNetwork === 'mainnet' ? 'devnet' : 'mainnet')}
            onProTabChange={setProTab}
            onToggleAccount={toggleAccount}
            onSelectItems={selectItems}
            onDeselectItems={deselectItems}
            onClaim={handleClaim}
            onBurn={handleBurn}
            onReScan={scanWallet}
          />
        )}
      </main>

      <Footer
        currentMode={currentMode}
        onModeChange={handleModeChange}
        onOpenDocs={handleOpenDocs}
      />

      <WalletModal />

      <ExecutionModal
        isOpen={execModalOpen}
        actionType={execActionType}
        assetType={execAssetType}
        progress={execProgress}
        statusText={execStatusText}
        subText={execSubText}
        txLogs={txLogs}
        isFinished={isFinished}
        onClose={() => {
          setExecModalOpen(false);
          if (isFinished && execProgress === 100) setShowSuccess(true);
          scanWallet();
        }}
      />

      {showSuccess && (
        <SuccessOverlay
          solAmount={successSol}
          itemCount={successItemCount}
          solPriceUsd={solPriceUsd}
          myRefLink={myRefLink}
          onClose={() => setShowSuccess(false)}
          onOpenShare={() => {
            setShowSuccess(false);
            setShowShareCard(true);
          }}
          onBurnTokens={() => {
            setShowSuccess(false);
            setCurrentNav('reclaim');
            setCurrentMode('pro');
            setProTab('tokens');
            setSelectedIds(new Set());
          }}
        />
      )}

      <ShareCardModal
        isOpen={showShareCard}
        onClose={() => setShowShareCard(false)}
        solAmount={successSol}
        itemCount={successItemCount}
        solPriceUsd={solPriceUsd}
        refCode={myRefCode}
        onBurnTokens={tokenAccounts.length > 0 ? () => {
          setShowShareCard(false);
          setCurrentNav('reclaim');
          setCurrentMode('pro');
          setProTab('tokens');
          setSelectedIds(new Set());
        } : undefined}
      />
    </>
  );
}

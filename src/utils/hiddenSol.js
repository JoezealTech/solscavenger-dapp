import * as solanaWeb3 from '@solana/web3.js';
import { fetchDexOpenOrdersAccounts } from './dexAccounts';

export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
const TOKEN_PROGRAM_ID = new solanaWeb3.PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new solanaWeb3.PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

const MAX_U64_STR = '18446744073709551615';

export const JUPITER_PROGRAMS = [
  {
    name: 'Jupiter Limit Order v2',
    programId: new solanaWeb3.PublicKey('j1o2qRpjcyUwEvwtcfhEQefh773ZgjxcVRry7LDqg5X'),
    ownerOffset: 8,
    manageUrl: 'https://jup.ag/limit'
  },
  {
    name: 'Jupiter Limit Order v1',
    programId: new solanaWeb3.PublicKey('jupoNjAxXgZ4rjzxzPMP4oxduvQsQtZzyknqvzYNrNu'),
    ownerOffset: 8,
    manageUrl: 'https://jup.ag/limit'
  },
  {
    name: 'Jupiter DCA',
    programId: new solanaWeb3.PublicKey('DCA265Vj8a9CEuX1eb1LWRnDT7uK6q1xMipnNyatn23M'),
    ownerOffset: 8,
    manageUrl: 'https://jup.ag/dca'
  }
];

const ensurePk = (key) => {
  if (!key) return null;
  if (key instanceof solanaWeb3.PublicKey) return key;
  if (typeof key === 'object' && key.toBase58) return new solanaWeb3.PublicKey(key.toBase58());
  return new solanaWeb3.PublicKey(String(key));
};

/**
 * Builds the official native Solana StakeProgram.withdraw instruction.
 * Withdrawing 100% of lamports atomically closes the deactivated/idle stake account.
 */
export function createWithdrawStakeIx(stakePubkey, ownerPubkey, lamports) {
  const stake = ensurePk(stakePubkey);
  const owner = ensurePk(ownerPubkey);
  const tx = solanaWeb3.StakeProgram.withdraw({
    stakePubkey: stake,
    authorizedPubkey: owner,
    toPubkey: owner,
    lamports: Number(lamports)
  });
  return tx.instructions[0];
}

/**
 * Scans native Solana Stake accounts (idle or fully deactivated) and open/expired Jupiter
 * Limit Order & DCA accounts owned by the wallet.
 */
export async function fetchHiddenStakeAndJupiterAccounts(connection, ownerPublicKey) {
  const owner = ensurePk(ownerPublicKey);
  if (!connection || !owner) return { stakeAccounts: [], jupiterAccounts: [] };

  const ownerStr = owner.toBase58();
  const nowSec = Math.floor(Date.now() / 1000);

  const [epochInfo, rawStakes, jupResults] = await Promise.all([
    connection.getEpochInfo('confirmed').catch(() => ({ epoch: 999999 })),
    connection.getParsedProgramAccounts(solanaWeb3.StakeProgram.programId, {
      filters: [
        { dataSize: 200 },
        { memcmp: { offset: 44, bytes: ownerStr } }
      ]
    }).catch(() => []),
    Promise.all(
      JUPITER_PROGRAMS.map(async (jp) => {
        try {
          const accs = await connection.getProgramAccounts(jp.programId, {
            dataSlice: { offset: 0, length: 8 },
            filters: [{ memcmp: { offset: jp.ownerOffset, bytes: ownerStr } }]
          });
          return (accs || []).map((a) => ({
            id: `jup:${a.pubkey.toBase58()}`,
            pubkey: a.pubkey,
            accountPubkey: a.pubkey,
            type: 'jupiter_order',
            isJupiterOrder: true,
            requiresExternalAction: true,
            program: jp.name,
            name: jp.name,
            manageUrl: jp.manageUrl,
            mint: a.pubkey.toBase58(),
            lamports: a.account.lamports || 3000000,
            solRent: (a.account.lamports || 3000000) / solanaWeb3.LAMPORTS_PER_SOL
          }));
        } catch {
          return [];
        }
      })
    )
  ]);

  const currentEpoch = Number(epochInfo?.epoch || 0);
  const stakeAccounts = [];

  for (const item of (rawStakes || [])) {
    try {
      const parsed = item?.account?.data?.parsed;
      const stakeType = parsed?.type;
      const info = parsed?.info;
      const lockup = info?.meta?.lockup || {};
      const lockupActive =
        (Number(lockup.unixTimestamp || 0) > nowSec) ||
        (Number(lockup.epoch || 0) > currentEpoch);
      if (lockupActive) continue;

      let withdrawable = false;
      let statusLabel = 'IDLE STAKE';

      if (stakeType === 'initialized') {
        withdrawable = true;
        statusLabel = 'IDLE STAKE';
      } else if (stakeType === 'delegated') {
        const deactEpoch = String(info?.stake?.delegation?.deactivationEpoch || MAX_U64_STR);
        if (deactEpoch !== MAX_U64_STR && Number(deactEpoch) < currentEpoch) {
          withdrawable = true;
          statusLabel = 'DEACTIVATED STAKE';
        }
      }

      const lamports = Number(item?.account?.lamports || 0);
      if (withdrawable && lamports > 5000) {
        stakeAccounts.push({
          id: `stake:${item.pubkey.toBase58()}`,
          pubkey: item.pubkey,
          accountPubkey: item.pubkey,
          mint: item.pubkey.toBase58(),
          type: 'stake',
          isStake: true,
          zeroFee: true,
          name: statusLabel,
          program: 'Solana Native Stake',
          lamports,
          solRent: lamports / solanaWeb3.LAMPORTS_PER_SOL
        });
      }
    } catch {
      // ignore malformed stake account
    }
  }

  const jupiterAccounts = jupResults.flat();
  return { stakeAccounts, jupiterAccounts };
}

/**
 * Complete read-only Hidden SOL audit for a single wallet (used by Multi-Wallet Portfolio Scanner).
 * Checks: Empty Accounts, 2026 Excess Rent, Stuck wSOL, OpenBook/Serum Mega-Rent,
 * Idle/Deactivated Native Stake, Jupiter Limit/DCA orders, and Active Delegate Approvals.
 */
export async function scanSingleWalletPortfolio(connection, addressStr, minSplRent = 754475, solPriceUsd = 145) {
  const pk = new solanaWeb3.PublicKey(addressStr.trim());

  const [balRes, splRes, t22Res, dexAccounts, hiddenRes] = await Promise.all([
    connection.getBalance(pk, 'confirmed').catch(() => 0),
    connection.getParsedTokenAccountsByOwner(pk, { programId: TOKEN_PROGRAM_ID }).catch(() => ({ value: [] })),
    connection.getParsedTokenAccountsByOwner(pk, { programId: TOKEN_2022_PROGRAM_ID }).catch(() => ({ value: [] })),
    fetchDexOpenOrdersAccounts(connection, pk).catch(() => []),
    fetchHiddenStakeAndJupiterAccounts(connection, pk).catch(() => ({ stakeAccounts: [], jupiterAccounts: [] }))
  ]);

  let emptyCount = 0;
  let emptyLamports = 0;
  let excessRentCount = 0;
  let excessRentLamports = 0;
  let wsolCount = 0;
  let wsolLamports = 0;
  let approvalCount = 0;

  const allTokenAccounts = [...(splRes?.value || []), ...(t22Res?.value || [])];

  for (const item of allTokenAccounts) {
    const info = item?.account?.data?.parsed?.info;
    if (!info) continue;
    const isFrozen = info.state === 'frozen';
    const isNative = Boolean(info.isNative) || info.mint === WSOL_MINT;
    const rawAmount = String(info.tokenAmount?.amount || '0');
    const lamports = Number(item?.account?.lamports || minSplRent);
    const space = Number(item?.account?.space || item?.account?.data?.space || 165);

    if (info.delegate && Number(info?.delegatedAmount?.amount || 0) > 0) {
      approvalCount += 1;
    }

    if (isFrozen) continue;

    if (isNative && lamports > 0) {
      wsolCount += 1;
      wsolLamports += lamports;
      continue;
    }

    if (rawAmount === '0') {
      if (info.closeAuthority && info.closeAuthority !== pk.toBase58()) continue;
      emptyCount += 1;
      emptyLamports += lamports;
    } else if (space === 165 && (lamports - minSplRent) >= 10000) {
      excessRentCount += 1;
      excessRentLamports += (lamports - minSplRent);
    }
  }

  const claimableDex = (dexAccounts || []).filter((d) => !d.hasOpenOrders);
  const dexCount = claimableDex.length;
  const dexLamports = claimableDex.reduce((s, d) => s + Number(d.lamports || 0), 0);

  const stakeCount = (hiddenRes.stakeAccounts || []).length;
  const stakeLamports = (hiddenRes.stakeAccounts || []).reduce((s, a) => s + Number(a.lamports || 0), 0);

  const jupiterCount = (hiddenRes.jupiterAccounts || []).length;
  const jupiterLamports = (hiddenRes.jupiterAccounts || []).reduce((s, a) => s + Number(a.lamports || 0), 0);

  const totalReclaimLamports = emptyLamports + excessRentLamports + wsolLamports + dexLamports + stakeLamports;
  const totalReclaimSol = totalReclaimLamports / solanaWeb3.LAMPORTS_PER_SOL;
  const totalReclaimUsd = totalReclaimSol * (solPriceUsd || 145);

  return {
    address: pk.toBase58(),
    solBalance: Number(balRes || 0) / solanaWeb3.LAMPORTS_PER_SOL,
    totalTokenAccounts: allTokenAccounts.length,
    emptyCount,
    emptySol: emptyLamports / solanaWeb3.LAMPORTS_PER_SOL,
    excessRentCount,
    excessRentSol: excessRentLamports / solanaWeb3.LAMPORTS_PER_SOL,
    wsolCount,
    wsolSol: wsolLamports / solanaWeb3.LAMPORTS_PER_SOL,
    dexCount,
    dexSol: dexLamports / solanaWeb3.LAMPORTS_PER_SOL,
    stakeCount,
    stakeSol: stakeLamports / solanaWeb3.LAMPORTS_PER_SOL,
    jupiterCount,
    jupiterSol: jupiterLamports / solanaWeb3.LAMPORTS_PER_SOL,
    approvalCount,
    totalReclaimSol,
    totalReclaimUsd
  };
}

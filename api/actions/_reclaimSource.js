/**
 * Solana Actions / Blinks Endpoint (/api/actions/reclaim)
 * Enables interactive 1-click "Reclaim Trapped SOL" cards directly inside X / Twitter feeds
 * for Phantom, Backpack, Solflare, and Dialect Blinks users.
 */

import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction
} from '@solana/web3.js';

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const MAINNET_CAIP2 = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const MAX_ACCOUNTS_PER_BLINK_TX = 10;

function setActionHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids'
  );
  res.setHeader('Access-Control-Expose-Headers', 'X-Action-Version, X-Blockchain-Ids');
  res.setHeader('X-Action-Version', '2.2');
  res.setHeader('X-Blockchain-Ids', MAINNET_CAIP2);
}

function createCloseAccountIx(accountPubkey, destinationPubkey, ownerPubkey, programId) {
  return new TransactionInstruction({
    keys: [
      { pubkey: accountPubkey, isSigner: false, isWritable: true },
      { pubkey: destinationPubkey, isSigner: false, isWritable: true },
      { pubkey: ownerPubkey, isSigner: true, isWritable: false }
    ],
    programId,
    data: new Uint8Array([9]) // Opcode 9 = CloseAccount
  });
}

function createWithdrawExcessLamportsIx(accountPubkey, destinationPubkey, ownerPubkey, programId) {
  return new TransactionInstruction({
    keys: [
      { pubkey: accountPubkey, isSigner: false, isWritable: true },
      { pubkey: destinationPubkey, isSigner: false, isWritable: true },
      { pubkey: ownerPubkey, isSigner: true, isWritable: false }
    ],
    programId,
    data: new Uint8Array([38]) // Opcode 38 = WithdrawExcessLamports
  });
}

function getRpcConnection() {
  const rpcUrl =
    process.env.RPC_MAINNET ||
    process.env.VITE_RPC_MAINNET ||
    'https://api.mainnet-beta.solana.com';
  return new Connection(rpcUrl, 'confirmed');
}

function getFeeConfig() {
  const walletStr = (process.env.VITE_FEE_WALLET || process.env.FEE_WALLET || '').trim();
  const rawPct = process.env.VITE_FEE_PERCENT ?? process.env.FEE_PERCENT ?? '20';
  const pct = Number.isFinite(Number(rawPct)) ? Math.max(0, Math.min(50, Number(rawPct))) : 20;
  let feeWallet = null;
  if (walletStr && pct > 0) {
    try { feeWallet = new PublicKey(walletStr); } catch {}
  }
  return { feeWallet, pct };
}

export default async function handler(req, res) {
  setActionHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const baseUrl = 'https://solscavenger.com';
  const { feeWallet, pct } = getFeeConfig();

  if (req.method === 'GET') {
    return res.status(200).json({
      type: 'action',
      icon: `${baseUrl}/android-chrome-512x512.png`,
      title: 'SolScavenger — Reclaim Trapped SOL Rent',
      description:
        `Scan your wallet for empty SPL & Token-2022 token accounts and reclaim your locked ~0.00204 SOL storage deposits in 1 click. Non-custodial (${100 - pct}% net to your wallet, ${pct}% protocol fee).`,
      label: 'Reclaim Trapped SOL',
      links: {
        actions: [
          {
            type: 'transaction',
            label: 'Scan & Reclaim Empty Accounts',
            href: '/api/actions/reclaim'
          }
        ]
      }
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed.' });
  }

  try {
    const accountStr = req.body?.account;
    if (!accountStr || typeof accountStr !== 'string') {
      return res.status(400).json({ message: 'Missing wallet account public key in request body.' });
    }

    let userPubkey;
    try {
      userPubkey = new PublicKey(accountStr.trim());
    } catch {
      return res.status(400).json({ message: 'Invalid Solana wallet public key.' });
    }

    const connection = getRpcConnection();
    const [splRes, t22Res, minSplRent] = await Promise.all([
      connection.getParsedTokenAccountsByOwner(userPubkey, { programId: TOKEN_PROGRAM_ID }).catch(() => ({ value: [] })),
      connection.getParsedTokenAccountsByOwner(userPubkey, { programId: TOKEN_2022_PROGRAM_ID }).catch(() => ({ value: [] })),
      connection.getMinimumBalanceForRentExemption(165).catch(() => 754475)
    ]);

    const WSOL_MINT = 'So11111111111111111111111111111111111111112';
    const reclaimItems = [];
    const collectReclaim = (items, programId) => {
      for (const item of items || []) {
        const info = item.account?.data?.parsed?.info;
        if (!info) continue;
        if (info.state === 'frozen') continue;
        const rawAmount = String(info.tokenAmount?.amount || '0');
        const lamports = item.account.lamports || minSplRent;
        const space = Number(item.account?.space || item.account?.data?.space || 165);
        const isNative = Boolean(info.isNative) || info.mint === WSOL_MINT;

        if (rawAmount === '0') {
          if (info.closeAuthority && info.closeAuthority !== userPubkey.toBase58()) continue;
          reclaimItems.push({
            kind: 'close',
            pubkey: item.pubkey,
            lamports,
            programId
          });
        } else if (!isNative && space === 165 && (lamports - minSplRent) >= 10000) {
          reclaimItems.push({
            kind: 'excess',
            pubkey: item.pubkey,
            lamports: lamports - minSplRent,
            programId
          });
        }
      }
    };

    collectReclaim(splRes.value, TOKEN_PROGRAM_ID);
    collectReclaim(t22Res.value, TOKEN_2022_PROGRAM_ID);

    if (reclaimItems.length === 0) {
      return res.status(400).json({
        message:
          'No empty accounts or excess rent refunds found! Visit https://solscavenger.com to check OpenBook/Serum auto-settle (~0.0234 SOL), dust tokens, or spam burns.'
      });
    }

    const batch = reclaimItems.slice(0, MAX_ACCOUNTS_PER_BLINK_TX);
    const tx = new Transaction();
    let batchLamports = 0;

    for (const acc of batch) {
      batchLamports += acc.lamports;
      if (acc.kind === 'excess') {
        tx.add(createWithdrawExcessLamportsIx(acc.pubkey, userPubkey, userPubkey, acc.programId));
      } else {
        tx.add(createCloseAccountIx(acc.pubkey, userPubkey, userPubkey, acc.programId));
      }
    }

    let feeLamports = 0;
    if (feeWallet && !feeWallet.equals(userPubkey) && pct > 0) {
      feeLamports = Math.floor(Math.max(0, batchLamports - 5000) * (pct / 100));
      if (feeLamports > 0) {
        tx.add(SystemProgram.transfer({
          fromPubkey: userPubkey,
          toPubkey: feeWallet,
          lamports: feeLamports
        }));
      }
    }

    const { blockhash } = await connection.getLatestBlockhash('confirmed');
    tx.recentBlockhash = blockhash;
    tx.feePayer = userPubkey;

    const serialized = Buffer.from(
      tx.serialize({ requireAllSignatures: false, verifySignatures: false })
    ).toString('base64');

    const netSol = (Math.max(0, batchLamports - feeLamports - 5000) / 1e9).toFixed(4);
    const remaining = reclaimItems.length - batch.length;
    const extraNote = remaining > 0 ? ` (${remaining} more available at solscavenger.com)` : '';

    return res.status(200).json({
      type: 'transaction',
      transaction: serialized,
      message: `Reclaiming rent from ${batch.length} ${batch.length === 1 ? 'account' : 'accounts'} — +${netSol} SOL net to your wallet${pct > 0 ? ` (${pct}% protocol fee)` : ''}${extraNote}.`
    });
  } catch (err) {
    console.error('[Blink /api/actions/reclaim] Error:', err);
    return res.status(500).json({
      message: err?.message || 'Could not build rent reclaim transaction. Please try at https://solscavenger.com.'
    });
  }
}

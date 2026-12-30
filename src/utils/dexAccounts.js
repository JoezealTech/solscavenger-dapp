import * as solanaWeb3 from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction
} from '@solana/spl-token';
import { CONFIG } from '../config';

const FALLBACK_RPC_URL = CONFIG.RPC_ENDPOINTS?.mainnet || 'https://api.mainnet-beta.solana.com';
const TOKEN_PROGRAM_ID = new solanaWeb3.PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

// Complete list of known Serum & OpenBook DEX Program IDs on Solana
// Each OpenOrders account locks ~0.02336 SOL (3228 bytes) in rent deposit
export const DEX_PROGRAMS = [
  {
    name: 'OpenBook DEX v1',
    // Community fork of Serum v3 — most widely used open orders on Solana
    programId: new solanaWeb3.PublicKey('srmqPvymJeFKQ4zGQed1GFppgkRHL9kaELCbyksJtPX'),
    type: 'serum_v3',
    ownerOffset: 45,
    marketOffset: 13
  },
  {
    name: 'Serum DEX v3',
    // Original Serum v3 — accounts still exist across thousands of trader wallets
    programId: new solanaWeb3.PublicKey('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin'),
    type: 'serum_v3',
    ownerOffset: 45,
    marketOffset: 13
  },
  {
    name: 'Serum DEX v2',
    // Serum v2 deployment
    programId: new solanaWeb3.PublicKey('EUqojwWA2rd19FZrzeBncJsm38Jm1hEhE3zsmX3bRc2o'),
    type: 'serum_v3',
    ownerOffset: 45,
    marketOffset: 13
  },
  {
    name: 'Serum DEX v1',
    // Serum v1 deployment
    programId: new solanaWeb3.PublicKey('BJ3jrUzddfuSrZHXSCxMUUQsjKEyLmuuyZebkcaFp2fg'),
    type: 'serum_v3',
    ownerOffset: 45,
    marketOffset: 13
  },
  {
    name: 'Serum DEX v1 (alt)',
    // Serum v1 alternate deployment
    programId: new solanaWeb3.PublicKey('4ckmDgGdxQoPDLUkDT3vHgSAkzA3QRdNq5ywwY4sUSJn'),
    type: 'serum_v3',
    ownerOffset: 45,
    marketOffset: 13
  },
  {
    name: 'OpenBook DEX v2',
    // OpenBook v2 Anchor program (newer architecture)
    programId: new solanaWeb3.PublicKey('opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb'),
    type: 'openbook_v2',
    ownerOffset: 8,
    marketOffset: 40
  }
];

const ensurePk = (key) => {
  if (!key) return null;
  if (key instanceof solanaWeb3.PublicKey) return key;
  if (typeof key === 'object' && key.toBase58) return new solanaWeb3.PublicKey(key.toBase58());
  return new solanaWeb3.PublicKey(String(key));
};

/**
 * Safely decode account data whether it arrives as:
 * - A Buffer / Uint8Array (from getProgramAccounts with dataSlice on Helius/QuickNode)
 * - A [base64string, 'base64'] tuple (from raw JSON-RPC fallback)
 * - A plain base64 string
 */
function decodeAccountData(data) {
  if (!data) return null;
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array) return Buffer.from(data);
  if (Array.isArray(data) && typeof data[0] === 'string') {
    return Buffer.from(data[0], data[1] || 'base64');
  }
  if (typeof data === 'string') {
    return Buffer.from(data, 'base64');
  }
  return null;
}

/**
 * Creates the official CloseOpenOrders instruction for Serum v1..v3 and OpenBook v1.
 * Data payload: 5 bytes [0, 14, 0, 0, 0] (Version 0, Variant 14 CloseOpenOrders).
 * Accounts:
 * 1. openOrders (writable)
 * 2. owner (signer)
 * 3. destination / solWallet (writable, receives rent lamports)
 * 4. market (read-only)
 */
export function createCloseSerumOpenOrdersIx(openOrdersPubkey, ownerPubkey, destinationPubkey, marketPubkey, programId) {
  const openOrders = ensurePk(openOrdersPubkey);
  const owner = ensurePk(ownerPubkey);
  const destination = ensurePk(destinationPubkey);
  const market = ensurePk(marketPubkey);
  const prog = ensurePk(programId) || DEX_PROGRAMS[0].programId;

  const keys = [
    { pubkey: openOrders, isSigner: false, isWritable: true },
    { pubkey: owner, isSigner: true, isWritable: false },
    { pubkey: destination, isSigner: false, isWritable: true },
    { pubkey: market, isSigner: false, isWritable: false }
  ];

  return new solanaWeb3.TransactionInstruction({
    keys,
    programId: prog,
    data: new Uint8Array([0, 14, 0, 0, 0])
  });
}

/**
 * Builds atomic [CreateATAIdempotent (if missing), SettleFunds, CloseOpenOrders] instructions
 * for a Serum v3 / OpenBook v1 OpenOrders account whose unsettled balances are 100% free
 * (baseTokenFree === baseTokenTotal && quoteTokenFree === quoteTokenTotal).
 */
export async function buildSerumAutoSettleAndCloseIxs(connection, item, ownerPubkey) {
  const owner = ensurePk(ownerPubkey);
  const openOrders = ensurePk(item.pubkey || item.id);
  const market = ensurePk(item.market || item.marketStr);
  const prog = ensurePk(item.programId) || DEX_PROGRAMS[0].programId;

  const marketInfo = await connection.getAccountInfo(market, 'confirmed');
  if (!marketInfo || !marketInfo.data || marketInfo.data.length < 197) {
    throw new Error('Could not load Serum/OpenBook market state for auto-settle.');
  }

  const d = decodeAccountData(marketInfo.data);
  const nonce = d.readBigUInt64LE(45);
  const baseMint = new solanaWeb3.PublicKey(d.slice(53, 85));
  const quoteMint = new solanaWeb3.PublicKey(d.slice(85, 117));
  const baseVault = new solanaWeb3.PublicKey(d.slice(117, 149));
  const quoteVault = new solanaWeb3.PublicKey(d.slice(165, 197));

  const nonceBuf = new Uint8Array(8);
  new DataView(nonceBuf.buffer).setBigUint64(0, nonce, true);
  const vaultSigner = solanaWeb3.PublicKey.createProgramAddressSync(
    [market.toBuffer(), nonceBuf],
    prog
  );

  const baseAta = getAssociatedTokenAddressSync(baseMint, owner);
  const quoteAta = getAssociatedTokenAddressSync(quoteMint, owner);

  const [existingAtas, minAtaRent] = await Promise.all([
    connection.getMultipleAccountsInfo([baseAta, quoteAta], 'confirmed').catch(() => [null, null]),
    connection.getMinimumBalanceForRentExemption(165).catch(() => 754475)
  ]);

  const instructions = [];
  let ataCreationLamports = 0;

  if (!existingAtas?.[0]) {
    instructions.push(createAssociatedTokenAccountIdempotentInstruction(owner, baseAta, owner, baseMint));
    ataCreationLamports += minAtaRent;
  }
  if (!existingAtas?.[1] && !quoteAta.equals(baseAta)) {
    instructions.push(createAssociatedTokenAccountIdempotentInstruction(owner, quoteAta, owner, quoteMint));
    ataCreationLamports += minAtaRent;
  }

  // Serum v3 / OpenBook v1 SettleFunds (version 0, variant 5)
  instructions.push(new solanaWeb3.TransactionInstruction({
    programId: prog,
    keys: [
      { pubkey: market, isSigner: false, isWritable: true },
      { pubkey: openOrders, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
      { pubkey: baseVault, isSigner: false, isWritable: true },
      { pubkey: quoteVault, isSigner: false, isWritable: true },
      { pubkey: baseAta, isSigner: false, isWritable: true },
      { pubkey: quoteAta, isSigner: false, isWritable: true },
      { pubkey: vaultSigner, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false }
    ],
    data: new Uint8Array([0, 5, 0, 0, 0])
  }));

  // Serum v3 / OpenBook v1 CloseOpenOrders (version 0, variant 14)
  instructions.push(createCloseSerumOpenOrdersIx(openOrders, owner, owner, market, prog));

  return { instructions, ataCreationLamports };
}

/**
 * Creates the official closeOpenOrdersAccount instruction for OpenBook DEX v2.
 * Anchor instruction discriminator: sha256("global:close_open_orders_account")[0..8] = [176, 74, 115, 210, 54, 179, 91, 103]
 * Accounts:
 * 1. signer / owner (signer, writable, receives rent)
 * 2. openOrdersAccount (writable, account being closed)
 */
export function createCloseOpenBookV2Ix(openOrdersPubkey, ownerPubkey) {
  const openOrders = ensurePk(openOrdersPubkey);
  const owner = ensurePk(ownerPubkey);
  const prog = DEX_PROGRAMS.find(d => d.type === 'openbook_v2')?.programId || new solanaWeb3.PublicKey('opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb');

  const keys = [
    { pubkey: owner, isSigner: true, isWritable: true },
    { pubkey: openOrders, isSigner: false, isWritable: true }
  ];

  // 8-byte Anchor discriminator: sha256("global:close_open_orders_account")
  const data = new Uint8Array([176, 74, 115, 210, 54, 179, 91, 103]);

  return new solanaWeb3.TransactionInstruction({
    keys,
    programId: prog,
    data
  });
}

/**
 * Scans wallet for ALL Serum & OpenBook OpenOrders accounts across all DEX programs.
 *
 * For Serum v1..v3 and OpenBook v1:
 *   Offset 45..77: owner address (32 bytes)
 *   Offset 13..45: market address (32 bytes)
 *   Offset 85..93: baseTokenTotal (u64 LE)
 *   Offset 101..109: quoteTokenTotal (u64 LE)
 *
 * For OpenBook v2:
 *   Offset 8..40: owner address (32 bytes)
 *   Offset 40..72: market address (32 bytes)
 *
 * Returns ALL accounts so users can reclaim trapped rent (~0.02336 SOL each).
 */
export async function fetchDexOpenOrdersAccounts(connection, ownerPublicKey) {
  const owner = ensurePk(ownerPublicKey);
  if (!connection || !owner) return [];

  const foundAccounts = [];
  const seenIds = new Set();

  // Create connections list with fallback support
  const connectionsToTry = [connection];
  if (FALLBACK_RPC_URL && FALLBACK_RPC_URL !== connection.rpcEndpoint) {
    try {
      connectionsToTry.push(new solanaWeb3.Connection(FALLBACK_RPC_URL, 'confirmed'));
    } catch {}
  }

  for (const dex of DEX_PROGRAMS) {
    let accounts = null;

    for (const conn of connectionsToTry) {
      try {
        const filters = [
          {
            memcmp: {
              offset: dex.ownerOffset,
              bytes: owner.toBase58()
            }
          }
        ];
        if (dex.type === 'serum_v3') {
          filters.unshift({ dataSize: 3228 });
        }
        accounts = await conn.getProgramAccounts(dex.programId, {
          dataSlice: { offset: 0, length: 110 },
          filters
        });
        if (accounts) break; // succeeded
      } catch (err) {
        // If first connection failed, try fallback
        if (conn === connectionsToTry[connectionsToTry.length - 1]) {
          if (err?.message?.includes('KEY_EXCLUDED_FROM_SECONDARY_INDEX')) {
            console.info(`[DEX Scan] ${dex.name}: secondary index excluded on this RPC.`);
          } else if (err?.message?.includes('Program not found') || err?.message?.includes('account not found')) {
            console.info(`[DEX Scan] ${dex.name}: program not found on this cluster.`);
          } else {
            console.warn(`[DEX Scan] ${dex.name} scan notice:`, err.message);
          }
        }
      }
    }

    if (!accounts || accounts.length === 0) continue;

    console.log(`[DEX Scan] ${dex.name}: found ${accounts.length} open orders accounts`);

    for (const item of accounts) {
      const id = item.pubkey.toBase58();
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      try {
        const dataBuf = decodeAccountData(item.account.data);
        if (!dataBuf || dataBuf.length < (dex.marketOffset + 32)) {
          console.warn(`[DEX Scan] ${dex.name}: account ${id.slice(0, 8)} data too short, skipping`);
          continue;
        }

        // Extract market address from marketOffset
        const marketBytes = dataBuf.slice(dex.marketOffset, dex.marketOffset + 32);
        const marketPubkey = new solanaWeb3.PublicKey(marketBytes);

        // Validate Serum v3 / OpenBook v1 magic header & OpenOrders flags
        let isClean = true;
        let hasUnsettled = false;
        let hasOpenOrders = false;
        let canAutoSettle = false;
        let baseTokenFree = 0n;
        let baseTokenTotal = 0n;
        let quoteTokenFree = 0n;
        let quoteTokenTotal = 0n;

        if (dex.type === 'serum_v3' && dataBuf.length >= 109) {
          const flags = dataBuf.readBigUInt64LE(5);
          // Bit 0 = initialized (1), Bit 2 = openOrders (4)
          if ((flags & 5n) !== 5n) continue;
          baseTokenFree = dataBuf.readBigUInt64LE(77);
          baseTokenTotal = dataBuf.readBigUInt64LE(85);
          quoteTokenFree = dataBuf.readBigUInt64LE(93);
          quoteTokenTotal = dataBuf.readBigUInt64LE(101);
          isClean = baseTokenTotal === 0n && quoteTokenTotal === 0n;
          hasOpenOrders = (baseTokenTotal > baseTokenFree) || (quoteTokenTotal > quoteTokenFree);
          hasUnsettled = !isClean;
          canAutoSettle = !isClean && !hasOpenOrders;
        }

        const lamports = item.account.lamports || 23357760;
        const solRent = lamports / solanaWeb3.LAMPORTS_PER_SOL;

        foundAccounts.push({
          id,
          pubkey: item.pubkey,
          type: 'serum',
          isSerum: true,
          isOpenBookV2: dex.type === 'openbook_v2',
          program: dex.name,
          programId: dex.programId,
          market: marketPubkey,
          marketStr: marketPubkey.toBase58(),
          lamports,
          solRent,
          isClean,
          hasUnsettled,
          hasOpenOrders,
          canAutoSettle,
          baseTokenFree: baseTokenFree.toString(),
          baseTokenTotal: baseTokenTotal.toString(),
          quoteTokenFree: quoteTokenFree.toString(),
          quoteTokenTotal: quoteTokenTotal.toString()
        });
      } catch (parseErr) {
        console.warn(`[DEX Scan] Error parsing ${dex.name} account ${id}:`, parseErr.message);
      }
    }
  }

  console.log(`[DEX Scan] Total open orders accounts found across all DEX programs: ${foundAccounts.length}`);
  return foundAccounts;
}

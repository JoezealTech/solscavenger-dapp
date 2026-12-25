import { PublicKey, TransactionInstruction } from '@solana/web3.js';

export const BUBBLEGUM_PROGRAM_ID = new PublicKey('BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY');
export const COMPRESSION_PROGRAM_ID = new PublicKey('cmtDvXumGCrqC1Age74AVPhSRVXJMd8PJS91L8KbNCK');
export const NOOP_PROGRAM_ID = new PublicKey('noopb9bkMVfRPU8AsbpTUg8AQkHtKwMYZiFUjNRtMmV');
export const SYSTEM_PROGRAM_ID = new PublicKey('11111111111111111111111111111111');

// Anchor instruction discriminator for "global:burn": sha256("global:burn")[0..8]
const BURN_DISCRIMINATOR = [116, 110, 29, 56, 107, 219, 42, 93];

/**
 * Derives the TreeAuthority PDA for a given Merkle Tree
 */
export function getTreeAuthorityPDA(merkleTreePubkey) {
  const treePk = new PublicKey(merkleTreePubkey);
  const [treeAuthority] = PublicKey.findProgramAddressSync([treePk.toBuffer()], BUBBLEGUM_PROGRAM_ID);
  return treeAuthority;
}

/**
 * Calculates canopy depth from SPL ConcurrentMerkleTree account data
 */
export function calculateCanopyDepth(accountData) {
  if (!accountData || accountData.length < 56) return 0;
  try {
    // max_buffer_size (u32 LE at offset 2), max_depth (u32 LE at offset 6)
    const maxBufferSize = accountData[2] | (accountData[3] << 8) | (accountData[4] << 16) | (accountData[5] << 24);
    const maxDepth = accountData[6] | (accountData[7] << 8) | (accountData[8] << 16) | (accountData[9] << 24);

    const changeLogSize = 32 + maxDepth * 32 + 8;
    const rightMostPathSize = maxDepth * 32 + 40;
    const treeSize = 56 + 24 + (maxBufferSize * changeLogSize) + rightMostPathSize;
    const canopyBytes = accountData.length - treeSize;
    if (canopyBytes <= 0) return 0;
    return Math.round(Math.log2(canopyBytes / 32 + 2) - 1);
  } catch (err) {
    return 0;
  }
}

/**
 * Builds a Metaplex Bubblegum Burn instruction for a compressed NFT
 */
export async function createBubblegumBurnInstruction({
  connection,
  assetId,
  userPubkey,
  assetData = null,
  proofData = null
}) {
  const rpcUrl = connection.rpcEndpoint;

  // Fetch asset and proof if not provided
  const [asset, proof] = await Promise.all([
    assetData
      ? Promise.resolve(assetData)
      : fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 'a', method: 'getAsset', params: { id: assetId } })
        }).then(r => r.json()).then(d => d.result),
    proofData
      ? Promise.resolve(proofData)
      : fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 'p', method: 'getAssetProof', params: { id: assetId } })
        }).then(r => r.json()).then(d => d.result)
  ]);

  if (!asset?.compression?.tree) {
    throw new Error('Asset compression data missing or not a valid cNFT.');
  }
  if (!proof?.root || !Array.isArray(proof?.proof)) {
    throw new Error('Could not fetch Merkle proof for this cNFT.');
  }

  const treePk = new PublicKey(asset.compression.tree);
  const treeAuthority = getTreeAuthorityPDA(treePk);
  const ownerPk = new PublicKey(userPubkey);
  const delegatePk = asset.ownership?.delegate ? new PublicKey(asset.ownership.delegate) : ownerPk;

  // Determine canopy depth of the tree (cached to avoid redundant RPC payload downloads)
  if (typeof window !== 'undefined' && !window._cmtCanopyCache) {
    window._cmtCanopyCache = new Map();
  }
  const treeAddrStr = treePk.toBase58();
  let canopyDepth = typeof window !== 'undefined' ? window._cmtCanopyCache.get(treeAddrStr) : undefined;

  if (canopyDepth === undefined) {
    canopyDepth = 0;
    try {
      const treeInfo = await Promise.race([
        connection.getAccountInfo(treePk, 'confirmed'),
        new Promise((_, rej) => setTimeout(() => rej(new Error('CMT RPC timeout')), 5000))
      ]);
      if (treeInfo?.data) {
        canopyDepth = calculateCanopyDepth(treeInfo.data);
        if (typeof window !== 'undefined') {
          window._cmtCanopyCache.set(treeAddrStr, canopyDepth);
        }
      }
    } catch (err) {
      console.warn('Could not determine tree canopy depth, using 0 fallback:', err.message);
      canopyDepth = 0;
    }
  }

  // Slice proof accounts by canopy depth
  const slicedProof = proof.proof.slice(0, Math.max(0, proof.proof.length - canopyDepth));

  // Solana MTU Guard (1,232 bytes):
  // Fixed Bubblegum accounts (7) + Fee payer (1) + Programs (2) + Compute Budget = ~507 bytes.
  // Each proof account adds 33 bytes. At > 17 proof accounts (depth 24-26 with zero canopy),
  // total wire size exceeds 1,232 bytes (reaching ~1,328 bytes) and is strictly rejected by the network.
  if (slicedProof.length > 17) {
    throw new Error(`SPAM_TRAP: Tree has zero canopy with ${slicedProof.length} proof accounts. Wire size exceeds Solana's 1,232-byte packet limit.`);
  }

  // Build instruction data (116 bytes total)
  // [0..8]   Discriminator
  // [8..40]  Root (32 bytes)
  // [40..72] Data hash (32 bytes)
  // [72..104] Creator hash (32 bytes)
  // [104..112] Nonce (u64 LE = leaf_id)
  // [112..116] Index (u32 LE = leaf_id)
  const data = new Uint8Array(116);
  data.set(BURN_DISCRIMINATOR, 0);
  data.set(new PublicKey(proof.root).toBuffer(), 8);
  data.set(new PublicKey(asset.compression.data_hash).toBuffer(), 40);
  data.set(new PublicKey(asset.compression.creator_hash).toBuffer(), 72);

  const view = new DataView(data.buffer);
  const leafId = Number(asset.compression.leaf_id || 0);
  view.setBigUint64(104, BigInt(leafId), true);
  view.setUint32(112, leafId, true);

  const keys = [
    { pubkey: treeAuthority, isSigner: false, isWritable: false },
    { pubkey: ownerPk, isSigner: true, isWritable: false },
    { pubkey: delegatePk, isSigner: false, isWritable: false },
    { pubkey: treePk, isSigner: false, isWritable: true },
    { pubkey: NOOP_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: COMPRESSION_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
    ...slicedProof.map(node => ({
      pubkey: new PublicKey(node),
      isSigner: false,
      isWritable: false
    }))
  ];

  return new TransactionInstruction({
    programId: BUBBLEGUM_PROGRAM_ID,
    keys,
    data
  });
}

/**
 * Token & NFT Metadata Helper
 * Queries Jupiter Token List, DexScreener, Solana DAS API, and on-chain Metaplex metadata
 * to ensure all fungible tokens, standard NFTs, and compressed NFTs (cNFTs) are fully enriched.
 */

import * as solanaWeb3 from '@solana/web3.js';
import { CONFIG } from '../config';

const metadataCache = new Map();
const METAPLEX_PROGRAM_ID = new solanaWeb3.PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

/**
 * Fetch token metadata from DexScreener, Jupiter, or pump.fun
 */
export async function fetchTokenMetadata(mint) {
  if (!mint) return null;
  if (metadataCache.has(mint)) return metadataCache.get(mint);

  try {
    // 1. Try DexScreener API (fast, handles pump.fun, raydium, meteora tokens)
    const dexRes = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`);
    if (dexRes.ok) {
      const data = await dexRes.json();
      const pair = data.pairs?.[0];
      if (pair?.baseToken?.address === mint) {
        const meta = {
          name: pair.baseToken.name || '',
          symbol: pair.baseToken.symbol || '',
          logoURI: pair.info?.imageUrl || null,
          priceUsd: pair.priceUsd ? Number(pair.priceUsd) : null
        };
        metadataCache.set(mint, meta);
        return meta;
      }
    }
  } catch (e) {
    // ignore network errors
  }

  // 2. Try Jupiter token info
  try {
    const jupRes = await fetch(`https://tokens.jup.ag/token/${mint}`);
    if (jupRes.ok) {
      const data = await jupRes.json();
      if (data && data.symbol) {
        const meta = {
          name: data.name || data.symbol,
          symbol: data.symbol,
          logoURI: data.logoURI || null,
          priceUsd: data.price ? Number(data.price) : null
        };
        metadataCache.set(mint, meta);
        return meta;
      }
    }
  } catch (e) {
    // ignore
  }

  // 3. Try pump.fun for tokens ending in 'pump'
  if (mint.endsWith('pump')) {
    try {
      const pRes = await fetch(`https://frontend-api.pump.fun/coins/${mint}`);
      if (pRes.ok) {
        const pData = await pRes.json();
        if (pData?.symbol) {
          const meta = {
            name: pData.name || pData.symbol,
            symbol: pData.symbol,
            logoURI: pData.image_uri || null,
            priceUsd: pData.usd_market_cap ? (pData.usd_market_cap / 1e9) : null
          };
          metadataCache.set(mint, meta);
          return meta;
        }
      }
    } catch (e) {
      // ignore
    }
  }

  return null;
}

/**
 * Fetch all assets (Standard NFTs and Compressed NFTs) via the Solana Digital Asset Standard (DAS) API.
 * Supported by Solana mainnet-beta, Helius, QuickNode, Triton, and Shyft.
 */
export async function fetchDasAssets(rpcUrl, ownerPublicKey) {
  const ownerStr = typeof ownerPublicKey === 'string' ? ownerPublicKey : ownerPublicKey?.toBase58?.();
  if (!rpcUrl || !ownerStr) return { standardNfts: new Map(), cnfts: [] };

  const standardNfts = new Map();
  const cnfts = [];

  const fallbackRpc = CONFIG.RPC_ENDPOINTS?.mainnet;
  const endpointsToTry = [rpcUrl];
  if (fallbackRpc && rpcUrl !== fallbackRpc) {
    endpointsToTry.push(fallbackRpc);
  }

  for (const activeEndpoint of endpointsToTry) {
    let page = 1;
    const limit = 1000;
    let hasMore = true;
    let endpointSuccess = false;

    try {
      while (hasMore && page <= 5) {
        const response = await fetch(activeEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: `das-assets-${page}`,
            method: 'getAssetsByOwner',
            params: {
              ownerAddress: ownerStr,
              page,
              limit,
              displayOptions: {
                showFungible: false,
                showNativeBalance: false,
                showUnverifiedCollections: true,
                showZeroBalance: true,
                showCollectionMetadata: false
              }
            }
          })
        });

        if (!response.ok) break;
        const data = await response.json();
        if (data.error) break;

        const items = data.result?.items || [];
        endpointSuccess = true;

        if (items.length === 0) {
          hasMore = false;
          break;
        }

      for (const item of items) {
        const isCompressed = Boolean(item.compression?.compressed);
        const name = item.content?.metadata?.name || item.id?.slice(0, 8) || 'NFT';
        const symbol = item.content?.metadata?.symbol || '';
        
        // Extract best available artwork image
        const logoURI = item.content?.links?.image
          || item.content?.files?.find?.(f => f.mime?.startsWith?.('image/'))?.uri
          || item.content?.files?.[0]?.uri
          || null;

        const assetMeta = {
          id: item.id,
          mint: item.id,
          name,
          symbol,
          logoURI,
          description: item.content?.metadata?.description || '',
          collection: item.grouping?.find?.(g => g.group_key === 'collection')?.group_value || null,
          isCompressed
        };

        if (isCompressed) {
          cnfts.push({
            id: item.id,
            mint: item.id,
            name,
            symbol,
            logoURI,
            type: 'cnft',
            isCnft: true,
            tree: item.compression?.tree,
            leafId: item.compression?.leaf_id,
            lamports: 0,
            solRent: 0
          });
        } else {
          standardNfts.set(item.id, assetMeta);
        }

        // Cache in memory for quick lookups
        metadataCache.set(item.id, assetMeta);
      }

      if (items.length < limit) {
        hasMore = false;
      } else {
        page++;
      }
    }
  } catch (dasErr) {
    console.warn('DAS getAssetsByOwner query warning:', dasErr.message);
  }
  if (endpointSuccess) break;
}

  return { standardNfts, cnfts };
}

/**
 * On-chain Metaplex Metadata PDA fallback parser.
 * Derives and reads on-chain metadata for standard NFTs when DAS is unavailable.
 */
export async function fetchOnChainMetaplexMetadata(connection, mintPublicKey) {
  try {
    const mint = mintPublicKey instanceof solanaWeb3.PublicKey
      ? mintPublicKey
      : new solanaWeb3.PublicKey(String(mintPublicKey));

    const [metadataPda] = solanaWeb3.PublicKey.findProgramAddressSync(
      [Buffer.from('metadata'), METAPLEX_PROGRAM_ID.toBuffer(), mint.toBuffer()],
      METAPLEX_PROGRAM_ID
    );

    const acct = await connection.getAccountInfo(metadataPda);
    if (!acct || !acct.data || acct.data.length < 100) return null;

    const data = acct.data;
    // Metaplex Layout V1:
    // 0: key (4)
    // 1..33: update authority
    // 33..65: mint
    // 65..69: name length u32 LE
    // 69..101: name string (32 bytes)
    // 101..105: symbol length u32 LE
    // 105..115: symbol string (10 bytes)
    // 115..119: uri length u32 LE
    // 119..319: uri string (200 bytes)
    const nameLen = data.readUInt32LE(65);
    const name = data.subarray(69, 69 + Math.min(nameLen, 32)).toString('utf8').replace(/\0/g, '').trim();

    const symOffset = 69 + 32;
    const symLen = data.readUInt32LE(symOffset);
    const symbol = data.subarray(symOffset + 4, symOffset + 4 + Math.min(symLen, 10)).toString('utf8').replace(/\0/g, '').trim();

    const uriOffset = symOffset + 4 + 10;
    const uriLen = data.readUInt32LE(uriOffset);
    const uri = data.subarray(uriOffset + 4, uriOffset + 4 + Math.min(uriLen, 200)).toString('utf8').replace(/\0/g, '').trim();

    let logoURI = null;
    if (uri && uri.startsWith('http')) {
      try {
        const res = await fetch(uri);
        if (res.ok) {
          const json = await res.json();
          logoURI = json.image || json.properties?.files?.[0]?.uri || null;
        }
      } catch (e) {
        // ignore uri fetch error
      }
    }

    const meta = { name, symbol, logoURI };
    metadataCache.set(mint.toBase58(), meta);
    return meta;
  } catch (err) {
    return null;
  }
}

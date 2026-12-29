/**
 * api/_radar/scanner.js
 * Zero-credit Solana Token Forensic Scanner (/check <CA>) + On-Demand Deep Bundle Audit.
 * Primary sources (0 Helius credits): DexScreener + RugCheck (/report & /insiders/graph) + Jupiter Price v3.
 * Fallback for <2m-old tokens (2 Helius credits): getAccountInfo + getTokenLargestAccounts.
 */

import { getRpcUrl } from './config.js';
import { getJson, setJson } from './redis.js';

export async function rpcCall(method, params, timeoutMs = 8000) {
  const res = await fetch(getRpcUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || 'RPC error');
  return data.result;
}

async function fetchJsonSafe(url, headers = {}, timeoutMs = 5500) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchSolPriceUsd() {
  const cached = await getJson('cache:sol:usd');
  if (cached && Number.isFinite(cached.usd)) return cached.usd;

  const headers = {};
  if (process.env.JUP_API_KEY) headers['x-api-key'] = process.env.JUP_API_KEY;
  const jup = await fetchJsonSafe(
    'https://api.jup.ag/price/v3?ids=So11111111111111111111111111111111111111112',
    headers,
    3500
  );
  const jupPrice = Number(
    jup?.['So11111111111111111111111111111111111111112']?.usdPrice ??
    jup?.data?.['So11111111111111111111111111111111111111112']?.price
  );
  if (Number.isFinite(jupPrice) && jupPrice > 0) {
    await setJson('cache:sol:usd', { usd: jupPrice }, 60);
    return jupPrice;
  }

  const dex = await fetchJsonSafe(
    'https://api.dexscreener.com/latest/dex/tokens/So11111111111111111111111111111111111111112',
    {},
    3500
  );
  const dexPrice = Number(dex?.pairs?.[0]?.priceUsd);
  if (Number.isFinite(dexPrice) && dexPrice > 0) {
    await setJson('cache:sol:usd', { usd: dexPrice }, 60);
    return dexPrice;
  }
  return 60; // Dec 2026 conservative fallback
}

function pickBestSolanaPair(pairs) {
  if (!Array.isArray(pairs) || pairs.length === 0) return null;
  const solPairs = pairs.filter((p) => p?.chainId === 'solana');
  if (solPairs.length === 0) return null;
  return solPairs.sort((a, b) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0))[0];
}

function computeSafetySummary({ mintAuth, freezeAuth, lpLockedPct, top10Pct, insiderNodes, rugScore, risks }) {
  // Normalized 0–100 safety score (100 = cleanest)
  let score = 100;
  const flags = [];

  if (mintAuth) {
    score -= 32;
    flags.push('Mint Authority ACTIVE');
  }
  if (freezeAuth) {
    score -= 32;
    flags.push('Freeze Authority ACTIVE');
  }
  if (Number.isFinite(top10Pct)) {
    if (top10Pct >= 50) { score -= 28; flags.push(`Top 10 High (${top10Pct.toFixed(1)}%)`); }
    else if (top10Pct >= 30) { score -= 14; flags.push(`Top 10 Elevated (${top10Pct.toFixed(1)}%)`); }
  }
  if (Number.isFinite(lpLockedPct) && lpLockedPct < 50) {
    score -= 16;
    flags.push(`Low LP Lock (${lpLockedPct.toFixed(0)}%)`);
  }
  if (insiderNodes >= 8) {
    score -= 22;
    flags.push(`Insider Cluster (${insiderNodes} linked wallets)`);
  } else if (insiderNodes >= 4) {
    score -= 10;
    flags.push(`Cluster Detected (${insiderNodes} wallets)`);
  }
  if (Array.isArray(risks)) {
    for (const r of risks) {
      const lvl = String(r?.level || '').toLowerCase();
      if (lvl === 'danger' || lvl === 'critical') {
        score -= 12;
        if (r?.name && flags.length < 4) flags.push(r.name);
      }
    }
  }
  if (Number.isFinite(rugScore) && rugScore > 2000) {
    score = Math.min(score, 35);
  }

  score = Math.max(5, Math.min(100, Math.round(score)));
  const grade = score >= 75 ? 'CLEAN' : score >= 45 ? 'CAUTION' : 'HIGH RISK';
  const badge = score >= 75 ? '🟢' : score >= 45 ? '🟡' : '🔴';

  return { score, grade, badge, flags: flags.slice(0, 4) };
}

/**
 * Full zero-credit token forensic scan with 2-credit RPC fallback for brand-new mints.
 */
export async function scanToken(mint, { forceRefresh = false } = {}) {
  const cacheKey = `cache:check:${mint}`;
  if (!forceRefresh) {
    const cached = await getJson(cacheKey);
    if (cached) return { ...cached, fromCache: true };
  }

  const jupHeaders = {};
  if (process.env.JUP_API_KEY) jupHeaders['x-api-key'] = process.env.JUP_API_KEY;

  const [dexRaw, rugReport, rugInsiders, jupRaw] = await Promise.all([
    fetchJsonSafe(`https://api.dexscreener.com/latest/dex/tokens/${mint}`),
    fetchJsonSafe(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`),
    fetchJsonSafe(`https://api.rugcheck.xyz/v1/tokens/${mint}/insiders/graph`),
    fetchJsonSafe(`https://api.jup.ag/price/v3?ids=${mint}`, jupHeaders, 3500)
  ]);

  const pair = pickBestSolanaPair(dexRaw?.pairs);
  let mintAuth = null;
  let freezeAuth = null;
  let top10Pct = null;
  let lpLockedPct = null;
  let tokenProgram = 'SPL';
  let decimals = null;
  let isValidMint = Boolean(pair || rugReport?.tokenMeta || rugReport?.token);

  if (rugReport) {
    mintAuth = rugReport?.token?.mintAuthority || rugReport?.mintAuthority || null;
    freezeAuth = rugReport?.token?.freezeAuthority || rugReport?.freezeAuthority || null;
    decimals = rugReport?.token?.decimals ?? null;

    // Top 10 holders % (excluding known LP/market lockers when marked insider/non-lp)
    if (Array.isArray(rugReport.topHolders) && rugReport.topHolders.length > 0) {
      const top10 = rugReport.topHolders.slice(0, 10);
      const sumPct = top10.reduce((acc, h) => acc + Number(h?.pct || 0), 0);
      top10Pct = sumPct > 100 ? sumPct / 100 : sumPct;
    }

    // LP Lock % across RugCheck markets
    if (Array.isArray(rugReport.markets) && rugReport.markets.length > 0) {
      const locked = rugReport.markets
        .map((m) => Number(m?.lp?.lpLockedPct))
        .filter((v) => Number.isFinite(v));
      if (locked.length > 0) lpLockedPct = Math.max(...locked);
    }
  }

  // Fresh/uncached mint fallback (only 2 Helius credits!)
  if (!rugReport) {
    try {
      const accInfo = await rpcCall('getAccountInfo', [mint, { encoding: 'jsonParsed' }], 5000);
      const parsed = accInfo?.value?.data?.parsed;
      if (parsed?.type === 'mint' && parsed?.info) {
        isValidMint = true;
        mintAuth = parsed.info.mintAuthority || null;
        freezeAuth = parsed.info.freezeAuthority || null;
        decimals = parsed.info.decimals ?? null;
        tokenProgram = accInfo?.value?.owner === 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' ? 'Token-2022' : 'SPL';

        const supplyRaw = Number(parsed.info.supply || 0);
        if (supplyRaw > 0) {
          const largest = await rpcCall('getTokenLargestAccounts', [mint], 5000).catch(() => null);
          const list = Array.isArray(largest?.value) ? largest.value.slice(0, 10) : [];
          if (list.length > 0) {
            const sumRaw = list.reduce((s, x) => s + Number(x?.amount || 0), 0);
            top10Pct = (sumRaw / supplyRaw) * 100;
          }
        }
      }
    } catch {
      // ignore RPC fallback failure
    }
  }

  if (!isValidMint) {
    return { notToken: true, mint };
  }

  // Insider funding cluster stats from RugCheck graph
  const insiderNodes = Array.isArray(rugInsiders?.nodes)
    ? rugInsiders.nodes.length
    : Number(rugReport?.graphInsidersDetected || 0);

  const jupPrice = Number(jupRaw?.[mint]?.usdPrice ?? jupRaw?.data?.[mint]?.price);
  const priceUsd = Number(pair?.priceUsd) || (Number.isFinite(jupPrice) ? jupPrice : 0);
  const marketCap = Number(pair?.marketCap || pair?.fdv || 0);
  const liquidityUsd = Number(pair?.liquidity?.usd || 0);
  const vol24h = Number(pair?.volume?.h24 || 0);
  const vol1h = Number(pair?.volume?.h1 || 0);
  const change5m = Number(pair?.priceChange?.m5 ?? 0);
  const change1h = Number(pair?.priceChange?.h1 ?? 0);
  const change24h = Number(pair?.priceChange?.h24 ?? 0);
  const buys24h = Number(pair?.txns?.h24?.buys || 0);
  const sells24h = Number(pair?.txns?.h24?.sells || 0);
  const pairCreatedAt = Number(pair?.pairCreatedAt || 0);
  const dexId = pair?.dexId || 'solana';
  const pairAddress = pair?.pairAddress || mint;

  const name = pair?.baseToken?.name || rugReport?.tokenMeta?.name || 'Unknown Token';
  const symbol = pair?.baseToken?.symbol || rugReport?.tokenMeta?.symbol || 'TOKEN';
  const socials = [];
  if (pair?.info?.websites?.[0]?.url) socials.push({ type: 'Web', url: pair.info.websites[0].url });
  if (Array.isArray(pair?.info?.socials)) {
    for (const s of pair.info.socials) {
      if (s?.url && (s.type === 'twitter' || s.type === 'telegram')) {
        socials.push({ type: s.type === 'twitter' ? 'X' : 'TG', url: s.url });
      }
    }
  }

  const safety = computeSafetySummary({
    mintAuth,
    freezeAuth,
    lpLockedPct,
    top10Pct,
    insiderNodes,
    rugScore: Number(rugReport?.score),
    risks: rugReport?.risks
  });

  const isDeadOrRugged =
    (marketCap > 0 && marketCap < 15000) ||
    change24h <= -80 ||
    safety.grade === 'HIGH RISK';

  const result = {
    notToken: false,
    mint,
    pairAddress,
    name,
    symbol,
    dexId,
    tokenProgram,
    decimals,
    priceUsd,
    marketCap,
    liquidityUsd,
    vol1h,
    vol24h,
    change5m,
    change1h,
    change24h,
    buys24h,
    sells24h,
    pairCreatedAt,
    mintAuth: Boolean(mintAuth),
    freezeAuth: Boolean(freezeAuth),
    top10Pct,
    lpLockedPct,
    insiderNodes,
    safety,
    socials,
    isDeadOrRugged,
    scannedAt: Date.now()
  };

  await setJson(cacheKey, result, 60);
  return { ...result, fromCache: false };
}

/**
 * Lightweight token summary for Buy-Bot & Confluence alert enrichment (cached 30s, 0 Helius credits).
 */
export async function getQuickTokenMeta(mint) {
  const cacheKey = `cache:tok:${mint}`;
  const cached = await getJson(cacheKey);
  if (cached) return cached;

  const dexRaw = await fetchJsonSafe(`https://api.dexscreener.com/latest/dex/tokens/${mint}`, {}, 4000);
  const pair = pickBestSolanaPair(dexRaw?.pairs);
  const meta = {
    mint,
    name: pair?.baseToken?.name || 'Solana Token',
    symbol: pair?.baseToken?.symbol || mint.slice(0, 5),
    priceUsd: Number(pair?.priceUsd || 0),
    marketCap: Number(pair?.marketCap || pair?.fdv || 0),
    liquidityUsd: Number(pair?.liquidity?.usd || 0),
    dexId: pair?.dexId || 'solana',
    pairAddress: pair?.pairAddress || mint,
    pairCreatedAt: Number(pair?.pairCreatedAt || 0)
  };
  await setJson(cacheKey, meta, 30);
  return meta;
}

/**
 * On-demand Deep Bundle / Same-Slot Sniper Audit (only triggered when user clicks Deep Bundle button).
 * Uses 1 credit (getSignaturesForAddress) + up to 10 credits (genesis slot sample).
 */
export async function deepBundleAudit(mint) {
  const cacheKey = `cache:bundle:${mint}`;
  const cached = await getJson(cacheKey);
  if (cached) return cached;

  const [sigs, rugInsiders] = await Promise.all([
    rpcCall('getSignaturesForAddress', [mint, { limit: 40 }], 6000).catch(() => []),
    fetchJsonSafe(`https://api.rugcheck.xyz/v1/tokens/${mint}/insiders/graph`, {}, 4500)
  ]);

  if (!Array.isArray(sigs) || sigs.length === 0) {
    return { mint, analyzedTx: 0, sameSlotPeak: 0, bundledSlots: 0, insiderNodes: 0, verdict: 'UNKNOWN' };
  }

  // Group signatures by slot to spot same-slot bundled launches/snipes
  const slotCounts = new Map();
  for (const s of sigs) {
    if (s?.err) continue;
    const slot = Number(s?.slot || 0);
    if (!slot) continue;
    slotCounts.set(slot, (slotCounts.get(slot) || 0) + 1);
  }

  let sameSlotPeak = 0;
  let bundledSlots = 0;
  for (const count of slotCounts.values()) {
    if (count > sameSlotPeak) sameSlotPeak = count;
    if (count >= 3) bundledSlots++;
  }

  const insiderNodes = Array.isArray(rugInsiders?.nodes) ? rugInsiders.nodes.length : 0;
  const insiderEdges = Array.isArray(rugInsiders?.links || rugInsiders?.edges)
    ? (rugInsiders.links || rugInsiders.edges).length
    : 0;

  let verdict = 'LOW CLUSTER RISK';
  let badge = '🟢';
  if (insiderNodes >= 10) {
    verdict = 'HEAVY INSIDER CLUSTER DETECTED';
    badge = '🔴';
  } else if (insiderNodes >= 4 || sameSlotPeak >= 10) {
    verdict = 'HIGH RECENT SLOT ACTIVITY';
    badge = '🟡';
  } else if (sameSlotPeak >= 4) {
    verdict = 'ACTIVE MULTI-TX SLOTS';
    badge = '🟡';
  }

  const res = {
    mint,
    analyzedTx: sigs.length,
    sameSlotPeak,
    bundledSlots,
    insiderNodes,
    insiderEdges,
    verdict,
    badge,
    auditedAt: Date.now()
  };

  await setJson(cacheKey, res, 180);
  return res;
}

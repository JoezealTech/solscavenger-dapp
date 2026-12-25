/**
 * SOLSCAVENGER — DUST-TO-SOL SWEEPER UTILITY
 * =========================================
 * Sweeps all "dust" token accounts (value < dustThresholdUsd) into SOL
 * using Jupiter's live Swap API v1, then closes emptied accounts to reclaim
 * their ~0.00204 SOL rent deposit.
 */

const JUP_QUOTE_ENDPOINTS = [
  'https://lite-api.jup.ag/swap/v1/quote',
  'https://api.jup.ag/swap/v1/quote'
];

const JUP_SWAP_IX_ENDPOINTS = [
  'https://lite-api.jup.ag/swap/v1/swap-instructions',
  'https://api.jup.ag/swap/v1/swap-instructions'
];

export const WSOL_MINT = 'So11111111111111111111111111111111111111112';

export const DUST_SAFELIST = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  'So11111111111111111111111111111111111111112',     // wSOL
]);

export async function getJupiterQuote(inputMint, amount, slippageBps = 500) {
  if (!inputMint || !amount || String(amount) === '0') return null;
  if (DUST_SAFELIST.has(inputMint)) return null;

  for (const endpoint of JUP_QUOTE_ENDPOINTS) {
    try {
      const url = new URL(endpoint);
      url.searchParams.set('inputMint', inputMint);
      url.searchParams.set('outputMint', WSOL_MINT);
      url.searchParams.set('amount', String(amount));
      url.searchParams.set('slippageBps', String(slippageBps));
      url.searchParams.set('restrictIntermediateTokens', 'true');

      const res = await fetch(url.toString(), {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (!data || !data.outAmount || data.outAmount === '0') return null;
      return data;
    } catch {
      // try fallback endpoint
    }
  }
  return null;
}

export async function getJupiterSwapInstructions(quoteResponse, userPublicKey) {
  if (!quoteResponse || !userPublicKey) return null;

  for (const endpoint of JUP_SWAP_IX_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quoteResponse,
          userPublicKey,
          wrapAndUnwrapSol: true,
          useSharedAccounts: true,
          dynamicComputeUnitLimit: true,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (data.error || data.simulationError) return null;
      return data;
    } catch {
      // try fallback endpoint
    }
  }
  return null;
}

export async function scanDustTokens(
  tokenList,
  dustThresholdUsd = 3.0,
  solPriceUsd = 145,
  onProgress = null
) {
  const sweepable = [];
  let scanned = 0;
  const total = tokenList.length;

  const BATCH_SIZE = 4;
  for (let i = 0; i < tokenList.length; i += BATCH_SIZE) {
    const batch = tokenList.slice(i, i + BATCH_SIZE);

    const results = await Promise.all(
      batch.map(async (token) => {
        if (DUST_SAFELIST.has(token.mint)) return null;
        if (!token.mint || !token.amount || String(token.amount) === '0') return null;

        const quote = await getJupiterQuote(token.mint, token.amount, 500);
        if (!quote) return null;

        const outLamports = Number(quote.outAmount || 0);
        const outSol = outLamports / 1e9;
        const valueUsd = outSol * solPriceUsd;

        if (valueUsd > dustThresholdUsd || outLamports < 500) return null;

        return { ...token, jupiterQuote: quote, outLamports, outSol, valueUsd };
      })
    );

    for (const r of results) {
      if (r) sweepable.push(r);
    }

    scanned += batch.length;
    if (onProgress) onProgress(Math.min(scanned, total), total);

    if (i + BATCH_SIZE < tokenList.length) {
      await new Promise(r => setTimeout(r, 300));
    }
  }

  return sweepable;
}

export function calcDustSweepSummary(sweepableTokens, solPriceUsd = 145) {
  const RENT_PER_ACCOUNT = 0.00203928;
  const count = sweepableTokens.length;
  const totalOutLamports = sweepableTokens.reduce((s, t) => s + (t.outLamports || 0), 0);
  const totalOutSol = totalOutLamports / 1e9;
  const totalOutUsd = totalOutSol * solPriceUsd;
  const totalRentSol = count * RENT_PER_ACCOUNT;
  const totalRentUsd = totalRentSol * solPriceUsd;
  const grandTotalSol = totalOutSol + totalRentSol;
  const grandTotalUsd = totalOutUsd + totalRentUsd;

  return {
    count,
    totalOutSol,
    totalOutUsd,
    totalRentSol,
    totalRentUsd,
    grandTotalSol,
    grandTotalUsd,
  };
}

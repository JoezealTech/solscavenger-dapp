import * as solanaWeb3 from '@solana/web3.js';
import { Buffer } from 'buffer';

let cachedSponsorInfo = null;
let lastSponsorCheck = 0;

/**
 * Checks if Gasless Fee Sponsorship is available on SolScavenger
 * @returns {Promise<{isGaslessAvailable: boolean, sponsorPublicKey: string|null, reimbursementLamports: number}>}
 */
export async function getSponsorInfo(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedSponsorInfo && now - lastSponsorCheck < 30000) {
    return cachedSponsorInfo;
  }

  try {
    const res = await fetch('/api/sponsor-info', {
      headers: { 'Accept': 'application/json' }
    });
    if (!res.ok) {
      console.warn('[Gasless] /api/sponsor-info returned status', res.status);
      return { isGaslessAvailable: false, sponsorPublicKey: null, reimbursementLamports: 10000 };
    }
    const data = await res.json();
    cachedSponsorInfo = {
      isGaslessAvailable: Boolean(data.isGaslessAvailable),
      sponsorPublicKey: data.sponsorPublicKey || null,
      reimbursementLamports: data.reimbursementLamports || 10000,
      sponsorBalanceSol: data.sponsorBalanceSol || 0
    };
    lastSponsorCheck = now;
    return cachedSponsorInfo;
  } catch (err) {
    console.warn('[Gasless] Error checking sponsor info:', err.message);
    return { isGaslessAvailable: false, sponsorPublicKey: null, reimbursementLamports: 10000 };
  }
}

/**
 * Relays a partially signed transaction to SolScavenger Gasless Sponsor backend
 * @param {solanaWeb3.Transaction} tx Partially signed transaction
 * @returns {Promise<string>} Confirmed transaction signature
 */
export async function relaySponsoredTransaction(tx) {
  const bytes = tx.serialize({
    requireAllSignatures: false,
    verifySignatures: false
  });
  const serialized = Buffer.from(bytes).toString('base64');

  const response = await fetch('/api/sponsor', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ transaction: serialized })
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok || !result.success) {
    const errMsg = result.error || `Gasless sponsor error (${response.status})`;
    throw new Error(errMsg);
  }

  return result.signature;
}

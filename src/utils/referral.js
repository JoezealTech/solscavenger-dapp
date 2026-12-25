/**
 * SolScavenger Referral System
 *
 * Frontend + on-chain SPL Memo referral attribution:
 *  - Captures ?ref=XXX from URL -> persists to localStorage
 *  - Syncs custom referral codes created in RewardsView with deterministic wallet fallback
 *  - Builds the shareable referral link
 *  - Builds an SPL Memo instruction (SPREF:...) for verifiable on-chain attribution on Pro Mode burns
 */

import * as solanaWeb3 from '@solana/web3.js';

const MEMO_PROGRAM_ID = new solanaWeb3.PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const STORAGE_KEY_INCOMING = 'solscavenger_ref_from';
const STORAGE_KEY_STORED_REF = 'solscavenger_stored_ref';
const STORAGE_KEY_LEGACY = 'solpurge_ref_from';
const BASE_URL = typeof window !== 'undefined' ? window.location.origin : 'https://solscavenger.com';

export function captureIncomingRef() {
  try {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref && /^[A-Za-z0-9]{3,16}$/.test(ref.trim())) {
      const normalized = ref.trim().toUpperCase();
      localStorage.setItem(STORAGE_KEY_INCOMING, normalized);
      localStorage.setItem(STORAGE_KEY_STORED_REF, normalized);
      return normalized;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function getIncomingRef() {
  try {
    return (
      localStorage.getItem(STORAGE_KEY_STORED_REF) ||
      localStorage.getItem(STORAGE_KEY_INCOMING) ||
      localStorage.getItem(STORAGE_KEY_LEGACY) ||
      null
    );
  } catch {
    return null;
  }
}

export function getMyRefCode(publicKey) {
  if (!publicKey) return null;
  try {
    const b58 = typeof publicKey === 'string' ? publicKey : publicKey.toBase58();
    const custom = localStorage.getItem(`solscavenger_ref_${b58}`);
    if (custom && /^[A-Za-z0-9]{3,16}$/.test(custom)) {
      return custom.toUpperCase();
    }
    return b58.slice(0, 7);
  } catch {
    return null;
  }
}

export function getMyRefLink(publicKey) {
  const code = getMyRefCode(publicKey);
  if (!code) return null;
  return `${BASE_URL}/?ref=${code}`;
}

export function buildRefMemoIx(myRefCode, signerPubkey, incomingRef) {
  const cleanSelf = (myRefCode || 'USER').slice(0, 16);
  const cleanFrom = incomingRef ? String(incomingRef).slice(0, 16) : '';
  const tag = cleanFrom && cleanFrom.toUpperCase() !== cleanSelf.toUpperCase()
    ? `SPREF:${cleanSelf}:FROM:${cleanFrom}`
    : `SPREF:${cleanSelf}`;

  const encoder = new TextEncoder();
  return new solanaWeb3.TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: [{ pubkey: signerPubkey, isSigner: true, isWritable: false }],
    data: encoder.encode(tag),
  });
}

export async function copyToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

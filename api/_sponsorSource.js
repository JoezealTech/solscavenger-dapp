import {
  Transaction,
  SystemProgram,
  ComputeBudgetProgram,
  PublicKey
} from '@solana/web3.js';
import {
  getSponsorKeypair,
  getRpcConnection,
  resolveAllowedOrigin,
  MIN_REIMBURSEMENT_LAMPORTS,
  MIN_SPONSOR_BALANCE_LAMPORTS
} from './_sponsorConfig.js';

const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const NAME_PROGRAM_ID = new PublicKey('namesLPneWeCrBtEioAZWbmrqNYCvnvAbvejY8hhZ13');
const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

const ALLOWED_DEX_PROGRAMS = new Set([
  'srmqPvymJeFKQ4zGQed1GFppgkRHL9kaELCbyksJtPX',
  '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
  'EUqojwWA2rd19FZrzeBncJsm38Jm1hEhE3zsmX3bRc2o',
  'BJ3jrUzddfuSrZHXSCxMUUQsjKEyLmuuyZebkcaFp2fg',
  '4ckmDgGdxQoPDLUkDT3vHgSAkzA3QRdNq5ywwY4sUSJn',
  'opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb'
]);

const MAX_COMPUTE_UNITS = 600000;
const MAX_MICRO_LAMPORTS = 150000;

// Best-effort in-memory rate limit per IP / user key (within serverless warm instance)
const rateBuckets = new Map();
const RATE_WINDOW_MS = 60000;
const MAX_SPONSOR_PER_MIN = 8;

function checkRateLimit(bucketKey) {
  const now = Date.now();
  const prev = (rateBuckets.get(bucketKey) || []).filter(t => now - t < RATE_WINDOW_MS);
  if (prev.length >= MAX_SPONSOR_PER_MIN) return false;
  prev.push(now);
  rateBuckets.set(bucketKey, prev);
  if (rateBuckets.size > 2000) {
    for (const [k, arr] of rateBuckets.entries()) {
      if (arr.every(t => now - t >= RATE_WINDOW_MS)) rateBuckets.delete(k);
    }
  }
  return true;
}

export default async function handler(req, res) {
  const originHeader = req.headers?.origin;
  const allowedOrigin = resolveAllowedOrigin(originHeader);
  if (originHeader && !allowedOrigin) {
    return res.status(403).json({ error: 'Origin not permitted.' });
  }
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin || 'https://solscavenger.com');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const clientIp =
    (req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown';
  if (!checkRateLimit(`ip:${clientIp}`)) {
    return res.status(429).json({ error: 'Too many gasless requests. Please wait a minute and try again.' });
  }

  try {
    const { transaction } = req.body || {};
    if (!transaction || typeof transaction !== 'string' || transaction.length > 4096) {
      return res.status(400).json({ error: 'Missing or oversized base64 transaction in request body.' });
    }

    const sponsorKeypair = getSponsorKeypair();
    if (!sponsorKeypair) {
      return res.status(503).json({
        error: 'Gasless sponsorship is not configured on this server.',
        code: 'SPONSOR_UNCONFIGURED'
      });
    }

    const connection = getRpcConnection();
    const sponsorPubkey = sponsorKeypair.publicKey;

    // 1. Check sponsor balance
    const sponsorBalance = await connection.getBalance(sponsorPubkey, 'confirmed');
    if (sponsorBalance < MIN_SPONSOR_BALANCE_LAMPORTS) {
      return res.status(503).json({
        error: 'Gasless sponsor pool is currently refilling. Please try again shortly or deposit ~0.0001 SOL.',
        code: 'SPONSOR_BALANCE_LOW'
      });
    }

    // 2. Deserialize transaction
    let tx;
    try {
      tx = Transaction.from(Buffer.from(transaction, 'base64'));
    } catch (parseErr) {
      return res.status(400).json({ error: `Malformed transaction base64: ${parseErr.message}` });
    }

    // 3. Verify feePayer and signature count (only sponsor + 1 user signer)
    if (!tx.feePayer || !tx.feePayer.equals(sponsorPubkey)) {
      return res.status(400).json({
        error: `Transaction feePayer must be the sponsor wallet (${sponsorPubkey.toBase58()}).`
      });
    }
    if (tx.signatures.length > 2) {
      return res.status(400).json({ error: 'Sponsored transaction may only have 1 user signer.' });
    }

    // 4. Verify user's signature before proceeding
    const validSignatures = tx.verifySignatures(false);
    if (!validSignatures) {
      return res.status(400).json({
        error: 'Transaction contains missing or invalid signatures from user.'
      });
    }

    const userSigEntry = tx.signatures.find(s => !s.publicKey.equals(sponsorPubkey));
    if (!userSigEntry || !userSigEntry.signature) {
      return res.status(400).json({ error: 'Missing user signature on sponsored transaction.' });
    }
    if (!checkRateLimit(`pk:${userSigEntry.publicKey.toBase58()}`)) {
      return res.status(429).json({ error: 'Rate limit reached for this wallet. Please wait 60 seconds.' });
    }

    // 5. Strict Instruction & Fee Allowlist Audit
    let totalReimbursedLamports = 0n;
    let cuLimit = 200000;
    let cuPriceMicroLamports = 0;
    let closeOrBurnCount = 0;
    const configuredFeeWallet = (process.env.VITE_FEE_WALLET || process.env.FEE_WALLET || '').trim();

    for (const ix of tx.instructions) {
      const progStr = ix.programId.toBase58();

      // Sponsor must NEVER be an instruction signer, and NEVER writable except as recipient of SystemProgram.Transfer
      for (let i = 0; i < ix.keys.length; i++) {
        const keyMeta = ix.keys[i];
        if (keyMeta.pubkey.equals(sponsorPubkey)) {
          if (keyMeta.isSigner) {
            return res.status(403).json({ error: 'Security violation: Sponsor wallet cannot be an instruction signer.' });
          }
          const isTransferRecipient =
            ix.programId.equals(SystemProgram.programId) &&
            ix.data.length >= 12 &&
            ix.data.readUInt32LE(0) === 2 &&
            i === 1;
          if (keyMeta.isWritable && !isTransferRecipient) {
            return res.status(403).json({ error: 'Security violation: Sponsor wallet cannot be writable in non-reimbursement instructions.' });
          }
        }
      }

      if (ix.programId.equals(ComputeBudgetProgram.programId)) {
        if (ix.data.length < 1) return res.status(400).json({ error: 'Invalid ComputeBudget instruction.' });
        const disc = ix.data[0];
        if (disc === 2 && ix.data.length >= 5) {
          // SetComputeUnitLimit (u32 LE)
          const units = ix.data.readUInt32LE(1);
          if (units > MAX_COMPUTE_UNITS) {
            return res.status(400).json({ error: `Compute unit limit (${units}) exceeds gasless cap (${MAX_COMPUTE_UNITS}).` });
          }
          cuLimit = units;
        } else if (disc === 3 && ix.data.length >= 9) {
          // SetComputeUnitPrice (u64 LE)
          const micro = Number(ix.data.readBigUInt64LE(1));
          if (micro > MAX_MICRO_LAMPORTS) {
            return res.status(400).json({ error: `Priority fee (${micro} microLamports) exceeds gasless cap (${MAX_MICRO_LAMPORTS}).` });
          }
          cuPriceMicroLamports = micro;
        } else if (disc !== 0 && disc !== 1) {
          return res.status(400).json({ error: 'Unsupported ComputeBudget instruction.' });
        }
      } else if (ix.programId.equals(TOKEN_PROGRAM_ID) || ix.programId.equals(TOKEN_2022_PROGRAM_ID)) {
        if (ix.data.length < 1) return res.status(400).json({ error: 'Empty SPL Token instruction.' });
        const opcode = ix.data[0];
        // Allow ONLY Burn (8) and CloseAccount (9)
        if (opcode !== 8 && opcode !== 9) {
          return res.status(403).json({ error: `Disallowed SPL Token opcode (${opcode}) in gasless transaction.` });
        }
        if (opcode === 9) closeOrBurnCount++;
      } else if (ALLOWED_DEX_PROGRAMS.has(progStr)) {
        closeOrBurnCount++;
      } else if (ix.programId.equals(NAME_PROGRAM_ID)) {
        if (ix.data.length < 1 || ix.data[0] !== 2) {
          return res.status(403).json({ error: 'Only SNS Delete Name Registry is permitted.' });
        }
        closeOrBurnCount++;
      } else if (ix.programId.equals(MEMO_PROGRAM_ID)) {
        if (ix.data.length > 128) {
          return res.status(400).json({ error: 'Memo payload too large.' });
        }
      } else if (ix.programId.equals(SystemProgram.programId)) {
        if (ix.data.length < 12 || ix.data.readUInt32LE(0) !== 2) {
          return res.status(403).json({ error: 'Only SystemProgram.Transfer is permitted in gasless transactions.' });
        }
        const from = ix.keys[0]?.pubkey;
        const to = ix.keys[1]?.pubkey;
        const lamports = ix.data.readBigUInt64LE(4);
        if (!from || !to || from.equals(sponsorPubkey)) {
          return res.status(403).json({ error: 'Security violation: Sponsor wallet cannot be the debit source of a transfer.' });
        }
        if (to.equals(sponsorPubkey)) {
          totalReimbursedLamports += lamports;
        } else if (!configuredFeeWallet || to.toBase58() !== configuredFeeWallet) {
          return res.status(403).json({ error: 'Gasless SystemProgram transfers may only target the sponsor or protocol fee wallet.' });
        }
      } else {
        return res.status(403).json({ error: `Program ${progStr} is not permitted in gasless sponsorship.` });
      }
    }

    if (closeOrBurnCount === 0) {
      return res.status(400).json({ error: 'Sponsored transaction must close at least one rent-bearing account.' });
    }

    const baseFeeLamports = 5000 * tx.signatures.length; // 10,000 for 2 signatures (sponsor + user)
    const priorityFeeLamports = Math.ceil((cuLimit * cuPriceMicroLamports) / 1_000_000);
    const requiredReimbursement = Math.max(MIN_REIMBURSEMENT_LAMPORTS, baseFeeLamports + priorityFeeLamports);

    if (totalReimbursedLamports < BigInt(requiredReimbursement)) {
      return res.status(400).json({
        error: `Insufficient sponsor reimbursement (${totalReimbursedLamports} < ${requiredReimbursement} lamports required to cover network fees).`
      });
    }

    // 6. Pre-signing on-chain simulation
    const simResult = await connection.simulateTransaction(tx, [sponsorKeypair]);
    if (simResult.value?.err) {
      console.warn('Simulation failed for gasless tx:', simResult.value.err, simResult.value.logs);
      return res.status(400).json({
        error: `Simulation failed: ${JSON.stringify(simResult.value.err)}`,
        logs: simResult.value.logs?.slice(-5)
      });
    }

    // 7. Sponsor co-signs transaction as fee payer
    tx.partialSign(sponsorKeypair);

    if (!tx.verifySignatures(true)) {
      return res.status(500).json({ error: 'Failed to verify complete signatures after co-signing.' });
    }

    // 8. Broadcast to Solana blockchain
    const rawTx = tx.serialize();
    const signature = await connection.sendRawTransaction(rawTx, {
      skipPreflight: true,
      maxRetries: 5
    });

    console.log(`[Gasless Sponsor] Broadcasted sponsored transaction: ${signature}`);

    return res.status(200).json({
      success: true,
      signature
    });
  } catch (err) {
    console.error('Error in /api/sponsor:', err);
    return res.status(500).json({
      error: err.message || 'Internal server error while sponsoring transaction.'
    });
  }
}

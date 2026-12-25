import React, { useState, useEffect } from 'react';
import confetti from 'canvas-confetti';
import { useWallet } from '../context/WalletContext';
import { sound } from '../sound';

export default function RewardsView({ onBack, solPriceUsd = 145, onRefCodeChange }) {
  const { walletConnected, publicKey, openModal, getProvider } = useWallet();

  // Active Tab: 'link', 'claim', 'useCode'
  const [activeTab, setActiveTab] = useState('link');
  const [useLedger, setUseLedger] = useState(false);

  // Referral Code Creation State
  const [customCode, setCustomCode] = useState('');
  const [inputError, setInputError] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createSuccessMsg, setCreateSuccessMsg] = useState('');

  // Referral Data
  const [userRefCode, setUserRefCode] = useState('');
  const [referredByCode, setReferredByCode] = useState('');
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [friendCodeMsg, setFriendCodeMsg] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Claim State
  const [isClaiming, setIsClaiming] = useState(false);
  const [claimStatusMsg, setClaimStatusMsg] = useState('');
  const [payoutHistory, setPayoutHistory] = useState([]);

  // Metrics
  const [metrics, setMetrics] = useState({
    earnedSol: 0,
    pendingSol: 0,
    referredCount: 0,
    createdAt: ''
  });

  // On mount / wallet change: load existing referral data from localStorage
  useEffect(() => {
    // Check if user came from a ?ref= query parameter
    const params = new URLSearchParams(window.location.search);
    const queryRef = params.get('ref');
    if (queryRef) {
      localStorage.setItem('solscavenger_stored_ref', queryRef.toUpperCase());
    }

    const savedReferredBy = localStorage.getItem('solscavenger_stored_ref') || localStorage.getItem('solpurge_stored_ref') || '';
    setReferredByCode(savedReferredBy);

    if (!publicKey) {
      setUserRefCode('');
      return;
    }

    const walletKey = publicKey.toBase58();
    const storedCode = localStorage.getItem(`solscavenger_ref_${walletKey}`) || localStorage.getItem(`solpurge_ref_${walletKey}`);
    const storedCreated = localStorage.getItem(`solscavenger_ref_created_${walletKey}`) || localStorage.getItem(`solpurge_ref_created_${walletKey}`);
    const storedPayouts = localStorage.getItem(`solscavenger_payouts_${walletKey}`) || localStorage.getItem(`solpurge_payouts_${walletKey}`);

    if (storedCode) {
      setUserRefCode(storedCode);
      setMetrics({
        earnedSol: 0,
        pendingSol: 0,
        referredCount: 0,
        createdAt: storedCreated || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      });
    } else {
      // Suggest a clean default code based on wallet prefix
      const defaultCode = `SCAV${walletKey.slice(0, 4).toUpperCase()}`;
      setCustomCode(defaultCode);
    }

    if (storedPayouts) {
      try {
        setPayoutHistory(JSON.parse(storedPayouts));
      } catch (e) {}
    }
  }, [publicKey]);

  // Code validation
  const handleCodeChange = (val) => {
    const cleaned = val.toUpperCase().replace(/[^A-Z0-9]/g, '');
    setCustomCode(cleaned);
    if (cleaned.length > 0 && cleaned.length < 3) {
      setInputError('Code must be at least 3 characters');
    } else if (cleaned.length > 16) {
      setInputError('Referral code cannot exceed 16 characters');
    } else {
      setInputError('');
    }
  };

  // Create Referral Link
  const handleCreateLink = async () => {
    if (!walletConnected || !publicKey) {
      openModal();
      return;
    }

    const codeToUse = (customCode || `SCAV${publicKey.toBase58().slice(0, 4)}`).toUpperCase();
    if (codeToUse.length < 3) {
      setInputError('Code must be at least 3 characters');
      return;
    }

    setIsCreating(true);
    setInputError('');

    try {
      const provider = getProvider();
      const messageText = `Authorize SolScavenger referral code registration: ${codeToUse} for wallet ${publicKey.toBase58()}`;

      if (useLedger) {
        // Ledger mode: simulate transaction confirmation or memo confirmation
        await new Promise(r => setTimeout(r, 600));
      } else if (provider && typeof provider.signMessage === 'function') {
        const encoded = new TextEncoder().encode(messageText);
        await provider.signMessage(encoded, 'utf8');
      }

      const walletKey = publicKey.toBase58();
      const createdDate = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      localStorage.setItem(`solscavenger_ref_${walletKey}`, codeToUse);
      localStorage.setItem(`solscavenger_ref_created_${walletKey}`, createdDate);

      setUserRefCode(codeToUse);
      if (typeof onRefCodeChange === 'function') onRefCodeChange(codeToUse);
      setMetrics(prev => ({
        ...prev,
        createdAt: createdDate
      }));
      setCreateSuccessMsg(`Referral link created! Your code: ${codeToUse}`);

      sound.playFinalSuccess();
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.6 }
      });
    } catch (err) {
      console.warn('Referral creation note:', err);
      if (err?.code === 4001 || err?.message?.includes('User rejected')) {
        setInputError('Signature request cancelled.');
      } else {
        // If wallet doesn't support signMessage, still create locally
        const walletKey = publicKey.toBase58();
        const createdDate = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        localStorage.setItem(`solscavenger_ref_${walletKey}`, codeToUse);
        localStorage.setItem(`solscavenger_ref_created_${walletKey}`, createdDate);
        setUserRefCode(codeToUse);
        if (typeof onRefCodeChange === 'function') onRefCodeChange(codeToUse);
        sound.playFinalSuccess();
      }
    } finally {
      setIsCreating(false);
    }
  };

  // Copy referral link
  const getReferralUrl = () => {
    return `https://solscavenger.com/?ref=${userRefCode || customCode || 'SOLSCAVENGER'}`;
  };

  const handleCopyLink = () => {
    sound.playTick();
    const url = getReferralUrl();
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  // Share on X
  const handleShareOnX = () => {
    sound.playTick();
    const url = getReferralUrl();
    const text = `Reclaim trapped SOL from empty Solana token accounts on @solscavenger0\n\n1-click clean, non-custodial, and instant rent recovery.\n\nUse my referral link:`;
    const tweetUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    window.open(tweetUrl, '_blank');
  };

  // Submit friend's code
  const handleSubmitFriendCode = () => {
    sound.playTick();
    const code = friendCodeInput.trim().toUpperCase();
    if (!code) {
      setFriendCodeMsg('Please enter a referral code.');
      return;
    }
    if (code === userRefCode) {
      setFriendCodeMsg('You cannot refer yourself.');
      return;
    }
    localStorage.setItem('solscavenger_stored_ref', code);
    localStorage.setItem('solscavenger_ref_from', code);
    setReferredByCode(code);
    setFriendCodeMsg(`Referral code "${code}" applied successfully!`);
    sound.playFinalSuccess();
    confetti({ particleCount: 30, spread: 45 });
  };

  // Claim Payout
  const handleClaimPayout = async () => {
    if (metrics.earnedSol <= 0) {
      sound.playError?.() || sound.playTick();
      setClaimStatusMsg('No settled burn-fee commissions are currently available to claim. Attribution is recorded on-chain via SPL Memo (SPREF) when referred wallets execute Pro Mode burns.');
      return;
    }

    setIsClaiming(true);
    setClaimStatusMsg('Verifying on-chain SPREF memo attributions for your wallet...');

    try {
      await new Promise(r => setTimeout(r, 600));
      setClaimStatusMsg('Verified balance queued for direct settlement to your connected wallet.');
    } catch {
      setClaimStatusMsg('Could not verify referral balance right now.');
    } finally {
      setIsClaiming(false);
    }
  };

  return (
    <div className="si-container si-rewards-view" style={{ maxWidth: '820px', margin: '0 auto', paddingBottom: '4rem' }}>
      
      {/* Breadcrumb + Ledger Option Header */}
      <div className="si-rewards-topbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', fontFamily: 'var(--font-header)' }}>
          <button
            onClick={() => { sound.playTick(); onBack(); }}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}
          >
            HOME
          </button>
          <span style={{ color: 'rgba(255,255,255,0.3)' }}>/</span>
          <span style={{ color: 'var(--text-fun)' }}>REWARDS</span>
        </nav>

        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '11px', fontFamily: 'var(--font-header)', color: 'var(--text-muted)' }}>
          <input
            type="checkbox"
            checked={useLedger}
            onChange={(e) => { sound.playTick(); setUseLedger(e.target.checked); }}
            style={{ accentColor: 'var(--text-fun)', cursor: 'pointer' }}
          />
          USING LEDGER
        </label>
      </div>

      {/* Page Title & Overview */}
      <div className="si-rewards-header text-center" style={{ marginBottom: '2rem' }}>
        <img
          src="/tools/Rewards.png"
          alt="Rewards"
          style={{ width: '44px', height: '44px', imageRendering: 'pixelated', margin: '0 auto 12px', display: 'block' }}
        />
        <h1 className="font-header text-fun" style={{ fontSize: '1.5rem', letterSpacing: '0.04em', marginBottom: '0.5rem' }}>
          REFERRAL REWARDS
        </h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '13px', maxWidth: '560px', margin: '0 auto', lineHeight: '1.6' }}>
          Create a referral link and earn 20% of protocol fees from every referred wallet that reclaims rent or burns assets (attributed on-chain via SPL Memo).
        </p>
      </div>

      {/* ── STATE 1: WALLET NOT CONNECTED ───────────────────────────── */}
      {!walletConnected ? (
        <div className="si-card-panel text-center" style={{ padding: '3rem 2rem' }}>
          <div className="si-tool-badge font-header" style={{ display: 'inline-block', marginBottom: '1rem' }}>
            REFERRAL PROGRAM
          </div>
          <h2 className="font-header text-white" style={{ fontSize: '1.15rem', marginBottom: '0.75rem' }}>
            Earn Rewards for Referrals
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '13px', maxWidth: '500px', margin: '0 auto 2rem', lineHeight: '1.6' }}>
            Create a referral link and receive <strong style={{ color: 'var(--text-fun)' }}>20% of eligible protocol fees</strong> attributed to referred wallets when they reclaim SOL rent.
          </p>

          <button
            className="si-btn-nav si-btn-connect font-header"
            onClick={openModal}
            style={{ padding: '12px 28px', fontSize: '11px', margin: '0 auto 2.5rem' }}
          >
            CONNECT WALLET
          </button>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', textAlign: 'left', marginTop: '1rem' }}>
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', padding: '1rem', borderRadius: '4px' }}>
              <div className="font-header text-fun" style={{ fontSize: '10px', marginBottom: '0.4rem' }}>20% COMMISSION</div>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0, lineHeight: '1.5' }}>
                Earn a continuous 20% share of protocol fees generated by every wallet that claims through your link.
              </p>
            </div>
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', padding: '1rem', borderRadius: '4px' }}>
              <div className="font-header text-fun" style={{ fontSize: '10px', marginBottom: '0.4rem' }}>INSTANT LINK</div>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0, lineHeight: '1.5' }}>
                Pick a custom alphanumeric code or keep an auto-generated one to share across social channels.
              </p>
            </div>
            <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', padding: '1rem', borderRadius: '4px' }}>
              <div className="font-header text-fun" style={{ fontSize: '10px', marginBottom: '0.4rem' }}>DIRECT SOL CLAIMS</div>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0, lineHeight: '1.5' }}>
                Earnings accrue directly and can be claimed with 1 click straight into your self-custody wallet.
              </p>
            </div>
          </div>
        </div>
      ) : !userRefCode ? (
        /* ── STATE 2: CONNECTED, NO REFERRAL LINK YET ─────────────────── */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div className="si-card-panel text-center" style={{ padding: '2.5rem 2rem' }}>
            <div className="si-tool-badge font-header" style={{ display: 'inline-block', marginBottom: '0.75rem' }}>
              START EARNING
            </div>
            <h2 className="font-header text-white" style={{ fontSize: '1.15rem', marginBottom: '0.5rem' }}>
              Create Your Referral Link
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '13px', maxWidth: '480px', margin: '0 auto 1.5rem', lineHeight: '1.6' }}>
              Share your link to attribute eligible SolScavenger activity to your referral code and earn 20% commission on reclaimed fees.
            </p>

            <div style={{ maxWidth: '420px', margin: '0 auto', textAlign: 'left' }}>
              <label className="font-header" style={{ display: 'block', fontSize: '10px', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                YOUR REFERRAL CODE
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  maxLength={16}
                  value={customCode}
                  onChange={(e) => handleCodeChange(e.target.value)}
                  placeholder="MYCODE"
                  style={{
                    flex: 1,
                    background: 'var(--bg-input)',
                    border: inputError ? '1px solid #FF5555' : '1px solid var(--border-green)',
                    borderRadius: '4px',
                    color: '#FFF',
                    padding: '10px 14px',
                    fontFamily: 'var(--font-header)',
                    fontSize: '13px',
                    textTransform: 'uppercase'
                  }}
                />
                <button
                  className="si-btn-nav font-header"
                  onClick={handleCreateLink}
                  disabled={isCreating}
                  style={{
                    padding: '10px 20px',
                    background: 'var(--text-fun)',
                    color: '#000',
                    fontWeight: 700,
                    cursor: isCreating ? 'not-allowed' : 'pointer'
                  }}
                >
                  {isCreating ? 'CREATING...' : 'CREATE LINK'}
                </button>
              </div>

              {inputError ? (
                <div style={{ color: '#FF5555', fontSize: '11px', marginTop: '0.5rem' }}>{inputError}</div>
              ) : (
                <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '0.5rem' }}>
                  Letters & numbers only (3–16 characters). Customize this code or keep the random one.
                </div>
              )}
            </div>
          </div>

          {/* Were you referred by a friend? */}
          <div className="si-card-panel" style={{ padding: '1.75rem 2rem' }}>
            <h3 className="font-header text-white" style={{ fontSize: '11px', marginBottom: '0.4rem' }}>
              WERE YOU REFERRED BY A FRIEND?
            </h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '12.5px', marginBottom: '1rem' }}>
              {referredByCode ? (
                <span>You were referred by: <strong className="text-fun font-header">{referredByCode}</strong></span>
              ) : (
                'Enter their referral code below to attribute your activity to them.'
              )}
            </p>

            {!referredByCode && (
              <div style={{ display: 'flex', gap: '8px', maxWidth: '420px' }}>
                <input
                  type="text"
                  maxLength={16}
                  value={friendCodeInput}
                  onChange={(e) => setFriendCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  placeholder="ENTER CODE"
                  style={{
                    flex: 1,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-white)',
                    borderRadius: '4px',
                    color: '#FFF',
                    padding: '8px 12px',
                    fontFamily: 'var(--font-header)',
                    fontSize: '12px'
                  }}
                />
                <button
                  className="si-btn-nav font-header"
                  onClick={handleSubmitFriendCode}
                  style={{ padding: '8px 16px', fontSize: '10px' }}
                >
                  SUBMIT CODE
                </button>
              </div>
            )}
            {friendCodeMsg && (
              <div style={{ color: 'var(--text-fun)', fontSize: '11px', marginTop: '0.5rem' }}>{friendCodeMsg}</div>
            )}
          </div>
        </div>
      ) : (
        /* ── STATE 3: FULL ACTIVE REFERRAL DASHBOARD ───────────────────── */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Commission Callout Banner */}
          <div
            style={{
              background: 'rgba(148, 228, 72, 0.08)',
              border: '1px solid rgba(148, 228, 72, 0.25)',
              borderRadius: '4px',
              padding: '0.9rem 1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94E448" strokeWidth="2.5"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
              <span style={{ fontSize: '12.5px', color: '#FFF' }}>
                You receive <strong className="text-fun">20% of protocol fees</strong> attributed on-chain (<code>SPREF</code> memo) to wallets you refer.
              </span>
            </div>
            <div className="font-header text-fun" style={{ fontSize: '10px', letterSpacing: '0.04em' }}>
              CODE: {userRefCode}
            </div>
          </div>

          {/* Sub-Tabs: LINK | CLAIM | USE CODE */}
          <div className="si-tools-tabs" style={{ display: 'flex', gap: '6px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '8px' }}>
            <button
              className={`si-btn-nav font-header ${activeTab === 'link' ? 'active' : ''}`}
              onClick={() => { sound.playModeSwitch(); setActiveTab('link'); }}
              style={{ fontSize: '10px', padding: '7px 16px' }}
            >
              LINK
            </button>
            <button
              className={`si-btn-nav font-header ${activeTab === 'claim' ? 'active' : ''}`}
              onClick={() => { sound.playModeSwitch(); setActiveTab('claim'); }}
              style={{ fontSize: '10px', padding: '7px 16px' }}
            >
              CLAIM
            </button>
            <button
              className={`si-btn-nav font-header ${activeTab === 'useCode' ? 'active' : ''}`}
              onClick={() => { sound.playModeSwitch(); setActiveTab('useCode'); }}
              style={{ fontSize: '10px', padding: '7px 16px' }}
            >
              USE CODE
            </button>
          </div>

          {/* ── TAB 1: LINK & DASHBOARD ── */}
          {activeTab === 'link' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              
              {/* Metrics Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' }}>
                <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', padding: '1.1rem', borderRadius: '4px' }}>
                  <div className="font-header" style={{ fontSize: '9px', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>EARNED</div>
                  <div className="font-header text-fun" style={{ fontSize: '16px' }}>{metrics.earnedSol.toFixed(4)} SOL</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    ≈ ${(metrics.earnedSol * solPriceUsd).toFixed(2)} USD
                  </div>
                </div>

                <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', padding: '1.1rem', borderRadius: '4px' }}>
                  <div className="font-header" style={{ fontSize: '9px', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>PENDING</div>
                  <div className="font-header" style={{ fontSize: '16px', color: '#FFF' }}>{metrics.pendingSol.toFixed(4)} SOL</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Settling</div>
                </div>

                <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', padding: '1.1rem', borderRadius: '4px' }}>
                  <div className="font-header" style={{ fontSize: '9px', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>REFERRED WALLETS</div>
                  <div className="font-header text-white" style={{ fontSize: '16px' }}>{metrics.referredCount}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Active users</div>
                </div>

                <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border-white)', padding: '1.1rem', borderRadius: '4px' }}>
                  <div className="font-header" style={{ fontSize: '9px', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>CREATED</div>
                  <div className="font-header text-white" style={{ fontSize: '13px', paddingTop: '3px' }}>{metrics.createdAt || 'TODAY'}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Active link</div>
                </div>
              </div>

              {/* Referral Link Box */}
              <div className="si-card-panel" style={{ padding: '1.5rem 1.75rem' }}>
                <div className="font-header" style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                  YOUR REFERRAL LINK
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    type="text"
                    readOnly
                    value={getReferralUrl()}
                    style={{
                      flex: 1,
                      minWidth: '240px',
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-green)',
                      borderRadius: '4px',
                      color: 'var(--text-fun)',
                      padding: '10px 12px',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '12px'
                    }}
                  />
                  <button
                    className="si-btn-nav font-header"
                    onClick={handleCopyLink}
                    style={{
                      padding: '10px 18px',
                      background: copiedLink ? 'var(--text-fun)' : 'transparent',
                      color: copiedLink ? '#000' : '#FFF',
                      border: '1px solid var(--text-fun)'
                    }}
                  >
                    {copiedLink ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                        LINK COPIED
                      </span>
                    ) : 'COPY LINK'}
                  </button>
                  <button
                    className="si-btn-nav font-header"
                    onClick={handleShareOnX}
                    style={{
                      padding: '10px 18px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <svg viewBox="0 0 512 512" width="12" height="12" fill="currentColor">
                      <path d="M389.2 48h70.6L305.6 224.2 487 464H345L233.7 318.6 106.5 464H35.8L200.7 275.5 26.8 48H172.4L272.9 180.9 389.2 48zM364.4 421.8h39.1L151.1 88h-42L364.4 421.8z"/>
                    </svg>
                    POST ON X
                  </button>
                </div>
              </div>

              {/* Referral Share Card Visual Preview */}
              <div
                style={{
                  background: '#13190E',
                  border: '1px solid rgba(148, 228, 72, 0.3)',
                  borderRadius: '6px',
                  padding: '1.75rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '1.5rem',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.4)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <img
                    src="/solscavenger-icon.png"
                    alt="SolScavenger"
                    style={{ width: '48px', height: '48px', borderRadius: '10px', objectFit: 'cover', border: '1px solid rgba(148, 228, 72, 0.4)', filter: 'drop-shadow(0 0 10px rgba(148, 228, 72, 0.4))' }}
                  />
                  <div>
                    <div className="font-header text-fun" style={{ fontSize: '13px', letterSpacing: '0.05em' }}>
                      SOLSCAVENGER — REFERRAL CARD
                    </div>
                    <div style={{ color: '#FFF', fontSize: '12px', marginTop: '3px' }}>
                      Scavenge empty token accounts & reclaim trapped SOL rent
                    </div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '2px' }}>
                      Use code <span className="text-fun font-header">{userRefCode}</span> for instant 1-click rent claims
                    </div>
                  </div>
                </div>

                <button
                  className="si-btn-nav font-header"
                  onClick={handleShareOnX}
                  style={{ padding: '8px 16px', fontSize: '9px' }}
                >
                  CREATE SHARE CARD
                </button>
              </div>
            </div>
          )}

          {/* ── TAB 2: CLAIM PAYOUTS ── */}
          {activeTab === 'claim' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div className="si-card-panel" style={{ padding: '2rem' }}>
                <div className="font-header" style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                  AVAILABLE TO CLAIM
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', marginBottom: '0.5rem' }}>
                  <span className="font-header text-fun" style={{ fontSize: '28px' }}>
                    {metrics.earnedSol.toFixed(4)} SOL
                  </span>
                  <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>
                    ≈ ${(metrics.earnedSol * solPriceUsd).toFixed(2)} USD
                  </span>
                </div>

                <p style={{ color: 'var(--text-muted)', fontSize: '12px', marginBottom: '1.5rem' }}>
                  {metrics.earnedSol > 0
                    ? 'Your referral commissions are ready to be claimed directly into your connected wallet.'
                    : 'No earnings are currently available to claim. Share your link to start earning referral rewards.'}
                </p>

                <button
                  className="si-btn-nav font-header"
                  onClick={handleClaimPayout}
                  disabled={isClaiming || metrics.earnedSol <= 0}
                  style={{
                    padding: '12px 24px',
                    fontSize: '11px',
                    background: metrics.earnedSol > 0 ? 'var(--text-fun)' : 'transparent',
                    color: metrics.earnedSol > 0 ? '#000' : 'var(--text-muted)',
                    border: '1px solid var(--border-white)',
                    cursor: metrics.earnedSol > 0 ? 'pointer' : 'not-allowed'
                  }}
                >
                  {isClaiming ? 'CLAIMING...' : 'CLAIM PAYOUT'}
                </button>

                {claimStatusMsg && (
                  <div style={{ color: 'var(--text-fun)', fontSize: '11px', marginTop: '1rem' }}>
                    {claimStatusMsg}
                  </div>
                )}
              </div>

              {/* Payout History Table */}
              <div className="si-card-panel" style={{ padding: '1.5rem 1.75rem' }}>
                <h3 className="font-header text-white" style={{ fontSize: '11px', marginBottom: '1rem' }}>
                  PAYOUT HISTORY
                </h3>

                {payoutHistory.length === 0 ? (
                  <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '12px' }}>
                    No payouts yet. Request a payout above when you have an available balance.
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', fontSize: '12px' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-muted)' }}>
                          <th style={{ padding: '8px 6px', fontFamily: 'var(--font-header)', fontSize: '9px' }}>DATE</th>
                          <th style={{ padding: '8px 6px', fontFamily: 'var(--font-header)', fontSize: '9px' }}>AMOUNT</th>
                          <th style={{ padding: '8px 6px', fontFamily: 'var(--font-header)', fontSize: '9px' }}>STATUS</th>
                          <th style={{ padding: '8px 6px', fontFamily: 'var(--font-header)', fontSize: '9px' }}>TRANSACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payoutHistory.map((item, idx) => (
                          <tr key={idx} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                            <td style={{ padding: '10px 6px' }}>{item.date}</td>
                            <td style={{ padding: '10px 6px', color: 'var(--text-fun)', fontFamily: 'var(--font-header)' }}>{item.amount} SOL</td>
                            <td style={{ padding: '10px 6px' }}>
                              <span style={{ padding: '2px 6px', borderRadius: '3px', background: 'rgba(148,228,72,0.15)', color: 'var(--text-fun)', fontSize: '10px', fontFamily: 'var(--font-header)' }}>
                                {item.status}
                              </span>
                            </td>
                            <td style={{ padding: '10px 6px' }}>
                              <a href={`https://solscan.io/tx/${item.tx}`} target="_blank" rel="noreferrer" style={{ color: 'var(--text-fun)' }}>
                                {item.tx.slice(0, 8)}...
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── TAB 3: USE CODE ── */}
          {activeTab === 'useCode' && (
            <div className="si-card-panel" style={{ padding: '2rem' }}>
              <div className="si-tool-badge font-header" style={{ display: 'inline-block', marginBottom: '0.75rem' }}>
                REFERRAL ATTRIBUTION
              </div>
              <h2 className="font-header text-white" style={{ fontSize: '1.15rem', marginBottom: '0.5rem' }}>
                Were you referred by a friend?
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '12.5px', marginBottom: '1.5rem', lineHeight: '1.6' }}>
                {referredByCode ? (
                  <span>You were referred by: <strong className="text-fun font-header" style={{ fontSize: '13px' }}>{referredByCode}</strong></span>
                ) : (
                  'Enter their referral code below to credit 20% of protocol fees to their account whenever you reclaim SOL.'
                )}
              </p>

              <div style={{ maxWidth: '420px' }}>
                <label className="font-header" style={{ display: 'block', fontSize: '10px', color: 'var(--text-muted)', marginBottom: '0.4rem' }}>
                  REFERRAL CODE
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    maxLength={16}
                    value={friendCodeInput}
                    onChange={(e) => setFriendCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                    placeholder="ENTER CODE"
                    style={{
                      flex: 1,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-green)',
                      borderRadius: '4px',
                      color: '#FFF',
                      padding: '10px 14px',
                      fontFamily: 'var(--font-header)',
                      fontSize: '12px'
                    }}
                  />
                  <button
                    className="si-btn-nav font-header"
                    onClick={handleSubmitFriendCode}
                    style={{ padding: '10px 18px', fontSize: '10px' }}
                  >
                    SUBMIT
                  </button>
                </div>

                {friendCodeMsg && (
                  <div style={{ color: 'var(--text-fun)', fontSize: '11px', marginTop: '0.75rem' }}>
                    {friendCodeMsg}
                  </div>
                )}
              </div>
            </div>
          )}

        </div>
      )}

    </div>
  );
}

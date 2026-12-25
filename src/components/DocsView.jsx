import React, { useState } from 'react';
import { sound } from '../sound';

const SECTION_ALIASES = {
  'burn-tokens-reclaim-sol': 'overview',
  'rent-recovery': 'overview',
  'security': 'security-policy'
};

function resolveSectionId(id) {
  if (!id) return 'overview';
  return SECTION_ALIASES[id] || id;
}

export default function DocsView({ initialSection = 'overview', onBack }) {
  const [activeSection, setActiveSection] = useState(() => resolveSectionId(initialSection));
  const [prevInitial, setPrevInitial] = useState(initialSection);
  if (initialSection !== prevInitial) {
    setPrevInitial(initialSection);
    setActiveSection(resolveSectionId(initialSection));
  }
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  const navItems = [
    {
      group: 'GETTING STARTED',
      items: [
        { id: 'overview',          title: 'Overview' },
        { id: 'connecting-wallet', title: 'Connecting Your Wallet' },
        { id: 'fun-mode',          title: '1-Click Mode — Fast Reclaim' },
        { id: 'pro-mode',          title: 'Pro Mode — Full Asset Control' },
        { id: 'faq',               title: 'FAQ & Rent Mechanics' },
      ]
    },
    {
      group: 'RECLAIM FROM TRADING BOTS',
      items: [
        { id: 'bonkbot', title: 'Bonkbot Wallets' },
        { id: 'trojan',  title: 'Trojan Bot Wallets' },
        { id: 'photon',  title: 'Photon Wallets' },
        { id: 'bullx',   title: 'BullX Wallets' },
      ]
    },
    {
      group: 'TOOLS & UTILITIES',
      items: [
        { id: 'revoke-approvals',   title: 'Revoke Token Approvals' },
        { id: 'tax-loss-harvester', title: 'Tax Loss Harvester' },
        { id: 'mass-send',          title: 'Mass Send' },
        { id: 'swap-guide',         title: 'Token Swap via Jupiter' },
        { id: 'stuck-tokens',       title: 'Stuck Token Recovery' },
      ]
    },
    {
      group: 'LEGAL & COMPLIANCE',
      items: [
        { id: 'terms-of-use',    title: 'Terms of Use' },
        { id: 'privacy-policy',  title: 'Privacy Policy' },
        { id: 'security-policy', title: 'Security Policy & Bug Bounty' },
      ]
    },
    {
      group: 'DEVELOPERS',
      items: [
        { id: 'api-documentation', title: 'Solana Blinks & API' },
      ]
    }
  ];

  const handleSelectSection = (id) => {
    sound.playTick();
    setActiveSection(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopyLink = () => {
    sound.playTick();
    navigator.clipboard?.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const filteredNavItems = navItems.map(group => ({
    ...group,
    items: group.items.filter(item =>
      item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      group.group.toLowerCase().includes(searchQuery.toLowerCase())
    )
  })).filter(group => group.items.length > 0);

  return (
    <div className="si-docs-layout">
      {/* Sidebar Navigation */}
      <aside className="si-docs-sidebar">
        <div className="si-docs-search-box">
          <svg viewBox="0 0 512 512" width="13" height="13" fill="rgba(255,255,255,0.4)">
            <path d="M416 208c0 45.9-14.9 88.3-40 122.7L502.6 457.4c12.5 12.5 12.5 32.8 0 45.3s-32.8 12.5-45.3 0L330.7 376c-34.4 25.2-76.8 40-122.7 40C93.1 416 0 322.9 0 208S93.1 0 208 0s208 93.1 208 208zM208 352a144 144 0 1 0 0-288 144 144 0 1 0 0 288z"/>
          </svg>
          <input
            type="text"
            placeholder="Search documentation..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="si-docs-search-input"
          />
        </div>

        <div className="si-docs-nav-groups">
          {filteredNavItems.map((group, gIdx) => (
            <div key={gIdx} className="si-docs-group">
              <div className="si-docs-group-title font-header">{group.group}</div>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  className={`si-docs-nav-item ${activeSection === item.id ? 'active' : ''}`}
                  onClick={() => handleSelectSection(item.id)}
                >
                  <span className="si-docs-nav-text">{item.title}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </aside>

      {/* Main Content Area */}
      <article className="si-docs-content">
        <div className="si-docs-top-bar">
          <div className="si-docs-breadcrumb">
            <span style={{ color: 'var(--text-muted)' }}>Docs</span>
            <span style={{ margin: '0 6px', color: 'var(--text-muted)' }}>/</span>
            <span className="text-fun font-header" style={{ fontSize: '11px' }}>
              {navItems.flatMap(g => g.items).find(i => i.id === activeSection)?.title || activeSection}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="si-btn-nav font-header" onClick={handleCopyLink} style={{ fontSize: '9px', padding: '4px 10px' }}>
              {copiedLink ? 'COPIED!' : 'SHARE'}
            </button>
            <button className="si-btn-nav font-header" onClick={onBack} style={{ fontSize: '9px', padding: '4px 10px', borderColor: 'var(--text-fun)', color: 'var(--text-fun)' }}>
              LAUNCH APP
            </button>
          </div>
        </div>

        {/* 1. Overview */}
        {activeSection === 'overview' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Recover Trapped SOL From Your Wallet</h1>
            <p className="si-docs-lead">
              SOLSCAVENGER is a non-custodial Solana wallet cleaner. When you trade tokens, receive airdrops, or use trading bots, Solana creates token accounts that lock up a SOL deposit — even after those tokens are sold. SOLSCAVENGER locates these dormant accounts and returns the trapped funds directly to your wallet, with no middleman and no custody of your keys.
            </p>

            <div className="si-docs-alert info">
              <div className="si-docs-alert-title font-header">WHY DOES SOL GET TRAPPED?</div>
              <p>
                The Solana network requires a minimum SOL balance — called a rent-exempt deposit — to keep data stored on-chain. Every SPL token account creation locks exactly <strong>0.00203928 SOL</strong>. After you sell all tokens in an account, the account itself stays open on the ledger and continues holding that deposit until you explicitly close it. Across hundreds of trades, this accumulates into a substantial recoverable balance that most wallets never surface.
              </p>
            </div>

            <h2 className="si-docs-h2 font-header">What You Can Recover</h2>
            <div className="si-docs-grid-cards">
              <div className="si-docs-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <img src="/tools/Incinerator.png" alt="" style={{ width: '28px', height: '28px', imageRendering: 'pixelated' }} />
                  <div className="si-docs-card-badge font-header">+0.00204 SOL EACH</div>
                </div>
                <h3 className="font-header">Empty Token Accounts</h3>
                <p>Any SPL or Token-2022 account drained to a zero balance. The safest category — no tokens are destroyed. The account ceases to exist and the rent deposit is returned to you.</p>
              </div>
              <div className="si-docs-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <img src="/tools/Burning.png" alt="" style={{ width: '28px', height: '28px', imageRendering: 'pixelated' }} />
                  <div className="si-docs-card-badge font-header">+0.00204 SOL EACH</div>
                </div>
                <h3 className="font-header">Spam Tokens & Rugpulls</h3>
                <p>Worthless tokens with no active liquidity on any DEX. Burning the token balance allows the account to be closed, unlocking the rent deposit beneath it.</p>
              </div>
              <div className="si-docs-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <img src="/tools/TaxLoss.png" alt="" style={{ width: '28px', height: '28px', imageRendering: 'pixelated' }} />
                  <div className="si-docs-card-badge font-header">+0.00204 SOL EACH</div>
                </div>
                <h3 className="font-header">Unwanted NFTs</h3>
                <p>Standard Metaplex NFTs — scam airdrops, abandoned collections, or duplicates. Burning the edition record allows full rent recovery from both the token account and the on-chain metadata.</p>
              </div>
              <div className="si-docs-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <img src="/tools/Revoke.png" alt="" style={{ width: '28px', height: '28px', imageRendering: 'pixelated' }} />
                  <div className="si-docs-card-badge font-header">DECLUTTER</div>
                </div>
                <h3 className="font-header">Compressed NFTs (cNFTs)</h3>
                <p>cNFTs compressed into Merkle trees carry no individual rent deposit. Burning them removes scam art permanently from your wallet's display across all explorers and marketplaces.</p>
              </div>
              <div className="si-docs-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <img src="/tools/Profile.png" alt="" style={{ width: '28px', height: '28px', imageRendering: 'pixelated' }} />
                  <div className="si-docs-card-badge font-header">+0.00204+ SOL</div>
                </div>
                <h3 className="font-header">Solana Name Service Domains</h3>
                <p>Expired or unwanted .sol domain name registry accounts you control. Closing the name record releases its associated rent deposit back to the owner wallet.</p>
              </div>
              <div className="si-docs-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <img src="/tools/Swap.png" alt="" style={{ width: '28px', height: '28px', imageRendering: 'pixelated' }} />
                  <div className="si-docs-card-badge font-header">INSTANT SWAP</div>
                </div>
                <h3 className="font-header">Jupiter Swap Integration</h3>
                <p>Convert recovered SOL into USDC, USDT, BONK, JUP, or any other liquid Solana token without leaving the application — routed via Jupiter for best execution price.</p>
              </div>
            </div>

            <div className="si-docs-alert warning" style={{ marginTop: '2rem' }}>
              <div className="si-docs-alert-title font-header">IMPORTANT — BURNS ARE PERMANENT</div>
              <p>
                Burning token balances and NFTs permanently destroys them on the Solana blockchain. This action cannot be undone by any party. Closing empty accounts is always reversible — a new token account for the same mint is created automatically the next time you receive that token. Use Pro Mode to review and selectively choose only the assets you intend to destroy.
              </p>
            </div>
          </div>
        )}

        {/* 2. Connecting Wallet */}
        {activeSection === 'connecting-wallet' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Connecting Your Wallet</h1>
            <p className="si-docs-lead">
              SOLSCAVENGER is fully non-custodial. No account registration, email address, or identity verification is needed. Your private key never leaves your device at any stage.
            </p>

            <h2 className="si-docs-h2 font-header">Supported Wallets</h2>
            <ul className="si-docs-list">
              <li><strong>Phantom</strong> — Available as a browser extension for Chrome or Firefox, and via the Phantom iOS/Android in-app browser.</li>
              <li><strong>Solflare</strong> — Browser extension and standalone mobile application.</li>
              <li><strong>Backpack</strong> — xNFT-compatible browser extension wallet.</li>
              <li><strong>WalletConnect / Reown</strong> — Universal mobile wallet bridge compatible with any WalletConnect-enabled Solana wallet.</li>
            </ul>

            <h2 className="si-docs-h2 font-header">How to Connect</h2>
            <ol className="si-docs-numbered-list">
              <li>Click <strong>CONNECT WALLET</strong> in the top-right corner of the application.</li>
              <li>Select your wallet provider from the connection modal.</li>
              <li>Approve the read-only connection request inside your wallet — no funds are moved at this stage.</li>
              <li>SOLSCAVENGER will immediately start scanning all SPL and Token-2022 accounts associated with your wallet address.</li>
            </ol>

            <div className="si-docs-alert info">
              <div className="si-docs-alert-title font-header">SCANNING A BOT WALLET</div>
              <p>
                To recover rent from a trading bot's wallet, import the bot's private key as a secondary account in Phantom or Solflare, then connect it in SOLSCAVENGER. The claim flow is identical. Remove the imported account from your extension afterwards if preferred.
              </p>
            </div>
          </div>
        )}

        {/* 3. Fun Mode */}
        {activeSection === 'fun-mode' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">1-Click Mode — Fast Rent Reclaim</h1>
            <p className="si-docs-lead">
              1-Click Mode handles empty account cleanup automatically. It is the fastest choice for users who want to reclaim trapped SOL rent without reviewing each dormant account individually.
            </p>

            <div className="si-docs-alert info">
              <div className="si-docs-alert-title font-header">HOW IT WORKS</div>
              <p>
                After connecting your wallet, 1-Click Mode identifies every <strong>zero-balance token account</strong> and calculates your net recoverable SOL in real time. Pressing the claim button submits an atomic transaction that closes empty accounts and credits <strong>80% of the recovered rent deposit</strong> directly to your wallet (with a transparent 20% protocol service fee).
              </p>
            </div>

            <h2 className="si-docs-h2 font-header">Key Characteristics</h2>
            <ul className="si-docs-list">
              <li>Targets only accounts with a token balance of exactly zero — no risk of destroying tokens with remaining value.</li>
              <li>Transparent 20% protocol fee (80% net credited directly to your wallet in the same atomic transaction).</li>
              <li>Displays a live SOL and USD estimate of net recoverable rent before any transaction is signed.</li>
              <li>Includes automated Gasless Fee Sponsorship when available for wallets holding 0 SOL.</li>
            </ul>

            <h2 className="si-docs-h2 font-header">1-Click Mode vs Pro Mode</h2>
            <p>
              1-Click Mode is ideal for a quick, risk-free cleanup of empty accounts. Switch to Pro Mode when you also want to burn non-empty spam tokens, dead NFTs, or expired domains, or when you prefer to inspect each account individually before signing.
            </p>
          </div>
        )}

        {/* 3b. FAQ & Rent Mechanics */}
        {activeSection === 'faq' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Frequently Asked Questions &amp; Rent Mechanics</h1>
            <p className="si-docs-lead">
              Everything you need to know about Solana storage rent exemption, non-custodial transaction signing, and fee transparency.
            </p>

            <h2 className="si-docs-h2 font-header">Why does every token lock ~0.00203928 SOL?</h2>
            <p>
              Solana requires accounts storing data on-chain to hold a refundable lamport reserve proportional to byte size (165 bytes for a standard SPL Token account = 2,039,280 lamports, and ~3,228 bytes for Serum/OpenBook OpenOrders = ~0.02336 SOL). Selling 100% of a token leaves its 0-balance account open until explicitly closed via the SPL Token Program CloseAccount instruction.
            </p>

            <h2 className="si-docs-h2 font-header">What does SolScavenger charge?</h2>
            <p>
              SolScavenger applies a transparent <strong>20% protocol service fee</strong> on recovered rent deposits across empty account closures and Pro Mode burns — <strong>80% net</strong> is credited directly to your connected wallet in the same atomic transaction. Compressed NFT (cNFT) spam burns carry 0 SOL rent and 0% protocol fee.
            </p>

            <h2 className="si-docs-h2 font-header">Will closing empty accounts affect future airdrops?</h2>
            <p>
              No. Solana airdrops snapshot historical transactions or distribute directly to your main wallet address (initializing a fresh Associated Token Account automatically). Closing empty accounts has zero impact on airdrop eligibility.
            </p>

            <h2 className="si-docs-h2 font-header">What if my wallet has 0.000000 SOL for gas?</h2>
            <p>
              When the SolScavenger Gasless Sponsor pool is active, our relayer co-signs as the network fee payer and atomically reimburses the ~0.00001 SOL network gas from the closed account rent in the exact same transaction — so you never need to deposit SOL first.
            </p>
          </div>
        )}

        {/* 4. Pro Mode */}
        {activeSection === 'pro-mode' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Pro Mode — Full Asset Control</h1>
            <p className="si-docs-lead">
              Pro Mode provides complete visibility and selective control across every asset type stored in your wallet. It is the recommended interface for active traders and power users who want full transparency before signing.
            </p>

            <h2 className="si-docs-h2 font-header">Asset Tabs in Pro Mode</h2>
            <div className="si-docs-grid-cards">
              <div className="si-docs-card">
                <h3 className="font-header">ACCOUNTS</h3>
                <p>All empty SPL and Token-2022 accounts holding a zero token balance. These are the safest assets to close — select all and proceed without concern.</p>
              </div>
              <div className="si-docs-card">
                <h3 className="font-header">TOKENS</h3>
                <p>Fungible tokens still holding a non-zero balance. Select dead meme coins, rugpulls, or junk airdrops to burn the balance and close the underlying account to recover rent.</p>
              </div>
              <div className="si-docs-card">
                <h3 className="font-header">NFTS</h3>
                <p>Standard Metaplex NFTs (1/1 edition accounts). Incinerating burns the mint, closes the token account, and reclaims the rent deposit from both the account and its on-chain metadata.</p>
              </div>
              <div className="si-docs-card">
                <h3 className="font-header">cNFTS</h3>
                <p>Compressed NFTs stored on Merkle trees via the Bubblegum programme. No individual rent is recoverable, but burning removes scam graphics permanently from your wallet gallery.</p>
              </div>
              <div className="si-docs-card">
                <h3 className="font-header">DOMAINS</h3>
                <p>Solana Name Service (.sol) name registry accounts you own but no longer use. Closing the registry record releases the locked rent deposit back to your wallet.</p>
              </div>
            </div>

            <h2 className="si-docs-h2 font-header">Selective Claiming</h2>
            <p>
              Every asset row has a checkbox. You can select items individually, use the SELECT ALL button to mark an entire tab at once, or mix selections across multiple tabs. Only the checked items are included in the signed transaction.
            </p>
          </div>
        )}

        {/* 5. Trading Bots */}
        {['bonkbot', 'trojan', 'photon', 'bullx'].includes(activeSection) && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">
              Recovering SOL From Your {activeSection.charAt(0).toUpperCase() + activeSection.slice(1)} Wallet
            </h1>
            <p className="si-docs-lead">
              Telegram and browser-based trading bots open a fresh SPL token account for every coin purchased. When you exit a position, that account is left open and dormant — each one holding 0.00204 SOL in trapped rent. Active traders using these platforms routinely accumulate multiple SOL worth of recoverable deposits.
            </p>

            <div className="si-docs-alert info">
              <div className="si-docs-alert-title font-header">WHY DOES THIS HAPPEN?</div>
              <p>
                Trading bots are optimised for execution speed, not account hygiene. They open accounts on demand but never close them after a trade completes. After 500 trades, that adds up to over 1 SOL locked across dormant accounts that are no longer accessible through the bot's own interface.
              </p>
            </div>

            <h2 className="si-docs-h2 font-header">Step-by-Step Recovery</h2>
            <ol className="si-docs-numbered-list">
              <li>Open your <strong>{activeSection.charAt(0).toUpperCase() + activeSection.slice(1)}</strong> bot in Telegram or your browser.</li>
              <li>Navigate to <strong>Settings &rarr; Wallets &rarr; Export Private Key</strong> (exact wording varies by platform).</li>
              <li>In Phantom or Solflare, select <strong>Add / Connect Wallet &rarr; Import Private Key</strong>.</li>
              <li>Paste the private key and label the account clearly so you recognise it later.</li>
              <li>Return to SOLSCAVENGER and connect using the newly imported wallet.</li>
              <li>Use <strong>Fun Mode</strong> for a fast one-click cleanup, or <strong>Pro Mode</strong> to review accounts individually before claiming.</li>
              <li>Sign the transaction and the recovered SOL lands in your wallet immediately.</li>
            </ol>

            <div className="si-docs-alert warning">
              <div className="si-docs-alert-title font-header">KEEP YOUR KEY SECURE</div>
              <p>
                Your bot private key grants full control of that wallet. Only import it on a trusted personal device. You can remove the imported account from Phantom or Solflare after reclaiming if you prefer not to retain it long-term.
              </p>
            </div>
          </div>
        )}

        {/* 6. Tools: Revoke Approvals */}
        {activeSection === 'revoke-approvals' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Revoke Token Approvals</h1>
            <p className="si-docs-lead">
              Review and cancel any active delegated spend permissions on your token accounts. This is a critical security step after interacting with DEX routers, liquidity protocols, or unfamiliar dApps.
            </p>

            <div className="si-docs-alert warning">
              <div className="si-docs-alert-title font-header">WHAT IS A TOKEN DELEGATE?</div>
              <p>
                The SPL Token standard allows an account owner to authorise a third-party address — called a delegate — to transfer up to a defined amount of tokens on their behalf. DEX platforms set a delegate automatically when you confirm a swap. If that smart contract is later exploited or acting maliciously, the retained delegation can be used to drain your token balance. Revoking removes the delegate entirely at the cost of a single transaction fee.
              </p>
            </div>

            <h2 className="si-docs-h2 font-header">How to Use the Revoke Tool</h2>
            <ul className="si-docs-list">
              <li>Navigate to <strong>TOOLS &rarr; REVOKE APPROVALS</strong> in SOLSCAVENGER.</li>
              <li>The tool scans all your token accounts and lists any that currently hold an active delegate authorisation.</li>
              <li>Select the approvals you want to cancel and click <strong>REVOKE SELECTED</strong>.</li>
              <li>Sign the batched revoke transaction — one revoke instruction is issued per selected account.</li>
            </ul>
          </div>
        )}

        {/* 7. Tools: Tax Loss Harvester */}
        {activeSection === 'tax-loss-harvester' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Tax Loss Harvester</h1>
            <p className="si-docs-lead">
              Generate a verifiable on-chain disposal event for worthless tokens, establishing a legitimate capital loss record suitable for submission with your tax filing.
            </p>

            <div className="si-docs-alert info">
              <div className="si-docs-alert-title font-header">WHY THIS MATTERS</div>
              <p>
                In most tax jurisdictions, a capital loss can only be recognised once an asset has been formally disposed of. Rugpulled tokens and illiquid meme coins cannot be sold through any exchange, so standard portfolio tracking software never records a disposal event — and without that event, the loss cannot be claimed, even if the token is clearly worthless. Burning the token directly on-chain creates an immutable, timestamped transaction hash that serves as irrefutable proof of disposal.
              </p>
            </div>

            <h2 className="si-docs-h2 font-header">How to Use</h2>
            <ol className="si-docs-numbered-list">
              <li>Switch to <strong>Pro Mode</strong> and open the <strong>TOKENS</strong> tab.</li>
              <li>Select all zero-liquidity tokens you want to write off against capital gains.</li>
              <li>Click <strong>INCINERATE SELECTED</strong> — the tool burns the token balance and closes the account in a single transaction.</li>
              <li>Copy the transaction signature from the confirmation log. This serves as your disposal record for tax purposes.</li>
            </ol>

            <div className="si-docs-alert warning">
              <div className="si-docs-alert-title font-header">NOT TAX ADVICE</div>
              <p>
                SOLSCAVENGER is a technical interface for creating on-chain disposal events. We do not provide financial or tax advice. Consult a qualified tax professional about how crypto disposals apply in your jurisdiction before making tax decisions.
              </p>
            </div>
          </div>
        )}

        {/* 8. Tools: Mass Send */}
        {activeSection === 'mass-send' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Mass Send</h1>
            <p className="si-docs-lead">
              Transfer tokens, NFTs, or SOL to one or many destination addresses simultaneously in a single batched transaction — cutting fees and eliminating the need for repeated wallet approvals.
            </p>
            <h2 className="si-docs-h2 font-header">Common Use Cases</h2>
            <ul className="si-docs-list">
              <li>Consolidating assets from multiple trading bot wallets into a single primary wallet.</li>
              <li>Sending SOL or token payments to several recipients in one step.</li>
              <li>Moving NFT collections to cold storage without signing dozens of separate transactions.</li>
              <li>Sweeping all assets to a new address following a potential security compromise.</li>
            </ul>
          </div>
        )}

        {/* 9. Tools: Swap Guide */}
        {activeSection === 'swap-guide' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Token Swap via Jupiter</h1>
            <p className="si-docs-lead">
              After reclaiming SOL, instantly convert it to any Solana token without leaving the application — powered by the Jupiter DEX aggregator.
            </p>
            <h2 className="si-docs-h2 font-header">How the Swap Works</h2>
            <p>
              Jupiter queries liquidity across all major Solana pools — Raydium, Orca, Meteora, Whirlpool — and selects the route delivering the best output for your input amount. Slippage tolerance and route previews are displayed before you sign.
            </p>
            <ul className="si-docs-list">
              <li>Commonly requested output tokens include USDC, USDT, JUP, BONK, and wrapped SOL.</li>
              <li>All swap routes execute in one atomic Solana transaction.</li>
              <li>Jupiter's routing API handles all pool calculations — no manual route selection is required.</li>
            </ul>
          </div>
        )}

        {/* 10. Tools: Stuck Tokens */}
        {activeSection === 'stuck-tokens' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Stuck Token Recovery</h1>
            <p className="si-docs-lead">
              Recover rent from token accounts that could not be closed through standard flows — including accounts at unexpected addresses, accounts associated with deprecated mints, or Token-2022 accounts containing non-standard extensions.
            </p>
            <p>
              Common scenarios include token accounts mistakenly sent to a burn address that still technically has an owner, accounts tied to mints whose metadata is missing or corrupted on-chain, or accounts flagged frozen by the original mint authority. Pro Mode's ACCOUNTS tab surfaces these edge cases individually so you can identify and close each one manually.
            </p>
          </div>
        )}

        {/* 11. Terms of Use */}
        {activeSection === 'terms-of-use' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Terms of Use</h1>
            <p className="si-docs-meta">Last Updated: September 1, 2026</p>

            <div className="si-docs-alert warning">
              <div className="si-docs-alert-title font-header">IMPORTANT — BURN TRANSACTIONS ARE IRREVERSIBLE</div>
              <p>
                Any burn operation executed through SOLSCAVENGER permanently destroys the relevant token or NFT on the Solana blockchain. There is no reversal mechanism available to any party. Closing an empty token account does not destroy any asset — a new account for the same mint is created automatically the next time you receive that token.
              </p>
            </div>

            <div className="si-docs-alert info">
              <div className="si-docs-alert-title font-header">BINDING ARBITRATION AND CLASS ACTION WAIVER</div>
              <p>
                By accessing or using SOLSCAVENGER, you agree to resolve all disputes through individual binding arbitration rather than through court proceedings. You waive any right to participate in a class or representative action. Full arbitration terms are detailed in Section 7 below.
              </p>
            </div>

            <h2 className="si-docs-h2 font-header">1. Nature of the Service</h2>
            <p>
              SOLSCAVENGER is a non-custodial software interface allowing users to construct and submit transactions to the Solana blockchain. We have no access to, control over, or custody of user funds at any time. Every transaction is signed locally inside the user's own self-custodied wallet and broadcast directly to the decentralised Solana network. We operate as a front-end interface only — not as an exchange, custodian, or regulated financial service.
            </p>

            <h2 className="si-docs-h2 font-header">2. Eligibility</h2>
            <p>
              You must be at least 18 years of age and legally authorised to interact with blockchain software in your jurisdiction. By using SOLSCAVENGER, you confirm that you are not currently subject to economic sanctions under OFAC, the EU, or UK OFSI regimes, and that your usage does not violate any applicable domestic laws or regulations.
            </p>

            <h2 className="si-docs-h2 font-header">3. User Responsibilities</h2>
            <p>
              You are solely responsible for verifying which assets you select for burning or account closure before approving any transaction. You are responsible for all tax reporting, regulatory compliance, and legal obligations arising from your use of the service in your jurisdiction. SOLSCAVENGER provides a technical interface only and offers no legal or financial advice.
            </p>

            <h2 className="si-docs-h2 font-header">4. Service Fee Structure</h2>
            <p>
              SOLSCAVENGER applies a transparent <strong>20% protocol service fee</strong> on SOL rent recovered through empty account closures and Pro Mode asset burns. The remaining <strong>80% net</strong> is credited directly to your connected wallet within the exact same atomic Solana transaction (minus standard Solana network fees or atomic gasless sponsor reimbursement of ~0.00001–0.000015 SOL when 0-SOL sponsorship is used). Compressed NFT (cNFT) burns carry 0 SOL rent and 0% protocol fee.
            </p>

            <h2 className="si-docs-h2 font-header">5. Referral Programme</h2>
            <p>
              Eligible users may generate a referral link tied to their wallet address. When a referred wallet completes a reclaim or burn transaction through that link, an on-chain SPL Memo attribution tag (<code>SPREF</code>) is recorded so the referrer earns 20% of the collected protocol fee.
            </p>

            <h2 className="si-docs-h2 font-header">6. No Warranties</h2>
            <p>
              THE INTERFACE IS PROVIDED ON AN "AS IS" AND "AS AVAILABLE" BASIS WITHOUT WARRANTIES OF ANY KIND. SOLSCAVENGER MAKES NO REPRESENTATIONS REGARDING UNINTERRUPTED ACCESS, FREEDOM FROM ERRORS, RPC NODE RESPONSE TIMES, OR SUITABILITY FOR ANY PARTICULAR PURPOSE.
            </p>

            <h2 className="si-docs-h2 font-header">7. Dispute Resolution &amp; Binding Arbitration</h2>
            <p>
              Any dispute, claim, or controversy arising out of or relating to your use of SOLSCAVENGER shall be resolved exclusively through final and binding individual arbitration, rather than in court, except where prohibited by applicable statutory law. You and SOLSCAVENGER agree that each party may bring claims against the other only in an individual capacity and not as a plaintiff or class member in any purported class, consolidated, or representative proceeding.
            </p>

            <h2 className="si-docs-h2 font-header">8. Limitation of Liability</h2>
            <p>
              TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, SOLSCAVENGER SHALL NOT BE LIABLE FOR INDIRECT, INCIDENTAL, CONSEQUENTIAL, OR SPECIAL DAMAGES, INCLUDING LOSS OF DIGITAL ASSETS, FAILED TRANSACTIONS, NETWORK OUTAGES, OR THIRD-PARTY SMART CONTRACT FAILURES.
            </p>

            <h2 className="si-docs-h2 font-header">9. Contact</h2>
            <p>
              Legal inquiries: <span className="text-fun">legal@solscavenger.com</span><br />
              Security matters: <span className="text-fun">security@solscavenger.com</span>
            </p>
          </div>
        )}

        {/* 12. Privacy Policy */}
        {activeSection === 'privacy-policy' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Privacy Policy</h1>
            <p className="si-docs-meta">Last Updated: September 1, 2026</p>

            <div className="si-docs-alert info">
              <div className="si-docs-alert-title font-header">MINIMAL DATA COLLECTION BY DESIGN</div>
              <p>
                SOLSCAVENGER does not require an account, email address, or identity verification to use. Your wallet's public key is the only identifier used throughout the application. We have intentionally built this service to avoid handling personal data wherever technically possible.
              </p>
            </div>

            <h2 className="si-docs-h2 font-header">1. Data We Access</h2>
            <p>
              <strong>Public Blockchain Data:</strong> Connecting a wallet causes SOLSCAVENGER to query the Solana blockchain via RPC to read your token accounts, NFTs, and balances. This information is entirely public — it exists on a permissionless ledger readable by any party.<br /><br />
              <strong>Infrastructure Logs:</strong> Standard server infrastructure generates access logs including IP addresses, browser agent strings, and request timestamps. These logs exist for security monitoring, DDoS mitigation, and fault diagnosis only. They are retained for a maximum of 90 days and are not shared with or sold to third parties.
            </p>

            <h2 className="si-docs-h2 font-header">2. Data We Never Collect</h2>
            <div className="si-docs-alert warning">
              <p>
                We never collect or request private keys, seed phrases, wallet passwords, government-issued identification, payment card information, or biometric data. Anyone claiming to be SOLSCAVENGER and asking for your private key or seed phrase is an impersonator.
              </p>
            </div>

            <h2 className="si-docs-h2 font-header">3. Attribution &amp; Campaign Measurement</h2>
            <p>
              When you arrive via a referral link or promotional campaign (such as X / Twitter Ads), standard campaign query parameters (<code>utm_*</code>, <code>twclid</code>, <code>ref</code>) may be stored locally in your browser and, when configured, aggregate conversion events (such as wallet connection or completed reclaim) may be reported via X&apos;s official conversion tag or Reown AppKit connection telemetry to measure campaign performance. Private keys and personal identity data are never transmitted.
            </p>

            <h2 className="si-docs-h2 font-header">4. Blockchain Permanence</h2>
            <p>
              Transactions submitted via SOLSCAVENGER are recorded permanently on the Solana blockchain. We have no technical ability to alter, remove, or conceal any on-chain record once confirmed. If transaction-level privacy is a concern, consult resources specific to Solana privacy tooling.
            </p>

            <h2 className="si-docs-h2 font-header">5. Third-Party Services</h2>
            <p>
              The application interacts with Solana RPC providers, Reown / WalletConnect, the Jupiter Swap API, and CoinGecko for live SOL/USD pricing. Each of these services operates under its own privacy policy independent of ours.
            </p>

            <h2 className="si-docs-h2 font-header">6. Your Rights</h2>
            <p>
              If you are located in the EEA, UK, or California, you have statutory rights over personal data in our control — including the right to access, correct, erase, or restrict its processing. These rights do not extend to immutable public blockchain records. Submit data rights requests to the contact address below.
            </p>

            <h2 className="si-docs-h2 font-header">7. Contact</h2>
            <p>
              Privacy inquiries: <span className="text-fun">privacy@solscavenger.com</span>
            </p>
          </div>
        )}

        {/* 13. Security Policy */}
        {activeSection === 'security-policy' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Security Policy & Bug Bounty</h1>
            <p className="si-docs-meta">Last Updated: September 1, 2026</p>

            <div className="si-docs-alert info">
              <div className="si-docs-alert-title font-header">RESPONSIBLE DISCLOSURE WELCOME</div>
              <p>
                We take the integrity of our interface and transaction construction logic seriously. If you discover a security vulnerability in SOLSCAVENGER — whether in the front-end, wallet interaction layer, or fee calculation — we encourage private disclosure and will reward researchers who act responsibly.
              </p>
            </div>

            <h2 className="si-docs-h2 font-header">Vulnerability Recognition</h2>
            <p>
              Verified security reports affecting transaction construction, gasless sponsorship validation, or user asset safety are prioritized for rapid remediation and public researcher acknowledgment (with discretionary gratitude grants determined case-by-case based on severity and impact).
            </p>

            <h2 className="si-docs-h2 font-header">Responsible Disclosure Guidelines</h2>
            <ul className="si-docs-list">
              <li>Report privately before any public disclosure. Allow at least 30 days for investigation and patching.</li>
              <li>Restrict proof-of-concept activity to what is strictly necessary to demonstrate the issue — do not exploit against real user wallets.</li>
              <li>Do not access, copy, alter, or destroy user data or assets during research.</li>
              <li>Researchers acting within these guidelines are granted full safe harbour and will face no legal action from SOLSCAVENGER.</li>
            </ul>

            <h2 className="si-docs-h2 font-header">Out of Scope</h2>
            <ul className="si-docs-list">
              <li>Social engineering of SOLSCAVENGER staff or users.</li>
              <li>Denial of service attacks against hosting infrastructure.</li>
              <li>Vulnerabilities in independent third-party services (Solana RPC, Jupiter, CoinGecko).</li>
            </ul>

            <h2 className="si-docs-h2 font-header">Submit a Report</h2>
            <p>
              Send full technical details to: <span className="text-fun">security@solscavenger.com</span><br />
              PGP encryption is available on request for sensitive disclosures.
            </p>
          </div>
        )}

        {/* 14. API Documentation */}
        {activeSection === 'api-documentation' && (
          <div className="si-docs-article">
            <h1 className="si-docs-h1 font-header">Solana Actions (Blinks) &amp; Endpoints</h1>
            <p className="si-docs-lead">
              SOLSCAVENGER implements the official Solana Actions &amp; Blinks specification so wallets and X / Twitter feeds can render interactive 1-click empty-account rent reclamation directly inline.
            </p>

            <h2 className="si-docs-h2 font-header">Public Endpoints</h2>
            <div className="si-docs-api-endpoint">
              <span className="si-docs-method get">GET</span>
              <code>/actions.json</code>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '1rem' }}>
              Solana Actions discovery manifest mapping <code>https://solscavenger.com/</code> and <code>/reclaim</code> to the non-custodial Blink transaction builder.
            </p>

            <div className="si-docs-api-endpoint">
              <span className="si-docs-method post">POST</span>
              <code>/api/actions/reclaim</code>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '1rem' }}>
              Accepts <code>{`{ "account": "<base58_pubkey>" }`}</code> and returns an unsigned, base64-encoded Solana transaction closing up to 10 empty SPL / Token-2022 accounts at 0% fee. All signing happens strictly inside the user&apos;s wallet.
            </p>

            <div className="si-docs-api-endpoint">
              <span className="si-docs-method get">GET</span>
              <code>/api/sponsor-info</code>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '1rem' }}>
              Returns live availability, sponsor public key, and minimum atomic lamport reimbursement for 0-SOL Gasless Fee Sponsorship.
            </p>

            <div className="si-docs-alert info">
              <div className="si-docs-alert-title font-header">BUILDER INTEGRATIONS</div>
              <p>
                Integrating SolScavenger Blinks into a wallet, Telegram bot, or trading terminal? Contact <span className="text-fun">developers@solscavenger.com</span> for partnership inquiries.
              </p>
            </div>
          </div>
        )}
      </article>
    </div>
  );
}

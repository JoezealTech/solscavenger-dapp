import React, { useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { useLanguage } from '../context/LanguageContext';
import { sound } from '../sound';
import { copyToClipboard } from '../utils/referral';

export default function Header({ currentNav, onNavChange, onOpenShareCard, myRefLink, myRefCode }) {
  const { walletConnected, activeWalletId, publicKey, openModal, disconnectWallet, openAppKit } = useWallet();
  const isWatchOnly = walletConnected && activeWalletId === 'watch-only';
  const { currentLang, setLanguage, t, supportedLanguages } = useLanguage();
  const [showDropdown, setShowDropdown] = useState(false);
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [muted, setMuted] = useState(sound.isMuted());
  const [refCopied, setRefCopied] = useState(false);

  const formatShortAddress = (pk) => {
    if (!pk) return '';
    const b58 = pk.toBase58();
    return `${b58.slice(0, 3)}..${b58.slice(-3)}`.toUpperCase();
  };

  const handleNav = (nav, sub) => {
    sound.playModeSwitch();
    setMenuOpen(false);
    setShowDropdown(false);
    setShowLangMenu(false);
    if (typeof onNavChange === 'function') {
      onNavChange(nav, sub);
    }
  };

  const handleDisconnect = () => {
    sound.playDisconnect();
    disconnectWallet();
    setShowDropdown(false);
    setMenuOpen(false);
  };

  const handleMuteToggle = () => {
    const nowMuted = sound.toggleMute();
    setMuted(nowMuted);
  };

  const handleToggleMenu = () => {
    sound.playTick();
    setMenuOpen(!menuOpen);
    setShowDropdown(false);
    setShowLangMenu(false);
  };

  const selectLanguage = (code) => {
    sound.playTick();
    setLanguage(code);
    setShowLangMenu(false);
  };

  return (
    <header className="si-header" style={{ position: 'sticky', top: 0, zIndex: 9999 }}>
      <div className="si-header-inner" style={{ padding: '0.65rem 1rem' }}>
        
        {/* Brand: Logo + Title */}
        <div className="si-brand" onClick={() => handleNav('reclaim')} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }}>
          <img
            src="/solscavenger-icon.png"
            alt="SolScavenger Logo"
            className="si-logo-icon"
          />
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.35, justifyContent: 'center' }}>
            <span className="si-logo-text font-header" style={{ letterSpacing: '0.04em' }}>
              <span style={{ color: '#94E448' }}>SOL</span>SCAVENGER
            </span>
            <span className="si-brand-tagline" style={{ fontSize: '0.52rem', color: 'rgba(255,255,255,0.6)', letterSpacing: '0.06em', textTransform: 'uppercase', marginTop: '2px' }}>
              Find it. Reclaim it.
            </span>
          </div>
        </div>

        {/* Desktop Navigation Links */}
        <nav className="si-header-desktop-nav">
          <button
            className={`si-btn-nav ${currentNav === 'reclaim' || currentNav === 'incinerator' ? 'active' : ''}`}
            onClick={() => handleNav('reclaim')}
          >
            {t('nav_reclaim') || 'RECLAIM'}
          </button>
          <button
            className={`si-btn-nav ${currentNav === 'tools' ? 'active' : ''}`}
            onClick={() => handleNav('tools', 'all')}
          >
            {t('nav_tools')}
          </button>
          <button
            className={`si-btn-nav ${currentNav === 'rewards' ? 'active' : ''}`}
            onClick={() => handleNav('rewards')}
          >
            {t('nav_rewards')}
          </button>
          <button
            className={`si-btn-nav ${currentNav === 'docs' ? 'active' : ''}`}
            onClick={() => handleNav('docs', 'overview')}
          >
            {t('nav_docs')}
          </button>

          {/* Share Cleanup Card Button */}
          <button
            className="si-btn-nav font-header"
            onClick={() => { sound.playTick(); if (onOpenShareCard) onOpenShareCard(); }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              color: '#86efac',
              borderColor: 'rgba(134, 239, 172, 0.35)',
              fontSize: '10px'
            }}
            title="Create & Share 1200x630 Cleanup Card"
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
              <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
            </svg>
            <span>SHARE</span>
          </button>

          {/* Sound Toggle */}
          <button
            className="si-footer-icon-btn"
            onClick={handleMuteToggle}
            title={muted ? 'Unmute Sounds' : 'Mute Sounds'}
            style={{ marginLeft: '2px', padding: '6px 8px' }}
          >
            {muted ? (
              <svg viewBox="0 0 576 512" width="13" height="13" fill="currentColor">
                <path d="M301.1 34.8C312.6 40 320 51.4 320 64l0 384c0 12.6-7.4 24-18.9 29.2s-25 3.1-34.4-5.3L131.8 352 64 352c-35.3 0-64-28.7-64-64l0-64c0-35.3 28.7-64 64-64l67.8 0L266.7 40.1c9.4-8.4 22.9-10.4 34.4-5.3zm258 -.3c9.4-9.4 9.4-24.6 0-33.9s-24.6-9.4-33.9 0L384 134.1 336.9.9C327.5-8.5 313.9-10.5 302.4-5.3 290.9-.1 283.5 11.3 283.5 24L283.5 170.2 443.7 10 559.1 34.5z" />
              </svg>
            ) : (
              <svg viewBox="0 0 640 512" width="13" height="13" fill="currentColor">
                <path d="M533.6 32.5C598.5 85.2 640 165.8 640 256s-41.5 170.7-106.4 223.5c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C557.5 398.2 592 331.2 592 256s-34.5-142.2-88.7-186.2c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zM301.1 34.8C312.6 40 320 51.4 320 64l0 384c0 12.6-7.4 24-18.9 29.2s-25 3.1-34.4-5.3L131.8 352 64 352c-35.3 0-64-28.7-64-64l0-64c0-35.3 28.7-64 64-64l67.8 0L266.7 40.1c9.4-8.4 22.9-10.4 34.4-5.3z"/>
              </svg>
            )}
          </button>
        </nav>

        {/* Action Buttons: Language + Wallet + Responsive Menu Toggle */}
        <div className="si-header-actions" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          
          {/* Language Selector Button: [ EN ] */}
          <div style={{ position: 'relative' }}>
            <button
              className="si-btn-box"
              onClick={() => { sound.playTick(); setShowLangMenu(!showLangMenu); setShowDropdown(false); }}
              title="Change Language"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="2" y1="12" x2="22" y2="12"></line>
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
              </svg>
              <span>{currentLang}</span>
            </button>

            {showLangMenu && (
              <div
                className="wallet-popover"
                style={{
                  minWidth: '150px',
                  right: 0,
                  top: 'calc(100% + 6px)',
                  padding: '6px',
                  zIndex: 10001
                }}
              >
                {supportedLanguages.map((lang) => (
                  <button
                    key={lang.code}
                    onClick={() => selectLanguage(lang.code)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 10px',
                      background: currentLang === lang.code ? 'rgba(148, 228, 72, 0.15)' : 'transparent',
                      color: currentLang === lang.code ? 'var(--text-fun)' : '#FFF',
                      border: 'none',
                      borderRadius: '3px',
                      cursor: 'pointer',
                      fontFamily: 'var(--font-header)',
                      fontSize: '9px',
                      textAlign: 'left',
                      width: '100%'
                    }}
                  >
                    <span style={{ fontSize: '8px', fontWeight: 800, color: '#94e448', padding: '2px 4px', background: 'rgba(148, 228, 72, 0.15)', borderRadius: '3px', minWidth: '20px', textAlign: 'center' }}>{lang.code}</span>
                    <span>{lang.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Wallet Address / Connect Button */}
          {walletConnected ? (
            <div style={{ position: 'relative' }}>
              <button
                className="si-btn-box connected si-header-connect-btn"
                onClick={() => { sound.playTick(); setShowDropdown(!showDropdown); setShowLangMenu(false); }}
                title={publicKey?.toBase58()}
              >
                <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: isWatchOnly ? '#00F0FF' : 'var(--text-fun)', display: 'inline-block' }}></span>
                <span>{isWatchOnly ? `PREVIEW · ${formatShortAddress(publicKey)}` : formatShortAddress(publicKey)}</span>
              </button>

              {showDropdown && (
                <div className="wallet-popover" style={{ zIndex: 10001 }}>
                  <div className="wallet-popover-addr">{publicKey?.toBase58()}</div>

                  {isWatchOnly && (
                    <button
                      className="si-btn-box font-header"
                      style={{ width: '100%', marginBottom: '6px', fontSize: '9px', padding: '7px', background: '#94E448', color: '#0a1508', border: 'none', fontWeight: 700 }}
                      onClick={() => {
                        sound.playTick();
                        setShowDropdown(false);
                        openModal();
                      }}
                    >
                      CONNECT WALLET TO SIGN
                    </button>
                  )}

                  {/* Referral Link Section */}
                  {myRefLink && (
                    <div style={{ padding: '8px 10px', borderBottom: '1px solid rgba(255,255,255,0.08)', marginBottom: '6px' }}>
                      <div className="font-header" style={{ fontSize: '8px', color: 'rgba(148,228,72,0.7)', letterSpacing: '0.06em', marginBottom: '5px' }}>MY REFERRAL LINK</div>
                      <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
                        <div style={{ flex: 1, fontFamily: 'var(--font-mono)', fontSize: '9px', color: 'rgba(255,255,255,0.65)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          solscavenger.com/?ref={myRefCode}
                        </div>
                        <button
                          className="font-header"
                          onClick={async () => {
                            sound.playTick();
                            const ok = await copyToClipboard(myRefLink);
                            if (ok) { setRefCopied(true); setTimeout(() => setRefCopied(false), 2000); }
                          }}
                          style={{ padding: '4px 8px', fontSize: '8px', borderRadius: '4px', border: '1px solid rgba(148,228,72,0.35)', background: refCopied ? '#4ade80' : 'transparent', color: refCopied ? '#0a1508' : '#86efac', cursor: 'pointer', flexShrink: 0, fontWeight: 700 }}
                        >
                          {refCopied ? 'COPIED' : 'COPY'}
                        </button>
                      </div>
                      <div style={{ fontSize: '8px', color: 'rgba(255,255,255,0.35)', marginTop: '3px', fontFamily: 'var(--font-header)' }}>Earn 20% of protocol fees per referral</div>
                    </div>
                  )}

                  {openAppKit && (
                    <button
                      className="si-btn-box font-header"
                      style={{ width: '100%', marginBottom: '6px', fontSize: '9px', padding: '6px' }}
                      onClick={() => {
                        sound.playTick();
                        setShowDropdown(false);
                        openAppKit({ view: 'Account' });
                      }}
                    >
                      WALLET DETAILS / SWITCH
                    </button>
                  )}
                  <button
                    className="wallet-popover-disconnect font-header"
                    onClick={handleDisconnect}
                  >
                    {t('disconnect')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button className="si-btn-box font-header si-header-connect-btn" onClick={openModal}>
              {t('connect_short') || 'CONNECT'}
            </button>
          )}

          {/* Responsive Hamburger / Close Toggle Button */}
          <button
            className="si-btn-box toggle-btn"
            onClick={handleToggleMenu}
            aria-label={menuOpen ? 'Close Menu' : 'Open Menu'}
            title={menuOpen ? 'Close Menu' : 'Open Menu'}
          >
            {menuOpen ? (
              /* Close 'X' icon */
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            ) : (
              /* Hamburger menu icon */
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <line x1="3" y1="6" x2="21" y2="6"></line>
                <line x1="3" y1="12" x2="21" y2="12"></line>
                <line x1="3" y1="18" x2="21" y2="18"></line>
              </svg>
            )}
          </button>

        </div>
      </div>

      {/* ── RESPONSIVE MOBILE NAVIGATION DRAWER (Screenshot Match) ───── */}
      {menuOpen && (
        <div className="si-mobile-drawer">
          <button
            className={`si-mobile-menu-item ${currentNav === 'reclaim' || currentNav === 'incinerator' ? 'active' : ''}`}
            onClick={() => handleNav('reclaim')}
          >
            <span>{t('nav_reclaim') || 'RECLAIM'}</span>
          </button>

          <button
            className={`si-mobile-menu-item ${currentNav === 'tools' ? 'active' : ''}`}
            onClick={() => handleNav('tools', 'all')}
          >
            <span>{t('nav_tools')}</span>
          </button>

          <button
            className={`si-mobile-menu-item ${currentNav === 'rewards' ? 'active' : ''}`}
            onClick={() => handleNav('rewards')}
          >
            <span>{t('nav_rewards')}</span>
          </button>

          <button
            className="si-mobile-menu-item"
            onClick={() => handleNav('tools', 'swap')}
          >
            <span>SWAP</span>
          </button>

          <button
            className="si-mobile-menu-item"
            onClick={() => handleNav('tools', 'mass-send')}
          >
            <span>TRANSFER</span>
          </button>

          <button
            className="si-mobile-menu-item"
            onClick={() => handleNav('tools', 'tax')}
          >
            <span>STUCK TOKENS</span>
          </button>

          <button
            className="si-mobile-menu-item"
            onClick={() => handleNav('docs', 'faq')}
          >
            <span>BLOG</span>
          </button>

          <button
            className="si-mobile-menu-item"
            style={{ color: '#86efac' }}
            onClick={() => {
              sound.playTick();
              setMenuOpen(false);
              if (onOpenShareCard) onOpenShareCard();
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" style={{ display: 'inline', marginRight: '6px' }}>
              <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
            </svg>
            <span>SHARE CLEANUP CARD</span>
          </button>

          <button
            className="si-mobile-menu-item"
            onClick={() => {
              if (walletConnected) {
                setShowDropdown(true);
                setMenuOpen(false);
              } else {
                openModal();
                setMenuOpen(false);
              }
            }}
          >
            <span>PROFILE</span>
          </button>

          <button
            className={`si-mobile-menu-item ${currentNav === 'docs' ? 'active' : ''}`}
            onClick={() => handleNav('docs', 'overview')}
          >
            <span>HELP</span>
          </button>
        </div>
      )}
    </header>
  );
}

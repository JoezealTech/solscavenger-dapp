import React from 'react';
import { useWallet } from '../context/WalletContext';
import { useLanguage } from '../context/LanguageContext';
import { sound } from '../sound';

export default function Footer({ currentMode, onModeChange, onOpenDocs }) {
  const { activeNetwork, setActiveNetwork } = useWallet();
  const { t } = useLanguage();

  const handleModeChange = (mode) => {
    sound.playModeSwitch();
    onModeChange(mode);
  };

  const handleDevClick = () => {
    sound.playModeSwitch();
    onModeChange('dev');
  };

  const handleDocsClick = (section) => {
    sound.playTick();
    if (typeof onOpenDocs === 'function') {
      onOpenDocs(section);
    }
  };

  return (
    <footer className="si-footer">
      <div className="si-footer-left">
        <div className="si-mode-group">
          <button
            className={`si-btn-mode font-header ${currentMode === 'fun' ? 'active' : ''}`}
            onClick={() => handleModeChange('fun')}
            title="1-Click Easy Rent Reclaim"
          >
            1-CLICK
          </button>
          <button
            className={`si-btn-mode font-header ${currentMode === 'pro' ? 'active' : ''}`}
            onClick={() => handleModeChange('pro')}
            title="Advanced Token & NFT Cleaner"
          >
            ADVANCED
          </button>
          <button
            className={`si-btn-mode font-header ${currentMode === 'dev' ? 'active' : ''}`}
            onClick={handleDevClick}
            title="Developer Mode: Burn LP Tokens & Unknown Accounts"
          >
            DEV
          </button>
        </div>

        <div className="si-footer-sep si-footer-sep-legal"></div>

        {/* Legal & Docs Quick Links */}
        <div className="si-footer-legal-links" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            className="si-footer-text-btn font-header"
            onClick={() => handleDocsClick('overview')}
            title="Documentation"
          >
            {t('footer_docs')}
          </button>
          <button
            className="si-footer-text-btn font-header"
            onClick={() => handleDocsClick('terms-of-use')}
            title="Terms of Use"
          >
            {t('footer_terms')}
          </button>
          <button
            className="si-footer-text-btn font-header"
            onClick={() => handleDocsClick('privacy-policy')}
            title="Privacy Policy"
          >
            {t('footer_privacy')}
          </button>
          <button
            className="si-footer-text-btn font-header"
            onClick={() => handleDocsClick('security-policy')}
            title="Security Policy & Bug Bounty"
          >
            {t('footer_security')}
          </button>
        </div>

        <div className="si-footer-sep si-footer-sep-legal"></div>

        {/* Help Link */}
        <button
          className="si-footer-icon-btn si-footer-help-btn"
          title="Documentation"
          onClick={() => handleDocsClick('overview')}
          onMouseEnter={() => sound.playTick()}
        >
          <svg viewBox="0 0 512 512" width="15" height="15" fill="currentColor">
            <path d="M256 512A256 256 0 1 0 256 0a256 256 0 1 0 0 512zM169.8 165.3c7.9-22.3 29.1-37.3 52.8-37.3l58.3 0c34.9 0 63.1 28.3 63.1 63.1c0 22.6-12.1 43.5-31.7 54.8L280 264.4c-.2 13-10.9 23.6-24 23.6c-13.3 0-24-10.7-24-24l0-13.5c0-8.6 4.6-16.5 12.1-20.8l44.3-25.4c4.7-2.7 7.6-7.7 7.6-13.1c0-8.4-6.8-15.1-15.1-15.1l-58.3 0c-3.4 0-6.4 2.1-7.5 5.3l-.4 1.2c-4.4 12.5-18.2 19-30.6 14.6s-19-18.2-14.6-30.6l.4-1.2zM224 352a32 32 0 1 1 64 0 32 32 0 1 1 -64 0z"/>
          </svg>
        </button>

        <div className="si-footer-sep si-footer-sep-help"></div>

        {/* Twitter / X */}
        <a
          href="https://x.com/solscavenger0"
          target="_blank"
          rel="noreferrer"
          className="si-footer-icon-btn si-footer-twitter-btn"
          title="Official Twitter / X"
          onMouseEnter={() => sound.playTick()}
        >
          <svg viewBox="0 0 512 512" width="15" height="15" fill="currentColor">
            <path d="M389.2 48h70.6L305.6 224.2 487 464H345L233.7 318.6 106.5 464H35.8L200.7 275.5 26.8 48H172.4L272.9 180.9 389.2 48zM364.4 421.8h39.1L151.1 88h-42L364.4 421.8z"/>
          </svg>
        </a>

        {/* Telegram Bot */}
        <a
          href="https://t.me/SolScavengersbot"
          target="_blank"
          rel="noreferrer"
          className="si-footer-icon-btn"
          title="Telegram Rent & Approval Scanner Bot (@SolScavengersbot)"
          onMouseEnter={() => sound.playTick()}
        >
          <svg viewBox="0 0 496 512" width="15" height="15" fill="currentColor">
            <path d="M248 8C111 8 0 119 0 256S111 504 248 504 496 393 496 256 385 8 248 8zM363 176.7c-3.7 39.2-19.9 134.4-28.1 178.3-3.5 18.6-10.3 24.8-16.9 25.4-14.4 1.3-25.3-9.5-39.3-18.7-21.8-14.3-34.2-23.2-55.3-37.2-24.5-16.1-8.6-25 5.3-39.5 3.7-3.8 67.1-61.5 68.3-66.7 .2-.7 .3-3.1-1.2-4.4s-3.6-.8-5.1-.5q-3.3 .7-104.6 69.1-14.8 10.2-26.9 9.9c-8.9-.2-25.9-5-38.6-9.1-15.5-5-27.9-7.7-26.8-16.3q.8-6.7 18.5-13.7 108.4-47.2 144.6-62.3c68.9-28.6 83.2-33.6 92.5-33.8 2.1 0 6.6 .5 9.6 2.9a10.5 10.5 0 0 1 3.5 6.7A43.8 43.8 0 0 1 363 176.7z"/>
          </svg>
        </a>
      </div>

      <div className="si-footer-right">
        <button
          className="si-network-tag font-header"
          onClick={() => {
            sound.playTick();
            setActiveNetwork(activeNetwork === 'mainnet' ? 'devnet' : 'mainnet');
          }}
          title="Click to toggle Solana Mainnet / Devnet"
          style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
        >
          {activeNetwork === 'devnet' ? 'DEVNET' : 'MAINNET-BETA'}
        </button>
      </div>
    </footer>
  );
}

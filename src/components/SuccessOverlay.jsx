import React, { useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { useLanguage } from '../context/LanguageContext';
import { sound } from '../sound';
import { copyToClipboard } from '../utils/referral';

/**
 * SuccessOverlay — shown when a claim or burn finishes successfully.
 * Fires a retro pixel-art confetti burst + X share card generator.
 */
export default function SuccessOverlay({
  solAmount,
  itemCount = 1,
  solPriceUsd = 145,
  myRefLink = null,
  onClose,
  onOpenShare,
  onBurnTokens
}) {
  const canvasRef = useRef(null);
  const { t } = useLanguage();
  const [refCopied, setRefCopied] = useState(false);

  useEffect(() => {
    // Fire confetti bursts in retro green/gold palette
    const colors = ['#94E448', '#F4B41A', '#FFD700', '#FFFFFF', '#4ade80'];

    const canvas = canvasRef.current;
    const myConfetti = confetti.create(canvas, { resize: true, useWorker: true });

    // First burst — center explosion
    myConfetti({
      particleCount: 120,
      spread: 80,
      origin: { x: 0.5, y: 0.55 },
      colors,
      shapes: ['square', 'circle'],
      scalar: 1.2,
    });

    // Delayed side cannons
    const t1 = setTimeout(() => {
      myConfetti({ particleCount: 60, angle: 60, spread: 55, origin: { x: 0, y: 0.6 }, colors });
      myConfetti({ particleCount: 60, angle: 120, spread: 55, origin: { x: 1, y: 0.6 }, colors });
    }, 250);

    const t2 = setTimeout(() => {
      myConfetti({ particleCount: 80, spread: 100, origin: { x: 0.5, y: 0.4 }, colors, scalar: 0.9 });
    }, 500);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      myConfetti.reset();
    };
  }, []);

  return (
    <div className="success-overlay-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      {/* Full-screen confetti canvas */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'fixed', top: 0, left: 0,
          width: '100%', height: '100%',
          pointerEvents: 'none', zIndex: 9998,
        }}
      />

      {/* Success Card */}
      <div className="success-overlay-card">
        {/* Animated checkmark badge */}
        <div className="success-checkmark-ring">
          <svg viewBox="0 0 64 64" width="56" height="56" fill="none">
            <circle cx="32" cy="32" r="30" stroke="#94E448" strokeWidth="3" strokeDasharray="188" strokeDashoffset="0" className="success-ring-circle"/>
            <polyline points="18,33 27,42 46,22" stroke="#94E448" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" className="success-check-mark"/>
          </svg>
        </div>

        <div className="success-title font-header">{t('congratulations')}</div>
        <div className="success-subtitle font-header text-fun">
          {t('sol_reclaimed', { amount: Number(solAmount).toFixed(4) })}
        </div>
        <p className="success-desc">
          {t('success_desc')}
        </p>

        {/* ── 𝕏 Share Your Cleanup (Receipt & Card Generator) ── */}
        {onOpenShare && (
          <div
            role="button"
            tabIndex={0}
            onClick={() => { sound.playTick(); onOpenShare(); }}
            className="success-share-card-btn"
            style={{
              width: '100%',
              margin: '1.25rem 0 0.65rem',
              padding: '12px 14px',
              background: '#13190E',
              border: '1.5px solid #94E448',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              cursor: 'pointer',
              boxShadow: '0 0 20px rgba(74, 222, 128, 0.25), inset 0 0 12px rgba(74, 222, 128, 0.08)',
              transition: 'all 0.2s ease',
              boxSizing: 'border-box',
              textAlign: 'left'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = '#86efac';
              e.currentTarget.style.boxShadow = '0 0 28px rgba(74, 222, 128, 0.45), inset 0 0 16px rgba(74, 222, 128, 0.15)';
              e.currentTarget.style.transform = 'translateY(-1px)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = '#4ade80';
              e.currentTarget.style.boxShadow = '0 0 20px rgba(74, 222, 128, 0.25), inset 0 0 12px rgba(74, 222, 128, 0.08)';
              e.currentTarget.style.transform = 'none';
            }}
          >
            {/* Left: 𝕏 Black Badge */}
            <div style={{
              width: '38px',
              height: '38px',
              minWidth: '38px',
              borderRadius: '50%',
              background: '#000000',
              border: '1px solid rgba(255, 255, 255, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 8px rgba(0,0,0,0.6)'
            }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="#ffffff">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
              </svg>
            </div>

            {/* Middle: Title & Subtitle */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="font-header" style={{
                color: '#4ade80',
                fontSize: '11px',
                letterSpacing: '0.04em',
                lineHeight: 1.25,
                fontWeight: 700
              }}>
                SHARE RECLAIMED SOL ON 𝕏
              </div>
              <div style={{
                color: 'rgba(255, 255, 255, 0.75)',
                fontSize: '10px',
                marginTop: '3px',
                lineHeight: 1.3
              }}>
                Generate & download custom receipt card
              </div>
            </div>

            {/* Right: Action Pill */}
            <div style={{
              padding: '6px 10px',
              background: '#4ade80',
              color: '#081406',
              borderRadius: '5px',
              fontFamily: 'var(--font-header)',
              fontSize: '10px',
              fontWeight: 800,
              letterSpacing: '0.05em',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              flexShrink: 0
            }}>
              <span>CARD</span>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </div>
          </div>
        )}

        {/* ── Referral Link Strip ── */}
        {myRefLink && (
          <div style={{
            margin: '0.75rem 0 0',
            padding: '10px 14px',
            background: 'rgba(74, 222, 128, 0.07)',
            border: '1px solid rgba(74, 222, 128, 0.2)',
            borderRadius: '7px',
          }}>
            <div className="font-header" style={{ fontSize: '9px', color: 'rgba(148,228,72,0.8)', marginBottom: '6px', letterSpacing: '0.06em' }}>
              YOUR REFERRAL LINK — EARN 20% OF PROTOCOL FEES
            </div>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <div style={{ flex: 1, fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'rgba(255,255,255,0.75)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {myRefLink}
              </div>
              <button
                className="font-header"
                onClick={async () => {
                  sound.playTick();
                  const ok = await copyToClipboard(myRefLink);
                  if (ok) { setRefCopied(true); setTimeout(() => setRefCopied(false), 2500); }
                }}
                style={{ padding: '5px 10px', fontSize: '9px', borderRadius: '5px', border: '1px solid rgba(148,228,72,0.4)', background: refCopied ? '#4ade80' : 'transparent', color: refCopied ? '#0a1508' : '#86efac', cursor: 'pointer', flexShrink: 0, transition: 'all 0.15s', fontWeight: 700 }}
              >
                {refCopied ? 'COPIED' : 'COPY'}
              </button>
            </div>
          </div>
        )}

        {/* ── Burn Valueless Tokens Callout ── */}
        {onBurnTokens && (
          <div style={{
            margin: '0.75rem 0 0.5rem',
            padding: '1rem',
            background: 'rgba(255, 87, 34, 0.08)',
            border: '1px solid rgba(255, 87, 34, 0.35)',
            borderRadius: '6px',
            textAlign: 'center'
          }}>
            <div className="font-header" style={{ color: '#FF7043', fontSize: '11px', marginBottom: '4px', letterSpacing: '0.05em' }}>
              {t('burn_valueless_title')}
            </div>
            <div style={{ fontSize: '11.5px', color: '#cbd5e1', marginBottom: '0.75rem', lineHeight: '1.45' }}>
              {t('burn_valueless_desc')}
            </div>
            <button
              className="si-btn-burn font-header"
              style={{
                width: '100%',
                padding: '10px 14px',
                fontSize: '11px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
              onClick={() => { sound.playTick(); onBurnTokens(); }}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>
              </svg>
              <span>{t('burn_valueless_btn')}</span>
            </button>
          </div>
        )}

        <button className="si-btn-primary font-header success-close-btn" onClick={onClose} style={{ marginTop: '1rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
          <span>{t('done_btn')}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}

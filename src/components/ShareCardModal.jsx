import React, { useState, useEffect, useRef, useCallback } from 'react';
import { sound } from '../sound';
import { trackAdEvent } from '../utils/analytics';

export default function ShareCardModal({
  isOpen,
  onClose,
  solAmount = '0.0020',
  itemCount = 1,
  solPriceUsd = 145,
  refCode = null,
  onBurnTokens
}) {
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const logoRef = useRef(null);

  const [cardFont, setCardFont] = useState('terminal'); // 'terminal' | 'pixel' | 'tech'
  const [bgTheme, setBgTheme] = useState('classic'); // 'classic' | 'matrix' | 'ocean' | 'purple' | 'flame' | 'custom'
  const [customImage, setCustomImage] = useState(null);
  const [copyStatus, setCopyStatus] = useState(null); // null | 'copied' | 'error'

  const numericSol = parseFloat(solAmount) || 0;
  const usdValue = (numericSol * (solPriceUsd || 145)).toFixed(2);
  const formattedSol = numericSol > 0 ? numericSol.toFixed(numericSol < 0.01 ? 6 : 4) : '0.0020';
  const cleanCount = Math.max(1, parseInt(itemCount, 10) || 1);

  // Draw card onto the 1200 x 630 canvas
  const drawCard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 1200;
    const height = 630;
    canvas.width = width;
    canvas.height = height;

    // 1. Draw Background
    if (bgTheme === 'custom' && customImage) {
      // Draw uploaded custom image cropped to cover 1200x630
      const imgRatio = customImage.width / customImage.height;
      const canvasRatio = width / height;
      let sx = 0, sy = 0, sw = customImage.width, sh = customImage.height;

      if (imgRatio > canvasRatio) {
        sw = customImage.height * canvasRatio;
        sx = (customImage.width - sw) / 2;
      } else {
        sh = customImage.width / canvasRatio;
        sy = (customImage.height - sh) / 2;
      }
      ctx.drawImage(customImage, sx, sy, sw, sh, 0, 0, width, height);

      // Dark readability overlay
      ctx.fillStyle = 'rgba(10, 15, 8, 0.78)';
      ctx.fillRect(0, 0, width, height);
    } else if (bgTheme === 'matrix') {
      // Deep digital green matrix theme
      const grad = ctx.createRadialGradient(width / 2, height / 2, 80, width / 2, height / 2, 700);
      grad.addColorStop(0, '#06200d');
      grad.addColorStop(0.6, '#031408');
      grad.addColorStop(1, '#010803');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Digital matrix glow lines
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.08)';
      ctx.lineWidth = 1;
      for (let x = 0; x < width; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
    } else if (bgTheme === 'ocean') {
      // Deep ocean blue theme
      const grad = ctx.createRadialGradient(width / 2, height / 2, 80, width / 2, height / 2, 700);
      grad.addColorStop(0, '#042848');
      grad.addColorStop(0.7, '#021528');
      grad.addColorStop(1, '#010a14');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Ambient cyan glow
      ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, 320, 0, Math.PI * 2);
      ctx.fill();
    } else if (bgTheme === 'purple') {
      // Cosmic void purple theme
      const grad = ctx.createRadialGradient(width / 2, height / 2, 80, width / 2, height / 2, 700);
      grad.addColorStop(0, '#2d0f4d');
      grad.addColorStop(0.7, '#160626');
      grad.addColorStop(1, '#080110');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = 'rgba(192, 132, 252, 0.06)';
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, 320, 0, Math.PI * 2);
      ctx.fill();
    } else if (bgTheme === 'flame') {
      // Fiery incinerator amber theme
      const grad = ctx.createRadialGradient(width / 2, height / 2, 80, width / 2, height / 2, 700);
      grad.addColorStop(0, '#381206');
      grad.addColorStop(0.7, '#1f0903');
      grad.addColorStop(1, '#0c0301');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = 'rgba(249, 115, 22, 0.08)';
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, 300, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Classic Sol Incinerator Dark Retro Olive (Default)
      const grad = ctx.createRadialGradient(width / 2, height / 2, 100, width / 2, height / 2, 750);
      grad.addColorStop(0, '#162211');
      grad.addColorStop(0.6, '#0f170c');
      grad.addColorStop(1, '#090e07');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Subtle tech scanline/grid
      ctx.strokeStyle = 'rgba(148, 228, 72, 0.04)';
      ctx.lineWidth = 1;
      for (let y = 0; y < height; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
    }

    // 2. Inner Frame & Corner Brackets (Exact Competitor Recreation)
    const padX = 70;
    const padY = 60;
    const frameW = width - padX * 2;
    const frameH = height - padY * 2;

    // Frame Border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(padX, padY, frameW, frameH);

    // Neon Corner Brackets (┌ ┐ └ ┘)
    const bracketLen = 34;
    const cornerStroke = bgTheme === 'ocean' ? '#38bdf8' : bgTheme === 'purple' ? '#c084fc' : bgTheme === 'flame' ? '#f97316' : '#84cc16';
    ctx.strokeStyle = cornerStroke;
    ctx.lineWidth = 4;
    ctx.lineCap = 'square';

    // Top-Left
    ctx.beginPath();
    ctx.moveTo(padX, padY + bracketLen);
    ctx.lineTo(padX, padY);
    ctx.lineTo(padX + bracketLen, padY);
    ctx.stroke();

    // Top-Right
    ctx.beginPath();
    ctx.moveTo(padX + frameW - bracketLen, padY);
    ctx.lineTo(padX + frameW, padY);
    ctx.lineTo(padX + frameW, padY + bracketLen);
    ctx.stroke();

    // Bottom-Left
    ctx.beginPath();
    ctx.moveTo(padX, padY + frameH - bracketLen);
    ctx.lineTo(padX, padY + frameH);
    ctx.lineTo(padX + bracketLen, padY + frameH);
    ctx.stroke();

    // Bottom-Right
    ctx.beginPath();
    ctx.moveTo(padX + frameW - bracketLen, padY + frameH);
    ctx.lineTo(padX + frameW, padY + frameH);
    ctx.lineTo(padX + frameW, padY + frameH - bracketLen);
    ctx.stroke();

    // 3. Top Header Row
    // Left: Brand Logo + SOLSCAVENGER
    if (logoRef.current && logoRef.current.complete) {
      const logoSize = 30;
      const logoX = padX + 36;
      const logoY = padY + 30;
      ctx.save();
      ctx.beginPath();
      ctx.arc(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(logoRef.current, logoX, logoY, logoSize, logoSize);
      ctx.restore();
      ctx.strokeStyle = cornerStroke;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 18px "Inter", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('SOLSCAVENGER', logoX + logoSize + 12, padY + 50);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 18px "Inter", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('SOLSCAVENGER', padX + 36, padY + 48);
    }

    // Right: RESULT
    ctx.fillStyle = cornerStroke;
    ctx.font = '700 16px "Inter", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('RESULT', padX + frameW - 36, padY + 48);

    // 4. Center Hero: Amount, Current Value, Item Count
    // Amount Font setup
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';

    const heroX = padX + 36;
    const heroY = padY + 230;

    if (cardFont === 'pixel') {
      ctx.font = '700 56px "Press Start 2P", monospace';
      ctx.fillText(`${formattedSol} SOL`, heroX, heroY);
    } else if (cardFont === 'tech') {
      ctx.font = '700 78px "Share Tech Mono", monospace';
      ctx.fillText(`${formattedSol} SOL`, heroX, heroY);
    } else {
      // Terminal font (VT323)
      ctx.font = '700 96px "VT323", monospace';
      ctx.fillText(`${formattedSol} SOL`, heroX, heroY);
    }

    // Subtitle: CURRENT VALUE • ≈ $X.XX
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.font = '600 22px "Inter", monospace';
    ctx.fillText(`CURRENT VALUE  •  ≈ $${usdValue}`, heroX, heroY + 68);

    // Item Count Badge: X ITEM(S) CLEARED
    ctx.fillStyle = cornerStroke;
    ctx.font = '700 21px "Inter", sans-serif';
    ctx.fillText(`${cleanCount} ${cleanCount === 1 ? 'ITEM' : 'ITEMS'} CLEARED`, heroX, heroY + 120);

    // 5. Bottom Footer Row
    // Left: "How much SOL is hiding in your wallet?"
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.font = '500 18px "Inter", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('How much SOL is hiding in your wallet?', heroX, padY + frameH - 36);

    // Right: referral URL (or plain domain if no ref code)
    const displayUrl = refCode ? `SOLSCAVENGER.COM/?ref=${refCode}` : 'SOLSCAVENGER.COM';
    ctx.fillStyle = cornerStroke;
    ctx.font = '700 18px "Inter", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(displayUrl, padX + frameW - 36, padY + frameH - 36);

  }, [bgTheme, cardFont, formattedSol, usdValue, cleanCount, customImage, refCode]);

  // Preload logo for canvas card
  useEffect(() => {
    const img = new Image();
    img.src = '/solscavenger-icon.png';
    img.onload = () => {
      logoRef.current = img;
      if (isOpen) drawCard();
    };
  }, [isOpen, drawCard]);

  // Re-render canvas when options or images change
  useEffect(() => {
    if (!isOpen) return;
    if (document.fonts) {
      document.fonts.ready.then(() => drawCard());
    } else {
      drawCard();
    }
  }, [isOpen, drawCard]);

  // Handle Custom Image Upload
  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      alert('Image exceeds 5MB limit. Please choose a smaller image.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        setCustomImage(img);
        setBgTheme('custom');
      };
      img.src = event.target?.result;
    };
    reader.readAsDataURL(file);
  };

  // Copy Image to Clipboard
  const handleCopyImage = async () => {
    sound.playTick();
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      canvas.toBlob(async (blob) => {
        if (!blob) throw new Error('Blob conversion failed');
        if (navigator.clipboard && navigator.clipboard.write) {
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': blob })
          ]);
          setCopyStatus('copied');
          sound.playFinalSuccess();
          setTimeout(() => setCopyStatus(null), 3000);
        } else {
          // Fallback: download if clipboard API unavailable
          handleDownloadImage();
        }
      }, 'image/png');
    } catch (err) {
      console.warn('Clipboard copy error:', err);
      setCopyStatus('error');
      setTimeout(() => setCopyStatus(null), 3000);
    }
  };

  // Download Image
  const handleDownloadImage = () => {
    sound.playTick();
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `solscavenger-cleanup-${formattedSol}-SOL.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.warn('Download image error:', err);
    }
  };

  // Share on X (Twitter Intent)
  const handleShareOnX = () => {
    sound.playTick();
    // 1. Try to copy image to clipboard so user can paste it right into the tweet
    const canvas = canvasRef.current;
    if (canvas && navigator.clipboard && navigator.clipboard.write) {
      canvas.toBlob(async (blob) => {
        if (blob) {
          try {
            await navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blob })
            ]);
            setCopyStatus('copied');
          } catch (e) {}
        }
      }, 'image/png');
    }

    // 2. Open Twitter Intent with viral text
    const refUrl = refCode
      ? `https://solscavenger.com/?ref=${refCode}`
      : 'https://solscavenger.com';
    const text = `Just scavenged ${cleanCount} dead accounts & clawed back ${formattedSol} SOL (≈$${usdValue})\n\nHow much is hiding in yours? Check for free — no wallet connect needed:`;
    const tweetUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(refUrl)}&via=solscavenger0`;

    trackAdEvent('ShareCardClick', { solAmount: numericSol, itemCount: cleanCount });
    window.open(tweetUrl, '_blank', 'noopener,noreferrer');
  };

  if (!isOpen) return null;

  return (
    <div className="wallet-modal-backdrop share-card-modal-backdrop" onClick={onClose} style={{ zIndex: 10000 }}>
      <div
        className="si-share-modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '560px',
          width: '92%',
          background: '#121a0f',
          border: '1px solid rgba(148, 228, 72, 0.3)',
          borderRadius: '12px',
          padding: '1.25rem',
          maxHeight: '94vh',
          overflowY: 'auto',
          boxShadow: '0 20px 50px rgba(0,0,0,0.85), 0 0 30px rgba(148, 228, 72, 0.15)'
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '1rem' }}>
          <div>
            <h2 className="font-header" style={{ fontSize: '13px', color: '#ffffff', letterSpacing: '0.04em', margin: 0 }}>
              SHARE YOUR CLEANUP
            </h2>
            <p style={{ fontSize: '11px', color: 'rgba(255, 255, 255, 0.6)', marginTop: '4px', margin: '4px 0 0' }}>
              Turn this completed action into a shareable 1200 X 630 card.
            </p>
          </div>
          <button
            className="si-btn-nav font-header"
            onClick={onClose}
            style={{ fontSize: '10px', padding: '6px 14px', borderRadius: '4px' }}
          >
            CLOSE
          </button>
        </div>

        {/* Card Preview Label */}
        <div className="font-header" style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.6)', marginBottom: '8px' }}>
          CARD PREVIEW
        </div>

        {/* Live Canvas Preview Container */}
        <div style={{
          width: '100%',
          aspectRatio: '1200 / 630',
          borderRadius: '8px',
          overflow: 'hidden',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          background: '#090e07',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)'
        }}>
          <canvas
            ref={canvasRef}
            style={{
              width: '100%',
              height: '100%',
              display: 'block'
            }}
          />
        </div>

        {/* Card Font Selector */}
        <div style={{ marginTop: '1.25rem' }}>
          <div className="font-header" style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.6)', marginBottom: '8px' }}>
            CARD FONT
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
            {[
              { id: 'terminal', label: 'Terminal' },
              { id: 'pixel', label: 'Pixel' },
              { id: 'tech', label: 'Tech' }
            ].map(f => (
              <button
                key={f.id}
                className="font-header"
                style={{
                  padding: '8px',
                  fontSize: '10px',
                  borderRadius: '6px',
                  border: cardFont === f.id ? '1px solid #84cc16' : '1px solid rgba(255, 255, 255, 0.12)',
                  background: cardFont === f.id ? '#86efac' : 'rgba(255, 255, 255, 0.04)',
                  color: cardFont === f.id ? '#0f170c' : '#ffffff',
                  cursor: 'pointer',
                  fontWeight: cardFont === f.id ? '700' : '500',
                  transition: 'all 0.15s'
                }}
                onClick={() => { sound.playTick(); setCardFont(f.id); }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Card Background Theme Selector */}
        <div style={{ marginTop: '1.25rem' }}>
          <div className="font-header" style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.6)', marginBottom: '8px' }}>
            CARD BACKGROUND
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
            {/* Classic */}
            <div
              onClick={() => { sound.playTick(); setBgTheme('classic'); }}
              style={{
                position: 'relative',
                height: '56px',
                borderRadius: '6px',
                background: '#131e10',
                border: bgTheme === 'classic' ? '2px solid #84cc16' : '1px solid rgba(255, 255, 255, 0.1)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-end',
                padding: '6px 8px',
                fontSize: '10px',
                fontWeight: '600'
              }}
            >
              <span className="font-header" style={{ fontSize: '9px', color: '#ffffff' }}>Classic</span>
              {bgTheme === 'classic' && (
                <div style={{
                  position: 'absolute', top: '6px', right: '6px',
                  width: '16px', height: '16px', borderRadius: '50%',
                  background: '#84cc16', color: '#000',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
              )}
            </div>

            {/* Matrix */}
            <div
              onClick={() => { sound.playTick(); setBgTheme('matrix'); }}
              style={{
                position: 'relative',
                height: '56px',
                borderRadius: '6px',
                background: 'linear-gradient(135deg, #051508 0%, #0d2818 100%)',
                border: bgTheme === 'matrix' ? '2px solid #84cc16' : '1px solid rgba(255, 255, 255, 0.1)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-end',
                padding: '6px 8px',
                fontSize: '10px',
                fontWeight: '600'
              }}
            >
              <span className="font-header" style={{ fontSize: '9px', color: '#4ade80' }}>Matrix</span>
              {bgTheme === 'matrix' && (
                <div style={{
                  position: 'absolute', top: '6px', right: '6px',
                  width: '16px', height: '16px', borderRadius: '50%',
                  background: '#84cc16', color: '#000',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
              )}
            </div>

            {/* Ocean */}
            <div
              onClick={() => { sound.playTick(); setBgTheme('ocean'); }}
              style={{
                position: 'relative',
                height: '56px',
                borderRadius: '6px',
                background: 'linear-gradient(135deg, #021b2d 0%, #083c5d 100%)',
                border: bgTheme === 'ocean' ? '2px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.1)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-end',
                padding: '6px 8px',
                fontSize: '10px',
                fontWeight: '600'
              }}
            >
              <span className="font-header" style={{ fontSize: '9px', color: '#38bdf8' }}>Ocean</span>
              {bgTheme === 'ocean' && (
                <div style={{
                  position: 'absolute', top: '6px', right: '6px',
                  width: '16px', height: '16px', borderRadius: '50%',
                  background: '#38bdf8', color: '#000',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
              )}
            </div>

            {/* Purple */}
            <div
              onClick={() => { sound.playTick(); setBgTheme('purple'); }}
              style={{
                position: 'relative',
                height: '56px',
                borderRadius: '6px',
                background: 'linear-gradient(135deg, #170b28 0%, #3b0764 100%)',
                border: bgTheme === 'purple' ? '2px solid #c084fc' : '1px solid rgba(255, 255, 255, 0.1)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-end',
                padding: '6px 8px',
                fontSize: '10px',
                fontWeight: '600'
              }}
            >
              <span className="font-header" style={{ fontSize: '9px', color: '#c084fc' }}>Purple</span>
              {bgTheme === 'purple' && (
                <div style={{
                  position: 'absolute', top: '6px', right: '6px',
                  width: '16px', height: '16px', borderRadius: '50%',
                  background: '#c084fc', color: '#000',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
              )}
            </div>

            {/* Flame */}
            <div
              onClick={() => { sound.playTick(); setBgTheme('flame'); }}
              style={{
                position: 'relative',
                height: '56px',
                borderRadius: '6px',
                background: 'linear-gradient(135deg, #1c0a00 0%, #451a03 100%)',
                border: bgTheme === 'flame' ? '2px solid #f97316' : '1px solid rgba(255, 255, 255, 0.1)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-end',
                padding: '6px 8px',
                fontSize: '10px',
                fontWeight: '600'
              }}
            >
              <span className="font-header" style={{ fontSize: '9px', color: '#f97316' }}>Flame</span>
              {bgTheme === 'flame' && (
                <div style={{
                  position: 'absolute', top: '6px', right: '6px',
                  width: '16px', height: '16px', borderRadius: '50%',
                  background: '#f97316', color: '#000',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
              )}
            </div>

            {/* Add Image */}
            <div
              onClick={() => fileInputRef.current?.click()}
              style={{
                position: 'relative',
                height: '56px',
                borderRadius: '6px',
                background: 'rgba(255, 255, 255, 0.04)',
                border: bgTheme === 'custom' ? '2px solid #84cc16' : '1px dashed rgba(255, 255, 255, 0.2)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px'
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png, image/jpeg, image/webp"
                style={{ display: 'none' }}
                onChange={handleImageUpload}
              />
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
              <span className="font-header" style={{ fontSize: '8px', color: '#ffffff' }}>Add Image</span>
            </div>
          </div>
          <div style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.4)', marginTop: '6px' }}>
            Images: PNG, JPEG, or WebP • 5 MB max.
          </div>
        </div>

        {/* Copy Status Feedback Alert */}
        {copyStatus === 'copied' && (
          <div style={{
            marginTop: '1rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            padding: '8px 12px',
            background: 'rgba(74, 222, 128, 0.15)',
            border: '1px solid #4ade80',
            borderRadius: '6px',
            color: '#86efac',
            fontSize: '11px',
            textAlign: 'center',
            fontFamily: 'var(--font-header)'
          }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
            <span>CARD COPIED TO CLIPBOARD! PASTE INTO TWITTER/X (CTRL+V)</span>
          </div>
        )}

        {/* Bottom Actions Row: COPY IMAGE | DOWNLOAD IMAGE */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '1.25rem' }}>
          <button
            className="si-ctrl-btn font-header"
            onClick={handleCopyImage}
            style={{
              padding: '11px',
              fontSize: '10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              borderRadius: '6px'
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            <span>COPY IMAGE</span>
          </button>

          <button
            className="si-ctrl-btn font-header"
            onClick={handleDownloadImage}
            style={{
              padding: '11px',
              fontSize: '10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              borderRadius: '6px'
            }}
          >
            <span>⤓</span>
            <span>DOWNLOAD IMAGE</span>
          </button>
        </div>

        {/* Primary Full-Width CTA: SHARE ON X */}
        <button
          className="font-header"
          onClick={handleShareOnX}
          style={{
            width: '100%',
            marginTop: '10px',
            padding: '14px',
            fontSize: '12px',
            borderRadius: '6px',
            border: 'none',
            background: '#4ade80',
            color: '#0a1508',
            fontWeight: '700',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            cursor: 'pointer',
            boxShadow: '0 4px 14px rgba(74, 222, 128, 0.35)',
            transition: 'transform 0.1s, filter 0.15s'
          }}
          onMouseEnter={(e) => e.currentTarget.style.filter = 'brightness(1.08)'}
          onMouseLeave={(e) => e.currentTarget.style.filter = 'none'}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
          </svg>
          <span>SHARE ON X</span>
        </button>

        {/* Referral earnings hint */}
        {refCode && (
          <div style={{ marginTop: '8px', textAlign: 'center', fontSize: '10px', color: 'rgba(255,255,255,0.45)', fontFamily: 'var(--font-header)' }}>
            Your link: solscavenger.com/?ref={refCode} — earn 20% of protocol fees per referral
          </div>
        )}

        {/* Optional Burn Remaining Tokens Callout */}
        {onBurnTokens && (
          <div style={{ marginTop: '1rem', textAlign: 'center' }}>
            <button
              onClick={() => { onClose(); onBurnTokens(); }}
              className="font-header"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#f97316',
                fontSize: '10px',
                cursor: 'pointer',
                textDecoration: 'underline',
                padding: '4px'
              }}
            >
              Have remaining tokens? Burn them to reclaim more SOL →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

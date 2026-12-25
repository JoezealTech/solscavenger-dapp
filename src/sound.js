/**
 * SOLSCAVENGER - High-Fidelity Web Audio Sound Engine
 * Custom-crafted synthesizer for sleek Web3 DeFi UI.
 * Zero external audio files required, zero latency, pure Web Audio API.
 */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.muted = typeof window !== 'undefined' ? localStorage.getItem('si_muted') === 'true' : false;

    if (typeof window !== 'undefined') {
      // Proactively unlock AudioContext on the first user interaction anywhere
      const unlock = () => {
        this._init();
        this._resume();
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
        window.removeEventListener('touchstart', unlock);
      };
      window.addEventListener('pointerdown', unlock, { once: true, passive: true });
      window.addEventListener('keydown', unlock, { once: true, passive: true });
      window.addEventListener('touchstart', unlock, { once: true, passive: true });
    }
  }

  _init() {
    if (this.ctx) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();

      // Master Dynamics Compressor prevents digital clipping and adds punch
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(8, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(8, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.002, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.12, this.ctx.currentTime);

      // Master Gain for clear, well-calibrated volume
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.85, this.ctx.currentTime);

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    } catch (e) {
      console.warn('Web Audio initialization error:', e);
    }
  }

  _resume() {
    if (!this.ctx) {
      this._init();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  /**
   * Primary tone synthesizer with smooth envelopes and lowpass filtering
   */
  _playTone({
    frequency = 440,
    endFrequency = null,
    duration = 0.15,
    type = 'sine',
    volume = 0.18,
    startDelay = 0,
    filterFreq = 4000,
    filterQ = 1,
    harmonics = true,
    layerTriangle = false
  }) {
    if (this.muted) return;
    this._resume();
    if (!this.ctx || !this.compressor) return;

    const t0 = this.ctx.currentTime + Math.max(0, startDelay);
    const stopTime = t0 + duration + 0.06;

    // Filter to keep highs silky smooth without harsh digital buzz
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.Q.setValueAtTime(filterQ, t0);
    filter.connect(this.compressor);

    // Primary Voice Gain Node
    const gainNode = this.ctx.createGain();
    gainNode.connect(filter);

    // Soft anti-click ramp-in and exponential release
    gainNode.gain.setValueAtTime(0.0001, t0);
    gainNode.gain.exponentialRampToValueAtTime(Math.max(volume, 0.0001), t0 + 0.006);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    // Main Oscillator
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, t0);
    if (endFrequency) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(endFrequency, 20), t0 + duration);
    }
    osc.connect(gainNode);
    osc.start(t0);
    osc.stop(stopTime);

    // Optional subtle triangle body layer for warmth
    if (layerTriangle && volume > 0.05) {
      const triOsc = this.ctx.createOscillator();
      const triGain = this.ctx.createGain();
      triOsc.type = 'triangle';
      triOsc.frequency.setValueAtTime(frequency, t0);
      if (endFrequency) {
        triOsc.frequency.exponentialRampToValueAtTime(Math.max(endFrequency, 20), t0 + duration);
      }
      triGain.gain.setValueAtTime(0.0001, t0);
      triGain.gain.exponentialRampToValueAtTime(volume * 0.35, t0 + 0.006);
      triGain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

      triOsc.connect(triGain);
      triGain.connect(filter);
      triOsc.start(t0);
      triOsc.stop(stopTime);
    }

    // Harmonic shimmer (octave overtone)
    if (harmonics && volume > 0.05) {
      const harmOsc = this.ctx.createOscillator();
      const harmGain = this.ctx.createGain();
      harmOsc.type = 'sine';
      harmOsc.frequency.setValueAtTime(frequency * 2, t0);
      if (endFrequency) {
        harmOsc.frequency.exponentialRampToValueAtTime(Math.max(endFrequency * 2, 40), t0 + duration);
      }
      harmGain.gain.setValueAtTime(0.0001, t0);
      harmGain.gain.exponentialRampToValueAtTime(volume * 0.22, t0 + 0.008);
      harmGain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration * 0.7);

      harmOsc.connect(harmGain);
      harmGain.connect(filter);
      harmOsc.start(t0);
      harmOsc.stop(stopTime);
    }
  }

  // 1. Crisp, tactile UI tick / selection click (hover, checkbox, button press)
  playTick() {
    // High-frequency tactile transient click
    this._playTone({
      frequency: 1600,
      endFrequency: 700,
      duration: 0.022,
      type: 'sine',
      volume: 0.12,
      filterFreq: 5000,
      harmonics: false
    });
  }

  // 2. Mode switch (Fun Mode <-> Pro Mode)
  playModeSwitch() {
    this._playTone({
      frequency: 440,
      endFrequency: 660,
      duration: 0.07,
      type: 'sine',
      volume: 0.15,
      filterFreq: 4000,
      layerTriangle: true
    });
  }

  // 3. Wallet connected - Warm, uplifting 4-note ascending major chime (A4, C#5, E5, A5)
  playConnect() {
    const notes = [
      { freq: 440.0, delay: 0.00, dur: 0.24, vol: 0.18 }, // A4
      { freq: 554.37, delay: 0.08, dur: 0.28, vol: 0.20 }, // C#5
      { freq: 659.25, delay: 0.16, dur: 0.35, vol: 0.22 }, // E5
      { freq: 880.00, delay: 0.24, dur: 0.45, vol: 0.24 }  // A5
    ];
    notes.forEach(n => {
      this._playTone({
        frequency: n.freq,
        duration: n.dur,
        type: 'sine',
        volume: n.vol,
        startDelay: n.delay,
        filterFreq: 3800,
        harmonics: true,
        layerTriangle: true
      });
    });
  }

  // 4. Disconnect - Gentle, smooth descending warm chime (E5 -> A4)
  playDisconnect() {
    const notes = [
      { freq: 659.25, delay: 0.00, dur: 0.18, vol: 0.15 }, // E5
      { freq: 440.00, delay: 0.09, dur: 0.30, vol: 0.14 }  // A4
    ];
    notes.forEach(n => {
      this._playTone({
        frequency: n.freq,
        duration: n.dur,
        type: 'sine',
        volume: n.vol,
        startDelay: n.delay,
        filterFreq: 3000,
        layerTriangle: true
      });
    });
  }

  // 5. Scan start - Sleek radar / tech pulse
  playScan() {
    this._playTone({
      frequency: 720,
      endFrequency: 1050,
      duration: 0.07,
      type: 'sine',
      volume: 0.12,
      startDelay: 0.00,
      filterFreq: 4000
    });
    this._playTone({
      frequency: 960,
      endFrequency: 1320,
      duration: 0.09,
      type: 'sine',
      volume: 0.14,
      startDelay: 0.08,
      filterFreq: 4500
    });
  }

  // 6. Scan complete - Crystal discovery chime (C5, E5, G5, C6)
  playScanComplete() {
    const chord = [
      { freq: 523.25, delay: 0.00, dur: 0.22, vol: 0.16 }, // C5
      { freq: 659.25, delay: 0.07, dur: 0.25, vol: 0.18 }, // E5
      { freq: 783.99, delay: 0.14, dur: 0.32, vol: 0.20 }, // G5
      { freq: 1046.50, delay: 0.21, dur: 0.48, vol: 0.22 } // C6
    ];
    chord.forEach(n => {
      this._playTone({
        frequency: n.freq,
        duration: n.dur,
        type: 'sine',
        volume: n.vol,
        startDelay: n.delay,
        filterFreq: 4200,
        harmonics: true,
        layerTriangle: true
      });
    });
  }

  // 7. Claim start - Inspiring, cinematic power-up riser
  playClaim() {
    // Rising sweep
    this._playTone({
      frequency: 220,
      endFrequency: 750,
      duration: 0.32,
      type: 'sine',
      volume: 0.18,
      startDelay: 0.00,
      filterFreq: 3500,
      harmonics: true,
      layerTriangle: true
    });
    // Tactile sub rumble
    this._playTone({
      frequency: 85,
      endFrequency: 45,
      duration: 0.40,
      type: 'sine',
      volume: 0.22,
      startDelay: 0.06,
      filterFreq: 600
    });
  }

  // 8. Burn action - Satisfying plasma incineration & reclamation shimmer
  playBurn() {
    // High ignition spark
    this._playTone({
      frequency: 1550,
      endFrequency: 880,
      duration: 0.08,
      type: 'sine',
      volume: 0.16,
      startDelay: 0.00,
      filterFreq: 5500
    });
    // Dissipation whoosh
    this._playTone({
      frequency: 580,
      endFrequency: 140,
      duration: 0.26,
      type: 'sine',
      volume: 0.18,
      startDelay: 0.02,
      filterFreq: 2400,
      harmonics: true,
      layerTriangle: true
    });
    // Low sub weight
    this._playTone({
      frequency: 75,
      endFrequency: 40,
      duration: 0.32,
      type: 'sine',
      volume: 0.18,
      startDelay: 0.05,
      filterFreq: 500
    });
  }

  // 9. Batch success - Shimmering crystal coin/gem collect (B5 -> E6)
  playBatchSuccess() {
    this._playTone({
      frequency: 987.77, // B5
      duration: 0.10,
      type: 'sine',
      volume: 0.18,
      startDelay: 0.00,
      filterFreq: 4800,
      harmonics: true
    });
    this._playTone({
      frequency: 1318.51, // E6
      duration: 0.32,
      type: 'sine',
      volume: 0.22,
      startDelay: 0.07,
      filterFreq: 5200,
      harmonics: true,
      layerTriangle: true
    });
  }

  // 10. Final success - Triumphant celebration chord fanfare
  playFinalSuccess() {
    const melody = [
      { freq: 523.25, delay: 0.00, dur: 0.22, vol: 0.18 }, // C5
      { freq: 659.25, delay: 0.09, dur: 0.24, vol: 0.20 }, // E5
      { freq: 783.99, delay: 0.18, dur: 0.26, vol: 0.22 }, // G5
      { freq: 1046.50, delay: 0.27, dur: 0.38, vol: 0.24 }, // C6
      { freq: 1318.51, delay: 0.36, dur: 0.65, vol: 0.25 }  // E6
    ];

    melody.forEach(n => {
      this._playTone({
        frequency: n.freq,
        duration: n.dur,
        type: 'sine',
        volume: n.vol,
        startDelay: n.delay,
        filterFreq: 4500,
        harmonics: true,
        layerTriangle: true
      });
    });

    // Warm sustaining chord tail
    setTimeout(() => {
      if (this.muted) return;
      [523.25, 659.25, 783.99, 1046.50].forEach(f => {
        this._playTone({
          frequency: f,
          duration: 0.75,
          type: 'sine',
          volume: 0.09,
          filterFreq: 2800,
          harmonics: false
        });
      });
    }, 320);
  }

  // 11. Error - Polite, soft low double-tap bump (never an abrasive buzzer)
  playError() {
    this._playTone({
      frequency: 210,
      endFrequency: 150,
      duration: 0.10,
      type: 'sine',
      volume: 0.16,
      startDelay: 0.00,
      filterFreq: 1400
    });
    this._playTone({
      frequency: 170,
      endFrequency: 120,
      duration: 0.15,
      type: 'sine',
      volume: 0.15,
      startDelay: 0.11,
      filterFreq: 1200
    });
  }

  toggleMute() {
    this.muted = !this.muted;
    if (typeof window !== 'undefined') {
      localStorage.setItem('si_muted', this.muted.toString());
    }
    if (!this.muted) {
      this.playTick();
    }
    return this.muted;
  }

  isMuted() {
    return this.muted;
  }
}

// Singleton export
export const sound = new SoundEngine();

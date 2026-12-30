/* Procedural Web Audio synthesizer for jet engine, weapons, explosions, and UI SFX */
(function () {
  class JetAudio {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.engineGain = null;
      this.engineFilter = null;
      this.engineOsc = null;
      this.muted = false;
      this.initialized = false;
      this.lastLockBeep = 0;
      this.lastShot = 0;
    }

    init() {
      if (this.initialized) {
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.42;
        this.master.connect(this.ctx.destination);

        // Continuous filtered noise jet turbine hum
        const bufSize = this.ctx.sampleRate * 2;
        const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < bufSize; i++) {
          const white = Math.random() * 2 - 1;
          last = (last + 0.04 * white) / 1.04;
          data[i] = last * 3.0;
        }
        const noise = this.ctx.createBufferSource();
        noise.buffer = noiseBuf;
        noise.loop = true;

        this.engineFilter = this.ctx.createBiquadFilter();
        this.engineFilter.type = 'bandpass';
        this.engineFilter.frequency.value = 180;
        this.engineFilter.Q.value = 1.4;

        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0.0;

        noise.connect(this.engineFilter);
        this.engineFilter.connect(this.engineGain);
        this.engineGain.connect(this.master);
        noise.start();

        // Low turbine drone oscillator
        this.engineOsc = this.ctx.createOscillator();
        this.engineOsc.type = 'triangle';
        this.engineOsc.frequency.value = 68;
        const oscGain = this.ctx.createGain();
        oscGain.gain.value = 0.08;
        this.engineOsc.connect(oscGain);
        oscGain.connect(this.engineGain);
        this.engineOsc.start();

        this.noiseBuffer = noiseBuf;
        this.initialized = true;
      } catch (e) {
        // Ignore audio errors on restricted devices
      }
    }

    setMuted(m) {
      this.muted = !!m;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.05);
      }
    }

    updateEngine(active, speedRatio, boosting) {
      if (!this.initialized || !this.ctx || !this.engineGain) return;
      const now = this.ctx.currentTime;
      const targetVol = active ? (boosting ? 0.42 : 0.22 + speedRatio * 0.1) : 0.0;
      const targetFreq = boosting ? 540 : 180 + speedRatio * 200;
      const targetPitch = boosting ? 128 : 66 + speedRatio * 28;
      this.engineGain.gain.setTargetAtTime(targetVol, now, 0.08);
      this.engineFilter.frequency.setTargetAtTime(targetFreq, now, 0.08);
      this.engineOsc.frequency.setTargetAtTime(targetPitch, now, 0.08);
    }

    playCannon() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      if (now - this.lastShot < 0.065) return;
      this.lastShot = now;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(520 + Math.random() * 90, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.055);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.065);
    }

    playMissile() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      // Whoosh noise burst
      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(900, now);
        filter.frequency.exponentialRampToValueAtTime(240, now + 0.45);
        filter.Q.value = 1.8;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.45, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        src.connect(filter);
        filter.connect(g);
        g.connect(this.master);
        src.start(now);
        src.stop(now + 0.5);
      }
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.15);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.42);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.45);
    }

    playExplosion(large) {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      const dur = large ? 0.85 : 0.45;
      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(large ? 620 : 880, now);
        filter.frequency.exponentialRampToValueAtTime(65, now + dur);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(large ? 0.65 : 0.38, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + dur);
        src.connect(filter);
        filter.connect(g);
        g.connect(this.master);
        src.start(now);
        src.stop(now + dur + 0.05);
      }
      const sub = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(large ? 110 : 140, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + dur * 0.8);
      sg.gain.setValueAtTime(large ? 0.55 : 0.3, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.8);
      sub.connect(sg);
      sg.connect(this.master);
      sub.start(now);
      sub.stop(now + dur);
    }

    playRing() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        const t = now + i * 0.048;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.14, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        osc.connect(g);
        g.connect(this.master);
        osc.start(t);
        osc.stop(t + 0.28);
      });
    }

    playHit() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.16);
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.2);
    }

    playRoll() {
      if (this.muted || !this.initialized || !this.ctx || !this.noiseBuffer) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(300, now);
      filter.frequency.exponentialRampToValueAtTime(1100, now + 0.18);
      filter.frequency.exponentialRampToValueAtTime(280, now + 0.42);
      filter.Q.value = 2.0;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.26, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.master);
      src.start(now);
      src.stop(now + 0.46);
    }

    playPickup() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      [440, 587.3, 880].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        const t = now + i * 0.055;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.16, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(g);
        g.connect(this.master);
        osc.start(t);
        osc.stop(t + 0.24);
      });
    }

    playLockBeep() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      if (now - this.lastLockBeep < 0.7) return;
      this.lastLockBeep = now;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1480, now);
      g.gain.setValueAtTime(0.055, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.07);
    }

    playWaveBanner() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      [293.66, 440, 587.33].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1200;
        const t = now + i * 0.07;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.09, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        osc.connect(filter);
        filter.connect(g);
        g.connect(this.master);
        osc.start(t);
        osc.stop(t + 0.45);
      });
    }
  }

  window.JetAudio = new JetAudio();
})();

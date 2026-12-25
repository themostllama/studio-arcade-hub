// FeedPulse — Procedural Web Audio Beat-Drop & Gesture FX Synthesizer

export class FeedAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== "undefined") {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(m) {
    this.muted = Boolean(m);
  }

  tone(freq, endFreq, dur, type = "sine", vol = 0.14, delay = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playHeartPop() {
    this.tone(180, 90, 0.12, "triangle", 0.18, 0);
    this.tone(420, 880, 0.14, "sine", 0.15, 0.02);
    this.tone(880, 1180, 0.11, "sine", 0.11, 0.09);
  }

  playBookmarkChime() {
    this.tone(660, 660, 0.09, "triangle", 0.13, 0);
    this.tone(990, 1320, 0.18, "sine", 0.14, 0.06);
  }

  playSwipeWhoosh() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.13);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(450, now);
    filter.frequency.exponentialRampToValueAtTime(2200, now + 0.12);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  playFastForwardTick() {
    this.tone(720, 980, 0.045, "square", 0.045, 0);
  }

  playEyeLockComplete() {
    this.tone(523.25, 523.25, 0.14, "sine", 0.12, 0);
    this.tone(659.25, 659.25, 0.14, "sine", 0.12, 0.06);
    this.tone(1046.5, 1046.5, 0.24, "triangle", 0.14, 0.12);
  }

  playLiveTap(step = 1) {
    const f = 380 + Math.min(10, step) * 75;
    this.tone(f, f * 1.25, 0.07, "sine", 0.11, 0);
  }

  playStrike() {
    this.tone(160, 72, 0.22, "sawtooth", 0.16, 0);
    this.tone(120, 58, 0.24, "square", 0.1, 0.04);
  }

  playWaveUp() {
    this.tone(440, 440, 0.09, "triangle", 0.12, 0);
    this.tone(554.37, 554.37, 0.09, "triangle", 0.12, 0.08);
    this.tone(659.25, 880, 0.22, "sine", 0.14, 0.16);
  }
}

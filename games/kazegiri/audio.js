/**
 * Groove Ninja — procedural samurai rhythm soundtrack + katana SFX.
 * All audio routes through a master gain, mirrored to a MediaStream destination for REC.
 */
export class KazeAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.recordDest = null;
    this.musicOn = false;
    this._stopCustom();
    this.bpm = 108;
    this.trackId = "taiko";
    this.customBuffer = null;
    this.customSource = null;
    this.customName = "";
    this.nextNoteTime = 0;
    this.step = 0;
    this.timer = null;
    this.lastBeatAt = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(this.ctx.destination);
      this.recordDest = this.ctx.createMediaStreamDestination();
      this.master.connect(this.recordDest);
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  }

  getRecordStream() {
    this.unlock();
    return this.recordDest ? this.recordDest.stream : null;
  }

  setMuted(m) {
    this.muted = Boolean(m);
    if (this.master) this.master.gain.value = this.muted ? 0 : 1;
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setWave(_waveNumber) {
    // BPM is owned by the Code-DJ track selector and BPM slider.
  }

  setTrack(trackId) {
    const allowed = ["taiko", "neon", "phonk", "custom"];
    if (!allowed.includes(trackId)) return this.trackId;
    this.trackId = trackId;
    if (trackId === "taiko") this.bpm = 108;
    if (trackId === "neon") this.bpm = 122;
    if (trackId === "phonk") this.bpm = 134;
    if (trackId !== "custom") this._stopCustom();
    else this._startCustom();
    this.step = 0;
    return this.trackId;
  }

  setBpm(bpm) {
    const n = Number(bpm);
    if (!Number.isFinite(n)) return this.bpm;
    this.bpm = Math.max(70, Math.min(180, Math.round(n)));
    return this.bpm;
  }

  async loadCustomTrack(file) {
    this.unlock();
    if (!this.ctx || !file) return { ok: false };
    try {
      const buf = await file.arrayBuffer();
      this.customBuffer = await this.ctx.decodeAudioData(buf.slice(0));
      this.customName = file.name || "Custom Track";
      this.setTrack("custom");
      if (this.musicOn) this._startCustom();
      return { ok: true, name: this.customName };
    } catch {
      return { ok: false };
    }
  }

  _stopCustom() {
    if (this.customSource) {
      try { this.customSource.stop(); } catch {}
      this.customSource = null;
    }
  }

  _startCustom() {
    this._stopCustom();
    if (!this.ctx || !this.customBuffer || !this.musicOn) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.customBuffer;
    src.loop = true;
    src.connect(this._out());
    src.start();
    this.customSource = src;
  }

  beatMs() {
    return 60000 / this.bpm;
  }

  getBeatPulse() {
    if (!this.ctx || !this.musicOn) return 0;
    const beat = this.beatMs() / 1000;
    const t = this.ctx.currentTime - this.lastBeatAt;
    if (t < 0 || beat <= 0) return 0;
    const phase = (t % beat) / beat;
    return Math.max(0, 1 - phase * 2.4);
  }

  startMusic() {
    this.unlock();
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    this.step = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.06;
    this.timer = setInterval(() => this._schedule(), 40);
    if (this.trackId === "custom") this._startCustom();
  }

  stopMusic() {
    this.musicOn = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  _schedule() {
    if (!this.ctx || !this.musicOn) return;
    const stepDur = (60 / this.bpm) / 2; // eighth notes
    while (this.nextNoteTime < this.ctx.currentTime + 0.18) {
      this._playStep(this.step, this.nextNoteTime);
      this.nextNoteTime += stepDur;
      this.step = (this.step + 1) % 16;
    }
  }

  _out() {
    return this.master || this.ctx.destination;
  }

  _playStep(step, time) {
    if (step % 2 === 0) this.lastBeatAt = time;
    if (this.trackId === "custom") return;

    if (this.trackId === "neon") {
      if (step % 4 === 0) this._kick808(time, 0.9);
      if (step === 4 || step === 12) this._snare(time);
      this._hat(time, step % 2 === 0 ? 0.05 : 0.09);
      if (step % 2 === 0) this._bass(time, step % 8 === 0 ? 55 : 65);
      const neon = [329.63, 392.0, 440.0, 493.88, 587.33, 659.25];
      if (step % 2 === 1) this._shamisen(time, neon[step % neon.length]);
      return;
    }

    if (this.trackId === "phonk") {
      if (step === 0 || step === 3 || step === 8 || step === 11) this._kick808(time, 1);
      if (step === 4 || step === 12) this._snare(time);
      if (step % 2 === 1) this._hat(time, 0.08);
      if (step % 4 === 0) this._bass(time, 41.2);
      const phonk = [196.0, 233.08, 261.63, 293.66, 311.13];
      if (step === 2 || step === 6 || step === 10 || step === 14) this._shamisen(time, phonk[(step / 2) % phonk.length]);
      return;
    }

    // Dojo Taiko
    if (step === 0 || step === 8) this._taiko(time, 1);
    else if (step === 4 || step === 12) this._taiko(time, 0.62);
    else if (step === 6 || step === 14) this._taiko(time, 0.38);
    if (step % 2 === 1) this._hat(time, 0.045);
    if (step % 4 === 0) this._bass(time, step === 0 ? 55 : 49);
    const scale = [220, 261.63, 293.66, 329.63, 392.0, 440.0];
    if (step % 2 === 1 || step === 2 || step === 10) {
      const note = scale[(step * 3 + Math.floor(step / 4)) % scale.length];
      this._shamisen(time, note);
    }
  }

  _kick808(time, amp) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(160, time);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.28);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.42 * amp, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.36);
    osc.connect(gain).connect(this._out());
    osc.start(time);
    osc.stop(time + 0.38);
  }

  _snare(time) {
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.14);
    const filter = this.ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = 1400;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.16, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
    src.connect(filter).connect(gain).connect(this._out());
    src.start(time);
  }

  _hat(time, amp) {
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.05);
    const filter = this.ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = 6000;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(amp, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
    src.connect(filter).connect(gain).connect(this._out());
    src.start(time);
  }

  _taiko(time, amp) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(148, time);
    osc.frequency.exponentialRampToValueAtTime(48, time + 0.22);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.34 * amp, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);
    osc.connect(gain).connect(this._out());
    osc.start(time);
    osc.stop(time + 0.3);
  }

  _bass(time, freq) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.12, time + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.42);
    osc.connect(gain).connect(this._out());
    osc.start(time);
    osc.stop(time + 0.45);
  }

  _shamisen(time, freq) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, time);
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(freq * 2.2, time);
    filter.Q.value = 4;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.07, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
    osc.connect(filter).connect(gain).connect(this._out());
    osc.start(time);
    osc.stop(time + 0.24);
  }

  _noiseBuffer(durationSec) {
    const sr = this.ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * durationSec));
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.45));
    return buf;
  }

  playUnsheathe() {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(3400, now + 0.16);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain).connect(this._out());
    osc.start(now);
    osc.stop(now + 0.23);
  }

  playTelegraph(isFeint, requiresParry) {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = requiresParry ? "sawtooth" : "sine";
    osc.frequency.setValueAtTime(isFeint ? 980 : requiresParry ? 280 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(isFeint ? 1280 : requiresParry ? 540 : 180, now + 0.19);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain).connect(this._out());
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playSlip() {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.16);
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.15);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(filter).connect(gain).connect(this._out());
    src.start(now);
  }

  playCounterCut(isParrySplit, isPerfect) {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.28);
    const filter = this.ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(isPerfect ? 1800 : 1200, now);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.22, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    src.connect(filter).connect(ng).connect(this._out());
    src.start(now);

    const ring = this.ctx.createOscillator();
    const rg = this.ctx.createGain();
    ring.type = isParrySplit ? "square" : "triangle";
    ring.frequency.setValueAtTime(isParrySplit ? 2150 : 1220, now);
    ring.frequency.exponentialRampToValueAtTime(isParrySplit ? 880 : 410, now + 0.32);
    rg.gain.setValueAtTime(0.12, now);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    ring.connect(rg).connect(this._out());
    ring.start(now);
    ring.stop(now + 0.35);
  }

  playHit() {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(185, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.32);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(gain).connect(this._out());
    osc.start(now);
    osc.stop(now + 0.36);
  }
}

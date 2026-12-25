// GravitySynth V1 — Native Web Audio API Synthesizer (zero audio files, zero dependencies)
// 3 Sound Kits: Drop-D Rock, Lo-Fi Chill, Arcade Chiptune

export const SOUND_KITS = {
  "drop-d-rock": {
    id: "drop-d-rock",
    name: "Drop-D Rock",
    keyLabel: "D Minor Pentatonic",
    // D2, F2, G2, A2, C3, D3, F3, G3, A3, C4, D4, F4
    freqs: [73.42, 87.31, 98.0, 110.0, 130.81, 146.83, 174.61, 196.0, 220.0, 261.63, 293.66, 349.23],
    noteNames: ["D2", "F2", "G2", "A2", "C3", "D3", "F3", "G3", "A3", "C4", "D4", "F4"]
  },
  "lofi-chill": {
    id: "lofi-chill",
    name: "Lo-Fi Chill",
    keyLabel: "Cmaj7 Pentatonic",
    // C3, D3, E3, G3, B3, C4, D4, E4, G4, B4, C5, E5
    freqs: [130.81, 146.83, 164.81, 196.0, 246.94, 261.63, 293.66, 329.63, 392.0, 493.88, 523.25, 659.25],
    noteNames: ["C3", "D3", "E3", "G3", "B3", "C4", "D4", "E4", "G4", "B4", "C5", "E5"]
  },
  "arcade-chiptune": {
    id: "arcade-chiptune",
    name: "Arcade Chiptune",
    keyLabel: "A Minor 8-Bit",
    // A3, C4, D4, E4, G4, A4, C5, D5, E5, G5, A5, C6
    freqs: [220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5],
    noteNames: ["A3", "C4", "D4", "E4", "G4", "A4", "C5", "D5", "E5", "G5", "A5", "C6"]
  }
};

function makeDistortionCurve(amount = 36) {
  const n = 256;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

export class GravitySynthAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.rockCurve = makeDistortionCurve(42);
    this.muted = false;
    this.kit = "drop-d-rock";
    this.lastNoteLabel = "Ready";
  }

  ensureContext() {
    if (this.muted) return null;
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.28;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this._createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _createNoiseBuffer(ctx) {
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  setKit(kitId) {
    if (SOUND_KITS[kitId]) this.kit = kitId;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.28, this.ctx.currentTime, 0.015);
    }
  }

  getNoteName(noteIndex) {
    const spec = SOUND_KITS[this.kit] || SOUND_KITS["drop-d-rock"];
    const idx = ((noteIndex % spec.noteNames.length) + spec.noteNames.length) % spec.noteNames.length;
    return spec.noteNames[idx];
  }

  playNote(noteIndex, velocity = 0.8) {
    const spec = SOUND_KITS[this.kit] || SOUND_KITS["drop-d-rock"];
    const idx = ((noteIndex % spec.freqs.length) + spec.freqs.length) % spec.freqs.length;
    const freq = spec.freqs[idx];
    this.lastNoteLabel = spec.noteNames[idx];

    const ctx = this.ensureContext();
    if (!ctx) return this.lastNoteLabel;

    const now = ctx.currentTime;
    const gain = ctx.createGain();
    const peak = Math.max(0.08, Math.min(0.45, velocity * 0.36));

    if (this.kit === "drop-d-rock") {
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const shaper = ctx.createWaveShaper();
      const filter = ctx.createBiquadFilter();
      osc.type = "sawtooth";
      sub.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      sub.frequency.setValueAtTime(freq * 0.5, now);
      shaper.curve = this.rockCurve;
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(Math.min(3200, freq * 8), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(240, freq * 1.8), now + 0.24);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      osc.connect(shaper);
      sub.connect(filter);
      shaper.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);

      osc.start(now);
      sub.start(now);
      osc.stop(now + 0.36);
      sub.stop(now + 0.36);
    } else if (this.kit === "lofi-chill") {
      const osc = ctx.createOscillator();
      const bell = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      osc.type = "sine";
      bell.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      bell.frequency.setValueAtTime(freq * 2, now);
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1600, now);

      const bellGain = ctx.createGain();
      bellGain.gain.setValueAtTime(peak * 0.28, now);
      bellGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(peak * 0.9, now + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

      osc.connect(filter);
      bell.connect(bellGain);
      bellGain.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);

      osc.start(now);
      bell.start(now);
      osc.stop(now + 0.6);
      bell.stop(now + 0.18);
    } else {
      // Arcade Chiptune
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? "square" : "triangle";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(peak * 0.65, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.24);
    }

    return this.lastNoteLabel;
  }

  playDrum(drumType = "kick", velocity = 0.9) {
    this.lastNoteLabel = drumType.toUpperCase();
    const ctx = this.ensureContext();
    if (!ctx) return this.lastNoteLabel;

    const now = ctx.currentTime;
    const peak = Math.max(0.12, Math.min(0.55, velocity * 0.48));

    if (drumType === "kick" || drumType === "tom") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = this.kit === "arcade-chiptune" ? "triangle" : "sine";
      const startFreq = drumType === "kick" ? 155 : 220;
      const endFreq = drumType === "kick" ? 42 : 95;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.12);
      gain.gain.setValueAtTime(peak, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.2);
    } else {
      // Snare / rimshot / 8-bit noise burst
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = drumType === "hat" ? "highpass" : "bandpass";
      filter.frequency.setValueAtTime(drumType === "hat" ? 6000 : 1850, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(peak * 0.7, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (drumType === "hat" ? 0.06 : 0.13));
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start(now);
      src.stop(now + 0.16);
    }

    return this.lastNoteLabel;
  }

  playGateChime(noteIndex, isVictory = false) {
    this.playNote(noteIndex, 1.0);
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (isVictory) {
      setTimeout(() => this.playNote((noteIndex + 2) % 12, 0.9), 70);
      setTimeout(() => this.playNote((noteIndex + 4) % 12, 0.95), 140);
      setTimeout(() => this.playNote((noteIndex + 7) % 12, 1.0), 210);
    } else {
      setTimeout(() => this.playNote((noteIndex + 4) % 12, 0.8), 55);
    }
  }
}

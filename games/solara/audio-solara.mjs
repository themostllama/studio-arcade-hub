import { createAudioEngine } from "./vendor/audio.mjs";

export function createSolaraAudio() {
  const base = createAudioEngine({ muted: false });
  let bgmTimer = null;
  let bgmEnabled = false;
  let stepIdx = 0;

  // Warm 16-bit pentatonic harp motif (D major / Lydian adventure feel)
  const MOTIF = [293.66, 369.99, 440.0, 587.33, 554.37, 440.0, 369.99, 329.63];

  function tone(freq, dur = 0.11, type = "triangle", gainVal = 0.09, delay = 0) {
    if (base.isMuted()) return;
    const ctx = base.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainVal, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function sweep(f1, f2, dur = 0.12, type = "sawtooth", gainVal = 0.08) {
    if (base.isMuted()) return;
    const ctx = base.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f1, now);
    osc.frequency.exponentialRampToValueAtTime(f2, now + dur);
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function playEvent(ev) {
    if (base.isMuted()) return;
    switch (ev.type) {
      case "sword":
        sweep(720, 190, 0.11, "sawtooth", 0.07);
        break;
      case "spin":
        sweep(420, 980, 0.18, "triangle", 0.11);
        tone(880, 0.14, "sine", 0.08, 0.08);
        break;
      case "parry":
        tone(1240, 0.09, "square", 0.09, 0);
        tone(1660, 0.14, "triangle", 0.08, 0.04);
        break;
      case "boomerang":
        sweep(520, 310, 0.12, "triangle", 0.07);
        break;
      case "lantern":
        sweep(240, 520, 0.16, "sawtooth", 0.06);
        break;
      case "bush":
        sweep(360, 140, 0.07, "triangle", 0.06);
        break;
      case "heart":
        tone(587.33, 0.08, "sine", 0.09, 0);
        tone(880.0, 0.13, "sine", 0.09, 0.07);
        break;
      case "gem":
        tone(783.99, 0.07, "triangle", 0.08, 0);
        tone(1046.5, 0.1, "triangle", 0.08, 0.05);
        break;
      case "key":
        tone(659.25, 0.08, "square", 0.07, 0);
        tone(987.77, 0.14, "triangle", 0.09, 0.07);
        break;
      case "hit":
        sweep(260, 95, 0.09, "square", 0.08);
        break;
      case "hurt":
        sweep(210, 75, 0.18, "sawtooth", 0.11);
        break;
      case "secret":
        // Timeless 8-note secret discovery chime!
        [392, 369.99, 311.13, 220, 207.65, 329.63, 415.3, 523.25].forEach((n, i) => {
          tone(n, 0.11, "triangle", 0.09, i * 0.085);
        });
        break;
      case "boss_roar":
        sweep(170, 55, 0.36, "sawtooth", 0.13);
        break;
      case "victory":
        [587.33, 739.99, 880, 1174.66].forEach((n, i) => {
          tone(n, 0.22, "triangle", 0.11, i * 0.11);
        });
        break;
      default:
        break;
    }
  }

  function startBgm() {
    if (bgmEnabled) return;
    bgmEnabled = true;
    bgmTimer = setInterval(() => {
      if (base.isMuted()) return;
      const n = MOTIF[stepIdx % MOTIF.length];
      stepIdx++;
      tone(n, 0.28, "triangle", 0.032, 0);
    }, 340);
  }

  function stopBgm() {
    bgmEnabled = false;
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
  }

  return {
    playEvent,
    startBgm,
    stopBgm,
    toggleMute: () => base.toggleMute(),
    isMuted: () => base.isMuted(),
    setMuted: (m) => base.setMuted(m),
  };
}

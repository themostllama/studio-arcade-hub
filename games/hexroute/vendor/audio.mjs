/**
 * ForgeKit Audio (forge-audio)
 * Zero-asset procedural Web Audio synthesizer with pluggable hardware palettes,
 * master gain, localStorage mute persistence, and safe lazy unlock on first gesture.
 */

const PALETTES = {
  "hardware-click": {
    type: "triangle",
    baseFreq: 920,
    endFreq: 210,
    duration: 0.045,
    gain: 0.16
  },
  "pentatonic-marimba": {
    type: "sine",
    notes: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25],
    duration: 0.22,
    gain: 0.22
  },
  "synth-chime": {
    type: "triangle",
    notes: [440.0, 554.37, 659.25, 880.0],
    duration: 0.32,
    gain: 0.18
  },
  "drop-d-pluck": {
    type: "sawtooth",
    notes: [146.83, 174.61, 220.0, 293.66],
    duration: 0.24,
    gain: 0.14
  },
  "alarm-buzz": {
    type: "square",
    baseFreq: 165,
    endFreq: 110,
    duration: 0.18,
    gain: 0.12
  }
};

export const AUDIO_PALETTES = Object.keys(PALETTES);

export function createAudioEngine({ storageKey = "forgekit_muted", masterGain = 0.6 } = {}) {
  let ctx = null;
  let masterNode = null;
  let unlocked = false;
  let muted = false;

  try {
    if (typeof globalThis.localStorage !== "undefined") {
      muted = globalThis.localStorage.getItem(storageKey) === "1";
    }
  } catch {
    muted = false;
  }

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    masterNode = ctx.createGain();
    masterNode.gain.value = muted ? 0 : masterGain;
    masterNode.connect(ctx.destination);
    return ctx;
  }

  function unlock() {
    const c = ensureContext();
    if (!c) return false;
    if (c.state === "suspended") {
      c.resume().catch(() => {});
    }
    unlocked = true;
    return true;
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (masterNode && ctx) {
      masterNode.gain.setTargetAtTime(muted ? 0 : masterGain, ctx.currentTime, 0.01);
    }
    try {
      if (typeof globalThis.localStorage !== "undefined") {
        globalThis.localStorage.setItem(storageKey, muted ? "1" : "0");
      }
    } catch {
      // ignore storage errors in restricted contexts
    }
    return muted;
  }

  function toggleMute() {
    return setMuted(!muted);
  }

  function play(paletteName = "hardware-click", { step = 0, pitchShift = 1 } = {}) {
    if (muted) return false;
    const preset = PALETTES[paletteName] || PALETTES["hardware-click"];
    const c = ensureContext();
    if (!c || !masterNode) return false;
    if (c.state === "suspended") {
      c.resume().catch(() => {});
    }

    const now = c.currentTime;
    const osc = c.createOscillator();
    const env = c.createGain();
    osc.type = preset.type;

    if (Array.isArray(preset.notes)) {
      const freq = preset.notes[Math.abs(step) % preset.notes.length] * pitchShift;
      osc.frequency.setValueAtTime(freq, now);
    } else {
      osc.frequency.setValueAtTime((preset.baseFreq || 440) * pitchShift, now);
      if (preset.endFreq) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(40, preset.endFreq * pitchShift),
          now + preset.duration
        );
      }
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(preset.gain, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + preset.duration);

    osc.connect(env);
    env.connect(masterNode);
    osc.start(now);
    osc.stop(now + preset.duration + 0.02);
    return true;
  }

  function attachAutoUnlock() {
    if (typeof globalThis.addEventListener !== "function") return;
    const handler = () => {
      unlock();
      globalThis.removeEventListener("pointerdown", handler);
      globalThis.removeEventListener("keydown", handler);
    };
    globalThis.addEventListener("pointerdown", handler, { once: true });
    globalThis.addEventListener("keydown", handler, { once: true });
  }

  return {
    unlock,
    attachAutoUnlock,
    play,
    setMuted,
    toggleMute,
    isMuted: () => muted,
    isUnlocked: () => unlocked,
    palettes: AUDIO_PALETTES
  };
}

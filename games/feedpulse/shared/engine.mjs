// FeedPulse — Pure Deterministic Game Engine
// Handles all 5 real short-form gestures + LIVE Heart-Goal sprint, seamless Copycat Wave succession,
// Eye-Lock Watch-Through tracking, 2x Speed fast-forward, Algorithm Views scoring, and Daily FYP Sprint.

import {
  GESTURE_TYPES,
  CLIP_ARCHETYPES,
  LIVE_ARCHETYPES,
  getWaveMeta
} from "./clips.mjs";

export { GESTURE_TYPES, CLIP_ARCHETYPES, LIVE_ARCHETYPES, getWaveMeta };

export const SAVE_KEY = "feedpulse_save_v1";
export const MAX_STRIKES = 3;
export const DAILY_SPRINT_CLIPS = 12;
export const TRANSITION_MS = 460;

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getUtcDateKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDailySeedTag(date = new Date()) {
  return `DAILY-FEEDPULSE-${getUtcDateKey(date)}`;
}

export function formatViews(views) {
  const v = Math.max(0, Math.floor(views));
  if (v >= 100_000_000) return "100M VIRAL";
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 1 : 2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(v >= 100_000 ? 0 : 1)}K`;
  return String(v);
}

export function getStreakMultiplier(streak) {
  if (streak >= 11) return 16;
  if (streak >= 7) return 8;
  if (streak >= 4) return 4;
  if (streak >= 2) return 2;
  return 1;
}

export function getWaveForClipIndex(clipIndex, mode = "endless") {
  if (mode === "daily") {
    if (clipIndex < 4) return 1;
    if (clipIndex < 8) return 2;
    return 3;
  }
  if (clipIndex < 6) return 1;
  if (clipIndex < 14) return 2;
  return 3 + Math.floor((clipIndex - 14) / 8);
}

/**
 * Computes the moving Eye-Lock Focus Ring position (normalized 0..1) for any clip at progress p (0..1).
 */
export function getFocusTarget(clip, progress) {
  const p = Math.max(0, Math.min(1, progress));
  const wave = clip.wave || 1;
  const speed = wave === 1 ? 1.0 : wave === 2 ? 1.35 : 1.65;
  const radius = wave === 1 ? 0.165 : wave === 2 ? 0.145 : 0.13;

  if (clip.visual === "two_options") {
    // Winner side occasionally flips in Wave 2+
    const side = wave >= 2 && p > 0.52 ? 0.72 : 0.28;
    const x = side + Math.sin(p * Math.PI * 2 * speed) * 0.04;
    const y = 0.48 + Math.cos(p * Math.PI * 2 * speed) * 0.07;
    return { x, y, radius };
  }

  if (clip.visual === "domino_spiral") {
    const angle = p * Math.PI * 3.2 * speed;
    const r = 0.21 * (1 - p * 0.55);
    return {
      x: 0.5 + Math.cos(angle) * r,
      y: 0.47 + Math.sin(angle) * r * 0.78,
      radius
    };
  }

  // Hydraulic press / default smooth figure-8 center track
  return {
    x: 0.5 + Math.sin(p * Math.PI * 2 * speed) * (wave === 1 ? 0.11 : 0.17),
    y: 0.50 + Math.sin(p * Math.PI * 4 * speed) * 0.06,
    radius
  };
}

/**
 * Builds a concrete playable clip instance for a given feed index, wave, and PRNG.
 * Seamlessly tracks seen OG archetypes so Wave 2 & 3+ copycats remix trends the player actually saw earlier!
 */
export function buildClipInstance({ clipIndex, mode, rng, seenArchetypeIds, lastArchetypeId }) {
  const wave = getWaveForClipIndex(clipIndex, mode);
  const waveMeta = getWaveMeta(wave);

  // Mix occasional LIVE stream cards into the same endless feed (clip 5, 10, 16, 22, ...)
  const isLiveSlot =
    clipIndex >= 4 &&
    (clipIndex === 5 || clipIndex === 10 || (clipIndex > 12 && clipIndex % 6 === 4));

  if (isLiveSlot) {
    const liveIdx = Math.floor(rng() * LIVE_ARCHETYPES.length);
    const base = LIVE_ARCHETYPES[liveIdx];
    const durationMs = Math.round(base.durationMs / Math.min(1.3, waveMeta.speedMult));
    const tapsRequired = base.tapsRequired
      ? base.tapsRequired + (wave >= 3 ? 2 : wave === 2 ? 1 : 0)
      : 0;
    const skipWindowMs = base.skipWindowMs
      ? Math.max(920, Math.round(base.skipWindowMs * waveMeta.windowScale))
      : 0;

    return {
      uid: `clip-${clipIndex}-${base.id}`,
      clipIndex,
      archetypeId: base.id,
      visual: base.visual,
      isLive: true,
      viewers: base.viewers,
      wave,
      waveCode: waveMeta.code,
      waveBadge: waveMeta.badge,
      waveAccent: "#ff3b5c",
      trendTag: base.trendTag,
      palette: base.palette,
      gesture: base.gesture,
      handle: base.handle,
      copycatOf: null,
      copycatLabel: null,
      sound: base.sound,
      caption: base.caption,
      actionCue: base.actionCue,
      durationMs,
      tapsRequired,
      skipWindowMs,
      liveChat: base.liveChat || [],
      comments: base.liveChat || [],
      distractions: [],
      elapsedMs: 0,
      playProgressMs: 0,
      watchMs: 0,
      liveTaps: 0,
      fastForwardActive: false,
      resolved: false,
      outcome: null,
      feedback: ""
    };
  }

  // Wave 1 first 5 clips guarantee all 5 core real TikTok gestures appear in clean order
  let archetype = null;
  if (clipIndex < 5) {
    const desiredGestures = [
      GESTURE_TYPES.LIKE,
      GESTURE_TYPES.BOOKMARK,
      GESTURE_TYPES.EYELOCK,
      GESTURE_TYPES.SKIP,
      GESTURE_TYPES.FASTFORWARD
    ];
    const targetGesture = desiredGestures[clipIndex];
    const candidates = CLIP_ARCHETYPES.filter(
      (a) => a.og.gesture === targetGesture && a.id !== lastArchetypeId
    );
    archetype = candidates[Math.floor(rng() * candidates.length)] || CLIP_ARCHETYPES[clipIndex];
  } else {
    // Prefer remixing an OG trend the player already saw when in Wave 2+
    let pool = CLIP_ARCHETYPES.filter((a) => a.id !== lastArchetypeId);
    if (wave >= 2 && seenArchetypeIds.length > 0 && rng() < 0.72) {
      const seenPool = pool.filter((a) => seenArchetypeIds.includes(a.id));
      if (seenPool.length > 0) pool = seenPool;
    }
    archetype = pool[Math.floor(rng() * pool.length)];
  }

  const tierKey = wave === 1 ? "og" : wave === 2 ? "copycat" : "parody";
  const variant = archetype[tierKey] || archetype.og;

  const durationMs = Math.max(
    2400,
    Math.round((variant.durationMs || 4000) / Math.min(1.25, waveMeta.speedMult * 0.92 + 0.08))
  );

  let peakStart = variant.peakStart ?? 0.52;
  let peakEnd = variant.peakEnd ?? 0.78;
  if (variant.gesture === GESTURE_TYPES.LIKE) {
    const center = (peakStart + peakEnd) / 2;
    const halfWidth = Math.max(0.085, ((peakEnd - peakStart) / 2) * waveMeta.windowScale);
    peakStart = Math.max(0.28, center - halfWidth);
    peakEnd = Math.min(0.90, center + halfWidth);
  }

  const skipWindowMs =
    variant.gesture === GESTURE_TYPES.SKIP
      ? Math.max(920, Math.round((variant.skipWindowMs || 1350) * waveMeta.windowScale))
      : 0;

  const watchTargetMs =
    variant.gesture === GESTURE_TYPES.EYELOCK
      ? Math.min(durationMs - 900, Math.round((variant.watchTargetMs || 2400) * (wave >= 3 ? 0.95 : 1)))
      : 0;

  const progressNeededMs =
    variant.gesture === GESTURE_TYPES.FASTFORWARD
      ? Math.round(durationMs * 1.24) // Always requires holding 2x speed to finish before durationMs!
      : 0;

  return {
    uid: `clip-${clipIndex}-${archetype.id}-${tierKey}`,
    clipIndex,
    archetypeId: archetype.id,
    visual: archetype.visual,
    isLive: false,
    viewers: null,
    wave,
    waveCode: waveMeta.code,
    waveBadge: waveMeta.badge,
    waveAccent: waveMeta.accent,
    trendTag: archetype.trendTag,
    palette: archetype.palette,
    gesture: variant.gesture,
    handle: variant.handle,
    copycatOf: variant.copycatOf || null,
    copycatLabel: variant.copycatLabel || null,
    sound: variant.sound,
    caption: variant.caption,
    actionCue: variant.actionCue,
    durationMs,
    peakStart,
    peakEnd,
    skipWindowMs,
    watchTargetMs,
    progressNeededMs,
    distractions: variant.distractions || [],
    comments: variant.comments || [],
    elapsedMs: 0,
    playProgressMs: 0,
    watchMs: 0,
    liveTaps: 0,
    fastForwardActive: false,
    resolved: false,
    outcome: null,
    feedback: ""
  };
}

export function createGameState({ mode = "endless", seed = null, date = new Date() } = {}) {
  const dailyTag = getDailySeedTag(date);
  const effectiveSeed =
    seed !== null && seed !== undefined
      ? typeof seed === "number"
        ? seed
        : hashString(String(seed))
      : mode === "daily"
      ? hashString(dailyTag)
      : hashString(`endless-${Date.now()}-${Math.random()}`);

  const rng = mulberry32(effectiveSeed);
  const seenArchetypeIds = [];
  const firstClip = buildClipInstance({
    clipIndex: 0,
    mode,
    rng,
    seenArchetypeIds,
    lastArchetypeId: null
  });
  seenArchetypeIds.push(firstClip.archetypeId);

  const nextClip = buildClipInstance({
    clipIndex: 1,
    mode,
    rng,
    seenArchetypeIds,
    lastArchetypeId: firstClip.archetypeId
  });

  return {
    mode,
    seed: effectiveSeed,
    dailyTag,
    phase: "playing", // "title" | "playing" | "gameover" | "victory"
    views: 100,
    streak: 0,
    lastStreakBeforeStrike: 0,
    bestStreak: 0,
    strikesLeft: MAX_STRIKES,
    boostUsed: false,
    clipsCleared: 0,
    clipsSeen: 1,
    wave: 1,
    waveBannerTimerMs: 0,
    lastWaveAnnounced: 1,
    currentClip: firstClip,
    nextClip,
    transitionMs: 0,
    gaze: { x: 0.5, y: 0.5, locked: false, distracted: false },
    lastEvent: null,
    history: [],
    _rng: rng,
    _seenArchetypeIds: seenArchetypeIds
  };
}

function awardSuccess(state, label, bonusFactor = 1.0) {
  const clip = state.currentClip;
  if (!clip || clip.resolved) return null;
  clip.resolved = true;
  clip.outcome = "hit";
  clip.feedback = label;

  state.streak += 1;
  if (state.streak > state.bestStreak) state.bestStreak = state.streak;
  state.clipsCleared += 1;

  const mult = getStreakMultiplier(state.streak);
  const baseGain = Math.round(
    (250 + state.views * 0.34) * (1 + (clip.wave - 1) * 0.25) * bonusFactor
  );
  const viewGain = Math.max(150, Math.round(baseGain * (1 + (mult - 1) * 0.22)));
  state.views = Math.min(100_000_000, state.views + viewGain);

  const ev = {
    type: "hit",
    gesture: clip.gesture,
    label,
    viewGain,
    streak: state.streak,
    multiplier: mult,
    clipId: clip.uid
  };
  state.lastEvent = ev;
  state.history.push({ uid: clip.uid, gesture: clip.gesture, wave: clip.wave, outcome: "hit" });
  state.transitionMs = TRANSITION_MS;
  return ev;
}

function awardStrike(state, reason) {
  const clip = state.currentClip;
  if (!clip || clip.resolved) return null;
  clip.resolved = true;
  clip.outcome = "miss";
  clip.feedback = reason;

  state.lastStreakBeforeStrike = state.streak;
  state.streak = 0;
  state.strikesLeft = Math.max(0, state.strikesLeft - 1);

  const ev = {
    type: "miss",
    gesture: clip.gesture,
    label: reason,
    strikesLeft: state.strikesLeft,
    clipId: clip.uid
  };
  state.lastEvent = ev;
  state.history.push({ uid: clip.uid, gesture: clip.gesture, wave: clip.wave, outcome: "miss" });

  if (state.strikesLeft <= 0) {
    state.phase = "gameover";
    state.transitionMs = 0;
  } else {
    state.transitionMs = TRANSITION_MS;
  }
  return ev;
}

function advanceToNextClip(state) {
  if (state.mode === "daily" && state.clipsSeen >= DAILY_SPRINT_CLIPS) {
    state.phase = "victory";
    return;
  }

  state.currentClip = state.nextClip;
  state.clipsSeen += 1;

  if (!state.currentClip.isLive && !state._seenArchetypeIds.includes(state.currentClip.archetypeId)) {
    state._seenArchetypeIds.push(state.currentClip.archetypeId);
  }

  if (state.currentClip.wave > state.lastWaveAnnounced) {
    state.lastWaveAnnounced = state.currentClip.wave;
    state.wave = state.currentClip.wave;
    state.waveBannerTimerMs = 2200;
  } else {
    state.wave = state.currentClip.wave;
  }

  state.nextClip = buildClipInstance({
    clipIndex: state.currentClip.clipIndex + 1,
    mode: state.mode,
    rng: state._rng,
    seenArchetypeIds: state._seenArchetypeIds,
    lastArchetypeId: state.currentClip.archetypeId
  });
}

export function setGaze(state, x, y) {
  state.gaze.x = Math.max(0, Math.min(1, x));
  state.gaze.y = Math.max(0, Math.min(1, y));
}

export function setFastForward(state, active) {
  if (state.phase !== "playing" || !state.currentClip || state.currentClip.resolved) return;
  state.currentClip.fastForwardActive = Boolean(active);
}

/**
 * Single tap on viewport (used for LIVE Heart-Goal rapid taps).
 */
export function tapViewport(state) {
  if (state.phase !== "playing" || !state.currentClip || state.currentClip.resolved) return null;
  const clip = state.currentClip;
  if (clip.gesture === GESTURE_TYPES.LIVE_TAP) {
    clip.liveTaps += 1;
    if (clip.liveTaps >= clip.tapsRequired) {
      return awardSuccess(state, "LIVE HEART GOAL! ❤️‍🔥", 1.55);
    }
    return {
      type: "live_tap",
      taps: clip.liveTaps,
      required: clip.tapsRequired
    };
  }
  return null;
}

/**
 * Double-tap on viewport (Like gesture).
 */
export function doubleTap(state) {
  if (state.phase !== "playing" || !state.currentClip || state.currentClip.resolved) return null;
  const clip = state.currentClip;

  if (clip.gesture === GESTURE_TYPES.LIVE_TAP) {
    clip.liveTaps += 2;
    if (clip.liveTaps >= clip.tapsRequired) {
      return awardSuccess(state, "LIVE HEART GOAL! ❤️‍🔥", 1.55);
    }
    return { type: "live_tap", taps: clip.liveTaps, required: clip.tapsRequired };
  }

  if (clip.gesture === GESTURE_TYPES.LIKE) {
    const p = clip.elapsedMs / clip.durationMs;
    const grace = 0.045;
    if (p >= clip.peakStart - grace && p <= clip.peakEnd + grace) {
      const center = (clip.peakStart + clip.peakEnd) / 2;
      const precision = Math.abs(p - center);
      const isPerfect = precision < 0.07;
      return awardSuccess(
        state,
        isPerfect ? "PERFECT BEAT DROP! ❤️" : "VIRAL LIKE! ❤️",
        isPerfect ? 1.35 : 1.0
      );
    }
    return awardStrike(state, p < clip.peakStart ? "TOO EARLY!" : "TOO LATE!");
  }

  if (clip.gesture === GESTURE_TYPES.SKIP) {
    return awardStrike(state, "LIKED CLICKBAIT!");
  }

  return null;
}

/**
 * Tap Bookmark / Favorite ribbon on right rail.
 */
export function tapBookmark(state) {
  if (state.phase !== "playing" || !state.currentClip || state.currentClip.resolved) return null;
  const clip = state.currentClip;

  if (clip.gesture === GESTURE_TYPES.BOOKMARK) {
    const remainingRatio = Math.max(0, 1 - clip.elapsedMs / clip.durationMs);
    return awardSuccess(
      state,
      remainingRatio > 0.45 ? "INSTANT SAVE! 🔖" : "BOOKMARKED! 🔖",
      remainingRatio > 0.45 ? 1.25 : 1.0
    );
  }

  if (clip.gesture === GESTURE_TYPES.SKIP) {
    return awardStrike(state, "SAVED CLICKBAIT!");
  }

  return awardStrike(state, "WRONG GESTURE!");
}

/**
 * Swipe up / Next clip (Skip gesture).
 */
export function swipeSkip(state) {
  if (state.phase !== "playing" || !state.currentClip || state.currentClip.resolved) return null;
  const clip = state.currentClip;

  if (clip.gesture === GESTURE_TYPES.SKIP) {
    if (clip.elapsedMs <= clip.skipWindowMs) {
      const fast = clip.elapsedMs <= clip.skipWindowMs * 0.6;
      return awardSuccess(
        state,
        fast ? "INSTANT SKIP! ⚡" : "DODGED BAIT! 👆",
        fast ? 1.3 : 1.0
      );
    }
    return awardStrike(state, "SKIP TOO SLOW!");
  }

  return awardStrike(state, "SKIPPED A BANGER!");
}

/**
 * Advance simulation by dtMs.
 */
export function tick(state, dtMs) {
  if (state.phase !== "playing") return null;
  const dt = Math.max(0, Math.min(120, dtMs));

  if (state.waveBannerTimerMs > 0) {
    state.waveBannerTimerMs = Math.max(0, state.waveBannerTimerMs - dt);
  }

  if (state.transitionMs > 0) {
    state.transitionMs = Math.max(0, state.transitionMs - dt);
    if (state.transitionMs === 0) {
      advanceToNextClip(state);
    }
    return null;
  }

  const clip = state.currentClip;
  if (!clip || clip.resolved) return null;

  clip.elapsedMs += dt;
  const p = Math.min(1, clip.elapsedMs / clip.durationMs);

  // 2x Speed Fast-Forward logic
  if (clip.gesture === GESTURE_TYPES.FASTFORWARD) {
    const rate = clip.fastForwardActive ? 2.45 : 1.0;
    clip.playProgressMs += dt * rate;
    if (clip.playProgressMs >= clip.progressNeededMs) {
      return awardSuccess(state, "2× PUNCHLINE HIT! ⏩", 1.25);
    }
  } else {
    clip.playProgressMs = clip.elapsedMs;
  }

  // Eye-Lock Watch-Through logic
  if (clip.gesture === GESTURE_TYPES.EYELOCK) {
    const target = getFocusTarget(clip, p);
    const dx = state.gaze.x - target.x;
    const dy = state.gaze.y - target.y;
    const dist = Math.hypot(dx, dy);
    const locked = dist <= target.radius;
    state.gaze.locked = locked;

    // Check if gaze drifted onto an active distraction popup
    let distracted = false;
    for (const d of clip.distractions) {
      if (p >= d.at && p <= d.at + 0.34) {
        if (Math.hypot(state.gaze.x - d.x, state.gaze.y - d.y) < 0.13) {
          distracted = true;
          break;
        }
      }
    }
    state.gaze.distracted = distracted;

    if (locked) {
      clip.watchMs += dt * 1.15;
    } else if (distracted) {
      clip.watchMs = Math.max(0, clip.watchMs - dt * 0.45);
    }

    if (clip.watchMs >= clip.watchTargetMs) {
      return awardSuccess(state, "100% WATCH-THROUGH! 👁️", 1.35);
    }
  } else {
    state.gaze.locked = false;
    state.gaze.distracted = false;
  }

  // Skip window timeout check
  if (clip.gesture === GESTURE_TYPES.SKIP && clip.elapsedMs > clip.skipWindowMs) {
    return awardStrike(state, "RETENTION TANKED!");
  }

  // Clip expiration check
  if (clip.elapsedMs >= clip.durationMs) {
    if (clip.gesture === GESTURE_TYPES.LIKE) return awardStrike(state, "MISSED BEAT DROP!");
    if (clip.gesture === GESTURE_TYPES.BOOKMARK) return awardStrike(state, "MISSED THE SAVE!");
    if (clip.gesture === GESTURE_TYPES.EYELOCK) return awardStrike(state, "BROKE EYE-LOCK!");
    if (clip.gesture === GESTURE_TYPES.FASTFORWARD) return awardStrike(state, "TOO SLOW! HOLD 2×");
    if (clip.gesture === GESTURE_TYPES.LIVE_TAP) return awardStrike(state, "MISSED HEART GOAL!");
    return awardStrike(state, "CLIP EXPIRED!");
  }

  return null;
}

export function buildShareCardText(state) {
  const modeLabel = state.mode === "daily" ? `FYP Sprint (${state.dailyTag})` : "Endless FYP";
  const emojis = state.history
    .slice(-12)
    .map((h) => (h.outcome === "hit" ? "🟩" : "🟥"))
    .join("");
  return [
    `⚡ FeedPulse — ${modeLabel}`,
    `Views: ${formatViews(state.views)} | Peak Streak: ${state.bestStreak} | Wave ${state.wave}`,
    emojis || "⚡"
  ].join("\n");
}

/**
 * Rewarded "Sponsored Boost" Revive (1x per run on 3-strike wipeout):
 * Restores 1 Strike, restores the Viral Streak that was active before the 3rd strike,
 * and seamlessly advances to the next clip in the same feed.
 */
export function reviveWithBoost(state) {
  if (state.phase !== "gameover" || state.boostUsed) return false;
  state.boostUsed = true;
  state.strikesLeft = 1;
  state.streak = Math.max(state.streak, state.lastStreakBeforeStrike || 0);
  state.phase = "playing";
  state.transitionMs = 0;
  advanceToNextClip(state);
  return true;
}

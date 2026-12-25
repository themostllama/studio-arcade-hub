/**
 * KazeGiri (Blade Slip) — Core Simulation Engine (Pure ES Module, Zero DOM)
 */
import {
  generateEncounter,
  getDailySeedTag,
  hashSeed,
  mulberry32
} from "./stages.mjs";

export const STANCES = Object.freeze(["center", "left", "right", "duck"]);
export const MAX_HONOR = 3;
export const PARRY_WINDOW_MS = 340;
export const PARRY_MIN_PROGRESS = 0.48;
export const PERFECT_DODGE_THRESHOLD = 0.52;

export function createInitialState() {
  return {
    phase: "TITLE", // TITLE | APPROACH | TELEGRAPH | BULLET_TIME | HIT_RECOVERY | GAME_OVER
    mode: "endless", // endless | daily
    seedTag: "",
    rng: mulberry32(1337),
    stageNumber: 0,
    waveLoop: 1,
    score: 0,
    combo: 0,
    maxCombo: 0,
    cutsCount: 0,
    perfectCuts: 0,
    honor: MAX_HONOR,
    revivedThisRun: false,

    stance: "center",
    stanceChangedAtProgress: 0,
    parryPulseMs: 0,

    encounter: null,
    beatIndex: 0,
    beatElapsedMs: 0,
    phaseTimerMs: 0,

    slowMoMs: 0,
    hitstopMs: 0,
    screenShake: 0,

    lastCut: null,
    lastEvent: null,
    cutHistory: []
  };
}

export function startRun(state, options = {}) {
  const mode = options.mode === "daily" ? "daily" : "endless";
  const seedTag =
    options.seedTag ||
    (mode === "daily"
      ? getDailySeedTag(options.date || new Date())
      : `ENDLESS-${Date.now()}-${Math.floor(Math.random() * 1e6)}`);

  state.mode = mode;
  state.seedTag = seedTag;
  state.rng = mulberry32(hashSeed(seedTag));
  state.stageNumber = 0;
  state.waveLoop = 1;
  state.score = 0;
  state.combo = 0;
  state.maxCombo = 0;
  state.cutsCount = 0;
  state.perfectCuts = 0;
  state.honor = MAX_HONOR;
  state.revivedThisRun = false;
  state.stance = "center";
  state.stanceChangedAtProgress = 0;
  state.parryPulseMs = 0;
  state.slowMoMs = 0;
  state.hitstopMs = 0;
  state.screenShake = 0;
  state.lastCut = null;
  state.lastEvent = { type: "RUN_START", mode, seedTag };
  state.cutHistory = [];

  advanceToNextEncounter(state);
  return state;
}

export function advanceToNextEncounter(state) {
  state.stageNumber += 1;
  state.encounter = generateEncounter(state.stageNumber, state.rng);
  state.waveLoop = state.encounter.waveLoop;
  state.beatIndex = 0;
  state.beatElapsedMs = 0;
  state.phase = "APPROACH";
  state.phaseTimerMs = 520;
  state.stanceChangedAtProgress = 0;
  state.lastEvent = {
    type: "STAGE_ENTER",
    stageNumber: state.stageNumber,
    name: state.encounter.name,
    cutName: state.encounter.cutName
  };
  return state.encounter;
}

export function setStance(state, nextStance) {
  if (!STANCES.includes(nextStance)) return false;
  if (state.stance !== nextStance) {
    state.stance = nextStance;
    const beat = getCurrentBeat(state);
    if (beat && state.phase === "TELEGRAPH") {
      state.stanceChangedAtProgress = Math.min(1, state.beatElapsedMs / beat.durationMs);
    }
  }
  return true;
}

export function triggerParry(state) {
  if (state.phase !== "TELEGRAPH" && state.phase !== "APPROACH") {
    return { accepted: false, reason: "wrong-phase" };
  }
  state.parryPulseMs = PARRY_WINDOW_MS;
  const beat = getCurrentBeat(state);
  if (!beat) return { accepted: true, reason: "buffered" };

  // Feint trap: parrying aggressively on a silver feint breaks focus
  if (beat.isFeint) {
    state.lastEvent = { type: "FEINT_BAITED", label: "BAITED BY FEINT!" };
    return { accepted: true, baited: true };
  }

  // Immediate Bullet-Split parry resolution if bullet is already inside the golden ring!
  if (beat.requiresParry && state.stance === "center") {
    const progress = state.beatElapsedMs / beat.durationMs;
    if (progress >= PARRY_MIN_PROGRESS) {
      resolveBeatSuccess(state, beat, progress >= 0.68 ? "PERFECT" : "CLEAN");
      return { accepted: true, parried: true };
    }
  }

  return { accepted: true, reason: "armed" };
}

export function getCurrentBeat(state) {
  if (!state.encounter || !state.encounter.beats) return null;
  return state.encounter.beats[state.beatIndex] || null;
}

export function reviveRun(state) {
  if (state.phase !== "GAME_OVER" || state.revivedThisRun) {
    return false;
  }
  state.revivedThisRun = true;
  state.honor = MAX_HONOR;
  state.beatIndex = 0;
  state.beatElapsedMs = 0;
  state.parryPulseMs = 0;
  state.phase = "APPROACH";
  state.phaseTimerMs = 560;
  state.lastEvent = { type: "HONOR_REVIVE", honor: state.honor };
  return true;
}

function resolveBeatSuccess(state, beat, grade) {
  const isFinalBeat = state.beatIndex >= state.encounter.beats.length - 1;
  state.parryPulseMs = 0;

  if (!isFinalBeat) {
    // Intermediate dodge in a multi-beat pattern (e.g., Twin Flintlock, Tri-Shot, Feint)
    state.beatIndex += 1;
    state.beatElapsedMs = 0;
    state.stanceChangedAtProgress = 0;
    state.slowMoMs = beat.isFeint ? 90 : 180;
    state.lastEvent = {
      type: beat.isFeint ? "FEINT_CLEARED" : "BEAT_SLIPPED",
      beatIndex: state.beatIndex,
      lane: beat.lane,
      grade
    };
    return;
  }

  // Final beat dodged/parried -> Trigger Samurai Bullet-Time Slow-Mo & Unique Counter-Cut!
  state.combo += 1;
  if (state.combo > state.maxCombo) state.maxCombo = state.combo;
  state.cutsCount += 1;
  if (grade === "PERFECT") state.perfectCuts += 1;

  const basePoints = 150 + state.stageNumber * 25;
  const mult = Math.min(8, 1 + Math.floor(state.combo / 2));
  const gradeBonus = grade === "PERFECT" ? 1.5 : 1.0;
  const points = Math.round(basePoints * mult * gradeBonus);
  state.score += points;

  const cutInfo = {
    stageNumber: state.stageNumber,
    enemyName: state.encounter.name,
    cutName: state.encounter.cutName,
    cutKanji: state.encounter.cutKanji,
    slashStyle: state.encounter.slashStyle,
    grade,
    points,
    combo: state.combo
  };

  state.lastCut = cutInfo;
  state.cutHistory.push(cutInfo);
  if (state.cutHistory.length > 24) state.cutHistory.shift();

  state.phase = "BULLET_TIME";
  state.phaseTimerMs = 880;
  state.hitstopMs = 110;
  state.slowMoMs = 880;
  state.screenShake = grade === "PERFECT" ? 12 : 8;
  state.lastEvent = { type: "COUNTER_CUT", ...cutInfo };
}

function resolveBeatHit(state, beat, reason) {
  state.honor = Math.max(0, state.honor - 1);
  state.combo = 0;
  state.parryPulseMs = 0;
  state.screenShake = 16;
  state.hitstopMs = 130;

  if (state.honor <= 0) {
    state.phase = "GAME_OVER";
    state.phaseTimerMs = 0;
    state.lastEvent = {
      type: "GAME_OVER",
      reason,
      stageNumber: state.stageNumber,
      score: state.score,
      maxCombo: state.maxCombo
    };
    return;
  }

  state.phase = "HIT_RECOVERY";
  state.phaseTimerMs = 700;
  state.beatIndex = 0;
  state.beatElapsedMs = 0;
  state.lastEvent = {
    type: "PLAYER_HIT",
    reason,
    lane: beat.lane,
    honorLeft: state.honor
  };
}

export function stepEngine(state, dtMs) {
  const dt = Math.max(0, Math.min(100, Number(dtMs) || 0));

  if (state.screenShake > 0) {
    state.screenShake = Math.max(0, state.screenShake - dt * 0.035);
  }
  if (state.hitstopMs > 0) {
    state.hitstopMs = Math.max(0, state.hitstopMs - dt);
  }
  if (state.slowMoMs > 0) {
    state.slowMoMs = Math.max(0, state.slowMoMs - dt);
  }
  if (state.parryPulseMs > 0) {
    state.parryPulseMs = Math.max(0, state.parryPulseMs - dt);
  }

  if (state.phase === "TITLE" || state.phase === "GAME_OVER") {
    return state;
  }

  if (state.phase === "APPROACH") {
    state.phaseTimerMs -= dt;
    if (state.phaseTimerMs <= 0) {
      state.phase = "TELEGRAPH";
      state.beatElapsedMs = 0;
      const beat = getCurrentBeat(state);
      state.lastEvent = {
        type: "SHOT_TELEGRAPH",
        lane: beat ? beat.lane : "center",
        isFeint: Boolean(beat && beat.isFeint),
        requiresParry: Boolean(beat && beat.requiresParry)
      };
    }
    return state;
  }

  if (state.phase === "BULLET_TIME") {
    state.phaseTimerMs -= dt;
    if (state.phaseTimerMs <= 0) {
      advanceToNextEncounter(state);
    }
    return state;
  }

  if (state.phase === "HIT_RECOVERY") {
    state.phaseTimerMs -= dt;
    if (state.phaseTimerMs <= 0) {
      state.phase = "TELEGRAPH";
      state.beatElapsedMs = 0;
    }
    return state;
  }

  if (state.phase === "TELEGRAPH") {
    const beat = getCurrentBeat(state);
    if (!beat) {
      advanceToNextEncounter(state);
      return state;
    }

    state.beatElapsedMs += dt;
    const progress = state.beatElapsedMs / beat.durationMs;

    // Auto-resolve Bullet-Split Parry if player already armed parry pulse while holding center inside the golden ring
    if (
      beat.requiresParry &&
      state.stance === "center" &&
      state.parryPulseMs > 0 &&
      progress >= PARRY_MIN_PROGRESS
    ) {
      resolveBeatSuccess(state, beat, progress >= 0.68 ? "PERFECT" : "CLEAN");
      return state;
    }

    if (state.beatElapsedMs >= beat.durationMs) {
      if (beat.isFeint) {
        resolveBeatSuccess(state, beat, "CLEAN");
        return state;
      }

      if (beat.requiresParry) {
        resolveBeatHit(state, beat, "MISSED_PARRY");
        return state;
      }

      if (beat.safeStances.includes(state.stance)) {
        const grade =
          state.stanceChangedAtProgress >= PERFECT_DODGE_THRESHOLD ? "PERFECT" : "CLEAN";
        resolveBeatSuccess(state, beat, grade);
      } else {
        resolveBeatHit(state, beat, "HIT_BY_BULLET");
      }
    }
  }

  return state;
}

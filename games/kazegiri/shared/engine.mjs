/**
 * KazeGiri (Blade Slip) — Multi-opponent wave volleys + dodge-then-timed katana strike
 */
import {
  flightDurationMs,
  gapDurationMs,
  generateWave,
  getDailySeedTag,
  hashSeed,
  mulberry32,
  strikeWindowMs,
  subdivisionIntervalMs,
  subdivisionLabelForWave,
  judgeBeatOffset
} from "./stages.mjs";

export const STANCES = Object.freeze(["center", "left", "right", "duck"]);
export const MAX_HONOR = 3;
export const PARRY_WINDOW_MS = 340;
export const PARRY_MIN_PROGRESS = 0.48;
export const PARRY_PERFECT_PROGRESS = 0.68;
export const PERFECT_DODGE_THRESHOLD = 0.52;

export const STRIKE_GOOD_START = 0.40;
export const STRIKE_PERFECT_START = 0.58;
export const STRIKE_PERFECT_END = 0.80;
export const STRIKE_GOOD_END = 0.94;

export function createInitialState() {
  return {
    phase: "TITLE",
    mode: "endless",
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
    opponents: [],
    volleyIndex: 0,
    volleyOrder: [],
    shotIndex: 0,
    shot: null,
    beatElapsedMs: 0,
    phaseTimerMs: 0,
    strikeElapsedMs: 0,
    strikeDurationMs: 1000,
    strikeTargetId: null,
    feintPending: false,
    repeatShooter: false,
    beatMs: 0,
    bpm: 108,
    subdivisionLabel: "1/1 DOWNBEAT",
    musicClockMs: 0,
    laserEnabled: false,
    laserTargetId: null,
    laserChargeMs: 0,
    laserArmed: false,
    laserBeamMs: 0,
    laserFiredId: null,
    pickup: null,
    armedFinisher: null,
    debuff: null,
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
      : "ENDLESS-" + Date.now() + "-" + Math.floor(Math.random() * 1e6));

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
  state.volleyIndex = 0;
  state.repeatShooter = false;
  state.feintPending = false;
  state.pickup = null;
  state.armedFinisher = null;
  state.debuff = null;
  advanceToNextWave(state);
  return state;
}

export function livingOpponents(state) {
  return (state.opponents || []).filter((o) => o.alive);
}

export function advanceToNextWave(state) {
  state.stageNumber += 1;
  state.encounter = generateWave(state.stageNumber, state.rng);
  state.opponents = state.encounter.opponents;
  state.waveLoop = state.encounter.waveLoop;
  state.volleyIndex = 0;
  state.shotIndex = 0;
  state.shot = null;
  state.strikeTargetId = null;
  state.feintPending = false;
  state.repeatShooter = false;
  state.phase = "APPROACH";
  state.phaseTimerMs = 640;
  state.beatElapsedMs = 0;
  state.stanceChangedAtProgress = 0;
  state.lastEvent = {
    type: "STAGE_ENTER",
    stageNumber: state.stageNumber,
    name: state.encounter.name,
    opponentCount: state.opponents.length,
    cutName: state.encounter.cutName
  };
  return state.encounter;
}

export const advanceToNextEncounter = advanceToNextWave;

function shooterById(state, id) {
  return (state.opponents || []).find((o) => o.id === id) || null;
}

function currentShooter(state) {
  return shooterById(state, state.volleyOrder[state.shotIndex]);
}

function beginVolley(state) {
  const living = livingOpponents(state);
  if (living.length === 0) {
    clearWave(state);
    return;
  }
  state.volleyOrder = living.map((o) => o.id);
  state.shotIndex = 0;
  startGapThenShot(state);
}

function startGapThenShot(state) {
  let gap = gapDurationMs(state.stageNumber, state.volleyIndex, state.shotIndex);
  if (state.beatMs > 0) {
    gap = Math.round(subdivisionIntervalMs(state.stageNumber, state.bpm || (60000 / state.beatMs)) * 0.5);
  }
  state.phase = "GAP";
  state.phaseTimerMs = state.shotIndex === 0 && state.volleyIndex === 0 ? Math.min(gap, 280) : gap;
  maybeSpawnPickup(state);
  state.shot = null;
  state.beatElapsedMs = 0;
}

function launchShot(state) {
  while (state.shotIndex < state.volleyOrder.length) {
    const opp = currentShooter(state);
    if (opp && opp.alive) break;
    state.shotIndex += 1;
  }
  if (state.shotIndex >= state.volleyOrder.length) {
    if (livingOpponents(state).length === 0) clearWave(state);
    else {
      state.volleyIndex += 1;
      beginVolley(state);
    }
    return;
  }

  const opp = currentShooter(state);
  const feint = Boolean(opp.usesFeint && !state.feintPending);
  if (feint) state.feintPending = true;
  else state.feintPending = false;

  let durationMs = flightDurationMs(state.stageNumber, state.volleyIndex, state.shotIndex);
  if (state.beatMs > 0) {
    durationMs = Math.round(subdivisionIntervalMs(state.stageNumber, state.bpm || (60000 / state.beatMs)));
  }
  state.shot = {
    shooterId: opp.id,
    slot: opp.slot,
    archetypeId: opp.archetypeId,
    lane: feint ? "center" : opp.lane,
    safeStances: feint ? ["center", "left", "right", "duck"] : opp.safeStances.slice(),
    requiresParry: feint ? false : opp.requiresParry,
    isFeint: feint,
    durationMs,
    label: feint ? "SILVER FEINT GLINT" : opp.requiresParry ? "CANNON SLUG — PARRY!" : opp.name
  };
  state.phase = "VOLLEY";
  state.beatElapsedMs = 0;
  state.stanceChangedAtProgress = 0;
  state.parryPulseMs = 0;
  state.lastEvent = {
    type: "SHOT_TELEGRAPH",
    lane: state.shot.lane,
    isFeint: state.shot.isFeint,
    requiresParry: state.shot.requiresParry,
    shooterId: opp.id,
    shotIndex: state.shotIndex,
    volleyIndex: state.volleyIndex
  };
}

export function getCurrentBeat(state) {
  return state.shot || null;
}

export function getStrikeTarget(state) {
  return shooterById(state, state.strikeTargetId);
}


const SCROLL_FINISHERS = [
  { cutName: "TWIN SHURIKEN BURST", cutKanji: "手裏剣", slashStyle: "twin-shuriken" },
  { cutName: "SMOKE-BOMB VANISH STRIKE", cutKanji: "煙遁", slashStyle: "smoke-vanish" },
  { cutName: "KUNAI CHAIN-PULL", cutKanji: "鎖鎌", slashStyle: "kunai-chain" },
  { cutName: "CRIMSON CRESCENT SPIN", cutKanji: "紅月", slashStyle: "crimson-crescent" }
];

const KATANA_CUTS = [
  { cutName: "SHADOW-BLINK KATANA CLEAVE", cutKanji: "影斬", slashStyle: "shadow-blink" },
  { cutName: "IAI DRAW-CUT", cutKanji: "居合斬", slashStyle: "horizontal-iai" },
  { cutName: "BAMBOO UPPERCUT", cutKanji: "竹割昇", slashStyle: "rising-uppercut" }
];

function maybeSpawnPickup(state) {
  // Between volleys only, and not on the opening beat of wave 1.
  const betweenVolleys = state.volleyIndex >= 1 || state.stageNumber >= 2;
  if (!betweenVolleys) {
    state.pickup = null;
    return;
  }
  if (state.shotIndex !== 0) return;
  const lanes = ["left", "right", "duck"];
  const lane = lanes[Math.floor(state.rng() * lanes.length)];
  const cursed = state.rng() < 0.38;
  if (cursed) {
    const debuffKind = state.rng() < 0.5 ? "ink-fog" : "heavy-blade";
    state.pickup = {
      kind: "hex",
      lane,
      debuffKind,
      label: debuffKind === "ink-fog" ? "CURSED INK FOG" : "CURSED HEAVY BLADE",
      ageMs: 0
    };
  } else {
    const fin = SCROLL_FINISHERS[Math.floor(state.rng() * SCROLL_FINISHERS.length)];
    state.pickup = {
      kind: "scroll",
      lane,
      finisher: { ...fin },
      label: fin.cutName,
      ageMs: 0
    };
  }
}

function collectPickupIfTilted(state, stance) {
  const p = state.pickup;
  if (!p || p.lane !== stance) return false;
  state.pickup = null;
  if (p.kind === "scroll") {
    state.armedFinisher = p.finisher;
    state.lastEvent = { type: "SCROLL_ARMED", finisher: p.finisher.cutName, lane: stance };
    return true;
  }
  state.debuff = { kind: p.debuffKind, remainingMs: 5000, label: p.label };
  state.lastEvent = { type: "HEX_DEBUFF", debuff: p.debuffKind, label: p.label, remainingMs: 5000 };
  return true;
}

export function spawnPickupForTest(state, pickup) {
  state.pickup = pickup;
}

export function setStance(state, nextStance) {
  if (!STANCES.includes(nextStance)) return false;
  if (state.stance !== nextStance) {
    state.stance = nextStance;
    if (state.shot && state.phase === "VOLLEY") {
      state.stanceChangedAtProgress = Math.min(1, state.beatElapsedMs / state.shot.durationMs);
    }
    if (state.phase === "GAP" || state.phase === "APPROACH") {
      collectPickupIfTilted(state, nextStance);
    }
  }
  return true;
}

function gradeStrike(progress, state) {
  const heavy = state && state.debuff && state.debuff.kind === "heavy-blade" && state.debuff.remainingMs > 0;
  const p0 = heavy ? 0.64 : STRIKE_PERFECT_START;
  const p1 = heavy ? 0.74 : STRIKE_PERFECT_END;
  if (progress >= p0 && progress <= p1) return "PERFECT";
  if (progress >= STRIKE_GOOD_START && progress <= STRIKE_GOOD_END) return "GOOD";
  return "MISS";
}

const NINJA_FINISHERS = [
  { cutName: "SHADOW-BLINK KATANA CLEAVE", cutKanji: "影斬", slashStyle: "shadow-blink" },
  { cutName: "TWIN SHURIKEN BURST", cutKanji: "手裏剣", slashStyle: "twin-shuriken" },
  { cutName: "KUNAI CHAIN-PULL", cutKanji: "鎖鎌", slashStyle: "kunai-chain" },
  { cutName: "SMOKE-BOMB VANISH STRIKE", cutKanji: "煙遁", slashStyle: "smoke-vanish" },
  { cutName: "CRIMSON CRESCENT SPIN", cutKanji: "紅月", slashStyle: "crimson-crescent" }
];

function pickFinisher(state, opp, viaParry) {
  if (viaParry || opp.requiresParry || opp.slashStyle === "bullet-split") {
    return { cutName: "BULLET-SPLIT DEFLECT", cutKanji: "弾両断", slashStyle: "bullet-split" };
  }
  if (state.armedFinisher) {
    const armed = state.armedFinisher;
    state.armedFinisher = null;
    state._multiKill = true;
    return armed;
  }
  state._multiKill = false;
  const idx = (Math.max(0, state.cutsCount - 1) + Math.max(0, state.stageNumber - 1)) % KATANA_CUTS.length;
  return KATANA_CUTS[idx];
}

function awardCut(state, opp, grade, viaParry) {
  opp.alive = false;
  opp.defeatedBy = grade;
  state._multiKill = false;
  state.combo += 1;
  if (state.combo > state.maxCombo) state.maxCombo = state.combo;
  state.cutsCount += 1;
  if (grade === "PERFECT") state.perfectCuts += 1;

  const basePoints = 150 + state.stageNumber * 25;
  const mult = Math.min(8, 1 + Math.floor(state.combo / 2));
  const gradeBonus = grade === "PERFECT" ? 1.6 : 1.0;
  const points = Math.round(basePoints * mult * gradeBonus);
  state.score += points;

  const finisher = pickFinisher(state, opp, viaParry);
  if (state._multiKill) {
    let extra = 0;
    for (const other of state.opponents) {
      if (extra >= 2) break;
      if (other.alive && other.id !== opp.id) {
        other.alive = false;
        other.defeatedBy = grade;
        extra += 1;
      }
    }
    state._multiKill = false;
  }

  const cutInfo = {
    stageNumber: state.stageNumber,
    enemyName: opp.name,
    shooterId: opp.id,
    slot: opp.slot,
    cutName: finisher.cutName,
    cutKanji: finisher.cutKanji,
    slashStyle: finisher.slashStyle,
    grade,
    timingLabel: state.timingLabel || (grade === "PERFECT" ? "ON BEAT · PERFECT" : grade),
    points,
    combo: state.combo,
    viaParry: Boolean(viaParry)
  };
  state.lastCut = cutInfo;
  state.cutHistory.push(cutInfo);
  if (state.cutHistory.length > 24) state.cutHistory.shift();

  state.phase = "CUT_FLASH";
  state.phaseTimerMs = grade === "PERFECT" ? 760 : 620;
  state.hitstopMs = grade === "PERFECT" ? 140 : 90;
  state.slowMoMs = state.phaseTimerMs;
  state.screenShake = grade === "PERFECT" ? 14 : 8;
  state.strikeTargetId = opp.id;
  state.lastEvent = { type: "COUNTER_CUT", ...cutInfo };
}

function advanceAfterShot(state) {
  state.strikeTargetId = null;
  state.shot = null;
  if (livingOpponents(state).length === 0) {
    clearWave(state);
    return;
  }
  state.shotIndex += 1;
  let remainingInOrder = false;
  for (let i = state.shotIndex; i < state.volleyOrder.length; i++) {
    const o = shooterById(state, state.volleyOrder[i]);
    if (o && o.alive) remainingInOrder = true;
  }
  if (!remainingInOrder) {
    state.volleyIndex += 1;
    beginVolley(state);
    return;
  }
  startGapThenShot(state);
}

function missStrike(state, opp, reason) {
  state.combo = 0;
  state.lastEvent = {
    type: "STRIKE_MISSED",
    reason,
    shooterId: opp ? opp.id : null,
    survived: true
  };
  advanceAfterShot(state);
}

function clearWave(state) {
  state.phase = "WAVE_CLEAR";
  state.phaseTimerMs = 720;
  state.shot = null;
  state.lastEvent = { type: "WAVE_CLEAR", stageNumber: state.stageNumber, score: state.score };
}

function openStrikeWindow(state, opp) {
  state.phase = "STRIKE_WINDOW";
  state.strikeTargetId = opp.id;
  state.strikeElapsedMs = 0;
  state.strikeDurationMs = strikeWindowMs(state.stageNumber, state.volleyIndex);
  state.strikeConvergeMs = state.strikeDurationMs * 0.68;
  if (state.beatMs > 0) {
    const interval = subdivisionIntervalMs(state.stageNumber, state.bpm || (60000 / state.beatMs));
    // Approach ring converges on the next quantized beat; window continues so LATE is possible.
    state.strikeConvergeMs = Math.round(interval);
    state.strikeDurationMs = Math.round(interval + 220);
  }
  state.subdivisionLabel = subdivisionLabelForWave(state.stageNumber);
  state.slowMoMs = 280;
  state.lastEvent = {
    type: "STRIKE_WINDOW",
    shooterId: opp.id,
    slot: opp.slot,
    durationMs: state.strikeDurationMs
  };
}

function resolveHit(state, shot, reason) {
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
  state.phaseTimerMs = 640;
  state.lastEvent = {
    type: "PLAYER_HIT",
    reason,
    lane: shot ? shot.lane : "center",
    honorLeft: state.honor
  };
}

function resolveIncomingImpact(state) {
  const shot = state.shot;
  const opp = shot ? shooterById(state, shot.shooterId) : null;
  if (!shot || !opp) {
    advanceAfterShot(state);
    return;
  }
  if (shot.isFeint) {
    state.lastEvent = { type: "FEINT_CLEARED", shooterId: opp.id };
    state.repeatShooter = true;
    state.phase = "GAP";
    state.phaseTimerMs = Math.max(120, Math.round(gapDurationMs(state.stageNumber, state.volleyIndex, state.shotIndex) * 0.55));
    state.shot = null;
    return;
  }
  if (shot.requiresParry) {
    if (state.parryPulseMs > 0 && state.stance === "center") {
      awardCut(state, opp, "GOOD", true);
      return;
    }
    resolveHit(state, shot, "MISSED_PARRY");
    return;
  }
  if (shot.safeStances.includes(state.stance)) {
    state.lastEvent = { type: "DODGE_SUCCESS", shooterId: opp.id, lane: shot.lane };
    openStrikeWindow(state, opp);
    return;
  }
  resolveHit(state, shot, "HIT_BY_BULLET");
}

function tryCannonParry(state) {
  const shot = state.shot;
  if (!shot || !shot.requiresParry || state.phase !== "VOLLEY") return false;
  if (state.stance !== "center") return false;
  const progress = state.beatElapsedMs / shot.durationMs;
  if (progress < PARRY_MIN_PROGRESS) return false;
  const opp = shooterById(state, shot.shooterId);
  if (!opp || !opp.alive) return false;
  const grade = progress >= PARRY_PERFECT_PROGRESS && progress <= 0.96 ? "PERFECT" : "GOOD";
  state.parryPulseMs = 0;
  awardCut(state, opp, grade, true);
  return true;
}

export function triggerSlash(state) {
  if (state.phase === "STRIKE_WINDOW") {
    const opp = getStrikeTarget(state);
    const progress = state.strikeDurationMs > 0 ? state.strikeElapsedMs / state.strikeDurationMs : 1;
    let grade = gradeStrike(progress, state);
    let timingLabel = grade === "PERFECT" ? "ON BEAT · PERFECT" : grade === "GOOD" ? "GOOD" : "OFF BEAT";
    if (state.beatMs > 0 && state.strikeConvergeMs) {
      const judged = judgeBeatOffset(state.strikeElapsedMs - state.strikeConvergeMs);
      grade = judged.grade;
      timingLabel = judged.label;
      state.timingLabel = timingLabel;
    }
    if (!opp || !opp.alive) {
      advanceAfterShot(state);
      return { accepted: true, grade: "MISS" };
    }
    if (grade === "MISS") {
      missStrike(state, opp, progress < STRIKE_GOOD_START ? "EARLY" : "LATE");
      return { accepted: true, grade: "MISS", survived: true, opponentAlive: opp.alive };
    }
    awardCut(state, opp, grade, false);
    return { accepted: true, grade, opponentAlive: false };
  }

  if (state.phase === "VOLLEY") {
    state.parryPulseMs = PARRY_WINDOW_MS;
    const shot = state.shot;
    if (shot && shot.isFeint) {
      state.lastEvent = { type: "FEINT_BAITED", label: "BAITED BY FEINT!" };
      return { accepted: true, baited: true };
    }
    if (tryCannonParry(state)) {
      return { accepted: true, parried: true, grade: state.lastCut ? state.lastCut.grade : "GOOD" };
    }
    return { accepted: true, reason: "armed" };
  }

  return { accepted: false, reason: "wrong-phase" };
}

export const triggerParry = triggerSlash;

export function reviveRun(state) {
  if (state.phase !== "GAME_OVER" || state.revivedThisRun) return false;
  state.revivedThisRun = true;
  state.honor = MAX_HONOR;
  state.parryPulseMs = 0;
  state.shot = null;
  state.repeatShooter = true;
  state.phase = "APPROACH";
  state.phaseTimerMs = 560;
  state.lastEvent = { type: "HONOR_REVIVE", honor: state.honor };
  return true;
}

export function stepEngine(state, dtMs) {
  const dt = Math.max(0, Math.min(100, Number(dtMs) || 0));
  stepLaser(state, dt);
  if (state.screenShake > 0) state.screenShake = Math.max(0, state.screenShake - dt * 0.035);
  if (state.hitstopMs > 0) state.hitstopMs = Math.max(0, state.hitstopMs - dt);
  if (state.slowMoMs > 0) state.slowMoMs = Math.max(0, state.slowMoMs - dt);
  if (state.parryPulseMs > 0) state.parryPulseMs = Math.max(0, state.parryPulseMs - dt);

  if (state.debuff && state.debuff.remainingMs > 0) {
    state.debuff.remainingMs = Math.max(0, state.debuff.remainingMs - dt);
    if (state.debuff.remainingMs <= 0) state.debuff = null;
  }
  if (state.pickup) state.pickup.ageMs = (state.pickup.ageMs || 0) + dt;

  if (state.phase === "TITLE" || state.phase === "GAME_OVER") return state;

  if (state.phase === "APPROACH") {
    state.phaseTimerMs -= dt;
    if (state.phaseTimerMs <= 0) beginVolley(state);
    return state;
  }

  if (state.phase === "GAP") {
    state.phaseTimerMs -= dt;
    if (state.phaseTimerMs <= 0) {
      state.pickup = null;
      launchShot(state);
    }
    return state;
  }

  if (state.phase === "CUT_FLASH") {
    state.phaseTimerMs -= dt;
    if (state.phaseTimerMs <= 0) advanceAfterShot(state);
    return state;
  }

  if (state.phase === "WAVE_CLEAR") {
    state.phaseTimerMs -= dt;
    if (state.phaseTimerMs <= 0) advanceToNextWave(state);
    return state;
  }

  if (state.phase === "HIT_RECOVERY") {
    state.phaseTimerMs -= dt;
    if (state.phaseTimerMs <= 0) {
      state.repeatShooter = true;
      state.phase = "GAP";
      state.phaseTimerMs = 180;
    }
    return state;
  }

  if (state.phase === "STRIKE_WINDOW") {
    state.strikeElapsedMs += dt;
    if (state.strikeElapsedMs >= state.strikeDurationMs) {
      missStrike(state, getStrikeTarget(state), "NO_SLASH");
    }
    return state;
  }

  if (state.phase === "VOLLEY") {
    const shot = state.shot;
    if (!shot) {
      launchShot(state);
      return state;
    }
    state.beatElapsedMs += dt;
    const progress = state.beatElapsedMs / shot.durationMs;
    if (shot.requiresParry && state.stance === "center" && state.parryPulseMs > 0 && progress >= PARRY_MIN_PROGRESS) {
      tryCannonParry(state);
      return state;
    }
    if (state.beatElapsedMs >= shot.durationMs) resolveIncomingImpact(state);
  }
  return state;
}

export function setLaserEnabled(state, on) {
  state.laserEnabled = Boolean(on);
  if (!state.laserEnabled) {
    state.laserTargetId = null;
    state.laserChargeMs = 0;
    state.laserArmed = false;
  }
  return state.laserEnabled;
}

export function setLaserAim(state, opponentId) {
  if (!state.laserEnabled) return;
  if (state.laserTargetId !== opponentId) {
    state.laserTargetId = opponentId || null;
    state.laserChargeMs = 0;
    state.laserArmed = false;
  }
}

function nextBeatDelayMs(state) {
  const bpm = state.bpm || (state.beatMs > 0 ? 60000 / state.beatMs : 108);
  const interval = subdivisionIntervalMs(state.stageNumber || 1, bpm);
  const clock = state.musicClockMs || 0;
  const mod = clock % interval;
  const delay = mod < 1 ? 0 : interval - mod;
  return delay;
}

function fireLaser(state) {
  const opp = (state.opponents || []).find((o) => o.id === state.laserTargetId);
  state.laserArmed = false;
  state.laserChargeMs = 0;
  if (!opp || !opp.alive) return;
  opp.alive = false;
  opp.defeatedBy = "LASER";
  state.laserFiredId = opp.id;
  state.laserBeamMs = 420;
  state.hitstopMs = 120;
  state.screenShake = 10;
  state.cutsCount += 1;
  state.combo += 1;
  if (state.combo > state.maxCombo) state.maxCombo = state.combo;
  const points = 180 + state.stageNumber * 20;
  state.score += points;
  state.lastCut = {
    stageNumber: state.stageNumber,
    enemyName: opp.name,
    shooterId: opp.id,
    slot: opp.slot,
    cutName: "LASER EYES",
    cutKanji: "眼光",
    slashStyle: "laser-eyes",
    grade: "PERFECT",
    timingLabel: "ON BEAT · PERFECT",
    points,
    combo: state.combo
  };
  state.lastEvent = { type: "LASER_FIRE", shooterId: opp.id, slot: opp.slot, points };
  if (livingOpponents(state).length === 0 && state.phase !== "GAME_OVER" && state.phase !== "TITLE") {
    state.phase = "WAVE_CLEAR";
    state.phaseTimerMs = 720;
  }
}

function stepLaser(state, dt) {
  state.musicClockMs = (state.musicClockMs || 0) + dt;
  if (state.laserBeamMs > 0) state.laserBeamMs = Math.max(0, state.laserBeamMs - dt);
  if (!state.laserEnabled) return;
  if (state.phase === "TITLE" || state.phase === "GAME_OVER") return;
  const opp = (state.opponents || []).find((o) => o.id === state.laserTargetId && o.alive);
  if (!opp) {
    state.laserChargeMs = 0;
    state.laserArmed = false;
    return;
  }
  state.laserChargeMs += dt;
  if (state.laserChargeMs >= 350) state.laserArmed = true;
  if (state.laserArmed && nextBeatDelayMs(state) <= dt + 1) {
    fireLaser(state);
  }
}

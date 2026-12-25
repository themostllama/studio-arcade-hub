/**
 * ForgeKit Core (forge-core)
 * Zero-dependency deterministic game simulation loop, PRNG, daily seed,
 * input-replay recorder/verifier, combo scoring, and Wordle-style share cards.
 * Runs identically in Node 24 headless tests and in browser Canvas/DOM runtimes.
 */

/**
 * Deterministic 32-bit FNV-1a string hash.
 * @param {string} str
 * @returns {number} unsigned 32-bit integer
 */
export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Mulberry32 deterministic PRNG.
 * @param {number} seed
 * @returns {() => number} float in [0, 1)
 */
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

/**
 * Generates a deterministic seed & PRNG for a YYYY-MM-DD daily challenge.
 * @param {string} dateStr - ISO date string YYYY-MM-DD
 * @param {string} [salt="forgekit"]
 */
export function dailySeed(dateStr, salt = "forgekit") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) {
    throw new Error(`dailySeed requires YYYY-MM-DD date string, got: ${dateStr}`);
  }
  const seed = hashString(`${salt}::${dateStr}`);
  return {
    dateStr,
    salt,
    seed,
    rng: mulberry32(seed)
  };
}

/**
 * Canonical JSON serialization with sorted keys for deterministic checksums.
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJson).join(",") + "]";
  }
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

/**
 * Computes a deterministic 8-hex-char state checksum.
 * @param {unknown} state
 * @returns {string}
 */
export function stateChecksum(state) {
  return hashString(canonicalJson(state)).toString(16).padStart(8, "0");
}

/**
 * Deterministic fixed-timestep simulation loop.
 * Runs identically in Node headless sweeps (stepTicks/advanceMs) and 60fps browser RAF.
 */
export function createSimulationLoop({
  fixedDt = 1 / 60,
  maxSubSteps = 8,
  initialState,
  step,
  render = () => {},
  cloneState = (s) => structuredClone(s)
}) {
  if (typeof step !== "function") {
    throw new Error("createSimulationLoop requires a step(state, dt, inputQueue, tick) function");
  }

  let state = cloneState(initialState);
  let tick = 0;
  let accumulator = 0;
  let running = false;
  let rafId = null;
  let lastTimestamp = null;
  let pendingInputs = [];

  function queueInput(input) {
    pendingInputs.push(input);
  }

  function stepOnce(explicitInputs = null) {
    const inputs = explicitInputs !== null ? explicitInputs : pendingInputs;
    if (explicitInputs === null) pendingInputs = [];
    const next = step(state, fixedDt, inputs, tick);
    if (next !== undefined) state = next;
    tick += 1;
    return state;
  }

  function stepTicks(count, inputProvider = null) {
    for (let i = 0; i < count; i++) {
      const inputs = typeof inputProvider === "function" ? inputProvider(tick) || [] : null;
      stepOnce(inputs);
    }
    return state;
  }

  function advanceMs(deltaMs) {
    const clampedSec = Math.min(Math.max(0, deltaMs / 1000), fixedDt * maxSubSteps);
    accumulator += clampedSec;
    let steps = 0;
    while (accumulator >= fixedDt && steps < maxSubSteps) {
      stepOnce();
      accumulator -= fixedDt;
      steps += 1;
    }
    const alpha = accumulator / fixedDt;
    render(state, alpha, tick);
    return steps;
  }

  function runUntil(predicate, maxTicks = 10000, inputProvider = null) {
    let steps = 0;
    while (steps < maxTicks) {
      if (predicate(state, tick)) return { matched: true, tick, state };
      const inputs = typeof inputProvider === "function" ? inputProvider(tick) || [] : null;
      stepOnce(inputs);
      steps += 1;
    }
    return { matched: predicate(state, tick), tick, state };
  }

  function start() {
    if (running) return;
    if (typeof globalThis.requestAnimationFrame !== "function") {
      throw new Error("start() requires browser requestAnimationFrame; use stepTicks() or advanceMs() in Node");
    }
    running = true;
    lastTimestamp = null;
    const frame = (ts) => {
      if (!running) return;
      if (lastTimestamp === null) lastTimestamp = ts;
      const dtMs = ts - lastTimestamp;
      lastTimestamp = ts;
      advanceMs(dtMs);
      rafId = globalThis.requestAnimationFrame(frame);
    };
    rafId = globalThis.requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (rafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
      globalThis.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function reset(nextInitial = initialState) {
    state = cloneState(nextInitial);
    tick = 0;
    accumulator = 0;
    pendingInputs = [];
    return state;
  }

  return {
    getState: () => state,
    getTick: () => tick,
    getChecksum: () => stateChecksum(state),
    queueInput,
    stepOnce,
    stepTicks,
    advanceMs,
    runUntil,
    start,
    stop,
    reset
  };
}

/**
 * Deterministic input-replay recorder.
 */
export function createReplayRecorder(meta = {}) {
  return {
    meta: { ...meta },
    events: []
  };
}

export function recordInput(recorder, tick, action) {
  recorder.events.push({ tick, action: structuredClone(action) });
  return recorder;
}

/**
 * Replays recorded inputs through a fresh simulation loop and verifies checksum.
 */
export function replayInputs({ loopFactory, recorder, totalTicks, expectedChecksum = null }) {
  const loop = loopFactory();
  const byTick = new Map();
  for (const ev of recorder.events) {
    if (!byTick.has(ev.tick)) byTick.set(ev.tick, []);
    byTick.get(ev.tick).push(ev.action);
  }
  loop.stepTicks(totalTicks, (t) => byTick.get(t) || []);
  const checksum = loop.getChecksum();
  const matches = expectedChecksum === null ? true : checksum === expectedChecksum;
  return {
    state: loop.getState(),
    tick: loop.getTick(),
    checksum,
    matches
  };
}

/**
 * Reusable combo multiplier, star threshold, and personal best engine.
 */
export class ScoreComboEngine {
  constructor({
    maxMultiplier = 5,
    comboStep = 2,
    starThresholds = [100, 250, 450],
    personalBest = 0
  } = {}) {
    this.maxMultiplier = maxMultiplier;
    this.comboStep = comboStep;
    this.starThresholds = starThresholds;
    this.personalBest = personalBest;
    this.score = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.multiplier = 1;
  }

  hit(basePoints) {
    this.streak += 1;
    if (this.streak > this.bestStreak) this.bestStreak = this.streak;
    this.multiplier = Math.min(
      this.maxMultiplier,
      1 + Math.floor((this.streak - 1) / this.comboStep)
    );
    const gained = Math.round(basePoints * this.multiplier);
    this.score += gained;
    return { gained, score: this.score, multiplier: this.multiplier, streak: this.streak };
  }

  miss() {
    this.streak = 0;
    this.multiplier = 1;
    return { score: this.score, multiplier: 1, streak: 0 };
  }

  getStars() {
    let stars = 0;
    for (const threshold of this.starThresholds) {
      if (this.score >= threshold) stars += 1;
    }
    return stars;
  }

  getSummary() {
    const delta = this.score - this.personalBest;
    return {
      score: this.score,
      stars: this.getStars(),
      maxStars: this.starThresholds.length,
      streak: this.streak,
      bestStreak: this.bestStreak,
      multiplier: this.multiplier,
      personalBest: Math.max(this.personalBest, this.score),
      isNewBest: this.score > this.personalBest,
      delta
    };
  }
}

/**
 * Wordle-style spoiler-free Share Card formatter.
 */
export function formatShareCard({
  title,
  dateStr,
  mode = "DAILY",
  score,
  stars = 0,
  maxStars = 3,
  gridRows = [],
  streak = 0,
  moves = null,
  par = null,
  tag = ""
}) {
  const starStr = "★".repeat(Math.max(0, Math.min(stars, maxStars))) +
    "☆".repeat(Math.max(0, maxStars - Math.max(0, Math.min(stars, maxStars))));
  const header = `${title} ${mode}${dateStr ? " " + dateStr : ""}`.trim();
  const statsParts = [starStr];
  if (score !== undefined && score !== null) statsParts.push(`SCORE ${score}`);
  if (moves !== null && par !== null) statsParts.push(`MOVES ${moves}/${par}`);
  if (streak > 0) statsParts.push(`STREAK ${streak}d`);
  const lines = [header, statsParts.join(" | ")];
  if (Array.isArray(gridRows) && gridRows.length > 0) {
    lines.push(...gridRows);
  }
  if (tag) lines.push(tag);
  return lines.join("\n");
}

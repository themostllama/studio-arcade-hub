// CandleSurfer physics — deterministic rules-based procedural OHLC chart + sled simulation.
// Isomorphic: runs in Node (server-authoritative replay) and the browser (/shared/physics.mjs).
// Zero AI: every chart comes from a seeded PRNG and every certified line from a beam-search planner.
// $LLAMA here is a FICTIONAL ARCADE POINT token. Not real crypto. No wallets. No purchases.

export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function dailySeed(dateStr, salt = "forgekit") {
  return hashString(salt + "::" + dateStr);
}
export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export const DISCLAIMER = "Fictional Arcade Points · Not Real Crypto";

export const DT = 1 / 120;
export const PITCH = 1.2;      // chart units per candle slot
export const BODY_W = 0.8;     // candle body width
export const VX = 4.6;         // base ride speed (units/s)
export const BOOST_VX = 6.2;   // hold-to-boost speed
export const GRAVITY = 46;
export const JUMP_V = 15.2;
export const HOLD_LIFT = 30;   // extra upward accel while holding during ascent
export const HOLD_WINDOW = 0.3;
export const COYOTE = 10;      // ticks
export const BUFFER = 14;      // ticks
export const SLED_HALF = 0.16;
export const RING_R = 0.5;
export const GRIND_BOOST = 0.6;

export const CAMPAIGN = [
  { id: 1, name: "Opening Bell", seed: "cs-s1", difficulty: 1, brief: "Tap to pop the sled over your first red liquidation gap." },
  { id: 2, name: "Green Wick Rally", seed: "cs-s2", difficulty: 2, brief: "Land on emerald wick rails to grind bonus speed and points." },
  { id: 3, name: "Gap Down", seed: "cs-s3", difficulty: 3, brief: "Hold to boost across wider gaps. Release early for short hops." },
  { id: 4, name: "Ring Ladder", seed: "cs-s4", difficulty: 4, brief: "Chain $LLAMA rings in the air to stack your multiplier." },
  { id: 5, name: "Volatility Spike", seed: "cs-s5", difficulty: 5, brief: "Tall swings and back-to-back gaps. Read the wicks." },
  { id: 6, name: "Closing Auction", seed: "cs-s6", difficulty: 6, brief: "Full-session ride at peak volatility. Keep the sled above support." }
];

const r2 = (v) => Math.round(v * 100) / 100;

// ---------------------------------------------------------------------------
// Chart generation
// ---------------------------------------------------------------------------
export function generateChart({ seed, difficulty = 1, name = "Session", id = null, kind = "campaign", candles: count = null }) {
  const rng = mulberry32(typeof seed === "number" ? seed : hashString(String(seed)));
  const n = count || (22 + difficulty * 4);
  const candles = [];
  let price = 60;
  let cursor = 3; // left edge of next candle; liquidation gaps add extra width
  const gapW = 1.55 + Math.min(0.75, difficulty * 0.12);
  const vol = 1.1 + difficulty * 0.28;
  const gapChance = difficulty <= 1 ? 0.1 : Math.min(0.3, 0.1 + difficulty * 0.032);
  let sinceGap = 9;
  let gaps = 0;
  for (let i = 0; i < n; i++) {
    const safe = i < 3 || i >= n - 2;
    let gapBefore = false;
    if (!safe && sinceGap >= 3 && rng() < gapChance) { gapBefore = true; sinceGap = 0; gaps++; }
    else sinceGap++;
    const open = gapBefore ? price - (1.6 + rng() * 1.8) : price;
    // mild mean reversion keeps the chart inside a readable band
    const drift = (60 - open) * 0.06 + (rng() - 0.47) * vol * 2.2;
    const close = open + drift;
    const top = Math.max(open, close), bot = Math.min(open, close);
    const high = top + rng() * vol * 1.3;
    const low = bot - rng() * vol * 1.1;
    candles.push({
      i, x0: r2(cursor), x1: r2(cursor + BODY_W),
      open: r2(open), close: r2(close), high: r2(high), low: r2(low),
      bull: close >= open, gapBefore, rail: false
    });
    price = close;
    cursor += PITCH + (i + 1 < n && false ? 0 : 0);
  }
  // widen liquidation gaps: shift every candle after a gap to the right
  {
    let shift = 0;
    for (let i = 0; i < n; i++) {
      const c = candles[i];
      if (c.gapBefore) shift += gapW;
      c.x0 = r2(c.x0 + shift);
      c.x1 = r2(c.x1 + shift);
    }
  }
  // Green wick rails: bullish candles with a tall upper wick, never directly after a gap.
  for (let i = 2; i < n - 1; i++) {
    const c = candles[i];
    if (!c.bull || c.gapBefore || candles[i + 1].gapBefore) continue;
    if (rng() < 0.22 + difficulty * 0.03) {
      c.rail = true;
      c.high = r2(Math.max(c.open, c.close) + 1.3 + rng() * 0.9);
    }
  }
  const wantRails = Math.min(6, 1 + difficulty);
  let railCount = candles.filter((c) => c.rail).length;
  for (let i = 2; i < n - 1 && railCount < wantRails; i++) {
    const c = candles[i];
    if (c.rail || !c.bull || c.gapBefore || candles[i + 1].gapBefore) continue;
    if ((i + Math.floor(rng() * 2)) % 2 === 0 || railCount === 0) {
      c.rail = true;
      c.high = r2(Math.max(c.high, Math.max(c.open, c.close) + 1.3 + rng() * 0.9));
      railCount++;
    }
  }
  const topOf = (c) => (c.rail ? c.high : Math.max(c.open, c.close));
  // Rings: float over gaps (jump arcs) and above rails / bodies.
  const rings = [];
  let rid = 0;
  for (let i = 1; i < n; i++) {
    const c = candles[i], p = candles[i - 1];
    if (c.gapBefore) {
      const gx = (p.x1 + c.x0) / 2;
      rings.push({ id: "R" + (++rid), x: r2(gx), y: r2(Math.max(topOf(p), topOf(c)) + 2.0 + rng() * 0.8), kind: "gap" });
      if (difficulty >= 4 && rng() < 0.5) rings.push({ id: "R" + (++rid), x: r2(gx + 0.55), y: r2(Math.max(topOf(p), topOf(c)) + 3.6), kind: "gap" });
    } else if (c.rail) {
      rings.push({ id: "R" + (++rid), x: r2((c.x0 + c.x1) / 2), y: r2(c.high + 1.0), kind: "rail" });
    } else if (rng() < 0.2) {
      rings.push({ id: "R" + (++rid), x: r2((c.x0 + c.x1) / 2), y: r2(topOf(c) + 2.6 + rng() * 0.8), kind: "air" });
    }
  }
  const lows = candles.map((c) => c.low);
  const support = r2(Math.min(...lows) - 3.2);
  const priceMax = r2(Math.max(...candles.map((c) => c.high), ...rings.map((r) => r.y)) + 2.5);
  const endX = r2(candles[n - 1].x1 + 0.6);
  return {
    id, kind, name, seed: String(seed), difficulty, candles, rings, support, priceMax,
    priceMin: r2(support - 1.5), endX, gaps, length: endX
  };
}

const cache = new Map();
function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return JSON.parse(JSON.stringify(cache.get(key)));
}

export function getCampaignTrack(id) {
  return cached("c:" + Number(id), () => {
    const spec = CAMPAIGN.find((c) => c.id === Number(id));
    if (!spec) return null;
    const t = certify({ seed: spec.seed, difficulty: spec.difficulty, name: spec.name, id: spec.id, kind: "campaign" });
    t.brief = spec.brief;
    return t;
  });
}
export function getDailyTrack(dateStr) {
  const key = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? String(dateStr) : utcDateKey();
  return cached("d:" + key, () => {
    const diff = 3 + (hashString(key + "cs") % 3);
    const t = certify({ seed: dailySeed(key, "candlesurfer-daily"), difficulty: diff, name: "Daily Chart " + key, kind: "daily" });
    t.date = key;
    return t;
  });
}
export function getEndlessTrack(round = 1, seed = "volatility") {
  const r = Math.max(1, Math.min(60, Math.floor(Number(round) || 1)));
  const s = typeof seed === "string" && seed.length ? seed.slice(0, 40) : "volatility";
  return cached("e:" + r + ":" + s, () => {
    const diff = Math.min(8, 1 + Math.floor((r - 1) / 2) + (r > 8 ? 1 : 0));
    const t = certify({ seed: s + ":v" + r + ":" + hashString(s), difficulty: diff, name: "Volatility Wave " + r, kind: "endless", candles: 18 + Math.min(14, r * 2) });
    t.round = r;
    return t;
  });
}

// ---------------------------------------------------------------------------
// Surface lookup
// ---------------------------------------------------------------------------
export function surfaceAt(track, x) {
  const cs = track.candles;
  if (x < cs[0].x0) return { y: Math.max(cs[0].open, cs[0].close), rail: false, candle: 0, gap: false };
  if (x > cs[cs.length - 1].x1) return { y: Math.max(cs[cs.length - 1].open, cs[cs.length - 1].close), rail: false, candle: cs.length - 1, gap: false };
  // binary search for the candle whose slot contains x
  let lo = 0, hi = cs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cs[mid].x0 <= x) lo = mid; else hi = mid - 1;
  }
  const c = cs[lo];
  if (x <= c.x1) return { y: c.rail ? c.high : Math.max(c.open, c.close), rail: c.rail, candle: c.i, gap: false };
  const b = cs[lo + 1];
  if (!b) return { y: c.rail ? c.high : Math.max(c.open, c.close), rail: false, candle: c.i, gap: false };
  if (b.gapBefore) return null;
  const ta = c.rail ? c.high : Math.max(c.open, c.close);
  const tb = b.rail ? b.high : Math.max(b.open, b.close);
  const f = (x - c.x1) / (b.x0 - c.x1);
  return { y: ta + (tb - ta) * f, rail: false, candle: c.i, gap: false, bridge: true };
}

// Local support line: under candles it sits below the lowest wick; inside a red
// liquidation gap it rises to just under the neighbouring ride line so a sled
// that fails to jump breaks support before it can reach the far side.
export function supportAt(track, x) {
  const cs = track.candles;
  for (let k = 0; k < cs.length - 1; k++) {
    const a = cs[k], b = cs[k + 1];
    if (b.gapBefore && x > a.x1 && x < b.x0) {
      const ta = a.rail ? a.high : Math.max(a.open, a.close);
      const tb = b.rail ? b.high : Math.max(b.open, b.close);
      return Math.min(ta, tb) - 2.3;
    }
  }
  return track.support;
}

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------
export function createRun(track) {
  const s0 = surfaceAt(track, 0.6);
  return {
    x: 0.6, y: s0 ? s0.y : 60, vy: 0, vx: VX, t: 0, tick: 0,
    grounded: true, rail: false, coyote: COYOTE, buffer: 0, holdT: 0, wasHeld: false, boostLeft: 0,
    alive: true, finished: false, crash: null,
    rings: 0, chain: 0, bestChain: 0, lastRingTick: -9999, mult: 1,
    grind: 0, jumps: 0, score: 0, collected: {}, events: []
  };
}

function emit(s, type, data) { if (s.events) s.events.push({ type, tick: s.tick, ...(data || {}) }); }

// held: whether jump/boost input is currently pressed
export function stepRun(track, s, held = false) {
  if (!s.alive || s.finished) return s;
  const pressed = held && !s.wasHeld;
  s.wasHeld = held;
  if (pressed) s.buffer = BUFFER;
  const canJump = s.grounded || s.coyote > 0;
  if (s.buffer > 0 && canJump) {
    s.vy = JUMP_V; s.grounded = false; s.rail = false; s.coyote = 0; s.buffer = 0;
    s.boostLeft = HOLD_WINDOW; s.jumps++;
    emit(s, "jump");
  }
  const boosting = held && !s.grounded;
  s.vx = (held ? BOOST_VX : VX) + (s.rail ? GRIND_BOOST : 0);
  const prevY = s.y;
  if (!s.grounded) {
    let g = GRAVITY;
    if (held && s.boostLeft > 0 && s.vy > 0) { s.vy += HOLD_LIFT * DT; s.boostLeft -= DT; }
    s.vy -= g * DT;
    if (s.vy < -26) s.vy = -26;
    s.y += s.vy * DT;
  }
  s.x += s.vx * DT;
  s.t += DT;
  s.tick++;

  const surf = surfaceAt(track, s.x);
  if (s.grounded) {
    if (!surf) {
      s.grounded = false; s.rail = false; s.vy = 0; s.coyote = COYOTE;
    } else {
      s.y = surf.y;
      const wasRail = s.rail;
      s.rail = !!surf.rail;
      if (s.rail) { s.grind += DT; s.score += 14 * DT; if (!wasRail) emit(s, "grind"); }
      s.coyote = COYOTE;
    }
  } else {
    if (surf && s.vy <= 0 && s.y <= surf.y && prevY >= surf.y - 0.02) {
      s.y = surf.y; s.vy = 0; s.grounded = true; s.rail = !!surf.rail; s.coyote = COYOTE;
      emit(s, "land", { rail: s.rail });
    } else if (surf && s.vy <= 0 && s.y <= surf.y && prevY >= surf.y - 0.35) {
      s.y = surf.y; s.vy = 0; s.grounded = true; s.rail = !!surf.rail;
      emit(s, "land", { rail: s.rail });
    }
    if (!s.grounded && s.coyote > 0) s.coyote--;
  }
  if (s.buffer > 0) s.buffer--;

  // rings
  for (const r of track.rings) {
    if (s.collected[r.id]) continue;
    if (Math.abs(r.x - s.x) > RING_R + 0.3) continue;
    const cy = s.y + 0.45;
    if (Math.hypot(r.x - s.x, r.y - cy) <= RING_R + 0.42) {
      s.collected[r.id] = true;
      s.rings++;
      s.chain = s.tick - s.lastRingTick <= 120 * 2.6 ? s.chain + 1 : 1;
      s.lastRingTick = s.tick;
      s.bestChain = Math.max(s.bestChain, s.chain);
      s.mult = Math.min(8, 1 + Math.floor((s.chain - 1) / 1));
      s.score += 100 * s.mult;
      emit(s, "ring", { mult: s.mult, id: r.id });
    }
  }
  s.score += s.vx * DT * 2;

  const floor = supportAt(track, s.x);
  if (s.y < floor) {
    s.alive = false; s.crash = surf === null ? "liquidation" : "support";
    emit(s, "crash");
    return s;
  }
  if (s.x >= track.endX) { s.finished = true; emit(s, "finish"); }
  return s;
}

// holds: array of tick indices during which the input is held
export function simulate(track, holds, { record = false, maxTicks = 120 * 120 } = {}) {
  const set = holds instanceof Set ? holds : new Set(holds || []);
  const s = createRun(track);
  s.events = null;
  const frames = [];
  while (s.alive && !s.finished && s.tick < maxTicks) {
    stepRun(track, s, set.has(s.tick));
    if (record && s.tick % 2 === 0) frames.push({ x: s.x, y: s.y });
  }
  return result(track, s, frames);
}
function result(track, s, frames) {
  return {
    finished: s.finished, alive: s.alive, crash: s.crash, time: s.t, x: s.x,
    rings: s.rings, bestChain: s.bestChain, grind: s.grind, jumps: s.jumps,
    rawScore: s.score, state: s, frames
  };
}

// Replay with an event log (client uses stepRun directly; this is for tests).
export function simulateWithEvents(track, holds) {
  const set = new Set(holds || []);
  const s = createRun(track);
  while (s.alive && !s.finished && s.tick < 120 * 120) stepRun(track, s, set.has(s.tick));
  return s;
}

// Beam-search planner over hold/release decisions. Prefers finishing, then rings.
export function solveTrack(track, { beam = 90, stride = 4 } = {}) {
  let frontier = [{ s: createRun(track), holds: [] }];
  for (const f of frontier) f.s.events = null;
  const maxTicks = 120 * 120;
  let best = null;
  const clone = (s) => ({ ...s, collected: { ...s.collected }, events: null });
  while (frontier.length && frontier[0].s.tick < maxTicks) {
    const next = [];
    for (const node of frontier) {
      for (const h of [false, true]) {
        const s = clone(node.s);
        let holds = node.holds;
        for (let k = 0; k < stride; k++) {
          if (h) holds = holds === node.holds ? node.holds.concat([s.tick]) : holds.concat([s.tick]);
          stepRun(track, s, h);
          if (!s.alive || s.finished) break;
        }
        if (!s.alive) continue;
        if (s.finished) {
          const cand = { finished: true, holds, time: s.t, rings: s.rings, score: s.score, bestChain: s.bestChain };
          if (!best || cand.rings > best.rings || (cand.rings === best.rings && cand.score > best.score)) best = cand;
          continue;
        }
        next.push({ s, holds });
      }
    }
    if (next.length === 0) break;
    next.sort((a, b) => rank(b.s) - rank(a.s));
    const seen = new Map();
    const kept = [];
    for (const n of next) {
      const key = Math.round(n.s.y * 3) + ":" + Math.round(n.s.vy * 1.5) + ":" + (n.s.grounded ? 1 : 0) + ":" + Math.round(n.s.x * 2);
      const c = seen.get(key) || 0;
      if (c >= 2) continue;
      seen.set(key, c + 1);
      kept.push(n);
      if (kept.length >= beam) break;
    }
    frontier = kept;
    if (best && frontier.length && frontier[0].s.rings <= best.rings && frontier[0].s.x < track.endX - 6) {
      // still allow frontier to finish for more rings only if promising
      frontier = frontier.filter((n) => n.s.rings + remainingRings(track, n.s) > best.rings);
      if (!frontier.length) break;
    }
  }
  return best || { finished: false, holds: [], time: null, rings: 0 };
}
function remainingRings(track, s) {
  let n = 0;
  for (const r of track.rings) if (r.x > s.x && !s.collected[r.id]) n++;
  return n;
}
function rank(s) {
  return s.x * 1.0 + s.rings * 3.5 + s.score * 0.002 + (s.grounded ? 0.3 : 0);
}

function certify(opts) {
  let track = generateChart(opts);
  let sol = solveTrack(track);
  for (let attempt = 1; (!sol.finished || track.gaps < 1) && attempt < 14; attempt++) {
    track = generateChart({ ...opts, seed: String(opts.seed) + "#" + attempt });
    sol = solveTrack(track);
  }
  track.solution = sol.holds;
  track.solvable = sol.finished;
  track.solutionRings = sol.rings || 0;
  const sc = sol.finished ? scoreRun(track, simulate(track, sol.holds)).score : 0;
  track.parScore = Math.max(1, Math.round(sc * 0.92));
  track.twoStar = Math.max(1, Math.round(sc * 0.62));
  return track;
}

export function scoreRun(track, res) {
  const pct = Math.max(0, Math.min(1, res.x / track.endX));
  const base = Math.round(res.rawScore);
  const finishBonus = res.finished ? 500 : 0;
  const score = base + finishBonus;
  let stars = 0;
  if (res.finished) stars = score >= track.parScore ? 3 : score >= track.twoStar ? 2 : 1;
  return { score, stars, progress: Math.round(pct * 100) };
}

export function buildShareCard(dateStr, track, res, scoring) {
  const stars = "\u2605".repeat(scoring.stars) + "\u2606".repeat(3 - scoring.stars);
  const n = 12;
  const cells = [];
  for (let k = 0; k < n; k++) {
    const xa = (track.endX * k) / n, xb = (track.endX * (k + 1)) / n;
    const cs = track.candles.filter((c) => c.x1 >= xa && c.x0 < xb);
    if (cs.some((c) => c.gapBefore)) cells.push("\ud83d\udfe5");
    else if (cs.some((c) => c.rail)) cells.push("\ud83d\udfe9");
    else if (cs.length && cs.filter((c) => c.bull).length * 2 >= cs.length) cells.push("\ud83d\udfe2");
    else cells.push("\u2b1b");
  }
  const chg = track.candles[track.candles.length - 1].close - track.candles[0].open;
  return [
    "$LLAMA DAILY CHART " + dateStr + "  " + (chg >= 0 ? "\u25b2" : "\u25bc") + Math.abs(chg).toFixed(2),
    stars + " | " + scoring.score + " PTS | " + scoring.progress + "%",
    cells.join(""),
    "RINGS " + res.rings + " | BEST CHAIN x" + Math.max(1, res.bestChain) + " | GRIND " + res.grind.toFixed(1) + "s",
    DISCLAIMER
  ].join("\n");
}

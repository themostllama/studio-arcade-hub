// SpireDash — deterministic 3-lane isometric hover-runner simulation.
// Pure logic, zero dependencies, shared by the browser (served at /shared/dash.mjs) and Node tests.
// NOTE: nothing in this module reads cosmetics. Gameplay stats are frozen constants (see GAMEPLAY_STATS).

export const FIXED_DT = 1 / 120;
export const LANES = 3;
export const ROW_GAP = 9; // world units between track rows

// Frozen gameplay stats. Every SpireLocker cosmetic uses exactly these values.
export const GAMEPLAY_STATS = Object.freeze({
  lanes: 3,
  jumpDuration: 0.62,
  laneChangeTime: 0.11,
  hitboxHalfWidth: 0.34,
  shardValue: 10,
  shardScore: 50,
  dodgeScore: 15,
  leapScore: 25,
  distanceScorePerUnit: 2,
  baseSpeed: 15,
  maxSpeed: 30
});

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function addDaysUtc(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const STAGES = [
  { id: 1, name: "Dockside Launch", brief: "Learn the lanes. Slide past low barriers and scoop the first shards.", rows: 46, speed: 15, ramp: 0, barrierP: 0.34, gapP: 0.0, shardP: 0.55, shiftP: 0.3, seed: 1101 },
  { id: 2, name: "Copper Span", brief: "Energy gaps open in the span. Leap them before the deck drops away.", rows: 54, speed: 16.5, ramp: 0.5, barrierP: 0.3, gapP: 0.22, shardP: 0.5, shiftP: 0.36, seed: 2202 },
  { id: 3, name: "Relay Trench", brief: "Barriers stack tighter and the trench walls close in.", rows: 62, speed: 18, ramp: 0.8, barrierP: 0.46, gapP: 0.18, shardP: 0.5, shiftP: 0.42, seed: 3303 },
  { id: 4, name: "Shard Causeway", brief: "Shard lines snake across lanes. Chase them without clipping pylons.", rows: 70, speed: 19.5, ramp: 1.0, barrierP: 0.4, gapP: 0.24, shardP: 0.78, shiftP: 0.5, seed: 4404 },
  { id: 5, name: "Night Relay", brief: "Fast deck, split-second dodges, long gap chains.", rows: 78, speed: 21.5, ramp: 1.2, barrierP: 0.5, gapP: 0.3, shardP: 0.55, shiftP: 0.55, seed: 5505 },
  { id: 6, name: "Spire Crown", brief: "The final ascent to the Spire Crown. Everything, faster.", rows: 88, speed: 23, ramp: 1.6, barrierP: 0.54, gapP: 0.32, shardP: 0.62, shiftP: 0.6, seed: 6606 }
];

export function getStage(id) {
  const n = Number(id);
  return STAGES.find((s) => s.id === n) || null;
}

export function getDailyDash(dateStr = utcDateKey()) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : utcDateKey();
  const seed = hashString("spiredash-daily:" + date);
  const rng = mulberry32(seed);
  return {
    date,
    seed,
    name: "Daily Dash " + date,
    brief: "One seeded sky-grid for everyone today. Finish it and print your share card.",
    rows: 64 + Math.floor(rng() * 10),
    speed: 18 + rng() * 2.5,
    ramp: 1.0,
    barrierP: 0.42,
    gapP: 0.24,
    shardP: 0.6,
    shiftP: 0.48
  };
}

export function getEndlessSpec(seed = "endless") {
  return {
    seed: hashString("spiredash-endless:" + String(seed)),
    name: "Endless Run",
    brief: "No finish gate. The deck keeps accelerating until you clip something.",
    rows: 0,
    speed: 16,
    ramp: 0,
    barrierP: 0.42,
    gapP: 0.24,
    shardP: 0.58,
    shiftP: 0.5,
    endless: true
  };
}

// Generate rows with a guaranteed safe route ("plan") the bot and careful players can follow.
// Row cell per lane: "open" | "barrier" | "gap" | "shard".
export function generateTrack(spec) {
  const rng = mulberry32(spec.seed >>> 0);
  const rows = [];
  let safe = 1;
  let sinceGap = 9;
  let sinceShift = 3;
  const total = spec.endless ? 4000 : spec.rows;
  for (let i = 0; i < 6; i++) {
    const lanes = ["open", "open", "open"];
    if (i >= 3 && rng() < 0.7) lanes[1] = "shard";
    rows.push({ i, z: i * ROW_GAP, lanes, safe, plan: "roll", intro: true });
  }
  for (let i = 6; i < total; i++) {
    const lanes = ["open", "open", "open"];
    let plan = "roll";
    const progress = spec.endless ? Math.min(1, i / 260) : i / total;
    const nearFinish = !spec.endless && i >= total - 3;
    if (!nearFinish) {
      const wantShift = sinceShift >= 2 && rng() < spec.shiftP;
      if (wantShift) {
        const dir = safe === 0 ? 1 : safe === 2 ? -1 : rng() < 0.5 ? -1 : 1;
        safe += dir;
        sinceShift = 0;
      } else {
        sinceShift++;
      }
      const r = rng();
      const gapAllowed = sinceGap >= 3 && spec.gapP > 0;
      if (gapAllowed && r < spec.gapP * (0.6 + 0.6 * progress)) {
        // Gap on the safe lane: leap it. Side lanes may hold barriers.
        lanes[safe] = "gap";
        plan = "leap";
        sinceGap = 0;
        for (let l = 0; l < 3; l++) if (l !== safe && rng() < 0.45) lanes[l] = rng() < 0.5 ? "gap" : "barrier";
      } else {
        sinceGap++;
        if (r < spec.gapP + spec.barrierP * (0.7 + 0.5 * progress)) {
          // Barriers off the safe lane; sometimes a tempting shard sits behind a barrier.
          for (let l = 0; l < 3; l++) {
            if (l === safe) continue;
            if (rng() < 0.7) lanes[l] = "barrier";
          }
          if (lanes.every((c, l) => l === safe || c !== "barrier")) {
            const other = safe === 1 ? (rng() < 0.5 ? 0 : 2) : 1;
            lanes[other] = "barrier";
          }
        }
        if (lanes[safe] === "open" && rng() < spec.shardP) lanes[safe] = "shard";
      }
      // Side shards as bait.
      for (let l = 0; l < 3; l++) if (l !== safe && lanes[l] === "open" && rng() < 0.18) lanes[l] = "shard";
    }
    rows.push({ i, z: i * ROW_GAP, lanes, safe, plan });
  }
  const finishZ = spec.endless ? Infinity : (total + 2) * ROW_GAP;
  return { rows, finishZ, total };
}

function makeGame(mode, spec, extra = {}) {
  const track = generateTrack(spec);
  return {
    mode,
    spec,
    ...extra,
    rows: track.rows,
    finishZ: track.finishZ,
    generated: track.rows.length,
    nextRow: 0,
    dist: 0,
    time: 0,
    lane: 1,
    laneFrom: 1,
    laneT: 1,
    jumpT: 0,
    airborne: false,
    status: "ready",
    shards: 0,
    shardsTotal: track.rows.reduce((n, r) => n + r.lanes.filter((c) => c === "shard").length, 0),
    dodges: 0,
    leaps: 0,
    score: 0,
    crash: null,
    events: [],
    speedNow: spec.speed
  };
}

export function startCampaign(stageId = 1) {
  const s = getStage(stageId) || STAGES[0];
  return makeGame("campaign", s, { stageId: s.id });
}
export function startDaily(dateStr = utcDateKey()) {
  const d = getDailyDash(dateStr);
  return makeGame("daily", d, { date: d.date });
}
export function startEndless(seed = "endless") {
  return makeGame("endless", getEndlessSpec(seed), { endlessSeed: String(seed) });
}

export function launch(game) {
  if (game.status === "ready") game.status = "running";
  return game;
}

export function speedAt(game) {
  const s = game.spec;
  if (s.endless) return Math.min(GAMEPLAY_STATS.maxSpeed, s.speed + game.time * 0.16);
  const prog = Math.min(1, game.dist / Math.max(1, game.finishZ));
  return Math.min(GAMEPLAY_STATS.maxSpeed, s.speed + s.ramp * 3 * prog);
}

export function moveLane(game, dir) {
  if (game.status !== "running") return false;
  const target = Math.max(0, Math.min(2, game.lane + (dir < 0 ? -1 : 1)));
  if (target === game.lane) return false;
  game.laneFrom = laneVisual(game);
  game.lane = target;
  game.laneT = 0;
  game.events.push({ type: "slide", lane: target });
  return true;
}

export function jump(game) {
  if (game.status !== "running" || game.airborne) return false;
  game.airborne = true;
  game.jumpT = 0;
  game.events.push({ type: "jump" });
  return true;
}

export function laneVisual(game) {
  if (game.laneT >= 1) return game.lane;
  const t = game.laneT;
  const e = 1 - Math.pow(1 - t, 3);
  return game.laneFrom + (game.lane - game.laneFrom) * e;
}

export function jumpHeight(game) {
  if (!game.airborne) return 0;
  const p = Math.min(1, game.jumpT / GAMEPLAY_STATS.jumpDuration);
  return Math.sin(Math.PI * p);
}

function extendEndless(game) {
  if (!game.spec.endless) return;
  if (game.nextRow < game.rows.length - 40) return;
  // Endless is generated long up front; if somehow exhausted, loop a reseeded tail.
  const tail = generateTrack({ ...game.spec, seed: (game.spec.seed + game.rows.length) >>> 0, endless: false, rows: 400 });
  const base = game.rows.length;
  for (const r of tail.rows.slice(6)) game.rows.push({ ...r, i: base + r.i - 6, z: (base + r.i - 6) * ROW_GAP });
}

function resolveRow(game, row) {
  const cell = row.lanes[game.lane];
  if (cell === "barrier") {
    game.status = "crashed";
    game.crash = { type: "barrier", row: row.i, lane: game.lane };
    game.events.push({ type: "crash", cause: "barrier" });
    return;
  }
  if (cell === "gap") {
    if (!game.airborne) {
      game.status = "crashed";
      game.crash = { type: "gap", row: row.i, lane: game.lane };
      game.events.push({ type: "crash", cause: "gap" });
      return;
    }
    game.leaps++;
    game.score += GAMEPLAY_STATS.leapScore;
    game.events.push({ type: "leap", row: row.i });
    return;
  }
  if (cell === "shard") {
    game.shards++;
    game.score += GAMEPLAY_STATS.shardScore;
    row.lanes[game.lane] = "taken";
    game.events.push({ type: "shard", row: row.i, lane: game.lane });
  }
  if (row.lanes.some((c) => c === "barrier")) {
    game.dodges++;
    game.score += GAMEPLAY_STATS.dodgeScore;
  }
}

export function stepGame(game, dt = FIXED_DT) {
  if (game.status !== "running") return game;
  const h = Math.min(dt, 0.05);
  game.time += h;
  const v = speedAt(game);
  game.speedNow = v;
  const prev = game.dist;
  game.dist += v * h;
  game.score = Math.max(game.score, 0);
  if (game.laneT < 1) game.laneT = Math.min(1, game.laneT + h / GAMEPLAY_STATS.laneChangeTime);
  if (game.airborne) {
    game.jumpT += h;
    if (game.jumpT >= GAMEPLAY_STATS.jumpDuration) {
      game.airborne = false;
      game.jumpT = 0;
      game.events.push({ type: "land" });
    }
  }
  while (game.nextRow < game.rows.length && game.rows[game.nextRow].z <= game.dist) {
    const row = game.rows[game.nextRow];
    game.nextRow++;
    if (row.z > prev) resolveRow(game, row);
    if (game.status !== "running") return game;
    extendEndless(game);
  }
  const gained = (game.dist - prev) * GAMEPLAY_STATS.distanceScorePerUnit;
  game._distScore = (game._distScore || 0) + gained;
  game.score = Math.round((game._distScore || 0) + game.shards * GAMEPLAY_STATS.shardScore + game.dodges * GAMEPLAY_STATS.dodgeScore + game.leaps * GAMEPLAY_STATS.leapScore);
  if (game.dist >= game.finishZ) {
    game.status = "won";
    game.events.push({ type: "finish" });
  }
  return game;
}

export function starsFor(game) {
  if (game.status !== "won") return 0;
  const ratio = game.shardsTotal ? game.shards / game.shardsTotal : 1;
  if (ratio >= 0.6) return 3;
  if (ratio >= 0.3) return 2;
  return 1;
}

export function drainEvents(game) {
  const e = game.events;
  game.events = [];
  return e;
}

export function stateChecksum(game) {
  const s = [game.mode, game.status, game.dist.toFixed(4), game.lane, game.shards, game.dodges, game.leaps, game.score, game.nextRow].join("|");
  return hashString(s).toString(16);
}

// Lookahead bot: follows the guaranteed safe route using only visible rows.
export function botThink(game) {
  if (game.status !== "running") return null;
  const v = game.speedNow || game.spec.speed;
  // Only the nearest unresolved row matters: every row has a safe lane, and lane changes are quick,
  // so reacting to later rows early only causes oscillation into nearer hazards.
  const row = game.rows[game.nextRow];
  if (!row) return null;
  const dz = row.z - game.dist;
  if (dz < -0.01) return null;
  const tta = dz / v;
  const here = row.lanes[game.lane];
  if (here === "barrier") {
    if (tta < 0.6) {
      const order = [row.safe, game.lane - 1, game.lane + 1, game.lane - 2, game.lane + 2];
      for (const l of order) {
        if (l < 0 || l > 2 || l === game.lane) continue;
        if (row.lanes[l] === "barrier" || row.lanes[l] === "gap") continue;
        return { type: "move", dir: l > game.lane ? 1 : -1 };
      }
      // Every non-safe lane is blocked: the safe lane is a gap. Slide onto it and leap.
      if (row.lanes[row.safe] === "gap" && row.safe !== game.lane) {
        if (!game.airborne) jump(game);
        return { type: "move", dir: row.safe > game.lane ? 1 : -1 };
      }
    }
    return null;
  }
  if (here === "gap") {
    const lead = GAMEPLAY_STATS.jumpDuration * 0.42 * v;
    if (dz <= lead && !game.airborne) return { type: "jump" };
  }
  return null;
}

export function botStep(game, dt = FIXED_DT) {
  const a = botThink(game);
  if (a) {
    if (a.type === "move") moveLane(game, a.dir);
    else if (a.type === "jump") jump(game);
  }
  return stepGame(game, dt);
}

export function runBot(game, maxSeconds = 240) {
  launch(game);
  let t = 0;
  while (game.status === "running" && t < maxSeconds) {
    botStep(game, FIXED_DT);
    t += FIXED_DT;
  }
  return game;
}

export function buildShareCard(game, dateStr = game.date || utcDateKey(), streak = 0) {
  const stars = game.mode === "daily" ? dailyStars(game) : starsFor(game);
  const starStr = "\u2605".repeat(stars) + "\u2606".repeat(3 - stars);
  const rows = [];
  const marks = [];
  for (const r of game.rows) {
    if (r.z > game.dist) break;
    if (r.intro) continue;
    const c = r.lanes[r.safe];
    marks.push(c === "gap" || r.plan === "leap" ? "\u25b2" : r.lanes.includes("barrier") ? "\u25c6" : "\u25cf");
  }
  const step = Math.max(1, Math.ceil(marks.length / 24));
  for (let i = 0; i < marks.length && rows.length < 3; i += step * 8) rows.push(marks.slice(i, i + step * 8).join(""));
  const lines = [
    "SPIREDASH DAILY " + dateStr,
    starStr + " | SCORE " + game.score + " | SHARDS " + game.shards + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    ...rows,
    game.status === "won" ? "Cleared the sky-grid" : "Distance " + Math.round(game.dist) + "m"
  ];
  return lines.join("\n");
}

export function dailyStars(game) {
  if (game.status === "won") return Math.max(1, starsFor(game));
  const prog = game.dist / Math.max(1, game.finishZ);
  return prog >= 0.66 ? 1 : 0;
}

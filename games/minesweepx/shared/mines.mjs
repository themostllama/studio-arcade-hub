// MineSweepX — zero-guess logical minesweeper core (isomorphic: Node + browser).
// Deterministic board generation + constraint solver that proves every shipped board
// is fully deducible from the marked safe start with zero guessing.

export const GAME_ID = "minesweepx";
export const HIDDEN = 0;
export const REVEALED = 1;
export const FLAGGED = 2;

export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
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

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export const CAMPAIGN = [
  { id: 1, name: "Intake Bay", code: "SECTOR 01", w: 8, h: 8, mines: 8, parSec: 60, brief: "Calibrate the deck. Single-gauge readings clear the whole bay." },
  { id: 2, name: "Coolant Deck", code: "SECTOR 02", w: 9, h: 9, mines: 11, parSec: 100, brief: "Twin conduits. Compare overlapping gauges to split safe plates from live ones." },
  { id: 3, name: "Turbine Hall", code: "SECTOR 03", w: 10, h: 10, mines: 15, parSec: 150, brief: "Subset logic: when one gauge's unknowns sit inside another's, the difference is decided." },
  { id: 4, name: "Reactor Ring", code: "SECTOR 04", w: 12, h: 10, mines: 22, parSec: 220, brief: "Denser ring. Chord-clear satisfied gauges to sweep whole arcs at once." },
  { id: 5, name: "Pressure Vault", code: "SECTOR 05", w: 13, h: 12, mines: 32, parSec: 300, brief: "High pressure. Watch the mine tally: the global count settles the last plates." },
  { id: 6, name: "Core Breach", code: "SECTOR 06", w: 14, h: 14, mines: 42, parSec: 420, brief: "Full containment sweep. Every plate is deducible — no guessing, ever." }
];

export const DAILY_SPEC = { w: 12, h: 12, mines: 26, parSec: 240 };
export function endlessSpec(round) {
  const r = Math.max(1, Math.min(99, Math.floor(round) || 1));
  const w = Math.min(14, 8 + Math.floor((r - 1) / 2));
  const h = Math.min(14, 8 + Math.floor(r / 2));
  const mines = Math.round(w * h * Math.min(0.22, 0.12 + r * 0.01));
  return { round: r, w, h, mines, parSec: 30 + w * h * 2 };
}

export function neighborsOf(w, h, i) {
  const x = i % w, y = Math.floor(i / w);
  const out = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < w && ny < h) out.push(ny * w + nx);
  }
  return out;
}

const NB_CACHE = new Map();
export function neighborTable(w, h) {
  const key = w + "x" + h;
  if (!NB_CACHE.has(key)) {
    const t = [];
    for (let i = 0; i < w * h; i++) t.push(neighborsOf(w, h, i));
    NB_CACHE.set(key, t);
  }
  return NB_CACHE.get(key);
}

export function computeAdjacency(w, h, mines) {
  const nb = neighborTable(w, h);
  const adj = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    let c = 0;
    for (const n of nb[i]) if (mines[n]) c++;
    adj[i] = c;
  }
  return adj;
}

function placeMines(w, h, count, start, rng) {
  const n = w * h;
  const blocked = new Set([start, ...neighborsOf(w, h, start)]);
  const pool = [];
  for (let i = 0; i < n; i++) if (!blocked.has(i)) pool.push(i);
  if (count > pool.length) throw new Error("Too many mines for board");
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const mines = new Uint8Array(n);
  for (let k = 0; k < count; k++) mines[pool[k]] = 1;
  return mines;
}

// ---------------------------------------------------------------------------
// Deterministic constraint solver (zero-guess proof)
// Techniques, in order: single-gauge rule, subset difference, global mine tally,
// and bounded frontier enumeration (all consistent mine layouts on the frontier).
// ---------------------------------------------------------------------------

function floodReveal(board, view, i) {
  const { w, h, mines, adj } = board;
  const nb = neighborTable(w, h);
  const stack = [i];
  let opened = 0;
  while (stack.length) {
    const c = stack.pop();
    if (view[c] !== HIDDEN) continue;
    if (mines[c]) return -1;
    view[c] = REVEALED;
    opened++;
    if (adj[c] === 0) for (const n of nb[c]) if (view[n] === HIDDEN) stack.push(n);
  }
  return opened;
}

function buildConstraints(board, view) {
  const { w, h, adj } = board;
  const nb = neighborTable(w, h);
  const cons = [];
  const seen = new Set();
  for (let i = 0; i < w * h; i++) {
    if (view[i] !== REVEALED || adj[i] === 0) continue;
    let flags = 0;
    const unk = [];
    for (const n of nb[i]) {
      if (view[n] === FLAGGED) flags++;
      else if (view[n] === HIDDEN) unk.push(n);
    }
    if (!unk.length) continue;
    unk.sort((a, b) => a - b);
    const key = unk.join(",") + "|" + (adj[i] - flags);
    if (seen.has(key)) continue;
    seen.add(key);
    cons.push({ cells: unk, mines: adj[i] - flags });
  }
  return cons;
}

function enumerateFrontier(cons, frontier, budget) {
  // Returns { mine:Set, safe:Set, exhausted:boolean, layouts:number }
  const idx = new Map(frontier.map((c, k) => [c, k]));
  const cellCons = frontier.map(() => []);
  const norm = cons.map((c, ci) => {
    const ids = c.cells.map((x) => idx.get(x));
    for (const k of ids) cellCons[k].push(ci);
    return { ids, mines: c.mines, size: ids.length };
  });
  const assign = new Int8Array(frontier.length).fill(-1);
  const placed = new Int32Array(norm.length);
  const unknown = norm.map((c) => c.size);
  const mineCount = new Int32Array(frontier.length);
  let layouts = 0;
  let nodes = 0;
  let exhausted = true;

  function consistent(k) {
    for (const ci of cellCons[k]) {
      if (placed[ci] > norm[ci].mines) return false;
      if (placed[ci] + unknown[ci] < norm[ci].mines) return false;
    }
    return true;
  }

  function dfs(k) {
    if (nodes++ > budget) { exhausted = false; return; }
    if (k === frontier.length) {
      for (let ci = 0; ci < norm.length; ci++) if (placed[ci] !== norm[ci].mines) return;
      layouts++;
      for (let j = 0; j < frontier.length; j++) if (assign[j] === 1) mineCount[j]++;
      return;
    }
    for (const v of [0, 1]) {
      assign[k] = v;
      for (const ci of cellCons[k]) { unknown[ci]--; if (v) placed[ci]++; }
      if (consistent(k)) dfs(k + 1);
      for (const ci of cellCons[k]) { unknown[ci]++; if (v) placed[ci]--; }
      if (!exhausted) break;
    }
    assign[k] = -1;
  }
  dfs(0);
  const mine = new Set(), safe = new Set();
  if (exhausted && layouts > 0) {
    for (let j = 0; j < frontier.length; j++) {
      if (mineCount[j] === layouts) mine.add(frontier[j]);
      else if (mineCount[j] === 0) safe.add(frontier[j]);
    }
  }
  return { mine, safe, exhausted, layouts };
}

/**
 * Prove a board is solvable with zero guesses starting from its safe start.
 * Returns { solved, steps, techniques, revealedSafe, safeTotal, stuckCells }
 */
export function solveNoGuess(board, { enumBudget = 200000, allowEnumeration = true } = {}) {
  const { w, h, mines, start, mineCount } = board;
  const n = w * h;
  const view = new Uint8Array(n);
  const techniques = { single: 0, subset: 0, global: 0, enumeration: 0 };
  const log = [];
  floodReveal(board, view, start);
  let progress = true;
  let guard = 0;
  const safeTotal = n - mineCount;

  const revealSafe = (c, why) => {
    if (view[c] !== HIDDEN) return;
    floodReveal(board, view, c);
    log.push({ cell: c, action: "reveal", why });
  };
  const flagMine = (c, why) => {
    if (view[c] !== HIDDEN) return;
    view[c] = FLAGGED;
    log.push({ cell: c, action: "flag", why });
  };
  const countRevealedSafe = () => { let s = 0; for (let i = 0; i < n; i++) if (view[i] === REVEALED) s++; return s; };

  while (progress && guard++ < n * 4) {
    progress = false;
    if (countRevealedSafe() === safeTotal) break;
    const cons = buildConstraints(board, view);

    // 1. Single-gauge rule
    for (const c of cons) {
      if (c.mines === 0) { for (const x of c.cells) revealSafe(x, "single"); progress = true; techniques.single++; }
      else if (c.mines === c.cells.length) { for (const x of c.cells) flagMine(x, "single"); progress = true; techniques.single++; }
    }
    if (progress) continue;

    // 2. Subset difference
    outer: for (let a = 0; a < cons.length; a++) {
      for (let b = 0; b < cons.length; b++) {
        if (a === b) continue;
        const A = cons[a], B = cons[b];
        if (A.cells.length >= B.cells.length) continue;
        const bset = new Set(B.cells);
        if (!A.cells.every((x) => bset.has(x))) continue;
        const aset = new Set(A.cells);
        const diff = B.cells.filter((x) => !aset.has(x));
        const dm = B.mines - A.mines;
        if (dm === 0) { for (const x of diff) revealSafe(x, "subset"); progress = true; techniques.subset++; break outer; }
        if (dm === diff.length) { for (const x of diff) flagMine(x, "subset"); progress = true; techniques.subset++; break outer; }
      }
    }
    if (progress) continue;

    // 3. Global mine tally
    let flagged = 0, hidden = [];
    for (let i = 0; i < n; i++) { if (view[i] === FLAGGED) flagged++; else if (view[i] === HIDDEN) hidden.push(i); }
    const remaining = mineCount - flagged;
    if (hidden.length) {
      if (remaining === 0) { for (const x of hidden) revealSafe(x, "global"); progress = true; techniques.global++; continue; }
      if (remaining === hidden.length) { for (const x of hidden) flagMine(x, "global"); progress = true; techniques.global++; continue; }
    }

    // 4. Bounded frontier enumeration
    if (allowEnumeration && cons.length) {
      const frontierSet = new Set();
      for (const c of cons) for (const x of c.cells) frontierSet.add(x);
      const frontier = [...frontierSet].sort((a, b) => a - b);
      if (frontier.length <= 40) {
        const res = enumerateFrontier(cons, frontier, enumBudget);
        if (res.exhausted && res.layouts > 0) {
          let minesOnFrontierMin = Infinity, minesOnFrontierMax = -Infinity;
          // count mines per layout is not tracked directly; derive via global: use frontier mine certainty only
          for (const x of res.safe) { revealSafe(x, "enumeration"); progress = true; }
          for (const x of res.mine) { flagMine(x, "enumeration"); progress = true; }
          if (progress) { techniques.enumeration++; continue; }
          // Global tally across frontier vs off-frontier, using layout mine counts
          const off = hidden.filter((x) => !frontierSet.has(x));
          if (off.length) {
            const counts = layoutMineCounts(cons, frontier, enumBudget);
            if (counts) {
              const canAllOffSafe = counts.min >= remaining; // every layout uses all remaining mines on frontier
              const canAllOffMines = remaining - counts.max >= off.length; // every layout leaves enough for all off cells
              if (canAllOffSafe) { for (const x of off) revealSafe(x, "global"); progress = true; techniques.global++; continue; }
              if (canAllOffMines) { for (const x of off) flagMine(x, "global"); progress = true; techniques.global++; continue; }
            }
          }
        }
      }
    }
  }
  const revealedSafe = countRevealedSafe();
  const stuckCells = [];
  if (revealedSafe < safeTotal) for (let i = 0; i < n; i++) if (view[i] === HIDDEN && !mines[i]) stuckCells.push(i);
  return { solved: revealedSafe === safeTotal, steps: log.length, techniques, revealedSafe, safeTotal, stuckCells, log, view: Array.from(view) };
}

function layoutMineCounts(cons, frontier, budget) {
  const idx = new Map(frontier.map((c, k) => [c, k]));
  const norm = cons.map((c) => ({ ids: c.cells.map((x) => idx.get(x)), mines: c.mines }));
  const assign = new Int8Array(frontier.length);
  let nodes = 0, ok = true, min = Infinity, max = -Infinity;
  function dfs(k, used) {
    if (nodes++ > budget) { ok = false; return; }
    if (k === frontier.length) {
      for (const c of norm) { let s = 0; for (const j of c.ids) s += assign[j]; if (s !== c.mines) return; }
      min = Math.min(min, used); max = Math.max(max, used);
      return;
    }
    for (const v of [0, 1]) { assign[k] = v; dfs(k + 1, used + v); if (!ok) return; }
  }
  dfs(0, 0);
  return ok && min <= max ? { min, max } : null;
}

// ---------------------------------------------------------------------------
function openingFloodSize(board) {
  const { w, h, adj, start } = board;
  const nb = neighborTable(w, h);
  const seen = new Uint8Array(w * h);
  const stack = [start];
  let c = 0;
  while (stack.length) {
    const i = stack.pop();
    if (seen[i]) continue;
    seen[i] = 1;
    c++;
    if (adj[i] === 0) for (const k of nb[i]) if (!seen[k]) stack.push(k);
  }
  return c;
}

// Board generation — rejection sampling until the solver proves zero-guess.
// ---------------------------------------------------------------------------

const boardCache = new Map();

export function generateBoard({ w, h, mines: mineCount, seedKey, parSec = 180, meta = {} }) {
  const cacheKey = seedKey + "|" + w + "x" + h + "|" + mineCount;
  if (boardCache.has(cacheKey)) return boardCache.get(cacheKey);
  const n = w * h;
  let attempts = 0;
  for (let attempt = 0; attempt < 4000; attempt++) {
    attempts++;
    const rng = mulberry32(hashString(seedKey + "#" + attempt));
    const start = Math.floor(h / 2) * w + Math.floor(w / 2);
    const mines = placeMines(w, h, mineCount, start, rng);
    const adj = computeAdjacency(w, h, mines);
    const board = { w, h, mines, adj, start, mineCount, parSec, seedKey, ...meta };
    const proof = solveNoGuess(board);
    if (!proof.solved) continue;
    // Reject trivial boards that fall with no reasoning at all beyond the opening flood.
    const opening = openingFloodSize(board);
    // Keep a real puzzle: the safe-start flood may not hand over most of the field.
    if (opening > proof.safeTotal * 0.45) continue;
    if (proof.steps < Math.max(3, Math.round(mineCount * 0.5))) continue;
    const out = {
      w, h, mineCount, start, parSec, seedKey, attempts,
      mines: Array.from(mines),
      adj: Array.from(adj),
      proof: { solved: true, steps: proof.steps, techniques: proof.techniques, openingReveal: opening, safeTotal: proof.safeTotal },
      ...meta
    };
    boardCache.set(cacheKey, out);
    return out;
  }
  throw new Error("Could not generate zero-guess board for " + seedKey);
}

export function getCampaignBoard(id) {
  const c = CAMPAIGN.find((x) => x.id === Number(id));
  if (!c) return null;
  return generateBoard({ w: c.w, h: c.h, mines: c.mines, parSec: c.parSec, seedKey: "minesweepx:campaign:" + c.id, meta: { mode: "campaign", id: c.id, name: c.name, code: c.code, brief: c.brief, key: "campaign:" + c.id } });
}

export function getDailyBoard(dateStr) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? dateStr : utcDateKey();
  const s = DAILY_SPEC;
  return generateBoard({ w: s.w, h: s.h, mines: s.mines, parSec: s.parSec, seedKey: "minesweepx:daily:" + d, meta: { mode: "daily", date: d, name: "Daily Field", code: "UTC " + d, brief: "One shared field per UTC day. Same mines, same logic, worldwide.", key: "daily:" + d } });
}

export function getEndlessBoard(round, seed = "sweep") {
  const s = endlessSpec(round);
  const clean = String(seed || "sweep").slice(0, 40);
  return generateBoard({ w: s.w, h: s.h, mines: s.mines, parSec: s.parSec, seedKey: "minesweepx:endless:" + clean + ":" + s.round, meta: { mode: "endless", round: s.round, seed: clean, name: "Endless Sweep " + String(s.round).padStart(2, "0"), code: "SWEEP " + String(s.round).padStart(2, "0"), brief: "Each cleared field drops you into a denser one.", key: "endless:" + clean + ":" + s.round } });
}

// ---------------------------------------------------------------------------
// Play rules (shared by client and server replay)
// ---------------------------------------------------------------------------

export function createPlay(board) {
  return { view: new Array(board.w * board.h).fill(HIDDEN), status: "ready", moves: 0, flags: 0, chords: 0, hit: -1 };
}

function boardInternal(board) {
  return { w: board.w, h: board.h, mines: board.mines, adj: board.adj };
}

export function revealedSafeCount(board, play) {
  let s = 0;
  for (let i = 0; i < play.view.length; i++) if (play.view[i] === REVEALED && !board.mines[i]) s++;
  return s;
}

export function isWon(board, play) {
  return revealedSafeCount(board, play) === board.w * board.h - board.mineCount;
}

function checkWin(board, play) {
  if (play.status !== "lost" && isWon(board, play)) {
    play.status = "won";
    for (let i = 0; i < play.view.length; i++) if (board.mines[i]) play.view[i] = FLAGGED;
  }
}

function openCell(board, play, i) {
  const view = play.view;
  const stack = [i];
  while (stack.length) {
    const c = stack.pop();
    if (view[c] !== HIDDEN) continue;
    if (board.mines[c]) { view[c] = REVEALED; play.status = "lost"; play.hit = c; return false; }
    view[c] = REVEALED;
    if (board.adj[c] === 0) for (const nb of neighborsOf(board.w, board.h, c)) if (view[nb] === HIDDEN) stack.push(nb);
  }
  return true;
}

/** Apply an action {t:'reveal'|'flag'|'chord', i}. Mutates play. Returns event string. */
export function applyAction(board, play, action) {
  const n = board.w * board.h;
  const i = Math.floor(Number(action?.i));
  const t = action?.t;
  if (!(i >= 0 && i < n)) throw new Error("Cell index out of range");
  if (!["reveal", "flag", "chord"].includes(t)) throw new Error("Unknown action " + t);
  if (play.status === "won" || play.status === "lost") return "over";
  const view = play.view;
  if (t === "flag") {
    if (view[i] === REVEALED) return "noop";
    view[i] = view[i] === FLAGGED ? HIDDEN : FLAGGED;
    play.moves++;
    play.flags = view.filter((v) => v === FLAGGED).length;
    return view[i] === FLAGGED ? "flag" : "unflag";
  }
  if (play.status === "ready") play.status = "playing";
  if (t === "reveal") {
    if (view[i] === FLAGGED) return "noop";
    if (view[i] === REVEALED) return chord(board, play, i);
    play.moves++;
    const ok = openCell(board, play, i);
    if (!ok) return "boom";
    checkWin(board, play);
    return play.status === "won" ? "won" : "reveal";
  }
  return chord(board, play, i);
}

function chord(board, play, i) {
  const view = play.view;
  if (view[i] !== REVEALED || board.adj[i] === 0) return "noop";
  const nbs = neighborsOf(board.w, board.h, i);
  const flags = nbs.filter((x) => view[x] === FLAGGED).length;
  if (flags !== board.adj[i]) return "noop";
  play.moves++;
  play.chords++;
  let boom = false;
  for (const x of nbs) if (view[x] === HIDDEN && !openCell(board, play, x)) boom = true;
  if (boom) { play.status = "lost"; return "boom"; }
  checkWin(board, play);
  return play.status === "won" ? "won" : "chord";
}

export function replayActions(board, actions) {
  if (!Array.isArray(actions) || actions.length > 5000) throw new Error("actions must be an array of at most 5000 entries");
  const play = createPlay(board);
  for (const a of actions) applyAction(board, play, a);
  return { won: play.status === "won", lost: play.status === "lost", status: play.status, moves: play.moves, chords: play.chords, revealedSafe: revealedSafeCount(board, play) };
}

/** Convert a solver proof log into playable actions (flags + reveals). */
export function proofToActions(board) {
  const internal = { ...board, mines: board.mines, adj: board.adj };
  const proof = solveNoGuess(internal);
  const actions = [{ t: "reveal", i: board.start }];
  for (const step of proof.log) actions.push({ t: step.action === "flag" ? "flag" : "reveal", i: step.cell });
  return actions;
}

export function scoreRun(board, timeMs, moves) {
  const sec = Math.max(1, Math.round(timeMs / 1000));
  const stars = sec <= board.parSec ? 3 : sec <= board.parSec * 1.75 ? 2 : 1;
  const base = board.w * board.h * 10 + board.mineCount * 25;
  const speed = Math.max(0, Math.round((board.parSec * 2 - sec) * 4));
  const efficiency = Math.max(0, 200 - Math.max(0, moves - board.mineCount) * 2);
  return { stars, score: base + speed + efficiency, seconds: sec, parSec: board.parSec };
}

export function buildDailyShareCard(dateStr, board, scoring, streak = 0) {
  const starStr = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  const lines = [
    "MINESWEEP X DAILY FIELD " + dateStr,
    starStr + " | " + scoring.seconds + "s (PAR " + board.parSec + "s)" + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    "▦".repeat(Math.min(12, board.w)) + " " + board.mineCount + " MINES · ZERO-GUESS VERIFIED",
    "Logic only. No coin flips."
  ];
  return lines.join("\n");
}

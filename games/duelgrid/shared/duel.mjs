// DuelGrid rules engine — isomorphic (browser + Node), zero dependencies.
// 9x9 brutalist court. P1 Coral vs P2 Cobalt. Each turn drops a kinetic anchor node
// that fires orthogonal laser fences; enclosed or flanked enemy tiles flip, and flips chain.

export const SIZE = 9;
export const CELLS = SIZE * SIZE;
export const MAX_TURNS = 24;
export const NEUTRAL = 0;
export const CORAL = 1;
export const COBALT = 2;
export const PYLON = 3;
export const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

export function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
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

export const idx = (r, c) => r * SIZE + c;
export const inBounds = (r, c) => r >= 0 && c >= 0 && r < SIZE && c < SIZE;
export const other = (p) => (p === CORAL ? COBALT : CORAL);
export const playerName = (p) => (p === CORAL ? "CORAL" : p === COBALT ? "COBALT" : "—");

/** Daily Arena starting pylons: rotationally symmetric (180°) so neither side starts ahead. */
export function dailyPylons(dateStr) {
  const rng = mulberry32(hashString("duelgrid-daily-arena|" + dateStr));
  const count = 2 + Math.floor(rng() * 3); // 2..4 pairs
  const pairs = new Set();
  let guard = 0;
  while (pairs.size < count && guard++ < 200) {
    const r = Math.floor(rng() * SIZE);
    const c = Math.floor(rng() * SIZE);
    const mr = SIZE - 1 - r;
    const mc = SIZE - 1 - c;
    if (r === mr && c === mc) continue; // center stays open
    const a = idx(r, c);
    const b = idx(mr, mc);
    pairs.add(Math.min(a, b) + ":" + Math.max(a, b));
  }
  const out = [];
  for (const key of pairs) {
    const [a, b] = key.split(":").map(Number);
    out.push(a, b);
  }
  return out.sort((x, y) => x - y);
}

export function createMatch({ mode = "local", date = null, seed = null } = {}) {
  const owner = new Array(CELLS).fill(NEUTRAL);
  const anchor = new Array(CELLS).fill(0);
  let pylons = [];
  if (mode === "daily") {
    pylons = dailyPylons(date || utcDateKey());
    for (const p of pylons) owner[p] = PYLON;
  }
  return {
    mode,
    date: mode === "daily" ? date || utcDateKey() : null,
    seed,
    owner,
    anchor,
    pylons,
    turn: CORAL,
    turnCount: 0,
    history: [],
    over: false,
    winner: 0,
    lastMove: null
  };
}

export function cloneMatch(m) {
  return {
    ...m,
    owner: m.owner.slice(),
    anchor: m.anchor.slice(),
    pylons: m.pylons.slice(),
    history: m.history.map((h) => ({ ...h }))
  };
}

export function legalMoves(m) {
  if (m.over) return [];
  const out = [];
  for (let i = 0; i < CELLS; i++) {
    if (m.anchor[i] === 0 && m.owner[i] !== PYLON) out.push(i);
  }
  return out;
}

export function isLegal(m, cell) {
  return Number.isInteger(cell) && cell >= 0 && cell < CELLS && !m.over && m.anchor[cell] === 0 && m.owner[cell] !== PYLON;
}

export const FENCE_RANGE = 2;

/**
 * Laser fences: from the anchor, fire in 4 orthogonal directions up to FENCE_RANGE cells.
 * A fence paints neutral cells and runs on through friendly tiles, but it is stopped by
 * enemy territory, enemy/friendly anchors, pylons, or the court edge. Enemy tiles only
 * change hands through flank and enclosure captures.
 */
export function projectFences(m, cell, player) {
  const r0 = Math.floor(cell / SIZE);
  const c0 = cell % SIZE;
  const beams = [];
  const painted = [];
  for (const [dr, dc] of DIRS) {
    const path = [];
    let r = r0 + dr;
    let c = c0 + dc;
    let stop = "range";
    let steps = 0;
    while (steps < FENCE_RANGE) {
      if (!inBounds(r, c)) { stop = "edge"; break; }
      const i = idx(r, c);
      if (m.owner[i] === PYLON) { stop = "pylon"; break; }
      if (m.anchor[i] !== 0) { stop = "anchor"; break; }
      if (m.owner[i] !== NEUTRAL && m.owner[i] !== player) { stop = "enemy"; break; }
      path.push(i);
      r += dr;
      c += dc;
      steps++;
    }
    if (steps >= FENCE_RANGE && stop === "range" && !inBounds(r, c)) stop = "edge";
    for (const i of path) {
      if (m.owner[i] !== player) painted.push(i);
      m.owner[i] = player;
    }
    beams.push({ dr, dc, path, stop });
  }
  return { beams, painted };
}

/** Flank: an enemy tile with the player's tiles on both opposite orthogonal sides flips. Anchors resist flanking. */
export function flankPass(m, player) {
  const foe = other(player);
  const flipped = [];
  const own = (r, c) => inBounds(r, c) && m.owner[idx(r, c)] === player;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const i = idx(r, c);
      if (m.owner[i] !== foe || m.anchor[i] !== 0) continue;
      const horiz = own(r, c - 1) && own(r, c + 1);
      const vert = own(r - 1, c) && own(r + 1, c);
      if (horiz || vert) flipped.push(i);
    }
  }
  for (const i of flipped) m.owner[i] = player;
  return flipped;
}

/** Enclosure: enemy/neutral tiles with no path to the court edge that avoids the player's tiles and pylons flip. */
export function enclosurePass(m, player) {
  const wall = (i) => m.owner[i] === player || m.owner[i] === PYLON;
  const seen = new Uint8Array(CELLS);
  const stack = [];
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (r !== 0 && c !== 0 && r !== SIZE - 1 && c !== SIZE - 1) continue;
      const i = idx(r, c);
      if (!wall(i) && !seen[i]) { seen[i] = 1; stack.push(i); }
    }
  }
  while (stack.length) {
    const i = stack.pop();
    const r = Math.floor(i / SIZE);
    const c = i % SIZE;
    for (const [dr, dc] of DIRS) {
      const nr = r + dr;
      const nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const j = idx(nr, nc);
      if (!seen[j] && !wall(j)) { seen[j] = 1; stack.push(j); }
    }
  }
  const flipped = [];
  for (let i = 0; i < CELLS; i++) {
    if (seen[i] || wall(i)) continue;
    if (m.owner[i] !== player) {
      flipped.push(i);
      m.owner[i] = player;
      if (m.anchor[i] !== 0) m.anchor[i] = player; // enclosed enemy anchor is overrun
    }
  }
  return flipped;
}

export function territory(m) {
  let coral = 0;
  let cobalt = 0;
  let neutral = 0;
  let pylons = 0;
  for (let i = 0; i < CELLS; i++) {
    const o = m.owner[i];
    if (o === CORAL) coral++;
    else if (o === COBALT) cobalt++;
    else if (o === PYLON) pylons++;
    else neutral++;
  }
  const pct = (n) => Math.round((n / CELLS) * 1000) / 10;
  return { coral, cobalt, neutral, pylons, coralPct: pct(coral), cobaltPct: pct(cobalt) };
}

function courtFull(m) {
  for (let i = 0; i < CELLS; i++) {
    if (m.owner[i] === NEUTRAL) return false;
  }
  return true;
}

export function finishIfDone(m) {
  if (m.over) return m;
  if (m.turnCount >= MAX_TURNS || courtFull(m) || legalMoves({ ...m, over: false }).length === 0) {
    m.over = true;
    const t = territory(m);
    m.winner = t.coral > t.cobalt ? CORAL : t.cobalt > t.coral ? COBALT : 0;
  }
  return m;
}

/**
 * Apply a placement for the side to move. Returns { ok, error?, move? , match }.
 * Mutates and returns the same match object.
 */
export function applyMove(m, cell, player = m.turn) {
  if (m.over) return { ok: false, error: "Match is over" };
  if (player !== m.turn) return { ok: false, error: "Not your turn" };
  if (!Number.isInteger(cell) || cell < 0 || cell >= CELLS) return { ok: false, error: "Cell out of bounds" };
  if (m.owner[cell] === PYLON) return { ok: false, error: "Concrete pylon blocks this cell" };
  if (m.anchor[cell] !== 0) return { ok: false, error: "Anchor already seated here" };

  const before = territory(m);
  m.owner[cell] = player;
  m.anchor[cell] = player;
  const { beams, painted } = projectFences(m, cell, player);

  const waves = [];
  const captured = [];
  for (let wave = 0; wave < CELLS; wave++) {
    const flank = flankPass(m, player);
    const enclosed = enclosurePass(m, player);
    const all = [...flank, ...enclosed.filter((i) => !flank.includes(i))];
    if (all.length === 0) break;
    waves.push({ flank, enclosed });
    captured.push(...all);
  }

  m.turnCount++;
  m.turn = other(player);
  const after = territory(m);
  const move = {
    n: m.turnCount,
    player,
    cell,
    r: Math.floor(cell / SIZE),
    c: cell % SIZE,
    beams,
    painted,
    captured,
    waves: waves.length,
    gain: player === CORAL ? after.coral - before.coral : after.cobalt - before.cobalt
  };
  m.history.push({ n: move.n, player, cell, captured: captured.length, waves: waves.length });
  m.lastMove = move;
  finishIfDone(m);
  return { ok: true, move, match: m };
}

/** Replay a list of cells from a fresh match (server-authoritative verification). */
export function replayMoves(opts, cells) {
  const m = createMatch(opts);
  const moves = [];
  for (const cell of cells) {
    const res = applyMove(m, cell);
    if (!res.ok) return { ok: false, error: res.error, match: m, moves };
    moves.push(res.move);
  }
  return { ok: true, match: m, moves };
}

// ---------------- Tactical bot ----------------

function evaluate(m, me) {
  const t = territory(m);
  const mine = me === CORAL ? t.coral : t.cobalt;
  const theirs = me === CORAL ? t.cobalt : t.coral;
  let anchorsMine = 0;
  let anchorsTheirs = 0;
  let center = 0;
  for (let i = 0; i < CELLS; i++) {
    if (m.anchor[i] === me) anchorsMine++;
    else if (m.anchor[i] !== 0) anchorsTheirs++;
    if (m.owner[i] === me) {
      const r = Math.floor(i / SIZE);
      const c = i % SIZE;
      center += 4 - (Math.abs(r - 4) + Math.abs(c - 4)) * 0.5;
    }
  }
  let score = (mine - theirs) * 10 + (anchorsMine - anchorsTheirs) * 0.6 + center * 0.15;
  if (m.over) {
    if (m.winner === me) score += 1000;
    else if (m.winner === other(me)) score -= 1000;
  }
  return score;
}

/** Deterministic 2-ply tactical bot: maximise own territory swing, minimise the opponent's best reply. */
export function botChooseMove(m, { depth = 2 } = {}) {
  const me = m.turn;
  const moves = legalMoves(m);
  if (moves.length === 0) return null;
  let best = null;
  let bestScore = -Infinity;
  const rng = mulberry32(hashString("bot|" + m.owner.join("") + "|" + m.anchor.join("") + "|" + m.turnCount));
  for (const cell of moves) {
    const sim = cloneMatch(m);
    applyMove(sim, cell);
    let score;
    if (sim.over || depth <= 1) {
      score = evaluate(sim, me);
    } else {
      let worst = Infinity;
      const replies = legalMoves(sim);
      // prune reply candidates to keep the browser snappy: sample by immediate gain
      const ranked = replies.map((rc) => {
        const s2 = cloneMatch(sim);
        applyMove(s2, rc);
        return { rc, v: evaluate(s2, other(me)) };
      }).sort((a, b) => b.v - a.v).slice(0, 18);
      for (const { rc } of ranked) {
        const s2 = cloneMatch(sim);
        applyMove(s2, rc);
        const v = evaluate(s2, me);
        if (v < worst) worst = v;
      }
      score = ranked.length ? worst : evaluate(sim, me);
    }
    score += rng() * 0.001;
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = cell;
    }
  }
  return best;
}

// ---------------- Share card ----------------

export function shareGridRows(m) {
  const glyph = { 0: "⬛", 1: "🟥", 2: "🟦", 3: "⬜" };
  const rows = [];
  for (let r = 0; r < SIZE; r++) {
    let line = "";
    for (let c = 0; c < SIZE; c++) line += glyph[m.owner[idx(r, c)]];
    rows.push(line);
  }
  return rows;
}

export function buildShareCard(m, { streak = 0, formatShareCard = null } = {}) {
  const t = territory(m);
  const result = !m.over ? "IN PLAY" : m.winner === 0 ? "DRAW" : playerName(m.winner) + " WINS";
  const title = m.mode === "daily" ? "DUELGRID DAILY ARENA" : "DUELGRID";
  const header = title + (m.date ? " " + m.date : "");
  const stats = result + " | 🟥 " + t.coralPct + "% 🟦 " + t.cobaltPct + "% | TURNS " + m.turnCount + "/" + MAX_TURNS + (streak > 0 ? " | STREAK " + streak + "d" : "");
  if (formatShareCard) {
    return [header, stats, ...shareGridRows(m)].join("\n");
  }
  return [header, stats, ...shareGridRows(m)].join("\n");
}

export function publicState(m) {
  return {
    mode: m.mode,
    date: m.date,
    owner: m.owner.slice(),
    anchor: m.anchor.slice(),
    pylons: m.pylons.slice(),
    turn: m.turn,
    turnCount: m.turnCount,
    maxTurns: MAX_TURNS,
    history: m.history.map((h) => ({ ...h })),
    over: m.over,
    winner: m.winner,
    territory: territory(m),
    lastMove: m.lastMove
      ? { n: m.lastMove.n, player: m.lastMove.player, cell: m.lastMove.cell, captured: m.lastMove.captured.slice(), waves: m.lastMove.waves, gain: m.lastMove.gain }
      : null
  };
}

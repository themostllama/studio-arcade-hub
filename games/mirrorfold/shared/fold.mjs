// MirrorFold rules engine + reverse-unfold generator.
// Isomorphic: served to the browser at /shared/fold.mjs and imported by the server/tests.
// Rules-based and deterministic: seeded PRNG only, zero AI.

export const PALETTE = {
  washi: "#f4efe4",
  sumi: "#181a1d",
  vermilion: "#d63628",
  indigo: "#274c77"
};

export function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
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

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}
function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

// ---------- State ----------

export function createState(sheet) {
  return {
    n: sheet.n,
    rect: { ...sheet.startRect },
    ink: sheet.ink.map((row) => row.slice()),
    folds: []
  };
}

export function cloneState(s) {
  return { n: s.n, rect: { ...s.rect }, ink: s.ink.map((r) => r.slice()), folds: s.folds.map((f) => ({ ...f })) };
}

export function inRect(rect, x, y) {
  return x >= rect.x0 && x < rect.x1 && y >= rect.y0 && y < rect.y1;
}

/**
 * Fold descriptor: { axis: "v" | "h", line: k, side: "lo" | "hi" }
 *  - axis "v": vertical crease between columns k-1 and k (k in 1..n-1). "lo" folds the left part over to the right.
 *  - axis "h": horizontal crease between rows k-1 and k. "lo" folds the top part over to the bottom.
 * The folded flap must land entirely on the part that stays.
 */
export function foldGeometry(rect, fold) {
  const { axis, line: k, side } = fold;
  if (axis === "v") {
    if (!(k > rect.x0 && k < rect.x1)) return null;
    if (side === "lo") {
      const w = k - rect.x0;
      if (w > rect.x1 - k) return null;
      return { flap: { x0: rect.x0, x1: k, y0: rect.y0, y1: rect.y1 }, next: { ...rect, x0: k }, w };
    }
    const w = rect.x1 - k;
    if (w > k - rect.x0) return null;
    return { flap: { x0: k, x1: rect.x1, y0: rect.y0, y1: rect.y1 }, next: { ...rect, x1: k }, w };
  }
  if (axis === "h") {
    if (!(k > rect.y0 && k < rect.y1)) return null;
    if (side === "lo") {
      const w = k - rect.y0;
      if (w > rect.y1 - k) return null;
      return { flap: { x0: rect.x0, x1: rect.x1, y0: rect.y0, y1: k }, next: { ...rect, y0: k }, w };
    }
    const w = rect.y1 - k;
    if (w > k - rect.y0) return null;
    return { flap: { x0: rect.x0, x1: rect.x1, y0: k, y1: rect.y1 }, next: { ...rect, y1: k }, w };
  }
  return null;
}

export function mirrorCell(fold, x, y) {
  if (fold.axis === "v") return [2 * fold.line - 1 - x, y];
  return [x, 2 * fold.line - 1 - y];
}

export function legalFolds(state) {
  const out = [];
  const r = state.rect;
  for (let k = r.x0 + 1; k < r.x1; k++) {
    for (const side of ["lo", "hi"]) {
      const f = { axis: "v", line: k, side };
      if (foldGeometry(r, f)) out.push(f);
    }
  }
  for (let k = r.y0 + 1; k < r.y1; k++) {
    for (const side of ["lo", "hi"]) {
      const f = { axis: "h", line: k, side };
      if (foldGeometry(r, f)) out.push(f);
    }
  }
  return out;
}

/** Apply a fold in place. Returns { ok, transfers:[{from:[x,y],to:[x,y],count}], flap } */
export function applyFold(state, fold) {
  const g = foldGeometry(state.rect, fold);
  if (!g) return { ok: false, reason: "illegal fold" };
  const transfers = [];
  for (let y = g.flap.y0; y < g.flap.y1; y++) {
    for (let x = g.flap.x0; x < g.flap.x1; x++) {
      const c = state.ink[y][x];
      if (c > 0) {
        const [mx, my] = mirrorCell(fold, x, y);
        state.ink[my][mx] += c;
        state.ink[y][x] = 0;
        transfers.push({ from: [x, y], to: [mx, my], count: c });
      }
    }
  }
  state.rect = g.next;
  state.folds.push({ axis: fold.axis, line: fold.line, side: fold.side });
  return { ok: true, transfers, flap: g.flap };
}

export function targetSet(sheet) {
  const set = new Set();
  for (let y = 0; y < sheet.n; y++) for (let x = 0; x < sheet.n; x++) if (sheet.targets[y][x]) set.add(x + "," + y);
  return set;
}

/** Solved when the inked cells on the remaining paper are exactly the target sockets. */
export function evaluate(sheet, state) {
  const targets = targetSet(sheet);
  let inked = 0;
  let matched = 0;
  let stray = 0;
  const r = state.rect;
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      if (state.ink[y][x] > 0) {
        inked++;
        if (targets.has(x + "," + y)) matched++;
        else stray++;
      }
    }
  }
  const solved = matched === targets.size && stray === 0;
  return { solved, matched, stray, inked, targets: targets.size, missing: targets.size - matched };
}

export function replay(sheet, folds) {
  const s = createState(sheet);
  const steps = [];
  for (const f of folds) {
    const res = applyFold(s, f);
    if (!res.ok) return { ok: false, state: s, steps, reason: res.reason };
    steps.push(evaluate(sheet, s));
  }
  return { ok: true, state: s, steps, eval: evaluate(sheet, s) };
}

export function starsFor(folds, par) {
  if (folds <= par) return 3;
  if (folds <= par + 2) return 2;
  return 1;
}

export function scoreFor(sheet, folds, hints = 0) {
  const base = 1000 + sheet.par * 150;
  const over = Math.max(0, folds - sheet.par);
  return Math.max(100, base - over * 120 - hints * 200);
}

// ---------- Reverse-unfold generator ----------

function rectLegalFolds(rect) {
  const out = [];
  for (let k = rect.x0 + 1; k < rect.x1; k++) for (const side of ["lo", "hi"]) {
    const f = { axis: "v", line: k, side };
    if (foldGeometry(rect, f)) out.push(f);
  }
  for (let k = rect.y0 + 1; k < rect.y1; k++) for (const side of ["lo", "hi"]) {
    const f = { axis: "h", line: k, side };
    if (foldGeometry(rect, f)) out.push(f);
  }
  return out;
}

/**
 * Build one sheet.
 * 1. Plan: start from the full n x n square and apply K seeded legal folds; record them.
 *    The resulting rectangle is the solved "packet".
 * 2. Solve: put ink exactly on the target sockets inside the packet.
 * 3. Reverse-unfold: walk the planned folds backwards, reopening each flap and pulling some
 *    ink outward across the crease onto it, until the paper is the full square again.
 * Replaying the planned folds forward re-folds every flap, carrying the pulled ink back
 * onto its mirror, so the planned folds are an exact verified solution of length K.
 */
export function generateSheet({ n, k, seed, targets: targetCount, name = "", id = 0, mode = "campaign" }) {
  const baseSeed = typeof seed === "number" ? seed >>> 0 : hashString(seed);
  for (let attempt = 0; attempt < 600; attempt++) {
    const rng = mulberry32((baseSeed + Math.imul(attempt + 1, 0x9e3779b1)) >>> 0);

    // 1. Plan folds from the full sheet.
    let rect = { x0: 0, x1: n, y0: 0, y1: n };
    const plan = [];
    const rects = [{ ...rect }];
    let planOk = true;
    for (let i = 0; i < k; i++) {
      let cands = rectLegalFolds(rect);
      // Keep the packet from collapsing below 2 cells on a side unless late.
      const roomy = cands.filter((f) => {
        const g = foldGeometry(rect, f);
        return g.next.x1 - g.next.x0 >= 2 && g.next.y1 - g.next.y0 >= 2;
      });
      if (roomy.length) cands = roomy;
      // Prefer alternating axes a little for variety.
      if (plan.length && rng() < 0.6) {
        const other = cands.filter((f) => f.axis !== plan[plan.length - 1].axis);
        if (other.length) cands = other;
      }
      if (!cands.length) { planOk = false; break; }
      // Prefer narrower flaps early so the sheet keeps structure; allow halves.
      const f = pick(rng, cands);
      plan.push(f);
      rect = foldGeometry(rect, f).next;
      rects.push({ ...rect });
    }
    if (!planOk) continue;
    const core = { ...rect };

    // 2. Solved packet.
    const ink = Array.from({ length: n }, () => new Array(n).fill(0));
    const targets = Array.from({ length: n }, () => new Array(n).fill(false));
    const cells = [];
    for (let y = core.y0; y < core.y1; y++) for (let x = core.x0; x < core.x1; x++) cells.push([x, y]);
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    const tCount = Math.max(1, Math.min(targetCount, cells.length));
    for (let i = 0; i < tCount; i++) {
      const [x, y] = cells[i];
      targets[y][x] = true;
      ink[y][x] = 1;
    }

    // 3. Reverse-unfold.
    let movedAll = true;
    const unfoldInfo = [];
    for (let i = k - 1; i >= 0; i--) {
      const f = plan[i];
      const before = rects[i]; // outline before this fold == after this unfold
      const g = foldGeometry(before, f);
      const flap = g.flap;
      const movable = [];
      for (let y = flap.y0; y < flap.y1; y++) {
        for (let x = flap.x0; x < flap.x1; x++) {
          const [mx, my] = mirrorCell(f, x, y);
          if (ink[my][mx] > 0) movable.push([x, y, mx, my]);
        }
      }
      let moved = 0;
      for (const [x, y, mx, my] of movable) {
        const a = ink[my][mx];
        let pull;
        if (a >= 2) pull = rng() < 0.55 ? a : a - 1;
        else pull = rng() < 0.8 ? 1 : 0;
        if (pull > 0) {
          ink[y][x] += pull;
          ink[my][mx] -= pull;
          moved += pull;
        }
      }
      if (moved === 0 && movable.length) {
        const [x, y, mx, my] = pick(rng, movable);
        ink[y][x] += 1;
        ink[my][mx] -= 1;
        moved = 1;
      }
      if (moved === 0) movedAll = false;
      unfoldInfo.push({ ...f, moved });
    }
    if (!movedAll) continue;

    const sheet = {
      id,
      mode,
      name,
      n,
      seed: String(seed),
      startRect: { x0: 0, x1: n, y0: 0, y1: n },
      core,
      ink,
      targets,
      par: plan.length,
      solution: plan.map((f) => ({ ...f }))
    };
    const start = createState(sheet);
    if (evaluate(sheet, start).solved) continue;
    const rep = replay(sheet, sheet.solution);
    if (!rep.ok || !rep.eval.solved) continue;
    if (rep.steps.slice(0, -1).some((e) => e.solved)) continue;
    return sheet;
  }
  throw new Error("MirrorFold generator failed for seed " + seed);
}

// ---------- Modes ----------

const CAMPAIGN_SPECS = [
  { id: 1, name: "First Crease", n: 4, k: 1, targets: 2, teaches: "Drag across a crease to fold; ink mirrors across it." },
  { id: 2, name: "Half Moon", n: 4, k: 2, targets: 2, teaches: "Two folds, one after the other." },
  { id: 3, name: "Corner Pocket", n: 5, k: 2, targets: 3, teaches: "Vertical then horizontal creases." },
  { id: 4, name: "Stacked Mulberry", n: 5, k: 3, targets: 3, teaches: "Ink can stack; watch the count." },
  { id: 5, name: "Indigo Lattice", n: 6, k: 3, targets: 3, teaches: "Pick which half folds over." },
  { id: 6, name: "Four Winds", n: 6, k: 4, targets: 4, teaches: "Folds from all four edges." },
  { id: 7, name: "Cranes at Dusk", n: 7, k: 5, targets: 4, teaches: "Long reverse chains." },
  { id: 8, name: "Master Hanko", n: 8, k: 6, targets: 5, teaches: "The full sheet, six creases deep." }
];

export const CAMPAIGN = CAMPAIGN_SPECS.map((s) => ({ ...s, par: s.k }));

export function getCampaignSheet(id) {
  const spec = CAMPAIGN_SPECS.find((s) => s.id === Number(id));
  if (!spec) return null;
  return generateSheet({ n: spec.n, k: spec.k, seed: "mirrorfold-campaign-" + spec.id, targets: spec.targets, name: spec.name, id: spec.id, mode: "campaign" });
}

export function dailyParams(dateStr) {
  const rng = mulberry32(hashString("mirrorfold-daily|" + dateStr));
  const n = 5 + Math.floor(rng() * 3); // 5..7
  const k = 3 + Math.floor(rng() * 3); // 3..5
  const targets = 3 + Math.floor(rng() * 2);
  return { n, k, targets };
}

export function getDailySheet(dateStr) {
  const p = dailyParams(dateStr);
  const sheet = generateSheet({ n: p.n, k: p.k, seed: "mirrorfold-daily-" + dateStr, targets: p.targets, name: "Daily Crease " + dateStr, id: 0, mode: "daily" });
  sheet.date = dateStr;
  return sheet;
}

export function endlessParams(round) {
  const r = Math.max(1, Math.floor(round));
  const n = Math.min(8, 4 + Math.floor((r - 1) / 2));
  const k = Math.min(7, 1 + Math.floor((r + 1) / 2));
  const targets = Math.min(5, 2 + Math.floor((r - 1) / 3));
  return { n, k, targets };
}

export function getEndlessSheet(round, seed = "fold") {
  const r = Math.max(1, Math.floor(round));
  const p = endlessParams(r);
  const sheet = generateSheet({ n: p.n, k: p.k, seed: "mirrorfold-endless-" + seed + "-" + r, targets: p.targets, name: "Endless Fold " + r, id: r, mode: "endless" });
  sheet.round = r;
  return sheet;
}

export function buildDailyShareCard(dateStr, { folds, par, hints = 0 }) {
  const stars = starsFor(folds, par);
  const row = "▰".repeat(Math.min(folds, 12)) + (folds > par ? " ◇" + (folds - par) : "");
  return [
    "MirrorFold · Daily Crease " + dateStr,
    "Folds " + folds + " / Par " + par + "  " + "★".repeat(stars) + "☆".repeat(3 - stars),
    row + (hints ? "  (hint ×" + hints + ")" : ""),
    "Reverse-unfold origami · rules-based daily sheet"
  ].join("\n");
}

export function foldLabel(f) {
  const dir = f.axis === "v" ? (f.side === "lo" ? "left→right" : "right→left") : (f.side === "lo" ? "top→bottom" : "bottom→top");
  return (f.axis === "v" ? "V" : "H") + f.line + " " + dir;
}

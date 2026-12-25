// SliceForge isomorphic geometry core — polygon area, half-plane clipping, cuts, accuracy, slabs.
// Zero dependencies. Served to the browser at /shared/geometry.mjs and imported by Node tests.

export const STAR_THRESHOLDS = Object.freeze({ three: 99.0, two: 97.0, one: 93.0 });
export const EPS = 1e-9;

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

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

const P = (x, y) => ({ x, y });
const clonePoly = (poly) => poly.map((p) => P(p.x, p.y));

export function signedArea(poly) {
  let s = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export function polygonArea(poly) {
  return Math.abs(signedArea(poly));
}

export function centroid(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % n];
    const f = p.x * q.y - q.x * p.y;
    a += f;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) < 1e-12) {
    const m = poly.reduce((acc, p) => ({ x: acc.x + p.x / poly.length, y: acc.y + p.y / poly.length }), { x: 0, y: 0 });
    return m;
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function bounds(poly) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function ensureCCW(poly) {
  const c = clonePoly(poly);
  return signedArea(c) < 0 ? c.reverse() : c;
}

export function sideOf(line, p) {
  return (line.b.x - line.a.x) * (p.y - line.a.y) - (line.b.y - line.a.y) * (p.x - line.a.x);
}

function intersectSegmentLine(p, q, line) {
  const sp = sideOf(line, p);
  const sq = sideOf(line, q);
  const d = sp - sq;
  if (Math.abs(d) < 1e-15) return P(q.x, q.y);
  const t = sp / d;
  return P(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
}

function dedupe(poly) {
  const out = [];
  for (const p of poly) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 1e-9) out.push(p);
  }
  while (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= 1e-9) out.pop();
  return out;
}

// Sutherland–Hodgman against a half-plane (convex clip region), valid for concave subjects.
export function clipHalfPlane(poly, line, keepPositive) {
  const out = [];
  const n = poly.length;
  if (n < 3) return [];
  const inside = (p) => (keepPositive ? sideOf(line, p) >= -1e-12 : sideOf(line, p) <= 1e-12);
  for (let i = 0; i < n; i++) {
    const cur = poly[i];
    const prev = poly[(i + n - 1) % n];
    const curIn = inside(cur);
    const prevIn = inside(prev);
    if (curIn) {
      if (!prevIn) out.push(intersectSegmentLine(prev, cur, line));
      out.push(P(cur.x, cur.y));
    } else if (prevIn) {
      out.push(intersectSegmentLine(prev, cur, line));
    }
  }
  return dedupe(out);
}

export function normalizeLine(line) {
  const a = line.a || { x: line.ax, y: line.ay };
  const b = line.b || { x: line.bx, y: line.by };
  return { a: P(Number(a.x), Number(a.y)), b: P(Number(b.x), Number(b.y)) };
}

export function lineLength(line) {
  return Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
}

// Split one piece by an infinite line. Returns [piece] if the line does not cross its interior.
export function splitPiece(piece, line, minArea = 1e-7) {
  const pos = clipHalfPlane(piece, line, true);
  const neg = clipHalfPlane(piece, line, false);
  const ap = polygonArea(pos);
  const an = polygonArea(neg);
  if (ap <= minArea || an <= minArea || pos.length < 3 || neg.length < 3) return { pieces: [piece], split: false };
  return { pieces: [pos, neg], split: true, pos, neg };
}

// Apply a cut to every current piece the line crosses.
export function applyCut(pieces, rawLine) {
  const line = normalizeLine(rawLine);
  if (!(lineLength(line) > 1e-6)) return { pieces, splitCount: 0 };
  const out = [];
  let splitCount = 0;
  for (const piece of pieces) {
    const r = splitPiece(piece, line);
    if (r.split) splitCount++;
    out.push(...r.pieces);
  }
  return { pieces: out, splitCount };
}

export function applyCuts(slabPoly, cuts) {
  let pieces = [ensureCCW(slabPoly)];
  let valid = 0;
  for (const c of cuts) {
    const r = applyCut(pieces, c);
    if (r.splitCount > 0) valid++;
    pieces = r.pieces;
  }
  return { pieces, validCuts: valid };
}

// Segment of the infinite line inside a convex-or-concave polygon: returns extreme intersection points.
export function lineChord(poly, line) {
  const pts = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % n];
    const sp = sideOf(line, p);
    const sq = sideOf(line, q);
    if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0) || Math.abs(sp) < 1e-12) pts.push(Math.abs(sp) < 1e-12 ? P(p.x, p.y) : intersectSegmentLine(p, q, line));
  }
  if (pts.length < 2) return null;
  const dx = line.b.x - line.a.x, dy = line.b.y - line.a.y;
  pts.sort((u, v) => (u.x * dx + u.y * dy) - (v.x * dx + v.y * dy));
  return [pts[0], pts[pts.length - 1]];
}

export function starsFor(accuracy) {
  if (accuracy >= STAR_THRESHOLDS.three) return 3;
  if (accuracy >= STAR_THRESHOLDS.two) return 2;
  if (accuracy >= STAR_THRESHOLDS.one) return 1;
  return 0;
}

export function targetFractions(goal) {
  if (goal.type === "halves") return [0.5, 0.5];
  if (goal.type === "thirds") return [1 / 3, 2 / 3];
  if (goal.type === "trisect") return [1 / 3, 1 / 3, 1 / 3];
  if (goal.type === "ratio") {
    const [p, q] = goal.ratio;
    return [p / (p + q), q / (p + q)];
  }
  throw new Error("Unknown goal " + goal.type);
}

export function cutsRequired(goal) {
  return goal.type === "trisect" ? 2 : 1;
}

export function goalLabel(goal) {
  if (goal.type === "halves") return "EQUAL HALVES · 50 / 50";
  if (goal.type === "thirds") return "CUT ONE THIRD · 33.3 / 66.7";
  if (goal.type === "trisect") return "THREE EQUAL PIECES · 2 CUTS";
  if (goal.type === "ratio") return "RATIO " + goal.ratio[0] + " : " + goal.ratio[1] + " · " + (100 * goal.ratio[0] / (goal.ratio[0] + goal.ratio[1])).toFixed(1) + " / " + (100 * goal.ratio[1] / (goal.ratio[0] + goal.ratio[1])).toFixed(1);
  return "";
}

// Accuracy: 100 * (1 - total-variation distance between sorted piece fractions and sorted targets).
export function evaluatePieces(pieces, goal) {
  const targets = targetFractions(goal).slice().sort((a, b) => a - b);
  const total = pieces.reduce((s, p) => s + polygonArea(p), 0);
  const fracs = pieces.map((p) => polygonArea(p) / total).sort((a, b) => a - b);
  let tv;
  if (fracs.length === targets.length) {
    tv = 0;
    for (let i = 0; i < fracs.length; i++) tv += Math.abs(fracs[i] - targets[i]);
    tv /= 2;
  } else {
    // Wrong piece count: pair greedily is meaningless; measure distance to nearest target multiset by
    // merging the extra pieces is ambiguous, so penalize by count difference on top of a best-effort match.
    tv = Math.min(1, 0.12 * Math.abs(fracs.length - targets.length) + 0.2);
  }
  const accuracy = Math.max(0, Math.min(100, (1 - tv) * 100));
  return {
    accuracy,
    stars: starsFor(accuracy),
    fractions: fracs,
    targets,
    pieceCount: fracs.length,
    countOk: fracs.length === targets.length
  };
}

export function evaluateCuts(slab, cuts) {
  const { pieces, validCuts } = applyCuts(slab.polygon, cuts);
  const res = evaluatePieces(pieces, slab.goal);
  return { ...res, pieces, validCuts, complete: validCuts >= cutsRequired(slab.goal) };
}

// ---------- ideal cut search (hints + solvability proofs) ----------

export function lineFromNormal(theta, d, span = 400) {
  const nx = Math.cos(theta), ny = Math.sin(theta);
  const px = nx * d, py = ny * d;
  const tx = -ny, ty = nx;
  return { a: P(px - tx * span, py - ty * span), b: P(px + tx * span, py + ty * span) };
}

function projections(poly, theta) {
  const nx = Math.cos(theta), ny = Math.sin(theta);
  let lo = Infinity, hi = -Infinity;
  for (const p of poly) {
    const v = p.x * nx + p.y * ny;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

// Area on the negative side of n·x = d (the side where n·x < d), as fraction. Monotonic non-decreasing in d.
function negFraction(poly, theta, d, total) {
  const line = lineFromNormal(theta, d);
  return polygonArea(clipHalfPlane(poly, line, false)) / total;
}

export function offsetForFraction(poly, theta, fraction) {
  const total = polygonArea(poly);
  let [lo, hi] = projections(poly, theta);
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    // Negative-side area decreases as d grows (see sideOf orientation), so invert the bisection.
    if (negFraction(poly, theta, mid, total) > fraction) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// Best single cut for a 2-piece goal: sweep angles, binary-search the offset that yields the target fraction.
export function idealSingleCut(poly, goal, angleSteps = 180) {
  const targets = targetFractions(goal).slice().sort((a, b) => a - b);
  const want = targets[0];
  let best = null;
  for (let i = 0; i < angleSteps; i++) {
    const theta = (Math.PI * i) / angleSteps;
    const d = offsetForFraction(poly, theta, want);
    const line = lineFromNormal(theta, d);
    const { pieces } = applyCut([ensureCCW(poly)], line);
    const ev = evaluatePieces(pieces, goal);
    if (!best || ev.accuracy > best.accuracy) best = { line, theta, d, accuracy: ev.accuracy };
  }
  return best;
}

// Best parallel two-cut trisect: for each angle, place cuts at 1/3 and 2/3 of the swept area.
export function idealTrisect(poly, angleSteps = 180) {
  let best = null;
  const goal = { type: "trisect" };
  for (let i = 0; i < angleSteps; i++) {
    const theta = (Math.PI * i) / angleSteps;
    const d1 = offsetForFraction(poly, theta, 1 / 3);
    const d2 = offsetForFraction(poly, theta, 2 / 3);
    const cuts = [lineFromNormal(theta, d1), lineFromNormal(theta, d2)];
    const { pieces } = applyCuts(poly, cuts);
    const ev = evaluatePieces(pieces, goal);
    if (!best || ev.accuracy > best.accuracy) best = { cuts, theta, accuracy: ev.accuracy };
  }
  return best;
}

export function idealCuts(slab) {
  if (slab.goal.type === "trisect") return idealTrisect(slab.polygon).cuts;
  return [idealSingleCut(slab.polygon, slab.goal).line];
}

// ---------- slabs ----------

function regular(n, r, rot = -Math.PI / 2, cx = 50, cy = 50, sx = 1, sy = 1) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (2 * Math.PI * i) / n;
    pts.push(P(cx + Math.cos(a) * r * sx, cy + Math.sin(a) * r * sy));
  }
  return pts;
}

export const CAMPAIGN = [
  { id: 1, name: "Billet Blank", material: "steel", goal: { type: "halves" }, polygon: [P(14, 26), P(86, 26), P(86, 74), P(14, 74)] },
  { id: 2, name: "Kiritsuke Wedge", material: "steel", goal: { type: "halves" }, polygon: [P(12, 78), P(88, 70), P(62, 18)] },
  { id: 3, name: "Tempered Trapezoid", material: "glass", goal: { type: "halves" }, polygon: [P(10, 76), P(90, 76), P(70, 22), P(30, 22)] },
  { id: 4, name: "Pentagon Plate", material: "steel", goal: { type: "thirds" }, polygon: regular(5, 38, -Math.PI / 2, 50, 52) },
  { id: 5, name: "L-Bracket Offcut", material: "steel", goal: { type: "halves" }, polygon: [P(16, 14), P(48, 14), P(48, 52), P(86, 52), P(86, 86), P(16, 86)] },
  { id: 6, name: "Hex Pane", material: "glass", goal: { type: "ratio", ratio: [1, 3] }, polygon: regular(6, 40, 0, 50, 50, 1.08, 0.95) },
  { id: 7, name: "Chevron Guard", material: "steel", goal: { type: "thirds" }, polygon: [P(10, 30), P(50, 14), P(90, 30), P(90, 58), P(50, 42), P(10, 58)] },
  { id: 8, name: "Damascus Octagon", material: "steel", goal: { type: "trisect" }, polygon: regular(8, 40, Math.PI / 8, 50, 50, 1.05, 0.95) }
].map((s) => ({ ...s, key: "campaign:" + s.id, polygon: ensureCCW(s.polygon) }));

export function getCampaignSlab(id) {
  const n = Math.floor(Number(id));
  const s = CAMPAIGN.find((c) => c.id === n);
  return s ? { ...s, polygon: clonePoly(s.polygon), mode: "campaign" } : null;
}

function jitterPoly(poly, rng, amount) {
  const c = centroid(poly);
  return poly.map((p) => {
    const k = 1 + (rng() * 2 - 1) * amount;
    return P(c.x + (p.x - c.x) * k, c.y + (p.y - c.y) * k);
  });
}

function rotatePoly(poly, ang) {
  const c = centroid(poly);
  const cs = Math.cos(ang), sn = Math.sin(ang);
  return poly.map((p) => P(c.x + (p.x - c.x) * cs - (p.y - c.y) * sn, c.y + (p.x - c.x) * sn + (p.y - c.y) * cs));
}

function fitPoly(poly) {
  const b = bounds(poly);
  const w = b.maxX - b.minX, h = b.maxY - b.minY;
  const s = Math.min(80 / w, 72 / h);
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  return poly.map((p) => P(50 + (p.x - cx) * s, 50 + (p.y - cy) * s));
}

const DAILY_GOALS = [
  { type: "halves" },
  { type: "thirds" },
  { type: "ratio", ratio: [1, 3] },
  { type: "ratio", ratio: [2, 3] },
  { type: "trisect" },
  { type: "ratio", ratio: [1, 4] }
];

function makeSlab({ seed, goal, key, name, mode, difficulty }) {
  const rng = mulberry32(seed);
  const baseIdx = Math.floor(rng() * CAMPAIGN.length);
  const base = CAMPAIGN[baseIdx];
  let poly = rotatePoly(base.polygon, rng() * Math.PI * 2);
  poly = jitterPoly(poly, rng, 0.06 + 0.1 * Math.min(1, difficulty));
  poly = fitPoly(poly);
  return {
    key,
    name,
    mode,
    material: rng() < 0.5 ? "steel" : "glass",
    goal,
    baseShape: base.name,
    polygon: ensureCCW(poly)
  };
}

export function getDailySlab(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("date must be YYYY-MM-DD");
  const seed = hashString("sliceforge-daily:" + dateStr);
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const goal = DAILY_GOALS[Math.floor(rng() * DAILY_GOALS.length)];
  return { ...makeSlab({ seed, goal, key: "daily:" + dateStr, name: "Daily Cut · " + dateStr, mode: "daily", difficulty: 0.6 }), date: dateStr };
}

export function getEndlessSlab(round = 1, seed = "forge") {
  const r = Math.max(1, Math.min(999, Math.floor(Number(round) || 1)));
  const s = hashString("sliceforge-endless:" + String(seed).slice(0, 40) + ":" + r);
  const rng = mulberry32(s ^ 0x51f15e);
  let goal;
  if (r <= 2) goal = { type: "halves" };
  else if (r <= 4) goal = rng() < 0.5 ? { type: "halves" } : { type: "thirds" };
  else {
    const pool = DAILY_GOALS;
    goal = pool[Math.floor(rng() * pool.length)];
  }
  return { ...makeSlab({ seed: s, goal, key: "endless:" + seed + ":" + r, name: "Precision Round " + r, mode: "endless", difficulty: Math.min(1, r / 10) }), round: r, seed: String(seed) };
}

export function scoreFor(accuracy, stars, cutsUsed, goal) {
  const base = Math.round(accuracy * 10);
  const eff = cutsUsed <= cutsRequired(goal) ? 50 : 0;
  return base + stars * 150 + eff;
}

export function buildDailyShareCard(dateStr, slab, accuracy, stars, streak = 0) {
  const seal = stars >= 3 ? "▰" : stars === 2 ? "▰" : "▱";
  const row = "★".repeat(stars) + "☆".repeat(3 - stars);
  return [
    "SliceForge Daily Cut · " + dateStr,
    goalLabel(slab.goal).split(" · ")[0] + " · " + accuracy.toFixed(2) + "%",
    row + "  " + seal,
    "Streak " + streak
  ].join("\n");
}

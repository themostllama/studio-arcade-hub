// RicochetLab isomorphic optical engine.
// Deterministic ray tracing for mirrors, 50/50 splitters, chromatic prisms,
// phase gates, gravity lenses, absorbers and crystal cores.
// Runs unchanged on the Node server (authority) and in the browser (animation + static fallback).

export const WORLD = { w: 1000, h: 620 };
export const COLORS = ["white", "ruby", "emerald", "gold"];
export const COLOR_HEX = { white: "#f4f7fb", ruby: "#ff2e55", emerald: "#10f5a0", gold: "#ffcf40" };

const EPS = 0.05;
const MAX_EVENTS = 220;
const MAX_DIST = 9000;
const MIN_ENERGY = 0.1;

export function normAngle(a) {
  let x = a % 180;
  if (x < 0) x += 180;
  return Math.round(x * 1000) / 1000;
}
export function normDeg(a) {
  let x = a % 360;
  if (x < 0) x += 360;
  return Math.round(x * 1000) / 1000;
}
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

function dirOf(angleDeg) {
  return { x: Math.cos(rad(angleDeg)), y: Math.sin(rad(angleDeg)) };
}
function rotate(d, angleDeg) {
  const c = Math.cos(rad(angleDeg));
  const s = Math.sin(rad(angleDeg));
  return { x: d.x * c - d.y * s, y: d.x * s + d.y * c };
}
function reflect(d, nx, ny) {
  const dot = d.x * nx + d.y * ny;
  return { x: d.x - 2 * dot * nx, y: d.y - 2 * dot * ny };
}

// ---------- geometry ----------
function segEnds(el) {
  const h = (el.len || 80) / 2;
  const d = dirOf(el.angle || 0);
  return { ax: el.x - d.x * h, ay: el.y - d.y * h, bx: el.x + d.x * h, by: el.y + d.y * h };
}

function raySegment(ox, oy, dx, dy, el) {
  const { ax, ay, bx, by } = segEnds(el);
  const sx = bx - ax;
  const sy = by - ay;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((ax - ox) * sy - (ay - oy) * sx) / denom;
  const u = ((ax - ox) * dy - (ay - oy) * dx) / denom;
  if (t <= EPS || u < -1e-9 || u > 1 + 1e-9) return null;
  return t;
}

function rayCircle(ox, oy, dx, dy, cx, cy, r, insideOk) {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = fx * dx + fy * dy;
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t1 = -b - sq;
  const t2 = -b + sq;
  if (t1 > EPS) return { t: t1, enter: true };
  if (insideOk && t2 > EPS && c < 0) return { t: t2, enter: false };
  if (t2 > EPS && c >= 0) return null;
  return null;
}

function rayRect(ox, oy, dx, dy, el) {
  const minx = el.x - el.w / 2, maxx = el.x + el.w / 2;
  const miny = el.y - el.h / 2, maxy = el.y + el.h / 2;
  let tmin = -Infinity, tmax = Infinity;
  if (Math.abs(dx) < 1e-12) {
    if (ox < minx || ox > maxx) return null;
  } else {
    let t1 = (minx - ox) / dx, t2 = (maxx - ox) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  }
  if (Math.abs(dy) < 1e-12) {
    if (oy < miny || oy > maxy) return null;
  } else {
    let t1 = (miny - oy) / dy, t2 = (maxy - oy) / dy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
  }
  if (tmax < tmin) return null;
  if (tmin > EPS) return tmin;
  if (tmax > EPS) return null; // started inside; ignore
  return null;
}

function rayBounds(ox, oy, dx, dy) {
  let best = Infinity;
  if (dx > 1e-12) best = Math.min(best, (WORLD.w - ox) / dx);
  if (dx < -1e-12) best = Math.min(best, (0 - ox) / dx);
  if (dy > 1e-12) best = Math.min(best, (WORLD.h - oy) / dy);
  if (dy < -1e-12) best = Math.min(best, (0 - oy) / dy);
  return best > EPS ? best : EPS;
}

function prismVerts(p) {
  const r = p.r || 34;
  const rot = p.rot || 0;
  const v = [];
  for (let i = 0; i < 3; i++) {
    const a = rad(-90 + rot + i * 120);
    v.push({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r });
  }
  return v;
}

function rayPrism(ox, oy, dx, dy, p) {
  const v = prismVerts(p);
  let best = null;
  for (let i = 0; i < 3; i++) {
    const a = v[i], b = v[(i + 1) % 3];
    const t = raySegment(ox, oy, dx, dy, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, len: Math.hypot(b.x - a.x, b.y - a.y), angle: deg(Math.atan2(b.y - a.y, b.x - a.x)) });
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

// ---------- chamber helpers ----------
export function cloneChamber(ch) {
  const c = JSON.parse(JSON.stringify(ch));
  for (const k of ["mirrors", "splitters", "prisms", "gates", "lenses", "blocks", "cores"]) {
    if (!Array.isArray(c[k])) c[k] = [];
  }
  return c;
}

export function initialConfig(ch) {
  const mirrors = {};
  for (const m of ch.mirrors || []) mirrors[m.id] = normAngle(m.angle);
  return { aim: normDeg(ch.emitter.angle), mirrors };
}

export function applyConfig(ch, config) {
  const c = cloneChamber(ch);
  if (config && typeof config.aim === "number" && c.emitter.adjustable) c.emitter.angle = normDeg(config.aim);
  for (const m of c.mirrors || []) {
    if (m.adjustable && config && config.mirrors && typeof config.mirrors[m.id] === "number") {
      m.angle = normAngle(config.mirrors[m.id]);
    }
  }
  return c;
}

export function countAdjustments(ch, config) {
  const init = initialConfig(ch);
  let n = 0;
  if (ch.emitter.adjustable && config && typeof config.aim === "number") {
    const d = Math.abs(normDeg(config.aim) - init.aim);
    if (Math.min(d, 360 - d) > 0.5) n++;
  }
  for (const m of ch.mirrors || []) {
    if (!m.adjustable) continue;
    const a = config && config.mirrors && typeof config.mirrors[m.id] === "number" ? normAngle(config.mirrors[m.id]) : init.mirrors[m.id];
    const d = Math.abs(a - init.mirrors[m.id]);
    if (Math.min(d, 180 - d) > 0.5) n++;
  }
  return n;
}

// ---------- tracer ----------
/**
 * Trace a full shot. Returns { segments, events, hits, cores, solved, bounces, maxChain, simultaneous, splits }
 * segments: { x1,y1,x2,y2,color,energy,dist0,dist1,kind }
 */
export function traceShot(chamber, config, opts = {}) {
  const ch = applyConfig(chamber, config);
  const previewLimit = opts.previewDist || 0;
  const segments = [];
  const events = [];
  const hits = {};
  const cores = ch.cores || [];
  for (const c of cores) hits[c.id] = null;

  const startDir = dirOf(ch.emitter.angle);
  const queue = [{
    x: ch.emitter.x + startDir.x * 26,
    y: ch.emitter.y + startDir.y * 26,
    dx: startDir.x, dy: startDir.y,
    color: ch.emitter.color || "white",
    energy: 1,
    dist: 0,
    bounces: 0,
    depth: 0
  }];
  let totalBounces = 0;
  let splits = 0;
  let processed = 0;
  let maxChain = 0;

  while (queue.length && processed < 64) {
    const ray = queue.shift();
    processed++;
    let guard = 0;
    while (ray.energy >= MIN_ENERGY && guard++ < MAX_EVENTS && ray.dist < MAX_DIST) {
      if (previewLimit && ray.dist >= previewLimit) break;
      // gravity lens integration if inside one
      const lens = (ch.lenses || []).find((l) => Math.hypot(ray.x - l.x, ray.y - l.y) < l.r - 0.01);
      if (lens) {
        const step = 3;
        // semi-implicit: bend velocity toward lens center
        const rx = lens.x - ray.x, ry = lens.y - ray.y;
        const rr = Math.hypot(rx, ry) || 1;
        const pull = (lens.strength || 1) * 0.010 * step;
        let vx = ray.dx + (rx / rr) * pull;
        let vy = ray.dy + (ry / rr) * pull;
        const vl = Math.hypot(vx, vy) || 1;
        vx /= vl; vy /= vl;
        // collide along this small step
        const hit = nearestHit(ch, ray, step + 0.001, true);
        if (hit && hit.t <= step) {
          advance(ray, hit.t);
          segments.push(seg(ray, hit.t, ray.color, ray.energy, "curve"));
          ray.x += ray.dx * hit.t; ray.y += ray.dy * hit.t; ray.dist += hit.t;
          const cont = interact(ch, ray, hit, queue, events, hits, previewLimit);
          if (cont === "bounce") { totalBounces++; ray.bounces++; maxChain = Math.max(maxChain, ray.bounces); }
          if (cont === "split") splits++;
          if (cont === "stop") break;
          continue;
        }
        segments.push({ x1: ray.x, y1: ray.y, x2: ray.x + vx * step, y2: ray.y + vy * step, color: ray.color, energy: ray.energy, dist0: ray.dist, dist1: ray.dist + step, kind: "curve" });
        ray.x += vx * step; ray.y += vy * step; ray.dist += step;
        ray.dx = vx; ray.dy = vy;
        continue;
      }

      const hit = nearestHit(ch, ray, Infinity, false);
      let t = hit ? hit.t : rayBounds(ray.x, ray.y, ray.dx, ray.dy);
      if (previewLimit) t = Math.min(t, previewLimit - ray.dist);
      if (!hit || (previewLimit && ray.dist + t >= previewLimit - 1e-6 && (!hit || hit.t > t + 1e-6))) {
        segments.push({ x1: ray.x, y1: ray.y, x2: ray.x + ray.dx * t, y2: ray.y + ray.dy * t, color: ray.color, energy: ray.energy, dist0: ray.dist, dist1: ray.dist + t, kind: hit ? "line" : "line" });
        if (!hit) events.push({ type: "wall", x: ray.x + ray.dx * t, y: ray.y + ray.dy * t, dist: ray.dist + t, color: ray.color });
        break;
      }
      segments.push({ x1: ray.x, y1: ray.y, x2: ray.x + ray.dx * hit.t, y2: ray.y + ray.dy * hit.t, color: ray.color, energy: ray.energy, dist0: ray.dist, dist1: ray.dist + hit.t, kind: "line" });
      ray.x += ray.dx * hit.t; ray.y += ray.dy * hit.t; ray.dist += hit.t;
      const cont = interact(ch, ray, hit, queue, events, hits, previewLimit);
      if (cont === "bounce") { totalBounces++; ray.bounces++; maxChain = Math.max(maxChain, ray.bounces); }
      if (cont === "split") splits++;
      if (cont === "stop") break;
    }
  }

  const hitList = cores.filter((c) => hits[c.id] !== null);
  const solved = cores.length > 0 && hitList.length === cores.length;
  // simultaneous: cores struck within a short path-distance window of each other
  let simultaneous = 0;
  const ds = hitList.map((c) => hits[c.id].dist).sort((a, b) => a - b);
  for (let i = 0; i < ds.length; i++) {
    let k = 1;
    for (let j = i + 1; j < ds.length && ds[j] - ds[i] <= 90; j++) k++;
    simultaneous = Math.max(simultaneous, k);
  }
  return {
    segments, events, hits,
    coresTotal: cores.length,
    coresHit: hitList.length,
    solved,
    bounces: totalBounces,
    maxChain,
    simultaneous: solved ? simultaneous : Math.min(simultaneous, hitList.length),
    splits
  };
}

function seg(ray, t, color, energy, kind) {
  return { x1: ray.x, y1: ray.y, x2: ray.x + ray.dx * t, y2: ray.y + ray.dy * t, color, energy, dist0: ray.dist, dist1: ray.dist + t, kind };
}
function advance() {}

function nearestHit(ch, ray, maxT, insideLens) {
  let best = null;
  const consider = (t, type, el) => {
    if (t === null || t === undefined) return;
    if (t > maxT) return;
    if (!best || t < best.t - 1e-9) best = { t, type, el };
  };
  for (const m of ch.mirrors || []) consider(raySegment(ray.x, ray.y, ray.dx, ray.dy, m), "mirror", m);
  for (const s of ch.splitters || []) consider(raySegment(ray.x, ray.y, ray.dx, ray.dy, s), "splitter", s);
  for (const g of ch.gates || []) consider(raySegment(ray.x, ray.y, ray.dx, ray.dy, g), "gate", g);
  for (const b of ch.blocks || []) consider(rayRect(ray.x, ray.y, ray.dx, ray.dy, b), "block", b);
  for (const p of ch.prisms || []) consider(rayPrism(ray.x, ray.y, ray.dx, ray.dy, p), "prism", p);
  for (const c of ch.cores || []) {
    const h = rayCircle(ray.x, ray.y, ray.dx, ray.dy, c.x, c.y, c.r || 18, false);
    if (h) consider(h.t, "core", c);
  }
  if (!insideLens) {
    for (const l of ch.lenses || []) {
      const h = rayCircle(ray.x, ray.y, ray.dx, ray.dy, l.x, l.y, l.r, false);
      if (h && h.enter) consider(h.t, "lens", l);
    }
  }
  return best;
}

function nudge(ray) {
  ray.x += ray.dx * EPS * 1.2;
  ray.y += ray.dy * EPS * 1.2;
}

function interact(ch, ray, hit, queue, events, hits) {
  const el = hit.el;
  if (hit.type === "mirror") {
    const n = dirOf((el.angle || 0) + 90);
    const r = reflect({ x: ray.dx, y: ray.dy }, n.x, n.y);
    ray.dx = r.x; ray.dy = r.y;
    nudge(ray);
    events.push({ type: "bounce", x: ray.x, y: ray.y, dist: ray.dist, color: ray.color, id: el.id });
    return "bounce";
  }
  if (hit.type === "splitter") {
    const n = dirOf((el.angle || 0) + 90);
    const r = reflect({ x: ray.dx, y: ray.dy }, n.x, n.y);
    const child = { ...ray, dx: r.x, dy: r.y, energy: ray.energy * 0.5, bounces: ray.bounces + 1, depth: ray.depth + 1 };
    nudge(child);
    queue.push(child);
    ray.energy *= 0.5;
    nudge(ray);
    events.push({ type: "split", x: ray.x, y: ray.y, dist: ray.dist, color: ray.color, id: el.id });
    return "split";
  }
  if (hit.type === "gate") {
    if (ray.color === el.color) {
      nudge(ray);
      events.push({ type: "gate-pass", x: ray.x, y: ray.y, dist: ray.dist, color: ray.color, id: el.id });
      return "pass";
    }
    events.push({ type: "gate-block", x: ray.x, y: ray.y, dist: ray.dist, color: ray.color, id: el.id });
    return "stop";
  }
  if (hit.type === "block") {
    events.push({ type: "absorb", x: ray.x, y: ray.y, dist: ray.dist, color: ray.color, id: el.id });
    return "stop";
  }
  if (hit.type === "lens") {
    nudge(ray);
    return "pass";
  }
  if (hit.type === "prism") {
    // travel to far side along current direction, then fan out
    const exit = prismExit(el, ray);
    const base = { x: ray.dx, y: ray.dy };
    const spread = el.spread || 16;
    const outDist = ray.dist + exit.travel;
    if (ray.color === "white") {
      const mk = (color, ang) => {
        const d = rotate(base, ang);
        const c = { x: exit.x + d.x * EPS * 2, y: exit.y + d.y * EPS * 2, dx: d.x, dy: d.y, color, energy: ray.energy * 0.5, dist: outDist, bounces: ray.bounces, depth: ray.depth + 1 };
        return c;
      };
      queue.push(mk("ruby", -spread));
      queue.push(mk("emerald", spread));
      const g = mk("gold", 0);
      ray.x = g.x; ray.y = g.y; ray.dx = g.dx; ray.dy = g.dy; ray.color = "gold"; ray.energy = g.energy; ray.dist = outDist;
      events.push({ type: "prism", x: exit.x, y: exit.y, dist: outDist, color: "white", id: el.id, entry: { x: ray.x, y: ray.y } });
      return "split";
    }
    const d = rotate(base, ray.color === "ruby" ? -spread * 0.4 : ray.color === "emerald" ? spread * 0.4 : 0);
    ray.x = exit.x + d.x * EPS * 2; ray.y = exit.y + d.y * EPS * 2;
    ray.dx = d.x; ray.dy = d.y; ray.dist = outDist;
    events.push({ type: "prism", x: exit.x, y: exit.y, dist: outDist, color: ray.color, id: el.id });
    return "pass";
  }
  if (hit.type === "core") {
    const accepts = !el.color || el.color === "any" || el.color === ray.color;
    if (accepts) {
      if (hits[el.id] === null || hits[el.id] === undefined) {
        hits[el.id] = { dist: ray.dist, color: ray.color };
        events.push({ type: "shatter", x: el.x, y: el.y, dist: ray.dist, color: ray.color, id: el.id });
      }
      nudge(ray);
      return "pass";
    }
    events.push({ type: "core-reject", x: ray.x, y: ray.y, dist: ray.dist, color: ray.color, id: el.id });
    nudge(ray);
    return "pass";
  }
  return "stop";
}

function prismExit(p, ray) {
  // march forward until outside triangle
  const v = prismVerts(p);
  let t = 0;
  const step = 1;
  let x = ray.x, y = ray.y;
  for (let i = 0; i < 400; i++) {
    t += step;
    x = ray.x + ray.dx * t; y = ray.y + ray.dy * t;
    if (!pointInTri(x, y, v)) break;
  }
  return { x, y, travel: t };
}
function pointInTri(px, py, v) {
  const s = (a, b, c) => (a.x - c.x) * (b.y - c.y) - (b.x - c.x) * (a.y - c.y);
  const p = { x: px, y: py };
  const d1 = s(p, v[0], v[1]), d2 = s(p, v[1], v[2]), d3 = s(p, v[2], v[0]);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

export function previewTrace(chamber, config, dist = 170) {
  return traceShot(chamber, config, { previewDist: dist });
}

// ---------- scoring ----------
export function scoreShot(chamber, config, result) {
  const adjustments = countAdjustments(chamber, config);
  const par = chamber.parAdjustments ?? 0;
  const efficiency = Math.max(0.5, 1.6 - 0.15 * Math.max(0, adjustments - par));
  const chain = 1 + 0.2 * result.maxChain;
  const simul = result.simultaneous >= 2 ? 1 + 0.35 * (result.simultaneous - 1) : 1;
  const multiplier = Math.round(efficiency * chain * simul * 100) / 100;
  const base = result.coresHit * 500 + result.bounces * 60;
  const score = result.solved ? Math.round(base * multiplier) : Math.round(result.coresHit * 120);
  let stars = 0;
  if (result.solved) {
    stars = 1;
    if (adjustments <= par + 1) stars = 2;
    if (adjustments <= par) stars = 3;
  }
  return { score, stars, multiplier, adjustments, par, efficiency: Math.round(efficiency * 100) / 100, chain: Math.round(chain * 100) / 100, simul: Math.round(simul * 100) / 100 };
}

// ---------- solver ----------
export function solveChamber(chamber, opts = {}) {
  const step = opts.mirrorStep || 15;
  const aimStep = opts.aimStep || 3;
  const mirrors = (chamber.mirrors || []).filter((m) => m.adjustable);
  const init = initialConfig(chamber);
  const mirrorChoices = mirrors.map((m) => {
    if (Array.isArray(m.solutions) && m.solutions.length) return m.solutions.map(normAngle);
    const arr = [];
    for (let a = 0; a < 180; a += step) arr.push(a);
    // include the authored solution if present
    if (typeof m.solution === "number") arr.push(normAngle(m.solution));
    arr.push(normAngle(m.angle));
    return [...new Set(arr)];
  });
  const aimChoices = [];
  if (chamber.emitter.adjustable) {
    const range = chamber.emitter.aimRange || 60;
    for (let a = -range; a <= range; a += aimStep) aimChoices.push(normDeg(chamber.emitter.angle + a));
    if (typeof chamber.emitter.solution === "number") aimChoices.push(normDeg(chamber.emitter.solution));
  } else aimChoices.push(init.aim);

  let checked = 0;
  const limit = opts.limit || 400000;
  const idx = new Array(mirrors.length).fill(0);
  while (true) {
    for (const aim of aimChoices) {
      const config = { aim, mirrors: { ...init.mirrors } };
      mirrors.forEach((m, i) => { config.mirrors[m.id] = mirrorChoices[i][idx[i]]; });
      checked++;
      const res = traceShot(chamber, config);
      if (res.solved) return { solved: true, config, result: res, checked, adjustments: countAdjustments(chamber, config) };
      if (checked >= limit) return { solved: false, checked };
    }
    let k = 0;
    while (k < mirrors.length) {
      idx[k]++;
      if (idx[k] < mirrorChoices[k].length) break;
      idx[k] = 0;
      k++;
    }
    if (k >= mirrors.length) break;
    if (mirrors.length === 0) break;
  }
  return { solved: false, checked };
}

// ---------- RNG ----------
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
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- campaign ----------
// Mirror angle helper: surface angle that reflects incoming dir into outgoing dir.
export function mirrorAngleFor(inDeg, outDeg) {
  const d = dirOf(inDeg), r = dirOf(outDeg);
  let nx = d.x - r.x, ny = d.y - r.y;
  const l = Math.hypot(nx, ny) || 1;
  nx /= l; ny /= l;
  return normAngle(deg(Math.atan2(ny, nx)) + 90);
}

export const CAMPAIGN = [
  {
    id: 1, name: "First Reflection", teaches: "mirrors",
    brief: "Rotate the mount so the bolt banks into the crystal.",
    emitter: { x: 70, y: 310, angle: 0, adjustable: false },
    mirrors: [{ id: "M1", x: 500, y: 310, len: 96, angle: 20, adjustable: true, solution: 135 }],
    cores: [{ id: "C1", x: 500, y: 110, r: 20, color: "any" }],
    parAdjustments: 1
  },
  {
    id: 2, name: "Bank Shot", teaches: "mirrors",
    brief: "Two mounts, one chain. Send the bolt up the rail and back across.",
    emitter: { x: 70, y: 500, angle: 0, adjustable: false },
    mirrors: [
      { id: "M1", x: 760, y: 500, len: 96, angle: 100, adjustable: true, solution: 135 },
      { id: "M2", x: 760, y: 140, len: 96, angle: 10, adjustable: true, solution: 45 }
    ],
    cores: [{ id: "C1", x: 260, y: 140, r: 20, color: "any" }],
    blocks: [{ id: "B1", x: 470, y: 330, w: 70, h: 150 }],
    parAdjustments: 2
  },
  {
    id: 3, name: "Split Decision", teaches: "splitters",
    brief: "A 50/50 splitter feeds two rails. Turn both relays to catch both crystals.",
    emitter: { x: 70, y: 310, angle: 0, adjustable: false },
    splitters: [{ id: "S1", x: 420, y: 310, len: 90, angle: 135 }],
    mirrors: [
      { id: "M1", x: 420, y: 120, len: 90, angle: 20, adjustable: true, solution: 135 },
      { id: "M2", x: 760, y: 310, len: 90, angle: 120, adjustable: true, solution: 45 }
    ],
    cores: [
      { id: "C1", x: 860, y: 120, r: 20, color: "any" },
      { id: "C2", x: 760, y: 520, r: 20, color: "any" }
    ],
    parAdjustments: 2
  },
  {
    id: 4, name: "Twin Rails", teaches: "splitters",
    brief: "Split the bolt, then fold the lower branch along the bottom rail.",
    emitter: { x: 70, y: 160, angle: 0, adjustable: false },
    splitters: [{ id: "S1", x: 340, y: 160, len: 90, angle: 45 }],
    mirrors: [
      { id: "M1", x: 340, y: 470, len: 90, angle: 100, adjustable: true, solution: 45 },
      { id: "M2", x: 800, y: 160, len: 90, angle: 45, adjustable: false }
    ],
    cores: [
      { id: "C1", x: 800, y: 400, r: 18, color: "any" },
      { id: "C2", x: 760, y: 470, r: 18, color: "any" }
    ],
    parAdjustments: 1
  },
  {
    id: 5, name: "Phase Lock", teaches: "phase gates",
    brief: "Only emerald passes the phase gate. Split white light, then bank emerald into its crystal.",
    emitter: { x: 70, y: 310, angle: 0, adjustable: false, color: "white" },
    prisms: [{ id: "P1", x: 300, y: 310, r: 40, spread: 18 }],
    gates: [{ id: "G1", x: 600, y: 397, len: 120, angle: 108, color: "emerald" }],
    mirrors: [{ id: "M1", x: 760, y: 449, len: 96, angle: 10, adjustable: true, solution: 60 }],
    cores: [{ id: "C1", x: 760, y: 150, r: 20, color: "emerald" }],
    parAdjustments: 1
  },
  {
    id: 6, name: "Chromatic Choir", teaches: "phase gates",
    brief: "Three wavelengths, three tuned crystals. Aim the fan and set both relays.",
    emitter: { x: 60, y: 310, angle: 0, adjustable: false, color: "white" },
    prisms: [{ id: "P1", x: 260, y: 310, r: 40, spread: 18 }],
    gates: [
      { id: "G1", x: 520, y: 225, len: 100, angle: 108, color: "ruby" },
      { id: "G2", x: 520, y: 395, len: 100, angle: 72, color: "emerald" }
    ],
    mirrors: [
      { id: "M1", x: 760, y: 147, len: 90, angle: 20, adjustable: true, solution: 54 },
      { id: "M2", x: 760, y: 473, len: 90, angle: 150, adjustable: true, solution: 126 }
    ],
    cores: [
      { id: "C1", x: 760, y: 470, r: 18, color: "ruby" },
      { id: "C2", x: 760, y: 150, r: 18, color: "emerald" },
      { id: "C3", x: 900, y: 310, r: 18, color: "gold" }
    ],
    parAdjustments: 2
  },
  {
    id: 7, name: "Gravity Well", teaches: "gravity lenses",
    brief: "The straight shot dies in the absorber. Tune the aim so the lens bends the bolt beneath it.",
    emitter: { x: 70, y: 310, angle: 0, adjustable: true, aimRange: 30 },
    lenses: [{ id: "L1", x: 420, y: 310, r: 140, strength: 0.9 }],
    blocks: [{ id: "B1", x: 680, y: 200, w: 36, h: 300 }],
    cores: [{ id: "C1", x: 880, y: 470, r: 22, color: "any" }],
    mirrors: [],
    parAdjustments: 1
  },
  {
    id: 8, name: "Full Bench", teaches: "gravity lenses",
    brief: "Splitter, prism, phase gate and gravity lens on one bench. One bolt clears every core.",
    emitter: { x: 60, y: 180, angle: 0, adjustable: false, color: "white" },
    splitters: [{ id: "S1", x: 280, y: 180, len: 86, angle: 45 }],
    prisms: [{ id: "P1", x: 520, y: 180, r: 36, spread: 18 }],
    gates: [{ id: "G1", x: 680, y: 225, len: 80, angle: 108, color: "emerald" }],
    lenses: [{ id: "L1", x: 330, y: 400, r: 110, strength: 1.0 }],
    mirrors: [
      { id: "M1", x: 760, y: 251, len: 84, angle: 15, adjustable: true, solution: 54 }
    ],
    cores: [
      { id: "C1", x: 900, y: 180, r: 18, color: "gold" },
      { id: "C2", x: 820, y: 89, r: 18, color: "ruby" },
      { id: "C3", x: 760, y: 500, r: 18, color: "emerald" },
      { id: "C4", x: 910, y: 535, r: 18, color: "any" }
    ],
    parAdjustments: 1
  }
];
export function getCampaignChamber(id) {
  const c = CAMPAIGN.find((x) => x.id === Number(id));
  if (!c) return null;
  const out = cloneChamber(c);
  const solved = solveChamber(out, { mirrorStep: 5, aimStep: 1, limit: 80000 });
  if (solved.solved) out.verifiedSolution = solved.config;
  return out;
}

// ---------- procedural ----------
// Build solvable chambers by construction along a planned polyline, then scramble adjustable mirrors.
function buildPolylineChamber(rng, opts) {
  const targetCount = opts.targets;
  const useSplitter = opts.splitter;
  const usePrism = opts.prism;
  const useLens = opts.lens;
  const mirrors = [];
  const cores = [];
  const splitters = [];
  const prisms = [];
  const gates = [];
  const lenses = [];
  const blocks = [];
  let mid = 1, cid = 1;

  const y0 = 140 + Math.floor(rng() * 340);
  const emitter = { x: 64, y: y0, angle: 0, adjustable: false, color: "white" };

  // Main rail goes right, then a vertical bank, then back or onward.
  const x1 = 300 + Math.floor(rng() * 120);
  const up = rng() < 0.5;
  const y1 = up ? 110 + Math.floor(rng() * 60) : 510 - Math.floor(rng() * 60);
  const sol1 = mirrorAngleFor(0, up ? -90 : 90);
  const start1 = normAngle(sol1 + (rng() < 0.5 ? 30 : -30) + (rng() < 0.5 ? 0 : 15));
  mirrors.push({ id: "M" + mid++, x: x1, y: y0, len: 92, angle: start1 === sol1 ? normAngle(sol1 + 45) : start1, adjustable: true, solution: sol1 });

  if (useSplitter) {
    // splitter on the vertical leg sends a branch horizontally
    const sy = Math.round((y0 + y1) / 2);
    splitters.push({ id: "S1", x: x1, y: sy, len: 84, angle: up ? 135 : 45 });
    const branchDir = 0; // to the right
    const bx = Math.min(930, x1 + 250 + Math.floor(rng() * 120));
    cores.push({ id: "C" + cid++, x: bx, y: sy, r: 18, color: "any" });
    void branchDir;
  }

  // second mirror at the end of vertical leg turns horizontal
  const x2 = Math.min(940, x1 + 280 + Math.floor(rng() * 160));
  const inDeg = up ? -90 : 90;
  const sol2 = mirrorAngleFor(inDeg, 0);
  const start2 = normAngle(sol2 + (rng() < 0.5 ? 45 : -30));
  mirrors.push({ id: "M" + mid++, x: x1, y: y1, len: 92, angle: start2 === sol2 ? normAngle(sol2 + 30) : start2, adjustable: true, solution: sol2 });

  if (usePrism) {
    const px = Math.round((x1 + x2) / 2);
    prisms.push({ id: "P1", x: px, y: y1, r: 36, spread: 16 });
    // gold continues straight; place gold core and an emerald core off-axis if room
    cores.push({ id: "C" + cid++, x: Math.min(950, x2), y: y1, r: 18, color: "gold" });
    const ey = y1 + (up ? 1 : -1) * Math.round(Math.tan(rad(16)) * (Math.min(950, x2) - px));
    if (ey > 40 && ey < 580 && targetCount >= 3) cores.push({ id: "C" + cid++, x: Math.min(950, x2), y: ey, r: 16, color: "emerald" });
  } else {
    cores.push({ id: "C" + cid++, x: x2, y: y1, r: 19, color: "any" });
  }

  // extra cores along the first horizontal rail
  if (cores.length < targetCount) {
    cores.push({ id: "C" + cid++, x: Math.round((64 + x1) / 2) + 40, y: y0, r: 17, color: "any" });
  }
  if (cores.length < targetCount && !useSplitter) {
    const sy = Math.round((y0 + y1) / 2);
    cores.push({ id: "C" + cid++, x: x1, y: sy, r: 17, color: "any" });
  }
  if (useLens) {
    // lens off the path as a visual hazard? Keep it beside the vertical leg without blocking.
    lenses.push({ id: "L1", x: Math.max(120, x1 - 170), y: Math.round((y0 + y1) / 2), r: 70, strength: 0.8 });
  }

  while (cores.length > targetCount && cores.length > 1) cores.pop();

  return {
    id: opts.id || "proc",
    name: opts.name || "Procedural Chamber",
    teaches: opts.teaches || "mixed",
    brief: opts.brief || "Clear every crystal core with one bolt.",
    emitter, mirrors, cores, splitters, prisms, gates, lenses, blocks,
    parAdjustments: mirrors.filter((m) => m.adjustable).length
  };
}

function solutionConfig(ch) {
  const config = initialConfig(ch);
  for (const m of ch.mirrors || []) if (m.adjustable && typeof m.solution === "number") config.mirrors[m.id] = normAngle(m.solution);
  if (ch.emitter.adjustable && typeof ch.emitter.solution === "number") config.aim = normDeg(ch.emitter.solution);
  return config;
}

export function generateSolvable(seedStr, opts = {}) {
  const base = hashString(String(seedStr));
  for (let attempt = 0; attempt < 40; attempt++) {
    const rng = mulberry32((base + attempt * 7919) >>> 0);
    const ch = buildPolylineChamber(rng, opts);
    ch.seed = String(seedStr);
    const sol = solutionConfig(ch);
    const res = traceShot(ch, sol);
    if (res.solved) {
      ch.verifiedSolution = sol;
      return ch;
    }
    // try solver as fallback
    const s = solveChamber(ch, { mirrorStep: 15, limit: 20000 });
    if (s.solved) {
      ch.verifiedSolution = s.config;
      return ch;
    }
  }
  // deterministic safe fallback: campaign chamber 2
  const fb = getCampaignChamber(2);
  fb.id = opts.id || "fallback";
  fb.name = opts.name || fb.name;
  fb.seed = String(seedStr);
  fb.verifiedSolution = solutionConfig(fb);
  return fb;
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function getDailyChamber(dateKey) {
  const key = /^\d{4}-\d{2}-\d{2}$/.test(dateKey || "") ? dateKey : utcDateKey();
  const dayNum = Math.floor(Date.parse(key + "T00:00:00Z") / 86400000);
  const variant = ((dayNum % 3) + 3) % 3;
  const ch = generateSolvable("daily:" + key, {
    id: "daily-" + key,
    name: "Daily Prism " + key,
    targets: 2 + variant,
    splitter: variant >= 1,
    prism: variant === 2,
    lens: false,
    brief: "Today's seeded chamber. One bolt, every core."
  });
  ch.mode = "daily";
  ch.dateKey = key;
  return ch;
}

export function getEndlessChamber(round, seed = "lab") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const targets = Math.min(5, 1 + Math.ceil(r / 2));
  const ch = generateSolvable("endless:" + seed + ":" + r, {
    id: "endless-" + r,
    name: "Endless Lab · Round " + r,
    targets,
    splitter: r >= 2,
    prism: r >= 4,
    lens: r >= 6,
    brief: "Round " + r + ". " + targets + " cores. Beat par adjustments."
  });
  ch.mode = "endless";
  ch.round = r;
  return ch;
}

export function buildDailyShareCard(dateKey, result, scoring) {
  const chain = "◆".repeat(Math.min(12, Math.max(1, result.bounces || 1)));
  const stars = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  return [
    "RicochetLab Daily Prism " + dateKey,
    stars + "  " + scoring.score + " pts",
    "Bounces " + result.bounces + " · Cores " + result.coresHit + "/" + result.coresTotal + " · Adjust " + scoring.adjustments,
    "Chain " + chain,
    "x" + scoring.multiplier.toFixed(2) + " combo"
  ].join("\n");
}

// BridgeSpan — isomorphic 2D truss physics, level generation, and truck-crossing simulation.
// Units: metres, kilonewtons. Road deck sits at y = 0; canyon floor is negative y.

export const MATERIALS = {
  deck: {
    id: "deck", label: "ROAD DECK", short: "DECK",
    ea: 30000, weight: 2.2, cost: 9, tension: 260, compression: 240, deck: true
  },
  steel: {
    id: "steel", label: "STEEL STRUT", short: "STEEL",
    ea: 42000, weight: 1.1, cost: 13, tension: 380, compression: 250
  },
  timber: {
    id: "timber", label: "TIMBER STRUT", short: "TIMBER",
    ea: 14000, weight: 0.7, cost: 6, tension: 190, compression: 120
  }
};

export const MATERIAL_ORDER = ["deck", "steel", "timber"];
export const BREAK_RATIO = 1.0;
export const MAX_STRUT_LENGTH = 7.6;
export const TRUCK_WHEELBASE = 2.4;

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

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function round2(n) { return Math.round(n * 100) / 100; }

// ---------- level construction ----------

function node(id, x, y, fixed, kind) {
  return { id, x: round2(x), y: round2(y), fixed: !!fixed, kind };
}

// Warren truss joint layout: deck joints D0..Dn on the road line, lower chord joints
// B0..B(n-1) centred under each panel. Optional mid-river pier pins the centre lower joint.
function warrenLevel(spec) {
  const { panels, spacing, depth } = spec;
  const nodes = [];
  const deckIds = [];
  for (let i = 0; i <= panels; i++) {
    const id = "D" + i;
    deckIds.push(id);
    nodes.push(node(id, i * spacing, 0, i === 0 || i === panels, "deck"));
  }
  const lowerIds = [];
  for (let i = 0; i < panels; i++) {
    const id = "B" + i;
    lowerIds.push(id);
    const pier = spec.pier && i === Math.floor((panels - 1) / 2);
    nodes.push(node(id, (i + 0.5) * spacing, -depth, pier, pier ? "pier" : "lower"));
  }
  // Above-deck joints for through-truss / arch options on wider gorges.
  const upperIds = [];
  if (spec.upper) {
    for (let i = 1; i < panels; i++) {
      const id = "U" + i;
      upperIds.push(id);
      nodes.push(node(id, i * spacing, depth * 0.85, false, "upper"));
    }
  }
  return { nodes, deckIds, lowerIds, upperIds, span: panels * spacing };
}

export function reinforcedMembers(level) {
  const ref = referenceMembers(level, { material: "steel" });
  const n = level.panels;
  if (!level.upperIds.length) return ref;
  for (let i = 1; i < n; i++) ref.push({ a: "D" + i, b: "U" + i, mat: "steel" });
  for (let i = 1; i < n - 1; i++) ref.push({ a: "U" + i, b: "U" + (i + 1), mat: "steel" });
  ref.push({ a: "D0", b: "U1", mat: "steel" });
  ref.push({ a: "D" + n, b: "U" + (n - 1), mat: "steel" });
  return ref;
}

function key(a, b) { return a < b ? a + "|" + b : b + "|" + a; }

export function referenceMembers(level, opts = {}) {
  const mat = opts.material || "steel";
  const chord = opts.chord || mat;
  const n = level.panels;
  const out = [];
  for (let i = 0; i < n; i++) out.push({ a: "D" + i, b: "D" + (i + 1), mat: "deck" });
  if (level.lowerIds.length) {
    for (let i = 0; i < n - 1; i++) out.push({ a: "B" + i, b: "B" + (i + 1), mat: chord });
    for (let i = 0; i < n; i++) {
      out.push({ a: "D" + i, b: "B" + i, mat });
      out.push({ a: "B" + i, b: "D" + (i + 1), mat });
    }
  }
  return out;
}

const CAMPAIGN_SPECS = [
  { id: 1, name: "Mill Creek Cut", brief: "A short timber crossing. Lay the amber deck, then hang a Warren truss below it.", panels: 3, spacing: 3.2, depth: 2.6, truck: 60, slack: 1.35, material: "timber" },
  { id: 2, name: "Redrock Narrows", brief: "Wider gap, heavier freight. Timber diagonals start to complain — mix in steel.", panels: 4, spacing: 3.2, depth: 2.8, truck: 80, slack: 1.3, material: "steel" },
  { id: 3, name: "Foundry Gorge", brief: "Five panels over the foundry slag pit. Keep the lower chord in steel.", panels: 5, spacing: 3.0, depth: 3.0, truck: 95, slack: 1.25, material: "steel" },
  { id: 4, name: "Pier Island", brief: "A mid-river pier pins the centre lower joint. Use it.", panels: 6, spacing: 3.0, depth: 3.0, truck: 105, slack: 1.25, material: "steel", pier: true },
  { id: 5, name: "Highline Canyon", brief: "Deep walls and through-truss joints above the deck. A long-haul rig is waiting.", panels: 6, spacing: 3.2, depth: 3.2, truck: 120, slack: 1.22, material: "steel", upper: true },
  { id: 6, name: "Continental Divide", brief: "Seven panels, the heaviest ore truck on the line. Every strut earns its budget.", panels: 7, spacing: 3.0, depth: 3.3, truck: 135, slack: 1.2, material: "steel", upper: true }
];

function finalizeLevel(base) {
  const layout = warrenLevel(base);
  const level = {
    ...base,
    nodes: layout.nodes,
    deckIds: layout.deckIds,
    lowerIds: layout.lowerIds,
    upperIds: layout.upperIds,
    span: layout.span,
    leftDeck: layout.deckIds[0],
    rightDeck: layout.deckIds[layout.deckIds.length - 1],
    maxStrut: MAX_STRUT_LENGTH
  };
  const ref = referenceMembers(level, { material: base.material });
  level.reference = ref;
  level.referenceCost = bridgeCost(level, ref);
  level.budget = Math.ceil((level.referenceCost * base.slack) / 5) * 5;
  if (base.mode === "endless" && level.upperIds.length) {
    // Later loads need a through-truss above the deck; keep that design affordable.
    level.budget = Math.max(level.budget, Math.ceil((bridgeCost(level, reinforcedMembers(level)) * 1.06) / 5) * 5);
  }
  return level;
}

export const CAMPAIGN = CAMPAIGN_SPECS.map((s) => finalizeLevel({ ...s, mode: "campaign", key: "campaign-" + s.id }));

export function getCampaignLevel(id) {
  const n = Math.floor(Number(id) || 1);
  return CAMPAIGN.find((l) => l.id === n) || null;
}

export function getDailyLevel(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateStr || "") ? dateStr : utcDateKey();
  const rng = mulberry32(hashString("bridgespan-daily-" + date));
  const panels = 4 + Math.floor(rng() * 4);
  const spacing = round2(2.9 + rng() * 0.5);
  const depth = round2(2.6 + rng() * 0.8);
  const truck = 75 + Math.floor(rng() * 50);
  const pier = rng() < 0.3 && panels % 2 === 0;
  const names = ["Surveyor's Gap", "Blueprint Basin", "Drafting Draw", "T-Square Trench", "Compass Hollow", "Plumb-Line Pass"];
  return finalizeLevel({
    id: "daily-" + date, key: "daily-" + date, mode: "daily", date,
    name: "Daily Gorge · " + names[Math.floor(rng() * names.length)],
    brief: "UTC " + date + " gorge. One shared blueprint for every engineer today.",
    panels, spacing, depth, truck, pier, upper: panels >= 6, slack: 1.25, material: "steel"
  });
}

export function getEndlessLevel(round, seed = "load") {
  const r = Math.max(1, Math.min(60, Math.floor(Number(round) || 1)));
  const rng = mulberry32(hashString("bridgespan-endless-" + seed + "-" + r));
  const panels = Math.min(7, 3 + Math.floor((r - 1) / 2) + Math.floor(rng() * 2));
  const spacing = round2(3.0 + rng() * 0.4);
  const depth = round2(2.6 + rng() * 0.7);
  const truck = 55 + r * 7 + Math.floor(rng() * 8);
  return finalizeLevel({
    id: "endless-" + r, key: "endless-" + seed + "-" + r, mode: "endless", round, seed,
    name: "Load " + String(r).padStart(2, "0") + " · " + truck + " kN rig",
    brief: "Endless Load round " + r + ". Each surviving crossing sends a heavier freight truck.",
    panels, spacing, depth, truck, upper: panels >= 6, pier: false, slack: Math.max(1.12, 1.35 - r * 0.015), material: "steel"
  });
}

export function resolveLevel({ mode, id, date, round, seed } = {}) {
  if (mode === "daily") return getDailyLevel(date);
  if (mode === "endless") return getEndlessLevel(round, seed);
  return getCampaignLevel(id || 1);
}

// ---------- build rules ----------

export function nodeMap(level) {
  const m = new Map();
  for (const n of level.nodes) m.set(n.id, n);
  return m;
}

export function memberLength(level, a, b, nm = nodeMap(level)) {
  const na = nm.get(a), nb = nm.get(b);
  return Math.hypot(nb.x - na.x, nb.y - na.y);
}

export function memberCost(level, m, nm = nodeMap(level)) {
  const mat = MATERIALS[m.mat];
  return Math.ceil(memberLength(level, m.a, m.b, nm) * mat.cost);
}

export function bridgeCost(level, members) {
  const nm = nodeMap(level);
  return members.reduce((s, m) => s + memberCost(level, m, nm), 0);
}

export function validateMember(level, m, existing = []) {
  if (!m || typeof m !== "object") return { ok: false, reason: "Malformed member" };
  if (!MATERIALS[m.mat]) return { ok: false, reason: "Unknown material" };
  const nm = nodeMap(level);
  const a = nm.get(m.a), b = nm.get(m.b);
  if (!a || !b) return { ok: false, reason: "Unknown joint" };
  if (a.id === b.id) return { ok: false, reason: "A strut needs two different joints" };
  const k = key(a.id, b.id);
  if (existing.some((e) => key(e.a, e.b) === k)) return { ok: false, reason: "Joints already connected" };
  if (m.mat === "deck") {
    const ia = level.deckIds.indexOf(a.id), ib = level.deckIds.indexOf(b.id);
    if (ia < 0 || ib < 0 || Math.abs(ia - ib) !== 1) return { ok: false, reason: "Road deck only links neighbouring deck joints" };
  } else {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > level.maxStrut + 1e-6) return { ok: false, reason: "Strut too long (max " + level.maxStrut + " m)" };
  }
  return { ok: true };
}

export function validateBridge(level, members) {
  if (!Array.isArray(members)) return { ok: false, reason: "members must be an array" };
  if (members.length > 80) return { ok: false, reason: "Too many members" };
  const placed = [];
  for (const m of members) {
    const v = validateMember(level, m, placed);
    if (!v.ok) return v;
    placed.push({ a: m.a, b: m.b, mat: m.mat });
  }
  const cost = bridgeCost(level, placed);
  if (cost > level.budget) return { ok: false, reason: "Over budget", cost };
  return { ok: true, members: placed, cost };
}

export function deckConnected(level, members) {
  const deckEdges = members.filter((m) => m.mat === "deck");
  const adj = new Map();
  for (const e of deckEdges) {
    if (!adj.has(e.a)) adj.set(e.a, []);
    if (!adj.has(e.b)) adj.set(e.b, []);
    adj.get(e.a).push(e.b);
    adj.get(e.b).push(e.a);
  }
  const seen = new Set([level.leftDeck]);
  const stack = [level.leftDeck];
  while (stack.length) {
    const cur = stack.pop();
    for (const nx of adj.get(cur) || []) if (!seen.has(nx)) { seen.add(nx); stack.push(nx); }
  }
  return seen.has(level.rightDeck);
}

// ---------- linear solver ----------

function solveLinear(K, F, n) {
  // Gaussian elimination with partial pivoting. Returns null if singular.
  const A = K.map((row, i) => { const r = Float64Array.from(row); return r; });
  const b = Float64Array.from(F);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    if (Math.abs(A[piv][col]) < 1e-9) return null;
    if (piv !== col) { const t = A[piv]; A[piv] = A[col]; A[col] = t; const tb = b[piv]; b[piv] = b[col]; b[col] = tb; }
    for (let r = col + 1; r < n; r++) {
      const f = A[r][col] / A[col][col];
      if (f === 0) continue;
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let c = r + 1; c < n; c++) s -= A[r][c] * x[c];
    x[r] = s / A[r][r];
  }
  return x;
}

export function memberCapacity(mat, force, length) {
  const m = MATERIALS[mat];
  if (force >= 0) return m.tension;
  // Slender compression members buckle sooner.
  return m.compression / (1 + Math.pow(length / 9, 2) * 0.6);
}

// Static analysis of the current structure under gravity + optional truck axle loads.
// loads: [{ x, weight }] point loads applied on the deck line.
export function analyze(level, members, loads = []) {
  const nm = nodeMap(level);
  const used = new Set();
  for (const m of members) { used.add(m.a); used.add(m.b); }
  const dofIndex = new Map();
  let nd = 0;
  for (const n of level.nodes) {
    if (!used.has(n.id) || n.fixed) continue;
    dofIndex.set(n.id, nd);
    nd += 2;
  }
  const elems = members.map((m) => {
    const a = nm.get(m.a), b = nm.get(m.b);
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    return { m, a, b, L, c: (b.x - a.x) / L, s: (b.y - a.y) / L, k: MATERIALS[m.mat].ea / L };
  });

  const disp = new Map();
  for (const n of level.nodes) disp.set(n.id, { u: 0, v: 0 });

  const F = new Float64Array(nd);
  const addLoad = (id, fx, fy) => {
    const n = nm.get(id);
    if (!n || n.fixed) return;
    const i = dofIndex.get(id);
    if (i === undefined) return;
    F[i] += fx; F[i + 1] += fy;
  };
  for (const e of elems) {
    const w = MATERIALS[e.m.mat].weight * e.L;
    addLoad(e.a.id, 0, -w / 2);
    addLoad(e.b.id, 0, -w / 2);
  }
  // Truck axles: split onto the deck segment beneath them.
  const deckSegs = elems.filter((e) => e.m.mat === "deck");
  const unsupported = [];
  for (const ld of loads) {
    let seg = deckSegs.find((e) => ld.x >= Math.min(e.a.x, e.b.x) - 1e-6 && ld.x <= Math.max(e.a.x, e.b.x) + 1e-6);
    if (!seg) { unsupported.push(ld); continue; }
    const x0 = Math.min(seg.a.x, seg.b.x), x1 = Math.max(seg.a.x, seg.b.x);
    const left = seg.a.x < seg.b.x ? seg.a : seg.b;
    const right = seg.a.x < seg.b.x ? seg.b : seg.a;
    const t = x1 > x0 ? (ld.x - x0) / (x1 - x0) : 0;
    addLoad(left.id, 0, -ld.weight * (1 - t));
    addLoad(right.id, 0, -ld.weight * t);
  }

  let stable = true;
  if (nd > 0) {
    const K = Array.from({ length: nd }, () => new Float64Array(nd));
    for (const e of elems) {
      const idx = [];
      for (const nd2 of [e.a, e.b]) {
        if (nd2.fixed || !dofIndex.has(nd2.id)) idx.push(-1, -1);
        else { const i = dofIndex.get(nd2.id); idx.push(i, i + 1); }
      }
      const { c, s, k } = e;
      const ke = [
        [c * c, c * s, -c * c, -c * s],
        [c * s, s * s, -c * s, -s * s],
        [-c * c, -c * s, c * c, c * s],
        [-c * s, -s * s, c * s, s * s]
      ];
      for (let i = 0; i < 4; i++) {
        if (idx[i] < 0) continue;
        for (let j = 0; j < 4; j++) {
          if (idx[j] < 0) continue;
          K[idx[i]][idx[j]] += k * ke[i][j];
        }
      }
    }
    const u = solveLinear(K, F, nd);
    if (!u) stable = false;
    else {
      for (const [id, i] of dofIndex) disp.set(id, { u: u[i], v: u[i + 1] });
      for (const d of disp.values()) if (!Number.isFinite(d.u) || !Number.isFinite(d.v) || Math.abs(d.v) > 3 || Math.abs(d.u) > 3) stable = false;
    }
  }

  const forces = elems.map((e) => {
    const da = disp.get(e.a.id), db = disp.get(e.b.id);
    const elong = (db.u - da.u) * e.c + (db.v - da.v) * e.s;
    const force = stable ? e.k * elong : 0;
    const cap = memberCapacity(e.m.mat, force, e.L);
    return {
      a: e.m.a, b: e.m.b, mat: e.m.mat, length: e.L,
      force, kind: force >= 0 ? "tension" : "compression",
      capacity: cap, ratio: stable ? Math.abs(force) / cap : Infinity
    };
  });

  let maxDeflection = 0;
  for (const d of disp.values()) maxDeflection = Math.max(maxDeflection, -d.v);

  return { stable, disp, forces, maxDeflection, unsupported, used };
}

// ---------- truck crossing ----------

export function truckLoads(level, truckX, weight = level.truck) {
  // truckX = front axle position. Rear axle trails by wheelbase.
  const loads = [{ x: truckX, weight: weight * 0.55 }];
  const rear = truckX - TRUCK_WHEELBASE;
  if (rear >= 0) loads.push({ x: rear, weight: weight * 0.45 });
  return loads;
}

export function simulateCrossing(level, members, opts = {}) {
  const steps = opts.steps || 48;
  const v = validateBridge(level, members);
  const built = Array.isArray(members) ? members.map((m) => ({ a: m.a, b: m.b, mat: m.mat })) : [];
  const cost = bridgeCost(level, built.filter((m) => MATERIALS[m.mat]));
  const frames = [];
  const broken = [];
  if (!v.ok && v.reason !== "Over budget") {
    return { success: false, reason: v.reason, invalid: true, frames, broken, cost, progress: 0 };
  }
  if (cost > level.budget) {
    return { success: false, reason: "Over budget", overBudget: true, frames, broken, cost, progress: 0 };
  }
  let live = built.slice();
  if (!deckConnected(level, live)) {
    return { success: false, reason: "Road deck does not connect both banks", frames, broken, cost, progress: 0 };
  }
  const nm = nodeMap(level);
  const startX = nm.get(level.leftDeck).x;
  const endX = nm.get(level.rightDeck).x;
  const finishX = endX + TRUCK_WHEELBASE;
  let peakRatio = 0;
  let peakDeflection = 0;
  let peakMember = null;

  // settle under self-weight first
  const settle = analyze(level, live, []);
  if (!settle.stable) {
    return { success: false, reason: "Bridge is unstable — it needs triangulation", unstable: true, frames: [{ t: 0, truckX: startX, disp: settle.disp, forces: settle.forces, broken: [] }], broken, cost, progress: 0 };
  }

  for (let i = 0; i <= steps; i++) {
    const truckX = startX + ((finishX - startX) * i) / steps;
    const loads = truckLoads(level, truckX).filter((l) => l.x <= endX + 1e-6);
    let guard = 0;
    let res = analyze(level, live, loads);
    const brokeNow = [];
    while (guard++ < 40) {
      if (!res.stable) break;
      const over = res.forces.filter((f) => f.ratio > BREAK_RATIO).sort((p, q) => q.ratio - p.ratio)[0];
      if (!over) break;
      live = live.filter((m) => key(m.a, m.b) !== key(over.a, over.b));
      const rec = { a: over.a, b: over.b, mat: over.mat, ratio: over.ratio, kind: over.kind, step: i };
      broken.push(rec);
      brokeNow.push(rec);
      res = analyze(level, live, loads);
    }
    for (const f of res.forces) {
      if (f.ratio > peakRatio) { peakRatio = f.ratio; peakMember = { a: f.a, b: f.b, mat: f.mat, kind: f.kind }; }
    }
    peakDeflection = Math.max(peakDeflection, res.maxDeflection);
    frames.push({ t: i / steps, truckX, disp: res.disp, forces: res.forces, broken: brokeNow, stable: res.stable });

    if (!res.stable) {
      return { success: false, reason: brokeNow.length ? "A strut snapped and the truss lost stability" : "Bridge became unstable under the truck", unstable: true, frames, broken, cost, progress: i / steps, peakRatio, peakDeflection, peakMember };
    }
    if (brokeNow.some((b) => b.mat === "deck") || !deckConnected(level, live)) {
      return { success: false, reason: "The road deck broke under the truck", frames, broken, cost, progress: i / steps, peakRatio, peakDeflection, peakMember };
    }
    const onBridge = loads.filter((l) => l.x > startX + 1e-6 && l.x < endX - 1e-6);
    if (res.unsupported.some((l) => onBridge.includes(l))) {
      return { success: false, reason: "Truck hit a gap in the deck", frames, broken, cost, progress: i / steps, peakRatio, peakDeflection, peakMember };
    }
  }
  return { success: true, reason: "Freight delivered", frames, broken, cost, progress: 1, peakRatio, peakDeflection, peakMember, remaining: live };
}

export function scoreCrossing(level, result) {
  if (!result.success) return { score: 0, stars: 0 };
  const leftover = Math.max(0, level.budget - result.cost);
  const efficiency = level.budget > 0 ? leftover / level.budget : 0;
  const stressMargin = Math.max(0, 1 - (result.peakRatio || 0));
  const stars = efficiency >= 0.18 ? 3 : efficiency >= 0.08 ? 2 : 1;
  const score = Math.round(1000 + leftover * 12 + stressMargin * 400 + (level.truck || 0) * 2);
  return { score, stars, leftover, efficiency };
}

export function buildShareCard(dateStr, level, result) {
  const s = scoreCrossing(level, result);
  const bar = result.success ? "🟩".repeat(s.stars) + "⬜".repeat(3 - s.stars) : "🟥";
  return [
    "BRIDGESPAN DAILY GORGE " + dateStr,
    bar + " " + (result.success ? s.score + " pts" : "COLLAPSED"),
    "SPAN " + level.span.toFixed(1) + " m · LOAD " + level.truck + " kN",
    "COST " + result.cost + " / " + level.budget + " · PEAK " + Math.round((result.peakRatio || 0) * 100) + "%"
  ].join("\n");
}

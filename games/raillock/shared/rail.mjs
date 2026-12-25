// Self-contained deterministic helpers (ForgeKit core algorithms) so this module
// resolves identically when served at /shared/rail.mjs or bundled statically.
function hashString(str) {
  let h = 0x811c9dc5;
  const t = String(str);
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dailySeed(dateStr, salt = "forgekit") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("dailySeed requires YYYY-MM-DD");
  const seed = hashString(salt + "::" + dateStr);
  return { dateStr, salt, seed, rng: mulberry32(seed) };
}

class ScoreComboEngine {
  constructor({ maxMultiplier = 5, comboStep = 2 } = {}) {
    this.maxMultiplier = maxMultiplier;
    this.comboStep = comboStep;
    this.score = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.multiplier = 1;
  }
  hit(basePoints) {
    this.streak += 1;
    if (this.streak > this.bestStreak) this.bestStreak = this.streak;
    this.multiplier = Math.min(this.maxMultiplier, 1 + Math.floor((this.streak - 1) / this.comboStep));
    const gained = Math.round(basePoints * this.multiplier);
    this.score += gained;
    return { gained, score: this.score, multiplier: this.multiplier, streak: this.streak };
  }
  miss() {
    this.streak = 0;
    this.multiplier = 1;
    return { score: this.score, multiplier: 1, streak: 0 };
  }
}

function formatShareCard({ title, dateStr, mode = "DAILY", score, stars = 0, maxStars = 3, gridRows = [], tag = "" }) {
  const st = Math.max(0, Math.min(stars, maxStars));
  const starStr = "★".repeat(st) + "☆".repeat(maxStars - st);
  const header = (title + " " + mode + (dateStr ? " " + dateStr : "")).trim();
  const parts = [starStr];
  if (score !== undefined && score !== null) parts.push("SCORE " + score);
  const lines = [header, parts.join(" | ")];
  if (Array.isArray(gridRows) && gridRows.length) lines.push(...gridRows);
  if (tag) lines.push(tag);
  return lines.join("\n");
}

// RailLock simulation core — deterministic CTC interlocking model.
// Runs identically in Node (server-authoritative replay, tests) and the browser.

export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;
export const MAX_HOLD_TICKS = 30 * 26; // platform-delay limit while held at a stop signal
export const MAX_QUEUE_TICKS = 30 * 30; // portal backlog limit

export const KINDS = {
  express: { speed: 92, length: 44, label: "EXP", base: 120 },
  freight: { speed: 54, length: 74, label: "FRT", base: 100 },
  hazmat: { speed: 66, length: 58, label: "HAZ", base: 150 }
};

export const DEST_COLORS = {
  A: "#ffd166",
  B: "#5cc8ff",
  C: "#1ee38b",
  D: "#ff7a59",
  E: "#e8e3d3",
  F: "#d8a35d"
};

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function dist(p, q) {
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}

function polylineLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

/** Point and tangent at distance s from pts[0]. */
export function pointAt(edge, s) {
  const pts = edge.pts;
  let rem = Math.max(0, Math.min(edge.length, s));
  for (let i = 1; i < pts.length; i++) {
    const seg = dist(pts[i - 1], pts[i]);
    if (rem <= seg || i === pts.length - 1) {
      const t = seg === 0 ? 0 : rem / seg;
      return {
        x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t,
        y: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t,
        tx: seg === 0 ? 1 : (pts[i][0] - pts[i - 1][0]) / seg,
        ty: seg === 0 ? 0 : (pts[i][1] - pts[i - 1][1]) / seg
      };
    }
    rem -= seg;
  }
  const last = pts[pts.length - 1];
  return { x: last[0], y: last[1], tx: 1, ty: 0 };
}

function compileYard(def) {
  const nodes = {};
  for (const n of def.nodes) nodes[n.id] = { ...n };
  const edges = {};
  const incident = {};
  for (const n of def.nodes) incident[n.id] = [];
  for (const e of def.edges) {
    const a = nodes[e.a];
    const b = nodes[e.b];
    if (!a || !b) throw new Error("edge " + e.id + " references missing node");
    const pts = [[a.x, a.y], ...(e.via || []), [b.x, b.y]];
    edges[e.id] = { id: e.id, a: e.a, b: e.b, pts, length: polylineLength(pts), label: e.label || e.id };
    incident[e.a].push(e.id);
    incident[e.b].push(e.id);
  }
  const switches = (def.switches || []).map((s) => ({ ...s, initial: s.initial || "normal" }));
  const switchByNode = {};
  for (const s of switches) switchByNode[s.node] = s;
  const signals = (def.signals || []).map((g) => {
    const e = edges[g.edge];
    const at = g.at == null ? e.length * (g.frac ?? 0.5) : g.at;
    return { ...g, at, initial: g.initial || "clear" };
  });
  const portals = (def.portals || []).map((p) => ({ ...p }));
  const sidings = (def.sidings || []).map((s) => ({ ...s, color: s.color || DEST_COLORS[s.code[0]] || "#dce8e3" }));
  const sidingByNode = {};
  for (const s of sidings) sidingByNode[s.node] = s;
  const portalById = {};
  for (const p of portals) portalById[p.id] = p;
  return {
    id: def.id,
    name: def.name,
    subtitle: def.subtitle || "",
    width: def.width || 1000,
    height: def.height || 560,
    nodes,
    edges,
    edgeList: Object.values(edges),
    incident,
    switches,
    switchByNode,
    signals,
    portals,
    portalById,
    sidings,
    sidingByNode,
    schedule: def.schedule || [],
    par: def.par || null
  };
}

const N = (id, x, y, kind = "joint") => ({ id, x, y, kind });

// ---------------------------------------------------------------- layouts

const LAYOUTS = {
  branch: {
    id: "branch",
    name: "Branch Line",
    subtitle: "One turnout, two sidings",
    nodes: [
      N("P1", 40, 280, "portal"), N("J1", 250, 280), N("S1", 420, 280, "switch"),
      N("A", 940, 140, "siding"), N("B", 940, 420, "siding")
    ],
    edges: [
      { id: "eP", a: "P1", b: "J1" },
      { id: "eJ", a: "J1", b: "S1" },
      { id: "eA", a: "S1", b: "A", via: [[600, 280], [720, 140]] },
      { id: "eB", a: "S1", b: "B", via: [[600, 280], [720, 420]] }
    ],
    switches: [{ id: "SW1", node: "S1", stem: "eJ", normal: "eA", reverse: "eB", initial: "normal" }],
    signals: [
      { id: "SG0", edge: "eP", dir: 1, frac: 0.86 },
      { id: "SG1", edge: "eJ", dir: 1, frac: 0.86, initial: "clear" }
    ],
    portals: [{ id: "W1", node: "P1", edge: "eP", label: "WEST" }],
    sidings: [
      { id: "SA", node: "A", code: "A", label: "SIDING A" },
      { id: "SB", node: "B", code: "B", label: "SIDING B" }
    ]
  },

  crossover: {
    id: "crossover",
    name: "Double Crossover",
    subtitle: "Scissors crossover between two mains",
    nodes: [
      N("P1", 40, 130, "portal"), N("P2", 40, 430, "portal"),
      N("S1", 250, 130, "switch"), N("S2", 250, 430, "switch"),
      N("S3", 560, 130, "switch"), N("S4", 560, 430, "switch"),
      N("S5", 740, 130, "switch"), N("S6", 740, 430, "switch"),
      N("A", 950, 70, "siding"), N("C", 950, 210, "siding"),
      N("B", 950, 370, "siding"), N("D", 950, 510, "siding")
    ],
    edges: [
      { id: "p1", a: "P1", b: "S1" }, { id: "p2", a: "P2", b: "S2" },
      { id: "m1", a: "S1", b: "S3" }, { id: "m2", a: "S2", b: "S4" },
      { id: "x14", a: "S1", b: "S4" }, { id: "x23", a: "S2", b: "S3" },
      { id: "n5", a: "S3", b: "S5" }, { id: "n6", a: "S4", b: "S6" },
      { id: "eA", a: "S5", b: "A", via: [[840, 130], [880, 70]] },
      { id: "eC", a: "S5", b: "C", via: [[840, 130], [880, 210]] },
      { id: "eB", a: "S6", b: "B", via: [[840, 430], [880, 370]] },
      { id: "eD", a: "S6", b: "D", via: [[840, 430], [880, 510]] }
    ],
    switches: [
      { id: "SW1", node: "S1", stem: "p1", normal: "m1", reverse: "x14" },
      { id: "SW2", node: "S2", stem: "p2", normal: "m2", reverse: "x23" },
      { id: "SW3", node: "S3", stem: "n5", normal: "m1", reverse: "x23" },
      { id: "SW4", node: "S4", stem: "n6", normal: "m2", reverse: "x14" },
      { id: "SW5", node: "S5", stem: "n5", normal: "eA", reverse: "eC" },
      { id: "SW6", node: "S6", stem: "n6", normal: "eB", reverse: "eD" }
    ],
    signals: [
      { id: "SG1", edge: "p1", dir: 1, frac: 0.86 },
      { id: "SG2", edge: "p2", dir: 1, frac: 0.86 },
      { id: "SG3", edge: "n5", dir: 1, frac: 0.86 },
      { id: "SG4", edge: "n6", dir: 1, frac: 0.86 }
    ],
    portals: [
      { id: "W1", node: "P1", edge: "p1", label: "WEST 1" },
      { id: "W2", node: "P2", edge: "p2", label: "WEST 2" }
    ],
    sidings: [
      { id: "SA", node: "A", code: "A", label: "A" },
      { id: "SC", node: "C", code: "C", label: "C" },
      { id: "SB", node: "B", code: "B", label: "B" },
      { id: "SD", node: "D", code: "D", label: "D" }
    ]
  },

  bypass: {
    id: "bypass",
    name: "Express Bypass",
    subtitle: "Loop road around the platform line",
    nodes: [
      N("P1", 40, 300, "portal"), N("S1", 230, 300, "switch"),
      N("PL", 470, 300), N("S2", 720, 300, "switch"),
      N("S3", 850, 300, "switch"),
      N("A", 960, 170, "siding"), N("B", 960, 440, "siding"),
      N("F", 480, 470, "siding")
    ],
    edges: [
      { id: "p1", a: "P1", b: "S1" },
      { id: "main1", a: "S1", b: "PL" },
      { id: "main2", a: "PL", b: "S2" },
      { id: "loop1", a: "S1", b: "S2", via: [[330, 300], [380, 120], [570, 120], [620, 300]] },
      { id: "mid", a: "S2", b: "S3" },
      { id: "eA", a: "S3", b: "A", via: [[905, 300], [925, 170]] },
      { id: "eB", a: "S3", b: "B", via: [[905, 300], [925, 440]] },
      { id: "frt", a: "PL", b: "F", via: [[470, 380]] }
    ],
    switches: [
      { id: "SW1", node: "S1", stem: "p1", normal: "main1", reverse: "loop1" },
      { id: "SW2", node: "S2", stem: "mid", normal: "main2", reverse: "loop1" },
      { id: "SW3", node: "S3", stem: "mid", normal: "eA", reverse: "eB" },
      // platform freight spur: stem is main1? PL has main1, main2, frt. Treat as switch.
      { id: "SW4", node: "PL", stem: "main1", normal: "main2", reverse: "frt" }
    ],
    signals: [
      { id: "SG1", edge: "p1", dir: 1, frac: 0.86 },
      { id: "SG2", edge: "main1", dir: 1, frac: 0.86 },
      { id: "SG3", edge: "loop1", dir: 1, frac: 0.86 },
      { id: "SG4", edge: "mid", dir: 1, frac: 0.86 }
    ],
    portals: [{ id: "W1", node: "P1", edge: "p1", label: "WEST" }],
    sidings: [
      { id: "SA", node: "A", code: "A", label: "EXPRESS A" },
      { id: "SB", node: "B", code: "B", label: "LOCAL B" },
      { id: "SF", node: "F", code: "F", label: "FREIGHT F" }
    ]
  },

  freight: {
    id: "freight",
    name: "Freight Yard",
    subtitle: "Classification ladder to four bowls",
    nodes: [
      N("P1", 40, 280, "portal"), N("P2", 40, 470, "portal"),
      N("S0", 200, 280, "switch"),
      N("L1", 380, 280, "switch"), N("L2", 540, 280, "switch"), N("L3", 700, 280, "switch"),
      N("A", 950, 90, "siding"), N("B", 950, 210, "siding"),
      N("C", 950, 350, "siding"), N("D", 950, 480, "siding"),
      N("M", 200, 470)
    ],
    edges: [
      { id: "p1", a: "P1", b: "S0" },
      { id: "p2", a: "P2", b: "M" },
      { id: "join", a: "M", b: "S0", via: [[200, 380]] },
      { id: "lead", a: "S0", b: "L1" },
      { id: "l12", a: "L1", b: "L2" },
      { id: "l23", a: "L2", b: "L3" },
      { id: "eA", a: "L1", b: "A", via: [[520, 280], [640, 90]] },
      { id: "eB", a: "L2", b: "B", via: [[680, 280], [780, 210]] },
      { id: "eC", a: "L3", b: "C", via: [[800, 280], [860, 350]] },
      { id: "eD", a: "L3", b: "D", via: [[800, 280], [860, 480]] }
    ],
    switches: [
      { id: "SW0", node: "S0", stem: "lead", normal: "p1", reverse: "join" },
      { id: "SW1", node: "L1", stem: "lead", normal: "l12", reverse: "eA" },
      { id: "SW2", node: "L2", stem: "l12", normal: "l23", reverse: "eB" },
      { id: "SW3", node: "L3", stem: "l23", normal: "eC", reverse: "eD" }
    ],
    signals: [
      { id: "SG1", edge: "p1", dir: 1, frac: 0.86 },
      { id: "SG2", edge: "p2", dir: 1, frac: 0.86 },
      { id: "SG3", edge: "lead", dir: 1, frac: 0.86 },
      { id: "SG4", edge: "l12", dir: 1, frac: 0.86 },
      { id: "SG5", edge: "l23", dir: 1, frac: 0.86 }
    ],
    portals: [
      { id: "W1", node: "P1", edge: "p1", label: "ARRIVAL" },
      { id: "W2", node: "P2", edge: "p2", label: "HUMP" }
    ],
    sidings: [
      { id: "SA", node: "A", code: "A", label: "BOWL A" },
      { id: "SB", node: "B", code: "B", label: "BOWL B" },
      { id: "SC", node: "C", code: "C", label: "BOWL C" },
      { id: "SD", node: "D", code: "D", label: "BOWL D" }
    ]
  },

  metro: {
    id: "metro",
    name: "Metro Throat",
    subtitle: "Three approaches into paired platforms",
    nodes: [
      N("P1", 40, 90, "portal"), N("P2", 40, 280, "portal"), N("P3", 40, 470, "portal"),
      N("S1", 250, 90, "switch"), N("S2", 250, 280, "switch"), N("S3", 250, 470, "switch"),
      N("T1", 500, 190, "switch"), N("T2", 500, 380, "switch"),
      N("S4", 720, 190, "switch"), N("S5", 720, 380, "switch"),
      N("A", 950, 110, "siding"), N("C", 950, 260, "siding"),
      N("B", 950, 330, "siding"), N("D", 950, 470, "siding")
    ],
    edges: [
      { id: "p1", a: "P1", b: "S1" }, { id: "p2", a: "P2", b: "S2" }, { id: "p3", a: "P3", b: "S3" },
      { id: "u1", a: "S1", b: "T1", via: [[380, 90], [430, 190]] },
      { id: "u2", a: "S2", b: "T1", via: [[380, 280], [430, 190]] },
      { id: "d2", a: "S2", b: "T2", via: [[380, 280], [430, 380]] },
      { id: "d3", a: "S3", b: "T2", via: [[380, 470], [430, 380]] },
      { id: "k1", a: "T1", b: "S4" }, { id: "k2", a: "T2", b: "S5" },
      { id: "eA", a: "S4", b: "A", via: [[830, 190], [880, 110]] },
      { id: "eC", a: "S4", b: "C", via: [[830, 190], [880, 260]] },
      { id: "eB", a: "S5", b: "B", via: [[830, 380], [880, 330]] },
      { id: "eD", a: "S5", b: "D", via: [[830, 380], [880, 470]] }
    ],
    switches: [
      { id: "SW1", node: "S1", stem: "p1", normal: "u1", reverse: "u1" },
      { id: "SW2", node: "S2", stem: "p2", normal: "u2", reverse: "d2" },
      { id: "SW3", node: "S3", stem: "p3", normal: "d3", reverse: "d3" },
      { id: "TW1", node: "T1", stem: "k1", normal: "u1", reverse: "u2" },
      { id: "TW2", node: "T2", stem: "k2", normal: "d3", reverse: "d2" },
      { id: "SW4", node: "S4", stem: "k1", normal: "eA", reverse: "eC" },
      { id: "SW5", node: "S5", stem: "k2", normal: "eB", reverse: "eD" }
    ],
    signals: [
      { id: "SG1", edge: "p1", dir: 1, frac: 0.86 },
      { id: "SG2", edge: "p2", dir: 1, frac: 0.86 },
      { id: "SG3", edge: "p3", dir: 1, frac: 0.86 },
      { id: "SG4", edge: "k1", dir: 1, frac: 0.86 },
      { id: "SG5", edge: "k2", dir: 1, frac: 0.86 }
    ],
    portals: [
      { id: "N", node: "P1", edge: "p1", label: "NORTH" },
      { id: "C", node: "P2", edge: "p2", label: "CENTRAL" },
      { id: "S", node: "P3", edge: "p3", label: "SOUTH" }
    ],
    sidings: [
      { id: "SA", node: "A", code: "A", label: "PLAT A" },
      { id: "SC", node: "C", code: "C", label: "PLAT C" },
      { id: "SB", node: "B", code: "B", label: "PLAT B" },
      { id: "SD", node: "D", code: "D", label: "PLAT D" }
    ]
  },

  grand: {
    id: "grand",
    name: "Grand Central",
    subtitle: "Full interlocking: crossover, bypass, ladder",
    nodes: [
      N("P1", 30, 120, "portal"), N("P2", 30, 300, "portal"), N("P3", 30, 480, "portal"),
      N("S1", 190, 120, "switch"), N("S2", 190, 300, "switch"), N("S3", 190, 480, "switch"),
      N("X1", 360, 120, "switch"), N("X2", 360, 300, "switch"),
      N("M1", 520, 120, "switch"), N("M2", 520, 300, "switch"), N("M3", 520, 480, "switch"),
      N("J1", 660, 200), N("R1", 760, 200, "switch"), N("J2", 660, 400), N("R2", 760, 400, "switch"),
      N("A", 960, 70, "siding"), N("B", 960, 190, "siding"),
      N("C", 960, 330, "siding"), N("D", 960, 430, "siding"), N("E", 960, 530, "siding")
    ],
    edges: [
      { id: "p1", a: "P1", b: "S1" }, { id: "p2", a: "P2", b: "S2" }, { id: "p3", a: "P3", b: "S3" },
      { id: "s1x", a: "S1", b: "X1" }, { id: "s2x", a: "S2", b: "X2" },
      { id: "x1m", a: "X1", b: "M1" }, { id: "x2m", a: "X2", b: "M2" },
      { id: "cross", a: "X1", b: "X2" },
      { id: "low", a: "S3", b: "M3" },
      { id: "m1r", a: "M1", b: "J1", via: [[600, 120], [630, 200]] },
      { id: "m2r", a: "M2", b: "J1", via: [[600, 300], [630, 200]] },
      { id: "j1r", a: "J1", b: "R1" },
      { id: "m2q", a: "M2", b: "J2", via: [[600, 300], [630, 400]] },
      { id: "m3q", a: "M3", b: "J2", via: [[600, 480], [630, 400]] },
      { id: "j2r", a: "J2", b: "R2" },
      { id: "eA", a: "R1", b: "A", via: [[850, 200], [890, 70]] },
      { id: "eB", a: "R1", b: "B", via: [[850, 200], [900, 190]] },
      { id: "eC", a: "R2", b: "C", via: [[850, 400], [890, 330]] },
      { id: "r2d", a: "R2", b: "D", via: [[860, 400], [910, 430]] },
      { id: "eE", a: "M3", b: "E", via: [[700, 480], [820, 530]] }
    ],
    switches: [
      { id: "SW1", node: "S1", stem: "p1", normal: "s1x", reverse: "s1x" },
      { id: "SW2", node: "S2", stem: "p2", normal: "s2x", reverse: "s2x" },
      { id: "SW3", node: "S3", stem: "p3", normal: "low", reverse: "low" },
      { id: "XW1", node: "X1", stem: "s1x", normal: "x1m", reverse: "cross" },
      { id: "MW1", node: "M1", stem: "x1m", normal: "m1r", reverse: "m1r" },
      { id: "MW2", node: "M2", stem: "x2m", normal: "m2r", reverse: "m2q" },
      { id: "MW3", node: "M3", stem: "low", normal: "m3q", reverse: "eE" },
      { id: "JM1", node: "J1", stem: "j1r", normal: "m1r", reverse: "m2r" },
      { id: "JM2", node: "J2", stem: "j2r", normal: "m3q", reverse: "m2q" },
      { id: "RW1", node: "R1", stem: "j1r", normal: "eA", reverse: "eB" },
      { id: "RW2", node: "R2", stem: "j2r", normal: "eC", reverse: "r2d" },
      { id: "XW2", node: "X2", stem: "x2m", normal: "s2x", reverse: "cross" }
    ],
    signals: [
      { id: "SG1", edge: "p1", dir: 1, frac: 0.86 },
      { id: "SG2", edge: "p2", dir: 1, frac: 0.86 },
      { id: "SG3", edge: "p3", dir: 1, frac: 0.86 },
      { id: "SG4", edge: "x1m", dir: 1, frac: 0.86 },
      { id: "SG5", edge: "x2m", dir: 1, frac: 0.86 },
      { id: "SG6", edge: "low", dir: 1, frac: 0.86 }
    ],
    portals: [
      { id: "N", node: "P1", edge: "p1", label: "NORTH" },
      { id: "C", node: "P2", edge: "p2", label: "MAIN" },
      { id: "S", node: "P3", edge: "p3", label: "SOUTH" }
    ],
    sidings: [
      { id: "SA", node: "A", code: "A", label: "A" },
      { id: "SB", node: "B", code: "B", label: "B" },
      { id: "SC", node: "C", code: "C", label: "C" },
      { id: "SD", node: "D", code: "D", label: "D" },
      { id: "SE", node: "E", code: "E", label: "E" }
    ]
  }
};

// Fix degenerate switches where normal === reverse (plain joints drawn as switches).
// Those nodes are not real turnouts; remove them from switch list and treat as joints.
for (const def of Object.values(LAYOUTS)) {
  def.switches = def.switches.filter((s) => s.normal !== s.reverse);
}

const compiled = {};
export function getLayout(id) {
  if (!compiled[id]) {
    if (!LAYOUTS[id]) throw new Error("Unknown layout " + id);
    compiled[id] = compileYard(LAYOUTS[id]);
  }
  return compiled[id];
}

export const CAMPAIGN = [
  { id: 1, layout: "branch", name: "Branch Line", trains: 4, gap: 7.5, slack: 16 },
  { id: 2, layout: "crossover", name: "Double Crossover", trains: 6, gap: 6.5, slack: 15 },
  { id: 3, layout: "bypass", name: "Express Bypass", trains: 6, gap: 6.2, slack: 15 },
  { id: 4, layout: "freight", name: "Freight Yard", trains: 7, gap: 5.8, slack: 14 },
  { id: 5, layout: "metro", name: "Metro Throat", trains: 8, gap: 5.4, slack: 14 },
  { id: 6, layout: "grand", name: "Grand Central", trains: 9, gap: 5.0, slack: 13 }
];

function kindsFor(layoutId, rng, i) {
  const pool = layoutId === "freight" ? ["freight", "freight", "hazmat", "express"]
    : layoutId === "bypass" ? ["express", "express", "freight", "hazmat"]
    : ["express", "freight", "hazmat", "express", "freight"];
  return pool[Math.floor(rng() * pool.length) % pool.length] || pool[i % pool.length];
}

export function reachableDests(yard, portal) {
  const edge = yard.edges[portal.edge];
  const endNode = edge.a === portal.node ? edge.b : edge.a;
  const q = [[endNode, portal.edge]];
  const seen = new Set([endNode + "|" + portal.edge]);
  const found = new Set();
  while (q.length) {
    const [node, inc] = q.shift();
    const sd = yard.sidingByNode[node];
    if (sd) { found.add(sd.code); continue; }
    const sw = yard.switchByNode[node];
    let outs;
    if (sw) outs = inc === sw.stem ? [sw.normal, sw.reverse] : [sw.stem];
    else outs = yard.incident[node].filter((e) => e !== inc);
    for (const o of outs) {
      const e = yard.edges[o];
      const nn = e.a === node ? e.b : e.a;
      const k = nn + "|" + o;
      if (seen.has(k)) continue;
      seen.add(k);
      q.push([nn, o]);
    }
  }
  return [...found].sort();
}

function buildSchedule(yard, { count, gap, slack, rng, start = 1.2 }) {
  const dests = yard.sidings.map((s) => s.code);
  const portals = yard.portals.map((p) => p.id);
  const schedule = [];
  let t = start;
  for (let i = 0; i < count; i++) {
    const kind = kindsFor(yard.id, rng, i);
    const portal = portals[Math.floor(rng() * portals.length)];
    const reach = reachableDests(yard, yard.portalById[portal]);
    const choices = reach.length ? reach : dests;
    const dest = choices[Math.floor(rng() * choices.length)];
    const spawnTick = Math.round(t * TICK_HZ);
    const travel = estimateTravel(yard, kind);
    const dueTick = spawnTick + Math.round((travel + slack) * TICK_HZ);
    schedule.push({
      id: "T" + (i + 1),
      no: 100 + i * 2 + (kind === "express" ? 1 : 0),
      spawnTick,
      portal,
      dest,
      kind,
      dueTick
    });
    t += gap * (0.85 + rng() * 0.3);
  }
  return schedule;
}

function estimateTravel(yard, kind) {
  // rough: board width / speed plus dwell margin
  const speed = KINDS[kind].speed;
  return (yard.width * 1.15) / speed + 2;
}

function seededRng(seedStr) {
  const { rng } = dailySeed("2026-01-01", seedStr); // placeholder replaced below
  return rng;
}


function rngFrom(str) {
  return mulberry32(hashString(str));
}

export function getCampaignLevel(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  const yard = getLayout(spec.layout);
  const rng = rngFrom("raillock-campaign-" + spec.id);
  const schedule = buildSchedule(yard, { count: spec.trains, gap: spec.gap, slack: spec.slack, rng });
  return {
    mode: "campaign",
    levelId: spec.id,
    layoutId: yard.id,
    name: spec.name,
    subtitle: yard.subtitle,
    yard: publicYard(yard),
    schedule,
    timeLimitTicks: schedule[schedule.length - 1].dueTick + 30 * 20
  };
}

export function getDailyLevel(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("date must be YYYY-MM-DD");
  const { rng, seed } = dailySeed(dateStr, "raillock-daily");
  const layoutIds = ["branch", "crossover", "bypass", "freight", "metro", "grand"];
  const layoutId = layoutIds[Math.floor(rng() * layoutIds.length)];
  const yard = getLayout(layoutId);
  const count = 5 + Math.floor(rng() * 4);
  const schedule = buildSchedule(yard, { count, gap: 5.6 + rng() * 1.6, slack: 15, rng });
  return {
    mode: "daily",
    date: dateStr,
    seed,
    layoutId,
    name: "Daily Timetable",
    subtitle: yard.name + " · " + dateStr,
    yard: publicYard(yard),
    schedule,
    timeLimitTicks: schedule[schedule.length - 1].dueTick + 30 * 20
  };
}

export function getEndlessWave(round, seed = "rush") {
  const r = Math.max(1, Math.min(40, Math.floor(Number(round) || 1)));
  const rng = rngFrom("raillock-endless-" + seed + "-" + r);
  const layoutIds = ["branch", "crossover", "bypass", "freight", "metro", "grand"];
  const layoutId = layoutIds[Math.min(layoutIds.length - 1, Math.floor((r - 1) / 2) % layoutIds.length)];
  const yard = getLayout(layoutId);
  const count = Math.min(14, 3 + r);
  const gap = Math.max(3.4, 7.2 - r * 0.28);
  const schedule = buildSchedule(yard, { count, gap, slack: Math.max(11, 16 - r * 0.3), rng });
  return {
    mode: "endless",
    round: r,
    seed,
    layoutId,
    name: "Rush Hour",
    subtitle: yard.name + " · wave " + r,
    yard: publicYard(yard),
    schedule,
    timeLimitTicks: schedule[schedule.length - 1].dueTick + 30 * 18
  };
}

export function publicYard(yard) {
  return {
    id: yard.id,
    name: yard.name,
    subtitle: yard.subtitle,
    width: yard.width,
    height: yard.height,
    nodes: Object.values(yard.nodes),
    edges: yard.edgeList.map((e) => ({ id: e.id, a: e.a, b: e.b, pts: e.pts, length: e.length })),
    switches: yard.switches,
    signals: yard.signals,
    portals: yard.portals,
    sidings: yard.sidings
  };
}

export function resolveLevel(spec = {}) {
  const mode = spec.mode === "daily" || spec.mode === "endless" ? spec.mode : "campaign";
  if (mode === "daily") {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(spec.date || "")) ? spec.date : utcDateKey();
    return getDailyLevel(date);
  }
  if (mode === "endless") return getEndlessWave(spec.round || 1, typeof spec.seed === "string" ? spec.seed.slice(0, 40) : "rush");
  const id = Math.max(1, Math.min(6, Math.floor(Number(spec.levelId) || 1)));
  return getCampaignLevel(id);
}

// ---------------------------------------------------------------- simulation

function otherEnd(edge, nodeId) {
  return edge.a === nodeId ? edge.b : edge.a;
}

function dirFromNode(edge, nodeId) {
  // direction of travel when leaving nodeId along edge
  return edge.a === nodeId ? 1 : -1;
}

function endNodeForDir(edge, dir) {
  return dir === 1 ? edge.b : edge.a;
}

function startSForDir(edge, dir) {
  return dir === 1 ? 0 : edge.length;
}

export function createSim(level) {
  const yard = getLayout(level.layoutId);
  const switches = {};
  for (const s of yard.switches) switches[s.id] = s.initial;
  const signals = {};
  for (const g of yard.signals) signals[g.id] = g.initial;
  return {
    level,
    yard,
    tick: 0,
    switches,
    signals,
    trains: [],
    pending: level.schedule.map((s) => ({ ...s })),
    queue: [],
    events: [],
    status: "running",
    failReason: null,
    score: 0,
    combo: 0,
    bestCombo: 0,
    multiplier: 1,
    arrivals: [],
    lateCount: 0,
    throws: 0,
    finishedTick: null
  };
}

function cloneSim(sim) {
  return sim;
}

function emit(sim, type, data = {}) {
  sim.events.push({ tick: sim.tick, type, ...data });
}

export function applyAction(sim, action) {
  if (!action || sim.status !== "running") return false;
  if (action.type === "switch") {
    const sw = sim.yard.switches.find((s) => s.id === action.id);
    if (!sw) return false;
    if (switchLocked(sim, sw)) {
      emit(sim, "locked", { id: sw.id });
      return false;
    }
    const next = action.value === "normal" || action.value === "reverse"
      ? action.value
      : sim.switches[sw.id] === "normal" ? "reverse" : "normal";
    if (next === sim.switches[sw.id]) return false;
    sim.switches[sw.id] = next;
    sim.throws += 1;
    emit(sim, "switch", { id: sw.id, value: next });
    return true;
  }
  if (action.type === "signal") {
    const sg = sim.yard.signals.find((s) => s.id === action.id);
    if (!sg) return false;
    const next = action.value === "clear" || action.value === "stop"
      ? action.value
      : sim.signals[sg.id] === "clear" ? "stop" : "clear";
    if (next === sim.signals[sg.id]) return false;
    sim.signals[sg.id] = next;
    emit(sim, "signal", { id: sg.id, value: next });
    return true;
  }
  return false;
}

function switchLocked(sim, sw) {
  const lockDist = 28;
  for (const tr of sim.trains) {
    if (tr.state !== "run" && tr.state !== "held") continue;
    const edge = sim.yard.edges[tr.edge];
    if (!edge) continue;
    const incident = sim.yard.incident[sw.node];
    if (!incident.includes(tr.edge)) continue;
    const nodeIsA = edge.a === sw.node;
    const d = nodeIsA ? tr.s : edge.length - tr.s;
    if (d < lockDist + tr.length * 0.15) return true;
    // body overlap near switch
    const tail = tr.s - tr.dir * tr.length;
    const nodeS = nodeIsA ? 0 : edge.length;
    const lo = Math.min(tr.s, tail);
    const hi = Math.max(tr.s, tail);
    if (nodeS >= lo - 6 && nodeS <= hi + 6) return true;
  }
  return false;
}

function spawnDue(sim) {
  const due = sim.pending.filter((p) => p.spawnTick <= sim.tick);
  for (const p of due) {
    sim.pending = sim.pending.filter((x) => x.id !== p.id);
    sim.queue.push({ ...p, queuedAt: sim.tick });
  }
  for (const portal of sim.yard.portals) {
    const idx = sim.queue.findIndex((q) => q.portal === portal.id);
    if (idx === -1) continue;
    const q = sim.queue[idx];
    if (sim.tick - q.queuedAt > MAX_QUEUE_TICKS) {
      fail(sim, "platform-delay", q.id + " held outside " + portal.label);
      return;
    }
    const edge = sim.yard.edges[portal.edge];
    const dir = dirFromNode(edge, portal.node);
    const startS = startSForDir(edge, dir);
    if (entryBlocked(sim, edge.id, dir, startS)) continue;
    if (sim.trains.some((t) => t.state !== "arrived" && occupiedIntervals(sim, t).some((iv) => iv.edge === edge.id))) continue;
    sim.queue.splice(idx, 1);
    const kind = KINDS[q.kind] || KINDS.freight;
    sim.trains.push({
      id: q.id,
      no: q.no,
      kind: q.kind,
      dest: q.dest,
      portal: q.portal,
      edge: edge.id,
      dir,
      s: startS,
      state: "run",
      length: kind.length,
      speed: kind.speed,
      dueTick: q.dueTick,
      holdTicks: 0,
      trail: [{ edge: edge.id, dir, fromS: startS, toS: startS }],
      arrivedTick: null,
      late: false
    });
    emit(sim, "spawn", { id: q.id, kind: q.kind, dest: q.dest });
  }
}

function entryBlocked(sim, edgeId, dir, startS) {
  for (const tr of sim.trains) {
    if (tr.state === "arrived") continue;
    if (tr.edge === edgeId) {
      const gap = Math.abs(tr.s - startS);
      if (gap < tr.length + 36) return true;
    }
    const occ = occupiedIntervals(sim, tr);
    for (const iv of occ) {
      if (iv.edge !== edgeId) continue;
      const lo = Math.min(iv.fromS, iv.toS);
      const hi = Math.max(iv.fromS, iv.toS);
      if (startS >= lo - 8 && startS <= hi + tr.length * 0.4 + 8) return true;
      if (Math.abs(tr.s - startS) < tr.length + 10 && tr.edge === edgeId) return true;
    }
  }
  return false;
}

function fail(sim, reason, detail) {
  if (sim.status !== "running") return;
  sim.status = "failed";
  sim.failReason = reason;
  sim.finishedTick = sim.tick;
  emit(sim, "fail", { reason, detail: detail || "" });
}

function chooseNext(sim, nodeId, incoming) {
  const siding = sim.yard.sidingByNode[nodeId];
  if (siding) return { type: "siding", siding };
  const sw = sim.yard.switchByNode[nodeId];
  if (sw) {
    if (incoming === sw.stem) {
      const out = sim.switches[sw.id] === "reverse" ? sw.reverse : sw.normal;
      return { type: "edge", edge: out };
    }
    // trailing move into stem, from either leg
    if (incoming === sw.normal || incoming === sw.reverse) return { type: "edge", edge: sw.stem };
    return { type: "edge", edge: sw.stem };
  }
  const inc = sim.yard.incident[nodeId] || [];
  const others = inc.filter((e) => e !== incoming);
  if (others.length === 1) return { type: "edge", edge: others[0] };
  if (others.length === 0) return { type: "dead" };
  // ambiguous joint: continue straightest
  return { type: "edge", edge: others[0] };
}

function signalAhead(sim, tr, fromS, toS) {
  // returns nearest stop signal between fromS and toS in travel direction, or null
  let best = null;
  for (const g of sim.yard.signals) {
    if (g.edge !== tr.edge) continue;
    if (g.dir !== tr.dir) continue;
    if (sim.signals[g.id] !== "stop") continue;
    if (tr.dir === 1) {
      if (g.at >= fromS - 0.01 && g.at <= toS + 0.01) {
        if (!best || g.at < best.at) best = g;
      }
    } else {
      if (g.at <= fromS + 0.01 && g.at >= toS - 0.01) {
        if (!best || g.at > best.at) best = g;
      }
    }
  }
  return best;
}

const FOLLOW_GAP = 14;

/** Distance from this train's nose to the tail of the nearest train ahead on its current path, or null. */
function leaderAhead(sim, tr) {
  const yard = sim.yard;
  let best = null;
  const consider = (d) => { if (d >= -tr.length && (best == null || d < best)) best = d; };
  const edge = yard.edges[tr.edge];
  // trains on the same edge ahead of us
  for (const o of sim.trains) {
    if (o.id === tr.id || o.state === "arrived") continue;
    for (const iv of occupiedIntervals(sim, o)) {
      if (iv.edge !== tr.edge) continue;
      const lo = Math.min(iv.fromS, iv.toS);
      const hi = Math.max(iv.fromS, iv.toS);
      if (tr.dir === 1 && hi > tr.s + 0.01) consider(lo - tr.s);
      if (tr.dir === -1 && lo < tr.s - 0.01) consider(tr.s - hi);
    }
  }
  // trains on the next edge(s) along our route, measured from the end node
  const endNode = endNodeForDir(edge, tr.dir);
  const endS = tr.dir === 1 ? edge.length : 0;
  const toEnd = Math.abs(endS - tr.s);
  if (!yard.sidingByNode[endNode] && toEnd < 260) {
    const next = chooseNext(sim, endNode, tr.edge);
    const outs = [];
    if (next.type === "edge") outs.push(next.edge);
    for (const o of sim.trains) {
      if (o.id === tr.id || o.state === "arrived") continue;
      for (const iv of occupiedIntervals(sim, o)) {
        if (!outs.includes(iv.edge)) continue;
        const e2 = yard.edges[iv.edge];
        const lo = Math.min(iv.fromS, iv.toS);
        const hi = Math.max(iv.fromS, iv.toS);
        const d = e2.a === endNode ? lo : e2.length - hi;
        consider(toEnd + d);
      }
    }
  }
  return best;
}

function moveTrain(sim, tr) {
  if (tr.state !== "run" && tr.state !== "held") return;
  let edge = sim.yard.edges[tr.edge];
  let remaining = tr.speed * DT;
  let guard = 0;
  tr.state = "run";
  while (remaining > 0.0001 && guard++ < 8) {
    const endNode = endNodeForDir(edge, tr.dir);
    const endS = tr.dir === 1 ? edge.length : 0;
    const distToEnd = Math.abs(endS - tr.s);
    const step = Math.min(remaining, distToEnd);
    const targetS = tr.s + tr.dir * step;
    const lead = leaderAhead(sim, tr);
    if (lead != null) {
      const room = lead - FOLLOW_GAP;
      if (room <= 0.5) {
        tr.state = "held";
        tr.followHold = true;
        updateTrail(tr);
        return;
      }
      if (room < step) {
        tr.s = tr.s + tr.dir * room;
        tr.state = "held";
        tr.followHold = true;
        updateTrail(tr);
        return;
      }
    }
    const stop = signalAhead(sim, tr, tr.s, targetS);
    if (stop) {
      tr.s = stop.at;
      tr.state = "held";
      tr.holdTicks += 1;
      if (tr.holdTicks > MAX_HOLD_TICKS) fail(sim, "platform-delay", tr.id + " held at " + stop.id);
      updateTrail(tr);
      return;
    }
    tr.holdTicks = 0;
    tr.s = targetS;
    remaining -= step;
    updateTrail(tr);
    if (Math.abs(endS - tr.s) > 0.001) break;
    // reached node
    const next = chooseNext(sim, endNode, tr.edge);
    if (next.type === "siding") {
      if (next.siding.code === tr.dest) {
        arrive(sim, tr, next.siding);
      } else {
        fail(sim, "wrong-siding", tr.id + " entered " + next.siding.code + " bound for " + tr.dest);
        tr.state = "crashed";
      }
      return;
    }
    if (next.type !== "edge" || !next.edge) {
      fail(sim, "dead-end", tr.id);
      tr.state = "crashed";
      return;
    }
    const ne = sim.yard.edges[next.edge];
    const ndir = dirFromNode(ne, endNode);
    tr.edge = ne.id;
    tr.dir = ndir;
    tr.s = startSForDir(ne, ndir);
    tr.trail.push({ edge: ne.id, dir: ndir, fromS: tr.s, toS: tr.s });
    // continue with remaining distance on new edge
    edge = ne;
  }
}

function updateTrail(tr) {
  if (!tr.trail.length) tr.trail.push({ edge: tr.edge, dir: tr.dir, fromS: tr.s, toS: tr.s });
  const last = tr.trail[tr.trail.length - 1];
  if (last.edge === tr.edge) last.toS = tr.s;
  else tr.trail.push({ edge: tr.edge, dir: tr.dir, fromS: tr.s, toS: tr.s });
  // trim trail to a few segments
  if (tr.trail.length > 6) tr.trail.splice(0, tr.trail.length - 6);
}

function arrive(sim, tr, siding) {
  tr.state = "arrived";
  tr.arrivedTick = sim.tick;
  const late = sim.tick > tr.dueTick;
  tr.late = late;
  const combo = new ScoreComboEngine({ maxMultiplier: 5, comboStep: 2 });
  combo.streak = sim.combo;
  combo.multiplier = sim.multiplier;
  combo.score = sim.score;
  combo.bestStreak = sim.bestCombo;
  if (late) {
    sim.lateCount += 1;
    combo.miss();
    sim.combo = 0;
    sim.multiplier = 1;
    sim.score += 40;
  } else {
    const base = (KINDS[tr.kind] || KINDS.freight).base;
    const res = combo.hit(base);
    sim.combo = res.streak;
    sim.bestCombo = Math.max(sim.bestCombo, res.streak);
    sim.multiplier = res.multiplier;
    sim.score = res.score;
  }
  sim.arrivals.push({ id: tr.id, dest: tr.dest, kind: tr.kind, late, tick: sim.tick, siding: siding.code });
  emit(sim, late ? "late" : "arrive", { id: tr.id, dest: tr.dest, combo: sim.combo });
}

function occupiedIntervals(sim, tr) {
  const out = [];
  let need = tr.length;
  // walk trail backward from nose
  const trail = tr.trail.length ? tr.trail : [{ edge: tr.edge, dir: tr.dir, fromS: tr.s, toS: tr.s }];
  for (let i = trail.length - 1; i >= 0 && need > 0; i--) {
    const seg = trail[i];
    const edge = sim.yard.edges[seg.edge];
    if (!edge) continue;
    const noseS = i === trail.length - 1 ? tr.s : seg.toS;
    const backLimit = seg.dir === 1 ? 0 : edge.length;
    const avail = Math.abs(noseS - backLimit);
    const take = Math.min(need, avail);
    const tailS = noseS - seg.dir * take;
    out.push({ edge: seg.edge, fromS: tailS, toS: noseS });
    need -= take;
  }
  return out;
}

const CELL = 10;

function markCells(sim, tr, map) {
  const ivs = occupiedIntervals(sim, tr);
  for (const iv of ivs) {
    const lo = Math.min(iv.fromS, iv.toS);
    const hi = Math.max(iv.fromS, iv.toS);
    const c0 = Math.floor(lo / CELL);
    const c1 = Math.floor(hi / CELL);
    for (let c = c0; c <= c1; c++) {
      const key = iv.edge + ":" + c;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(tr.id);
    }
  }
}

function detectCollisions(sim) {
  const map = new Map();
  const active = sim.trains.filter((t) => t.state === "run" || t.state === "held");
  for (const tr of active) markCells(sim, tr, map);
  for (const [key, ids] of map) {
    const uniq = [...new Set(ids)];
    if (uniq.length > 1) {
      fail(sim, "collision", uniq.join(" & ") + " at " + key);
      for (const tr of active) if (uniq.includes(tr.id)) tr.state = "crashed";
      return;
    }
  }
}

function checkComplete(sim) {
  if (sim.status !== "running") return;
  const live = sim.trains.some((t) => t.state === "run" || t.state === "held");
  if (!live && sim.pending.length === 0 && sim.queue.length === 0 && sim.trains.length > 0) {
    sim.status = "complete";
    sim.finishedTick = sim.tick;
    emit(sim, "complete", {});
  }
  if (sim.tick > sim.level.timeLimitTicks && sim.status === "running") {
    fail(sim, "timetable-expired", "shift clock expired");
  }
}

export function stepSim(sim, actions = []) {
  if (sim.status !== "running") return sim;
  for (const a of actions) applyAction(sim, a);
  spawnDue(sim);
  if (sim.status !== "running") return sim;
  // move in stable id order
  const order = sim.trains.filter((t) => t.state === "run" || t.state === "held").sort((a, b) => a.id.localeCompare(b.id));
  for (const tr of order) {
    moveTrain(sim, tr);
    if (sim.status !== "running") break;
  }
  if (sim.status === "running") detectCollisions(sim);
  sim.tick += 1;
  checkComplete(sim);
  return sim;
}

export function snapshot(sim) {
  return {
    tick: sim.tick,
    status: sim.status,
    failReason: sim.failReason,
    score: sim.score,
    combo: sim.combo,
    bestCombo: sim.bestCombo,
    multiplier: sim.multiplier,
    lateCount: sim.lateCount,
    throws: sim.throws,
    switches: { ...sim.switches },
    signals: { ...sim.signals },
    queue: sim.queue.map((q) => ({ id: q.id, portal: q.portal, dest: q.dest, kind: q.kind })),
    pending: sim.pending.map((p) => ({ id: p.id, spawnTick: p.spawnTick, portal: p.portal, dest: p.dest, kind: p.kind, dueTick: p.dueTick, no: p.no })),
    trains: sim.trains.map((t) => ({
      id: t.id, no: t.no, kind: t.kind, dest: t.dest, edge: t.edge, dir: t.dir, s: t.s,
      state: t.state, length: t.length, late: t.late, dueTick: t.dueTick, holdTicks: t.holdTicks
    })),
    arrivals: sim.arrivals.slice()
  };
}

export function checksumSim(sim) {
  const snap = snapshot(sim);
  const text = JSON.stringify(snap);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function normalizeActions(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const a of raw.slice(0, 4000)) {
    if (!a || typeof a !== "object") continue;
    const tick = Math.floor(Number(a.tick));
    if (!Number.isFinite(tick) || tick < 0 || tick > 200000) continue;
    if (a.type !== "switch" && a.type !== "signal") continue;
    if (typeof a.id !== "string" || a.id.length > 12) continue;
    const item = { tick, type: a.type, id: a.id };
    if (a.value === "normal" || a.value === "reverse" || a.value === "clear" || a.value === "stop") item.value = a.value;
    out.push(item);
  }
  out.sort((a, b) => a.tick - b.tick);
  return out;
}

export function replayActions(level, actions, maxTicks = 20000) {
  const sim = createSim(level);
  const acts = normalizeActions(actions);
  let i = 0;
  const limit = Math.min(maxTicks, level.timeLimitTicks + 5);
  while (sim.status === "running" && sim.tick <= limit) {
    const batch = [];
    while (i < acts.length && acts[i].tick <= sim.tick) {
      if (acts[i].tick === sim.tick) batch.push(acts[i]);
      i++;
    }
    stepSim(sim, batch);
  }
  return sim;
}

export function scoreResult(sim) {
  const total = sim.level.schedule.length;
  const arrived = sim.arrivals.length;
  const onTime = sim.arrivals.filter((a) => !a.late).length;
  let stars = 0;
  if (sim.status === "complete") {
    stars = 1;
    if (sim.lateCount === 0) stars = 2;
    if (sim.lateCount === 0 && sim.bestCombo >= Math.min(3, total)) stars = 3;
    if (sim.lateCount === 0 && onTime === total) stars = 3;
  }
  return {
    status: sim.status,
    failReason: sim.failReason,
    score: sim.score,
    stars,
    arrived,
    total,
    onTime,
    lateCount: sim.lateCount,
    bestCombo: sim.bestCombo,
    multiplier: sim.multiplier,
    throws: sim.throws,
    ticks: sim.tick,
    checksum: checksumSim(sim)
  };
}

export function buildDailyShareCard(dateStr, result) {
  const rows = [];
  const marks = [];
  const arrivals = result.arrivals || [];
  for (const a of arrivals) marks.push(a.late ? "🟨" : "🟩");
  if (result.status !== "complete") marks.push("🟥");
  for (let i = 0; i < marks.length; i += 8) rows.push(marks.slice(i, i + 8).join(""));
  return formatShareCard({
    title: "RailLock",
    dateStr,
    mode: "DAILY TIMETABLE",
    score: result.score,
    stars: result.stars,
    gridRows: rows,
    tag: "DISPATCH COMBO x" + (result.bestCombo || 0)
  });
}

// ---------------------------------------------------------------- autopilot (verification + hint)

function routeEdges(yard, switchesIgnored) {
  return yard;
}

/** BFS route from train nose to destination siding. Returns list of {node, incoming, outgoing, switchId, need} */
export function planRoute(sim, tr) {
  const yard = sim.yard;
  const edge = yard.edges[tr.edge];
  const endNode = endNodeForDir(edge, tr.dir);
  const start = { node: endNode, incoming: tr.edge };
  const queue = [{ ...start, path: [] }];
  const seen = new Set([start.node + "|" + start.incoming]);
  while (queue.length) {
    const cur = queue.shift();
    const siding = yard.sidingByNode[cur.node];
    if (siding) {
      if (siding.code === tr.dest) return cur.path;
      continue;
    }
    const options = [];
    const sw = yard.switchByNode[cur.node];
    if (sw) {
      if (cur.incoming === sw.stem) {
        options.push({ edge: sw.normal, switchId: sw.id, need: "normal" });
        options.push({ edge: sw.reverse, switchId: sw.id, need: "reverse" });
      } else {
        options.push({ edge: sw.stem, switchId: null, need: null });
      }
    } else {
      for (const e of yard.incident[cur.node] || []) {
        if (e !== cur.incoming) options.push({ edge: e, switchId: null, need: null });
      }
    }
    for (const opt of options) {
      const e = yard.edges[opt.edge];
      const nextNode = otherEnd(e, cur.node);
      const key = nextNode + "|" + opt.edge;
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({
        node: nextNode,
        incoming: opt.edge,
        path: cur.path.concat([{ atNode: cur.node, outEdge: opt.edge, switchId: opt.switchId, need: opt.need, fromEdge: cur.incoming }])
      });
    }
  }
  return null;
}

function distToNodeAhead(sim, tr, nodeId) {
  // distance from nose to the end of current edge if that end is nodeId, else null
  const edge = sim.yard.edges[tr.edge];
  const endNode = endNodeForDir(edge, tr.dir);
  if (endNode !== nodeId) return null;
  const endS = tr.dir === 1 ? edge.length : 0;
  return Math.abs(endS - tr.s);
}

function blockOccupiedAhead(sim, g) {
  const yard = sim.yard;
  const edge = yard.edges[g.edge];
  const dir = g.dir;
  const endS = dir === 1 ? edge.length : 0;
  const regions = [{ edge: g.edge, lo: Math.min(g.at, endS), hi: Math.max(g.at, endS), skipBefore: g.at }];
  const endNode = endNodeForDir(edge, dir);
  const stack = [[endNode, g.edge]];
  const seen = new Set();
  let guard = 0;
  while (stack.length && guard++ < 60) {
    const [node, inc] = stack.pop();
    if (yard.sidingByNode[node]) continue;
    const sw = yard.switchByNode[node];
    let outs;
    if (sw) outs = inc === sw.stem ? [sw.normal, sw.reverse] : [sw.stem];
    else outs = yard.incident[node].filter((e) => e !== inc);
    for (const o of outs) {
      const e = yard.edges[o];
      const d = dirFromNode(e, node);
      const key = o + ":" + d;
      if (seen.has(key)) continue;
      seen.add(key);
      // stop region at the next signal facing this direction, if any
      const sigs = yard.signals.filter((x) => x.edge === o && x.dir === d);
      let cut = null;
      for (const x of sigs) {
        if (cut == null) cut = x.at;
        else if (d === 1 ? x.at < cut : x.at > cut) cut = x.at;
      }
      const fromS = startSForDir(e, d);
      const toS = cut == null ? (d === 1 ? e.length : 0) : cut;
      regions.push({ edge: o, lo: Math.min(fromS, toS), hi: Math.max(fromS, toS) });
      if (cut == null) stack.push([otherEnd(e, node), o]);
    }
  }
  for (const tr of sim.trains) {
    if (tr.state !== "run" && tr.state !== "held" && tr.state !== "crashed") continue;
    for (const iv of occupiedIntervals(sim, tr)) {
      for (const rg of regions) {
        if (rg.edge !== iv.edge) continue;
        const lo = Math.min(iv.fromS, iv.toS);
        const hi = Math.max(iv.fromS, iv.toS);
        if (hi >= rg.lo - 1 && lo <= rg.hi + 1) {
          // ignore a train that is entirely behind the signal on the signal edge
          if (rg.skipBefore != null && tr.edge === iv.edge) {
            // a train waiting at or approaching this signal is behind it, not in the block ahead
            if (dir === 1 && tr.s <= rg.skipBefore + 0.5) continue;
            if (dir === -1 && tr.s >= rg.skipBefore - 0.5) continue;
          }
          return true;
        }
      }
    }
  }
  return false;
}

export function autopilotActions(sim) {
  const actions = [];
  const live = sim.trains.filter((t) => t.state === "run" || t.state === "held");
  // Route setting: each facing switch is owned by the train that will reach it first.
  // Switches are only thrown while no train is committed on the approach (stem) edge.
  const want = {};
  for (const tr of live) {
    const route = planRoute(sim, tr);
    if (!route) continue;
    const edge = sim.yard.edges[tr.edge];
    const endS = tr.dir === 1 ? edge.length : 0;
    let d = Math.abs(endS - tr.s);
    for (const step of route) {
      if (step.switchId && step.need) {
        const prev = want[step.switchId];
        if (!prev || d < prev.d - 0.01 || (Math.abs(d - prev.d) <= 0.01 && tr.id < prev.id)) {
          want[step.switchId] = { need: step.need, d, id: tr.id };
        }
      }
      d += sim.yard.edges[step.outEdge].length;
    }
  }
  for (const sw of sim.yard.switches) {
    const w = want[sw.id];
    if (!w || sim.switches[sw.id] === w.need) continue;
    if (switchLocked(sim, sw)) continue;
    const committed = live.some((o) => o.id !== w.id && occupiedIntervals(sim, o).some((iv) => iv.edge === sw.stem));
    if (committed) continue;
    actions.push({ type: "switch", id: sw.id, value: w.need });
  }
  const wantSignal = {};
  for (const g of sim.yard.signals) wantSignal[g.id] = "clear";

  // Automatic block protection: a signal shows stop while its protected block
  // (signal -> next signals / sidings, following every diverging branch) is occupied.
  for (const g of sim.yard.signals) {
    if (blockOccupiedAhead(sim, g)) wantSignal[g.id] = "stop";
  }

  for (const g of sim.yard.signals) {
    if (sim.signals[g.id] !== wantSignal[g.id]) actions.push({ type: "signal", id: g.id, value: wantSignal[g.id] });
  }
  return actions;
}

export function runAutopilot(level, maxTicks = 20000) {
  const sim = createSim(level);
  const log = [];
  const limit = Math.min(maxTicks, level.timeLimitTicks + 5);
  while (sim.status === "running" && sim.tick <= limit) {
    const acts = autopilotActions(sim);
    for (const a of acts) log.push({ tick: sim.tick, ...a });
    stepSim(sim, acts);
  }
  return { sim, log, result: scoreResult(sim) };
}

export function occupancyByEdge(sim) {
  const occ = {};
  for (const e of sim.yard.edgeList) occ[e.id] = false;
  for (const tr of sim.trains) {
    if (tr.state !== "run" && tr.state !== "held" && tr.state !== "crashed") continue;
    for (const iv of occupiedIntervals(sim, tr)) occ[iv.edge] = true;
  }
  return occ;
}

export function trainPose(sim, tr) {
  const edge = sim.yard.edges[tr.edge];
  if (!edge) return null;
  const nose = pointAt(edge, tr.s);
  return { x: nose.x, y: nose.y, angle: Math.atan2(nose.ty * tr.dir, nose.tx * tr.dir) };
}

// VoltWire isomorphic grid simulation (browser + Node). Zero dependencies.
// Served to the browser as /shared/grid.mjs and copied there by PublishKit.

export const DT = 0.1; // fixed simulation step, seconds
export const VERSION = "1.0.0";

// ---------------------------------------------------------------- PRNG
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

export function dailySeed(dateStr) {
  return hashString("voltwire-daily::" + dateStr);
}

export function isDateKey(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- Levels
// Node types: plant, breaker, junction, transformer, capacitor, sector, bus
// Junction: rotary selector. patterns[orient] lists neighbor ids tied together through the junction.
// Breaker: closed conducts to all neighbors; open isolates.
// Capacitor: always conducts through; mode HOLD | CHARGE | DISCHARGE.

const N = (id, type, x, y, label, extra = {}) => ({ id, type, x, y, label, ...extra });
const E = (a, b, via) => (via ? { a, b, via } : { a, b });

export const CAMPAIGN = [
  {
    id: 1,
    name: "Substation Alpha",
    subtitle: "Learn the rotary junctions. Keep Riverside & Old Depot lit through the evening ramp.",
    duration: 75,
    par: 0.95,
    parTrips: 0,
    hint: "Click a junction to rotate which lines it ties together. Watch the amber load readouts.",
    nodes: [
      N("P1", "plant", 90, 320, "ALPHA GEN", { capacity: 64 }),
      N("B1", "breaker", 230, 320, "BRK-1", { rating: 110 }),
      N("J1", "junction", 400, 320, "JCT-A", {
        rating: 100,
        neighbors: ["B1", "S1", "C1", "S2"],
        patterns: [["B1", "S1", "S2", "C1"], ["B1", "S1", "C1"], ["B1", "S2", "C1"], ["B1", "S1", "S2"]],
        orient: 0
      }),
      N("S1", "sector", 760, 150, "RIVERSIDE", { base: 34, profile: [[0, 0.8], [20, 1.0], [40, 1.35], [60, 1.1], [75, 0.9]] }),
      N("C1", "capacitor", 600, 320, "CAP-1", { store: 900, chargeRate: 22, dischargeRate: 30, initial: 260 }),
      N("S2", "sector", 760, 500, "OLD DEPOT", { base: 30, profile: [[0, 0.9], [25, 1.2], [45, 0.8], [60, 1.3], [75, 1.0]] })
    ],
    edges: [E("P1", "B1"), E("B1", "J1"), E("J1", "S1", [[600, 150]]), E("J1", "C1"), E("J1", "S2", [[600, 500]])]
  },
  {
    id: 2,
    name: "Foundry Row",
    subtitle: "A 48 MW transformer feeds the Foundry. When the pour starts, bypass it through the capacitor bank.",
    duration: 85,
    par: 0.94,
    parTrips: 0,
    hint: "Transformers burn out if pushed past their rating. Route around them before the heat hits 100%.",
    nodes: [
      N("P1", "plant", 80, 330, "FOUNDRY GEN", { capacity: 130 }),
      N("B1", "breaker", 210, 330, "BRK-1", { rating: 130 }),
      N("J1", "junction", 360, 330, "JCT-A", {
        rating: 120,
        neighbors: ["B1", "T1", "C1", "J2"],
        patterns: [["B1", "T1", "J2"], ["B1", "C1", "J2"], ["B1", "T1", "C1", "J2"], ["B1", "T1"]],
        orient: 0
      }),
      N("T1", "transformer", 540, 170, "XFMR-F", { rating: 46 }),
      N("S1", "sector", 820, 170, "FOUNDRY", { base: 36, profile: [[0, 0.7], [22, 0.9], [34, 1.6], [52, 1.7], [64, 1.0], [85, 0.8]] }),
      N("C1", "capacitor", 540, 330, "CAP BANK", { store: 420, chargeRate: 20, dischargeRate: 30, initial: 120 }),
      N("J2", "junction", 540, 500, "JCT-B", {
        rating: 90,
        neighbors: ["J1", "S2", "C1"],
        patterns: [["J1", "S2", "C1"], ["J1", "S2"], ["C1", "S2"]],
        orient: 0
      }),
      N("S2", "sector", 820, 500, "RAIL YARD", { base: 28, profile: [[0, 1.0], [30, 0.8], [50, 1.2], [70, 1.0], [85, 0.9]] })
    ],
    edges: [
      E("P1", "B1"), E("B1", "J1"),
      E("J1", "T1", [[360, 170]]), E("T1", "S1"),
      E("J1", "C1"), E("C1", "S1", [[700, 330], [700, 170]]),
      E("J1", "J2", [[360, 500]]), E("J2", "S2")
    ]
  },
  {
    id: 3,
    name: "Harbor Split",
    subtitle: "Two generators, two junctions. Balance Harbor & Cannery across the tie line as shifts overlap.",
    duration: 90,
    par: 0.93,
    parTrips: 1,
    hint: "Each plant has a limit. Use the tie junction to share load, and charge capacitors in the lulls.",
    nodes: [
      N("P1", "plant", 80, 160, "NORTH GEN", { capacity: 50 }),
      N("P2", "plant", 80, 500, "SOUTH GEN", { capacity: 52 }),
      N("B1", "breaker", 210, 160, "BRK-N", { rating: 80 }),
      N("B2", "breaker", 210, 500, "BRK-S", { rating: 90 }),
      N("J1", "junction", 370, 160, "JCT-N", {
        rating: 85,
        neighbors: ["B1", "S1", "J2", "C1"],
        patterns: [["B1", "S1", "J2", "C1"], ["B1", "S1", "C1"], ["B1", "J2", "S1"], ["S1", "J2", "C1"]],
        orient: 0
      }),
      N("J2", "junction", 370, 500, "JCT-S", {
        rating: 95,
        neighbors: ["B2", "S2", "J1", "C1"],
        patterns: [["B2", "S2", "J1", "C1"], ["B2", "S2", "C1"], ["B2", "J1", "S2"], ["S2", "J1"]],
        orient: 0
      }),
      N("C1", "capacitor", 560, 330, "TIE CAP", { store: 380, chargeRate: 22, dischargeRate: 34, initial: 80 }),
      N("S1", "sector", 830, 160, "HARBOR", { base: 40, profile: [[0, 0.8], [18, 1.5], [36, 1.6], [50, 0.9], [70, 1.2], [90, 1.0]] }),
      N("S2", "sector", 830, 500, "CANNERY", { base: 38, profile: [[0, 0.9], [20, 0.7], [40, 1.1], [55, 1.7], [74, 1.5], [90, 0.9]] })
    ],
    edges: [
      E("P1", "B1"), E("B1", "J1"), E("J1", "S1"),
      E("P2", "B2"), E("B2", "J2"), E("J2", "S2"),
      E("J1", "J2"),
      E("J1", "C1", [[560, 160]]), E("J2", "C1", [[560, 500]])
    ]
  },
  {
    id: 4,
    name: "Night Market",
    subtitle: "Three districts, staggered dinner-hour spikes. Capacitors are your only reserve.",
    duration: 100,
    par: 0.92,
    parTrips: 1,
    hint: "Set capacitors to CHARGE when demand dips, DISCHARGE when a district spikes past supply.",
    nodes: [
      N("P1", "plant", 70, 330, "MARKET GEN", { capacity: 86 }),
      N("B1", "breaker", 190, 330, "BRK-1", { rating: 120 }),
      N("J1", "junction", 320, 330, "JCT-A", {
        rating: 120,
        neighbors: ["B1", "T1", "J2", "C1"],
        patterns: [["B1", "T1", "J2"], ["B1", "C1", "J2"], ["B1", "T1", "J2", "C1"], ["B1", "T1", "C1"]],
        orient: 0
      }),
      N("T1", "transformer", 480, 140, "XFMR-M", { rating: 46 }),
      N("S1", "sector", 840, 140, "NIGHT MARKET", { base: 30, profile: [[0, 0.6], [25, 1.0], [42, 1.7], [58, 1.6], [75, 1.0], [100, 0.7]] }),
      N("J2", "junction", 480, 420, "JCT-B", {
        rating: 90,
        neighbors: ["J1", "S2", "S3", "C2"],
        patterns: [["J1", "S2", "S3", "C2"], ["J1", "S2", "C2"], ["J1", "S3", "C2"], ["J1", "S2", "S3"]],
        orient: 0
      }),
      N("C1", "capacitor", 480, 280, "CAP-A", { store: 360, chargeRate: 18, dischargeRate: 30, initial: 40 }),
      N("C2", "capacitor", 660, 560, "CAP-B", { store: 300, chargeRate: 16, dischargeRate: 26, initial: 30 }),
      N("S2", "sector", 840, 360, "LANTERN ST", { base: 26, profile: [[0, 0.8], [30, 1.3], [48, 0.8], [66, 1.5], [84, 1.2], [100, 0.9]] }),
      N("S3", "sector", 840, 540, "TRAM DEPOT", { base: 24, profile: [[0, 1.0], [20, 0.6], [40, 1.2], [60, 0.7], [80, 1.6], [100, 1.1]] })
    ],
    edges: [
      E("P1", "B1"), E("B1", "J1"),
      E("J1", "T1", [[320, 140]]), E("T1", "S1"),
      E("J1", "C1", [[400, 280]]), E("C1", "S1", [[660, 280], [660, 140]]),
      E("J1", "J2", [[320, 420]]),
      E("J2", "S2", [[660, 420], [660, 360]]), E("J2", "S3", [[560, 420], [560, 540]]),
      E("J2", "C2", [[480, 560]]), E("C2", "S3")
    ]
  },
  {
    id: 5,
    name: "Storm Front",
    subtitle: "Lightning trips breakers without warning. Reset them once they cool, and reroute meanwhile.",
    duration: 105,
    par: 0.9,
    parTrips: 9,
    storms: [18, 37, 55, 71, 88],
    hint: "A storm-tripped breaker shows OPEN. Click it to reclose after it cools below 40% heat.",
    nodes: [
      N("P1", "plant", 70, 180, "WEST GEN", { capacity: 90 }),
      N("P2", "plant", 70, 500, "EAST GEN", { capacity: 90 }),
      N("B1", "breaker", 200, 180, "BRK-W", { rating: 90 }),
      N("B2", "breaker", 200, 500, "BRK-E", { rating: 90 }),
      N("J1", "junction", 350, 180, "JCT-W", {
        rating: 100,
        neighbors: ["B1", "T1", "TIE", "C1"],
        patterns: [["B1", "T1", "TIE", "C1"], ["B1", "T1", "C1"], ["B1", "TIE", "T1"], ["T1", "TIE", "C1"]],
        orient: 0
      }),
      N("J2", "junction", 350, 500, "JCT-E", {
        rating: 100,
        neighbors: ["B2", "S3", "TIE", "C1"],
        patterns: [["B2", "S3", "TIE", "C1"], ["B2", "S3", "C1"], ["B2", "TIE", "S3"], ["S3", "TIE", "C1"]],
        orient: 0
      }),
      N("TIE", "breaker", 350, 340, "TIE BRK", { rating: 70 }),
      N("T1", "transformer", 560, 110, "XFMR-H", { rating: 52 }),
      N("C1", "capacitor", 560, 340, "STORM CAP", { store: 520, chargeRate: 24, dischargeRate: 40, initial: 200 }),
      N("S1", "sector", 850, 110, "HILLTOP", { base: 32, profile: [[0, 0.9], [30, 1.2], [50, 1.5], [70, 1.1], [105, 1.0]] }),
      N("S2", "sector", 850, 300, "CLINIC", { base: 22, critical: true, profile: [[0, 1.0], [40, 1.1], [80, 1.2], [105, 1.0]] }),
      N("S3", "sector", 850, 520, "DOCKS", { base: 34, profile: [[0, 0.8], [25, 1.4], [45, 1.0], [65, 1.6], [90, 1.2], [105, 0.9]] })
    ],
    edges: [
      E("P1", "B1"), E("B1", "J1"),
      E("P2", "B2"), E("B2", "J2"),
      E("J1", "TIE"), E("J2", "TIE"),
      E("J1", "T1", [[470, 180], [470, 110]]), E("T1", "S1"),
      E("J1", "C1", [[470, 180], [470, 340]]), E("J2", "C1", [[470, 500], [470, 340]]),
      E("C1", "S2"),
      E("C1", "S1", [[720, 340], [720, 110]]),
      E("J2", "S3")
    ]
  },
  {
    id: 6,
    name: "Metro Cascade",
    subtitle: "The whole metro on one board. A single burnout shifts load onto its neighbors — stop the cascade.",
    duration: 120,
    par: 0.9,
    parTrips: 9,
    storms: [46, 92],
    heatwave: [[60, 1.18], [100, 1.25]],
    hint: "Heatwave after 60s lowers equipment ratings. Keep every substation under 85% load.",
    nodes: [
      N("P1", "plant", 60, 150, "METRO GEN A", { capacity: 120 }),
      N("P2", "plant", 60, 520, "METRO GEN B", { capacity: 110 }),
      N("B1", "breaker", 180, 150, "BRK-A", { rating: 120 }),
      N("B2", "breaker", 180, 520, "BRK-B", { rating: 110 }),
      N("J1", "junction", 310, 150, "JCT-A", {
        rating: 150,
        neighbors: ["B1", "T1", "T2", "BUS", "C1"],
        patterns: [["B1", "T1", "T2", "BUS"], ["B1", "T1", "C1", "BUS"], ["B1", "T1", "T2", "C1", "BUS"], ["B1", "T2", "C1", "BUS"]],
        orient: 0
      }),
      N("J2", "junction", 310, 520, "JCT-B", {
        rating: 110,
        neighbors: ["B2", "T3", "C2", "BUS"],
        patterns: [["B2", "T3", "C2", "BUS"], ["B2", "T3", "BUS"], ["B2", "C2", "BUS"], ["B2", "T3", "C2"]],
        orient: 0
      }),
      N("BUS", "breaker", 310, 335, "BUS TIE", { rating: 80 }),
      N("T1", "transformer", 500, 80, "XFMR-1", { rating: 50 }),
      N("T2", "transformer", 500, 240, "XFMR-2", { rating: 66 }),
      N("T3", "transformer", 500, 440, "XFMR-3", { rating: 54 }),
      N("C1", "capacitor", 500, 335, "CAP-MID", { store: 460, chargeRate: 22, dischargeRate: 38, initial: 150 }),
      N("C2", "capacitor", 660, 600, "CAP-S", { store: 320, chargeRate: 16, dischargeRate: 28, initial: 60 }),
      N("J3", "junction", 680, 240, "JCT-C", {
        rating: 80,
        neighbors: ["T2", "C1", "S2", "S3"],
        patterns: [["T2", "C1", "S2", "S3"], ["T2", "S2", "S3"], ["C1", "S2", "S3"], ["T2", "C1", "S2"]],
        orient: 0
      }),
      N("S1", "sector", 860, 80, "UPTOWN", { base: 34, profile: [[0, 0.8], [25, 1.3], [45, 1.0], [70, 1.5], [95, 1.2], [120, 0.9]] }),
      N("S2", "sector", 860, 220, "MIDTOWN", { base: 30, profile: [[0, 1.0], [30, 0.8], [55, 1.5], [80, 1.6], [120, 1.1]] }),
      N("S3", "sector", 860, 360, "HOSPITAL", { base: 20, critical: true, profile: [[0, 1.0], [50, 1.1], [90, 1.3], [120, 1.1]] }),
      N("S4", "sector", 860, 500, "SOUTHWORKS", { base: 32, profile: [[0, 0.7], [20, 1.2], [40, 1.6], [65, 1.0], [90, 1.7], [120, 1.2]] })
    ],
    edges: [
      E("P1", "B1"), E("B1", "J1"),
      E("P2", "B2"), E("B2", "J2"),
      E("J1", "BUS"), E("J2", "BUS"),
      E("J1", "T1", [[400, 150], [400, 80]]), E("T1", "S1"),
      E("J1", "T2", [[400, 150], [400, 240]]), E("T2", "J3"),
      E("J1", "C1", [[420, 150], [420, 335]]), E("C1", "J3", [[600, 335], [600, 240]]),
      E("J2", "T3", [[400, 520], [400, 440]]), E("T3", "S4", [[700, 440], [700, 500]]),
      E("J2", "C2", [[310, 600]]), E("C2", "S4", [[780, 600], [780, 500]]),
      E("J3", "S2"), E("J3", "S3", [[760, 240], [760, 360]]),
      E("C1", "S3", [[640, 335], [640, 360]])
      , E("C1", "S1", [[760, 335], [760, 80]])
    ]
  }
];

export function getCampaignLevel(id) {
  const lvl = CAMPAIGN.find((l) => l.id === Number(id));
  return lvl ? structuredClone(lvl) : null;
}

// ---------------------------------------------------------------- Daily grid
export function getDailyLevel(dateStr) {
  if (!isDateKey(dateStr)) throw new Error("INVALID_DATE");
  const rng = mulberry32(dailySeed(dateStr));
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const baseIdx = 2 + Math.floor(rng() * 4); // templates from Harbor Split .. Metro Cascade
  const tpl = structuredClone(CAMPAIGN[baseIdx]);
  const scale = 0.92 + rng() * 0.22;
  for (const n of tpl.nodes) {
    if (n.type === "sector") {
      n.base = Math.round(n.base * scale * (0.9 + rng() * 0.2));
      // jitter profile timing
      n.profile = n.profile.map(([t, m], i) => [t, i === 0 ? m : Math.max(0.5, m * (0.85 + rng() * 0.3))]);
    }
    if (n.type === "transformer") n.rating = Math.round(n.rating * (1.0 + rng() * 0.12));
    if (n.type === "capacitor") n.initial = Math.round(n.store * (0.3 + rng() * 0.3));
  }
  const names = ["Copper Dawn", "Amber Peak", "Rust Belt Noon", "Filament Dusk", "Sodium Night"];
  tpl.id = "daily";
  tpl.dateKey = dateStr;
  tpl.name = "Daily Grid · " + pick(names);
  tpl.subtitle = "UTC " + dateStr + " — identical for every operator today.";
  tpl.duration = 90;
  tpl.par = 0.9;
  tpl.parTrips = 9;
  tpl.seed = dailySeed(dateStr);
  return tpl;
}

// ---------------------------------------------------------------- Endless
export function getEndlessLevel(seedStr = "surge") {
  const seed = hashString("voltwire-endless::" + seedStr);
  const rng = mulberry32(seed);
  const tpl = structuredClone(CAMPAIGN[5]);
  tpl.id = "endless";
  tpl.name = "Endless Surge";
  tpl.subtitle = "Storm and heatwave waves escalate until the grid blacks out.";
  tpl.duration = Infinity;
  tpl.par = 0.85;
  tpl.parTrips = 999;
  tpl.storms = [];
  tpl.heatwave = null;
  tpl.endless = true;
  tpl.seed = seed;
  for (const n of tpl.nodes) {
    if (n.type === "sector") n.base = Math.round(n.base * (0.9 + rng() * 0.2));
  }
  return tpl;
}

// ---------------------------------------------------------------- Simulation
function interp(profile, t) {
  if (!profile || !profile.length) return 1;
  if (t <= profile[0][0]) return profile[0][1];
  for (let i = 1; i < profile.length; i++) {
    const [t1, m1] = profile[i];
    const [t0, m0] = profile[i - 1];
    if (t <= t1) {
      const f = (t - t0) / Math.max(1e-9, t1 - t0);
      return m0 + (m1 - m0) * f;
    }
  }
  return profile[profile.length - 1][1];
}

export function createGame({ mode = "campaign", levelId = 1, date = null, seed = null } = {}) {
  let level;
  if (mode === "daily") level = getDailyLevel(date || utcDateKey());
  else if (mode === "endless") level = getEndlessLevel(seed || "surge");
  else {
    level = getCampaignLevel(levelId);
    if (!level) throw new Error("INVALID_LEVEL");
    mode = "campaign";
  }
  const seedNum = level.seed ?? hashString("voltwire-campaign::" + level.id);
  const rng = mulberry32(seedNum);
  const nodes = {};
  for (const n of level.nodes) {
    nodes[n.id] = {
      ...structuredClone(n),
      heat: 0,
      blown: false,
      load: 0,
      closed: n.type === "breaker" ? true : undefined,
      tripped: false,
      mode: n.type === "capacitor" ? "HOLD" : undefined,
      stored: n.type === "capacitor" ? n.initial || 0 : undefined,
      demand: 0,
      served: 0,
      brownout: 0,
      flow: 0
    };
  }
  const g = {
    mode,
    levelId: mode === "campaign" ? level.id : null,
    dateKey: level.dateKey || null,
    seed: seedNum,
    name: level.name,
    subtitle: level.subtitle,
    hint: level.hint || "",
    duration: level.duration,
    par: level.par,
    parTrips: level.parTrips,
    storms: (level.storms || []).slice(),
    heatwave: level.heatwave || null,
    endless: Boolean(level.endless),
    levelEdges: level.edges.map((e) => ({ ...e })),
    nodes,
    edges: [],
    time: 0,
    tick: 0,
    status: "running", // running | won | blackout
    stability: 100,
    blackoutMeter: 0,
    demanded: 0,
    delivered: 0,
    energyDemanded: 0,
    energyDelivered: 0,
    trips: 0,
    blownCount: 0,
    actions: 0,
    score: 0,
    wave: 1,
    waveDemandMul: 1,
    ratingMul: 1,
    events: [],
    log: [],
    nextStorm: 14,
    rngState: seedNum,
    freq: 60
  };
  // per-sector wobble phases
  for (const n of Object.values(nodes)) {
    if (n.type === "sector") n.phase = rng() * Math.PI * 2;
  }
  g.rngState = Math.floor(rng() * 4294967296) >>> 0;
  recompute(g);
  return g;
}

function rand(g) {
  // deterministic LCG advancing stored state
  g.rngState = (Math.imul(g.rngState, 1664525) + 1013904223) >>> 0;
  return g.rngState / 4294967296;
}

function nodeById(g, id) {
  return g.nodes[id];
}

export function junctionLinks(n) {
  if (n.type !== "junction") return null;
  return n.patterns[n.orient % n.patterns.length];
}

// Is the connection between node and neighbor permitted by node's own switching state?
function permits(n, otherId) {
  if (n.blown) return false;
  if (n.type === "breaker" && !n.closed) return false;
  if (n.type === "junction") return junctionLinks(n).includes(otherId);
  return true;
}

export function activeEdges(g) {
  const out = [];
  for (const e of g.levelEdges) {
    const a = g.nodes[e.a];
    const b = g.nodes[e.b];
    const live = permits(a, e.b) && permits(b, e.a);
    out.push({ ...e, live });
  }
  return out;
}

function components(g, edges) {
  const parent = {};
  for (const id of Object.keys(g.nodes)) parent[id] = id;
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  for (const e of edges) {
    if (!e.live) continue;
    const ra = find(e.a);
    const rb = find(e.b);
    if (ra !== rb) parent[ra] = rb;
  }
  const comps = new Map();
  for (const id of Object.keys(g.nodes)) {
    if (g.nodes[id].blown) continue;
    const r = find(id);
    if (!comps.has(r)) comps.set(r, []);
    comps.get(r).push(id);
  }
  return { comps, find };
}

function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) continue;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = 0; i < n; i++) x[i] = Math.abs(M[i][i]) < 1e-12 ? 0 : M[i][n] / M[i][i];
  return x;
}

function ratingOf(g, n) {
  return (n.rating || 9999) * g.ratingMul;
}

export function sectorDemand(g, n) {
  const wobble = 1 + 0.04 * Math.sin(g.time * 0.7 + n.phase);
  let waveMul = g.waveDemandMul;
  if (g.heatwave) waveMul *= interp(g.heatwave, g.time);
  const prof = g.endless ? 1 + 0.12 * Math.sin(g.time * 0.11 + n.phase) : interp(n.profile, g.time);
  return Math.max(0, n.base * prof * wobble * waveMul);
}

// Compute power flow for current switch state. Updates loads, served, edge flows.
export function recompute(g) {
  const edges = activeEdges(g);
  const { comps } = components(g, edges);
  for (const n of Object.values(g.nodes)) {
    n.load = 0;
    n.flow = 0;
    if (n.type === "sector") n.served = 0;
    if (n.type === "plant") n.output = 0;
    if (n.type === "capacitor") n.rate = 0;
  }
  for (const e of edges) e.flow = 0;

  let totalDemand = 0;
  let totalServed = 0;

  for (const ids of comps.values()) {
    const ns = ids.map((id) => g.nodes[id]);
    const sectors = ns.filter((n) => n.type === "sector");
    const plants = ns.filter((n) => n.type === "plant");
    const caps = ns.filter((n) => n.type === "capacitor");
    const demand = sectors.reduce((s, n) => s + n.demand, 0);
    const plantCap = plants.reduce((s, n) => s + n.capacity, 0);
    const dischargeCaps = caps.filter((c) => c.mode === "DISCHARGE" && c.stored > 0.01);
    const chargeCaps = caps.filter((c) => c.mode === "CHARGE" && c.stored < c.store - 0.01);
    const dischargeAvail = dischargeCaps.reduce((s, c) => s + Math.min(c.dischargeRate, c.stored / DT), 0);

    // DISCHARGE injects stored energy first, letting plants (and upstream gear) throttle down.
    const fromCaps = Math.min(demand, dischargeAvail);
    const fromPlants = Math.min(demand - fromCaps, plantCap);
    const served = fromPlants + fromCaps;
    const surplus = Math.max(0, plantCap - demand);
    const chargeRoom = chargeCaps.reduce((s, c) => s + Math.min(c.chargeRate, (c.store - c.stored) / DT), 0);
    const charging = Math.min(surplus, chargeRoom);

    const ratio = demand > 0 ? served / demand : 1;
    for (const s of sectors) s.served = s.demand * ratio;

    // injections
    const inj = {};
    for (const id of ids) inj[id] = 0;
    const plantOut = fromPlants + charging;
    for (const p of plants) {
      p.output = plantCap > 0 ? plantOut * (p.capacity / plantCap) : 0;
      inj[p.id] += p.output;
    }
    for (const c of dischargeCaps) {
      const r = dischargeAvail > 0 ? fromCaps * (Math.min(c.dischargeRate, c.stored / DT) / dischargeAvail) : 0;
      c.rate = -r;
      inj[c.id] += r;
    }
    for (const c of chargeCaps) {
      const room = Math.min(c.chargeRate, (c.store - c.stored) / DT);
      const r = chargeRoom > 0 ? charging * (room / chargeRoom) : 0;
      c.rate = r;
      inj[c.id] -= r;
    }
    for (const s of sectors) inj[s.id] -= s.served;

    totalDemand += demand;
    totalServed += served;

    // network solve
    const idx = new Map(ids.map((id, i) => [id, i]));
    const local = edges.filter((e) => e.live && idx.has(e.a) && idx.has(e.b));
    const n = ids.length;
    if (n >= 2 && local.length) {
      const L = Array.from({ length: n - 1 }, () => new Array(n - 1).fill(0));
      const b = new Array(n - 1).fill(0);
      for (const e of local) {
        const i = idx.get(e.a);
        const j = idx.get(e.b);
        if (i < n - 1) L[i][i] += 1;
        if (j < n - 1) L[j][j] += 1;
        if (i < n - 1 && j < n - 1) {
          L[i][j] -= 1;
          L[j][i] -= 1;
        }
      }
      for (let i = 0; i < n - 1; i++) b[i] = inj[ids[i]];
      const v = solveLinear(L, b);
      v.push(0);
      for (const e of local) {
        e.flow = v[idx.get(e.a)] - v[idx.get(e.b)];
      }
    }
    for (const id of ids) {
      const node = g.nodes[id];
      let sum = Math.abs(inj[id]);
      for (const e of local) if (e.a === id || e.b === id) sum += Math.abs(e.flow);
      node.load = sum / 2;
    }
  }

  g.edges = edges;
  g.demanded = totalDemand;
  g.delivered = totalServed;
  const supplyTotal = Object.values(g.nodes).filter((n) => n.type === "plant").reduce((s, n) => s + n.capacity, 0);
  const sag = totalDemand > 0 ? Math.min(1, totalServed / totalDemand) : 1;
  g.freq = 57.5 + 2.5 * sag + (supplyTotal > 0 ? 0 : 0);
}

function pushEvent(g, type, id, text) {
  g.events.push({ type, id, text, time: g.time });
  if (g.events.length > 40) g.events.shift();
}

export function applyAction(g, action) {
  if (!action || typeof action !== "object") return { ok: false, error: "INVALID_ACTION" };
  const n = g.nodes[action.id];
  if (!n) return { ok: false, error: "UNKNOWN_NODE" };
  if (g.status !== "running") return { ok: false, error: "GAME_OVER" };
  if (n.blown) return { ok: false, error: "NODE_BLOWN" };
  const op = action.op || "activate";
  if (n.type === "junction") {
    if (op === "activate" || op === "rotate") {
      const dir = action.dir === -1 ? -1 : 1;
      n.orient = (n.orient + dir + n.patterns.length) % n.patterns.length;
      g.actions++;
      pushEvent(g, "rotate", n.id, n.label + " → " + junctionLinks(n).map((x) => g.nodes[x].label).join(" + "));
    } else return { ok: false, error: "INVALID_OP" };
  } else if (n.type === "breaker") {
    if (op === "activate" || op === "toggle") {
      if (n.closed) {
        n.closed = false;
        n.tripped = false;
        pushEvent(g, "breaker", n.id, n.label + " OPENED");
      } else {
        if (n.heat > 0.4) return { ok: false, error: "BREAKER_HOT", message: n.label + " is still cooling" };
        n.closed = true;
        n.tripped = false;
        pushEvent(g, "breaker", n.id, n.label + " CLOSED");
      }
      g.actions++;
    } else return { ok: false, error: "INVALID_OP" };
  } else if (n.type === "capacitor") {
    const order = ["HOLD", "CHARGE", "DISCHARGE"];
    if (op === "activate") n.mode = order[(order.indexOf(n.mode) + 1) % 3];
    else if (op === "charge") n.mode = "CHARGE";
    else if (op === "discharge") n.mode = "DISCHARGE";
    else if (op === "hold") n.mode = "HOLD";
    else return { ok: false, error: "INVALID_OP" };
    g.actions++;
    pushEvent(g, "capacitor", n.id, n.label + " " + n.mode);
  } else {
    return { ok: false, error: "NOT_INTERACTIVE" };
  }
  g.log.push({ tick: g.tick, id: n.id, op, dir: action.dir === -1 ? -1 : 1 });
  recompute(g);
  return { ok: true };
}

function triggerStorm(g, target) {
  const breakers = Object.values(g.nodes).filter((n) => n.type === "breaker" && n.closed && !n.blown);
  if (!breakers.length) return;
  const b = target || breakers[Math.floor(rand(g) * breakers.length)];
  b.closed = false;
  b.tripped = true;
  b.heat = Math.max(b.heat, 0.55);
  g.trips++;
  pushEvent(g, "storm", b.id, "LIGHTNING STRIKE — " + b.label + " TRIPPED");
}

export function step(g, dt = DT) {
  if (g.status !== "running") return g;
  g.time += dt;
  g.tick += 1;

  // endless waves
  if (g.endless) {
    const wave = 1 + Math.floor(g.time / 25);
    if (wave !== g.wave) {
      g.wave = wave;
      pushEvent(g, "wave", null, "WAVE " + wave + " — " + (wave % 2 === 0 ? "HEATWAVE" : "STORM FRONT"));
    }
    g.waveDemandMul = 1 + 0.07 * (wave - 1);
    g.ratingMul = wave % 2 === 0 ? Math.max(0.78, 1 - 0.03 * wave) : 1;
    if (g.time >= g.nextStorm) {
      triggerStorm(g);
      g.nextStorm = g.time + Math.max(6, 16 - wave * 1.2) + rand(g) * 4;
    }
  } else if (g.storms.length) {
    while (g.storms.length && g.time >= g.storms[0]) {
      g.storms.shift();
      triggerStorm(g);
    }
  }

  for (const n of Object.values(g.nodes)) {
    if (n.type === "sector") n.demand = sectorDemand(g, n);
  }
  recompute(g);

  // capacitor storage
  for (const n of Object.values(g.nodes)) {
    if (n.type !== "capacitor" || n.blown) continue;
    if (n.rate > 0) n.stored = Math.min(n.store, n.stored + n.rate * dt * 0.92);
    else if (n.rate < 0) n.stored = Math.max(0, n.stored + n.rate * dt);
  }

  // thermal
  for (const n of Object.values(g.nodes)) {
    if (!["junction", "breaker", "transformer", "capacitor", "bus"].includes(n.type)) continue;
    if (n.blown) continue;
    const rating = ratingOf(g, n);
    const util = n.load / rating;
    if (n.type === "breaker" && !n.closed) {
      n.heat = Math.max(0, n.heat - 0.12 * dt);
      continue;
    }
    if (util > 0.85) {
      n.heat += (util - 0.85) * 0.55 * dt * (n.type === "transformer" ? 1.25 : 1);
    } else {
      n.heat -= 0.06 * dt;
    }
    n.heat = Math.max(0, Math.min(1.2, n.heat));
    n.util = util;
    if (n.heat >= 1) {
      if (n.type === "breaker") {
        n.closed = false;
        n.tripped = true;
        n.heat = 0.7;
        g.trips++;
        pushEvent(g, "trip", n.id, n.label + " OVERLOAD TRIP");
      } else {
        n.blown = true;
        g.blownCount++;
        pushEvent(g, "blown", n.id, n.label + " BURNED OUT — ARC FLASH");
      }
    }
  }
  recompute(g);

  // sector brownout + stability
  let worst = 0;
  for (const n of Object.values(g.nodes)) {
    if (n.type !== "sector") continue;
    const frac = n.demand > 0 ? n.served / n.demand : 1;
    const speed = n.critical ? 1.6 : 1;
    if (frac < 0.97) n.brownout = Math.min(1.5, n.brownout + (1 - frac) * 0.034 * dt * speed * 4);
    else n.brownout = Math.max(0, n.brownout - 0.05 * dt);
    worst = Math.max(worst, n.brownout);
  }
  g.blackoutMeter = worst;
  g.stability = Math.max(0, Math.round(100 * (1 - Math.min(1, worst))));

  g.energyDemanded += g.demanded * dt;
  g.energyDelivered += g.delivered * dt;

  if (worst >= 1) {
    g.status = "blackout";
    pushEvent(g, "blackout", null, "BLACKOUT — GRID COLLAPSE");
  } else if (!g.endless && g.time >= g.duration - 1e-9) {
    g.status = "won";
    pushEvent(g, "won", null, "SHIFT COMPLETE");
  }
  g.score = computeScore(g);
  return g;
}

export function efficiency(g) {
  return g.energyDemanded > 0 ? g.energyDelivered / g.energyDemanded : 1;
}

export function computeScore(g) {
  const eff = efficiency(g);
  const base = eff * 10000;
  const survival = g.endless ? g.time * 40 : g.time * 10;
  const penalty = g.trips * 150 + g.blownCount * 600 + g.actions * 5;
  return Math.max(0, Math.round(base + survival - penalty + (g.endless ? g.wave * 250 : 0)));
}

export function computeStars(g) {
  if (g.status === "blackout") return 0;
  if (g.status !== "won" && !g.endless) return 0;
  const eff = efficiency(g);
  if (g.endless) return eff >= 0.95 ? 3 : eff >= 0.85 ? 2 : 1;
  if (eff >= g.par && g.blownCount === 0 && g.trips <= g.parTrips) return 3;
  if (eff >= g.par - 0.08) return 2;
  return 1;
}

export function simulate(g, seconds, actions = []) {
  const steps = Math.round(seconds / DT);
  const byTick = new Map();
  for (const a of actions) {
    if (!byTick.has(a.tick)) byTick.set(a.tick, []);
    byTick.get(a.tick).push(a);
  }
  for (let i = 0; i < steps && g.status === "running"; i++) {
    const acts = byTick.get(g.tick);
    if (acts) for (const a of acts) applyAction(g, a);
    step(g);
  }
  return g;
}

// Replay a submitted action log authoritatively.
export function replayRun({ mode, levelId, date, seed, log, ticks }) {
  const g = createGame({ mode, levelId, date, seed });
  const clean = Array.isArray(log) ? log.slice(0, 5000) : [];
  const maxTicks = Math.max(0, Math.min(200000, Math.round(Number(ticks) || 0)));
  const byTick = new Map();
  for (const a of clean) {
    const t = Math.round(Number(a.tick));
    if (!Number.isFinite(t)) continue;
    if (!byTick.has(t)) byTick.set(t, []);
    byTick.get(t).push(a);
  }
  for (let i = 0; i < maxTicks && g.status === "running"; i++) {
    const acts = byTick.get(g.tick);
    if (acts) for (const a of acts) applyAction(g, { id: a.id, op: a.op, dir: a.dir });
    step(g);
  }
  return g;
}

export function checksum(g) {
  const parts = [g.tick, g.status, g.score, g.energyDelivered.toFixed(3), g.energyDemanded.toFixed(3), g.trips, g.blownCount];
  for (const id of Object.keys(g.nodes).sort()) {
    const n = g.nodes[id];
    parts.push(id, n.heat.toFixed(3), n.blown ? 1 : 0, n.orient ?? "", n.closed === undefined ? "" : n.closed ? 1 : 0, n.mode ?? "", n.stored === undefined ? "" : n.stored.toFixed(2));
  }
  return hashString(parts.join("|")).toString(16).padStart(8, "0");
}

const BAR = ["⬛", "🟫", "🟧", "🟨", "⬜"];
export function shareCard(g) {
  const eff = efficiency(g);
  const stars = computeStars(g);
  const sectors = Object.values(g.nodes).filter((n) => n.type === "sector");
  const row = sectors
    .map((s) => {
      const f = 1 - Math.min(1, s.brownout);
      return BAR[Math.max(0, Math.min(4, Math.round(f * 4)))];
    })
    .join("");
  const title = g.mode === "daily" ? "VOLTWIRE DAILY " + g.dateKey : g.mode === "endless" ? "VOLTWIRE ENDLESS SURGE" : "VOLTWIRE " + g.name.toUpperCase();
  const starStr = "★".repeat(stars) + "☆".repeat(3 - stars);
  const lines = [
    title,
    starStr + "  STABILITY " + g.stability + "%",
    row + "  EFF " + (eff * 100).toFixed(1) + "%",
    "⚡ " + Math.round(g.energyDelivered) + " / " + Math.round(g.energyDemanded) + " MW·s served",
    "BREAKER TRIPS " + g.trips + " · BURNOUTS " + g.blownCount + (g.endless ? " · WAVE " + g.wave : ""),
    g.status === "blackout" ? "✖ BLACKOUT at " + g.time.toFixed(0) + "s" : "✔ GRID HELD " + g.time.toFixed(0) + "s"
  ];
  return lines.join("\n");
}

export function publicLevel(level) {
  return level;
}

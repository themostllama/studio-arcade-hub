// LogicLock — rules-based generative boolean-gate circuit engine (zero AI, isomorphic).
// Forward-evaluated truth-table generator: a hidden valid switch vector is pushed
// through a layered DAG of AND/OR/XOR/NAND/NOT gates to produce the target LED signature,
// so every generated circuit is solvable by construction. Par is the proven minimum
// number of switch flips / jumper patches (BFS over the full 2^(inputs+jumpers) state space).

export const GATE_TYPES = ["AND", "OR", "XOR", "NAND", "NOT"];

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

export function isDateKey(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}
function shuffle(rng, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const CAMPAIGN = [
  { id: 1, name: "Cold Boot", tier: "TRAINING", inputs: 4, outputs: 3, layers: 2, jumpers: 0, gates: ["AND", "OR", "NOT"], scramble: 2, minPar: 2, brief: "Four bakelite toggles feed a two-stage AND/OR/NOT rack. Match the three lamp targets." },
  { id: 2, name: "Parity Bus", tier: "TRAINING", inputs: 4, outputs: 3, layers: 2, jumpers: 0, gates: ["XOR", "AND", "OR", "NOT"], scramble: 2, minPar: 2, brief: "XOR parity gates join the rack. Watch which lamps flip together." },
  { id: 3, name: "Inverted Rails", tier: "OPERATOR", inputs: 5, outputs: 3, layers: 3, jumpers: 0, gates: ["NAND", "AND", "OR", "XOR", "NOT"], scramble: 3, minPar: 3, brief: "NAND gates drive crimson inverted rails. Five toggles, three stages." },
  { id: 4, name: "Quad Lamp Bank", tier: "OPERATOR", inputs: 5, outputs: 4, layers: 3, jumpers: 0, gates: ["AND", "OR", "XOR", "NAND", "NOT"], scramble: 3, minPar: 3, brief: "A four-lamp signature. Every gate family is live." },
  { id: 5, name: "Patch Cord A", tier: "PATCH TECH", inputs: 5, outputs: 4, layers: 3, jumpers: 1, gates: ["AND", "OR", "XOR", "NAND", "NOT"], scramble: 3, minPar: 3, brief: "First patch bay: jumper J1 routes one gate input to socket A or B." },
  { id: 6, name: "Twin Patch Bay", tier: "PATCH TECH", inputs: 6, outputs: 4, layers: 3, jumpers: 2, gates: ["AND", "OR", "XOR", "NAND", "NOT"], scramble: 4, minPar: 4, brief: "Six toggles and two patch jumpers. Count every patch as a move." },
  { id: 7, name: "Five-Lamp Signature", tier: "MAINFRAME", inputs: 6, outputs: 5, layers: 4, jumpers: 2, gates: ["AND", "OR", "XOR", "NAND", "NOT"], scramble: 4, minPar: 4, brief: "Four logic stages drive a five-lamp signature." },
  { id: 8, name: "Night Shift Mainframe", tier: "MAINFRAME", inputs: 6, outputs: 5, layers: 4, jumpers: 3, gates: ["AND", "OR", "XOR", "NAND", "NOT"], scramble: 5, minPar: 5, brief: "The full rack: six toggles, three jumpers, five lamps." }
];

export function getCampaignSpec(id) {
  return CAMPAIGN.find((c) => c.id === Number(id)) || null;
}

function endlessSpec(round) {
  const r = Math.max(1, Math.floor(round));
  const inputs = Math.min(6, 4 + Math.floor((r - 1) / 2));
  const outputs = Math.min(5, 3 + Math.floor(r / 3));
  const jumpers = r < 3 ? 0 : Math.min(3, Math.floor((r - 1) / 2));
  const layers = r < 4 ? 2 + (r > 2 ? 1 : 0) : Math.min(4, 3 + Math.floor(r / 6));
  return {
    id: r,
    name: "Endless Rack " + String(r).padStart(2, "0"),
    tier: jumpers ? "PATCH TECH" : "OPERATOR",
    inputs,
    outputs,
    layers,
    jumpers,
    gates: r < 2 ? ["AND", "OR", "NOT", "XOR"] : ["AND", "OR", "XOR", "NAND", "NOT"],
    scramble: Math.min(inputs, 2 + Math.floor(r / 3)), minPar: Math.min(5, 2 + Math.floor(r / 3)),
    brief: "Endless Logic rack " + r + ". Difficulty climbs with every locked signature."
  };
}

function dailySpec(dateKey) {
  const n = hashString("logiclock-daily-shape:" + dateKey) % 3;
  return {
    id: 0,
    name: "Daily Patch " + dateKey,
    tier: "DAILY",
    inputs: 5 + (n === 2 ? 1 : 0),
    outputs: 4 + (n === 0 ? 0 : 1),
    layers: 3,
    jumpers: 1 + (n === 2 ? 1 : 0),
    gates: ["AND", "OR", "XOR", "NAND", "NOT"],
    scramble: 3,
    minPar: 3,
    brief: "One UTC-seeded patch per day. Same rack for every operator."
  };
}

// ---------- Evaluation ----------

export function evaluate(circuit, sw, jp) {
  const vals = {};
  circuit.inputs.forEach((inp, i) => { vals[inp.id] = sw[i] ? 1 : 0; });
  const resolve = (ref) => {
    if (ref && typeof ref === "object" && ref.jumper) {
      const j = circuit.jumpers.findIndex((x) => x.id === ref.jumper);
      const jumper = circuit.jumpers[j];
      return vals[jp[j] ? jumper.b : jumper.a] ? 1 : 0;
    }
    return vals[ref] ? 1 : 0;
  };
  for (const g of circuit.gates) {
    const ins = g.inputs.map(resolve);
    let v;
    switch (g.type) {
      case "AND": v = ins[0] & ins[1]; break;
      case "OR": v = ins[0] | ins[1]; break;
      case "XOR": v = ins[0] ^ ins[1]; break;
      case "NAND": v = 1 - (ins[0] & ins[1]); break;
      case "NOT": v = 1 - ins[0]; break;
      default: v = 0;
    }
    vals[g.id] = v;
  }
  return { vals, outputs: circuit.outputs.map((o) => vals[o.source] ? 1 : 0) };
}

export function matchesTarget(circuit, sw, jp) {
  const out = evaluate(circuit, sw, jp).outputs;
  return out.every((v, i) => v === circuit.outputs[i].target);
}

export function startState(circuit) {
  return { sw: circuit.inputs.map((i) => i.start), jp: circuit.jumpers.map((j) => j.start) };
}

// Apply a move list from the start state. Returns final state or throws on illegal moves.
export function replayMoves(circuit, moves) {
  const st = startState(circuit);
  if (!Array.isArray(moves)) throw new Error("INVALID_MOVES");
  if (moves.length > 400) throw new Error("TOO_MANY_MOVES");
  for (const m of moves) {
    if (!m || typeof m !== "object") throw new Error("INVALID_MOVE");
    if (m.kind === "switch") {
      const i = circuit.inputs.findIndex((x) => x.id === m.id);
      if (i < 0) throw new Error("UNKNOWN_SWITCH");
      st.sw[i] ^= 1;
    } else if (m.kind === "jumper") {
      const j = circuit.jumpers.findIndex((x) => x.id === m.id);
      if (j < 0) throw new Error("UNKNOWN_JUMPER");
      st.jp[j] ^= 1;
    } else {
      throw new Error("INVALID_MOVE_KIND");
    }
  }
  return st;
}

function stateKey(sw, jp) {
  let k = 0;
  sw.forEach((v, i) => { if (v) k |= 1 << i; });
  jp.forEach((v, i) => { if (v) k |= 1 << (sw.length + i); });
  return k;
}
function decodeKey(k, nIn, nJp) {
  const sw = [], jp = [];
  for (let i = 0; i < nIn; i++) sw.push((k >> i) & 1);
  for (let j = 0; j < nJp; j++) jp.push((k >> (nIn + j)) & 1);
  return { sw, jp };
}

// BFS distances from a state to the nearest solved state, plus the solved set.
export function solveFrom(circuit, sw, jp) {
  const nIn = circuit.inputs.length, nJp = circuit.jumpers.length;
  const bits = nIn + nJp;
  const total = 1 << bits;
  const solved = new Uint8Array(total);
  let solvedCount = 0;
  for (let k = 0; k < total; k++) {
    const s = decodeKey(k, nIn, nJp);
    if (matchesTarget(circuit, s.sw, s.jp)) { solved[k] = 1; solvedCount++; }
  }
  const start = stateKey(sw, jp);
  const dist = new Int16Array(total).fill(-1);
  const prev = new Int16Array(total).fill(-1);
  const queue = [start];
  dist[start] = 0;
  let goal = solved[start] ? start : -1;
  for (let qi = 0; qi < queue.length && goal < 0; qi++) {
    const k = queue[qi];
    for (let b = 0; b < bits; b++) {
      const nk = k ^ (1 << b);
      if (dist[nk] >= 0) continue;
      dist[nk] = dist[k] + 1;
      prev[nk] = k;
      if (solved[nk]) { goal = nk; break; }
      queue.push(nk);
    }
  }
  const path = [];
  if (goal >= 0) {
    let k = goal;
    while (k !== start) {
      const p = prev[k];
      const diff = k ^ p;
      const b = Math.log2(diff);
      path.push(b < nIn ? { kind: "switch", id: circuit.inputs[b].id } : { kind: "jumper", id: circuit.jumpers[b - nIn].id });
      k = p;
    }
  }
  return { distance: goal < 0 ? -1 : dist[goal], path, solvedCount, totalStates: total, goal: goal < 0 ? null : decodeKey(goal, nIn, nJp) };
}

export function hintMove(circuit, sw, jp) {
  const r = solveFrom(circuit, sw, jp);
  return r.path[0] || null;
}

export function computeStars(moves, par) {
  if (moves <= par) return 3;
  if (moves <= par + 2) return 2;
  return 1;
}

export function computeScore(moves, par, outputs) {
  return Math.max(100, 600 + outputs * 120 - Math.max(0, moves - par) * 70 - moves * 10);
}

export function shareCard(circuit, { moves, stars, dateKey }) {
  const lamps = circuit.outputs.map((o) => (o.target ? "🟩" : "⬛")).join("");
  const starStr = "★".repeat(stars) + "☆".repeat(3 - stars);
  const head = dateKey ? "LOGICLOCK · DAILY PATCH · " + dateKey : "LOGICLOCK · " + circuit.name.toUpperCase();
  return [head, "FLIPS " + String(moves).padStart(2, "0") + " · PAR " + String(circuit.par).padStart(2, "0") + " · " + starStr, lamps, circuit.inputs.length + " toggles · " + circuit.jumpers.length + " jumpers · " + circuit.outputs.length + " lamps locked"].join("\n");
}

// ---------- Generator ----------

function buildTopology(rng, spec) {
  const inputs = [];
  for (let i = 0; i < spec.inputs; i++) inputs.push({ id: "S" + i, label: String.fromCharCode(65 + i) });
  const gates = [];
  const jumpers = [];
  let prevLayer = inputs.map((i) => i.id);
  let allPrev = inputs.map((i) => i.id);
  const layerSizes = [];
  for (let l = 1; l <= spec.layers; l++) {
    const isLast = l === spec.layers;
    const size = isLast ? Math.max(spec.outputs, 3) : 3 + Math.floor(rng() * 2);
    layerSizes.push(size);
    const layerIds = [];
    for (let g = 0; g < size; g++) {
      let type = pick(rng, spec.gates);
      // keep inverters from dominating
      if (type === "NOT" && rng() < 0.45) type = pick(rng, spec.gates.filter((t) => t !== "NOT"));
      const id = "G" + (gates.length + 1);
      const ins = [];
      if (type === "NOT") {
        ins.push(pick(rng, l === 1 ? prevLayer : allPrev));
      } else {
        // first input from the immediately previous layer keeps the DAG layered and deep
        const a = pick(rng, prevLayer);
        let b = pick(rng, l === 1 || rng() < 0.6 ? prevLayer : allPrev);
        let guard = 0;
        while (b === a && guard++ < 10) b = pick(rng, allPrev);
        ins.push(a, b);
      }
      gates.push({ id, type, inputs: ins, layer: l });
      layerIds.push(id);
    }
    prevLayer = layerIds;
    allPrev = allPrev.concat(layerIds);
  }

  // Patch jumpers: rewire one gate input through a jumper with sockets A (original) and B (alternate).
  const candidates = shuffle(rng, gates.filter((g) => g.layer >= 2 || spec.layers === 2));
  for (let j = 0; j < spec.jumpers && j < candidates.length; j++) {
    const g = candidates[j];
    const slot = Math.floor(rng() * g.inputs.length);
    const original = g.inputs[slot];
    const earlier = [];
    for (const inp of inputs) earlier.push(inp.id);
    for (const og of gates) if (og.layer < g.layer) earlier.push(og.id);
    const alts = earlier.filter((x) => x !== original);
    const alt = pick(rng, alts);
    const jid = "J" + (j + 1);
    jumpers.push({ id: jid, label: jid, a: original, b: alt, gate: g.id, slot });
    g.inputs[slot] = { jumper: jid };
  }

  const lastLayer = gates.filter((g) => g.layer === spec.layers).map((g) => g.id);
  const order = shuffle(rng, lastLayer);
  const outputs = [];
  for (let o = 0; o < spec.outputs; o++) outputs.push({ id: "Y" + (o + 1), label: "Y" + (o + 1), source: order[o % order.length] });
  return { inputs, gates, jumpers, outputs, layers: spec.layers };
}

function outputDependsOnAll(circuit, witnessSw) {
  // Every input toggle must be able to change at least one lamp (with jumpers at solution position).
  const jp = circuit.jumpers.map(() => 0);
  const base = evaluate(circuit, witnessSw, jp).outputs.join("");
  return witnessSw.map((_, i) => {
    const sw = witnessSw.slice();
    sw[i] ^= 1;
    return evaluate(circuit, sw, jp).outputs.join("") !== base;
  });
}

export function generateCircuit(seedText, spec, meta = {}) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const rng = mulberry32(hashString(seedText + "#" + attempt));
    const topo = buildTopology(rng, spec);
    const circuit = { ...topo };
    const nIn = spec.inputs;

    // Hidden valid switch vector.
    const witness = Array.from({ length: nIn }, () => (rng() < 0.5 ? 0 : 1));
    if (witness.every((v) => v === witness[0])) witness[Math.floor(rng() * nIn)] ^= 1;
    const solvedJp = circuit.jumpers.map(() => 0);
    const target = evaluate(circuit, witness, solvedJp).outputs;
    circuit.outputs.forEach((o, i) => { o.target = target[i]; });
    if (target.every((v) => v === target[0]) && rng() < 0.5) continue;

    const influence = outputDependsOnAll(circuit, witness);
    if (influence.filter(Boolean).length < Math.min(nIn, 3)) continue;

    // Scramble switches away from the witness.
    const start = witness.slice();
    const order = shuffle(rng, start.map((_, i) => i));
    const flips = Math.max(1, Math.min(spec.scramble, nIn));
    for (let k = 0; k < flips; k++) start[order[k]] ^= 1;
    circuit.inputs.forEach((inp, i) => { inp.start = start[i]; });

    // Mis-patch some jumpers at start.
    circuit.jumpers.forEach((j, idx) => { j.solution = 0; j.start = rng() < 0.6 ? 1 : 0; });

    if (matchesTarget(circuit, start, circuit.jumpers.map((j) => j.start))) continue;
    const sol = solveFrom(circuit, start, circuit.jumpers.map((j) => j.start));
    if (sol.distance < (spec.minPar || 2)) continue;

    circuit.par = sol.distance;
    circuit.solutionCount = sol.solvedCount;
    circuit.seed = seedText;
    circuit.attempt = attempt;
    Object.assign(circuit, meta);
    // Witness is kept for verification only; public view strips it.
    circuit.witness = { sw: witness, jp: solvedJp };
    return circuit;
  }
  throw new Error("Generator failed for seed " + seedText);
}

export function getCampaignCircuit(id) {
  const spec = getCampaignSpec(id);
  if (!spec) return null;
  return generateCircuit("logiclock-campaign-" + spec.id, spec, { mode: "campaign", id: spec.id, name: spec.name, tier: spec.tier, brief: spec.brief });
}

export function getDailyCircuit(dateKey = utcDateKey()) {
  if (!isDateKey(dateKey)) throw new Error("INVALID_DATE");
  const spec = dailySpec(dateKey);
  return generateCircuit("logiclock-daily-" + dateKey, spec, { mode: "daily", dateKey, name: spec.name, tier: spec.tier, brief: spec.brief });
}

export function getEndlessCircuit(round = 1, seed = "rack") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const s = String(seed || "rack").slice(0, 40);
  const spec = endlessSpec(r);
  return generateCircuit("logiclock-endless-" + s + "-" + r, spec, { mode: "endless", round: r, runSeed: s, name: spec.name, tier: spec.tier, brief: spec.brief });
}

export function resolveCircuit({ mode = "campaign", id = 1, date, round = 1, seed = "rack" } = {}) {
  if (mode === "daily") return getDailyCircuit(date || utcDateKey());
  if (mode === "endless") return getEndlessCircuit(round, seed);
  return getCampaignCircuit(id);
}

// Strip verification-only data before sending to a client.
export function publicCircuit(circuit) {
  const c = JSON.parse(JSON.stringify(circuit));
  delete c.witness;
  for (const j of c.jumpers) delete j.solution;
  return c;
}

// LoopWeave circuit engine — rules-based generative closed-loop perimeter puzzle (zero AI).
// Isomorphic: runs in Node 24 and the browser. No imports.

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

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------- lattice geometry ----------
// A dots x dots dot grid holds n = dots-1 cells per side.
// Edges: H[(n+1)][n] horizontal, V[n][n+1] vertical.
export function makeLattice(dots) {
  const n = dots - 1;
  const hCount = (n + 1) * n;
  const vCount = n * (n + 1);
  const hIdx = (r, c) => r * n + c;
  const vIdx = (r, c) => hCount + r * (n + 1) + c;
  const edgeCount = hCount + vCount;
  const cellEdges = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) cellEdges.push([hIdx(r, c), hIdx(r + 1, c), vIdx(r, c), vIdx(r, c + 1)]);
  }
  const vertexEdges = [];
  for (let r = 0; r <= n; r++) {
    for (let c = 0; c <= n; c++) {
      const list = [];
      if (c > 0) list.push(hIdx(r, c - 1));
      if (c < n) list.push(hIdx(r, c));
      if (r > 0) list.push(vIdx(r - 1, c));
      if (r < n) list.push(vIdx(r, c));
      vertexEdges.push(list);
    }
  }
  const edgeCells = Array.from({ length: edgeCount }, () => []);
  cellEdges.forEach((es, ci) => es.forEach((e) => edgeCells[e].push(ci)));
  const edgeVertices = Array.from({ length: edgeCount }, () => []);
  vertexEdges.forEach((es, vi) => es.forEach((e) => edgeVertices[e].push(vi)));
  const edgeEnds = [];
  for (let r = 0; r <= n; r++) for (let c = 0; c < n; c++) edgeEnds.push([[r, c], [r, c + 1]]);
  for (let r = 0; r < n; r++) for (let c = 0; c <= n; c++) edgeEnds.push([[r, c], [r + 1, c]]);
  return { dots, n, hCount, vCount, edgeCount, hIdx, vIdx, cellEdges, vertexEdges, edgeCells, edgeVertices, edgeEnds };
}

const latticeCache = new Map();
export function lattice(dots) {
  if (!latticeCache.has(dots)) latticeCache.set(dots, makeLattice(dots));
  return latticeCache.get(dots);
}

// ---------- region growth ----------
function hasHole(region, n) {
  // Flood the complement from a padded outside border (8-connectivity not needed: holes are 4-separated).
  const seen = new Uint8Array(n * n);
  const stack = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if ((r === 0 || c === 0 || r === n - 1 || c === n - 1) && !region[r * n + c]) {
      seen[r * n + c] = 1;
      stack.push(r * n + c);
    }
  }
  while (stack.length) {
    const i = stack.pop();
    const r = Math.floor(i / n), c = i % n;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      const j = rr * n + cc;
      if (!seen[j] && !region[j]) { seen[j] = 1; stack.push(j); }
    }
  }
  for (let i = 0; i < n * n; i++) if (!region[i] && !seen[i]) return true;
  return false;
}

export function boundaryEdges(region, L) {
  const { n } = L;
  const inside = (r, c) => r >= 0 && c >= 0 && r < n && c < n && region[r * n + c] === 1;
  const edges = new Uint8Array(L.edgeCount);
  for (let r = 0; r <= n; r++) for (let c = 0; c < n; c++) {
    if (inside(r - 1, c) !== inside(r, c)) edges[L.hIdx(r, c)] = 1;
  }
  for (let r = 0; r < n; r++) for (let c = 0; c <= n; c++) {
    if (inside(r, c - 1) !== inside(r, c)) edges[L.vIdx(r, c)] = 1;
  }
  return edges;
}

export function analyzeLines(lines, L) {
  // Returns { loop: bool, components, length, degreesOk }
  const deg = new Int32Array(L.vertexEdges.length);
  const adj = Array.from({ length: deg.length }, () => []);
  let length = 0;
  for (let e = 0; e < L.edgeCount; e++) {
    if (lines[e] !== 1) continue;
    length++;
    const [a, b] = L.edgeVertices[e];
    deg[a]++; deg[b]++;
    adj[a].push(b); adj[b].push(a);
  }
  let degreesOk = true;
  for (let v = 0; v < deg.length; v++) if (deg[v] !== 0 && deg[v] !== 2) degreesOk = false;
  const seen = new Uint8Array(deg.length);
  let components = 0;
  for (let v = 0; v < deg.length; v++) {
    if (deg[v] === 0 || seen[v]) continue;
    components++;
    const st = [v];
    seen[v] = 1;
    while (st.length) {
      const u = st.pop();
      for (const w of adj[u]) if (!seen[w]) { seen[w] = 1; st.push(w); }
    }
  }
  return { loop: length > 0 && degreesOk && components === 1, components, length, degreesOk };
}

function regionOk(region, L) {
  if (hasHole(region, L.n)) return false;
  const b = boundaryEdges(region, L);
  return analyzeLines(b, L).loop;
}

export function growRegion(dots, rng, targetSize) {
  const L = lattice(dots);
  const n = L.n;
  const region = new Uint8Array(n * n);
  const start = Math.floor(rng() * n * n);
  region[start] = 1;
  let size = 1;
  const target = targetSize || Math.round(n * n * (0.45 + rng() * 0.25));
  let guard = 0;
  while (size < target && guard++ < 500) {
    const frontier = [];
    for (let i = 0; i < n * n; i++) {
      if (region[i]) continue;
      const r = Math.floor(i / n), c = i % n;
      const adj = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dr, dc]) => {
        const rr = r + dr, cc = c + dc;
        return rr >= 0 && cc >= 0 && rr < n && cc < n && region[rr * n + cc];
      });
      if (adj) frontier.push(i);
    }
    shuffle(frontier, rng);
    let added = false;
    for (const i of frontier) {
      region[i] = 1;
      if (regionOk(region, L)) { size++; added = true; break; }
      region[i] = 0;
    }
    if (!added) break;
  }
  return { region, size };
}

export function cellClues(region, L) {
  const b = boundaryEdges(region, L);
  const clues = [];
  for (let ci = 0; ci < L.n * L.n; ci++) clues.push(L.cellEdges[ci].reduce((s, e) => s + b[e], 0));
  return { clues, boundary: b };
}

// ---------- solver ----------
// Edge state: 0 unknown, 1 line, 2 cross.
export function solvePuzzle(dots, clues, { limit = 2, nodeLimit = 200000 } = {}) {
  const L = lattice(dots);
  const st = new Uint8Array(L.edgeCount);
  const solutions = [];
  let nodes = 0;
  let aborted = false;

  function propagate(trail) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let ci = 0; ci < clues.length; ci++) {
        const k = clues[ci];
        if (k === null || k === undefined) continue;
        const es = L.cellEdges[ci];
        let lines = 0, unk = 0;
        for (const e of es) { if (st[e] === 1) lines++; else if (st[e] === 0) unk++; }
        if (lines > k || lines + unk < k) return false;
        if (unk > 0 && (lines === k || lines + unk === k)) {
          const val = lines === k ? 2 : 1;
          for (const e of es) if (st[e] === 0) { st[e] = val; trail.push(e); }
          changed = true;
        }
      }
      for (let vi = 0; vi < L.vertexEdges.length; vi++) {
        const es = L.vertexEdges[vi];
        let lines = 0, unk = 0;
        for (const e of es) { if (st[e] === 1) lines++; else if (st[e] === 0) unk++; }
        if (lines > 2) return false;
        if (lines === 2 && unk > 0) {
          for (const e of es) if (st[e] === 0) { st[e] = 2; trail.push(e); }
          changed = true;
        } else if (lines === 1) {
          if (unk === 0) return false;
          if (unk === 1) {
            for (const e of es) if (st[e] === 0) { st[e] = 1; trail.push(e); }
            changed = true;
          }
        } else if (lines === 0 && unk === 1) {
          for (const e of es) if (st[e] === 0) { st[e] = 2; trail.push(e); }
          changed = true;
        }
      }
      // Loop closure: a closed cycle may not coexist with other lines or open ends.
      const info = loopStatus();
      if (info.bad) return false;
      if (info.closed) {
        for (let e = 0; e < L.edgeCount; e++) {
          if (st[e] === 0) { st[e] = 2; trail.push(e); changed = true; }
        }
      }
    }
    return true;
  }

  function loopStatus() {
    const deg = new Int32Array(L.vertexEdges.length);
    const adj = Array.from({ length: deg.length }, () => []);
    let lines = 0;
    for (let e = 0; e < L.edgeCount; e++) {
      if (st[e] !== 1) continue;
      lines++;
      const [a, b] = L.edgeVertices[e];
      deg[a]++; deg[b]++;
      adj[a].push(b); adj[b].push(a);
    }
    const seen = new Uint8Array(deg.length);
    let closedComps = 0, openComps = 0;
    for (let v = 0; v < deg.length; v++) {
      if (deg[v] === 0 || seen[v]) continue;
      const stck = [v];
      seen[v] = 1;
      let closed = true;
      while (stck.length) {
        const u = stck.pop();
        if (deg[u] !== 2) closed = false;
        for (const w of adj[u]) if (!seen[w]) { seen[w] = 1; stck.push(w); }
      }
      if (closed) closedComps++; else openComps++;
    }
    if (closedComps > 1) return { bad: true };
    if (closedComps === 1 && (openComps > 0)) return { bad: true };
    if (closedComps === 1 && lines < 4) return { bad: true };
    return { closed: closedComps === 1 };
  }

  function pickEdge() {
    // Prefer unknown edges touching a line endpoint.
    let fallback = -1;
    for (let e = 0; e < L.edgeCount; e++) {
      if (st[e] !== 0) continue;
      if (fallback < 0) fallback = e;
      for (const v of L.edgeVertices[e]) {
        let lines = 0;
        for (const f of L.vertexEdges[v]) if (st[f] === 1) lines++;
        if (lines === 1) return e;
      }
    }
    return fallback;
  }

  function search() {
    if (solutions.length >= limit || aborted) return;
    if (++nodes > nodeLimit) { aborted = true; return; }
    const trail = [];
    const ok = propagate(trail);
    if (ok) {
      const e = pickEdge();
      if (e < 0) {
        const lines = Uint8Array.from(st, (x) => (x === 1 ? 1 : 0));
        if (analyzeLines(lines, L).loop) solutions.push(Array.from(lines));
      } else {
        for (const val of [1, 2]) {
          const t2 = [];
          st[e] = val; t2.push(e);
          search();
          for (const x of t2) st[x] = 0;
          if (solutions.length >= limit || aborted) break;
        }
      }
    }
    for (const x of trail) st[x] = 0;
  }

  search();
  return { count: solutions.length, solutions, nodes, aborted };
}

// ---------- puzzle assembly ----------
function buildPuzzle({ dots, seedKey, clueRatio, name, id, mode }) {
  const L = lattice(dots);
  for (let attempt = 0; attempt < 40; attempt++) {
    const rng = mulberry32(hashString(seedKey + "#" + attempt));
    const { region, size } = growRegion(dots, rng);
    if (size < Math.max(4, Math.round(L.n * L.n * 0.3))) continue;
    const { clues: full, boundary } = cellClues(region, L);
    if (full.some((k) => k > 3)) continue;
    // Reveal a seeded subset, then add clues until the solution is unique.
    const order = shuffle(full.map((_, i) => i), rng);
    const clues = full.map(() => null);
    const revealCount = Math.max(3, Math.round(full.length * clueRatio));
    for (let i = 0; i < revealCount; i++) clues[order[i]] = full[order[i]];
    let res = solvePuzzle(dots, clues, { limit: 2 });
    let cursor = revealCount;
    while ((res.count !== 1 || res.aborted) && cursor < order.length) {
      clues[order[cursor]] = full[order[cursor]];
      cursor++;
      res = solvePuzzle(dots, clues, { limit: 2 });
    }
    if (res.count !== 1 || res.aborted) continue;
    const sol = res.solutions[0];
    const matches = sol.every((v, i) => v === boundary[i]);
    if (!matches) continue;
    const solutionEdges = [];
    boundary.forEach((v, i) => { if (v) solutionEdges.push(i); });
    return {
      key: mode + ":" + id,
      mode, id, name,
      dots, cells: L.n,
      clues,
      clueCount: clues.filter((k) => k !== null).length,
      regionSize: size,
      solution: solutionEdges,
      par: solutionEdges.length,
      unique: true,
      loopLength: solutionEdges.length,
      seedKey
    };
  }
  throw new Error("LoopWeave generator failed for " + seedKey);
}

export const CAMPAIGN = [
  { id: 1, name: "Foundation Line", dots: 5, clueRatio: 0.7, teaches: "Tap an edge to draw the loop. A number counts its cell's loop edges." },
  { id: 2, name: "Drafting Room", dots: 5, clueRatio: 0.6, teaches: "Tap again to mark an X where the loop cannot run." },
  { id: 3, name: "North Wing", dots: 6, clueRatio: 0.55, teaches: "The loop never branches and never crosses itself." },
  { id: 4, name: "Courtyard", dots: 6, clueRatio: 0.5, teaches: "A 0 means none of that cell's edges are on the loop." },
  { id: 5, name: "Service Corridor", dots: 6, clueRatio: 0.45, teaches: "Follow forced corners around a 3." },
  { id: 6, name: "Atrium Span", dots: 7, clueRatio: 0.45, teaches: "Larger sheet: trace long straight runs." },
  { id: 7, name: "Cantilever", dots: 7, clueRatio: 0.38, teaches: "Fewer numbers, longer deductions." },
  { id: 8, name: "Master Blueprint", dots: 7, clueRatio: 0.32, teaches: "The sparsest sheet in the set." }
];

const memo = new Map();
function cached(key, fn) {
  if (!memo.has(key)) memo.set(key, fn());
  return JSON.parse(JSON.stringify(memo.get(key)));
}

export function getCampaignPuzzle(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  return cached("campaign:" + spec.id, () => buildPuzzle({
    dots: spec.dots, seedKey: "loopweave-campaign-" + spec.id, clueRatio: spec.clueRatio,
    name: spec.name, id: spec.id, mode: "campaign"
  }));
}

export function getDailyPuzzle(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("date must be YYYY-MM-DD");
  return cached("daily:" + dateStr, () => {
    const rng = mulberry32(hashString("loopweave-daily::" + dateStr));
    const dots = 6 + Math.floor(rng() * 2);
    return buildPuzzle({ dots, seedKey: "loopweave-daily-" + dateStr, clueRatio: 0.42, name: "Daily Circuit " + dateStr, id: dateStr, mode: "daily" });
  });
}

export function getEndlessPuzzle(round = 1, seed = "circuit") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const s = String(seed || "circuit").slice(0, 40);
  return cached("endless:" + r + ":" + s, () => {
    const dots = r <= 2 ? 5 : r <= 5 ? 6 : 7;
    const clueRatio = Math.max(0.3, 0.62 - r * 0.03);
    return buildPuzzle({ dots, seedKey: "loopweave-endless-" + s + "-" + r, clueRatio, name: "Endless Loop " + String(r).padStart(2, "0"), id: r, mode: "endless" });
  });
}

// ---------- player-state evaluation ----------
// marks: array edgeCount of 0 unknown, 1 line, 2 cross
export function evaluateMarks(puzzle, marks) {
  const L = lattice(puzzle.dots);
  const lines = Array.from({ length: L.edgeCount }, (_, i) => (marks[i] === 1 ? 1 : 0));
  const info = analyzeLines(lines, L);
  const cellStatus = [];
  let cluesOk = true;
  for (let ci = 0; ci < puzzle.clues.length; ci++) {
    const k = puzzle.clues[ci];
    const count = L.cellEdges[ci].reduce((s, e) => s + lines[e], 0);
    let status = "none";
    if (k !== null) {
      if (count === k) status = "ok";
      else if (count > k) status = "over";
      else status = "under";
      if (count !== k) cluesOk = false;
    }
    cellStatus.push({ count, status });
  }
  const solved = info.loop && cluesOk;
  return { solved, loop: info.loop, cluesOk, cellStatus, lineCount: info.length, components: info.components };
}

export function scoreRun({ puzzle, marksUsed, hints, timeMs }) {
  const extra = Math.max(0, marksUsed - puzzle.par);
  let stars = 3;
  if (hints > 0 || extra > Math.ceil(puzzle.par * 0.5)) stars = 2;
  if (hints > 2 || extra > puzzle.par * 1.5) stars = 1;
  const score = Math.max(100, 1000 + puzzle.dots * 100 - extra * 15 - hints * 120 - Math.floor(Math.max(0, timeMs) / 5000) * 10);
  return { stars, score };
}

export function buildDailyShareCard(dateStr, puzzle, { marksUsed, hints, stars, streak = 0 }) {
  const L = lattice(puzzle.dots);
  const rows = [];
  for (let r = 0; r < L.n; r++) {
    let row = "";
    for (let c = 0; c < L.n; c++) {
      const k = puzzle.clues[r * L.n + c];
      row += k === null ? "\u00b7" : String(k);
    }
    rows.push(row);
  }
  const starStr = "\u2605".repeat(stars) + "\u2606".repeat(3 - stars);
  const lines = [
    "LOOPWEAVE DAILY CIRCUIT " + dateStr,
    starStr + " | " + puzzle.dots + "\u00d7" + puzzle.dots + " DOTS | MARKS " + marksUsed + "/" + puzzle.par + (hints ? " | HINTS " + hints : "")
  ];
  if (streak > 0) lines.push("STREAK " + streak + "d");
  lines.push(...rows);
  lines.push("One closed loop. Zero AI.");
  return lines.join("\n");
}

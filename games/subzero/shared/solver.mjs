
// Bounded hint/solution search for SubZero. Used by verify and the in-game survey hint.
import * as T from "./thermal.mjs";

const NB = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function neighbors(lv, c, r) {
  return NB.map(([dx, dy]) => [c + dx, r + dy]).filter(([nc, nr]) => nc >= 0 && nr >= 0 && nc < lv.cols && nr < lv.rows);
}

export function networkPlan(lv) {
  const blocked = new Set(lv.ridges.map(([c, r]) => T.key(c, r)));
  const domeKeys = new Set(lv.domes.map(([c, r]) => T.key(c, r)));
  const net = new Set([T.key(...lv.reactor)]);
  const placements = {};
  const remaining = lv.domes.map((d) => [...d]);
  let guard = 0;
  while (remaining.length && guard++ < 12) {
    let best = null;
    for (const d of remaining) {
      const adj = new Set(neighbors(lv, d[0], d[1]).filter(([c, r]) => T.terrainAt(lv, c, r) === "ice").map(([c, r]) => T.key(c, r)));
      for (const start of net) {
        const prev = {};
        const q = [start];
        const seen = new Set([start]);
        let found = null;
        while (q.length && !found) {
          const k = q.shift();
          if (adj.has(k)) { found = k; break; }
          const [c, r] = k.split(",").map(Number);
          for (const [nc, nr] of neighbors(lv, c, r)) {
            const nk = T.key(nc, nr);
            if (seen.has(nk) || blocked.has(nk) || domeKeys.has(nk)) continue;
            seen.add(nk);
            prev[nk] = k;
            q.push(nk);
          }
        }
        if (found) {
          const path = [];
          let k = found;
          while (k) { path.push(k); k = prev[k]; }
          path.reverse();
          if (!best || path.length < best.path.length) best = { path, d };
        }
      }
    }
    if (!best) break;
    for (const k of best.path) {
      const [c, r] = k.split(",").map(Number);
      if (T.terrainAt(lv, c, r) === "ice") {
        placements[k] = placements[k] || "pipe";
        net.add(k);
      }
    }
    remaining.splice(remaining.indexOf(best.d), 1);
  }
  return placements;
}

function simulate(lv, placements, boilerFn) {
  const g = T.createGame(lv);
  const actions = [];
  for (const [k, kind] of Object.entries(placements)) {
    const [c, r] = k.split(",").map(Number);
    const a = { t: "place", c, r, k: kind };
    if (!T.applyAction(g, a).ok) return null;
    actions.push(a);
  }
  for (let i = 0; i < lv.ticks; i++) {
    const v = boilerFn(i, g);
    if (v !== g.boiler) {
      T.applyAction(g, { t: "boiler", v });
      actions.push({ t: "boiler", v });
    }
    T.applyAction(g, { t: "advance" });
    actions.push({ t: "advance" });
    if (g.status === "lost") break;
  }
  return { g, actions, score: T.scoreGame(g) };
}

function combinations(arr, k) {
  const out = [];
  const rec = (start, chosen) => {
    if (chosen.length === k) { out.push([...chosen]); return; }
    for (let i = start; i < arr.length; i++) {
      chosen.push(arr[i]);
      rec(i + 1, chosen);
      chosen.pop();
    }
  };
  rec(0, []);
  return out;
}

const BOILERS = [
  () => 2,
  () => 1,
  () => 3,
  (i) => (i % 2 === 0 ? 3 : 1),
  (i, g) => (g.domes.some((d) => d.temp < -32) ? 3 : 1),
  (i, g) => (g.domes.some((d) => d.temp < -30) ? 3 : 2),
  (i, g) => (g.domes.some((d) => d.temp < -34) ? 2 : 1),
  (i) => (i >= 2 && i <= 6 ? 3 : 2)
];

export function findSolution(lv, { limit = 4000 } = {}) {
  const base = networkPlan(lv);
  const keys = Object.keys(base);
  const relayBudget = Math.min(lv.budget.relay || 0, keys.length);
  const batteryBudget = lv.budget.battery || 0;
  const nearDome = keys.filter((k) => {
    const [c, r] = k.split(",").map(Number);
    return lv.domes.some(([dc, dr]) => Math.abs(dc - c) + Math.abs(dr - r) === 1);
  });

  const relaySets = [[]];
  for (let k = 1; k <= relayBudget; k++) {
    const combos = combinations(keys, k);
    // Prefer upgrades spread along the trunk: keep enumeration but cap.
    for (const c of combos) relaySets.push(c);
    if (relaySets.length > 900) break;
  }
  const battSets = [[]];
  for (let k = 1; k <= Math.min(batteryBudget, nearDome.length); k++) {
    for (const c of combinations(nearDome, k)) battSets.push(c);
  }

  let best = null;
  let tried = 0;
  // Iterate relay counts from high to low so insulated networks are tried early.
  relaySets.sort((a, b) => b.length - a.length);
  for (const rs of relaySets) {
    for (const bs of battSets) {
      if (bs.some((b) => rs.includes(b))) continue;
      const p = { ...base };
      for (const k of rs) p[k] = "relay";
      for (const k of bs) p[k] = "battery";
      const counts = { pipe: 0, relay: 0, battery: 0 };
      for (const v of Object.values(p)) counts[v]++;
      if (counts.pipe > (lv.budget.pipe || 0)) continue;
      for (const bf of BOILERS) {
        if (tried++ > limit) return best;
        const res = simulate(lv, p, bf);
        if (res && res.g.status === "won") {
          if (!best || res.score.score > best.score.score) best = { actions: res.actions, placements: p, score: res.score, game: res.g };
          if (best.score.stars >= 3) return best;
        }
      }
    }
  }
  return best;
}

export function solutionActions(lv) {
  const s = findSolution(lv);
  return s ? s.actions : null;
}

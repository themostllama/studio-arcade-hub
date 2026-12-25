// BunkerBlitz — isomorphic ballistic artillery engine (Node 24 + browser, zero deps).
// World: x in [0, WORLD_W], elevation measured UP from the bottom. y up.
// Inlined ForgeKit core primitives (hashString, mulberry32, dailySeed) so this module is standalone when served at /shared/.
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

export const WORLD_W = 1000;
export const WORLD_H = 560;
export const GRAVITY = 220;
export const WIND_ACCEL = 9; // horizontal accel per wind unit (wind in -10..10)
export const DT = 1 / 240;
export const MAX_ARMOR = 100;
export const MAX_TURNS = 60; // 30 shots each, then armor decides
export const TURRET_X = [110, 890];

export const SHELLS = {
  he: { id: "he", name: "Standard HE", short: "HE", radius: 46, damage: 38, depth: 0.85, count: 3 },
  cluster: { id: "cluster", name: "Cluster Split", short: "CL", radius: 30, damage: 20, depth: 0.7, count: 2 },
  buster: { id: "buster", name: "Bunker-Buster", short: "BB", radius: 30, damage: 52, depth: 1.9, count: 2 }
};
export const SHELL_ORDER = ["he", "cluster", "buster"];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function speedForPower(power) {
  return 120 + (Math.max(0, Math.min(100, power)) / 100) * 380;
}

function smooth(arr, passes) {
  let a = arr;
  for (let p = 0; p < passes; p++) {
    const b = new Float64Array(a.length);
    for (let i = 0; i < a.length; i++) {
      const l = a[Math.max(0, i - 1)];
      const r = a[Math.min(a.length - 1, i + 1)];
      b[i] = (l + 2 * a[i] + r) / 4;
    }
    a = b;
  }
  return a;
}

/** Procedural ridge heightmap from a seed. Returns array of elevations (length WORLD_W+1). */
export function generateTerrain(seed) {
  const rng = mulberry32(typeof seed === "number" ? seed : hashString(String(seed)));
  const base = 120 + rng() * 70;
  const waves = [];
  for (let k = 0; k < 5; k++) {
    waves.push({ amp: (70 / (k + 1)) * (0.55 + rng() * 0.7), freq: (k + 1) * (0.8 + rng() * 0.9), phase: rng() * Math.PI * 2 });
  }
  const ridgeCenter = 0.38 + rng() * 0.24;
  const ridgeAmp = 60 + rng() * 90;
  const ridgeWidth = 0.06 + rng() * 0.08;
  const raw = new Float64Array(WORLD_W + 1);
  for (let x = 0; x <= WORLD_W; x++) {
    const t = x / WORLD_W;
    let h = base;
    for (const w of waves) h += w.amp * Math.sin(t * Math.PI * 2 * w.freq + w.phase);
    const d = (t - ridgeCenter) / ridgeWidth;
    h += ridgeAmp * Math.exp(-d * d);
    raw[x] = h;
  }
  const sm = smooth(raw, 3);
  // normalize into a pleasant band
  let mn = Infinity, mx = -Infinity;
  for (const v of sm) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
  const out = new Array(WORLD_W + 1);
  for (let x = 0; x <= WORLD_W; x++) {
    out[x] = Math.round((90 + ((sm[x] - mn) / Math.max(1, mx - mn)) * 250) * 100) / 100;
  }
  // flatten turret pads
  for (const tx of TURRET_X) {
    const pad = out[tx];
    for (let x = tx - 34; x <= tx + 34; x++) {
      const edge = Math.max(0, Math.abs(x - tx) - 22) / 12;
      out[x] = Math.round((pad * (1 - edge) + out[x] * edge) * 100) / 100;
    }
  }
  return out;
}

export function terrainAt(terrain, x) {
  if (x <= 0) return terrain[0];
  if (x >= WORLD_W) return terrain[WORLD_W];
  const i = Math.floor(x);
  const f = x - i;
  return terrain[i] * (1 - f) + terrain[i + 1] * f;
}

export function windSchedule(seed, turns = MAX_TURNS + 2) {
  const rng = mulberry32(hashString("wind::" + String(seed)));
  const out = [];
  let w = Math.round((rng() * 2 - 1) * 8);
  for (let i = 0; i < turns; i++) {
    out.push(w);
    w = Math.max(-10, Math.min(10, w + Math.round((rng() * 2 - 1) * 5)));
    if (rng() < 0.12) w = Math.round((rng() * 2 - 1) * 10);
  }
  return out;
}

export function dailySpec(dateStr) {
  const { seed } = dailySeed(dateStr, "bunkerblitz-ridge");
  return { dateStr, seed, terrain: generateTerrain(seed), winds: windSchedule(seed) };
}

export function randomSpec(seedStr) {
  const seed = hashString("skirmish::" + String(seedStr));
  return { seed, terrain: generateTerrain(seed), winds: windSchedule(seed) };
}

export function createMatch({ terrain, winds, seed = 0, dateStr = null }) {
  const t = terrain.slice();
  return {
    seed,
    dateStr,
    terrain: t,
    winds: winds.slice(),
    turn: 0,
    current: 0,
    players: [0, 1].map((i) => ({
      x: TURRET_X[i],
      y: terrainAt(t, TURRET_X[i]),
      armor: MAX_ARMOR,
      ammo: { he: SHELLS.he.count, cluster: SHELLS.cluster.count, buster: SHELLS.buster.count },
      shots: 0,
      hits: 0,
      damageDealt: 0
    })),
    winner: null,
    over: false,
    log: []
  };
}

export function cloneMatch(m) {
  return JSON.parse(JSON.stringify(m));
}

export function currentWind(m) {
  return m.winds[Math.min(m.turn, m.winds.length - 1)] ?? 0;
}

export function shellAvailable(player, shell) {
  if (shell === "he") return true;
  return (player.ammo[shell] ?? 0) > 0;
}

function muzzle(m, idx) {
  const p = m.players[idx];
  return { x: p.x, y: p.y + 16 };
}

/** Simulate one projectile until it hits terrain or leaves the world. */
function fly(terrain, start, vx, vy, wind, record) {
  let x = start.x, y = start.y;
  let t = 0;
  const ax = wind * WIND_ACCEL;
  const path = record ? [[Math.round(x * 10) / 10, Math.round(y * 10) / 10]] : null;
  let apex = { x, y };
  for (let step = 0; step < 240 * 30; step++) {
    const px = x, py = y;
    vx += ax * DT;
    vy -= GRAVITY * DT;
    x += vx * DT;
    y += vy * DT;
    t += DT;
    if (y > apex.y) apex = { x, y, vx, vy, t };
    if (record && step % 4 === 0) path.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
    if (x < -40 || x > WORLD_W + 40 || y < -200) {
      return { hit: false, x, y, t, path, apex };
    }
    if (vy < 0 || step > 2) {
      const g = terrainAt(terrain, x);
      if (y <= g && x >= 0 && x <= WORLD_W) {
        // interpolate impact
        const gp = terrainAt(terrain, px);
        const denom = (py - gp) - (y - g);
        const f = denom !== 0 ? Math.max(0, Math.min(1, (py - gp) / denom)) : 1;
        const ix = px + (x - px) * f;
        const iy = terrainAt(terrain, ix);
        if (record) path.push([Math.round(ix * 10) / 10, Math.round(iy * 10) / 10]);
        return { hit: true, x: ix, y: iy, t: t - DT + DT * f, path, apex };
      }
    }
  }
  return { hit: false, x, y, t, path, apex };
}

export function carveCrater(terrain, cx, radius, depth) {
  const r = radius;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(WORLD_W, Math.ceil(cx + r));
  for (let x = x0; x <= x1; x++) {
    const dx = x - cx;
    if (Math.abs(dx) >= r) continue;
    const bowl = Math.sqrt(r * r - dx * dx) * depth;
    terrain[x] = Math.round(Math.max(8, terrain[x] - bowl) * 100) / 100;
  }
}

function settleTurrets(m) {
  for (const p of m.players) p.y = Math.round(terrainAt(m.terrain, p.x) * 100) / 100;
}

function applyBlast(m, shooter, ix, iy, shell, events) {
  const spec = SHELLS[shell];
  carveCrater(m.terrain, ix, spec.radius, spec.depth);
  const dmg = [0, 0];
  for (let i = 0; i < 2; i++) {
    const p = m.players[i];
    const d = Math.hypot(p.x - ix, p.y + 8 - iy);
    if (d < spec.radius * 1.35) {
      const falloff = 1 - d / (spec.radius * 1.35);
      const amount = Math.round(spec.damage * Math.pow(falloff, 0.8));
      if (amount > 0) {
        p.armor = Math.max(0, p.armor - amount);
        dmg[i] += amount;
      }
    }
  }
  settleTurrets(m);
  events.push({ type: "blast", x: Math.round(ix * 10) / 10, y: Math.round(iy * 10) / 10, shell, radius: spec.radius, damage: dmg });
  return dmg;
}

/**
 * Fire a shot for the current player. Mutates match. Returns shot report with paths for animation.
 */
export function fireShot(m, { angle, power, shell }) {
  if (m.over) throw new Error("Match is over");
  const shooter = m.current;
  const p = m.players[shooter];
  angle = Math.max(5, Math.min(88, Number(angle)));
  power = Math.max(5, Math.min(100, Number(power)));
  if (!SHELLS[shell]) shell = "he";
  if (!shellAvailable(p, shell)) shell = "he";
  if (shell !== "he") p.ammo[shell] -= 1;
  p.shots += 1;

  const dir = shooter === 0 ? 1 : -1;
  const rad = (angle * Math.PI) / 180;
  const v = speedForPower(power);
  const wind = currentWind(m);
  const start = muzzle(m, shooter);
  const events = [];
  const paths = [];
  const terrainBefore = m.terrain.slice();
  const damage = [0, 0];

  const main = fly(m.terrain, start, dir * v * Math.cos(rad), v * Math.sin(rad), wind, true);
  paths.push(main.path);

  if (shell === "cluster" && main.hit) {
    // split near the apex into 3 bomblets
    const ax = main.apex;
    const splitVx = ax.vx ?? 0;
    const bomblets = [];
    for (const k of [-1, 0, 1]) {
      const b = fly(m.terrain, { x: ax.x, y: ax.y }, splitVx + k * 55 , 20, wind, true);
      bomblets.push(b);
      paths.push(b.path);
    }
    // trim main path to the split point for drawing
    const cut = main.path.findIndex((pt) => pt[1] >= ax.y - 0.01 && pt[0] !== main.path[0][0]);
    if (cut > 0) paths[0] = main.path.slice(0, cut + 1);
    events.push({ type: "split", x: Math.round(ax.x), y: Math.round(ax.y) });
    for (const b of bomblets) {
      if (b.hit) {
        const d = applyBlast(m, shooter, b.x, b.y, "cluster", events);
        damage[0] += d[0]; damage[1] += d[1];
      } else events.push({ type: "miss", x: Math.round(b.x), y: Math.round(b.y) });
    }
  } else if (main.hit) {
    const d = applyBlast(m, shooter, main.x, main.y, shell, events);
    damage[0] += d[0]; damage[1] += d[1];
  } else {
    events.push({ type: "miss", x: Math.round(main.x), y: Math.round(main.y) });
  }

  const enemy = 1 - shooter;
  if (damage[enemy] > 0) { p.hits += 1; p.damageDealt += damage[enemy]; }
  const report = {
    shooter, angle, power, shell, wind,
    paths, events, damage,
    flightTime: Math.round(main.t * 100) / 100,
    terrainBefore,
    armor: m.players.map((q) => q.armor)
  };

  // resolve end / next turn
  const a0 = m.players[0].armor, a1 = m.players[1].armor;
  m.turn += 1;
  if (a0 <= 0 || a1 <= 0) {
    m.over = true;
    m.winner = a0 <= 0 && a1 <= 0 ? (a0 === a1 ? -1 : a0 > a1 ? 0 : 1) : a0 <= 0 ? 1 : 0;
  } else if (m.turn >= MAX_TURNS) {
    m.over = true;
    m.winner = a0 === a1 ? -1 : a0 > a1 ? 0 : 1;
  } else {
    m.current = enemy;
  }
  report.over = m.over;
  report.winner = m.winner;
  m.log.push({ shooter, angle, power, shell, damage });
  return report;
}

/** Preview arc (no mutation) for the aiming reticle: first N points. */
export function previewArc(m, idx, angle, power, points = 26) {
  const dir = idx === 0 ? 1 : -1;
  const rad = (angle * Math.PI) / 180;
  const v = speedForPower(power);
  const start = muzzle(m, idx);
  const ax = currentWind(m) * WIND_ACCEL;
  let vx = dir * v * Math.cos(rad), vy = v * Math.sin(rad);
  let x = start.x, y = start.y;
  const out = [[x, y]];
  const step = 0.035;
  for (let i = 0; i < points; i++) {
    vx += ax * step; vy -= GRAVITY * step; x += vx * step; y += vy * step;
    out.push([x, y]);
  }
  return out;
}

/** Ballistic bot: coarse search over angle/power/shell on a cloned match, with seeded aim error. */
export function botChooseShot(m, { skill = 1, salt = 0 } = {}) {
  const idx = m.current;
  const enemy = m.players[1 - idx];
  const me = m.players[idx];
  let best = null;
  const shells = SHELL_ORDER.filter((s) => shellAvailable(me, s));
  for (const shell of shells) {
    for (let angle = 25; angle <= 80; angle += 2.5) {
      for (let power = 30; power <= 100; power += 2.5) {
        const c = cloneMatch(m);
        const r = fireShot(c, { angle, power, shell });
        const dealt = r.damage[1 - idx];
        const self = r.damage[idx];
        // prefer finishing blows, conserve special shells slightly
        let score = dealt * 3 - self * 4 - (shell === "he" ? 0 : 4);
        if (c.players[1 - idx].armor <= 0) score += 500;
        if (c.players[idx].armor <= 0) score -= 800;
        // tie-break: closer impact to enemy
        if (!best || score > best.score + 1e-9) best = { angle, power, shell, score, dealt };
      }
    }
  }
  const rng = mulberry32(hashString("bot::" + m.seed + "::" + m.turn + "::" + salt));
  const err = (1 - skill) * 6 + (m.turn < 2 ? 2.5 : 1.2);
  const angle = Math.max(5, Math.min(88, best.angle + (rng() * 2 - 1) * err));
  const power = Math.max(5, Math.min(100, best.power + (rng() * 2 - 1) * err * 0.8));
  void enemy;
  return { angle: Math.round(angle * 10) / 10, power: Math.round(power * 10) / 10, shell: best.shell, expected: best.dealt };
}

export function buildDailyShareCard(dateStr, m, playerIdx = 0) {
  const me = m.players[playerIdx];
  const won = m.winner === playerIdx;
  const draw = m.winner === -1;
  const acc = me.shots ? Math.round((me.hits / me.shots) * 100) : 0;
  const marks = m.log.filter((l) => l.shooter === playerIdx).map((l) => (l.damage[1 - playerIdx] >= 25 ? "💥" : l.damage[1 - playerIdx] > 0 ? "🎯" : "▫️")).join("");
  return [
    "BUNKERBLITZ Daily Ridge " + dateStr,
    (won ? "VICTORY" : draw ? "DRAW" : "DEFEAT") + " · " + me.shots + " shells · " + acc + "% on target",
    marks || "▫️",
    "Armor " + me.armor + " vs " + m.players[1 - playerIdx].armor
  ].join("\n");
}

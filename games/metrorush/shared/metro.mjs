// MetroRush — live commuter subway-line builder simulation.
// Deterministic fixed-tick simulation shared by the browser client and the Node server.
// Swiss transit cartography world: 1000 x 700 map units.

import { hashString, mulberry32, dailySeed, formatShareCard } from "../vendor/core.mjs";

export const MAP_W = 1000;
export const MAP_H = 700;
export const TICK_HZ = 30;
export const DAY_TICKS = 150; // 5 s per day at 1x
export const WEEK_TICKS = DAY_TICKS * 7;
export const SHAPES = ["circle", "triangle", "square"];
export const LINE_COLORS = [
  { id: "red", name: "RED", hex: "#d7263d" },
  { id: "blue", name: "BLUE", hex: "#1d4e89" },
  { id: "emerald", name: "EMERALD", hex: "#1b7f5a" },
  { id: "gold", name: "GOLD", hex: "#c8901a" }
];
export const STATION_CAPACITY = 6;
export const INTERCHANGE_BONUS = 4;
export const TRAIN_CAPACITY = 6;
export const OVERCROWD_TICKS = 40 * TICK_HZ; // seconds of crowding before a station closes the network
const TRAIN_SPEED = 5.2; // map units per tick
const DWELL_TICKS = 16;
const MAX_ACTIONS = 4000;

export const CITIES = [
  {
    id: 1, name: "Riverton", subtitle: "RIVER CITY", lines: 3, target: 45, threeStar: 70,
    river: [[470, -20], [500, 140], [455, 300], [520, 470], [490, 720]], riverWidth: 54,
    stationEvery: 330, paxEvery: 62, ramp: 0.965, brief: "A gentle river town. Learn to link circles, triangles and squares before the platforms fill."
  },
  {
    id: 2, name: "Lakehaven", subtitle: "LAKESIDE", lines: 3, target: 80, threeStar: 120,
    river: [[-20, 420], [180, 380], [330, 450], [420, 560], [470, 720]], riverWidth: 120, lake: true,
    stationEvery: 310, paxEvery: 56, ramp: 0.962, brief: "The lake cuts the south-west corner. Spend tunnels wisely to reach the shore stations."
  },
  {
    id: 3, name: "Crossford", subtitle: "TWIN FORKS", lines: 4, target: 120, threeStar: 175,
    river: [[300, -20], [340, 200], [420, 360], [380, 540], [440, 720]], riverWidth: 46,
    river2: [[420, 360], [620, 400], [820, 360], [1020, 420]],
    stationEvery: 290, paxEvery: 52, ramp: 0.96, brief: "Two rivers fork mid-map. Four lines and a well-placed interchange keep the forks moving."
  },
  {
    id: 4, name: "Northquay", subtitle: "HARBOUR QUAYS", lines: 4, target: 160, threeStar: 230,
    river: [[-20, 180], [200, 230], [380, 200], [560, 260], [700, 220], [1020, 280]], riverWidth: 70,
    stationEvery: 275, paxEvery: 48, ramp: 0.958, brief: "A harbour channel splits north from south. Bridge it early or the quays overflow."
  },
  {
    id: 5, name: "Stonebridge", subtitle: "OLD QUARTER", lines: 4, target: 210, threeStar: 300,
    river: [[620, -20], [560, 160], [640, 330], [560, 520], [610, 720]], riverWidth: 50,
    river2: [[-20, 520], [180, 470], [360, 520], [560, 520]],
    stationEvery: 260, paxEvery: 45, ramp: 0.955, brief: "Dense old-quarter demand. Stations arrive fast; redraw lines between weeks."
  },
  {
    id: 6, name: "Grand Meridian", subtitle: "CAPITAL", lines: 4, target: 270, threeStar: 380,
    river: [[-20, 330], [160, 300], [340, 370], [520, 330], [700, 390], [860, 340], [1020, 380]], riverWidth: 64,
    river2: [[520, 330], [560, 520], [520, 720]],
    stationEvery: 245, paxEvery: 42, ramp: 0.952, brief: "The capital. The Meridian river and its southern branch test every line you own."
  }
];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function riverList(city) {
  const list = [{ pts: city.river, w: city.riverWidth }];
  if (city.river2) list.push({ pts: city.river2, w: Math.round(city.riverWidth * 0.8) });
  return list;
}

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function inWater(city, x, y, pad = 0) {
  for (const r of riverList(city)) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      if (distToSeg(x, y, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]) < r.w / 2 + pad) return true;
    }
  }
  return false;
}

function orient(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}
function segsIntersect(a, b, c, d) {
  const o1 = orient(a[0], a[1], b[0], b[1], c[0], c[1]);
  const o2 = orient(a[0], a[1], b[0], b[1], d[0], d[1]);
  const o3 = orient(c[0], c[1], d[0], d[1], a[0], a[1]);
  const o4 = orient(c[0], c[1], d[0], d[1], b[0], b[1]);
  return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
}

// Does a track between two stations cross water (needs a tunnel)?
export function crossesWater(city, a, b) {
  if (inWater(city, (a.x + b.x) / 2, (a.y + b.y) / 2)) return true;
  for (const r of riverList(city)) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      if (segsIntersect([a.x, a.y], [b.x, b.y], r.pts[i], r.pts[i + 1])) return true;
    }
  }
  return false;
}

function cityById(id) {
  return CITIES.find((c) => c.id === id) || null;
}

export function resolveScenario({ mode = "campaign", cityId = 1, date, seed } = {}) {
  if (mode === "daily") {
    const d = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : utcDateKey();
    const ds = dailySeed(d, "metrorush-daily-commute");
    const city = CITIES[ds.seed % CITIES.length];
    return { mode, key: "daily:" + d, date: d, city, seed: ds.seed, label: "DAILY COMMUTE · " + d };
  }
  if (mode === "endless") {
    const s = typeof seed === "string" && seed.length && seed.length <= 40 ? seed : "rush";
    const h = hashString("metrorush-endless::" + s);
    const city = CITIES[h % CITIES.length];
    return { mode, key: "endless:" + s, seed: h, seedName: s, city, label: "ENDLESS RUSH" };
  }
  const id = Math.max(1, Math.min(6, Math.floor(Number(cityId) || 1)));
  const city = cityById(id);
  return { mode: "campaign", key: "campaign:" + id, cityId: id, city, seed: hashString("metrorush-city::" + id), label: city.name.toUpperCase() };
}

function buildStationSchedule(scn) {
  const rng = mulberry32(scn.seed ^ 0x9e3779b9);
  const city = scn.city;
  const stations = [];
  const shapesOrder = [0, 1, 2];
  // shuffle first three shapes
  for (let i = 2; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shapesOrder[i], shapesOrder[j]] = [shapesOrder[j], shapesOrder[i]];
  }
  let tick = 0;
  let every = city.stationEvery;
  for (let n = 0; n < 34; n++) {
    let placed = null;
    for (let tries = 0; tries < 400 && !placed; tries++) {
      const x = 70 + rng() * (MAP_W - 140);
      const y = 70 + rng() * (MAP_H - 150);
      if (inWater(city, x, y, 26)) continue;
      const minD = n < 3 ? 230 : 118;
      if (stations.some((s) => Math.hypot(s.x - x, s.y - y) < minD)) continue;
      placed = { x: Math.round(x), y: Math.round(y) };
    }
    if (!placed) break;
    let shape;
    if (n < 3) shape = SHAPES[shapesOrder[n]];
    else {
      const r = rng();
      // rare shapes appear later: squares uncommon, and after station 12 a chance of special already covered
      shape = r < 0.4 ? "circle" : r < 0.78 ? "triangle" : "square";
    }
    stations.push({ id: n, x: placed.x, y: placed.y, shape, tick });
    tick += n < 2 ? Math.round(every * 0.8) : Math.round(every);
    every = Math.max(150, every * 0.97);
  }
  return stations;
}

function buildPassengerSchedule(scn, stations) {
  const rng = mulberry32(scn.seed ^ 0x51f15e5d);
  const city = scn.city;
  const events = [];
  let tick = 200;
  let every = city.paxEvery;
  const horizon = WEEK_TICKS * 40;
  while (tick < horizon) {
    const present = stations.filter((s) => s.tick <= tick);
    if (present.length) {
      const st = present[Math.floor(rng() * present.length)];
      const options = SHAPES.filter((sh) => sh !== st.shape);
      // squares are rarer destinations early on but popular later
      let dest = options[Math.floor(rng() * options.length)];
      if (rng() < 0.25) dest = "circle";
      if (dest === st.shape) dest = options[0];
      events.push({ tick, station: st.id, dest });
    }
    // Past week 4 the city keeps growing: demand escalates so every run eventually ends.
    const week = tick / WEEK_TICKS;
    const escalate = week > 4 ? Math.pow(0.93, (week - 4) * 7) : 1;
    tick += Math.max(3, Math.round(every * (0.7 + rng() * 0.6) * escalate));
    every = Math.max(11, every * city.ramp);
  }
  return events;
}

export function buildScenario(opts) {
  const scn = resolveScenario(opts);
  const stations = buildStationSchedule(scn);
  const passengers = buildPassengerSchedule(scn, stations);
  return { ...scn, stations, passengers };
}

export function publicScenario(scn) {
  return {
    mode: scn.mode, key: scn.key, label: scn.label, date: scn.date || null, cityId: scn.city.id,
    city: {
      id: scn.city.id, name: scn.city.name, subtitle: scn.city.subtitle, lines: scn.city.lines, target: scn.city.target,
      brief: scn.city.brief, river: scn.city.river, river2: scn.city.river2 || null, riverWidth: scn.city.riverWidth
    },
    stations: scn.stations.length
  };
}

// ---------------- simulation ----------------

export function createGame(scn) {
  const g = {
    scn,
    tick: 0,
    stations: [],
    nextStationIdx: 0,
    nextPaxIdx: 0,
    lines: [], // { id, stops: [stationId], loop, trains: [train] }
    linesUnlocked: 2,
    maxLines: scn.city.lines,
    spareTrains: 3,
    tunnels: 3,
    interchangeTokens: 0,
    carriages: 0,
    delivered: 0,
    week: 1,
    status: "running", // running | upgrade | won | lost
    upgradeChoices: null,
    lostStation: null,
    nextTrainId: 1,
    events: [] // transient visual events (not hashed)
  };
  spawnStations(g);
  return g;
}

function spawnStations(g) {
  const sched = g.scn.stations;
  while (g.nextStationIdx < sched.length && sched[g.nextStationIdx].tick <= g.tick) {
    const s = sched[g.nextStationIdx++];
    g.stations.push({ id: s.id, x: s.x, y: s.y, shape: s.shape, queue: [], crowd: 0, interchange: false, born: g.tick });
    g.events.push({ type: "station", id: s.id });
  }
}

function stationById(g, id) {
  return g.stations.find((s) => s.id === id) || null;
}

export function stationCapacity(st) {
  return STATION_CAPACITY + (st.interchange ? INTERCHANGE_BONUS : 0);
}

function linesAt(g, stationId) {
  return g.lines.filter((l) => l.stops.includes(stationId));
}

// Lines reachable from a line through interchange transfers.
function reachableLines(g, lineId) {
  const seen = new Set([lineId]);
  const stack = [lineId];
  while (stack.length) {
    const cur = g.lines.find((l) => l.id === stack.pop());
    if (!cur) continue;
    for (const sid of cur.stops) {
      const st = stationById(g, sid);
      if (!st || !st.interchange) continue;
      for (const other of linesAt(g, sid)) {
        if (!seen.has(other.id)) { seen.add(other.id); stack.push(other.id); }
      }
    }
  }
  return seen;
}

export function lineCanServe(g, line, destShape) {
  for (const lid of reachableLines(g, line.id)) {
    const l = g.lines.find((x) => x.id === lid);
    if (l && l.stops.some((sid) => stationById(g, sid)?.shape === destShape)) {
      if (lid === line.id) return true;
      // transfer needed: this line must touch an interchange that leads onward
      return true;
    }
  }
  return false;
}

function lineHasShape(g, line, shape) {
  return line.stops.some((sid) => stationById(g, sid)?.shape === shape);
}

function canBoard(g, line, destShape) {
  if (line.stops.length < 2 || line.trains.length === 0) return false;
  if (lineHasShape(g, line, destShape)) return true;
  // needs a transfer: line must include an interchange connecting to a line that serves dest
  const reach = reachableLines(g, line.id);
  if (reach.size < 2) return false;
  const hasInterchange = line.stops.some((sid) => stationById(g, sid)?.interchange);
  if (!hasInterchange) return false;
  for (const lid of reach) {
    if (lid === line.id) continue;
    const l = g.lines.find((x) => x.id === lid);
    if (l && lineHasShape(g, l, destShape)) return true;
  }
  return false;
}

function segmentCrossings(g, aId, bId) {
  const a = stationById(g, aId), b = stationById(g, bId);
  if (!a || !b) return 0;
  return crossesWater(g.scn.city, a, b) ? 1 : 0;
}

function lineSegments(line) {
  const segs = [];
  for (let i = 0; i < line.stops.length - 1; i++) segs.push([line.stops[i], line.stops[i + 1]]);
  if (line.loop && line.stops.length > 2) segs.push([line.stops[line.stops.length - 1], line.stops[0]]);
  return segs;
}

export function tunnelsUsed(g) {
  let used = 0;
  for (const l of g.lines) for (const [a, b] of lineSegments(l)) used += segmentCrossings(g, a, b);
  return used;
}

function isEndpoint(line, sid) {
  if (line.loop) return false;
  return line.stops[0] === sid || line.stops[line.stops.length - 1] === sid;
}

function findLine(g, id) {
  return g.lines.find((l) => l.id === id) || null;
}

function validStation(g, id) {
  return Number.isInteger(id) && !!stationById(g, id);
}

// Apply a player action. Returns { ok, reason }.
export function applyAction(g, action) {
  if (!action || typeof action !== "object") return { ok: false, reason: "bad action" };
  const type = action.type;
  if (g.status === "won" || g.status === "lost") return { ok: false, reason: "game over" };
  if (g.status === "upgrade" && type !== "upgrade") return { ok: false, reason: "choose a weekly upgrade" };

  if (type === "upgrade") {
    if (g.status !== "upgrade") return { ok: false, reason: "no upgrade pending" };
    const choice = action.choice;
    if (!g.upgradeChoices.includes(choice)) return { ok: false, reason: "choice not offered" };
    if (choice === "train") g.spareTrains += 1;
    else if (choice === "interchange") g.interchangeTokens += 1;
    else if (choice === "tunnel") g.tunnels += 2;
    else if (choice === "carriage") g.carriages += 1;
    else if (choice === "line") g.linesUnlocked = Math.min(g.maxLines, g.linesUnlocked + 1);
    g.status = "running";
    g.upgradeChoices = null;
    assignSpareTrains(g);
    return { ok: true };
  }

  if (type === "newline") {
    const { a, b } = action;
    if (!validStation(g, a) || !validStation(g, b) || a === b) return { ok: false, reason: "pick two stations" };
    const used = new Set(g.lines.map((l) => l.id));
    let id = -1;
    for (let i = 0; i < g.linesUnlocked; i++) if (!used.has(i)) { id = i; break; }
    if (id < 0) return { ok: false, reason: "no free line" };
    const need = segmentCrossings(g, a, b);
    if (tunnelsUsed(g) + need > g.tunnels) return { ok: false, reason: "no tunnels left" };
    g.lines.push({ id, stops: [a, b], loop: false, trains: [] });
    g.lines.sort((x, y) => x.id - y.id);
    assignSpareTrains(g);
    return { ok: true, line: id };
  }

  if (type === "extend") {
    const line = findLine(g, action.line);
    const { from, to } = action;
    if (!line || !validStation(g, to)) return { ok: false, reason: "bad line" };
    if (!isEndpoint(line, from)) return { ok: false, reason: "drag from a line end" };
    const head = line.stops[0] === from;
    const neighbour = head ? line.stops[1] : line.stops[line.stops.length - 2];
    if (to === from) return { ok: false, reason: "same station" };
    if (to === neighbour) {
      // retract
      if (head) line.stops.shift(); else line.stops.pop();
      if (line.stops.length < 2) removeLineInternal(g, line.id);
      return { ok: true, retracted: true };
    }
    const otherEnd = head ? line.stops[line.stops.length - 1] : line.stops[0];
    if (to === otherEnd && line.stops.length >= 3) {
      const need = segmentCrossings(g, from, to);
      if (tunnelsUsed(g) + need > g.tunnels) return { ok: false, reason: "no tunnels left" };
      line.loop = true;
      return { ok: true, loop: true };
    }
    if (line.stops.includes(to)) return { ok: false, reason: "already on this line" };
    const need = segmentCrossings(g, from, to);
    if (tunnelsUsed(g) + need > g.tunnels) return { ok: false, reason: "no tunnels left" };
    if (head) line.stops.unshift(to); else line.stops.push(to);
    return { ok: true };
  }

  if (type === "insert") {
    const line = findLine(g, action.line);
    const sid = action.station;
    if (!line || !validStation(g, sid)) return { ok: false, reason: "bad line" };
    if (line.stops.includes(sid)) return { ok: false, reason: "already on line" };
    const segs = lineSegments(line);
    const idx = action.seg;
    if (!Number.isInteger(idx) || idx < 0 || idx >= segs.length) return { ok: false, reason: "bad segment" };
    const [a, b] = segs[idx];
    const before = segmentCrossings(g, a, b);
    const after = segmentCrossings(g, a, sid) + segmentCrossings(g, sid, b);
    if (tunnelsUsed(g) - before + after > g.tunnels) return { ok: false, reason: "no tunnels left" };
    line.stops.splice(idx + 1, 0, sid);
    return { ok: true };
  }

  if (type === "unloop") {
    const line = findLine(g, action.line);
    if (!line || !line.loop) return { ok: false, reason: "not a loop" };
    line.loop = false;
    return { ok: true };
  }

  if (type === "removeline") {
    const line = findLine(g, action.line);
    if (!line) return { ok: false, reason: "bad line" };
    removeLineInternal(g, line.id);
    return { ok: true };
  }

  if (type === "interchange") {
    const st = stationById(g, action.station);
    if (!st) return { ok: false, reason: "bad station" };
    if (st.interchange) return { ok: false, reason: "already an interchange" };
    if (g.interchangeTokens <= 0) return { ok: false, reason: "no interchange tokens" };
    st.interchange = true;
    g.interchangeTokens -= 1;
    return { ok: true };
  }

  if (type === "assign") {
    const line = findLine(g, action.line);
    if (!line) return { ok: false, reason: "bad line" };
    if (g.spareTrains <= 0) return { ok: false, reason: "no spare trains" };
    g.spareTrains -= 1;
    addTrain(g, line);
    return { ok: true };
  }

  if (type === "recall") {
    const line = findLine(g, action.line);
    if (!line || line.trains.length === 0) return { ok: false, reason: "no train on line" };
    const tr = line.trains.pop();
    // passengers on the recalled train return to the nearest station queue
    const st = stationById(g, line.stops[Math.min(tr.seg, line.stops.length - 1)]);
    if (st) st.queue.push(...tr.pax);
    g.spareTrains += 1;
    return { ok: true };
  }

  return { ok: false, reason: "unknown action" };
}

function removeLineInternal(g, id) {
  const idx = g.lines.findIndex((l) => l.id === id);
  if (idx < 0) return;
  const line = g.lines[idx];
  for (const tr of line.trains) {
    const st = stationById(g, line.stops[0]);
    if (st) st.queue.push(...tr.pax);
    g.spareTrains += 1;
  }
  g.lines.splice(idx, 1);
}

function addTrain(g, line) {
  line.trains.push({ id: g.nextTrainId++, seg: 0, t: 0, dir: 1, dwell: 0, pax: [], atStation: 0 });
}

function assignSpareTrains(g) {
  // Lines without a train get first claim on spare trains.
  for (const l of g.lines) {
    if (g.spareTrains > 0 && l.trains.length === 0) {
      g.spareTrains -= 1;
      addTrain(g, l);
    }
  }
}

function trainCapacity(g) {
  return TRAIN_CAPACITY + g.carriages * 2;
}

// Ordered station ids along a train route with direction.
function advanceTrain(g, line, tr) {
  const n = line.stops.length;
  if (n < 2) return;
  if (tr.dwell > 0) {
    tr.dwell -= 1;
    if (tr.dwell === 0) exchangePassengers(g, line, tr);
    return;
  }
  const segs = lineSegments(line);
  const [aId, bId] = segs[Math.min(tr.seg, segs.length - 1)];
  const a = stationById(g, aId), b = stationById(g, bId);
  const len = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  tr.t += (TRAIN_SPEED * tr.dir) / len * 1; // t measured from a to b
  if (tr.dir > 0 && tr.t >= 1) {
    arrive(g, line, tr, tr.seg + 1);
  } else if (tr.dir < 0 && tr.t <= 0) {
    arrive(g, line, tr, tr.seg);
  }
}

function arrive(g, line, tr, stopIdx) {
  const segs = lineSegments(line);
  const n = line.stops.length;
  if (line.loop) {
    const m = segs.length;
    if (tr.dir > 0) {
      tr.atStation = stopIdx % n;
      tr.seg = stopIdx % m;
      tr.t = 0;
    } else {
      tr.atStation = stopIdx % n;
      tr.seg = (stopIdx - 1 + m) % m;
      tr.t = 1;
    }
  } else {
    if (stopIdx >= n - 1) { tr.dir = -1; tr.atStation = n - 1; tr.seg = n - 2; tr.t = 1; }
    else if (stopIdx <= 0) { tr.dir = 1; tr.atStation = 0; tr.seg = 0; tr.t = 0; }
    else if (tr.dir > 0) { tr.atStation = stopIdx; tr.seg = stopIdx; tr.t = 0; }
    else { tr.atStation = stopIdx; tr.seg = stopIdx - 1; tr.t = 1; }
  }
  tr.dwell = DWELL_TICKS;
  exchangePassengers(g, line, tr, true);
}

function exchangePassengers(g, line, tr, arriving = false) {
  const st = stationById(g, line.stops[tr.atStation]);
  if (!st) return;
  // unload
  const keep = [];
  for (const p of tr.pax) {
    if (p === st.shape) {
      g.delivered += 1;
      g.events.push({ type: "deliver", id: st.id });
      continue;
    }
    if (st.interchange && !lineHasShape(g, line, p)) {
      // transfer: hop off and wait for another line
      st.queue.push(p);
      continue;
    }
    keep.push(p);
  }
  tr.pax = keep;
  // board
  const cap = trainCapacity(g);
  const remaining = [];
  for (const p of st.queue) {
    if (tr.pax.length < cap && p !== st.shape && canBoard(g, line, p)) tr.pax.push(p);
    else remaining.push(p);
  }
  st.queue = remaining;
}

function spawnPassengers(g) {
  const ev = g.scn.passengers;
  while (g.nextPaxIdx < ev.length && ev[g.nextPaxIdx].tick <= g.tick) {
    const e = ev[g.nextPaxIdx++];
    const st = stationById(g, e.station);
    if (st) st.queue.push(e.dest);
  }
}

function weeklyChoices(g) {
  const opts = [];
  opts.push("train");
  if (g.linesUnlocked < g.maxLines) opts.push("line");
  opts.push("interchange");
  opts.push("tunnel");
  opts.push("carriage");
  // rotate deterministically by week
  const start = (g.week + (g.scn.seed % 3)) % opts.length;
  const rotated = opts.slice(start).concat(opts.slice(0, start));
  const picks = rotated.slice(0, 3);
  if (!picks.includes("train") && g.spareTrains === 0 && g.lines.some((l) => l.trains.length === 0)) picks[2] = "train";
  return picks;
}

export function stepTick(g) {
  if (g.status !== "running") return;
  g.tick += 1;
  spawnStations(g);
  spawnPassengers(g);
  for (const line of g.lines) {
    if (line.stops.length < 2) continue;
    for (const tr of line.trains) advanceTrain(g, line, tr);
  }
  for (const st of g.stations) {
    const cap = stationCapacity(st);
    if (st.queue.length > cap) {
      st.crowd += 1;
      if (st.crowd >= OVERCROWD_TICKS) {
        g.status = "lost";
        g.lostStation = st.id;
        return;
      }
    } else if (st.crowd > 0) {
      st.crowd = Math.max(0, st.crowd - 0.5);
    }
  }
  if (g.tick % WEEK_TICKS === 0) {
    g.week += 1;
    if (g.scn.mode === "campaign" && g.delivered >= g.scn.city.target) {
      g.status = "won";
      return;
    }
    g.status = "upgrade";
    g.upgradeChoices = weeklyChoices(g);
  } else if (g.scn.mode === "campaign" && g.delivered >= g.scn.city.target && g.tick % DAY_TICKS === 0) {
    g.status = "won";
  }
}

export function runTicks(g, n) {
  for (let i = 0; i < n && g.status === "running"; i++) stepTick(g);
}

export function dayOfWeek(g) {
  return Math.floor((g.tick % WEEK_TICKS) / DAY_TICKS) + 1;
}

export function scoreGame(g) {
  return g.delivered;
}

export function starsFor(g) {
  if (g.scn.mode !== "campaign") {
    const d = g.delivered;
    return d >= 250 ? 3 : d >= 120 ? 2 : d >= 40 ? 1 : 0;
  }
  if (g.status !== "won") return 0;
  const c = g.scn.city;
  if (g.delivered >= c.threeStar && g.week <= 6) return 3;
  if (g.week <= 8) return 2;
  return 1;
}

export function snapshot(g) {
  return {
    tick: g.tick, delivered: g.delivered, week: g.week, status: g.status,
    stations: g.stations.map((s) => [s.id, s.queue.length, Math.round(s.crowd), s.interchange ? 1 : 0]),
    lines: g.lines.map((l) => [l.id, l.stops.slice(), l.loop ? 1 : 0, l.trains.map((t) => [t.seg, Math.round(t.t * 1000), t.dir, t.pax.length])]),
    spareTrains: g.spareTrains, tunnels: g.tunnels, interchangeTokens: g.interchangeTokens
  };
}

// Replay a recorded run: actions [{ tick, ...action }] sorted by tick.
export function replayRun(scn, actions, maxTicks = WEEK_TICKS * 40) {
  if (!Array.isArray(actions)) throw new Error("actions must be an array");
  if (actions.length > MAX_ACTIONS) throw new Error("too many actions");
  const g = createGame(scn);
  let idx = 0;
  const sorted = actions.map((a, i) => ({ a, i })).sort((x, y) => (Number(x.a?.tick) || 0) - (Number(y.a?.tick) || 0) || x.i - y.i).map((x) => x.a);
  let rejected = 0;
  const applyDue = () => {
    while (idx < sorted.length && (Number(sorted[idx].tick) || 0) <= g.tick) {
      const r = applyAction(g, sorted[idx]);
      if (!r.ok) rejected += 1;
      idx += 1;
    }
  };
  applyDue();
  let guard = 0;
  while (g.status !== "won" && g.status !== "lost" && g.tick < maxTicks && guard < maxTicks * 2) {
    guard += 1;
    if (g.status === "upgrade") {
      // if the player never chose, take the first offered choice
      applyDue();
      if (g.status === "upgrade") applyAction(g, { type: "upgrade", choice: g.upgradeChoices[0] });
      continue;
    }
    stepTick(g);
    applyDue();
  }
  return { game: g, rejected, score: g.delivered, status: g.status, stars: starsFor(g), weeks: g.week };
}

// ---------------- planner bot (verification + demo) ----------------

function botSpareLine(g) {
  const used = new Set(g.lines.map((l) => l.id));
  for (let i = 0; i < g.linesUnlocked; i++) if (!used.has(i)) return true;
  return false;
}

function botConnectCost(g, aId, bId) {
  const a = stationById(g, aId), b = stationById(g, bId);
  const need = segmentCrossings(g, aId, bId);
  if (tunnelsUsed(g) + need > g.tunnels) return Infinity;
  return Math.hypot(a.x - b.x, a.y - b.y) + need * 160;
}

export function botPlan(g) {
  if (g.status === "upgrade") {
    const c = g.upgradeChoices;
    const trainsTotal = g.spareTrains + g.lines.reduce((s, l) => s + l.trains.length, 0);
    let pick = c[0];
    if (c.includes("line") && g.linesUnlocked < g.maxLines && g.week <= 4) pick = "line";
    else if (c.includes("train") && trainsTotal <= g.lines.length) pick = "train";
    else if (c.includes("interchange") && g.lines.length >= 2 && g.stations.some((s) => !s.interchange && linesAt(g, s.id).length >= 2)) pick = "interchange";
    else if (c.includes("train")) pick = "train";
    else if (c.includes("carriage")) pick = "carriage";
    return [{ type: "upgrade", choice: pick }];
  }
  if (g.status !== "running") return [];
  const actions = [];

  if (g.interchangeTokens > 0) {
    const cands = g.stations.filter((s) => !s.interchange && linesAt(g, s.id).length >= 2).sort((a, b) => b.queue.length - a.queue.length);
    if (cands[0]) actions.push({ type: "interchange", station: cands[0].id });
  }
  // a line with no train is dead weight: pull a spare, or recall one from a line running 2+
  const idle = g.lines.find((l) => l.trains.length === 0 && l.stops.length >= 2);
  if (idle) {
    if (g.spareTrains > 0) actions.push({ type: "assign", line: idle.id });
    else {
      const donor = g.lines.filter((l) => l.trains.length >= 2).sort((a, b) => b.trains.length - a.trains.length)[0];
      if (donor) actions.push({ type: "recall", line: donor.id });
    }
    return actions;
  }
  // spare trains go to the line with the most waiting passengers
  if (g.spareTrains > 0 && g.lines.length) {
    const load = (l) => l.stops.reduce((s, id) => s + (stationById(g, id)?.queue.length || 0), 0) / Math.max(1, l.trains.length);
    const best = g.lines.slice().sort((a, b) => load(b) - load(a))[0];
    if (best && best.trains.length > 0) actions.push({ type: "assign", line: best.id });
  }

  if (g.lines.length === 0) {
    if (g.stations.length >= 2) {
      let best = null;
      for (let i = 0; i < g.stations.length; i++) for (let j = i + 1; j < g.stations.length; j++) {
        const a = g.stations[i], b = g.stations[j];
        const cost = botConnectCost(g, a.id, b.id) + (a.shape === b.shape ? 500 : 0);
        if (!best || cost < best.cost) best = { cost, a: a.id, b: b.id };
      }
      if (best && Number.isFinite(best.cost)) actions.push({ type: "newline", a: best.a, b: best.b });
    }
    return actions;
  }

  const served = new Set();
  for (const l of g.lines) for (const s of l.stops) served.add(s);
  const unserved = g.stations.filter((s) => !served.has(s.id));

  // repair: a line whose riders cannot reach some destination shape should reach a station of that shape
  for (const l of g.lines) {
    const missing = SHAPES.filter((sh) => !lineCanServe(g, l, sh) && l.stops.some((id) => stationById(g, id)?.queue.includes(sh)));
    if (!missing.length) continue;
    const want = missing[0];
    const targets = g.stations.filter((s) => s.shape === want && !l.stops.includes(s.id));
    let best = null;
    for (const t of targets) {
      if (!l.loop) for (const from of [l.stops[0], l.stops[l.stops.length - 1]]) {
        const cost = botConnectCost(g, from, t.id);
        if (!best || cost < best.cost) best = { cost, action: { type: "extend", line: l.id, from, to: t.id } };
      }
      // or join it through an interchange with a line that serves the shape
      if (g.interchangeTokens > 0 || g.stations.some((s) => s.interchange)) {
        const shared = l.stops.find((id) => linesAt(g, id).some((o) => o.id !== l.id && lineHasShape(g, o, want)));
        if (shared !== undefined) {
          const st = stationById(g, shared);
          if (st.interchange) continue;
          if (g.interchangeTokens > 0) return [...actions, { type: "interchange", station: shared }];
        }
      }
    }
    if (best && Number.isFinite(best.cost)) return [...actions, best.action];
  }

  // open a new line when one is free and the network is getting long
  const longest = Math.max(...g.lines.map((l) => l.stops.length));
  if (botSpareLine(g) && unserved.length >= 1 && (longest >= 5 || g.lines.length < 2) && g.stations.length >= 4) {
    const target = unserved.slice().sort((a, b) => b.queue.length - a.queue.length || a.id - b.id)[0];
    let best = null;
    for (const s of g.stations) {
      if (s.id === target.id) continue;
      const cost = botConnectCost(g, target.id, s.id) + (s.shape === target.shape ? 300 : 0) + (served.has(s.id) ? 0 : 80);
      if (!best || cost < best.cost) best = { cost, id: s.id };
    }
    if (best && Number.isFinite(best.cost)) {
      actions.push({ type: "newline", a: target.id, b: best.id });
      return actions;
    }
  }

  if (unserved.length) {
    const target = unserved.slice().sort((a, b) => b.queue.length - a.queue.length || a.born - b.born || a.id - b.id)[0];
    let best = null;
    // insertion into an existing segment keeps lines short
    for (const l of g.lines) {
      const segs = lineSegments(l);
      segs.forEach(([a, b], idx) => {
        const before = segmentCrossings(g, a, b);
        const after = segmentCrossings(g, a, target.id) + segmentCrossings(g, target.id, b);
        if (tunnelsUsed(g) - before + after > g.tunnels) return;
        const A = stationById(g, a), B = stationById(g, b);
        const detour = Math.hypot(A.x - target.x, A.y - target.y) + Math.hypot(B.x - target.x, B.y - target.y) - Math.hypot(A.x - B.x, A.y - B.y);
        const cost = detour + (after - before) * 160 + l.stops.length * 8;
        if (!best || cost < best.cost) best = { cost, action: { type: "insert", line: l.id, station: target.id, seg: idx } };
      });
      if (!l.loop) {
        for (const from of [l.stops[0], l.stops[l.stops.length - 1]]) {
          const cost = botConnectCost(g, from, target.id) + l.stops.length * 8;
          if (!best || cost < best.cost) best = { cost, action: { type: "extend", line: l.id, from, to: target.id } };
        }
      }
    }
    if (best) actions.push(best.action);
    else if (botSpareLine(g)) {
      const other = g.stations.find((s) => s.id !== target.id);
      if (other) actions.push({ type: "newline", a: target.id, b: other.id });
    }
  }
  return actions;
}

export function runBot(scn, maxTicks = WEEK_TICKS * 30) {
  const g = createGame(scn);
  const log = [];
  let guard = 0;
  while (g.status !== "won" && g.status !== "lost" && g.tick < maxTicks && guard < maxTicks * 3) {
    guard++;
    if (g.tick % 20 === 0 || g.status === "upgrade") {
      for (const a of botPlan(g)) {
        const r = applyAction(g, a);
        if (r.ok) log.push({ tick: g.tick, ...a });
      }
    }
    if (g.status === "upgrade") {
      applyAction(g, { type: "upgrade", choice: g.upgradeChoices[0] });
      continue;
    }
    stepTick(g);
  }
  return { game: g, log, status: g.status, delivered: g.delivered, week: g.week, stars: starsFor(g) };
}

export function buildDailyShareCard(date, g, streak = 0) {
  const weeks = g.week;
  const rows = [];
  const blocks = Math.min(14, Math.ceil(g.delivered / 20));
  rows.push("🚇 " + "🟥".repeat(Math.min(blocks, 5)) + "🟦".repeat(Math.max(0, Math.min(blocks - 5, 5))) + "🟩".repeat(Math.max(0, blocks - 10)));
  return formatShareCard({
    title: "MetroRush",
    mode: "DAILY COMMUTE",
    dateStr: date,
    score: g.delivered,
    stars: starsFor(g),
    streak,
    gridRows: rows,
    tag: "WEEK " + weeks + " · " + g.lines.length + " LINES · Swiss transit builder"
  });
}

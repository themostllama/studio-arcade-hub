import {
  CITIES,
  DAY_TICKS,
  LINE_COLORS,
  MAP_H,
  MAP_W,
  OVERCROWD_TICKS,
  TICK_HZ,
  WEEK_TICKS,
  applyAction,
  botPlan,
  buildDailyShareCard,
  buildScenario,
  createGame,
  crossesWater,
  dayOfWeek,
  lineCanServe,
  runTicks,
  snapshot,
  starsFor,
  stationCapacity,
  stepTick,
  tunnelsUsed,
  utcDateKey
} from "./shared/metro.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "metrorush_muted", masterGain: 0.45 });
audio.attachAutoUnlock();

const PAPER = "#f5f2eb";
const INK = "#111111";
const RIVER = "#b8d0e0";
const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const CHOICE_INFO = {
  train: ["+1 TRAIN", "Add a train to your depot"],
  line: ["+1 LINE", "Unlock another coloured line"],
  interchange: ["+1 INTERCHANGE", "Transfers and bigger platforms"],
  tunnel: ["+2 TUNNELS", "Cross rivers and lakes"],
  carriage: ["+1 CARRIAGE", "Every train carries 2 more"]
};

const $ = (id) => document.getElementById(id);

const state = {
  mode: "campaign",
  cityId: 1,
  date: utcDateKey(),
  seed: "rush",
  scn: null,
  game: null,
  actions: [],
  undoStack: [],
  paused: false,
  speed: 1,
  revision: 0,
  progress: {},
  streak: 0,
  dailyBest: 0,
  endlessBest: Number(localStorage.getItem("metrorush_endless_best") || 0),
  interchangeMode: false,
  drag: null,
  hover: null,
  acc: 0,
  last: performance.now(),
  submitted: false,
  demo: false,
  pulses: []
};

function api(path, opts) {
  return fetch(path, opts).then((r) => r.json().then((j) => ({ status: r.status, body: j })));
}

async function loadState() {
  try {
    const r = await api("./api/state?date=" + state.date);
    if (r.status === 200) {
      state.revision = r.body.revision || 0;
      state.streak = r.body.streak?.currentStreak ?? r.body.currentStreak ?? 0;
      for (const l of r.body.levels || []) state.progress[l.levelId] = l;
      const daily = (r.body.dailyRuns || r.body.daily || []).find?.((d) => d.dateStr === state.date);
      if (daily) state.dailyBest = daily.score || 0;
      const lb = r.body.leaderboard || [];
      $("leaderboard").innerHTML = lb.slice(0, 5).map((e) => "<li>" + escapeHtml(e.playerName || e.player_name || "PLANNER") + " · " + e.score + "</li>").join("");
    }
  } catch {}
  $("revision-pill").textContent = "REV " + state.revision;
  renderCities();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function cityUnlocked(id) {
  if (id === 1) return true;
  const prev = state.progress["campaign:" + (id - 1)];
  return Boolean(prev && prev.stars > 0) || Boolean(state.progress["campaign:" + id]);
}

function renderCities() {
  const ol = $("city-list");
  ol.innerHTML = "";
  for (const c of CITIES) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const unlocked = cityUnlocked(c.id);
    const p = state.progress["campaign:" + c.id];
    const stars = p ? p.stars : 0;
    b.className = (state.mode === "campaign" && state.cityId === c.id ? "active " : "") + (unlocked ? "" : "locked");
    b.innerHTML = '<span class="num">0' + c.id + '</span><span class="cname">' + c.name + '</span><span class="stars">' + (unlocked ? "★".repeat(stars) + "☆".repeat(3 - stars) : "LOCK") + "</span>";
    b.addEventListener("click", () => {
      if (!unlocked) { setStatus("Win " + CITIES[c.id - 2].name + " to unlock " + c.name + "."); return; }
      state.cityId = c.id;
      setMode("campaign");
    });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function newRun() {
  const opts = { mode: state.mode, cityId: state.cityId, date: state.date, seed: state.seed };
  state.scn = buildScenario(opts);
  state.game = createGame(state.scn);
  state.actions = [];
  state.undoStack = [];
  state.paused = false;
  state.submitted = false;
  state.interchangeMode = false;
  state.drag = null;
  state.pulses = [];
  $("upgrade-modal").hidden = true;
  $("end-modal").hidden = true;
  $("btn-pause").textContent = "PAUSE";
  const city = state.scn.city;
  $("city-kicker").textContent = state.mode === "campaign" ? "CITY 0" + city.id + " · " + city.subtitle : state.scn.label + " · " + city.name.toUpperCase();
  $("city-name").textContent = state.mode === "campaign" ? city.name : state.mode === "daily" ? "Daily Commute" : "Endless Rush";
  $("city-brief").textContent = city.brief;
  $("daily-date").textContent = state.date + " UTC · " + city.name.toUpperCase();
  $("daily-streak").textContent = "STREAK " + state.streak;
  $("daily-best").textContent = "BEST " + state.dailyBest;
  $("endless-best").textContent = "BEST " + state.endlessBest;
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  setStatus("Drag from a station to another station.");
  renderCities();
  renderHud();
}

function setMode(mode) {
  state.mode = mode;
  for (const b of document.querySelectorAll(".mode")) b.classList.toggle("active", b.dataset.mode === mode);
  newRun();
}

function setStatus(t) { $("status-line").textContent = t; }

function record(action) {
  const g = state.game;
  const before = JSON.stringify(networkSnapshot(g));
  const r = applyAction(g, action);
  if (r.ok) {
    state.actions.push({ tick: g.tick, ...action });
    state.undoStack.push(before);
    if (state.undoStack.length > 40) state.undoStack.shift();
    audio.play(action.type === "upgrade" ? "synth-chime" : "hardware-click", { step: g.lines.length });
  } else {
    setStatus(r.reason ? r.reason[0].toUpperCase() + r.reason.slice(1) + "." : "Not allowed.");
    audio.play("alarm-buzz");
  }
  renderHud();
  return r;
}

function networkSnapshot(g) {
  return {
    lines: g.lines.map((l) => ({ id: l.id, stops: l.stops.slice(), loop: l.loop, trains: l.trains.map((t) => ({ ...t, pax: t.pax.slice() })) })),
    stations: g.stations.map((s) => ({ id: s.id, interchange: s.interchange, queue: s.queue.slice() })),
    spareTrains: g.spareTrains, interchangeTokens: g.interchangeTokens, linesUnlocked: g.linesUnlocked,
    tunnels: g.tunnels, carriages: g.carriages, nextTrainId: g.nextTrainId, actions: state.actions.length
  };
}

function undo() {
  const snap = state.undoStack.pop();
  if (!snap) { setStatus("Nothing to undo."); return; }
  const s = JSON.parse(snap);
  const g = state.game;
  g.lines = s.lines;
  for (const ss of s.stations) {
    const st = g.stations.find((x) => x.id === ss.id);
    if (st) { st.interchange = ss.interchange; st.queue = ss.queue; }
  }
  g.spareTrains = s.spareTrains;
  g.interchangeTokens = s.interchangeTokens;
  g.linesUnlocked = s.linesUnlocked;
  g.tunnels = s.tunnels;
  g.carriages = s.carriages;
  g.nextTrainId = s.nextTrainId;
  state.actions = state.actions.slice(0, s.actions);
  setStatus("Undid the last network edit.");
  renderHud();
}

// ---------- geometry helpers ----------
function lineSegments(line) {
  const segs = [];
  for (let i = 0; i < line.stops.length - 1; i++) segs.push([line.stops[i], line.stops[i + 1]]);
  if (line.loop && line.stops.length > 2) segs.push([line.stops[line.stops.length - 1], line.stops[0]]);
  return segs;
}
function stById(id) { return state.game.stations.find((s) => s.id === id); }

function offsetFor(lineId) {
  const n = state.game.lines.length;
  const idx = state.game.lines.findIndex((l) => l.id === lineId);
  return (idx - (n - 1) / 2) * 7;
}

function segPoints(line, a, b) {
  const A = stById(a), B = stById(b);
  const dx = B.x - A.x, dy = B.y - A.y;
  const len = Math.hypot(dx, dy) || 1;
  const off = offsetFor(line.id);
  const nx = -dy / len * off, ny = dx / len * off;
  return { ax: A.x + nx, ay: A.y + ny, bx: B.x + nx, by: B.y + ny };
}

function canvasPoint(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: (ev.clientX - r.left) / r.width * MAP_W, y: (ev.clientY - r.top) / r.height * MAP_H };
}

function hitStation(p) {
  let best = null, bd = 34;
  for (const s of state.game.stations) {
    const d = Math.hypot(s.x - p.x, s.y - p.y);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

function distToSegment(p, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p.x - ax) * dx + (p.y - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(p.x - (ax + t * dx), p.y - (ay + t * dy)), t };
}

function hitSegment(p) {
  let best = null;
  for (const l of state.game.lines) {
    lineSegments(l).forEach(([a, b], idx) => {
      const s = segPoints(l, a, b);
      const { d, t } = distToSegment(p, s.ax, s.ay, s.bx, s.by);
      if (d < 16 && t > 0.15 && t < 0.85 && (!best || d < best.d)) best = { d, line: l.id, seg: idx };
    });
  }
  return best;
}

function endpointLines(sid) {
  return state.game.lines.filter((l) => !l.loop && (l.stops[0] === sid || l.stops[l.stops.length - 1] === sid));
}

function freeLineAvailable() {
  const used = new Set(state.game.lines.map((l) => l.id));
  for (let i = 0; i < state.game.linesUnlocked; i++) if (!used.has(i)) return true;
  return false;
}

// ---------- pointer ----------
canvas.addEventListener("pointerdown", (ev) => {
  const g = state.game;
  if (!g || g.status !== "running") return;
  canvas.setPointerCapture?.(ev.pointerId);
  const p = canvasPoint(ev);
  const st = hitStation(p);
  if (state.interchangeMode) {
    if (st) {
      record({ type: "interchange", station: st.id });
      state.interchangeMode = false;
      $("btn-interchange").classList.remove("active");
    }
    return;
  }
  if (st) {
    const eps = endpointLines(st.id);
    if (eps.length) {
      // prefer an endpoint line; if the station is also a candidate for a new line, endpoint wins
      state.drag = { kind: "extend", line: eps[0].id, from: st.id, x: p.x, y: p.y, sx: st.x, sy: st.y, options: eps.map((l) => l.id) };
    } else if (freeLineAvailable()) {
      state.drag = { kind: "newline", from: st.id, x: p.x, y: p.y, sx: st.x, sy: st.y };
    } else {
      setStatus("No free line. Drag from the end of an existing line, or drag a line onto a station to add a stop.");
    }
    $("start-hint").hidden = true;
    return;
  }
  const seg = hitSegment(p);
  if (seg) state.drag = { kind: "insert", line: seg.line, seg: seg.seg, x: p.x, y: p.y, sx: p.x, sy: p.y };
});

canvas.addEventListener("pointermove", (ev) => {
  const p = canvasPoint(ev);
  state.hover = hitStation(p);
  if (state.drag) { state.drag.x = p.x; state.drag.y = p.y; }
});

canvas.addEventListener("pointerup", (ev) => {
  const d = state.drag;
  state.drag = null;
  if (!d) return;
  const p = canvasPoint(ev);
  const st = hitStation(p);
  if (d.kind === "insert") {
    if (st) record({ type: "insert", line: d.line, station: st.id, seg: d.seg });
    return;
  }
  if (!st) {
    if (d.kind === "extend" && Math.hypot(p.x - d.sx, p.y - d.sy) > 60) {
      // drag an end into open space: retract that end by one stop
      const line = state.game.lines.find((l) => l.id === d.line);
      if (line) {
        const head = line.stops[0] === d.from;
        const neighbour = head ? line.stops[1] : line.stops[line.stops.length - 2];
        record({ type: "extend", line: d.line, from: d.from, to: neighbour });
      }
    }
    return;
  }
  if (d.kind === "newline") {
    if (st.id !== d.from) record({ type: "newline", a: d.from, b: st.id });
    return;
  }
  // extend: if this endpoint belongs to several lines, pick one that can accept the target
  let chosen = d.line;
  for (const lid of d.options || [d.line]) {
    const line = state.game.lines.find((l) => l.id === lid);
    if (line && (!line.stops.includes(st.id) || st.id === d.from)) { chosen = lid; break; }
  }
  record({ type: "extend", line: chosen, from: d.from, to: st.id });
});

canvas.addEventListener("pointercancel", () => { state.drag = null; });

// ---------- HUD ----------
function renderHud() {
  const g = state.game;
  if (!g) return;
  $("stat-week").textContent = String(g.week);
  $("stat-day").textContent = DAYS[dayOfWeek(g) - 1];
  $("stat-delivered").textContent = String(g.delivered);
  $("stat-target").textContent = state.mode === "campaign" ? String(state.scn.city.target) : "—";
  $("week-fill").style.width = ((g.tick % WEEK_TICKS) / WEEK_TICKS * 100).toFixed(1) + "%";
  $("inv-trains").textContent = String(g.spareTrains);
  $("inv-tunnels").textContent = String(Math.max(0, g.tunnels - tunnelsUsed(g))) + "/" + g.tunnels;
  $("inv-ic").textContent = String(g.interchangeTokens);
  $("ic-count").textContent = String(g.interchangeTokens);
  $("btn-interchange").disabled = g.interchangeTokens <= 0;
  const ul = $("line-list");
  ul.innerHTML = "";
  for (let i = 0; i < g.maxLines; i++) {
    const li = document.createElement("li");
    const line = g.lines.find((l) => l.id === i);
    const col = LINE_COLORS[i];
    li.className = "line-card" + (i >= g.linesUnlocked ? " locked" : "");
    li.style.setProperty("--c", col.hex);
    if (i >= g.linesUnlocked) {
      li.innerHTML = '<span class="swatch"></span><div><div class="lname"><span>' + col.name + ' LINE</span><span>LOCKED</span></div><div class="lmeta">Unlock at a weekly choice</div></div>';
    } else if (!line) {
      li.innerHTML = '<span class="swatch"></span><div><div class="lname"><span>' + col.name + ' LINE</span><span>FREE</span></div><div class="lmeta">Drag between two stations to open</div></div>';
    } else {
      li.innerHTML = '<span class="swatch"></span><div><div class="lname"><span>' + col.name + ' LINE</span><span>' + line.stops.length + " STOPS" + (line.loop ? " · LOOP" : "") + '</span></div><div class="lmeta">TRAINS ' + line.trains.length + '</div><div class="lbtns"><button type="button" data-act="assign" data-line="' + i + '">+ TRAIN</button><button type="button" data-act="recall" data-line="' + i + '">− TRAIN</button>' + (line.loop ? '<button type="button" data-act="unloop" data-line="' + i + '">UNLOOP</button>' : "") + '<button type="button" data-act="removeline" data-line="' + i + '">REMOVE</button></div></div>';
    }
    ul.appendChild(li);
  }
  $("foot-state").textContent = g.status === "running" ? (state.paused ? "PAUSED" : "NETWORK OPEN") : g.status === "upgrade" ? "WEEKLY CHOICE" : g.status === "won" ? "CITY CONNECTED" : "NETWORK CLOSED";
}

$("line-list").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-act]");
  if (!b || state.game.status !== "running") return;
  record({ type: b.dataset.act, line: Number(b.dataset.line) });
});

function showUpgrade() {
  const g = state.game;
  $("upgrade-title").textContent = "WEEK " + (g.week - 1) + " COMPLETE · CHOOSE ONE";
  const box = $("upgrade-choices");
  box.innerHTML = "";
  for (const c of g.upgradeChoices) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "choice";
    b.dataset.choice = c;
    b.innerHTML = "<b>" + CHOICE_INFO[c][0] + "</b><span>" + CHOICE_INFO[c][1] + "</span>";
    b.addEventListener("click", () => {
      record({ type: "upgrade", choice: c });
      $("upgrade-modal").hidden = true;
      setStatus("Week " + g.week + " begins.");
    });
    box.appendChild(b);
  }
  $("upgrade-modal").hidden = false;
}

async function showEnd() {
  const g = state.game;
  if (state.submitted) return;
  state.submitted = true;
  const won = g.status === "won";
  $("end-kicker").textContent = won ? "CITY CONNECTED" : "NETWORK CLOSED";
  const lostSt = g.stations.find((s) => s.id === g.lostStation);
  $("end-title").textContent = won ? state.scn.city.name + " keeps moving" : "Station overcrowded";
  const stars = starsFor(g);
  $("end-stats").textContent = "DELIVERED " + g.delivered + " · WEEK " + g.week + " · " + "★".repeat(stars) + "☆".repeat(3 - stars) + (lostSt ? " · STATION " + (lostSt.id + 1) : "");
  $("btn-next-city").hidden = !(won && state.mode === "campaign" && state.cityId < 6);
  $("end-modal").hidden = false;
  audio.play(won ? "synth-chime" : "alarm-buzz");
  if (state.mode === "endless" && g.delivered > state.endlessBest) {
    state.endlessBest = g.delivered;
    localStorage.setItem("metrorush_endless_best", String(g.delivered));
    $("endless-best").textContent = "BEST " + state.endlessBest;
  }
  if (state.mode === "daily") {
    state.dailyBest = Math.max(state.dailyBest, g.delivered);
    $("daily-best").textContent = "BEST " + state.dailyBest;
    $("share-card").textContent = buildDailyShareCard(state.date, g, state.streak);
  }
  try {
    const r = await api("./api/run/submit", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: state.revision, mode: state.mode, cityId: state.cityId, date: state.date, seed: state.seed, actions: state.actions })
    });
    if (r.status === 200) {
      state.revision = r.body.revision;
      $("revision-pill").textContent = "REV " + state.revision;
      if (r.body.shareCard) $("share-card").textContent = r.body.shareCard;
      if (r.body.state) {
        for (const l of r.body.state.levels || []) state.progress[l.levelId] = l;
        state.streak = r.body.state.streak?.currentStreak ?? state.streak;
      }
      if (won && state.mode === "campaign") {
        state.progress["campaign:" + state.cityId] = state.progress["campaign:" + state.cityId] || { stars };
      }
      $("end-stats").textContent += " · VERIFIED " + r.body.score;
      renderCities();
    } else if (r.status === 409) {
      const s = await api("./api/state");
      state.revision = s.body.revision || 0;
    }
  } catch {}
}

// ---------- drawing ----------
function drawShape(c, shape, x, y, r, fill, stroke, lw) {
  c.beginPath();
  if (shape === "circle") c.arc(x, y, r, 0, Math.PI * 2);
  else if (shape === "square") c.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
  else {
    const h = r * 1.15;
    c.moveTo(x, y - h);
    c.lineTo(x + h * 0.95, y + h * 0.7);
    c.lineTo(x - h * 0.95, y + h * 0.7);
    c.closePath();
  }
  c.fillStyle = fill;
  c.fill();
  if (stroke) { c.lineWidth = lw; c.strokeStyle = stroke; c.lineJoin = "miter"; c.stroke(); }
}

function drawRiver(city) {
  const rivers = [{ pts: city.river, w: city.riverWidth }];
  if (city.river2) rivers.push({ pts: city.river2, w: Math.round(city.riverWidth * 0.8) });
  for (const r of rivers) {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    r.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = "#a3c1d6";
    ctx.lineWidth = r.w + 4;
    ctx.stroke();
    ctx.strokeStyle = RIVER;
    ctx.lineWidth = r.w;
    ctx.stroke();
    // flow hatching
    ctx.save();
    ctx.beginPath();
    r.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 1.2;
    ctx.setLineDash([10, 14]);
    ctx.stroke();
    ctx.restore();
  }
}

function drawGrid() {
  ctx.save();
  ctx.strokeStyle = "rgba(17,17,17,0.06)";
  ctx.lineWidth = 1;
  for (let x = 50; x < MAP_W; x += 50) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, MAP_H); ctx.stroke(); }
  for (let y = 50; y < MAP_H; y += 50) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(MAP_W, y + 0.5); ctx.stroke(); }
  ctx.restore();
}

function drawCartouche() {
  const city = state.scn.city;
  ctx.save();
  ctx.fillStyle = "rgba(17,17,17,0.75)";
  ctx.font = "700 13px Helvetica, Arial, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(city.name.toUpperCase() + "  ·  " + city.subtitle, 18, MAP_H - 20);
  // scale bar
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  const x0 = MAP_W - 170, y0 = MAP_H - 24;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + 120, y0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x0, y0 - 5); ctx.lineTo(x0, y0 + 5); ctx.moveTo(x0 + 120, y0 - 5); ctx.lineTo(x0 + 120, y0 + 5); ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = "600 11px Helvetica, Arial, sans-serif";
  ctx.fillText("0", x0 - 3, y0 - 9);
  ctx.fillText("2 KM", x0 + 104, y0 - 9);
  // north arrow
  ctx.beginPath(); ctx.moveTo(MAP_W - 30, 50); ctx.lineTo(MAP_W - 24, 66); ctx.lineTo(MAP_W - 36, 66); ctx.closePath(); ctx.fill();
  ctx.fillText("N", MAP_W - 34, 44);
  ctx.restore();
}

function drawLines() {
  const g = state.game;
  for (const l of g.lines) {
    const col = LINE_COLORS[l.id].hex;
    ctx.strokeStyle = col;
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const [a, b] of lineSegments(l)) {
      const s = segPoints(l, a, b);
      ctx.beginPath();
      ctx.moveTo(s.ax, s.ay);
      ctx.lineTo(s.bx, s.by);
      ctx.stroke();
      // tunnel casing where the segment crosses water
      const A = stById(a), B = stById(b);
      if (A && B && crossesWater(state.scn.city, A, B)) {
        ctx.save();
        ctx.setLineDash([3, 7]);
        ctx.strokeStyle = PAPER;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(s.ax, s.ay); ctx.lineTo(s.bx, s.by); ctx.stroke();
        ctx.restore();
      }
    }
    // end caps: short perpendicular ticks at open ends
    if (!l.loop) {
      for (const endIdx of [0, l.stops.length - 1]) {
        const sid = l.stops[endIdx];
        const nb = l.stops[endIdx === 0 ? 1 : l.stops.length - 2];
        const s = endIdx === 0 ? segPoints(l, sid, nb) : segPoints(l, nb, sid);
        const ex = endIdx === 0 ? s.ax : s.bx, ey = endIdx === 0 ? s.ay : s.by;
        const dx = s.bx - s.ax, dy = s.by - s.ay, len = Math.hypot(dx, dy) || 1;
        ctx.strokeStyle = col;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(ex - dy / len * 10, ey + dx / len * 10);
        ctx.lineTo(ex + dy / len * 10, ey - dx / len * 10);
        ctx.stroke();
      }
    }
  }
}

function trainPose(line, tr) {
  const segs = lineSegments(line);
  if (!segs.length) return null;
  const seg = segs[Math.min(tr.seg, segs.length - 1)];
  const s = segPoints(line, seg[0], seg[1]);
  const t = Math.max(0, Math.min(1, tr.t));
  return { x: s.ax + (s.bx - s.ax) * t, y: s.ay + (s.by - s.ay) * t, ang: Math.atan2(s.by - s.ay, s.bx - s.ax) };
}

function drawTrains() {
  const g = state.game;
  for (const l of g.lines) {
    for (const tr of l.trains) {
      const p = trainPose(l, tr);
      if (!p) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.ang);
      const w = 30 + tr.pax.length * 0.5, h = 13;
      ctx.fillStyle = INK;
      ctx.fillRect(-w / 2 - 1.5, -h / 2 - 1.5, w + 3, h + 3);
      ctx.fillStyle = PAPER;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = LINE_COLORS[l.id].hex;
      ctx.fillRect(-w / 2, h / 2 - 3.5, w, 3.5);
      const n = Math.min(6, tr.pax.length);
      for (let i = 0; i < n; i++) {
        drawShape(ctx, tr.pax[i], -w / 2 + 5 + i * 4.4, -1.5, 1.8, INK, null, 0);
      }
      ctx.restore();
    }
  }
}

function drawStations() {
  const g = state.game;
  for (const s of g.stations) {
    const age = g.tick - s.born;
    const pop = age < 20 ? 0.4 + 0.6 * (age / 20) : 1;
    if (s.interchange) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, 21, 0, Math.PI * 2);
      ctx.fillStyle = PAPER;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    drawShape(ctx, s.shape, s.x, s.y, 12 * pop, PAPER, INK, 3.4);
    if (state.hover && state.hover.id === s.id) {
      ctx.beginPath(); ctx.arc(s.x, s.y, 26, 0, Math.PI * 2); ctx.strokeStyle = "rgba(17,17,17,0.35)"; ctx.lineWidth = 1.5; ctx.stroke();
    }
    // passengers waiting: tiny destination shapes in rows of 6
    const q = s.queue;
    const cols = 6;
    for (let i = 0; i < q.length; i++) {
      const cx = s.x - 27 + (i % cols) * 11;
      const cy = s.y + 28 + Math.floor(i / cols) * 11;
      drawShape(ctx, q[i], cx, cy, 4.8, INK, null, 0);
    }
    const cap = stationCapacity(s);
    if (s.crowd > 0 || q.length > cap) {
      const frac = Math.min(1, s.crowd / OVERCROWD_TICKS);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.strokeStyle = frac > 0.66 ? "#d7263d" : "#c8901a";
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s.x, s.y, 28, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(17,17,17,0.18)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
}

function drawDrag() {
  const d = state.drag;
  if (!d) return;
  ctx.save();
  ctx.setLineDash([10, 8]);
  ctx.lineWidth = 6;
  ctx.strokeStyle = d.kind === "newline" ? INK : LINE_COLORS[d.line].hex;
  ctx.beginPath();
  ctx.moveTo(d.sx, d.sy);
  const target = state.hover;
  ctx.lineTo(target ? target.x : d.x, target ? target.y : d.y);
  ctx.stroke();
  ctx.restore();
  if (target && d.kind !== "insert" || (target && d.kind === "insert")) {
    const a = stById(d.from);
    if (a && target.id !== d.from && crossesWater(state.scn.city, a, target)) {
      ctx.fillStyle = INK;
      ctx.font = "700 12px Helvetica, Arial, sans-serif";
      ctx.fillText("TUNNEL", (a.x + target.x) / 2 + 8, (a.y + target.y) / 2 - 8);
    }
  }
}

function draw() {
  if (!state.game) return;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, MAP_W, MAP_H);
  drawGrid();
  drawRiver(state.scn.city);
  drawLines();
  drawTrains();
  drawStations();
  drawDrag();
  drawCartouche();
}

// ---------- loop ----------
function frame(now) {
  const dt = Math.min(0.1, (now - state.last) / 1000);
  state.last = now;
  const g = state.game;
  if (g && !state.paused && g.status === "running") {
    state.acc += dt * TICK_HZ * state.speed;
    let steps = 0;
    while (state.acc >= 1 && steps < 12) {
      stepTick(g);
      state.acc -= 1;
      steps++;
      if (state.demo && g.tick % 20 === 0) demoStep();
      if (g.status !== "running") break;
    }
    if (g.events.length) {
      for (const e of g.events) if (e.type === "deliver") audio.play("pentatonic-marimba", { step: g.delivered % 5 });
      g.events.length = 0;
    }
    if (g.status === "upgrade") {
      if (state.demo) demoStep();
      else showUpgrade();
    }
    if (g.status === "won" || g.status === "lost") { if (!state.demo) showEnd(); }
    renderHud();
  }
  draw();
  requestAnimationFrame(frame);
}

function demoStep() {
  const g = state.game;
  for (const a of botPlan(g)) {
    const r = applyAction(g, a);
    if (r.ok) state.actions.push({ tick: g.tick, ...a });
  }
}

// ---------- controls ----------
for (const b of document.querySelectorAll(".mode")) b.addEventListener("click", () => setMode(b.dataset.mode));
$("btn-pause").addEventListener("click", () => {
  state.paused = !state.paused;
  $("btn-pause").textContent = state.paused ? "RESUME" : "PAUSE";
  renderHud();
});
$("btn-speed").addEventListener("click", () => {
  state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 3 : 1;
  $("btn-speed").textContent = state.speed + "×";
});
$("btn-undo").addEventListener("click", undo);
$("btn-restart").addEventListener("click", newRun);
$("btn-retry").addEventListener("click", newRun);
$("btn-next-city").addEventListener("click", () => { state.cityId = Math.min(6, state.cityId + 1); newRun(); });
$("btn-interchange").addEventListener("click", () => {
  if (state.game.interchangeTokens <= 0) return;
  state.interchangeMode = !state.interchangeMode;
  $("btn-interchange").classList.toggle("active", state.interchangeMode);
  setStatus(state.interchangeMode ? "Tap a station to make it an interchange." : "Interchange cancelled.");
});
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setStatus("Ticket copied."); } catch { setStatus("Copy the ticket text manually."); }
});
window.addEventListener("keydown", (ev) => {
  if (ev.key === " ") { ev.preventDefault(); $("btn-pause").click(); }
  if (ev.key === "u" || ev.key === "U") undo();
});

window.__METRORUSH__ = {
  state,
  newRun,
  setMode,
  record,
  snapshot: () => snapshot(state.game),
  advance(ticks) { runTicks(state.game, ticks); renderHud(); draw(); },
  demo(ticks = 1800) {
    state.demo = true;
    for (let i = 0; i < ticks; i++) {
      if (state.game.tick % 20 === 0 || state.game.status === "upgrade") demoStep();
      if (state.game.status === "upgrade") continue;
      if (state.game.status !== "running") break;
      stepTick(state.game);
    }
    state.paused = true;
    $("start-hint").hidden = true;
    renderHud();
    draw();
    return snapshot(state.game);
  }
};

window.__FORGE_SMOKE__ = async () => {
  const g = state.game;
  if (!g) return { ok: false, reason: "no game" };
  const before = g.stations.length;
  runTicks(g, 60);
  draw();
  return { ok: g.stations.length >= before && document.documentElement.scrollWidth <= innerWidth + 1, stations: g.stations.length, lines: g.lines.length };
};

async function boot() {
  $("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  const params = new URLSearchParams(location.search);
  if (params.get("mode") === "daily" || params.get("mode") === "endless") state.mode = params.get("mode");
  newRun();
  for (const b of document.querySelectorAll(".mode")) b.classList.toggle("active", b.dataset.mode === state.mode);
  await loadState();
  if (params.get("demo") === "1") window.__METRORUSH__.demo(Number(params.get("ticks")) || 1900);
  requestAnimationFrame(frame);
}
boot();

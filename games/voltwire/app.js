// VoltWire client — canvas schematic, procedural audio, server-verified persistence.
import {
  CAMPAIGN,
  DT,
  applyAction,
  computeStars,
  createGame,
  efficiency,
  junctionLinks,
  shareCard,
  step,
  utcDateKey
} from "./shared/grid.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("grid");
const ctx = canvas.getContext("2d");

const audio = createAudioEngine({ storageKey: "voltwire_muted", masterGain: 0.55 });
let hum = null;

function startHum() {
  if (hum || audio.isMuted?.()) return;
  try {
    audio.unlock();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    // Reuse a dedicated context for continuous layers.
    const c = (hum && hum.ctx) || new AC();
    const master = c.createGain();
    master.gain.value = 0.0;
    master.connect(c.destination);
    const o1 = c.createOscillator();
    o1.type = "sawtooth";
    o1.frequency.value = 60;
    const o2 = c.createOscillator();
    o2.type = "sine";
    o2.frequency.value = 120;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 240;
    const g1 = c.createGain();
    g1.gain.value = 0.05;
    const g2 = c.createGain();
    g2.gain.value = 0.06;
    o1.connect(lp).connect(g1).connect(master);
    o2.connect(g2).connect(master);
    o1.start();
    o2.start();
    // capacitor whine
    const wh = c.createOscillator();
    wh.type = "sine";
    wh.frequency.value = 1800;
    const wg = c.createGain();
    wg.gain.value = 0;
    wh.connect(wg).connect(master);
    wh.start();
    master.gain.setTargetAtTime(isMuted() ? 0 : 1, c.currentTime, 0.2);
    hum = { ctx: c, master, whine: wg, whineOsc: wh };
  } catch {
    hum = null;
  }
}

function isMuted() {
  try { return localStorage.getItem("voltwire_muted") === "1"; } catch { return false; }
}
let muted = isMuted();

function syncMuteLabel() {
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  if (hum) hum.master.gain.setTargetAtTime(muted ? 0 : 1, hum.ctx.currentTime, 0.05);
}

function sfx(kind) {
  if (muted) return;
  audio.unlock();
  if (kind === "breaker") audio.play("hardware-click", { pitchShift: 0.6 });
  else if (kind === "rotate") audio.play("hardware-click", { pitchShift: 1.1 });
  else if (kind === "capacitor") audio.play("synth-chime", { step: 2, pitchShift: 0.7 });
  else if (kind === "arc") audio.play("alarm-buzz", { pitchShift: 1.4 });
  else if (kind === "win") { audio.play("synth-chime", { step: 0 }); setTimeout(() => audio.play("synth-chime", { step: 3 }), 140); }
  else if (kind === "blackout") audio.play("alarm-buzz", { pitchShift: 0.5 });
}

function crackle() {
  if (muted || !hum) return;
  const c = hum.ctx;
  const len = Math.floor(c.sampleRate * 0.12);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.08 ? 1 : 0.15) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const hp = c.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 1800;
  const g = c.createGain();
  g.gain.value = 0.25;
  src.connect(hp).connect(g).connect(hum.master);
  src.start();
}

// ---------------------------------------------------------------- state
const ui = {
  mode: "campaign",
  levelId: 1,
  dateKey: utcDateKey(),
  seed: "surge",
  game: null,
  selected: null,
  paused: false,
  acc: 0,
  last: performance.now(),
  submitted: false,
  revision: 0,
  progress: null,
  hover: null,
  sparks: [],
  phase: 0,
  staticMode: false
};

function newGame() {
  ui.game = createGame({ mode: ui.mode, levelId: ui.levelId, date: ui.dateKey, seed: ui.seed });
  ui.selected = null;
  ui.paused = false;
  ui.submitted = false;
  ui.acc = 0;
  ui.sparks = [];
  $("banner").hidden = true;
  $("btn-pause").textContent = "PAUSE";
  renderSide();
  updateHud();
  resizeCanvas();
}

// ---------------------------------------------------------------- persistence
async function api(path, opts) {
  const res = await fetch(path, opts);
  let json = null;
  try { json = await res.json(); } catch { json = null; }
  return { status: res.status, json };
}

async function loadProgress() {
  try {
    const r = await api("./api/state?date=" + ui.dateKey);
    if (r.status === 200 && r.json && Array.isArray(r.json.levels) && r.json.streak) {
      ui.progress = r.json;
      ui.revision = Number(r.json.revision) || 0;
      ui.staticMode = false;
    } else {
      throw new Error("shape");
    }
  } catch {
    ui.staticMode = true;
    try { ui.progress = JSON.parse(localStorage.getItem("voltwire_progress") || "null"); } catch { ui.progress = null; }
    if (!ui.progress) ui.progress = { revision: 0, levels: [], dailyRuns: [], streak: { currentStreak: 0 }, leaderboard: [] };
    ui.revision = ui.progress.revision || 0;
  }
  $("rev-label").textContent = "REV " + ui.revision;
  renderSide();
}

function localSave(kind, payload) {
  const p = ui.progress || { revision: 0, levels: [], dailyRuns: [], streak: { currentStreak: 0 }, leaderboard: [] };
  p.revision = (p.revision || 0) + 1;
  if (kind === "campaign") {
    const id = payload.levelId;
    const ex = p.levels.find((l) => l.levelId === id);
    if (ex) { ex.stars = Math.max(ex.stars, payload.stars); ex.bestScore = Math.max(ex.bestScore, payload.score); }
    else p.levels.push({ levelId: id, stars: payload.stars, bestScore: payload.score });
  } else if (kind === "daily") {
    const ex = p.dailyRuns.find((d) => d.dateStr === payload.dateStr);
    if (ex) { ex.stars = Math.max(ex.stars, payload.stars); ex.score = Math.max(ex.score, payload.score); ex.completed = ex.completed || payload.completed; }
    else p.dailyRuns.push({ dateStr: payload.dateStr, stars: payload.stars, score: payload.score, completed: payload.completed });
    const dates = new Set(p.dailyRuns.filter((d) => d.completed).map((d) => d.dateStr));
    let cur = dates.has(ui.dateKey) ? ui.dateKey : shiftDay(ui.dateKey, -1);
    let s = 0;
    while (dates.has(cur)) { s++; cur = shiftDay(cur, -1); }
    p.streak = { currentStreak: s };
  } else {
    p.leaderboard = p.leaderboard || [];
    p.leaderboard.push({ playerName: "OPERATOR", score: payload.score });
    p.leaderboard.sort((a, b) => b.score - a.score);
    p.leaderboard = p.leaderboard.slice(0, 10);
  }
  ui.progress = p;
  ui.revision = p.revision;
  try { localStorage.setItem("voltwire_progress", JSON.stringify(p)); } catch {}
}

function shiftDay(key, delta) {
  const d = new Date(key + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

async function submitResult() {
  const g = ui.game;
  if (ui.submitted) return null;
  ui.submitted = true;
  const body = {
    expectedRevision: ui.revision,
    levelId: g.levelId,
    dateKey: g.dateKey || ui.dateKey,
    seed: ui.seed,
    mode: g.mode,
    log: g.log,
    ticks: g.tick,
    playerName: "OPERATOR"
  };
  const path = g.mode === "campaign" ? "./api/campaign/complete" : g.mode === "daily" ? "./api/daily/complete" : "./api/endless/score";
  try {
    let r = await api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 409 && r.json && Number.isInteger(r.json.currentRevision)) {
      body.expectedRevision = r.json.currentRevision;
      r = await api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    }
    if (r.status === 200 && r.json && r.json.verified) {
      ui.revision = Number(r.json.revision) || ui.revision;
      if (r.json.state) ui.progress = { ...r.json.state, campaign: ui.progress?.campaign };
      else await loadProgress();
      $("rev-label").textContent = "REV " + ui.revision;
      return r.json.verified;
    }
    // Static bundle shim or offline: keep local record.
    localSave(g.mode, {
      levelId: "sector-" + g.levelId,
      dateStr: g.dateKey || ui.dateKey,
      stars: g.status === "won" ? computeStars(g) : 0,
      score: g.score,
      completed: g.status === "won"
    });
    return null;
  } catch {
    localSave(g.mode, {
      levelId: "sector-" + g.levelId,
      dateStr: g.dateKey || ui.dateKey,
      stars: g.status === "won" ? computeStars(g) : 0,
      score: g.score,
      completed: g.status === "won"
    });
    return null;
  }
}

// ---------------------------------------------------------------- actions
function interactiveIds() {
  return Object.values(ui.game.nodes).filter((n) => ["junction", "breaker", "capacitor"].includes(n.type)).map((n) => n.id);
}

function act(id, op = "activate", dir = 1) {
  const g = ui.game;
  if (!g || g.status !== "running") return;
  startHum();
  const n = g.nodes[id];
  const r = applyAction(g, { id, op, dir });
  if (!r.ok) {
    $("ticker").textContent = r.error === "BREAKER_HOT" ? n.label + " is still cooling — wait for heat below 40%." : "Cannot actuate " + (n ? n.label : id) + ".";
    return;
  }
  ui.selected = id;
  if (n.type === "breaker") sfx("breaker");
  else if (n.type === "junction") sfx("rotate");
  else sfx("capacitor");
  describe(id);
  renderSide();
}

function describe(id) {
  const g = ui.game;
  const n = g.nodes[id];
  const box = $("inspect");
  const acts = $("inspect-actions");
  acts.innerHTML = "";
  if (!n) {
    box.textContent = "Tap any junction, breaker or capacitor on the schematic.";
    return;
  }
  const rating = n.rating ? "<br>Rating " + Math.round(n.rating * g.ratingMul) + " MW" : "";
  let html = "<b>" + n.label + "</b> · " + n.type.toUpperCase() + rating + "<br>Load " + n.load.toFixed(1) + " MW · heat " + Math.round(n.heat * 100) + "%";
  if (n.blown) html += "<br><b>BURNED OUT</b> — reroute around it.";
  if (n.type === "junction") {
    html += "<br>Ties: " + junctionLinks(n).map((x) => g.nodes[x].label).join(" + ");
    html += "<br>Position " + (n.orient + 1) + "/" + n.patterns.length;
    acts.appendChild(btn("⟲ CCW (Q)", () => act(id, "rotate", -1)));
    acts.appendChild(btn("ROTATE (E) ⟳", () => act(id, "rotate", 1)));
  } else if (n.type === "breaker") {
    html += "<br>State: <b>" + (n.closed ? "CLOSED" : n.tripped ? "TRIPPED OPEN" : "OPEN") + "</b>";
    acts.appendChild(btn(n.closed ? "OPEN BREAKER" : "CLOSE BREAKER", () => act(id, "toggle")));
  } else if (n.type === "capacitor") {
    html += "<br>Mode: <b>" + n.mode + "</b> · stored " + Math.round(n.stored) + "/" + n.store + " MW·s";
    for (const m of ["HOLD", "CHARGE", "DISCHARGE"]) {
      const b = btn(m, () => act(id, m.toLowerCase()));
      if (n.mode === m) b.classList.add("on");
      acts.appendChild(b);
    }
  } else if (n.type === "sector") {
    html = "<b>" + n.label + "</b> · SECTOR<br>Demand " + n.demand.toFixed(1) + " MW · served " + n.served.toFixed(1) + " MW<br>Brownout " + Math.round(n.brownout * 100) + "%" + (n.critical ? "<br>CRITICAL LOAD" : "");
  } else if (n.type === "plant") {
    html = "<b>" + n.label + "</b> · PLANT<br>Capacity " + n.capacity + " MW · output " + (n.output || 0).toFixed(1) + " MW";
  } else if (n.type === "transformer") {
    html += n.blown ? "" : "<br>Bypass overloaded transformers through capacitor banks.";
  }
  box.innerHTML = html;
}

function btn(label, fn) {
  const b = document.createElement("button");
  b.className = "act-key";
  b.textContent = label;
  b.addEventListener("click", fn);
  return b;
}

// ---------------------------------------------------------------- side panels
function starsText(n) {
  return "★".repeat(n) + "☆".repeat(3 - n);
}

function renderSide() {
  document.querySelectorAll(".mode-key").forEach((b) => b.classList.toggle("active", b.dataset.mode === ui.mode));
  const list = $("level-list");
  list.innerHTML = "";
  $("daily-info").hidden = ui.mode !== "daily";
  $("endless-info").hidden = ui.mode !== "endless";
  list.hidden = ui.mode !== "campaign";
  const prog = ui.progress || { levels: [], dailyRuns: [], streak: { currentStreak: 0 }, leaderboard: [] };
  if (ui.mode === "campaign") {
    for (const l of CAMPAIGN) {
      const rec = (prog.levels || []).find((r) => r.levelId === "sector-" + l.id);
      const b = document.createElement("button");
      b.className = "lvl-key" + (l.id === ui.levelId ? " active" : "");
      b.innerHTML = "<span>0" + l.id + " <span class=\"lvl-name\">" + l.name.toUpperCase() + "</span></span><span class=\"stars\">" + starsText(rec ? rec.stars : 0) + "</span>";
      b.addEventListener("click", () => { ui.levelId = l.id; newGame(); });
      list.appendChild(b);
    }
  } else if (ui.mode === "daily") {
    const rec = (prog.dailyRuns || []).find((d) => d.dateStr === ui.dateKey);
    $("daily-info").innerHTML = "UTC DATE <b>" + ui.dateKey + "</b><br>STREAK " + ((prog.streak && prog.streak.currentStreak) || 0) + " DAY(S)<br>" + (rec ? "BEST " + starsText(rec.stars) + " · " + rec.score : "NOT YET DISPATCHED");
  } else {
    const best = (prog.leaderboard || [])[0];
    $("endless-info").innerHTML = "SURVIVE ESCALATING<br>STORM & HEATWAVES<br>" + (best ? "BEST " + best.score : "NO RUNS LOGGED");
  }
  const recs = $("records");
  const totalStars = (prog.levels || []).reduce((s, l) => s + (l.stars || 0), 0);
  recs.innerHTML = "CAMPAIGN STARS " + totalStars + "/18<br>DAILY STREAK " + ((prog.streak && prog.streak.currentStreak) || 0) + "<br>BEST SURGE " + (((prog.leaderboard || [])[0] || {}).score || 0);
}

function updateHud() {
  const g = ui.game;
  $("nx-demand").textContent = g.demanded.toFixed(1).padStart(5, "0");
  $("nx-served").textContent = g.delivered.toFixed(1).padStart(5, "0");
  $("nx-eff").textContent = (efficiency(g) * 100).toFixed(1).padStart(5, "0") + "%";
  const t = Math.floor(g.time);
  const mm = String(Math.floor(t / 60)).padStart(2, "0");
  const ss = String(t % 60).padStart(2, "0");
  if (g.endless) {
    $("nx-time-label").textContent = "WAVE " + g.wave;
    $("nx-time").textContent = mm + ":" + ss;
  } else {
    $("nx-time-label").textContent = "SHIFT LEFT";
    const left = Math.max(0, Math.ceil(g.duration - g.time));
    $("nx-time").textContent = String(Math.floor(left / 60)).padStart(2, "0") + ":" + String(left % 60).padStart(2, "0");
  }
  if (g.mode === "campaign") {
    $("stage-kicker").textContent = "SECTOR 0" + g.levelId + " / 06 · PAR " + Math.round(g.par * 100) + "% EFF";
  } else if (g.mode === "daily") {
    $("stage-kicker").textContent = "DAILY GRID · UTC " + g.dateKey + " · PAR " + Math.round(g.par * 100) + "%";
  } else {
    $("stage-kicker").textContent = "ENDLESS SURGE · WAVE " + g.wave + (g.ratingMul < 1 ? " · HEATWAVE RATINGS " + Math.round(g.ratingMul * 100) + "%" : "");
  }
  $("stage-title").textContent = g.name;
  const st = $("stage-status");
  if (g.status === "blackout") { st.textContent = "BLACKOUT"; st.className = "stage-status bad"; }
  else if (g.status === "won") { st.textContent = "SHIFT HELD"; st.className = "stage-status"; }
  else if (ui.paused) { st.textContent = "PAUSED"; st.className = "stage-status warn"; }
  else if (g.stability < 70 || g.blackoutMeter > 0.3) { st.textContent = "BROWNOUT RISK"; st.className = "stage-status warn"; }
  else { st.textContent = "LIVE"; st.className = "stage-status"; }

  const dist = $("districts");
  dist.innerHTML = Object.values(g.nodes).filter((n) => n.type === "sector").map((s) => {
    const frac = s.demand > 0 ? Math.min(1, s.served / s.demand) : 1;
    const brown = s.brownout > 0.05;
    return "<div class=\"district" + (brown ? " brown" : "") + "\"><div class=\"district-top\"><span>" + s.label + (s.critical ? " ⚕" : "") + "</span><span>" + s.served.toFixed(0) + "/" + s.demand.toFixed(0) + " MW</span></div><div class=\"bar\"><i style=\"width:" + (frac * 100).toFixed(0) + "%\"></i><u style=\"left:" + Math.min(100, s.brownout * 100).toFixed(0) + "%\"></u></div></div>";
  }).join("");

  const ev = $("events");
  ev.innerHTML = g.events.slice(-6).reverse().map((e) => {
    const cls = ["blown", "blackout", "trip", "storm"].includes(e.type) ? "bad" : e.type === "won" ? "good" : "";
    return "<li class=\"" + cls + "\">" + fmtTime(e.time) + " " + e.text + "</li>";
  }).join("") || "<li>No events. Grid nominal.</li>";
  if (ui.selected) describe(ui.selected);
}

function fmtTime(t) {
  const s = Math.floor(t);
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

// ---------------------------------------------------------------- gauges
function drawGauge(cv, value, min, max, label, unit, zones) {
  const c = cv.getContext("2d");
  const w = cv.width, h = cv.height;
  c.clearRect(0, 0, w, h);
  c.fillStyle = "#d8cfb4";
  c.beginPath();
  c.rect(4, 4, w - 8, h - 8);
  c.fill();
  c.strokeStyle = "#3a3a30";
  c.lineWidth = 3;
  c.strokeRect(4, 4, w - 8, h - 8);
  const cx = w / 2, cy = h - 18, R = h - 42;
  const a0 = Math.PI * 1.08, a1 = Math.PI * 1.92;
  for (const z of zones) {
    c.strokeStyle = z.color;
    c.lineWidth = 5;
    c.beginPath();
    c.arc(cx, cy, R + 6, a0 + (a1 - a0) * z.from, a0 + (a1 - a0) * z.to);
    c.stroke();
  }
  c.strokeStyle = "#2a2a22";
  c.lineWidth = 1;
  c.fillStyle = "#2a2a22";
  c.font = "9px Courier New";
  c.textAlign = "center";
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (a1 - a0) * (i / 10);
    const r1 = R, r2 = i % 5 === 0 ? R - 12 : R - 7;
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    c.stroke();
    if (i % 5 === 0) c.fillText(String(Math.round(min + (max - min) * (i / 10))), cx + Math.cos(a) * (R - 22), cy + Math.sin(a) * (R - 22) + 3);
  }
  const f = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const a = a0 + (a1 - a0) * f;
  c.strokeStyle = "#b3261e";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(cx - Math.cos(a) * 10, cy - Math.sin(a) * 10);
  c.lineTo(cx + Math.cos(a) * (R - 4), cy + Math.sin(a) * (R - 4));
  c.stroke();
  c.fillStyle = "#1a1a14";
  c.beginPath();
  c.arc(cx, cy, 4, 0, Math.PI * 2);
  c.fill();
  c.font = "bold 10px Courier New";
  c.fillText(label + " " + value.toFixed(1) + unit, cx, h - 6);
}

// ---------------------------------------------------------------- schematic
const WORLD = { w: 940, h: 660 };
let view = { s: 1, ox: 0, oy: 0 };

function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  // Fit to the bounding box of the current grid so small screens use the full scope.
  let b = { x0: 0, y0: 0, x1: WORLD.w, y1: WORLD.h };
  if (ui.game) {
    const ns = Object.values(ui.game.nodes);
    b = {
      x0: Math.min(...ns.map((n) => n.x)) - 70,
      y0: Math.min(...ns.map((n) => n.y)) - 70,
      x1: Math.max(...ns.map((n) => n.x)) + 70,
      y1: Math.max(...ns.map((n) => n.y)) + 80
    };
  }
  const sx = canvas.width / (b.x1 - b.x0);
  const sy = canvas.height / (b.y1 - b.y0);
  view.s = Math.min(sx, sy);
  view.ox = (canvas.width - (b.x1 - b.x0) * view.s) / 2 - b.x0 * view.s;
  view.oy = (canvas.height - (b.y1 - b.y0) * view.s) / 2 - b.y0 * view.s;
  view.scale = view.s / (canvas.width / canvas.parentElement.getBoundingClientRect().width || 1);
}

function toWorld(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const dpr = canvas.width / rect.width;
  const x = (clientX - rect.left) * dpr;
  const y = (clientY - rect.top) * dpr;
  return { x: (x - view.ox) / view.s, y: (y - view.oy) / view.s };
}

function edgePoints(e) {
  const a = ui.game.nodes[e.a];
  const b = ui.game.nodes[e.b];
  return [[a.x, a.y], ...(e.via || []), [b.x, b.y]];
}

function flowColor(flow, live) {
  if (!live) return "#3a3328";
  const f = Math.min(1, Math.abs(flow) / 70);
  const r = Math.round(217 + (255 - 217) * f);
  const gg = Math.round(119 + (242 - 119) * f);
  const b = Math.round(54 + (178 - 54) * f);
  return "rgb(" + r + "," + gg + "," + b + ")";
}


function drawLetterboxTelemetry() {
  const g = ui.game;
  const bottom = (canvas.height - view.oy) / view.s;
  const left = (0 - view.ox) / view.s;
  const right = (canvas.width - view.ox) / view.s;
  const ns = Object.values(g.nodes);
  const contentBottom = Math.max(...ns.map((n) => n.y)) + 80;
  const gap = bottom - contentBottom;
  if (gap < 120) return;
  const gear = ns.filter((n) => ["junction", "breaker", "transformer", "capacitor"].includes(n.type));
  const x0 = left + 16, x1 = right - 16;
  const y0 = contentBottom + 6;
  const y1 = bottom - 12;
  ctx.save();
  ctx.strokeStyle = "rgba(217,119,54,0.35)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  const titleH = 30;
  ctx.fillStyle = "#c9b58a";
  ctx.font = "20px Courier New";
  ctx.textAlign = "left";
  ctx.fillText("THERMAL MONITOR  ·  LOAD vs RATING", x0 + 12, y0 + 22);
  const cols = 1;
  const rows = gear.length;
  const rowH = (y1 - y0 - titleH - 8) / rows;
  const fs = Math.max(14, Math.min(24, rowH * 0.62));
  const W = x1 - x0;
  gear.forEach((n, i) => {
    const cy = y0 + titleH + i * rowH + rowH * 0.68;
    const rating = n.rating ? n.rating * g.ratingMul : null;
    const util = rating ? n.load / rating : 0;
    const state = n.blown ? "BLOWN" : n.type === "breaker" ? (n.closed ? "CLOSED" : "OPEN") : n.type === "capacitor" ? n.mode + " " + Math.round((n.stored / n.store) * 100) + "%" : "";
    ctx.font = fs + "px Courier New";
    ctx.textAlign = "left";
    ctx.fillStyle = n.blown ? "#ff4d3a" : "#e2d5b6";
    ctx.fillText(n.label + (state ? " · " + state : ""), x0 + 12, cy);
    const bx = x0 + W * 0.55, bw = W * 0.30;
    const bh = Math.max(8, fs * 0.55);
    ctx.fillStyle = "#0b0d0a";
    ctx.fillRect(bx, cy - bh + 2, bw, bh);
    ctx.strokeStyle = "#3c4638";
    ctx.strokeRect(bx, cy - bh + 2, bw, bh);
    const frac = rating ? Math.min(1, util) : Math.min(1, n.stored / n.store);
    ctx.fillStyle = n.heat > 0.75 ? "#ff4d3a" : util > 0.85 ? "#ff6b2b" : "#d97736";
    ctx.fillRect(bx, cy - bh + 2, bw * Math.max(0, frac), bh);
    if (rating && util > 0.85) {
      ctx.strokeStyle = "#fff2b2";
      ctx.beginPath();
      ctx.moveTo(bx + bw * 0.85, cy - bh - 1);
      ctx.lineTo(bx + bw * 0.85, cy + 4);
      ctx.stroke();
    }
    ctx.fillStyle = "#ffe2b0";
    ctx.textAlign = "right";
    ctx.fillText(rating ? n.load.toFixed(0) + "/" + Math.round(rating) + " MW" : "heat " + Math.round(n.heat * 100) + "%", x1 - 12, cy);
  });
  ctx.restore();
}

function fontPx(base) {
  // keep text readable: enforce minimum CSS pixel size
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssPerWorld = view.s / dpr;
  const minCss = base <= 9 ? 9 : 10.5;
  const px = Math.max(base, minCss / Math.max(0.01, cssPerWorld));
  return Math.min(px, base * 2.2);
}

function drawSchematic(dt) {
  const g = ui.game;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(view.s, 0, 0, view.s, view.ox, view.oy);

  // schematic frame ticks
  ctx.strokeStyle = "rgba(217,119,54,0.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(14, 14, WORLD.w - 28, WORLD.h - 28);
  ctx.fillStyle = "rgba(255,179,71,0.35)";
  ctx.font = fontPx(11) + "px Courier New";
  ctx.fillText("VW-" + (g.mode === "campaign" ? "S0" + g.levelId : g.mode.toUpperCase()) + " · SINGLE LINE DIAGRAM", 24, 32);

  ui.phase += dt * 60;

  // edges
  for (const e of g.edges) {
    const pts = edgePoints(e);
    const hot = e.live && Math.abs(e.flow) > 0.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (hot) {
      ctx.strokeStyle = "rgba(255,179,71," + Math.min(0.45, 0.12 + Math.abs(e.flow) / 160) + ")";
      ctx.lineWidth = 14;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    ctx.strokeStyle = flowColor(e.flow, e.live);
    ctx.lineWidth = e.live ? 5 : 3;
    if (!e.live) ctx.setLineDash([6, 6]);
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.setLineDash([]);
    if (hot) {
      ctx.strokeStyle = "rgba(20,16,10,0.75)";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 14]);
      ctx.lineDashOffset = -ui.phase * (0.4 + Math.min(2, Math.abs(e.flow) / 30)) * (e.flow < 0 ? -1 : 1);
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      // flow label at midpoint
      const mid = pts[Math.floor(pts.length / 2)];
      const prev = pts[Math.max(0, Math.floor(pts.length / 2) - 1)];
      const mx = (mid[0] + prev[0]) / 2, my = (mid[1] + prev[1]) / 2;
      ctx.font = fontPx(10) + "px Courier New";
      ctx.textAlign = "center";
      const fl = Math.abs(e.flow).toFixed(0) + " MW";
      const fw = ctx.measureText(fl).width;
      ctx.fillStyle = "rgba(12,15,11,0.85)";
      ctx.fillRect(mx - fw / 2 - 2, my - 8 - fontPx(10), fw + 4, fontPx(10) + 3);
      ctx.fillStyle = "#ffe2b0";
      ctx.fillText(fl, mx, my - 8);
      ctx.textAlign = "left";
    }
  }

  for (const n of Object.values(g.nodes)) drawNode(n);
  drawLetterboxTelemetry();

  // sparks
  for (const s of ui.sparks) {
    s.life -= dt;
    ctx.strokeStyle = "rgba(255," + Math.floor(200 + 55 * Math.random()) + ",160," + Math.max(0, s.life * 3) + ")";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let x = s.x, y = s.y;
    ctx.moveTo(x, y);
    for (let i = 0; i < 4; i++) {
      x += (Math.random() - 0.5) * 26;
      y += (Math.random() - 0.5) * 26;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ui.sparks = ui.sparks.filter((s) => s.life > 0);
}

function drawNode(n) {
  const g = ui.game;
  const sel = ui.selected === n.id;
  const interactive = ["junction", "breaker", "capacitor"].includes(n.type);
  ctx.save();
  ctx.translate(n.x, n.y);

  if (sel) {
    ctx.strokeStyle = "#fff2b2";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(-40, -40, 80, 80);
    ctx.setLineDash([]);
  } else if (interactive && !n.blown) {
    ctx.strokeStyle = "rgba(255,179,71,0.25)";
    ctx.lineWidth = 1;
    ctx.strokeRect(-36, -36, 72, 72);
  }

  if (n.type === "plant") {
    ctx.fillStyle = "#1b211a";
    ctx.strokeStyle = "#d97736";
    ctx.lineWidth = 2;
    ctx.fillRect(-34, -30, 68, 60);
    ctx.strokeRect(-34, -30, 68, 60);
    ctx.strokeStyle = "#ffb347";
    ctx.beginPath();
    ctx.arc(0, -4, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#ffb347";
    ctx.font = "bold 14px Courier New";
    ctx.textAlign = "center";
    ctx.fillText("G", 0, 1);
    ctx.font = "10px Courier New";
    ctx.fillStyle = "#ffe2b0";
    ctx.fillText((n.output || 0).toFixed(0) + "/" + n.capacity, 0, 24);
  } else if (n.type === "breaker") {
    ctx.fillStyle = "#171b16";
    ctx.strokeStyle = n.blown ? "#ff4d3a" : "#8a8f7a";
    ctx.lineWidth = 2;
    ctx.fillRect(-22, -26, 44, 52);
    ctx.strokeRect(-22, -26, 44, 52);
    ctx.strokeStyle = n.closed ? "#ffb347" : "#ff6b2b";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 16);
    if (n.closed) ctx.lineTo(0, -16);
    else ctx.lineTo(16, -10);
    ctx.stroke();
    ctx.fillStyle = "#d8cfb4";
    ctx.beginPath(); ctx.arc(0, 16, 3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -16, 3, 0, Math.PI * 2); ctx.fill();
    if (!n.closed) {
      ctx.fillStyle = n.tripped ? "#ff4d3a" : "#ffb347";
      ctx.font = "bold 9px Courier New";
      ctx.textAlign = "center";
      ctx.fillText(n.tripped ? "TRIP" : "OPEN", 0, 36);
    }
  } else if (n.type === "junction") {
    ctx.fillStyle = "#1a1f19";
    ctx.strokeStyle = "#d97736";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // detent ticks
    for (let i = 0; i < n.patterns.length; i++) {
      const a = -Math.PI / 2 + (i / n.patterns.length) * Math.PI * 2;
      ctx.strokeStyle = i === n.orient ? "#fff2b2" : "#6d735f";
      ctx.lineWidth = i === n.orient ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 20, Math.sin(a) * 20);
      ctx.lineTo(Math.cos(a) * 27, Math.sin(a) * 27);
      ctx.stroke();
    }
    const a = -Math.PI / 2 + (n.orient / n.patterns.length) * Math.PI * 2;
    ctx.strokeStyle = "#ffb347";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
    ctx.stroke();
    ctx.fillStyle = "#ffb347";
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (n.type === "transformer") {
    ctx.strokeStyle = n.blown ? "#ff4d3a" : "#d97736";
    ctx.lineWidth = 2.5;
    ctx.fillStyle = "#171b16";
    ctx.fillRect(-30, -24, 60, 48);
    ctx.strokeRect(-30, -24, 60, 48);
    for (const dx of [-9, 9]) {
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        ctx.arc(dx, -12 + i * 12, 7, -Math.PI / 2, Math.PI / 2, dx < 0);
      }
      ctx.stroke();
    }
  } else if (n.type === "capacitor") {
    ctx.fillStyle = "#141814";
    ctx.strokeStyle = "#c9b58a";
    ctx.lineWidth = 2;
    ctx.fillRect(-18, -30, 36, 60);
    ctx.strokeRect(-18, -30, 36, 60);
    const frac = n.store ? n.stored / n.store : 0;
    const hgt = 56 * frac;
    ctx.fillStyle = n.mode === "DISCHARGE" ? "#ff6b2b" : n.mode === "CHARGE" ? "#ffb347" : "#8a5a2a";
    ctx.fillRect(-16, 28 - hgt, 32, hgt);
    ctx.fillStyle = "#fff2b2";
    ctx.font = "bold 9px Courier New";
    ctx.textAlign = "center";
    ctx.fillText(n.mode === "DISCHARGE" ? "DIS" : n.mode === "CHARGE" ? "CHG" : "HOLD", 0, 4);
    ctx.fillStyle = "#ffe2b0";
    ctx.fillText(Math.round(frac * 100) + "%", 0, 44);
  } else if (n.type === "sector") {
    const frac = n.demand > 0 ? n.served / n.demand : 1;
    ctx.fillStyle = frac < 0.95 ? "#2a1512" : "#1b211a";
    ctx.strokeStyle = frac < 0.95 ? "#ff6b2b" : "#b8a57a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-36, 26);
    ctx.lineTo(-36, -8);
    ctx.lineTo(-22, -8);
    ctx.lineTo(-22, -22);
    ctx.lineTo(-6, -22);
    ctx.lineTo(-6, -4);
    ctx.lineTo(8, -4);
    ctx.lineTo(8, -28);
    ctx.lineTo(24, -28);
    ctx.lineTo(24, -12);
    ctx.lineTo(36, -12);
    ctx.lineTo(36, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // windows
    ctx.fillStyle = frac < 0.5 ? "#3a2a20" : "#ffb347";
    for (let i = 0; i < 4; i++) ctx.fillRect(-30 + i * 16, 6, 6, 8);
    ctx.fillStyle = "#ffe2b0";
    ctx.font = fontPx(10) + "px Courier New";
    ctx.textAlign = "center";
    ctx.fillText(n.served.toFixed(0) + "/" + n.demand.toFixed(0) + " MW", 0, 42);
    if (n.brownout > 0.02) {
      ctx.fillStyle = "#3a1510";
      ctx.fillRect(-36, 48, 72, 5);
      ctx.fillStyle = "#ff4d3a";
      ctx.fillRect(-36, 48, 72 * Math.min(1, n.brownout), 5);
    }
  }

  if (n.blown) {
    ctx.strokeStyle = "#ff4d3a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-26, -26); ctx.lineTo(26, 26);
    ctx.moveTo(26, -26); ctx.lineTo(-26, 26);
    ctx.stroke();
  }

  // heat bar
  if (["junction", "breaker", "transformer", "capacitor"].includes(n.type) && !n.blown) {
    const heat = Math.min(1, n.heat);
    ctx.fillStyle = "#0b0d0a";
    ctx.fillRect(-24, -38, 48, 4);
    ctx.fillStyle = heat > 0.75 ? "#ff4d3a" : heat > 0.4 ? "#ff6b2b" : "#d97736";
    ctx.fillRect(-24, -38, 48 * heat, 4);
    if (n.rating && n.rating < 9000) {
      const util = n.load / (n.rating * g.ratingMul);
      if (util > 0.85) {
        ctx.fillStyle = util > 1 ? "#ff4d3a" : "#ffb347";
        ctx.font = "bold 10px Courier New";
        ctx.textAlign = "center";
        ctx.fillText(Math.round(util * 100) + "%", 0, -42);
      }
    }
  }

  ctx.font = fontPx(11) + "px Courier New";
  ctx.textAlign = "center";
  const ly = n.type === "sector" ? -36 : 54;
  const lw = ctx.measureText(n.label).width;
  ctx.fillStyle = "rgba(12,15,11,0.82)";
  ctx.fillRect(-lw / 2 - 3, ly - fontPx(11) + 1, lw + 6, fontPx(11) + 3);
  ctx.fillStyle = "#e2d5b6";
  ctx.fillText(n.label, 0, ly);
  if (n.rating && ["transformer", "junction"].includes(n.type)) {
    ctx.fillStyle = "#8f9884";
    ctx.font = fontPx(9) + "px Courier New";
    ctx.fillText(n.load.toFixed(0) + "/" + Math.round(n.rating * g.ratingMul) + " MW", 0, ly + 11);
  }
  ctx.restore();
}

function hitTest(x, y) {
  let best = null, bestD = 42;
  for (const n of Object.values(ui.game.nodes)) {
    const d = Math.hypot(n.x - x, n.y - y);
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

canvas.addEventListener("pointerdown", (ev) => {
  const p = toWorld(ev.clientX, ev.clientY);
  const n = hitTest(p.x, p.y);
  if (!n) return;
  startHum();
  if (["junction", "breaker", "capacitor"].includes(n.type)) {
    if (n.type === "junction" && ui.selected === n.id && ev.shiftKey) act(n.id, "rotate", -1);
    else act(n.id);
  } else {
    ui.selected = n.id;
    describe(n.id);
  }
});

// ---------------------------------------------------------------- end banner
async function showEnd() {
  const g = ui.game;
  const banner = $("banner");
  const stars = computeStars(g);
  const won = g.status === "won";
  banner.hidden = false;
  banner.className = "banner" + (won ? "" : " bad");
  const card = shareCard(g);
  banner.innerHTML = "<h3>" + (won ? "SHIFT COMPLETE" : g.endless ? "SURGE OVER — BLACKOUT" : "BLACKOUT") + "</h3>" +
    "<div class=\"stars-big\">" + (g.endless ? "WAVE " + g.wave : starsText(stars)) + "</div>" +
    "<pre>" + card.replace(/</g, "&lt;") + "</pre>" +
    "<div>SCORE " + g.score + " · EFF " + (efficiency(g) * 100).toFixed(1) + "%</div>" +
    "<div class=\"banner-actions\"></div>";
  const actions = banner.querySelector(".banner-actions");
  actions.appendChild(btn("RETRY (R)", () => newGame()));
  if (g.mode === "campaign" && won && g.levelId < 6) {
    actions.appendChild(btn("NEXT SECTOR ▸", () => { ui.levelId = g.levelId + 1; newGame(); }));
  }
  if (g.mode === "daily" || g.endless) {
    const sb = btn("COPY SHARE CARD", async () => {
      try { await navigator.clipboard.writeText(card); $("ticker").textContent = "Share card copied."; }
      catch { $("ticker").textContent = card.replace(/\n/g, " · "); }
    });
    shareBtn.id = "shareBtn";
    shareBtn.classList.add("share-card");
    actions.appendChild(shareBtn);
  }
  sfx(won ? "win" : "blackout");
  await submitResult();
  renderSide();
}

// ---------------------------------------------------------------- loop
let lastEventCount = 0;
function frame(now) {
  const dtReal = Math.min(0.25, (now - ui.last) / 1000);
  ui.last = now;
  const g = ui.game;
  if (g && g.status === "running" && !ui.paused) {
    ui.acc += dtReal;
    while (ui.acc >= DT && g.status === "running") {
      step(g);
      ui.acc -= DT;
    }
  }
  if (g) {
    if (g.events.length !== lastEventCount) {
      const latest = g.events[g.events.length - 1];
      if (latest && ["blown", "trip", "storm"].includes(latest.type)) {
        const n = latest.id && g.nodes[latest.id];
        if (n) for (let i = 0; i < 6; i++) ui.sparks.push({ x: n.x, y: n.y, life: 0.35 });
        crackle();
        sfx("arc");
        $("ticker").textContent = latest.text;
      }
      lastEventCount = g.events.length;
    }
    if (g.status !== "running" && $("banner").hidden) showEnd();
    // overload sparks
    for (const n of Object.values(g.nodes)) {
      if (n.heat > 0.6 && !n.blown && Math.random() < 0.08) ui.sparks.push({ x: n.x + (Math.random() - 0.5) * 30, y: n.y + (Math.random() - 0.5) * 30, life: 0.2 });
    }
    if (hum) {
      const charging = Object.values(g.nodes).some((n) => n.type === "capacitor" && n.mode === "CHARGE" && n.rate > 0.1);
      const discharging = Object.values(g.nodes).some((n) => n.type === "capacitor" && n.rate < -0.1);
      hum.whine.gain.setTargetAtTime(charging || discharging ? 0.012 : 0, hum.ctx.currentTime, 0.1);
      hum.whineOsc.frequency.setTargetAtTime(discharging ? 1400 : 2200, hum.ctx.currentTime, 0.1);
    }
    drawSchematic(dtReal);
    drawGauge($("gauge-freq"), g.freq, 55, 65, "HZ", "", [
      { from: 0, to: 0.35, color: "#b3261e" },
      { from: 0.35, to: 0.45, color: "#d08a1e" },
      { from: 0.45, to: 0.55, color: "#4d7a2a" },
      { from: 0.55, to: 1, color: "#d08a1e" }
    ]);
    drawGauge($("gauge-stab"), g.stability, 0, 100, "STAB", "%", [
      { from: 0, to: 0.4, color: "#b3261e" },
      { from: 0.4, to: 0.7, color: "#d08a1e" },
      { from: 0.7, to: 1, color: "#4d7a2a" }
    ]);
    updateHud();
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- controls
document.querySelectorAll(".mode-key").forEach((b) => {
  b.addEventListener("click", () => {
    ui.mode = b.dataset.mode;
    newGame();
  });
});
$("btn-restart").addEventListener("click", () => newGame());
$("btn-pause").addEventListener("click", () => {
  ui.paused = !ui.paused;
  $("btn-pause").textContent = ui.paused ? "RESUME" : "PAUSE";
});
$("btn-mute").addEventListener("click", () => {
  muted = audio.toggleMute();
  syncMuteLabel();
});

window.addEventListener("keydown", (ev) => {
  const g = ui.game;
  if (!g) return;
  const k = ev.key.toLowerCase();
  if (k === "tab") {
    ev.preventDefault();
    const ids = interactiveIds();
    const i = ids.indexOf(ui.selected);
    ui.selected = ids[(i + 1) % ids.length];
    describe(ui.selected);
  } else if (k === "enter" || k === " ") {
    if (ui.selected) { ev.preventDefault(); act(ui.selected); }
  } else if (k === "e" && ui.selected) act(ui.selected, "rotate", 1);
  else if (k === "q" && ui.selected) act(ui.selected, g.nodes[ui.selected].type === "junction" ? "rotate" : "activate", -1);
  else if (k === "c" && ui.selected && g.nodes[ui.selected].type === "capacitor") act(ui.selected, "charge");
  else if (k === "d" && ui.selected && g.nodes[ui.selected].type === "capacitor") act(ui.selected, "discharge");
  else if (k === "h" && ui.selected && g.nodes[ui.selected].type === "capacitor") act(ui.selected, "hold");
  else if (k === "p") { ui.paused = !ui.paused; $("btn-pause").textContent = ui.paused ? "RESUME" : "PAUSE"; }
  else if (k === "r") newGame();
  else if (k === "m") { muted = audio.toggleMute(); syncMuteLabel(); }
  else if (/^[1-6]$/.test(k) && ui.mode === "campaign") { ui.levelId = Number(k); newGame(); }
});

window.addEventListener("resize", resizeCanvas);

window.__FORGE_SMOKE__ = () => ({ ok: Boolean(ui.game) && canvas.width > 0, mode: ui.mode, status: ui.game && ui.game.status, time: ui.game && ui.game.time });
window.__VOLTWIRE__ = {
  ui,
  act,
  newGame,
  setMode(mode, opts = {}) {
    ui.mode = mode;
    if (opts.levelId) ui.levelId = opts.levelId;
    if (opts.date) ui.dateKey = opts.date;
    newGame();
  },
  advance(seconds) {
    const g = ui.game;
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n && g.status === "running"; i++) step(g);
    updateHud();
  }
};

syncMuteLabel();
resizeCanvas();
loadProgress().then(() => newGame());
requestAnimationFrame(frame);

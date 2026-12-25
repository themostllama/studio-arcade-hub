// SonarFleet client — CIC plotting table renderer and order input.
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  CAMPAIGN,
  DT,
  EXIT_X,
  RULES,
  WORLD,
  applyCommand,
  bearingDeg,
  buoyContacts,
  buildShareCard,
  candidateFixes,
  convoyCenter,
  createGame,
  dist,
  getCampaignMission,
  getDailyMission,
  getEndlessMission,
  scoreGame,
  step,
  utcDateKey
} from "./shared/sim.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("plot");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "sonarfleet_muted", masterGain: 0.7 });
audio.attachAutoUnlock();

const COL = {
  bg: "#08131a",
  ring: "#163142",
  amber: "#ffb830",
  teal: "#2dd4bf",
  red: "#ff3b3b",
  text: "#d7e3e8",
  muted: "#6f8b99",
  land: "#0e222c",
  coast: "#2b5566"
};

const state = {
  mode: "campaign",
  straitId: 1,
  leg: 1,
  seed: "atlantic",
  date: utcDateKey(),
  mission: null,
  game: null,
  tool: "helm",
  paused: false,
  acc: 0,
  last: performance.now(),
  log: [],
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  cursor: null,
  hover: null,
  debriefed: false,
  shareText: "",
  message: "PLOT READY",
  messageUntil: 0,
  pingFx: null,
  lastTorpedoWarn: 0,
  hiss: null,
  view: { scale: 1, ox: 0, oy: 0, w: 0, h: 0 }
};

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

function localProgress() {
  try { return JSON.parse(localStorage.getItem("sonarfleet_progress") || "{}"); } catch { return {}; }
}
function saveLocal(key, rec) {
  try {
    const p = localProgress();
    const prev = p[key];
    if (!prev || rec.score >= (prev.score || 0)) p[key] = { ...prev, ...rec, stars: Math.max(prev?.stars || 0, rec.stars || 0) };
    localStorage.setItem("sonarfleet_progress", JSON.stringify(p));
  } catch {}
}

async function loadProgress() {
  try {
    const { data } = await api("/api/bootstrap");
    if (typeof data.revision === "number") state.revision = data.revision;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (data.streak && typeof data.streak.currentStreak === "number") state.progress.streak = data.streak.currentStreak;
    else if (typeof data.streak === "number") state.progress.streak = data.streak;
    if (Array.isArray(data.leaderboard)) state.progress.leaderboard = data.leaderboard;
  } catch {
    // static / offline play keeps local progress
  }
  $("revision-pill").textContent = "REV " + state.revision;
  $("ro-streak").textContent = state.progress.streak + "d";
}

function starsFor(key) {
  const lp = localProgress()[key];
  if (key.startsWith("daily:")) {
    const d = state.progress.dailyRuns.find((r) => "daily:" + r.dateStr === key);
    return Math.max(d?.stars || 0, lp?.stars || 0);
  }
  const l = state.progress.levels.find((r) => r.levelId === key);
  return Math.max(l?.stars || 0, lp?.stars || 0);
}

function missionForMode() {
  if (state.mode === "daily") return getDailyMission(state.date);
  if (state.mode === "endless") return getEndlessMission(state.leg, state.seed);
  return getCampaignMission(state.straitId);
}

function startMission() {
  state.mission = missionForMode();
  state.game = createGame(state.mission);
  state.log = [];
  state.acc = 0;
  state.paused = false;
  state.debriefed = false;
  state.shareText = "";
  state.pingFx = null;
  state.tool = "helm";
  $("banner").hidden = true;
  $("share-panel").hidden = true;
  $("btn-next").hidden = true;
  $("btn-pause").textContent = "PAUSE";
  setMessage(state.mission.name + " — LAY SONOBUOYS", 4);
  renderMeta();
  syncHud();
}

function setMessage(text, seconds = 3) {
  state.message = text;
  state.messageUntil = state.game ? state.game.t + seconds : seconds;
}

// ---------- audio ----------
let actx = null;
function ac() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function noiseBuffer(c, seconds) {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.02 * w) / 1.02;
    d[i] = last * 3.5;
  }
  return buf;
}
function startHiss() {
  if (audio.isMuted() || state.hiss) return;
  const c = ac();
  if (!c) return;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 2.5);
  src.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 1400;
  bp.Q.value = 0.6;
  const g = c.createGain();
  g.gain.value = 0.05;
  src.connect(bp).connect(g).connect(c.destination);
  src.start();
  state.hiss = { src, g };
}
function stopHiss() {
  if (!state.hiss) return;
  try { state.hiss.src.stop(); } catch {}
  state.hiss = null;
}
function tone(freq, dur, type = "sine", gain = 0.18, slide = null, delay = 0) {
  if (audio.isMuted()) return;
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}
function sonarPing() {
  tone(1850, 1.3, "sine", 0.22, 1500);
  tone(3700, 0.5, "sine", 0.05, 3200);
}
function depthBoom() {
  if (audio.isMuted()) return;
  const c = ac();
  if (!c) return;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 1.4);
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(320, c.currentTime);
  lp.frequency.exponentialRampToValueAtTime(60, c.currentTime + 1.2);
  const g = c.createGain();
  g.gain.setValueAtTime(0.5, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 1.3);
  src.connect(lp).connect(g).connect(c.destination);
  src.start();
  tone(58, 1.0, "sine", 0.3, 32);
}
function torpedoWarn() {
  for (let i = 0; i < 3; i++) tone(980, 0.12, "square", 0.07, null, i * 0.2);
}
function updateMuteLabel() {
  $("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
}

// ---------- commands ----------
function issue(cmd) {
  const g = state.game;
  if (!g || g.status !== "active") return false;
  const r = applyCommand(g, cmd);
  if (!r.ok) {
    setMessage(String(r.reason || "ORDER REFUSED").toUpperCase(), 2.5);
    audio.play("alarm-buzz");
    return false;
  }
  state.log.push({ tick: g.tick, ...cmd });
  if (cmd.type === "buoy") tone(620, 0.18, "triangle", 0.12, 420);
  if (cmd.type === "decoy") { tone(300, 0.5, "sawtooth", 0.06, 340); tone(305, 0.5, "sawtooth", 0.05, 350); }
  if (cmd.type === "charge") tone(240, 0.12, "square", 0.08, 180);
  if (cmd.type === "ping") { sonarPing(); state.pingFx = { born: g.t }; }
  if (cmd.type === "helm") audio.play("hardware-click");
  syncHud();
  return true;
}

function plotClick(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const v = state.view;
  const w = toWorld(clientX - rect.left, clientY - rect.top);
  const x = w.x;
  const y = w.y;
  if (x < 0 || y < 0 || x > WORLD.w || y > WORLD.h) return;
  const p = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  if (state.paused) { setMessage("PAUSED — RESUME TO GIVE ORDERS", 2); return; }
  issue({ type: state.tool, ...p });
}

// ---------- simulation ----------
function advance(dtReal) {
  const g = state.game;
  if (!g || state.paused) return;
  state.acc += dtReal;
  let guard = 0;
  const before = g.events.length;
  while (state.acc >= DT && guard < 30) {
    if (g.status === "active") step(g, DT);
    state.acc -= DT;
    guard += 1;
  }
  if (g.events.length > before) {
    for (const ev of g.events.slice(before)) {
      if (ev.kind === "torpedo") torpedoWarn();
      if (ev.kind === "charge" || ev.kind === "kill" || ev.kind === "loss") depthBoom();
      if (ev.kind === "decoy" && /DETONATED/.test(ev.text)) depthBoom();
    }
    g.events.length = 0;
  }
  if (g.status !== "active" && !state.debriefed) debrief();
}

async function debrief() {
  state.debriefed = true;
  const g = state.game;
  const local = scoreGame(g);
  let share = buildShareCard(g, { streak: state.progress.streak });
  try {
    const { res, data } = await api("/api/mission/debrief", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedRevision: state.revision,
        mode: state.mode,
        straitId: state.straitId,
        date: state.date,
        leg: state.leg,
        seed: state.seed,
        log: state.log,
        ticks: g.tick
      })
    });
    if (res.status === 409 && typeof data.currentRevision === "number") {
      state.revision = data.currentRevision;
    } else if (data && data.authoritative) {
      if (typeof data.revision === "number") state.revision = data.revision;
      if (data.shareCard) share = data.shareCard;
      if (data.state) {
        if (Array.isArray(data.state.levels)) state.progress.levels = data.state.levels;
        if (Array.isArray(data.state.dailyRuns)) state.progress.dailyRuns = data.state.dailyRuns;
        if (data.state.streak) state.progress.streak = data.state.streak.currentStreak || 0;
      }
    } else if (typeof data.revision === "number") {
      state.revision = data.revision;
    }
  } catch {
    // static fallback
  }
  const key = state.mode === "daily" ? "daily:" + state.date : state.mode === "endless" ? "endless:" + state.leg : "campaign:" + state.straitId;
  saveLocal(key, { score: local.score, stars: local.stars, won: local.won });
  state.shareText = share;
  $("revision-pill").textContent = "REV " + state.revision;
  $("ro-streak").textContent = state.progress.streak + "d";
  const banner = $("banner");
  banner.hidden = false;
  banner.classList.toggle("lost", !local.won);
  banner.innerHTML = "<h2>" + (local.won ? "CONVOY ESCORTED" : "CONVOY LOST") + "</h2>" +
    "<div class=\"stars\">" + "★".repeat(local.stars) + "☆".repeat(3 - local.stars) + "</div>" +
    "<p>MERCHANTS SAVED " + local.saved + "/" + local.total + " · SUBS SUNK " + g.stats.subsSunk + "/" + g.subs.length + "</p>" +
    "<p>SCORE " + local.score + " · DECOYS LURED " + g.stats.decoysLured + "</p>";
  $("share-card").textContent = share;
  $("share-panel").hidden = false;
  const next = $("btn-next");
  if (local.won && state.mode === "campaign" && state.straitId < CAMPAIGN.length) { next.hidden = false; next.textContent = "NEXT STRAIT"; }
  else if (state.mode === "endless") { next.hidden = false; next.textContent = "NEXT LEG"; }
  else next.hidden = true;
  if (local.won) { tone(520, 0.3, "triangle", 0.14); tone(780, 0.5, "triangle", 0.12, null, 0.25); }
  else tone(160, 1.2, "sawtooth", 0.12, 70);
  renderMeta();
}

// ---------- HUD ----------
function fmtClock(t) {
  const s = Math.floor(t);
  return "T+" + String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

function renderMeta() {
  const m = state.mission;
  if (!m) return;
  $("mission-name").textContent = m.name;
  $("mission-code").textContent = m.code;
  $("mission-brief").textContent = m.brief;
  $("mission-pill").textContent = m.mode === "daily" ? m.date : m.code;
  document.querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  const strip = $("strait-strip");
  strip.innerHTML = "";
  strip.classList.toggle("legs", state.mode === "endless");
  if (state.mode === "campaign") {
    for (const c of CAMPAIGN) {
      const b = document.createElement("button");
      const st = starsFor("campaign:" + c.id);
      const unlocked = c.id === 1 || starsFor("campaign:" + (c.id - 1)) > 0 || st > 0;
      b.className = "strait" + (c.id === state.straitId ? " active" : "") + (unlocked ? "" : " locked");
      b.innerHTML = c.code + "<span class=\"st-stars\">" + (st ? "★".repeat(st) : unlocked ? "·" : "–") + "</span>";
      b.title = c.name;
      b.disabled = !unlocked;
      b.addEventListener("click", () => { state.straitId = c.id; startMission(); });
      strip.appendChild(b);
    }
  } else if (state.mode === "daily") {
    const b = document.createElement("button");
    const st = starsFor("daily:" + state.date);
    b.className = "strait active";
    b.innerHTML = state.date + "<span class=\"st-stars\">" + (st ? "★".repeat(st) : "UTC SEED") + "</span>";
    strip.style.gridTemplateColumns = "1fr";
    strip.appendChild(b);
    return;
  } else {
    strip.style.gridTemplateColumns = "";
    for (let l = Math.max(1, state.leg - 1); l < Math.max(1, state.leg - 1) + 4; l++) {
      const b = document.createElement("button");
      b.className = "strait" + (l === state.leg ? " active" : "");
      b.innerHTML = "LEG " + String(l).padStart(2, "0") + "<span class=\"st-stars\">" + "▮".repeat(Math.min(5, 1 + Math.floor((l + 1) / 2))) + "</span>";
      b.addEventListener("click", () => { state.leg = l; startMission(); });
      strip.appendChild(b);
    }
  }
  strip.style.gridTemplateColumns = "";
}

function syncHud() {
  const g = state.game;
  if (!g) return;
  $("clock-pill").textContent = fmtClock(g.t);
  $("count-buoy").textContent = g.stores.buoy;
  $("count-decoy").textContent = g.stores.decoy;
  $("count-charge").textContent = g.stores.charge;
  $("count-ping").textContent = g.stores.ping;
  $("btn-ping").disabled = g.stores.ping <= 0;
  document.querySelectorAll(".order[data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === state.tool));
  const saved = g.merchants.filter((m) => m.alive).length;
  $("ro-convoy").textContent = saved + "/" + g.merchants.length;
  $("ro-subs").textContent = g.stats.subsSunk + "/" + g.subs.length;
  const sc = scoreGame(g.status === "active" ? { ...g, status: "won" } : g);
  $("ro-score").textContent = sc.score;
  if (state.cursor) {
    $("ro-brg").textContent = String(Math.round(bearingDeg(g.escort, state.cursor))).padStart(3, "0") + "°";
    $("ro-rng").textContent = dist(g.escort, state.cursor).toFixed(1) + " NM";
  }
  const contacts = buoyContacts(g);
  $("contact-count").textContent = contacts.length + " LINES";
  const log = $("contact-log");
  const rows = [];
  for (const c of contacts.slice(0, 4)) {
    rows.push("<li><span class=\"lt\">" + c.buoyId + "</span><span class=\"buoy\">BRG " + String(Math.round(c.bearing)).padStart(3, "0") + " · SIG " + Math.round(c.strength * 100) + "%</span></li>");
  }
  for (const l of g.log.slice(0, 9)) {
    rows.push("<li class=\"" + l.kind + "\"><span class=\"lt\">" + fmtClock(l.t).slice(2) + "</span><span class=\"" + l.kind + "\">" + l.text + "</span></li>");
  }
  log.innerHTML = rows.join("");
  const threat = g.torpedoes.some((tp) => tp.alive && tp.detected);
  $("alert-strip").hidden = !threat || g.status !== "active";
  if (g.t > state.messageUntil && state.message !== "") {
    $("status-line").textContent = g.status === "active" ? (state.paused ? "PLOT PAUSED" : "ORDER: " + state.tool.toUpperCase() + " · TAP CHART") : "DEBRIEF";
  } else {
    $("status-line").textContent = state.message;
  }
}

// ---------- rendering ----------
function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const portrait = rect.width < 560 && rect.height > rect.width * 1.05;
  const pad = rect.width < 500 ? 24 : 34;
  let scale, ox, oy;
  if (portrait) {
    // Course-up portrait plot: convoy track runs bottom (west) to top (east).
    scale = Math.min((rect.width - pad * 2) / WORLD.h, (rect.height - pad * 2) / WORLD.w);
    ox = (rect.width - WORLD.h * scale) / 2;
    oy = (rect.height - WORLD.w * scale) / 2;
  } else {
    scale = Math.min((rect.width - pad * 2) / WORLD.w, (rect.height - pad * 2) / WORLD.h);
    ox = (rect.width - WORLD.w * scale) / 2;
    oy = (rect.height - WORLD.h * scale) / 2;
  }
  state.view = { scale, ox, oy, w: rect.width, h: rect.height, portrait };
}

function X(x, y = 0) { return state.view.portrait ? state.view.ox + y * state.view.scale : state.view.ox + x * state.view.scale; }
function Y(x, y) {
  if (y === undefined) { y = x; x = 0; }
  return state.view.portrait ? state.view.oy + (WORLD.w - x) * state.view.scale : state.view.oy + y * state.view.scale;
}
function toWorld(px, py) {
  const v = state.view;
  if (v.portrait) return { x: WORLD.w - (py - v.oy) / v.scale, y: (px - v.ox) / v.scale };
  return { x: (px - v.ox) / v.scale, y: (py - v.oy) / v.scale };
}
function chartRect() {
  const v = state.view;
  return v.portrait
    ? { x: v.ox, y: v.oy, w: WORLD.h * v.scale, h: WORLD.w * v.scale }
    : { x: v.ox, y: v.oy, w: WORLD.w * v.scale, h: WORLD.h * v.scale };
}

function coastPath(pts, top) {
  ctx.beginPath();
  ctx.moveTo(X(0, top ? 0 : WORLD.h), Y(0, top ? 0 : WORLD.h));
  for (const [x, y] of pts) ctx.lineTo(X(x, y), Y(x, y));
  ctx.lineTo(X(WORLD.w, top ? 0 : WORLD.h), Y(WORLD.w, top ? 0 : WORLD.h));
  ctx.closePath();
}

function drawLand(m) {
  for (const top of [true, false]) {
    const pts = top ? m.north : m.south;
    coastPath(pts, top);
    ctx.fillStyle = COL.land;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = "rgba(43, 85, 102, 0.35)";
    ctx.lineWidth = 1;
    const y0 = top ? 0 : Y(0, WORLD.h);
    const y1 = top ? Y(0, 14) : Y(0, WORLD.h);
    for (let x = -state.view.h; x < state.view.w + state.view.h; x += 7) {
      ctx.beginPath();
      ctx.moveTo(x, top ? 0 : Y(0, WORLD.h));
      ctx.lineTo(x + (top ? Y(0, 14) : Y(0, 14)), top ? Y(0, 14) : Y(0, WORLD.h) - Y(0, 14));
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(X(x, y), Y(x, y)) : ctx.moveTo(X(x, y), Y(x, y))));
    ctx.strokeStyle = COL.coast;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
}

function shipShape(x, y, heading, len, wid, fill, stroke) {
  ctx.save();
  ctx.translate(X(x, y), Y(x, y));
  ctx.rotate(((heading + (state.view.portrait ? -90 : 0)) * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(0, -len / 2);
  ctx.lineTo(wid / 2, -len / 6);
  ctx.lineTo(wid / 2, len / 2);
  ctx.lineTo(-wid / 2, len / 2);
  ctx.lineTo(-wid / 2, -len / 6);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  ctx.restore();
}

function label(text, x, y, color, size = 10, align = "left") {
  ctx.font = size + "px " + "ui-monospace, Menlo, Consolas, monospace";
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
}

function draw() {
  const g = state.game;
  const v = state.view;
  ctx.clearRect(0, 0, v.w, v.h);
  ctx.fillStyle = COL.bg;
  ctx.fillRect(0, 0, v.w, v.h);
  if (!g) return;
  const m = state.mission;
  const s = v.scale;

  // chart graticule
  ctx.strokeStyle = "rgba(22, 49, 66, 0.55)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= WORLD.w; x += 5) {
    ctx.beginPath(); ctx.moveTo(X(x, 0), Y(x, 0)); ctx.lineTo(X(x, WORLD.h), Y(x, WORLD.h)); ctx.stroke();
  }
  for (let y = 0; y <= WORLD.h; y += 5) {
    ctx.beginPath(); ctx.moveTo(X(0, y), Y(0, y)); ctx.lineTo(X(WORLD.w, y), Y(WORLD.w, y)); ctx.stroke();
  }
  ctx.strokeStyle = COL.ring;
  const cr = chartRect();
  ctx.strokeRect(cr.x, cr.y, cr.w, cr.h);
  if (v.portrait) {
    for (let x = 0; x <= WORLD.w; x += 10) label(String(x).padStart(2, "0"), cr.x - 5, Y(x, 0) + 3, COL.muted, 9, "right");
    for (let y = 0; y <= WORLD.h; y += 10) label(String(y).padStart(2, "0"), X(0, y), cr.y + cr.h + 12, COL.muted, 9, "center");
    label("N", cr.x + 6, cr.y + 12, COL.amber, 9, "left");
  } else {
    for (let x = 0; x <= WORLD.w; x += 10) label(String(x).padStart(2, "0"), X(x, 0), Y(x, 0) - 6, COL.muted, 9, "center");
    for (let y = 0; y <= WORLD.h; y += 10) label(String(y).padStart(2, "0"), X(0, y) - 6, Y(0, y) + 3, COL.muted, 9, "right");
  }

  // everything plotted stays inside the chart frame
  ctx.save();
  ctx.beginPath();
  ctx.rect(cr.x, cr.y, cr.w, cr.h);
  ctx.clip();

  drawLand(m);

  // exit line
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = "rgba(45, 212, 191, 0.55)";
  ctx.beginPath(); ctx.moveTo(X(EXIT_X, 0), Y(EXIT_X, 0)); ctx.lineTo(X(EXIT_X, WORLD.h), Y(EXIT_X, WORLD.h)); ctx.stroke();
  ctx.setLineDash([]);
  if (v.portrait) label("EXIT", X(EXIT_X, WORLD.h) - 6, Y(EXIT_X, WORLD.h) + 14, COL.teal, 9, "right");
  else label("EXIT", X(EXIT_X, WORLD.h) - 4, Y(EXIT_X, WORLD.h) - 8, COL.teal, 9, "right");

  // range rings around escort
  const e = g.escort;
  for (const r of [5, 10, 15, 20, 25]) {
    ctx.beginPath();
    ctx.arc(X(e.x, e.y), Y(e.x, e.y), r * s, 0, Math.PI * 2);
    ctx.strokeStyle = COL.ring;
    ctx.lineWidth = r % 10 === 0 ? 1.4 : 1;
    ctx.stroke();
    label(r + "", X(e.x, e.y) + 2, Y(e.x, e.y) - r * s - 2, "#2a5568", 8);
  }
  // bearing ticks
  ctx.strokeStyle = "#1f4356";
  for (let b = 0; b < 360; b += 10) {
    const a = (b * Math.PI) / 180;
    const r0 = 25 * s, r1 = (b % 30 === 0 ? 26.6 : 25.9) * s;
    ctx.beginPath();
    const ux = v.portrait ? -Math.cos(a) : Math.sin(a);
    const uy = v.portrait ? Math.sin(a) : -Math.cos(a);
    ctx.moveTo(X(e.x, e.y) + ux * r0, Y(e.x, e.y) + uy * r0);
    ctx.lineTo(X(e.x, e.y) + ux * r1, Y(e.x, e.y) + uy * r1);
    ctx.stroke();
  }

  // launch range for selected tool
  if (state.tool !== "helm" && g.status === "active") {
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = state.tool === "decoy" ? "rgba(159, 232, 220, 0.55)" : "rgba(255, 184, 48, 0.5)";
    ctx.beginPath();
    ctx.arc(X(e.x, e.y), Y(e.x, e.y), RULES.ranges[state.tool] * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // convoy route vector
  const c = convoyCenter(g);
  ctx.strokeStyle = "rgba(45, 212, 191, 0.35)";
  ctx.setLineDash([2, 6]);
  ctx.beginPath(); ctx.moveTo(X(c.x, m.lane), Y(c.x, m.lane)); ctx.lineTo(X(EXIT_X, m.lane), Y(EXIT_X, m.lane)); ctx.stroke();
  ctx.setLineDash([]);

  // passive bearing lines
  const contacts = buoyContacts(g);
  for (const ct of contacts) {
    const a = (ct.bearing * Math.PI) / 180;
    const len = RULES.buoyRange * 1.15;
    const ex = ct.x + Math.sin(a) * len;
    const ey = ct.y - Math.cos(a) * len;
    ctx.strokeStyle = "rgba(255, 184, 48, " + (0.55 + ct.strength * 0.45).toFixed(2) + ")";
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(X(ct.x, ct.y), Y(ct.x, ct.y)); ctx.lineTo(X(ex, ey), Y(ex, ey)); ctx.stroke();
    const lx = ct.x + Math.sin(a) * 4.2;
    const ly = ct.y - Math.cos(a) * 4.2;
    label(String(Math.round(ct.bearing)).padStart(3, "0"), X(lx, ly) + 3, Y(lx, ly) - 3, COL.amber, 9);
  }

  // candidate fixes
  const fixes = candidateFixes(g);
  for (const f of fixes.slice(0, 6)) {
    const r = 5 + Math.min(4, f.support * 1.5);
    ctx.strokeStyle = f.support > 1 ? "#ffd27a" : "rgba(255, 184, 48, 0.75)";
    ctx.lineWidth = f.support > 1 ? 1.8 : 1.1;
    ctx.beginPath();
    ctx.moveTo(X(f.x, f.y), Y(f.x, f.y) - r); ctx.lineTo(X(f.x, f.y) + r, Y(f.x, f.y)); ctx.lineTo(X(f.x, f.y), Y(f.x, f.y) + r); ctx.lineTo(X(f.x, f.y) - r, Y(f.x, f.y));
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(X(f.x, f.y) - r - 4, Y(f.x, f.y)); ctx.lineTo(X(f.x, f.y) - r + 1, Y(f.x, f.y));
    ctx.moveTo(X(f.x, f.y) + r - 1, Y(f.x, f.y)); ctx.lineTo(X(f.x, f.y) + r + 4, Y(f.x, f.y));
    ctx.stroke();
    label(f.support > 1 ? "FIX ×" + f.support : "FIX", X(f.x, f.y) - r - 6, Y(f.x, f.y) + r + 12, "#ffd27a", 9, "right");
  }

  // sonobuoys
  for (const b of g.buoys) {
    ctx.strokeStyle = COL.amber;
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(X(b.x, b.y), Y(b.x, b.y), 4.5, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = COL.amber;
    ctx.fillRect(X(b.x, b.y) - 1.5, Y(b.x, b.y) - 1.5, 3, 3);
    label(b.id, X(b.x, b.y) + 6, Y(b.x, b.y) + 11, "rgba(255, 184, 48, 0.8)", 8);
  }

  // decoys
  for (const d of g.decoys) {
    if (d.until <= g.t) continue;
    const pulse = 6 + Math.sin(g.t * 6) * 2;
    ctx.strokeStyle = "#9fe8dc";
    ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.arc(X(d.x, d.y), Y(d.x, d.y), pulse, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    label(d.id + " NOISE", X(d.x, d.y) + 9, Y(d.x, d.y) - 6, "#9fe8dc", 8);
  }

  // depth charges pending
  for (const ch of g.charges) {
    if (ch.done) continue;
    ctx.strokeStyle = "#ffd27a";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(X(ch.x, ch.y) - 5, Y(ch.x, ch.y)); ctx.lineTo(X(ch.x, ch.y) + 5, Y(ch.x, ch.y));
    ctx.moveTo(X(ch.x, ch.y), Y(ch.x, ch.y) - 5); ctx.lineTo(X(ch.x, ch.y), Y(ch.x, ch.y) + 5);
    ctx.stroke();
    label(Math.max(0, ch.detonate - g.t).toFixed(1), X(ch.x, ch.y) + 6, Y(ch.x, ch.y) + 4, "#ffd27a", 8);
  }

  // blasts
  for (const b of g.blasts) {
    const age = (g.t - b.born) / 3;
    const rr = (b.kind === "charge" || b.kind === "kill" ? RULES.chargeRadius : 1.8) * s * (0.4 + age);
    ctx.strokeStyle = b.kind === "hit" ? "rgba(255, 59, 59, " + (1 - age) + ")" : "rgba(255, 210, 122, " + (1 - age) + ")";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(X(b.x, b.y), Y(b.x, b.y), rr, 0, Math.PI * 2); ctx.stroke();
  }

  // torpedoes (crimson tracks once detected)
  for (const tp of g.torpedoes) {
    if (!tp.detected) continue;
    if (!tp.alive && !tp.fadeUntil) tp.fadeUntil = g.t + 4;
    if (!tp.alive && g.t > tp.fadeUntil) continue;
    ctx.strokeStyle = tp.alive ? COL.red : "rgba(255, 59, 59, 0.35)";
    ctx.lineWidth = 2.4;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(X(tp.trail[0].x, tp.trail[0].y), Y(tp.trail[0].x, tp.trail[0].y));
    tp.trail.forEach((p) => ctx.lineTo(X(p.x, p.y), Y(p.x, p.y)));
    ctx.lineTo(X(tp.x, tp.y), Y(tp.x, tp.y));
    ctx.stroke();
    ctx.setLineDash([]);
    if (tp.launch) {
      ctx.strokeStyle = "rgba(255, 59, 59, 0.7)";
      ctx.strokeRect(X(tp.launch.x, tp.launch.y) - 3, Y(tp.launch.x, tp.launch.y) - 3, 6, 6);
    }
    if (tp.alive) {
      ctx.save();
      ctx.shadowColor = COL.red;
      ctx.shadowBlur = 8;
      shipShape(tp.x, tp.y, tp.heading, 13, 5, COL.red);
      ctx.restore();
      ctx.strokeStyle = "rgba(255, 59, 59, 0.8)";
      ctx.beginPath(); ctx.arc(X(tp.x, tp.y), Y(tp.x, tp.y), 9, 0, Math.PI * 2); ctx.stroke();
      label(tp.id, X(tp.x, tp.y) + 6, Y(tp.x, tp.y) - 4, COL.red, 8);
      // projected run: where the torpedo is heading
      const hr = (tp.heading * Math.PI) / 180;
      const px = tp.x + Math.sin(hr) * 7, py = tp.y - Math.cos(hr) * 7;
      ctx.strokeStyle = "rgba(255, 59, 59, 0.75)";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(X(tp.x, tp.y), Y(tp.x, tp.y)); ctx.lineTo(X(px, py), Y(px, py)); ctx.stroke();
      ctx.setLineDash([]);
      if (tp.decoyId) label(">" + tp.decoyId, X(tp.x, tp.y) + 12, Y(tp.x, tp.y) + 12, "#9fe8dc", 8);
    }
  }

  // merchants
  for (const mm of g.merchants) {
    if (!mm.alive) {
      ctx.strokeStyle = "rgba(255, 59, 59, 0.7)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(X(mm.x, mm.y) - 5, Y(mm.x, mm.y) - 5); ctx.lineTo(X(mm.x, mm.y) + 5, Y(mm.x, mm.y) + 5);
      ctx.moveTo(X(mm.x, mm.y) + 5, Y(mm.x, mm.y) - 5); ctx.lineTo(X(mm.x, mm.y) - 5, Y(mm.x, mm.y) + 5);
      ctx.stroke();
      continue;
    }
    shipShape(mm.x, mm.y, 90, 16, 6, mm.arrived ? "rgba(45, 212, 191, 0.45)" : COL.teal, "#0a3b38");
    label(mm.id, X(mm.x, mm.y) - 2, Y(mm.x, mm.y) - 6, "rgba(45, 212, 191, 0.85)", 8, "center");
  }

  // escort + helm order
  if (e.tx !== null) {
    ctx.strokeStyle = "rgba(45, 212, 191, 0.6)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(X(e.x, e.y), Y(e.x, e.y)); ctx.lineTo(X(e.tx, e.ty), Y(e.tx, e.ty)); ctx.stroke();
    ctx.setLineDash([]);
  }
  shipShape(e.x, e.y, e.heading, 20, 6, "#7ff5e6", COL.teal);
  label("ESCORT", X(e.x, e.y) + 8, Y(e.x, e.y) + 12, "#7ff5e6", 8);

  // revealed subs (active ping) and wrecks
  for (const sb of g.subs) {
    if (!sb.alive) {
      continue;
    }
    if (sb.revealedUntil > g.t) {
      ctx.strokeStyle = "#ffd27a";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(X(sb.x, sb.y), Y(sb.x, sb.y), 9, 3.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      label("SUB " + sb.id, X(sb.x, sb.y) + 11, Y(sb.x, sb.y) + 3, "#ffd27a", 8);
    }
  }

  // ping wave
  if (state.pingFx) {
    const age = (g.t - state.pingFx.born) / 1.6;
    if (age <= 1) {
      ctx.strokeStyle = "rgba(127, 245, 230, " + (1 - age) + ")";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(X(e.x, e.y), Y(e.x, e.y), RULES.pingRadius * s * age, 0, Math.PI * 2); ctx.stroke();
    } else state.pingFx = null;
  }

  // cursor crosshair
  if (state.cursor) {
    const cx = X(state.cursor.x, state.cursor.y), cy = Y(state.cursor.x, state.cursor.y);
    ctx.strokeStyle = "rgba(215, 227, 232, 0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy); ctx.lineTo(cx - 3, cy); ctx.moveTo(cx + 3, cy); ctx.lineTo(cx + 9, cy);
    ctx.moveTo(cx, cy - 9); ctx.lineTo(cx, cy - 3); ctx.moveTo(cx, cy + 3); ctx.lineTo(cx, cy + 9);
    ctx.stroke();
  }

  // chart legend
  ctx.restore();
  if (!v.portrait) {
    const ly = Y(0, WORLD.h) + (v.h - Y(0, WORLD.h)) / 2 + 3;
    if (v.h - Y(0, WORLD.h) > 14) {
      label("PLOT SCALE 1 DIV = 5 NM · BEARINGS TRUE · PASSIVE SONOBUOY LINES IN AMBER", X(0, 0), ly, "#3d6475", 9);
    }
  } else {
    label("COURSE UP · 1 DIV = 5 NM", cr.x, Math.max(10, cr.y - 8), "#3d6475", 9);
  }
}

function frame(now) {
  const dt = Math.min(0.25, (now - state.last) / 1000);
  state.last = now;
  advance(dt);
  draw();
  syncHud();
  requestAnimationFrame(frame);
}

// ---------- input ----------
canvas.addEventListener("pointerdown", (ev) => {
  audio.unlock();
  startHiss();
  plotClick(ev.clientX, ev.clientY);
});
canvas.addEventListener("pointermove", (ev) => {
  const rect = canvas.getBoundingClientRect();
  const v = state.view;
  state.cursor = toWorld(ev.clientX - rect.left, ev.clientY - rect.top);
});
canvas.addEventListener("pointerleave", () => { state.cursor = null; });

document.querySelectorAll(".order[data-tool]").forEach((b) => {
  b.addEventListener("click", () => { state.tool = b.dataset.tool; audio.play("hardware-click"); syncHud(); });
});
$("btn-ping").addEventListener("click", () => { audio.unlock(); startHiss(); issue({ type: "ping" }); });
$("btn-pause").addEventListener("click", () => {
  state.paused = !state.paused;
  $("btn-pause").textContent = state.paused ? "RESUME" : "PAUSE";
});
$("btn-mute").addEventListener("click", () => {
  audio.toggleMute();
  if (audio.isMuted()) stopHiss(); else startHiss();
  updateMuteLabel();
});
$("btn-restart").addEventListener("click", () => startMission());
$("btn-next").addEventListener("click", () => {
  if (state.mode === "campaign") state.straitId = Math.min(CAMPAIGN.length, state.straitId + 1);
  if (state.mode === "endless") state.leg += 1;
  startMission();
});
document.querySelectorAll(".mode-btn").forEach((b) => {
  b.addEventListener("click", () => { state.mode = b.dataset.mode; startMission(); });
});
$("shareBtn").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(state.shareText); $("shareBtn").textContent = "COPIED"; }
  catch { $("shareBtn").textContent = "SELECT CARD TO COPY"; }
  setTimeout(() => { $("shareBtn").textContent = "COPY SHARE CARD"; }, 1600);
});
window.addEventListener("keydown", (ev) => {
  const k = ev.key.toLowerCase();
  if (k === "1") state.tool = "helm";
  else if (k === "2") state.tool = "buoy";
  else if (k === "3") state.tool = "decoy";
  else if (k === "4") state.tool = "charge";
  else if (k === "p") issue({ type: "ping" });
  else if (k === " ") { ev.preventDefault(); $("btn-pause").click(); }
  else if (k === "m") $("btn-mute").click();
  syncHud();
});
window.addEventListener("resize", resize);

// Debug / capture hook
window.__SONARFLEET__ = {
  state,
  startMission,
  issue,
  advanceSeconds(sec) {
    const g = state.game;
    const steps = Math.round(sec / DT);
    for (let i = 0; i < steps && g.status === "active"; i++) step(g, DT);
    g.events.length = 0;
  },
  runAutopilotSeconds: null
};

updateMuteLabel();
resize();
loadProgress().then(() => { startMission(); resize(); });
requestAnimationFrame(frame);

import {
  DT,
  WORLD,
  CAMPAIGN,
  computeMesh,
  createMission,
  stepMission,
  applyCommand,
  scoreMission,
  planSolution,
  buildDailyShareCard,
  getCampaignCanyon,
  getDailyCanyon,
  getEndlessCanyon,
  utcDateKey
} from "./shared/sim.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "droneswarm_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const state = {
  mode: "campaign",
  canyonId: 1,
  round: 1,
  seed: "storm",
  date: utcDateKey(),
  canyon: null,
  mission: null,
  commands: [],
  selected: "D1",
  paused: false,
  speed: 1,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  handoffArm: false,
  committed: false,
  shareText: "",
  acc: 0,
  lastFrame: performance.now(),
  rotor: 0,
  pulses: [],
  interacted: false,
  hintPlan: null
};

function $(id) { return document.getElementById(id); }

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function loadProgress() {
  try {
    const { data } = await api("/api/bootstrap");
    if (typeof data.revision === "number") state.revision = data.revision;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (typeof data.streak === "number") state.progress.streak = data.streak;
    if (Array.isArray(data.leaderboard)) state.progress.leaderboard = data.leaderboard;
  } catch {
    // offline / static fallback keeps local progress
  }
  $("revision-pill").textContent = "REV " + state.revision;
}

// ------------------------------------------------------------------ audio
let sfxCtx = null;
let whirr = null;
function actx() {
  if (!sfxCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    sfxCtx = new AC();
  }
  if (sfxCtx.state === "suspended") sfxCtx.resume().catch(() => {});
  return sfxCtx;
}
function tone({ freq = 880, end = null, dur = 0.15, type = "sine", gain = 0.18, delay = 0 }) {
  if (audio.isMuted && audio.isMuted()) return;
  const c = actx();
  if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (end) o.frequency.exponentialRampToValueAtTime(end, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}
const sfx = {
  ping() { tone({ freq: 1215, dur: 0.09, type: "square", gain: 0.08 }); tone({ freq: 1215, dur: 0.07, type: "square", gain: 0.06, delay: 0.14 }); },
  link() { tone({ freq: 660, dur: 0.08, type: "triangle", gain: 0.12 }); tone({ freq: 990, dur: 0.14, type: "triangle", gain: 0.12, delay: 0.07 }); },
  low() { tone({ freq: 440, end: 300, dur: 0.18, type: "sawtooth", gain: 0.07 }); },
  drop() { tone({ freq: 520, dur: 0.1, type: "triangle", gain: 0.14 }); tone({ freq: 780, dur: 0.1, type: "triangle", gain: 0.14, delay: 0.09 }); tone({ freq: 1040, dur: 0.22, type: "triangle", gain: 0.14, delay: 0.18 }); },
  plot() { tone({ freq: 1500, dur: 0.04, type: "square", gain: 0.05 }); },
  handoff() { tone({ freq: 300, end: 900, dur: 0.3, type: "sine", gain: 0.12 }); },
  fail() { tone({ freq: 220, end: 90, dur: 0.6, type: "sawtooth", gain: 0.1 }); }
};
function startWhirr() {
  const c = actx();
  if (!c || whirr) return;
  const len = c.sampleRate * 2;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 180;
  bp.Q.value = 1.2;
  const g = c.createGain();
  g.gain.value = 0.0;
  const lfo = c.createOscillator();
  lfo.frequency.value = 23;
  const lfoGain = c.createGain();
  lfoGain.gain.value = 0.012;
  lfo.connect(lfoGain).connect(g.gain);
  src.connect(bp).connect(g).connect(c.destination);
  src.start();
  lfo.start();
  whirr = { g };
}
function updateWhirr() {
  if (!whirr || !sfxCtx) return;
  const muted = audio.isMuted && audio.isMuted();
  const flying = state.mission && state.mission.status === "running" && !state.paused ? state.mission.drones.filter((d) => d.alive).length : 0;
  const target = muted ? 0 : Math.min(0.05, flying * 0.011);
  whirr.g.gain.setTargetAtTime(target, sfxCtx.currentTime, 0.2);
}

// ------------------------------------------------------------------ mission setup
function canyonForMode() {
  if (state.mode === "daily") return getDailyCanyon(state.date);
  if (state.mode === "endless") return getEndlessCanyon(state.round, state.seed);
  return getCampaignCanyon(state.canyonId);
}

function loadCanyon() {
  state.canyon = canyonForMode();
  state.mission = createMission(state.canyon);
  state.commands = [];
  state.selected = "D1";
  state.committed = false;
  state.handoffArm = false;
  state.paused = false;
  state.hintPlan = null;
  state.pulses = [];
  $("btn-pause").textContent = "PAUSE";
  $("btn-handoff").classList.remove("armed");
  $("banner").hidden = true;
  $("coach").classList.toggle("hidden", state.interacted);
  renderSide();
  updateHud();
  setStatus("MESH STANDBY · SELECT A DRONE, PLOT RELAY WAYPOINTS");
}

function starsFor(levelId) {
  const l = state.progress.levels.find((x) => x.levelId === levelId);
  return l ? l.stars || 0 : 0;
}
function unlockedCanyon(id) {
  if (id <= 1) return true;
  return starsFor("campaign:" + (id - 1)) >= 1 || starsFor("campaign:" + id) >= 1;
}

function renderSide() {
  const list = $("canyon-list");
  list.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const st = starsFor("campaign:" + c.id);
    const unlocked = unlockedCanyon(c.id);
    b.className = (state.canyonId === c.id && state.mode === "campaign" ? "active " : "") + (unlocked ? "" : "locked");
    b.innerHTML = "<span>" + String(c.id).padStart(2, "0") + " " + c.name.toUpperCase() + "</span><span class=\"stars\">" + "★".repeat(st) + "☆".repeat(3 - st) + "</span>";
    b.addEventListener("click", () => {
      if (!unlocked) { setStatus("LOCKED · CLEAR CANYON " + String(c.id - 1).padStart(2, "0") + " FIRST"); return; }
      state.canyonId = c.id;
      loadCanyon();
    });
    li.appendChild(b);
    list.appendChild(li);
  }
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("daily-date").textContent = state.date + " UTC";
  $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  const cur = CAMPAIGN.find((c) => c.id === state.canyonId) || CAMPAIGN[0];
  $("stepper-name").textContent = String(cur.id).padStart(2, "0") + " " + cur.name.toUpperCase() + "  " + "★".repeat(starsFor("campaign:" + cur.id)) + "☆".repeat(3 - starsFor("campaign:" + cur.id));
  $("stepper-brief").textContent = cur.brief;
  $("endless-round").textContent = "WAVE " + state.round;
  const best = state.progress.leaderboard.filter((e) => e.mode === "endless").reduce((m, e) => Math.max(m, e.score || 0), 0);
  $("endless-best").textContent = "BEST " + best;
  const c = state.canyon;
  $("canyon-kicker").textContent = state.mode === "campaign" ? "CANYON " + String(c.id).padStart(2, "0") + " · " + c.teaches.toUpperCase() : c.name.toUpperCase();
  $("canyon-name").textContent = state.mode === "campaign" ? c.name : state.mode === "daily" ? "Daily Distress" : "Wave " + state.round;
  $("canyon-brief").textContent = c.brief;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
}

function setStatus(text) { $("status-line").textContent = text; }

function recordCommand(cmd) {
  state.commands.push({ tick: state.mission.tick, ...cmd });
}

function selectedDrone() {
  return state.mission.drones.find((d) => d.id === state.selected);
}

// ------------------------------------------------------------------ input
const view = { scale: 1, ox: 0, oy: 0, w: WORLD.w, h: WORLD.h };

function fitCanvas() {
  const wrap = canvas.parentElement;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.floor(wrap.clientWidth));
  const h = Math.max(1, Math.floor(wrap.clientHeight));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  view.dpr = dpr;
  view.w = w;
  view.h = h;
  view.scale = Math.min(w / WORLD.w, h / WORLD.h);
  view.ox = (w - WORLD.w * view.scale) / 2;
  view.oy = (h - WORLD.h * view.scale) / 2;
}

function canvasPoint(ev) {
  const r = canvas.getBoundingClientRect();
  fitCanvas();
  const cx = (ev.clientX - r.left) * (view.w / r.width);
  const cy = (ev.clientY - r.top) * (view.h / r.height);
  return { x: (cx - view.ox) / view.scale, y: (cy - view.oy) / view.scale };
}

canvas.addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  audio.unlock();
  startWhirr();
  if (!state.mission || state.mission.status !== "running") return;
  const p = canvasPoint(ev);
  state.interacted = true;
  $("coach").classList.add("hidden");
  const hit = state.mission.drones.find((d) => d.alive && Math.hypot(d.x - p.x, d.y - p.y) < 30);
  if (hit) {
    if (state.handoffArm && hit.id !== state.selected) {
      const cmd = { type: "handoff", drone: state.selected, to: hit.id };
      const ok = applyCommand(state.canyon, state.mission, cmd);
      if (ok) { recordCommand(cmd); sfx.handoff(); setStatus("BATTERY HANDOFF COMPLETE · " + state.selected + " ⇄ " + hit.id); }
      else setStatus("HANDOFF FAILED · DRONES MUST RENDEZVOUS WITHIN " + state.canyon.handoffRadius + "m");
      state.handoffArm = false;
      $("btn-handoff").classList.remove("armed");
      return;
    }
    state.selected = hit.id;
    sfx.plot();
    setStatus(hit.id + " SELECTED · TAP CANYON TO PLOT WAYPOINTS");
    updateHud();
    return;
  }
  const d = selectedDrone();
  if (!d || !d.alive) { setStatus("SELECT A LIVE DRONE FIRST"); return; }
  const pts = d.route.slice(d.ri);
  if (pts.length >= 24) pts.shift();
  pts.push({ x: Math.round(Math.max(10, Math.min(WORLD.w - 10, p.x))), y: Math.round(Math.max(10, Math.min(WORLD.h - 10, p.y))) });
  const cmd = { type: "route", drone: d.id, points: pts };
  applyCommand(state.canyon, state.mission, cmd);
  recordCommand(cmd);
  sfx.plot();
  setStatus(d.id + " ROUTE · " + pts.length + " WAYPOINT" + (pts.length === 1 ? "" : "S"));
});

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  loadCanyon();
}));

$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
  updateWhirr();
});
$("btn-pause").addEventListener("click", () => {
  state.paused = !state.paused;
  $("btn-pause").textContent = state.paused ? "RESUME" : "PAUSE";
  setStatus(state.paused ? "PAUSED · PLOT WHILE HOLDING" : "RESUMED");
});
$("btn-speed").addEventListener("click", () => {
  state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 4 : 1;
  $("btn-speed").textContent = state.speed + "×";
});
$("btn-clear").addEventListener("click", () => {
  const d = selectedDrone();
  if (!d) return;
  const cmd = { type: "route", drone: d.id, points: [] };
  applyCommand(state.canyon, state.mission, cmd);
  recordCommand(cmd);
  setStatus(d.id + " HOLDING POSITION");
});
$("btn-recall").addEventListener("click", () => {
  const d = selectedDrone();
  if (!d) return;
  const cmd = { type: "recall", drone: d.id };
  applyCommand(state.canyon, state.mission, cmd);
  recordCommand(cmd);
  setStatus(d.id + " RECALLING TO NEAREST RECHARGE PAD");
});
$("btn-handoff").addEventListener("click", () => {
  state.handoffArm = !state.handoffArm;
  $("btn-handoff").classList.toggle("armed", state.handoffArm);
  setStatus(state.handoffArm ? "HANDOFF ARMED · TAP THE RENDEZVOUS DRONE" : "HANDOFF CANCELLED");
});
$("btn-hint").addEventListener("click", () => {
  state.hintPlan = planSolution(state.canyon);
  state.paused = true;
  $("btn-pause").textContent = "RESUME";
  setStatus("RELAY PLAN OVERLAY · PAUSED · TAP RESUME, OR COPY WAYPOINTS MANUALLY");
});
$("btn-restart").addEventListener("click", () => loadCanyon());
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setStatus("RESCUE CARD COPIED"); } catch { setStatus("COPY UNAVAILABLE · SELECT THE CARD TEXT"); }
});

function stepCanyon(dir) {
  const next = state.canyonId + dir;
  if (next < 1 || next > CAMPAIGN.length) return;
  if (!unlockedCanyon(next)) { setStatus("LOCKED · CLEAR CANYON " + String(next - 1).padStart(2, "0") + " FIRST"); return; }
  state.canyonId = next;
  loadCanyon();
}
$("btn-prev-canyon").addEventListener("click", () => stepCanyon(-1));
$("btn-next-canyon").addEventListener("click", () => stepCanyon(1));

window.addEventListener("keydown", (ev) => {
  const n = Number(ev.key);
  if (n >= 1 && n <= state.mission.drones.length) { state.selected = "D" + n; updateHud(); }
  if (ev.key === " ") { ev.preventDefault(); $("btn-pause").click(); }
});

// ------------------------------------------------------------------ HUD
function updateHud() {
  const m = state.mission;
  const c = state.canyon;
  if (!m) return;
  const mesh = computeMesh(c, m);
  const fleet = $("fleet");
  fleet.innerHTML = "";
  for (const d of m.drones) {
    const b = document.createElement("button");
    b.type = "button";
    const pct = Math.round(d.battery);
    const linked = mesh.linked.has(d.id);
    b.className = "drone-row" + (d.id === state.selected ? " active" : "") + (d.alive ? "" : " dead");
    const cls = pct <= 20 ? " low" : pct <= 45 ? " mid" : "";
    const role = !d.alive ? "LOST · BATTERY" : d.charging ? "CHARGING" : !linked ? "NO MESH LINK" : d.route[d.ri] ? "EN ROUTE" : "HOLDING · RELAY";
    b.innerHTML = "<span class=\"id\">" + d.id + "</span><span class=\"batt" + cls + "\"><i style=\"width:calc(" + pct + "% - 2px)\"></i></span><span class=\"pct\">" + pct + "%</span><span class=\"role\">" + role + (d.kit ? " · KIT" : " · KIT USED") + "</span>";
    b.addEventListener("click", () => { state.selected = d.id; updateHud(); });
    fleet.appendChild(b);
  }
  const beacons = $("beacons");
  beacons.innerHTML = "";
  for (const h of m.hikers) {
    const row = document.createElement("div");
    row.className = "beacon-row" + (h.rescued ? " saved" : "");
    row.innerHTML = "<span>" + h.id + " ELT</span><span>" + (h.rescued ? "RESCUED" : Math.ceil(h.remaining) + "s") + "</span>";
    beacons.appendChild(row);
  }
  const sc = scoreMission(c, m);
  $("stat-rescued").textContent = m.rescued + "/" + m.hikers.length;
  const live = m.drones.filter((d) => d.alive).length;
  $("stat-mesh").textContent = m.drones.filter((d) => d.alive && mesh.linked.has(d.id)).length + "/" + live;
  $("stat-score").textContent = String(sc.score);
  $("stat-stars").textContent = "★".repeat(sc.stars) + "☆".repeat(3 - sc.stars);
  $("stat-handoffs").textContent = String(m.handoffs);
  const w = c.wind;
  $("stat-wind").textContent = Math.round(Math.hypot(w.x, w.y)) + " m/s";
  $("clock-pill").textContent = "T+" + String(Math.floor(m.time)).padStart(3, "0") + "s";
  $("storm-line").textContent = "STORM " + Math.round(c.storm * 100) + "% · RANGE " + Math.round(mesh.range) + "m";
}

// ------------------------------------------------------------------ render
function drawTerrain(c) {
  ctx.fillStyle = "#131713";
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);
  // canyon walls: darker massifs along top and bottom edges
  ctx.fillStyle = "#0f120f";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let x = 0; x <= WORLD.w; x += 50) ctx.lineTo(x, 30 + Math.sin(x * 0.011 + c.id.length) * 16);
  ctx.lineTo(WORLD.w, 0);
  ctx.fill();
  // elevation ridges
  c.ridges.forEach((ridge, i) => {
    ctx.strokeStyle = i % 3 === 0 ? "#31402f" : "#263026";
    ctx.lineWidth = i % 3 === 0 ? 2 : 1.3;
    ctx.beginPath();
    ridge.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    // hachures
    ctx.strokeStyle = "#1f281f";
    ctx.lineWidth = 1;
    ridge.forEach((p, j) => {
      if (j % 2) return;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + 3, p.y + 9);
      ctx.stroke();
    });
  });
  // MGRS-style grid
  ctx.strokeStyle = "rgba(185, 173, 134, 0.10)";
  ctx.lineWidth = 1;
  ctx.fillStyle = "rgba(185, 173, 134, 0.45)";
  ctx.font = "11px Consolas, monospace";
  for (let x = 0; x <= WORLD.w; x += 100) {
    ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, WORLD.h); ctx.stroke();
    if (x < WORLD.w) ctx.fillText(String(x / 100).padStart(2, "0"), x + 4, 14);
  }
  for (let y = 0; y <= WORLD.h; y += 100) {
    ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(WORLD.w, y + 0.5); ctx.stroke();
    if (y > 0) ctx.fillText(String.fromCharCode(65 + y / 100 - 1), 4, y - 4);
  }
}

function drawRangeRing(c) {
  ctx.save();
  ctx.strokeStyle = "rgba(78, 242, 200, 0.18)";
  ctx.setLineDash([3, 7]);
  ctx.beginPath();
  ctx.arc(c.base.x, c.base.y, c.radioRange, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawBase(c) {
  const b = c.base;
  ctx.fillStyle = "#b9ad86";
  ctx.beginPath();
  ctx.moveTo(b.x, b.y - 16);
  ctx.lineTo(b.x + 16, b.y + 12);
  ctx.lineTo(b.x - 16, b.y + 12);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#131713";
  ctx.fillRect(b.x - 4, b.y + 2, 8, 10);
  ctx.strokeStyle = "#b9ad86";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(b.x + 10, b.y - 8);
  ctx.lineTo(b.x + 10, b.y - 30);
  ctx.stroke();
  ctx.fillStyle = "#ff6a00";
  ctx.fillRect(b.x + 10, b.y - 30, 12, 7);
  ctx.fillStyle = "#b9ad86";
  ctx.font = "bold 12px Consolas, monospace";
  ctx.fillText("BASE CAMP", b.x - 30, b.y + 30);
}

function drawPads(c, m) {
  for (const p of c.pads) {
    ctx.strokeStyle = "#4ef2c8";
    ctx.lineWidth = 2;
    ctx.strokeRect(p.x - 18, p.y - 18, 36, 36);
    ctx.beginPath();
    ctx.moveTo(p.x - 18, p.y); ctx.lineTo(p.x + 18, p.y);
    ctx.moveTo(p.x, p.y - 18); ctx.lineTo(p.x, p.y + 18);
    ctx.stroke();
    ctx.fillStyle = "#4ef2c8";
    ctx.font = "bold 13px Consolas, monospace";
    ctx.fillText("R", p.x - 4, p.y + 5);
    ctx.font = "10px Consolas, monospace";
    ctx.fillText("PAD " + p.id, p.x - 16, p.y + 32);
  }
}

function drawBeacons(m, now) {
  for (const h of m.hikers) {
    const pulse = (now / 700) % 1;
    if (!h.rescued) {
      ctx.strokeStyle = "rgba(255, 106, 0, " + (0.7 * (1 - pulse)).toFixed(3) + ")";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(h.x, h.y, 12 + pulse * 30, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = h.rescued ? "#4ef2c8" : "#ff6a00";
    ctx.beginPath();
    ctx.moveTo(h.x, h.y - 13);
    ctx.lineTo(h.x + 13, h.y);
    ctx.lineTo(h.x, h.y + 13);
    ctx.lineTo(h.x - 13, h.y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#131713";
    ctx.font = "bold 12px Consolas, monospace";
    ctx.fillText(h.rescued ? "✓" : "!", h.x - 3, h.y + 4);
    ctx.fillStyle = h.rescued ? "#4ef2c8" : "#ffb27a";
    ctx.font = "12px Consolas, monospace";
    const label = h.rescued ? h.id + " SAFE" : h.id + " " + Math.ceil(h.remaining) + "s";
    ctx.fillText(label, h.x + 18, h.y + 4);
    if (!h.rescued) {
      const frac = Math.max(0, h.remaining / h.timer);
      ctx.fillStyle = "#2a1a0c";
      ctx.fillRect(h.x + 18, h.y + 9, 44, 4);
      ctx.fillStyle = frac < 0.25 ? "#ff4d3d" : "#ff6a00";
      ctx.fillRect(h.x + 18, h.y + 9, 44 * frac, 4);
    }
  }
}

function drawMesh(c, m) {
  const mesh = computeMesh(c, m);
  const nodes = { BASE: c.base };
  for (const d of m.drones) nodes[d.id] = d;
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#4ef2c8";
  ctx.shadowColor = "#4ef2c8";
  ctx.shadowBlur = 6;
  for (const [a, b] of mesh.edges) {
    const na = nodes[a], nb = nodes[b];
    if (!na || !nb) continue;
    ctx.beginPath();
    ctx.moveTo(na.x, na.y);
    ctx.lineTo(nb.x, nb.y);
    ctx.stroke();
  }
  ctx.restore();
  for (const d of m.drones) {
    if (d.alive && !mesh.linked.has(d.id)) {
      ctx.strokeStyle = "rgba(255, 77, 61, 0.8)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(d.x, d.y, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  return mesh;
}

function drawRoutes(m) {
  for (const d of m.drones) {
    if (!d.alive) continue;
    const pts = d.route.slice(d.ri);
    if (!pts.length) continue;
    const sel = d.id === state.selected;
    ctx.strokeStyle = sel ? "rgba(255, 176, 32, 0.9)" : "rgba(185, 173, 134, 0.45)";
    ctx.lineWidth = sel ? 2 : 1.2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(d.x, d.y);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);
    pts.forEach((p, i) => {
      ctx.strokeStyle = sel ? "#ffb020" : "#b9ad86";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = sel ? "#ffb020" : "#b9ad86";
      ctx.font = "10px Consolas, monospace";
      ctx.fillText(String(i + 1), p.x + 8, p.y - 6);
    });
  }
}

function drawHint(c) {
  if (!state.hintPlan) return;
  ctx.save();
  ctx.strokeStyle = "rgba(78, 242, 200, 0.55)";
  ctx.setLineDash([2, 6]);
  for (const cmd of state.hintPlan) {
    if (cmd.type !== "route") continue;
    for (const p of cmd.points) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawDrone(d, now, linked) {
  ctx.save();
  ctx.translate(d.x, d.y);
  if (!d.alive) {
    ctx.strokeStyle = "#ff4d3d";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-8, -8); ctx.lineTo(8, 8);
    ctx.moveTo(8, -8); ctx.lineTo(-8, 8);
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (d.id === state.selected) {
    ctx.strokeStyle = "#ffb020";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-20, -20, 40, 40);
    ctx.strokeStyle = "#ffb020";
    ctx.beginPath();
    ctx.moveTo(-24, 0); ctx.lineTo(-18, 0);
    ctx.moveTo(24, 0); ctx.lineTo(18, 0);
    ctx.moveTo(0, -24); ctx.lineTo(0, -18);
    ctx.moveTo(0, 24); ctx.lineTo(0, 18);
    ctx.stroke();
  }
  const spin = state.rotor;
  ctx.strokeStyle = "#8f977f";
  ctx.lineWidth = 2;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(sx * 13, sy * 13);
    ctx.stroke();
    ctx.save();
    ctx.translate(sx * 13, sy * 13);
    ctx.rotate(spin * sx);
    ctx.strokeStyle = "rgba(200, 210, 190, 0.7)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-9, 0); ctx.lineTo(9, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = linked ? "#dfe6d2" : "#ff8a7a";
  ctx.fillRect(-6, -6, 12, 12);
  if (d.kit) {
    ctx.fillStyle = "#ff6a00";
    ctx.fillRect(-2, -2, 4, 4);
  }
  // battery bar under drone
  const pct = d.battery / 100;
  ctx.fillStyle = "#0b0e0b";
  ctx.fillRect(-16, 20, 32, 6);
  ctx.fillStyle = pct <= 0.2 ? "#ff4d3d" : pct <= 0.45 ? "#ffb020" : "#4ef2c8";
  ctx.fillRect(-15, 21, 30 * pct, 4);
  ctx.fillStyle = "#b9ad86";
  ctx.font = "bold 11px Consolas, monospace";
  ctx.fillText(d.id, 18, -16);
  if (d.battery <= 20 && !d.charging) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 140);
    ctx.strokeStyle = "rgba(255, 77, 61, " + (0.45 + 0.5 * pulse).toFixed(3) + ")";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 24 + pulse * 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (d.charging) {
    ctx.fillStyle = "#4ef2c8";
    ctx.fillText("⚡", -20, -12);
  }
  ctx.restore();
}

function drawFog(c, now) {
  const f = 0.12 + c.storm * 0.22;
  for (let i = 0; i < 4; i++) {
    const x = ((now / (60 + i * 20)) + i * 280) % (WORLD.w + 400) - 200;
    const y = 120 + i * 140;
    const g = ctx.createRadialGradient(x, y, 20, x, y, 260);
    g.addColorStop(0, "rgba(190, 200, 185, " + f.toFixed(3) + ")");
    g.addColorStop(1, "rgba(190, 200, 185, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(-view.ox / view.scale, -view.oy / view.scale, view.w / view.scale, view.h / view.scale);
  }
}

function drawCompass(c) {
  const x = WORLD.w - 46, y = 46;
  ctx.strokeStyle = "#b9ad86";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#ff6a00";
  ctx.beginPath();
  ctx.moveTo(x, y - 20); ctx.lineTo(x + 5, y); ctx.lineTo(x - 5, y);
  ctx.fill();
  ctx.fillStyle = "#b9ad86";
  ctx.beginPath();
  ctx.moveTo(x, y + 20); ctx.lineTo(x + 5, y); ctx.lineTo(x - 5, y);
  ctx.fill();
  ctx.font = "bold 10px Consolas, monospace";
  ctx.fillText("N", x - 3, y - 27);
  const w = c.wind;
  if (w.x || w.y) {
    const a = Math.atan2(w.y, w.x);
    ctx.strokeStyle = "#4ef2c8";
    ctx.beginPath();
    ctx.moveTo(x, y + 60);
    ctx.lineTo(x + Math.cos(a) * 26, y + 60 + Math.sin(a) * 26);
    ctx.stroke();
    ctx.fillStyle = "#4ef2c8";
    ctx.fillText("WIND", x - 14, y + 100);
  }
}

function render(now) {
  const c = state.canyon;
  const m = state.mission;
  if (!c || !m) return;
  fitCanvas();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.fillStyle = "#131713";
  ctx.fillRect(0, 0, view.w, view.h);
  ctx.save();
  ctx.translate(view.ox, view.oy);
  ctx.scale(view.scale, view.scale);
  // extend terrain into letterbox margins (in world units)
  const mx0 = -view.ox / view.scale;
  const my0 = -view.oy / view.scale;
  const mw = view.w / view.scale;
  const mh = view.h / view.scale;
  drawMargins(c, mx0, my0, mw, mh);
  drawTerrain(c);
  drawRangeRing(c);
  drawPads(c, m);
  drawBase(c);
  drawRoutes(m);
  drawHint(c);
  const mesh = drawMesh(c, m);
  drawBeacons(m, now);
  for (const d of m.drones) drawDrone(d, now, mesh.linked.has(d.id));
  ctx.restore();
  ctx.save();
  ctx.translate(view.ox, view.oy);
  ctx.scale(view.scale, view.scale);
  drawFog(c, now);
  ctx.restore();
  ctx.save();
  ctx.translate(view.ox, view.oy);
  ctx.scale(view.scale, view.scale);
  drawCompass(c);
  ctx.restore();
}

function drawMargins(c, x0, y0, w, h) {
  if (x0 > -1 && y0 > -1) return;
  // Continue the topographic map into the letterbox margins so portrait screens
  // read as one continuous canyon sheet rather than a strip with dead bands.
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.rect(0, 0, WORLD.w, WORLD.h);
  ctx.clip("evenodd");
  ctx.fillStyle = "#131713";
  ctx.fillRect(x0, y0, w, h);
  const ext = Math.max(0, -y0, y0 + h - WORLD.h, -x0, x0 + w - WORLD.w) + 40;
  c.ridges.forEach((ridge, i) => {
    for (const dir of [-1, 1]) {
      for (let k = 1; k <= 4; k++) {
        const off = dir * k * 46;
        if (Math.abs(off) > ext + 60) continue;
        ctx.strokeStyle = (i + k) % 3 === 0 ? "#31402f" : "#263026";
        ctx.lineWidth = (i + k) % 3 === 0 ? 2 : 1.3;
        ctx.beginPath();
        ridge.forEach((p, j) => {
          const yy = p.y + off + Math.sin(p.x * 0.01 + k) * 8;
          if (j) ctx.lineTo(p.x, yy); else ctx.moveTo(p.x, yy);
        });
        ctx.stroke();
        ctx.strokeStyle = "#1f281f";
        ctx.lineWidth = 1;
        ridge.forEach((p, j) => {
          if (j % 2) return;
          const yy = p.y + off + Math.sin(p.x * 0.01 + k) * 8;
          ctx.beginPath();
          ctx.moveTo(p.x, yy);
          ctx.lineTo(p.x + 3, yy + 9);
          ctx.stroke();
        });
      }
    }
  });
  ctx.strokeStyle = "rgba(185, 173, 134, 0.10)";
  ctx.lineWidth = 1;
  for (let x = Math.floor(x0 / 100) * 100; x <= x0 + w; x += 100) { ctx.beginPath(); ctx.moveTo(x + 0.5, y0); ctx.lineTo(x + 0.5, y0 + h); ctx.stroke(); }
  for (let y = Math.floor(y0 / 100) * 100; y <= y0 + h; y += 100) { ctx.beginPath(); ctx.moveTo(x0, y + 0.5); ctx.lineTo(x0 + w, y + 0.5); ctx.stroke(); }
  ctx.restore();
}

// ------------------------------------------------------------------ loop
let prevLinked = new Set();
let pingTimer = 0;
let lowTimer = 0;

function handleEvents(before) {
  const m = state.mission;
  for (const e of m.events) {
    if (e.tick < before) continue;
    if (e.type === "rescue") { sfx.drop(); setStatus("MED-KIT DROPPED · " + e.hiker + " REACHED BY " + e.drone); }
    if (e.type === "lost") { sfx.fail(); setStatus(e.drone + " LOST · BATTERY DEPLETED"); }
    if (e.type === "handoff") sfx.handoff();
  }
}

function checkEnd() {
  const m = state.mission;
  if (m.status === "running" || state.committed) return;
  state.committed = true;
  commitMission();
}

async function commitMission() {
  const m = state.mission;
  const c = state.canyon;
  const local = scoreMission(c, m);
  let scoring = local;
  let share = state.mode === "daily" ? buildDailyShareCard(state.date, local, m) : null;
  try {
    const { res, data } = await api("/api/mission/commit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expectedRevision: state.revision,
        mode: state.mode,
        canyonId: state.canyonId,
        date: state.date,
        round: state.round,
        seed: state.seed,
        commands: state.commands
      })
    });
    if (res.status === 409 && typeof data.currentRevision === "number") {
      state.revision = data.currentRevision;
    } else if (data && data.authoritative) {
      state.revision = data.revision;
      if (data.scoring) scoring = data.scoring;
      if (data.shareCard) share = data.shareCard;
      if (data.state) {
        state.progress.levels = data.state.levels || state.progress.levels;
        state.progress.dailyRuns = data.state.dailyRuns || state.progress.dailyRuns;
        state.progress.streak = data.state.streak || 0;
        state.progress.leaderboard = data.state.leaderboard || state.progress.leaderboard;
      }
    } else if (typeof data.revision === "number") {
      state.revision = data.revision;
    }
  } catch {
    // local simulation remains authoritative for static play
  }
  if (state.mode === "daily" && share) {
    state.shareText = share;
    $("share-card").textContent = share;
  }
  $("revision-pill").textContent = "REV " + state.revision;
  const won = m.status === "won";
  if (won) sfx.drop(); else sfx.fail();
  const banner = $("banner");
  banner.hidden = false;
  banner.className = "banner " + (won ? "won" : "lost");
  const nextLabel = state.mode === "campaign" && won && state.canyonId < 6 ? "NEXT CANYON" : state.mode === "endless" && won ? "NEXT WAVE" : "RETRY";
  banner.innerHTML = "<strong>" + (won ? "ALL HIKERS SAFE" : "SEARCH FAILED") + "</strong><span>" + (m.reason || "").toUpperCase() + " · " + scoring.rescued + "/" + scoring.total + " RESCUED · SCORE " + scoring.score + " · " + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) + "</span><button type=\"button\" class=\"tool accent\" id=\"btn-next\">" + nextLabel + "</button>";
  $("btn-next").addEventListener("click", () => {
    if (state.mode === "campaign" && won && state.canyonId < 6) state.canyonId += 1;
    else if (state.mode === "endless" && won) state.round += 1;
    loadCanyon();
    renderSide();
  });
  renderSide();
  updateHud();
}

function frame(now) {
  const dt = Math.min(0.1, (now - state.lastFrame) / 1000);
  state.lastFrame = now;
  state.rotor += dt * 30;
  const m = state.mission;
  if (m && m.status === "running" && !state.paused) {
    state.acc += dt * state.speed;
    let guard = 0;
    while (state.acc >= DT && m.status === "running" && guard++ < 20) {
      const before = m.tick;
      state.acc -= DT;
      stepMission(state.canyon, m, []);
      handleEvents(before + 1);
    }
    const mesh = computeMesh(state.canyon, m);
    for (const id of mesh.linked) if (!prevLinked.has(id) && id !== "BASE") sfx.link();
    prevLinked = new Set(mesh.linked);
    pingTimer += dt;
    if (pingTimer > 2.4) { pingTimer = 0; if (m.hikers.some((h) => !h.rescued)) sfx.ping(); }
    lowTimer += dt;
    if (lowTimer > 1.2) {
      lowTimer = 0;
      if (m.drones.some((d) => d.alive && d.battery <= 20 && !d.charging)) sfx.low();
    }
    updateHud();
    checkEnd();
  }
  updateWhirr();
  render(now);
  requestAnimationFrame(frame);
}

async function boot() {
  await loadProgress();
  $("btn-mute").textContent = audio.isMuted && audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  loadCanyon();
  requestAnimationFrame(frame);
}

window.__DRONESWARM__ = {
  state,
  loadCanyon,
  planSolution,
  applyPlan() {
    const plan = planSolution(state.canyon);
    for (const cmd of plan) {
      applyCommand(state.canyon, state.mission, cmd);
      state.commands.push({ ...cmd, tick: state.mission.tick });
    }
    state.speed = 4;
    state.interacted = true;
    $("coach").classList.add("hidden");
    updateHud();
  },
  plot(droneId, x, y) {
    const d = state.mission.drones.find((q) => q.id === droneId);
    const pts = d.route.slice(d.ri);
    pts.push({ x, y });
    const cmd = { type: "route", drone: droneId, points: pts };
    applyCommand(state.canyon, state.mission, cmd);
    recordCommand(cmd);
  }
};

boot().catch((err) => { window.__err = String(err && err.stack || err); console.error(err); });

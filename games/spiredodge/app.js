// SpireDodge client — canvas micro-arena, graze multiplier, EMP, SpireLocker cosmetics.
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  ARENA_R,
  CORE_STATS,
  COSMETICS,
  COSMETIC_PACKS,
  DT,
  PACKS,
  TICK_HZ,
  autopilotInput,
  buildShareCard,
  createRun,
  equipCosmetic,
  getCampaignStorm,
  getDailyStorm,
  getEndlessStorm,
  isOwned,
  readLocker,
  scoreRun,
  stepRun,
  utcDateKey,
  writeLocker
} from "./shared/engine.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "spiredodge_muted" });
const canvas = $("arena");
const ctx = canvas.getContext("2d");

const storage = (() => {
  try { const s = window.localStorage; s.getItem("x"); return s; } catch {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
  }
})();

const state = {
  mode: "campaign",
  storm: null,
  run: null,
  phase: "ready",
  revision: 0,
  inputs: [],
  lastInput: null,
  keys: new Set(),
  pointer: null,
  empQueued: false,
  locker: readLocker(storage),
  particles: [],
  floats: [],
  shake: 0,
  best: {},
  submitted: false,
  demo: false,
  streak: 0,
  shareCard: "",
  lastGrazePop: -99,
  today: utcDateKey()
};

function stormFor(mode) {
  if (mode === "daily") return getDailyStorm(state.today);
  if (mode === "endless") return getEndlessStorm("graze");
  return getCampaignStorm();
}

function loadStorm() {
  state.storm = stormFor(state.mode);
  resetRun();
  renderPatternList();
  updateModePanels();
}

function resetRun() {
  state.run = createRun(state.storm);
  state.inputs = [];
  state.lastInput = null;
  state.phase = "ready";
  state.submitted = false;
  state.particles = [];
  state.floats = [];
  state.demo = false;
  showBanner("ready");
  syncHud();
}

function recordInput(inp) {
  const last = state.lastInput;
  if (!last || last.ax !== inp.ax || last.ay !== inp.ay || inp.emp || last.focus !== inp.focus) {
    state.inputs.push({ t: state.run.tick, ax: inp.ax, ay: inp.ay, emp: Boolean(inp.emp), focus: Boolean(inp.focus) });
    state.lastInput = { ...inp, emp: false };
  }
}

function playerInput() {
  let ax = 0, ay = 0;
  const k = state.keys;
  if (k.has("ArrowLeft") || k.has("a")) ax -= 1;
  if (k.has("ArrowRight") || k.has("d")) ax += 1;
  if (k.has("ArrowUp") || k.has("w")) ay -= 1;
  if (k.has("ArrowDown") || k.has("s")) ay += 1;
  if (state.pointer) {
    const dx = state.pointer.x - state.run.x;
    const dy = state.pointer.y - state.run.y;
    const d = Math.hypot(dx, dy);
    if (d > 4) { ax = dx / Math.max(d, 18); ay = dy / Math.max(d, 18); }
    else { ax = 0; ay = 0; }
  }
  const focus = k.has("Shift");
  const emp = state.empQueued;
  state.empQueued = false;
  return { ax: Math.round(ax * 1000) / 1000, ay: Math.round(ay * 1000) / 1000, focus, emp };
}

function launch() {
  audio.unlock();
  if (state.phase === "over") resetRun();
  state.phase = "running";
  $("banner").hidden = true;
}

// ------------------------------------------------------------------ visuals
const sparks = [];
function burst(x, y, color, n = 6, spd = 90) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = spd * (0.4 + Math.random() * 0.8);
    state.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35 + Math.random() * 0.25, max: 0.6, color });
  }
}

function handleEvents(run) {
  const cos = currentCosmetic();
  for (const e of run.events) {
    if (e.type === "graze") {
      burst(e.x, e.y, cos.aura, 4, 70);
      if (run.grazes % 3 === 0) audio.playTone ? audio.playTone(880 + Math.min(run.multiplier, 8) * 60, 0.04) : blip(980, 0.035, "triangle", 0.05);
      if (run.tick - state.lastGrazePop >= 14) {
        state.lastGrazePop = run.tick;
        state.floats = [{ x: run.x + 30, y: run.y - 40, text: "+" + Math.round(20 * run.multiplier), life: 0.55, color: cos.aura }];
      }
    } else if (e.type === "hit") {
      state.shake = 0.35;
      burst(run.x, run.y, "#ff4f6d", 22, 180);
      blip(120, 0.25, "sawtooth", 0.18);
    } else if (e.type === "emp") {
      state.shake = 0.25;
      blip(220, 0.4, "sine", 0.2);
      burst(run.x, run.y, "#ffd23f", 30, 260);
    } else if (e.type === "wave") {
      blip(660, 0.18, "square", 0.08);
    } else if (e.type === "clear" || e.type === "dead") {
      finishRun();
    }
  }
}

let actx = null;
function blip(freq, dur, type = "sine", gain = 0.08) {
  try {
    if (audio.isMuted && audio.isMuted()) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    actx = actx || new AC();
    if (storage.getItem("spiredodge_muted") === "1") return;
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.value = gain;
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    o.connect(g).connect(actx.destination);
    o.start();
    o.stop(actx.currentTime + dur);
  } catch {}
}

function currentCosmetic() {
  const theme = state.locker.equipped.theme;
  return COSMETICS[theme] || COSMETICS["standard-steel"];
}
function trailCosmetic() {
  return COSMETICS[state.locker.equipped.trail] || COSMETICS["standard-steel"];
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = Math.max(200, Math.round(Math.min(rect.width, rect.height) * dpr));
  if (canvas.width !== size) { canvas.width = size; canvas.height = size; }
}

function drawArena(run) {
  resizeCanvas();
  const W = canvas.width;
  const cx = W / 2, cy = W / 2;
  const scale = (W * 0.46) / ARENA_R;
  const cos = currentCosmetic();
  const trail = trailCosmetic();
  ctx.save();
  if (state.shake > 0) {
    ctx.translate((Math.random() - 0.5) * 10 * state.shake, (Math.random() - 0.5) * 10 * state.shake);
  }
  // backdrop
  ctx.fillStyle = "#03050a";
  ctx.fillRect(-20, -20, W + 40, W + 40);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, ARENA_R * scale, 0, Math.PI * 2);
  ctx.clip();
  const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, ARENA_R * scale);
  bg.addColorStop(0, "#0b1622");
  bg.addColorStop(1, "#04070d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, W);
  // substation grid
  ctx.strokeStyle = "rgba(120, 170, 200, 0.07)";
  ctx.lineWidth = 1;
  const step = 24 * scale * 1.0;
  for (let g = -ARENA_R; g <= ARENA_R; g += 24) {
    ctx.beginPath(); ctx.moveTo(cx + g * scale, cy - ARENA_R * scale); ctx.lineTo(cx + g * scale, cy + ARENA_R * scale); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - ARENA_R * scale, cy + g * scale); ctx.lineTo(cx + ARENA_R * scale, cy + g * scale); ctx.stroke();
  }
  // range rings
  ctx.strokeStyle = "rgba(38, 240, 255, 0.10)";
  for (const r of [60, 120, 180]) { ctx.beginPath(); ctx.arc(cx, cy, r * scale, 0, Math.PI * 2); ctx.stroke(); }
  // crosshair ticks
  ctx.strokeStyle = "rgba(255, 210, 63, 0.18)";
  ctx.beginPath(); ctx.moveTo(cx - ARENA_R * scale, cy); ctx.lineTo(cx + ARENA_R * scale, cy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, cy - ARENA_R * scale); ctx.lineTo(cx, cy + ARENA_R * scale); ctx.stroke();

  // core emitter
  const wave = run.storm.waves[Math.min(run.waveIndex, run.storm.waves.length - 1)];
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(run.t * 0.6 * (wave ? wave.dir : 1));
  ctx.strokeStyle = "#ffd23f";
  ctx.lineWidth = 1.5 * Math.max(1, scale);
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    const r = (k % 2 ? 9 : 16) * scale * 0.9 + 4;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#fff1b8";
  ctx.beginPath(); ctx.arc(cx, cy, 3.5 * scale, 0, Math.PI * 2); ctx.fill();

  // trail
  run.trail.forEach((p, i) => {
    const a = (i + 1) / run.trail.length;
    ctx.globalAlpha = a * 0.55;
    ctx.fillStyle = trail.trail;
    ctx.beginPath();
    ctx.arc(cx + p.x * scale, cy + p.y * scale, (1.5 + a * 3) * scale, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;

  // bullets
  for (const b of run.bullets) {
    const x = cx + b.x * scale, y = cy + b.y * scale;
    const ang = Math.atan2(b.vy, b.vx);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const r = b.r * scale;
    if (b.kind === "shard") {
      ctx.fillStyle = b.grazed ? "#ff9ab0" : "#ff4f6d";
      ctx.beginPath(); ctx.moveTo(r * 1.7, 0); ctx.lineTo(-r, r * 0.9); ctx.lineTo(-r * 0.4, 0); ctx.lineTo(-r, -r * 0.9); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#ffe3ea"; ctx.fillRect(-r * 0.2, -r * 0.25, r * 1.2, r * 0.5);
    } else if (b.kind === "bolt") {
      ctx.fillStyle = "#ffb13b";
      ctx.fillRect(-r * 2.1, -r * 0.7, r * 4.2, r * 1.4);
      ctx.fillStyle = "#fff4d6"; ctx.fillRect(-r * 0.6, -r * 0.25, r * 1.4, r * 0.5);
    } else if (b.kind === "ring") {
      ctx.fillStyle = "#26f0ff";
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#031018"; ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2); ctx.fill();
    } else if (b.kind === "fan") {
      ctx.fillStyle = "#f4fdff";
      ctx.beginPath(); ctx.moveTo(r * 1.6, 0); ctx.lineTo(-r, r * 0.8); ctx.lineTo(-r, -r * 0.8); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#ff4f6d"; ctx.lineWidth = 1; ctx.stroke();
    } else {
      ctx.fillStyle = "#ff6f91";
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff0f4"; ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2); ctx.fill();
    }
    if (b.grazed) {
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, r + 2.5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  // particles
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.fillRect(cx + p.x * scale - 1.5, cy + p.y * scale - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1;

  // EMP flash
  if (run.empFlash > 0) {
    const f = run.empFlash / 0.45;
    ctx.strokeStyle = "rgba(255, 210, 63," + (0.9 * f).toFixed(3) + ")";
    ctx.lineWidth = 3 + 10 * (1 - f);
    ctx.beginPath(); ctx.arc(cx + run.x * scale, cy + run.y * scale, (1 - f) * ARENA_R * 1.6 * scale + 10, 0, Math.PI * 2); ctx.stroke();
  }

  // player
  const px = cx + run.x * scale, py = cy + run.y * scale;
  const blink = run.invuln > 0 && Math.floor(run.invuln * 12) % 2 === 0;
  // graze aura
  const auraR = (CORE_STATS.grazeRadius + 5) * scale;
  ctx.fillStyle = cos.auraSoft;
  ctx.beginPath(); ctx.arc(px, py, auraR, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = cos.aura;
  ctx.lineWidth = Math.max(1, 1.2 * scale);
  ctx.setLineDash([4 * scale, 3 * scale]);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-run.t * 1.4);
  ctx.beginPath(); ctx.arc(0, 0, auraR, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
  ctx.setLineDash([]);
  // aura charge arc = EMP charge
  ctx.strokeStyle = "#ffd23f";
  ctx.lineWidth = Math.max(2, 2.2 * scale);
  ctx.beginPath(); ctx.arc(px, py, auraR + 4 * scale, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * run.emp) / 100); ctx.stroke();

  if (!blink) {
    ctx.save();
    ctx.translate(px, py);
    const hr = CORE_STATS.hullRadius * scale;
    // hull: kite with fins
    ctx.fillStyle = cos.hullDark;
    ctx.beginPath();
    ctx.moveTo(0, -hr * 2.1); ctx.lineTo(hr * 1.5, hr * 1.2); ctx.lineTo(0, hr * 0.5); ctx.lineTo(-hr * 1.5, hr * 1.2); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = cos.hull;
    ctx.beginPath();
    ctx.moveTo(0, -hr * 1.7); ctx.lineTo(hr * 0.95, hr * 0.9); ctx.lineTo(0, hr * 0.35); ctx.lineTo(-hr * 0.95, hr * 0.9); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = cos.trim;
    ctx.lineWidth = Math.max(1, scale * 0.9);
    ctx.stroke();
    ctx.fillStyle = cos.core;
    ctx.beginPath(); ctx.arc(0, -hr * 0.2, hr * 0.42, 0, Math.PI * 2); ctx.fill();
    if (state.locker.equipped.theme === "cryo-prism") {
      ctx.strokeStyle = "#7fd0ff";
      ctx.lineWidth = Math.max(1, scale * 0.7);
      ctx.beginPath(); ctx.moveTo(0, -hr * 1.7); ctx.lineTo(0, hr * 0.35); ctx.moveTo(-hr * 0.95, hr * 0.9); ctx.lineTo(0, -hr * 0.2); ctx.lineTo(hr * 0.95, hr * 0.9); ctx.stroke();
      ctx.strokeStyle = "rgba(185,168,255,0.9)";
      ctx.beginPath();
      for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3 + run.t * 0.8; const x1 = Math.cos(a) * hr * 2.4, y1 = Math.sin(a) * hr * 2.4; ctx.moveTo(x1, y1); ctx.lineTo(Math.cos(a) * hr * 3.0, Math.sin(a) * hr * 3.0); }
      ctx.stroke();
    }
    // hitbox dot
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(0, -hr * 0.2, Math.max(1.2, hr * 0.16), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // focus indicator
  if (state.keys.has("Shift")) {
    ctx.strokeStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(px, py, (CORE_STATS.hullRadius + 4) * scale, 0, Math.PI * 2); ctx.stroke();
  }

  for (const f of state.floats) {
    ctx.globalAlpha = Math.max(0, f.life / 0.5);
    ctx.fillStyle = f.color;
    ctx.font = "bold " + Math.round(9 * scale) + "px monospace";
    ctx.textAlign = "center";
    ctx.fillText(f.text, cx + f.x * scale, cy + f.y * scale);
  }
  ctx.globalAlpha = 1;

  // multiplier callout
  if (run.multiplier > 1.01) {
    ctx.fillStyle = cos.aura;
    ctx.font = "bold " + Math.round(16 * scale) + "px monospace";
    ctx.textAlign = "left";
    ctx.fillText("×" + run.multiplier.toFixed(2), cx - ARENA_R * scale + 12 * scale, cy - ARENA_R * scale + 26 * scale);
  }
  ctx.restore();

  // arena rim + tick marks
  ctx.strokeStyle = "#2b4a60";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, ARENA_R * scale, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = "rgba(38, 240, 255, 0.55)";
  ctx.lineWidth = 2;
  for (let k = 0; k < 48; k++) {
    const a = (k * Math.PI * 2) / 48;
    const r1 = ARENA_R * scale + 3, r2 = ARENA_R * scale + (k % 4 === 0 ? 10 : 6);
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); ctx.stroke();
  }
  // pattern progress arc on rim
  if (wave && run.storm.mode !== "endless") {
    const prog = Math.min(1, run.waveTick / (wave.duration * TICK_HZ));
    ctx.strokeStyle = "#ffd23f";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, ARENA_R * scale + 1, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ HUD
function renderPatternList() {
  const ol = $("pattern-list");
  ol.innerHTML = "";
  const waves = state.storm.waves.slice(0, state.mode === "endless" ? 8 : state.storm.waves.length);
  waves.forEach((w, i) => {
    const li = document.createElement("li");
    li.innerHTML = '<span class="idx">' + String(i + 1).padStart(2, "0") + '</span><span>' + w.name.toUpperCase() + '</span><span class="mk">◇</span>';
    ol.appendChild(li);
  });
  $("left-label").textContent = state.mode === "campaign" ? "STORM CAMPAIGN · 6 PATTERNS" : state.mode === "daily" ? "DAILY STORM · 5 PATTERNS" : "ENDLESS GRAZE · ESCALATING";
}

function updateModePanels() {
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("daily-date").textContent = state.today + " UTC";
  $("daily-streak").textContent = "STREAK " + state.streak;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
}

function syncHud() {
  const run = state.run;
  if (!run) return;
  const storm = state.storm;
  const wave = storm.waves[Math.min(run.waveIndex, storm.waves.length - 1)];
  $("pattern-kicker").textContent = "PATTERN " + String(run.waveIndex + 1).padStart(2, "0") + " · " + wave.name.toUpperCase();
  $("pattern-name").textContent = wave.name;
  $("pattern-brief").textContent = wave.brief;
  $("hull-readout").textContent = "HULL " + "◆".repeat(Math.max(0, run.hull)) + "◇".repeat(Math.max(0, CORE_STATS.maxHull - run.hull));
  $("mult-readout").textContent = "GRAZE ×" + run.multiplier.toFixed(2);
  $("stat-score").textContent = Math.round(run.score).toLocaleString("en-US");
  $("stat-grazes").textContent = run.grazes;
  $("stat-chain").textContent = run.grazeChain;
  $("stat-best-chain").textContent = run.bestChain;
  $("stat-emps").textContent = run.empsUsed;
  $("stat-wave").textContent = storm.mode === "endless" ? String(run.waveIndex + 1) : (run.waveIndex + 1) + "/" + storm.waves.length;
  const sc = scoreRun(storm, run);
  let liveStars = sc.stars;
  if (!run.finished && storm.mode !== "endless") liveStars = run.hits === 0 ? 3 : run.hits === 1 ? 2 : 1;
  $("stat-stars").textContent = "★".repeat(liveStars) + "☆".repeat(3 - liveStars);
  const bestKey = storm.key;
  $("stat-best").textContent = state.best[bestKey] ? state.best[bestKey].toLocaleString("en-US") : "—";
  $("emp-bar").style.width = run.emp + "%";
  $("emp-pct").textContent = Math.round(run.emp) + "%";
  $("mult-bar").style.width = ((run.multiplier - 1) / (CORE_STATS.maxMultiplier - 1)) * 100 + "%";
  $("mult-val").textContent = "×" + run.multiplier.toFixed(2);
  const prog = Math.min(1, run.waveTick / (wave.duration * TICK_HZ));
  $("time-bar").style.width = prog * 100 + "%";
  $("time-val").textContent = Math.max(0, Math.ceil(wave.duration - run.waveTick / TICK_HZ)) + "s";
  const empBtn = $("btn-emp");
  empBtn.disabled = run.emp < 100 || state.phase !== "running";
  empBtn.classList.toggle("ready", run.emp >= 100);
  $("shard-pill").textContent = "◆ " + state.locker.shards;
  $("equipped-line").textContent = currentCosmetic().name.toUpperCase() + " · TRAIL " + trailCosmetic().badge;
  document.querySelectorAll("#pattern-list li").forEach((li, i) => {
    li.classList.toggle("current", i === run.waveIndex);
    li.classList.toggle("cleared", i < run.wavesCleared);
    li.querySelector(".mk").textContent = i < run.wavesCleared ? "◆" : "◇";
  });
  $("rev-line").textContent = "REV " + state.revision;
}

function showBanner(kind, scoring) {
  const b = $("banner");
  b.hidden = false;
  const start = $("btn-start");
  if (kind === "ready") {
    $("banner-kicker").textContent = state.mode === "daily" ? "UTC DAILY STORM · " + state.today : state.mode === "endless" ? "ENDLESS GRAZE" : "STORM CAMPAIGN · 6 PATTERNS";
    $("banner-title").textContent = "Weave close. Charge the storm.";
    $("banner-text").textContent = "Skim past bolts inside your graze aura to raise the Graze Multiplier and charge the EMP. Touch a bolt's core and you lose hull.";
    start.textContent = "START STORM";
  } else if (kind === "over") {
    const sc = scoring;
    $("banner-kicker").textContent = sc.cleared ? "STORM SURVIVED" : "HULL BREACHED";
    $("banner-title").textContent = (sc.cleared ? "Cleared" : "Down") + " · " + sc.score.toLocaleString("en-US") + " pts";
    $("banner-text").textContent = "★".repeat(sc.stars) + "☆".repeat(3 - sc.stars) + " · Grazes " + sc.grazes + " · Best chain " + sc.bestChain + " · EMP " + sc.empsUsed + " · +" + sc.shards + " Spire Shards";
    start.textContent = "RUN AGAIN";
  }
}

async function finishRun() {
  if (state.submitted) return;
  state.submitted = true;
  state.phase = "over";
  const run = state.run;
  const scoring = scoreRun(state.storm, run);
  const key = state.storm.key;
  state.best[key] = Math.max(state.best[key] || 0, scoring.score);
  try { storage.setItem("spiredodge_best", JSON.stringify(state.best)); } catch {}
  state.locker = readLocker(storage);
  state.locker.shards += scoring.shards;
  state.locker = writeLocker(storage, state.locker);
  showBanner("over", scoring);
  $("status-line").textContent = (scoring.cleared ? "STORM SURVIVED" : "HULL BREACHED") + " · SCORE " + scoring.score + " · +" + scoring.shards + " SHARDS";
  if (state.demo) return;
  try {
    const res = await fetch("/api/run/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: state.revision, mode: state.mode, date: state.today, seed: "graze", inputs: state.inputs })
    });
    if (res.ok) {
      const j = await res.json();
      state.revision = j.revision;
      if (j.state && typeof j.state.streak === "number") state.streak = j.state.streak;
      if (j.shareCard) { state.shareCard = j.shareCard; $("share-card").textContent = j.shareCard; }
    } else if (res.status === 409) {
      const boot = await (await fetch("/api/bootstrap")).json();
      state.revision = boot.revision;
    }
  } catch {}
  if (state.mode === "daily" && !state.shareCard) {
    state.shareCard = buildShareCard(state.today, state.storm, run, scoring);
    $("share-card").textContent = state.shareCard;
  }
  updateModePanels();
  syncHud();
}

// ------------------------------------------------------------------ loop
let acc = 0;
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const run = state.run;
  if (state.phase === "running" && run && !run.finished) {
    acc += dt;
    let guard = 0;
    while (acc >= DT && guard++ < 6) {
      const inp = state.demo ? autopilotInput(run) : playerInput();
      if (!state.demo) recordInput(inp);
      stepRun(run, inp);
      handleEvents(run);
      acc -= DT;
      if (run.finished) break;
    }
  }
  for (const p of state.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const f of state.floats) { f.y -= 30 * dt; f.life -= dt; }
  state.floats = state.floats.filter((f) => f.life > 0);
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
  if (run) drawArena(run);
  syncHud();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ input
window.addEventListener("keydown", (e) => {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].includes(e.key)) e.preventDefault();
  if ((key === " " || key === "e") && !e.repeat) {
    if (state.phase !== "running") launch();
    else state.empQueued = true;
  }
  if (key === "Enter" && state.phase !== "running") launch();
  state.keys.add(key);
});
window.addEventListener("keyup", (e) => {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  state.keys.delete(key);
});

function pointerToArena(ev) {
  const rect = canvas.getBoundingClientRect();
  const size = Math.min(rect.width, rect.height);
  const scale = (size * 0.46) / ARENA_R;
  return { x: (ev.clientX - rect.left - rect.width / 2) / scale, y: (ev.clientY - rect.top - rect.height / 2) / scale };
}
canvas.addEventListener("pointerdown", (ev) => {
  audio.unlock();
  if (state.phase !== "running") return;
  canvas.setPointerCapture(ev.pointerId);
  const p = pointerToArena(ev);
  // Offset target above the finger on touch so the hull stays visible.
  if (ev.pointerType === "touch") p.y -= 46;
  state.pointer = p;
});
canvas.addEventListener("pointermove", (ev) => {
  if (!state.pointer) return;
  const p = pointerToArena(ev);
  if (ev.pointerType === "touch") p.y -= 46;
  state.pointer = p;
});
const releasePointer = () => { state.pointer = null; };
canvas.addEventListener("pointerup", releasePointer);
canvas.addEventListener("pointercancel", releasePointer);

$("btn-start").addEventListener("click", launch);
$("btn-restart").addEventListener("click", () => { resetRun(); launch(); });
$("btn-emp").addEventListener("click", () => { state.empQueued = true; });
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  loadStorm();
}));
$("btn-mute").addEventListener("click", () => {
  const muted = storage.getItem("spiredodge_muted") === "1";
  storage.setItem("spiredodge_muted", muted ? "0" : "1");
  if (audio.setMuted) audio.setMuted(!muted);
  $("btn-mute").textContent = muted ? "SOUND ON" : "SOUND OFF";
  $("btn-mute").setAttribute("aria-pressed", String(!muted));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY SHARE CARD"), 1200); } catch {}
});

// ------------------------------------------------------------------ locker UI
function drawPackPreview(cv, packId) {
  const c = cv.getContext("2d");
  const cos = COSMETICS[packId] || COSMETICS["standard-steel"];
  const W = cv.width, H = cv.height;
  c.fillStyle = "#03050a"; c.fillRect(0, 0, W, H);
  c.strokeStyle = "rgba(120,170,200,0.12)";
  for (let x = 0; x < W; x += 14) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
  const px = W * 0.36, py = H * 0.52;
  c.fillStyle = cos.auraSoft; c.beginPath(); c.arc(px, py, 32, 0, Math.PI * 2); c.fill();
  c.strokeStyle = cos.aura; c.setLineDash([4, 3]); c.beginPath(); c.arc(px, py, 32, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
  for (let i = 1; i <= 5; i++) { c.globalAlpha = i / 6; c.fillStyle = cos.trail; c.beginPath(); c.arc(px - i * 9, py + i * 5, 1 + i * 0.5, 0, Math.PI * 2); c.fill(); }
  c.globalAlpha = 1;
  c.save(); c.translate(px, py);
  c.fillStyle = cos.hullDark; c.beginPath(); c.moveTo(0, -19); c.lineTo(13, 11); c.lineTo(0, 5); c.lineTo(-13, 11); c.closePath(); c.fill();
  c.fillStyle = cos.hull; c.beginPath(); c.moveTo(0, -15); c.lineTo(8, 8); c.lineTo(0, 3); c.lineTo(-8, 8); c.closePath(); c.fill();
  c.strokeStyle = cos.trim; c.stroke();
  c.fillStyle = cos.core; c.beginPath(); c.arc(0, -2, 3.5, 0, Math.PI * 2); c.fill();
  c.restore();
  for (let i = 0; i < 4; i++) {
    c.fillStyle = "#ff4f6d";
    const bx = W * 0.62 + i * 16, by = H * 0.3 + (i % 2) * 26;
    c.beginPath(); c.moveTo(bx + 8, by); c.lineTo(bx - 4, by + 4); c.lineTo(bx - 1, by); c.lineTo(bx - 4, by - 4); c.closePath(); c.fill();
  }
  c.fillStyle = cos.trim; c.font = "bold 11px monospace"; c.fillText(cos.badge, W * 0.62, H * 0.82);
}

function renderLocker() {
  state.locker = readLocker(storage);
  $("locker-shards").textContent = "◆ " + state.locker.shards + " SPIRE SHARDS";
  const grid = $("pack-grid");
  grid.innerHTML = "";
  for (const pack of PACKS) {
    const owned = isOwned(state.locker, pack.id);
    const div = document.createElement("div");
    div.className = "pack" + (owned ? " owned" : "");
    div.dataset.pack = pack.id;
    const cv = document.createElement("canvas");
    cv.width = 220; cv.height = 84;
    const h = document.createElement("h4");
    h.textContent = pack.name.toUpperCase();
    const price = document.createElement("div");
    price.className = "price";
    price.textContent = pack.priceLabel + (owned ? " · OWNED" : pack.id === "spire-all-access" ? " · UNLOCKS EVERY COSMETIC" : " · LOCKED");
    div.append(cv, h, price);
    if (pack.id !== "spire-all-access") {
      const slots = document.createElement("div");
      slots.className = "slots";
      for (const slot of ["theme", "trail", "badge"]) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = (slot === "theme" ? "HULL" : slot.toUpperCase());
        btn.disabled = !owned;
        btn.classList.toggle("on", state.locker.equipped[slot] === pack.id);
        btn.addEventListener("click", () => {
          state.locker = writeLocker(storage, equipCosmetic(readLocker(storage), slot, pack.id));
          renderLocker();
          syncHud();
        });
        slots.appendChild(btn);
      }
      div.appendChild(slots);
    }
    grid.appendChild(div);
    drawPackPreview(cv, pack.id === "spire-all-access" ? "cryo-prism" : pack.id);
  }
}
$("btn-locker").addEventListener("click", () => { renderLocker(); $("locker-modal").hidden = false; });
$("btn-locker-close").addEventListener("click", () => { $("locker-modal").hidden = true; });
$("locker-modal").addEventListener("click", (e) => { if (e.target === $("locker-modal")) $("locker-modal").hidden = true; });
window.addEventListener("storage", (e) => { if (e.key === "spire_locker_v1") { state.locker = readLocker(storage); syncHud(); } });

// ------------------------------------------------------------------ boot
async function boot() {
  try { state.best = JSON.parse(storage.getItem("spiredodge_best") || "{}") || {}; } catch { state.best = {}; }
  try {
    const r = await fetch("/api/state");
    if (r.ok) {
      const j = await r.json();
      state.revision = j.revision || 0;
      if (typeof j.streak === "number") state.streak = j.streak;
      if (j.today) state.today = j.today;
    }
  } catch {}
  $("btn-mute").textContent = storage.getItem("spiredodge_muted") === "1" ? "SOUND OFF" : "SOUND ON";
  loadStorm();
  requestAnimationFrame(frame);
}
boot();

window.__FORGE_SMOKE__ = () => {
  const ok = Boolean(state.storm && state.run && canvas.width > 0);
  return { ok, mode: state.mode, phase: state.phase, patterns: state.storm ? state.storm.waves.length : 0 };
};

window.__SPIREDODGE__ = {
  state,
  loadStorm,
  resetRun,
  launch,
  setCosmetic(packId) {
    const lk = readLocker(storage);
    if (!lk.owned.includes(packId)) lk.owned.push(packId);
    lk.equipped = { theme: packId, trail: packId, badge: packId };
    state.locker = writeLocker(storage, lk);
  },
  openLocker() { renderLocker(); $("locker-modal").hidden = false; },
  demoTo(seconds = 8) {
    state.demo = true;
    state.phase = "running";
    $("banner").hidden = true;
    const target = Math.round(seconds * TICK_HZ);
    let guard = 0;
    while (!state.run.finished && state.run.tick < target && guard++ < 60 * 600) {
      stepRun(state.run, autopilotInput(state.run));
    }
    state.particles = [];
    state.floats = [];
    state.shake = 0;
    drawArena(state.run);
    syncHud();
    return { tick: state.run.tick, grazes: state.run.grazes, multiplier: state.run.multiplier, hull: state.run.hull, bullets: state.run.bullets.length, wave: state.run.waveIndex };
  }
};

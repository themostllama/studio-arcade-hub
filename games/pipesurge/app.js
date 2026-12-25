import {
  CAMPAIGN,
  DIRS,
  analyzeFlow,
  buildShareCard,
  cellMask,
  cloneCells,
  getCampaignLevel,
  getDailyLevel,
  getEndlessLevel,
  scoreRun,
  utcDateKey,
  verifyLevelSolution
} from "./shared/pipes.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const board = $("board");
const bctx = board.getContext("2d");
const dial = $("dial");
const dctx = dial.getContext("2d");
const queueCanvas = $("queue");
const qctx = queueCanvas.getContext("2d");

const forgeAudio = createAudioEngine({ storageKey: "pipesurge_muted", masterGain: 0.55 });
forgeAudio.attachAutoUnlock();

// ---- Procedural boiler-room audio -------------------------------------------------
const sfx = {
  ctx: null,
  master: null,
  hiss: null,
  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = forgeAudio.isMuted() ? 0 : 0.8;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  },
  syncMute() {
    if (this.master) this.master.gain.setTargetAtTime(forgeAudio.isMuted() ? 0 : 0.8, this.ctx.currentTime, 0.02);
  },
  noiseBuffer(seconds = 1) {
    const c = this.ctx;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  },
  hissStart() {
    const c = this.ensure();
    if (!c || this.hiss || forgeAudio.isMuted()) return;
    if (c.state === "suspended") c.resume().catch(() => {});
    const src = c.createBufferSource();
    src.buffer = this.noiseBuffer(2);
    src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 5200;
    bp.Q.value = 0.8;
    const g = c.createGain();
    g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.07, c.currentTime + 0.6);
    src.connect(bp).connect(g).connect(this.master);
    src.start();
    this.hiss = { src, g };
  },
  hissLevel(v) {
    if (this.hiss) this.hiss.g.gain.setTargetAtTime(0.03 + 0.08 * v, this.ctx.currentTime, 0.2);
  },
  hissStop() {
    if (!this.hiss) return;
    try {
      this.hiss.g.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      this.hiss.src.stop(this.ctx.currentTime + 0.4);
    } catch {}
    this.hiss = null;
  },
  wrench() {
    const c = this.ensure();
    if (!c || forgeAudio.isMuted()) return;
    if (c.state === "suspended") c.resume().catch(() => {});
    const t = c.currentTime;
    // heavy brass clack: short noise transient + two inharmonic metallic partials
    const n = c.createBufferSource();
    n.buffer = this.noiseBuffer(0.08);
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1800;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.25, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    n.connect(hp).connect(ng).connect(this.master);
    n.start(t);
    for (const [f, a] of [[620, 0.18], [1487, 0.1], [2330, 0.05]]) {
      const o = c.createOscillator();
      o.type = "triangle";
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.92, t + 0.18);
      const g = c.createGain();
      g.gain.setValueAtTime(a, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.2);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.22);
    }
  },
  clankPlace() {
    this.wrench();
    const c = this.ctx;
    if (!c || forgeAudio.isMuted()) return;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.15);
    const g = c.createGain();
    g.gain.setValueAtTime(0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.2);
  },
  turbine() {
    const c = this.ensure();
    if (!c || forgeAudio.isMuted()) return;
    const t = c.currentTime;
    // spin-up chord: rising saw stack through a lowpass sweep
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.exponentialRampToValueAtTime(4200, t + 1.4);
    lp.connect(this.master);
    [110, 138.59, 164.81, 220].forEach((f, i) => {
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(f * 0.6, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 1.2);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.3 + i * 0.05);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 2.0);
      o.connect(g).connect(lp);
      o.start(t);
      o.stop(t + 2.1);
    });
  },
  whistle() {
    const c = this.ensure();
    if (!c || forgeAudio.isMuted()) return;
    const t = c.currentTime;
    // safety-valve whistle: two close high tones with vibrato + steam burst noise
    const vib = c.createOscillator();
    vib.frequency.value = 6.5;
    const vibGain = c.createGain();
    vibGain.gain.value = 14;
    vib.connect(vibGain);
    for (const f of [1860, 1975]) {
      const o = c.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(f * 0.85, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.12);
      vibGain.connect(o.frequency);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
      g.gain.setValueAtTime(0.12, t + 0.7);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 1.1);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 1.15);
    }
    vib.start(t);
    vib.stop(t + 1.2);
    const n = c.createBufferSource();
    n.buffer = this.noiseBuffer(0.8);
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 3500;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.3, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    n.connect(bp).connect(ng).connect(this.master);
    n.start(t);
  },
  gauge() {
    const c = this.ensure();
    if (!c || forgeAudio.isMuted()) return;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(1320, t);
    const g = c.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.35);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.4);
  }
};

// ---- State ------------------------------------------------------------------------
const state = {
  mode: "campaign",
  tier: 1,
  round: 1,
  seed: "boiler",
  date: utcDateKey(),
  level: null,
  cells: [],
  queue: [],
  actions: [],
  phase: "setup", // setup | running | won | burst
  startedAt: 0,
  runStart: 0,
  front: -1,
  flow: null,
  steamSet: new Set(),
  leakAt: null,
  stallSince: 0,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  cursor: { x: 1, y: 1 },
  hint: null,
  particles: [],
  shareText: "",
  lastScore: null,
  turbineSpin: 0,
  message: ""
};

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function loadProgress() {
  try {
    const { data } = await api("/api/state");
    if (typeof data.revision === "number") state.revision = data.revision;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (data.streak && typeof data.streak === "object") state.progress.streak = data.streak.currentStreak || 0;
    else if (typeof data.streak === "number") state.progress.streak = data.streak;
    if (Array.isArray(data.leaderboard)) state.progress.leaderboard = data.leaderboard;
  } catch {
    // static / offline: keep local state
  }
  $("revision-pill").textContent = "REV " + state.revision;
}

function levelForMode() {
  if (state.mode === "daily") return getDailyLevel(state.date);
  if (state.mode === "endless") return getEndlessLevel(state.round, state.seed);
  return getCampaignLevel(state.tier);
}

function loadLevel() {
  portalGameplayStart();
  state.level = levelForMode();
  state.cells = cloneCells(state.level.cells);
  state.queue = state.level.queue.map((q) => ({ ...q }));
  state.actions = [];
  state.phase = "setup";
  state.front = -1;
  state.leakAt = null;
  state.stallSince = 0;
  state.hint = null;
  state.particles = [];
  state.lastScore = null;
  state.cursor = { x: Math.min(1, state.level.w - 1), y: state.level.inlet.y };
  state.startedAt = performance.now();
  sfx.hissStop();
  $("banner").hidden = true;
  $("btn-valve").textContent = "OPEN VALVE";
  $("btn-valve").disabled = false;
  updateFlow();
  renderSide();
  setStatus("VALVE CLOSED · SET YOUR MANIFOLD, THEN OPEN THE VALVE");
}

function updateFlow() {
  state.flow = analyzeFlow(state.level, state.cells);
}

function openValve() {
  if (state.phase !== "setup") return;
  state.phase = "running";
  state.runStart = performance.now();
  state.front = -1;
  $("btn-valve").textContent = "STEAM LIVE";
  $("btn-valve").disabled = true;
  sfx.ensure();
  sfx.hissStart();
  setStatus("STEAM RISING · KEEP THE MANIFOLD AHEAD OF THE FRONT");
}

function starsFor(id) {
  const rec = state.progress.levels.find((l) => l.levelId === id);
  return rec ? rec.stars : 0;
}

function renderSide() {
  const list = $("tier-list");
  list.innerHTML = "";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  list.hidden = state.mode !== "campaign";
  $("left-label").textContent = state.mode === "campaign" ? "BOILER TIERS" : state.mode === "daily" ? "DAILY MANIFOLD" : "ENDLESS PRESSURE";
  if (state.mode === "campaign") {
    let unlockedUpTo = 1;
    for (const t of CAMPAIGN) if (starsFor("campaign:" + t.tier) > 0) unlockedUpTo = Math.max(unlockedUpTo, t.tier + 1);
    for (const t of CAMPAIGN) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      const st = starsFor("campaign:" + t.tier);
      const compact = window.matchMedia("(max-width: 900px)").matches;
      b.innerHTML = "<span>" + (compact ? "T" + t.tier : String(t.tier).padStart(2, "0") + " " + t.name.toUpperCase()) + "</span><span class=\"stars\">" + "★".repeat(st) + "☆".repeat(3 - st) + "</span>";
      b.className = t.tier === state.tier ? "current" : "";
      b.disabled = t.tier > unlockedUpTo;
      b.addEventListener("click", () => { state.tier = t.tier; loadLevel(); });
      li.appendChild(b);
      list.appendChild(li);
    }
  }
  if (state.mode === "daily") {
    $("daily-date").textContent = "UTC " + state.date;
    $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
    const run = state.progress.dailyRuns.find((d) => d.dateStr === state.date && d.shareGrid);
    if (run && !state.shareText) $("share-card").textContent = run.shareGrid;
  }
  if (state.mode === "endless") {
    $("endless-round").textContent = "PRESSURE " + state.round;
    const lb = $("leaderboard");
    lb.innerHTML = "";
    for (const e of state.progress.leaderboard.slice(0, 5)) {
      const li = document.createElement("li");
      li.textContent = (e.playerName || e.player_name || "STOKER") + " · " + e.score;
      lb.appendChild(li);
    }
  }
  const lvl = state.level;
  if (state.mode === "campaign") $("level-kicker").textContent = "TIER " + String(lvl.tier).padStart(2, "0") + " · " + lvl.name.toUpperCase();
  else if (state.mode === "daily") $("level-kicker").textContent = "DAILY MANIFOLD · UTC " + lvl.date;
  else $("level-kicker").textContent = "ENDLESS PRESSURE · ROUND " + lvl.round;
  $("level-name").textContent = lvl.name;
}

function setStatus(text) {
  state.message = text;
  $("status-line").textContent = text;
}

// ---- Interaction ------------------------------------------------------------------
function cellFromEvent(ev) {
  const rect = board.getBoundingClientRect();
  const sx = board.width / rect.width;
  const sy = board.height / rect.height;
  const px = (ev.clientX - rect.left) * sx;
  const py = (ev.clientY - rect.top) * sy;
  const g = layout();
  const x = Math.floor((px - g.ox) / g.cs);
  const y = Math.floor((py - g.oy) / g.cs);
  if (x < 0 || y < 0 || x >= state.level.w || y >= state.level.h) return null;
  return { x, y };
}

function act(x, y) {
  if (state.phase === "won" || state.phase === "burst") return;
  const c = state.cells[y * state.level.w + x];
  state.cursor = { x, y };
  state.hint = null;
  if (c.piece) {
    if (c.fixed) { setStatus(c.role === "inlet" ? "INLET VALVE IS BOLTED DOWN" : "TURBINE HOUSING IS BOLTED DOWN"); return; }
    c.rot = (c.rot + 1) % 4;
    state.actions.push({ type: "rotate", x, y });
    sfx.wrench();
  } else {
    const q = state.queue.shift();
    if (!q) { setStatus("FITTING QUEUE EMPTY · ROTATE WHAT YOU HAVE"); return; }
    c.piece = q.piece;
    c.role = q.role === "gauge" ? "gauge" : "pipe";
    c.rot = 0;
    state.actions.push({ type: "place", x, y });
    sfx.clankPlace();
  }
  updateFlow();
  if (state.phase === "setup") setStatus("VALVE CLOSED · " + state.actions.length + " ADJUSTMENTS · OPEN THE VALVE WHEN READY");
}

board.addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  const cell = cellFromEvent(ev);
  if (cell) act(cell.x, cell.y);
});

window.addEventListener("keydown", (ev) => {
  const k = ev.key;
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "Enter"].includes(k)) ev.preventDefault();
  if (k === "ArrowUp") state.cursor.y = Math.max(0, state.cursor.y - 1);
  else if (k === "ArrowDown") state.cursor.y = Math.min(state.level.h - 1, state.cursor.y + 1);
  else if (k === "ArrowLeft") state.cursor.x = Math.max(0, state.cursor.x - 1);
  else if (k === "ArrowRight") state.cursor.x = Math.min(state.level.w - 1, state.cursor.x + 1);
  else if (k === " " || k === "Enter") act(state.cursor.x, state.cursor.y);
  else if (k === "v" || k === "V") openValve();
  else if (k === "r" || k === "R") loadLevel();
});

$("btn-valve").addEventListener("click", openValve);
$("btn-reset").addEventListener("click", () => loadLevel());
$("btn-hint").addEventListener("click", () => {
  // Blueprint: point at the next solution placement or the first misaligned solution pipe.
  const lvl = state.level;
  for (const p of lvl.solution.placements) {
    const c = state.cells[p.y * lvl.w + p.x];
    if (!c.piece) { state.hint = { x: p.x, y: p.y, kind: "place" }; setStatus("BLUEPRINT · DROP A FITTING ON THE MARKED SOCKET"); return; }
  }
  for (const [k, s] of Object.entries(lvl.solution.rotations)) {
    const [x, y] = k.split(",").map(Number);
    const c = state.cells[y * lvl.w + x];
    if (!c.piece || c.fixed || s.decoy) continue;
    if (cellMask(c) !== cellMask({ piece: c.piece, rot: s.rot })) { state.hint = { x, y, kind: "rotate" }; setStatus("BLUEPRINT · TURN THE MARKED FITTING"); return; }
  }
  state.hint = null;
  setStatus("BLUEPRINT · MANIFOLD MATCHES THE DRAWING");
});

document.querySelectorAll(".mode").forEach((b) => {
  b.addEventListener("click", () => {
    document.querySelectorAll(".mode").forEach((m) => m.classList.toggle("active", m === b));
    state.mode = b.dataset.mode;
    loadLevel();
  });
});

$("btn-mute").addEventListener("click", () => {
  const muted = forgeAudio.toggleMute();
  sfx.syncMute();
  if (muted) sfx.hissStop();
  else if (state.phase === "running") sfx.hissStart();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});
$("btn-mute").textContent = forgeAudio.isMuted() ? "SOUND OFF" : "SOUND ON";

$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setStatus("SHARE CARD COPIED"); }
  catch { setStatus("COPY UNAVAILABLE · SELECT THE CARD TEXT"); }
});

// ---- Steam simulation -------------------------------------------------------------
function steamTick(now) {
  if (state.phase !== "running") return;
  const lvl = state.level;
  const elapsed = now - state.runStart;
  if (elapsed < lvl.graceMs) {
    $("steam-readout").textContent = "VALVE OPENING " + Math.ceil((lvl.graceMs - elapsed) / 1000) + "s";
    return;
  }
  const target = Math.floor((elapsed - lvl.graceMs) / lvl.stepMs);
  if (target === state.front) return;
  state.front = target;
  const flow = state.flow;
  const steamed = [];
  let maxDist = 0;
  for (const k of flow.visited) {
    const d = flow.dist[k];
    maxDist = Math.max(maxDist, d);
    if (d <= state.front) steamed.push(k);
  }
  const prev = state.steamSet;
  state.steamSet = new Set(steamed);
  for (const k of steamed) {
    if (!prev.has(k)) {
      const [x, y] = k.split(",").map(Number);
      if (lvl.gauges.some((g) => g.x === x && g.y === y)) sfx.gauge();
    }
  }
  sfx.hissLevel(Math.min(1, state.front / Math.max(1, maxDist)));
  // leak bursts when the front reaches the leaking fitting
  for (const leak of flow.leaks) {
    const d = flow.dist[leak.x + "," + leak.y];
    if (d !== undefined && d <= state.front) {
      return burst(leak);
    }
  }
  const turbinesSteamed = lvl.turbines.every((t) => state.steamSet.has(t.x + "," + t.y));
  if (turbinesSteamed && flow.sealed) return win();
  const allFilled = flow.visited.every((k) => state.steamSet.has(k));
  if (allFilled && !flow.solved) {
    if (!state.stallSince) state.stallSince = now;
    $("steam-readout").textContent = "PRESSURE STALLED · " + Math.max(0, Math.ceil((6000 - (now - state.stallSince)) / 1000)) + "s";
    $("combo-line").textContent = "SAFETY VALVE STRAINING";
    if (now - state.stallSince > 6000) return burst({ x: lvl.inlet.x, y: lvl.inlet.y, dir: 0, reason: "stall" });
  } else {
    state.stallSince = 0;
    $("steam-readout").textContent = "STEAM FRONT " + Math.min(state.front + 1, maxDist + 1) + "/" + (maxDist + 1);
  }
}

function burst(leak) {
  state.phase = "burst";
  portalGameplayEnd();
  state.leakAt = leak;
  sfx.hissStop();
  sfx.whistle();
  const b = $("banner");
  b.hidden = false;
  b.className = "banner bad";
  b.textContent = leak.reason === "stall" ? "PRESSURE STALLED — SAFETY VALVE BLOWN" : "STEAM BURST — OPEN END!";
  setStatus("BURST · RESET THE MANIFOLD AND TRY AGAIN");
  $("combo-line").textContent = "PRESSURE LOST";
  for (let i = 0; i < 40; i++) state.particles.push({ x: leak.x, y: leak.y, vx: (Math.random() - 0.5) * 0.08, vy: (Math.random() - 0.5) * 0.08, life: 1 });
  submitRun("burst");
}

function win() {
  state.phase = "won";
  portalGameplayEnd();
  sfx.hissStop();
  sfx.turbine();
  const b = $("banner");
  b.hidden = false;
  b.className = "banner good";
  b.textContent = "TURBINES AT PRESSURE";
  $("combo-line").textContent = "MANIFOLD SEALED";
  submitRun("solved");
}

async function submitRun(outcome) {
  const lvl = state.level;
  const flow = analyzeFlow(lvl, state.cells);
  const elapsed = performance.now() - state.startedAt;
  const scoring = scoreRun(lvl, flow, {
    rotations: state.actions.filter((a) => a.type === "rotate").length,
    placements: state.actions.filter((a) => a.type === "place").length,
    timeLeftRatio: 0.5
  });
  state.lastScore = scoring;
  if (outcome === "solved" && state.mode === "daily") {
    state.shareText = buildShareCard(lvl, flow, scoring, state.progress.streak || 0);
    $("share-card").textContent = state.shareText;
  }
  const body = {
    expectedRevision: state.revision,
    mode: state.mode,
    tier: state.tier,
    date: state.date,
    round: state.round,
    seed: state.seed,
    actions: state.actions,
    outcome,
    timeMs: Math.round(elapsed),
    timeLeftRatio: 0.5
  };
  try {
    let { res, data } = await api("/api/run/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409 && data && Number.isInteger(data.currentRevision)) {
      body.expectedRevision = data.currentRevision;
      ({ res, data } = await api("/api/run/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    }
    if (res.ok && data) {
      if (typeof data.revision === "number") state.revision = data.revision;
      if (data.shareCard) { state.shareText = data.shareCard; $("share-card").textContent = data.shareCard; }
      if (data.scoring) state.lastScore = data.scoring;
    }
  } catch {
    // static hosting without API still scores locally
  }
  if (outcome === "solved") {
    await loadProgress();
    if (state.mode === "endless") {
      setStatus("SEALED · SCORE " + state.lastScore.score + " · NEXT PRESSURE LOADING");
      const next = state.round + 1;
      setTimeout(() => { if (state.mode === "endless" && state.phase === "won") { state.round = next; loadLevel(); } }, 2600);
    } else if (state.mode === "campaign") {
      setStatus("SEALED · SCORE " + state.lastScore.score + " · " + "★".repeat(state.lastScore.stars));
    } else {
      setStatus("DAILY MANIFOLD SEALED · COPY YOUR SHARE CARD");
    }
    renderSide();
  }
  $("revision-pill").textContent = "REV " + state.revision;
}

// ---- Rendering --------------------------------------------------------------------
function fitCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}

function layout() {
  const lvl = state.level;
  const pad = Math.min(board.width, board.height) * 0.04;
  const cs = Math.floor(Math.min((board.width - pad * 2) / lvl.w, (board.height - pad * 2) / lvl.h));
  const ox = Math.round((board.width - cs * lvl.w) / 2);
  const oy = Math.round((board.height - cs * lvl.h) / 2);
  return { cs, ox, oy };
}

function drawPipeSegment(ctx, cx, cy, cs, mask, opt) {
  const wOuter = cs * 0.34;
  const wInner = cs * 0.2;
  const arms = [];
  for (const d of DIRS) if (mask & d.bit) arms.push(d);
  const stroke = (width, color, glow) => {
    ctx.lineCap = "butt";
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (glow) { ctx.shadowColor = color; ctx.shadowBlur = cs * 0.25; } else { ctx.shadowBlur = 0; }
    for (const d of arms) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + d.dx * cs * 0.5, cy + d.dy * cs * 0.5);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, width / 2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.shadowBlur = 0;
  };
  stroke(wOuter + cs * 0.06, "#3a1f12", false);
  stroke(wOuter, opt.decoy ? "#8a5232" : "#d4743b", false);
  // brass highlight
  ctx.save();
  ctx.globalAlpha = 0.35;
  stroke(wOuter * 0.28, "#f3c08f", false);
  ctx.restore();
  if (opt.steam > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, opt.steam);
    stroke(wInner, "#6ee7f5", true);
    ctx.restore();
  } else {
    stroke(wInner * 0.55, "#5a2f1a", false);
  }
  // flanges at the ends
  ctx.fillStyle = "#b08d57";
  for (const d of arms) {
    const ex = cx + d.dx * cs * 0.47;
    const ey = cy + d.dy * cs * 0.47;
    ctx.save();
    ctx.translate(ex, ey);
    if (d.dx !== 0) ctx.rotate(Math.PI / 2);
    ctx.fillRect(-wOuter * 0.72, -cs * 0.035, wOuter * 1.44, cs * 0.07);
    ctx.restore();
  }
}

function drawBoard(now) {
  fitCanvas(board);
  const ctx = bctx;
  const lvl = state.level;
  const W = board.width, H = board.height;
  ctx.clearRect(0, 0, W, H);
  // cast-iron backplate
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#1b1613");
  bg.addColorStop(1, "#0e0b0a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const g = layout();
  const { cs, ox, oy } = g;

  for (let y = 0; y < lvl.h; y++) {
    for (let x = 0; x < lvl.w; x++) {
      const c = state.cells[y * lvl.w + x];
      const px = ox + x * cs, py = oy + y * cs;
      ctx.fillStyle = (x + y) % 2 ? "#1d1815" : "#211b17";
      ctx.fillRect(px + 1, py + 1, cs - 2, cs - 2);
      ctx.strokeStyle = "rgba(176,141,87,0.18)";
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 1.5, py + 1.5, cs - 3, cs - 3);
      // corner rivets
      ctx.fillStyle = "#5b4836";
      for (const [rx, ry] of [[5, 5], [cs - 5, 5], [5, cs - 5], [cs - 5, cs - 5]]) {
        ctx.beginPath();
        ctx.arc(px + rx, py + ry, Math.max(1.2, cs * 0.018), 0, Math.PI * 2);
        ctx.fill();
      }
      const cx = px + cs / 2, cy = py + cs / 2;
      const k = x + "," + y;
      const steamed = state.steamSet.has(k) && state.phase !== "setup";
      if (!c.piece) {
        // empty socket
        ctx.strokeStyle = c.role === "socket" ? "rgba(212,116,59,0.75)" : "rgba(176,141,87,0.25)";
        ctx.setLineDash([cs * 0.08, cs * 0.06]);
        ctx.lineWidth = Math.max(1, cs * 0.02);
        ctx.strokeRect(px + cs * 0.2, py + cs * 0.2, cs * 0.6, cs * 0.6);
        ctx.setLineDash([]);
        if (c.role === "socket") {
          ctx.fillStyle = "rgba(212,116,59,0.55)";
          ctx.font = Math.floor(cs * 0.16) + "px ui-monospace, monospace";
          ctx.textAlign = "center";
          ctx.fillText("SOCKET", cx, cy + cs * 0.05);
        }
        continue;
      }
      const mask = cellMask(c);
      if (c.role === "inlet") {
        ctx.fillStyle = "#3a2a1e";
        ctx.beginPath();
        ctx.arc(cx, cy, cs * 0.36, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#b08d57";
        ctx.lineWidth = cs * 0.04;
        ctx.stroke();
      }
      if (c.role === "turbine") {
        ctx.fillStyle = "#2a2f33";
        ctx.beginPath();
        ctx.arc(cx, cy, cs * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = steamed ? "#6ee7f5" : "#8d99a6";
        ctx.lineWidth = cs * 0.045;
        ctx.stroke();
      }
      drawPipeSegment(ctx, cx, cy, cs, mask, { steam: steamed ? 1 : 0, decoy: c.role === "decoy" });
      if (c.role === "inlet") {
        // valve wheel
        ctx.save();
        ctx.translate(cx, cy);
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = cs * 0.045;
        ctx.beginPath();
        ctx.arc(0, 0, cs * 0.2, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 4; i++) {
          ctx.rotate(Math.PI / 2 + (state.phase !== "setup" ? now / 900 : 0) * 0.2);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(cs * 0.2, 0);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (c.role === "turbine") {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(steamed ? now / 180 : 0);
        ctx.fillStyle = steamed ? "#6ee7f5" : "#aab4bd";
        for (let i = 0; i < 6; i++) {
          ctx.rotate(Math.PI / 3);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(cs * 0.2, -cs * 0.06);
          ctx.lineTo(cs * 0.22, cs * 0.03);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
        ctx.fillStyle = "rgba(16,13,11,0.85)";
        ctx.fillRect(cx - cs * 0.3, py + cs * 0.86, cs * 0.6, cs * 0.13);
        ctx.fillStyle = "#f1e4d2";
        ctx.font = "bold " + Math.floor(cs * 0.11) + "px ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.fillText("TURBINE", cx, py + cs * 0.955);
      }
      if (c.role === "gauge") {
        const r = cs * 0.15;
        ctx.fillStyle = "#efe3cc";
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#b08d57";
        ctx.lineWidth = cs * 0.03;
        ctx.stroke();
        ctx.strokeStyle = steamed ? "#0e7490" : "#ef4444";
        ctx.lineWidth = cs * 0.02;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        const ang = steamed ? -0.6 : -2.4;
        ctx.lineTo(cx + Math.cos(ang) * r * 0.8, cy + Math.sin(ang) * r * 0.8);
        ctx.stroke();
      }
    }
  }
  // cursor
  ctx.strokeStyle = "rgba(110,231,245,0.8)";
  ctx.lineWidth = 2;
  ctx.strokeRect(ox + state.cursor.x * cs + 3, oy + state.cursor.y * cs + 3, cs - 6, cs - 6);
  if (state.hint) {
    ctx.strokeStyle = "#f5d38a";
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(ox + state.hint.x * cs + 5, oy + state.hint.y * cs + 5, cs - 10, cs - 10);
    ctx.setLineDash([]);
  }
  if (state.leakAt && state.phase === "burst") {
    const lx = ox + (state.leakAt.x + 0.5) * cs;
    const ly = oy + (state.leakAt.y + 0.5) * cs;
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(lx, ly, cs * 0.46, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const p of state.particles) {
    p.x += p.vx;
    p.y += p.vy;
    p.life -= 0.012;
    ctx.fillStyle = "rgba(238,244,246," + Math.max(0, p.life * 0.6) + ")";
    ctx.beginPath();
    ctx.arc(ox + (p.x + 0.5) * cs, oy + (p.y + 0.5) * cs, cs * 0.12 * (1.4 - p.life), 0, Math.PI * 2);
    ctx.fill();
  }
  state.particles = state.particles.filter((p) => p.life > 0);
}

function drawDial(now) {
  fitCanvas(dial);
  const ctx = dctx;
  const W = dial.width, H = dial.height;
  ctx.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H * 0.56, r = Math.min(W, H) * 0.42;
  // brass bezel
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.08, 0, Math.PI * 2);
  const bez = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  bez.addColorStop(0, "#e2c48a");
  bez.addColorStop(0.5, "#8a6a3c");
  bez.addColorStop(1, "#d8b878");
  ctx.fillStyle = bez;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#efe6d2";
  ctx.fill();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  // red danger arc
  ctx.strokeStyle = "#ef4444";
  ctx.lineWidth = r * 0.08;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.84, a0 + (a1 - a0) * 0.78, a1);
  ctx.stroke();
  ctx.fillStyle = "#2a211b";
  ctx.font = Math.floor(r * 0.11) + "px ui-monospace, monospace";
  ctx.textAlign = "center";
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (a1 - a0) * (i / 10);
    const x1 = cx + Math.cos(a) * r * 0.78, y1 = cy + Math.sin(a) * r * 0.78;
    const x2 = cx + Math.cos(a) * r * 0.66, y2 = cy + Math.sin(a) * r * 0.66;
    ctx.strokeStyle = i >= 8 ? "#ef4444" : "#2a211b";
    ctx.lineWidth = r * 0.025;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.fillStyle = i >= 8 ? "#b91c1c" : "#2a211b";
    ctx.fillText(String(i * 30), cx + Math.cos(a) * r * 0.52, cy + Math.sin(a) * r * 0.52 + r * 0.04);
  }
  ctx.fillStyle = "#5a4634";
  ctx.font = Math.floor(r * 0.1) + "px ui-monospace, monospace";
  ctx.fillText("PSI", cx, cy + r * 0.42);
  // pressure value
  const flow = state.flow;
  let psi = 0;
  if (state.phase === "setup") psi = 12;
  else {
    const total = Math.max(1, flow.visited.length);
    psi = 30 + 240 * (state.steamSet.size / total);
    if (state.phase === "burst") psi = 300;
    if (state.stallSince) psi = 270 + Math.sin(now / 80) * 12;
    if (state.phase === "won") psi = 180;
  }
  const jitter = state.phase === "running" ? Math.sin(now / 90) * 1.5 : 0;
  const frac = Math.max(0, Math.min(1, (psi + jitter) / 300));
  const a = a0 + (a1 - a0) * frac;
  ctx.strokeStyle = state.phase === "burst" ? "#ef4444" : "#1c1512";
  ctx.lineWidth = r * 0.035;
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(a) * r * 0.15, cy - Math.sin(a) * r * 0.15);
  ctx.lineTo(cx + Math.cos(a) * r * 0.72, cy + Math.sin(a) * r * 0.72);
  ctx.stroke();
  ctx.fillStyle = "#b08d57";
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.07, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2a211b";
  ctx.font = "bold " + Math.floor(r * 0.14) + "px ui-monospace, monospace";
  ctx.fillText(Math.round(psi) + "", cx, cy + r * 0.66);
}

function drawQueuePiece(ctx, x, y, s, piece) {
  const masks = { straight: 5, elbow: 3, tee: 14, cross: 15, stub: 1 };
  ctx.save();
  ctx.fillStyle = "#15110e";
  ctx.fillRect(x, y, s, s);
  ctx.strokeStyle = "#5a4634";
  ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
  drawPipeSegment(ctx, x + s / 2, y + s / 2, s, masks[piece] || 5, { steam: 0 });
  ctx.restore();
}

function drawQueue() {
  fitCanvas(queueCanvas);
  const ctx = qctx;
  const W = queueCanvas.width, H = queueCanvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#100d0b";
  ctx.fillRect(0, 0, W, H);
  const n = 4;
  const s = Math.min(H * 0.86, W / n - 6);
  const top = (H - s) / 2;
  for (let i = 0; i < n; i++) {
    const x = 6 + i * (s + 6);
    const q = state.queue[i];
    if (q) drawQueuePiece(ctx, x, top, s, q.piece);
    else {
      ctx.strokeStyle = "#3d3026";
      ctx.strokeRect(x, top, s, s);
      if (i === 0) {
        ctx.fillStyle = "#8a7256";
        ctx.font = Math.floor(s * 0.16) + "px ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.fillText("CLEAR", x + s / 2, top + s * 0.56);
      }
    }
    if (i === 0 && q) {
      ctx.strokeStyle = "#6ee7f5";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, top, s, s);
    }
  }
}

function updateStats() {
  const lvl = state.level;
  const flow = state.flow;
  const steamedTurbines = lvl.turbines.filter((t) => state.steamSet.has(t.x + "," + t.y)).length;
  const steamedGauges = lvl.gauges.filter((gq) => state.steamSet.has(gq.x + "," + gq.y)).length;
  $("stat-turbines").textContent = (state.phase === "won" ? flow.reachedTurbines : steamedTurbines) + "/" + lvl.turbines.length;
  $("stat-gauges").textContent = (state.phase === "won" ? flow.gaugesReached : steamedGauges) + "/" + lvl.gauges.length;
  $("stat-loops").textContent = String(flow.loops);
  $("stat-moves").textContent = String(state.actions.length);
  const sc = state.lastScore;
  $("stat-score").textContent = sc ? String(sc.score) : String(flow.filled * 40);
  const stars = sc && state.phase === "won" ? sc.stars : 0;
  $("stat-stars").textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
  if (state.phase === "setup") $("steam-readout").textContent = "STEAM HELD";
}

function frame(now) {
  if (state.level) {
    steamTick(now);
    drawBoard(now);
    drawDial(now);
    drawQueue();
    updateStats();
  }
  requestAnimationFrame(frame);
}

// Solve helper used by smoke test and captures: applies the stored construction solution via legal actions.
function solveWithActions() {
  const lvl = state.level;
  loadLevel();
  const acts = [];
  for (const [k, s] of Object.entries(lvl.solution.rotations)) {
    const [x, y] = k.split(",").map(Number);
    const c = state.cells[y * lvl.w + x];
    if (!c.piece || c.fixed) continue;
    let guard = 0;
    while (cellMask(c) !== cellMask({ piece: c.piece, rot: s.rot }) && guard < 4) {
      act(x, y);
      acts.push({ type: "rotate", x, y });
      guard++;
    }
  }
  for (const p of lvl.solution.placements) {
    // dump? placements are in queue order and target sockets
    const c = state.cells[p.y * lvl.w + p.x];
    if (!c.piece) {
      act(p.x, p.y);
      acts.push({ type: "place", x: p.x, y: p.y });
    }
    const placed = state.cells[p.y * lvl.w + p.x];
    let guard = 0;
    while (cellMask(placed) !== cellMask({ piece: placed.piece, rot: p.rot }) && guard < 4) {
      act(p.x, p.y);
      acts.push({ type: "rotate", x: p.x, y: p.y });
      guard++;
    }
  }
  updateFlow();
  return { solved: state.flow.solved, actions: state.actions.length };
}

window.__PIPESURGE__ = { state, loadLevel, solveWithActions, openValve, act };
window.__FORGE_SMOKE__ = async () => {
  const r = solveWithActions();
  const check = verifyLevelSolution(state.level);
  return { ok: r.solved && check.ok, solved: r.solved, actions: r.actions, turbines: state.level.turbines.length, verified: check.ok };
};

await loadProgress();
loadLevel();
requestAnimationFrame(frame);

// Optional web-portal ad hooks (AdBridge). Every call is a safe no-op when window.AdBridge is absent.
function portalGameplayStart() {
  try { window.AdBridge?.gameplayStart?.(); } catch { /* portal SDK optional */ }
}
function portalGameplayEnd() {
  try { window.AdBridge?.gameplayStop?.(); } catch { /* portal SDK optional */ }
  try {
    const pending = window.AdBridge?.requestMidroll?.();
    if (pending && typeof pending.catch === "function") pending.catch(() => {});
  } catch { /* portal SDK optional */ }
}

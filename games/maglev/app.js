// MagLev client — polarity-flip inertia speedrunner.
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  CAMPAIGN, DT, POD_R, WALL, FLIP_COOLDOWN, START_POLE,
  createRun, stepRun, forces, simulate, scoreRun, starsFor, buildShareCard,
  getCampaignTrack, getDailyTrack, getEndlessTrack, utcDateKey
} from "./shared/physics.mjs";

const NORTH = "#2589ff";
const SOUTH = "#ff3355";
const SILVER = "#dce3ec";
const poleColor = (p) => (p > 0 ? NORTH : SOUTH);
const poleName = (p) => (p > 0 ? "NORTH" : "SOUTH");

const $ = (id) => document.getElementById(id);
const canvas = $("tunnel");
const ctx = canvas.getContext("2d");
const speedo = $("speedo");
const sctx = speedo.getContext("2d");
const trace = $("trace");
const tctx = trace.getContext("2d");

const audio = createAudioEngine({ storageKey: "maglev_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

// ---------- procedural flux audio ----------
const flux = {
  ctx: null, osc: null, osc2: null, gain: null, filter: null,
  ensure() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.osc = this.ctx.createOscillator();
    this.osc2 = this.ctx.createOscillator();
    this.filter = this.ctx.createBiquadFilter();
    this.gain = this.ctx.createGain();
    this.osc.type = "sawtooth";
    this.osc2.type = "sine";
    this.osc.frequency.value = 55;
    this.osc2.frequency.value = 110;
    this.filter.type = "lowpass";
    this.filter.frequency.value = 320;
    this.filter.Q.value = 4;
    this.gain.gain.value = 0;
    this.osc.connect(this.filter);
    this.osc2.connect(this.filter);
    this.filter.connect(this.gain);
    this.gain.connect(this.ctx.destination);
    this.osc.start();
    this.osc2.start();
  },
  update(speed, running) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const f = 48 + speed * 2.6;
    this.osc.frequency.setTargetAtTime(f, now, 0.08);
    this.osc2.frequency.setTargetAtTime(f * 2.01, now, 0.08);
    this.filter.frequency.setTargetAtTime(220 + speed * 22, now, 0.1);
    const target = audio.isMuted() || !running ? 0 : 0.045 + Math.min(0.05, speed / 600);
    this.gain.gain.setTargetAtTime(target, now, 0.12);
  },
  tone(freq, end, dur, type, vol) {
    if (audio.isMuted()) return;
    this.ensure();
    if (!this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, now);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, end), now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(now); o.stop(now + dur + 0.02);
  },
  zap(pole) { this.tone(pole > 0 ? 1400 : 900, pole > 0 ? 420 : 260, 0.13, "square", 0.07); },
  chime() { this.tone(880, 1760, 0.32, "sine", 0.09); setTimeout(() => this.tone(1320, 1980, 0.28, "triangle", 0.05), 60); },
  sling() { this.tone(300, 1200, 0.25, "sawtooth", 0.05); },
  crash() { this.tone(180, 40, 0.5, "sawtooth", 0.12); }
};

// ---------- persistence ----------
const LS_KEY = "maglev_progress_v1";
function loadLocal() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch { return {}; }
}
function saveLocal(p) { try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch {} }
const local = Object.assign({ levels: {}, daily: {}, endlessBest: 0, endlessSector: 1 }, loadLocal());

const state = {
  mode: "campaign",
  trackId: 1,
  round: Math.max(1, local.endlessSector || 1),
  seed: "hyperloop",
  date: utcDateKey(),
  track: null,
  run: null,
  phase: "ready", // ready | running | done
  flips: [],
  pendingFlip: false,
  revision: 0,
  serverLevels: {},
  hint: null,
  hintUntil: 0,
  acc: 0,
  lastTs: 0,
  trail: [],
  fluxHist: [],
  events: [],
  shareCard: null,
  result: null,
  timeScale: 1
};

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { res, data };
  } catch {
    return { res: null, data: null };
  }
}

function localTrack() {
  if (state.mode === "daily") return getDailyTrack(state.date);
  if (state.mode === "endless") return getEndlessTrack(state.round, state.seed);
  return getCampaignTrack(state.trackId);
}

async function loadTrack() {
  const q = new URLSearchParams({ mode: state.mode, id: String(state.trackId), date: state.date, round: String(state.round), seed: state.seed });
  const { data } = await api("/api/track?" + q.toString());
  let track = data && data.track && Array.isArray(data.track.features) ? data.track : null;
  if (!track) track = localTrack();
  if (!track.solution) {
    const lt = localTrack();
    track.solution = lt.solution;
  }
  state.track = track;
  resetRun();
  renderPanels();
}

function resetRun() {
  state.run = createRun(state.track, START_POLE);
  state.phase = "ready";
  state.flips = [];
  state.pendingFlip = false;
  state.trail = [];
  state.fluxHist = [];
  state.result = null;
  state.acc = 0;
  $("banner").hidden = true;
  setStatus("RIG ARMED · TAP / SPACE TO LAUNCH AND FLIP POLARITY");
  updateHud();
}

function setStatus(s) { $("status-line").textContent = s; }

function launch() {
  if (state.phase === "done") resetRun();
  if (state.phase === "ready") {
    state.phase = "running";
    flux.ensure();
    setStatus("RUN LIVE · FLIP POLARITY TO RIDE THE FLUX");
  }
}

function requestFlip() {
  audio.unlock();
  flux.ensure();
  if (flux.ctx && flux.ctx.state === "suspended") flux.ctx.resume().catch(() => {});
  if (state.phase !== "running") { launch(); return; }
  state.pendingFlip = true;
}

function starsGlyph(n) { return "★".repeat(n) + "☆".repeat(3 - n); }

function bestFor(key) {
  const s = state.serverLevels[key];
  const l = local.levels[key];
  const times = [s && s.bestTimeMs, l && l.bestTimeMs].filter((v) => v > 0);
  const stars = Math.max(s ? s.stars : 0, l ? l.stars : 0);
  return { bestTimeMs: times.length ? Math.min(...times) : 0, stars };
}

function trackKey() {
  if (state.mode === "daily") return "daily:" + state.date;
  if (state.mode === "endless") return "endless:" + state.round;
  return "campaign:" + state.trackId;
}

function recordLocal(key, stars, timeMs, score) {
  const prev = local.levels[key] || { stars: 0, bestTimeMs: 0, bestScore: 0 };
  local.levels[key] = {
    stars: Math.max(prev.stars, stars),
    bestTimeMs: prev.bestTimeMs > 0 ? Math.min(prev.bestTimeMs, timeMs) : timeMs,
    bestScore: Math.max(prev.bestScore, score)
  };
  saveLocal(local);
}

async function finishRun() {
  const run = state.run;
  const track = state.track;
  const res = {
    finished: run.finished, alive: run.alive, crash: run.crash, time: run.t, x: run.x,
    boosts: run.boosts, gates: run.gates, slingshots: run.slingshots, flips: run.flips, state: run
  };
  const scoring = scoreRun(track, res);
  state.result = { res, scoring };
  state.phase = "done";
  const key = trackKey();
  if (run.finished) {
    recordLocal(key, scoring.stars, Math.round(run.t * 1000), scoring.score);
    if (state.mode === "daily") {
      state.shareCard = buildShareCard(state.date, track, res, scoring);
      local.daily[state.date] = { stars: scoring.stars, time: run.t };
      saveLocal(local);
    }
    if (state.mode === "endless") {
      local.endlessBest = Math.max(local.endlessBest || 0, scoring.score);
      local.endlessSector = Math.max(local.endlessSector || 1, state.round + 1);
      saveLocal(local);
    }
    flux.chime();
  } else {
    flux.crash();
  }
  showBanner();
  updateHud();
  renderPanels();

  const { res: r, data } = await api("/api/run/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedRevision: state.revision, mode: state.mode, trackId: state.trackId,
      date: state.date, round: state.round, seed: state.seed, flips: state.flips
    })
  });
  if (r && r.status === 409 && data && Number.isInteger(data.currentRevision)) {
    state.revision = data.currentRevision;
    return finishSubmitRetry();
  }
  if (data && Number.isInteger(data.revision)) state.revision = data.revision;
  if (data && data.shareCard) state.shareCard = data.shareCard;
  if (data && data.state && Array.isArray(data.state.levels)) ingestLevels(data.state.levels);
  $("revision-pill").textContent = "REV " + state.revision;
  renderPanels();
}

async function finishSubmitRetry() {
  const { data } = await api("/api/run/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedRevision: state.revision, mode: state.mode, trackId: state.trackId,
      date: state.date, round: state.round, seed: state.seed, flips: state.flips
    })
  });
  if (data && Number.isInteger(data.revision)) state.revision = data.revision;
  if (data && data.shareCard) state.shareCard = data.shareCard;
  if (data && data.state && Array.isArray(data.state.levels)) ingestLevels(data.state.levels);
  $("revision-pill").textContent = "REV " + state.revision;
  renderPanels();
}

function ingestLevels(levels) {
  for (const l of levels) state.serverLevels[l.levelId] = l;
}

function showBanner() {
  const b = $("banner");
  const { res, scoring } = state.result;
  b.hidden = false;
  if (res.finished) {
    b.innerHTML = "<strong>" + starsGlyph(scoring.stars) + "</strong><span>FINISH " + res.time.toFixed(2) + "s · PAR " + state.track.par.toFixed(2) + "s · " + scoring.score + " PTS</span><span>" +
      (state.mode === "endless" ? "TAP TO ENTER NEXT SECTOR" : "TAP RESTART TO RUN AGAIN") + "</span>";
    setStatus("RUN CERTIFIED · " + res.slingshots + " SLINGSHOTS · " + res.gates + " GATES · " + res.flips + " FLIPS");
  } else {
    const why = { wall: "HULL STRUCK THE TUNNEL WALL", coil: "HULL COLLIDED WITH A BOOST COIL", hazard: "HULL HIT A WALL HAZARD", gate: "HULL CLIPPED A GATE POST" }[res.crash] || "RUN ABORTED";
    b.innerHTML = "<strong>DERAILED</strong><span>" + why + " AT " + Math.round((res.x / state.track.length) * 100) + "%</span><span>TAP RESTART OR FLIP TO RETRY</span>";
    setStatus("DERAIL · " + why);
  }
}

// ---------- simulation ----------
function tick() {
  const run = state.run;
  const before = { slingshots: run.slingshots, gates: run.gates, pole: run.pole };
  let flip = false;
  if (state.pendingFlip) {
    state.pendingFlip = false;
    if (run.tick - run.lastFlip >= FLIP_COOLDOWN) {
      flip = true;
      state.flips.push(run.tick);
    }
  }
  stepRun(state.track, run, flip);
  if (flip) flux.zap(run.pole);
  if (run.slingshots > before.slingshots) { flux.sling(); pulse("SLINGSHOT BOOST"); }
  if (run.gates > before.gates) { flux.chime(); pulse("SPEED GATE"); }
  state.trail.push({ x: run.x, y: run.y, pole: run.pole });
  if (state.trail.length > 90) state.trail.shift();
  const f = forces(state.track, run);
  state.fluxHist.push(f.ay);
  if (state.fluxHist.length > 120) state.fluxHist.shift();
  if (!run.alive || run.finished) finishRun();
}

function pulse(msg) {
  $("flux-line").textContent = msg + " · " + Math.round(state.run.vx * 12) + " KM/H";
}

function frame(ts) {
  if (!state.lastTs) state.lastTs = ts;
  let dt = Math.min(0.1, (ts - state.lastTs) / 1000);
  state.lastTs = ts;
  if (state.phase === "running") {
    state.acc += dt * state.timeScale;
    let guard = 0;
    while (state.acc >= DT && state.phase === "running" && guard < 40) {
      tick();
      state.acc -= DT;
      guard++;
    }
  }
  draw();
  drawSpeedo();
  drawTrace();
  updateHud();
  flux.update(state.run ? state.run.vx : 0, state.phase === "running");
  requestAnimationFrame(frame);
}

// ---------- rendering ----------
function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}

function draw() {
  resizeCanvas();
  const W = canvas.width, H = canvas.height;
  const track = state.track, run = state.run;
  if (!track || !run) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#080a0e";
  ctx.fillRect(0, 0, W, H);

  // world mapping: tunnel height fills ~78% of canvas
  const halfH = H * 0.39;
  const scale = halfH / WALL; // px per world unit
  const portrait = H > W * 1.05;
  // Horizontal view window: ~46 world units on desktop, ~30 on portrait, so upcoming
  // coils, hazards and gates are readable before the pod reaches them.
  const viewUnits = portrait ? 30 : 46;
  const pxPerUnitX = (W * (portrait ? 0.7 : 0.72)) / viewUnits;
  const cy = H * 0.5;
  const podScreenX = W * (portrait ? 0.3 : 0.28);
  const camX = run.x;
  const sx = (x) => podScreenX + (x - camX) * pxPerUnitX;
  const sy = (y) => cy - y * scale;

  // wind-tunnel flow streaks
  const speed = run.vx;
  ctx.lineWidth = 1 * dpr;
  for (let i = 0; i < 26; i++) {
    const yy = ((i * 97) % 100) / 100;
    const y = H * 0.08 + yy * H * 0.84;
    const len = (30 + ((i * 53) % 70)) * dpr * (0.6 + speed / 30);
    const off = ((run.x * pxPerUnitX * (1.4 + (i % 3) * 0.3)) + i * 131) % (W + len);
    ctx.strokeStyle = "rgba(220,227,236," + (0.04 + (i % 4) * 0.015) + ")";
    ctx.beginPath();
    ctx.moveTo(W - off, y);
    ctx.lineTo(W - off + len, y);
    ctx.stroke();
  }

  // tunnel walls: brushed silver rails with measurement ticks
  const topY = sy(WALL), botY = sy(-WALL);
  const railGrad = ctx.createLinearGradient(0, topY - 14 * dpr, 0, topY);
  railGrad.addColorStop(0, "#5d6876"); railGrad.addColorStop(0.5, "#e3e9f0"); railGrad.addColorStop(1, "#7b8796");
  ctx.fillStyle = railGrad;
  ctx.fillRect(0, topY - 12 * dpr, W, 12 * dpr);
  const railGrad2 = ctx.createLinearGradient(0, botY, 0, botY + 14 * dpr);
  railGrad2.addColorStop(0, "#7b8796"); railGrad2.addColorStop(0.5, "#e3e9f0"); railGrad2.addColorStop(1, "#5d6876");
  ctx.fillStyle = railGrad2;
  ctx.fillRect(0, botY, W, 12 * dpr);
  ctx.fillStyle = "rgba(12,15,20,0.55)";
  const tickStep = 2;
  const firstTick = Math.floor((camX - podScreenX / pxPerUnitX) / tickStep) * tickStep;
  ctx.font = (9 * dpr) + "px " + "monospace";
  for (let x = firstTick; sx(x) < W + 20; x += tickStep) {
    const X = sx(x);
    const major = Math.round(x) % 10 === 0;
    ctx.fillRect(X, topY - (major ? 11 : 6) * dpr, 1 * dpr, (major ? 11 : 6) * dpr);
    ctx.fillRect(X, botY, 1 * dpr, (major ? 11 : 6) * dpr);
    if (major && x >= 0) {
      ctx.fillStyle = "rgba(220,227,236,0.55)";
      ctx.fillText(String(Math.round(x * 10)) + "m", X + 3 * dpr, botY + 10 * dpr);
      ctx.fillStyle = "rgba(12,15,20,0.55)";
    }
  }
  // center guideway
  ctx.strokeStyle = "rgba(220,227,236,0.12)";
  ctx.setLineDash([6 * dpr, 10 * dpr]);
  ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.stroke();
  ctx.setLineDash([]);

  // features
  for (const f of track.features) {
    const X = sx(f.x);
    if (X < -200 * dpr || X > W + 200 * dpr) continue;
    if (f.type === "coil") drawCoil(f, X, sy(f.y), scale, dpr, run);
    else if (f.type === "hazard") drawHazard(f, X, sy, scale, dpr, run);
    else drawGate(f, X, sy, scale, dpr, run, topY, botY);
  }

  // finish line
  const fx = sx(track.length);
  if (fx < W + 40) {
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = i % 2 ? "#0c0f14" : SILVER;
      ctx.fillRect(fx, topY + (i * (botY - topY)) / 16, 8 * dpr, (botY - topY) / 16);
      ctx.fillStyle = i % 2 ? SILVER : "#0c0f14";
      ctx.fillRect(fx + 8 * dpr, topY + (i * (botY - topY)) / 16, 8 * dpr, (botY - topY) / 16);
    }
  }

  // hint markers
  if (state.hint && performance.now() < state.hintUntil) {
    ctx.fillStyle = "rgba(255,181,71,0.9)";
    for (const t of state.hint) {
      const hx = hintX(t);
      if (hx == null) continue;
      const X = sx(hx);
      ctx.beginPath();
      ctx.moveTo(X, topY + 4 * dpr); ctx.lineTo(X - 6 * dpr, topY + 16 * dpr); ctx.lineTo(X + 6 * dpr, topY + 16 * dpr);
      ctx.closePath(); ctx.fill();
    }
  }

  // trail
  for (let i = 1; i < state.trail.length; i++) {
    const a = state.trail[i - 1], b = state.trail[i];
    ctx.strokeStyle = poleColor(b.pole);
    ctx.globalAlpha = (i / state.trail.length) * 0.75;
    ctx.lineWidth = (1.5 + 2.5 * (i / state.trail.length)) * dpr;
    ctx.beginPath(); ctx.moveTo(sx(a.x), sy(a.y)); ctx.lineTo(sx(b.x), sy(b.y)); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  drawPod(sx(run.x), sy(run.y), scale, dpr, run);

  // start overlay
  if (state.phase === "ready") {
    ctx.fillStyle = "rgba(8,10,14,0.35)";
    ctx.fillRect(0, topY, W, botY - topY);
    ctx.fillStyle = SILVER;
    ctx.textAlign = "center";
    ctx.font = "700 " + (Math.max(16, 22 * dpr)) + "px monospace";
    ctx.fillText("TAP / SPACE TO LAUNCH", W * 0.55, cy - H * 0.31);
    ctx.font = (Math.max(10, 12 * dpr)) + "px monospace";
    ctx.fillStyle = "rgba(220,227,236,0.75)";
    ctx.fillText("OPPOSITE POLES PULL · MATCHING POLES PUSH", W * 0.55, cy - H * 0.31 + 24 * dpr);
    ctx.textAlign = "left";
  }
}

function hintX(tick) {
  // approximate x at tick from solution replay (cached)
  if (!state.hintMap) return null;
  return state.hintMap[tick];
}

function drawFieldArcs(X, Y, scale, dpr, pole, strength, dirToPod) {
  const col = poleColor(pole);
  ctx.save();
  for (let k = 1; k <= 3; k++) {
    const r = (0.2 + k * 0.13) * scale * (0.8 + strength * 0.4);
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.42 / k + 0.08;
    ctx.lineWidth = 1.4 * dpr;
    ctx.setLineDash([5 * dpr, 5 * dpr]);
    ctx.lineDashOffset = -(performance.now() / (dirToPod ? 18 : -18)) * dpr;
    ctx.beginPath();
    ctx.ellipse(X, Y, r * 1.35, r * 0.8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  ctx.setLineDash([]);
}

function drawCoil(f, X, Y, scale, dpr, run) {
  const near = Math.abs(run.x - f.x) < 9;
  drawFieldArcs(X, Y, scale, dpr, f.pole, near ? 1 : 0.3, run.pole !== f.pole);
  const r = f.r * scale;
  // coil body: stacked windings
  ctx.save();
  ctx.translate(X, Y);
  const g = ctx.createLinearGradient(-r, 0, r, 0);
  g.addColorStop(0, "#6c7886"); g.addColorStop(0.5, "#e6ecf3"); g.addColorStop(1, "#59636f");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = poleColor(f.pole);
  ctx.lineWidth = 3 * dpr;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "#0c0f14";
  ctx.beginPath(); ctx.arc(0, 0, r * 0.46, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = poleColor(f.pole);
  ctx.font = "700 " + Math.max(9, r * 0.7) + "px monospace";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(f.pole > 0 ? "N" : "S", 0, 1);
  // winding ticks
  ctx.strokeStyle = "rgba(12,15,20,0.6)";
  ctx.lineWidth = 1 * dpr;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.stroke();
  }
  ctx.restore();
  // pylon to nearest wall
  ctx.strokeStyle = "rgba(220,227,236,0.35)";
  ctx.lineWidth = 2 * dpr;
  ctx.beginPath();
  if (f.y > 0) { ctx.moveTo(X, Y - r); ctx.lineTo(X, Y - (WALL - f.y) * scale - r + (WALL - f.y) * scale); }
  ctx.stroke();
}

function drawHazard(f, X, sy, scale, dpr, run) {
  const col = poleColor(f.pole);
  const baseY = sy(f.side * WALL);
  const tipY = sy(f.side * (WALL - f.r));
  const w = f.r * 1.6 * scale;
  drawFieldArcs(X, sy(f.side * (WALL - f.r * 0.5)), scale * 0.8, dpr, f.pole, 0.6, run.pole !== f.pole);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(X - w / 2, baseY);
  ctx.lineTo(X - w * 0.18, tipY + f.side * 0);
  ctx.lineTo(X, tipY - f.side * f.r * 0.25 * scale);
  ctx.lineTo(X + w * 0.18, tipY);
  ctx.lineTo(X + w / 2, baseY);
  ctx.closePath();
  const g = ctx.createLinearGradient(X - w / 2, 0, X + w / 2, 0);
  g.addColorStop(0, "#4c5663"); g.addColorStop(0.5, "#d7dee7"); g.addColorStop(1, "#4c5663");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = col;
  ctx.lineWidth = 2.5 * dpr;
  ctx.stroke();
  // hazard stripes
  ctx.clip();
  ctx.strokeStyle = "rgba(12,15,20,0.55)";
  ctx.lineWidth = 3 * dpr;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath(); ctx.moveTo(X + i * 8 * dpr - 20 * dpr, baseY); ctx.lineTo(X + i * 8 * dpr + 20 * dpr, tipY); ctx.stroke();
  }
  ctx.restore();
  // Pole badge floats just past the hazard tip, inside the tunnel, clear of the rails.
  const badgeY = tipY - f.side * 11 * dpr;
  ctx.beginPath();
  ctx.arc(X, badgeY, 8 * dpr, 0, Math.PI * 2);
  ctx.fillStyle = "#0c0f14";
  ctx.fill();
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.5 * dpr;
  ctx.stroke();
  ctx.fillStyle = col;
  ctx.font = "700 " + (10 * dpr) + "px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(f.pole > 0 ? "N" : "S", X, badgeY + 0.5 * dpr);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

function drawGate(f, X, sy, scale, dpr, run, topY, botY) {
  const col = poleColor(f.pole);
  const top = f.gapC + f.gapH / 2, bot = f.gapC - f.gapH / 2;
  const w = 12 * dpr;
  const postGrad = ctx.createLinearGradient(X - w, 0, X + w, 0);
  postGrad.addColorStop(0, "#59636f"); postGrad.addColorStop(0.5, "#e6ecf3"); postGrad.addColorStop(1, "#59636f");
  ctx.fillStyle = postGrad;
  ctx.fillRect(X - w / 2, topY, w, sy(top) - topY);
  ctx.fillRect(X - w / 2, sy(bot), w, botY - sy(bot));
  ctx.fillStyle = col;
  ctx.fillRect(X - w / 2, sy(top) - 6 * dpr, w, 6 * dpr);
  ctx.fillRect(X - w / 2, sy(bot), w, 6 * dpr);
  // sonic gate membrane
  const passed = state.run.passed[f.id];
  ctx.strokeStyle = passed ? "rgba(220,227,236,0.25)" : col;
  ctx.globalAlpha = passed ? 0.4 : 0.85;
  ctx.lineWidth = 2 * dpr;
  ctx.setLineDash([4 * dpr, 4 * dpr]);
  ctx.beginPath(); ctx.moveTo(X, sy(top)); ctx.lineTo(X, sy(bot)); ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.fillStyle = col;
  ctx.font = "700 " + (10 * dpr) + "px monospace";
  ctx.textAlign = "center";
  ctx.fillText((f.pole > 0 ? "N" : "S") + " GATE", X, topY - 16 * dpr > 10 ? topY - 4 * dpr : topY + 10 * dpr);
  ctx.textAlign = "left";
}

function drawPod(X, Y, scale, dpr, run) {
  const col = poleColor(run.pole);
  const L = 0.62 * scale, Hh = POD_R * 2 * scale;
  ctx.save();
  ctx.translate(X, Y);
  const tilt = Math.max(-0.35, Math.min(0.35, -run.vy / 18));
  ctx.rotate(tilt);
  // speed streaks behind
  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1.5 * dpr;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath(); ctx.moveTo(-L * 0.5, i * Hh * 0.3); ctx.lineTo(-L * (0.9 + run.vx / 30), i * Hh * 0.3); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // hull
  ctx.beginPath();
  ctx.moveTo(L * 0.55, 0);
  ctx.quadraticCurveTo(L * 0.3, -Hh * 0.55, -L * 0.1, -Hh * 0.5);
  ctx.lineTo(-L * 0.45, -Hh * 0.42);
  ctx.lineTo(-L * 0.5, 0);
  ctx.lineTo(-L * 0.45, Hh * 0.42);
  ctx.lineTo(-L * 0.1, Hh * 0.5);
  ctx.quadraticCurveTo(L * 0.3, Hh * 0.55, L * 0.55, 0);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -Hh / 2, 0, Hh / 2);
  g.addColorStop(0, "#f4f7fa"); g.addColorStop(0.45, "#c3ccd8"); g.addColorStop(1, "#6d7886");
  ctx.fillStyle = g;
  ctx.shadowColor = col; ctx.shadowBlur = 18 * dpr;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = col;
  ctx.lineWidth = 2.5 * dpr;
  ctx.stroke();
  // polarity band
  ctx.fillStyle = col;
  ctx.fillRect(-L * 0.3, -Hh * 0.18, L * 0.42, Hh * 0.36);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 " + Math.max(8, Hh * 0.34) + "px monospace";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(run.pole > 0 ? "N" : "S", -L * 0.09, 0);
  // canopy
  ctx.fillStyle = "#0c0f14";
  ctx.beginPath(); ctx.ellipse(L * 0.2, -Hh * 0.08, L * 0.12, Hh * 0.18, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawSpeedo() {
  const W = speedo.width, H = speedo.height;
  sctx.clearRect(0, 0, W, H);
  sctx.fillStyle = "#080b0f"; sctx.fillRect(0, 0, W, H);
  const cx = W / 2, cy = H * 0.86, R = W * 0.4;
  const kmh = state.run ? state.run.vx * 12 : 0;
  const max = 420;
  const a0 = Math.PI * 1.0, a1 = Math.PI * 2.0;
  sctx.lineWidth = 8;
  sctx.strokeStyle = "#1c2430";
  sctx.beginPath(); sctx.arc(cx, cy, R, a0, a1); sctx.stroke();
  const frac = Math.max(0, Math.min(1, kmh / max));
  sctx.strokeStyle = state.run ? poleColor(state.run.pole) : NORTH;
  sctx.beginPath(); sctx.arc(cx, cy, R, a0, a0 + (a1 - a0) * frac); sctx.stroke();
  sctx.fillStyle = "#8d99a8";
  sctx.font = "9px monospace";
  sctx.textAlign = "center";
  for (let v = 0; v <= max; v += 60) {
    const a = a0 + (a1 - a0) * (v / max);
    const x1 = cx + Math.cos(a) * (R - 8), y1 = cy + Math.sin(a) * (R - 8);
    const x2 = cx + Math.cos(a) * (R + 6), y2 = cy + Math.sin(a) * (R + 6);
    sctx.strokeStyle = "#8d99a8"; sctx.lineWidth = 1;
    sctx.beginPath(); sctx.moveTo(x1, y1); sctx.lineTo(x2, y2); sctx.stroke();
    sctx.fillText(String(v), cx + Math.cos(a) * (R - 20), cy + Math.sin(a) * (R - 20) + 3);
  }
  const an = a0 + (a1 - a0) * frac;
  sctx.strokeStyle = SILVER; sctx.lineWidth = 2;
  sctx.beginPath(); sctx.moveTo(cx, cy); sctx.lineTo(cx + Math.cos(an) * (R - 12), cy + Math.sin(an) * (R - 12)); sctx.stroke();
  sctx.fillStyle = SILVER;
  sctx.font = "700 26px monospace";
  sctx.fillText(String(Math.round(kmh)), cx, cy - 22);
  sctx.font = "9px monospace";
  sctx.fillStyle = "#8d99a8";
  sctx.fillText("KM/H", cx, cy - 8);
}

function drawTrace() {
  const W = trace.width, H = trace.height;
  tctx.clearRect(0, 0, W, H);
  tctx.fillStyle = "#080b0f"; tctx.fillRect(0, 0, W, H);
  tctx.strokeStyle = "rgba(220,227,236,0.15)";
  tctx.beginPath(); tctx.moveTo(0, H / 2); tctx.lineTo(W, H / 2); tctx.stroke();
  const hist = state.fluxHist;
  if (hist.length < 2) return;
  tctx.lineWidth = 1.5;
  tctx.strokeStyle = state.run ? poleColor(state.run.pole) : NORTH;
  tctx.beginPath();
  hist.forEach((v, i) => {
    const x = (i / 119) * W;
    const y = H / 2 - Math.max(-1, Math.min(1, v / 30)) * (H / 2 - 4);
    if (i === 0) tctx.moveTo(x, y); else tctx.lineTo(x, y);
  });
  tctx.stroke();
}

function updateHud() {
  const run = state.run, track = state.track;
  if (!run || !track) return;
  $("stat-time").textContent = run.t.toFixed(2);
  $("stat-par").textContent = track.par.toFixed(2);
  $("stat-dist").textContent = Math.min(100, Math.round((run.x / track.length) * 100)) + "%";
  $("stat-sling").textContent = String(run.slingshots);
  $("stat-gates").textContent = String(run.gates);
  $("stat-flips").textContent = String(run.flips);
  const st = state.result ? state.result.scoring.stars : 0;
  $("stat-stars").textContent = starsGlyph(st);
  const best = bestFor(trackKey());
  $("stat-best").textContent = best.bestTimeMs ? (best.bestTimeMs / 1000).toFixed(2) + "s" : "—";
  const pr = $("pole-readout");
  pr.innerHTML = '<i class="sw ' + (run.pole > 0 ? "north" : "south") + '"></i>HULL ' + poleName(run.pole);
  const fb = $("btn-flip");
  fb.classList.toggle("north", run.pole > 0);
  fb.classList.toggle("south", run.pole < 0);
}

function renderPanels() {
  const list = $("track-list");
  list.innerHTML = "";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  list.hidden = state.mode !== "campaign";
  $("left-label").textContent = state.mode === "campaign" ? "TUNNELS" : state.mode === "daily" ? "DAILY" : "HYPERLOOP";
  if (state.mode === "campaign") {
    let prevStars = 3;
    CAMPAIGN.forEach((c) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      const best = bestFor("campaign:" + c.id);
      const locked = c.id > 1 && prevStars < 1 && false;
      b.className = (c.id === state.trackId ? "active " : "") + (locked ? "locked" : "");
      b.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span>' + c.name + '</span><span class="stars' + (best.stars > 0 ? ' earned' : '') + '">' + starsGlyph(best.stars) + "</span>";
      b.addEventListener("click", () => { state.trackId = c.id; loadTrack(); });
      li.appendChild(b);
      list.appendChild(li);
      prevStars = best.stars;
    });
  }
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date + " · UTC SEED";
    $("daily-streak").textContent = "STREAK " + (state.streak || 0);
    $("share-card").textContent = state.shareCard || (local.daily[state.date] ? "Today's run recorded. Finish again to refresh the card." : "Finish today's track to mint a polarity run card.");
  }
  if (state.mode === "endless") {
    $("endless-round").textContent = "SECTOR " + state.round;
    $("endless-best").textContent = "BEST " + (local.endlessBest || 0);
  }
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  const t = state.track;
  if (t) {
    $("track-name").textContent = t.name;
    $("track-brief").textContent = t.brief || (state.mode === "daily" ? "One UTC-seeded tunnel per day. Beat par for three stars and share your run card." : "Sector " + state.round + " · certified hyperloop density " + t.difficulty + ".");
    $("track-kicker").textContent = state.mode === "campaign"
      ? "TUNNEL " + String(state.trackId).padStart(2, "0") + " · CERTIFICATION"
      : state.mode === "daily" ? "DAILY TRACK · " + state.date : "ENDLESS HYPERLOOP · SECTOR " + state.round;
  }
}

// ---------- input ----------
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "ArrowUp" || e.key === "f" || e.key === "F") {
    e.preventDefault();
    if (state.phase === "done" && e.code === "Space") { requestFlip(); return; }
    requestFlip();
  } else if (e.key === "r" || e.key === "R") {
    resetRun();
  } else if (e.key === "m" || e.key === "M") {
    toggleMute();
  }
});
canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); requestFlip(); });
$("btn-flip").addEventListener("click", () => {
  if (state.phase === "done" && state.mode === "endless" && state.run.finished) {
    state.round += 1;
    loadTrack();
    return;
  }
  if (state.phase === "done") { resetRun(); return; }
  requestFlip();
});
$("btn-restart").addEventListener("click", () => resetRun());
$("btn-hint").addEventListener("click", () => {
  const sol = state.track && state.track.solution;
  if (!sol) return;
  // replay solution to map ticks to x positions
  const s = createRun(state.track);
  const set = new Set(sol);
  const map = {};
  while (s.alive && !s.finished && s.tick < 120 * 90) {
    if (set.has(s.tick)) map[s.tick] = s.x;
    stepRun(state.track, s, set.has(s.tick));
  }
  state.hintMap = map;
  state.hint = sol;
  state.hintUntil = performance.now() + 6000;
  setStatus("FLUX HINT · AMBER MARKERS SHOW CERTIFIED FLIP POINTS");
});

function toggleMute() {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
  flux.update(state.run ? state.run.vx : 0, state.phase === "running");
}
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
$("btn-mute").addEventListener("click", toggleMute);

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  state.shareCard = null;
  loadTrack();
}));

$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY RUN CARD"), 1200); } catch { $("share-card").textContent = text; }
});

async function boot() {
  const { data } = await api("/api/state?date=" + state.date);
  if (data && Number.isInteger(data.revision)) state.revision = data.revision;
  if (data && Array.isArray(data.levels)) ingestLevels(data.levels);
  if (data && data.streak) state.streak = data.streak.currentStreak || 0;
  if (data && Array.isArray(data.dailyRuns)) {
    const d = data.dailyRuns.find((r) => r.dateStr === state.date && r.shareGrid);
    if (d) state.shareCard = d.shareGrid;
  }
  $("revision-pill").textContent = "REV " + state.revision;
  await loadTrack();
  requestAnimationFrame(frame);
}
boot();

window.__MAGLEV__ = {
  state,
  loadTrack,
  resetRun,
  launch,
  flip: requestFlip,
  stepTicks(n) {
    if (state.phase === "ready") launch();
    for (let i = 0; i < n && state.phase === "running"; i++) tick();
    draw(); drawSpeedo(); drawTrace(); updateHud();
  },
  autopilotTo(fraction) {
    // replay certified solution until fraction of track, for captures
    const sol = state.track.solution || [];
    if (state.phase !== "running") launch();
    const target = state.track.length * fraction;
    let guard = 0;
    while (state.phase === "running" && state.run.x < target && guard < 20000) {
      if (sol.includes(state.run.tick)) state.pendingFlip = true;
      tick();
      guard++;
    }
    draw(); drawSpeedo(); drawTrace(); updateHud();
    return { x: state.run.x, phase: state.phase, pole: state.run.pole };
  }
};

window.__FORGE_SMOKE__ = async () => {
  const t = getCampaignTrack(1);
  const r = simulate(t, t.solution);
  return { ok: Boolean(state.track) && r.finished, campaignSolved: r.finished, mode: state.mode };
};

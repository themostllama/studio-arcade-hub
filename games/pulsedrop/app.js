import {
  COLS, ROWS, ORANGE, CYAN, BPM, BEAT_MS, SWEEP_MS,
  createGame, movePiece, rotatePiece, stepFall, hardDrop,
  scanCrossColumn, scanFinishSweep, detectRectangles, landingRow, emptyFlags, armMarks,
  getPatternChallenge, getDailySequence, PATTERN_SPECS, utcDateKey,
  buildDailyShareCard, patternStars
} from "./shared/pulse.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "pulsedrop_muted", masterGain: 0.55 });

const ORANGE_HEX = "#ff521b";
const CYAN_HEX = "#00d4ff";

const state = {
  mode: "pattern",
  patternId: 1,
  date: utcDateKey(),
  game: null,
  challenge: null,
  daily: null,
  revision: 0,
  scanPos: 0, // 0..COLS
  scanClock: 0,
  lastTs: 0,
  fallAcc: 0,
  particles: [],
  flashes: [],
  beatIndex: -1,
  submitted: false,
  progress: { levels: [], daily: [] },
  shareCard: "",
  paused: false,
  demo: false
};

// ---------------------------------------------------------------- audio
let actx = null;
let master = null;
function ensureAudio() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) {
    actx = new AC();
    master = actx.createGain();
    master.gain.value = 0.5;
    master.connect(actx.destination);
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}

function tone({ freq, dur = 0.12, type = "square", gain = 0.12, when = 0, slide = null, filter = 2400 }) {
  const c = ensureAudio();
  if (!c) return;
  const t = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  const f = c.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = filter;
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f); f.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noiseHit({ dur = 0.05, gain = 0.18, hp = 1800 }) {
  const c = ensureAudio();
  if (!c) return;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "highpass"; f.frequency.value = hp;
  const g = c.createGain(); g.gain.value = gain;
  src.connect(f); f.connect(g); g.connect(master);
  src.start();
}

// 4-bar hardware pulse: 16 steps per bar-pair pattern across 4 bars (64 sixteenth notes per sweep)
const BASS_PATTERN = [0, null, 7, null, 0, null, 10, 7, 0, null, 7, null, 3, null, 5, null];
function scheduleBeat(step) {
  const bar = Math.floor(step / 16) % 4;
  const s = step % 16;
  // kick on quarters
  if (s % 4 === 0) tone({ freq: 120, slide: 42, dur: 0.18, type: "sine", gain: 0.5, filter: 800 });
  // hats on off-eighths
  if (s % 2 === 1) noiseHit({ dur: 0.035, gain: s % 4 === 3 ? 0.08 : 0.05, hp: 6000 });
  // snare/clap on 2 and 4
  if (s === 4 || s === 12) noiseHit({ dur: 0.09, gain: 0.12, hp: 1500 });
  const note = BASS_PATTERN[(s + bar * 2) % 16];
  if (note !== null && note !== undefined) {
    const f = 55 * Math.pow(2, note / 12) * (bar === 3 && s >= 12 ? 2 : 1);
    tone({ freq: f, dur: 0.16, type: "sawtooth", gain: 0.09, filter: 700 + bar * 250 });
  }
  if (s === 0 && bar === 0) tone({ freq: 1760, dur: 0.05, type: "square", gain: 0.04 });
}

function sfxDrop() {
  tone({ freq: 320, slide: 140, dur: 0.07, type: "square", gain: 0.16, filter: 1800 });
  noiseHit({ dur: 0.03, gain: 0.1, hp: 2500 });
}
function sfxMove() { tone({ freq: 900, dur: 0.025, type: "square", gain: 0.04 }); }
function sfxRotate() { tone({ freq: 620, slide: 880, dur: 0.05, type: "triangle", gain: 0.08 }); }

const CHORD = [0, 4, 7, 11, 14];
function sfxClear(rects, combo, col) {
  const root = 220 * Math.pow(2, ((col % 7) * 2) / 12);
  const voices = Math.min(CHORD.length, 2 + Math.max(1, rects) + Math.min(2, combo));
  for (let i = 0; i < voices; i++) {
    tone({ freq: root * Math.pow(2, CHORD[i] / 12), dur: 0.55, type: i % 2 ? "triangle" : "sine", gain: 0.09, when: i * 0.012, filter: 5000 });
  }
  noiseHit({ dur: 0.12, gain: 0.06, hp: 3000 });
}

// ---------------------------------------------------------------- persistence
async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  } catch {
    return { status: 0, data: {} };
  }
}

async function loadProgress() {
  const r = await api("/api/state?date=" + state.date);
  if (r.status === 200 && r.data && typeof r.data.revision === "number") {
    state.revision = r.data.revision;
    state.progress.levels = Array.isArray(r.data.levels) ? r.data.levels : [];
  } else {
    const b = await api("/api/bootstrap");
    if (b.data && typeof b.data.revision === "number") {
      state.revision = b.data.revision;
      state.progress.levels = Array.isArray(b.data.levels) ? b.data.levels : [];
    }
  }
  try {
    const local = JSON.parse(localStorage.getItem("pulsedrop_local") || "{}");
    state.local = local;
  } catch { state.local = {}; }
}

function saveLocal(key, value) {
  state.local = state.local || {};
  state.local[key] = value;
  try { localStorage.setItem("pulsedrop_local", JSON.stringify(state.local)); } catch {}
}

async function submitRun() {
  if (state.submitted || !state.game) return;
  state.submitted = true;
  const g = state.game;
  const body = {
    expectedRevision: state.revision,
    mode: state.mode,
    patternId: state.patternId,
    date: state.date,
    score: g.score,
    rects: g.rectsCleared,
    cells: g.cellsCleared,
    maxCombo: g.maxCombo,
    timeMs: Math.round(performance.now())
  };
  saveLocal(state.mode + ":" + (state.mode === "pattern" ? state.patternId : state.mode === "daily" ? state.date : "best"), Math.max(g.score, (state.local || {})[state.mode] || 0));
  let r = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 409 && r.data && Number.isInteger(r.data.currentRevision)) {
    body.expectedRevision = r.data.currentRevision;
    r = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  }
  if (r.status === 200 && r.data) {
    if (Number.isInteger(r.data.revision)) state.revision = r.data.revision;
    if (r.data.shareCard) state.shareCard = r.data.shareCard;
    if (r.data.state && Array.isArray(r.data.state.levels)) state.progress.levels = r.data.state.levels;
  }
  if (state.mode === "daily" && !state.shareCard && state.daily) {
    state.shareCard = buildDailyShareCard(state.date, { score: g.score, rects: g.rectsCleared, maxCombo: g.maxCombo, cells: g.cellsCleared, target: state.daily.target });
  }
  renderSide();
}

// ---------------------------------------------------------------- game setup
async function startMode(mode, opts = {}) {
  state.mode = mode;
  state.submitted = false;
  state.shareCard = "";
  state.particles = [];
  state.scanPos = 0;
  state.scanClock = 0;
  state.beatIndex = -1;
  $("banner").hidden = true;
  if (mode === "pattern") {
    state.patternId = opts.patternId || state.patternId || 1;
    state.challenge = getPatternChallenge(state.patternId);
    state.game = createGame({ mode: "pattern", sequence: state.challenge.sequence, pieceLimit: state.challenge.pieces, goalRects: state.challenge.goalRects });
  } else if (mode === "daily") {
    state.daily = getDailySequence(state.date);
    state.game = createGame({ mode: "daily", sequence: state.daily.sequence, pieceLimit: state.daily.pieces });
  } else {
    state.game = createGame({ mode: "endless", seed: "groove-" + (opts.seed || "a") });
  }
  state.game.flags = emptyFlags();
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  renderSide();
  updateHud();
}

function starsFor(id) {
  const lv = (state.progress.levels || []).find((l) => l.levelId === "pattern:" + id);
  return lv ? lv.stars : 0;
}

function renderSide() {
  const list = $("pattern-list");
  list.hidden = state.mode !== "pattern";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("left-label").textContent = state.mode === "pattern" ? "PATTERN CHALLENGES" : state.mode === "daily" ? "DAILY SEQUENCE" : "ENDLESS GROOVE";
  if (state.mode === "pattern") {
    list.innerHTML = "";
    for (const spec of PATTERN_SPECS) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = spec.id === state.patternId ? "active" : "";
      const st = starsFor(spec.id);
      b.innerHTML = '<span>' + String(spec.id).padStart(2, "0") + '</span><span class="nm"></span><span class="st">' + "★".repeat(st) + "☆".repeat(3 - st) + "</span>";
      b.querySelector(".nm").textContent = spec.name;
      b.addEventListener("click", () => startMode("pattern", { patternId: spec.id }));
      li.appendChild(b);
      list.appendChild(li);
    }
  }
  if (state.mode === "daily" && state.daily) {
    $("daily-date").textContent = state.date + " UTC";
    $("daily-target").textContent = "TARGET " + state.daily.target + " RECTS · " + state.daily.pieces + " TILES";
    $("share-card").textContent = state.shareCard || "Finish today's 30-tile sequence to mint a share card.";
  }
  if (state.mode === "endless") {
    const best = (state.local && state.local["endless:best"]) || 0;
    $("endless-best").textContent = "BEST " + Math.max(best, state.game ? state.game.score : 0);
  }
  if (state.mode === "pattern" && state.challenge) {
    $("mode-kicker").textContent = "PATTERN " + String(state.challenge.id).padStart(2, "0") + " · SOLVER " + state.challenge.solverRects;
    $("mode-title").textContent = state.challenge.name;
    $("mode-brief").textContent = state.challenge.brief;
  } else if (state.mode === "daily") {
    $("mode-kicker").textContent = "DAILY SEQUENCE · UTC SEED";
    $("mode-title").textContent = "Daily " + state.date;
    $("mode-brief").textContent = "Same 30-tile sequence for everyone today. Clear as many rectangles as you can.";
  } else {
    $("mode-kicker").textContent = "ENDLESS GROOVE · SEEDED BAG";
    $("mode-title").textContent = "Endless Groove";
    $("mode-brief").textContent = "Infinite seeded tiles, rising gravity. Chain sweeps to build combos.";
  }
}

function updateHud() {
  const g = state.game;
  if (!g) return;
  $("stat-score").textContent = String(g.score);
  $("stat-combo").textContent = "×" + g.combo;
  $("stat-rects").textContent = String(g.rectsCleared + g.sweepRects);
  const limit = Number.isFinite(g.pieceLimit) ? "/" + g.pieceLimit : "";
  $("stat-tiles").textContent = g.piecesPlaced + limit;
  $("stat-cells").textContent = String(g.cellsCleared);
  $("stat-level").textContent = String(g.level);
  let goal = 1, cur = g.rectsCleared, label = "GOAL";
  if (state.mode === "pattern" && state.challenge) { goal = state.challenge.goalRects; label = "GOAL · RECTANGLES"; }
  else if (state.mode === "daily" && state.daily) { goal = state.daily.target; label = "DAILY TARGET"; }
  else { goal = Math.max(5, g.level * 5); label = "GROOVE MILESTONE"; }
  $("goal-label").textContent = label;
  $("goal-fill").style.width = Math.min(100, (cur / goal) * 100) + "%";
  $("goal-text").textContent = cur + " / " + goal;
  $("sweep-readout").textContent = "SWEEP " + g.sweeps;
  const beat = Math.floor(((state.scanClock % SWEEP_MS) / BEAT_MS));
  $("bar-readout").textContent = "BAR " + (Math.floor(beat / 4) + 1) + "." + ((beat % 4) + 1);
}

// ---------------------------------------------------------------- rendering
const well = $("well");
const ctx = well.getContext("2d");
const qcv = $("queue");
const qctx = qcv.getContext("2d");

function fitCanvas() {
  const rect = well.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (well.width !== w || well.height !== h) { well.width = w; well.height = h; }
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawCell(c, x, y, s, pol, armed, alpha = 1) {
  const pad = Math.max(1.5, s * 0.07);
  const col = pol === ORANGE ? ORANGE_HEX : CYAN_HEX;
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = col;
  roundRect(c, x + pad, y + pad, s - pad * 2, s - pad * 2, Math.max(2, s * 0.12));
  c.fill();
  // hardware keycap shading
  c.fillStyle = "rgba(255,255,255,0.22)";
  c.fillRect(x + pad + 2, y + pad + 2, s - pad * 2 - 4, Math.max(1, s * 0.08));
  c.fillStyle = "rgba(0,0,0,0.22)";
  c.fillRect(x + pad + 2, y + s - pad - Math.max(2, s * 0.1), s - pad * 2 - 4, Math.max(1, s * 0.07));
  // polarity glyph: orange = square dot, cyan = ring
  c.fillStyle = "rgba(10,12,14,0.55)";
  if (pol === ORANGE) c.fillRect(x + s / 2 - s * 0.08, y + s / 2 - s * 0.08, s * 0.16, s * 0.16);
  else { c.beginPath(); c.arc(x + s / 2, y + s / 2, s * 0.1, 0, Math.PI * 2); c.lineWidth = Math.max(1, s * 0.05); c.strokeStyle = "rgba(10,12,14,0.6)"; c.stroke(); }
  if (armed) {
    c.strokeStyle = "#ffffff";
    c.lineWidth = Math.max(1.5, s * 0.06);
    roundRect(c, x + pad + 1, y + pad + 1, s - pad * 2 - 2, s - pad * 2 - 2, Math.max(2, s * 0.1));
    c.stroke();
  }
  c.restore();
}

function draw() {
  fitCanvas();
  const g = state.game;
  const W = well.width, H = well.height;
  ctx.fillStyle = "#15171a";
  ctx.fillRect(0, 0, W, H);
  if (!g) return;
  // layout: well centered, with column ruler on top
  const ruler = Math.max(14, H * 0.045);
  const s = Math.floor(Math.min(W / (COLS + 0.6), (H - ruler) / (ROWS + 0.3)));
  const ox = Math.round((W - s * COLS) / 2);
  const spareH = H - ruler - s * ROWS;
  const oy = Math.round(ruler + Math.max(0, spareH) * (spareH > s * 1.6 ? 0.12 : 0.5));

  // grid
  ctx.strokeStyle = "rgba(255,255,255,0.055)";
  ctx.lineWidth = 1;
  for (let c = 0; c <= COLS; c++) { ctx.beginPath(); ctx.moveTo(ox + c * s + 0.5, oy); ctx.lineTo(ox + c * s + 0.5, oy + ROWS * s); ctx.stroke(); }
  for (let r = 0; r <= ROWS; r++) { ctx.beginPath(); ctx.moveTo(ox, oy + r * s + 0.5); ctx.lineTo(ox + COLS * s, oy + r * s + 0.5); ctx.stroke(); }
  // ruler ticks + beat markers every column group
  ctx.fillStyle = "#5d636a";
  ctx.font = Math.round(ruler * 0.5) + "px monospace";
  ctx.textAlign = "center";
  for (let c = 0; c < COLS; c++) {
    const x = ox + c * s + s / 2;
    ctx.fillStyle = c % 4 === 0 ? "#c9ced3" : "#4d535a";
    ctx.fillRect(x - 1, ruler * 0.25, 2, c % 4 === 0 ? ruler * 0.45 : ruler * 0.28);
  }

  const flags = g.flags || emptyFlags();
  // armed preview: also show rectangles formed but not yet armed (before beam reaches)
  const det = detectRectangles(g.board);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const v = g.board[r][c];
      if (!v) continue;
      const armed = flags[r][c] || det.marked[r][c];
      drawCell(ctx, ox + c * s, oy + r * s, s, v, armed);
    }
  }
  // armed rectangle outlines
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = Math.max(1.5, s * 0.05);
  ctx.setLineDash([s * 0.18, s * 0.12]);
  for (const rc of det.rects) {
    ctx.strokeRect(ox + rc.c0 * s + 2, oy + rc.r0 * s + 2, rc.w * s - 4, rc.h * s - 4);
  }
  ctx.restore();

  // ghost + falling piece
  if (g.piece && g.status === "playing") {
    const p = g.piece;
    const land = landingRow(g.board, p.x);
    if (land >= 0) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const cx = p.x + (i % 2), cy = land + Math.floor(i / 2);
        ctx.strokeStyle = p.tile[i] === ORANGE ? ORANGE_HEX : CYAN_HEX;
        ctx.strokeRect(ox + cx * s + s * 0.12, oy + cy * s + s * 0.12, s * 0.76, s * 0.76);
      }
      ctx.restore();
    }
    for (let i = 0; i < 4; i++) {
      const cx = p.x + (i % 2), cy = p.y + Math.floor(i / 2);
      if (cy + 1 < 0) continue;
      drawCell(ctx, ox + cx * s, oy + cy * s, s, p.tile[i], false, 1);
    }
    // piece bracket
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.lineWidth = Math.max(1, s * 0.04);
    ctx.strokeRect(ox + p.x * s + 1, oy + p.y * s + 1, s * 2 - 2, s * 2 - 2);
  }

  // particles
  for (const pt of state.particles) {
    ctx.globalAlpha = Math.max(0, pt.life);
    ctx.fillStyle = pt.pol === ORANGE ? ORANGE_HEX : CYAN_HEX;
    ctx.fillRect(ox + pt.x * s, oy + pt.y * s, pt.sz * s, pt.sz * s);
  }
  ctx.globalAlpha = 1;

  // side instrument rails fill horizontal OLED gutters on wide screens
  const gutter = ox;
  if (gutter > 26) {
    ctx.save();
    ctx.font = Math.max(8, Math.min(Math.round(s * 0.26), Math.round(gutter * 0.2))) + "px monospace";
    ctx.textAlign = "left";
    const lx = Math.round(gutter * 0.18);
    ctx.fillStyle = "#6b7178";
    ctx.fillText("ROW", lx, oy - ruler * 0.25);
    for (let r = 0; r < ROWS; r++) {
      const y = oy + r * s + s / 2;
      ctx.fillStyle = r === 0 ? "#ff521b" : "#7d838a";
      ctx.fillText(String(ROWS - r).padStart(2, "0"), lx, y + s * 0.1);
      ctx.fillStyle = "#2c3035";
      ctx.fillRect(lx, y + s * 0.28, Math.max(8, gutter * 0.55), 1);
    }
    // polarity balance meter
    let oc = 0, cc = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { if (g.board[r][c] === ORANGE) oc++; else if (g.board[r][c] === CYAN) cc++; }
    const rx = ox + COLS * s + Math.round(gutter * 0.22);
    ctx.fillStyle = "#6b7178";
    ctx.fillText("POLARITY", rx, oy - ruler * 0.25);
    const mh = ROWS * s * 0.62;
    const mw = Math.max(6, Math.min(14, gutter * 0.16));
    const tot = Math.max(1, oc + cc);
    ctx.fillStyle = "#23262a";
    ctx.fillRect(rx, oy + s * 0.3, mw, mh);
    ctx.fillRect(rx + mw + 6, oy + s * 0.3, mw, mh);
    ctx.fillStyle = ORANGE_HEX;
    ctx.fillRect(rx, oy + s * 0.3 + mh * (1 - oc / Math.max(tot, 20)), mw, mh * (oc / Math.max(tot, 20)));
    ctx.fillStyle = CYAN_HEX;
    ctx.fillRect(rx + mw + 6, oy + s * 0.3 + mh * (1 - cc / Math.max(tot, 20)), mw, mh * (cc / Math.max(tot, 20)));
    ctx.fillStyle = "#9aa0a6";
    ctx.fillText(String(oc).padStart(2, "0"), rx - 2, oy + s * 0.3 + mh + s * 0.45);
    ctx.fillText(String(cc).padStart(2, "0"), rx + mw + 4, oy + s * 0.3 + mh + s * 0.45);
    // sweep progress
    const py = oy + s * 0.3 + mh + s * 1.1;
    ctx.fillStyle = "#6b7178";
    ctx.fillText("SWEEP", rx, py);
    ctx.fillStyle = "#23262a";
    ctx.fillRect(rx, py + 6, Math.max(20, gutter * 0.6), 4);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(rx, py + 6, Math.max(20, gutter * 0.6) * (state.scanPos / COLS), 4);
    ctx.restore();
  }

  // beat lane fills vertical spare space under the well (mobile portrait)
  const laneTop = oy + ROWS * s;
  const laneH = H - laneTop;
  if (laneH > s * 1.3) {
    ctx.save();
    const steps = 16;
    const lw = (COLS * s) / steps;
    const top = laneTop + laneH * 0.28;
    const bh = Math.min(laneH * 0.34, s * 0.9);
    ctx.font = Math.max(8, Math.round(s * 0.3)) + "px monospace";
    ctx.textAlign = "left";
    ctx.fillStyle = "#6b7178";
    ctx.fillText("4-BAR PULSE · 120 BPM", ox, laneTop + laneH * 0.18);
    const playhead = (state.scanClock % SWEEP_MS) / SWEEP_MS * 4; // bars
    const barStep = Math.floor(((state.scanClock % SWEEP_MS) / (BEAT_MS / 4))) % 16;
    for (let i = 0; i < steps; i++) {
      const x = ox + i * lw;
      const on = i % 4 === 0;
      ctx.fillStyle = i === barStep ? "#ffffff" : on ? "#ff521b" : i % 2 ? "#00d4ff" : "#3a3f45";
      const hgt = on ? bh : bh * 0.55;
      ctx.fillRect(x + lw * 0.18, top + (bh - hgt), lw * 0.64, hgt);
    }
    ctx.fillStyle = "#6b7178";
    ctx.textAlign = "right";
    ctx.fillText("BAR " + (Math.floor(playhead) + 1) + "/4", ox + COLS * s, laneTop + laneH * 0.18);
    ctx.restore();
  }

  // scanline
  const sx = ox + state.scanPos * s;
  const grad = ctx.createLinearGradient(sx - s * 1.2, 0, sx, 0);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(1, "rgba(255,255,255,0.16)");
  ctx.fillStyle = grad;
  ctx.fillRect(sx - s * 1.2, oy, s * 1.2, ROWS * s);
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "#ffffff";
  ctx.shadowBlur = s * 0.6;
  ctx.fillRect(sx - Math.max(1, s * 0.035), oy - ruler * 0.3, Math.max(2, s * 0.07), ROWS * s + ruler * 0.3);
  ctx.shadowBlur = 0;
  // scan head
  ctx.beginPath();
  ctx.moveTo(sx - s * 0.18, oy - ruler * 0.55);
  ctx.lineTo(sx + s * 0.18, oy - ruler * 0.55);
  ctx.lineTo(sx, oy - ruler * 0.15);
  ctx.closePath();
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  // status overlay text
  if (g.status !== "playing") {
    ctx.fillStyle = "rgba(21,23,26,0.72)";
    ctx.fillRect(ox, oy, COLS * s, ROWS * s);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.font = "700 " + Math.round(s * 0.9) + "px monospace";
    const msg = g.status === "won" ? "PATTERN LOCKED" : g.status === "finished" ? "SEQUENCE COMPLETE" : "WELL OVERFLOW";
    ctx.fillText(msg, ox + COLS * s / 2, oy + ROWS * s / 2 - s * 0.2);
    ctx.font = Math.round(s * 0.42) + "px monospace";
    ctx.fillStyle = "#c9ced3";
    ctx.fillText("SCORE " + g.score + "   RECTS " + g.rectsCleared + "   ·   RESTART", ox + COLS * s / 2, oy + ROWS * s / 2 + s * 0.7);
  }
  drawQueue();
}

function drawQueue() {
  const g = state.game;
  const W = qcv.width, H = qcv.height;
  qctx.fillStyle = "#15171a";
  qctx.fillRect(0, 0, W, H);
  if (!g) return;
  const items = [];
  if (g.piece) items.push(g.piece.tile);
  for (const t of g.queue) items.push(t);
  const s = 22;
  let x = 12;
  items.slice(0, 4).forEach((t, idx) => {
    const scale = idx === 0 ? 1 : 0.8;
    const ss = s * scale * 2;
    for (let i = 0; i < 4; i++) {
      drawCell(qctx, x + (i % 2) * (ss / 2), 14 + (idx === 0 ? 0 : 4) + Math.floor(i / 2) * (ss / 2), ss / 2, t[i], false, idx === 0 ? 1 : 0.75);
    }
    if (idx === 0) {
      qctx.strokeStyle = "#ffffff";
      qctx.lineWidth = 1;
      qctx.strokeRect(x - 3, 11, ss + 6, ss + 6);
    }
    x += ss + 18;
  });
}

// ---------------------------------------------------------------- loop
function spawnParticles(cells) {
  for (const c of cells) {
    for (let i = 0; i < 4; i++) {
      state.particles.push({ x: c.c + Math.random() * 0.8, y: c.r + Math.random() * 0.8, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 2.5, life: 1, sz: 0.12 + Math.random() * 0.12, pol: c.pol });
    }
  }
}

function advanceScan(dt) {
  const g = state.game;
  state.scanClock += dt;
  const prev = state.scanPos;
  const t = (state.scanClock % SWEEP_MS) / SWEEP_MS;
  const pos = t * COLS;
  // beat scheduling
  const step = Math.floor((state.scanClock % SWEEP_MS) / (BEAT_MS / 4));
  const absStep = Math.floor(state.scanClock / (BEAT_MS / 4));
  if (absStep !== state.beatIndex) {
    state.beatIndex = absStep;
    if (!state.demo) scheduleBeat(step);
  }
  if (pos < prev) {
    // wrapped: finish remaining columns then new sweep
    for (let c = Math.floor(prev); c < COLS; c++) handleColumn(c);
    const sum = scanFinishSweep(g);
    if (sum.cells > 0) updateHud();
    for (let c = 0; c < Math.floor(pos); c++) handleColumn(c);
  } else {
    for (let c = Math.floor(prev); c < Math.floor(pos); c++) handleColumn(c);
  }
  state.scanPos = pos;
}

function handleColumn(c) {
  const g = state.game;
  if (c < 0 || c >= COLS) return;
  const ev = scanCrossColumn(g, c);
  if (ev.cells.length) {
    spawnParticles(ev.cells);
    sfxClear(ev.rects, g.combo, c);
  }
}

function frame(ts) {
  const dt = state.lastTs ? Math.min(100, ts - state.lastTs) : 16;
  state.lastTs = ts;
  const g = state.game;
  if (g && !state.paused) {
    advanceScan(dt);
    if (g.piece && g.status === "playing" && !state.demo) {
      state.fallAcc += dt;
      const interval = softDropping ? 60 : g.dropIntervalMs;
      while (state.fallAcc >= interval) {
        state.fallAcc -= interval;
        const r = stepFall(g, 1);
        if (r.locked) { sfxDrop(); break; }
      }
    }
    for (const pt of state.particles) {
      pt.x += pt.vx * dt / 1000;
      pt.y += pt.vy * dt / 1000;
      pt.vy += 6 * dt / 1000;
      pt.life -= dt / 600;
    }
    state.particles = state.particles.filter((p) => p.life > 0);
    if (g.status !== "playing" && !state.submitted) {
      submitRun();
    }
    updateHud();
  }
  draw();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- input
let softDropping = false;
function act(kind) {
  const g = state.game;
  if (!g || g.status !== "playing") return;
  ensureAudio();
  if (kind === "left" && movePiece(g, -1)) sfxMove();
  if (kind === "right" && movePiece(g, 1)) sfxMove();
  if (kind === "rot" && rotatePiece(g, 1)) sfxRotate();
  if (kind === "drop") { const r = hardDrop(g); if (r.locked) sfxDrop(); }
}

window.addEventListener("keydown", (ev) => {
  if (ev.key === "ArrowLeft" || ev.key === "a") { ev.preventDefault(); act("left"); }
  else if (ev.key === "ArrowRight" || ev.key === "d") { ev.preventDefault(); act("right"); }
  else if (ev.key === "ArrowUp" || ev.key === "x" || ev.key === "w") { ev.preventDefault(); act("rot"); }
  else if (ev.key === "ArrowDown" || ev.key === "s") { ev.preventDefault(); softDropping = true; }
  else if (ev.code === "Space") { ev.preventDefault(); act("drop"); }
  else if (ev.key === "r") startMode(state.mode);
  else if (ev.key === "m") toggleMute();
});
window.addEventListener("keyup", (ev) => { if (ev.key === "ArrowDown" || ev.key === "s") softDropping = false; });

$("btn-left").addEventListener("click", () => act("left"));
$("btn-right").addEventListener("click", () => act("right"));
$("btn-rot").addEventListener("click", () => act("rot"));
$("btn-drop").addEventListener("click", () => act("drop"));
$("btn-restart").addEventListener("click", () => startMode(state.mode));
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => startMode(b.dataset.mode)));

function toggleMute() {
  audio.toggleMute();
  if (master) master.gain.value = audio.isMuted() ? 0 : 0.5;
  $("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(audio.isMuted()));
}
$("btn-mute").addEventListener("click", toggleMute);
$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
});

// swipe on well
let touchStart = null;
well.addEventListener("touchstart", (e) => { const t = e.changedTouches[0]; touchStart = { x: t.clientX, y: t.clientY }; }, { passive: true });
well.addEventListener("touchend", (e) => {
  if (!touchStart) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStart.x, dy = t.clientY - touchStart.y;
  touchStart = null;
  if (Math.abs(dx) < 18 && Math.abs(dy) < 18) act("rot");
  else if (Math.abs(dx) > Math.abs(dy)) act(dx > 0 ? "right" : "left");
  else if (dy > 0) act("drop");
  else act("rot");
}, { passive: true });

// ---------------------------------------------------------------- demo staging for captures
function stageDemo() {
  const g = state.game;
  // hand-built mid-game tableau: stacks, an armed rectangle, a falling piece
  const b = g.board;
  const put = (r, c, v) => { b[r][c] = v; };
  // orange 2x2 armed at left
  put(9, 1, 1); put(9, 2, 1); put(8, 1, 1); put(8, 2, 1);
  put(7, 1, 2); put(7, 2, 1);
  // cyan wide 3x2
  for (let c = 5; c <= 7; c++) { put(9, c, 2); put(8, c, 2); }
  put(7, 6, 1); put(7, 7, 2); put(6, 7, 2);
  // mixed tower
  put(9, 10, 1); put(8, 10, 2); put(7, 10, 2); put(9, 11, 2); put(8, 11, 2); put(7, 11, 1); put(6, 11, 1); put(6, 10, 1);
  put(9, 12, 1); put(9, 13, 1); put(8, 13, 2);
  put(9, 4, 2); put(9, 3, 1); put(8, 3, 2);
  put(9, 9, 1); put(8, 9, 1);
  g.flags = emptyFlags();
  armMarks(b, g.flags);
  if (g.piece) { g.piece.x = 8; g.piece.y = 2.3; g.piece.tile = [2, 1, 2, 2]; }
  g.score = 1840;
  g.combo = 3;
  g.maxCombo = 4;
  g.rectsCleared = 4;
  g.cellsCleared = 22;
  g.piecesPlaced = 9;
  g.sweeps = 6;
  state.scanClock = SWEEP_MS * (4.4 / COLS);
  state.scanPos = 4.4;
  state.demo = true;
  updateHud();
}

window.__FORGE_SMOKE__ = async () => {
  const ch = getPatternChallenge(1);
  const d = getDailySequence(utcDateKey());
  return { ok: !!state.game && ch.goalRects >= 1 && d.sequence.length === 30, mode: state.mode, status: state.game && state.game.status };
};

window.__PULSEDROP__ = { state, startMode, stageDemo, act };

await loadProgress();
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
await startMode("pattern", { patternId: 1 });
requestAnimationFrame(frame);

import {
  COLS, ROWS, N, E, S, W,
  PieceBag, analyzeBoard, cloneBoard, dropRow, emptyBoard, getChallenge, getDailyChallenge,
  placeTile, tileMask, utcDateKey, buildDailyShareCard, starsFor, CHALLENGE_COUNT, scoreClear
} from "./shared/circuit.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const audio = createAudioEngine({ storageKey: "circuitdrop_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
const nextCanvas = document.getElementById("next");
const nctx = nextCanvas.getContext("2d");

const state = {
  mode: "challenge",
  challengeId: 1,
  date: utcDateKey(),
  board: emptyBoard(),
  bag: null,
  queue: [],
  queueIndex: 0,
  current: null,
  col: 4,
  row: 0,
  fallMs: 0,
  dropInterval: 700,
  paused: false,
  over: false,
  won: false,
  score: 0,
  circuits: 0,
  chainBest: 1,
  pieces: 0,
  budget: Infinity,
  par: null,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0 },
  flash: null,
  hint: null,
  solution: null,
  startedAt: performance.now(),
  lockFlash: 0,
  name: ""
};

function $(id) { return document.getElementById(id); }

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

function tone({ type = "square", freq = 440, end = null, dur = 0.08, gain = 0.08, delay = 0 }) {
  if (audio.isMuted()) return;
  audio.unlock();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!tone.ctx) tone.ctx = new AC();
  const c = tone.ctx;
  if (c.state === "suspended") c.resume().catch(() => {});
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (end) osc.frequency.exponentialRampToValueAtTime(Math.max(30, end), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const sfx = {
  rotate() { tone({ type: "square", freq: 880, end: 620, dur: 0.045, gain: 0.05 }); },
  move() { tone({ type: "triangle", freq: 240, dur: 0.03, gain: 0.03 }); },
  lock() {
    // solder-snap: short noise-like click + low thunk
    tone({ type: "square", freq: 180, end: 70, dur: 0.07, gain: 0.09 });
    tone({ type: "triangle", freq: 1400, end: 400, dur: 0.035, gain: 0.04 });
  },
  clear(chain) {
    // crisp electric arc
    tone({ type: "sawtooth", freq: 420 + chain * 80, end: 1600 + chain * 120, dur: 0.18, gain: 0.06 });
    tone({ type: "square", freq: 1200, end: 300, dur: 0.12, gain: 0.04, delay: 0.05 });
  },
  win() {
    [523, 659, 784, 1046].forEach((f, i) => tone({ type: "triangle", freq: f, dur: 0.12, gain: 0.05, delay: i * 0.08 }));
  }
};

function syncMute() {
  const muted = audio.isMuted();
  $("muteBtn").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("muteBtn").setAttribute("aria-pressed", muted ? "true" : "false");
}

async function loadProgress() {
  try {
    const { data } = await api("/api/state");
    if (typeof data.revision === "number") state.revision = data.revision;
    else if (typeof data.globalRevision === "number") state.revision = data.globalRevision;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (typeof data.streak === "number") state.progress.streak = data.streak;
  } catch {}
  $("revision-pill").textContent = "REV " + state.revision;
  $("streak").textContent = String(state.progress.streak || 0);
  renderChallengeList();
}

function starsOf(id) {
  const rec = (state.progress.levels || []).find((l) => l.levelId === "challenge:" + id);
  return rec ? rec.stars : 0;
}

function renderChallengeList() {
  const list = $("challenge-list");
  list.innerHTML = "";
  if (state.mode !== "challenge") {
    list.hidden = true;
  } else {
    list.hidden = false;
    for (let i = 1; i <= CHALLENGE_COUNT; i++) {
      const ch = getChallenge(i);
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = i === state.challengeId ? "active" : "";
      const st = starsOf(i);
      b.innerHTML = "<span>" + String(i).padStart(2, "0") + " " + ch.name + "</span><span class=\"stars\">" + (st + "/3") + "</span>";
      b.addEventListener("click", () => { state.challengeId = i; startMode("challenge"); });
      li.appendChild(b);
      list.appendChild(li);
    }
  }
  $("daily-box").hidden = state.mode !== "daily";
  $("mode-label").textContent = state.mode === "daily" ? "DAILY" : state.mode === "endless" ? "ENDLESS" : "CHALLENGE";
}

function startMode(mode) {
  state.mode = mode;
  state.paused = false;
  state.over = false;
  state.won = false;
  state.score = 0;
  state.circuits = 0;
  state.chainBest = 1;
  state.pieces = 0;
  state.flash = null;
  state.hint = null;
  state.startedAt = performance.now();
  state.queueIndex = 0;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));

  if (mode === "challenge") {
    const ch = getChallenge(state.challengeId);
    state.board = cloneBoard(ch.board);
    state.queue = ch.queue.map((p) => ({ ...p }));
    state.budget = ch.budget;
    state.par = ch.par;
    state.solution = ch.solution;
    state.name = ch.name;
    state.dropInterval = 720;
  } else if (mode === "daily") {
    state.date = utcDateKey();
    const ch = getDailyChallenge(state.date);
    state.board = cloneBoard(ch.board);
    state.queue = ch.queue.map((p) => ({ ...p }));
    state.budget = ch.budget;
    state.par = ch.par;
    state.solution = ch.solution;
    state.name = "Daily PCB " + state.date;
    state.dropInterval = 680;
    $("daily-date").textContent = state.date;
    $("share-card").textContent = buildDailyShareCard({ date: state.date, solved: false, pieces: 0, par: ch.par, score: 0, chains: 0, streak: state.progress.streak || 0 });
  } else {
    state.board = emptyBoard();
    state.bag = new PieceBag("endless-" + Date.now());
    state.queue = [];
    state.budget = Infinity;
    state.par = null;
    state.solution = null;
    state.name = "Endless Trace";
    state.dropInterval = 640;
  }
  spawn();
  renderChallengeList();
  updateHud();
  setStatus("PWR → GND");
}

function nextPiece() {
  if (state.mode === "endless") return state.bag.next();
  if (state.queueIndex >= state.queue.length) {
    // extend deterministically if needed
    const bag = new PieceBag(state.mode + "-ext-" + state.queueIndex);
    return bag.next();
  }
  return { ...state.queue[state.queueIndex++] };
}

function peekQueue(n) {
  if (state.mode === "endless") return state.bag.peek(n);
  const out = [];
  for (let i = 0; i < n; i++) {
    const idx = state.queueIndex + i;
    if (idx < state.queue.length) out.push(state.queue[idx]);
  }
  return out;
}

function spawn() {
  if (state.over) return;
  if (state.mode !== "endless" && state.pieces >= state.budget) {
    endRun(false);
    return;
  }
  const p = nextPiece();
  state.current = { type: p.type, rot: p.rot || 0 };
  state.col = 4;
  state.row = 0;
  if (state.board[0][state.col]) {
    // try nearby columns
    let placed = false;
    for (let c = 0; c < COLS; c++) {
      if (!state.board[0][c]) { state.col = c; placed = true; break; }
    }
    if (!placed) { endRun(false); return; }
  }
  state.fallMs = 0;
}

function setStatus(t) { $("status-line").textContent = t; }

function updateHud() {
  $("board-name").textContent = state.name.toUpperCase();
  $("stat-score").textContent = String(state.score);
  $("stat-circuits").textContent = String(state.circuits);
  $("stat-chain").textContent = "x" + state.chainBest;
  $("stat-pieces").textContent = String(state.pieces);
  $("stat-budget").textContent = Number.isFinite(state.budget) ? String(state.budget) : "∞";
  $("stat-par").textContent = state.par == null ? "—" : String(state.par);
  const lv = state.mode === "endless" ? 1 + Math.floor(state.circuits / 3) : (state.challengeId || 1);
  $("level-pill").textContent = "LV " + lv;
}

function move(dx) {
  if (!state.current || state.paused || state.over || state.flash) return;
  const nc = state.col + dx;
  if (nc < 0 || nc >= COLS) return;
  if (state.board[state.row] && state.board[state.row][nc]) return;
  state.col = nc;
  sfx.move();
}

function rotate(dir = 1) {
  if (!state.current || state.paused || state.over || state.flash) return;
  state.current.rot = (state.current.rot + dir + 4) % 4;
  sfx.rotate();
}

function ghostRow() {
  if (!state.current) return state.row;
  let y = state.row;
  while (y + 1 < ROWS && !state.board[y + 1][state.col]) y++;
  return y;
}

function softDrop() {
  if (!state.current || state.paused || state.over || state.flash) return;
  if (state.row + 1 < ROWS && !state.board[state.row + 1][state.col]) {
    state.row++;
    state.fallMs = 0;
  } else lock();
}

function hardDrop() {
  if (!state.current || state.paused || state.over || state.flash) return;
  state.row = ghostRow();
  lock();
}

function lock() {
  if (!state.current) return;
  const y = ghostRow();
  // if current row is blocked, can't lock
  if (state.board[y][state.col]) { endRun(false); return; }
  const tile = { type: state.current.type, rot: state.current.rot };
  state.board[y][state.col] = tile;
  state.current = null;
  state.pieces++;
  state.lockFlash = performance.now();
  sfx.lock();

  const before = cloneBoard(state.board);
  // resolve from landed board
  const landed = cloneBoard(state.board);
  const result = resolveFrom(landed);
  if (result.steps.length) {
    state.flash = { steps: result.steps, index: 0, t0: performance.now(), before, after: result.board };
    sfx.clear(result.steps[0].chain);
    setStatus("CIRCUIT CLOSED · ARC DISCHARGE");
  } else {
    afterResolve();
  }
  updateHud();
}

function resolveFrom(board) {
  // local resolve using place? board already has tile. Use analyze via repeated clears.
  // Import resolveCircuits dynamically? It's exported.
  return resolveCircuitsLocal(board);
}

import { resolveCircuits } from "./shared/circuit.mjs";
function resolveCircuitsLocal(board) { return resolveCircuits(board); }

function afterResolve() {
  if (state.mode !== "endless" && state.circuits > 0) {
    endRun(true);
    return;
  }
  if (state.mode !== "endless" && state.pieces >= state.budget) {
    endRun(state.circuits > 0);
    return;
  }
  spawn();
  updateHud();
}

function finishFlash() {
  const fl = state.flash;
  if (!fl) return;
  state.board = fl.after;
  state.flash = null;
  const chains = fl.steps.length;
  let cleared = 0;
  for (const s of fl.steps) cleared += s.cleared.length;
  state.circuits += chains;
  state.chainBest = Math.max(state.chainBest, chains);
  const level = state.mode === "endless" ? 1 + Math.floor(state.circuits / 3) : 1;
  state.score += scoreClear(fl.steps, level);
  if (chains > 1) setStatus("AVALANCHE CHAIN x" + chains);
  afterResolve();
  updateHud();
}

async function endRun(solved) {
  state.over = true;
  state.won = solved;
  state.current = null;
  setStatus(solved ? "BOARD CLOSED · CONTINUITY PASS" : (state.mode === "endless" ? "WELL TOPPED OUT" : "BUDGET SPENT · NO CONTINUITY"));
  if (solved) sfx.win();
  const stars = starsFor(solved, state.pieces, state.par || state.pieces);
  let share = null;
  if (state.mode === "daily") {
    share = buildDailyShareCard({
      date: state.date,
      solved,
      pieces: state.pieces,
      par: state.par,
      score: state.score,
      chains: state.chainBest,
      streak: state.progress.streak || 0
    });
    $("share-card").textContent = share;
  }
  try {
    const { res, data } = await api("/api/run/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expectedRevision: state.revision,
        mode: state.mode,
        challengeId: state.challengeId,
        date: state.date,
        solved,
        score: state.score,
        pieces: state.pieces,
        circuits: state.circuits,
        chains: state.chainBest,
        timeMs: Math.round(performance.now() - state.startedAt)
      })
    });
    if (res.status === 409 && typeof data.currentRevision === "number") {
      state.revision = data.currentRevision;
    } else if (data && data.authoritative) {
      state.revision = data.revision;
      if (data.state) {
        state.progress.levels = data.state.levels || state.progress.levels;
        state.progress.dailyRuns = data.state.dailyRuns || state.progress.dailyRuns;
        state.progress.streak = data.state.streak || 0;
      }
      if (data.shareCard) $("share-card").textContent = data.shareCard;
    } else if (typeof data.revision === "number") {
      state.revision = data.revision;
    }
  } catch {}
  $("revision-pill").textContent = "REV " + state.revision;
  $("streak").textContent = String(state.progress.streak || 0);
  renderChallengeList();
  void stars;
}

// ---------- drawing ----------
const DESIGNATORS = ["R1", "U4", "C7", "Q2", "D3", "U1", "R8", "C2", "J5"];

function fitCanvas(c) {
  const rect = c.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(200, Math.round(rect.width * dpr));
  const h = Math.max(240, Math.round(rect.height * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
}

function layout() {
  fitCanvas(canvas);
  const Wd = canvas.width;
  const Hd = canvas.height;
  const rail = Math.max(26, Math.round(Wd * 0.055));
  const pad = 10;
  const cell = Math.floor(Math.min((Wd - rail * 2 - pad * 2) / COLS, (Hd - pad * 2 - 26) / ROWS));
  const bw = cell * COLS;
  const bh = cell * ROWS;
  const ox = Math.floor((Wd - bw) / 2);
  const oy = Math.floor((Hd - bh) / 2) + 6;
  return { cell, ox, oy, bw, bh, rail };
}

function drawPad(x, y, r, gold = true) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = gold ? "#f5c542" : "#c9a227";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = "#071e16";
  ctx.fill();
}

function drawTile(px, py, cell, tile, energized, alpha = 1) {
  if (!tile) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const cx = px + cell / 2;
  const cy = py + cell / 2;
  // solder mask cell
  ctx.fillStyle = "#0b2c20";
  ctx.fillRect(px + 1, py + 1, cell - 2, cell - 2);
  ctx.strokeStyle = "rgba(245,197,66,0.18)";
  ctx.strokeRect(px + 1.5, py + 1.5, cell - 3, cell - 3);

  if (tile.type === "block") {
    ctx.fillStyle = "#141414";
    ctx.fillRect(px + cell * 0.18, py + cell * 0.18, cell * 0.64, cell * 0.64);
    ctx.strokeStyle = "#e8e2c8";
    ctx.strokeRect(px + cell * 0.18, py + cell * 0.18, cell * 0.64, cell * 0.64);
    ctx.fillStyle = "#f7f7f2";
    ctx.font = Math.max(8, Math.floor(cell * 0.22)) + "px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("VIA", cx, cy);
    ctx.restore();
    return;
  }

  const mask = tileMask(tile);
  const copper = energized ? "#5effb0" : "#c9844a";
  const width = Math.max(4, cell * 0.18);
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  ctx.strokeStyle = copper;
  ctx.lineWidth = width;
  if (energized) {
    ctx.shadowColor = "#5effb0";
    ctx.shadowBlur = 12;
  }

  const ends = [];
  if (mask & N) ends.push([cx, py]);
  if (mask & E) ends.push([px + cell, cy]);
  if (mask & S) ends.push([cx, py + cell]);
  if (mask & W) ends.push([px, cy]);

  if (tile.type === "cross") {
    // bridge: horizontal copper, vertical hops over with a gap
    ctx.beginPath();
    ctx.moveTo(px, cy);
    ctx.lineTo(px + cell, cy);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = energized ? "#b8ffe0" : "#e0a15a";
    ctx.beginPath();
    ctx.moveTo(cx, py);
    ctx.lineTo(cx, cy - width * 0.9);
    ctx.moveTo(cx, cy + width * 0.9);
    ctx.lineTo(cx, py + cell);
    ctx.stroke();
  } else {
    ctx.beginPath();
    for (const [ex, ey] of ends) {
      ctx.moveTo(cx, cy);
      ctx.lineTo(ex, ey);
    }
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  drawPad(cx, cy, Math.max(3, cell * 0.13));
  // gold pads at connectors
  for (const [ex, ey] of ends) {
    const gx = ex === px ? px + 2 : ex === px + cell ? px + cell - 2 : ex;
    const gy = ey === py ? py + 2 : ey === py + cell ? py + cell - 2 : ey;
    ctx.fillStyle = "#f5c542";
    ctx.fillRect(gx - 2, gy - 2, 4, 4);
  }
  ctx.restore();
}

function analysisSafe() {
  try { return analyzeBoard(state.board).connected ? "CLOSED" : "OPEN"; }
  catch { return "OPEN"; }
}

function drawBoard() {
  const { cell, ox, oy, bw, bh, rail } = layout();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#071e16";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // board substrate
  ctx.fillStyle = "#08261b";
  ctx.fillRect(ox - 8, oy - 8, bw + 16, bh + 16);

  // faint via grid
  ctx.fillStyle = "rgba(245,197,66,0.16)";
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      ctx.beginPath();
      ctx.arc(ox + x * cell + cell / 2, oy + y * cell + cell / 2, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // silkscreen designators
  ctx.fillStyle = "rgba(247,247,242,0.55)";
  ctx.font = "11px ui-monospace, monospace";
  ctx.textAlign = "left";
  for (let i = 0; i < DESIGNATORS.length; i++) {
    const x = ox + ((i * 3) % COLS) * cell + 4;
    const y = oy + ((i * 5) % ROWS) * cell + 12;
    ctx.fillText(DESIGNATORS[i], x, y);
  }

  // side bench panels fill the margins beside the well
  const leftSpace = ox - rail - 6;
  if (leftSpace > 70) {
    ctx.strokeStyle = "rgba(245,197,66,0.35)";
    ctx.strokeRect(12, oy, leftSpace - 22, bh);
    ctx.fillStyle = "#f7f7f2";
    ctx.font = "11px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.fillText("NET LIST", 22, oy + 20);
    const nets = ["PWR", "GND", "BUS-A", "BUS-B", "VIA", "TP1", "TP2"];
    nets.forEach((n, i) => {
      ctx.fillStyle = i === 0 ? "#5effb0" : "#f5c542";
      ctx.fillRect(22, oy + 36 + i * 22, 8, 8);
      ctx.fillStyle = "#f7f7f2";
      ctx.fillText(n, 38, oy + 44 + i * 22);
    });
  }
  const rightSpace = canvas.width - (ox + bw + rail + 6);
  if (rightSpace > 70) {
    const rx = ox + bw + rail + 16;
    ctx.strokeStyle = "rgba(94,255,176,0.35)";
    ctx.strokeRect(rx, oy, rightSpace - 24, bh);
    ctx.fillStyle = "#f7f7f2";
    ctx.font = "11px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.fillText("CONTINUITY", rx + 10, oy + 20);
    ctx.fillStyle = "#5effb0";
    ctx.font = "bold 16px ui-monospace, monospace";
    ctx.fillText(analysisSafe(), rx + 10, oy + 46);
  }

  // rails
  const railW = 28;
  ctx.fillStyle = "#0e3a28";
  ctx.fillRect(ox - railW - 6, oy, railW, bh);
  ctx.fillRect(ox + bw + 6, oy, railW, bh);
  ctx.strokeStyle = "#f5c542";
  ctx.lineWidth = 2;
  ctx.strokeRect(ox - railW - 6, oy, railW, bh);
  ctx.strokeRect(ox + bw + 6, oy, railW, bh);
  // rail copper
  ctx.fillStyle = "#5effb0";
  ctx.fillRect(ox - 12, oy, 4, bh);
  ctx.fillStyle = "#f5c542";
  ctx.fillRect(ox + bw + 8, oy, 4, bh);

  ctx.save();
  ctx.fillStyle = "#f7f7f2";
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.translate(ox - railW / 2 - 6, oy + bh / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("PWR  VCC", 0, 4);
  ctx.restore();
  ctx.save();
  ctx.fillStyle = "#f7f7f2";
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.translate(ox + bw + railW / 2 + 6, oy + bh / 2);
  ctx.rotate(Math.PI / 2);
  ctx.fillText("GND", 0, 4);
  ctx.restore();

  // pin ticks
  for (let y = 0; y < ROWS; y++) {
    const cy = oy + y * cell + cell / 2;
    ctx.fillStyle = "#f5c542";
    ctx.fillRect(ox - 8, cy - 2, 8, 4);
    ctx.fillRect(ox + bw, cy - 2, 8, 4);
  }

  const energized = new Set();
  const analysis = analyzeBoard(state.board);
  for (const [x, y] of analysis.energized) energized.add(x + "," + y);

  let flashSet = null;
  if (state.flash) {
    const step = state.flash.steps[state.flash.index];
    flashSet = new Set(step.cleared.map(([x, y]) => x + "," + y));
  }

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const tile = state.board[y][x];
      if (!tile) continue;
      const key = x + "," + y;
      const on = energized.has(key) || (flashSet && flashSet.has(key));
      let alpha = 1;
      if (flashSet && flashSet.has(key)) {
        const t = (performance.now() - state.flash.t0) / 420;
        alpha = 0.55 + 0.45 * Math.abs(Math.sin(t * Math.PI * 3));
      }
      drawTile(ox + x * cell, oy + y * cell, cell, tile, on, alpha);
    }
  }

  // ghost + falling piece
  if (state.current && !state.over) {
    const gy = ghostRow();
    drawTile(ox + state.col * cell, oy + gy * cell, cell, state.current, false, 0.28);
    drawTile(ox + state.col * cell, oy + state.row * cell, cell, state.current, false, 1);
  }

  if (state.hint && state.hint.length) {
    ctx.strokeStyle = "rgba(245,197,66,0.9)";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    for (const mv of state.hint) {
      const x = ox + mv.col * cell;
      ctx.strokeRect(x + 3, oy + 3, cell - 6, cell - 6);
    }
    ctx.setLineDash([]);
  }

  if (state.paused || state.over) {
    ctx.fillStyle = "rgba(7,30,22,0.72)";
    ctx.fillRect(ox, oy, bw, bh);
    ctx.fillStyle = state.won ? "#5effb0" : "#f5c542";
    ctx.font = "bold 28px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.fillText(state.paused ? "PAUSED" : state.won ? "CONTINUITY" : "OPEN CIRCUIT", ox + bw / 2, oy + bh / 2);
    ctx.fillStyle = "#f7f7f2";
    ctx.font = "14px ui-monospace, monospace";
    ctx.fillText(state.paused ? "Press P to resume" : "Restart to run the board again", ox + bw / 2, oy + bh / 2 + 28);
  }

  // footer silk
  ctx.fillStyle = "#f7f7f2";
  ctx.font = "10px ui-monospace, monospace";
  ctx.textAlign = "left";
  ctx.fillText("CD-9x14  REV A", ox, oy + bh + 18);
  ctx.textAlign = "right";
  ctx.fillText("ENIG  ·  SOLDER MASK", ox + bw, oy + bh + 18);
}

function drawNext() {
  nctx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  nctx.fillStyle = "#071e16";
  nctx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
  const q = peekQueue(3);
  const size = 64;
  q.forEach((p, i) => {
    const px = 10 + i * 70;
    const py = 10;
    // reuse board drawing by temporarily targeting? draw manually
    drawTileOn(nctx, px, py, size, p, false);
  });
}

function drawTileOn(c, px, py, cell, tile, energized) {
  const prev = ctx;
  // local copy of tile draw using given context
  const cx = px + cell / 2;
  const cy = py + cell / 2;
  c.fillStyle = "#0b2c20";
  c.fillRect(px, py, cell, cell);
  c.strokeStyle = "#1d5a40";
  c.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
  const mask = tileMask(tile);
  c.strokeStyle = energized ? "#5effb0" : "#c9844a";
  c.lineWidth = Math.max(4, cell * 0.16);
  const ends = [];
  if (mask & N) ends.push([cx, py]);
  if (mask & E) ends.push([px + cell, cy]);
  if (mask & S) ends.push([cx, py + cell]);
  if (mask & W) ends.push([px, cy]);
  if (tile.type === "cross") {
    c.beginPath(); c.moveTo(px, cy); c.lineTo(px + cell, cy); c.stroke();
    c.beginPath(); c.moveTo(cx, py); c.lineTo(cx, cy - 6); c.moveTo(cx, cy + 6); c.lineTo(cx, py + cell); c.stroke();
  } else {
    c.beginPath();
    for (const [ex, ey] of ends) { c.moveTo(cx, cy); c.lineTo(ex, ey); }
    c.stroke();
  }
  c.beginPath();
  c.arc(cx, cy, cell * 0.12, 0, Math.PI * 2);
  c.fillStyle = "#f5c542";
  c.fill();
  void prev;
}

let last = performance.now();
function frame(now) {
  const dt = now - last;
  last = now;
  if (!state.paused && !state.over && !state.flash && state.current) {
    state.fallMs += dt;
    const interval = state.mode === "endless" ? Math.max(180, state.dropInterval - state.circuits * 28) : state.dropInterval;
    if (state.fallMs >= interval) {
      state.fallMs = 0;
      if (state.row + 1 < ROWS && !state.board[state.row + 1][state.col]) state.row++;
      else lock();
    }
  }
  if (state.flash) {
    const elapsed = now - state.flash.t0;
    if (elapsed > 480) {
      if (state.flash.index + 1 < state.flash.steps.length) {
        state.flash.index++;
        state.flash.t0 = now;
        sfx.clear(state.flash.steps[state.flash.index].chain);
      } else finishFlash();
    }
  }
  drawBoard();
  drawNext();
  requestAnimationFrame(frame);
}

window.addEventListener("keydown", (e) => {
  const k = e.key;
  if (["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", " ", "Spacebar"].includes(k)) e.preventDefault();
  if (k === "ArrowLeft" || k === "a" || k === "A") move(-1);
  else if (k === "ArrowRight" || k === "d" || k === "D") move(1);
  else if (k === "ArrowUp" || k === "w" || k === "W" || k === "x" || k === "X") rotate(1);
  else if (k === "z" || k === "Z") rotate(-1);
  else if (k === "ArrowDown" || k === "s" || k === "S") softDrop();
  else if (k === " " || k === "Spacebar") hardDrop();
  else if (k === "p" || k === "P") togglePause();
  else if (k === "m" || k === "M") { audio.toggleMute(); syncMute(); }
});

function togglePause() {
  if (state.over) return;
  state.paused = !state.paused;
  $("pauseBtn").textContent = state.paused ? "Resume" : "Pause";
}

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => startMode(b.dataset.mode)));
document.querySelectorAll(".touch button").forEach((b) => {
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const act = b.dataset.act;
    if (act === "left") move(-1);
    if (act === "right") move(1);
    if (act === "rot") rotate(1);
    if (act === "down") softDrop();
    if (act === "drop") hardDrop();
  });
});
$("muteBtn").addEventListener("click", () => { audio.toggleMute(); syncMute(); });
$("pauseBtn").addEventListener("click", togglePause);
$("restartBtn").addEventListener("click", () => startMode(state.mode));
$("hintBtn").addEventListener("click", () => {
  if (!state.solution) { setStatus("ENDLESS HAS NO STORED ROUTE"); return; }
  state.hint = state.solution;
  setStatus("SILKSCREEN ROUTE · COLUMNS OF THE VERIFIED PATH");
});
$("shareBtn").addEventListener("click", async () => {
  const text = $("share-card").textContent || buildDailyShareCard({ date: state.date, solved: state.won, pieces: state.pieces, par: state.par || 0, score: state.score, chains: state.chainBest, streak: state.progress.streak || 0 });
  try { await navigator.clipboard.writeText(text); setStatus("SHARE CARD COPIED"); }
  catch { setStatus("SHARE CARD READY"); }
});

// Demo staging for captures: drop a prefix of the verified route so the well looks in play.
function stageDemo() {
  if (state.mode === "endless" || !state.solution) return;
  const prefix = state.solution.slice(0, Math.max(6, state.solution.length - 4));
  for (const mv of prefix) {
    const r = placeTile(state.board, mv.col, { type: mv.type, rot: mv.rot });
    if (!r) break;
    // use landed board before clears if clear happened, stop
    if (r.chains) { state.board = r.landed; break; }
    state.board = r.board;
    state.pieces++;
  }
  spawn();
  updateHud();
}

window.__CIRCUITDROP__ = {
  state,
  startMode,
  stageDemo,
  hardDrop,
  rotate,
  move,
  placeSolutionStep(i) {
    const mv = state.solution && state.solution[i];
    if (!mv || !state.current) return false;
    state.current = { type: mv.type, rot: mv.rot };
    state.col = mv.col;
    hardDrop();
    return true;
  }
};

window.__FORGE_SMOKE__ = async () => {
  startMode("challenge");
  stageDemo();
  return { ok: true, mode: state.mode, pieces: state.pieces, cols: COLS, rows: ROWS };
};

syncMute();
await loadProgress();
startMode("challenge");
requestAnimationFrame(frame);

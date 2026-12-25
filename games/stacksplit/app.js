// StackSplit client — canvas Curta/Nixie renderer, three modes, procedural audio.
import {
  COLS,
  ROWS,
  PRIMES,
  B,
  N,
  bagIsBalanced,
  boardFromColumns,
  buildDailyShareCard,
  cloneBoard,
  countNumbers,
  dropPiece,
  endlessSeedBoard,
  factorCensus,
  fallIntervalMs,
  generateBag,
  getChallenge,
  getDailyPuzzle,
  hashString,
  isCleared,
  levelForDrops,
  mulberry32,
  pieceLabel,
  replayMoves,
  utcDateKey,
  CHALLENGES
} from "./shared/stacksplit.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("well");
const ctx = canvas.getContext("2d");

const audio = createAudioEngine({ storageKey: "stacksplit_muted", masterGain: 0.55 });
audio.attachAutoUnlock?.();

// ---------------- procedural sound: Curta key clack + harmonic division chime
let sfxCtx = null;
function ac() {
  if (!sfxCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) sfxCtx = new AC();
  }
  if (sfxCtx && sfxCtx.state === "suspended") sfxCtx.resume().catch(() => {});
  return sfxCtx;
}
function clack(pitch = 1) {
  if (audio.isMuted()) return;
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  const len = Math.floor(c.sampleRate * 0.035);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 1800 * pitch;
  bp.Q.value = 1.4;
  const g = c.createGain();
  g.gain.setValueAtTime(0.5, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  src.connect(bp).connect(g).connect(c.destination);
  src.start(t);
  const osc = c.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(320 * pitch, t);
  osc.frequency.exponentialRampToValueAtTime(120 * pitch, t + 0.04);
  const og = c.createGain();
  og.gain.setValueAtTime(0.18, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  osc.connect(og).connect(c.destination);
  osc.start(t);
  osc.stop(t + 0.07);
}
function chime(step = 0, long = false) {
  if (audio.isMuted()) return;
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  const base = 523.25 * Math.pow(2, Math.min(step, 8) / 12 * 2);
  [1, 2, 3].forEach((h, i) => {
    const osc = c.createOscillator();
    osc.type = i === 0 ? "sine" : "triangle";
    osc.frequency.value = base * h;
    const g = c.createGain();
    const dur = long ? 0.9 : 0.45;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16 / (i + 1), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(c.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  });
}
function buzz() {
  if (audio.isMuted()) return;
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  const osc = c.createOscillator();
  osc.type = "square";
  osc.frequency.setValueAtTime(110, t);
  osc.frequency.linearRampToValueAtTime(70, t + 0.25);
  const g = c.createGain();
  g.gain.setValueAtTime(0.08, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  osc.connect(g).connect(c.destination);
  osc.start(t);
  osc.stop(t + 0.32);
}

// ---------------- persistence
let revision = 0;
let progress = { levels: [], dailyRuns: [], streak: 0, leaderboard: [] };
async function api(pathname, opts) {
  try {
    const res = await fetch(pathname, opts);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  } catch {
    return { status: 0, data: {} };
  }
}
async function loadProgress() {
  const r = await api("/api/state");
  if (r.status === 200 && typeof r.data.revision === "number") {
    revision = r.data.revision;
    progress = { ...progress, ...r.data };
  }
  $("revision-pill").textContent = "REV " + revision;
  renderChallengeList();
  renderLeaderboard();
}

// ---------------- state
const state = {
  mode: "challenge",
  challengeId: 1,
  date: utcDateKey(),
  puzzle: null,
  board: null,
  queue: [],
  qi: 0,
  col: 2,
  drops: 0,
  score: 0,
  cleared: 0,
  maxChain: 1,
  history: [],
  moves: [],
  over: false,
  won: false,
  hintCol: null,
  anim: null, // { piece, col, y, targetY, onLand }
  fx: [],
  endless: null,
  startedAt: Date.now(),
  bagNotes: []
};

function starsFor(cleared, drops, par) {
  if (!cleared) return 0;
  if (drops <= par) return 3;
  if (drops <= par + 2) return 2;
  return 1;
}
const starText = (n) => "★".repeat(n) + "☆".repeat(3 - n);

function setStatus(text) { $("status-line").textContent = text; }

function loadChallenge(id) {
  state.mode = "challenge";
  state.challengeId = Math.max(1, Math.min(CHALLENGES.length, Number(id) || 1));
  state.puzzle = getChallenge(state.challengeId);
  resetRun();
}
function loadDaily(date = utcDateKey()) {
  state.mode = "daily";
  state.date = date;
  state.puzzle = getDailyPuzzle(date);
  resetRun();
}
function loadEndless(seed = "calculus") {
  state.mode = "endless";
  const { board } = endlessSeedBoard(seed);
  state.puzzle = { mode: "endless", name: "Endless Calculus", teaches: "Keep the carriage clear. Tempo rises every 12 drops.", par: null };
  state.board = board;
  state.rng = mulberry32(hashString("stacksplit-endless-bag:" + seed + ":" + Date.now()));
  state.endless = { seed, bag: [], level: 1, lastFall: performance.now(), fallY: 0, paused: false };
  state.queue = [];
  refillBag();
  state.qi = 0;
  resetCommon();
  setStatus("◀ ▶ MOVE · ▼ SOFT DROP · SPACE SLAM");
}

function refillBag() {
  const level = levelForDrops(state.drops);
  state.endless.level = level;
  const { bag, notes } = generateBag({ board: state.board, rng: state.rng, level, size: 6 });
  state.endless.bag.push(...bag);
  state.bagNotes = notes;
}

function resetCommon() {
  state.col = 2;
  state.drops = 0;
  state.score = 0;
  state.cleared = 0;
  state.maxChain = 1;
  state.history = [];
  state.moves = [];
  state.over = false;
  state.won = false;
  state.hintCol = null;
  state.anim = null;
  state.fx = [];
  state.startedAt = Date.now();
  $("banner").hidden = true;
  $("paper-tape").innerHTML = "";
  $("combo-line").textContent = "CARRIAGE IDLE";
}

function resetRun() {
  state.board = cloneBoard(state.puzzle.board);
  state.queue = state.puzzle.queue.map((p) => ({ ...p }));
  state.qi = 0;
  resetCommon();
  setStatus(state.mode === "daily" ? "DAILY QUOTIENT · ◀ ▶ MOVE · SPACE DROP · U UNDO" : "◀ ▶ MOVE · SPACE DROP · U UNDO · R RESET");
  syncModeUi();
  renderAll();
}

// ---------------- turn-based play (challenge / daily)
function currentPiece() {
  if (state.mode === "endless") return state.endless.bag[0] || null;
  return state.qi < state.queue.length ? state.queue[state.qi] : null;
}

function pushHistory() {
  state.history.push({
    board: cloneBoard(state.board),
    qi: state.qi,
    drops: state.drops,
    score: state.score,
    cleared: state.cleared,
    maxChain: state.maxChain,
    moves: [...state.moves]
  });
  if (state.history.length > 60) state.history.shift();
}

function undo() {
  if (state.mode === "endless" || !state.history.length || state.anim) return;
  const h = state.history.pop();
  Object.assign(state, { board: h.board, qi: h.qi, drops: h.drops, score: h.score, cleared: h.cleared, maxChain: h.maxChain, moves: h.moves });
  state.over = false;
  state.won = false;
  $("banner").hidden = true;
  clack(0.8);
  setStatus("CARRIAGE REWOUND");
  renderAll();
}

function moveCol(dx) {
  if (state.over || state.won) return;
  if (state.anim && state.mode !== "endless") return;
  state.col = Math.max(0, Math.min(COLS - 1, state.col + dx));
  state.hintCol = null;
  clack(1.15);
  renderAll();
}

function dropTurn() {
  if (state.mode === "endless") return slamEndless();
  if (state.over || state.won || state.anim) return;
  const piece = currentPiece();
  if (!piece) return;
  const col = state.col;
  const result = dropPiece(state.board, col, piece);
  if (!result) {
    buzz();
    setStatus("COLUMN FULL — PICK ANOTHER COLUMN");
    return;
  }
  // animate fall from top to landing
  const heightBefore = state.board[col].length;
  const targetIndex = heightBefore; // bottom-index where piece lands
  state.anim = {
    piece,
    col,
    y: -1,
    target: ROWS - 1 - targetIndex,
    result,
    t0: performance.now()
  };
  clack(1);
}

function settleTurn(anim) {
  const { result, piece, col } = anim;
  pushHistory();
  state.board = result.board;
  state.moves.push(col);
  state.qi += 1;
  state.drops += 1;
  state.score += result.score;
  state.cleared += result.cleared;
  state.maxChain = Math.max(state.maxChain, result.waves || 1);
  logEvents(piece, col, result);
  playResultSounds(result);
  spawnFx(result);
  state.anim = null;
  state.hintCol = null;
  if (isCleared(state.board)) {
    state.won = true;
    finishPuzzle();
  } else if (state.qi >= state.queue.length) {
    state.over = true;
    showBanner("QUEUE SPENT", countNumbers(state.board) + " BLOCKS LEFT · U TO UNDO · R TO RESET");
    buzz();
  } else {
    const left = countNumbers(state.board);
    setStatus(result.waves > 1 ? "CHAIN x" + result.waves + " · " + left + " BLOCKS LEFT" : left + " BLOCKS LEFT · " + (state.queue.length - state.qi) + " PIECES IN QUEUE");
  }
  renderAll();
}

function logEvents(piece, col, result) {
  const tape = $("paper-tape");
  const li = document.createElement("li");
  let txt = String(state.drops).padStart(2, "0") + "  " + pieceLabel(piece) + " → c" + (col + 1);
  const parts = result.events.map((e) => {
    if (e.type === "divide") return e.before + "÷" + e.d + "=" + e.after + (e.vaporized ? " ✦" : "");
    if (e.type === "cancel") return e.v + "≡" + e.v + " ✦";
    return "÷" + e.d + "≡÷" + e.d;
  });
  if (parts.length) txt += "  " + parts.join(", ");
  li.textContent = txt;
  if (result.waves > 1) li.className = "chain";
  tape.prepend(li);
  while (tape.children.length > 12) tape.removeChild(tape.lastChild);
  const lastDiv = [...result.events].reverse().find((e) => e.type === "divide");
  $("reg-quotient").textContent = lastDiv ? (lastDiv.vaporized ? "1" : String(lastDiv.after)) : result.events.length ? "0" : pieceLabel(piece);
  $("combo-line").textContent = result.waves > 1 ? "CHAIN GRAVITY x" + result.waves : result.events.length ? "SLICED" : "STACKED";
}

function playResultSounds(result) {
  if (!result.events.length) return;
  result.events.forEach((e, i) => setTimeout(() => chime(i + (e.wave - 1) * 2, e.vaporized), i * 110));
}

function spawnFx(result) {
  const now = performance.now();
  for (const e of result.events) {
    state.fx.push({ col: e.col, at: e.at, t0: now, kind: e.vaporized || e.type !== "divide" ? "vapor" : "slice", wave: e.wave });
  }
}

async function finishPuzzle() {
  const par = state.puzzle.par;
  const stars = starsFor(true, state.drops, par);
  let card = null;
  if (state.mode === "daily") {
    card = buildDailyShareCard(state.date, { drops: state.drops, par, score: state.score, maxChain: state.maxChain, cleared: true });
  }
  showBanner("QUOTIENT CLEARED", starText(stars) + " · " + state.drops + " DROPS · PAR " + par + (state.mode === "challenge" && state.challengeId < CHALLENGES.length ? " · N FOR NEXT" : ""));
  chime(4, true);
  setStatus("CLEARED IN " + state.drops + " DROPS (PAR " + par + ")");
  const body = {
    expectedRevision: revision,
    mode: state.mode,
    challengeId: state.challengeId,
    date: state.date,
    moves: state.moves,
    timeMs: Date.now() - state.startedAt
  };
  const r = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 200 && typeof r.data.revision === "number") {
    revision = r.data.revision;
    if (r.data.state) progress = { ...progress, ...r.data.state };
    if (r.data.shareCard) card = r.data.shareCard;
  } else if (card) {
    // static hosting: keep local daily record
    try { localStorage.setItem("stacksplit_daily_" + state.date, card); } catch {}
  }
  if (card) $("share-card").textContent = card;
  $("revision-pill").textContent = "REV " + revision;
  renderChallengeList();
  renderStats();
}

function showBanner(title, sub) {
  const b = $("banner");
  b.innerHTML = "";
  b.append(document.createTextNode(title));
  if (sub) {
    const s = document.createElement("small");
    s.textContent = sub;
    b.append(s);
  }
  b.hidden = false;
}

function hint() {
  if (state.mode === "endless" || !state.puzzle?.solution) return;
  // Recompute a hint from the solver solution only at the start; otherwise suggest a productive column.
  const piece = currentPiece();
  if (!piece) return;
  let best = null;
  for (let c = 0; c < COLS; c++) {
    const r = dropPiece(state.board, c, piece);
    if (!r) continue;
    const merit = r.cleared * 10 + r.events.length * 3 + r.waves - r.board[c].length * 0.1;
    if (!best || merit > best.merit) best = { c, merit };
  }
  if (state.qi === 0 && state.puzzle.solution.length) best = { c: state.puzzle.solution[0], merit: 0 };
  if (best) {
    state.hintCol = best.c;
    state.col = best.c;
    setStatus("HINT · TRY COLUMN " + (best.c + 1));
    clack(1.3);
  }
  renderAll();
}

// ---------------- endless
function stepEndless(now) {
  const e = state.endless;
  if (!e || state.over || state.anim) return;
  const interval = fallIntervalMs(e.level);
  if (now - e.lastFall >= interval) {
    e.lastFall = now;
    e.fallY += 1;
    const piece = currentPiece();
    const landing = ROWS - state.board[state.col].length - 1;
    if (e.fallY > landing) landEndless();
  }
}

function landEndless() {
  const e = state.endless;
  const piece = currentPiece();
  if (!piece) return;
  const result = dropPiece(state.board, state.col, piece);
  if (!result) {
    state.over = true;
    buzz();
    finishEndless();
    return;
  }
  state.board = result.board;
  state.drops += 1;
  state.score += result.score + 2;
  state.cleared += result.cleared;
  state.maxChain = Math.max(state.maxChain, result.waves || 1);
  logEvents(piece, state.col, result);
  playResultSounds(result);
  spawnFx(result);
  e.bag.shift();
  if (e.bag.length < 4) refillBag();
  e.fallY = 0;
  e.lastFall = performance.now();
  if (state.board.some((c) => c.length >= ROWS)) {
    state.over = true;
    finishEndless();
  }
  renderAll();
}

function slamEndless() {
  if (state.over) return;
  landEndless();
  clack(0.9);
}

async function finishEndless() {
  showBanner("CARRIAGE JAMMED", "SCORE " + state.score + " · " + state.drops + " DROPS · R TO RESTART");
  setStatus("ENDLESS RUN OVER · SCORE " + state.score);
  const r = await api("/api/run/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedRevision: revision, mode: "endless", score: state.score, drops: state.drops, maxChain: state.maxChain })
  });
  if (r.status === 200 && typeof r.data.revision === "number") {
    revision = r.data.revision;
    if (r.data.state) progress = { ...progress, ...r.data.state };
  } else {
    try {
      const list = JSON.parse(localStorage.getItem("stacksplit_endless") || "[]");
      list.push({ score: state.score, playerName: "CURTA" });
      list.sort((a, b) => b.score - a.score);
      localStorage.setItem("stacksplit_endless", JSON.stringify(list.slice(0, 5)));
    } catch {}
  }
  $("revision-pill").textContent = "REV " + revision;
  renderLeaderboard();
}

// ---------------- rendering
const COL = {
  chassis: "#151412",
  well: "#0b0a08",
  cream: "#efe9dc",
  amber: "#ff9f1c",
  cobalt: "#3b82f6"
};

function layout() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w: rect.width, h: rect.height };
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawNumberBlock(x, y, s, v, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const pad = s * 0.06;
  // cream keycap
  const g = ctx.createLinearGradient(x, y, x, y + s);
  g.addColorStop(0, "#f8f3e8");
  g.addColorStop(1, "#d6ccb8");
  roundRect(x + pad, y + pad, s - pad * 2, s - pad * 2, s * 0.12);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = Math.max(1, s * 0.025);
  ctx.strokeStyle = "#8b806d";
  ctx.stroke();
  // inset Nixie window
  const ix = x + s * 0.17, iy = y + s * 0.17, iw = s * 0.66, ih = s * 0.66;
  roundRect(ix, iy, iw, ih, s * 0.08);
  ctx.fillStyle = "#0c0907";
  ctx.fill();
  ctx.strokeStyle = "#3a3026";
  ctx.lineWidth = 1;
  ctx.stroke();
  // ghost digit behind (Nixie stacked cathodes)
  const label = String(v);
  const fs = label.length > 2 ? s * 0.34 : s * 0.44;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 " + fs + "px 'DejaVu Sans Mono', Menlo, monospace";
  ctx.fillStyle = "rgba(255,159,28,0.13)";
  ctx.fillText("8".repeat(label.length), x + s / 2, y + s / 2 + s * 0.02);
  ctx.shadowColor = "rgba(255,140,20,0.85)";
  ctx.shadowBlur = s * 0.18;
  ctx.fillStyle = COL.amber;
  ctx.fillText(label, x + s / 2, y + s / 2 + s * 0.02);
  ctx.restore();
}

function drawBlade(x, y, s, d, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const pad = s * 0.06;
  // cobalt steel blade, diagonal edge
  const g = ctx.createLinearGradient(x, y, x + s, y + s);
  g.addColorStop(0, "#6aa3ff");
  g.addColorStop(0.5, "#3b82f6");
  g.addColorStop(1, "#1e3f9c");
  ctx.beginPath();
  ctx.moveTo(x + pad, y + s * 0.3);
  ctx.lineTo(x + s - pad, y + pad);
  ctx.lineTo(x + s - pad, y + s - pad);
  ctx.lineTo(x + pad, y + s - pad);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = Math.max(1, s * 0.03);
  ctx.strokeStyle = "#cfe0ff";
  ctx.stroke();
  // brushed lines
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(x + pad + 2, y + s * 0.3 + i * s * 0.15);
    ctx.lineTo(x + s - pad - 2, y + s * 0.12 + i * s * 0.15);
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 " + s * 0.36 + "px 'DejaVu Sans Mono', Menlo, monospace";
  ctx.fillStyle = "#f3f7ff";
  ctx.shadowColor = "rgba(10,30,90,0.8)";
  ctx.shadowBlur = 3;
  ctx.fillText("÷" + d, x + s / 2, y + s * 0.6);
  ctx.restore();
}

function drawPiece(piece, x, y, s, alpha = 1) {
  if (!piece) return;
  if (piece.k === "n") drawNumberBlock(x, y, s, piece.v, alpha);
  else drawBlade(x, y, s, piece.d, alpha);
}

function draw(now) {
  const { w, h } = layout();
  ctx.clearRect(0, 0, w, h);
  // chassis plate
  ctx.fillStyle = "#1b1916";
  ctx.fillRect(0, 0, w, h);
  const previewBand = state.mode !== "endless";
  const topBand = previewBand ? Math.max(58, h * 0.12) : Math.max(16, h * 0.045);
  const side = Math.max(14, w * 0.07);
  const bottom = Math.max(18, h * 0.045);
  const cell = Math.min((w - side * 2) / COLS, (h - topBand - bottom) / ROWS);
  const gw = cell * COLS;
  const gh = cell * ROWS;
  const ox = (w - gw) / 2;
  const oy = topBand + (h - topBand - bottom - gh) / 2;

  // column index dials
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 " + Math.max(8, cell * 0.28) + "px 'DejaVu Sans Mono', Menlo, monospace";
  const labelY = oy + gh + bottom / 2 + 2;
  for (let c = 0; c < COLS; c++) {
    ctx.fillStyle = c === state.col ? COL.amber : "#8d8371";
    ctx.fillText(String(c + 1), ox + c * cell + cell / 2, labelY);
  }

  // well
  roundRect(ox - 4, oy - 4, gw + 8, gh + 8, 5);
  ctx.fillStyle = COL.well;
  ctx.fill();
  ctx.strokeStyle = "#3b342b";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // column lanes
  for (let c = 0; c < COLS; c++) {
    ctx.fillStyle = c === state.col ? "rgba(255,159,28,0.06)" : c % 2 ? "rgba(255,255,255,0.012)" : "rgba(255,255,255,0.025)";
    ctx.fillRect(ox + c * cell, oy, cell, gh);
  }
  // grid ticks
  ctx.strokeStyle = "rgba(239,233,220,0.07)";
  ctx.lineWidth = 1;
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(ox, oy + r * cell);
    ctx.lineTo(ox + gw, oy + r * cell);
    ctx.stroke();
  }
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(ox + c * cell, oy);
    ctx.lineTo(ox + c * cell, oy + gh);
    ctx.stroke();
  }
  // danger line (top two rows)
  ctx.strokeStyle = "rgba(224,83,61,0.55)";
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(ox, oy + cell * 2);
  ctx.lineTo(ox + gw, oy + cell * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // hint column marker
  if (state.hintCol !== null) {
    ctx.strokeStyle = "rgba(127,176,255,0.9)";
    ctx.lineWidth = 2;
    ctx.strokeRect(ox + state.hintCol * cell + 2, oy + 2, cell - 4, gh - 4);
  }

  // settled cells
  if (state.board) {
    for (let c = 0; c < COLS; c++) {
      const col = state.board[c];
      for (let i = 0; i < col.length; i++) {
        const row = ROWS - 1 - i;
        drawPiece(col[i], ox + c * cell, oy + row * cell, cell);
      }
    }
  }

  // active piece
  const piece = currentPiece();
  if (piece && !state.over && !state.won && !state.anim) {
    const landingIdx = state.board[state.col].length;
    const landingRow = ROWS - 1 - landingIdx;
    if (state.mode === "endless") {
      const y = Math.min(state.endless.fallY, landingRow);
      // ghost
      drawPiece(piece, ox + state.col * cell, oy + landingRow * cell, cell, 0.18);
      drawPiece(piece, ox + state.col * cell, oy + y * cell, cell);
    } else {
      drawPiece(piece, ox + state.col * cell, oy + landingRow * cell, cell, 0.2);
      // Carriage preview sits above the well, clear of the column-number dials.
      const labelBand = 5;
      const ps = Math.max(18, Math.min(cell * 1.0, topBand - labelBand - 6));
      const pcx = ox + state.col * cell + cell / 2;
      const py = Math.max(1, (topBand - labelBand - ps) / 2);
      ctx.fillStyle = "#9c917f";
      ctx.font = "700 " + Math.max(8, cell * 0.2) + "px 'DejaVu Sans Mono', Menlo, monospace";
      ctx.textAlign = "right";
      ctx.fillText("NEXT", Math.max(30, ox - 6), py + ps / 2);
      ctx.textAlign = "center";
      // carriage rail under the preview
      ctx.strokeStyle = "rgba(127,176,255,0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox, topBand - labelBand + 1);
      ctx.lineTo(ox + gw, topBand - labelBand + 1);
      ctx.stroke();
      drawPiece(piece, pcx - ps / 2, py, ps);
      // guide line
      ctx.strokeStyle = piece.k === "b" ? "rgba(59,130,246,0.45)" : "rgba(255,159,28,0.4)";
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.moveTo(ox + state.col * cell + cell / 2, oy + cell);
      ctx.lineTo(ox + state.col * cell + cell / 2, oy + landingRow * cell);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // falling animation
  if (state.anim) {
    const a = state.anim;
    const dur = 160;
    const t = Math.min(1, (now - a.t0) / dur);
    const eased = t * t;
    const row = a.y + (a.target - a.y) * eased;
    drawPiece(a.piece, ox + a.col * cell, oy + row * cell, cell);
    if (t >= 1) settleTurn(a);
  }

  // fx
  state.fx = state.fx.filter((f) => now - f.t0 < 520);
  for (const f of state.fx) {
    const t = (now - f.t0) / 520;
    const row = ROWS - 1 - f.at;
    const cx = ox + f.col * cell + cell / 2;
    const cy = oy + row * cell + cell / 2;
    ctx.save();
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = f.kind === "vapor" ? COL.amber : "#9cc0ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, cell * (0.2 + t * 0.55), 0, Math.PI * 2);
    ctx.stroke();
    if (f.kind === "vapor") {
      ctx.fillStyle = COL.amber;
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2 + f.wave;
        ctx.fillRect(cx + Math.cos(ang) * cell * t * 0.7 - 1.5, cy + Math.sin(ang) * cell * t * 0.7 - 1.5, 3, 3);
      }
    }
    ctx.restore();
  }
}

// ---------------- UI sync
function renderChallengeList() {
  const ol = $("challenge-list");
  ol.innerHTML = "";
  CHALLENGES.forEach((c) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const rec = (progress.levels || []).find((l) => l.levelId === "challenge:" + c.id);
    b.innerHTML = '<span class="num">0' + c.id + '</span><span class="nm"></span><span class="stars">' + starText(rec ? rec.stars : 0) + "</span>";
    b.querySelector(".nm").textContent = c.name;
    if (state.mode === "challenge" && state.challengeId === c.id) b.classList.add("active");
    b.addEventListener("click", () => loadChallenge(c.id));
    li.append(b);
    ol.append(li);
  });
}

function renderLeaderboard() {
  const ol = $("leaderboard");
  ol.innerHTML = "";
  let rows = progress.leaderboard || [];
  if (!rows.length) {
    try { rows = JSON.parse(localStorage.getItem("stacksplit_endless") || "[]"); } catch { rows = []; }
  }
  if (!rows.length) {
    const li = document.createElement("li");
    li.textContent = "No runs yet";
    ol.append(li);
  }
  rows.slice(0, 5).forEach((r) => {
    const li = document.createElement("li");
    li.textContent = (r.playerName || "CURTA") + " · " + r.score;
    ol.append(li);
  });
}

function syncModeUi() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("challenge-list").hidden = state.mode !== "challenge";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("left-label").textContent = state.mode === "challenge" ? "FACTOR CHALLENGES" : state.mode === "daily" ? "DAILY QUOTIENT" : "ENDLESS CALCULUS";
  $("btn-undo").disabled = state.mode === "endless";
  $("btn-hint").disabled = state.mode === "endless";
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date;
    $("daily-streak").textContent = "STREAK " + (progress.streak?.current ?? progress.streak ?? 0);
    const run = (progress.dailyRuns || []).find((d) => d.dateStr === state.date);
    if (run?.shareGrid) $("share-card").textContent = run.shareGrid;
  }
  if (state.mode === "endless") $("endless-level").textContent = "LEVEL " + (state.endless?.level || 1);
  const p = state.puzzle;
  if (p) {
    $("puzzle-kicker").textContent = state.mode === "challenge" ? "CHALLENGE 0" + p.id + " · SOLVER-VERIFIED" : state.mode === "daily" ? "DAILY QUOTIENT · " + state.date + " · UTC SEED" : "ENDLESS CALCULUS · FACTOR-BALANCED BAG";
    $("puzzle-name").textContent = p.name;
    $("puzzle-brief").textContent = p.teaches || "";
  }
  renderChallengeList();
}

function renderTape() {
  const now = currentPiece();
  const el = $("piece-now");
  el.textContent = now ? pieceLabel(now) : "—";
  el.className = "tape-piece " + (now ? (now.k === "b" ? "is-blade" : "is-num") : "");
  const ol = $("tape-next");
  ol.innerHTML = "";
  const upcoming = state.mode === "endless" ? state.endless.bag.slice(1, 6) : state.queue.slice(state.qi + 1, state.qi + 6);
  upcoming.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = pieceLabel(p);
    li.className = p.k === "b" ? "is-blade" : "is-num";
    ol.append(li);
  });
}

function renderCensus() {
  const census = factorCensus(state.board || []);
  const box = $("census");
  box.innerHTML = "";
  const upcoming = state.mode === "endless" ? state.endless.bag : state.queue.slice(state.qi);
  PRIMES.forEach((p) => {
    const d = document.createElement("div");
    const blades = upcoming.filter((x) => x.k === "b" && x.d === p).length;
    d.innerHTML = '<span class="p">÷' + p + '</span><span class="c">' + census.all[p] + "</span>";
    d.title = census.all[p] + " blocks carry factor " + p + "; " + blades + " blades upcoming";
    box.append(d);
  });
  const balanced = state.mode === "endless" ? bagIsBalanced(state.board, state.endless.bag) : true;
  $("bag-note").textContent = state.mode === "endless" ? (balanced ? "BAG BALANCED · EVERY PRIME HAS A BLADE" : "BAG REFILL PENDING") : "QUEUE " + Math.max(0, state.queue.length - state.qi) + " LEFT · PAR " + (state.puzzle?.par ?? "—");
}

function renderStats() {
  $("stat-score").textContent = String(state.score);
  $("stat-drops").textContent = String(state.drops);
  $("stat-par").textContent = state.puzzle?.par ?? "—";
  $("stat-chain").textContent = "x" + state.maxChain;
  $("stat-cleared").textContent = String(state.cleared);
  const stars = state.won ? starsFor(true, state.drops, state.puzzle.par) : 0;
  $("stat-stars").textContent = state.mode === "endless" ? "—" : starText(stars);
  $("reg-chain").textContent = "x" + state.maxChain;
  $("reg-left").textContent = String(countNumbers(state.board || []));
  if (state.mode === "endless" && state.endless) $("endless-level").textContent = "LEVEL " + levelForDrops(state.drops);
}

function renderAll() {
  syncModeUi();
  renderTape();
  renderCensus();
  renderStats();
}

// ---------------- input
document.querySelectorAll(".mode").forEach((b) => {
  b.addEventListener("click", () => {
    const m = b.dataset.mode;
    if (m === "challenge") loadChallenge(state.challengeId);
    else if (m === "daily") loadDaily();
    else loadEndless();
    syncModeUi();
    renderAll();
  });
});
$("btn-left").addEventListener("click", () => moveCol(-1));
$("btn-right").addEventListener("click", () => moveCol(1));
$("btn-drop").addEventListener("click", () => dropTurn());
$("btn-undo").addEventListener("click", undo);
$("btn-hint").addEventListener("click", hint);
$("btn-reset").addEventListener("click", () => {
  if (state.mode === "challenge") loadChallenge(state.challengeId);
  else if (state.mode === "daily") loadDaily(state.date);
  else loadEndless();
});
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try {
    await navigator.clipboard.writeText(text);
    $("btn-share").textContent = "COPIED";
    setTimeout(() => ($("btn-share").textContent = "COPY SHARE CARD"), 1200);
  } catch {
    $("btn-share").textContent = "SELECT CARD TO COPY";
  }
});

window.addEventListener("keydown", (ev) => {
  if (ev.key === "ArrowLeft") { ev.preventDefault(); moveCol(-1); }
  else if (ev.key === "ArrowRight") { ev.preventDefault(); moveCol(1); }
  else if (ev.key === " " || ev.key === "Enter" || ev.key === "ArrowDown") { ev.preventDefault(); dropTurn(); }
  else if (ev.key === "u" || ev.key === "U") undo();
  else if (ev.key === "r" || ev.key === "R") $("btn-reset").click();
  else if (ev.key === "h" || ev.key === "H") hint();
  else if (ev.key === "n" || ev.key === "N") {
    if (state.mode === "challenge" && state.won && state.challengeId < CHALLENGES.length) loadChallenge(state.challengeId + 1);
  }
});

canvas.addEventListener("pointerdown", (ev) => {
  const rect = canvas.getBoundingClientRect();
  const x = ev.clientX - rect.left;
  const side = Math.max(14, rect.width * 0.07);
  const cell = Math.min((rect.width - side * 2) / COLS, rect.height / ROWS);
  const gw = cell * COLS;
  const ox = (rect.width - gw) / 2;
  const c = Math.floor((x - ox) / cell);
  if (c >= 0 && c < COLS) {
    if (state.col === c) dropTurn();
    else {
      state.col = c;
      state.hintCol = null;
      clack(1.15);
      renderAll();
    }
  }
});

// ---------------- loop
let last = performance.now();
function loop(now) {
  if (state.mode === "endless") stepEndless(now);
  draw(now);
  last = now;
  requestAnimationFrame(loop);
}

window.__FORGE_SMOKE__ = async () => {
  if (!state.board) return { ok: false };
  const ch = getChallenge(4);
  const rp = replayMoves(ch.board, ch.queue, ch.solution);
  const daily = getDailyPuzzle(utcDateKey());
  return { ok: ch.solverVerified && rp.cleared && daily.solverVerified, challenge4Cleared: rp.cleared, daily: daily.date, mode: state.mode };
};

window.__STACKSPLIT__ = {
  state,
  loadChallenge,
  loadDaily,
  loadEndless,
  dropTurn,
  moveCol,
  hint,
  solveCurrent() {
    if (!state.puzzle?.solution) return false;
    const sol = state.puzzle.solution;
    // replay from start then show
    resetRun();
    for (const c of sol) {
      const piece = currentPiece();
      const r = dropPiece(state.board, c, piece);
      if (!r) break;
      pushHistory();
      state.board = r.board;
      state.moves.push(c);
      state.qi += 1;
      state.drops += 1;
      state.score += r.score;
      state.cleared += r.cleared;
      state.maxChain = Math.max(state.maxChain, r.waves || 1);
      logEvents(piece, c, r);
    }
    if (isCleared(state.board)) {
      state.won = true;
      finishPuzzle();
    }
    renderAll();
    return state.won;
  },
  dropAt(c) {
    state.col = c;
    dropTurn();
  }
};

$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
loadChallenge(1);
await loadProgress();
syncModeUi();
renderAll();
requestAnimationFrame(loop);
void last;
void N;
void B;
void boardFromColumns;

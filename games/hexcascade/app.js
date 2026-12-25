// HexCascade client — canvas honeycomb well, procedural ceramic audio, ForgeKit persistence.
import {
  W, H, KILN_NAMES,
  clusterCells, ghostPiece, moveActive, rotateActive, softDrop, lockActive,
  createGame, getKilnPuzzle, getDailyPuzzle, getEndless, legalPlacements, applyPlacement,
  hexCenter, buildShareCard, dropIntervalMs, utcDateKey, downNeighbors
} from "./shared/hex.mjs";

const $ = (id) => document.getElementById(id);
const PALETTE = {
  1: { base: "#e0633c", light: "#f08a66", dark: "#9c3f24", name: "terracotta" },
  2: { base: "#f2b84b", light: "#f8d48a", dark: "#a87a22", name: "honey" },
  3: { base: "#6ba37d", light: "#93c2a2", dark: "#3f6d50", name: "celadon" }
};

const state = {
  mode: "kiln",
  kilnId: 1,
  date: utcDateKey(),
  puzzle: null,
  game: null,
  moves: [],
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  dropTimer: 0,
  lastTick: performance.now(),
  anim: null, // { waves, idx, phase, t }
  pendingResult: null,
  particles: [],
  flash: [],
  axes: { row: 0, q: 0, s: 0, ring: 0 },
  shareText: "",
  startedAt: performance.now(),
  hint: null,
  submitted: false
};

// ---------------- audio: warm ceramic clack + marimba chimes ----------------
const sound = (() => {
  let ctx = null;
  let muted = false;
  try { muted = localStorage.getItem("hexcascade_muted") === "1"; } catch {}
  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }
  function clack(strength = 1) {
    if (muted) return;
    const c = ac(); if (!c) return;
    const t = c.currentTime;
    const len = Math.floor(c.sampleRate * 0.06);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = c.createBufferSource(); src.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1800; bp.Q.value = 1.2;
    const g = c.createGain(); g.gain.value = 0.35 * strength;
    src.connect(bp).connect(g).connect(c.destination); src.start(t);
    const o = c.createOscillator(); o.type = "triangle"; o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.07);
    const og = c.createGain(); og.gain.setValueAtTime(0.25 * strength, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(og).connect(c.destination); o.start(t); o.stop(t + 0.1);
  }
  function tick() {
    if (muted) return;
    const c = ac(); if (!c) return;
    const t = c.currentTime;
    const o = c.createOscillator(); o.type = "sine"; o.frequency.value = 920;
    const g = c.createGain(); g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.05);
  }
  function chime(chain = 1, count = 1) {
    if (muted) return;
    const c = ac(); if (!c) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.7, 1318.5];
    const notes = Math.min(6, 2 + count);
    for (let i = 0; i < notes; i++) {
      const t = c.currentTime + i * 0.07;
      const f = scale[Math.min(scale.length - 1, i + Math.min(3, chain - 1))];
      const o = c.createOscillator(); o.type = "sine"; o.frequency.value = f;
      const o2 = c.createOscillator(); o2.type = "sine"; o2.frequency.value = f * 3.98;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.28, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      const g2 = c.createGain(); g2.gain.setValueAtTime(0.05, t); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g).connect(c.destination); o2.connect(g2).connect(c.destination);
      o.start(t); o.stop(t + 0.6); o2.start(t); o2.stop(t + 0.15);
    }
  }
  return {
    unlock: ac, clack, tick, chime,
    toggle() { muted = !muted; try { localStorage.setItem("hexcascade_muted", muted ? "1" : "0"); } catch {} return muted; },
    isMuted: () => muted
  };
})();

// ---------------- persistence ----------------
async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}
async function loadProgress() {
  try {
    const { data } = await api("/api/state?date=" + state.date);
    if (typeof data.revision === "number") state.revision = data.revision;
    state.progress.levels = data.levels || [];
    state.progress.dailyRuns = data.dailyRuns || [];
    state.progress.streak = data.streak ? data.streak.currentStreak : 0;
    state.progress.leaderboard = data.leaderboard || [];
  } catch {}
  $("revision-pill").textContent = "REV " + state.revision;
  renderKilnList();
  renderSide();
}

async function submitRun() {
  if (state.submitted) return;
  state.submitted = true;
  const g = state.game;
  const body = { mode: state.mode, id: state.kilnId, date: state.date, seed: "cascade", moves: state.moves, expectedRevision: state.revision, timeMs: Math.round(performance.now() - state.startedAt) };
  try {
    let { res, data } = await api("/api/run/submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409 && typeof data.currentRevision === "number") {
      body.expectedRevision = data.currentRevision;
      ({ res, data } = await api("/api/run/submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
    }
    if (typeof data.revision === "number") state.revision = data.revision;
    if (data.state) {
      state.progress.levels = data.state.levels || [];
      state.progress.dailyRuns = data.state.dailyRuns || [];
      state.progress.streak = data.state.streak ? data.state.streak.currentStreak : 0;
      state.progress.leaderboard = data.state.leaderboard || [];
    }
    if (data.shareCard) state.shareText = data.shareCard;
  } catch {}
  if (!state.shareText && state.mode === "daily") {
    state.shareText = buildShareCard({ dateStr: state.date, score: g.score, clears: g.clears, maxChain: g.maxChain, pieces: g.piecesPlaced, won: g.won });
  }
  $("revision-pill").textContent = "REV " + state.revision;
  renderKilnList();
  renderSide();
}

// ---------------- setup ----------------
function renderKilnList() {
  const ol = $("kiln-list");
  ol.innerHTML = "";
  KILN_NAMES.forEach((name, i) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const rec = state.progress.levels.find((l) => l.levelId === "kiln:" + (i + 1));
    const stars = rec ? rec.stars : 0;
    b.innerHTML = `<span class="num">${String(i + 1).padStart(2, "0")}</span><span class="nm">${name}</span><span class="stars">${"★".repeat(stars)}${"☆".repeat(3 - stars)}</span>`;
    if (state.mode === "kiln" && state.kilnId === i + 1) b.classList.add("active");
    b.addEventListener("click", () => { state.kilnId = i + 1; setMode("kiln"); });
    li.appendChild(b);
    ol.appendChild(li);
  });
}

function renderSide() {
  $("kiln-panel").hidden = state.mode !== "kiln";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("daily-date").textContent = state.date;
  $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  if (state.shareText) $("share-card").textContent = state.shareText;
  const best = state.progress.leaderboard && state.progress.leaderboard[0];
  $("endless-best").textContent = "BEST " + (best ? best.score : "—");
  const lb = $("leaderboard");
  lb.innerHTML = (state.progress.leaderboard || []).slice(0, 5).map((e) => `<li>${e.playerName || e.player_name || "KILN"} · ${e.score}</li>`).join("");
  $("btn-hint").style.display = state.mode === "endless" ? "none" : "";
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  loadPuzzle();
}

function loadPuzzle() {
  state.anim = null;
  state.particles = [];
  state.moves = [];
  state.submitted = false;
  state.hint = null;
  state.axes = { row: 0, q: 0, s: 0, ring: 0 };
  state.startedAt = performance.now();
  state.dropTimer = 0;
  $("banner").hidden = true;
  if (state.mode === "kiln") {
    const p = getKilnPuzzle(state.kilnId);
    state.puzzle = p;
    state.game = createGame({ board: p.board, queue: p.queue, pieceLimit: p.pieceLimit, goal: p.goal });
    $("kicker").textContent = "KILN " + String(p.id).padStart(2, "0") + " · " + p.name.toUpperCase();
    $("goal-line").textContent = `Shatter ${p.goal.target} lines or rings within ${p.pieceLimit} clusters`;
  } else if (state.mode === "daily") {
    const p = getDailyPuzzle(state.date);
    state.puzzle = p;
    state.game = createGame({ board: p.board, queue: p.queue, pieceLimit: p.pieceLimit, goal: p.goal });
    $("kicker").textContent = "DAILY COMB · " + state.date + " · SEED " + p.dailySeed.toString(16).toUpperCase();
    $("goal-line").textContent = `Shatter ${p.goal.target} lines or rings within ${p.pieceLimit} clusters`;
  } else {
    const p = getEndless("cascade");
    state.puzzle = p;
    state.game = createGame({ seed: p.seed, queue: p.queue });
    $("kicker").textContent = "ENDLESS CASCADE · SEED " + p.seed.toString(16).toUpperCase();
    $("goal-line").textContent = "Keep the honeycomb clear as the kiln heats up";
  }
  $("status-line").textContent = compact || window.innerWidth <= 760 ? "ROTATE 60° · DROP" : "KILN LOADED · ROTATE IN 60° STEPS · DROP THE CLUSTER";
  $("chain-line").textContent = "AVALANCHE IDLE";
  renderKilnList();
  renderSide();
  updateHud();
}

function level() {
  const g = state.game;
  return state.mode === "endless" ? 1 + Math.floor(g.piecesPlaced / 10) : 1;
}

function updateHud() {
  const g = state.game;
  $("stat-score").textContent = g.score;
  $("stat-clears").textContent = g.goal ? `${g.clears}/${g.goal.target}` : g.clears;
  $("stat-chain").textContent = "x" + Math.max(1, g.lastWaves.length ? g.lastWaves[g.lastWaves.length - 1].chain : 1);
  $("stat-bestchain").textContent = "x" + Math.max(1, g.maxChain);
  $("stat-pieces").textContent = g.pieceLimit ? `${g.piecesPlaced}/${g.pieceLimit}` : g.piecesPlaced;
  $("stat-level").textContent = level();
  $("ax-row").textContent = state.axes.row;
  $("ax-q").textContent = state.axes.q;
  $("ax-s").textContent = state.axes.s;
  $("ax-ring").textContent = state.axes.ring;
  const heat = Math.min(1, 0.18 + g.clears * 0.06 + (level() - 1) * 0.08 + g.maxChain * 0.05);
  $("temp-fill").style.width = Math.round(heat * 100) + "%";
  $("temp-label").textContent = "KILN " + Math.round(820 + heat * 480) + "°C";
}

// ---------------- actions ----------------
function busy() { return !!state.anim || !state.game || state.game.over; }

function act(a) {
  sound.unlock();
  if (busy()) return;
  const g = state.game;
  if (a === "left" && moveActive(g, -1)) sound.tick();
  if (a === "right" && moveActive(g, 1)) sound.tick();
  if (a === "cw" && rotateActive(g, 1)) sound.tick();
  if (a === "ccw" && rotateActive(g, -1)) sound.tick();
  if (a === "down") { if (!softDrop(g)) { recordMove(g); finishLock(lockActive(g)); } else state.dropTimer = 0; }
  if (a === "drop") {
    while (softDrop(g)) { /* fall */ }
    recordMove(g);
    finishLock(lockActive(g));
    sound.clack(1.2);
  }
  state.hint = null;
  updateHud();
}

function recordMove(g) {
  if (g.active) state.moves.push({ rot: g.active.rot, c: g.active.c });
}

function finishLock(result) {
  if (!result) return;
  const g = state.game;
  if (result.waves && result.waves.length) {
    state.anim = { waves: result.waves, idx: 0, phase: "flash", t: 0 };
    startWave();
  } else {
    sound.clack(0.8);
  }
  if (g.over) state.pendingResult = true;
  if (g.over && !state.anim) showEnd();
}

function startWave() {
  const w = state.anim.waves[state.anim.idx];
  for (const l of w.lines) state.axes[l.axis]++;
  state.axes.ring += w.rings.length;
  sound.chime(w.chain, w.lines.length + w.rings.length);
  const label = [];
  if (w.axes.row) label.push(w.axes.row + " ROW");
  if (w.axes.q) label.push(w.axes.q + " DIAG \\");
  if (w.axes.s) label.push(w.axes.s + " DIAG /");
  if (w.rings.length) label.push(w.rings.length + " RING");
  $("chain-line").textContent = "CHAIN x" + w.chain + " · " + label.join(" + ") + " · +" + w.gained;
  for (const [c, r] of w.cleared) {
    const col = PALETTE[w.before[r][c]] || PALETTE[1];
    for (let k = 0; k < 5; k++) {
      state.particles.push({ c, r, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 2.5, life: 1, color: k % 2 ? col.base : col.light, size: 2 + Math.random() * 3 });
    }
  }
}

function showEnd() {
  const g = state.game;
  const b = $("banner");
  let title, sub;
  if (state.mode === "endless") {
    title = "KILN OVERFLOW";
    sub = "SCORE " + g.score + " · CLEARS " + g.clears + " · BEST CHAIN x" + Math.max(1, g.maxChain);
  } else if (g.won) {
    title = state.mode === "daily" ? "DAILY COMB FIRED" : "KILN FIRED";
    sub = "SCORE " + g.score + " · CLEARS " + g.clears + " · REFIRE TO REPLAY";
  } else {
    title = "UNDERFIRED";
    sub = "CLEARS " + g.clears + "/" + g.goal.target + " · REFIRE TO RETRY";
  }
  b.innerHTML = "<b>" + title + "</b><span>" + sub + "</span>";
  b.hidden = false;
  $("status-line").textContent = window.innerWidth <= 760 ? title : title + " · " + sub;
  submitRun();
}

function showHint() {
  if (busy() || state.mode === "endless") return;
  const g = state.game;
  const opts = legalPlacements(g).filter((o) => !o.result.over || o.result.won);
  let best = null, bv = -Infinity;
  for (const o of opts) {
    const v = o.result.clears * 1000 + o.result.maxChain * 100 + o.result.score;
    if (v > bv) { bv = v; best = o; }
  }
  if (!best) return;
  const t = structuredClone(g);
  for (let k = 0; k < best.rot; k++) rotateActive(t, 1);
  let guard = 0;
  while (t.active && t.active.c > best.c && guard++ < 20) if (!moveActive(t, -1)) break;
  while (t.active && t.active.c < best.c && guard++ < 40) if (!moveActive(t, 1)) break;
  state.hint = ghostPiece(t);
  $("status-line").textContent = "KILN HINT · GHOST OUTLINE MARKS A STRONG PLACEMENT";
}

// ---------------- rendering ----------------
const well = $("well");
const ctx = well.getContext("2d");
let SIZE = 31;
let OX = 262;
let OY = 64;
let compact = false;
function layoutCanvas() {
  const mobile = window.innerWidth <= 760;
  if (mobile === compact && well.dataset.laid) return;
  compact = mobile;
  well.dataset.laid = "1";
  if (mobile) { well.width = 470; well.height = 760; SIZE = 31; OX = 37; OY = 64; }
  else { well.width = 920; well.height = 760; SIZE = 31; OX = 262; OY = 64; }
}
window.addEventListener("resize", () => { well.dataset.laid = ""; layoutCanvas(); });

function px(c, r) {
  const [x, y] = hexCenter(c, r);
  return [OX + x * SIZE, OY + y * SIZE];
}

function hexPath(c2, x, y, s) {
  c2.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 180 * (60 * i - 30);
    const hx = x + s * Math.cos(a);
    const hy = y + s * Math.sin(a);
    if (i === 0) c2.moveTo(hx, hy); else c2.lineTo(hx, hy);
  }
  c2.closePath();
}

function drawTile(c2, x, y, color, s = SIZE * 0.92, alpha = 1) {
  const p = PALETTE[color] || PALETTE[1];
  c2.save();
  c2.globalAlpha = alpha;
  hexPath(c2, x, y + 2.2, s);
  c2.fillStyle = "#0b0908";
  c2.fill();
  hexPath(c2, x, y, s);
  const grad = c2.createLinearGradient(x - s, y - s, x + s, y + s);
  grad.addColorStop(0, p.light);
  grad.addColorStop(0.45, p.base);
  grad.addColorStop(1, p.dark);
  c2.fillStyle = grad;
  c2.fill();
  c2.lineWidth = 1.4;
  c2.strokeStyle = "rgba(23,20,18,0.75)";
  c2.stroke();
  // glaze highlight arc
  c2.beginPath();
  c2.arc(x - s * 0.22, y - s * 0.28, s * 0.34, Math.PI * 1.05, Math.PI * 1.55);
  c2.strokeStyle = "rgba(255,248,232,0.55)";
  c2.lineWidth = 2;
  c2.stroke();
  // stamped maker mark
  c2.beginPath();
  c2.arc(x, y + s * 0.12, s * 0.13, 0, Math.PI * 2);
  c2.strokeStyle = "rgba(23,20,18,0.28)";
  c2.lineWidth = 1.2;
  c2.stroke();
  c2.restore();
}

function drawSocket(c2, x, y) {
  hexPath(c2, x, y, SIZE * 0.9);
  c2.fillStyle = "#1d1815";
  c2.fill();
  c2.lineWidth = 1;
  c2.strokeStyle = "rgba(237,230,214,0.07)";
  c2.stroke();
}

function boardForDraw() {
  const a = state.anim;
  if (!a) return state.game.board;
  const w = a.waves[a.idx];
  if (a.phase === "flash") return w.before;
  if (a.phase === "shatter") {
    const b = w.before.map((row) => row.slice());
    return b;
  }
  if (a.phase === "fall") {
    // interpolate gravity steps
    const steps = w.gravitySteps;
    const k = Math.min(steps.length, Math.floor(a.t / 0.09));
    let b = w.before.map((row) => row.slice());
    for (const [c, r] of w.cleared) b[r][c] = 0;
    for (let i = 0; i < k; i++) for (const m of steps[i]) { b[m.to[1]][m.to[0]] = m.color; b[m.from[1]][m.from[0]] = 0; }
    return b;
  }
  return w.after;
}

function draw() {
  const g = state.game;
  if (!g) return;
  layoutCanvas();
  const c2 = ctx;
  c2.clearRect(0, 0, well.width, well.height);
  // kiln chamber backdrop
  const bg = c2.createLinearGradient(0, 0, 0, well.height);
  bg.addColorStop(0, "#1b1714");
  bg.addColorStop(1, "#241a14");
  c2.fillStyle = bg;
  c2.fillRect(0, 0, well.width, well.height);
  // brick courses
  c2.strokeStyle = "rgba(237,230,214,0.035)";
  c2.lineWidth = 1;
  for (let y = 0; y < well.height; y += 22) {
    c2.beginPath(); c2.moveTo(0, y); c2.lineTo(well.width, y); c2.stroke();
    const off = (y / 22) % 2 ? 0 : 24;
    for (let x = off; x < well.width; x += 48) { c2.beginPath(); c2.moveTo(x, y); c2.lineTo(x, y + 22); c2.stroke(); }
  }
  if (!compact) drawSideGauges(c2);
  // well frame
  const [lx] = px(0, 0);
  const left = px(0, 0)[0] - SIZE * 1.05;
  const right = px(W - 1, 1)[0] + SIZE * 1.05;
  const top = OY - SIZE * 1.9;
  const bottom = px(0, H - 1)[1] + SIZE * 1.15;
  c2.fillStyle = "#120f0d";
  c2.fillRect(left - 8, top, right - left + 16, bottom - top + 8);
  c2.strokeStyle = "#4a3b30";
  c2.lineWidth = 3;
  c2.strokeRect(left - 8, top, right - left + 16, bottom - top + 8);
  c2.strokeStyle = "rgba(242,184,75,0.35)";
  c2.lineWidth = 1;
  c2.strokeRect(left - 4, top + 4, right - left + 8, bottom - top);
  // rim label
  c2.fillStyle = "rgba(237,230,214,0.45)";
  c2.font = "10px Menlo, monospace";
  c2.fillText("KILN RIM", left - 4, top - 6);
  c2.fillText("3-AXIS WELL · 7 × " + H, right - 118, top - 6);

  const board = boardForDraw();
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const [x, y] = px(c, r);
    if (!board[r][c]) drawSocket(c2, x, y);
  }
  const a = state.anim;
  const flashSet = new Set();
  if (a && (a.phase === "flash" || a.phase === "shatter")) {
    for (const [c, r] of a.waves[a.idx].cleared) flashSet.add(c + "," + r);
  }
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    if (!board[r][c]) continue;
    const [x, y] = px(c, r);
    if (flashSet.has(c + "," + r)) {
      const k = a.phase === "shatter" ? Math.max(0.1, 1 - a.t / 0.28) : 1;
      drawTile(c2, x, y, board[r][c], SIZE * 0.92 * (a.phase === "shatter" ? 0.6 + 0.4 * k : 1), a.phase === "shatter" ? k : 1);
      hexPath(c2, x, y, SIZE * 0.92);
      c2.strokeStyle = "#fff3d6";
      c2.lineWidth = 2.5;
      c2.stroke();
    } else drawTile(c2, x, y, board[r][c]);
  }
  // axis guides on flash: draw lines through cleared axes
  if (a && a.phase === "flash") {
    const w = a.waves[a.idx];
    c2.save();
    c2.globalAlpha = 0.8;
    for (const l of w.lines) {
      const p0 = px(l.cells[0][0], l.cells[0][1]);
      const p1 = px(l.cells[l.cells.length - 1][0], l.cells[l.cells.length - 1][1]);
      c2.strokeStyle = l.axis === "row" ? "#e0633c" : "#f2b84b";
      c2.lineWidth = 3;
      c2.beginPath(); c2.moveTo(p0[0], p0[1]); c2.lineTo(p1[0], p1[1]); c2.stroke();
    }
    for (const ring of w.rings) {
      const [x, y] = px(ring.core[0], ring.core[1]);
      c2.strokeStyle = "#6ba37d";
      c2.lineWidth = 3;
      c2.beginPath(); c2.arc(x, y, SIZE * 1.55, 0, Math.PI * 2); c2.stroke();
    }
    c2.restore();
  }

  // active + ghost
  if (!a && g.active && !g.over) {
    const ghost = ghostPiece(g);
    for (const [c, r] of clusterCells(ghost)) {
      if (r < 0) continue;
      const [x, y] = px(c, r);
      hexPath(c2, x, y, SIZE * 0.86);
      c2.strokeStyle = "rgba(237,230,214,0.35)";
      c2.setLineDash([4, 4]);
      c2.lineWidth = 1.5;
      c2.stroke();
      c2.setLineDash([]);
    }
    for (const [c, r] of clusterCells(g.active)) {
      const [x, y] = px(c, Math.max(r, -1));
      drawTile(c2, x, y - (r < 0 ? SIZE * 0.2 : 0), g.active.color);
    }
  }
  if (state.hint && !a) {
    for (const [c, r] of clusterCells(state.hint)) {
      if (r < 0) continue;
      const [x, y] = px(c, r);
      hexPath(c2, x, y, SIZE * 0.8);
      c2.strokeStyle = "#f2b84b";
      c2.lineWidth = 3;
      c2.stroke();
    }
  }
  // particles
  for (const p of state.particles) {
    const [x, y] = px(p.c, p.r);
    c2.globalAlpha = Math.max(0, p.life);
    c2.fillStyle = p.color;
    c2.fillRect(x + p.vx * 18 * (1 - p.life), y + p.vy * 18 * (1 - p.life) + 30 * (1 - p.life) * (1 - p.life), p.size, p.size);
  }
  c2.globalAlpha = 1;
  // floor glow
  const glow = c2.createLinearGradient(0, bottom - 40, 0, bottom + 8);
  glow.addColorStop(0, "rgba(224,99,60,0)");
  glow.addColorStop(1, "rgba(224,99,60,0.22)");
  c2.fillStyle = glow;
  c2.fillRect(left - 6, bottom - 40, right - left + 12, 46);
  drawNext();
}

function drawNext() {
  const nc = $("next");
  const n = nc.getContext("2d");
  n.clearRect(0, 0, nc.width, nc.height);
  const g = state.game;
  const s = 13;
  for (let i = 0; i < 3; i++) {
    const def = g.queue[(g.index + 1 + i) % g.queue.length];
    const cx = 46 + i * 84;
    const cy = 50;
    n.fillStyle = "rgba(237,230,214,0.4)";
    n.font = "9px Menlo, monospace";
    n.fillText(i === 0 ? "NEXT" : "+" + (i + 1), cx - 34, 14);
    for (const [c, r] of clusterCells({ shape: def.shape, color: def.color, rot: 0, c: 3, r: 6 })) {
      const [x, y] = hexCenter(c, r);
      const [x0, y0] = hexCenter(3, 6);
      drawTile(n, cx + (x - x0) * s, cy + (y - y0) * s, def.color, s * 0.9);
    }
  }
}


function drawSideGauges(c2) {
  const g = state.game;
  // Left: three-axis compass rose etched into the kiln wall
  const cx = 118, cy = 210, R = 74;
  c2.save();
  c2.strokeStyle = "rgba(237,230,214,0.32)";
  c2.lineWidth = 1;
  hexPath(c2, cx, cy, R + 16);
  c2.stroke();
  hexPath(c2, cx, cy, R + 8);
  c2.setLineDash([2, 4]);
  c2.stroke();
  c2.setLineDash([]);
  const axes = [
    { ang: 0, label: "ROW", color: "#e0633c", n: state.axes.row },
    { ang: Math.PI / 3, label: "DIAG \\", color: "#f2b84b", n: state.axes.q },
    { ang: -Math.PI / 3, label: "DIAG /", color: "#6ba37d", n: state.axes.s }
  ];
  c2.font = "11px Menlo, monospace";
  for (const ax of axes) {
    const dx = Math.cos(ax.ang) * R, dy = Math.sin(ax.ang) * R;
    c2.strokeStyle = ax.color;
    c2.lineWidth = ax.n ? 4 : 2;
    c2.globalAlpha = ax.n ? 1 : 0.85;
    c2.beginPath(); c2.moveTo(cx - dx, cy - dy); c2.lineTo(cx + dx, cy + dy); c2.stroke();
    c2.globalAlpha = 1;
  }
  hexPath(c2, cx, cy, 16);
  c2.fillStyle = state.axes.ring ? "#6ba37d" : "#2a231e";
  c2.fill();
  c2.strokeStyle = "#ede6d6";
  c2.stroke();
  c2.fillStyle = "rgba(237,230,214,0.7)";
  c2.textAlign = "center";
  c2.fillText("AXIS COMPASS", cx, cy + R + 44);
  c2.fillStyle = "#e0633c"; c2.fillText("ROW " + state.axes.row, cx, cy + R + 66);
  c2.fillStyle = "#f2b84b"; c2.fillText("DIAG " + (state.axes.q + state.axes.s), cx, cy + R + 84);
  c2.fillStyle = "#6ba37d"; c2.fillText("RINGS " + state.axes.ring, cx, cy + R + 102);
  c2.textAlign = "left";

  // Left lower: firing log
  c2.fillStyle = "rgba(237,230,214,0.55)";
  c2.font = "10px Menlo, monospace";
  c2.fillText("FIRING LOG", 40, 470);
  const log = (g.chainEvents || []).slice(-6);
  for (let i = 0; i < 6; i++) {
    const y = 492 + i * 26;
    c2.strokeStyle = "rgba(237,230,214,0.12)";
    c2.strokeRect(40, y - 14, 156, 20);
    if (log[i]) {
      c2.fillStyle = "#f2b84b";
      c2.fillText("CHAIN x" + log[i], 48, y);
      for (let k = 0; k < Math.min(6, log[i]); k++) {
        hexPath(c2, 128 + k * 11, y - 4, 4.5);
        c2.fillStyle = k % 2 ? "#e0633c" : "#f2b84b";
        c2.fill();
      }
    } else {
      c2.fillStyle = "rgba(237,230,214,0.2)";
      c2.fillText("—", 48, y);
    }
  }

  // Right: pyrometer column
  const px0 = 800, py0 = 120, ph = 420, pw = 26;
  c2.fillStyle = "rgba(237,230,214,0.6)";
  c2.fillText("PYROMETER", px0 - 14, py0 - 16);
  c2.fillStyle = "#0f0d0b";
  c2.fillRect(px0, py0, pw, ph);
  const heat = Math.min(1, 0.18 + g.clears * 0.06 + (level() - 1) * 0.08 + g.maxChain * 0.05);
  const grad = c2.createLinearGradient(0, py0 + ph, 0, py0);
  grad.addColorStop(0, "#7a2e1c");
  grad.addColorStop(0.5, "#e0633c");
  grad.addColorStop(1, "#f2b84b");
  c2.fillStyle = grad;
  c2.fillRect(px0 + 3, py0 + ph - (ph - 6) * heat - 3, pw - 6, (ph - 6) * heat);
  c2.strokeStyle = "#4a3b30";
  c2.lineWidth = 2;
  c2.strokeRect(px0, py0, pw, ph);
  c2.font = "10px Menlo, monospace";
  for (let i = 0; i <= 6; i++) {
    const y = py0 + ph - (ph * i) / 6;
    c2.strokeStyle = "rgba(237,230,214,0.35)";
    c2.lineWidth = 1;
    c2.beginPath(); c2.moveTo(px0 + pw, y); c2.lineTo(px0 + pw + (i % 2 ? 6 : 12), y); c2.stroke();
    if (i % 2 === 0) {
      c2.fillStyle = "rgba(237,230,214,0.55)";
      c2.fillText(String(800 + i * 100) + "°", px0 + pw + 16, y + 3);
    }
  }
  // Right lower: cluster tally as stacked hex stamps
  c2.fillStyle = "rgba(237,230,214,0.6)";
  c2.fillText("CLUSTER TALLY", px0 - 14, 590);
  const placed = g.piecesPlaced;
  const limit = g.pieceLimit || 24;
  for (let i = 0; i < Math.min(limit, 24); i++) {
    const col = i % 6, row = Math.floor(i / 6);
    const x = px0 - 6 + col * 16 + (row % 2 ? 8 : 0);
    const y = 612 + row * 15;
    hexPath(c2, x, y, 6.5);
    c2.fillStyle = i < placed ? "#e0633c" : "#241e1a";
    c2.fill();
    c2.strokeStyle = "rgba(237,230,214,0.25)";
    c2.stroke();
  }
  c2.restore();
}

// ---------------- loop ----------------
function step(now) {
  const dt = Math.min(0.05, (now - state.lastTick) / 1000);
  state.lastTick = now;
  const g = state.game;
  if (state.anim) {
    const a = state.anim;
    a.t += dt;
    const w = a.waves[a.idx];
    if (a.phase === "flash" && a.t > 0.32) { a.phase = "shatter"; a.t = 0; }
    else if (a.phase === "shatter" && a.t > 0.28) { a.phase = "fall"; a.t = 0; }
    else if (a.phase === "fall" && a.t > w.gravitySteps.length * 0.09 + 0.12) {
      a.idx++;
      if (a.idx >= a.waves.length) {
        state.anim = null;
        if (state.pendingResult && g.over) { state.pendingResult = false; showEnd(); }
      } else { a.phase = "flash"; a.t = 0; startWave(); }
      updateHud();
    }
  } else if (g && !g.over && g.active && state.mode === "endless") {
    state.dropTimer += dt * 1000;
    if (state.dropTimer >= dropIntervalMs(level())) {
      state.dropTimer = 0;
      if (!softDrop(g)) { recordMove(g); finishLock(lockActive(g)); }
      updateHud();
    }
  }
  for (const p of state.particles) p.life -= dt * 1.6;
  state.particles = state.particles.filter((p) => p.life > 0);
  draw();
  requestAnimationFrame(step);
}

// ---------------- input ----------------
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
document.querySelectorAll(".pad").forEach((b) => b.addEventListener("click", () => act(b.dataset.act)));
$("btn-restart").addEventListener("click", () => loadPuzzle());
$("btn-hint").addEventListener("click", showHint);
$("btn-mute").addEventListener("click", () => {
  const m = sound.toggle();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY COMB CARD"), 1200); } catch {}
});
window.addEventListener("keydown", (ev) => {
  const k = ev.key;
  if (["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", " ", "x", "X", "z", "Z"].includes(k)) ev.preventDefault();
  if (k === "ArrowLeft") act("left");
  else if (k === "ArrowRight") act("right");
  else if (k === "ArrowDown") act("down");
  else if (k === "ArrowUp" || k === "x" || k === "X") act("cw");
  else if (k === "z" || k === "Z") act("ccw");
  else if (k === " ") act("drop");
  else if (k === "r" || k === "R") loadPuzzle();
});

// swipe on well
let touch = null;
well.addEventListener("pointerdown", (e) => { touch = { x: e.clientX, y: e.clientY, t: performance.now() }; });
well.addEventListener("pointerup", (e) => {
  if (!touch) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  touch = null;
  if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return act("cw");
  if (Math.abs(dx) > Math.abs(dy)) act(dx > 0 ? "right" : "left");
  else if (dy > 40) act("drop");
  else if (dy > 12) act("down");
});

window.__FORGE_SMOKE__ = async () => {
  if (!state.game) return { ok: false };
  return { ok: true, mode: state.mode, tiles: state.game.board.flat().filter(Boolean).length, queue: state.game.queue.length };
};
window.__HEXCASCADE__ = {
  state,
  act,
  loadPuzzle,
  setMode,
  playSolution() {
    const p = state.puzzle;
    if (!p || !p.solution) return false;
    for (const mv of p.solution) {
      if (state.game.over) break;
      // apply instantly without animation for captures
      applyPlacement(state.game, mv);
      state.moves.push(mv);
    }
    state.anim = null;
    updateHud();
    if (state.game.over) showEnd();
    return state.game.won;
  },
  playMoves(list) {
    for (const mv of list) {
      const g = state.game;
      if (g.over) break;
      for (let k = 0; k < mv.rot; k++) rotateActive(g, 1);
      let guard = 0;
      while (g.active && g.active.c > mv.c && guard++ < 20) if (!moveActive(g, -1)) break;
      while (g.active && g.active.c < mv.c && guard++ < 40) if (!moveActive(g, 1)) break;
      act("drop");
    }
  },
  dropNext() {
    if (busy()) return;
    act("drop");
  }
};

$("btn-mute").textContent = sound.isMuted() ? "SOUND OFF" : "SOUND ON";
renderKilnList();
await loadProgress();
loadPuzzle();
requestAnimationFrame(step);
void downNeighbors;

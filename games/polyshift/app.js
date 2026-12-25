// PolyShift client — canvas drafting board, procedural Web Audio, local + server persistence.
import * as E from "./shared/engine.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("board");
const ctx = canvas.getContext("2d");

const COLORS = {
  0: null,
  1: "#2a6fdb", // I cobalt
  2: "#f2b705", // O ochre
  3: "#e63946", // T vermilion
  4: "#f4f1ea", // S ivory
  5: "#e63946",
  6: "#2a6fdb",
  7: "#f2b705",
  8: "#f4f1ea"
};
const TYPE_COLOR = { I: "#2a6fdb", O: "#f2b705", T: "#e63946", S: "#f4f1ea", Z: "#e63946", J: "#2a6fdb", L: "#f2b705" };
const INK = "#121316";
const IVORY = "#f4f1ea";

// ---------------- audio ----------------
const audio = {
  ctx: null,
  muted: false,
  init() {
    try { this.muted = localStorage.getItem("polyshift_muted") === "1"; } catch {}
    this.sync();
  },
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  },
  sync() {
    const b = $("btn-mute");
    b.textContent = this.muted ? "SOUND OFF" : "SOUND ON";
    b.setAttribute("aria-pressed", String(this.muted));
  },
  toggle() {
    this.muted = !this.muted;
    try { localStorage.setItem("polyshift_muted", this.muted ? "1" : "0"); } catch {}
    this.sync();
    if (!this.muted) this.click();
  },
  env(node, t, a, d, peak) {
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(peak, t + a);
    node.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  },
  tone(freq, dur, type = "square", peak = 0.12, delay = 0) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    this.env(g, t, 0.005, dur, peak);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  },
  thud(power = 1) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    this.env(g, t, 0.004, 0.2, 0.35 * power);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + 0.25);
    // mechanical clack
    const n = this.ctx.createBuffer(1, 1200, this.ctx.sampleRate);
    const d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = this.ctx.createBufferSource();
    src.buffer = n;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1800;
    const ng = this.ctx.createGain();
    ng.gain.value = 0.18 * power;
    src.connect(bp).connect(ng).connect(this.ctx.destination);
    src.start(t);
  },
  click() { this.tone(1250, 0.035, "square", 0.06); },
  move() { this.tone(520, 0.025, "triangle", 0.05); },
  chord(chain = 1) {
    const base = [261.63, 329.63, 392.0, 523.25];
    const lift = Math.pow(2, Math.min(chain - 1, 4) / 12 * 2);
    base.forEach((f, i) => this.tone(f * lift, 0.45, i % 2 ? "triangle" : "sine", 0.11, i * 0.045));
    this.tone(783.99 * lift, 0.5, "sine", 0.06, 0.2);
  },
  win() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.35, "triangle", 0.1, i * 0.09)); },
  lose() { [220, 174.61, 146.83].forEach((f, i) => this.tone(f, 0.3, "sawtooth", 0.07, i * 0.12)); }
};
audio.init();
window.addEventListener("pointerdown", () => audio.unlock(), { once: false });
window.addEventListener("keydown", () => audio.unlock(), { once: false });

// ---------------- state ----------------
const state = {
  mode: "puzzle",
  puzzleId: 1,
  date: E.utcDateKey(),
  puzzle: null,
  game: null,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  log: [],
  undoStack: [],
  anim: null,
  particles: [],
  flash: [],
  startedAt: performance.now(),
  hint: null,
  endlessSeed: "shift",
  bag: null,
  dropTimer: 0,
  lastTick: performance.now(),
  shareText: "",
  recorded: false
};

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}

async function loadProgress() {
  const { data } = await api("/api/state?date=" + state.date);
  if (typeof data.revision === "number") state.revision = data.revision;
  if (Array.isArray(data.levels)) state.progress.levels = data.levels;
  if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
  if (typeof data.streak === "number") state.progress.streak = data.streak;
  if (Array.isArray(data.leaderboard)) state.progress.leaderboard = data.leaderboard;
  $("tick-rev").textContent = "REV " + state.revision;
  renderLeft();
}

function starsFor(levelId) {
  const rec = state.progress.levels.find((l) => l.levelId === levelId);
  return rec ? rec.stars : 0;
}

function localStars(key) {
  try { return Number(localStorage.getItem("polyshift:" + key) || 0); } catch { return 0; }
}
function setLocalStars(key, stars) {
  try { localStorage.setItem("polyshift:" + key, String(Math.max(stars, localStars(key)))); } catch {}
}

// ---------------- game setup ----------------
function startPuzzle(id) {
  state.mode = "puzzle";
  state.puzzleId = id;
  state.puzzle = E.generatePuzzle(id);
  bootGame(state.puzzle.queue.slice(), "clear");
}

function startDaily() {
  state.mode = "daily";
  state.puzzle = E.generateDaily(state.date);
  bootGame(state.puzzle.queue.slice(), "clear");
}

function startEndless() {
  state.mode = "endless";
  state.bag = E.createBag("polyshift-endless-" + state.endlessSeed);
  const queue = [];
  for (let i = 0; i < 8; i++) queue.push(state.bag.next());
  state.puzzle = { name: "Endless Shift", rows: E.boardToRows(E.emptyBoard()), queue, gravity: 0, goal: "endless", par: 0 };
  bootGame(queue, "endless");
}

function bootGame(queue, goal) {
  const p = state.puzzle;
  state.game = E.createGame({
    board: E.boardFromRows(p.rows),
    queue,
    gravity: p.gravity || 0,
    goal
  });
  state.log = [];
  state.undoStack = [];
  state.anim = null;
  state.particles = [];
  state.flash = [];
  state.hint = null;
  state.startedAt = performance.now();
  state.recorded = false;
  state.shareText = "";
  state.dropTimer = 0;
  $("banner").hidden = true;
  $("share-card").hidden = true;
  $("btn-share").hidden = true;
  setStatus(introText());
  renderAll();
}

function introText() {
  if (state.mode === "endless") return "Endless Shift: clear rows and columns. Turn gravity to rescue a bad stack.";
  const p = state.puzzle;
  if (p.requiresShift) return "The plate hangs off its wall. Turn gravity to slam it home, then fill the gaps.";
  return "Clear every cell. Fill the gaps with the queued pieces; gravity turns are allowed.";
}

function setStatus(t) { $("status").textContent = t; }

// ---------------- actions ----------------
function snapshot() {
  const g = state.game;
  return {
    game: E.cloneGame(g),
    log: state.log.slice()
  };
}

function act(a) {
  const g = state.game;
  if (!g || g.won || g.over) return;
  if (state.anim) return;
  const before = snapshot();
  const nextType = state.mode === "endless" ? () => state.bag.next() : undefined;
  const res = E.applyAction(g, a, nextType);
  if (!res.ok) return;
  if (["left", "right", "rot", "rotccw", "drop", "tick", "shift", "shiftcw", "shiftccw"].includes(a.t)) {
    state.log.push(a.t === "shift" ? { t: "shift", g: a.g } : { t: a.t });
  }
  if (a.t === "drop" || a.t === "shift" || a.t === "shiftcw" || a.t === "shiftccw" || (a.t === "tick" && res.events.some((e) => e.type === "lock"))) {
    state.undoStack.push(before);
    if (state.undoStack.length > 60) state.undoStack.shift();
  }
  handleEvents(res.events);
  state.hint = null;
  renderAll();
  checkEnd();
}

function handleEvents(events) {
  for (const ev of events) {
    if (ev.type === "move") audio.move();
    if (ev.type === "rotate") audio.click();
    if (ev.type === "lock" || ev.type === "drop") audio.thud(ev.type === "drop" ? 1 : 0.6);
    if (ev.type === "shift") audio.thud(1.2);
    if (ev.type === "clear") {
      audio.chord(ev.chain || 1);
      for (const c of ev.cascades) {
        for (const [x, y, v] of c.clearedCells) state.flash.push({ x, y, v, life: 1 });
      }
      const lines = ev.cascades.reduce((n, c) => n + c.lines, 0);
      setStatus((ev.chain > 1 ? "CHAIN ×" + ev.chain + " · " : "") + lines + (lines === 1 ? " line" : " lines") + " cleared.");
    }
    if (ev.type === "topout") audio.lose();
  }
}

function checkEnd() {
  const g = state.game;
  if (g.won && !state.recorded) {
    state.recorded = true;
    audio.win();
    finishWin();
  } else if (g.over && !state.recorded) {
    state.recorded = true;
    audio.lose();
    finishLoss();
  }
}

async function finishWin() {
  const g = state.game;
  const scoring = E.scorePuzzleResult({ won: true, piecesPlaced: g.piecesPlaced, shifts: g.shifts, par: state.puzzle.par, lines: g.lines, maxChain: g.maxChain });
  const key = state.mode === "daily" ? "daily:" + state.date : "puzzle:" + state.puzzleId;
  setLocalStars(key, scoring.stars);
  let share = null;
  if (state.mode === "daily") {
    share = E.buildDailyShareCard(state.date, { ...scoring, piecesPlaced: g.piecesPlaced, shifts: g.shifts, maxChain: g.maxChain, cleared: true });
  }
  const { data } = await api("/api/puzzle/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: state.mode === "daily" ? "daily" : "puzzle",
      id: state.puzzleId,
      date: state.date,
      actions: state.log,
      expectedRevision: state.revision,
      timeMs: Math.round(performance.now() - state.startedAt)
    })
  });
  if (typeof data.revision === "number") state.revision = data.revision;
  if (data.state) {
    if (Array.isArray(data.state.levels)) state.progress.levels = data.state.levels;
    if (Array.isArray(data.state.dailyRuns)) state.progress.dailyRuns = data.state.dailyRuns;
    if (typeof data.state.streak === "number") state.progress.streak = data.state.streak;
  }
  if (data.shareCard) share = data.shareCard;
  state.shareText = share || "";
  $("tick-rev").textContent = "REV " + state.revision;
  showBanner("WELL CLEARED", "◆".repeat(scoring.stars) + "◇".repeat(3 - scoring.stars), scoring.score + " pts · " + (g.piecesPlaced + g.shifts) + " moves · par " + (state.puzzle.par || "—"));
  if (share) {
    $("share-card").textContent = share;
    $("share-card").hidden = false;
    $("btn-share").hidden = false;
  }
  setStatus("Well cleared. " + scoring.stars + " star" + (scoring.stars === 1 ? "" : "s") + ".");
  renderLeft();
}

async function finishLoss() {
  const g = state.game;
  if (state.mode === "endless") {
    const best = Math.max(g.score, Number(localStorage.getItem("polyshift:endless-best") || 0));
    try { localStorage.setItem("polyshift:endless-best", String(best)); } catch {}
    const { data } = await api("/api/endless/score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision: state.revision, score: g.score, lines: g.lines, maxChain: g.maxChain })
    });
    if (typeof data.revision === "number") state.revision = data.revision;
    if (data.state && Array.isArray(data.state.leaderboard)) state.progress.leaderboard = data.state.leaderboard;
    showBanner("TOPPED OUT", String(g.score), g.lines + " lines · best chain ×" + Math.max(1, g.maxChain));
    $("btn-next").textContent = "NEW RUN";
  } else {
    showBanner(g.won ? "WELL CLEARED" : "QUEUE SPENT", "—", "The well still holds cells. Redraw the plate and try another order.");
    $("btn-next").textContent = "REDRAW";
  }
  renderLeft();
}

function showBanner(kicker, title, detail) {
  $("banner-kicker").textContent = kicker;
  $("banner-title").textContent = title;
  $("banner-detail").textContent = detail;
  $("btn-next").textContent = state.mode === "puzzle" ? "NEXT PLATE" : state.mode === "daily" ? "ENDLESS SHIFT" : "NEW RUN";
  $("banner").hidden = false;
}

function undo() {
  const prev = state.undoStack.pop();
  if (!prev) return;
  state.game = prev.game;
  state.log = prev.log;
  state.recorded = false;
  $("banner").hidden = true;
  audio.click();
  renderAll();
}

function hint() {
  if (state.mode === "endless") { setStatus("No hints in Endless Shift."); return; }
  const g = state.game;
  const puzzle = {
    rows: E.boardToRows(g.board),
    queue: g.queue.slice(g.qi),
    gravity: g.gravity,
    goal: "clear"
  };
  // If an active piece has been moved, solver assumes fresh spawn; still gives direction.
  const sol = E.solvePuzzle(puzzle, { maxNodes: 30000 });
  if (!sol.solved || !sol.actions.length) { setStatus("No clearing line found from here. Undo or redraw."); return; }
  const a = sol.actions[0];
  if (a.t === "shift") {
    state.hint = { g: a.g };
    setStatus("Hint: turn gravity " + E.GRAVITY_NAMES[a.g] + ".");
  } else {
    state.hint = { piece: a.piece };
    setStatus("Hint: seat the " + a.piece.type + " on the outlined cells.");
  }
  audio.click();
}

// ---------------- rendering ----------------
function resizeCanvas() {
  const wrap = $("board-wrap");
  const size = Math.max(120, Math.floor(Math.min(wrap.clientWidth, wrap.clientHeight)));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = size + "px";
  canvas.style.height = size + "px";
  canvas.width = Math.floor(size * dpr);
  canvas.height = Math.floor(size * dpr);
}

function drawBlock(c, x, y, s, color, alpha = 1) {
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = color;
  c.fillRect(x + 1.5, y + 1.5, s - 3, s - 3);
  // enamel bevel
  c.fillStyle = "rgba(255,255,255,0.22)";
  c.fillRect(x + 1.5, y + 1.5, s - 3, Math.max(2, s * 0.08));
  c.fillStyle = "rgba(0,0,0,0.28)";
  c.fillRect(x + 1.5, y + s - 1.5 - Math.max(2, s * 0.08), s - 3, Math.max(2, s * 0.08));
  c.strokeStyle = INK;
  c.lineWidth = 1.5;
  c.strokeRect(x + 1.5, y + 1.5, s - 3, s - 3);
  // drafting cross mark
  c.strokeStyle = "rgba(18,19,22,0.35)";
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(x + s * 0.5, y + s * 0.36);
  c.lineTo(x + s * 0.5, y + s * 0.64);
  c.moveTo(x + s * 0.36, y + s * 0.5);
  c.lineTo(x + s * 0.64, y + s * 0.5);
  c.stroke();
  c.restore();
}

function draw() {
  const g = state.game;
  if (!g) return;
  const W = canvas.width;
  const H = canvas.height;
  const dpr = W / (parseFloat(canvas.style.width) || W);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const pad = W * 0.075;
  const n = E.SIZE;
  const cell = (W - pad * 2) / n;
  const ox = pad;
  const oy = pad;

  // sheet
  ctx.fillStyle = "#16181c";
  ctx.fillRect(0, 0, W, H);
  // outer drafting frame
  ctx.strokeStyle = "rgba(244,241,234,0.55)";
  ctx.lineWidth = 1;
  ctx.strokeRect(W * 0.018, H * 0.018, W * 0.964, H * 0.964);
  ctx.strokeStyle = "rgba(244,241,234,0.18)";
  ctx.strokeRect(W * 0.03, H * 0.03, W * 0.94, H * 0.94);

  // ruler ticks
  ctx.fillStyle = "rgba(244,241,234,0.7)";
  ctx.font = Math.max(8, cell * 0.22) + "px " + "Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < n; i++) {
    const cx = ox + cell * (i + 0.5);
    const cy = oy + cell * (i + 0.5);
    ctx.fillText(String(i + 1), cx, oy - pad * 0.45);
    ctx.fillText(String.fromCharCode(65 + i), ox - pad * 0.45, cy);
    ctx.strokeStyle = "rgba(244,241,234,0.35)";
    ctx.beginPath();
    ctx.moveTo(ox + cell * i, oy - pad * 0.18);
    ctx.lineTo(ox + cell * i, oy - pad * 0.05);
    ctx.stroke();
  }

  // well background
  ctx.fillStyle = "#0d0e10";
  ctx.fillRect(ox, oy, cell * n, cell * n);
  ctx.strokeStyle = "rgba(244,241,234,0.10)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath();
    ctx.moveTo(ox + i * cell, oy);
    ctx.lineTo(ox + i * cell, oy + n * cell);
    ctx.moveTo(ox, oy + i * cell);
    ctx.lineTo(ox + n * cell, oy + i * cell);
    ctx.stroke();
  }

  // gravity wall highlight
  const wall = g.gravity;
  ctx.fillStyle = "#f2b705";
  const t = Math.max(3, cell * 0.08);
  if (wall === 0) ctx.fillRect(ox, oy + n * cell - t / 2, n * cell, t);
  if (wall === 2) ctx.fillRect(ox, oy - t / 2, n * cell, t);
  if (wall === 1) ctx.fillRect(ox - t / 2, oy, t, n * cell);
  if (wall === 3) ctx.fillRect(ox + n * cell - t / 2, oy, t, n * cell);

  // locked cells
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const v = g.board[y][x];
      if (v) drawBlock(ctx, ox + x * cell, oy + y * cell, cell, COLORS[v] || IVORY);
    }
  }

  // hint ghost
  if (state.hint && state.hint.piece) {
    ctx.save();
    ctx.strokeStyle = "#f2b705";
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 2;
    for (const [x, y] of E.pieceAbsCells(state.hint.piece)) {
      ctx.strokeRect(ox + x * cell + 3, oy + y * cell + 3, cell - 6, cell - 6);
    }
    ctx.restore();
  }

  // active piece + ghost
  if (g.active && !g.over) {
    const ghost = E.ghostPiece(g.board, g.active, g.gravity);
    const col = TYPE_COLOR[g.active.type] || IVORY;
    for (const [x, y] of E.pieceAbsCells(ghost)) {
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(ox + x * cell + 4, oy + y * cell + 4, cell - 8, cell - 8);
      ctx.globalAlpha = 1;
    }
    for (const [x, y] of E.pieceAbsCells(g.active)) {
      if (y < 0) continue;
      drawBlock(ctx, ox + x * cell, oy + y * cell, cell, col);
    }
  }

  // clear flashes
  for (const f of state.flash) {
    ctx.fillStyle = "rgba(244,241,234," + Math.max(0, f.life) * 0.8 + ")";
    ctx.fillRect(ox + f.x * cell, oy + f.y * cell, cell, cell);
    f.life -= 0.04;
  }
  state.flash = state.flash.filter((f) => f.life > 0);

  // compass in corner
  drawCompass(ox + n * cell - cell * 0.05, oy + cell * 0.05, cell * 0.0, g.gravity);
}

function drawCompass() {}

function drawCornerCompass(W, gravity, cell) {
  const cx = W * 0.075 * 0.0 + cell * 0.0;
  // place compass outside? draw small compass at top-right margin
  const r = Math.max(10, cell * 0.42);
  const x = W - r - W * 0.012;
  const y = r + W * 0.012;
  ctx.save();
  ctx.strokeStyle = "rgba(244,241,234,0.7)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  const ang = [Math.PI / 2, Math.PI, -Math.PI / 2, 0][gravity];
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = "#e63946";
  ctx.beginPath();
  ctx.moveTo(r * 0.9, 0);
  ctx.lineTo(r * 0.15, r * 0.22);
  ctx.lineTo(r * 0.15, -r * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = IVORY;
  ctx.beginPath();
  ctx.moveTo(-r * 0.75, 0);
  ctx.lineTo(r * 0.15, 0);
  ctx.stroke();
  ctx.restore();
}

function drawMini(cv, types, current) {
  const c = cv.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth || cv.width;
  const h = cv.clientHeight || cv.height;
  cv.width = Math.floor(w * dpr);
  cv.height = Math.floor(h * dpr);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  c.fillStyle = "#0d0e10";
  c.fillRect(0, 0, w, h);
  const list = types.filter(Boolean);
  if (!list.length) {
    c.fillStyle = "rgba(244,241,234,0.4)";
    c.font = "10px Menlo, monospace";
    c.fillText(current ? "—" : "LAST PIECE", 8, h / 2);
    return;
  }
  const slot = w / list.length;
  list.forEach((type, i) => {
    const cells = E.shapeCells(type, 0);
    const minX = Math.min(...cells.map((p) => p[0]));
    const maxX = Math.max(...cells.map((p) => p[0]));
    const minY = Math.min(...cells.map((p) => p[1]));
    const maxY = Math.max(...cells.map((p) => p[1]));
    const s = Math.min(slot / 5, h / 4.2) * (current ? 1.15 : 1);
    const pw = (maxX - minX + 1) * s;
    const ph = (maxY - minY + 1) * s;
    const bx = i * slot + (slot - pw) / 2 - minX * s;
    const by = (h - ph) / 2 - minY * s;
    for (const [x, y] of cells) drawBlock(c, bx + x * s, by + y * s, s, TYPE_COLOR[type]);
  });
}

function renderQueue() {
  const g = state.game;
  const cur = g.active ? [g.active.type] : [];
  const next = g.queue.slice(g.qi + (g.active ? 1 : 0), g.qi + (g.active ? 1 : 0) + 4);
  drawMini($("hold-now"), cur, true);
  drawMini($("queue"), next, false);
}

function renderHud() {
  const g = state.game;
  $("r-score").textContent = String(g.score);
  $("r-lines").textContent = String(g.lines);
  $("r-chain").textContent = "×" + Math.max(1, g.chain);
  $("r-moves").textContent = String(g.piecesPlaced + g.shifts);
  const names = ["↓ DOWN", "← LEFT", "↑ UP", "→ RIGHT"];
  $("tick-gravity").textContent = "GRAVITY " + names[g.gravity];
  document.querySelectorAll(".gbtn").forEach((b) => b.classList.toggle("active", Number(b.dataset.g) === g.gravity));
  if (state.mode === "puzzle") {
    $("plate-no").textContent = "PLATE " + String(state.puzzleId).padStart(2, "0");
    $("plate-name").textContent = state.puzzle.name;
    $("goal-label").textContent = "CLEAR THE WELL";
    $("par-label").textContent = "PAR " + state.puzzle.par;
  } else if (state.mode === "daily") {
    $("plate-no").textContent = "DAILY WELL";
    $("plate-name").textContent = state.date;
    $("goal-label").textContent = "CLEAR THE WELL";
    $("par-label").textContent = "PAR " + state.puzzle.par;
  } else {
    $("plate-no").textContent = "ENDLESS";
    $("plate-name").textContent = "Shift Run";
    $("goal-label").textContent = "SURVIVE";
    $("par-label").textContent = "LEVEL " + (1 + Math.floor(g.lines / 5));
  }
  $("endless-lines").textContent = String(g.lines);
  $("endless-level").textContent = String(1 + Math.floor(g.lines / 5));
}

function renderLeft() {
  document.querySelectorAll(".mode").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === state.mode)));
  $("puzzle-list").hidden = state.mode !== "puzzle";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("left-title").textContent = state.mode === "puzzle" ? "CHALLENGE PLATES" : state.mode === "daily" ? "DAILY WELL" : "ENDLESS SHIFT";
  if (state.mode === "puzzle") {
    const list = $("puzzle-list");
    list.innerHTML = "";
    for (let i = 1; i <= E.PUZZLE_COUNT; i++) {
      const p = E.generatePuzzle(i);
      const b = document.createElement("button");
      b.className = "plate" + (i === state.puzzleId ? " current" : "") + (p.requiresShift ? " shift" : "");
      b.setAttribute("role", "listitem");
      const stars = Math.max(starsFor("puzzle:" + i), localStars("puzzle:" + i));
      b.innerHTML = '<span class="num">' + String(i).padStart(2, "0") + '</span><span class="nm">' + p.name + '</span><span class="st">' + (stars ? "◆".repeat(stars) + "◇".repeat(3 - stars) : (p.requiresShift ? "SHIFT" : "DROP")) + "</span>";
      b.addEventListener("click", () => startPuzzle(i));
      list.appendChild(b);
    }
  }
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date;
    $("daily-seed").textContent = "UTC SEED · " + (state.puzzle.seed >>> 0).toString(16).toUpperCase();
    $("daily-streak").textContent = String(state.progress.streak || 0);
    const done = state.progress.dailyRuns.some((d) => d.dateStr === state.date && d.completed) || localStars("daily:" + state.date) > 0;
    $("daily-status").textContent = done ? "CLEARED" : "OPEN";
    $("daily-par").textContent = String(state.puzzle.par || "—");
  }
  if (state.mode === "endless") {
    $("endless-best").textContent = String(Math.max(Number(localStorage.getItem("polyshift:endless-best") || 0), ...(state.progress.leaderboard || []).map((e) => e.score || 0), 0));
    const ol = $("leaders");
    ol.innerHTML = "";
    for (const e of (state.progress.leaderboard || []).slice(0, 5)) {
      const li = document.createElement("li");
      li.textContent = (e.playerName || "SHIFTER") + " · " + e.score;
      ol.appendChild(li);
    }
  }
}

function renderAll() {
  renderHud();
  renderQueue();
  renderLeft();
  draw();
}

// ---------------- input ----------------
function setMode(mode) {
  if (mode === "daily") startDaily();
  else if (mode === "endless") startEndless();
  else startPuzzle(state.puzzleId || 1);
}

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
document.querySelectorAll(".gbtn").forEach((b) => b.addEventListener("click", () => act({ t: "shift", g: Number(b.dataset.g) })));
document.querySelectorAll(".pad-btn").forEach((b) => b.addEventListener("click", () => act({ t: b.dataset.act })));
$("btn-mute").addEventListener("click", () => audio.toggle());
$("btn-help").addEventListener("click", () => { $("help").hidden = false; });
$("btn-close-help").addEventListener("click", () => { $("help").hidden = true; });
$("btn-reset").addEventListener("click", () => setMode(state.mode));
$("btn-retry").addEventListener("click", () => setMode(state.mode));
$("btn-undo").addEventListener("click", undo);
$("btn-hint").addEventListener("click", hint);
$("btn-next").addEventListener("click", () => {
  if (state.mode === "puzzle" && state.game.won) startPuzzle(Math.min(E.PUZZLE_COUNT, state.puzzleId + 1));
  else if (state.mode === "daily" && state.game.won) startEndless();
  else setMode(state.mode);
});
$("btn-share").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(state.shareText); setStatus("Share card copied."); } catch { setStatus(state.shareText); }
});

window.addEventListener("keydown", (e) => {
  const k = e.key;
  const map = {
    ArrowLeft: { t: "left" },
    ArrowRight: { t: "right" },
    ArrowUp: { t: "rot" },
    x: { t: "rot" },
    X: { t: "rot" },
    z: { t: "rotccw" },
    Z: { t: "rotccw" },
    " ": { t: "drop" },
    ArrowDown: { t: "tick" },
    w: { t: "shift", g: 2 },
    W: { t: "shift", g: 2 },
    a: { t: "shift", g: 1 },
    A: { t: "shift", g: 1 },
    s: { t: "shift", g: 0 },
    S: { t: "shift", g: 0 },
    d: { t: "shift", g: 3 },
    D: { t: "shift", g: 3 },
    q: { t: "shiftccw" },
    Q: { t: "shiftccw" },
    e: { t: "shiftcw" },
    E: { t: "shiftcw" }
  };
  if (k === "u" || k === "U") { undo(); return; }
  const a = map[k];
  if (!a) return;
  e.preventDefault();
  act(a);
});

// swipe on board
let touch = null;
canvas.addEventListener("pointerdown", (e) => { touch = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener("pointerup", (e) => {
  if (!touch) return;
  const dx = e.clientX - touch.x;
  const dy = e.clientY - touch.y;
  const dt = performance.now() - touch.t;
  touch = null;
  if (Math.abs(dx) < 18 && Math.abs(dy) < 18) {
    if (dt < 250) act({ t: "rot" });
    return;
  }
  if (Math.abs(dx) > Math.abs(dy)) act({ t: dx > 0 ? "right" : "left" });
  else if (dy > 0) act({ t: "drop" });
  else act({ t: "rot" });
});

// endless gravity
function loop(now) {
  const dt = now - state.lastTick;
  state.lastTick = now;
  if (state.mode === "endless" && state.game && !state.game.over && !state.game.won) {
    const level = 1 + Math.floor(state.game.lines / 5);
    const interval = Math.max(140, 800 - (level - 1) * 70);
    state.dropTimer += dt;
    if (state.dropTimer >= interval) {
      state.dropTimer = 0;
      act({ t: "tick" });
    }
  }
  if (state.flash.length) draw();
  requestAnimationFrame(loop);
}

window.addEventListener("resize", () => { resizeCanvas(); draw(); renderQueue(); });

// smoke + debug hooks
window.__FORGE_SMOKE__ = () => {
  const p = E.generatePuzzle(1);
  const sol = E.solvePuzzle(p);
  const replay = E.replaySolution(p, sol.actions);
  return { ok: Boolean(sol.solved && replay.won && state.game), mode: state.mode, puzzle: p.id };
};
window.__POLYSHIFT__ = {
  state,
  act,
  startPuzzle,
  startDaily,
  startEndless,
  hint,
  solveCurrent() {
    const g = state.game;
    return E.solvePuzzle({ rows: E.boardToRows(g.board), queue: g.queue.slice(g.qi), gravity: g.gravity, goal: "clear" });
  },
  playSolution() {
    const sol = window.__POLYSHIFT__.solveCurrent();
    for (const a of sol.actions) {
      if (a.t === "shift") act({ t: "shift", g: a.g });
      else {
        for (const step of a.path) act({ t: step });
        act({ t: "drop" });
      }
    }
    return sol;
  }
};

resizeCanvas();
startPuzzle(1);
loadProgress();
requestAnimationFrame(loop);

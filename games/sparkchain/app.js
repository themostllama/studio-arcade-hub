import {
  COLS, ROWS, EMPTY, POS, NEG, INS, PIECE_TYPES,
  createGame, movePiece, rotatePiece, invertPiece, softDrop, gravityTick, hardDrop,
  pieceCells, dropY, findDischarges,
  getBenchChallenge, getDailyChallenge, BENCH_SPECS, utcDateKey, buildDailyShareCard
} from "./shared/spark.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "sparkchain_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const COPPER = "#d97736";
const COBALT = "#4f6fd8";
const ARC = "#38bdf8";
const HV = "#f8fafc";

const state = {
  mode: "bench",
  benchId: 1,
  date: utcDateKey(),
  game: null,
  challenge: null,
  revision: 0,
  streak: 0,
  levels: [],
  best: Number(localStorage.getItem("sparkchain_best") || 0),
  fallMs: 0,
  lastFrame: 0,
  fx: [], // arc flashes { links, cells, until, combo }
  pops: [],
  startedAt: Date.now(),
  submitted: false,
  demo: false,
  shareText: ""
};

// ------------------------------------------------------------ procedural audio
let actx = null;
function ctx() {
  if (audio.isMuted()) return null;
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
    return actx;
  } catch { return null; }
}
function noiseBuffer(ac, dur) {
  const buf = ac.createBuffer(1, Math.max(1, Math.floor(ac.sampleRate * dur)), ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  return buf;
}
// Crisp Tesla-coil electric snap.
function sfxSnap(pitch = 1) {
  const ac = ctx(); if (!ac) return;
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac, 0.06);
  const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 3200 * pitch; bp.Q.value = 1.2;
  const g = ac.createGain(); g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  src.connect(bp).connect(g).connect(ac.destination); src.start(t);
  const o = ac.createOscillator(); o.type = "square"; o.frequency.setValueAtTime(180 * pitch, t);
  const og = ac.createGain(); og.gain.setValueAtTime(0.08, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
  o.connect(og).connect(ac.destination); o.start(t); o.stop(t + 0.05);
}
function sfxMove() {
  const ac = ctx(); if (!ac) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(); o.type = "triangle"; o.frequency.value = 520;
  const g = ac.createGain(); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.035);
}
// Rising harmonic zap on chain arcs.
function sfxZap(chainLen, combo) {
  const ac = ctx(); if (!ac) return;
  const t = ac.currentTime;
  const base = 220 * Math.pow(2, Math.min(combo, 6) / 6);
  const harmonics = Math.min(6, 2 + Math.floor(chainLen / 2));
  for (let h = 1; h <= harmonics; h++) {
    const o = ac.createOscillator();
    o.type = h % 2 ? "sawtooth" : "square";
    o.frequency.setValueAtTime(base * h, t);
    o.frequency.exponentialRampToValueAtTime(base * h * (1.8 + combo * 0.15), t + 0.28);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09 / h, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32 + h * 0.02);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.5);
  }
  const src = ac.createBufferSource(); src.buffer = noiseBuffer(ac, 0.25);
  const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 2500;
  const ng = ac.createGain(); ng.gain.setValueAtTime(0.18, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
  src.connect(hp).connect(ng).connect(ac.destination); src.start(t);
}
function sfxEnd(won) {
  const ac = ctx(); if (!ac) return;
  const t = ac.currentTime;
  const notes = won ? [330, 440, 554, 659] : [220, 185, 147];
  notes.forEach((f, i) => {
    const o = ac.createOscillator(); o.type = "triangle"; o.frequency.value = f;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t + i * 0.12); g.gain.exponentialRampToValueAtTime(0.12, t + i * 0.12 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.3);
    o.connect(g).connect(ac.destination); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.32);
  });
}

// ------------------------------------------------------------ persistence
async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  } catch {
    return { status: 0, data: {} };
  }
}
function localProgress() {
  try { return JSON.parse(localStorage.getItem("sparkchain_local") || "{}"); } catch { return {}; }
}
function saveLocal(patch) {
  const cur = localProgress();
  localStorage.setItem("sparkchain_local", JSON.stringify({ ...cur, ...patch }));
}
async function loadProgress() {
  const r = await api("/api/state?date=" + state.date);
  if (r.status === 200 && r.data && typeof r.data.revision === "number") {
    state.revision = r.data.revision;
    state.levels = Array.isArray(r.data.levels) ? r.data.levels : [];
    if (r.data.streak && typeof r.data.streak.current === "number") state.streak = r.data.streak.current;
    else if (typeof r.data.streak === "number") state.streak = r.data.streak;
  }
  const lp = localProgress();
  if (lp.stars) {
    for (const [k, v] of Object.entries(lp.stars)) {
      if (!state.levels.some((l) => l.levelId === k)) state.levels.push({ levelId: k, stars: v });
    }
  }
  if (typeof lp.streak === "number") state.streak = Math.max(state.streak, lp.streak);
}
async function submitRun(payload) {
  const body = { expectedRevision: state.revision, ...payload };
  let r = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 409 && r.data && Number.isInteger(r.data.currentRevision)) {
    state.revision = r.data.currentRevision;
    r = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, expectedRevision: state.revision }) });
  }
  if (r.data && Number.isInteger(r.data.revision)) state.revision = r.data.revision;
  if (r.data && r.data.state && Array.isArray(r.data.state.levels)) state.levels = r.data.state.levels;
  return r;
}

// ------------------------------------------------------------ modes
function startMode(mode, opts = {}) {
  state.mode = mode;
  state.demo = false;
  state.submitted = false;
  state.fx = [];
  state.startedAt = Date.now();
  hideBanner();
  if (mode === "bench") {
    state.benchId = opts.benchId || state.benchId || 1;
    const ch = getBenchChallenge(state.benchId);
    state.challenge = ch;
    state.game = createGame({ mode: "bench", seed: "bench-" + ch.id, sequence: ch.sequence, board: ch.board, goal: ch.goal, pieceLimit: ch.pieces, challengeId: ch.id });
    $("mode-kicker").textContent = "BENCH " + String(ch.id).padStart(2, "0") + " · " + ch.pieces + " PIECES";
    $("mode-title").textContent = ch.name;
    $("mode-brief").textContent = ch.brief;
  } else if (mode === "daily") {
    const ch = getDailyChallenge(state.date);
    state.challenge = ch;
    state.game = createGame({ mode: "daily", seed: "daily-" + ch.seed, sequence: ch.sequence, board: ch.board, goal: ch.goal, pieceLimit: ch.pieces, date: ch.date });
    $("mode-kicker").textContent = "DAILY DISCHARGE · UTC " + ch.date;
    $("mode-title").textContent = "Discharge of " + ch.date;
    $("mode-brief").textContent = "One seeded bench per UTC day. Vaporize " + ch.goal + " coils within " + ch.pieces + " pieces. Solver-verified goal.";
  } else {
    state.challenge = null;
    const seed = opts.seed || ("endless-" + state.date);
    state.game = createGame({ mode: "endless", seed });
    $("mode-kicker").textContent = "ENDLESS VOLTAGE";
    $("mode-title").textContent = "Open Bench";
    $("mode-brief").textContent = "Polarity-balanced bags forever. Chain arcs and cascades until the well tops out.";
  }
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("bench-list").hidden = mode !== "bench";
  $("left-label").textContent = mode === "bench" ? "BENCH CHALLENGES" : mode === "daily" ? "DAILY DISCHARGE" : "ENDLESS VOLTAGE";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  $("daily-date").textContent = state.date;
  if (mode === "daily") $("daily-target").textContent = "GOAL " + state.challenge.goal + " COILS · " + state.challenge.pieces + " PIECES";
  renderBenchList();
  updateHud();
}

function starsForLevel(id) {
  const l = state.levels.find((x) => x.levelId === "bench:" + id);
  return l ? Number(l.stars) || 0 : 0;
}
function renderBenchList() {
  const ol = $("bench-list");
  ol.innerHTML = "";
  for (const s of BENCH_SPECS) {
    const c = getBenchChallenge(s.id);
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = s.id === state.benchId && state.mode === "bench" ? "active" : "";
    const st = starsForLevel(s.id);
    b.innerHTML = '<span class="num">' + String(s.id).padStart(2, "0") + '</span><span>' + c.name + '</span><span class="stars">' + "★".repeat(st) + "☆".repeat(3 - st) + "</span>";
    b.addEventListener("click", () => startMode("bench", { benchId: s.id }));
    li.appendChild(b);
    ol.appendChild(li);
  }
}

// ------------------------------------------------------------ actions
function afterLock(res) {
  if (!res || !res.locked) return;
  const g = state.game;
  sfxSnap(1);
  const now = performance.now();
  res.steps.forEach((stp, i) => {
    const links = [];
    for (const ch of stp.chains) links.push(...ch.links);
    state.fx.push({ links, cells: stp.cells, start: now + i * 260, until: now + i * 260 + 420, combo: stp.combo, gained: stp.gained });
    setTimeout(() => sfxZap(stp.cells.length, stp.combo), i * 260);
  });
  if (g.status !== "playing") onFinish();
  updateHud();
}
function act(name) {
  const g = state.game;
  if (!g || state.demo) return;
  if (g.status !== "playing") return;
  if (name === "left" || name === "right") { if (movePiece(g, name === "left" ? -1 : 1)) sfxMove(); }
  else if (name === "rot") { if (rotatePiece(g)) sfxMove(); }
  else if (name === "inv") { if (invertPiece(g)) sfxSnap(1.6); }
  else if (name === "soft") { const before = g.piecesPlaced; const locked = !softDrop(g) ? null : null; void locked; if (g.piecesPlaced > before) afterLock({ locked: true, steps: g.lastSteps }); }
  else if (name === "drop") { afterLock(hardDrop(g)); }
  updateHud();
}

async function onFinish() {
  const g = state.game;
  if (state.submitted) return;
  state.submitted = true;
  const won = g.status === "won";
  sfxEnd(won);
  const timeMs = Date.now() - state.startedAt;
  const payload = {
    mode: state.mode, score: g.score, cleared: g.cleared, arcs: g.arcs, maxCombo: g.maxCombo, timeMs, won,
    placements: g.placements
  };
  if (state.mode === "bench") payload.benchId = state.benchId;
  if (state.mode === "daily") payload.date = state.date;
  const r = await submitRun(payload);
  if (state.mode === "bench" && won) {
    const lp = localProgress();
    const stars = { ...(lp.stars || {}) };
    const key = "bench:" + state.benchId;
    stars[key] = Math.max(stars[key] || 0, (r.data && r.data.stars) || 2);
    saveLocal({ stars });
    if (!state.levels.some((l) => l.levelId === key)) state.levels.push({ levelId: key, stars: stars[key] });
  }
  if (state.mode === "daily") {
    const text = (r.data && typeof r.data.shareCard === "string" && r.data.shareCard.includes("SPARKCHAIN"))
      ? r.data.shareCard
      : buildDailyShareCard(state.date, { score: g.score, cleared: g.cleared, arcs: g.arcs, maxCombo: g.maxCombo, goal: g.goal, won, streak: state.streak + (won ? 1 : 0) });
    state.shareText = text;
    $("share-card").textContent = text;
    if (won) { state.streak += 1; saveLocal({ streak: state.streak }); }
  }
  if (state.mode === "endless" && g.score > state.best) {
    state.best = g.score;
    localStorage.setItem("sparkchain_best", String(state.best));
  }
  showBanner(won ? "DISCHARGED" : state.mode === "endless" ? "WELL OVERLOADED" : "BENCH COLD",
    g.cleared + " coils · " + g.kv.toFixed(1) + " kV" + (state.mode !== "endless" ? " · goal " + g.goal : "") + " · RESET to retry");
  renderBenchList();
  updateHud();
}

function showBanner(title, sub) {
  const b = $("banner");
  b.innerHTML = "<strong>" + title + "</strong><span>" + sub + "</span>";
  b.hidden = false;
}
function hideBanner() { $("banner").hidden = true; }

function updateHud() {
  const g = state.game;
  if (!g) return;
  $("stat-score").textContent = String(g.score);
  $("stat-cleared").textContent = String(g.cleared);
  $("stat-arcs").textContent = String(g.arcs);
  $("stat-combo").textContent = "×" + g.maxCombo;
  $("stat-pieces").textContent = g.pieceLimit ? g.piecesPlaced + "/" + g.pieceLimit : String(g.piecesPlaced);
  $("stat-level").textContent = String(g.level);
  $("arc-readout").textContent = "ARCS " + g.arcs;
  $("combo-readout").textContent = "COMBO ×" + g.maxCombo;
  const kv = g.score / 100;
  $("meter-kv").textContent = kv.toFixed(1) + " kV";
  const frac = Math.min(1, kv / (state.mode === "endless" ? 120 : 40));
  const ang = Math.PI * (1 - frac); // pi .. 0
  const nx = 100 + Math.cos(ang) * 60;
  const ny = 92 - Math.sin(ang) * 60;
  $("meter-needle").setAttribute("x2", nx.toFixed(1));
  $("meter-needle").setAttribute("y2", ny.toFixed(1));
  if (state.mode === "endless") {
    $("goal-label").textContent = "VOLTAGE";
    $("goal-text").textContent = kv.toFixed(1) + " kV · best " + (state.best / 100).toFixed(1);
    $("goal-fill").style.width = Math.min(100, frac * 100) + "%";
  } else {
    $("goal-label").textContent = "GOAL";
    $("goal-text").textContent = Math.min(g.cleared, g.goal) + " / " + g.goal + " coils vaporized";
    $("goal-fill").style.width = Math.min(100, (g.cleared / Math.max(1, g.goal)) * 100) + "%";
  }
  $("daily-streak").textContent = "STREAK " + state.streak;
  $("endless-best").textContent = "BEST " + state.best;
}

// ------------------------------------------------------------ rendering
const well = $("well");
const wctx = well.getContext("2d");
const CELL = 60;

function fitCanvas(canvas, w, h) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
  const c = canvas.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  return c;
}

function drawCoil(c, cx, cy, r, kind, alpha = 1) {
  c.save();
  c.globalAlpha = alpha;
  const color = kind === POS ? COPPER : "#6f88ea";
  // ceramic base
  c.fillStyle = "#1a1d23";
  c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
  // windings
  for (let i = 0; i < 4; i++) {
    c.strokeStyle = color;
    c.globalAlpha = alpha * (0.45 + i * 0.18);
    c.lineWidth = Math.max(1.2, r * 0.09);
    c.beginPath(); c.arc(cx, cy, r * (0.95 - i * 0.17), 0, Math.PI * 2); c.stroke();
  }
  c.globalAlpha = alpha;
  // terminal
  c.fillStyle = kind === POS ? "#f0a060" : "#9fb2f5";
  c.beginPath(); c.arc(cx, cy, r * 0.26, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#101216";
  c.font = "700 " + Math.round(r * 0.42) + "px Menlo, monospace";
  c.textAlign = "center"; c.textBaseline = "middle";
  c.fillText(kind === POS ? "+" : "−", cx, cy + r * 0.02);
  // brass screw
  c.fillStyle = "#b08d57";
  c.beginPath(); c.arc(cx + r * 0.62, cy - r * 0.62, r * 0.09, 0, Math.PI * 2); c.fill();
  c.restore();
}
function drawInsulator(c, x, y, s, alpha = 1) {
  c.save();
  c.globalAlpha = alpha;
  const w = s * 0.62, h = s * 0.8;
  const x0 = x + (s - w) / 2, y0 = y + (s - h) / 2;
  c.fillStyle = "#cfc6b4";
  c.beginPath();
  c.roundRect(x0, y0, w, h, s * 0.08);
  c.fill();
  c.fillStyle = "#9c927e";
  for (let i = 1; i <= 3; i++) c.fillRect(x0 - s * 0.06, y0 + (h * i) / 4 - s * 0.025, w + s * 0.12, s * 0.05);
  c.fillStyle = "#b08d57";
  c.fillRect(x0 + w * 0.3, y0 - s * 0.06, w * 0.4, s * 0.08);
  c.restore();
}

function jagged(c, x1, y1, x2, y2, seed, amp) {
  const segs = 7;
  c.beginPath();
  c.moveTo(x1, y1);
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    const j = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
    const off = ((j - Math.floor(j)) * 2 - 1) * amp;
    c.lineTo(x1 + dx * t + nx * off, y1 + dy * t + ny * off);
  }
  c.lineTo(x2, y2);
}
function drawArc(c, x1, y1, x2, y2, seed, alpha) {
  c.save();
  c.globalAlpha = alpha;
  c.lineJoin = "round";
  c.shadowColor = ARC; c.shadowBlur = 16;
  c.strokeStyle = ARC; c.lineWidth = 4;
  jagged(c, x1, y1, x2, y2, seed, 7); c.stroke();
  c.shadowBlur = 6;
  c.strokeStyle = HV; c.lineWidth = 1.6;
  jagged(c, x1, y1, x2, y2, seed, 7); c.stroke();
  c.restore();
}

function drawWell(now) {
  const c = fitCanvas(well, COLS * CELL, ROWS * CELL);
  const g = state.game;
  c.fillStyle = "#0b0d11";
  c.fillRect(0, 0, COLS * CELL, ROWS * CELL);
  // slate grid with engraved lines
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      c.fillStyle = (x + y) % 2 ? "#101319" : "#0e1015";
      c.fillRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2);
    }
  }
  c.strokeStyle = "rgba(176,141,87,0.10)";
  c.lineWidth = 1;
  for (let x = 1; x < COLS; x++) { c.beginPath(); c.moveTo(x * CELL, 0); c.lineTo(x * CELL, ROWS * CELL); c.stroke(); }
  // danger line above row 2
  c.strokeStyle = "rgba(229,72,77,0.55)";
  c.setLineDash([6, 6]);
  c.beginPath(); c.moveTo(0, 2 * CELL); c.lineTo(COLS * CELL, 2 * CELL); c.stroke();
  c.setLineDash([]);
  if (!g) return;

  // armed hint: links that are not yet 3-chains are not drawn; show nothing.

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const v = g.board[y][x];
      if (v === POS || v === NEG) drawCoil(c, x * CELL + CELL / 2, y * CELL + CELL / 2, CELL * 0.4, v);
      else if (v === INS) drawInsulator(c, x * CELL, y * CELL, CELL);
    }
  }

  // ghost + active piece
  if (g.current && g.status === "playing") {
    const cur = g.current;
    const gy = dropY(g.board, cur.type, cur.rot, cur.invert, cur.x);
    const cells = pieceCells(cur.type, cur.rot, cur.invert);
    if (gy != null) {
      for (const [dx, dy, k] of cells) {
        const yy = gy + dy;
        if (yy < 0) continue;
        c.strokeStyle = k === INS ? "rgba(207,198,180,0.35)" : k === POS ? "rgba(217,119,54,0.45)" : "rgba(111,136,234,0.5)";
        c.lineWidth = 2;
        c.strokeRect(cur.x * CELL + dx * CELL + 6, yy * CELL + 6, CELL - 12, CELL - 12);
      }
    }
    for (const [dx, dy, k] of cells) {
      const yy = cur.y + dy;
      if (yy < 0) continue;
      if (k === INS) drawInsulator(c, (cur.x + dx) * CELL, yy * CELL, CELL);
      else drawCoil(c, (cur.x + dx) * CELL + CELL / 2, yy * CELL + CELL / 2, CELL * 0.4, k);
    }
  }

  // arc flashes
  state.fx = state.fx.filter((f) => f.until > now);
  for (const f of state.fx) {
    if (now < f.start) continue;
    const a = Math.min(1, (f.until - now) / 200);
    for (const [x, y] of f.cells) {
      c.fillStyle = "rgba(248,250,252," + (0.25 * a).toFixed(3) + ")";
      c.fillRect(x * CELL + 2, y * CELL + 2, CELL - 4, CELL - 4);
    }
    let k = 0;
    for (const l of f.links) {
      const x1 = l.a[0] * CELL + CELL / 2, y1 = l.a[1] * CELL + CELL / 2;
      const x2 = l.b[0] * CELL + CELL / 2, y2 = l.b[1] * CELL + CELL / 2;
      drawArc(c, x1, y1, x2, y2, f.combo * 7 + k + Math.floor(now / 50), a);
      if (l.gap) {
        c.fillStyle = "rgba(56,189,248," + (0.5 * a).toFixed(3) + ")";
        c.beginPath(); c.arc(l.gap[0] * CELL + CELL / 2, l.gap[1] * CELL + CELL / 2, 5, 0, Math.PI * 2); c.fill();
      }
      k++;
    }
    if (f.combo > 1) {
      c.fillStyle = HV;
      c.font = "700 26px Menlo, monospace";
      c.textAlign = "center";
      c.fillText("COMBO ×" + f.combo, (COLS * CELL) / 2, CELL * 1.45);
    }
  }
}

const queue = $("queue");
function drawQueue() {
  const c = fitCanvas(queue, 240, 300);
  c.fillStyle = "#0c0e12";
  c.fillRect(0, 0, 240, 300);
  const g = state.game;
  if (!g) return;
  const items = g.queue.slice(0, 3);
  items.forEach((type, i) => {
    const top = 8 + i * 96;
    c.strokeStyle = "rgba(176,141,87,0.25)";
    c.strokeRect(6, top, 228, 88);
    c.fillStyle = "#b08d57";
    c.font = "11px Menlo, monospace";
    c.textAlign = "left";
    c.fillText(["NEXT", "THEN", "LATER"][i], 12, top + 16);
    const cells = pieceCells(type, 0, false);
    const s = 52;
    const w = cells.length * s;
    const x0 = 120 - w / 2 + 10;
    cells.forEach(([dx, dy, k], j) => {
      if (k === INS) drawInsulator(c, x0 + j * s, top + 22, s);
      else drawCoil(c, x0 + j * s + s / 2, top + 22 + s / 2, s * 0.4, k);
    });
    c.fillStyle = "#9a9486";
    c.font = "10px Menlo, monospace";
    c.textAlign = "right";
    c.fillText(PIECE_TYPES[type].label.toUpperCase(), 228, top + 80);
  });
  if (items.length === 0) {
    c.fillStyle = "#9a9486";
    c.font = "14px Menlo, monospace";
    c.textAlign = "center";
    c.fillText("QUEUE CLEAR", 120, 150);
  }
}

function fallInterval() {
  const g = state.game;
  if (!g) return 800;
  if (g.mode === "endless") return Math.max(140, 800 - (g.level - 1) * 70);
  return 900;
}

function frame(now) {
  const dt = state.lastFrame ? now - state.lastFrame : 16;
  state.lastFrame = now;
  const g = state.game;
  if (g && g.status === "playing" && !state.demo) {
    state.fallMs += dt;
    if (state.fallMs >= fallInterval()) {
      state.fallMs = 0;
      const before = g.piecesPlaced;
      gravityTick(g);
      if (g.piecesPlaced > before) afterLock({ locked: true, steps: g.lastSteps });
      updateHud();
    }
  }
  drawWell(now);
  drawQueue();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------ demo staging for captures
function stageDemo() {
  startMode("bench", { benchId: 7 });
  const g = state.game;
  // A mid-run bench frozen at the instant a gap-jumping arc discharges.
  const rows = [
    ".......",
    ".......",
    ".......",
    ".......",
    ".......",
    ".......",
    ".......",
    "....#..",
    "..#....",
    "..-..+.",
    ".#+-.+-",
    "##+#-#+"
  ];
  const flash = rows.map((line) => line.split("").map((ch) => (ch === "+" ? POS : ch === "-" ? NEG : ch === "#" ? INS : EMPTY)));
  const chains = findDischarges(flash);
  const links = [];
  const cells = [];
  for (const ch of chains) { links.push(...ch.links); cells.push(...ch.cells); }
  // Keep the chain visible under the glowing arc so the discharge reads clearly.
  g.board = flash;
  g.current = { type: "NP", rot: 0, invert: false, x: 3, y: 2 };
  g.queue = ["PN", "I", "NI", "PI"];
  g.score = 2840;
  g.cleared = 4;
  g.arcs = 2;
  g.maxCombo = 2;
  g.piecesPlaced = 3;
  state.demo = true;
  const now = performance.now();
  state.fx = [{ links, cells, start: now - 10, until: now + 1e9, combo: 1, gained: 600 }];
  state.demoChains = chains.length;
  updateHud();
}

// ------------------------------------------------------------ input
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => startMode(b.dataset.mode)));
$("btn-left").addEventListener("click", () => act("left"));
$("btn-right").addEventListener("click", () => act("right"));
$("btn-rot").addEventListener("click", () => act("rot"));
$("btn-inv").addEventListener("click", () => act("inv"));
$("btn-drop").addEventListener("click", () => act("drop"));
$("btn-restart").addEventListener("click", () => startMode(state.mode, { benchId: state.benchId }));
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY SHARE CARD"), 1200); } catch { /* clipboard unavailable */ }
});
window.addEventListener("keydown", (e) => {
  const k = e.key;
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].includes(k)) e.preventDefault();
  if (k === "ArrowLeft") act("left");
  else if (k === "ArrowRight") act("right");
  else if (k === "ArrowUp" || k === "r" || k === "R") act("rot");
  else if (k === "x" || k === "X" || k === "f" || k === "F") act("inv");
  else if (k === "ArrowDown") act("soft");
  else if (k === " ") act("drop");
});
// touch swipe on the well
let touchStart = null;
well.addEventListener("pointerdown", (e) => { touchStart = { x: e.clientX, y: e.clientY, t: Date.now() }; });
well.addEventListener("pointerup", (e) => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart.x, dy = e.clientY - touchStart.y;
  touchStart = null;
  if (Math.abs(dx) < 12 && Math.abs(dy) < 12) { act("rot"); return; }
  if (Math.abs(dx) > Math.abs(dy)) act(dx > 0 ? "right" : "left");
  else if (dy > 0) act("drop");
  else act("inv");
});

// meter ticks
(function ticks() {
  const g = $("meter-ticks");
  let s = "";
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * (1 - i / 10);
    const r1 = 70, r2 = i % 5 === 0 ? 58 : 63;
    s += '<line x1="' + (100 + Math.cos(a) * r1).toFixed(1) + '" y1="' + (92 - Math.sin(a) * r1).toFixed(1) + '" x2="' + (100 + Math.cos(a) * r2).toFixed(1) + '" y2="' + (92 - Math.sin(a) * r2).toFixed(1) + '" stroke-width="' + (i % 5 === 0 ? 2 : 1) + '"/>';
  }
  g.innerHTML = s;
})();

window.__FORGE_SMOKE__ = async () => {
  const ch = getBenchChallenge(1);
  const d = getDailyChallenge(utcDateKey());
  return { ok: !!state.game && ch.solvable && d.solvable, mode: state.mode, status: state.game && state.game.status };
};
window.__SPARKCHAIN__ = { state, startMode, stageDemo, act };

await loadProgress();
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
startMode("bench", { benchId: 1 });
requestAnimationFrame(frame);

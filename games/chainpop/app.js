import {
  COLS, ROWS, DIRS, COLOR_NAMES, DAILY_DROPS,
  createGame, dropPiece, landingRow, utcDateKey, objectiveValue, objectiveMet,
  buildDailyShareCard, scoreStars, getDailySalvo, getEndless, setupFor, cloneGrid
} from "./shared/chain.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const audio = createAudioEngine({ storageKey: "chainpop_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const $ = (id) => document.getElementById(id);
const canvas = $("chamber");
const ctx = canvas.getContext("2d");
const qcanvas = $("queue");
const qctx = qcanvas.getContext("2d");

const COLORS = [
  { fill: "#facc15", dark: "#8a6d06", ink: "#1a1604", name: "SAFETY" },
  { fill: "#f43f5e", dark: "#7f1d2d", ink: "#fff1f2", name: "SIGNAL" },
  { fill: "#38bdf8", dark: "#0c4a6e", ink: "#04121c", name: "RANGE" }
];
const ARROW = { U: "▲", R: "▶", D: "▼", L: "◀" };

const S = {
  mode: "range",
  rangeId: 1,
  date: utcDateKey(),
  seed: "salvo",
  ranges: [],
  setup: null,
  info: null,
  game: null,
  active: null, // { col, row, rot }
  fallMs: 0,
  fallInterval: 900,
  paused: false,
  resolving: false,
  anim: null,
  drops: [],
  revision: 0,
  submitted: false,
  startedAt: Date.now(),
  message: "",
  stars: {},
  streak: 0,
  shake: 0,
  flash: []
};

async function api(path, opts) {
  try {
    const r = await fetch(path, opts);
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

function loadLocal() {
  try { return JSON.parse(localStorage.getItem("chainpop_records") || "{}"); } catch { return {}; }
}
function saveLocal(rec) {
  try { localStorage.setItem("chainpop_records", JSON.stringify(rec)); } catch {}
}

function goalText(goal, game) {
  if (!goal || goal.type === "score" && goal.target === 0) return "SURVIVE · MAX SCORE";
  const v = objectiveValue(game, goal);
  if (goal.type === "chain") return "CHAIN x" + goal.target + "  (" + Math.min(v, goal.target) + "/" + goal.target + ")";
  if (goal.type === "clear") return "CLEAR " + goal.target + "  (" + Math.min(v, goal.target) + "/" + goal.target + ")";
  return "SCORE " + goal.target + "  (" + Math.min(v, goal.target) + "/" + goal.target + ")";
}

function setupFromRange(r) {
  return { seed: r.seed, initial: r.initial, drops: r.drops, goal: r.goal, key: r.key, id: r.id };
}

async function loadMode(mode, opts = {}) {
  S.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("banner").classList.add("hidden");
  $("share").classList.add("hidden");
  $("hint").classList.toggle("hidden", mode === "endless");
  if (mode === "range") {
    if (!S.ranges.length) {
      try { S.ranges = await (await fetch("./ranges.json")).json(); } catch { S.ranges = []; }
    }
    const r = S.ranges.find((x) => x.id === S.rangeId) || S.ranges[0];
    if (!r) { $("missionLabel").textContent = "RANGE DATA MISSING"; return; }
    S.info = r;
    S.setup = setupFromRange(r);
    $("missionLabel").textContent = r.name;
    $("teach").textContent = r.teaches;
  } else if (mode === "daily") {
    $("missionLabel").textContent = "DAILY SALVO · " + S.date;
    $("teach").textContent = "Computing today's solver-verified salvo…";
    await new Promise((r) => setTimeout(r, 30));
    const d = getDailySalvo(S.date);
    S.info = d;
    S.setup = setupFor("daily", { date: S.date });
    $("teach").textContent = "One seeded salvo per UTC day, " + DAILY_DROPS + " drops. Reach the target score; match PAR " + d.par + " for 3 stars.";
  } else {
    const e = getEndless(S.seed, 1);
    S.info = e;
    S.setup = setupFor("endless", { seed: S.seed, stage: 1 });
    $("missionLabel").textContent = "ENDLESS CASCADE";
    $("teach").textContent = "Balanced 12-charge bags keep falling, faster as you clear. Survive until the chamber tops out.";
  }
  startRun();
  renderPicker();
}

function startRun() {
  S.game = createGame(S.setup);
  S.drops = [];
  S.submitted = false;
  S.paused = false;
  S.resolving = false;
  S.anim = null;
  S.startedAt = Date.now();
  S.fallInterval = S.mode === "endless" ? 850 : 1100;
  $("relayLog").innerHTML = "";
  $("banner").classList.add("hidden");
  $("pause").textContent = "PAUSE";
  spawn();
  updateHud();
}

function spawn() {
  const p = S.game.queue[0];
  let col = 3;
  if (landingRow(S.game.grid, col) < 0) {
    col = [2, 4, 1, 5, 0, 6].find((c) => landingRow(S.game.grid, c) >= 0) ?? -1;
  }
  if (col < 0 || S.game.over) { S.active = null; endRun(); return; }
  S.active = { col, row: 0, rot: 0, piece: { ...p } };
  S.fallMs = 0;
}

function move(dc) {
  if (!S.active || S.paused || S.resolving) return;
  const nc = S.active.col + dc;
  if (nc < 0 || nc >= COLS) return;
  if (landingRow(S.game.grid, nc) < 0) return;
  S.active.col = nc;
  audio.play("hardware-click", { pitchShift: 1.1 });
}

function rotate() {
  if (!S.active || S.paused || S.resolving) return;
  S.active.rot = (S.active.rot + 1) % 4;
  audio.play("hardware-click", { pitchShift: 1.5 });
  updateHud();
}

function lockActive() {
  if (!S.active) return;
  const action = { col: S.active.col, rot: S.active.rot };
  const before = cloneGrid(S.game.grid);
  const res = dropPiece(S.game, action);
  if (!res.ok) { spawn(); return; }
  S.drops.push(action);
  audio.play("drop-d-pluck", { step: 0 });
  S.active = null;
  if (res.waves.length) {
    S.resolving = true;
    S.anim = { waves: res.waves, i: 0, t: 0, before, chain: res.chain, gained: res.gained };
    logRelay(res);
  } else {
    afterResolve();
  }
}

function logRelay(res) {
  const li = document.createElement("li");
  const ignited = res.waves.reduce((n, w) => n + w.ignited.length, 0);
  li.textContent = "DROP " + S.game.drops + " · " + ignited + " CHARGES · CHAIN x" + res.chain + " · +" + res.gained;
  if (res.chain >= 3) li.className = "hot";
  $("relayLog").prepend(li);
}

function afterResolve() {
  S.resolving = false;
  updateHud();
  if (S.mode !== "endless" && objectiveMet(S.game, S.setup.goal)) { endRun(true); return; }
  if (S.game.over) { endRun(false); return; }
  if (S.mode === "endless") S.fallInterval = Math.max(260, 850 - S.game.drops * 12);
  spawn();
}

function endRun(won = false) {
  S.active = null;
  const g = S.game;
  const success = S.mode === "endless" ? g.score > 0 : won || objectiveMet(g, S.setup.goal);
  const stars = success ? scoreStars(S.setup, g, S.mode) : 0;
  const banner = $("banner");
  let title = success ? "RANGE CLEAR" : "CHAMBER LOCKED";
  if (S.mode === "daily") title = success ? "SALVO COMPLETE" : "SALVO ENDED";
  if (S.mode === "endless") title = "CHAMBER TOPPED OUT";
  let card = "";
  if (S.mode === "daily") {
    card = buildDailyShareCard(S.date, g, S.streak);
    S.shareCard = card;
    $("share").classList.remove("hidden");
  }
  banner.innerHTML = "<h2>" + title + "</h2><p>SCORE " + g.score + " · BEST CHAIN x" + g.bestChain + " · " + "★".repeat(stars) + "☆".repeat(3 - stars) + "</p>" +
    (card ? "<p>" + card.replace(/</g, "") + "</p>" : "") +
    "<button class='btn' id='again'>" + (success && S.mode === "range" && S.rangeId < 8 ? "NEXT RANGE" : "RELOAD") + "</button>";
  banner.classList.remove("hidden");
  $("again").onclick = () => {
    if (success && S.mode === "range" && S.rangeId < 8) { S.rangeId++; loadMode("range"); }
    else startRun();
  };
  audio.play(success ? "synth-chime" : "alarm-buzz", { step: success ? 2 : 0 });
  submitRun(success, stars);
}

async function submitRun(success, stars) {
  if (S.submitted) return;
  S.submitted = true;
  const rec = loadLocal();
  if (success && S.mode === "range") rec["range:" + S.rangeId] = Math.max(rec["range:" + S.rangeId] || 0, stars);
  if (success && S.mode === "daily") {
    rec.daily = rec.daily || {};
    rec.daily[S.date] = Math.max(rec.daily[S.date] || 0, S.game.score);
  }
  if (S.mode === "endless") rec.endless = Math.max(rec.endless || 0, S.game.score);
  saveLocal(rec);
  renderRecords();
  const body = {
    expectedRevision: S.revision, mode: S.mode, id: S.rangeId, date: S.date, seed: S.seed,
    drops: S.drops, timeMs: Date.now() - S.startedAt, streak: S.streak
  };
  const r = await api("/api/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r && Number.isInteger(r.revision)) {
    S.revision = r.revision;
    if (r.shareCard) S.shareCard = r.shareCard;
  }
}

function renderPicker() {
  const box = $("rangePicker");
  box.innerHTML = "";
  if (S.mode !== "range") { box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  const rec = loadLocal();
  for (const r of S.ranges) {
    const b = document.createElement("button");
    b.className = "rp" + (rec["range:" + r.id] ? " done" : "") + (r.id === S.rangeId ? " sel" : "");
    b.textContent = String(r.id).padStart(2, "0") + (rec["range:" + r.id] ? "★" : "");
    b.setAttribute("aria-label", r.name);
    b.onclick = () => { S.rangeId = r.id; loadMode("range"); };
    box.appendChild(b);
  }
}

function renderRecords() {
  const rec = loadLocal();
  let stars = 0;
  for (let i = 1; i <= 8; i++) stars += rec["range:" + i] || 0;
  $("starTotal").textContent = stars + "/24";
  const daily = rec.daily || {};
  let streak = 0;
  const d = new Date(S.date + "T00:00:00Z");
  if (!daily[S.date]) d.setUTCDate(d.getUTCDate() - 1);
  while (daily[d.toISOString().slice(0, 10)]) { streak++; d.setUTCDate(d.getUTCDate() - 1); }
  S.streak = streak;
  $("streak").textContent = streak + "d";
}

function updateHud() {
  if (!S.game) return;
  const g = S.game;
  $("score").textContent = g.score;
  $("chain").textContent = "x" + g.bestChain;
  $("cleared").textContent = g.cleared;
  $("drops").textContent = g.dropsLeft === null ? String(g.drops) : g.dropsLeft + " LEFT";
  const goal = S.setup.goal;
  $("objective").textContent = goalText(goal, g);
  const pct = goal && goal.target > 0 ? Math.min(100, (objectiveValue(g, goal) / goal.target) * 100) : Math.min(100, g.score / 10);
  $("objectiveFill").style.width = pct + "%";
  const p = S.active ? S.active.piece : g.queue[0];
  const rot = S.active ? S.active.rot : 0;
  const d = DIRS[(DIRS.indexOf(p.d) + rot) % 4];
  $("loaded").textContent = ARROW[d] + " " + COLOR_NAMES[p.c] + " · " + { U: "UP", D: "DOWN", L: "LEFT", R: "RIGHT" }[d];
  drawQueue();
}

// ---------- rendering ----------
function fitCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(200, Math.round(rect.width * dpr));
  const h = Math.round(w * ROWS / COLS);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const qr = qcanvas.getBoundingClientRect();
  qcanvas.width = Math.round(Math.max(120, qr.width) * dpr);
  qcanvas.height = Math.round(qcanvas.width * 96 / 220);
}

function drawCharge(c, x, y, s, cell, opts = {}) {
  const col = COLORS[cell.c];
  const pad = s * 0.08;
  c.save();
  c.globalAlpha = opts.alpha ?? 1;
  // casing
  c.fillStyle = col.dark;
  c.fillRect(x + pad, y + pad + s * 0.04, s - pad * 2, s - pad * 2);
  c.fillStyle = col.fill;
  c.fillRect(x + pad, y + pad, s - pad * 2, s - pad * 2 - s * 0.04);
  // stencil band
  c.fillStyle = "rgba(0,0,0,.22)";
  c.fillRect(x + pad, y + s * 0.72, s - pad * 2, s * 0.08);
  // rivets
  c.fillStyle = "rgba(0,0,0,.35)";
  for (const [rx, ry] of [[0.18, 0.18], [0.82, 0.18], [0.18, 0.82], [0.82, 0.82]]) {
    c.beginPath(); c.arc(x + rx * s, y + ry * s, s * 0.035, 0, Math.PI * 2); c.fill();
  }
  // arrow
  c.translate(x + s / 2, y + s / 2);
  const ang = { U: 0, R: Math.PI / 2, D: Math.PI, L: -Math.PI / 2 }[cell.d];
  c.rotate(ang);
  c.fillStyle = col.ink;
  c.beginPath();
  c.moveTo(0, -s * 0.3);
  c.lineTo(s * 0.22, -s * 0.02);
  c.lineTo(s * 0.08, -s * 0.02);
  c.lineTo(s * 0.08, s * 0.26);
  c.lineTo(-s * 0.08, s * 0.26);
  c.lineTo(-s * 0.08, -s * 0.02);
  c.lineTo(-s * 0.22, -s * 0.02);
  c.closePath();
  c.fill();
  c.restore();
}

function cellAt(grid, k) { return grid[Math.floor(k / COLS)][k % COLS]; }

function draw() {
  fitCanvas();
  const W = canvas.width, H = canvas.height;
  const s = W / COLS;
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  if (S.shake > 0) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
  // chamber backplate
  ctx.fillStyle = "#0e100f";
  ctx.fillRect(0, 0, W, H);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      ctx.strokeStyle = "rgba(77,93,83,.35)";
      ctx.lineWidth = 1;
      ctx.strokeRect(c * s + 0.5, r * s + 0.5, s - 1, s - 1);
      // cyan range ticks at corners
      ctx.fillStyle = "rgba(56,189,248,.55)";
      ctx.fillRect(c * s + 1, r * s + 1, s * 0.08, 1.5);
      ctx.fillRect(c * s + 1, r * s + 1, 1.5, s * 0.08);
    }
  }
  // rangefinder column numbers
  if (!S.game) { ctx.restore(); return; }
  const anim = S.anim;
  let grid = S.game.grid;
  let wave = null;
  if (anim) {
    wave = anim.waves[anim.i];
    grid = anim.displayGrid || grid;
  }
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = grid[r][c];
      if (cell) drawCharge(ctx, c * s, r * s, s, cell);
    }
  }
  if (wave) {
    const prog = Math.min(1, anim.t / 520);
    // shockwave rays
    for (const ray of wave.rays) {
      const r0 = Math.floor(ray.from / COLS), c0 = ray.from % COLS;
      const [er, ec] = ray.end;
      ctx.strokeStyle = "rgba(250,204,21," + (0.9 - prog * 0.5) + ")";
      ctx.lineWidth = Math.max(2, s * 0.08);
      ctx.setLineDash([s * 0.18, s * 0.1]);
      ctx.beginPath();
      ctx.moveTo(c0 * s + s / 2, r0 * s + s / 2);
      ctx.lineTo(c0 * s + s / 2 + (ec - c0) * s * prog, r0 * s + s / 2 + (er - r0) * s * prog);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const pulse = 0.5 + 0.5 * Math.sin(anim.t / 60);
    for (const k of wave.ignited) {
      const r = Math.floor(k / COLS), c = k % COLS;
      ctx.strokeStyle = wave.shockHits.includes(k) ? "#f43f5e" : "#ffffff";
      ctx.lineWidth = 2 + pulse * 2;
      ctx.strokeRect(c * s + 3, r * s + 3, s - 6, s - 6);
    }
    ctx.fillStyle = "#facc15";
    ctx.font = "bold " + Math.round(s * 0.42) + "px " + "Arial Narrow, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CHAIN x" + Math.max(wave.depth, 1) + (anim.chain > wave.depth ? " · RELAY " + anim.chain : ""), W / 2, s * 0.6);
  }
  // active piece + ghost
  if (S.active && !anim) {
    const a = S.active;
    const land = landingRow(S.game.grid, a.col);
    const d = DIRS[(DIRS.indexOf(a.piece.d) + a.rot) % 4];
    const shown = { c: a.piece.c, d };
    if (land >= 0) {
      // aim line
      ctx.strokeStyle = "rgba(56,189,248,.35)";
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(a.col * s + s / 2, 0);
      ctx.lineTo(a.col * s + s / 2, land * s);
      ctx.stroke();
      ctx.setLineDash([]);
      // landing ghost: dashed rangefinder bracket + bright arrow stencil
      ctx.save();
      ctx.strokeStyle = COLORS[a.piece.c].fill;
      ctx.lineWidth = Math.max(2, s * 0.05);
      ctx.setLineDash([s * 0.14, s * 0.08]);
      ctx.strokeRect(a.col * s + 4, land * s + 4, s - 8, s - 8);
      ctx.setLineDash([]);
      ctx.translate(a.col * s + s / 2, land * s + s / 2);
      ctx.rotate({ U: 0, R: Math.PI / 2, D: Math.PI, L: -Math.PI / 2 }[d]);
      ctx.fillStyle = COLORS[a.piece.c].fill;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.28); ctx.lineTo(s * 0.2, 0); ctx.lineTo(s * 0.07, 0); ctx.lineTo(s * 0.07, s * 0.24);
      ctx.lineTo(-s * 0.07, s * 0.24); ctx.lineTo(-s * 0.07, 0); ctx.lineTo(-s * 0.2, 0); ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    const row = Math.min(a.row, Math.max(0, land));
    drawCharge(ctx, a.col * s, row * s, s, shown);
  }
  // ceiling danger line
  ctx.strokeStyle = "rgba(244,63,94,.6)";
  ctx.setLineDash([6, 4]);
  ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(W, 2); ctx.stroke();
  ctx.setLineDash([]);
  if (S.paused) {
    ctx.fillStyle = "rgba(19,21,20,.75)";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#facc15";
    ctx.font = "bold " + Math.round(s * 0.6) + "px Arial Narrow, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PAUSED", W / 2, H / 2);
  }
  ctx.restore();
}

function drawQueue() {
  if (!S.game) return;
  const W = qcanvas.width, H = qcanvas.height;
  qctx.clearRect(0, 0, W, H);
  const s = Math.min(H * 0.9, W / 3.3);
  const q = S.game.queue.slice(S.active ? 1 : 0, S.active ? 4 : 3);
  q.forEach((p, i) => {
    drawCharge(qctx, i * (s + W * 0.02) + W * 0.02, (H - s) / 2, s, p, { alpha: 1 - i * 0.22 });
  });
}

// Build display grids for animation: show board right after lock, before detonations.
function prepareAnim() {
  const a = S.anim;
  if (!a || a.displayGrid) return;
  // reconstruct post-lock grid: replay waves backwards is hard; instead recompute by re-dropping on 'before'
  const g = cloneGrid(a.before);
  const last = S.drops[S.drops.length - 1];
  const row = landingRow(g, last.col);
  // Determine placed piece from queue history is messy; find the cell that differs.
  a.lockedGrid = g;
  a.displayGrid = g;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(50, now - last);
  last = now;
  if (S.game && !S.paused) {
    if (S.anim) {
      const a = S.anim;
      prepareAnim();
      if (a.t === 0) {
        audio.play("synth-chime", { step: Math.min(7, a.i + 1), pitchShift: 1 + a.i * 0.12 });
        S.shake = 6;
      }
      a.t += dt;
      if (a.t > 620) {
        // apply removal for display
        const w = a.waves[a.i];
        const g = cloneGrid(a.displayGrid);
        for (const k of w.ignited) g[Math.floor(k / COLS)][k % COLS] = null;
        // gravity
        for (let c = 0; c < COLS; c++) {
          let wr = ROWS - 1;
          for (let r = ROWS - 1; r >= 0; r--) if (g[r][c]) { const cell = g[r][c]; g[r][c] = null; g[wr][c] = cell; wr--; }
        }
        a.i++;
        a.t = 0;
        a.displayGrid = a.i < a.waves.length ? g : null;
        if (a.i >= a.waves.length) { S.anim = null; afterResolve(); }
      }
    } else if (S.active && !S.resolving) {
      S.fallMs += dt;
      if (S.fallMs >= S.fallInterval) {
        S.fallMs = 0;
        const land = landingRow(S.game.grid, S.active.col);
        if (S.active.row + 1 >= land) lockActive();
        else S.active.row++;
      }
    }
  }
  if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 0.03);
  draw();
  drawQueue();
  requestAnimationFrame(frame);
}

// The animation reconstruction above misses the locked piece. Fix by storing lock snapshot at lock time.
const _lock = lockActive;
lockActive = function () {
  if (!S.active) return;
  const action = { col: S.active.col, rot: S.active.rot };
  const g = cloneGrid(S.game.grid);
  const row = landingRow(g, action.col);
  const d = DIRS[(DIRS.indexOf(S.active.piece.d) + action.rot) % 4];
  if (row >= 0) g[row][action.col] = { c: S.active.piece.c, d };
  const res = dropPiece(S.game, action);
  if (!res.ok) { spawn(); return; }
  S.drops.push(action);
  audio.play("drop-d-pluck", { step: 0 });
  S.active = null;
  if (res.waves.length) {
    S.resolving = true;
    S.anim = { waves: res.waves, i: 0, t: 0, displayGrid: g, chain: res.chain, gained: res.gained };
    logRelay(res);
  } else afterResolve();
};

function hardDrop() {
  if (!S.active || S.paused || S.resolving) return;
  lockActive();
}

function softDrop() {
  if (!S.active || S.paused || S.resolving) return;
  const land = landingRow(S.game.grid, S.active.col);
  if (S.active.row + 1 >= land) lockActive();
  else S.active.row++;
  S.fallMs = 0;
}

function togglePause() {
  if (!S.game || !$("banner").classList.contains("hidden")) return;
  S.paused = !S.paused;
  $("pause").textContent = S.paused ? "RESUME" : "PAUSE";
}

document.querySelectorAll(".controls button").forEach((b) => b.addEventListener("click", () => {
  const a = b.dataset.act;
  if (a === "left") move(-1);
  if (a === "right") move(1);
  if (a === "rot") rotate();
  if (a === "drop") hardDrop();
}));
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => loadMode(b.dataset.mode)));
$("restart").onclick = () => startRun();
$("pause").onclick = togglePause;
$("mute").onclick = () => {
  const m = audio.toggleMute();
  $("mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("mute").setAttribute("aria-pressed", String(m));
};
$("mute").textContent = audio.isMuted && audio.isMuted() ? "SOUND OFF" : "SOUND ON";
$("share").onclick = async () => {
  const text = S.shareCard || "";
  try { await navigator.clipboard.writeText(text); $("share").textContent = "COPIED"; setTimeout(() => ($("share").textContent = "COPY SHARE CARD"), 1200); }
  catch { prompt("Copy your share card", text); }
};
$("hint").onclick = () => {
  if (!S.info || !S.info.solution || !S.game) return;
  const next = S.info.solution[S.drops.length];
  if (!next) { $("teach").textContent = "Firing solution complete — finish the objective or reload."; return; }
  if (S.active) {
    S.active.col = landingRow(S.game.grid, next.col) >= 0 ? next.col : S.active.col;
    S.active.rot = next.rot;
    updateHud();
  }
  $("teach").textContent = "Firing solution: column " + (next.col + 1) + ", rotate " + next.rot + "× clockwise, then DROP.";
};

window.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") { move(-1); e.preventDefault(); }
  else if (e.key === "ArrowRight") { move(1); e.preventDefault(); }
  else if (e.key === "ArrowUp" || e.key === "x" || e.key === "X") { rotate(); e.preventDefault(); }
  else if (e.key === "ArrowDown") { softDrop(); e.preventDefault(); }
  else if (e.key === " ") { hardDrop(); e.preventDefault(); }
  else if (e.key === "p" || e.key === "P") togglePause();
});

// touch swipe on chamber
let touch = null;
canvas.addEventListener("pointerdown", (e) => { touch = { x: e.clientX, y: e.clientY, t: Date.now() }; });
canvas.addEventListener("pointerup", (e) => {
  if (!touch) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  touch = null;
  if (Math.abs(dx) < 12 && Math.abs(dy) < 12) { rotate(); return; }
  if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 1 : -1);
  else if (dy > 0) hardDrop();
  else rotate();
});

window.__CHAINPOP__ = {
  state: S,
  loadMode,
  startRun,
  move, rotate, hardDrop,
  drop: (col, rot) => { if (S.active) { S.active.col = col; S.active.rot = rot; lockActive(); } },
  skipAnim: () => { if (S.anim) { S.anim = null; afterResolve(); } },
  playSolution: (n = 99) => {
    if (!S.info || !S.info.solution) return 0;
    let k = 0;
    while (k < n && S.drops.length < S.info.solution.length && !S.game.over && $("banner").classList.contains("hidden")) {
      const a = S.info.solution[S.drops.length];
      if (!S.active) spawn();
      if (!S.active) break;
      S.active.col = a.col; S.active.rot = a.rot;
      lockActive();
      if (S.anim) { S.anim = null; afterResolve(); }
      k++;
    }
    return k;
  }
};
window.__FORGE_SMOKE__ = () => ({ ok: !!S.game && !!canvas.getContext("2d"), mode: S.mode, drops: S.drops.length });

async function boot() {
  const st = await api("/api/state");
  if (st && Number.isInteger(st.revision)) S.revision = st.revision;
  renderRecords();
  await loadMode("range");
  requestAnimationFrame(frame);
}
boot();

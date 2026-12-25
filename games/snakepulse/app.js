import {
  COLS, ROWS, DIRS, CAMPAIGN, PHASE_SECONDS,
  createGame, stepGame, stepMsFor, botInput, recordTick, scoreGame, buildShareCard, phaseReady,
  getCampaignLevel, getDailyLevel, getEndlessLevel, utcDateKey
} from "./shared/engine.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("field");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "snakepulse_muted", masterGain: 0.45 });

const LS_KEY = "snakepulse_progress_v1";
function loadLocal() { try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch { return {}; } }
function saveLocal() { try { localStorage.setItem(LS_KEY, JSON.stringify(S.local)); } catch {} }

const S = {
  mode: "campaign", arenaId: 1, date: utcDateKey(), seed: "arcade",
  level: null, game: null, phase: "menu", paused: false,
  acc: 0, last: performance.now(), log: [], prevDir: 1, queuedDir: null, queuedPhase: false,
  revision: 0, remote: null, local: loadLocal(), demo: false,
  particles: [], floats: [], shake: 0, flash: 0, submitted: null
};

function levelForMode() {
  if (S.mode === "daily") return getDailyLevel(S.date);
  if (S.mode === "endless") return getEndlessLevel(S.seed);
  return getCampaignLevel(S.arenaId);
}

function prepare() {
  S.level = levelForMode();
  S.game = createGame(S.level);
  S.log = []; S.prevDir = S.game.dir; S.queuedDir = null; S.queuedPhase = false;
  S.acc = 0; S.particles = []; S.floats = []; S.submitted = null; S.paused = false;
  $("screen-title").textContent = S.level.title.toUpperCase();
  $("brief-text").textContent = S.level.brief;
  $("brief-label").textContent = S.mode === "campaign" ? "ARENA BRIEF" : S.mode === "daily" ? "DAILY BRIEF" : "ENDLESS BRIEF";
  renderArenaList();
  syncHud();
}

function showOverlay(kind, scoring) {
  const ov = $("overlay");
  ov.classList.remove("hidden");
  $("btn-next").classList.add("hidden");
  const stats = $("ov-stats");
  stats.innerHTML = "";
  if (kind === "menu") {
    $("ov-kicker").textContent = S.level.title.toUpperCase();
    $("ov-title").textContent = "SNAKEPULSE";
    $("ov-text").innerHTML = "Steer with WASD, arrows or swipe. Hit <kbd>SPACE</kbd> to phase-dash: for 0.6s your serpent ghosts through its own tail. Chain amber cores before the 3.2s combo window closes.";
    $("btn-start").textContent = "ENGAGE";
  } else if (kind === "paused") {
    $("ov-kicker").textContent = "SIGNAL HELD";
    $("ov-title").textContent = "PAUSED";
    $("ov-text").textContent = "Press P or tap resume.";
    $("btn-start").textContent = "RESUME";
  } else {
    const won = scoring.won;
    $("ov-kicker").textContent = won ? "GRID CLEARED" : S.mode === "endless" && scoring.eaten > 0 ? "PULSE COLLAPSED" : "SIGNAL LOST";
    $("ov-title").textContent = won ? "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) : causeText(scoring.deathCause);
    $("ov-text").textContent = won ? "Serpent synchronized. Cores chained clean." : "The serpent flatlined. Re-engage and phase through the coil next time.";
    const bits = ["SCORE " + scoring.score, "CORES " + scoring.eaten, "CHAIN x" + scoring.maxCombo, "PHASE ×" + scoring.phasesUsed, "GHOSTED " + scoring.ghostedCells, scoring.seconds + "s"];
    for (const b of bits) { const s = document.createElement("span"); s.textContent = b; stats.appendChild(s); }
    if (S.submitted && S.submitted.shareCard) { const s = document.createElement("span"); s.textContent = "PULSE CARD MINTED"; stats.appendChild(s); }
    $("btn-start").textContent = "RETRY";
    if (won && S.mode === "campaign" && S.arenaId < CAMPAIGN.length) $("btn-next").classList.remove("hidden");
  }
}
function causeText(c) { return c === "wall" ? "CRIMSON WALL" : c === "edge" ? "SCREEN EDGE" : "SELF COLLISION"; }
function hideOverlay() { $("overlay").classList.add("hidden"); }

function start() {
  audio.unlock && audio.unlock();
  if (S.phase === "paused") { S.paused = false; S.phase = "play"; hideOverlay(); return; }
  prepare();
  S.phase = "play";
  hideOverlay();
  $("screen-state").textContent = "LIVE";
  sfx("hardware-click");
}

function sfx(name, opts) { try { audio.play(name, opts); } catch {} }

// All six arenas are open from the start; stars record mastery instead of gating.
function unlockedArena() { return true; }

function renderArenaList() {
  const list = $("arena-list");
  list.innerHTML = "";
  const prog = S.local.arenas || {};
  for (const a of CAMPAIGN) {
    const b = document.createElement("button");
    b.type = "button";
    const locked = !unlockedArena(a.id);
    b.className = "arena-btn" + (S.mode === "campaign" && S.arenaId === a.id ? " active" : "") + (locked ? " locked" : "");
    const st = prog["arena-" + a.id] ? prog["arena-" + a.id].stars : 0;
    b.innerHTML = '<span class="num">0' + a.id + '</span><span class="nm">' + a.name + '</span><span class="stars">' + ("★".repeat(st) + "☆".repeat(3 - st)) + "</span>";
    b.addEventListener("click", () => {
      if (locked) return;
      S.mode = "campaign"; S.arenaId = a.id; setModeButtons();
      S.phase = "menu"; prepare(); showOverlay("menu"); $("screen-state").textContent = "STANDBY";
    });
    list.appendChild(b);
  }
}

function setModeButtons() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === S.mode));
  $("campaign-panel").classList.toggle("hidden", S.mode !== "campaign");
  $("daily-panel").classList.toggle("hidden", S.mode !== "daily");
  $("endless-panel").classList.toggle("hidden", S.mode !== "endless");
  $("daily-date").textContent = S.date;
}

function syncHud() {
  const g = S.game;
  if (!g) return;
  $("hud-score").textContent = String(g.score);
  $("hud-cores").textContent = g.level.mode === "endless" ? String(g.eaten) : g.eaten + "/" + g.level.quota;
  $("hud-length").textContent = String(g.snake.length);
  $("hud-time").textContent = ((g.tick * g.level.stepMs) / 1000).toFixed(1) + "s";
  $("hud-combo").textContent = "x" + g.combo;
  $("combo-fill").style.width = (g.comboTimer > 0 ? (g.comboTimer / g.comboSteps) * 100 : 0) + "%";
  if (g.phaseLeft > 0) {
    $("hud-phase").textContent = "PHASED";
    $("phase-fill").style.width = (g.phaseLeft / g.phaseSteps) * 100 + "%";
    $("phase-fill").style.background = "repeating-linear-gradient(90deg, #ffd08a 0 6px, #ffb347 6px 8px)";
  } else if (phaseReady(g)) {
    $("hud-phase").textContent = "READY";
    $("phase-fill").style.width = "100%";
    $("phase-fill").style.background = "";
  } else {
    $("hud-phase").textContent = "COOLING";
    $("phase-fill").style.width = (100 - (g.phaseCd / g.phaseCdSteps) * 100) + "%";
    $("phase-fill").style.background = "";
  }
  const qt = $("quota-track");
  const q = g.level.mode === "endless" ? Math.min(20, Math.max(10, g.eaten + 1)) : g.level.quota;
  if (qt.childElementCount !== q) { qt.innerHTML = ""; for (let i = 0; i < q; i++) qt.appendChild(document.createElement("i")); }
  [...qt.children].forEach((el, i) => el.classList.toggle("on", i < g.eaten));
  const best = S.local.best || {};
  $("foot-best").textContent = "BEST " + (best[S.level.key] || 0);
}

// ------------------------------------------------------------- input
function queueDir(d) {
  if (S.phase === "menu" || S.phase === "over") { start(); }
  S.queuedDir = d;
}
function queuePhase() {
  if (S.phase !== "play") { if (S.phase !== "paused") start(); return; }
  S.queuedPhase = true;
}
const KEYS = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
window.addEventListener("keydown", (e) => {
  if (e.code in KEYS) { e.preventDefault(); queueDir(KEYS[e.code]); }
  else if (e.code === "Space") { e.preventDefault(); if (!e.repeat) queuePhase(); }
  else if (e.code === "KeyP") { togglePause(); }
  else if (e.code === "Enter" && S.phase !== "play") { start(); }
});
function togglePause() {
  if (S.phase === "play") { S.phase = "paused"; S.paused = true; showOverlay("paused"); $("screen-state").textContent = "HOLD"; }
  else if (S.phase === "paused") start();
}
document.querySelectorAll(".dbtn[data-dir]").forEach((b) => b.addEventListener("pointerdown", (e) => { e.preventDefault(); queueDir(Number(b.dataset.dir)); }));
$("btn-phase").addEventListener("pointerdown", (e) => { e.preventDefault(); queuePhase(); });
let touchStart = null;
canvas.addEventListener("pointerdown", (e) => { touchStart = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener("pointerup", (e) => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart.x, dy = e.clientY - touchStart.y;
  touchStart = null;
  if (Math.hypot(dx, dy) < 18) { if (S.phase !== "play") start(); return; }
  queueDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
});
$("btn-start").addEventListener("click", start);
$("btn-next").addEventListener("click", () => { S.arenaId = Math.min(CAMPAIGN.length, S.arenaId + 1); S.phase = "menu"; prepare(); start(); });
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  S.mode = b.dataset.mode; setModeButtons(); S.phase = "menu"; prepare(); showOverlay("menu"); $("screen-state").textContent = "STANDBY";
}));
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute ? audio.toggleMute() : false;
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(Boolean(m)));
});
$("btn-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("share-card").textContent); $("btn-copy").textContent = "COPIED"; setTimeout(() => ($("btn-copy").textContent = "COPY PULSE CARD"), 1200); } catch {}
});

// ------------------------------------------------------------- simulation
function gatherInput() {
  const inp = {};
  if (S.queuedDir !== null) inp.dir = S.queuedDir;
  if (S.queuedPhase) inp.phase = true;
  S.queuedDir = null; S.queuedPhase = false;
  return inp;
}

function tick(demo) {
  const g = S.game;
  let inp = demo ? botInput(g) : gatherInput();
  if (demo && S.forcePhase && phaseReady(g)) { inp = { ...inp, phase: true }; S.forcePhase = false; }
  S.prevDir = recordTick(S.log, g.tick + 1, inp, S.prevDir);
  stepGame(g, inp);
  handleEvents(g);
  if (g.status !== "playing") finish(g);
}

function handleEvents(g) {
  for (const ev of g.events) {
    if (ev.type === "core") {
      sfx("pentatonic-marimba", { step: ev.combo });
      burst(ev.x, ev.y, "#ffb347", 14);
      S.floats.length = 0;
      if (ev.combo >= 2 || ev.phased) S.floats.push({ x: ev.x, y: ev.y, text: "+" + ev.points + (ev.combo > 1 ? " x" + ev.combo : "") + (ev.phased ? " PHASE" : ""), life: 1, color: ev.phased ? "#e6fff3" : "#ffd79a" });
    } else if (ev.type === "phase") {
      sfx("synth-chime", { pitchShift: 0.7 });
      S.flash = 1;
    } else if (ev.type === "ghost") {
      burst(ev.x, ev.y, "#b9ffe0", 5);
    } else if (ev.type === "dead") {
      sfx("alarm-buzz");
      S.shake = 1;
      const h = g.snake[0];
      burst(h.x, h.y, "#ff3b4e", 26);
    } else if (ev.type === "won") {
      sfx("synth-chime", { step: 3 });
    }
  }
}

function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 3;
    S.particles.push({ x: x + 0.5, y: y + 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, color });
  }
}

async function finish(g) {
  S.phase = "over";
  const scoring = scoreGame(g);
  $("screen-state").textContent = scoring.won ? "CLEARED" : "FLATLINE";
  S.local.best = S.local.best || {};
  S.local.best[g.level.key] = Math.max(S.local.best[g.level.key] || 0, scoring.score);
  if (scoring.won && g.level.mode === "campaign") {
    S.local.arenas = S.local.arenas || {};
    const prev = S.local.arenas[g.level.key];
    S.local.arenas[g.level.key] = { stars: Math.max(prev ? prev.stars : 0, scoring.stars), score: Math.max(prev ? prev.score : 0, scoring.score) };
  }
  saveLocal();
  renderArenaList();
  showOverlay("over", scoring);
  if (S.demo) return;
  try {
    const res = await fetch("/api/run/submit", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision: S.revision, mode: S.mode, arenaId: S.arenaId, date: S.date, seed: S.seed, inputs: S.log })
    });
    if (res.ok) {
      const data = await res.json();
      S.submitted = data;
      S.revision = data.revision;
      S.remote = data.state;
      if (data.shareCard) $("share-card").textContent = data.shareCard;
      applyRemote();
      $("foot-status").textContent = "VERIFIED · " + data.scoring.score;
      if (S.phase === "over") showOverlay("over", scoring);
    } else if (res.status === 409) {
      await loadProgress();
      $("foot-status").textContent = "RESYNCED";
    }
  } catch {
    if (scoring.won && g.level.mode === "daily") $("share-card").textContent = buildShareCard(S.date, scoring);
    $("foot-status").textContent = "LOCAL ONLY";
  }
  syncHud();
}

function applyRemote() {
  const st = S.remote;
  if (!st) return;
  $("revision-pill").textContent = "REV " + (st.revision ?? S.revision);
  if (st.daily && typeof st.daily.streak === "number") $("streak-pill").textContent = "STREAK " + st.daily.streak;
  else if (typeof st.streak === "number") $("streak-pill").textContent = "STREAK " + st.streak;
  const lb = $("leaderboard");
  const rows = (st.leaderboard || []).filter((r) => !r.mode || r.mode === "endless").slice(0, 6);
  lb.innerHTML = rows.length ? rows.map((r) => "<li>" + escapeHtml(r.player_name || r.playerName || "SERPENT") + " · " + r.score + "</li>").join("") : "<li>No pulse runs logged yet.</li>";
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

async function loadProgress() {
  try {
    const res = await fetch("/api/state");
    if (!res.ok) return;
    const st = await res.json();
    S.remote = st; S.revision = st.revision ?? 0;
    applyRemote();
  } catch { $("foot-status").textContent = "OFFLINE · LOCAL"; }
}

// ------------------------------------------------------------- render
function fitCanvas() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}

function render(dt, now) {
  fitCanvas();
  const g = S.game;
  const W = canvas.width, H = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#0c1210";
  ctx.fillRect(0, 0, W, H);
  if (!g) return;
  const cell = Math.min(W / COLS, H / ROWS);
  const ox = (W - cell * COLS) / 2, oy = (H - cell * ROWS) / 2;
  ctx.save();
  if (S.shake > 0) { ctx.translate((Math.random() - 0.5) * cell * 0.4 * S.shake, (Math.random() - 0.5) * cell * 0.4 * S.shake); S.shake = Math.max(0, S.shake - dt * 2.5); }
  ctx.translate(ox, oy);

  // phosphor grid
  ctx.strokeStyle = "rgba(34,229,138,0.07)";
  ctx.lineWidth = Math.max(1, cell * 0.03);
  ctx.beginPath();
  for (let x = 0; x <= COLS; x++) { ctx.moveTo(x * cell, 0); ctx.lineTo(x * cell, ROWS * cell); }
  for (let y = 0; y <= ROWS; y++) { ctx.moveTo(0, y * cell); ctx.lineTo(COLS * cell, y * cell); }
  ctx.stroke();
  ctx.strokeStyle = "rgba(34,229,138,0.05)";
  ctx.setLineDash([cell * 0.3, cell * 0.3]);
  ctx.beginPath(); ctx.moveTo(0, (ROWS / 2) * cell); ctx.lineTo(COLS * cell, (ROWS / 2) * cell); ctx.moveTo((COLS / 2) * cell, 0); ctx.lineTo((COLS / 2) * cell, ROWS * cell); ctx.stroke();
  ctx.setLineDash([]);

  // crimson walls
  for (const k of g.walls) {
    const x = k % COLS, y = Math.floor(k / COLS);
    const px = x * cell, py = y * cell;
    ctx.fillStyle = "#3a0a12";
    ctx.fillRect(px + cell * 0.04, py + cell * 0.04, cell * 0.92, cell * 0.92);
    ctx.fillStyle = "#ff3b4e";
    ctx.fillRect(px + cell * 0.1, py + cell * 0.1, cell * 0.8, cell * 0.8);
    ctx.fillStyle = "rgba(255,190,196,0.55)";
    ctx.fillRect(px + cell * 0.1, py + cell * 0.1, cell * 0.8, cell * 0.14);
    ctx.fillStyle = "rgba(60,4,12,0.55)";
    for (let s = 0; s < 3; s++) ctx.fillRect(px + cell * (0.18 + s * 0.26), py + cell * 0.42, cell * 0.12, cell * 0.36);
  }
  // crimson screen edge
  ctx.strokeStyle = "rgba(255,59,78,0.55)";
  ctx.lineWidth = Math.max(2, cell * 0.08);
  ctx.strokeRect(0, 0, COLS * cell, ROWS * cell);

  // amber cores
  for (const c of g.cores) {
    const cx = (c.x + 0.5) * cell, cy = (c.y + 0.5) * cell;
    const pulse = 0.5 + 0.5 * Math.sin(now / 220 + c.x);
    const r = cell * (0.26 + pulse * 0.05);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4 + now / 2400);
    ctx.shadowColor = "#ffb347"; ctx.shadowBlur = cell * 0.6;
    ctx.fillStyle = "#ffb347";
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff1d6";
    ctx.fillRect(-r * 0.4, -r * 0.4, r * 0.8, r * 0.8);
    ctx.restore();
    ctx.strokeStyle = "rgba(255,179,71," + (0.5 - pulse * 0.35) + ")";
    ctx.lineWidth = Math.max(1, cell * 0.05);
    ctx.beginPath(); ctx.arc(cx, cy, cell * (0.38 + pulse * 0.18), 0, Math.PI * 2); ctx.stroke();
  }

  // serpent (interpolated)
  const alpha = S.phase === "play" ? Math.min(1, S.acc / stepMsFor(g)) : 1;
  const phased = g.phaseLeft > 0;
  const pts = g.snake.map((p, i) => {
    const prev = g.trail && g.trail[i] ? g.trail[i] : p;
    let x = prev.x + (p.x - prev.x) * alpha, y = prev.y + (p.y - prev.y) * alpha;
    if (Math.abs(p.x - prev.x) > 1 || Math.abs(p.y - prev.y) > 1) { x = p.x; y = p.y; }
    return { x: (x + 0.5) * cell, y: (y + 0.5) * cell };
  });
  if (g.status === "lost") ctx.globalAlpha = 0.55;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  const drawBody = (width, color, blur) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.lineWidth = width; ctx.strokeStyle = color;
    ctx.shadowColor = color; ctx.shadowBlur = blur;
    ctx.stroke();
    ctx.shadowBlur = 0;
  };
  if (pts.length > 1) {
    if (phased) {
      ctx.setLineDash([cell * 0.35, cell * 0.22]);
      drawBody(cell * 0.78, "rgba(255,179,71,0.35)", cell * 0.9);
      ctx.setLineDash([]);
      drawBody(cell * 0.5, "rgba(185,255,224,0.75)", cell * 0.5);
      drawBody(cell * 0.18, "rgba(255,255,255,0.9)", 0);
    } else {
      drawBody(cell * 0.74, "rgba(15,122,72,0.95)", cell * 0.5);
      drawBody(cell * 0.56, "#22e58a", cell * 0.7);
      drawBody(cell * 0.16, "rgba(214,255,234,0.85)", 0);
    }
    // segment notches
    ctx.fillStyle = phased ? "rgba(255,179,71,0.8)" : "rgba(6,30,18,0.55)";
    for (let i = 2; i < pts.length; i += 2) { ctx.beginPath(); ctx.arc(pts[i].x, pts[i].y, cell * 0.07, 0, Math.PI * 2); ctx.fill(); }
  }
  // head
  const h = pts[0];
  const d = DIRS[g.dir];
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(Math.atan2(d.y, d.x));
  ctx.shadowColor = phased ? "#ffb347" : "#22e58a"; ctx.shadowBlur = cell * 0.8;
  ctx.fillStyle = phased ? "rgba(255,224,170,0.85)" : "#7dffbf";
  ctx.beginPath();
  ctx.moveTo(cell * 0.52, 0); ctx.lineTo(cell * 0.1, -cell * 0.4); ctx.lineTo(-cell * 0.36, -cell * 0.34); ctx.lineTo(-cell * 0.36, cell * 0.34); ctx.lineTo(cell * 0.1, cell * 0.4);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#06100b";
  ctx.fillRect(cell * 0.02, -cell * 0.26, cell * 0.16, cell * 0.1);
  ctx.fillRect(cell * 0.02, cell * 0.16, cell * 0.16, cell * 0.1);
  if (phased) { ctx.strokeStyle = "#ffb347"; ctx.lineWidth = cell * 0.06; ctx.setLineDash([cell * 0.12, cell * 0.08]); ctx.strokeRect(-cell * 0.5, -cell * 0.5, cell, cell); ctx.setLineDash([]); }
  ctx.restore();
  // tail tip
  const t = pts[pts.length - 1];
  ctx.fillStyle = phased ? "rgba(255,179,71,0.7)" : "#0f7a48";
  ctx.beginPath(); ctx.arc(t.x, t.y, cell * 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;

  // particles
  for (const p of S.particles) {
    p.x += p.vx * dt * 3; p.y += p.vy * dt * 3; p.life -= dt * 1.6;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x * cell - cell * 0.06, p.y * cell - cell * 0.06, cell * 0.12, cell * 0.12);
  }
  ctx.globalAlpha = 1;
  S.particles = S.particles.filter((p) => p.life > 0);
  ctx.font = "bold " + Math.round(cell * 0.62) + "px " + "Menlo, monospace";
  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  for (const f of S.floats) {
    f.y -= dt * 1.4; f.life -= dt * 1.25;
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.4));
    ctx.lineWidth = Math.max(2, cell * 0.16);
    ctx.strokeStyle = "rgba(5,8,7,0.95)";
    ctx.strokeText(f.text, (f.x + 0.5) * cell, (f.y - 0.4) * cell);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, (f.x + 0.5) * cell, (f.y - 0.4) * cell);
  }
  ctx.globalAlpha = 1;
  S.floats = S.floats.filter((f) => f.life > 0);

  // phase vignette
  if (phased) {
    ctx.strokeStyle = "rgba(255,179,71," + (0.35 + 0.25 * Math.sin(now / 80)) + ")";
    ctx.lineWidth = cell * 0.18;
    ctx.strokeRect(cell * 0.1, cell * 0.1, COLS * cell - cell * 0.2, ROWS * cell - cell * 0.2);
  }
  ctx.restore();

  // scanlines + CRT curvature shading
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  const sl = Math.max(2, Math.round(cell * 0.12));
  for (let y = 0; y < H; y += sl * 2) ctx.fillRect(0, y, W, sl);
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  if (S.flash > 0) { ctx.fillStyle = "rgba(255,179,71," + 0.18 * S.flash + ")"; ctx.fillRect(0, 0, W, H); S.flash = Math.max(0, S.flash - dt * 3); }

  // attract-mode demo serpent on menu
}

function frame(now) {
  const dt = Math.min(0.1, (now - S.last) / 1000);
  S.last = now;
  if (S.phase === "play" && !S.demo) {
    S.acc += dt * 1000;
    let steps = 0;
    const ms = stepMsFor(S.game);
    while (S.acc >= ms && steps < 6) {
      tick(false);
      S.acc -= ms;
      steps++;
      if (S.phase !== "play") break;
    }
  } else if (S.phase === "menu" && S.attract) {
    S.acc += dt * 1000;
    const ms = stepMsFor(S.game) * 0.8;
    if (S.acc >= ms) {
      S.acc -= ms;
      const g = S.game;
      if (g.status === "playing") { stepGame(g, botInput(g)); handleEvents(g); }
      if (g.status !== "playing") { S.game = createGame(S.level); }
    }
  }
  render(dt, now);
  syncHud();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ boot
setModeButtons();
prepare();
S.attract = true;
showOverlay("menu");
loadProgress();
requestAnimationFrame(frame);

window.__SNAKE__ = {
  state: S,
  start,
  prepare,
  setMode(mode, id) {
    S.mode = mode;
    if (mode === "campaign" && id) S.arenaId = Number(id);
    if (mode === "daily" && typeof id === "string") S.date = id;
    setModeButtons();
    S.phase = "menu";
    prepare();
    showOverlay("menu");
  },
  stepTicks(n, demo = true) {
    S.demo = demo;
    S.attract = false;
    if (S.phase !== "play") { prepare(); S.phase = "play"; hideOverlay(); $("screen-state").textContent = "LIVE"; }
    for (let i = 0; i < n; i++) {
      if (S.phase !== "play") break;
      tick(demo);
    }
    S.acc = stepMsFor(S.game);
    syncHud();
  },
  phaseNow() { S.queuedPhase = true; },
  demoPhase() { S.forcePhase = true; },
  metrics() {
    const g = S.game;
    return {
      sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight,
      phase: S.phase, status: g && g.status, tick: g ? g.tick : 0, eaten: g ? g.eaten : 0, length: g ? g.snake.length : 0,
      phases: g ? g.phasesUsed : 0, mode: S.mode, title: S.level && S.level.title
    };
  }
};

window.__FORGE_SMOKE__ = () => {
  const probe = createGame(getCampaignLevel(3));
  for (let i = 0; i < 600 && probe.status === "playing"; i++) stepGame(probe, botInput(probe));
  return {
    ok: !!S.game && probe.eaten > 0 && document.documentElement.scrollWidth <= innerWidth,
    arenas: CAMPAIGN.length,
    probeCores: probe.eaten,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth
  };
};

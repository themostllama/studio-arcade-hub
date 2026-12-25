// SpireMatch client — canvas board, 60s blitz loop, SpireLocker cosmetics, server-authoritative submit with offline fallback.
import {
  COLS, ROWS, BLITZ_MS, RIVET, PRISM, EMPTY, CAMPAIGN, KIND, kindOf, colorOf,
  getCampaignBoard, getDailyBlitz, getEndless, createGame, trySwap, listMoves, starsFor, shardsFor,
  swapsLeft, isFinished, buildDailyShareCard, utcDateKey
} from "./shared/match.mjs";
import {
  PACKS, THEMES, TRAILS, BADGES, loadLocker, saveLocker, addShards, unlockWithShards, equip, ownedCosmetics, normalizeLocker
} from "./shared/locker.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("board");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "spirematch_muted" });
audio.attachAutoUnlock();

const store = (() => { try { return window.localStorage; } catch { return null; } })();
const lsGet = (k, d) => { try { const v = store && store.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { store && store.setItem(k, JSON.stringify(v)); } catch {} };

const state = {
  mode: "campaign", boardId: 1, setup: null, game: null,
  phase: "ready", // ready | playing | animating | over
  selected: null, cursor: 27, swaps: [],
  timeLeft: BLITZ_MS, startedAt: 0, lastTick: 0,
  locker: loadLocker(store),
  revision: 0, online: false,
  progress: lsGet("spirematch_progress_v1", { boards: {}, best: {}, daily: {} }),
  anim: null, particles: [], shake: 0, flash: 0
};

function theme() { return THEMES[state.locker.equipped.theme] || THEMES["standard-steel"]; }
function trailColor() { return (TRAILS[state.locker.equipped.trail] || TRAILS["standard-steel"]).color; }

// ---- audio: combo chime pack comes from the equipped theme; timing is identical across packs.
let actx = null;
function chime(step, big = false) {
  if (audio.isMuted()) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  const c = theme().chime;
  const now = actx.currentTime;
  const f = c.notes[Math.abs(step) % c.notes.length] * (big ? 0.5 : 1);
  const osc = actx.createOscillator();
  const env = actx.createGain();
  osc.type = c.wave;
  osc.detune.value = c.detune;
  osc.frequency.setValueAtTime(f, now);
  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(0.16, now + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, now + c.duration);
  osc.connect(env); env.connect(actx.destination);
  osc.start(now); osc.stop(now + c.duration + 0.02);
}

// ---- setup / modes
function currentSetup() {
  if (state.mode === "daily") return getDailyBlitz(utcDateKey());
  if (state.mode === "endless") return getEndless("spire");
  return getCampaignBoard(state.boardId);
}

function loadMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  state.setup = currentSetup();
  state.game = createGame(state.setup);
  state.phase = "ready";
  state.selected = null;
  state.swaps = [];
  state.timeLeft = BLITZ_MS;
  state.particles = [];
  $("boardList").hidden = mode !== "campaign";
  renderBoardList();
  renderHud();
  showOverlay("ready");
}

function renderBoardList() {
  const list = $("boardList");
  list.innerHTML = "";
  for (const b of CAMPAIGN) {
    const stars = state.progress.boards[b.id] || 0;
    const btn = document.createElement("button");
    btn.className = "board-btn" + (b.id === state.boardId ? " active" : "");
    btn.innerHTML = '<span class="bn">BOARD 0' + b.id + '</span>' + b.name + '<br><span class="bs">' + "★".repeat(stars) + "☆".repeat(3 - stars) + "</span>";
    btn.addEventListener("click", () => { state.boardId = b.id; loadMode("campaign"); });
    list.appendChild(btn);
  }
}

function bestKey() { return state.setup ? state.setup.key : "campaign:1"; }

function renderHud() {
  const s = state.setup, g = state.game;
  if (!s || !g) return;
  const label = s.mode === "campaign" ? "CAMPAIGN 0" + s.id + " · " + s.name.toUpperCase() : s.mode === "daily" ? "UTC DAILY BLITZ · " + s.date : "ENDLESS SWAP · 30 SWAPS";
  $("boardLabel").textContent = label;
  $("teach").textContent = s.teaches;
  const stars = starsFor(s, g.score);
  $("starRow").innerHTML = s.stars.map((t, i) => '<div class="st' + (stars > i ? " hit" : "") + '"><span>' + "★".repeat(i + 1) + "</span><span>" + t.toLocaleString() + "</span></div>").join("");
  $("score").textContent = g.score.toLocaleString();
  $("bestCascade").textContent = "x" + g.bestCascade;
  $("specials").textContent = g.specialsForged;
  $("blasts").textContent = g.overdriveBlasts;
  $("rivets").textContent = g.rivetsLeft;
  $("rivetRo").hidden = g.rivetsTotal === 0;
  $("swaps").textContent = g.swaps;
  $("bestScore").textContent = (state.progress.best[bestKey()] || 0).toLocaleString();
  $("streak").textContent = dailyStreak() + "d";
  if (s.mode === "endless") {
    $("clockLabel").textContent = "SWAPS LEFT";
    $("clock").textContent = String(swapsLeft(g));
    $("clock").parentElement.classList.toggle("low", swapsLeft(g) <= 5);
  } else {
    $("clockLabel").textContent = "TIME";
    $("clock").textContent = (Math.max(0, state.timeLeft) / 1000).toFixed(1);
    $("clock").parentElement.classList.toggle("low", state.timeLeft <= 10000);
  }
  $("odFill").style.width = g.overdrive + "%";
  $("odMeter").classList.toggle("full", g.overdrive >= 85);
  $("odMeter").setAttribute("aria-valuenow", String(g.overdrive));
  renderLockerLabels();
}

function dailyStreak() {
  const days = Object.keys(state.progress.daily || {}).filter((d) => state.progress.daily[d] > 0).sort();
  if (!days.length) return 0;
  let streak = 0;
  const d = new Date(utcDateKey() + "T00:00:00Z");
  if (!days.includes(utcDateKey())) d.setUTCDate(d.getUTCDate() - 1);
  while (days.includes(d.toISOString().slice(0, 10))) { streak++; d.setUTCDate(d.getUTCDate() - 1); }
  return streak;
}

function renderLockerLabels() {
  $("shardCount").textContent = state.locker.shards;
  $("drawerShards").textContent = state.locker.shards;
  $("badgeGlyph").textContent = (BADGES[state.locker.equipped.badge] || BADGES["standard-steel"]).glyph;
  $("lockerEq").textContent = theme().name + " · " + (TRAILS[state.locker.equipped.trail] || {}).name + " · " + (BADGES[state.locker.equipped.badge] || {}).name;
  const t = theme();
  const root = document.documentElement.style;
  root.setProperty("--fk-panel", t.board);
  root.setProperty("--fk-edge", t.boardEdge);
  root.setProperty("--fk-accent", t.accent);
  root.setProperty("--fk-glow", t.glow);
  root.setProperty("--fk-ink", t.ink);
}

// ---- overlay
function showOverlay(kind, extra = {}) {
  const ov = $("overlay");
  ov.hidden = false;
  const s = state.setup;
  $("shareCard").hidden = true;
  $("shareBtn").hidden = true;
  $("nextBtn").hidden = true;
  if (kind === "ready") {
    $("ovKicker").textContent = s.mode === "campaign" ? "CAMPAIGN 0" + s.id : s.mode === "daily" ? "UTC DAILY BLITZ" : "ENDLESS SWAP";
    $("ovTitle").textContent = s.name.toUpperCase();
    $("ovText").textContent = s.teaches + (s.timed ? " 60 seconds on the clock." : " 30 swaps, no clock.");
    $("ovStars").textContent = "";
    $("startBtn").textContent = "START BLITZ";
    $("startBtn").hidden = false;
  } else {
    const g = state.game;
    const stars = starsFor(s, g.score);
    $("ovKicker").textContent = s.timed ? "TIME" : "OUT OF SWAPS";
    $("ovTitle").textContent = g.score.toLocaleString() + " PTS";
    const earned = extra.shards || 0;
    $("ovText").textContent = "Best cascade x" + g.bestCascade + " · " + g.overdriveBlasts + " Overdrive Blasts · +" + earned + " Spire Shards" + (extra.note ? " · " + extra.note : "");
    $("ovStars").textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
    $("startBtn").textContent = "RETRY";
    if (s.mode === "daily") {
      $("shareCard").hidden = false;
      $("shareCard").textContent = buildDailyShareCard(s.date, g, dailyStreak());
      $("shareBtn").hidden = false;
    }
    if (s.mode === "campaign" && s.id < 6 && stars >= 1) $("nextBtn").hidden = false;
  }
}

function startRun() {
  state.game = createGame(state.setup);
  state.phase = "playing";
  state.swaps = [];
  state.selected = null;
  state.timeLeft = BLITZ_MS;
  state.timeExpired = false;
  state.startedAt = performance.now();
  state.lastTick = performance.now();
  $("overlay").hidden = true;
  audio.unlock();
  renderHud();
}

async function endRun() {
  if (state.phase === "over") return;
  state.phase = "over";
  const g = state.game, s = state.setup;
  const stars = starsFor(s, g.score);
  const earned = shardsFor(g.score, stars);
  state.locker = saveLocker(store, addShards(state.locker, earned));
  const prev = state.progress.best[s.key] || 0;
  if (g.score > prev) state.progress.best[s.key] = g.score;
  if (s.mode === "campaign") state.progress.boards[s.id] = Math.max(state.progress.boards[s.id] || 0, stars);
  if (s.mode === "daily" && stars >= 1) state.progress.daily[s.date] = Math.max(state.progress.daily[s.date] || 0, stars);
  lsSet("spirematch_progress_v1", state.progress);
  chime(stars + 2, true);
  renderHud();
  renderBoardList();
  showOverlay("over", { shards: earned });
  submitRun();
}

async function submitRun() {
  if (!state.online) return;
  try {
    const s = state.setup;
    const body = { expectedRevision: state.revision, mode: s.mode, swaps: state.swaps, timeMs: Math.round(performance.now() - state.startedAt), streak: dailyStreak() };
    if (s.mode === "campaign") body.id = s.id;
    if (s.mode === "daily") body.date = s.date;
    if (s.mode === "endless") body.seed = s.seedStr;
    const res = await fetch("./api/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409) {
      const boot = await (await fetch("./api/bootstrap")).json();
      state.revision = boot.revision;
      return;
    }
    if (res.ok) {
      const j = await res.json();
      state.revision = j.revision;
      if (j.score !== state.game.score) console.warn("server score mismatch", j.score, state.game.score);
    }
  } catch {}
}

// ---- input
function cellFromEvent(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = (ev.clientX - rect.left) / rect.width * COLS;
  const y = (ev.clientY - rect.top) / rect.height * ROWS;
  const c = Math.floor(x), r = Math.floor(y);
  if (r < 0 || c < 0 || r >= ROWS || c >= COLS) return -1;
  return r * COLS + c;
}
let pointerStart = null;
canvas.addEventListener("pointerdown", (ev) => {
  if (state.phase !== "playing") return;
  const cell = cellFromEvent(ev);
  if (cell < 0) return;
  pointerStart = { cell, x: ev.clientX, y: ev.clientY };
  canvas.setPointerCapture?.(ev.pointerId);
});
canvas.addEventListener("pointerup", (ev) => {
  if (!pointerStart || state.phase !== "playing") { pointerStart = null; return; }
  const start = pointerStart; pointerStart = null;
  const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
  const rect = canvas.getBoundingClientRect();
  const thresh = rect.width / COLS * 0.35;
  const r = Math.floor(start.cell / COLS), c = start.cell % COLS;
  if (Math.abs(dx) > thresh || Math.abs(dy) > thresh) {
    let target = -1;
    if (Math.abs(dx) > Math.abs(dy)) target = dx > 0 ? (c < COLS - 1 ? start.cell + 1 : -1) : (c > 0 ? start.cell - 1 : -1);
    else target = dy > 0 ? (r < ROWS - 1 ? start.cell + COLS : -1) : (r > 0 ? start.cell - COLS : -1);
    if (target >= 0) attemptSwap(start.cell, target);
    return;
  }
  tapCell(start.cell);
});
function tapCell(cell) {
  state.cursor = cell;
  if (state.selected === null) { state.selected = cell; audio.play("hardware-click"); return; }
  if (state.selected === cell) { state.selected = null; return; }
  const a = state.selected;
  const r1 = Math.floor(a / COLS), c1 = a % COLS, r2 = Math.floor(cell / COLS), c2 = cell % COLS;
  if (Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1) { state.selected = null; attemptSwap(a, cell); }
  else { state.selected = cell; audio.play("hardware-click"); }
}

window.addEventListener("keydown", (ev) => {
  if (state.phase !== "playing") return;
  const r = Math.floor(state.cursor / COLS), c = state.cursor % COLS;
  const dir = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[ev.key];
  if (dir) {
    ev.preventDefault();
    const nr = r + dir[0], nc = c + dir[1];
    if (nr < 0 || nc < 0 || nr >= ROWS || nc >= COLS) return;
    const next = nr * COLS + nc;
    if (state.selected !== null && ev.shiftKey) { const a = state.selected; state.selected = null; attemptSwap(a, next); state.cursor = next; return; }
    state.cursor = next;
  } else if (ev.key === " " || ev.key === "Enter") {
    ev.preventDefault();
    tapCell(state.cursor);
  }
});

function attemptSwap(a, b) {
  if (state.phase !== "playing") return;
  const before = state.game.grid.slice();
  const res = trySwap(state.game, a, b);
  state.swaps.push({ a, b });
  if (!res.ok) {
    state.anim = { type: "reject", a, b, t: 0, dur: 220 };
    state.phase = "animating";
    audio.play("alarm-buzz");
    return;
  }
  state.phase = "animating";
  state.anim = { type: "resolve", a, b, before, steps: res.steps, i: -1, t: 0, reshuffled: res.reshuffled };
  if (state.setup.mode === "endless" && isFinished(state.game)) state.pendingEnd = true;
}

// ---- animation
function spawnParticles(cells, color) {
  for (const cell of cells) {
    const r = Math.floor(cell / COLS), c = cell % COLS;
    for (let k = 0; k < 3; k++) {
      state.particles.push({ x: c + 0.5, y: r + 0.5, vx: (Math.random() - 0.5) * 4, vy: (Math.random() - 0.5) * 4 - 1, life: 1, color });
    }
  }
}
function popCombo(text) {
  const el = $("comboPop");
  el.textContent = text;
  el.classList.remove("show");
  void el.offsetWidth;
  el.classList.add("show");
}

function advanceAnim(dt) {
  const an = state.anim;
  if (!an) { state.phase = "playing"; return; }
  an.t += dt;
  if (an.type === "reject") {
    if (an.t >= an.dur) { state.anim = null; state.phase = state.pendingEnd ? "playing" : "playing"; checkEnd(); }
    return;
  }
  const STEP = 230;
  const idx = Math.floor(an.t / STEP) - 1;
  if (idx !== an.i) {
    an.i = idx;
    if (idx >= 0 && idx < an.steps.length) {
      const st = an.steps[idx];
      if (st.type === "clear") {
        spawnParticles(st.cleared, trailColor());
        chime(st.cascade - 1 + (st.forged.length ? 2 : 0), st.blast.length > 0);
        if (st.blast.length) { state.shake = 10; state.flash = 1; popCombo("OVERDRIVE BLAST"); }
        else if (st.cascade >= 2) popCombo("CASCADE x" + st.cascade + "  +" + st.gained);
        else if (st.forged.length) popCombo(st.forged.some((f) => f.value === PRISM) ? "PRISM CORE" : st.forged.some((f) => f.value >= 30) ? "CROSS RELAY" : "LINE DRIVER");
        renderHud();
      } else if (st.type === "shuffle") {
        popCombo("RESHUFFLE");
      }
    }
  }
  if (an.t >= STEP * (an.steps.length + 1)) {
    state.anim = null;
    state.phase = "playing";
    renderHud();
    checkEnd();
  }
}
function checkEnd() {
  if (state.phase !== "playing") return;
  if (state.setup.mode === "endless") {
    if (isFinished(state.game)) { state.pendingEnd = false; endRun(); }
  } else if (state.timeLeft <= 0 || state.timeExpired) { state.timeExpired = false; endRun(); }
}

// ---- rendering
function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = Math.max(200, Math.round(rect.width * dpr));
  if (canvas.width !== size) { canvas.width = size; canvas.height = size; }
}

function drawGlyph(kind, x, y, s, color) {
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = Math.max(1.5, s * 0.09);
  ctx.beginPath();
  if (kind === "hex") { for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; const px = x + Math.cos(a) * s, py = y + Math.sin(a) * s; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.closePath(); ctx.stroke(); }
  else if (kind === "diamond") { ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); ctx.closePath(); ctx.stroke(); }
  else if (kind === "triangle") { ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.95, y + s * 0.75); ctx.lineTo(x - s * 0.95, y + s * 0.75); ctx.closePath(); ctx.stroke(); }
  else if (kind === "square") { ctx.rect(x - s * 0.75, y - s * 0.75, s * 1.5, s * 1.5); ctx.stroke(); }
  else if (kind === "circle") { ctx.arc(x, y, s * 0.85, 0, Math.PI * 2); ctx.stroke(); }
  else { ctx.moveTo(x - s, y); ctx.lineTo(x + s, y); ctx.moveTo(x, y - s); ctx.lineTo(x, y + s); ctx.stroke(); }
  ctx.restore();
}

function drawTile(v, x, y, size, t, alpha = 1) {
  const pad = size * 0.08;
  const w = size - pad * 2;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (v === RIVET) {
    const cx = x + size / 2, cy = y + size / 2;
    ctx.fillStyle = "#2a3137";
    ctx.beginPath(); ctx.arc(cx, cy, w * 0.42, 0, Math.PI * 2); ctx.fill();
    const grad = ctx.createRadialGradient(cx - w * 0.12, cy - w * 0.12, w * 0.05, cx, cy, w * 0.38);
    grad.addColorStop(0, "#b3bdc4"); grad.addColorStop(1, "#4a545c");
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(cx, cy, w * 0.36, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#1b2024"; ctx.lineWidth = size * 0.05;
    ctx.beginPath(); ctx.moveTo(cx - w * 0.2, cy); ctx.lineTo(cx + w * 0.2, cy); ctx.stroke();
    ctx.restore();
    return;
  }
  if (v === EMPTY || v < 0) { ctx.restore(); return; }
  if (v === PRISM) {
    const cx = x + size / 2, cy = y + size / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - w * 0.5); ctx.lineTo(cx + w * 0.5, cy); ctx.lineTo(cx, cy + w * 0.5); ctx.lineTo(cx - w * 0.5, cy); ctx.closePath();
    const g = ctx.createLinearGradient(cx - w / 2, cy - w / 2, cx + w / 2, cy + w / 2);
    t.tiles.forEach((tl, i) => g.addColorStop(i / (t.tiles.length - 1), tl.fill));
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = t.glow; ctx.lineWidth = size * 0.04; ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.beginPath(); ctx.moveTo(cx, cy - w * 0.26); ctx.lineTo(cx + w * 0.26, cy); ctx.lineTo(cx, cy + w * 0.26); ctx.lineTo(cx - w * 0.26, cy); ctx.closePath(); ctx.fill();
    ctx.restore();
    return;
  }
  const col = colorOf(v);
  const tl = t.tiles[col] || t.tiles[0];
  const k = kindOf(v);
  ctx.fillStyle = tl.fill;
  ctx.strokeStyle = tl.edge;
  ctx.lineWidth = size * 0.045;
  const r = size * 0.14;
  ctx.beginPath();
  ctx.moveTo(x + pad + r, y + pad);
  ctx.arcTo(x + pad + w, y + pad, x + pad + w, y + pad + w, r);
  ctx.arcTo(x + pad + w, y + pad + w, x + pad, y + pad + w, r);
  ctx.arcTo(x + pad, y + pad + w, x + pad, y + pad, r);
  ctx.arcTo(x + pad, y + pad, x + pad + w, y + pad, r);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  // bevel highlight
  ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = size * 0.03;
  ctx.beginPath(); ctx.moveTo(x + pad + r, y + pad + size * 0.04); ctx.lineTo(x + pad + w - r, y + pad + size * 0.04); ctx.stroke();
  drawGlyph(tl.glyph, x + size / 2, y + size / 2, size * 0.2, tl.edge);
  if (k === KIND.LINE_H || k === KIND.LINE_V) {
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = size * 0.06;
    for (const off of [-0.3, 0.3]) {
      ctx.beginPath();
      if (k === KIND.LINE_H) { ctx.moveTo(x + pad, y + size / 2 + off * size); ctx.lineTo(x + pad + w, y + size / 2 + off * size); }
      else { ctx.moveTo(x + size / 2 + off * size, y + pad); ctx.lineTo(x + size / 2 + off * size, y + pad + w); }
      ctx.stroke();
    }
  } else if (k === KIND.CROSS) {
    ctx.strokeStyle = "rgba(255,255,255,0.92)"; ctx.lineWidth = size * 0.07;
    ctx.beginPath();
    ctx.moveTo(x + pad, y + size / 2); ctx.lineTo(x + pad + w, y + size / 2);
    ctx.moveTo(x + size / 2, y + pad); ctx.lineTo(x + size / 2, y + pad + w);
    ctx.stroke();
  }
  ctx.restore();
}

function draw(now) {
  resizeCanvas();
  const W = canvas.width;
  const size = W / COLS;
  const t = theme();
  ctx.save();
  if (state.shake > 0) { ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake); state.shake *= 0.85; if (state.shake < 0.4) state.shake = 0; }
  ctx.fillStyle = t.board;
  ctx.fillRect(0, 0, W, W);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    ctx.fillStyle = (r + c) % 2 ? t.cell : t.board;
    ctx.fillRect(c * size, r * size, size, size);
  }
  const g = state.game;
  if (g) {
    const an = state.anim;
    let grid = g.grid;
    let offsets = null;
    let clearing = null;
    if (an && an.type === "resolve") {
      if (an.i < 0) {
        // swap slide
        const p = Math.min(1, an.t / 230);
        grid = an.before;
        offsets = { a: an.a, b: an.b, p };
      } else {
        const st = an.steps[Math.min(an.i, an.steps.length - 1)];
        grid = st.grid;
        if (st.type === "clear") clearing = { set: new Set(st.cleared), blast: new Set(st.blast), p: Math.min(1, (an.t - (an.i + 1) * 230) / 230) };
        if (st.type === "fall") {
          // simple drop-in: draw previous clear grid? Use slight offset from top
        }
      }
    }
    for (let i = 0; i < grid.length; i++) {
      const r = Math.floor(i / COLS), c = i % COLS;
      let x = c * size, y = r * size;
      let alpha = 1;
      if (offsets && (i === offsets.a || i === offsets.b)) {
        const other = i === offsets.a ? offsets.b : offsets.a;
        const or = Math.floor(other / COLS), oc = other % COLS;
        x += (oc - c) * size * offsets.p; y += (or - r) * size * offsets.p;
      }
      if (clearing && clearing.set.has(i)) alpha = Math.max(0, 1 - clearing.p);
      if (an && an.type === "reject" && (i === an.a || i === an.b)) {
        x += Math.sin(an.t / 30) * size * 0.06;
      }
      if (clearing && clearing.set.has(i)) {
        // draw the tile as it was before clearing: we lost it, so flash a glow instead
        ctx.fillStyle = clearing.blast.has(i) ? t.glow : trailColor();
        ctx.globalAlpha = Math.max(0, 1 - clearing.p) * 0.9;
        ctx.fillRect(x + size * 0.1, y + size * 0.1, size * 0.8, size * 0.8);
        ctx.globalAlpha = 1;
        continue;
      }
      drawTile(grid[i], x, y, size, t, alpha);
    }
    // selection + cursor
    const sel = state.selected;
    if (sel !== null) {
      ctx.strokeStyle = t.glow; ctx.lineWidth = size * 0.07;
      ctx.strokeRect((sel % COLS) * size + 3, Math.floor(sel / COLS) * size + 3, size - 6, size - 6);
    }
    if (state.phase === "playing" && document.activeElement === document.body) {
      ctx.strokeStyle = "rgba(255,255,255,0.25)"; ctx.lineWidth = 1.5;
      ctx.strokeRect((state.cursor % COLS) * size + 2, Math.floor(state.cursor / COLS) * size + 2, size - 4, size - 4);
    }
  }
  // particles
  for (const p of state.particles) {
    p.x += p.vx * 0.016; p.y += p.vy * 0.016; p.vy += 0.08; p.life -= 0.035;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x * size - size * 0.05, p.y * size - size * 0.05, size * 0.1, size * 0.1);
  }
  ctx.globalAlpha = 1;
  state.particles = state.particles.filter((p) => p.life > 0);
  if (state.flash > 0) {
    ctx.fillStyle = t.glow; ctx.globalAlpha = state.flash * 0.25; ctx.fillRect(0, 0, W, W); ctx.globalAlpha = 1;
    state.flash -= 0.06;
  }
  ctx.restore();
}

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(100, now - lastFrame);
  lastFrame = now;
  if ((state.phase === "playing" || state.phase === "animating") && state.setup && state.setup.timed) {
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) { state.timeLeft = 0; if (state.phase === "playing") endRun(); else state.timeExpired = true; }
    const c = $("clock");
    c.textContent = (state.timeLeft / 1000).toFixed(1);
    c.parentElement.classList.toggle("low", state.timeLeft <= 10000);
  }
  if (state.phase === "animating") advanceAnim(dt);
  draw(now);
  requestAnimationFrame(frame);
}

// ---- locker drawer
function renderDrawer() {
  const grid = $("packGrid");
  grid.innerHTML = "";
  const l = state.locker;
  for (const p of PACKS) {
    const owned = l.owned.includes(p.id) || (p.id !== "spire-all-access" && l.owned.includes("spire-all-access"));
    const div = document.createElement("div");
    div.className = "pack" + (owned ? " owned" : "");
    const themeId = p.id === "spire-all-access" ? null : p.id;
    const sw = themeId ? THEMES[themeId].tiles.map((t) => '<i style="background:' + t.fill + '"></i>').join("")
      : Object.values(THEMES).flatMap((t) => t.tiles.slice(0, 2)).map((t) => '<i style="background:' + t.fill + '"></i>').join("");
    div.innerHTML = "<h3>" + p.name.toUpperCase() + '</h3><div class="swatches">' + sw + '</div><div class="price">' + (p.priceUsd === 0 ? "FREE" : "$" + p.priceUsd.toFixed(2) + (p.shardCost ? " · or " + p.shardCost : " · store bundle") + " ◆") + "</div>";
    const btn = document.createElement("button");
    if (owned) {
      if (p.id === "spire-all-access") { btn.textContent = "OWNED"; btn.disabled = true; }
      else {
        const equipped = l.equipped.theme === p.id;
        btn.textContent = equipped ? "EQUIPPED" : "EQUIP";
        btn.disabled = equipped;
        btn.addEventListener("click", () => {
          for (const slot of ["theme", "trail", "badge"]) state.locker = equip(state.locker, slot, p.id).locker;
          state.locker = saveLocker(store, state.locker);
          chime(3);
          renderDrawer(); renderHud();
        });
      }
    } else {
      btn.textContent = !p.shardCost ? "STORE BUNDLE" : l.shards >= p.shardCost ? "UNLOCK · " + p.shardCost + " ◆" : "NEED " + p.shardCost + " ◆";
      btn.disabled = !p.shardCost || l.shards < p.shardCost;
      btn.addEventListener("click", () => {
        const r = unlockWithShards(state.locker, p.id);
        if (r.ok) { state.locker = saveLocker(store, r.locker); chime(5); }
        renderDrawer(); renderHud();
      });
    }
    div.appendChild(btn);
    grid.appendChild(div);
  }
  const rows = $("equipRows");
  rows.innerHTML = "";
  const oc = ownedCosmetics(l);
  const slots = [["theme", THEMES, oc.themes], ["trail", TRAILS, oc.trails], ["badge", BADGES, oc.badges]];
  for (const [slot, table, ownedSet] of slots) {
    const row = document.createElement("div");
    row.className = "equip-row";
    row.innerHTML = '<span class="k">' + slot.toUpperCase() + "</span>";
    for (const [id, item] of Object.entries(table)) {
      const chip = document.createElement("button");
      chip.className = "chip" + (l.equipped[slot] === id ? " on" : "");
      chip.textContent = item.name;
      chip.disabled = !ownedSet.has(id);
      chip.addEventListener("click", () => { state.locker = saveLocker(store, equip(state.locker, slot, id).locker); renderDrawer(); renderHud(); });
      row.appendChild(chip);
    }
    rows.appendChild(row);
  }
  $("drawerShards").textContent = l.shards;
}

// ---- wiring
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => loadMode(b.dataset.mode)));
$("startBtn").addEventListener("click", startRun);
$("nextBtn").addEventListener("click", () => { state.boardId = Math.min(6, state.boardId + 1); loadMode("campaign"); });
$("shareBtn").addEventListener("click", async () => {
  const text = $("shareCard").textContent;
  try { await navigator.clipboard.writeText(text); $("shareBtn").textContent = "COPIED"; setTimeout(() => { $("shareBtn").textContent = "COPY SHARE CARD"; }, 1200); } catch { $("shareBtn").textContent = "SELECT & COPY"; }
});
$("mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("mute").setAttribute("aria-pressed", String(m));
});
if (audio.isMuted()) { $("mute").textContent = "SOUND OFF"; $("mute").setAttribute("aria-pressed", "true"); }
$("lockerBtn").addEventListener("click", () => { renderDrawer(); $("drawer").hidden = false; });
$("drawerClose").addEventListener("click", () => { $("drawer").hidden = true; });
$("drawer").addEventListener("click", (e) => { if (e.target === $("drawer")) $("drawer").hidden = true; });
window.addEventListener("storage", (e) => { if (e.key === "spire_locker_v1") { state.locker = loadLocker(store); renderHud(); } });

async function syncServer() {
  try {
    const res = await fetch("./api/state");
    if (!res.ok) return;
    const j = await res.json();
    state.online = true;
    state.revision = j.revision;
    for (const lvl of j.levels || []) {
      const m = /^campaign:(\d+)$/.exec(lvl.levelId);
      if (m) state.progress.boards[m[1]] = Math.max(state.progress.boards[m[1]] || 0, lvl.stars);
    }
    renderBoardList();
  } catch {}
}

// Debug/QA hook
window.__SPIREMATCH__ = {
  state,
  loadMode,
  startRun,
  hint() { return listMoves(state.game)[0] || null; },
  playMoves(n = 3) {
    if (state.phase === "ready") startRun();
    let played = 0;
    const step = () => {
      if (played >= n || state.phase === "over") return;
      if (state.phase !== "playing") { setTimeout(step, 80); return; }
      const mv = listMoves(state.game);
      if (!mv.length) return;
      // pick a move with best immediate gain
      let best = mv[0], bestScore = -1;
      for (const [a, b] of mv) {
        const clone = { ...state.game, grid: state.game.grid.slice(), events: [] };
        const r = trySwap(clone, a, b);
        if (r.gained > bestScore) { bestScore = r.gained; best = [a, b]; }
      }
      attemptSwap(best[0], best[1]);
      played++;
      setTimeout(step, 700);
    };
    step();
  },
  setLocker(raw) { state.locker = saveLocker(store, normalizeLocker(raw)); renderHud(); },
  openLocker() { renderDrawer(); $("drawer").hidden = false; }
};

loadMode("campaign");
syncServer();
requestAnimationFrame(frame);

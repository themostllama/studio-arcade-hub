// KombatDojo client — woodblock renderer, 2-button input, fixed-tick simulation.
import { createAudioEngine } from "./vendor/audio.mjs";
import * as D from "./shared/dojo.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("stage");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "kombatdojo_muted", masterGain: 0.55 });
audio.attachAutoUnlock?.();

const SHOJI = "#f4efe6";
const INK = "#15171a";
const CRIMSON = "#d92638";
const GOLD = "#eab308";
const WOOD = "#6b4a2e";

const state = {
  mode: "campaign",
  scrollId: 1,
  scroll: null,
  battle: null,
  log: [],
  phase: "menu", // menu | fight | pause | result
  revision: 0,
  boot: null,
  unlocked: 1,
  acc: 0,
  last: 0,
  fx: [],
  arcs: [],
  callouts: [],
  shake: 0,
  flashRed: 0,
  submitted: false,
  shareCard: null,
  today: D.utcDateKey()
};

// ------------------------------------------------------------ persistence helpers
async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function refreshState() {
  try {
    const { data } = await api("./api/state");
    if (data && typeof data.revision === "number") {
      state.boot = data;
      state.revision = data.revision;
      if (data.today) state.today = data.today;
    }
  } catch {
    // offline: local progress
    try {
      const local = JSON.parse(localStorage.getItem("kombatdojo_local") || "{}");
      state.boot = { levels: local.levels || [], leaderboard: local.leaderboard || [], streak: { current: 0 }, dailyRuns: [] };
    } catch { state.boot = { levels: [], leaderboard: [], streak: { current: 0 } }; }
  }
  computeUnlocked();
  renderPanels();
}

function computeUnlocked() {
  const levels = state.boot?.levels || [];
  let u = 1;
  for (let i = 1; i <= 6; i++) {
    const lp = levels.find((l) => l.levelId === "scroll-" + i);
    if (lp && lp.stars > 0) u = Math.min(6, i + 1);
    else break;
  }
  state.unlocked = u;
}

function starsFor(id) {
  const lp = (state.boot?.levels || []).find((l) => l.levelId === "scroll-" + id);
  return lp ? lp.stars : 0;
}

// ------------------------------------------------------------ UI
function renderPanels() {
  const list = $("scroll-list");
  list.innerHTML = "";
  for (const s of D.CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const locked = s.id > state.unlocked;
    b.className = "scroll-item" + (s.id === state.scrollId && state.mode === "campaign" ? " active" : "") + (locked ? " locked" : "");
    const st = starsFor(s.id);
    b.innerHTML = '<span class="k">' + s.kanji + '</span><span class="n">' + s.num + " · " + s.name + '</span><span class="s">' + (locked ? "封" : "★".repeat(st) + "☆".repeat(3 - st)) + "</span>";
    b.addEventListener("click", () => { if (locked) return; state.scrollId = s.id; loadScroll(); });
    li.appendChild(b);
    list.appendChild(li);
  }
  $("daily-date").textContent = state.today;
  const board = $("board");
  const lb = state.boot?.leaderboard || [];
  board.innerHTML = lb.length ? lb.slice(0, 6).map((e) => "<li>" + escapeHtml(e.playerName || "DISCIPLE") + " · " + e.score + "</li>").join("") : '<li class="empty">No runs recorded yet.</li>';
  const streak = state.boot?.streak?.current ?? state.boot?.streak ?? 0;
  $("streak-pill").textContent = "STREAK " + (typeof streak === "number" ? streak : 0);
  $("campaign-panel").classList.toggle("hidden", state.mode !== "campaign");
  $("daily-panel").classList.toggle("hidden", state.mode !== "daily");
  $("endless-panel").classList.toggle("hidden", state.mode !== "endless");
  document.querySelectorAll(".mode").forEach((m) => m.classList.toggle("active", m.dataset.mode === state.mode));
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

function loadScroll() {
  const opts = state.mode === "campaign" ? { mode: "campaign", id: state.scrollId } : state.mode === "daily" ? { mode: "daily", date: state.today } : { mode: "endless", seed: "survival" };
  state.scroll = D.resolveScroll(opts);
  state.battle = D.createBattle(state.scroll);
  state.log = [];
  state.phase = "menu";
  state.fx = []; state.arcs = []; state.callouts = [];
  state.submitted = false;
  const sc = state.scroll;
  $("scroll-name").textContent = sc.mode === "campaign" ? "SCROLL " + D.CAMPAIGN[sc.id - 1].num + " · " + sc.name.toUpperCase() : sc.name.toUpperCase();
  showOverlay(sc.kanji, sc.name, sc.brief, "BEGIN KATA");
  renderPanels();
  updateHud();
}

function showOverlay(kanji, title, brief, btn) {
  $("ov-kanji").textContent = kanji;
  $("ov-title").textContent = title;
  $("ov-brief").textContent = brief;
  $("btn-start").textContent = btn;
  $("overlay").classList.remove("hidden");
}
function hideOverlay() { $("overlay").classList.add("hidden"); }

function startFight() {
  if (state.phase === "result" || state.phase === "menu") {
    state.battle = D.createBattle(state.scroll);
    state.log = [];
    state.submitted = false;
    state.fx = []; state.arcs = []; state.callouts = [];
  }
  state.phase = "fight";
  hideOverlay();
  audio.unlock?.();
}

function updateHud() {
  const b = state.battle;
  if (!b) return;
  $("stat-score").textContent = Math.round(b.score).toLocaleString("en-US");
  $("stat-chain").textContent = String(b.bestChain);
  $("stat-lives").textContent = "●".repeat(b.lives) + "○".repeat(Math.max(0, D.LIVES - b.lives));
  $("stat-counters").textContent = String(b.counters);
  $("stat-finishers").textContent = String(b.finishers);
  $("stat-time").textContent = (b.tick / D.TICK_HZ).toFixed(1) + "s";
  $("chain-pill").textContent = "CHAIN " + b.chain;
  $("mult-pill").textContent = "×" + b.mult;
  const total = b.scroll.endless ? "∞" : b.scroll.waves.length;
  $("wave-label").textContent = "WAVE " + Math.min(b.waveIndex + 1, b.scroll.endless ? 999 : b.scroll.waves.length) + " / " + total;
  const s = D.scoreBattle(b);
  $("star-row").textContent = b.status === "won" ? "★".repeat(s.stars) + "☆".repeat(3 - s.stars) : "☆☆☆";
}

// ------------------------------------------------------------ input
const pending = [];
function strike(side) {
  audio.unlock?.();
  if (state.phase === "menu" || state.phase === "result") { startFight(); }
  if (state.phase !== "fight") return;
  pending.push(side);
  const btn = side < 0 ? $("btn-left") : $("btn-right");
  btn.classList.add("pressed");
  setTimeout(() => btn.classList.remove("pressed"), 90);
}

window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === "a" || e.key === "ArrowLeft") { e.preventDefault(); strike(-1); }
  else if (k === "d" || e.key === "ArrowRight") { e.preventDefault(); strike(1); }
  else if (k === "p" || e.key === "Escape") togglePause();
  else if (e.key === "Enter" && state.phase !== "fight") startFight();
});
for (const [id, side] of [["btn-left", -1], ["btn-right", 1]]) {
  $(id).addEventListener("pointerdown", (e) => { e.preventDefault(); strike(side); });
}
canvas.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  strike(e.clientX - r.left < r.width / 2 ? -1 : 1);
});
function togglePause() {
  if (state.phase === "fight") { state.phase = "pause"; showOverlay("止", "Paused", "Breathe. The school waits.", "RESUME"); }
  else if (state.phase === "pause") { state.phase = "fight"; hideOverlay(); }
}
$("btn-start").addEventListener("click", () => { if (state.phase === "pause") togglePause(); else startFight(); });
document.querySelectorAll(".mode").forEach((m) => m.addEventListener("click", () => { state.mode = m.dataset.mode; loadScroll(); }));
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(!!muted));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => ($("btn-share").textContent = "COPY KATA CARD"), 1200); } catch { /* clipboard unavailable */ }
});

// ------------------------------------------------------------ effects
function handleEvents(b) {
  for (const ev of b.events) {
    if (ev.tick !== b.tick) continue;
    const side = ev.side || 1;
    if (ev.kind === "kill" || ev.kind === "finisher" || ev.kind === "crack") {
      const x = side * (ev.dist || 90);
      state.arcs.push({ side, life: ev.kind === "finisher" ? 26 : 16, max: ev.kind === "finisher" ? 26 : 16, big: ev.kind === "finisher", dist: ev.dist || 90 });
      const n = ev.kind === "finisher" ? 26 : 12;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 1.5 + Math.random() * (ev.kind === "finisher" ? 7 : 4);
        state.fx.push({ x, y: -50 - Math.random() * 30, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.5, life: 24 + Math.random() * 18, r: 2 + Math.random() * (ev.kind === "finisher" ? 6 : 3.5), c: Math.random() < 0.35 ? CRIMSON : INK });
      }
      if (ev.kind === "finisher") { state.callouts = state.callouts.filter((c) => !c.finisher); state.callouts.push({ text: ev.type === "master" ? "MASTER FELLED" : "会心 · FINISHER", life: 50, side, finisher: true }); audio.play("drop-d-pluck", { step: 5 }); }
      else if (ev.kind === "crack") { state.callouts.push({ text: "ARMOR CRACK", life: 26, side, small: true }); audio.play("hardware-click", { step: 2 }); }
      else audio.play("pentatonic-marimba", { step: b.chain % 5 });
    } else if (ev.kind === "flawless") {
      state.callouts.push({ text: "FLAWLESS CHAIN ×" + ev.chain, life: 60, side: 0 });
      audio.play("synth-chime", { step: 4 });
    } else if (ev.kind === "whiff") {
      state.callouts.push({ text: "WHIFF", life: 24, side, small: true });
      audio.play("hardware-click", { step: 0, pitchShift: 0.6 });
    } else if (ev.kind === "block") {
      state.callouts.push({ text: "BLOCKED · WAIT FOR OPEN", life: 36, side, small: true });
      audio.play("alarm-buzz", { step: 1, pitchShift: 1.4 });
    } else if (ev.kind === "hurt") {
      state.flashRed = 14;
      state.callouts.push({ text: "STRUCK", life: 36, side });
      audio.play("alarm-buzz", { step: 0 });
    } else if (ev.kind === "wave") {
      state.callouts.push({ text: "WAVE " + ev.wave + " CLEAR", life: 60, side: 0 });
    }
  }
}

async function finishRun() {
  if (state.submitted) return;
  state.submitted = true;
  const b = state.battle;
  const s = D.scoreBattle(b);
  state.phase = "result";
  if (b.status === "won") {
    showOverlay(b.flawless ? "完" : state.scroll.kanji, b.flawless ? "Flawless Kata" : "Scroll Complete", "Score " + s.score.toLocaleString("en-US") + " · " + "★".repeat(s.stars) + "☆".repeat(3 - s.stars) + " · best chain " + s.bestChain, state.mode === "campaign" && state.scrollId < 6 ? "NEXT SCROLL" : "FIGHT AGAIN");
  } else {
    showOverlay("敗", "The School Prevails", "Score " + s.score.toLocaleString("en-US") + " · waves cleared " + s.wavesCleared + " · best chain " + s.bestChain, "RETRY");
  }
  if (b.status === "won" && state.mode === "campaign" && state.scrollId < 6) {
    $("btn-start").onclick = () => { $("btn-start").onclick = null; state.scrollId++; state.unlocked = Math.max(state.unlocked, state.scrollId); loadScroll(); startFight(); };
  } else {
    $("btn-start").onclick = null;
  }
  const body = { expectedRevision: state.revision, mode: state.mode, scrollId: state.scrollId, date: state.today, seed: "survival", inputs: state.log };
  try {
    let r = await api("./api/run/submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 409) {
      state.revision = r.data.currentRevision ?? state.revision;
      r = await api("./api/run/submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, expectedRevision: state.revision }) });
    }
    if (r.data && typeof r.data.revision === "number") state.revision = r.data.revision;
    if (r.data?.state) { state.boot = { ...state.boot, ...r.data.state }; }
    if (r.data?.shareCard) { state.shareCard = r.data.shareCard; $("share-card").textContent = r.data.shareCard; }
    else if (state.mode === "daily") { state.shareCard = D.buildShareCard(state.today, s); $("share-card").textContent = state.shareCard; }
  } catch {
    try {
      const local = JSON.parse(localStorage.getItem("kombatdojo_local") || "{}");
      local.levels = local.levels || [];
      if (state.mode === "campaign" && s.won) {
        const ex = local.levels.find((l) => l.levelId === state.scroll.key);
        if (ex) { ex.stars = Math.max(ex.stars, s.stars); ex.bestScore = Math.max(ex.bestScore, s.score); }
        else local.levels.push({ levelId: state.scroll.key, stars: s.stars, bestScore: s.score });
      }
      localStorage.setItem("kombatdojo_local", JSON.stringify(local));
      state.boot = { ...(state.boot || {}), levels: local.levels };
    } catch { /* ignore */ }
    if (state.mode === "daily") { state.shareCard = D.buildShareCard(state.today, s); $("share-card").textContent = state.shareCard; }
  }
  computeUnlocked();
  renderPanels();
  updateHud();
}

// ------------------------------------------------------------ simulation loop
function tick() {
  const b = state.battle;
  const ins = pending.splice(0, pending.length);
  for (const s of ins) state.log.push([b.tick + 1, s]);
  D.stepBattle(b, ins);
  handleEvents(b);
  if (b.shake > state.shake) state.shake = b.shake;
  if (b.status !== "fighting") finishRun();
}

function frame(ts) {
  if (!state.last) state.last = ts;
  let dt = Math.min(100, ts - state.last);
  state.last = ts;
  if (state.phase === "fight" && state.battle) {
    state.acc += dt;
    const stepMs = 1000 / D.TICK_HZ;
    let guard = 0;
    while (state.acc >= stepMs && guard++ < 8) {
      state.acc -= stepMs;
      if (state.phase !== "fight") break;
      tick();
    }
  } else {
    pending.length = 0;
  }
  draw();
  updateHud();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------ rendering
function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(300, Math.round(rect.width * dpr));
  const h = Math.max(200, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}
window.addEventListener("resize", resize);

function drawFighter(x, y, s, o) {
  // o: { facing, pose (0..1 strike), type, guard, flash, gold, crouch }
  const f = o.facing;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const ink = o.flash ? CRIMSON : INK;
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const crouch = o.crouch ? 6 : 0;
  // legs — wide horse stance
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(-4, -34 + crouch); ctx.lineTo(-20, -16); ctx.lineTo(-24, 0);
  ctx.moveTo(4, -34 + crouch); ctx.lineTo(18, -17); ctx.lineTo(26, 0);
  ctx.stroke();
  // back foot cloth
  // robe / torso
  ctx.beginPath();
  ctx.moveTo(-11, -66 + crouch);
  ctx.lineTo(11, -66 + crouch);
  ctx.lineTo(17, -30 + crouch);
  ctx.lineTo(-18, -30 + crouch);
  ctx.closePath();
  ctx.fill();
  // belt
  ctx.fillStyle = o.gold ? GOLD : o.type === "armored" ? "#8b8f96" : o.type === "blade" ? CRIMSON : "#e9e0d0";
  ctx.fillRect(-17, -40 + crouch, 34, 6);
  if (o.gold) { ctx.fillStyle = GOLD; ctx.fillRect(-4, -34 + crouch, 8, 12); }
  ctx.fillStyle = ink;
  // head
  ctx.beginPath(); ctx.arc(f * 1, -76 + crouch, 9, 0, Math.PI * 2); ctx.fill();
  // topknot
  ctx.beginPath(); ctx.arc(-f * 4, -86 + crouch, 4, 0, Math.PI * 2); ctx.fill();
  // headband tails
  ctx.strokeStyle = o.gold ? GOLD : CRIMSON;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-f * 7, -79 + crouch); ctx.quadraticCurveTo(-f * 18, -76 + crouch, -f * 24, -68 + crouch + Math.sin(performance.now() / 160) * 2); ctx.stroke();
  ctx.strokeStyle = ink;
  // arms
  ctx.lineWidth = 7;
  const p = o.pose || 0;
  ctx.beginPath();
  if (p > 0) {
    // extended punch toward facing
    ctx.moveTo(f * 6, -60 + crouch); ctx.lineTo(f * (22 + 20 * p), -58 + crouch);
    ctx.moveTo(-f * 6, -58 + crouch); ctx.lineTo(-f * 14, -46 + crouch);
  } else if (o.guard) {
    // raised blade guard
    ctx.moveTo(f * 6, -60 + crouch); ctx.lineTo(f * 14, -78 + crouch);
    ctx.moveTo(-f * 6, -60 + crouch); ctx.lineTo(f * 10, -72 + crouch);
  } else {
    // ready stance
    ctx.moveTo(f * 6, -60 + crouch); ctx.lineTo(f * 20, -52 + crouch); ctx.lineTo(f * 24, -62 + crouch);
    ctx.moveTo(-f * 6, -60 + crouch); ctx.lineTo(-f * 4, -44 + crouch);
  }
  ctx.stroke();
  // fists
  if (p > 0) { ctx.beginPath(); ctx.arc(f * (24 + 20 * p), -58 + crouch, 5, 0, Math.PI * 2); ctx.fill(); }
  // equipment
  if (o.type === "armored") {
    ctx.fillStyle = "#8b8f96";
    ctx.fillRect(-20, -68 + crouch, 9, 8);
    ctx.fillRect(11, -68 + crouch, 9, 8);
    ctx.fillStyle = "#c9ccd1";
    ctx.fillRect(-8, -60 + crouch, 16, 3);
    // kabuto helmet
    ctx.fillStyle = "#6d7178";
    ctx.beginPath(); ctx.arc(f * 1, -79 + crouch, 10, Math.PI, 0); ctx.fill();
  }
  if (o.type === "blade") {
    ctx.strokeStyle = o.guard ? "#d7dbe0" : CRIMSON;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    if (o.guard) { ctx.moveTo(f * 14, -78 + crouch); ctx.lineTo(f * 6, -112 + crouch); }
    else { ctx.moveTo(f * 16, -64 + crouch); ctx.lineTo(f * 58, -70 + crouch); }
    ctx.stroke();
    // hilt
    ctx.strokeStyle = GOLD; ctx.lineWidth = 4;
    ctx.beginPath();
    if (o.guard) { ctx.moveTo(f * 11, -74 + crouch); ctx.lineTo(f * 17, -82 + crouch); }
    else { ctx.moveTo(f * 12, -60 + crouch); ctx.lineTo(f * 18, -68 + crouch); }
    ctx.stroke();
  }
  if (o.type === "master") {
    ctx.strokeStyle = GOLD; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-f * 12, -70 + crouch); ctx.lineTo(-f * 30, -20); ctx.stroke();
  }
  ctx.restore();
}

function drawBackground(W, H, horizon) {
  // shoji paper
  ctx.fillStyle = SHOJI;
  ctx.fillRect(0, 0, W, H);
  // red sun disc
  ctx.fillStyle = "rgba(217,38,56,0.88)";
  ctx.beginPath(); ctx.arc(W * 0.5, horizon - H * 0.27, H * 0.19, 0, Math.PI * 2); ctx.fill();
  // sun brush texture lines
  ctx.strokeStyle = "rgba(156,21,38,0.35)"; ctx.lineWidth = 1;
  for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(W * 0.5 - H * 0.17, horizon - H * 0.27 + i * H * 0.045); ctx.lineTo(W * 0.5 + H * 0.17, horizon - H * 0.27 + i * H * 0.045); ctx.stroke(); }
  // distant ink mountains
  ctx.fillStyle = "rgba(21,23,26,0.16)";
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  ctx.lineTo(W * 0.12, horizon - H * 0.16); ctx.lineTo(W * 0.2, horizon - H * 0.08); ctx.lineTo(W * 0.31, horizon - H * 0.2);
  ctx.lineTo(W * 0.42, horizon - H * 0.05); ctx.lineTo(W * 0.62, horizon - H * 0.07); ctx.lineTo(W * 0.74, horizon - H * 0.19);
  ctx.lineTo(W * 0.86, horizon - H * 0.09); ctx.lineTo(W, horizon - H * 0.14); ctx.lineTo(W, horizon); ctx.closePath(); ctx.fill();
  // dojo pillars
  ctx.fillStyle = WOOD;
  ctx.fillRect(W * 0.035, H * 0.06, W * 0.028, horizon - H * 0.06);
  ctx.fillRect(W * 0.937, H * 0.06, W * 0.028, horizon - H * 0.06);
  // top beam
  ctx.fillStyle = INK;
  ctx.fillRect(0, H * 0.035, W, H * 0.035);
  ctx.fillStyle = CRIMSON;
  ctx.fillRect(0, H * 0.07, W, H * 0.008);
  // hanging lanterns
  for (const lx of [0.16, 0.84]) {
    const x = W * lx;
    ctx.strokeStyle = INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, H * 0.07); ctx.lineTo(x, H * 0.12); ctx.stroke();
    ctx.fillStyle = CRIMSON;
    ctx.beginPath(); ctx.ellipse(x, H * 0.17, W * 0.022, H * 0.05, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
    for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(x - W * 0.02, H * 0.17 + k * H * 0.022); ctx.lineTo(x + W * 0.02, H * 0.17 + k * H * 0.022); ctx.stroke(); }
    ctx.fillStyle = INK; ctx.fillRect(x - W * 0.012, H * 0.115, W * 0.024, H * 0.012);
  }
  // vertical banner with calligraphy strokes
  ctx.fillStyle = SHOJI;
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  ctx.fillRect(W * 0.47, H * 0.085, W * 0.06, H * 0.2);
  ctx.strokeRect(W * 0.47, H * 0.085, W * 0.06, H * 0.2);
  ctx.fillStyle = INK;
  ctx.font = "bold " + Math.round(H * 0.055) + "px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
  ctx.textAlign = "center";
  ctx.fillText("武", W * 0.5, H * 0.16);
  ctx.fillText("道", W * 0.5, H * 0.225);
  // floor
  ctx.fillStyle = "#dccfb8";
  ctx.fillRect(0, horizon, W, H - horizon);
  ctx.strokeStyle = "rgba(107,74,46,0.55)"; ctx.lineWidth = 1.5;
  for (let i = 1; i < 6; i++) {
    const y = horizon + (H - horizon) * (i / 6) ** 1.4;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(107,74,46,0.35)";
  for (let i = -6; i <= 6; i++) {
    ctx.beginPath(); ctx.moveTo(W / 2 + i * W * 0.06, horizon); ctx.lineTo(W / 2 + i * W * 0.14, H); ctx.stroke();
  }
  ctx.strokeStyle = INK; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, horizon); ctx.lineTo(W, horizon); ctx.stroke();
}

function draw() {
  resize();
  const W = canvas.width, H = canvas.height;
  const b = state.battle;
  const horizon = H * 0.66;
  const cx = W / 2;
  const unit = (W * 0.46) / D.SPAWN_DIST;
  const figScale = Math.min(W / 960, H / 540) * 1.25 * (W < 700 ? 1.25 : 1);
  ctx.save();
  if (state.shake > 0) {
    ctx.translate((Math.random() - 0.5) * state.shake * 1.4, (Math.random() - 0.5) * state.shake * 1.2);
    state.shake *= 0.86;
    if (state.shake < 0.4) state.shake = 0;
  }
  drawBackground(W, H, horizon);

  const groundY = horizon + (H - horizon) * 0.55;
  if (b) {
    const slow = b.slowmo > 0;
    // strike range rings on the floor
    for (const side of [-1, 1]) {
      const inner = cx + side * D.INNER * unit;
      const outer = cx + side * D.WEAPON_OUTER * unit;
      ctx.fillStyle = "rgba(217,38,56,0.10)";
      ctx.beginPath();
      ctx.ellipse((inner + outer) / 2, groundY + 6, Math.abs(outer - inner) / 2, 12 * figScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(217,38,56,0.75)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.ellipse((inner + outer) / 2, groundY + 6, Math.abs(outer - inner) / 2, 12 * figScale, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    // enemies (far first)
    const enemies = [...b.enemies].sort((p, q) => q.dist - p.dist);
    for (const e of enemies) {
      const x = cx + e.side * e.dist * unit;
      const scale = figScale * (e.type === "master" ? 1.22 : 1);
      const guard = e.type === "blade" && D.bladeStance(e, b.tick) === "guard";
      const inRange = e.dist <= D.strikeOuter(e) && e.dist > D.lethalDist(e) - 6;
      // shadow
      ctx.fillStyle = "rgba(21,23,26,0.22)";
      ctx.beginPath(); ctx.ellipse(x, groundY + 4, 30 * scale, 6 * scale, 0, 0, Math.PI * 2); ctx.fill();
      const bob = e.stagger > 0 ? 0 : Math.abs(Math.sin((b.tick + e.id * 7) / 6)) * 3;
      drawFighter(x, groundY - bob, scale, { facing: -e.side, type: e.type, guard, flash: e.flash > 0, gold: e.type === "master", crouch: e.stagger > 0, pose: 0 });
      // hp pips
      if (e.maxHp > 1) {
        for (let i = 0; i < e.maxHp; i++) {
          ctx.fillStyle = i < e.hp ? (e.type === "master" ? GOLD : "#c9ccd1") : "rgba(21,23,26,0.18)";
          ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
          const px = x - (e.maxHp * 12 * scale) / 2 + i * 12 * scale;
          ctx.fillRect(px, groundY - 118 * scale, 9 * scale, 6 * scale);
          ctx.strokeRect(px, groundY - 118 * scale, 9 * scale, 6 * scale);
        }
      }
      // range / stance cue
      if (inRange) {
        const cueY = groundY - 126 * scale;
        ctx.textAlign = "center";
        if (e.type === "blade" && guard) {
          ctx.fillStyle = INK;
          ctx.font = "bold " + Math.round(13 * scale) + "px Georgia, serif";
          ctx.fillText("守 GUARD", x, cueY - (e.maxHp > 1 ? 10 : 0));
        } else {
          ctx.fillStyle = CRIMSON;
          ctx.beginPath();
          const cy = cueY - (e.maxHp > 1 ? 12 : 0);
          ctx.moveTo(x, cy + 10 * scale); ctx.lineTo(x - 9 * scale, cy - 4 * scale); ctx.lineTo(x + 9 * scale, cy - 4 * scale); ctx.closePath(); ctx.fill();
          if (e.type === "blade") { ctx.font = "bold " + Math.round(12 * scale) + "px Georgia, serif"; ctx.fillText("OPEN", x, cy - 8 * scale); }
        }
      }
    }
    // player
    ctx.fillStyle = "rgba(21,23,26,0.25)";
    ctx.beginPath(); ctx.ellipse(cx, groundY + 4, 34 * figScale, 7 * figScale, 0, 0, Math.PI * 2); ctx.fill();
    if (b.invuln > 0 && Math.floor(b.tick / 4) % 2 === 0) ctx.globalAlpha = 0.45;
    drawFighter(cx, groundY, figScale * 1.08, { facing: b.poseSide, pose: b.pose > 0 ? b.pose / 10 : 0, gold: true, type: "hero" });
    ctx.globalAlpha = 1;

    // strike arcs
    for (const a of state.arcs) {
      const t = 1 - a.life / a.max;
      const reach = a.dist * unit;
      ctx.strokeStyle = CRIMSON;
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.lineWidth = (a.big ? 12 : 7) * figScale * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(cx, groundY - 58 * figScale, Math.max(40, reach * 0.95), a.side > 0 ? -0.9 : Math.PI - 0.55, a.side > 0 ? 0.55 : Math.PI + 0.9);
      ctx.stroke();
      if (a.big) {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3 * figScale;
        ctx.beginPath();
        ctx.arc(cx, groundY - 58 * figScale, Math.max(40, reach * 0.95) + 14 * figScale, a.side > 0 ? -0.7 : Math.PI - 0.4, a.side > 0 ? 0.4 : Math.PI + 0.7);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      a.life -= slow ? 0.35 : 1;
    }
    state.arcs = state.arcs.filter((a) => a.life > 0);

    // ink particles
    for (const p of state.fx) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 20));
      ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(cx + p.x * unit / unit, groundY + p.y, p.r * figScale, 0, Math.PI * 2); ctx.fill();
      p.x += p.vx * (slow ? 0.3 : 1); p.y += p.vy * (slow ? 0.3 : 1); p.vy += 0.25 * (slow ? 0.3 : 1);
      p.life -= slow ? 0.4 : 1;
    }
    ctx.globalAlpha = 1;
    state.fx = state.fx.filter((p) => p.life > 0);

    // callouts: stack per side in the open sky bands beside the sun, never overlapping
    ctx.textAlign = "center";
    const slot = { "-1": 0, "0": 0, "1": 0 };
    for (const c of state.callouts) {
      const alpha = Math.min(1, c.life / 15);
      ctx.globalAlpha = alpha;
      const size = (c.small ? 15 : 26) * Math.max(0.72, figScale);
      ctx.font = "bold " + Math.round(size) + "px 'Hiragino Mincho ProN', Georgia, serif";
      const half = Math.max(ctx.measureText(c.text).width, c.text.length * size * 0.62) / 2;
      let x = cx + c.side * W * 0.29;
      x = Math.max(half + W * 0.06, Math.min(W - half - W * 0.06, x));
      const k = String(c.side);
      const y = H * 0.33 + slot[k] * H * 0.065 - (60 - c.life) * 0.12;
      slot[k]++;
      ctx.lineWidth = 6; ctx.strokeStyle = SHOJI;
      ctx.strokeText(c.text, x, y);
      ctx.fillStyle = c.small ? INK : CRIMSON;
      ctx.fillText(c.text, x, y);
      c.life--;
    }
    ctx.globalAlpha = 1;
    state.callouts = state.callouts.filter((c) => c.life > 0);

    // slow-mo finisher frame: ink speed lines + letterbox
    if (slow) {
      ctx.fillStyle = "rgba(21,23,26,0.82)";
      ctx.fillRect(0, 0, W, H * 0.06);
      ctx.fillRect(0, H * 0.94, W, H * 0.06);
      ctx.strokeStyle = "rgba(21,23,26,0.25)"; ctx.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        const y = (i / 14) * H;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W * 0.08, y + 4); ctx.moveTo(W, y); ctx.lineTo(W * 0.92, y + 4); ctx.stroke();
      }
    }
    // canvas HUD lives inside the black top beam so it never collides with lanterns or the banner
    ctx.textAlign = "left";
    ctx.fillStyle = SHOJI;
    ctx.font = "bold " + Math.round(H * 0.03) + "px ui-monospace, Menlo, monospace";
    ctx.fillText(String(Math.round(b.score)).padStart(6, "0"), W * 0.02, H * 0.061);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ff5a6a";
    ctx.fillText("●".repeat(b.lives) + "○".repeat(Math.max(0, 3 - b.lives)), W * 0.98, H * 0.061);
    if (b.chain >= 2) {
      ctx.textAlign = "center";
      ctx.fillStyle = INK;
      ctx.font = "bold " + Math.round(H * 0.07) + "px Georgia, serif";
      ctx.fillText(b.chain + " HIT", cx, H * 0.955);
      ctx.fillStyle = GOLD;
      ctx.font = "bold " + Math.round(H * 0.034) + "px Georgia, serif";
      ctx.textAlign = "left";
      ctx.fillText("×" + b.mult, cx + W * 0.075, H * 0.955);
    }
  }
  if (state.flashRed > 0) {
    ctx.fillStyle = "rgba(217,38,56," + (state.flashRed / 40) + ")";
    ctx.fillRect(0, 0, W, H);
    state.flashRed--;
  }
  // woodblock border seal
  ctx.fillStyle = CRIMSON;
  ctx.fillRect(W - H * 0.1, H - H * 0.12, H * 0.06, H * 0.06);
  ctx.fillStyle = SHOJI;
  ctx.font = "bold " + Math.round(H * 0.04) + "px serif";
  ctx.textAlign = "center";
  ctx.fillText("拳", W - H * 0.07, H - H * 0.075);
  ctx.restore();
}

// ------------------------------------------------------------ hooks
function metrics() {
  const b = state.battle;
  return {
    mode: state.mode,
    phase: state.phase,
    status: b?.status,
    tick: b?.tick,
    enemies: b?.enemies.length,
    score: b?.score,
    chain: b?.chain,
    lives: b?.lives,
    scroll: state.scroll?.key,
    overflow: document.documentElement.scrollWidth > window.innerWidth
  };
}
window.__KOMBAT__ = {
  state,
  metrics,
  start: startFight,
  strike,
  step(n = 1) { for (let i = 0; i < n; i++) if (state.battle && state.battle.status === "fighting") tick(); draw(); },
  botStep(n = 1) {
    for (let i = 0; i < n; i++) {
      const b = state.battle;
      if (!b || b.status !== "fighting") break;
      pending.push(...D.botInputsForTick(b));
      tick();
    }
    draw();
    return metrics();
  },
  pose() {
    // stage a lively mid-fight tableau for captures
    startFight();
    const b = state.battle;
    let guard = 0;
    while (b.status === "fighting" && guard++ < 4000) {
      const inRange = b.enemies.filter((e) => e.dist <= D.strikeOuter(e) + 30 && e.dist > D.lethalDist(e));
      if (b.chain >= 6 && inRange.length >= 1 && b.enemies.length >= 3) break;
      pending.push(...D.botInputsForTick(b));
      tick();
    }
    state.phase = "fight";
    b.slowmo = Math.max(b.slowmo, 20);
    if (!state.arcs.length) state.arcs.push({ side: b.poseSide || 1, life: 18, max: 26, big: true, dist: 110 });
    draw();
    return metrics();
  }
};
window.__FORGE_SMOKE__ = () => {
  const b = D.createBattle(D.resolveScroll({ mode: "campaign", id: 1 }));
  for (let i = 0; i < 120; i++) D.stepBattle(b, []);
  return { ok: !!state.battle && document.documentElement.scrollWidth <= window.innerWidth + 1, tick: b.tick };
};

(async function boot() {
  await refreshState();
  loadScroll();
  resize();
  requestAnimationFrame(frame);
})();

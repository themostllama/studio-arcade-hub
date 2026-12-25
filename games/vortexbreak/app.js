import {
  DT,
  FIELD,
  BALL_R,
  PADDLE,
  BRICK,
  COLS,
  VORTEX,
  CAMPAIGN,
  createGame,
  stepGame,
  botInput,
  recordTick,
  scoreGame,
  buildShareCard,
  getCampaignLevel,
  getDailyLevel,
  getEndlessLevel,
  utcDateKey
} from "./shared/physics.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("field");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "vortexbreak_muted", masterGain: 0.5 });

const LS_KEY = "vortexbreak_progress_v1";
function loadLocal() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch { return {}; }
}
function saveLocal(p) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch {}
}

const S = {
  mode: "campaign",
  chamberId: 1,
  date: utcDateKey(),
  seed: "arcade",
  level: null,
  game: null,
  phase: "menu", // menu | play | pause | over
  demo: false,
  log: [],
  botMem: {},
  acc: 0,
  last: 0,
  revision: 0,
  serverOk: true,
  submitted: false,
  shareCard: null,
  progress: loadLocal(),
  fx: [],
  floats: [],
  shake: 0,
  flash: 0,
  bannerT: 0,
  pointerX: null,
  keys: new Set(),
  holdMagnet: false,
  launchLatch: false,
  vortexPhase: 0
};

// ------------------------------------------------------------------ levels
function currentLevel() {
  if (S.mode === "daily") return getDailyLevel(S.date);
  if (S.mode === "endless") return getEndlessLevel(S.seed, 1);
  return getCampaignLevel(S.chamberId);
}

function prepare(showMenu = true) {
  S.level = currentLevel();
  S.game = createGame(S.level);
  S.log = [];
  S.botMem = {};
  S.submitted = false;
  S.shareCard = null;
  S.fx = [];
  S.floats = [];
  S.phase = showMenu ? "menu" : "play";
  $("level-name").textContent = S.level.name;
  $("level-brief").textContent = S.level.brief;
  $("rating-line").textContent = S.level.par ? "PAR " + S.level.par + "s" : "WAVES ∞";
  const ov = $("overlay");
  if (showMenu) {
    ov.classList.remove("hidden");
    $("ov-kicker").textContent = S.mode === "daily" ? "DAILY WALL · UTC " + S.date : S.mode === "endless" ? "ENDLESS ARCADE · WAVE 1" : "CHAMBER " + S.level.name;
    $("ov-title").textContent = S.mode === "campaign" ? S.level.title : S.mode === "daily" ? "DAILY WALL" : "ENDLESS ARCADE";
    $("ov-text").textContent = S.level.brief;
    $("ov-stars").textContent = "";
    $("btn-start").textContent = "START";
    $("btn-next").classList.add("hidden");
  } else {
    ov.classList.add("hidden");
  }
  $("status-line").textContent = showMenu ? "CABINET STANDBY · PRESS START" : "BALL READY · CLICK / TAP / SPACE TO LAUNCH";
  $("rating-line").textContent = S.level.par ? "PAR " + S.level.par + "s" : "WAVES ∞";
  renderPanels();
  syncHud();
}

function start() {
  audio.unlock && audio.unlock();
  if (S.phase === "over") prepare(false);
  S.phase = "play";
  $("overlay").classList.add("hidden");
  $("status-line").textContent = "BALL READY · CLICK / TAP / SPACE TO LAUNCH";
}

// ------------------------------------------------------------------ input
function pointerToField(ev) {
  const r = canvas.getBoundingClientRect();
  const v = view;
  const cx = ev.clientX - r.left;
  return (cx - v.ox) / v.scale;
}
let dragging = false;
canvas.addEventListener("pointerdown", (ev) => {
  audio.unlock && audio.unlock();
  if (S.phase === "menu") return;
  dragging = true;
  S.demo = false;
  updateDemoBtn();
  S.pointerX = pointerToField(ev);
  if (S.game && S.game.balls.some((b) => b.stuck)) S.launchLatch = true;
  else S.holdMagnet = true;
  canvas.setPointerCapture && canvas.setPointerCapture(ev.pointerId);
});
canvas.addEventListener("pointermove", (ev) => {
  if (ev.pointerType === "mouse" || dragging) {
    S.pointerX = pointerToField(ev);
    if (dragging) S.demo = false;
  }
});
const releasePointer = () => { dragging = false; S.holdMagnet = false; };
canvas.addEventListener("pointerup", releasePointer);
canvas.addEventListener("pointercancel", releasePointer);
window.addEventListener("keydown", (ev) => {
  if (["ArrowLeft", "ArrowRight", "Space", " ", "a", "d", "A", "D"].includes(ev.key)) ev.preventDefault();
  S.keys.add(ev.key);
  if (ev.key === " " || ev.key === "Space") {
    if (S.phase === "menu" || S.phase === "over") { $("btn-start").click(); return; }
    S.launchLatch = true;
  }
  if (ev.key === "Shift") S.holdMagnet = true;
  if (ev.key === "p" || ev.key === "P" || ev.key === "Escape") togglePause();
  if (ev.key !== "Shift") { S.demo = false; updateDemoBtn(); }
});
window.addEventListener("keyup", (ev) => {
  S.keys.delete(ev.key);
  if (ev.key === "Shift") S.holdMagnet = false;
});

function gatherInput() {
  const g = S.game;
  let px = S.pointerX !== null ? S.pointerX : g.paddle.target;
  const left = S.keys.has("ArrowLeft") || S.keys.has("a") || S.keys.has("A");
  const right = S.keys.has("ArrowRight") || S.keys.has("d") || S.keys.has("D");
  if (left || right) {
    px = g.paddle.target + (right ? 1 : 0) * 9 - (left ? 1 : 0) * 9;
    S.pointerX = px;
  }
  const launch = S.launchLatch;
  S.launchLatch = false;
  return { px, launch, magnet: S.holdMagnet };
}

// ------------------------------------------------------------------ simulation
function tick() {
  const g = S.game;
  if (!g || S.phase !== "play") return;
  let inp;
  if (S.demo) inp = botInput(g, S.botMem);
  else inp = gatherInput();
  recordTick(S.log, g.tick + 1, inp);
  stepGame(g, inp);
  handleEvents(g);
  if (g.status === "won" || g.status === "lost") finish(g);
}

function sfx(name, step = 0) {
  try { audio.play(name, { step }); } catch {}
}

function burst(x, y, color, n = 10, speed = 160) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = speed * (0.3 + Math.random() * 0.7);
    S.fx.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5 + Math.random() * 0.3, max: 0.8, color, size: 2 + Math.random() * 3 });
  }
}

function banner(text, color) {
  const b = $("banner");
  b.textContent = text;
  b.style.color = color || "";
  b.classList.remove("hidden");
  S.bannerT = 1.3;
}

function handleEvents(g) {
  for (const e of g.events) {
    switch (e.type) {
      case "break": {
        const col = e.brick === "armor" ? "#ff3355" : e.brick === "vortex" ? "#22e5ff" : e.brick === "gunmetal" ? "#aab6c4" : "#f5b841";
        burst(e.x, e.y, col, e.brick === "vortex" ? 22 : 12, e.brick === "vortex" ? 240 : 170);
        S.shake = Math.max(S.shake, e.brick === "vortex" ? 7 : 3.5);
        sfx(e.brick === "vortex" ? "synth-chime" : "hardware-click", Math.min(12, e.combo));
        if (e.combo >= 4 && e.combo % 2 === 0) {
          // keep combo callouts in the open lower field so they never cover the brick wall
          S.floats = S.floats.filter((f) => !f.combo);
          S.floats.push({ x: FIELD.w / 2, y: 470, text: "COMBO x" + e.combo, life: 0.8, color: "#ffe1a0", combo: true });
        }
        break;
      }
      case "chip":
        burst(e.x, e.y, e.brick === "armor" ? "#ff6b82" : "#8d99a8", 5, 110);
        sfx("drop-d-pluck", e.hp);
        break;
      case "anchor":
        sfx("alarm-buzz");
        break;
      case "paddle":
        sfx("pentatonic-marimba", Math.round(Math.abs(e.u) * 4));
        if (Math.abs(e.spin) > 3) S.floats.push({ x: e.x, y: e.y - 24, text: e.spin > 0 ? "CURVE ↻" : "CURVE ↺", life: 0.7, color: "#22e5ff" });
        break;
      case "wall":
        sfx("hardware-click", 2);
        break;
      case "catch":
        banner("MAGNET CATCH", "#22e5ff");
        sfx("synth-chime", 5);
        break;
      case "magnet":
        banner("MAGNET CHARGED", "#22e5ff");
        sfx("synth-chime", 7);
        break;
      case "multiball":
        banner("MULTIBALL", "#f5b841");
        burst(e.x, e.y, "#ffe1a0", 24, 260);
        S.flash = 0.5;
        sfx("synth-chime", 9);
        break;
      case "launch":
        sfx("pentatonic-marimba", 1);
        $("status-line").textContent = "BALL IN PLAY · DRAG TO STEER · SWIPE TO SPIN";
        break;
      case "life":
        S.shake = 10;
        S.flash = 0.4;
        banner(e.lives > 0 ? "BALL LOST" : "GAME OVER", "#ff3355");
        sfx("alarm-buzz");
        break;
      case "wave":
        banner("WAVE " + e.wave, "#f5b841");
        sfx("synth-chime", 3);
        break;
      default:
        break;
    }
  }
}

async function finish(g) {
  S.phase = "over";
  const s = scoreGame(g);
  const ov = $("overlay");
  ov.classList.remove("hidden");
  const won = g.status === "won";
  $("ov-kicker").textContent = g.mode === "daily" ? "DAILY WALL · UTC " + S.date : g.mode === "endless" ? "ENDLESS ARCADE · RUN OVER" : "CHAMBER " + S.level.name;
  $("ov-title").textContent = won ? "CHAMBER CLEARED" : g.mode === "endless" ? "WAVES CLEARED " + s.wavesCleared : "OUT OF BALLS";
  $("ov-text").textContent = "Score " + s.score + " · " + s.bricksBroken + " bricks · best combo x" + s.maxCombo + " · " + s.time + "s";
  $("ov-stars").textContent = g.mode === "endless" ? "" : "★".repeat(s.stars) + "☆".repeat(3 - s.stars);
  $("btn-start").textContent = won && S.mode === "campaign" && S.chamberId < 8 ? "REPLAY" : "RETRY";
  const nextBtn = $("btn-next");
  if (won && S.mode === "campaign" && S.chamberId < 8) nextBtn.classList.remove("hidden");
  else nextBtn.classList.add("hidden");
  sfx(won ? "synth-chime" : "alarm-buzz", won ? 11 : 0);

  // local progress (also the offline/static fallback)
  const p = S.progress;
  p.levels = p.levels || {};
  p.daily = p.daily || {};
  p.best = p.best || 0;
  if (g.mode === "campaign" && won) {
    const k = "campaign:" + S.chamberId;
    const prev = p.levels[k] || { stars: 0, score: 0 };
    p.levels[k] = { stars: Math.max(prev.stars, s.stars), score: Math.max(prev.score, s.score) };
  }
  if (g.mode === "daily") {
    S.shareCard = buildShareCard(S.date, s);
    $("share-card").textContent = S.shareCard;
    if (won) {
      const prev = p.daily[S.date] || { stars: 0, score: 0 };
      p.daily[S.date] = { stars: Math.max(prev.stars, s.stars), score: Math.max(prev.score, s.score) };
    }
  }
  if (g.mode === "endless") p.best = Math.max(p.best, s.score);
  saveLocal(p);
  renderPanels();

  if (S.submitted) return;
  S.submitted = true;
  try {
    const res = await fetch("/api/run/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: S.revision, mode: S.mode, chamberId: S.chamberId, date: S.date, seed: S.seed, inputs: S.log })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.authoritative) {
      S.revision = data.revision;
      if (data.shareCard) { S.shareCard = data.shareCard; $("share-card").textContent = data.shareCard; }
      if (data.state) applyServerState(data.state);
      $("status-line").textContent = "RUN VERIFIED BY SERVER REPLAY · REV " + S.revision;
    } else if (res.status === 409) {
      await loadProgress();
      $("status-line").textContent = "REVISION RESYNCED · PROGRESS SAVED LOCALLY";
    }
  } catch {
    $("status-line").textContent = "OFFLINE · PROGRESS SAVED LOCALLY";
  }
}

function applyServerState(st) {
  if (!st || typeof st.revision !== "number") return;
  S.revision = st.revision;
  const p = S.progress;
  p.levels = p.levels || {};
  for (const l of st.levels || []) {
    const prev = p.levels[l.levelId] || { stars: 0, score: 0 };
    p.levels[l.levelId] = { stars: Math.max(prev.stars, l.stars || 0), score: Math.max(prev.score, l.bestScore || 0) };
  }
  p.daily = p.daily || {};
  for (const d of st.dailyRuns || []) {
    if (d.completed) p.daily[d.dateStr] = { stars: Math.max((p.daily[d.dateStr] || {}).stars || 0, d.stars || 0), score: d.score || 0 };
  }
  for (const e of st.leaderboard || []) p.best = Math.max(p.best || 0, e.score || 0);
  saveLocal(p);
  $("revision-pill").textContent = "REV " + S.revision;
  const streak = st.streak ? st.streak.currentStreak : computeLocalStreak();
  $("streak-pill").textContent = "STREAK " + (streak || 0);
  renderPanels();
}

function computeLocalStreak() {
  const daily = S.progress.daily || {};
  let cursor = daily[S.date] ? S.date : shiftDate(S.date, -1);
  let n = 0;
  while (daily[cursor]) { n++; cursor = shiftDate(cursor, -1); }
  return n;
}
function shiftDate(ds, n) {
  const [y, m, d] = ds.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

async function loadProgress() {
  try {
    const res = await fetch("/api/state");
    const data = await res.json();
    if (data && data.service === "vortexbreak") applyServerState(data);
    else $("streak-pill").textContent = "STREAK " + computeLocalStreak();
  } catch {
    $("streak-pill").textContent = "STREAK " + computeLocalStreak();
  }
}

// ------------------------------------------------------------------ panels
function renderPanels() {
  const list = $("chamber-list");
  const mob = $("mobile-chambers");
  list.innerHTML = "";
  mob.innerHTML = "";
  const levels = S.progress.levels || {};
  const unlockedUpTo = CAMPAIGN.length; // all chambers open; stars show mastery
  for (const c of CAMPAIGN) {
    const rec = levels["campaign:" + c.id];
    const locked = c.id > unlockedUpTo;
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = (c.id === S.chamberId && S.mode === "campaign" ? "active " : "") + (locked ? "locked" : "");
    b.innerHTML = '<span class="num">' + c.num + '</span><span>' + c.name + '</span><span class="st">' + (rec ? "★".repeat(rec.stars) : locked ? "🔒" : "") + "</span>";
    b.addEventListener("click", () => { if (locked) return; S.chamberId = c.id; S.mode = "campaign"; setModeButtons(); prepare(true); });
    li.appendChild(b);
    list.appendChild(li);
    if (S.mode === "campaign") {
      const mb = document.createElement("button");
      mb.type = "button";
      mb.textContent = c.num + (rec ? " " + "★".repeat(rec.stars) : locked ? " 🔒" : "");
      mb.className = c.id === S.chamberId ? "active" : "";
      mb.addEventListener("click", () => { if (locked) return; S.chamberId = c.id; prepare(true); });
      mob.appendChild(mb);
    }
  }
  if (S.mode !== "campaign") {
    const tag = document.createElement("span");
    tag.className = "mono";
    tag.style.cssText = "font-size:11px;color:#f5b841;padding:4px 6px;letter-spacing:.12em";
    tag.textContent = S.mode === "daily" ? "DAILY WALL " + S.date + ((S.progress.daily || {})[S.date] ? " · CLEARED" : "") : "ENDLESS BEST " + (S.progress.best || 0);
    mob.appendChild(tag);
  }
  $("campaign-panel").classList.toggle("hidden", S.mode !== "campaign");
  $("daily-panel").classList.toggle("hidden", S.mode !== "daily");
  $("endless-panel").classList.toggle("hidden", S.mode !== "endless");
  $("daily-date").textContent = S.date;
  const board = $("board");
  board.innerHTML = "<li>BEST " + (S.progress.best || 0) + "</li>";
}

function setModeButtons() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === S.mode));
}

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  S.mode = b.dataset.mode;
  setModeButtons();
  prepare(true);
}));
$("btn-start").addEventListener("click", () => {
  if (S.phase === "over") prepare(false);
  start();
});
$("btn-next").addEventListener("click", () => {
  S.chamberId = Math.min(8, S.chamberId + 1);
  prepare(false);
  start();
});
$("btn-restart").addEventListener("click", () => prepare(false));
$("btn-launch").addEventListener("click", () => {
  if (S.phase === "menu") start();
  S.launchLatch = true;
});
function togglePause() {
  if (S.phase === "play") { S.phase = "pause"; $("btn-pause").textContent = "RESUME"; $("status-line").textContent = "PAUSED"; }
  else if (S.phase === "pause") { S.phase = "play"; $("btn-pause").textContent = "PAUSE"; }
}
$("btn-pause").addEventListener("click", togglePause);
function updateDemoBtn() {
  $("btn-demo").setAttribute("aria-pressed", String(S.demo));
  $("btn-demo").textContent = S.demo ? "DEMO ON" : "DEMO PILOT";
}
$("btn-demo").addEventListener("click", () => {
  S.demo = !S.demo;
  updateDemoBtn();
  if (S.demo && S.phase === "menu") start();
});
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-share").addEventListener("click", async () => {
  const text = S.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("status-line").textContent = "SHARE CARD COPIED"; } catch { $("status-line").textContent = "COPY UNAVAILABLE · CARD SHOWN"; }
});

// ------------------------------------------------------------------ rendering
const view = { w: 0, h: 0, scale: 1, ox: 0, oy: 0, dpr: 1 };
function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  view.w = w; view.h = h; view.dpr = dpr;
  const scale = Math.min(w / FIELD.w, h / FIELD.h);
  view.scale = scale;
  view.ox = (w - FIELD.w * scale) / 2;
  view.oy = (h - FIELD.h * scale) / 2;
}
window.addEventListener("resize", resize);

function drawCabinetBack() {
  const { w, h, dpr } = view;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#07090c";
  ctx.fillRect(0, 0, w, h);
  // side panels of the cabinet interior when the field is letterboxed
  const fw = FIELD.w * view.scale;
  if (view.ox > 2) {
    for (const x0 of [0, view.ox + fw]) {
      const ww = view.ox;
      const grd = ctx.createLinearGradient(x0, 0, x0 + ww, 0);
      grd.addColorStop(0, "#0d1014");
      grd.addColorStop(1, "#171d25");
      ctx.fillStyle = grd;
      ctx.fillRect(x0, 0, ww, h);
    }
    drawGutters(view.ox, fw, h);
  }
}

function drawGutters(gw, fw, h) {
  const g = S.game;
  if (gw < 70) return;
  const panels = [
    { x: 0, side: "left" },
    { x: gw + fw, side: "right" }
  ];
  for (const pn of panels) {
    const cx = pn.x + gw / 2;
    const pw = Math.min(gw - 28, 230);
    const x0 = cx - pw / 2;
    ctx.save();
    // brushed plate
    ctx.fillStyle = "#11161c";
    ctx.strokeStyle = "#6e4c14";
    ctx.lineWidth = 1.5;
    roundRect(x0, 18, pw, h - 36, 6);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "rgba(245,184,65,0.18)";
    ctx.setLineDash([3, 4]);
    roundRect(x0 + 5, 23, pw - 10, h - 46, 4);
    ctx.stroke();
    ctx.setLineDash([]);
    // corner rivets
    ctx.fillStyle = "#b8791a";
    for (const [rx, ry] of [[x0 + 11, 29], [x0 + pw - 11, 29], [x0 + 11, h - 29], [x0 + pw - 11, h - 29]]) {
      ctx.beginPath(); ctx.arc(rx, ry, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.textAlign = "center";
    if (pn.side === "left") {
      ctx.fillStyle = "#f5b841";
      ctx.font = "700 12px Menlo, monospace";
      ctx.fillText("CURVE-BALL SPIN", cx, 58);
      // spin dial
      const spin = g && g.balls[0] ? g.balls[0].spin : 0;
      const cy = 140, R = Math.min(58, pw / 2 - 18);
      ctx.strokeStyle = "#2b343f";
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(cx, cy, R, Math.PI * 0.8, Math.PI * 2.2); ctx.stroke();
      ctx.strokeStyle = "#22e5ff";
      const frac = Math.max(-1, Math.min(1, spin / 9));
      ctx.beginPath();
      if (frac >= 0) ctx.arc(cx, cy, R, Math.PI * 1.5, Math.PI * 1.5 + frac * Math.PI * 0.7);
      else ctx.arc(cx, cy, R, Math.PI * 1.5 + frac * Math.PI * 0.7, Math.PI * 1.5);
      ctx.stroke();
      const na = -Math.PI / 2 + frac * Math.PI * 0.7;
      ctx.strokeStyle = "#ffe1a0";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(na) * (R - 8), cy + Math.sin(na) * (R - 8)); ctx.stroke();
      ctx.fillStyle = "#22e5ff";
      ctx.font = "700 16px Menlo, monospace";
      ctx.fillText((spin >= 0 ? "+" : "") + spin.toFixed(1), cx, cy + R + 26);
      ctx.fillStyle = "#5b6673";
      ctx.font = "10px Menlo, monospace";
      ctx.fillText("SWIPE PADDLE TO BEND", cx, cy + R + 44);
      // chamber ladder
      let y = cy + R + 84;
      ctx.fillStyle = "#f5b841";
      ctx.font = "700 12px Menlo, monospace";
      ctx.fillText(S.mode === "campaign" ? "CHAMBER LADDER" : S.mode === "daily" ? "DAILY WALL · UTC" : "ENDLESS WAVES", cx, y);
      y += 16;
      if (S.mode === "campaign") {
        for (const c of CAMPAIGN) {
          const rec = (S.progress.levels || {})["campaign:" + c.id];
          const active = c.id === S.chamberId;
          ctx.fillStyle = active ? "rgba(245,184,65,0.16)" : "#0b0e12";
          ctx.fillRect(x0 + 14, y, pw - 28, 22);
          ctx.strokeStyle = active ? "#f5b841" : "#252d37";
          ctx.strokeRect(x0 + 14.5, y + 0.5, pw - 29, 21);
          ctx.textAlign = "left";
          ctx.fillStyle = active ? "#ffe1a0" : "#8d99a8";
          ctx.font = "11px Menlo, monospace";
          ctx.fillText(c.num + " " + c.name, x0 + 22, y + 15);
          ctx.textAlign = "right";
          ctx.fillStyle = "#f5b841";
          ctx.fillText(rec ? "★".repeat(rec.stars) : "", x0 + pw - 22, y + 15);
          ctx.textAlign = "center";
          y += 26;
        }
      } else {
        ctx.fillStyle = "#22e5ff";
        ctx.font = "700 18px Menlo, monospace";
        ctx.fillText(S.mode === "daily" ? S.date : "WAVE " + (g ? g.wave : 1), cx, y + 24);
        y += 50;
        ctx.fillStyle = "#8d99a8";
        ctx.font = "11px Menlo, monospace";
        ctx.fillText(S.mode === "daily" ? "STREAK " + computeLocalStreak() : "CLEARED " + (g ? g.wavesCleared : 0), cx, y + 10);
      }
    } else {
      ctx.fillStyle = "#f5b841";
      ctx.font = "700 12px Menlo, monospace";
      ctx.fillText("VORTEX FIELD", cx, 58);
      // animated vortex diagram
      const cy = 150, R = Math.min(64, pw / 2 - 16);
      const t = performance.now() / 1000;
      for (let i = 0; i < 4; i++) {
        ctx.strokeStyle = "rgba(34,229,255," + (0.5 - i * 0.1) + ")";
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(cx, cy, R * (0.35 + i * 0.22), 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = "#b8f7ff";
      ctx.lineWidth = 2;
      for (let arm = 0; arm < 3; arm++) {
        ctx.beginPath();
        for (let s = 0; s <= 30; s++) {
          const rr = 3 + s * (R / 32);
          const a = arm * (Math.PI * 2 / 3) + s * 0.2 + t * 1.6;
          const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
          if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.fillStyle = "#e8feff";
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
      // bent trajectory illustration
      ctx.strokeStyle = "rgba(255,225,160,0.8)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx - R - 10, cy + R + 20);
      ctx.quadraticCurveTo(cx - R * 0.2, cy + R * 0.9, cx + R * 0.7, cy + R * 0.2);
      ctx.stroke();
      ctx.setLineDash([]);
      let y = cy + R + 52;
      const rows = [
        ["VORTEX WELLS", String(g ? g.bricks.filter((b) => b.type === "vortex" && b.hp > 0).length : 0), "#22e5ff"],
        ["WELLS BROKEN", String(g ? g.vortexHits : 0), "#22e5ff"],
        ["MULTIBALL", "x" + (g ? g.multiballs : 0), "#f5b841"],
        ["MAGNET CATCHES", String(g ? g.catches : 0), "#f5b841"],
        ["BALLS IN PLAY", String(g ? g.balls.length : 1), "#ffe1a0"],
        ["MAGNET CHARGE", g && g.paddle.magnet > 0 ? Math.ceil(g.paddle.magnet) + "s" : "—", "#22e5ff"]
      ];
      for (const [label, val, col] of rows) {
        ctx.fillStyle = "#0b0e12";
        ctx.fillRect(x0 + 14, y, pw - 28, 30);
        ctx.textAlign = "left";
        ctx.fillStyle = "#8d99a8";
        ctx.font = "10px Menlo, monospace";
        ctx.fillText(label, x0 + 22, y + 19);
        ctx.textAlign = "right";
        ctx.fillStyle = col;
        ctx.font = "700 15px Menlo, monospace";
        ctx.fillText(val, x0 + pw - 22, y + 20);
        ctx.textAlign = "center";
        y += 36;
      }
      y += 8;
      ctx.fillStyle = "#5b6673";
      ctx.font = "10px Menlo, monospace";
      ctx.fillText("WELLS BEND EVERY SHOT", cx, y + 8);
      ctx.fillText("BREAK THEM TO CALM THE FIELD", cx, y + 24);
    }
    ctx.restore();
  }
}

function drawFieldBack(g) {
  const grd = ctx.createLinearGradient(0, 0, 0, FIELD.h);
  grd.addColorStop(0, "#12171e");
  grd.addColorStop(0.55, "#0d1014");
  grd.addColorStop(1, "#0a0c10");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, FIELD.w, FIELD.h);
  // machined plate seams
  ctx.strokeStyle = "rgba(141,153,168,0.07)";
  ctx.lineWidth = 1;
  for (let y = 40; y < FIELD.h; y += 80) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(FIELD.w, y); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(245,184,65,0.05)";
  for (let x = 60; x < FIELD.w; x += 60) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, FIELD.h); ctx.stroke();
  }
  // gold side rails
  ctx.fillStyle = "#3a2a10";
  ctx.fillRect(0, 0, 4, FIELD.h);
  ctx.fillRect(FIELD.w - 4, 0, 4, FIELD.h);
  ctx.fillStyle = "rgba(245,184,65,0.55)";
  ctx.fillRect(1, 0, 1.5, FIELD.h);
  ctx.fillRect(FIELD.w - 2.5, 0, 1.5, FIELD.h);
  // top header plate
  ctx.fillStyle = "rgba(245,184,65,0.08)";
  ctx.fillRect(4, 0, FIELD.w - 8, 64);
  ctx.fillStyle = "#f5b841";
  ctx.font = "700 13px 'Arial Narrow', sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(g.mode === "endless" ? "WAVE " + String(g.wave).padStart(2, "0") : "VB-88", 14, 26);
  ctx.fillStyle = "#8d99a8";
  ctx.font = "10px Menlo, monospace";
  ctx.fillText("MAGNETIC CUP PADDLE · CURVE SPIN", 14, 44);
  ctx.textAlign = "right";
  ctx.fillStyle = "#22e5ff";
  ctx.fillText("VORTEX " + g.bricks.filter((b) => b.type === "vortex" && b.hp > 0).length, FIELD.w - 14, 26);
  ctx.fillStyle = "#f5b841";
  ctx.fillText("LEFT " + g.bricks.filter((b) => b.hp > 0 && b.type !== "anchor").length, FIELD.w - 14, 44);
  ctx.strokeStyle = "rgba(245,184,65,0.35)";
  ctx.beginPath(); ctx.moveTo(8, 64); ctx.lineTo(FIELD.w - 8, 64); ctx.stroke();
  // drain zone
  ctx.fillStyle = "rgba(255,51,85,0.10)";
  ctx.fillRect(4, FIELD.h - 12, FIELD.w - 8, 12);
}

function drawBrick(b, t) {
  if (b.hp <= 0) return;
  const { x, y, w, h } = b;
  ctx.save();
  if (b.type === "vortex") {
    const cx = b.cx, cy = b.cy;
    // gravity field rings
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = "#22e5ff";
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      const rr = 26 + i * 22 + ((t * 18 + i * 7) % 22);
      if (rr < VORTEX.radius) { ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 30);
    glow.addColorStop(0, "rgba(34,229,255,0.55)");
    glow.addColorStop(1, "rgba(34,229,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(cx - 32, cy - 32, 64, 64);
    // housing
    ctx.fillStyle = "#0a1a20";
    ctx.strokeStyle = "#22e5ff";
    ctx.lineWidth = 1.5;
    roundRect(x + 1, y + 1, w - 2, h - 2, 4);
    ctx.fill(); ctx.stroke();
    // swirl
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 2.4 * (b.col < COLS / 2 ? 1 : -1));
    ctx.strokeStyle = "#b8f7ff";
    ctx.lineWidth = 1.6;
    for (let arm = 0; arm < 3; arm++) {
      ctx.beginPath();
      for (let s = 0; s <= 14; s++) {
        const rr = 1.5 + s * 0.55;
        const a = arm * (Math.PI * 2 / 3) + s * 0.22;
        const px = Math.cos(a) * rr * 1.6, py = Math.sin(a) * rr * 0.75;
        if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = "#e8feff";
    ctx.beginPath(); ctx.arc(cx, cy, 2.2, 0, Math.PI * 2); ctx.fill();
    if (b.hp < b.maxHp) {
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + 6, y + 3); ctx.lineTo(x + 14, y + h - 4); ctx.lineTo(x + 20, y + 6); ctx.stroke();
    }
    ctx.restore();
    return;
  }
  let top, bot, edge, text = null;
  if (b.type === "brass") { top = "#ffe1a0"; bot = "#c98c22"; edge = "#7a5010"; }
  else if (b.type === "gunmetal") { top = b.hp === 2 ? "#7d8996" : "#56616d"; bot = "#343c46"; edge = "#aab6c4"; }
  else if (b.type === "armor") { top = b.hp === 3 ? "#ff6b82" : b.hp === 2 ? "#e23a57" : "#a8142f"; bot = "#6e0c22"; edge = "#ff9aac"; }
  else if (b.type === "multi") { top = "#ffe1a0"; bot = "#f5b841"; edge = "#fff4d6"; }
  else if (b.type === "spin") { top = "#f5b841"; bot = "#1d8fa3"; edge = "#22e5ff"; }
  else if (b.type === "magnet") { top = "#9ff4ff"; bot = "#22e5ff"; edge = "#e8feff"; }
  else { top = "#3a434e"; bot = "#1c222a"; edge = "#6b7785"; }
  const grd = ctx.createLinearGradient(0, y, 0, y + h);
  grd.addColorStop(0, top);
  grd.addColorStop(1, bot);
  ctx.fillStyle = grd;
  roundRect(x, y, w, h, 3);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // bevel highlight
  ctx.fillStyle = "rgba(255,255,255,0.28)";
  ctx.fillRect(x + 3, y + 2, w - 6, 2);
  // rivets
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  for (const rx of [x + 5, x + w - 5]) {
    ctx.beginPath(); ctx.arc(rx, y + h / 2, 1.6, 0, Math.PI * 2); ctx.fill();
  }
  if (b.type === "armor") {
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    for (let i = 0; i < b.hp; i++) ctx.fillRect(x + w / 2 - 9 + i * 7, y + h / 2 - 2, 4, 4);
  }
  if (b.type === "gunmetal" && b.hp < b.maxHp) {
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.beginPath(); ctx.moveTo(x + 10, y + 2); ctx.lineTo(x + 18, y + 12); ctx.lineTo(x + 14, y + h - 2); ctx.stroke();
  }
  if (b.type === "multi") {
    ctx.fillStyle = "#1a1205";
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x + w / 2 - 9 + i * 9, y + h / 2 + 1, 3, 0, Math.PI * 2); ctx.fill(); }
  }
  if (b.type === "spin") {
    ctx.strokeStyle = "#0d1014";
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2 + 1, 5, 0.4, Math.PI * 1.7); ctx.stroke();
    ctx.fillStyle = "#0d1014";
    ctx.beginPath(); ctx.moveTo(x + w / 2 + 6, y + h / 2 - 3); ctx.lineTo(x + w / 2 + 2, y + h / 2 - 5); ctx.lineTo(x + w / 2 + 4, y + h / 2 + 1); ctx.fill();
  }
  if (b.type === "anchor") {
    ctx.strokeStyle = "#8d99a8";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 8, y + 5); ctx.lineTo(x + w - 8, y + h - 5); ctx.moveTo(x + w - 8, y + 5); ctx.lineTo(x + 8, y + h - 5); ctx.stroke();
  }
  void text;
  ctx.restore();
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

function drawPaddle(g, t) {
  const p = g.paddle;
  const half = PADDLE.half;
  const cupY = (x) => PADDLE.y + PADDLE.depth * Math.pow(Math.max(-1, Math.min(1, (x - p.x) / half)), 2);
  ctx.save();
  // magnet field
  const magnetOn = p.magnet > 0;
  if (magnetOn) {
    ctx.strokeStyle = "rgba(34,229,255," + (0.25 + 0.2 * Math.sin(t * 8)) + ")";
    ctx.lineWidth = 1.5;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.ellipse(p.x, PADDLE.y + 4, half * (0.6 + i * 0.25), 14 + i * 9, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
    }
  }
  // body: curved cup with thickness
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const x = p.x - half + (i / 24) * half * 2;
    const y = cupY(x);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  for (let i = 24; i >= 0; i--) {
    const x = p.x - half + (i / 24) * half * 2;
    ctx.lineTo(x, cupY(x) + PADDLE.thick * (1 - 0.35 * Math.pow((x - p.x) / half, 2)));
  }
  ctx.closePath();
  const grd = ctx.createLinearGradient(0, PADDLE.y - 4, 0, PADDLE.y + PADDLE.depth + PADDLE.thick);
  grd.addColorStop(0, p.flash > 0.2 ? "#fff4d6" : "#ffe1a0");
  grd.addColorStop(0.45, "#f5b841");
  grd.addColorStop(1, "#8a5a10");
  ctx.fillStyle = grd;
  ctx.shadowColor = "rgba(245,184,65,0.55)";
  ctx.shadowBlur = 14;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#3a2606";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // gunmetal spine
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const x = p.x - half * 0.9 + (i / 24) * half * 1.8;
    const y = cupY(x) + 8;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = "rgba(20,24,30,0.55)";
  ctx.lineWidth = 3;
  ctx.stroke();
  // magnetic coil nodes at the rims
  for (const s of [-1, 1]) {
    const x = p.x + s * (half - 3);
    ctx.fillStyle = magnetOn ? "#22e5ff" : "#2b343f";
    ctx.strokeStyle = magnetOn ? "#d8fbff" : "#8d99a8";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, cupY(x) + 4, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  // center emitter
  ctx.fillStyle = magnetOn ? "#22e5ff" : "#0d1014";
  ctx.fillRect(p.x - 8, cupY(p.x) + 5, 16, 3);
  ctx.restore();
}

function drawBall(b, t) {
  if (b.trail && b.trail.length > 3 && !b.stuck) {
    const n = b.trail.length / 2;
    for (let i = 0; i < n; i++) {
      const a = (i + 1) / n;
      ctx.fillStyle = (Math.abs(b.spin) > 1.5 ? "rgba(34,229,255," : "rgba(245,184,65,") + (a * 0.45) + ")";
      ctx.beginPath();
      ctx.arc(b.trail[i * 2], b.trail[i * 2 + 1], BALL_R * a * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.save();
  ctx.shadowColor = "#ffe1a0";
  ctx.shadowBlur = 12;
  const grd = ctx.createRadialGradient(b.x - 2, b.y - 2, 1, b.x, b.y, BALL_R);
  grd.addColorStop(0, "#ffffff");
  grd.addColorStop(0.5, "#ffe1a0");
  grd.addColorStop(1, "#d99a2b");
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // spin indicator
  if (Math.abs(b.spin) > 0.8) {
    ctx.strokeStyle = "rgba(34,229,255,0.9)";
    ctx.lineWidth = 1.5;
    const dir = b.spin > 0 ? 1 : -1;
    const rot = t * 6 * dir;
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R + 4, rot, rot + Math.PI * 1.3); ctx.stroke();
  }
  if (b.stuck) {
    // aim guide
    const u = b.stickU;
    const ang = -Math.PI / 2 + u * 0.62;
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = "rgba(255,225,160,0.7)";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x + Math.cos(ang) * 120, b.y + Math.sin(ang) * 120);
    ctx.stroke();
    ctx.restore();
  }
}

function drawDrop(d, t) {
  ctx.save();
  ctx.translate(d.x, d.y);
  if (d.kind === "multi") {
    ctx.fillStyle = "#f5b841";
    ctx.strokeStyle = "#fff4d6";
  } else {
    ctx.fillStyle = "#0e4a57";
    ctx.strokeStyle = "#22e5ff";
  }
  ctx.lineWidth = 1.5;
  roundRect(-15, -8, 30, 16, 8);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = d.kind === "multi" ? "#1a1205" : "#d8fbff";
  ctx.font = "700 9px Menlo, monospace";
  ctx.textAlign = "center";
  ctx.fillText(d.kind === "multi" ? "×3" : "MAG", 0, 3);
  ctx.restore();
  void t;
}

function drawFx(dt) {
  for (const f of S.fx) {
    f.life -= dt;
    f.x += f.vx * dt; f.y += f.vy * dt;
    f.vy += 300 * dt;
    ctx.globalAlpha = Math.max(0, f.life / f.max);
    ctx.fillStyle = f.color;
    ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
  }
  ctx.globalAlpha = 1;
  S.fx = S.fx.filter((f) => f.life > 0);
  for (const f of S.floats) {
    f.life -= dt;
    f.y -= 26 * dt;
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life / 0.5));
    ctx.fillStyle = f.color;
    ctx.font = "700 13px 'Arial Narrow', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  S.floats = S.floats.filter((f) => f.life > 0);
}

function render(dt, t) {
  resize();
  const g = S.game;
  drawCabinetBack();
  if (!g) return;
  const { dpr, scale, ox, oy } = view;
  ctx.save();
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
  ctx.beginPath();
  ctx.rect(0, 0, FIELD.w, FIELD.h);
  ctx.clip();
  if (S.shake > 0.1) {
    ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
    S.shake *= Math.pow(0.001, dt);
  }
  drawFieldBack(g);
  for (const b of g.bricks) drawBrick(b, t);
  for (const d of g.drops) drawDrop(d, t);
  drawPaddle(g, t);
  for (const b of g.balls) drawBall(b, t);
  drawFx(dt);
  if (g.status === "ready" && S.phase === "play") {
    ctx.fillStyle = "rgba(255,225,160,0.9)";
    ctx.font = "700 15px 'Arial Narrow', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CLICK / TAP / SPACE TO LAUNCH", FIELD.w / 2, PADDLE.y - 60);
  }
  if (S.phase === "pause") {
    ctx.fillStyle = "rgba(5,7,10,0.55)";
    ctx.fillRect(0, 0, FIELD.w, FIELD.h);
    ctx.fillStyle = "#f5b841";
    ctx.font = "900 40px 'Arial Narrow', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PAUSED", FIELD.w / 2, FIELD.h / 2);
  }
  if (S.flash > 0.01) {
    ctx.fillStyle = "rgba(255,225,160," + S.flash * 0.35 + ")";
    ctx.fillRect(0, 0, FIELD.w, FIELD.h);
    S.flash *= Math.pow(0.01, dt);
  }
  ctx.restore();
  if (S.bannerT > 0) {
    S.bannerT -= dt;
    if (S.bannerT <= 0) $("banner").classList.add("hidden");
  }
}

function syncHud() {
  const g = S.game;
  if (!g) return;
  const s = scoreGame(g);
  $("stat-score").textContent = String(s.score).padStart(6, "0");
  $("stat-lives").textContent = "●".repeat(Math.max(0, g.lives)) + "○".repeat(Math.max(0, 3 - g.lives));
  $("stat-combo").textContent = "x" + g.combo;
  $("stat-maxcombo").textContent = "x" + g.maxCombo;
  $("stat-bricks").textContent = String(g.bricksBroken);
  const spin = g.balls[0] ? g.balls[0].spin : 0;
  $("stat-spin").textContent = (spin >= 0 ? "+" : "") + spin.toFixed(1);
  $("stat-multi").textContent = "x" + g.multiballs;
  $("stat-vortex").textContent = String(g.vortexHits);
  $("stat-magnet").textContent = g.paddle.magnet > 0 ? Math.ceil(g.paddle.magnet) + "s" : g.balls.some((b) => b.stuck && g.status !== "ready") ? "HOLD" : "—";
  $("stat-time").textContent = g.time.toFixed(1) + "s";
  $("stat-stars").textContent = g.mode === "endless" ? "W" + g.wavesCleared : "★".repeat(s.stars) + "☆".repeat(3 - s.stars);
}

function frame(ts) {
  const now = ts / 1000;
  let dt = S.last ? now - S.last : 0;
  S.last = now;
  dt = Math.min(0.1, dt);
  if (S.phase === "play") {
    S.acc += dt;
    let steps = 0;
    while (S.acc >= DT && steps < 16) {
      tick();
      S.acc -= DT;
      steps++;
      if (S.phase !== "play") break;
    }
  }
  render(dt, now);
  syncHud();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ boot
prepare(true);
loadProgress();
requestAnimationFrame(frame);

window.__VORTEX__ = {
  state: S,
  start,
  prepare,
  setMode(mode, id) {
    S.mode = mode;
    if (mode === "campaign" && id) S.chamberId = id;
    if (mode === "daily" && typeof id === "string") S.date = id;
    setModeButtons();
    prepare(true);
  },
  stepTicks(n, demo = true) {
    if (S.phase === "menu") start();
    for (let i = 0; i < n; i++) {
      if (S.phase !== "play") break;
      const g = S.game;
      const inp = demo ? botInput(g, S.botMem) : gatherInput();
      recordTick(S.log, g.tick + 1, inp);
      stepGame(g, inp);
      handleEvents(g);
      if (g.status === "won" || g.status === "lost") { finish(g); break; }
    }
    syncHud();
  },
  metrics() {
    const g = S.game;
    return {
      sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight,
      phase: S.phase, status: g && g.status, balls: g ? g.balls.length : 0, tick: g ? g.tick : 0,
      bricks: g ? g.bricksBroken : 0, drops: g ? g.drops.length : 0, mode: S.mode
    };
  }
};

window.__FORGE_SMOKE__ = () => {
  const g0 = S.game;
  const probe = createGame(getCampaignLevel(3));
  const mem = {};
  for (let i = 0; i < 1200; i++) stepGame(probe, botInput(probe, mem));
  return {
    ok: !!g0 && probe.tick === 1200 && document.documentElement.scrollWidth <= innerWidth,
    chambers: CAMPAIGN.length,
    probeBricks: probe.bricksBroken,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth
  };
};

// SpirePong client — curved-arena power-paddle arcade with SpireLocker cosmetics.
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  ARENA, PADDLE, GOAL_HALF, PHYS, createMatch, advance, applyInput, armPower, recordInput,
  getDailyConfig, getBotConfig, getLocalConfig, utcDateKey, buildShareCard, matchScore, matchStars,
  paddleCenterAngle
} from "./shared/engine.mjs";
import {
  LOCKER_KEY, PACKS, ALL_ACCESS, readLocker, writeLocker, equip, addShards, isOwned, resolveCosmetics, normalizeLocker
} from "./shared/locker.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("arena");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "spirepong_muted", masterGain: 0.55 });
audio.attachAutoUnlock?.();

const STREAK_KEY = "spirepong_daily_v1";

const state = {
  mode: "bot",
  match: null,
  running: false,
  frozen: false,
  lastTs: 0,
  trail: [],
  particles: [],
  flash: 0,
  locker: readLocker(),
  cosmetics: null,
  preview: null,
  dailyDate: utcDateKey(),
  submitted: false,
  keys: new Set(),
  pointers: new Map(),
  showcase: false
};

function refreshCosmetics() {
  state.locker = readLocker();
  state.cosmetics = resolveCosmetics(state.preview ? previewLocker(state.preview) : state.locker);
  const b = $("p1-badge");
  b.textContent = state.cosmetics.badge.glyph;
  b.style.background = state.cosmetics.badge.fill;
  b.style.borderColor = state.cosmetics.badge.ring;
  $("shard-count").textContent = String(state.locker.shards);
  $("locker-shards").textContent = String(state.locker.shards);
}

function previewLocker(packId) {
  const l = normalizeLocker(state.locker);
  return { ...l, owned: [...new Set([...l.owned, ALL_ACCESS.id])], equipped: { theme: packId, trail: packId, badge: packId } };
}

// ---------- daily streak ----------
function readStreak() {
  try { return JSON.parse(localStorage.getItem(STREAK_KEY) || "{}") || {}; } catch { return {}; }
}
function streakCount() {
  const s = readStreak();
  return Number(s.streak) || 0;
}
function markDailyDone(date) {
  const s = readStreak();
  const done = new Set(Array.isArray(s.done) ? s.done : []);
  if (!done.has(date)) {
    const prev = new Date(Date.parse(date + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
    s.streak = done.has(prev) ? (Number(s.streak) || 0) + 1 : 1;
    done.add(date);
  }
  s.done = [...done].slice(-60);
  try { localStorage.setItem(STREAK_KEY, JSON.stringify(s)); } catch {}
  return Number(s.streak) || 0;
}

// ---------- match setup ----------
function configForMode(mode) {
  if (mode === "daily") return getDailyConfig(state.dailyDate);
  if (mode === "local") return getLocalConfig("local");
  return getBotConfig("bot");
}

function newMatch(mode) {
  state.mode = mode;
  state.match = createMatch(configForMode(mode), { mode });
  state.trail = [];
  state.particles = [];
  state.submitted = false;
  state.running = false;
  updateLabels();
  showOverlay();
}

function modeTitle(mode) {
  return mode === "daily" ? "DAILY RALLY" : mode === "local" ? "2P LOCAL" : "VS BOT";
}

function updateLabels() {
  const m = state.match;
  $("p1-score").textContent = String(m.score[0]);
  $("p2-score").textContent = String(m.score[1]);
  $("p1-name").textContent = state.mode === "local" ? "P1" : "YOU";
  $("p2-name").textContent = state.mode === "local" ? "P2" : "SPIRE BOT";
  $("p2-keys").textContent = state.mode === "local" ? "↑ / ↓ · L POWER" : "BOT";
  $("p1-keys").textContent = state.mode === "local" ? "W / S · F POWER" : "W / S · F POWER";
  const daily = state.mode === "daily" ? " · " + state.dailyDate + " " + m.config.name.toUpperCase() : "";
  $("mode-label").textContent = modeTitle(state.mode) + " · FIRST TO 7" + daily;
  $("rally-label").textContent = "RALLY " + m.rally + " · BEST " + m.longestRally;
  $("streak-label").textContent = "STREAK " + streakCount() + "d";
  for (const s of [0, 1]) {
    const p = m.paddles[s];
    const pct = Math.round(p.power * 100);
    $("p" + (s + 1) + "-power").style.width = pct + "%";
    $("p" + (s + 1) + "-power-wrap").classList.toggle("ready", p.power >= 1);
    $("p" + (s + 1) + "-power-label").textContent = p.armed ? "POWER ARMED" : p.power >= 1 ? "POWER READY" : "POWER " + pct + "%";
    const btn = $("p" + (s + 1) + "-power-btn");
    btn.classList.toggle("ready", p.power >= 1 && !p.armed);
    btn.classList.toggle("armed", p.armed);
    btn.textContent = p.armed ? "ARMED" : "POWER";
  }
  $("p2-power-btn").style.visibility = state.mode === "local" ? "visible" : "hidden";
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
}

function showOverlay(kind = "intro") {
  const ov = $("overlay");
  ov.hidden = false;
  const share = $("share-card");
  const shareBtn = $("btn-share");
  share.hidden = true;
  shareBtn.hidden = true;
  if (kind === "intro") {
    $("overlay-kicker").textContent = modeTitle(state.mode) + (state.mode === "daily" ? " · " + state.dailyDate : "");
    $("overlay-title").textContent = "SPIREPONG";
    $("overlay-text").textContent = state.mode === "local"
      ? "P1: W/S + F power. P2: ↑/↓ + L power. On touch, drag your half of the arena. First to 7."
      : "Drag or use W/S to ride the left arc. Tap POWER when charged to smash a curving power return. First to 7.";
    $("btn-start").textContent = "START RALLY";
  }
}

function hideOverlay() { $("overlay").hidden = true; }

function startMatch() {
  if (state.match.phase === "matchover") newMatch(state.mode);
  state.running = true;
  state.frozen = false;
  hideOverlay();
  $("status").textContent = "RALLY LIVE";
  audio.unlock?.();
}

// ---------- input ----------
function sendInput(seat, input, record = true) {
  const m = state.match;
  if (!m) return;
  if (record && state.mode === "daily" && state.running) recordInput(m, { seat, ...input });
  else applyInput(m, { seat, ...input });
}

function pressPower(seat) {
  if (!state.running || state.frozen) return;
  if (seat === 1 && state.mode !== "local") return;
  sendInput(seat, { power: true });
}

window.addEventListener("keydown", (e) => {
  const k = e.key;
  if (["ArrowUp", "ArrowDown", " "].includes(k)) e.preventDefault();
  if (e.repeat) return;
  state.keys.add(k.toLowerCase());
  if (k.toLowerCase() === "f" || k === " ") pressPower(0);
  if (k.toLowerCase() === "l" || k === "Enter") pressPower(1);
  if (k.toLowerCase() === "p" && !state.running) startMatch();
});
window.addEventListener("keyup", (e) => state.keys.delete(e.key.toLowerCase()));

function keyboardAxes() {
  const m = state.match;
  if (!m || !state.running || state.frozen) return;
  let a0 = 0;
  if (state.keys.has("w")) a0 += 1;
  if (state.keys.has("s")) a0 -= 1;
  if (state.mode !== "local") {
    if (state.keys.has("arrowup")) a0 += 1;
    if (state.keys.has("arrowdown")) a0 -= 1;
  }
  if (a0 !== 0 || m.inputs[0].axis !== 0) {
    if (a0 !== 0) sendInput(0, { target: null });
    if (m.inputs[0].axis !== a0) sendInput(0, { axis: a0 });
  }
  if (state.mode === "local") {
    let a1 = 0;
    if (state.keys.has("arrowup")) a1 += 1;
    if (state.keys.has("arrowdown")) a1 -= 1;
    if (a1 !== 0) sendInput(1, { target: null });
    if (m.inputs[1].axis !== a1) sendInput(1, { axis: a1 });
  }
}

// Pointer: vertical drag maps to paddle position on the arc.
function pointerTarget(e, seat) {
  const r = canvas.getBoundingClientRect();
  if (canvas.dataset.portrait === "1") {
    // Rotated arena: paddles ride the top/bottom caps, so horizontal drag steers.
    const nx = (e.clientX - r.left) / r.width; // 0 left .. 1 right
    const u = (nx - 0.5) * 2.4;
    // Both caps: +u moves toward world +y, which is screen right in the rotated view.
    return Math.max(-1, Math.min(1, u));
  }
  const ny = (e.clientY - r.top) / r.height; // 0 top .. 1 bottom
  return Math.max(-1, Math.min(1, (0.5 - ny) * 2.4));
}
canvas.addEventListener("pointerdown", (e) => {
  audio.unlock?.();
  if (!state.running) { startMatch(); }
  canvas.setPointerCapture?.(e.pointerId);
  const r = canvas.getBoundingClientRect();
  const seat = state.mode === "local" && e.clientX - r.left > r.width / 2 ? 1 : 0;
  state.pointers.set(e.pointerId, seat);
  sendInput(seat, { axis: 0, target: pointerTarget(e, seat) });
});
canvas.addEventListener("pointermove", (e) => {
  if (!state.pointers.has(e.pointerId)) return;
  const seat = state.pointers.get(e.pointerId);
  sendInput(seat, { target: pointerTarget(e, seat) });
});
function endPointer(e) { state.pointers.delete(e.pointerId); }
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);

$("p1-power-btn").addEventListener("click", () => pressPower(0));
$("p2-power-btn").addEventListener("click", () => pressPower(1));
$("btn-start").addEventListener("click", startMatch);
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => newMatch(b.dataset.mode)));
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});

// ---------- locker UI ----------
function renderLocker() {
  refreshCosmetics();
  const slots = $("locker-slots");
  slots.innerHTML = "";
  for (const [slot, label] of [["theme", "PADDLE CHASSIS"], ["trail", "BALL TRAIL"], ["badge", "BADGE"]]) {
    const div = document.createElement("div");
    div.className = "slot";
    const h = document.createElement("h3");
    h.textContent = label;
    const sel = document.createElement("select");
    sel.dataset.slot = slot;
    for (const p of PACKS) {
      const o = document.createElement("option");
      o.value = p.id;
      o.textContent = p.name + (isOwned(state.locker, p.id) ? "" : " (locked)");
      o.disabled = !isOwned(state.locker, p.id);
      if (state.locker.equipped[slot] === p.id) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener("change", () => {
      state.preview = null;
      writeLocker(equip(readLocker(), slot, sel.value));
      renderLocker();
    });
    div.append(h, sel);
    slots.appendChild(div);
  }
  const packs = $("locker-packs");
  packs.innerHTML = "";
  for (const p of [...PACKS, { ...ALL_ACCESS, chassis: PACKS[1].chassis, trail: PACKS[3].trail }]) {
    const owned = p.id === ALL_ACCESS.id ? (state.locker.owned || []).includes(ALL_ACCESS.id) : isOwned(state.locker, p.id);
    const div = document.createElement("div");
    div.className = "pack" + (owned ? " owned" : "");
    div.style.setProperty("--body", p.chassis.body);
    div.style.setProperty("--edge", p.chassis.edge);
    div.style.setProperty("--trail", p.trail.stops[1]);
    div.innerHTML = '<div class="swatch"></div><span class="pname"></span><span class="pprice"></span><span class="pstate"></span>';
    div.querySelector(".pname").textContent = p.name;
    div.querySelector(".pprice").textContent = p.priceLabel;
    div.querySelector(".pstate").textContent = owned ? "OWNED" : "LOCKED";
    if (p.id !== ALL_ACCESS.id) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = owned ? "EQUIP ALL" : "PREVIEW";
      btn.addEventListener("click", () => {
        if (owned) {
          let l = readLocker();
          for (const slot of ["theme", "trail", "badge"]) l = equip(l, slot, p.id);
          writeLocker(l);
          state.preview = null;
        } else {
          state.preview = p.id;
        }
        renderLocker();
      });
      div.appendChild(btn);
    }
    packs.appendChild(div);
  }
}
$("btn-locker").addEventListener("click", () => { renderLocker(); $("locker").hidden = false; });
$("btn-locker-close").addEventListener("click", () => { $("locker").hidden = true; state.preview = null; refreshCosmetics(); });
window.addEventListener("storage", (e) => { if (!e.key || e.key === LOCKER_KEY) refreshCosmetics(); });

// ---------- audio ----------
function sfx(kind, step = 0) {
  const pal = state.cosmetics.audio;
  try { audio.play(pal[kind] || "hardware-click", { step, pitchShift: pal.pitch || 1 }); } catch {}
}

function handleEvents() {
  const m = state.match;
  for (const ev of m.events) {
    if (ev.type === "hit") { sfx("hit", ev.clean ? 4 : 1); burst(ev.seat, ev.clean ? 10 : 6); }
    else if (ev.type === "power") { sfx("power", 6); burst(ev.seat, 22); state.flash = 1; }
    else if (ev.type === "wall") sfx("wall", 0);
    else if (ev.type === "arm") sfx("power", 2);
    else if (ev.type === "goal") { sfx("goal"); state.trail = []; }
    else if (ev.type === "matchover") onMatchOver();
  }
  m.events.length = 0;
}

function burst(seat, n) {
  const b = state.match.ball;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 60 + Math.random() * 180;
    state.particles.push({ x: b.x, y: b.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.45 });
  }
}

async function onMatchOver() {
  const m = state.match;
  state.running = false;
  const won = m.winner === 0;
  let streak = streakCount();
  if (state.mode === "daily") {
    if (won) streak = markDailyDone(state.dailyDate);
    const shards = won ? 25 + matchStars(m, 0) * 5 : 8;
    writeLocker(addShards(readLocker(), shards));
    refreshCosmetics();
    await submitDaily();
  } else {
    writeLocker(addShards(readLocker(), won ? 12 : 4));
    refreshCosmetics();
  }
  const ov = $("overlay");
  ov.hidden = false;
  $("overlay-kicker").textContent = modeTitle(state.mode) + " · MATCH OVER";
  const who = state.mode === "local" ? (won ? "P1 WINS" : "P2 WINS") : won ? "YOU WIN" : "BOT WINS";
  $("overlay-title").textContent = who + " " + m.score[0] + "–" + m.score[1];
  $("overlay-text").textContent = "Longest rally " + m.longestRally + " · Power shots " + m.stats.powerShots[0] + " · Score " + matchScore(m, 0);
  $("btn-start").textContent = "REMATCH";
  $("status").textContent = who;
  if (state.mode === "daily") {
    const card = state.serverCard || buildShareCard(state.dailyDate, m, 0, streak);
    $("share-card").textContent = card;
    $("share-card").hidden = false;
    $("btn-share").hidden = false;
  }
  updateLabels();
}

async function submitDaily() {
  const m = state.match;
  if (state.submitted) return;
  state.submitted = true;
  try {
    const boot = await fetch("./api/state").then((r) => r.json());
    const res = await fetch("./api/daily/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: boot.revision, date: state.dailyDate, inputs: m.log, untilMs: Math.ceil(m.timeMs) + 5, streak: streakCount() })
    });
    if (res.ok) {
      const j = await res.json();
      if (j.shareCard) { state.serverCard = j.shareCard; if (!$("share-card").hidden) $("share-card").textContent = j.shareCard; }
    }
  } catch { /* offline static bundle still shows the local share card */ }
}

$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; }
  catch { $("btn-share").textContent = "SELECT & COPY"; }
  setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1400);
});

// ---------- rendering ----------
let view = { scale: 1, cx: 0, cy: 0 };
function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  const portrait = r.height > r.width * 1.05;
  canvas.dataset.portrait = portrait ? "1" : "0";
  view.portrait = portrait;
  // Landscape: arena wide. Portrait: rotate arena so paddles sit top & bottom.
  const aw = (ARENA.A + 34) * 2, ah = (ARENA.B + 34) * 2;
  const scale = portrait ? Math.min(r.width / ah, r.height / aw) : Math.min(r.width / aw, r.height / ah);
  view.scale = scale * dpr;
  view.cx = canvas.width / 2;
  view.cy = canvas.height / 2;
}
window.addEventListener("resize", resize);

function worldToScreen(x, y) {
  if (view.portrait) return [view.cx + y * view.scale, view.cy + x * view.scale];
  return [view.cx + x * view.scale, view.cy - y * view.scale];
}

function drawArena() {
  const W = canvas.width, H = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#0f0d0b";
  ctx.fillRect(0, 0, W, H);
  // iron plate seams
  ctx.strokeStyle = "rgba(201,151,63,0.06)";
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 36 * view.scale / 0.6) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }

  const s = view.scale;
  const trace = (rx, ry) => {
    ctx.beginPath();
    for (let i = 0; i <= 120; i++) {
      const t = (i / 120) * Math.PI * 2;
      const [px, py] = worldToScreen(Math.cos(t) * rx, Math.sin(t) * ry);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  // outer brass rail
  trace(ARENA.A + 22, ARENA.B + 22);
  ctx.fillStyle = "#191512";
  ctx.fill();
  ctx.lineWidth = Math.max(2, 5 * s);
  ctx.strokeStyle = "#8a6828";
  ctx.stroke();
  // bowl
  trace(ARENA.A, ARENA.B);
  const g = ctx.createRadialGradient(view.cx, view.cy, 10, view.cx, view.cy, ARENA.A * s);
  g.addColorStop(0, "#2a241d");
  g.addColorStop(1, "#17130f");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = Math.max(2, 3 * s);
  ctx.strokeStyle = "#c9973f";
  ctx.stroke();

  // engraved meridian rings
  ctx.strokeStyle = "rgba(201,151,63,0.16)";
  ctx.lineWidth = 1;
  for (const k of [0.33, 0.66]) { trace(ARENA.A * k, ARENA.B * k); ctx.stroke(); }

  // tick marks around the rail
  ctx.strokeStyle = "rgba(240,212,154,0.55)";
  for (let i = 0; i < 48; i++) {
    const t = (i / 48) * Math.PI * 2;
    const [x1, y1] = worldToScreen(Math.cos(t) * (ARENA.A + 8), Math.sin(t) * (ARENA.B + 8));
    const [x2, y2] = worldToScreen(Math.cos(t) * (ARENA.A + (i % 4 === 0 ? 20 : 15)), Math.sin(t) * (ARENA.B + (i % 4 === 0 ? 20 : 15)));
    ctx.lineWidth = i % 4 === 0 ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  // center line
  ctx.setLineDash([6, 8]);
  ctx.strokeStyle = "rgba(243,234,217,0.22)";
  ctx.beginPath();
  const [ax, ay] = worldToScreen(0, -ARENA.B + 6);
  const [bx, by] = worldToScreen(0, ARENA.B - 6);
  ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  ctx.setLineDash([]);

  // goal mouths: highlight the scoring caps
  for (const seat of [0, 1]) {
    const c = seat === 0 ? Math.PI : 0;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = c - GOAL_HALF + (i / 40) * GOAL_HALF * 2;
      const [px, py] = worldToScreen(Math.cos(t) * (ARENA.A + 3), Math.sin(t) * (ARENA.B + 3));
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.lineWidth = Math.max(3, 7 * s);
    ctx.strokeStyle = seat === 0 ? "rgba(127,183,201,0.55)" : "rgba(228,87,46,0.55)";
    ctx.stroke();
  }
}

function drawPaddle(seat) {
  const m = state.match;
  const p = m.paddles[seat];
  const ch = state.cosmetics.chassis;
  const c = paddleCenterAngle(seat, p.u);
  const a = ARENA.A - 6, b = ARENA.B - 6;
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const t = c - PADDLE.HALF + (i / 24) * PADDLE.HALF * 2;
    pts.push(worldToScreen(Math.cos(t) * a, Math.sin(t) * b));
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const path = () => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
  // glow
  path();
  ctx.lineWidth = Math.max(10, 26 * view.scale);
  ctx.strokeStyle = p.armed ? "rgba(228,87,46,0.55)" : ch.glow;
  ctx.stroke();
  // chassis body
  path();
  ctx.lineWidth = Math.max(7, 17 * view.scale);
  ctx.strokeStyle = ch.body;
  ctx.stroke();
  // edge trim
  path();
  ctx.lineWidth = Math.max(2, 4 * view.scale);
  ctx.strokeStyle = ch.edge;
  ctx.stroke();
  // pattern details
  ctx.fillStyle = ch.core;
  const marks = ch.pattern === "facet" ? 5 : ch.pattern === "flare" ? 7 : 4;
  for (let i = 1; i < marks; i++) {
    const t = c - PADDLE.HALF + (i / marks) * PADDLE.HALF * 2;
    const [x, y] = worldToScreen(Math.cos(t) * a, Math.sin(t) * b);
    ctx.beginPath();
    if (ch.pattern === "facet") {
      const r = Math.max(2, 4 * view.scale);
      ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
    } else ctx.arc(x, y, Math.max(1.5, 3 * view.scale), 0, Math.PI * 2);
    ctx.fill();
  }
  if (p.power >= 1) {
    const [x, y] = worldToScreen(Math.cos(c) * (a - 34), Math.sin(c) * (b - 34));
    ctx.fillStyle = p.armed ? "#ff7a4a" : "#f0d49a";
    ctx.beginPath(); ctx.arc(x, y, Math.max(3, 5 * view.scale), 0, Math.PI * 2); ctx.fill();
  }
}

function drawBall() {
  const m = state.match;
  const tr = state.cosmetics.trail;
  const pts = state.trail;
  for (let i = 1; i < pts.length; i++) {
    const f = i / pts.length;
    const [x1, y1] = worldToScreen(pts[i - 1].x, pts[i - 1].y);
    const [x2, y2] = worldToScreen(pts[i].x, pts[i].y);
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.lineWidth = Math.max(1, ARENA.BALL_R * 2 * view.scale * tr.width * f);
    ctx.strokeStyle = f > 0.66 ? tr.stops[0] : f > 0.33 ? tr.stops[1] : tr.stops[2];
    ctx.globalAlpha = 0.25 + 0.7 * f;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (m.phase === "serve" || m.phase === "matchover") {
    if (m.phase === "matchover") return;
  }
  const [x, y] = worldToScreen(m.ball.x, m.ball.y);
  const r = Math.max(4, ARENA.BALL_R * view.scale);
  ctx.beginPath();
  ctx.arc(x, y, r * 1.9, 0, Math.PI * 2);
  ctx.fillStyle = tr.stops[1];
  ctx.globalAlpha = 0.28;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = "#fff6e4";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#c9973f";
  ctx.stroke();
}

function drawParticles(dt) {
  for (const p of state.particles) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const p of state.particles) {
    const [x, y] = worldToScreen(p.x, p.y);
    ctx.globalAlpha = Math.max(0, p.life / 0.45);
    ctx.fillStyle = state.cosmetics.trail.stops[0];
    ctx.fillRect(x - 2, y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
}

function drawServeCue() {
  const m = state.match;
  if (m.phase !== "serve" || !state.running) return;
  const [x, y] = worldToScreen(0, 0);
  ctx.fillStyle = "rgba(243,234,217,0.85)";
  ctx.font = "800 " + Math.round(Math.max(14, 26 * view.scale)) + "px Arial Narrow, Arial";
  ctx.textAlign = "center";
  ctx.fillText(String(Math.max(1, Math.ceil(m.serveInMs / 400))), x, y - 18 * view.scale);
}

function render(dt) {
  drawArena();
  if (state.flash > 0) {
    ctx.fillStyle = "rgba(255,200,120," + (state.flash * 0.18).toFixed(3) + ")";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    state.flash = Math.max(0, state.flash - dt * 3);
  }
  drawPaddle(0);
  drawPaddle(1);
  drawParticles(dt);
  drawBall();
  drawServeCue();
}

function frame(ts) {
  const dt = Math.min(0.05, state.lastTs ? (ts - state.lastTs) / 1000 : 0.016);
  state.lastTs = ts;
  const m = state.match;
  if (m && state.running && !state.frozen) {
    keyboardAxes();
    advance(m, dt * 1000);
    handleEvents();
    if (m.phase === "play") {
      state.trail.push({ x: m.ball.x, y: m.ball.y });
      const maxTrail = 60 + Math.round(state.cosmetics.trail.width * 20);
      if (state.trail.length > maxTrail) state.trail.shift();
    }
    if (m.phase === "play") {
      $("status").textContent = (m.paddles[0].armed || m.paddles[1].armed) ? "POWER ARMED · CURVE SHOT READY" : m.rally >= 6 ? "HYPER RALLY ×" + m.rally : "RALLY LIVE · SPEED " + Math.round(m.ball.speed);
    } else if (m.phase === "serve") $("status").textContent = "SERVE";
    updateLabels();
  }
  render(dt);
  requestAnimationFrame(frame);
}

// ---------- test / capture hooks ----------
function snapshot() {
  const m = state.match;
  return {
    mode: state.mode, phase: m.phase, score: m.score.slice(), rally: m.rally, running: state.running,
    cosmetics: { theme: state.cosmetics.themeId, trail: state.cosmetics.trailId, badge: state.cosmetics.badgeId },
    locker: state.locker,
    overflow: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight + 1
  };
}

window.__SPIREPONG__ = {
  snapshot,
  setMode: (mode) => newMatch(mode),
  start: () => startMatch(),
  openLocker: () => { renderLocker(); $("locker").hidden = false; },
  showcase() {
    // Deterministic lively mid-rally tableau for screenshots.
    state.showcase = true;
    newMatch("bot");
    const m = state.match;
    startMatch();
    let guard = 0;
    while (guard++ < 240 * 40 && !(m.phase === "play" && m.rally >= 5 && Math.abs(m.ball.x) < 160)) {
      // steer player toward the ball like a skilled pointer user
      if (m.phase === "play" && m.ball.vx < 0) {
        const t = Math.max(-1, Math.min(1, Math.asin(Math.max(-1, Math.min(1, m.ball.y / ARENA.B))) / PADDLE.TRAVEL));
        applyInput(m, { seat: 0, target: t });
      }
      if (m.paddles[0].power >= 1 && !m.paddles[0].armed) armPower(m, 0);
      advance(m, 1000 / 240);
      if (m.phase === "play") {
        state.trail.push({ x: m.ball.x, y: m.ball.y });
        if (state.trail.length > 80) state.trail.shift();
      }
      m.events.length = 0;
      if (m.phase === "matchover") break;
    }
    state.frozen = true;
    hideOverlay();
    updateLabels();
    $("status").textContent = m.paddles[0].armed ? "POWER ARMED · CURVE SHOT READY" : "HYPER RALLY ×" + m.rally;
    render(0);
    return snapshot();
  }
};

window.__FORGE_SMOKE__ = () => {
  const m = state.match;
  advance(m, 2500);
  const ok = !!m && canvas.width > 0 && document.documentElement.scrollWidth <= innerWidth;
  return { ok, phase: m.phase, mode: state.mode };
};

// ---------- boot ----------
refreshCosmetics();
newMatch("bot");
resize();
fetch("./api/state").then((r) => (r.ok ? r.json() : null)).then((j) => {
  if (j && j.daily && j.daily.dateStr) state.dailyDate = j.daily.dateStr;
}).catch(() => {});
requestAnimationFrame(frame);

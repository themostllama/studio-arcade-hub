import {
  CAMPAIGN, COLORS, PALETTE, COLOR_INFO, PHYS, IN, TILE, DT,
  createWorld, stepWorld, getCampaignLevel, getDailyLevel, utcDateKey,
  scoreRun, buildDailyShareCard, tileAt, paintAt, isSolid, conduitPowered
} from "./shared/engine.mjs";
import { SOLUTIONS, solutionForLevel } from "./shared/solutions.mjs";

const canvas = document.getElementById("gallery");
const ctx = canvas.getContext("2d");
const $ = (id) => document.getElementById(id);

const state = {
  mode: "campaign",
  roomId: 1,
  date: utcDateKey(),
  level: null,
  world: null,
  revision: 0,
  progress: { levels: [], dailyRuns: [] },
  selected: "coral",
  keys: new Set(),
  touch: { left: false, right: false, up: false, jump: false },
  pendingPaint: null,
  pendingAim: null,
  recorder: [],
  recMask: 0,
  recColor: null,
  recAim: null,
  recFrames: 0,
  acc: 0,
  last: performance.now(),
  startedAt: performance.now(),
  won: false,
  particles: [],
  splats: [],
  hint: null,
  speedrunStart: 0,
  speedrunElapsed: 0,
  muted: false,
  shake: 0,
  flash: 0
};

try { state.muted = localStorage.getItem("chromashift_muted") === "1"; } catch {}

// ---------------- audio ----------------
let actx = null;
function ac() {
  if (state.muted) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function tone(freq, dur, type = "sine", gain = 0.12, slide = 0) {
  const a = ac();
  if (!a) return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, a.currentTime);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), a.currentTime + dur);
  g.gain.setValueAtTime(gain, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  o.connect(g).connect(a.destination);
  o.start();
  o.stop(a.currentTime + dur + 0.02);
}
function noisePop(gain = 0.18) {
  const a = ac();
  if (!a) return;
  const len = Math.floor(a.sampleRate * 0.08);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 1400;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start();
}
const sfx = {
  splash() { noisePop(0.22); tone(520, 0.09, "triangle", 0.1, 380); },
  bounce() { tone(180, 0.22, "sine", 0.16, 420); tone(360, 0.18, "triangle", 0.06, 300); },
  ice() { tone(1320, 0.16, "sine", 0.07, 400); tone(1980, 0.12, "triangle", 0.04); },
  jump() { tone(420, 0.08, "square", 0.04, 180); },
  prism() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.35, "sine", 0.08), i * 70));
  },
  win() {
    [392, 494, 587, 784, 988].forEach((f, i) => setTimeout(() => tone(f, 0.5, "triangle", 0.09), i * 90));
  },
  death() { tone(220, 0.25, "sawtooth", 0.06, -120); },
  land() { tone(140, 0.06, "sine", 0.05); }
};

// ---------------- level loading ----------------
async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}

function localLevel() {
  if (state.mode === "daily") return getDailyLevel(state.date);
  return getCampaignLevel(state.roomId);
}

async function loadLevel() {
  const q = state.mode === "daily"
    ? "/api/level?mode=daily&date=" + state.date
    : "/api/level?mode=" + state.mode + "&id=" + state.roomId;
  const r = await api(q);
  state.level = r.ok && r.data.level ? r.data.level : localLevel();
  if (r.ok && Number.isInteger(r.data.revision)) state.revision = r.data.revision;
  state.world = createWorld(state.level);
  state.won = false;
  portalGameplayStart();
  state.recorder = [];
  state.recFrames = 0;
  state.recMask = 0;
  state.particles = [];
  state.splats = [];
  state.hint = null;
  state.startedAt = performance.now();
  $("banner").hidden = true;
  $("share-card").hidden = true;
  renderMeta();
}

function renderMeta() {
  const lvl = state.level;
  if (!lvl) return;
  $("room-kicker").textContent = state.mode === "daily" ? "DAILY PALETTE " + state.date : state.mode === "speedrun" ? "SPEEDRUN PRISM · ROOM " + String(lvl.id).padStart(2, "0") : "ROOM " + String(lvl.id).padStart(2, "0");
  $("room-name").textContent = lvl.name;
  $("room-brief").textContent = lvl.teaches || "";
  const list = $("room-list");
  list.innerHTML = "";
  const done = new Set((state.progress.levels || []).map((l) => l.levelId));
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = "<span>" + String(c.id).padStart(2, "0") + " " + c.name + "</span><span>" + (done.has("campaign:" + c.id) ? "★" : "") + "</span>";
    if (c.id === state.roomId && state.mode !== "daily") b.classList.add("active");
    if (done.has("campaign:" + c.id)) b.classList.add("done");
    b.addEventListener("click", () => { state.roomId = c.id; if (state.mode === "daily") setMode("campaign"); else loadLevel(); });
    li.appendChild(b);
    list.appendChild(li);
  }
  $("revision-pill").textContent = "REV " + state.revision;
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  if (mode === "speedrun") {
    state.roomId = 1;
    state.speedrunStart = performance.now();
    state.speedrunElapsed = 0;
  }
  if (mode === "daily") state.date = utcDateKey();
  loadLevel();
}

// ---------------- input ----------------
function currentMask() {
  let m = 0;
  const k = state.keys;
  if (k.has("ArrowLeft") || k.has("KeyA") || state.touch.left) m |= IN.L;
  if (k.has("ArrowRight") || k.has("KeyD") || state.touch.right) m |= IN.R;
  if (k.has("ArrowUp") || k.has("KeyW") || state.touch.up) m |= IN.U;
  if (k.has("ArrowDown") || k.has("KeyS")) m |= IN.D;
  if (k.has("Space") || k.has("KeyK") || state.touch.jump) m |= IN.J;
  return m;
}

function selectColor(c) {
  state.selected = c;
  document.querySelectorAll(".swatch").forEach((b) => b.classList.toggle("active", b.dataset.color === c));
}

function queuePaint(color, aim) {
  if (color) selectColor(color);
  state.pendingPaint = state.selected;
  state.pendingAim = aim || null;
}

window.addEventListener("keydown", (e) => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  state.keys.add(e.code);
  if (e.code === "Digit1") queuePaint("coral");
  if (e.code === "Digit2") queuePaint("cobalt");
  if (e.code === "Digit3") queuePaint("marigold");
  if (e.code === "Digit4") queuePaint("emerald");
  if (e.code === "KeyR") loadLevel();
  ac();
});
window.addEventListener("keyup", (e) => state.keys.delete(e.code));

function canvasTile(ev) {
  const rect = canvas.getBoundingClientRect();
  const sx = canvas.width / rect.width;
  const sy = canvas.height / rect.height;
  const px = (ev.clientX - rect.left) * sx;
  const py = (ev.clientY - rect.top) * sy;
  const view = viewTransform();
  return { x: Math.floor((px - view.ox) / view.scale), y: Math.floor((py - view.oy) / view.scale) };
}
canvas.addEventListener("pointerdown", (e) => {
  ac();
  const t = canvasTile(e);
  queuePaint(state.selected, t);
});

document.querySelectorAll(".swatch").forEach((b) => b.addEventListener("click", () => { selectColor(b.dataset.color); ac(); }));
document.querySelectorAll("[data-splash]").forEach((b) => {
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); queuePaint(b.dataset.splash); ac(); });
});
document.querySelectorAll("[data-hold]").forEach((b) => {
  const key = b.dataset.hold;
  const on = (e) => { e.preventDefault(); state.touch[key] = true; ac(); };
  const off = (e) => { e.preventDefault(); state.touch[key] = false; };
  b.addEventListener("pointerdown", on);
  b.addEventListener("pointerup", off);
  b.addEventListener("pointercancel", off);
  b.addEventListener("pointerleave", off);
});
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("btn-reset").addEventListener("click", () => loadLevel());
$("btn-mute").addEventListener("click", () => {
  state.muted = !state.muted;
  try { localStorage.setItem("chromashift_muted", state.muted ? "1" : "0"); } catch {}
  $("btn-mute").textContent = state.muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", state.muted ? "true" : "false");
});
$("btn-mute").textContent = state.muted ? "SOUND OFF" : "SOUND ON";

$("btn-hint").addEventListener("click", () => {
  const sol = solutionForLevel(state.level);
  if (!sol) return;
  const paints = sol.filter((s) => (s[1] & IN.P) && s[2]).map((s) => COLOR_INFO[s[2]].name + (s[3] ? " on the marked surface" : ""));
  state.hint = paints.length ? "Try: " + paints.join(" → ") : "Walk through the prism switch to flood the room.";
  $("status-line").textContent = state.hint.toUpperCase();
});

// ---------------- recording ----------------
function recordFrame(mask, color, aim) {
  if (state.recFrames > 0 && mask === state.recMask && color === state.recColor && !aim) {
    state.recFrames++;
    return;
  }
  if (state.recFrames > 0) {
    const seg = [state.recFrames, state.recMask];
    if (state.recColor) seg.push(state.recColor);
    if (state.recAim) { if (!state.recColor) seg.push(null); seg.push(state.recAim); }
    state.recorder.push(seg);
  }
  state.recMask = mask;
  state.recColor = color;
  state.recAim = aim;
  state.recFrames = 1;
}
function flushRecording() {
  const out = state.recorder.slice();
  if (state.recFrames > 0) {
    const seg = [state.recFrames, state.recMask];
    if (state.recColor) seg.push(state.recColor);
    if (state.recAim) { if (!state.recColor) seg.push(null); seg.push(state.recAim); }
    out.push(seg);
  }
  return out;
}

// ---------------- simulation ----------------
function handleEvents(events) {
  for (const ev of events) {
    if (ev.type === "splash") sfx.splash();
    if (ev.type === "paint" && ev.cells) {
      for (const c of ev.cells) burst(c.x, c.y, ev.color);
      if (ev.color === "cobalt") sfx.ice();
    }
    if (ev.type === "bounce") { sfx.bounce(); state.shake = 4; }
    if (ev.type === "jump") sfx.jump();
    if (ev.type === "land") sfx.land();
    if (ev.type === "prism") { sfx.prism(); state.flash = 1; }
    if (ev.type === "death") sfx.death();
    if (ev.type === "win") onWin();
  }
}

function burst(tx, ty, color) {
  const view = { tx, ty };
  state.splats.push({ x: tx + 0.5, y: ty + 0.5, color, r: 0.2, life: 1 });
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 1.5 + Math.random() * 3.5;
    state.particles.push({ x: tx + 0.5, y: ty + 0.4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2, color, life: 1 });
  }
  void view;
}

async function onWin() {
  if (state.won) return;
  state.won = true;
  portalGameplayEnd();
  sfx.win();
  const w = state.world;
  const timeMs = Math.round((performance.now() - state.startedAt));
  const scoring = scoreRun(state.level, w.shifts, timeMs, w.deaths);
  $("stat-stars").textContent = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  const banner = $("banner");
  banner.hidden = false;
  banner.textContent = "PORTAL OPEN\n" + w.shifts + " SHIFTS · PAR " + state.level.par;
  const segments = flushRecording();
  const body = {
    expectedRevision: state.revision,
    mode: state.mode,
    roomId: state.roomId,
    date: state.date,
    segments,
    timeMs
  };
  const r = await api("/api/solve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r.ok) {
    state.revision = r.data.revision ?? state.revision;
    if (r.data.state) state.progress = r.data.state;
    if (r.data.shareCard) {
      $("share-card").hidden = false;
      $("share-card").textContent = r.data.shareCard;
    }
  } else if (state.mode === "daily") {
    $("share-card").hidden = false;
    $("share-card").textContent = buildDailyShareCard(state.date, state.level, w.shifts, timeMs);
  }
  $("revision-pill").textContent = "REV " + state.revision;
  renderMeta();
  if (state.mode === "speedrun" && state.roomId < 8) {
    setTimeout(() => { state.roomId++; loadLevel(); }, 900);
  } else if (state.mode === "campaign" && state.roomId < 8) {
    setTimeout(() => { if (state.won) { state.roomId++; loadLevel(); } }, 1400);
  } else if (state.mode === "speedrun") {
    state.speedrunElapsed = performance.now() - state.speedrunStart;
    banner.textContent = "PRISM RUN COMPLETE\n" + (state.speedrunElapsed / 1000).toFixed(1) + "s";
  }
}

function tickSim() {
  const w = state.world;
  if (!w || state.won) return;
  let mask = currentMask();
  let color = null;
  let aim = null;
  if (state.pendingPaint) {
    mask |= IN.P;
    color = state.pendingPaint;
    aim = state.pendingAim;
    state.pendingPaint = null;
    state.pendingAim = null;
  }
  stepWorld(w, mask, { color: color || state.selected, ...(aim ? { aim } : {}) });
  recordFrame(mask, color, aim);
  handleEvents(w.events);
}

// ---------------- rendering ----------------
function viewTransform() {
  const lvl = state.level;
  const W = canvas.width, H = canvas.height;
  const cols = lvl ? lvl.w : 32;
  const rows = lvl ? lvl.h : 18;
  const ww = cols * TILE;
  // Gallery framing: crop the empty clerestory and, on narrow frames, follow the runner
  // so tiles stay large enough to read paint colors.
  const topRow = 8.0;
  const bandH = rows * TILE - topRow * TILE;
  const aspect = W / H;
  const visibleCols = aspect < 1.25 ? 15 : state.frameAll ? Math.min(cols, 18) : Math.min(cols, 21);
  const scale = Math.min((W * 0.985) / (visibleCols * TILE), (H * 0.97) / bandH);
  let ox = (W - ww * scale) / 2;
  if (ww * scale > W) {
    const px = state.world ? (state.world.player.x + PHYS.pw / 2) * TILE * scale : 0;
    ox = Math.min(0, Math.max(W - ww * scale, W / 2 - px));
  }
  const oy = H - rows * TILE * scale - H * 0.015;
  return { scale, ox, oy };
}

function resizeCanvas() {
  const wrap = canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(320, Math.floor(rect.width * dpr));
  const h = Math.max(200, Math.floor(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

const AMBIENT_WASH = {
  chalk: "rgba(244,240,232,0)",
  coral: "rgba(255,79,94,0.16)",
  cobalt: "rgba(37,137,255,0.16)",
  marigold: "rgba(255,183,3,0.18)",
  emerald: "rgba(16,217,125,0.16)"
};

function drawBackground(w) {
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = "#f7f3ea";
  ctx.fillRect(0, 0, W, H);
  // sunlit gallery arches
  ctx.save();
  ctx.strokeStyle = "rgba(29,36,51,0.10)";
  ctx.lineWidth = 10;
  for (let i = 0; i < 4; i++) {
    const x = W * (0.12 + i * 0.25);
    ctx.beginPath();
    ctx.moveTo(x - W * 0.09, H * 0.78);
    ctx.lineTo(x - W * 0.09, H * 0.34);
    ctx.arc(x, H * 0.34, W * 0.09, Math.PI, 0);
    ctx.lineTo(x + W * 0.09, H * 0.78);
    ctx.stroke();
  }
  // color-field mural bands
  const bands = [PALETTE.coral, PALETTE.marigold, PALETTE.emerald, PALETTE.cobalt];
  bands.forEach((c, i) => {
    ctx.globalAlpha = 0.13;
    ctx.fillStyle = c;
    ctx.fillRect(W * (0.04 + i * 0.24), H * 0.06, W * 0.16, H * 0.16);
  });
  ctx.restore();
  // sunbeam
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = "#ffe08a";
  ctx.beginPath();
  ctx.moveTo(W * 0.62, 0);
  ctx.lineTo(W * 0.86, 0);
  ctx.lineTo(W * 0.58, H);
  ctx.lineTo(W * 0.30, H);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (w) {
    ctx.fillStyle = AMBIENT_WASH[w.ambient] || "rgba(0,0,0,0)";
    ctx.fillRect(0, 0, W, H);
  }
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

function drawTile(w, x, y, t) {
  const px = x * TILE, py = y * TILE;
  const paint = paintAt(w, x, y);
  if (t === "#") {
    ctx.fillStyle = "#e4dccb";
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = "#cfc4ae";
    ctx.fillRect(px, py + TILE - 7, TILE, 7);
    ctx.strokeStyle = "rgba(29,36,51,0.18)";
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2);
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fillRect(px + 4, py + 4, TILE - 12, 4);
  } else if (t === "=" || t === "c") {
    ctx.fillStyle = paint ? PALETTE[paint] : "#fbf8f1";
    ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
    ctx.strokeStyle = "#1d2433";
    ctx.lineWidth = 3;
    ctx.strokeRect(px + 2, py + 2, TILE - 4, TILE - 4);
    if (!paint) {
      ctx.strokeStyle = "rgba(29,36,51,0.25)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px + 8, py + TILE - 8);
      ctx.lineTo(px + TILE - 8, py + 8);
      ctx.stroke();
    } else {
      // paint drips
      ctx.fillStyle = PALETTE[paint];
      ctx.beginPath();
      ctx.ellipse(px + 12, py + TILE - 2, 5, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      if (paint === "coral") {
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(px + 8, py + 26);
        ctx.quadraticCurveTo(px + 20, py + 12, px + 32, py + 26);
        ctx.stroke();
      }
    }
    if (t === "c") {
      ctx.fillStyle = paint === "marigold" ? "#fff" : "#1d2433";
      ctx.font = "bold 16px sans-serif";
      ctx.fillText("⚡", px + 11, py + 27);
    }
  } else if (t === "^") {
    const moss = paint === "emerald";
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(px + 2 + i * 13, py + TILE);
      ctx.lineTo(px + 8 + i * 13, py + (moss ? 16 : 6));
      ctx.lineTo(px + 14 + i * 13, py + TILE);
      ctx.closePath();
      ctx.fillStyle = moss ? PALETTE.emerald : "#ff4f5e";
      ctx.fill();
      ctx.strokeStyle = "#1d2433";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  } else if (t === "|") {
    const open = conduitPowered(w);
    ctx.fillStyle = open ? "rgba(255,183,3,0.25)" : "#ffb703";
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(px + 6 + i * 11, py, 5, TILE);
    }
    ctx.strokeStyle = "#1d2433";
    ctx.lineWidth = 2;
    if (!open) {
      ctx.strokeRect(px + 4, py + 2, TILE - 8, TILE - 4);
    }
  } else if (t === "~") {
    const solid = isSolid(w, x, y);
    ctx.fillStyle = solid ? "rgba(37,137,255,0.85)" : "rgba(37,137,255,0.16)";
    ctx.fillRect(px + 1, py + 2, TILE - 2, TILE - 4);
    ctx.strokeStyle = solid ? "#0b3d91" : "rgba(37,137,255,0.7)";
    ctx.setLineDash(solid ? [] : [5, 4]);
    ctx.lineWidth = 3;
    ctx.strokeRect(px + 2, py + 3, TILE - 4, TILE - 6);
    ctx.setLineDash([]);
    if (solid) {
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.beginPath();
      ctx.moveTo(px + 6, py + 12);
      ctx.lineTo(px + 18, py + 8);
      ctx.stroke();
    }
  } else if (t === "v") {
    ctx.fillStyle = paint === "emerald" ? "#d9fbe9" : "#f3efe6";
    ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.strokeStyle = paint === "emerald" ? "#0a8f52" : "#8d8474";
    ctx.lineWidth = 3;
    ctx.strokeRect(px + 4, py + 4, TILE - 8, TILE - 8);
    if (paint === "emerald") {
      ctx.strokeStyle = PALETTE.emerald;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(px + 20, py + TILE);
      ctx.bezierCurveTo(px + 6, py + 26, px + 34, py + 16, px + 20, py);
      ctx.stroke();
      ctx.fillStyle = "#0a8f52";
      ctx.beginPath();
      ctx.ellipse(px + 12, py + 16, 6, 3, -0.6, 0, Math.PI * 2);
      ctx.ellipse(px + 28, py + 26, 6, 3, 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (t === "X") {
    const cx = px + TILE / 2, cy = py + TILE / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#fff";
    ctx.fillRect(-12, -12, 24, 24);
    ctx.strokeStyle = "#1d2433";
    ctx.lineWidth = 3;
    ctx.strokeRect(-12, -12, 24, 24);
    ctx.restore();
    ctx.fillStyle = PALETTE[w.ambient] || PALETTE.cobalt;
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPortal(w) {
  if (!w.portal) return;
  const o = w.portal;
  const px = o.x * TILE, py = (o.y - 1) * TILE;
  const t = performance.now() / 400;
  ctx.save();
  ctx.translate(px + TILE / 2, py + TILE);
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = [PALETTE.coral, PALETTE.marigold, PALETTE.emerald, PALETTE.cobalt][i];
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(0, 0, 16 + i * 4, 30 + i * 3, 0, Math.PI, 0);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.beginPath();
  ctx.ellipse(0, -6, 12, 24, 0, Math.PI, 0);
  ctx.fill();
  ctx.restore();
  void t;
}

function drawLifts(w) {
  const powered = conduitPowered(w);
  for (const l of w.lifts) {
    const px = l.x * TILE, py = l.cy * TILE;
    ctx.fillStyle = powered ? PALETTE.marigold : "#cfc4ae";
    ctx.fillRect(px, py, l.w * TILE, 0.35 * TILE);
    ctx.strokeStyle = "#1d2433";
    ctx.lineWidth = 3;
    ctx.strokeRect(px, py, l.w * TILE, 0.35 * TILE);
    ctx.fillStyle = "#1d2433";
    ctx.fillRect(px + l.w * TILE / 2 - 2, 0, 4, py);
  }
}

function drawPlayer(w) {
  const p = w.player;
  const px = (p.x + PHYS.pw / 2) * TILE;
  const py = (p.y + PHYS.ph) * TILE;
  const sq = p.squash || 0;
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(p.face < 0 ? -1 : 1, 1);
  // shadow
  ctx.fillStyle = "rgba(29,36,51,0.15)";
  ctx.beginPath();
  ctx.ellipse(0, 2, 14, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  // body
  ctx.fillStyle = "#fffdf8";
  ctx.strokeStyle = "#1d2433";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, -16 + sq * 4, 12 + sq * 3, 16 - sq * 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // scarf
  ctx.fillStyle = PALETTE[state.selected] || PALETTE.coral;
  ctx.beginPath();
  ctx.moveTo(-8, -24);
  ctx.quadraticCurveTo(-22, -20, -26, -10);
  ctx.quadraticCurveTo(-16, -14, -6, -18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // head
  ctx.fillStyle = "#fff7ea";
  ctx.beginPath();
  ctx.arc(2, -30, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#1d2433";
  ctx.beginPath();
  ctx.arc(5, -31, 2, 0, Math.PI * 2);
  ctx.fill();
  // glow
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = PALETTE[state.selected];
  ctx.beginPath();
  ctx.arc(0, -18, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawParticles(dt) {
  for (const p of state.particles) {
    p.life -= dt * 1.4;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 8 * dt;
    if (p.life <= 0) continue;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = PALETTE[p.color];
    ctx.beginPath();
    ctx.arc(p.x * TILE, p.y * TILE, 4 + 4 * p.life, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  state.particles = state.particles.filter((p) => p.life > 0);
}

function draw() {
  resizeCanvas();
  const w = state.world;
  ctx.save();
  if (state.shake > 0) {
    ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
    state.shake *= 0.85;
    if (state.shake < 0.2) state.shake = 0;
  }
  drawBackground(w);
  if (!w) { ctx.restore(); return; }
  const view = viewTransform();
  ctx.translate(view.ox, view.oy);
  ctx.scale(view.scale, view.scale);

  // hanging gallery banners: Bauhaus color-field panels suspended from the clerestory
  {
    const cols = [PALETTE.coral, PALETTE.marigold, PALETTE.emerald, PALETTE.cobalt];
    const spots = [3.2, 10.5, 18.2, 25.4];
    spots.forEach((sx, i) => {
      const x = sx * TILE;
      const top = 5.6 * TILE + (i % 2) * 14;
      const bw = 2.6 * TILE;
      const bh = (4.2 + (i % 2) * 0.8) * TILE;
      ctx.fillStyle = "rgba(29,36,51,0.10)";
      ctx.fillRect(x + 8, top + 8, bw, bh);
      ctx.fillStyle = cols[i];
      ctx.globalAlpha = 0.88;
      ctx.fillRect(x, top, bw, bh);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fbf8f1";
      if (i === 0) { ctx.beginPath(); ctx.arc(x + bw / 2, top + bh * 0.55, bw * 0.28, 0, Math.PI * 2); ctx.fill(); }
      if (i === 1) { ctx.beginPath(); ctx.moveTo(x + bw * 0.2, top + bh * 0.75); ctx.lineTo(x + bw * 0.5, top + bh * 0.25); ctx.lineTo(x + bw * 0.8, top + bh * 0.75); ctx.closePath(); ctx.fill(); }
      if (i === 2) { ctx.fillRect(x + bw * 0.22, top + bh * 0.3, bw * 0.56, bh * 0.4); }
      if (i === 3) { ctx.beginPath(); ctx.moveTo(x + bw / 2, top + bh * 0.25); ctx.lineTo(x + bw * 0.78, top + bh * 0.55); ctx.lineTo(x + bw / 2, top + bh * 0.85); ctx.lineTo(x + bw * 0.22, top + bh * 0.55); ctx.closePath(); ctx.fill(); }
      ctx.strokeStyle = "#1d2433";
      ctx.lineWidth = 3;
      ctx.strokeRect(x, top, bw, bh);
      ctx.beginPath();
      ctx.moveTo(x + bw / 2, 0);
      ctx.lineTo(x + bw / 2, top);
      ctx.stroke();
    });
  }

  // floor shadow band
  for (let y = 0; y < w.h; y++) {
    for (let x = 0; x < w.w; x++) {
      const t = w.tiles[y][x];
      if (t !== ".") drawTile(w, x, y, t);
    }
  }
  // prism markers sit in empty cells
  for (const s of w.prisms) drawTile(w, s.x, s.y, "X");
  drawLifts(w);
  drawPortal(w);
  drawPlayer(w);
  drawParticles(1 / 60);

  if (state.hint && state.level) {
    const sol = solutionForLevel(state.level) || [];
    for (const seg of sol) {
      if (seg[3]) {
        ctx.strokeStyle = PALETTE[seg[2]] || "#1d2433";
        ctx.lineWidth = 4;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(seg[3].x * TILE + 3, seg[3].y * TILE + 3, TILE - 6, TILE - 6);
        ctx.setLineDash([]);
      }
    }
  }
  ctx.restore();

  if (state.flash > 0) {
    ctx.fillStyle = "rgba(255,255,255," + (state.flash * 0.35) + ")";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    state.flash -= 0.04;
  }
  updateHud();
}

function updateHud() {
  const w = state.world;
  if (!w) return;
  $("stat-shifts").textContent = String(w.shifts);
  $("stat-par").textContent = String(state.level.par);
  const t = state.mode === "speedrun" ? (performance.now() - state.speedrunStart) / 1000 : (performance.now() - state.startedAt) / 1000;
  $("stat-time").textContent = t.toFixed(1);
  $("stat-ambient").textContent = w.ambient.toUpperCase();
  $("shift-readout").textContent = "SHIFTS " + w.shifts + " / PAR " + state.level.par;
  $("portal-line").textContent = w.won ? "CHROMATIC PORTAL REACHED" : "PORTAL AWAITS";
}

function frame(now) {
  const dt = Math.min(0.05, (now - state.last) / 1000);
  state.last = now;
  state.acc += dt;
  let steps = 0;
  while (state.acc >= DT && steps < 8) {
    tickSim();
    state.acc -= DT;
    steps++;
  }
  draw();
  requestAnimationFrame(frame);
}

async function boot() {
  const r = await api("/api/state");
  if (r.ok) {
    state.revision = r.data.revision || 0;
    state.progress = r.data;
  }
  await loadLevel();
  requestAnimationFrame(frame);
}

window.__CHROMASHIFT__ = {
  state,
  loadLevel,
  setMode,
  queuePaint,
  selectColor,
  demoPaint() {
    state.frameAll = true;
    // stage a vivid mid-paint moment for captures
    const w = state.world;
    if (!w) return;
    const colors = ["coral", "cobalt", "emerald", "marigold"];
    let i = 0;
    for (let y = 0; y < w.h; y++) {
      for (let x = 0; x < w.w; x++) {
        const t = w.tiles[y][x];
        if ((t === "=" || t === "^" || t === "v" || t === "c" || t === "~") && !w.paint[y][x]) {
          w.paint[y][x] = colors[i % colors.length];
          burst(x, y, colors[i % colors.length]);
          i++;
        }
      }
    }
    // park the runner mid-gallery so the framed shot shows the painted route
    if (state.frameAll) {
      w.player.x = Math.min(w.w - 3, 13) ;
    }
  }
};

window.__FORGE_SMOKE__ = () => {
  const w = state.world;
  return { ok: !!w && !!canvas.getContext("2d"), room: state.level ? state.level.id || state.level.template : null, shifts: w ? w.shifts : 0 };
};

boot();

// Optional web-portal ad hooks (AdBridge). Every call is a safe no-op when window.AdBridge is absent.
function portalGameplayStart() {
  try { window.AdBridge?.gameplayStart?.(); } catch { /* portal SDK optional */ }
}
function portalGameplayEnd() {
  try { window.AdBridge?.gameplayStop?.(); } catch { /* portal SDK optional */ }
  try {
    const pending = window.AdBridge?.requestMidroll?.();
    if (pending && typeof pending.catch === "function") pending.catch(() => {});
  } catch { /* portal SDK optional */ }
}

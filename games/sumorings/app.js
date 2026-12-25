// SumoRings client — local 2-4P, online room codes, arena bots, Daily Ring.
import * as P from "./shared/physics.mjs";

const canvas = document.getElementById("arena");
const ctx = canvas.getContext("2d");
const COLORS = P.POD_COLORS;
const NAMES = P.POD_NAMES;

const ui = {
  mode: "local",
  pods: 2,
  botPods: 2,
  arena: "classic",
  roomPods: 2,
  fillBots: true
};

const G = {
  match: null,
  mode: "local",
  humans: [0, 1],
  aims: [],
  commits: [],
  charging: [],
  anim: null,
  particles: [],
  shake: 0,
  banner: null,
  bannerUntil: 0,
  dailyDate: P.utcDateKey(),
  humanVectors: [],
  online: null,
  layoutName: "CLASSIC DOJO",
  drag: null,
  lastTime: performance.now(),
  flash: []
};

// ---------------- audio ----------------
let actx = null;
let muted = false;
try { muted = localStorage.getItem("sumorings_muted") === "1"; } catch {}
function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function tone({ freq = 440, end = null, dur = 0.2, type = "sine", gain = 0.2, delay = 0 }) {
  if (muted) return;
  const c = audio();
  if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (end) o.frequency.exponentialRampToValueAtTime(Math.max(30, end), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}
function noiseBurst(dur, gain, freq) {
  if (muted) return;
  const c = audio();
  if (!c) return;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = freq;
  bp.Q.value = 2.5;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(c.destination);
  src.start();
}
const sfx = {
  clang(v) {
    const k = Math.min(1, v / 700);
    noiseBurst(0.08 + k * 0.08, 0.15 + k * 0.5, 1800 + k * 2600);
    tone({ freq: 1200 + k * 900, end: 700, dur: 0.12 + k * 0.2, type: "triangle", gain: 0.08 + k * 0.22 });
    tone({ freq: 3100 + k * 800, dur: 0.08 + k * 0.15, type: "sine", gain: 0.04 + k * 0.12 });
  },
  charge() { tone({ freq: 140, end: 420, dur: 0.35, type: "sawtooth", gain: 0.05 }); },
  launch(p) { tone({ freq: 220 + p * 200, end: 90, dur: 0.18, type: "square", gain: 0.08 + p * 0.08 }); noiseBurst(0.06, 0.12, 900); },
  gong() {
    tone({ freq: 110, end: 70, dur: 1.6, type: "sine", gain: 0.35 });
    tone({ freq: 165, end: 120, dur: 1.3, type: "triangle", gain: 0.18 });
    tone({ freq: 287, end: 240, dur: 0.9, type: "sine", gain: 0.1 });
    noiseBurst(0.25, 0.25, 500);
  },
  core() { tone({ freq: 660, dur: 0.1, type: "triangle", gain: 0.15 }); tone({ freq: 990, dur: 0.16, type: "triangle", gain: 0.12, delay: 0.08 }); },
  commit() { tone({ freq: 880, dur: 0.06, type: "square", gain: 0.06 }); }
};
function syncMuteBtn() {
  const b = document.getElementById("btn-mute");
  b.textContent = muted ? "SOUND OFF" : "SOUND ON";
  b.setAttribute("aria-pressed", muted ? "true" : "false");
}
document.getElementById("btn-mute").addEventListener("click", () => {
  muted = !muted;
  try { localStorage.setItem("sumorings_muted", muted ? "1" : "0"); } catch {}
  syncMuteBtn();
});
syncMuteBtn();

// ---------------- match setup ----------------
function hazardLayout(pods) {
  return P.makeLayout("hazard:" + Math.floor(Math.random() * 1e9), { pods });
}

function resetAimState(m) {
  G.aims = m.bodies.map((b, i) => ({ angle: Math.atan2(-b.y, -b.x), power: 0.6 }));
  G.commits = m.bodies.map(() => null);
  G.charging = m.bodies.map(() => 0);
}

function startLocal({ mode }) {
  G.mode = mode;
  G.online = null;
  stopPolling();
  let pods, humans, layout;
  if (mode === "local") {
    pods = ui.pods;
    const humanCount = ui.fillBots ? Math.min(2, pods) : pods;
    humans = Array.from({ length: pods }, (_, i) => i);
    layout = ui.arena === "hazard" ? hazardLayout(pods) : P.getClassicLayout(pods);
    G.botSeats = ui.fillBots ? humans.filter((i) => i >= humanCount) : [];
    // local default: all seats human unless fill bots and pods > 2 -> seats beyond 2 are bots; with fill bots on, still allow keyboard seats
    if (!ui.fillBots) G.botSeats = [];
  } else if (mode === "bots") {
    pods = ui.botPods;
    humans = [0];
    G.botSeats = Array.from({ length: pods - 1 }, (_, i) => i + 1);
    layout = ui.arena === "hazard" ? hazardLayout(pods) : P.getClassicLayout(pods);
  } else {
    pods = 4;
    humans = [0];
    G.botSeats = [1, 2, 3];
    layout = P.getDailyLayout(G.dailyDate, 4);
  }
  G.humans = humans;
  G.layoutName = mode === "daily" ? "DAILY RING " + G.dailyDate : (layout.name || (ui.arena === "hazard" ? "HAZARD RING" : "CLASSIC DOJO"));
  G.match = P.createMatch({ layout, pods, seed: mode + ":" + (layout.seed || "x") + ":" + Date.now() % 100000 });
  G.humanVectors = [];
  G.anim = null;
  resetAimState(G.match);
  autoBotCommits();
  updateHud();
  hideBanner();
}

function isBot(seat) {
  if (G.mode === "online") {
    const p = G.online && G.online.room && G.online.room.players.find((q) => q.seat === seat);
    return p ? p.bot : false;
  }
  return (G.botSeats || []).includes(seat);
}

function autoBotCommits() {
  const m = G.match;
  if (!m || m.phase !== "aim" || G.mode === "online") return;
  for (const b of m.bodies) {
    if (b.alive && isBot(b.id) && !G.commits[b.id]) {
      G.commits[b.id] = P.botVector(m, b.id, { skill: G.mode === "daily" ? 0.85 : 0.9, salt: G.mode });
    }
  }
  maybeResolveLocal();
}

function humanSeatsAlive() {
  const m = G.match;
  return m.bodies.filter((b) => b.alive && !isBot(b.id)).map((b) => b.id);
}

function maybeResolveLocal() {
  const m = G.match;
  if (!m || m.phase !== "aim" || G.anim || G.mode === "online") return;
  const need = m.bodies.filter((b) => b.alive).map((b) => b.id);
  if (!need.every((id) => G.commits[id])) return;
  const vectors = m.bodies.map((b) => G.commits[b.id] || { angle: 0, power: 0 });
  if (G.mode === "daily" || G.mode === "bots") G.humanVectors.push(vectors[0]);
  const sim = P.cloneMatch(m);
  const res = P.simulateBurst(sim, vectors, { recordFrames: true, frameEvery: 2 });
  beginAnimation(m, sim, res);
}

function beginAnimation(before, after, res) {
  G.anim = {
    before,
    after,
    frames: res.frames,
    events: res.events.slice().sort((a, b) => a.t - b.t),
    evIdx: 0,
    start: performance.now(),
    duration: Math.max(0.6, res.frames.length ? res.frames[res.frames.length - 1].t : 1)
  };
  for (const e of res.events) if (e.type === "dash") sfx.launch(e.power);
  hideBanner();
  updateHud();
}

function finishAnimation() {
  const a = G.anim;
  if (!a) return;
  G.match = a.after;
  G.anim = null;
  const m = G.match;
  resetAimState(m);
  if (m.phase === "roundOver") {
    showBanner(m.roundWinner < 0 ? "DOUBLE RING-OUT · DRAW" : NAMES[m.roundWinner] + " TAKES ROUND " + m.round, 0);
    document.getElementById("btn-next").hidden = G.mode === "online" && !(G.online && G.online.seat === 0);
  } else if (m.phase === "matchOver") {
    showBanner(NAMES[m.matchWinner] + " WINS THE BOUT", 0);
    document.getElementById("btn-next").hidden = true;
    if (G.mode === "daily") finishDaily();
  } else {
    document.getElementById("btn-next").hidden = true;
    autoBotCommits();
  }
  if (m.phase === "matchOver") {
    showBanner(NAMES[m.matchWinner] + " WINS THE BOUT", 0);
  }
  updateHud();
}

function nextRound() {
  const m = G.match;
  if (!m || m.phase !== "roundOver") return;
  if (G.mode === "online") {
    onlineAction("next");
    return;
  }
  P.advanceRound(m);
  resetAimState(m);
  hideBanner();
  document.getElementById("btn-next").hidden = true;
  autoBotCommits();
  updateHud();
}

async function finishDaily() {
  const m = G.match;
  const summary = P.scoreDaily(m, 0);
  let card = P.buildShareCard(G.dailyDate, summary);
  try {
    const st = await api("/api/state");
    const sub = await api("/api/daily/submit", { method: "POST", body: { expectedRevision: st.revision, date: G.dailyDate, pods: 4, vectors: G.humanVectors } });
    if (sub.shareCard) card = sub.shareCard;
    document.getElementById("revision-pill").textContent = "REV " + sub.revision;
  } catch {}
  document.getElementById("share-card").textContent = card;
  try { localStorage.setItem("sumorings_daily_" + G.dailyDate, card); } catch {}
}

// ---------------- online ----------------
let pollTimer = null;
function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || ("HTTP " + res.status));
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function setOnlineStatus(t) { document.getElementById("online-status").textContent = t; }

async function createRoom() {
  try {
    const r = await api("/api/rooms", { method: "POST", body: { pods: ui.roomPods, name: "HOST" } });
    enterRoom(r, true);
  } catch (e) { setOnlineStatus("Online rooms need the SumoRings server. Local modes work offline."); }
}
async function joinRoom() {
  const code = document.getElementById("join-code").value.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) { setOnlineStatus("Enter a 4-letter room code."); return; }
  try {
    const r = await api("/api/rooms/" + code + "/join", { method: "POST", body: {} });
    enterRoom(r, false);
  } catch (e) { setOnlineStatus(e.message); }
}
function enterRoom(r, host) {
  G.mode = "online";
  G.online = { code: r.room.code, token: r.token, seat: r.seat, host, room: r.room, lastBurstSeen: 0 };
  G.botSeats = [];
  setOnlineStatus("Room " + r.room.code + " · you are " + NAMES[r.seat] + (host ? " (host)" : "") + ". Share the code.");
  document.getElementById("btn-start-room").hidden = !host;
  applyRoom(r.room);
  stopPolling();
  pollTimer = setInterval(pollRoom, 700);
}
async function pollRoom() {
  if (!G.online) return;
  try {
    const r = await api("/api/rooms/" + G.online.code + "?token=" + G.online.token);
    applyRoom(r.room);
  } catch {}
}
function applyRoom(room) {
  if (!G.online) return;
  const prev = G.online.room;
  G.online.room = room;
  document.getElementById("revision-pill").textContent = "ROOM " + room.code + " · R" + room.revision;
  if (room.status === "lobby") {
    setOnlineStatus("Room " + room.code + " · " + room.players.length + "/" + room.pods + " joined" + (G.online.host ? " · start when ready" : " · waiting for host"));
    updateHud();
    return;
  }
  document.getElementById("btn-start-room").hidden = true;
  const lb = room.lastBurst;
  if (lb && lb.burst !== G.online.lastBurstSeen && !G.anim) {
    G.online.lastBurstSeen = lb.burst;
    // reconstruct pre-burst state by replaying? Server sends frames; animate frames and then adopt match.
    G.anim = {
      before: G.match || room.match,
      after: room.match,
      frames: lb.frames,
      events: lb.events.slice().sort((a, b) => a.t - b.t),
      evIdx: 0,
      start: performance.now(),
      duration: Math.max(0.6, lb.frames.length ? lb.frames[lb.frames.length - 1].t : 1),
      radiusBefore: lb.frames.length ? lb.frames[0].radius : room.match.radius
    };
    for (const e of lb.events) if (e.type === "dash") sfx.launch(e.power);
    G.match = G.match || room.match;
    return;
  }
  if (!G.anim) {
    const changed = !G.match || P.checksumMatch(G.match) !== room.checksum;
    G.match = room.match;
    if (changed || !G.aims.length) resetAimState(G.match);
    if (!lb) G.online.lastBurstSeen = 0;
    if (G.match.phase === "roundOver") {
      showBanner(G.match.roundWinner < 0 ? "DOUBLE RING-OUT · DRAW" : NAMES[G.match.roundWinner] + " TAKES ROUND " + G.match.round, 0);
      document.getElementById("btn-next").hidden = G.online.seat !== 0;
    } else if (G.match.phase === "matchOver") {
      showBanner(NAMES[G.match.matchWinner] + " WINS THE BOUT", 0);
      document.getElementById("btn-next").hidden = true;
    } else {
      hideBanner();
      document.getElementById("btn-next").hidden = true;
    }
  }
  G.layoutName = "ROOM " + room.code + " · " + room.layoutName;
  const waiting = room.players.filter((p) => !p.bot && !p.committed && room.match && room.match.bodies[p.seat] && room.match.bodies[p.seat].alive).map((p) => NAMES[p.seat]);
  if (room.match && room.match.phase === "aim") setOnlineStatus("Room " + room.code + (waiting.length ? " · waiting on " + waiting.join(", ") : " · resolving"));
  updateHud();
}
async function onlineAction(action, extra = {}) {
  if (!G.online) return;
  for (let tries = 0; tries < 3; tries++) {
    try {
      const r = await api("/api/rooms/" + G.online.code + "/" + action, {
        method: "POST",
        body: { token: G.online.token, expectedRevision: G.online.room.revision, ...extra }
      });
      applyRoom(r.room);
      return;
    } catch (e) {
      if (e.status === 409) { await pollRoom(); continue; }
      setOnlineStatus(e.message);
      return;
    }
  }
}

// ---------------- input ----------------
const KEYMAP = [
  { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD", fire: "Space" },
  { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", fire: "Enter" },
  { up: "KeyI", down: "KeyK", left: "KeyJ", right: "KeyL", fire: "KeyU" },
  { up: "KeyT", down: "KeyG", left: "KeyF", right: "KeyH", fire: "KeyY" }
];
const keysDown = new Set();

function seatForCode(code) {
  for (let s = 0; s < 4; s++) {
    const k = KEYMAP[s];
    if (code === k.up || code === k.down || code === k.left || code === k.right || code === k.fire) return s;
  }
  return -1;
}

function canControl(seat) {
  const m = G.match;
  if (!m || m.phase !== "aim" || G.anim) return false;
  if (!m.bodies[seat] || !m.bodies[seat].alive) return false;
  if (G.mode === "online") return G.online && G.online.seat === seat;
  if (isBot(seat)) return false;
  return true;
}

function commitSeat(seat, vec) {
  if (!canControl(seat) || G.commits[seat]) return;
  const v = P.normalizeVector(vec);
  sfx.commit();
  if (G.mode === "online") {
    G.commits[seat] = v;
    onlineAction("commit", { vector: v, burst: G.match.totalBursts });
  } else {
    G.commits[seat] = v;
    maybeResolveLocal();
  }
  updateHud();
}

window.addEventListener("keydown", (e) => {
  if (e.target && (e.target.tagName === "INPUT")) return;
  const seat = seatForCode(e.code);
  if (seat < 0) return;
  e.preventDefault();
  if (keysDown.has(e.code)) return;
  keysDown.add(e.code);
  if (e.code === KEYMAP[seat].fire && canControl(seat) && !G.commits[seat]) {
    G.charging[seat] = 0.001;
    sfx.charge();
  }
});
window.addEventListener("keyup", (e) => {
  const seat = seatForCode(e.code);
  keysDown.delete(e.code);
  if (seat < 0) return;
  if (e.code === KEYMAP[seat].fire && G.charging[seat] > 0) {
    const power = Math.min(1, 0.15 + G.charging[seat] * 0.75);
    G.charging[seat] = 0;
    commitSeat(seat, { angle: G.aims[seat].angle, power });
  }
});

function updateKeyboardAims(dt) {
  for (let s = 0; s < 4; s++) {
    if (!G.aims[s] || !canControl(s)) continue;
    const k = KEYMAP[s];
    const rot = 2.4 * dt;
    if (keysDown.has(k.left)) G.aims[s].angle -= rot;
    if (keysDown.has(k.right)) G.aims[s].angle += rot;
    if (keysDown.has(k.up)) G.aims[s].power = Math.min(1, G.aims[s].power + dt * 0.8);
    if (keysDown.has(k.down)) G.aims[s].power = Math.max(0.1, G.aims[s].power - dt * 0.8);
    if (G.charging[s] > 0) G.charging[s] += dt;
  }
}

// pointer slingshot: drag back from a pod
function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();
  const sx = canvas.width / r.width;
  return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sx };
}
function worldFromCanvas(p) {
  const v = view();
  return { x: (p.x - v.cx) / v.scale, y: (p.y - v.cy) / v.scale };
}
const pointers = new Map();
canvas.addEventListener("pointerdown", (e) => {
  audio();
  const m = G.match;
  if (!m) return;
  if (m.phase === "roundOver") { nextRound(); return; }
  const w = worldFromCanvas(canvasPoint(e));
  let best = -1, bestD = Infinity;
  m.bodies.forEach((b, i) => {
    if (!b.alive || !canControl(i) || G.commits[i]) return;
    const d = Math.hypot(b.x - w.x, b.y - w.y);
    if (d < bestD) { bestD = d; best = i; }
  });
  if (best < 0) {
    // tap anywhere lets the only controllable human aim toward tap? skip
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { seat: best, start: w, cur: w });
});
canvas.addEventListener("pointermove", (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  p.cur = worldFromCanvas(canvasPoint(e));
  const b = G.match.bodies[p.seat];
  const dx = b.x - p.cur.x, dy = b.y - p.cur.y;
  const len = Math.hypot(dx, dy);
  if (len > 6) {
    G.aims[p.seat].angle = Math.atan2(dy, dx);
    G.aims[p.seat].power = Math.max(0.1, Math.min(1, len / 190));
  }
  G.drag = p;
});
function endPointer(e) {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  pointers.delete(e.pointerId);
  G.drag = null;
  const b = G.match && G.match.bodies[p.seat];
  if (!b) return;
  const len = Math.hypot(b.x - p.cur.x, b.y - p.cur.y);
  if (len > 14) commitSeat(p.seat, { angle: G.aims[p.seat].angle, power: G.aims[p.seat].power });
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);

// ---------------- rendering ----------------
function view() {
  const W = canvas.width;
  return { cx: W / 2, cy: W / 2, scale: (W / 2 - 26) / (P.START_RADIUS + 40) };
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = Math.max(280, Math.round(rect.width * dpr));
  if (canvas.width !== size) { canvas.width = size; canvas.height = size; }
}

function drawRing(m, radius) {
  const v = view();
  const W = canvas.width;
  // floor plate
  ctx.save();
  ctx.fillStyle = "#0f1115";
  ctx.fillRect(0, 0, W, W);
  // brushed aluminum base
  const base = ctx.createRadialGradient(v.cx - W * 0.15, v.cy - W * 0.18, W * 0.05, v.cx, v.cy, W * 0.62);
  base.addColorStop(0, "#3a404a");
  base.addColorStop(0.55, "#23272e");
  base.addColorStop(1, "#14161a");
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.arc(v.cx, v.cy, W * 0.49, 0, Math.PI * 2);
  ctx.fill();
  // brushed streaks
  ctx.save();
  ctx.beginPath();
  ctx.arc(v.cx, v.cy, W * 0.49, 0, Math.PI * 2);
  ctx.clip();
  ctx.globalAlpha = 0.06;
  for (let i = 0; i < 90; i++) {
    const rr = (i / 90) * W * 0.49;
    ctx.strokeStyle = i % 2 ? "#ffffff" : "#000000";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(v.cx, v.cy, rr, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  const R = radius * v.scale;
  // danger rim glow
  ctx.save();
  ctx.shadowColor = "#dc143c";
  ctx.shadowBlur = 26;
  ctx.strokeStyle = "rgba(220, 20, 60, 0.85)";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(v.cx, v.cy, R + 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // ring platform
  const plat = ctx.createRadialGradient(v.cx - R * 0.3, v.cy - R * 0.35, R * 0.1, v.cx, v.cy, R);
  plat.addColorStop(0, "#e3e9ef");
  plat.addColorStop(0.45, "#c9d2dc");
  plat.addColorStop(0.85, "#9aa5b2");
  plat.addColorStop(1, "#7c8794");
  ctx.fillStyle = plat;
  ctx.beginPath();
  ctx.arc(v.cx, v.cy, R, 0, Math.PI * 2);
  ctx.fill();

  // concentric machined grooves
  ctx.strokeStyle = "rgba(60, 68, 80, 0.35)";
  ctx.lineWidth = 1.2;
  for (let k = 1; k <= 5; k++) {
    ctx.beginPath();
    ctx.arc(v.cx, v.cy, (R * k) / 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  // brushed radial lines on platform
  ctx.save();
  ctx.beginPath();
  ctx.arc(v.cx, v.cy, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(v.cx + Math.cos(a) * R * 0.12, v.cy + Math.sin(a) * R * 0.12);
    ctx.lineTo(v.cx + Math.cos(a) * R, v.cy + Math.sin(a) * R);
    ctx.stroke();
  }
  ctx.restore();

  // rim band
  ctx.strokeStyle = "#eef2f6";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(v.cx, v.cy, R - 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "#4b535e";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(v.cx, v.cy, R - 12, 0, Math.PI * 2);
  ctx.stroke();

  // tick marks
  ctx.strokeStyle = "rgba(30, 34, 40, 0.7)";
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const long = i % 4 === 0;
    ctx.lineWidth = long ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(v.cx + Math.cos(a) * (R - 12), v.cy + Math.sin(a) * (R - 12));
    ctx.lineTo(v.cx + Math.cos(a) * (R - (long ? 26 : 20)), v.cy + Math.sin(a) * (R - (long ? 26 : 20)));
    ctx.stroke();
  }
  // center mark
  ctx.strokeStyle = "#b91f2c";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(v.cx, v.cy, R * 0.11, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(185, 31, 44, 0.18)";
  ctx.fill();

  // bolts around outer plate
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.26;
    const bx = v.cx + Math.cos(a) * W * 0.455;
    const by = v.cy + Math.sin(a) * W * 0.455;
    const bg = ctx.createRadialGradient(bx - 2, by - 2, 1, bx, by, 6);
    bg.addColorStop(0, "#f4f7fa");
    bg.addColorStop(1, "#555e6a");
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(bx, by, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawHazards(m) {
  const v = view();
  const s = m.layout.slick;
  if (s) {
    ctx.save();
    ctx.fillStyle = "rgba(20, 24, 30, 0.38)";
    ctx.beginPath();
    ctx.ellipse(v.cx + s.x * v.scale, v.cy + s.y * v.scale, s.r * v.scale, s.r * v.scale * 0.8, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(120, 200, 255, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "rgba(200, 220, 240, 0.55)";
    ctx.font = Math.round(10 * v.scale * 1.4) + "px " + "monospace";
    ctx.textAlign = "center";
    ctx.fillText("SLICK", v.cx + s.x * v.scale, v.cy + s.y * v.scale + 4);
    ctx.restore();
  }
  for (const p of m.layout.pylons) {
    const x = v.cx + p.x * v.scale, y = v.cy + p.y * v.scale, r = p.r * v.scale;
    if (p.kind === "magnet") {
      ctx.save();
      ctx.strokeStyle = "rgba(230, 57, 70, 0.35)";
      ctx.setLineDash([4, 5]);
      for (let k = 1; k <= 3; k++) {
        ctx.beginPath();
        ctx.arc(x, y, r + k * 14 * v.scale, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, "#f8fafc");
    g.addColorStop(0.5, "#aab4c0");
    g.addColorStop(1, "#4b535e");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = p.kind === "magnet" ? "#e63946" : "#1f232a";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = "#1f232a";
    ctx.beginPath();
    ctx.arc(x, y, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCores(m, coreActive) {
  const v = view();
  m.cores.forEach((c, i) => {
    const active = coreActive ? coreActive[i] : c.active;
    if (!active) return;
    const x = v.cx + c.x * v.scale, y = v.cy + c.y * v.scale;
    const r = P.CORE_RADIUS * v.scale;
    const pulse = 1 + Math.sin(performance.now() / 220 + i) * 0.08;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4 + performance.now() / 3000);
    ctx.shadowColor = c.type === "heavy" ? "#dbe4ee" : "#fb923c";
    ctx.shadowBlur = 16;
    ctx.fillStyle = c.type === "heavy" ? "#8d99a8" : "#f97316";
    ctx.fillRect(-r * 0.75 * pulse, -r * 0.75 * pulse, r * 1.5 * pulse, r * 1.5 * pulse);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2;
    ctx.strokeRect(-r * 0.75 * pulse, -r * 0.75 * pulse, r * 1.5 * pulse, r * 1.5 * pulse);
    ctx.restore();
    ctx.fillStyle = "#14161a";
    ctx.font = "bold " + Math.round(r * 0.9) + "px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(c.type === "heavy" ? "H" : "T", x, y + 1);
  });
}

function drawPod(b, x, y, opts = {}) {
  const v = view();
  const r = P.POD_RADIUS * v.scale * (b.heavy ? 1.12 : 1);
  const col = COLORS[b.id];
  ctx.save();
  if (!b.alive) ctx.globalAlpha = 0.35;
  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(x + 3, y + 6, r, r * 0.85, 0, 0, Math.PI * 2);
  ctx.fill();
  // body: machined pod with colored anodized shell
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.18, col);
  g.addColorStop(0.75, col);
  g.addColorStop(1, "#0d0f12");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.stroke();
  // inner ring
  ctx.strokeStyle = "rgba(10, 12, 16, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  // rivets
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8, Math.max(1.2, r * 0.07), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold " + Math.round(r * 0.7) + "px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(b.id + 1), x, y + 1);
  if (b.turbo) {
    ctx.strokeStyle = "#fb923c";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (b.heavy) {
    ctx.strokeStyle = "#e5e7eb";
    ctx.lineWidth = 3;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(x, y, r + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawAim(b, aim, power, committed) {
  const v = view();
  const x = v.cx + b.x * v.scale, y = v.cy + b.y * v.scale;
  const len = (40 + power * 120) * v.scale;
  const ex = x + Math.cos(aim) * len, ey = y + Math.sin(aim) * len;
  ctx.save();
  ctx.strokeStyle = COLORS[b.id];
  ctx.globalAlpha = committed ? 0.55 : 1;
  ctx.lineWidth = 4;
  ctx.setLineDash(committed ? [6, 6] : []);
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(aim) * P.POD_RADIUS * v.scale, y + Math.sin(aim) * P.POD_RADIUS * v.scale);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = COLORS[b.id];
  ctx.beginPath();
  ctx.moveTo(ex + Math.cos(aim) * 12, ey + Math.sin(aim) * 12);
  ctx.lineTo(ex + Math.cos(aim + 2.5) * 10, ey + Math.sin(aim + 2.5) * 10);
  ctx.lineTo(ex + Math.cos(aim - 2.5) * 10, ey + Math.sin(aim - 2.5) * 10);
  ctx.closePath();
  ctx.fill();
  // charge meter arc
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, P.POD_RADIUS * v.scale + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * power);
  ctx.stroke();
  ctx.restore();
}

function spawnSparks(x, y, v, color) {
  const n = Math.min(26, 6 + Math.floor(v / 40));
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 60 + Math.random() * v * 0.6;
    G.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.35 + Math.random() * 0.3, max: 0.65, color });
  }
}

function currentFrame() {
  const a = G.anim;
  if (!a) return null;
  const t = Math.min(a.duration, (performance.now() - a.start) / 1000 * 1.15);
  const frames = a.frames;
  if (!frames.length) return null;
  let idx = 0;
  while (idx < frames.length - 1 && frames[idx + 1].t <= t) idx++;
  const f0 = frames[idx];
  const f1 = frames[Math.min(frames.length - 1, idx + 1)];
  const span = Math.max(1e-6, f1.t - f0.t);
  const k = Math.max(0, Math.min(1, (t - f0.t) / span));
  while (a.evIdx < a.events.length && a.events[a.evIdx].t <= t) {
    const e = a.events[a.evIdx++];
    const v = view();
    if (e.type === "clang" || e.type === "pylon") {
      sfx.clang(e.v);
      spawnSparks(v.cx + e.x * v.scale, v.cy + e.y * v.scale, e.v, "#fef3c7");
      G.shake = Math.min(14, G.shake + e.v / 90);
    } else if (e.type === "ringout") {
      sfx.gong();
      G.shake = 16;
      showBanner(NAMES[e.id] + " RING OUT!");
      G.bannerClearAt = performance.now() + 1400;
      spawnSparks(v.cx + e.x * v.scale, v.cy + e.y * v.scale, 500, COLORS[e.id]);
    } else if (e.type === "core") {
      sfx.core();
    }
  }
  const done = t >= a.duration;
  return {
    t, done,
    radius: f0.radius,
    bodies: f0.bodies.map((b, i) => ({ x: b[0] + (f1.bodies[i][0] - b[0]) * k, y: b[1] + (f1.bodies[i][1] - b[1]) * k, alive: b[2] === 1 && (k < 1 || f1.bodies[i][2] === 1) })),
    cores: f0.cores
  };
}

function render() {
  resizeCanvas();
  const m = G.match;
  const W = canvas.width;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!m) {
    ctx.fillStyle = "#14161a";
    ctx.fillRect(0, 0, W, W);
    return;
  }
  const frame = currentFrame();
  if (frame && frame.done) finishAnimation();
  const radius = frame ? frame.radius : m.radius;
  ctx.save();
  if (G.shake > 0.2) {
    ctx.translate((Math.random() - 0.5) * G.shake, (Math.random() - 0.5) * G.shake);
  }
  drawRing(m, radius);
  drawHazards(m);
  drawCores(m, frame ? frame.cores : null);
  const v = view();
  // trails during animation
  m.bodies.forEach((b, i) => {
    const pos = frame ? frame.bodies[i] : { x: b.x, y: b.y, alive: b.alive };
    const x = v.cx + pos.x * v.scale, y = v.cy + pos.y * v.scale;
    if (frame && pos.alive) {
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = COLORS[i];
      ctx.beginPath();
      ctx.arc(x, y, P.POD_RADIUS * v.scale * 1.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    drawPod({ ...b, alive: pos.alive }, x, y);
  });
  if (!frame && m.phase === "aim") {
    m.bodies.forEach((b, i) => {
      if (!b.alive) return;
      const committed = !!G.commits[i];
      if (G.mode === "online" && G.online && G.online.seat !== i && !isBot(i)) {
        // show remote committed state as ring marker only
        if (committed) {
          ctx.strokeStyle = COLORS[i];
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(v.cx + b.x * v.scale, v.cy + b.y * v.scale, P.POD_RADIUS * v.scale + 12, 0, Math.PI * 2);
          ctx.stroke();
        }
        return;
      }
      let power = G.aims[i] ? G.aims[i].power : 0.6;
      if (G.charging[i] > 0) power = Math.min(1, 0.15 + G.charging[i] * 0.75);
      if (committed) power = G.commits[i].power;
      const angle = committed ? G.commits[i].angle : (G.aims[i] ? G.aims[i].angle : 0);
      drawAim(b, angle, power, committed);
    });
  }
  // particles
  for (const p of G.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
  // label
  ctx.fillStyle = "rgba(201, 210, 220, 0.75)";
  ctx.font = Math.round(W * 0.018) + "px monospace";
  ctx.textAlign = "left";
  ctx.fillText(G.layoutName, W * 0.04, W * 0.055);
  ctx.restore();
}

function tick(now) {
  const dt = Math.min(0.05, (now - G.lastTime) / 1000);
  G.lastTime = now;
  updateKeyboardAims(dt);
  for (const p of G.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94;
    p.vy *= 0.94;
  }
  G.particles = G.particles.filter((p) => p.life > 0);
  G.shake *= Math.pow(0.02, dt);
  if (G.bannerClearAt && performance.now() > G.bannerClearAt && G.anim) { G.bannerClearAt = 0; }
  if (G.bannerClearAt && performance.now() > G.bannerClearAt && !G.anim && G.match && G.match.phase === "aim") { G.bannerClearAt = 0; hideBanner(); }
  render();
  requestAnimationFrame(tick);
}

// ---------------- HUD ----------------
function showBanner(text) {
  const b = document.getElementById("banner");
  b.textContent = text;
  b.hidden = false;
}
function hideBanner() { document.getElementById("banner").hidden = true; }

function seatName(i) {
  if (G.mode === "online" && G.online && G.online.room) {
    const p = G.online.room.players.find((q) => q.seat === i);
    if (p) return p.name + (p.bot ? "" : "");
  }
  return isBot(i) ? "BOT " + (i + 1) : "P" + (i + 1);
}

function updateHud() {
  const m = G.match;
  const sb = document.getElementById("scoreboard");
  const pl = document.getElementById("pod-list");
  if (!m) {
    sb.innerHTML = "";
    pl.innerHTML = "";
    if (G.mode === "online" && G.online && G.online.room) {
      sb.innerHTML = G.online.room.players.map((p) => '<div class="score-chip"><span class="dot" style="background:' + COLORS[p.seat] + '"></span><span class="nm">' + escapeHtml(p.name) + '</span><span class="wins">SEAT ' + (p.seat + 1) + "</span></div>").join("");
    }
    return;
  }
  sb.innerHTML = m.bodies.map((b, i) => {
    const committed = G.commits[i] || (G.online && G.online.room && G.online.room.players.find((p) => p.seat === i && p.committed));
    const pips = "●".repeat(m.wins[i]) + "○".repeat(Math.max(0, 3 - m.wins[i]));
    return '<div class="score-chip' + (b.alive ? "" : " out") + (committed && m.phase === "aim" ? " ready" : "") + '"><span class="dot" style="background:' + COLORS[i] + '"></span><span class="nm">' + escapeHtml(seatName(i)) + '</span><span class="wins">' + pips + "</span></div>";
  }).join("");
  pl.innerHTML = m.bodies.map((b, i) => '<li><span class="dot" style="background:' + COLORS[i] + '"></span><span>' + escapeHtml(seatName(i)) + " · " + NAMES[i] + '</span><span class="meta">' + (b.alive ? (b.heavy ? "HEAVY " : "") + (b.turbo ? "TURBO" : "") + (!b.heavy && !b.turbo ? "READY" : "") : "OUT") + " · " + m.ringOuts[i] + " KO</span></li>").join("");
  document.getElementById("bout-info").textContent = G.layoutName + " · ROUND " + m.round + " · BEST OF 5";
  const phase = m.phase === "aim" ? "AIM · BURST " + (m.burst + 1) : m.phase === "roundOver" ? "ROUND OVER" : "MATCH OVER";
  document.getElementById("phase-label").textContent = G.anim ? "RESOLVING BURST" : phase;
  document.getElementById("ring-label").textContent = "RING " + Math.round(m.radius);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------------- wiring ----------------
function setMode(mode) {
  ui.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  document.getElementById("setup-local").hidden = mode !== "local";
  document.getElementById("setup-bots").hidden = mode !== "bots";
  document.getElementById("setup-daily").hidden = mode !== "daily";
  document.getElementById("setup-online").hidden = mode !== "online";
  document.getElementById("btn-new").hidden = mode === "online";
  const labels = { local: "LOCAL ARENA SETUP", bots: "ARENA BOTS", daily: "DAILY RING · UTC", online: "ONLINE ROOM CODE" };
  document.getElementById("setup-label").textContent = labels[mode];
  if (mode !== "online") stopPolling();
  if (mode === "online") {
    G.mode = "online";
    if (!G.online) {
      G.match = P.createMatch({ layout: P.getClassicLayout(2), pods: 2, seed: "lobby" });
      resetAimState(G.match);
      G.botSeats = [0, 1];
    }
    updateHud();
    return;
  }
  startLocal({ mode });
}

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
document.querySelectorAll("[data-pods]").forEach((b) => b.addEventListener("click", () => {
  ui.pods = Number(b.dataset.pods);
  document.querySelectorAll("[data-pods]").forEach((x) => x.classList.toggle("active", x === b));
}));
document.querySelectorAll("[data-bots]").forEach((b) => b.addEventListener("click", () => {
  ui.botPods = Number(b.dataset.bots);
  document.querySelectorAll("[data-bots]").forEach((x) => x.classList.toggle("active", x === b));
}));
document.querySelectorAll("[data-room-pods]").forEach((b) => b.addEventListener("click", () => {
  ui.roomPods = Number(b.dataset.roomPods);
  document.querySelectorAll("[data-room-pods]").forEach((x) => x.classList.toggle("active", x === b));
}));
document.querySelectorAll("[data-arena]").forEach((b) => b.addEventListener("click", () => {
  ui.arena = b.dataset.arena;
  const group = b.parentElement;
  group.querySelectorAll("[data-arena]").forEach((x) => x.classList.toggle("active", x === b));
}));
document.getElementById("fill-bots").addEventListener("change", (e) => { ui.fillBots = e.target.checked; });
document.getElementById("btn-new").addEventListener("click", () => { audio(); startLocal({ mode: ui.mode === "online" ? "local" : ui.mode }); });
document.getElementById("btn-next").addEventListener("click", nextRound);
document.getElementById("btn-create").addEventListener("click", createRoom);
document.getElementById("btn-join").addEventListener("click", joinRoom);
document.getElementById("btn-start-room").addEventListener("click", () => onlineAction("start", { fillBots: true }));
document.getElementById("btn-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(document.getElementById("share-card").textContent); } catch {}
});

async function boot() {
  try {
    const st = await api("/api/state");
    G.dailyDate = st.today || G.dailyDate;
    document.getElementById("revision-pill").textContent = "REV " + st.revision;
  } catch {
    document.getElementById("revision-pill").textContent = "OFFLINE READY";
  }
  document.getElementById("daily-date").textContent = "UTC " + G.dailyDate;
  try {
    const saved = localStorage.getItem("sumorings_daily_" + G.dailyDate);
    if (saved) document.getElementById("share-card").textContent = saved;
  } catch {}
  startLocal({ mode: "local" });
  requestAnimationFrame(tick);
}

// Debug / capture hooks
window.__SUMORINGS__ = {
  G, ui,
  startLocal,
  setMode,
  commitSeat,
  nextRound,
  preview(vectors) {
    // commit given vectors for human seats and resolve (used for staged screenshots)
    const m = G.match;
    if (!m) return;
    m.bodies.forEach((b, i) => { if (b.alive && !isBot(i) && vectors[i]) G.commits[i] = P.normalizeVector(vectors[i]); });
    maybeResolveLocal();
  },
  stepBurst(vectors) {
    const m = G.match;
    if (!m) return null;
    if (m.phase === "roundOver") P.advanceRound(m);
    if (m.phase !== "aim") return null;
    const vecs = m.bodies.map((b, i) => (vectors && vectors[i]) ? P.normalizeVector(vectors[i]) : P.botVector(m, b.id, { skill: 0.9 }));
    const res = P.simulateBurst(m, vecs);
    resetAimState(m);
    autoBotCommits();
    updateHud();
    return res.events;
  },
  snapshot() {
    const m = G.match;
    return m ? { phase: m.phase, round: m.round, wins: m.wins, checksum: P.checksumMatch(m), mode: G.mode, anim: !!G.anim } : null;
  }
};
window.__FORGE_SMOKE__ = () => {
  const m = P.createMatch({ layout: P.getDailyLayout(P.utcDateKey(), 4), pods: 4, seed: "smoke" });
  const r = P.simulateBotMatch({ layout: P.getDailyLayout(P.utcDateKey(), 4), pods: 4, seed: "smoke" });
  return { ok: !!m && r.finished, campaignSolved: r.finished, mode: G.mode };
};

boot();

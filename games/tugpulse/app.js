// TugPulse client — split-pad local 2P, online room-code sync, rhythm bot, UTC Daily Clash.
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  COUNT_IN_BEATS, GOAL, OVERDRIVE_AT, GOOD_MS,
  createMatch, advanceTo, applyInput, beatTimeMs, currentBeatFloat, botPlan,
  getDailyTrack, getBotTrack, getLocalTrack, buildTrack, buildShareCard, matchTotals, utcDateKey
} from "./shared/engine.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("arena");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "tugpulse_muted", masterGain: 0.55 });
audio.attachAutoUnlock?.();

const S = {
  mode: "local",
  track: getLocalTrack("splitpad"),
  match: null,
  running: false,
  startPerf: 0,
  frozen: false,
  botSeat: null,
  botDone: new Set(),
  botCounters: new Set(),
  humanLog: [],
  lastEventSeq: 0,
  lastBeatSound: -99,
  online: null, // { code, token, seat, roomRevision, startMs, offset, status, inputs }
  pollTimer: null,
  shareText: "",
  particles: [],
  shake: 0
};

// ---------- persistence ----------
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }
};
function dailyStreak() {
  const days = LS.get("tugpulse_daily_wins", {});
  let streak = 0;
  const today = utcDateKey();
  let cursor = days[today] ? today : shiftDate(today, -1);
  while (days[cursor]) { streak++; cursor = shiftDate(cursor, -1); }
  return streak;
}
function shiftDate(d, n) {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10);
}

// ---------- audio (procedural) ----------
let actx = null;
function ac() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function muted() { try { return localStorage.getItem("tugpulse_muted") === "1"; } catch { return false; } }
function env(g, t, a, d, peak) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function tone(freq, dur, type, peak, slideTo) {
  if (muted()) return;
  const c = ac(); if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  env(g, t, 0.004, dur, peak);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, peak, freq) {
  if (muted()) return;
  const c = ac(); if (!c) return;
  const t = c.currentTime;
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 1.2;
  const g = c.createGain(); g.gain.value = peak;
  src.connect(f).connect(g).connect(c.destination); src.start(t);
}
const sfx = {
  beat(accent) { tone(accent ? 180 : 120, 0.09, "square", accent ? 0.22 : 0.12, accent ? 90 : 70); noise(0.03, accent ? 0.18 : 0.08, 2400); },
  count(n) { tone(n === 0 ? 1320 : 880, 0.08, "square", 0.12); },
  perfect(seat) { tone(seat === 0 ? 660 : 880, 0.12, "triangle", 0.22, seat === 0 ? 990 : 1320); noise(0.04, 0.12, 3200); },
  good(seat) { tone(seat === 0 ? 440 : 560, 0.09, "triangle", 0.14); },
  miss() { tone(140, 0.12, "sawtooth", 0.08, 80); },
  slam(seat) { tone(seat === 0 ? 110 : 130, 0.55, "sine", 0.55, 32); noise(0.25, 0.3, 300); },
  overdrive(seat) { tone(seat === 0 ? 220 : 260, 0.4, "sawtooth", 0.16, seat === 0 ? 660 : 780); },
  clang() { [1240, 1860, 2790, 3510].forEach((f, i) => tone(f, 0.45 - i * 0.06, "square", 0.09 / (i + 1))); noise(0.12, 0.25, 4200); },
  round() { tone(520, 0.3, "square", 0.14, 780); }
};

// ---------- clock ----------
function nowMs() {
  if (S.frozen && S.match) return S.match.timeMs;
  if (S.online && S.online.startMs != null) return Date.now() + S.online.offset - S.online.startMs;
  if (!S.running) return 0;
  return performance.now() - S.startPerf;
}

// ---------- match control ----------
function setMode(mode) {
  S.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  stopPolling();
  S.online = null;
  S.running = false;
  S.frozen = false;
  $("lobby").hidden = mode !== "online";
  $("btn-share").hidden = true;
  $("share-card").hidden = true;
  $("daily-line").hidden = mode !== "daily";
  $("pad-p2").classList.toggle("bot-pad", mode === "bot" || mode === "daily");
  if (mode === "daily") {
    const date = utcDateKey();
    S.track = getDailyTrack(date);
    $("daily-line").textContent = "DAILY CLASH " + date + " · " + S.track.name.toUpperCase() + " · " + S.track.tempoWord;
    const saved = LS.get("tugpulse_daily_card_" + date, "");
    if (saved) { S.shareText = saved; $("share-card").textContent = saved; $("share-card").hidden = false; $("btn-share").hidden = false; }
  } else if (mode === "bot") S.track = getBotTrack("stadium");
  else S.track = getLocalTrack("splitpad");
  S.botSeat = mode === "bot" || mode === "daily" ? 1 : null;
  S.match = createMatch(S.track, { mode });
  $("p1-name").textContent = "P1 AMBER";
  $("p2-name").textContent = S.botSeat === 1 ? "RHYTHM BOT" : "P2 CYAN";
  $("mid-label").textContent = mode === "local" ? "SPLIT-PAD DUEL · SAME DEVICE" : mode === "online" ? "ONLINE ROOM · SERVER AUTHORITY" : mode === "bot" ? "VS RHYTHM BOT · BEST OF 3" : "DAILY CLASH · UTC SEED";
  $("link-pill").textContent = mode === "online" ? "ROOM —" : "LOCAL";
  $("status-line").textContent = mode === "online" ? "CREATE OR JOIN A ROOM TO START" : "PRESS START · HIT WHEN THE PULSE RING MEETS THE STRIKE ZONE";
  $("btn-start").hidden = mode === "online";
  $("btn-start").textContent = "START MATCH";
  if (mode === "online") detectServer();
  updateHud();
}

function startLocal() {
  ac();
  S.frozen = false;
  S.match = createMatch(S.track, { mode: S.mode });
  S.running = true;
  S.startPerf = performance.now();
  S.botDone = new Set();
  S.botCounters = new Set();
  S.humanLog = [];
  S.lastEventSeq = 0;
  S.lastBeatSound = -99;
  $("btn-start").textContent = "RESTART";
  $("status-line").textContent = "COUNT-IN · FEEL THE PULSE";
}

// ---------- bot ----------
function runBot(m) {
  if (S.botSeat !== 1 || S.online) return;
  const seat = 1;
  const now = m.timeMs;
  if (m.phase !== "play" && m.phase !== "countin") return;
  // counter incoming slam
  if (m.slam && m.slam.from === 0) {
    const key = m.round + ":" + Math.round(m.slam.launchMs);
    if (!S.botCounters.has(key)) {
      const plan = botPlan(m.track, Math.round(m.slam.launchMs), seat, "c" + m.round);
      const t = Math.max(m.slam.launchMs + 80, m.slam.impactMs + plan.counterOff);
      if (!plan.wantsCounter) S.botCounters.add(key);
      else if (now >= t) {
        S.botCounters.add(key);
        applyInput(m, { seat, kind: "counter", t });
      }
    }
  }
  const bf = Math.floor(currentBeatFloat(m));
  for (let b = Math.max(0, bf - 1); b <= bf + 1; b++) {
    const key = m.round + ":" + b;
    if (S.botDone.has(key)) continue;
    const plan = botPlan(m.track, b, seat, String(m.round));
    const t = beatTimeMs(m, b) + plan.offset;
    if (now >= t) {
      S.botDone.add(key);
      if (m.phase === "play") applyInput(m, { seat, kind: "strike", t });
    }
  }
}

// ---------- input ----------
function playerAction(seat, kind) {
  ac();
  const m = S.match;
  if (!m) return;
  if (S.online) { onlineAction(kind); return; }
  if (!S.running) { if (seat === 0 || S.mode === "local") startLocal(); else return; if (!S.running) return; }
  if (S.botSeat === seat) return;
  const t = nowMs();
  if (t > m.timeMs) advanceTo(m, t);
  runBot(m);
  const r = applyInput(m, { seat, kind, t });
  if (seat === 0) S.humanLog.push({ kind, t });
  flashPad(seat, kind);
  if (r && r.judge) showJudge(seat, r.judge);
}

function flashPad(seat, kind) {
  const btn = document.querySelector(`.pad-btn[data-seat="${seat}"][data-kind="${kind}"]`);
  if (!btn) return;
  btn.classList.add("hot");
  setTimeout(() => btn.classList.remove("hot"), 90);
}

const JUDGE_TEXT = { perfect: "PERFECT", good: "GOOD", miss: "MISS", counter: "COUNTER!", "counter-miss": "BLOCK MISS" };
function showJudge(seat, j) {
  const el = $(seat === 0 ? "judge-p1" : "judge-p2");
  el.textContent = JUDGE_TEXT[j] || String(j).toUpperCase();
}

// ---------- online ----------
async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { "content-type": "application/json", ...(opts.headers || {}) } });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { status: res.status, body };
}

let serverOk = null;
async function detectServer() {
  try {
    const r = await api("/api/health");
    serverOk = r.status === 200 && r.body && r.body.ok === true && !r.body.static;
    // shim answers health too; probe rooms endpoint which shim does not implement meaningfully
    const probe = await api("/api/rooms");
    if (probe.status !== 200 || !probe.body || probe.body.rooms !== true) serverOk = false;
  } catch { serverOk = false; }
  if (!serverOk) {
    $("lobby-status").textContent = "Online rooms need the TugPulse server (node server.mjs). Split-Pad, Rhythm Bot and Daily Clash play offline.";
    $("btn-create").disabled = true;
    $("btn-join").disabled = true;
  } else {
    $("lobby-status").textContent = "Create a room and share the code, or enter a rival's code.";
    $("btn-create").disabled = false;
    $("btn-join").disabled = false;
  }
}

function applyRoomView(v) {
  const o = S.online;
  if (!o) return;
  o.roomRevision = v.roomRevision;
  o.status = v.status;
  o.offset = v.serverNow - Date.now();
  o.startMs = v.startMs;
  o.view = v;
  if (v.you === 0 || v.you === 1) o.seat = v.you;
  $("p1-name").textContent = (v.players[0]?.name || "P1 AMBER").toUpperCase();
  $("p2-name").textContent = (v.players[1]?.name || "WAITING…").toUpperCase();
  $("link-pill").textContent = "ROOM " + v.code;
  if (v.startMs == null) {
    $("room-code").hidden = false;
    $("room-code").textContent = v.code;
    $("lobby-status").textContent = "ROOM " + v.code + " · WAITING FOR RIVAL TO JOIN";
    $("lobby").hidden = false;
  } else {
    $("lobby").hidden = true;
    S.running = true;
  }
}

async function createRoom() {
  const boot = await api("/api/bootstrap");
  let rev = boot.body?.revision ?? 0;
  for (let i = 0; i < 3; i++) {
    const r = await api("/api/rooms/create", { method: "POST", body: JSON.stringify({ expectedRevision: rev, name: "P1 AMBER" }) });
    if (r.status === 409) { rev = r.body.currentRevision; continue; }
    if (r.status !== 200) { $("lobby-status").textContent = r.body?.message || "Could not create room"; return; }
    S.online = { code: r.body.code, token: r.body.token, seat: 0, roomRevision: r.body.roomRevision, offset: 0, startMs: null };
    S.match = createMatch(buildTrack(r.body.seedKey, "Room"), { mode: "online" });
    applyRoomView(r.body);
    startPolling();
    return;
  }
}

async function joinRoom() {
  const code = $("join-code").value.toUpperCase().trim();
  if (!/^[A-Z]{4}$/.test(code)) { $("lobby-status").textContent = "Enter a 4-letter room code."; return; }
  const look = await api("/api/rooms/" + code);
  if (look.status !== 200) { $("lobby-status").textContent = "No room with code " + code; return; }
  let rev = look.body.roomRevision;
  for (let i = 0; i < 3; i++) {
    const r = await api("/api/rooms/join", { method: "POST", body: JSON.stringify({ expectedRevision: rev, code, name: "P2 CYAN" }) });
    if (r.status === 409 && r.body?.currentRevision != null && !/full/.test(r.body.message || "")) { rev = r.body.currentRevision; continue; }
    if (r.status !== 200) { $("lobby-status").textContent = r.body?.message || "Could not join"; return; }
    S.online = { code, token: r.body.token, seat: 1, roomRevision: r.body.roomRevision, offset: 0, startMs: null };
    S.match = createMatch(buildTrack(r.body.seedKey, "Room"), { mode: "online" });
    applyRoomView(r.body);
    startPolling();
    return;
  }
}

function startPolling() {
  stopPolling();
  S.pollTimer = setInterval(pollRoom, 220);
}
function stopPolling() { if (S.pollTimer) clearInterval(S.pollTimer); S.pollTimer = null; }

async function pollRoom() {
  const o = S.online;
  if (!o) return;
  try {
    const r = await api("/api/rooms/" + o.code + "?token=" + encodeURIComponent(o.token));
    if (r.status === 200) applyRoomView(r.body);
  } catch { /* transient */ }
}

async function onlineAction(kind) {
  const o = S.online;
  if (!o || o.startMs == null) return;
  const tMs = nowMs();
  if (tMs < 0) return;
  flashPad(o.seat, kind);
  for (let i = 0; i < 4; i++) {
    const r = await api("/api/rooms/input", { method: "POST", body: JSON.stringify({ expectedRevision: o.roomRevision, code: o.code, token: o.token, kind, tMs }) });
    if (r.status === 409) { o.roomRevision = r.body.currentRevision ?? r.body.roomRevision; continue; }
    if (r.status === 200) {
      applyRoomView(r.body);
      const ev = [...(r.body.match?.events || [])].reverse().find((e) => e.seat === o.seat);
      if (ev) showJudge(o.seat, ev.type);
    }
    return;
  }
}

// ---------- events -> sound / fx ----------
function processEvents(m) {
  for (const e of m.events) {
    if (e.seq <= S.lastEventSeq) continue;
    S.lastEventSeq = e.seq;
    if (e.type === "perfect") { sfx.perfect(e.seat); burst(e.seat, 10); }
    else if (e.type === "good") sfx.good(e.seat);
    else if (e.type === "miss") sfx.miss();
    else if (e.type === "overdrive") { sfx.overdrive(e.seat); banner((e.seat === 0 ? "AMBER" : "CYAN") + " OVERDRIVE!", 900); }
    else if (e.type === "slam") { sfx.slam(e.from); S.shake = 14; burst(e.from, 26); }
    else if (e.type === "counter") { sfx.clang(); S.shake = 10; banner("COUNTER-BLOCK!", 900); }
    else if (e.type === "round") { sfx.round(); }
  }
}

let bannerTimer = null;
function banner(text, ms) {
  const b = $("banner");
  b.textContent = text;
  b.hidden = false;
  clearTimeout(bannerTimer);
  if (ms) bannerTimer = setTimeout(() => { b.hidden = true; }, ms);
}

function burst(seat, n) {
  const dir = seat === 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    S.particles.push({ x: 0, y: 0, vx: dir * (1 + Math.random() * 4), vy: (Math.random() - 0.5) * 4, life: 1, seat });
  }
}

// ---------- HUD ----------
function updateHud() {
  const m = S.match;
  if (!m) return;
  $("led-p1").textContent = String(m.roundsWon[0]);
  $("led-p2").textContent = String(m.roundsWon[1]);
  $("round-label").textContent = "ROUND " + m.round + " / 3 · BEST OF 3";
  $("bpm-label").textContent = m.track.bpm + " BPM";
  const pips = $("round-pips");
  pips.innerHTML = "";
  for (let i = 0; i < 3; i++) {
    const el = document.createElement("i");
    if (m.roundWinners[i] === 0) el.className = "w0";
    if (m.roundWinners[i] === 1) el.className = "w1";
    pips.appendChild(el);
  }
  for (const s of [0, 1]) {
    const p = m.players[s];
    $(s === 0 ? "p1-surge" : "p2-surge").style.width = p.surge + "%";
    $(s === 0 ? "p1-surge-label" : "p2-surge-label").textContent = m.slam && m.slam.from === s ? "SLAM!" : p.surge >= OVERDRIVE_AT ? "OVERDRIVE READY" : "SURGE " + Math.round(p.surge);
    const counterBtn = document.querySelector(`.pad-btn.counter[data-seat="${s}"]`);
    counterBtn.classList.toggle("armed", Boolean(m.slam && m.slam.from !== s));
  }
  $("streak-line").textContent = "STREAK " + dailyStreak();
}

// ---------- rendering ----------
function resize() {
  const wrap = canvas.parentElement;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(280, wrap.clientWidth);
  const h = Math.max(240, wrap.clientHeight);
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}

function ledText(text, x, y, size, color) {
  ctx.save();
  ctx.font = "900 " + size + "px ui-monospace, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawStadium(w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#1b1815");
  g.addColorStop(0.55, "#121110");
  g.addColorStop(1, "#0b0a09");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // stands: tiered rows of tiny crowd lights
  const rows = 7;
  for (let r = 0; r < rows; r++) {
    const y = 10 + r * 9;
    ctx.fillStyle = r % 2 ? "#1d1a17" : "#191613";
    ctx.fillRect(0, y - 4, w, 8);
    for (let x = 6 + (r % 2) * 5; x < w; x += 11) {
      const k = (x * 7 + r * 13) % 17;
      ctx.fillStyle = k === 0 ? "rgba(255,159,28,.55)" : k === 5 ? "rgba(0,229,255,.4)" : "rgba(224,164,104,.16)";
      ctx.fillRect(x, y - 1, 2, 2);
    }
  }
  // floodlight cones
  for (const fx of [w * 0.12, w * 0.88]) {
    const lg = ctx.createRadialGradient(fx, 0, 4, fx, h * 0.5, h * 0.9);
    lg.addColorStop(0, "rgba(255,236,200,.13)");
    lg.addColorStop(1, "rgba(255,236,200,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, w, h);
  }
}

function draw(m, w, h) {
  ctx.save();
  if (S.shake > 0.3) {
    ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
    S.shake *= 0.86;
  }
  drawStadium(w, h);
  const portrait = h > w * 1.05;
  const cy = portrait ? h * 0.40 : h * 0.46;
  const padX = portrait ? 26 : 70;
  const left = padX, right = w - padX;
  const mid = (left + right) / 2;
  const half = (right - left) / 2;
  const railH = portrait ? 46 : 58;

  // copper rail
  const rail = ctx.createLinearGradient(0, cy - railH / 2, 0, cy + railH / 2);
  rail.addColorStop(0, "#5a3717");
  rail.addColorStop(0.25, "#e0a468");
  rail.addColorStop(0.5, "#b87333");
  rail.addColorStop(0.8, "#7a4a20");
  rail.addColorStop(1, "#3e2610");
  ctx.fillStyle = rail;
  ctx.fillRect(left - 14, cy - railH / 2, right - left + 28, railH);
  // brushed streaks
  ctx.strokeStyle = "rgba(255,230,190,.12)";
  ctx.lineWidth = 1;
  for (let y = cy - railH / 2 + 3; y < cy + railH / 2; y += 4) {
    ctx.beginPath(); ctx.moveTo(left - 14, y); ctx.lineTo(right + 14, y); ctx.stroke();
  }
  // coil windings
  const coils = portrait ? 16 : 26;
  for (let i = 0; i <= coils; i++) {
    const x = left + ((right - left) * i) / coils;
    ctx.strokeStyle = "rgba(46,25,9,.85)";
    ctx.lineWidth = portrait ? 3 : 3.5;
    ctx.beginPath();
    ctx.ellipse(x, cy, portrait ? 5 : 7, railH / 2 + 3, 0, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
    ctx.strokeStyle = "rgba(240,190,130,.55)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(x - 2, cy, portrait ? 5 : 7, railH / 2 + 3, 0, Math.PI * 0.62, Math.PI * 1.38);
    ctx.stroke();
  }

  // territory tint: amber pushes right, cyan pushes left
  const coreX = mid + (m.pos / GOAL) * half;
  ctx.fillStyle = "rgba(255,159,28,.20)";
  ctx.fillRect(left - 14, cy - railH / 2, Math.max(0, coreX - left + 14), railH);
  ctx.fillStyle = "rgba(0,229,255,.18)";
  ctx.fillRect(coreX, cy - railH / 2, Math.max(0, right + 14 - coreX), railH);

  // tick marks & center
  ctx.fillStyle = "rgba(255,244,220,.55)";
  for (let i = -4; i <= 4; i++) {
    const x = mid + (i / 4) * half * 0.92;
    ctx.fillRect(x - 1, cy + railH / 2 + 10, 2, i === 0 ? 14 : 8);
  }

  // goal pylons
  drawGoal(left - 6, cy, railH, "#ff9f1c", "P1 GOAL", -1);
  drawGoal(right + 6, cy, railH, "#00e5ff", "P2 GOAL", 1);

  // strike zones with collapsing pulse rings
  const zoneY = portrait ? cy + railH / 2 + h * 0.2 : cy + railH / 2 + 92;
  const zoneR = portrait ? 30 : 38;
  const bf = currentBeatFloat(m);
  const nextBeat = Math.ceil(bf - 0.0001);
  const frac = Math.max(0, Math.min(1, 1 - (nextBeat - bf)));
  const active = m.phase === "play" || m.phase === "countin";
  drawStrikeZone(portrait ? w * 0.25 : left + half * 0.42, zoneY, zoneR, "#ff9f1c", frac, active, m.players[0], "A");
  drawStrikeZone(portrait ? w * 0.75 : right - half * 0.42, zoneY, zoneR, "#00e5ff", frac, active, m.players[1], "L");

  // beat lane above rail
  drawBeatLane(m, left, right, cy - railH / 2 - (portrait ? 34 : 44), bf);

  // slam projectile
  if (m.slam) {
    const s = m.slam;
    const prog = Math.max(0, Math.min(1, (m.timeMs - s.launchMs) / (s.impactMs - s.launchMs)));
    const dir = s.from === 0 ? 1 : -1;
    const sx = coreX + dir * prog * half * 0.55;
    const col = s.from === 0 ? "#ff9f1c" : "#00e5ff";
    ctx.save();
    const trail = ctx.createLinearGradient(coreX, cy, sx, cy);
    trail.addColorStop(0, "rgba(255,244,220,0)");
    trail.addColorStop(1, col);
    ctx.strokeStyle = trail;
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.shadowColor = col; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.moveTo(coreX, cy); ctx.lineTo(sx, cy); ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(sx, cy, 15 + 5 * Math.sin(prog * Math.PI), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff4dc";
    ctx.beginPath(); ctx.arc(sx, cy, 6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    const target = s.from === 0 ? 1 : 0;
    ledText("COUNTER " + (target === 0 ? "S" : "K") + " AT IMPACT", mid, cy - railH / 2 - (portrait ? 70 : 84), portrait ? 13 : 16, "#fff4dc");
  }

  // plasma core
  drawCore(coreX, cy, portrait ? 22 : 28, m);

  // particles
  for (const p of S.particles) {
    p.x += p.vx; p.y += p.vy; p.life -= 0.035;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.seat === 0 ? "#ffbf5e" : "#7df3ff";
    ctx.fillRect(coreX + p.x - 2, cy + p.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
  S.particles = S.particles.filter((p) => p.life > 0);

  // phase text
  if (!S.running && !(S.online && S.online.startMs != null)) {
    if (S.mode !== "online") ledText(S.mode === "daily" ? "DAILY CLASH" : S.mode === "bot" ? "VS RHYTHM BOT" : "2P SPLIT-PAD", mid, cy - railH / 2 - (portrait ? 78 : 92), portrait ? 20 : 26, "#e0a468");
  } else if (m.phase === "countin") {
    const n = Math.ceil(-bf);
    ledText(n > 0 ? String(n) : "GO", mid, portrait ? h * 0.2 : cy - railH / 2 - 92, portrait ? 44 : 54, "#fff4dc");
  } else if (m.phase === "roundbreak") {
    const wnr = m.roundWinners[m.roundWinners.length - 1];
    ledText((wnr === 0 ? "AMBER" : "CYAN") + " TAKES ROUND " + m.round, mid, portrait ? h * 0.2 : cy - railH / 2 - 92, portrait ? 20 : 28, wnr === 0 ? "#ff9f1c" : "#00e5ff");
  } else if (m.phase === "matchover") {
    ledText((m.winner === 0 ? "AMBER" : "CYAN") + " WINS THE CLASH", mid, portrait ? h * 0.2 : cy - railH / 2 - 92, portrait ? 20 : 30, m.winner === 0 ? "#ff9f1c" : "#00e5ff");
  }

  // stats strip at bottom
  const t0 = matchTotals(m, 0), t1 = matchTotals(m, 1);
  ctx.font = (portrait ? 11 : 12) + "px ui-monospace, Menlo, monospace";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ff9f1c";
  ctx.textAlign = "left";
  if (portrait) {
    ctx.fillText("P1  PERFECT " + t0.perfect + " · GOOD " + t0.good, 10, h - 26);
    ctx.fillText("    MISS " + t0.miss + " · COUNTER " + t0.counters, 10, h - 11);
    ctx.fillStyle = "#00e5ff";
    ctx.textAlign = "right";
    ctx.fillText("PERFECT " + t1.perfect + " · GOOD " + t1.good + "  P2", w - 10, h - 26);
    ctx.fillText("MISS " + t1.miss + " · COUNTER " + t1.counters, w - 10, h - 11);
  } else {
    ctx.fillText("PERFECT " + t0.perfect + "  GOOD " + t0.good + "  MISS " + t0.miss + "  CTR " + t0.counters, 10, h - 10);
    ctx.fillStyle = "#00e5ff";
    ctx.textAlign = "right";
    ctx.fillText("PERFECT " + t1.perfect + "  GOOD " + t1.good + "  MISS " + t1.miss + "  CTR " + t1.counters, w - 10, h - 10);
  }
  ctx.restore();
}

function drawGoal(x, cy, railH, color, label, side) {
  ctx.save();
  ctx.fillStyle = "#1a1613";
  ctx.fillRect(x - 9, cy - railH / 2 - 34, 18, railH + 68);
  ctx.strokeStyle = "#b87333";
  ctx.lineWidth = 2;
  ctx.strokeRect(x - 9, cy - railH / 2 - 34, 18, railH + 68);
  ctx.shadowColor = color; ctx.shadowBlur = 16;
  ctx.fillStyle = color;
  ctx.fillRect(x - 3, cy - railH / 2 - 28, 6, railH + 56);
  ctx.restore();
  ctx.save();
  ctx.translate(x + side * 0, cy - railH / 2 - 42);
  ctx.font = "700 10px ui-monospace, Menlo, monospace";
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.fillText(label, 0, 0);
  ctx.restore();
}

function drawStrikeZone(x, y, r, color, frac, active, p, key) {
  ctx.save();
  // target zone
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,.25)";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(x, y, r * 0.62, 0, Math.PI * 2); ctx.stroke();
  // collapsing ring
  if (active) {
    const rr = r + (1 - frac) * r * 1.9;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.35 + 0.65 * frac;
    ctx.lineWidth = 2 + 3 * frac;
    ctx.shadowColor = color; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // judgement flash
  if (p.lastJudge && p.lastJudgeAt > -1e8) {
    const age = S.match.timeMs - p.lastJudgeAt;
    if (age >= 0 && age < 420) {
      ctx.globalAlpha = 1 - age / 420;
      ctx.fillStyle = p.lastJudge === "miss" ? "#8a7d70" : color;
      ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
  ctx.fillStyle = "#f3ece2";
  ctx.font = "900 " + Math.round(r * 0.7) + "px ui-monospace, Menlo, monospace";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(key, x, y + 1);
  ctx.restore();
}

function drawBeatLane(m, left, right, y, bf) {
  const n = 8;
  const span = right - left;
  ctx.save();
  ctx.strokeStyle = "rgba(184,115,51,.5)";
  ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
  const hitX = left + span * 0.5;
  for (let b = Math.floor(bf) - 4; b <= Math.floor(bf) + 5; b++) {
    const d = b - bf; // beats away
    const x = hitX + d * (span / n);
    if (x < left - 10 || x > right + 10) continue;
    const acc = m.track.accents[((b % m.track.accents.length) + m.track.accents.length) % m.track.accents.length];
    const sz = acc === 2 ? 14 : acc === 1 ? 11 : 8;
    ctx.fillStyle = b < 0 ? "rgba(224,164,104,.35)" : acc === 2 ? "#e0a468" : "#8a6a4a";
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
    ctx.restore();
  }
  ctx.strokeStyle = "#fff4dc";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(hitX, y - 14); ctx.lineTo(hitX, y + 14); ctx.stroke();
  ctx.restore();
}

function drawCore(x, y, r, m) {
  ctx.save();
  const bias = Math.max(-1, Math.min(1, m.pos / GOAL));
  const glow = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 2.6);
  glow.addColorStop(0, "rgba(255,244,220,.9)");
  glow.addColorStop(0.35, bias >= 0 ? "rgba(255,159,28,.55)" : "rgba(0,229,255,.55)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, Math.PI * 2); ctx.fill();
  // two plasma lobes
  ctx.globalCompositeOperation = "lighter";
  const t = m.timeMs / 180;
  for (let i = 0; i < 2; i++) {
    const col = i === 0 ? "#ff9f1c" : "#00e5ff";
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    ctx.shadowColor = col; ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.ellipse(x, y, r * (1.15 + 0.08 * Math.sin(t + i)), r * 0.75, t * (i ? -0.7 : 0.9), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
  const core = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
  core.addColorStop(0, "#ffffff");
  core.addColorStop(0.5, "#fff1d6");
  core.addColorStop(1, bias >= 0 ? "#ff9f1c" : "#00e5ff");
  ctx.fillStyle = core;
  ctx.beginPath(); ctx.arc(x, y, r * 0.72, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// ---------- daily completion ----------
let dailySaved = false;
async function finishDaily(m) {
  if (dailySaved || S.mode !== "daily") return;
  dailySaved = true;
  const date = utcDateKey();
  if (m.winner === 0) {
    const days = LS.get("tugpulse_daily_wins", {});
    days[date] = true;
    LS.set("tugpulse_daily_wins", days);
  }
  const card = buildShareCard(date, m, dailyStreak());
  S.shareText = card;
  LS.set("tugpulse_daily_card_" + date, card);
  $("share-card").textContent = card;
  $("share-card").hidden = false;
  $("btn-share").hidden = false;
  try {
    const boot = await api("/api/bootstrap");
    if (boot.status === 200 && boot.body && Number.isInteger(boot.body.revision)) {
      await api("/api/progress/daily", { method: "POST", body: JSON.stringify({ expectedRevision: boot.body.revision, dateStr: date, completed: m.winner === 0, score: matchTotals(m, 0).perfect * 100, stars: m.winner === 0 ? 3 : 1, shareGrid: card }) });
    }
  } catch { /* offline */ }
}

// ---------- loop ----------
let lastPhase = "";
function frame() {
  const m = S.match;
  if (m) {
    if (S.online) {
      const o = S.online;
      if (o.startMs != null && o.view) {
        // rebuild local view from server snapshot by advancing a fresh replay is done server-side;
        // we mirror server state into our match object for rendering.
        syncFromServer(m, o.view);
      }
    } else if (S.running && !S.frozen) {
      const t = nowMs();
      if (t > m.timeMs) advanceTo(m, t);
      runBot(m);
      if (t > m.timeMs) advanceTo(m, t);
    }
    // beat click
    if (S.running && (m.phase === "play" || m.phase === "countin")) {
      const bf = currentBeatFloat(m);
      const b = Math.round(bf);
      if (b !== S.lastBeatSound && Math.abs(bf - b) < 0.12) {
        S.lastBeatSound = b;
        const idx = ((b + COUNT_IN_BEATS) % m.track.accents.length + m.track.accents.length) % m.track.accents.length;
        sfx.beat(m.track.accents[idx] === 2);
      }
    }
    processEvents(m);
    if (m.phase !== lastPhase) {
      lastPhase = m.phase;
      if (m.phase === "matchover") {
        $("status-line").textContent = (m.winner === 0 ? "AMBER" : "CYAN") + " WINS " + m.roundsWon[0] + "–" + m.roundsWon[1] + " · PRESS RESTART";
        finishDaily(m);
        if (S.mode !== "daily") $("btn-start").textContent = "REMATCH";
      }
    }
    if (S.running && !S.online) {
      const msg = m.phase === "countin" ? "COUNT-IN · FEEL THE PULSE" : m.phase === "play" ? (m.slam ? "OVERDRIVE SLAM IN FLIGHT · RIVAL: HIT COUNTER AT IMPACT" : "HIT STRIKE WHEN THE PULSE RING MEETS THE STRIKE ZONE") : m.phase === "roundbreak" ? "ROUND BREAK · NEXT COUNT-IN INCOMING" : null;
      if (msg && $("status-line").textContent !== msg) $("status-line").textContent = msg;
    }
    updateHud();
    const { w, h } = resize();
    draw(m, w, h);
  }
  requestAnimationFrame(frame);
}

// Mirror authoritative server snapshot: replay isn't shipped, so copy scalar state for rendering.
function syncFromServer(m, v) {
  const s = v.match;
  if (!s) return;
  const elapsed = nowMs();
  m.timeMs = Math.max(s.timeMs, elapsed);
  // advance locally between polls for smooth rings, but keep authoritative scalars
  m.phase = s.phase;
  m.round = s.round;
  m.roundsWon = s.roundsWon.slice();
  m.roundWinners = s.roundWinners.slice();
  m.pos = s.pos;
  m.roundStartMs = s.roundStartMs;
  m.slam = s.slam ? { ...s.slam } : null;
  m.winner = s.winner;
  s.players.forEach((p, i) => { Object.assign(m.players[i], p); });
  for (const e of s.events || []) {
    if (!m.events.some((x) => x.seq === e.seq)) m.events.push(e);
  }
  if (s.phase === "countin" && elapsed >= 0) {
    const bf = currentBeatFloat(m);
    if (bf >= 0) m.phase = "play";
  }
}

// ---------- wiring ----------
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("btn-start").addEventListener("click", () => { dailySaved = false; startLocal(); });
$("btn-create").addEventListener("click", () => { ac(); createRoom(); });
$("btn-join").addEventListener("click", () => { ac(); joinRoom(); });
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-share").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(S.shareText); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY CLASH CARD"; }, 1200); } catch { /* ignore */ }
});

document.querySelectorAll(".pad-btn").forEach((btn) => {
  btn.addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    let seat = Number(btn.dataset.seat);
    if (S.online) seat = S.online.seat;
    playerAction(seat, btn.dataset.kind);
  });
});
// Half-screen touch pads: tapping the arena half strikes for that side (local) or for you (online/bot).
canvas.addEventListener("pointerdown", (ev) => {
  const rect = canvas.getBoundingClientRect();
  const leftHalf = ev.clientX - rect.left < rect.width / 2;
  if (S.online) { playerAction(S.online.seat, "strike"); return; }
  if (S.mode === "bot" || S.mode === "daily") { playerAction(0, "strike"); return; }
  playerAction(leftHalf ? 0 : 1, "strike");
});

const KEYS = { a: [0, "strike"], s: [0, "counter"], l: [1, "strike"], k: [1, "counter"] };
window.addEventListener("keydown", (ev) => {
  if (ev.repeat) return;
  const key = ev.key.toLowerCase();
  if (ev.target && ev.target.tagName === "INPUT") return;
  if (key === " " || key === "enter") {
    if (!S.running && S.mode !== "online") { ev.preventDefault(); startLocal(); }
    return;
  }
  const map = KEYS[key];
  if (!map) return;
  ev.preventDefault();
  if (S.online) { playerAction(S.online.seat, map[1]); return; }
  if ((S.mode === "bot" || S.mode === "daily") && map[0] === 1) { playerAction(0, map[1]); return; }
  playerAction(map[0], map[1]);
});

$("btn-mute").textContent = muted() ? "SOUND OFF" : "SOUND ON";
setMode("local");
requestAnimationFrame(frame);

// QA hooks
window.__TUGPULSE__ = {
  state: S,
  setMode,
  startLocal,
  action: playerAction,
  createRoom,
  joinRoom,
  snapshot() {
    const m = S.match;
    return { mode: S.mode, running: S.running, phase: m.phase, pos: m.pos, round: m.round, roundsWon: m.roundsWon.slice(), surge: m.players.map((p) => p.surge), slam: m.slam, online: S.online ? { code: S.online.code, seat: S.online.seat, status: S.online.status } : null };
  },
  // Freeze a visually rich mid-match moment for captures.
  showcase() {
    setMode("local");
    startLocal();
    const m = S.match;
    const beat = m.track.beatMs;
    let t = 0;
    const step = 4;
    // play both sides for a while with slight offsets, P1 slightly stronger
    for (let b = 0; b < 6; b++) {
      const bt = beatTimeMs(m, b);
      advanceTo(m, bt - 0.35 * beat);
      runBot(m);
      advanceTo(m, bt + 8);
      applyInput(m, { seat: 0, kind: "strike", t: bt + 8 });
      if (b % 3 !== 2) applyInput(m, { seat: 1, kind: "strike", t: bt + (b % 2 ? 80 : 20) });
      void step; void t;
    }
    // push P1 to overdrive if not yet, then launch slam
    let guard = 0;
    let b = 6;
    while (m.players[0].surge < OVERDRIVE_AT && m.phase === "play" && guard++ < 20) {
      const bt = beatTimeMs(m, b++);
      advanceTo(m, bt);
      applyInput(m, { seat: 0, kind: "strike", t: bt });
    }
    if (m.phase === "play") {
      const bt = beatTimeMs(m, b++);
      advanceTo(m, bt);
      applyInput(m, { seat: 0, kind: "strike", t: bt });
    }
    if (m.slam) advanceTo(m, m.slam.launchMs + (m.slam.impactMs - m.slam.launchMs) * 0.55);
    else advanceTo(m, beatTimeMs(m, b) - 0.35 * beat);
    S.running = true;
    S.frozen = true;
    S.lastEventSeq = m.eventSeq;
    updateHud();
    return this.snapshot();
  }
};

window.__FORGE_SMOKE__ = async () => {
  const t = getDailyTrack("2026-12-24");
  const m = createMatch(t);
  advanceTo(m, beatTimeMs(m, 0));
  const r = applyInput(m, { seat: 0, kind: "strike", t: beatTimeMs(m, 0) });
  return { ok: Boolean(S.match) && r.judge === "perfect", judge: r.judge, mode: S.mode, bpm: t.bpm };
};

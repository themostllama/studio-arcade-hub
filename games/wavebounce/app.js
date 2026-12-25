import {
  W,
  H,
  WALL,
  CAMPAIGN,
  NOTE_NAMES,
  baffleEnds,
  getCampaignChamber,
  getDailyChamber,
  getEndlessChamber,
  initialConfig,
  normBaffle,
  scorePing,
  tracePing,
  utcDateKey,
  buildDailyShareCard
} from "./shared/acoustics.mjs";

const canvas = document.getElementById("chamber");
const ctx = canvas.getContext("2d");
const meter = document.getElementById("meter");
const mctx = meter.getContext("2d");

const state = {
  mode: "campaign",
  chamberId: 1,
  round: 1,
  date: utcDateKey(),
  chamber: null,
  config: null,
  rotations: 0,
  revision: 0,
  levels: [],
  streak: 0,
  bestRound: Number(localStorage.getItem("wavebounce.bestRound") || 0),
  ping: null,
  anim: null,
  progress: 0,
  firing: false,
  muted: localStorage.getItem("wavebounce.muted") === "1",
  hintId: null,
  startedAt: Date.now(),
  shareCard: ""
};

// ---------------- audio ----------------
let actx = null;
function audio() {
  if (state.muted) return null;
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function tone(freq, when, dur, gain, type = "sine") {
  const ac = audio();
  if (!ac) return;
  const t0 = ac.currentTime + when;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}
function forkTone(hz, order) {
  // Pure sine fundamental plus a quiet octave partial, like a struck tuning fork.
  tone(hz, 0, 1.6, 0.22);
  tone(hz * 2, 0, 0.5, 0.04);
  if (order === 0) tone(hz * 3, 0, 0.25, 0.015);
}
function clickSound() { tone(1850, 0, 0.035, 0.06, "triangle"); }
function pingSound() {
  tone(1200, 0, 0.08, 0.08, "sine");
  tone(600, 0, 0.12, 0.05, "sine");
}
function chordSound(count) {
  for (let i = 0; i < count; i++) tone([220, 277.18, 329.63, 440][i % 4] * (i >= 4 ? 2 : 1), 0.12 * i, 1.8, 0.12);
}

// ---------------- api ----------------
async function api(pathname, opts = {}) {
  const res = await fetch(pathname, { headers: { "content-type": "application/json" }, ...opts });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  return { res, data };
}

async function refreshState() {
  try {
    const { data } = await api("/api/state?date=" + state.date);
    if (data && typeof data.revision === "number") {
      state.revision = data.revision;
      state.levels = data.levels || [];
      state.streak = data.streak && typeof data.streak.currentStreak === "number" ? data.streak.currentStreak : 0;
    }
  } catch {
    // static hosting: local progress only
  }
  renderRails();
  renderHud();
}

function starsFor(levelId) {
  const l = state.levels.find((x) => x.levelId === levelId);
  return l ? l.stars : 0;
}

// ---------------- chamber loading ----------------
function localChamber() {
  if (state.mode === "daily") return getDailyChamber(state.date);
  if (state.mode === "endless") return getEndlessChamber(state.round, "reverb");
  return getCampaignChamber(state.chamberId);
}

async function loadChamber() {
  state.anim = null;
  state.ping = null;
  state.firing = false;
  state.rotations = 0;
  state.hintId = null;
  state.startedAt = Date.now();
  let chamber = null;
  try {
    const q = new URLSearchParams({ mode: state.mode, id: String(state.chamberId), date: state.date, round: String(state.round), seed: "reverb" });
    const { res, data } = await api("/api/chamber?" + q.toString());
    if (res.ok && data && data.chamber) chamber = data.chamber;
  } catch {}
  if (!chamber) chamber = localChamber();
  state.chamber = chamber;
  state.config = initialConfig(chamber);
  document.getElementById("btn-next").hidden = true;
  hideBanner();
  setStatus("CHAMBER ARMED · ROTATE BAFFLES · FIRE ONE PING");
  document.getElementById("chord-line").textContent = "CHORD SILENT";
  renderRails();
  renderHud();
  renderChord(0);
  draw();
}

function setStatus(s) { document.getElementById("status-line").textContent = s; }
function showBanner(text) { const b = document.getElementById("banner"); b.textContent = text; b.hidden = false; }
function hideBanner() { document.getElementById("banner").hidden = true; }

// ---------------- rendering rails / hud ----------------
function renderRails() {
  const list = document.getElementById("chamber-list");
  list.innerHTML = "";
  document.getElementById("daily-panel").hidden = state.mode !== "daily";
  document.getElementById("endless-panel").hidden = state.mode !== "endless";
  document.getElementById("left-label").textContent = state.mode === "campaign" ? "STUDIO CHAMBERS" : state.mode === "daily" ? "DAILY ECHO" : "ENDLESS REVERB";
  if (state.mode === "campaign") {
    for (const c of CAMPAIGN) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      const st = starsFor("campaign:" + c.id);
      if (c.id === state.chamberId) b.classList.add("active");
      if (st > 0) b.classList.add("cleared");
      b.innerHTML = '<span class="nm">' + String(c.id).padStart(2, "0") + " · " + c.name + '</span><span class="sub">' + "★".repeat(st) + "☆".repeat(3 - st) + " · " + c.forks + " FORKS</span>";
      b.addEventListener("click", () => { state.chamberId = c.id; loadChamber(); });
      li.appendChild(b);
      list.appendChild(li);
    }
  }
  if (state.mode === "daily") {
    document.getElementById("daily-date").textContent = state.date + " UTC";
    document.getElementById("daily-streak").textContent = "STREAK " + state.streak;
  }
  if (state.mode === "endless") {
    document.getElementById("endless-round").textContent = "ROUND " + state.round;
    document.getElementById("endless-best").textContent = "BEST ROUND " + state.bestRound;
  }
  document.getElementById("revision-pill").textContent = "REV " + state.revision;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
}

function liveCounts() {
  const ch = state.chamber;
  if (!ch) return { rung: 0, bounces: 0, hz: null, dist: 0 };
  const p = state.ping;
  if (!p) return { rung: 0, bounces: 0, hz: null, dist: 0 };
  const dist = state.progress;
  const rung = p.strikes.filter((s) => s.dist <= dist);
  const bounces = p.events.filter((e) => e.type === "bounce" && e.dist <= dist).length;
  return { rung: rung.length, bounces, hz: rung.length ? rung[rung.length - 1].hz : null, dist };
}

function renderHud() {
  const ch = state.chamber;
  if (!ch) return;
  document.getElementById("chamber-kicker").textContent = ch.label || "";
  document.getElementById("chamber-name").textContent = ch.name || "";
  const spec = CAMPAIGN.find((c) => c.id === ch.id);
  document.getElementById("chamber-brief").textContent = spec ? spec.teaches : state.mode === "daily" ? "One shared echo per UTC day. Ring every fork with a single ping." : "Procedural reverb chamber, verified solvable in one ping.";
  const live = liveCounts();
  const finished = state.ping && !state.firing;
  const scoring = finished ? state.scoring : null;
  document.getElementById("stat-forks").textContent = live.rung + "/" + ch.forks.length;
  document.getElementById("stat-hz").textContent = live.hz ? live.hz.toFixed(1) : "—";
  document.getElementById("stat-bounces").textContent = String(live.bounces);
  document.getElementById("stat-db").textContent = state.ping ? (62 + live.rung * 4 - Math.min(18, live.dist / 160)).toFixed(0) : "—";
  document.getElementById("stat-turns").textContent = String(state.rotations);
  document.getElementById("stat-par").textContent = String(ch.parAdjustments);
  document.getElementById("stat-score").textContent = scoring ? String(scoring.score) : "0";
  document.getElementById("stat-stars").textContent = scoring ? "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) : "☆☆☆";
  document.getElementById("turn-readout").textContent = "TURNS " + state.rotations + " · PAR " + ch.parAdjustments;
  if (state.ping) {
    document.getElementById("chord-line").textContent = live.rung ? "CHORD " + ch.forks.slice(0, live.rung).map((_, i) => NOTE_NAMES[i]).join(" ") : "WAVE IN FLIGHT";
  }
  drawMeter(live);
}

function renderChord(rung) {
  const ol = document.getElementById("chord");
  ol.innerHTML = "";
  const total = state.chamber ? state.chamber.forks.length : 0;
  for (let i = 0; i < total; i++) {
    const li = document.createElement("li");
    li.textContent = NOTE_NAMES[i];
    li.style.height = 18 + i * 5 + "px";
    if (i < rung) li.classList.add("on");
    ol.appendChild(li);
  }
}

function drawMeter(live) {
  const w = meter.width, h = meter.height;
  mctx.fillStyle = "#0b0d0f";
  mctx.fillRect(0, 0, w, h);
  mctx.strokeStyle = "#1d2227";
  mctx.lineWidth = 1;
  for (let x = 0; x < w; x += 20) { mctx.beginPath(); mctx.moveTo(x + 0.5, 0); mctx.lineTo(x + 0.5, h); mctx.stroke(); }
  for (let y = 0; y < h; y += 20) { mctx.beginPath(); mctx.moveTo(0, y + 0.5); mctx.lineTo(w, y + 0.5); mctx.stroke(); }
  // oscilloscope trace of the wave
  mctx.strokeStyle = "#38e8ff";
  mctx.lineWidth = 1.5;
  mctx.beginPath();
  const active = Boolean(state.ping);
  for (let x = 0; x < w; x++) {
    const t = x / w;
    const env = active ? Math.max(0.15, 1 - Math.max(0, t - live.dist / 2400)) : 0.08;
    const freq = 3 + live.rung * 1.5;
    const y = h * 0.42 + Math.sin(t * Math.PI * 2 * freq + (active ? performance.now() / 180 : 0)) * 22 * env * (active ? 1 : 0.5);
    if (x === 0) mctx.moveTo(x, y); else mctx.lineTo(x, y);
  }
  mctx.stroke();
  // dB bar
  const segs = 24;
  const db = active ? Math.min(1, 0.35 + live.rung * 0.1) : 0;
  const lit = Math.round(segs * db);
  for (let i = 0; i < segs; i++) {
    const x = 8 + i * ((w - 16) / segs);
    mctx.fillStyle = i < lit ? (i > segs * 0.8 ? "#f2c14e" : "#38e8ff") : "#1c2126";
    mctx.fillRect(x, h - 22, (w - 16) / segs - 3, 12);
  }
  mctx.fillStyle = "#c9d1d9";
  mctx.font = "10px ui-monospace, Menlo, monospace";
  mctx.fillText("Hz " + (live.hz ? live.hz.toFixed(1) : "---.-"), 8, 14);
  mctx.fillText("FORKS " + live.rung + "/" + (state.chamber ? state.chamber.forks.length : 0), w - 78, 14);
}

// ---------------- chamber drawing ----------------
function drawWedges() {
  const depth = WALL;
  const step = 26;
  ctx.fillStyle = "#0d0f11";
  ctx.fillRect(0, 0, W, H);
  const wedge = (x1, y1, x2, y2, x3, y3, shade) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath();
    ctx.fillStyle = shade;
    ctx.fill();
    ctx.strokeStyle = "#2a2f35";
    ctx.lineWidth = 1;
    ctx.stroke();
  };
  for (let x = 0; x < W; x += step) {
    wedge(x, 0, x + step, 0, x + step / 2, depth, ((x / step) | 0) % 2 ? "#1b1f23" : "#22272c");
    wedge(x, H, x + step, H, x + step / 2, H - depth, ((x / step) | 0) % 2 ? "#22272c" : "#1b1f23");
  }
  for (let y = 0; y < H; y += step) {
    wedge(0, y, 0, y + step, depth, y + step / 2, ((y / step) | 0) % 2 ? "#1b1f23" : "#22272c");
    wedge(W, y, W, y + step, W - depth, y + step / 2, ((y / step) | 0) % 2 ? "#22272c" : "#1b1f23");
  }
  // chamber floor: fine acoustic grid
  ctx.strokeStyle = "rgba(201,209,217,0.045)";
  ctx.lineWidth = 1;
  for (let x = WALL; x <= W - WALL; x += 40) { ctx.beginPath(); ctx.moveTo(x, WALL); ctx.lineTo(x, H - WALL); ctx.stroke(); }
  for (let y = WALL; y <= H - WALL; y += 40) { ctx.beginPath(); ctx.moveTo(WALL, y); ctx.lineTo(W - WALL, y); ctx.stroke(); }
  ctx.strokeStyle = "#343a41";
  ctx.strokeRect(WALL + 0.5, WALL + 0.5, W - 2 * WALL - 1, H - 2 * WALL - 1);
}

function drawEmitter(e) {
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.fillStyle = "#2a2f35";
  ctx.strokeStyle = "#c9d1d9";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-18, -20); ctx.lineTo(10, -12); ctx.lineTo(10, 12); ctx.lineTo(-18, 20); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#38e8ff";
  ctx.fillRect(10, -6, 6, 12);
  ctx.fillStyle = "#8a929b";
  ctx.font = "11px ui-monospace, Menlo, monospace";
  ctx.fillText("SRC", -16, 36);
  ctx.restore();
}

function drawBaffle(b, angle) {
  const locked = b.adjustable === false;
  const [a, c] = baffleEnds(b, angle);
  ctx.save();
  ctx.lineCap = "butt";
  // shadow
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.lineWidth = 12;
  ctx.beginPath(); ctx.moveTo(a.x + 3, a.y + 4); ctx.lineTo(c.x + 3, c.y + 4); ctx.stroke();
  // brushed titanium body
  const grad = ctx.createLinearGradient(a.x, a.y, c.x, c.y);
  grad.addColorStop(0, locked ? "#6e767f" : "#9aa3ad");
  grad.addColorStop(0.5, locked ? "#9aa3ad" : "#e3e8ed");
  grad.addColorStop(1, locked ? "#6e767f" : "#a7b0ba");
  ctx.strokeStyle = grad;
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
  // brushed grain
  ctx.strokeStyle = "rgba(18,20,23,0.35)";
  ctx.lineWidth = 1;
  const dx = c.x - a.x, dy = c.y - a.y;
  for (let k = 1; k < 8; k++) {
    const t = k / 8;
    const px = a.x + dx * t, py = a.y + dy * t;
    const nx = -dy / b.len, ny = dx / b.len;
    ctx.beginPath(); ctx.moveTo(px - nx * 4, py - ny * 4); ctx.lineTo(px + nx * 4, py + ny * 4); ctx.stroke();
  }
  // pivot mount
  ctx.fillStyle = "#121417";
  ctx.strokeStyle = locked ? "#f2c14e" : "#c9d1d9";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(b.x, b.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  if (locked) {
    ctx.fillStyle = "#f2c14e";
    ctx.fillRect(b.x - 3, b.y - 3, 6, 6);
  }
  if (state.hintId === b.id) {
    ctx.strokeStyle = "#38e8ff";
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.len / 2 + 10, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  // label
  ctx.fillStyle = locked ? "#f2c14e" : "#9aa3ad";
  ctx.font = "11px ui-monospace, Menlo, monospace";
  ctx.fillText(b.id + (locked ? " BOLT" : ""), b.x + 12, b.y - 14);
  ctx.restore();
}

function drawFork(f, rung, order, time) {
  ctx.save();
  ctx.translate(f.x, f.y);
  const vib = rung ? Math.sin(time / 28) * 1.6 : 0;
  if (rung) {
    ctx.strokeStyle = "rgba(242,193,78," + (0.35 + 0.2 * Math.sin(time / 120)) + ")";
    ctx.lineWidth = 2;
    for (let k = 1; k <= 2; k++) {
      ctx.beginPath(); ctx.arc(0, -6, 20 + k * 9 + ((time / 30) % 9), -Math.PI * 0.85, -Math.PI * 0.15); ctx.stroke();
    }
  }
  ctx.strokeStyle = rung ? "#ffe08a" : "#f2c14e";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-7 - vib, -24); ctx.lineTo(-7 - vib, -6);
  ctx.quadraticCurveTo(-7, 4, 0, 4);
  ctx.quadraticCurveTo(7, 4, 7 + vib, -6);
  ctx.lineTo(7 + vib, -24);
  ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, 20); ctx.stroke();
  ctx.fillStyle = "#8a6a1e";
  ctx.fillRect(-8, 20, 16, 5);
  ctx.fillStyle = rung ? "#ffe08a" : "#b99a4a";
  ctx.font = "11px ui-monospace, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.fillText(rung ? NOTE_NAMES[order] : f.id, 0, 40);
  ctx.textAlign = "left";
  ctx.restore();
}

function drawWave(p, dist, time) {
  if (!p) return;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  let head = null;
  for (const s of p.segments) {
    if (s.d0 >= dist) break;
    const frac = Math.min(1, (dist - s.d0) / Math.max(1e-6, s.d1 - s.d0));
    const ex = s.x1 + (s.x2 - s.x1) * frac;
    const ey = s.y1 + (s.y2 - s.y1) * frac;
    ctx.strokeStyle = "rgba(56,232,255,0.22)";
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.strokeStyle = "#38e8ff";
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(ex, ey); ctx.stroke();
    head = { x: ex, y: ey, deg: s.deg, done: frac >= 1 };
  }
  // reflection nodes
  for (const e of p.events) {
    if (e.type === "bounce" && e.dist <= dist) {
      ctx.strokeStyle = "rgba(201,209,217,0.8)";
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(e.x, e.y, 6, 0, Math.PI * 2); ctx.stroke();
    }
  }
  if (head) {
    // wavefront arcs ahead of the head, perpendicular to travel
    const a = (head.deg * Math.PI) / 180;
    ctx.strokeStyle = "#38e8ff";
    for (let k = 0; k < 3; k++) {
      const r = 10 + k * 9 + ((time / 40) % 9);
      ctx.globalAlpha = 0.85 - k * 0.25;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(head.x, head.y, r, a - Math.PI / 3, a + Math.PI / 3);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // absorption splash
  const absorb = p.events.find((e) => e.type === "absorb");
  if (absorb && absorb.dist <= dist) {
    ctx.strokeStyle = "rgba(138,146,155,0.7)";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(absorb.x, absorb.y, 10, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

function draw() {
  const ch = state.chamber;
  if (!ch) return;
  const time = performance.now();
  drawWedges();
  drawEmitter(ch.emitter);
  for (const b of ch.baffles) {
    const angle = b.adjustable === false ? b.solutionAngle : state.config.baffles[b.id];
    drawBaffle(b, angle);
  }
  const p = state.ping;
  const dist = p ? state.progress : -1;
  drawWave(p, dist, time);
  for (const f of ch.forks) {
    const s = p ? p.strikes.find((x) => x.id === f.id && x.dist <= dist) : null;
    drawFork(f, Boolean(s), s ? s.order : 0, time);
  }
  // chamber plate label
  ctx.fillStyle = "rgba(201,209,217,0.55)";
  ctx.font = "11px ui-monospace, Menlo, monospace";
  ctx.fillText("ANECHOIC CHAMBER · WEDGES ABSORB · BAFFLES REFLECT", WALL + 10, H - WALL - 10);
}

function fitCanvas() {
  // keep internal resolution; CSS scales. Nothing to do besides redraw.
  draw();
}

// ---------------- interaction ----------------
function canvasPoint(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
}

canvas.addEventListener("pointerdown", (ev) => {
  if (!state.chamber || state.firing) return;
  const p = canvasPoint(ev);
  let best = null, bestD = 46;
  for (const b of state.chamber.baffles) {
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    if (d < bestD) { bestD = d; best = b; }
  }
  if (!best) return;
  if (best.adjustable === false) {
    setStatus(best.id + " IS BOLTED · FIXED AT ITS TUNED ANGLE");
    return;
  }
  rotate(best.id);
});

function rotate(id) {
  state.config.baffles[id] = normBaffle(state.config.baffles[id] + 45);
  state.rotations++;
  state.hintId = null;
  state.ping = null;
  state.progress = 0;
  hideBanner();
  document.getElementById("btn-next").hidden = true;
  clickSound();
  setStatus("BAFFLE " + id + " TURNED TO " + state.config.baffles[id] + "° · FIRE ONE PING");
  document.getElementById("chord-line").textContent = "CHORD SILENT";
  renderHud();
  renderChord(0);
  draw();
}

function reset() {
  if (!state.chamber) return;
  state.config = initialConfig(state.chamber);
  state.rotations = 0;
  state.ping = null;
  state.progress = 0;
  state.firing = false;
  state.hintId = null;
  hideBanner();
  document.getElementById("btn-next").hidden = true;
  setStatus("CHAMBER RESET · ROTATE BAFFLES · FIRE ONE PING");
  document.getElementById("chord-line").textContent = "CHORD SILENT";
  renderHud();
  renderChord(0);
  draw();
}

function hint() {
  const ch = state.chamber;
  if (!ch) return;
  const b = ch.baffles.find((x) => x.adjustable !== false && normBaffle(state.config.baffles[x.id]) !== normBaffle(x.solutionAngle));
  if (!b) { setStatus("ALL BAFFLES TUNED · FIRE ONE PING"); return; }
  state.hintId = b.id;
  setStatus("HINT · " + b.id + " IS OFF ITS TUNED ANGLE");
  draw();
}

const SPEED = 620; // chamber units per second

async function fire() {
  if (!state.chamber || state.firing) return;
  state.firing = true;
  document.getElementById("btn-ping").disabled = true;
  hideBanner();
  audio();
  pingSound();
  const body = {
    expectedRevision: state.revision,
    mode: state.mode,
    chamberId: state.chamberId,
    date: state.date,
    round: state.round,
    seed: "reverb",
    config: state.config,
    rotations: state.rotations,
    timeMs: Date.now() - state.startedAt
  };
  let result = null;
  let scoring = null;
  let shareCard = null;
  try {
    let { res, data } = await api("/api/ping", { method: "POST", body: JSON.stringify(body) });
    if (res.status === 409 && data) {
      state.revision = data.currentRevision;
      body.expectedRevision = state.revision;
      ({ res, data } = await api("/api/ping", { method: "POST", body: JSON.stringify(body) }));
    }
    if (res.ok && data && data.result) {
      result = data.result;
      scoring = data.scoring;
      shareCard = data.shareCard;
      state.revision = data.revision;
      if (data.state) {
        state.levels = data.state.levels || state.levels;
        if (data.state.streak) state.streak = data.state.streak.currentStreak;
      }
    }
  } catch {}
  if (!result) {
    const local = tracePing(state.chamber, state.config);
    result = local;
    scoring = scorePing(state.chamber, state.config, local, state.rotations);
    if (local.solved && state.mode === "daily") shareCard = buildDailyShareCard(state.date, local, scoring, state.streak);
  }
  // ensure events exist for local fallback
  state.ping = result.segments ? result : tracePing(state.chamber, state.config);
  state.scoring = scoring;
  state.progress = 0;
  setStatus("PING IN FLIGHT");
  const total = state.ping.segments.length ? state.ping.segments[state.ping.segments.length - 1].d1 : 0;
  const sounded = new Set();
  const start = performance.now();
  await new Promise((resolve) => {
    const tick = (now) => {
      state.progress = Math.min(total, ((now - start) / 1000) * SPEED);
      for (const s of state.ping.strikes) {
        if (s.dist <= state.progress && !sounded.has(s.id)) {
          sounded.add(s.id);
          forkTone(s.hz, s.order);
        }
      }
      renderHud();
      renderChord(sounded.size);
      if (state.progress >= total) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  state.firing = false;
  document.getElementById("btn-ping").disabled = false;
  const solved = state.ping.solved;
  if (solved) {
    chordSound(Math.min(4, state.ping.forksTotal));
    showBanner("RESONANCE · ALL " + state.ping.forksTotal + " FORKS · " + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars));
    setStatus("SOLVED IN ONE PING · " + scoring.score + " PTS · TURNS " + state.rotations + " / PAR " + scoring.par);
    if (state.mode === "daily" && shareCard) {
      state.shareCard = shareCard;
      document.getElementById("share-card").textContent = shareCard;
    }
    if (state.mode === "endless") {
      state.bestRound = Math.max(state.bestRound, state.round);
      localStorage.setItem("wavebounce.bestRound", String(state.bestRound));
    }
    const hasNext = state.mode === "endless" || (state.mode === "campaign" && state.chamberId < CAMPAIGN.length);
    document.getElementById("btn-next").hidden = !hasNext;
  } else {
    showBanner(state.ping.forksRung + " / " + state.ping.forksTotal + " FORKS RANG");
    setStatus("ECHO LOST IN THE WEDGES · RETUNE BAFFLES · PING AGAIN");
    document.getElementById("chord-line").textContent = state.ping.forksRung ? "CHORD BROKE AT " + NOTE_NAMES[state.ping.forksRung - 1] + " · " + state.ping.forksRung + "/" + state.ping.forksTotal : "CHORD SILENT · NO FORK RANG";
  }
  renderRails();
  renderHud();
  draw();
}

function next() {
  if (state.mode === "endless") state.round++;
  else if (state.mode === "campaign" && state.chamberId < CAMPAIGN.length) state.chamberId++;
  loadChamber();
}

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  loadChamber();
}));
document.getElementById("btn-ping").addEventListener("click", fire);
document.getElementById("btn-reset").addEventListener("click", reset);
document.getElementById("btn-hint").addEventListener("click", hint);
document.getElementById("btn-next").addEventListener("click", next);
document.getElementById("btn-mute").addEventListener("click", (e) => {
  state.muted = !state.muted;
  localStorage.setItem("wavebounce.muted", state.muted ? "1" : "0");
  e.currentTarget.textContent = state.muted ? "SOUND OFF" : "SOUND ON";
  e.currentTarget.setAttribute("aria-pressed", String(state.muted));
});
document.getElementById("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || document.getElementById("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setStatus("CHORD CARD COPIED"); } catch { setStatus("SELECT THE CHORD CARD TO COPY"); }
});
document.getElementById("btn-mute").textContent = state.muted ? "SOUND OFF" : "SOUND ON";

window.addEventListener("resize", fitCanvas);

function loop() {
  if (state.ping && !state.firing && state.ping.solved) draw();
  else if (state.firing) draw();
  requestAnimationFrame(loop);
}

window.__WAVEBOUNCE__ = {
  state,
  loadChamber,
  fire,
  reset,
  hint,
  rotate,
  solve() {
    for (const b of state.chamber.baffles) state.config.baffles[b.id] = normBaffle(b.solutionAngle);
    state.rotations = state.chamber.parAdjustments;
    draw();
  }
};

window.__FORGE_SMOKE__ = () => {
  const ch = getCampaignChamber(1);
  const solved = tracePing(ch, ch.verifiedSolution).solved;
  return { ok: solved && Boolean(state.chamber), campaign: CAMPAIGN.length };
};

await refreshState();
await loadChamber();
loop();

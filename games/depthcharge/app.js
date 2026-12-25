import { createAudioEngine } from "./vendor/audio.mjs";
import {
  WORLD,
  buildShareCard,
  createRun,
  getCampaignBook,
  getDailyBook,
  getEndlessBook,
  planAutopilot,
  scoreRun,
  stepRun,
  utcDateKey
} from "./shared/engine.mjs";

const audio = createAudioEngine({ storageKey: "depthcharge_muted" });
audio.attachAutoUnlock();

const $ = (id) => document.getElementById(id);
const canvas = $("sea");
const ctx = canvas.getContext("2d");
const gauge = $("gauge");
const gctx = gauge.getContext("2d");

const state = {
  mode: "campaign",
  date: utcDateKey(),
  seed: "atlantic",
  book: null,
  run: null,
  phase: "ready", // ready | playing | paused | over
  inputs: [],
  held: { left: false, right: false },
  pendingDrop: { port: false, starboard: false },
  pendingDepth: 0,
  revision: 0,
  acc: 0,
  lastTs: 0,
  demo: false,
  demoInputs: null,
  demoIdx: 0,
  demoCursor: { s: 0 },
  logSeen: 0,
  best: {},
  streak: 0,
  fx: []
};

function sfx(name, opts) {
  if (audio.isMuted()) return;
  try { audio.unlock(); audio.play(name, opts); } catch {}
}

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { res, data };
  } catch { return { res: null, data: null }; }
}

function localBook() {
  if (state.mode === "daily") return getDailyBook(state.date);
  if (state.mode === "endless") return getEndlessBook(state.seed);
  return getCampaignBook();
}

function loadBest() {
  try { state.best = JSON.parse(localStorage.getItem("depthcharge_best") || "{}"); } catch { state.best = {}; }
  try {
    const s = JSON.parse(localStorage.getItem("depthcharge_streak") || "{}");
    state.streak = s.count || 0;
  } catch { state.streak = 0; }
}

function saveBest(score) {
  const key = state.mode === "daily" ? "daily:" + state.date : state.mode;
  if (!state.best[key] || score > state.best[key]) {
    state.best[key] = score;
    try { localStorage.setItem("depthcharge_best", JSON.stringify(state.best)); } catch {}
  }
}

function bumpStreak() {
  if (state.mode !== "daily") return;
  try {
    const s = JSON.parse(localStorage.getItem("depthcharge_streak") || "{}");
    if (s.last === state.date) { state.streak = s.count || 1; return; }
    const prev = new Date(state.date + "T00:00:00Z");
    prev.setUTCDate(prev.getUTCDate() - 1);
    const y = prev.toISOString().slice(0, 10);
    state.streak = s.last === y ? (s.count || 0) + 1 : 1;
    localStorage.setItem("depthcharge_streak", JSON.stringify({ last: state.date, count: state.streak }));
  } catch {}
}

async function loadBook() {
  const q = new URLSearchParams({ mode: state.mode, date: state.date, seed: state.seed });
  const { data } = await api("./api/patrol?" + q.toString());
  let book = data && data.book && Array.isArray(data.book.patrols) ? data.book : null;
  const local = localBook();
  if (!book || !book.patrols[0] || !Array.isArray(book.patrols[0].subs)) book = local;
  // server book omits nothing needed, but keep local as source of truth for identical seeds
  state.book = local;
  resetRun();
  renderPanels();
}

function resetRun() {
  state.run = createRun(state.book);
  state.inputs = [];
  state.phase = "ready";
  state.demo = false;
  state.logSeen = 0;
  state.fx = [];
  $("sonar-log").innerHTML = "";
  const um0 = $("sonar-log-m"); if (um0) um0.innerHTML = "";
  showOverlay();
  updateHud();
}

function patrolName(i) {
  const p = state.book.patrols[Math.min(i, state.book.patrols.length - 1)];
  return p ? p.name : "";
}

function showOverlay(kind) {
  const ov = $("overlay");
  const r = state.run;
  if (state.phase === "playing") { ov.classList.add("hidden"); return; }
  ov.classList.remove("hidden");
  const modeLabel = state.mode === "daily" ? "UTC DAILY PATROL " + state.date : state.mode === "endless" ? "ENDLESS ATLANTIC" : "CAMPAIGN · 6 PATROLS";
  if (state.phase === "over") {
    const sc = scoreRun(state.book, r);
    $("overlay-kicker").textContent = modeLabel;
    $("overlay-title").textContent = sc.cleared ? "CONVOY ESCORTED" : r.hull <= 0 ? "DESTROYER LOST" : state.mode === "endless" ? "PATROL ENDED" : "PATROL FAILED";
    $("overlay-text").textContent = "Score " + sc.score + " · " + "★".repeat(sc.stars) + "☆".repeat(3 - sc.stars) + " · Subs sunk " + sc.sunk + " · Escaped " + sc.escaped + " · Hull " + sc.hull + "/3";
    $("btn-start").textContent = "PATROL AGAIN";
  } else {
    $("overlay-kicker").textContent = modeLabel;
    $("overlay-title").textContent = "DEPTHCHARGE";
    $("overlay-text").textContent = "Steer along the surface. Set the depth pistol to SHALLOW, MID or DEEP. Roll barrels off the port or starboard rack so they detonate at the U-boat's depth as it passes. Dodge rising sea-mines.";
    $("btn-start").textContent = "START PATROL";
  }
}

function startPlay() {
  if (state.phase === "over") resetRun();
  state.phase = "playing";
  $("overlay").classList.add("hidden");
  sfx("hardware-click");
}

function currentSteer() {
  if (state.held.left && !state.held.right) return -1;
  if (state.held.right && !state.held.left) return 1;
  return 0;
}

function recordInput(tick, steer, port, starboard, depth) {
  const last = state.inputs[state.inputs.length - 1];
  if (!port && !starboard && !depth && last && last.s === steer && !last.p && !last.b && !last.d) return;
  state.inputs.push({ k: tick, s: steer, p: port ? 1 : 0, b: starboard ? 1 : 0, d: depth || 0 });
}

function tickOnce() {
  const r = state.run;
  let input;
  if (state.demo) {
    const cur = { steer: state.demoCursor.s, port: false, starboard: false, depth: 0 };
    while (state.demoIdx < state.demoInputs.length && state.demoInputs[state.demoIdx].k <= r.tick) {
      const e = state.demoInputs[state.demoIdx++];
      cur.steer = e.s; state.demoCursor.s = e.s;
      if (e.p) cur.port = true;
      if (e.b) cur.starboard = true;
      if (e.d) cur.depth = e.d;
    }
    input = cur;
  } else {
    const steer = currentSteer();
    input = { steer, port: state.pendingDrop.port, starboard: state.pendingDrop.starboard, depth: state.pendingDepth };
    recordInput(r.tick, steer, input.port, input.starboard, input.depth);
    state.pendingDrop.port = false;
    state.pendingDrop.starboard = false;
    state.pendingDepth = 0;
  }
  const before = r.events.length;
  stepRun(state.book, r, input);
  for (let i = before; i < r.events.length; i++) onEvent(r.events[i]);
  if (r.finished) endRun();
}

function onEvent(e) {
  if (e.type === "drop") sfx("drop-d-pluck", { pitchShift: 0.8 });
  if (e.type === "sink") { sfx("synth-chime", { step: Math.min(6, e.combo) }); state.fx.push({ kind: "sink", t: performance.now() }); }
  if (e.type === "hit") sfx("alarm-buzz");
  if (e.type === "mine-cleared") sfx("pentatonic-marimba", { step: 3 });
  if (e.type === "patrol-clear") sfx("synth-chime", { step: 5 });
}

function endRun() {
  if (state.phase === "over") return;
  state.phase = "over";
  const sc = scoreRun(state.book, state.run);
  saveBest(sc.score);
  if (sc.cleared) bumpStreak();
  showOverlay();
  updateHud();
  if (!state.demo) submitRun();
}

async function submitRun() {
  const body = { expectedRevision: state.revision, mode: state.mode, date: state.date, seed: state.seed, inputs: state.inputs };
  const { res, data } = await api("./api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (data && Number.isInteger(data.revision)) state.revision = data.revision;
  if (res && res.status === 409 && data && Number.isInteger(data.currentRevision)) state.revision = data.currentRevision;
  if (data && data.state && data.state.streak !== undefined && state.mode === "daily") {
    // server streak is authoritative when online
  }
}

function loop(ts) {
  if (!state.lastTs) state.lastTs = ts;
  let dt = Math.min(0.1, (ts - state.lastTs) / 1000);
  state.lastTs = ts;
  if (state.phase === "playing") {
    state.acc += dt;
    let guard = 0;
    while (state.acc >= WORLD.DT && state.phase === "playing" && guard++ < 8) {
      tickOnce();
      state.acc -= WORLD.DT;
    }
  }
  draw();
  updateHud();
  requestAnimationFrame(loop);
}

// ---------------- rendering ----------------
const C = {
  deep: "#081520",
  wave: "#152e42",
  hull: "#cbd5e1",
  amber: "#ffb347",
  mine: "#ff3b3b"
};

function drawBackground(r) {
  const W = WORLD.W, H = WORLD.H;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#0b1a26");
  g.addColorStop(WORLD.SURFACE_Y / H, "#12304a");
  g.addColorStop(0.45, "#0c2233");
  g.addColorStop(1, "#050d14");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // night sky with stars + moon
  ctx.fillStyle = "#0a1824";
  ctx.fillRect(0, 0, W, WORLD.SURFACE_Y - 10);
  ctx.fillStyle = "rgba(203,213,225,0.55)";
  for (let i = 0; i < 40; i++) {
    const x = (i * 137.5) % W, y = (i * 53.3) % (WORLD.SURFACE_Y - 24) + 4;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  ctx.fillStyle = "#e8e2cf";
  ctx.beginPath(); ctx.arc(W - 120, 34, 16, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#0a1824";
  ctx.beginPath(); ctx.arc(W - 113, 30, 14, 0, Math.PI * 2); ctx.fill();

  // light shafts
  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = "#9fd3ff";
  for (let i = 0; i < 5; i++) {
    const x = 120 + i * 180;
    ctx.beginPath();
    ctx.moveTo(x, WORLD.SURFACE_Y);
    ctx.lineTo(x + 50, WORLD.SURFACE_Y);
    ctx.lineTo(x + 140, H);
    ctx.lineTo(x + 30, H);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // depth bands + amber gauge ticks on left
  for (let d = 1; d <= 3; d++) {
    const y = WORLD.DEPTH_Y[d];
    ctx.strokeStyle = r.depthSetting === d ? "rgba(255,179,71,0.55)" : "rgba(255,179,71,0.18)";
    ctx.setLineDash([10, 12]);
    ctx.lineWidth = r.depthSetting === d ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(64, y); ctx.lineTo(W, y); ctx.stroke();
    ctx.setLineDash([]);
  }
  // gauge rail
  ctx.fillStyle = "#0a1a28";
  ctx.fillRect(0, WORLD.SURFACE_Y - 10, 60, H - WORLD.SURFACE_Y + 10);
  ctx.strokeStyle = "#2b4a63";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(60, WORLD.SURFACE_Y - 10); ctx.lineTo(60, H); ctx.stroke();
  ctx.font = "bold 11px Menlo, monospace";
  ctx.textAlign = "right";
  for (let m = 0; m <= 120; m += 10) {
    const y = WORLD.SURFACE_Y + (m / 120) * (WORLD.SEABED_Y - WORLD.SURFACE_Y);
    const major = m % 30 === 0;
    ctx.strokeStyle = C.amber;
    ctx.globalAlpha = major ? 0.95 : 0.55;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(60 - (major ? 22 : 12), y); ctx.lineTo(58, y); ctx.stroke();
    if (major) { ctx.fillStyle = C.amber; ctx.fillText(String(m), 34, y + 4); }
  }
  ctx.globalAlpha = 1;
  const labels = ["", "SHALLOW", "MID", "DEEP"];
  ctx.textAlign = "left";
  for (let d = 1; d <= 3; d++) {
    const y = WORLD.DEPTH_Y[d];
    ctx.fillStyle = r.depthSetting === d ? C.amber : "rgba(255,179,71,0.6)";
    ctx.fillRect(62, y - 1, 10, 2);
    ctx.font = "bold 10px Menlo, monospace";
    ctx.fillText(labels[d], 76, y - 6);
  }

  // seabed
  ctx.fillStyle = "#0a141b";
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 40) ctx.lineTo(x, WORLD.SEABED_Y + Math.sin(x * 0.021) * 6 + Math.sin(x * 0.007) * 5);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#1d3446";
  ctx.stroke();
}

function drawWaves(t) {
  const y0 = WORLD.SURFACE_Y;
  ctx.fillStyle = C.wave;
  ctx.beginPath();
  ctx.moveTo(0, y0 + 14);
  for (let x = 0; x <= WORLD.W; x += 8) {
    const y = y0 + Math.sin(x * 0.018 + t * 1.6) * 4 + Math.sin(x * 0.041 - t * 2.2) * 2;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(WORLD.W, y0 + 22);
  ctx.lineTo(0, y0 + 22);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(203,213,225,0.55)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = 0; x <= WORLD.W; x += 8) {
    const y = y0 + Math.sin(x * 0.018 + t * 1.6) * 4 + Math.sin(x * 0.041 - t * 2.2) * 2;
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function drawShip(r) {
  const x = r.shipX, y = WORLD.SURFACE_Y;
  ctx.save();
  ctx.translate(x, y);
  const blink = r.invuln > 0 && Math.floor(r.invuln * 12) % 2 === 0;
  ctx.globalAlpha = blink ? 0.45 : 1;
  // wake
  ctx.fillStyle = "rgba(203,213,225,0.18)";
  const dir = r.steer || 1;
  ctx.beginPath();
  ctx.moveTo(-dir * 60, 4);
  ctx.lineTo(-dir * 130, 10);
  ctx.lineTo(-dir * 60, 12);
  ctx.closePath();
  ctx.fill();
  // hull
  ctx.fillStyle = "#8fa1b3";
  ctx.beginPath();
  ctx.moveTo(-62, -8);
  ctx.lineTo(58, -8);
  ctx.lineTo(70, -2);
  ctx.lineTo(54, 12);
  ctx.lineTo(-52, 12);
  ctx.lineTo(-64, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = C.hull;
  ctx.beginPath();
  ctx.moveTo(-62, -8);
  ctx.lineTo(58, -8);
  ctx.lineTo(60, -3);
  ctx.lineTo(-62, -3);
  ctx.closePath();
  ctx.fill();
  // boot stripe
  ctx.fillStyle = "#b3412c";
  ctx.fillRect(-56, 7, 112, 3);
  // deckhouse
  ctx.fillStyle = "#aebdcb";
  ctx.fillRect(-26, -24, 44, 16);
  ctx.fillStyle = C.hull;
  ctx.fillRect(-18, -36, 26, 12);
  ctx.fillStyle = "#1b2f40";
  for (let i = 0; i < 4; i++) ctx.fillRect(-15 + i * 6, -33, 3, 4);
  // funnel
  ctx.fillStyle = "#5d6f80";
  ctx.fillRect(8, -46, 9, 12);
  ctx.fillStyle = "#1b2f40";
  ctx.fillRect(8, -46, 9, 3);
  // mast
  ctx.strokeStyle = C.hull;
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-6, -36); ctx.lineTo(-6, -58); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-16, -52); ctx.lineTo(4, -52); ctx.stroke();
  // forward gun
  ctx.fillStyle = "#7d8d9c";
  ctx.fillRect(34, -14, 12, 6);
  ctx.fillRect(44, -12, 12, 2);
  // racks with barrels
  for (const side of ["port", "starboard"]) {
    const sx = side === "port" ? -WORLD.RACK_OFFSET : WORLD.RACK_OFFSET - 8;
    const ready = r.reload[side] <= 0;
    ctx.fillStyle = "#3b4d5c";
    ctx.fillRect(sx - 4, -12, 18, 3);
    ctx.fillStyle = ready ? "#d9a24a" : "#5b4a2c";
    ctx.beginPath();
    ctx.roundRect(sx, -11, 10, 14, 3);
    ctx.fill();
    ctx.fillStyle = ready ? "#3b2a10" : "#2a2418";
    ctx.fillRect(sx, -6, 10, 2);
  }
  // number
  ctx.fillStyle = "#1b2f40";
  ctx.font = "bold 8px Menlo, monospace";
  ctx.textAlign = "center";
  ctx.fillText("D-24", -36, 3);
  ctx.restore();

  // depth pistol indicator above ship
  ctx.save();
  ctx.font = "bold 11px Menlo, monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = C.amber;
  ctx.fillText("PISTOL ▸ " + WORLD.DEPTH_NAMES[r.depthSetting], x, y - 66);
  ctx.restore();
}

function drawSub(sub, t) {
  ctx.save();
  ctx.translate(sub.x, sub.y);
  const dir = sub.vx >= 0 ? 1 : -1;
  ctx.scale(dir * 1.35, 1.35);
  // sonar contact ring
  ctx.strokeStyle = sub.kind === "ace" ? "rgba(255,120,80,0.7)" : "rgba(255,179,71,0.45)";
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, 0, 52, 24, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // hull
  const body = ctx.createLinearGradient(0, -12, 0, 12);
  body.addColorStop(0, sub.kind === "ace" ? "#a3b596" : "#9fb3c4");
  body.addColorStop(1, "#3a4d5c");
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-42, 0);
  ctx.quadraticCurveTo(-40, -11, -20, -11);
  ctx.lineTo(26, -10);
  ctx.quadraticCurveTo(44, -8, 46, 0);
  ctx.quadraticCurveTo(44, 9, 26, 10);
  ctx.lineTo(-20, 11);
  ctx.quadraticCurveTo(-40, 11, -42, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#0b1620";
  ctx.stroke();
  // conning tower
  ctx.fillStyle = sub.kind === "ace" ? "#8ea083" : "#7f95a8";
  ctx.fillRect(-8, -22, 18, 12);
  ctx.fillRect(-2, -30, 2, 8);
  ctx.fillRect(3, -27, 2, 5);
  // deck gun
  ctx.fillStyle = "#3a4a57";
  ctx.fillRect(14, -14, 8, 4);
  // propeller
  ctx.strokeStyle = "#9fb0bf";
  ctx.lineWidth = 2;
  const ph = Math.sin(t * 20) * 6;
  ctx.beginPath(); ctx.moveTo(-44, -ph); ctx.lineTo(-44, ph); ctx.stroke();
  // portholes
  ctx.fillStyle = C.amber;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(-16 + i * 12, 0, 1.8, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
  // depth tag
  ctx.font = "bold 9px Menlo, monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,179,71,0.85)";
  ctx.fillText(WORLD.DEPTH_NAMES[sub.depth] + (sub.kind === "ace" ? " · ACE" : ""), sub.x, sub.y + 46);
}

function drawMine(m, t) {
  ctx.save();
  ctx.translate(m.x, m.y);
  // tether
  ctx.strokeStyle = "rgba(255,59,59,0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, 14); ctx.lineTo(-m.drift * 0.6, Math.min(60, WORLD.SEABED_Y - m.y)); ctx.stroke();
  // horns
  ctx.strokeStyle = "#ff8a8a";
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 11, Math.sin(a) * 11);
    ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
    ctx.stroke();
  }
  const g = ctx.createRadialGradient(-4, -4, 2, 0, 0, 13);
  g.addColorStop(0, "#ff7a7a");
  g.addColorStop(1, "#a31616");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = C.mine;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // warning blink near surface
  if (m.y < WORLD.SURFACE_Y + 120 && Math.floor(t * 4) % 2 === 0) {
    ctx.strokeStyle = "rgba(255,59,59,0.8)";
    ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

function drawCharge(c) {
  ctx.save();
  ctx.translate(c.x, c.y);
  // bubble trail
  ctx.fillStyle = "rgba(203,213,225,0.35)";
  for (let i = 1; i <= 4; i++) {
    ctx.beginPath(); ctx.arc(-c.vx * 0.05 * i + Math.sin(i * 2 + c.y * 0.1) * 2, -12 * i, 2.2 - i * 0.3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = "#c9ced6";
  ctx.beginPath(); ctx.roundRect(-7, -11, 14, 22, 4); ctx.fill();
  ctx.fillStyle = "#6d7782";
  ctx.fillRect(-7, -3, 14, 2);
  ctx.fillRect(-7, 3, 14, 2);
  ctx.fillStyle = C.amber;
  ctx.fillRect(-7, -8, 14, 3);
  ctx.restore();
  // depth target marker
  ctx.strokeStyle = "rgba(255,179,71,0.5)";
  ctx.setLineDash([3, 4]);
  ctx.beginPath(); ctx.moveTo(c.x, c.y + 12); ctx.lineTo(c.x + c.vx * ((c.targetY - c.y) / WORLD.CHARGE_FALL), c.targetY); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = C.amber;
  ctx.font = "bold 9px Menlo, monospace";
  ctx.textAlign = "center";
  ctx.fillText(WORLD.DEPTH_NAMES[c.target][0], c.x, c.y - 15);
}

function drawBlast(b, t) {
  const age = state.run.t - b.t;
  const k = Math.min(1, age / 0.9);
  ctx.save();
  ctx.translate(b.x, b.y);
  // water column upward
  ctx.globalAlpha = (1 - k) * 0.7;
  ctx.fillStyle = "#dce8f0";
  const colH = 40 + k * 90;
  ctx.beginPath();
  ctx.moveTo(-10 - k * 8, 6);
  ctx.quadraticCurveTo(-6, -colH * 0.6, -14 - k * 10, -colH);
  ctx.quadraticCurveTo(0, -colH - 14, 14 + k * 10, -colH);
  ctx.quadraticCurveTo(6, -colH * 0.6, 10 + k * 8, 6);
  ctx.closePath();
  ctx.fill();
  // shock ellipse
  ctx.globalAlpha = 1 - k;
  ctx.strokeStyle = b.hits ? C.amber : "rgba(220,232,240,0.8)";
  ctx.lineWidth = 3 - k * 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, WORLD.BLAST_RX * (0.4 + k * 0.9), WORLD.BLAST_RY * (0.4 + k * 0.9), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(255,179,71," + (1 - k) * 0.35 + ")";
  ctx.beginPath(); ctx.arc(0, 0, 26 * (1 - k * 0.5), 0, Math.PI * 2); ctx.fill();
  if (b.hits && age < 0.8) {
    ctx.globalAlpha = 1 - age / 0.8;
    ctx.fillStyle = C.amber;
    ctx.font = "bold 16px Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText("SUNK!", 0, -60 - age * 20);
  }
  ctx.restore();
}

function draw() {
  const r = state.run;
  if (!r) return;
  const t = r.t;
  drawBackground(r);
  drawWaves(t);
  for (const m of r.mines) drawMine(m, t);
  for (const sub of r.subs) drawSub(sub, t);
  for (const c of r.charges) drawCharge(c);
  for (const b of r.blasts) drawBlast(b, t);
  drawShip(r);

  // patrol banner
  const p = state.book.patrols[Math.min(r.patrolIndex, state.book.patrols.length - 1)];
  ctx.font = "bold 13px Menlo, monospace";
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,179,71,0.9)";
  ctx.fillText("PATROL " + (r.patrolIndex + 1) + " · " + (p ? p.name.toUpperCase() : ""), WORLD.W - 16, 24);
  ctx.fillStyle = "rgba(203,213,225,0.7)";
  ctx.font = "11px Menlo, monospace";
  ctx.fillText("T+" + t.toFixed(1) + "s", WORLD.W - 16, 42);
  drawGauge(r);
}

function drawGauge(r) {
  drawGaugeOn(gctx, gauge, r);
  const gm = document.getElementById('gauge-m');
  if (gm && gm.offsetParent !== null) drawGaugeOn(gm.getContext('2d'), gm, r);
}

function drawGaugeOn(gctx, gauge, r) {
  const W = gauge.width, H = gauge.height;
  gctx.fillStyle = "#081520";
  gctx.fillRect(0, 0, W, H);
  // brass gauge dial
  const cx = W / 2, cy = 104, R = 78;
  gctx.strokeStyle = "#7a5a26";
  gctx.lineWidth = 6;
  gctx.beginPath(); gctx.arc(cx, cy, R, 0, Math.PI * 2); gctx.stroke();
  gctx.fillStyle = "#0d2030";
  gctx.beginPath(); gctx.arc(cx, cy, R - 4, 0, Math.PI * 2); gctx.fill();
  for (let i = 0; i <= 24; i++) {
    const a = -Math.PI * 0.75 + (i / 24) * Math.PI * 1.5;
    const major = i % 4 === 0;
    gctx.strokeStyle = C.amber;
    gctx.lineWidth = major ? 2.5 : 1;
    gctx.beginPath();
    gctx.moveTo(cx + Math.cos(a) * (R - 10), cy + Math.sin(a) * (R - 10));
    gctx.lineTo(cx + Math.cos(a) * (R - (major ? 24 : 17)), cy + Math.sin(a) * (R - (major ? 24 : 17)));
    gctx.stroke();
  }
  const depthIdx = r.depthSetting;
  const a = -Math.PI * 0.75 + ((depthIdx - 1) / 2) * Math.PI * 1.5;
  gctx.strokeStyle = "#ff5a3c";
  gctx.lineWidth = 3;
  gctx.beginPath(); gctx.moveTo(cx, cy); gctx.lineTo(cx + Math.cos(a) * (R - 26), cy + Math.sin(a) * (R - 26)); gctx.stroke();
  gctx.fillStyle = C.amber;
  gctx.beginPath(); gctx.arc(cx, cy, 5, 0, Math.PI * 2); gctx.fill();
  gctx.fillStyle = C.hull;
  gctx.font = "bold 13px Menlo, monospace";
  gctx.textAlign = "center";
  gctx.fillText(WORLD.DEPTH_NAMES[depthIdx], cx, cy + 40);
  gctx.fillStyle = "rgba(255,179,71,0.8)";
  gctx.font = "9px Menlo, monospace";
  gctx.fillText("DEPTH PISTOL", cx, cy + 54);

  // rack status
  gctx.textAlign = "left";
  ["port", "starboard"].forEach((side, i) => {
    const y = 210 + i * 40;
    gctx.fillStyle = "rgba(203,213,225,0.75)";
    gctx.font = "10px Menlo, monospace";
    gctx.fillText(side === "port" ? "PORT RACK" : "STBD RACK", 16, y);
    const ready = 1 - Math.min(1, r.reload[side] / WORLD.RELOAD);
    gctx.fillStyle = "#0a1a28";
    gctx.fillRect(16, y + 6, W - 32, 10);
    gctx.fillStyle = ready >= 1 ? C.amber : "#7a5a26";
    gctx.fillRect(16, y + 6, (W - 32) * ready, 10);
    gctx.strokeStyle = "#2b4a63";
    gctx.strokeRect(16, y + 6, W - 32, 10);
  });
}

function updateHud() {
  const r = state.run;
  if (!r || !state.book) return;
  const p = state.book.patrols[Math.min(r.patrolIndex, state.book.patrols.length - 1)];
  $("hud-score").textContent = String(r.score);
  $("hud-patrol").textContent = (r.patrolIndex + 1) + "/" + state.book.patrolCount;
  const sunkHere = r.sunkByPatrol[r.patrolIndex] || 0;
  $("hud-sinks").textContent = sunkHere + "/" + (p ? p.quota : 0);
  $("hud-hull").textContent = "▮".repeat(r.hull) + "▯".repeat(3 - r.hull);
  $("hud-combo").textContent = "×" + Math.max(1, r.combo);
  $("stat-combo").textContent = String(r.bestCombo);
  $("stat-escaped").textContent = String(r.escaped);
  $("stat-mines").textContent = String(r.minesCleared);
  $("stat-barrels").textContent = String(r.chargesDropped);
  const key = state.mode === "daily" ? "daily:" + state.date : state.mode;
  $("stat-best").textContent = state.best[key] ? String(state.best[key]) : "—";
  $("streak").textContent = String(state.streak);
  const sm = $("streak-m"); if (sm) sm.textContent = String(state.streak);
  const bm = $("best-m"); if (bm) bm.textContent = state.best[key] ? String(state.best[key]) : "—";
  document.querySelectorAll(".ctl.depth").forEach((b) => b.classList.toggle("active", Number(b.dataset.depth) === r.depthSetting));

  // log
  if (r.events.length > state.logSeen) {
    const ul = $("sonar-log");
    for (let i = state.logSeen; i < r.events.length; i++) {
      const e = r.events[i];
      let txt = null, cls = "";
      if (e.type === "sink") { txt = "SUNK " + WORLD.DEPTH_NAMES[e.depth] + " U-BOAT ×" + e.combo; cls = "sink"; }
      else if (e.type === "escape") txt = "CONTACT LOST · " + WORLD.DEPTH_NAMES[e.depth];
      else if (e.type === "hit") { txt = "MINE STRIKE · HULL " + e.hull; cls = "hit"; }
      else if (e.type === "mine-cleared") txt = "MINE DESTROYED +40";
      else if (e.type === "patrol-clear") { txt = "PATROL " + e.patrol + " CLEAR"; cls = "sink"; }
      else if (e.type === "patrol-fail") { txt = "PATROL " + e.patrol + " FAILED"; cls = "hit"; }
      if (txt) {
        const li = document.createElement("li");
        li.textContent = txt;
        li.className = cls;
        ul.prepend(li);
        const um = document.getElementById("sonar-log-m");
        if (um) um.prepend(li.cloneNode(true));
      }
    }
    while (ul.children.length > 9) ul.removeChild(ul.lastChild);
    const um = document.getElementById("sonar-log-m");
    if (um) { while (um.children.length > 7) um.removeChild(um.lastChild); }
    state.logSeen = r.events.length;
  }
  renderPatrolList();
  $("status-line").textContent = (state.phase === "playing" || state.phase === "paused-demo")
    ? "PISTOL " + WORLD.DEPTH_NAMES[r.depthSetting] + " · PORT " + (r.reload.port <= 0 ? "READY" : "RELOADING") + " · STBD " + (r.reload.starboard <= 0 ? "READY" : "RELOADING")
    : state.phase === "over" ? "PATROL OVER · RESTART TO SAIL AGAIN" : "STANDING BY · SET DEPTH · ROLL BARRELS";
}

function renderPatrolList() {
  const ol = $("patrol-list");
  const r = state.run;
  const items = state.book.patrols.slice(0, state.mode === "endless" ? 8 : state.book.patrolCount);
  const html = items.map((p, i) => {
    const cleared = (r.sunkByPatrol && false) || i < r.judged && r.events.some((e) => e.type === "patrol-clear" && e.patrol === i + 1);
    const cls = i === r.patrolIndex ? "current" : cleared ? "cleared" : "";
    return '<li class="' + cls + '"><span class="num">' + String(i + 1).padStart(2, "0") + '</span><span>' + p.name + '</span><span class="st">' + (cleared ? "✓" : p.quota + "▼") + "</span></li>";
  }).join("");
  if (ol.dataset.html !== html) { ol.innerHTML = html; ol.dataset.html = html; }
}

function renderPanels() {
  $("daily-line").textContent = "UTC DAILY PATROL " + state.date;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  updateHud();
}

// ---------------- input ----------------
function setDepth(d) {
  if (state.phase === "ready") startPlay();
  state.pendingDepth = d;
  if (state.phase !== "playing") state.run.depthSetting = d;
  sfx("hardware-click");
}
function queueDrop(side) {
  if (state.phase === "ready") startPlay();
  if (state.phase !== "playing") return;
  state.pendingDrop[side] = true;
}

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", async () => {
  state.mode = b.dataset.mode;
  await loadBook();
}));
$("btn-start").addEventListener("click", () => {
  if (state.phase === "over") resetRun();
  startPlay();
});
$("btn-restart").addEventListener("click", () => { resetRun(); startPlay(); });
$("btn-sound").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-sound").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-sound").setAttribute("aria-pressed", String(muted));
});
$("shareBtn").addEventListener("click", async () => {
  const r = state.run;
  const sc = scoreRun(state.book, r);
  const card = buildShareCard(state.date, state.mode === "daily" ? state.book : { ...state.book, patrols: state.book.patrols.slice(0, state.book.patrolCount) }, r, sc)
    .replace("DEPTHCHARGE DAILY PATROL " + state.date, state.mode === "daily" ? "DEPTHCHARGE DAILY PATROL " + state.date : "DEPTHCHARGE " + state.mode.toUpperCase());
  try { await navigator.clipboard.writeText(card); $("shareBtn").textContent = "COPIED"; setTimeout(() => ($("shareBtn").textContent = "SHARE CARD"), 1200); } catch {}
  state.lastShare = card;
});

document.querySelectorAll(".ctl.depth").forEach((b) => b.addEventListener("pointerdown", (e) => { e.preventDefault(); setDepth(Number(b.dataset.depth)); }));
document.querySelectorAll(".ctl.drop").forEach((b) => b.addEventListener("pointerdown", (e) => { e.preventDefault(); queueDrop(b.dataset.drop); }));
document.querySelectorAll(".ctl.steer").forEach((b) => {
  const dir = Number(b.dataset.steer);
  const on = (e) => { e.preventDefault(); if (state.phase === "ready") startPlay(); if (dir < 0) state.held.left = true; else state.held.right = true; b.classList.add("held"); };
  const off = () => { if (dir < 0) state.held.left = false; else state.held.right = false; b.classList.remove("held"); };
  b.addEventListener("pointerdown", on);
  b.addEventListener("pointerup", off);
  b.addEventListener("pointercancel", off);
  b.addEventListener("pointerleave", off);
});

// drag on canvas to steer toward pointer
let dragging = false;
canvas.addEventListener("pointerdown", (e) => {
  dragging = true;
  if (state.phase === "ready") startPlay();
  steerToPointer(e);
});
canvas.addEventListener("pointermove", (e) => { if (dragging) steerToPointer(e); });
window.addEventListener("pointerup", () => { if (dragging) { dragging = false; state.pointerSteer = 0; state.held.left = false; state.held.right = false; } });
function steerToPointer(e) {
  const rect = canvas.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * WORLD.W;
  state.held.left = x < state.run.shipX - 12;
  state.held.right = x > state.run.shipX + 12;
}

window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (k === "arrowleft" || k === "a") { e.preventDefault(); if (state.phase === "ready") startPlay(); state.held.left = true; }
  if (k === "arrowright" || k === "d") { e.preventDefault(); if (state.phase === "ready") startPlay(); state.held.right = true; }
  if (e.repeat) return;
  if (k === "q") queueDrop("port");
  if (k === "e" || k === " ") { e.preventDefault(); queueDrop("starboard"); }
  if (k === "1") setDepth(1);
  if (k === "2") setDepth(2);
  if (k === "3") setDepth(3);
  if (k === "enter" && state.phase !== "playing") { if (state.phase === "over") resetRun(); startPlay(); }
});
window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "arrowleft" || k === "a") state.held.left = false;
  if (k === "arrowright" || k === "d") state.held.right = false;
});

// ---------------- hooks ----------------
window.__DEPTHCHARGE__ = {
  state,
  loadBook,
  startPlay,
  demoTo(secs, mode) {
    if (mode) state.mode = mode;
    state.book = localBook();
    const plan = planAutopilot(state.book);
    state.run = createRun(state.book);
    state.demo = true;
    state.demoInputs = plan.inputs;
    state.demoIdx = 0;
    state.demoCursor = { s: 0 };
    state.phase = "playing";
    state.logSeen = 0;
    $("sonar-log").innerHTML = "";
  const um0 = $("sonar-log-m"); if (um0) um0.innerHTML = "";
    $("overlay").classList.add("hidden");
    const target = Math.round(secs / WORLD.DT);
    while (state.run.tick < target && !state.run.finished) tickOnce();
    state.phase = state.run.finished ? "over" : "playing";
    // freeze demo playback so capture shows this instant
    state.phase = "paused-demo";
    draw();
    updateHud();
    renderPanels();
    const sc = scoreRun(state.book, state.run);
    return { t: state.run.t, score: state.run.score, sunk: state.run.sunk, hull: state.run.hull, patrol: state.run.patrolIndex + 1, stars: sc.stars };
  }
};

window.__FORGE_SMOKE__ = () => ({
  ok: Boolean(state.book && state.run && document.getElementById("sea")),
  mode: state.mode,
  phase: state.phase,
  patrols: state.book ? state.book.patrolCount : 0
});

(async function boot() {
  loadBest();
  const { data } = await api("./api/state?date=" + state.date);
  if (data && Number.isInteger(data.revision)) state.revision = data.revision;
  if (data && data.streak && Number.isInteger(data.streak.current)) state.streak = Math.max(state.streak, data.streak.current);
  $("btn-sound").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  await loadBook();
  requestAnimationFrame(loop);
})();

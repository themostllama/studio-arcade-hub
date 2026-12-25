// CandleSurfer client — canvas renderer + fixed-step input recorder.
// $LLAMA = Fictional Arcade Points · Not Real Crypto.
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  CAMPAIGN, DISCLAIMER, DT, PITCH,
  buildShareCard, createRun, getCampaignTrack, getDailyTrack, getEndlessTrack,
  scoreRun, stepRun, supportAt, surfaceAt, utcDateKey
} from "./shared/physics.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("chart");
const ctx = canvas.getContext("2d");
const ladder = $("ladder");
const lctx = ladder.getContext("2d");
const audio = createAudioEngine({ storageKey: "candlesurfer_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const LS_KEY = "candlesurfer_local_v1";
function loadLocal() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch { return {}; }
}
function saveLocal(p) { try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch {} }
const local = loadLocal();
local.best = local.best || {};
local.stars = local.stars || {};

const state = {
  mode: "campaign",
  trackId: 1,
  round: 1,
  seed: "volatility",
  date: utcDateKey(),
  track: null,
  run: null,
  phase: "ready", // ready | running | crashed | finished
  held: false,
  holds: [],
  revision: 0,
  acc: 0,
  lastTs: 0,
  camX: 0,
  shake: 0,
  flash: 0,
  particles: [],
  pops: [],
  shareCard: null,
  hint: false,
  hintHolds: null,
  submitted: false,
  bass: null
};

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { res, data };
  } catch { return { res: null, data: null }; }
}

function localTrack() {
  if (state.mode === "daily") return getDailyTrack(state.date);
  if (state.mode === "endless") return getEndlessTrack(state.round, state.seed);
  return getCampaignTrack(state.trackId);
}
function trackKey() {
  if (state.mode === "daily") return "daily:" + state.date;
  if (state.mode === "endless") return "endless";
  return "campaign:" + state.trackId;
}

function loadTrack() {
  state.track = localTrack();
  state.run = createRun(state.track);
  state.run.events = [];
  state.phase = "ready";
  state.holds = [];
  state.held = false;
  state.particles = [];
  state.pops = [];
  state.shareCard = null;
  state.submitted = false;
  state.hintHolds = null;
  state.camX = 0;
  renderPanels();
  setBanner(null);
  $("status-line").textContent = "TERMINAL ARMED · TAP / SPACE TO RIDE · HOLD TO BOOST";
}

function startRun() {
  if (state.phase === "running") return;
  if (state.phase !== "ready") { resetRun(); }
  state.phase = "running";
  audio.unlock();
  startBass();
}

function resetRun() {
  state.run = createRun(state.track);
  state.run.events = [];
  state.holds = [];
  state.phase = "ready";
  state.particles = [];
  state.pops = [];
  state.submitted = false;
  setBanner(null);
}

// ---------------- audio ----------------
function startBass() {
  if (state.bass || audio.isMuted()) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    const ac = new AC();
    const g = ac.createGain();
    g.gain.value = 0.0;
    const o = ac.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = 55;
    const f = ac.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = 240;
    const lfo = ac.createOscillator();
    lfo.type = "square"; lfo.frequency.value = 4;
    const lg = ac.createGain(); lg.gain.value = 0.035;
    lfo.connect(lg); lg.connect(g.gain);
    o.connect(f); f.connect(g); g.connect(ac.destination);
    o.start(); lfo.start();
    state.bass = { ac, g, o, lfo };
  } catch {}
}
function stopBass() {
  if (!state.bass) return;
  try { state.bass.o.stop(); state.bass.lfo.stop(); state.bass.ac.close(); } catch {}
  state.bass = null;
}
function sfx(kind, mult = 1) {
  if (kind === "jump") audio.play("alarm-buzz", { pitchShift: 1.6 });
  else if (kind === "ring") audio.play("synth-chime", { step: Math.min(7, mult) });
  else if (kind === "grind") audio.play("hardware-click", { step: 2 });
  else if (kind === "land") audio.play("hardware-click", { step: 0 });
  else if (kind === "crash") audio.play("alarm-buzz", { pitchShift: 0.5 });
  else if (kind === "finish") { audio.play("synth-chime", { step: 1 }); setTimeout(() => audio.play("synth-chime", { step: 4 }), 120); }
}

// ---------------- simulation ----------------
function tick() {
  const s = state.run;
  if (state.phase !== "running") return;
  if (state.held) state.holds.push(s.tick);
  stepRun(state.track, s, state.held);
  const evs = s.events || [];
  for (const e of evs) {
    if (e.type === "jump") { sfx("jump"); burst(s.x, s.y, "#ffb347", 6); }
    else if (e.type === "ring") { sfx("ring", e.mult); burst(s.x, s.y + 0.6, "#ffb347", 14); state.pops.push({ x: s.x, y: s.y + 1.6, text: "+" + (100 * e.mult) + " x" + e.mult, life: 1 }); }
    else if (e.type === "grind") sfx("grind");
    else if (e.type === "land") { if (e.rail) burst(s.x, s.y, "#10f5a0", 5); }
    else if (e.type === "crash") { sfx("crash"); state.shake = 1; burst(s.x, s.y, "#ff3b5c", 26); }
    else if (e.type === "finish") { sfx("finish"); state.flash = 1; }
  }
  s.events = [];
  if (!s.alive) {
    state.phase = "crashed";
    stopBass();
    setBanner("<strong>LIQUIDATED</strong>SLED BROKE SUPPORT · TAP TO RE-RIDE", true);
    $("status-line").textContent = "MARGIN CALL · SLED FELL BELOW SUPPORT";
    submit();
  } else if (s.finished) {
    state.phase = "finished";
    stopBass();
    submit();
  }
}

async function submit() {
  if (state.submitted) return;
  state.submitted = true;
  const t = state.track, s = state.run;
  const res = { finished: s.finished, x: s.x, rawScore: s.score, rings: s.rings, bestChain: s.bestChain, grind: s.grind };
  const scoring = scoreRun(t, res);
  const key = trackKey();
  if (s.finished) {
    local.stars[key] = Math.max(local.stars[key] || 0, scoring.stars);
    if (state.mode === "campaign" && state.trackId < 6) local.unlocked = Math.max(local.unlocked || 1, state.trackId + 1);
  }
  local.best[key] = Math.max(local.best[key] || 0, scoring.score);
  if (state.mode === "daily" && s.finished) state.shareCard = buildShareCard(state.date, t, res, scoring);
  saveLocal(local);

  const body = { expectedRevision: state.revision, mode: state.mode, trackId: state.trackId, date: state.date, round: state.round, seed: state.seed, holds: state.holds };
  const { res: r, data } = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r && r.status === 409 && data) {
    state.revision = data.currentRevision;
    body.expectedRevision = state.revision;
    const again = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (again.data && Number.isInteger(again.data.revision)) state.revision = again.data.revision;
    if (again.data && again.data.shareCard) state.shareCard = again.data.shareCard;
  } else if (data && Number.isInteger(data.revision)) {
    state.revision = data.revision;
    if (data.shareCard) state.shareCard = data.shareCard;
  }
  if (s.finished) {
    const stars = "\u2605".repeat(scoring.stars) + "\u2606".repeat(3 - scoring.stars);
    setBanner("<strong>SESSION CLOSED " + stars + "</strong>" + scoring.score + " $LLAMA PTS · " + (state.mode === "endless" ? "TAP FOR NEXT WAVE" : "TAP TO RIDE AGAIN"), false);
    $("status-line").textContent = "FILLED · " + scoring.score + " FICTIONAL ARCADE POINTS";
    if (state.mode === "endless") state.round = Math.min(60, state.round + 1);
  }
  renderPanels();
}

// ---------------- rendering ----------------
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 3;
    state.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 + Math.random() * 0.4, color });
  }
}

function view() {
  const w = canvas.clientWidth || 960, h = canvas.clientHeight || 520;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h, mobile: w < 560 };
}

function draw() {
  const t = state.track, s = state.run;
  if (!t || !s) return;
  const { w, h, mobile } = view();
  ctx.fillStyle = "#090d10";
  ctx.fillRect(0, 0, w, h);

  const axisW = mobile ? 38 : 54;
  const plotW = w - axisW;
  const topPad = mobile ? 26 : 30;
  const botPad = mobile ? 34 : 40;
  const plotH = h - topPad - botPad;
  const unitsVisible = mobile ? 11 : 19;
  const sx = plotW / unitsVisible;
  const pMin = t.priceMin, pMax = t.priceMax;
  const sy = plotH / (pMax - pMin);
  const targetCam = Math.max(0, s.x - unitsVisible * (mobile ? 0.3 : 0.28));
  state.camX += (targetCam - state.camX) * 0.25;
  const cam = state.camX;
  const X = (x) => (x - cam) * sx;
  const Y = (p) => topPad + (pMax - p) * sy;

  ctx.save();
  if (state.shake > 0) { ctx.translate((Math.random() - 0.5) * 10 * state.shake, (Math.random() - 0.5) * 10 * state.shake); state.shake *= 0.88; if (state.shake < 0.03) state.shake = 0; }

  // price grid
  ctx.lineWidth = 1;
  ctx.font = (mobile ? 9 : 11) + "px " + "Menlo, Consolas, monospace";
  const step = niceStep((pMax - pMin) / (mobile ? 5 : 7));
  for (let p = Math.ceil(pMin / step) * step; p <= pMax; p += step) {
    const y = Y(p);
    ctx.strokeStyle = "#16232a";
    ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(plotW, y + 0.5); ctx.stroke();
    ctx.fillStyle = "#6f857c";
    ctx.fillText(p.toFixed(step < 1 ? 1 : 0), plotW + 5, y + 3);
  }
  // time grid + session labels
  const first = Math.floor(cam / PITCH) - 1;
  for (let i = first; ; i++) {
    const x = 3 + i * PITCH;
    if (X(x) > plotW) break;
    if (X(x) < -sx) continue;
    ctx.strokeStyle = "#111b21";
    ctx.beginPath(); ctx.moveTo(Math.round(X(x)) + 0.5, topPad); ctx.lineTo(Math.round(X(x)) + 0.5, h - botPad); ctx.stroke();
  }
  ctx.strokeStyle = "#23343c";
  ctx.beginPath(); ctx.moveTo(plotW + 0.5, 0); ctx.lineTo(plotW + 0.5, h); ctx.stroke();

  // volume strip
  const volTop = h - botPad + 6, volH = botPad - 12;
  for (const c of t.candles) {
    const x0 = X(c.x0), x1 = X(c.x1);
    if (x1 < 0 || x0 > plotW) continue;
    const v = 0.25 + ((c.i * 37) % 10) / 13 + Math.abs(c.close - c.open) * 0.08;
    const bh = Math.min(volH, v * volH * 0.7);
    ctx.fillStyle = c.bull ? "rgba(16,245,160,0.28)" : "rgba(255,59,92,0.28)";
    ctx.fillRect(x0, volTop + volH - bh, Math.max(1, x1 - x0), bh);
  }

  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, plotW, h); ctx.clip();

  // liquidation gaps
  for (let i = 1; i < t.candles.length; i++) {
    const c = t.candles[i], p = t.candles[i - 1];
    if (!c.gapBefore) continue;
    const x0 = X(p.x1), x1 = X(c.x0);
    if (x1 < 0 || x0 > plotW) continue;
    const floor = supportAt(t, (p.x1 + c.x0) / 2);
    const yTop = Y(Math.max(p.high, c.high) + 1.2);
    const yBot = Y(floor);
    ctx.fillStyle = "rgba(255,59,92,0.10)";
    ctx.fillRect(x0, yTop, x1 - x0, h - botPad - yTop);
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, yTop, x1 - x0, h - botPad - yTop); ctx.clip();
    ctx.strokeStyle = "rgba(255,59,92,0.45)";
    ctx.lineWidth = 1;
    for (let k = -h; k < (x1 - x0) + h; k += 9) {
      ctx.beginPath(); ctx.moveTo(x0 + k, h - botPad); ctx.lineTo(x0 + k + h, h - botPad - h); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = "#ff3b5c";
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(x0, yBot); ctx.lineTo(x1, yBot); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#ff3b5c";
    ctx.font = "bold " + (mobile ? 8 : 10) + "px Menlo, Consolas, monospace";
    ctx.save();
    ctx.font = "bold " + (mobile ? 8 : 10) + "px Menlo, Consolas, monospace";
    const gl = "LIQUIDATION GAP";
    const gw = ctx.measureText(gl).width;
    ctx.fillText(gw < x1 - x0 - 4 ? gl : "LIQ GAP", Math.max(x0 + 3, Math.min((x0 + x1) / 2 - gw / 2, x1 - 3 - Math.min(gw, x1 - x0))), Math.min(h - botPad - 8, yBot + 16));
    ctx.restore();
    ctx.font = (mobile ? 9 : 11) + "px Menlo, Consolas, monospace";
  }

  // support line
  ctx.strokeStyle = "rgba(255,179,71,0.75)";
  ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.moveTo(0, Y(t.support)); ctx.lineTo(plotW, Y(t.support)); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#ffb347";
  ctx.fillText("SUPPORT " + t.support.toFixed(2), 6, Y(t.support) - 4);

  // candles
  for (const c of t.candles) {
    const x0 = X(c.x0), x1 = X(c.x1);
    if (x1 < -20 || x0 > plotW + 20) continue;
    const cx = (x0 + x1) / 2;
    const col = c.bull ? "#10f5a0" : "#ff3b5c";
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1, sx * 0.06);
    ctx.beginPath(); ctx.moveTo(cx, Y(c.high)); ctx.lineTo(cx, Y(c.low)); ctx.stroke();
    const yt = Y(Math.max(c.open, c.close)), yb = Y(Math.min(c.open, c.close));
    const bh = Math.max(2, yb - yt);
    if (c.bull) { ctx.fillStyle = "#10f5a0"; ctx.fillRect(x0, yt, x1 - x0, bh); }
    else { ctx.fillStyle = "#1a0a0e"; ctx.fillRect(x0, yt, x1 - x0, bh); ctx.strokeStyle = "#ff3b5c"; ctx.lineWidth = 1.5; ctx.strokeRect(x0 + 0.75, yt + 0.75, x1 - x0 - 1.5, bh - 1.5); }
    if (c.rail) {
      const ry = Y(c.high);
      ctx.save();
      ctx.shadowColor = "#10f5a0"; ctx.shadowBlur = 12;
      ctx.strokeStyle = "#b8ffe3"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x0 - sx * 0.08, ry); ctx.lineTo(x1 + sx * 0.08, ry); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "#10f5a0";
      ctx.font = "bold " + (mobile ? 8 : 9) + "px Menlo, Consolas, monospace";
      ctx.fillText("RAIL", x0, ry - 6);
      ctx.font = (mobile ? 9 : 11) + "px Menlo, Consolas, monospace";
    }
  }

  // finish line
  const fx = X(t.endX);
  if (fx < plotW + 10 && fx > -10) {
    ctx.strokeStyle = "#ffb347"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(fx, topPad); ctx.lineTo(fx, h - botPad); ctx.stroke();
    ctx.fillStyle = "#ffb347";
    ctx.fillText("CLOSE", fx - 38, topPad + 12);
  }

  // rings
  for (const r of t.rings) {
    const rx = X(r.x);
    if (rx < -20 || rx > plotW + 20) continue;
    const got = !!s.collected[r.id];
    const ry = Y(r.y);
    const rr = Math.max(6, 0.5 * sx * 0.9);
    ctx.save();
    ctx.globalAlpha = got ? 0.18 : 1;
    ctx.strokeStyle = "#ffb347"; ctx.lineWidth = 2.5;
    ctx.shadowColor = "#ffb347"; ctx.shadowBlur = got ? 0 : 10;
    ctx.beginPath(); ctx.ellipse(rx, ry, rr, rr * 1.05, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffb347";
    ctx.font = "bold " + Math.round(rr * 0.9) + "px Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText("L", rx, ry + rr * 0.32);
    ctx.textAlign = "left";
    ctx.restore();
  }

  // hint line
  if (state.hint && state.hintHolds) {
    ctx.strokeStyle = "rgba(255,179,71,0.55)";
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    state.hintHolds.forEach((p, i) => { const px = X(p.x), py = Y(p.y) - 6; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // particles
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(X(p.x) - 2, Y(p.y) - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
  for (const p of state.pops) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = "#ffb347";
    ctx.font = "bold 13px Menlo, Consolas, monospace";
    ctx.fillText(p.text, X(p.x) - 14, Y(p.y));
  }
  ctx.globalAlpha = 1;

  drawSled(X(s.x), Y(s.y), sx, s);
  ctx.restore(); // clip
  ctx.restore(); // shake

  // HUD overlay
  ctx.fillStyle = "rgba(9,13,16,0.72)";
  ctx.fillRect(0, 0, plotW, topPad - 6);
  ctx.font = "bold " + (mobile ? 11 : 13) + "px Menlo, Consolas, monospace";
  ctx.fillStyle = "#ffb347";
  ctx.fillText("$LLAMA", 8, topPad - 13);
  const price = s.y;
  const open0 = t.candles[0].open;
  const chg = price - open0;
  ctx.fillStyle = chg >= 0 ? "#10f5a0" : "#ff3b5c";
  ctx.fillText(price.toFixed(2) + " " + (chg >= 0 ? "\u25b2" : "\u25bc") + Math.abs(chg).toFixed(2), mobile ? 62 : 78, topPad - 13);
  ctx.fillStyle = "#d6e2dc";
  const sc = scoreRun(t, { finished: s.finished, x: s.x, rawScore: s.score });
  const hud = (mobile ? "" : "PTS ") + sc.score + "  x" + s.mult;
  ctx.fillText(hud, plotW - ctx.measureText(hud).width - 8, topPad - 13);

  if (state.phase === "ready") {
    ctx.fillStyle = "rgba(9,13,16,0.55)";
    const bw = Math.min(plotW - 20, 360), bh = 64;
    const bx = (plotW - bw) / 2, by = h * 0.16;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = "#ffb347"; ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    ctx.fillStyle = "#10f5a0";
    ctx.textAlign = "center";
    ctx.font = "bold " + (mobile ? 13 : 16) + "px Menlo, Consolas, monospace";
    ctx.fillText("TAP / SPACE TO RIDE", plotW / 2, by + 27);
    ctx.fillStyle = "#ffb347";
    ctx.font = (mobile ? 9 : 11) + "px Menlo, Consolas, monospace";
    ctx.fillText("HOLD TO BOOST · " + DISCLAIMER.toUpperCase(), plotW / 2, by + 47);
    ctx.textAlign = "left";
  }
  if (state.flash > 0) {
    ctx.fillStyle = "rgba(16,245,160," + (state.flash * 0.25) + ")";
    ctx.fillRect(0, 0, w, h);
    state.flash *= 0.92;
    if (state.flash < 0.02) state.flash = 0;
  }
  drawLadder();
}

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}

function drawSled(px, py, sx, s) {
  const u = Math.max(22, sx * 1.35); // sled length in px
  ctx.save();
  ctx.translate(px, py);
  const tilt = s.grounded ? 0 : Math.max(-0.5, Math.min(0.5, -s.vy * 0.035));
  ctx.rotate(tilt);
  // trail
  if (s.rail) {
    ctx.strokeStyle = "rgba(16,245,160,0.8)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-u * 1.6, 0); ctx.lineTo(-u * 0.5, 0); ctx.stroke();
  }
  // runner
  ctx.strokeStyle = s.rail ? "#b8ffe3" : "#ffb347";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-u * 0.62, -1);
  ctx.lineTo(u * 0.42, -1);
  ctx.quadraticCurveTo(u * 0.66, -2, u * 0.6, -u * 0.2);
  ctx.stroke();
  // deck
  ctx.fillStyle = "#1b2429";
  ctx.strokeStyle = "#ffb347";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-u * 0.5, -u * 0.2);
  ctx.lineTo(u * 0.42, -u * 0.2);
  ctx.lineTo(u * 0.34, -u * 0.36);
  ctx.lineTo(-u * 0.44, -u * 0.36);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  // llama rider: blocky pixel llama
  const b = u * 0.16;
  ctx.fillStyle = "#f1e6cf";
  ctx.fillRect(-b * 1.6, -u * 0.36 - b * 1.5, b * 3.0, b * 1.5); // body
  ctx.fillRect(b * 0.8, -u * 0.36 - b * 3.3, b * 0.9, b * 2.0); // neck
  ctx.fillRect(b * 0.7, -u * 0.36 - b * 4.0, b * 1.7, b * 0.9); // head
  ctx.fillRect(b * 0.8, -u * 0.36 - b * 4.6, b * 0.4, b * 0.7); // ear
  ctx.fillRect(b * 1.7, -u * 0.36 - b * 4.6, b * 0.4, b * 0.7);
  ctx.fillStyle = "#090d10";
  ctx.fillRect(b * 1.9, -u * 0.36 - b * 3.8, b * 0.3, b * 0.3); // eye
  ctx.fillStyle = "#f1e6cf";
  ctx.fillRect(-b * 1.3, -u * 0.36 - b * 0.1, b * 0.5, b * 0.1);
  // boost flame
  if (state.held && state.phase === "running") {
    ctx.fillStyle = "#ffb347";
    ctx.beginPath();
    ctx.moveTo(-u * 0.52, -u * 0.3);
    ctx.lineTo(-u * (0.9 + Math.random() * 0.3), -u * 0.26);
    ctx.lineTo(-u * 0.52, -u * 0.2);
    ctx.fill();
  }
  ctx.restore();
}

function drawLadder() {
  if (ladder.offsetParent === null) return;
  const t = state.track, s = state.run;
  const w = ladder.clientWidth || 240, h = 120;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (ladder.width !== Math.round(w * dpr)) { ladder.width = Math.round(w * dpr); ladder.height = Math.round(h * dpr); }
  lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  lctx.fillStyle = "#070a0c"; lctx.fillRect(0, 0, w, h);
  const vis = t.candles.filter((c) => c.x1 > s.x - 6 && c.x0 < s.x + 14);
  const cw = w / Math.max(1, vis.length);
  vis.forEach((c, i) => {
    const Y = (p) => 8 + (t.priceMax - p) / (t.priceMax - t.priceMin) * (h - 16);
    lctx.strokeStyle = c.bull ? "#10f5a0" : "#ff3b5c";
    const cx = i * cw + cw / 2;
    lctx.beginPath(); lctx.moveTo(cx, Y(c.high)); lctx.lineTo(cx, Y(c.low)); lctx.stroke();
    lctx.fillStyle = c.bull ? "#10f5a0" : "#3a0f18";
    lctx.fillRect(i * cw + 1, Y(Math.max(c.open, c.close)), Math.max(1, cw - 2), Math.max(1, Y(Math.min(c.open, c.close)) - Y(Math.max(c.open, c.close))));
  });
  const Y = (p) => 8 + (t.priceMax - p) / (t.priceMax - t.priceMin) * (h - 16);
  lctx.strokeStyle = "#ffb347";
  lctx.setLineDash([3, 3]);
  lctx.beginPath(); lctx.moveTo(0, Y(s.y)); lctx.lineTo(w, Y(s.y)); lctx.stroke();
  lctx.setLineDash([]);
}

// ---------------- UI ----------------
function setBanner(html, bad = false) {
  const b = $("banner");
  if (!html) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = html;
  b.classList.toggle("bad", bad);
}

function renderPanels() {
  const t = state.track;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("session-list").hidden = state.mode !== "campaign";
  $("left-label").textContent = state.mode === "campaign" ? "SESSIONS" : state.mode === "daily" ? "DAILY" : "ENDLESS";
  if (state.mode === "campaign") {
    const unlocked = local.unlocked || 1;
    $("session-list").innerHTML = CAMPAIGN.map((c) => {
      const st = local.stars["campaign:" + c.id] || 0;
      const locked = c.id > unlocked;
      return "<li><button type=\"button\" data-id=\"" + c.id + "\" class=\"" + (c.id === state.trackId ? "current " : "") + (locked ? "locked" : "") + "\">" + String(c.id).padStart(2, "0") + " " + c.name + "<span class=\"stars\">" + "\u2605".repeat(st) + "\u2606".repeat(3 - st) + "</span></button></li>";
    }).join("");
    $("track-kicker").textContent = "SESSION " + String(state.trackId).padStart(2, "0") + " · MARKET CAMPAIGN";
  } else if (state.mode === "daily") {
    $("daily-date").textContent = state.date + " UTC";
    $("track-kicker").textContent = "DAILY CHART · " + state.date;
    if (state.shareCard) $("share-card").textContent = state.shareCard;
  } else {
    $("endless-round").textContent = "WAVE " + (t.round || state.round);
    $("endless-best").textContent = "BEST " + (local.best.endless || 0);
    $("track-kicker").textContent = "ENDLESS VOLATILITY · WAVE " + (t.round || state.round);
  }
  $("track-name").textContent = t.name;
  $("track-brief").textContent = t.brief || (state.mode === "daily" ? "Same UTC-seeded chart for every rider today. Print your ticker scorecard." : "Survive the wave. Volatility climbs as you go.");
  $("revision-pill").textContent = "REV " + state.revision;
  $("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(audio.isMuted()));
}

function updateStats() {
  const t = state.track, s = state.run;
  if (!t || !s) return;
  const sc = scoreRun(t, { finished: s.finished, x: s.x, rawScore: s.score });
  $("stat-score").textContent = String(sc.score);
  $("stat-par").textContent = String(t.parScore);
  $("stat-dist").textContent = sc.progress + "%";
  $("stat-rings").textContent = s.rings + "/" + t.rings.length;
  $("stat-chain").textContent = "x" + s.mult;
  $("stat-grind").textContent = s.grind.toFixed(1) + "s";
  $("stat-jumps").textContent = String(s.jumps);
  $("stat-stars").textContent = "\u2605".repeat(sc.stars) + "\u2606".repeat(3 - sc.stars);
  const best = local.best[trackKey()];
  $("stat-best").textContent = best ? String(best) : "—";
  $("mult-readout").textContent = "MULT x" + s.mult + (s.rail ? " · GRIND" : "");
  $("btn-jump").classList.toggle("held", state.held);
}

function frame(ts) {
  if (!state.lastTs) state.lastTs = ts;
  let dt = Math.min(0.1, (ts - state.lastTs) / 1000);
  state.lastTs = ts;
  if (state.phase === "running") {
    state.acc += dt;
    let guard = 0;
    while (state.acc >= DT && guard++ < 30) { tick(); state.acc -= DT; }
  }
  for (const p of state.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 4 * dt; p.life -= dt * 1.4; }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const p of state.pops) { p.y += dt * 1.2; p.life -= dt * 1.1; }
  state.pops = state.pops.filter((p) => p.life > 0);
  draw();
  updateStats();
  requestAnimationFrame(frame);
}

// ---------------- input ----------------
function press() {
  audio.unlock();
  if (state.phase === "crashed" || state.phase === "finished") {
    const nextEndless = state.phase === "finished" && state.mode === "endless";
    if (nextEndless) { loadTrack(); }
    else resetRun();
    state.phase = "running";
    state.held = true;
    startBass();
    return;
  }
  if (state.phase === "ready") startRun();
  state.held = true;
}
function release() { state.held = false; }

window.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
    e.preventDefault();
    if (!e.repeat) press();
  } else if (e.code === "KeyR") { resetRun(); }
  else if (e.code === "KeyM") { audio.toggleMute(); if (audio.isMuted()) stopBass(); renderPanels(); }
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") { e.preventDefault(); release(); }
});
canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); press(); });
window.addEventListener("pointerup", release);
window.addEventListener("pointercancel", release);
$("btn-jump").addEventListener("pointerdown", (e) => { e.preventDefault(); press(); });
$("btn-restart").addEventListener("click", () => { resetRun(); });
$("btn-mute").addEventListener("click", () => { audio.toggleMute(); if (audio.isMuted()) stopBass(); renderPanels(); });
$("btn-hint").addEventListener("click", async () => {
  state.hint = !state.hint;
  if (state.hint && !state.hintHolds) {
    const q = new URLSearchParams({ mode: state.mode, id: state.trackId, date: state.date, round: state.round, seed: state.seed, hint: "1" });
    let sol = null;
    const { data } = await api("/api/track?" + q.toString());
    if (data && data.track && data.track.solution) sol = data.track.solution;
    if (!sol) sol = state.track.solution || [];
    // replay solution to trace the line
    const set = new Set(sol);
    const r = createRun(state.track); r.events = null;
    const pts = [];
    while (r.alive && !r.finished && r.tick < 120 * 150) { stepRun(state.track, r, set.has(r.tick)); if (r.tick % 4 === 0) pts.push({ x: r.x, y: r.y }); }
    state.hintHolds = pts;
  }
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("status-line").textContent = "TICKER CARD COPIED"; } catch { $("status-line").textContent = "COPY UNAVAILABLE · SELECT THE CARD"; }
});
document.querySelector(".modes").addEventListener("click", (e) => {
  const b = e.target.closest(".mode");
  if (!b) return;
  state.mode = b.dataset.mode;
  stopBass();
  loadTrack();
});
$("session-list").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-id]");
  if (!b) return;
  const id = Number(b.dataset.id);
  if (id > (local.unlocked || 1)) { $("status-line").textContent = "SESSION LOCKED · CLOSE THE PREVIOUS SESSION"; return; }
  state.trackId = id;
  loadTrack();
});

// ticker tape
(function tape() {
  const items = ["$LLAMA 42.07 \u25b2", "ARCADE PTS \u25b2", "WICK RAIL \u25b2", "LIQ GAP \u25bc", "SESSION OPEN", "NOT REAL CRYPTO", "FICTIONAL ARCADE POINTS", "VOL INDEX 18.4 \u25bc", "RINGS x4 \u25b2"];
  const line = items.join("   ·   ");
  $("tape").textContent = line + "   ·   " + line + "   ·   " + line;
})();

async function boot() {
  const { data } = await api("/api/state?date=" + state.date);
  if (data && Number.isInteger(data.revision)) state.revision = data.revision;
  if (data && Array.isArray(data.levels)) {
    for (const l of data.levels) if (l.levelId) local.stars[l.levelId] = Math.max(local.stars[l.levelId] || 0, l.stars || 0);
  }
  loadTrack();
  requestAnimationFrame(frame);
}
boot();

// Debug / capture hooks
window.__CANDLESURFER__ = {
  state,
  loadTrack,
  startRun,
  resetRun,
  setHeld(v) { state.held = !!v; },
  autopilotTo(frac = 0.5) {
    const t = state.track;
    const sol = new Set(t.solution || []);
    state.phase = "running";
    state.run = createRun(t);
    state.run.events = [];
    state.holds = [];
    const target = t.endX * frac;
    let guard = 0;
    while (state.run.alive && !state.run.finished && state.run.x < target && guard++ < 30000) {
      const h = sol.has(state.run.tick);
      if (h) state.holds.push(state.run.tick);
      stepRun(t, state.run, h);
    }
    state.run.events = [];
    state.camX = Math.max(0, state.run.x - 5);
    draw();
    updateStats();
    return { x: state.run.x, y: state.run.y, alive: state.run.alive, rings: state.run.rings, phase: state.phase };
  }
};
window.__FORGE_SMOKE__ = () => {
  const t = state.track;
  const ok = !!t && Array.isArray(t.candles) && t.candles.length > 5 && !!canvas.getContext("2d");
  return { ok, candles: t ? t.candles.length : 0, mode: state.mode, disclaimer: DISCLAIMER };
};

import { createAudioEngine } from "./vendor/audio.mjs";
import {
  CAMPAIGN,
  MATERIALS,
  TRUCK_WHEELBASE,
  analyze,
  bridgeCost,
  buildShareCard,
  deckConnected,
  getCampaignLevel,
  getDailyLevel,
  getEndlessLevel,
  memberCost,
  nodeMap,
  referenceMembers,
  reinforcedMembers,
  scoreCrossing,
  simulateCrossing,
  utcDateKey,
  validateMember
} from "./shared/bridge.mjs";

const canvas = document.getElementById("sheet");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "bridgespan_muted", masterGain: 0.55 });
audio.attachAutoUnlock();
const $ = (id) => document.getElementById(id);

const COL = {
  bp: "#0c1a2a", ink: "#eef5fc", safe: "#22e58a", hot: "#ff3b4e", deck: "#f5b841",
  steel: "#9fd0ff", timber: "#d39a62", rock: "#13283d", water: "#0a2233"
};

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "load",
  date: utcDateKey(),
  level: null,
  members: [],
  history: [],
  material: "deck",
  revision: 0,
  stars: {},
  drag: null,
  hover: null,
  selected: null,
  sim: null,
  hint: null,
  message: "",
  startedAt: performance.now(),
  view: null,
  unlocked: 1
};
try { state.stars = JSON.parse(localStorage.getItem("bridgespan_stars") || "{}"); } catch { state.stars = {}; }
try { state.unlocked = Math.max(1, Number(localStorage.getItem("bridgespan_unlocked") || 1)); } catch { state.unlocked = 1; }

// ---------- audio ----------
let actx = null;
function ac() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function tone(freq, dur, type = "square", gain = 0.08, slide = 0) {
  const c = ac(); if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, gain = 0.12, freq = 800) {
  const c = ac(); if (!c) return;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq;
  const g = c.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination); src.start();
}
const sfx = {
  place: (mat) => { tone(mat === "deck" ? 520 : mat === "steel" ? 880 : 360, 0.07, "square", 0.05); noise(0.04, 0.05, 2400); },
  erase: () => tone(300, 0.08, "sawtooth", 0.04, -160),
  reject: () => tone(140, 0.12, "square", 0.05),
  snap: () => { noise(0.25, 0.25, 1200); tone(90, 0.3, "sawtooth", 0.1, -50); },
  pass: () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.18, "triangle", 0.08), i * 110)); },
  fail: () => { tone(220, 0.5, "sawtooth", 0.08, -140); },
  engine: () => noise(0.08, 0.03, 180)
};

// ---------- level loading ----------
function currentLevel() {
  if (state.mode === "daily") return getDailyLevel(state.date);
  if (state.mode === "endless") return getEndlessLevel(state.round, state.seed);
  return getCampaignLevel(state.levelId);
}

function levelKey() {
  if (state.mode === "daily") return "daily-" + state.date;
  if (state.mode === "endless") return "endless-" + state.round;
  return "campaign-" + state.levelId;
}

function loadLevel() {
  state.level = currentLevel();
  state.members = [];
  state.history = [];
  state.sim = null;
  state.hint = null;
  state.selected = null;
  state.startedAt = performance.now();
  $("banner").hidden = true;
  $("btn-next-round").hidden = true;
  updateHud();
  renderLevelList();
  resize();
}

function spent() { return bridgeCost(state.level, state.members); }

function setStatus(msg) { state.message = msg; $("status-line").textContent = msg; }

// ---------- building ----------
function pushHistory() { state.history.push(state.members.map((m) => ({ ...m }))); if (state.history.length > 60) state.history.shift(); }

function tryPlace(a, b) {
  if (state.sim && state.sim.running) return;
  if (state.sim) resetSim();
  const m = { a, b, mat: state.material };
  const v = validateMember(state.level, m, state.members);
  if (!v.ok) { setStatus(v.reason.toUpperCase()); sfx.reject(); return; }
  const cost = memberCost(state.level, m);
  if (spent() + cost > state.level.budget) { setStatus("OVER BUDGET — " + MATERIALS[m.mat].short + " NEEDS " + cost + ", ONLY " + (state.level.budget - spent()) + " LEFT"); sfx.reject(); return; }
  pushHistory();
  state.members.push(m);
  sfx.place(m.mat);
  setStatus(MATERIALS[m.mat].label + " PLACED · " + cost + " CREDITS");
  updateHud();
}

function eraseAt(id) {
  const idx = state.members.findIndex((m) => key(m.a, m.b) === id);
  if (idx < 0) return;
  pushHistory();
  state.members.splice(idx, 1);
  sfx.erase();
  updateHud();
}

function key(a, b) { return a < b ? a + "|" + b : b + "|" + a; }

function undo() {
  if (state.sim) resetSim();
  const prev = state.history.pop();
  if (!prev) return;
  state.members = prev;
  updateHud();
}

function clearAll() {
  if (state.sim) resetSim();
  if (!state.members.length) return;
  pushHistory();
  state.members = [];
  updateHud();
}

function showHint() {
  if (state.sim) resetSim();
  const l = state.level;
  let ref = referenceMembers(l, { material: l.material || "steel" });
  if (bridgeCost(l, ref) > l.budget) ref = referenceMembers(l, { material: "timber" });
  const have = new Set(state.members.map((m) => key(m.a, m.b)));
  const missing = ref.filter((m) => !have.has(key(m.a, m.b)));
  if (!missing.length && l.upperIds.length) {
    const rein = reinforcedMembers(l).filter((m) => !have.has(key(m.a, m.b)));
    state.hint = rein.slice(0, 2);
  } else state.hint = missing.slice(0, 2);
  setStatus(state.hint.length ? "BLUEPRINT HINT · DASHED MEMBERS SUGGEST THE NEXT STRUTS" : "BLUEPRINT COMPLETE");
}

// ---------- simulation ----------
function startTest() {
  if (state.sim && state.sim.running) return;
  const l = state.level;
  if (!state.members.length) { setStatus("BUILD SOMETHING FIRST — DRAG BETWEEN JOINTS"); sfx.reject(); return; }
  const result = simulateCrossing(l, state.members, { steps: 72 });
  state.hint = null;
  state.sim = { result, frame: 0, running: true, t0: performance.now(), lastBreak: 0, submitted: false };
  $("banner").hidden = true;
  $("btn-test").disabled = true;
  setStatus(result.invalid || result.overBudget ? result.reason.toUpperCase() : "FREIGHT TRUCK ROLLING · WATCH THE STRESS SHADING");
  if (!result.frames.length) finishSim();
}

function resetSim() {
  state.sim = null;
  $("btn-test").disabled = false;
  $("banner").hidden = true;
  updateHud();
}

async function submitResult() {
  const sim = state.sim;
  if (!sim || sim.submitted) return;
  sim.submitted = true;
  const result = sim.result;
  const scoring = scoreCrossing(state.level, result);
  if (result.success) {
    const k = levelKey();
    state.stars[k] = Math.max(state.stars[k] || 0, scoring.stars);
    try { localStorage.setItem("bridgespan_stars", JSON.stringify(state.stars)); } catch {}
    if (state.mode === "campaign" && state.levelId >= state.unlocked && state.levelId < CAMPAIGN.length) {
      state.unlocked = state.levelId + 1;
      try { localStorage.setItem("bridgespan_unlocked", String(state.unlocked)); } catch {}
    }
    if (state.mode === "endless") $("btn-next-round").hidden = false;
  }
  try {
    const res = await fetch("/api/test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedRevision: state.revision, mode: state.mode, id: state.levelId, date: state.date,
        round: state.round, seed: state.seed, members: state.members, timeMs: Math.round(performance.now() - state.startedAt)
      })
    });
    if (res.status === 409) {
      const boot = await (await fetch("/api/state")).json();
      state.revision = boot.revision;
    } else if (res.ok) {
      const data = await res.json();
      if (Number.isInteger(data.revision)) state.revision = data.revision;
      if (data.shareCard) $("share-card").textContent = data.shareCard;
      if (data.state && data.state.streak) $("daily-streak").textContent = "STREAK " + (data.state.streak.currentStreak ?? data.state.streak ?? 0);
    }
  } catch {}
  if (state.mode === "daily" && !$("share-card").textContent.includes("BRIDGESPAN")) {
    $("share-card").textContent = buildShareCard(state.date, state.level, result);
  }
  $("revision-pill").textContent = "REV " + state.revision;
  renderLevelList();
}

function finishSim() {
  const sim = state.sim;
  if (!sim) return;
  sim.running = false;
  const r = sim.result;
  const banner = $("banner");
  banner.hidden = false;
  if (r.success) {
    const s = scoreCrossing(state.level, r);
    banner.className = "banner pass";
    banner.innerHTML = "FREIGHT DELIVERED<br><small>" + "★".repeat(s.stars) + "☆".repeat(3 - s.stars) + " · " + s.score + " PTS · " + s.leftover + " CREDITS UNDER BUDGET</small>";
    sfx.pass();
    setStatus("SPAN HELD · PEAK STRESS " + Math.round(r.peakRatio * 100) + "% · EDIT OR REBUILD");
  } else {
    banner.className = "banner fail";
    banner.innerHTML = "BRIDGE FAILED<br><small>" + r.reason.toUpperCase() + "</small>";
    sfx.fail();
    setStatus("FAILED · " + r.reason.toUpperCase() + " · ADJUST STRUTS AND RETEST");
  }
  $("btn-test").disabled = false;
  $("btn-test").textContent = "RETEST ▶";
  submitResult();
  updateHud();
}

// ---------- geometry / view ----------
function resize() {
  const wrap = canvas.parentElement;
  const cssW = Math.max(280, wrap.clientWidth - 2);
  const mobile = window.innerWidth <= 900;
  const cssH = mobile ? Math.round(Math.min(cssW * 0.98, 372)) : Math.round(Math.min(cssW * 0.6, Math.max(380, window.innerHeight - 250)));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.height = cssH + "px";
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  computeView(cssW, cssH);
}

function computeView(w, h) {
  const l = state.level;
  const xs = l.nodes.map((n) => n.x), ys = l.nodes.map((n) => n.y);
  const minX = Math.min(...xs) - 5.2, maxX = Math.max(...xs) + 5.2;
  const maxY = 3.4, minY = Math.min(...ys) - 4.2;
  const scale = Math.min(w / (maxX - minX), h / (maxY - minY));
  const ox = (w - (maxX - minX) * scale) / 2 - minX * scale;
  const oy = (h - (maxY - minY) * scale) / 2 + maxY * scale;
  state.view = { w, h, scale, ox, oy, minX, maxX, minY, maxY };
}
const sx = (x) => state.view.ox + x * state.view.scale;
const sy = (y) => state.view.oy - y * state.view.scale;

function pointerWorld(ev) {
  const rect = canvas.getBoundingClientRect();
  const px = (ev.clientX - rect.left) * (state.view.w / rect.width);
  const py = (ev.clientY - rect.top) * (state.view.h / rect.height);
  return { px, py, x: (px - state.view.ox) / state.view.scale, y: (state.view.oy - py) / state.view.scale };
}

function nearestNode(p, radiusPx = 26) {
  let best = null, bd = radiusPx;
  for (const n of state.level.nodes) {
    const d = Math.hypot(sx(n.x) - p.px, sy(n.y) - p.py);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

function memberAt(p, tol = 9) {
  const nm = nodeMap(state.level);
  let best = null, bd = tol;
  for (const m of state.members) {
    const a = nm.get(m.a), b = nm.get(m.b);
    const ax = sx(a.x), ay = sy(a.y), bx = sx(b.x), by = sy(b.y);
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((p.px - ax) * dx + (p.py - ay) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(p.px - (ax + t * dx), p.py - (ay + t * dy));
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}

canvas.addEventListener("pointerdown", (ev) => {
  if (!state.level) return;
  canvas.setPointerCapture(ev.pointerId);
  const p = pointerWorld(ev);
  if (state.sim && !state.sim.running) resetSim();
  if (state.material === "erase") {
    const m = memberAt(p, 12);
    if (m) eraseAt(key(m.a, m.b));
    return;
  }
  const n = nearestNode(p);
  if (n) {
    if (state.selected && state.selected !== n.id) {
      tryPlace(state.selected, n.id);
      state.selected = null;
      state.drag = null;
      return;
    }
    state.drag = { from: n.id, px: p.px, py: p.py, moved: false };
  } else {
    state.selected = null;
  }
});
canvas.addEventListener("pointermove", (ev) => {
  if (!state.level) return;
  const p = pointerWorld(ev);
  state.hover = p;
  if (state.drag) {
    if (Math.hypot(p.px - state.drag.px, p.py - state.drag.py) > 6) state.drag.moved = true;
    state.drag.cur = p;
    state.drag.target = nearestNode(p, 30);
  }
});
function endDrag(ev) {
  if (!state.drag) return;
  const p = pointerWorld(ev);
  const target = nearestNode(p, 30);
  const from = state.drag.from;
  if (target && target.id !== from) tryPlace(from, target.id);
  else if (!state.drag.moved) state.selected = state.selected === from ? null : from;
  state.drag = null;
}
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", () => { state.drag = null; });
canvas.addEventListener("pointerleave", () => { state.hover = null; });

window.addEventListener("keydown", (ev) => {
  if (ev.key === "z" && (ev.ctrlKey || ev.metaKey)) { undo(); ev.preventDefault(); }
  if (ev.key === " ") { startTest(); ev.preventDefault(); }
  if (ev.key === "1") setMaterial("deck");
  if (ev.key === "2") setMaterial("steel");
  if (ev.key === "3") setMaterial("timber");
  if (ev.key === "4") setMaterial("erase");
});

// ---------- drawing ----------
function stressColor(ratio) {
  const r = Math.max(0, Math.min(1.15, ratio || 0));
  const lerp = (a, b, t) => Math.round(a + (b - a) * t);
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  let c1, c2, t;
  if (r < 0.6) { c1 = hex(COL.safe); c2 = hex(COL.deck); t = r / 0.6; }
  else { c1 = hex(COL.deck); c2 = hex(COL.hot); t = Math.min(1, (r - 0.6) / 0.4); }
  return "rgb(" + lerp(c1[0], c2[0], t) + "," + lerp(c1[1], c2[1], t) + "," + lerp(c1[2], c2[2], t) + ")";
}

function drawBackground(v) {
  ctx.fillStyle = COL.bp;
  ctx.fillRect(0, 0, v.w, v.h);
  ctx.lineWidth = 1;
  for (let x = 0; x < v.w; x += 16) { ctx.strokeStyle = x % 80 === 0 ? "rgba(238,245,252,.09)" : "rgba(238,245,252,.035)"; ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, v.h); ctx.stroke(); }
  for (let y = 0; y < v.h; y += 16) { ctx.strokeStyle = y % 80 === 0 ? "rgba(238,245,252,.09)" : "rgba(238,245,252,.035)"; ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(v.w, y + .5); ctx.stroke(); }
  // sheet border with zone ticks
  ctx.strokeStyle = "rgba(238,245,252,.55)";
  ctx.strokeRect(6.5, 6.5, v.w - 13, v.h - 13);
  ctx.strokeStyle = "rgba(238,245,252,.25)";
  ctx.strokeRect(11.5, 11.5, v.w - 23, v.h - 23);
}

function drawTerrain(v, l) {
  const left = sx(0), right = sx(l.span);
  const roadY = sy(0);
  const floorY = Math.min(v.h - 14, sy(Math.min(...l.nodes.map((n) => n.y)) - 3.2));
  const waterY = floorY - 14;
  // water
  ctx.fillStyle = "rgba(60,140,190,.10)";
  ctx.fillRect(left, waterY, right - left, floorY - waterY);
  ctx.strokeStyle = "rgba(159,208,255,.35)";
  ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.moveTo(left, waterY); ctx.lineTo(right, waterY); ctx.stroke();
  ctx.setLineDash([]);
  // canyon floor
  ctx.strokeStyle = "rgba(238,245,252,.35)";
  ctx.beginPath(); ctx.moveTo(left, floorY); ctx.lineTo(right, floorY); ctx.stroke();

  const cliff = (x0, x1, face) => {
    ctx.beginPath();
    ctx.moveTo(x0, roadY);
    ctx.lineTo(face, roadY);
    ctx.lineTo(face, roadY + 10);
    ctx.lineTo(face + (x0 < face ? -6 : 6), roadY + 34);
    ctx.lineTo(face + (x0 < face ? 4 : -4), roadY + 70);
    ctx.lineTo(face, floorY);
    ctx.lineTo(x1, floorY);
    ctx.lineTo(x1, v.h - 12);
    ctx.lineTo(x0, v.h - 12);
    ctx.closePath();
    ctx.fillStyle = COL.rock;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = "rgba(238,245,252,.16)";
    ctx.lineWidth = 1;
    for (let d = -v.h; d < v.w + v.h; d += 9) { ctx.beginPath(); ctx.moveTo(d, 0); ctx.lineTo(d + v.h, v.h); ctx.stroke(); }
    ctx.restore();
    ctx.strokeStyle = "rgba(238,245,252,.75)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x0, roadY); ctx.lineTo(face, roadY); ctx.lineTo(face, roadY + 10);
    ctx.lineTo(face + (x0 < face ? -6 : 6), roadY + 34);
    ctx.lineTo(face + (x0 < face ? 4 : -4), roadY + 70);
    ctx.lineTo(face, floorY);
    ctx.stroke();
    // road surface on bank
    ctx.strokeStyle = COL.deck;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x0, roadY - 2); ctx.lineTo(face, roadY - 2); ctx.stroke();
    ctx.lineWidth = 1;
  };
  cliff(12, 12, left);
  cliff(v.w - 12, v.w - 12, right);

  // pier
  for (const n of l.nodes) if (n.kind === "pier") {
    const px = sx(n.x), py = sy(n.y);
    ctx.fillStyle = "#1a3148";
    ctx.fillRect(px - 9, py, 18, floorY - py);
    ctx.strokeStyle = "rgba(238,245,252,.7)";
    ctx.strokeRect(px - 9, py, 18, floorY - py);
    ctx.beginPath();
    for (let y = py + 8; y < floorY; y += 12) { ctx.moveTo(px - 9, y); ctx.lineTo(px + 9, y); }
    ctx.strokeStyle = "rgba(238,245,252,.25)";
    ctx.stroke();
  }

  // dimension line for span
  const topJointY = Math.max(...l.nodes.map((n) => n.y));
  const dimY = Math.min(sy(topJointY) - 26, roadY - Math.min(70, v.scale * 2.2));
  ctx.strokeStyle = "rgba(238,245,252,.55)";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(left, dimY); ctx.lineTo(right, dimY); ctx.stroke();
  for (const x of [left, right]) { ctx.beginPath(); ctx.moveTo(x, dimY - 6); ctx.lineTo(x, dimY + 6); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, dimY); ctx.lineTo(x, roadY - 8); ctx.setLineDash([2, 4]); ctx.stroke(); ctx.setLineDash([]); }
  ctx.fillStyle = COL.bp;
  const label = "SPAN " + l.span.toFixed(1) + " m";
  ctx.font = "11px " + "Menlo, monospace";
  const tw = ctx.measureText(label).width;
  ctx.fillRect((left + right) / 2 - tw / 2 - 5, dimY - 8, tw + 10, 15);
  ctx.fillStyle = COL.ink;
  ctx.textAlign = "center";
  ctx.fillText(label, (left + right) / 2, dimY + 4);
  ctx.textAlign = "left";
}

function nodePos(n, disp, ex) {
  const d = disp ? disp.get(n.id) : null;
  return { x: sx(n.x + (d ? d.u * ex : 0)), y: sy(n.y + (d ? d.v * ex : 0)) };
}

function drawMember(p, q, m, color, opts = {}) {
  ctx.save();
  ctx.lineCap = "round";
  if (opts.dash) ctx.setLineDash(opts.dash);
  if (m.mat === "deck") {
    ctx.strokeStyle = "rgba(0,0,0,.35)";
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(p.x, p.y + 2); ctx.lineTo(q.x, q.y + 2); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    // deck plate ticks
    ctx.strokeStyle = "rgba(12,26,42,.55)";
    ctx.lineWidth = 1;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const ux = (q.x - p.x) / len, uy = (q.y - p.y) / len;
    for (let d = 8; d < len - 4; d += 10) { const x = p.x + ux * d, y = p.y + uy * d; ctx.beginPath(); ctx.moveTo(x - uy * 3, y + ux * 3); ctx.lineTo(x + uy * 3, y - ux * 3); ctx.stroke(); }
  } else {
    ctx.strokeStyle = "rgba(0,0,0,.3)";
    ctx.lineWidth = m.mat === "steel" ? 6 : 7;
    ctx.beginPath(); ctx.moveTo(p.x + 1, p.y + 2); ctx.lineTo(q.x + 1, q.y + 2); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = m.mat === "steel" ? 3.4 : 5;
    if (m.mat === "timber" && !opts.dash) ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    if (m.mat === "steel") {
      // flange highlight
      ctx.strokeStyle = "rgba(238,245,252,.55)";
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
  }
  ctx.restore();
}

function baseColor(mat) {
  return mat === "deck" ? COL.deck : mat === "steel" ? COL.steel : COL.timber;
}

function drawTruck(x, y, dir, tilt, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  const s = scale;
  // trailer
  ctx.fillStyle = "#dfe9f3";
  ctx.fillRect(-3.9 * s, -1.75 * s, 2.9 * s, 1.35 * s);
  ctx.strokeStyle = "#0c1a2a"; ctx.lineWidth = 1.2;
  ctx.strokeRect(-3.9 * s, -1.75 * s, 2.9 * s, 1.35 * s);
  ctx.strokeStyle = "rgba(12,26,42,.35)";
  for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo((-3.9 + i * 0.58) * s, -1.7 * s); ctx.lineTo((-3.9 + i * 0.58) * s, -0.45 * s); ctx.stroke(); }
  ctx.fillStyle = COL.hot;
  ctx.fillRect(-3.9 * s, -0.62 * s, 2.9 * s, 0.12 * s);
  // cab
  ctx.fillStyle = COL.deck;
  ctx.beginPath();
  ctx.moveTo(-0.9 * s, -0.35 * s); ctx.lineTo(-0.9 * s, -1.55 * s); ctx.lineTo(-0.1 * s, -1.55 * s); ctx.lineTo(0.35 * s, -0.95 * s); ctx.lineTo(0.45 * s, -0.35 * s);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#0c1a2a"; ctx.stroke();
  ctx.fillStyle = "#0c1a2a";
  ctx.fillRect(-0.72 * s, -1.42 * s, 0.55 * s, 0.45 * s);
  // chassis
  ctx.fillStyle = "#6d7f91";
  ctx.fillRect(-3.95 * s, -0.42 * s, 4.45 * s, 0.16 * s);
  // wheels
  for (const wx of [-3.45, -2.9, -0.55, 0.1]) {
    ctx.beginPath(); ctx.arc(wx * s, -0.2 * s, 0.22 * s, 0, Math.PI * 2);
    ctx.fillStyle = "#0a1220"; ctx.fill();
    ctx.strokeStyle = "#c9d6e3"; ctx.lineWidth = 1.2; ctx.stroke();
  }
  ctx.restore();
}

function drawTitleBlock(v, l) {
  const narrow = v.w < 520;
  const w = narrow ? 176 : Math.min(250, v.w * 0.42), h = 54;
  const x = v.w - 12 - w, y = v.h - 12 - h;
  ctx.fillStyle = "rgba(8,19,32,.88)";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "rgba(238,245,252,.6)";
  ctx.strokeRect(x + .5, y + .5, w, h);
  ctx.beginPath(); ctx.moveTo(x, y + 18); ctx.lineTo(x + w, y + 18); ctx.moveTo(x, y + 36); ctx.lineTo(x + w, y + 36); ctx.moveTo(x + w * 0.62, y + 18); ctx.lineTo(x + w * 0.62, y + h); ctx.stroke();
  ctx.fillStyle = COL.ink;
  ctx.font = "bold 11px Menlo, monospace";
  ctx.fillText((narrow ? "" : "BRIDGESPAN · ") + l.name.toUpperCase().slice(0, narrow ? 22 : 24), x + 6, y + 13);
  ctx.font = "9.5px Menlo, monospace";
  ctx.fillStyle = "rgba(238,245,252,.75)";
  ctx.fillText("LOAD " + l.truck + " kN", x + 6, y + 30);
  ctx.fillText("BUDGET " + l.budget, x + w * 0.62 + 6, y + 30);
  ctx.fillText(narrow ? "DIRECT STIFFNESS" : "SOLVER · DIRECT STIFFNESS", x + 6, y + 48);
  ctx.fillText(state.sim ? "LOAD TEST" : "DESIGN", x + w * 0.62 + 6, y + 48);
}

function updatePeakReadout() {
  const sim = state.sim;
  if (!sim || !sim.result.frames.length) return;
  const f = sim.result.frames[Math.min(Math.floor(sim.frame) || 0, sim.result.frames.length - 1)];
  let peak = 0;
  for (const fr of f.forces) peak = Math.max(peak, Number.isFinite(fr.ratio) ? fr.ratio : 1.2);
  $("stat-peak").textContent = Math.round(peak * 100) + "%";
  $("stat-peak").style.color = stressColor(peak);
}

function draw() {
  if (!state.level || !state.view) return;
  const v = state.view, l = state.level;
  const nm = nodeMap(l);
  drawBackground(v);
  drawTerrain(v, l);

  const sim = state.sim;
  let frame = null;
  let frac = 0;
  if (sim && sim.result.frames.length) {
    const f = Math.min(sim.frame, sim.result.frames.length - 1);
    frame = sim.result.frames[Math.floor(f)];
  }
  const disp = frame ? frame.disp : null;
  const ex = 7; // deflection exaggeration for readability
  const forceMap = new Map();
  if (frame) for (const f of frame.forces) forceMap.set(key(f.a, f.b), f);
  const brokenSet = new Set();
  if (sim) {
    const upto = Math.floor(sim.frame);
    for (let i = 0; i <= upto && i < sim.result.frames.length; i++) for (const b of sim.result.frames[i].broken) brokenSet.add(key(b.a, b.b));
  }

  // optional through-truss joints: faint plumb guides down to the deck joint below
  if (l.upperIds.length) {
    ctx.save();
    ctx.setLineDash([2, 5]);
    ctx.strokeStyle = "rgba(238,245,252,.28)";
    for (const id of l.upperIds) {
      const u = nm.get(id);
      ctx.beginPath(); ctx.moveTo(sx(u.x), sy(u.y) + 10); ctx.lineTo(sx(u.x), sy(0) - 8); ctx.stroke();
    }
    ctx.restore();
    ctx.font = "8.5px Menlo, monospace";
    ctx.fillStyle = "rgba(238,245,252,.5)";
    ctx.textAlign = "right";
    const u0 = nm.get(l.upperIds[0]);
    ctx.fillText("OPTIONAL THROUGH-TRUSS JOINTS", v.w - 20, sy(u0.y) - 14);
    ctx.textAlign = "left";
  }

  // hint ghosts
  if (state.hint) {
    for (const m of state.hint) {
      const a = nm.get(m.a), b = nm.get(m.b);
      drawMember({ x: sx(a.x), y: sy(a.y) }, { x: sx(b.x), y: sy(b.y) }, m, "rgba(34,229,138,.75)", { dash: [7, 5] });
    }
  }

  // members
  const labels = [];
  for (const m of state.members) {
    const a = nm.get(m.a), b = nm.get(m.b);
    const k = key(m.a, m.b);
    const p = nodePos(a, disp, ex), q = nodePos(b, disp, ex);
    if (brokenSet.has(k)) {
      // snapped: two stubs falling apart
      const fall = Math.min(40, (sim.frame - 0) * 0.6 + 8);
      ctx.save();
      ctx.globalAlpha = 0.85;
      drawMember(p, { x: p.x + (q.x - p.x) * 0.38, y: p.y + (q.y - p.y) * 0.38 + fall * 0.3 }, m, COL.hot);
      drawMember({ x: p.x + (q.x - p.x) * 0.62, y: p.y + (q.y - p.y) * 0.62 + fall * 0.5 }, q, m, COL.hot);
      ctx.restore();
      continue;
    }
    const f = forceMap.get(k);
    let color = baseColor(m.mat);
    if (frame && f) color = stressColor(f.ratio);
    drawMember(p, q, m, color);
    if (frame && f && v.w > 520 && f.ratio >= 0.35) labels.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, f });
  }
  for (const lb of labels) {
    const txt = (lb.f.force >= 0 ? "T" : "C") + Math.abs(Math.round(lb.f.force));
    ctx.font = "8.5px Menlo, monospace";
    const tw = ctx.measureText(txt).width;
    ctx.fillStyle = "rgba(8,19,32,.8)";
    ctx.fillRect(lb.x - tw / 2 - 2, lb.y - 6, tw + 4, 11);
    ctx.fillStyle = stressColor(lb.f.ratio);
    ctx.textAlign = "center";
    ctx.fillText(txt, lb.x, lb.y + 3);
    ctx.textAlign = "left";
  }

  // drag preview
  if (state.drag && state.drag.cur) {
    const a = nm.get(state.drag.from);
    const t = state.drag.target;
    const q = t ? { x: sx(t.x), y: sy(t.y) } : { x: state.drag.cur.px, y: state.drag.cur.py };
    let ok = true;
    if (t && t.id !== a.id) {
      const m = { a: a.id, b: t.id, mat: state.material };
      ok = validateMember(l, m, state.members).ok && spent() + memberCost(l, m) <= l.budget;
    }
    drawMember({ x: sx(a.x), y: sy(a.y) }, q, { mat: state.material }, ok ? "rgba(238,245,252,.8)" : "rgba(255,59,78,.85)", { dash: [5, 4] });
    if (t && t.id !== a.id) {
      const c = memberCost(l, { a: a.id, b: t.id, mat: state.material });
      ctx.font = "10px Menlo, monospace";
      ctx.fillStyle = ok ? COL.ink : COL.hot;
      ctx.fillText(c + " CR", (sx(a.x) + q.x) / 2 + 6, (sy(a.y) + q.y) / 2 - 8);
    }
  }

  // joints
  for (const n of l.nodes) {
    const p = nodePos(n, disp, ex);
    const active = (state.drag && (state.drag.from === n.id || (state.drag.target && state.drag.target.id === n.id))) || state.selected === n.id;
    ctx.beginPath();
    if (n.fixed) {
      ctx.moveTo(p.x, p.y - 7); ctx.lineTo(p.x + 7, p.y); ctx.lineTo(p.x, p.y + 7); ctx.lineTo(p.x - 7, p.y); ctx.closePath();
    } else ctx.arc(p.x, p.y, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = active ? COL.safe : n.fixed ? COL.ink : COL.bp;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = active ? COL.safe : "rgba(238,245,252,.9)";
    ctx.stroke();
    if (n.kind === "upper") { ctx.strokeStyle = "rgba(238,245,252,.3)"; ctx.beginPath(); ctx.arc(p.x, p.y, 9, 0, Math.PI * 2); ctx.stroke(); }
  }
  // joint tags
  if (v.w > 520) {
    ctx.font = "8px Menlo, monospace";
    ctx.fillStyle = "rgba(238,245,252,.45)";
    for (const n of l.nodes) { const p = nodePos(n, disp, ex); ctx.fillText(n.id, p.x + 8, p.y - 7); }
  }

  // truck
  // Fit the parked rig on the left bank: truck spans ~4.4 local units from its front axle.
  const bankPx = sx(0) - 14;
  const truckScale = Math.max(11, Math.min(30, v.scale * 0.95, bankPx / 4.7));
  const parkX = -0.35;
  let tx = parkX;
  let tilt = 0;
  let falling = 0;
  if (sim && frame) {
    tx = frame.truckX;
    if (!sim.running && !sim.result.success) falling = Math.min(1, (performance.now() - (sim.endAt || performance.now())) / 900);
  }
  const deckYAt = (x) => {
    // interpolate deck deflection
    let best = null;
    for (const id of l.deckIds) {
      const n = nm.get(id);
      if (!best || Math.abs(n.x - x) < Math.abs(best.x - x)) best = n;
    }
    if (!disp || !best) return 0;
    const ids = l.deckIds;
    for (let i = 0; i < ids.length - 1; i++) {
      const a = nm.get(ids[i]), b = nm.get(ids[i + 1]);
      if (x >= a.x - 1e-6 && x <= b.x + 1e-6) {
        const t = (x - a.x) / (b.x - a.x);
        return disp.get(a.id).v * (1 - t) + disp.get(b.id).v * t;
      }
    }
    return 0;
  };
  const onRoad = Math.max(0, Math.min(l.span, tx));
  const dy = deckYAt(onRoad) * ex;
  const dy2 = deckYAt(Math.max(0, Math.min(l.span, tx - TRUCK_WHEELBASE))) * ex;
  tilt = Math.atan2(-(dy - dy2), TRUCK_WHEELBASE * v.scale) * 0.0 + (dy - dy2) / (TRUCK_WHEELBASE * v.scale);
  const px = sx(Math.min(tx, l.span + 4.6));
  const py = sy(0) + dy + falling * 160;
  if (!sim || tx > -4.8) drawTruck(px, py, 1, tilt, truckScale);
  if (!sim) {
    // parked truck label
    ctx.font = "9px Menlo, monospace";
    ctx.fillStyle = "rgba(238,245,252,.6)";
    ctx.textAlign = "center";
    ctx.fillText(l.truck + " kN", sx(parkX) - truckScale * 1.7, sy(0) - truckScale * 2.05);
    ctx.textAlign = "left";
  }

  drawTitleBlock(v, l);
  if (sim) updatePeakReadout();
}

// ---------- loop ----------
const SIM_MS = 5200;
function tick(now) {
  const sim = state.sim;
  if (sim && sim.running && sim.result.frames.length) {
    const prog = Math.min(1, (now - sim.t0) / SIM_MS);
    const prevFrame = Math.floor(sim.frame);
    sim.frame = Math.max(0, prog) * (sim.result.frames.length - 1);
    for (let i = prevFrame + 1; i <= Math.floor(sim.frame); i++) {
      if (sim.result.frames[i] && sim.result.frames[i].broken.length) sfx.snap();
    }
    if (Math.floor(now / 140) !== Math.floor((sim.lastEngine || 0) / 140)) { sfx.engine(); sim.lastEngine = now; }
    updatePeakReadout();
    if (prog >= 1) { sim.endAt = now; finishSim(); }
  }
  draw();
  requestAnimationFrame(tick);
}

// ---------- HUD ----------
function setMaterial(mat) {
  state.material = mat;
  document.querySelectorAll(".mat").forEach((b) => b.classList.toggle("active", b.dataset.mat === mat));
  setStatus(mat === "erase" ? "ERASE · TAP A MEMBER TO REMOVE IT" : MATERIALS[mat].label + " SELECTED · DRAG BETWEEN JOINTS");
}

function updateHud() {
  const l = state.level;
  if (!l) return;
  const s = spent();
  $("stat-budget").textContent = l.budget;
  $("stat-spent").textContent = s;
  const fill = $("budget-fill");
  const pct = Math.min(100, (s / l.budget) * 100);
  fill.style.width = "calc(" + pct + "% - 2px)";
  fill.className = pct > 100 ? "over" : pct > 85 ? "warn" : "";
  $("stat-truck").textContent = l.truck + " kN";
  $("stat-span").textContent = l.span.toFixed(1) + " m";
  $("stat-members").textContent = state.members.length;
  if (!state.sim) { $("stat-peak").textContent = "—"; $("stat-peak").style.color = ""; }
  const st = state.stars[levelKey()] || 0;
  $("stat-stars").textContent = "★".repeat(st) + "☆".repeat(3 - st);
  const connected = deckConnected(l, state.members);
  $("deck-line").textContent = connected ? "DECK CONTINUOUS" : "DECK OPEN";
  $("deck-line").style.color = connected ? COL.safe : "";
  if (state.mode === "campaign") {
    $("sheet-kicker").textContent = "CANYON " + String(l.id).padStart(2, "0") + " / 06";
  } else if (state.mode === "daily") {
    $("sheet-kicker").textContent = "UTC DAILY GORGE · " + state.date;
  } else {
    $("sheet-kicker").textContent = "ENDLESS LOAD · ROUND " + String(state.round).padStart(2, "0");
  }
  $("level-name").textContent = l.name;
  $("level-brief").textContent = l.brief;
  $("daily-date").textContent = "UTC " + state.date;
  $("endless-round").textContent = "LOAD " + String(state.round).padStart(2, "0") + " · " + l.truck + " kN";
  if (!state.sim) $("btn-test").textContent = "TEST TRUCK ▶";
}

function renderLevelList() {
  const ol = $("level-list");
  ol.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const locked = c.id > state.unlocked;
    b.className = (c.id === state.levelId ? "active " : "") + (locked ? "locked" : "");
    const st = state.stars["campaign-" + c.id] || 0;
    b.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="nm">' + c.name + '</span><span class="stars">' + (locked ? "🔒" : "★".repeat(st) + "☆".repeat(3 - st)) + "</span>";
    b.addEventListener("click", () => { if (locked) { setStatus("CLEAR CANYON " + String(state.unlocked).padStart(2, "0") + " TO UNLOCK"); return; } state.levelId = c.id; loadLevel(); });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  loadLevel();
}

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
document.querySelectorAll(".mat").forEach((b) => b.addEventListener("click", () => setMaterial(b.dataset.mat)));
$("btn-undo").addEventListener("click", undo);
$("btn-clear").addEventListener("click", clearAll);
$("btn-hint").addEventListener("click", showHint);
$("btn-test").addEventListener("click", () => { if (state.sim && !state.sim.running) resetSim(); startTest(); });
$("btn-next-round").addEventListener("click", () => { state.round = Math.min(60, state.round + 1); loadLevel(); });
$("btn-mute").addEventListener("click", () => {
  audio.toggleMute();
  const m = audio.isMuted();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
$("btn-share").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("share-card").textContent); setStatus("SHARE CARD COPIED"); } catch { setStatus("COPY FAILED — SELECT THE CARD TEXT"); }
});
window.addEventListener("resize", resize);

async function boot() {
  try {
    const res = await fetch("/api/state?date=" + state.date);
    if (res.ok) {
      const data = await res.json();
      if (Number.isInteger(data.revision)) state.revision = data.revision;
      const levels = data.progress?.levels || data.levels || [];
      for (const lp of levels) {
        const id = Number(String(lp.levelId || lp.level_id || "").replace("campaign-", ""));
        if (id >= 1 && (lp.stars || 0) > 0) state.unlocked = Math.max(state.unlocked, Math.min(CAMPAIGN.length, id + 1));
      }
    }
  } catch {}
  $("revision-pill").textContent = "REV " + state.revision;
  $("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  loadLevel();
  requestAnimationFrame(tick);
}

// Debug / capture hooks
window.__BRIDGESPAN__ = {
  state,
  loadLevel,
  setMode,
  build(members) { state.members = members.map((m) => ({ ...m })); state.history = []; updateHud(); },
  buildReference(kind = "auto") {
    const l = state.level;
    let ref = kind === "reinforced" ? reinforcedMembers(l) : referenceMembers(l, { material: l.material || "steel" });
    if (bridgeCost(l, ref) > l.budget) ref = referenceMembers(l, { material: "timber" });
    state.members = ref.map((m) => ({ ...m }));
    updateHud();
    return state.members.length;
  },
  startTest,
  seek(frame) { if (state.sim) { state.sim.frame = frame; state.sim.running = false; state.sim.t0 = performance.now() + 1e9; } draw(); },
  showHint,
  result() { return state.sim ? { success: state.sim.result.success, reason: state.sim.result.reason } : null; }
};

window.__FORGE_SMOKE__ = () => {
  const l = getCampaignLevel(3);
  const ref = simulateCrossing(l, l.reference);
  const deck = simulateCrossing(l, l.reference.filter((m) => m.mat === "deck"));
  return { ok: !!state.level && ref.success && !deck.success, campaign: CAMPAIGN.length, referencePeak: Number(ref.peakRatio.toFixed(3)) };
};

boot();

// LogicLock client — TTL patchboard renderer, procedural audio, server-verified persistence with offline fallback.
import {
  CAMPAIGN,
  computeScore,
  computeStars,
  evaluate,
  getCampaignCircuit,
  getDailyCircuit,
  getEndlessCircuit,
  hintMove,
  publicCircuit,
  shareCard,
  solveFrom,
  startState,
  utcDateKey
} from "./shared/logic.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("patchboard");
const ctx = canvas.getContext("2d");
const engine = createAudioEngine({ storageKey: "logiclock_muted", masterGain: 0.6 });
engine.attachAutoUnlock();

const COL = { slate: "#101417", amber: "#ffb347", amberDim: "#6e4f26", lo: "#39444a", emerald: "#22e58a", crimson: "#ff3b4e", ink: "#d9e0e3", muted: "#7f8c92" };

const ui = {
  mode: "campaign",
  circuitId: 1,
  round: 1,
  runSeed: "rack",
  dateKey: utcDateKey(),
  circuit: null,
  sw: [],
  jp: [],
  moves: [],
  solved: false,
  revision: 0,
  progress: null,
  hint: null,
  hintUntil: 0,
  startedAt: Date.now(),
  hits: {},
  layout: null,
  pulse: 0
};

// ---------------- Audio: bakelite clack, relay click, emerald lock-in chord ----------------
let actx = null;
function ac() {
  if (engine.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function noiseBuffer(c, dur) {
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
function bakeliteClack(up) {
  const c = ac(); if (!c) return;
  const t = c.currentTime;
  // heavy body thock
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(up ? 190 : 150, t);
  o.frequency.exponentialRampToValueAtTime(up ? 70 : 58, t + 0.09);
  g.gain.setValueAtTime(0.55, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + 0.12);
  // bakelite snap
  const n = c.createBufferSource();
  n.buffer = noiseBuffer(c, 0.05);
  const bp = c.createBiquadFilter();
  bp.type = "bandpass"; bp.frequency.value = up ? 2600 : 1900; bp.Q.value = 1.4;
  const ng = c.createGain();
  ng.gain.setValueAtTime(0.35, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
  n.connect(bp).connect(ng).connect(c.destination);
  n.start(t);
}
function relayClick() {
  const c = ac(); if (!c) return;
  const t = c.currentTime;
  [0, 0.035].forEach((dt, i) => {
    const n = c.createBufferSource();
    n.buffer = noiseBuffer(c, 0.025);
    const hp = c.createBiquadFilter();
    hp.type = "highpass"; hp.frequency.value = i ? 3200 : 1800;
    const g = c.createGain();
    g.gain.setValueAtTime(i ? 0.18 : 0.3, t + dt);
    g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.022);
    n.connect(hp).connect(g).connect(c.destination);
    n.start(t + dt);
  });
}
function lampTick(matched) {
  const c = ac(); if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "sine";
  o.frequency.value = matched ? 1320 : 520;
  g.gain.setValueAtTime(0.08, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + 0.09);
}
function lockChord() {
  const c = ac(); if (!c) return;
  const t = c.currentTime;
  [329.63, 415.3, 493.88, 659.25, 830.61].forEach((f, i) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = i % 2 ? "triangle" : "sine";
    o.frequency.value = f;
    const s = t + i * 0.07;
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(0.16, s + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.9);
    o.connect(g).connect(c.destination);
    o.start(s); o.stop(s + 0.95);
  });
}

// ---------------- Persistence ----------------
async function api(path, opts) {
  try {
    const r = await fetch(path, opts);
    let json = null;
    try { json = await r.json(); } catch { json = null; }
    return { status: r.status, json };
  } catch {
    return { status: 0, json: null };
  }
}
function localProgress() {
  try { return JSON.parse(localStorage.getItem("logiclock_progress") || "{}"); } catch { return {}; }
}
function saveLocal(kind, key, stars, score) {
  const p = localProgress();
  p[kind] = p[kind] || {};
  const prev = p[kind][key] || { stars: 0, score: 0 };
  p[kind][key] = { stars: Math.max(prev.stars, stars), score: Math.max(prev.score, score) };
  try { localStorage.setItem("logiclock_progress", JSON.stringify(p)); } catch {}
}
async function loadProgress() {
  const r = await api("./api/state?date=" + ui.dateKey);
  if (r.status === 200 && r.json && typeof r.json.revision === "number" && Array.isArray(r.json.levels)) {
    ui.progress = r.json;
    ui.revision = r.json.revision;
  } else {
    ui.progress = { revision: 0, levels: [], dailyRuns: [], streak: { currentStreak: 0 }, leaderboard: [] };
  }
  $("rev-label").textContent = "REV " + ui.revision;
  renderLists();
}
function starsFor(kind, key) {
  const lp = localProgress();
  let s = (lp[kind] && lp[kind][key] && lp[kind][key].stars) || 0;
  const p = ui.progress;
  if (p) {
    if (kind === "campaign") {
      const row = (p.levels || []).find((l) => l.levelId === "circuit-" + key);
      if (row) s = Math.max(s, row.stars || 0);
    } else if (kind === "daily") {
      const row = (p.dailyRuns || []).find((l) => l.dateStr === key);
      if (row && row.completed) s = Math.max(s, row.stars || 1);
    }
  }
  return s;
}
async function submitSolved() {
  const body = {
    expectedRevision: ui.revision,
    mode: ui.mode,
    levelId: ui.circuitId,
    dateKey: ui.dateKey,
    round: ui.round,
    seed: ui.runSeed,
    moves: ui.moves,
    timeMs: Date.now() - ui.startedAt
  };
  const stars = computeStars(ui.moves.length, ui.circuit.par);
  const score = computeScore(ui.moves.length, ui.circuit.par, ui.circuit.outputs.length);
  const kind = ui.mode;
  const key = ui.mode === "campaign" ? ui.circuitId : ui.mode === "daily" ? ui.dateKey : "r" + ui.round;
  saveLocal(kind, key, stars, score);
  let r = await api("./api/patch/submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 409 && r.json && Number.isInteger(r.json.currentRevision)) {
    body.expectedRevision = r.json.currentRevision;
    ui.revision = r.json.currentRevision;
    r = await api("./api/patch/submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }
  if (r.status === 200 && r.json && typeof r.json.revision === "number") {
    ui.revision = r.json.revision;
    if (r.json.state) ui.progress = { ...(ui.progress || {}), ...r.json.state, levels: Array.isArray(r.json.state.levels) ? r.json.state.levels : (ui.progress && ui.progress.levels) || [] };
  }
  $("rev-label").textContent = "REV " + ui.revision;
  renderLists();
  renderRecords();
}

// ---------------- Circuit loading ----------------
function currentCircuit() {
  if (ui.mode === "daily") return publicCircuit(getDailyCircuit(ui.dateKey));
  if (ui.mode === "endless") return publicCircuit(getEndlessCircuit(ui.round, ui.runSeed));
  return publicCircuit(getCampaignCircuit(ui.circuitId));
}
function loadCircuit() {
  ui.circuit = currentCircuit();
  const st = startState(ui.circuit);
  ui.sw = st.sw; ui.jp = st.jp;
  ui.moves = [];
  ui.solved = false;
  ui.hint = null;
  ui.startedAt = Date.now();
  $("lock-overlay").hidden = true;
  $("status").textContent = "PATCHING";
  $("status").classList.remove("locked");
  $("brief").textContent = ui.circuit.brief || "";
  const c = ui.circuit;
  if (ui.mode === "campaign") $("kicker").textContent = "CIRCUIT " + String(c.id).padStart(2, "0") + " / 08 · " + c.tier;
  else if (ui.mode === "daily") $("kicker").textContent = "DAILY PATCH · " + ui.dateKey + " UTC · " + c.tier;
  else $("kicker").textContent = "ENDLESS LOGIC · RACK " + String(ui.round).padStart(2, "0") + " · " + c.tier;
  $("circuit-name").textContent = c.name;
  $("ticker").textContent = c.jumpers.length
    ? "Flip toggles (keys 1–" + c.inputs.length + ") and patch jumpers " + c.jumpers.map((j) => j.label).join(", ") + " (Q/W/E). Match every lamp to its TARGET."
    : "Flip toggles " + c.inputs.map((i) => i.label).join(" ") + " (keys 1–" + c.inputs.length + "). Every lamp must match its TARGET bit. Fewer flips, more stars.";
  $("log").innerHTML = "";
  pushLog("00", "RACK RESET");
  renderLists();
  renderSide();
  renderRecords();
  draw();
}
function pushLog(n, text) {
  const li = document.createElement("li");
  li.innerHTML = "<span>" + n + "</span><span>" + text + "</span>";
  $("log").prepend(li);
}

// ---------------- Moves ----------------
function currentEval() { return evaluate(ui.circuit, ui.sw, ui.jp); }
function isSolvedNow() {
  const out = currentEval().outputs;
  return out.every((v, i) => v === ui.circuit.outputs[i].target);
}
function applyMove(kind, id, { record = true } = {}) {
  if (ui.solved) return;
  const before = currentEval().outputs;
  if (kind === "switch") {
    const i = ui.circuit.inputs.findIndex((x) => x.id === id);
    if (i < 0) return;
    ui.sw[i] ^= 1;
    bakeliteClack(ui.sw[i] === 1);
  } else {
    const j = ui.circuit.jumpers.findIndex((x) => x.id === id);
    if (j < 0) return;
    ui.jp[j] ^= 1;
    relayClick();
  }
  if (record) ui.moves.push({ kind, id });
  ui.hint = null;
  const after = currentEval().outputs;
  const changed = after.some((v, i) => v !== before[i]);
  if (changed) {
    const m = after.filter((v, i) => v === ui.circuit.outputs[i].target).length;
    setTimeout(() => lampTick(m === after.length), 60);
  }
  pushLog(String(ui.moves.length).padStart(2, "0"), (kind === "switch" ? "TOGGLE " : "PATCH ") + labelOf(kind, id));
  if (isSolvedNow()) onSolved();
  renderSide();
  draw();
}
function labelOf(kind, id) {
  if (kind === "switch") { const s = ui.circuit.inputs.find((x) => x.id === id); return s ? s.label : id; }
  return id;
}
function undo() {
  if (ui.solved || !ui.moves.length) return;
  const m = ui.moves.pop();
  if (m.kind === "switch") { const i = ui.circuit.inputs.findIndex((x) => x.id === m.id); ui.sw[i] ^= 1; bakeliteClack(ui.sw[i] === 1); }
  else { const j = ui.circuit.jumpers.findIndex((x) => x.id === m.id); ui.jp[j] ^= 1; relayClick(); }
  pushLog(String(ui.moves.length).padStart(2, "0"), "UNDO");
  renderSide(); draw();
}
function reset() { loadCircuit(); bakeliteClack(false); }
function hint() {
  if (ui.solved) return;
  const h = hintMove(ui.circuit, ui.sw, ui.jp);
  if (!h) return;
  ui.hint = h; ui.hintUntil = performance.now() + 2200;
  const left = solveFrom(ui.circuit, ui.sw, ui.jp).distance;
  $("ticker").textContent = "HINT: " + (h.kind === "switch" ? "flip toggle " + labelOf("switch", h.id) : "re-patch jumper " + h.id) + " · " + left + " move" + (left === 1 ? "" : "s") + " from lock on the shortest route.";
  relayClick();
  draw();
}
function onSolved() {
  ui.solved = true;
  lockChord();
  const moves = ui.moves.length;
  const stars = computeStars(moves, ui.circuit.par);
  const score = computeScore(moves, ui.circuit.par, ui.circuit.outputs.length);
  $("status").textContent = "LOCKED";
  $("status").classList.add("locked");
  $("lock-title").textContent = "SIGNATURE LOCKED";
  $("lock-stars").textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
  $("lock-stats").textContent = moves + " MOVES · PAR " + ui.circuit.par + " · SCORE " + score;
  const card = shareCard(ui.circuit, { moves, stars, dateKey: ui.mode === "daily" ? ui.dateKey : null });
  $("share-card").innerHTML = card.split("\n").map((line) => line.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[ch])).replace(/🟩/g, '<i class="sc on"></i>').replace(/⬛/g, '<i class="sc off"></i>')).join("<br>");
  $("share-card").hidden = ui.mode !== "daily";
  $("btn-copy").hidden = ui.mode !== "daily";
  $("btn-copy").dataset.card = card;
  $("btn-next").textContent = ui.mode === "campaign" ? (ui.circuitId < 8 ? "NEXT CIRCUIT ▸" : "CAMPAIGN CLEAR ▸") : ui.mode === "daily" ? "ENDLESS LOGIC ▸" : "NEXT RACK ▸";
  setTimeout(() => { $("lock-overlay").hidden = false; }, 450);
  submitSolved();
}
function nextCircuit() {
  if (ui.mode === "campaign") { ui.circuitId = ui.circuitId < 8 ? ui.circuitId + 1 : 1; }
  else if (ui.mode === "daily") { setMode("endless"); return; }
  else ui.round += 1;
  loadCircuit();
}
function setMode(mode) {
  ui.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  loadCircuit();
}

// ---------------- Side panels ----------------
function renderLists() {
  const list = $("circuit-list");
  const info = $("mode-info");
  list.innerHTML = "";
  if (ui.mode === "campaign") {
    $("select-title").textContent = "CIRCUIT SELECT";
    info.hidden = true; list.hidden = false;
    let unlockedUpTo = 1;
    for (let i = 1; i <= 8; i++) if (starsFor("campaign", i) > 0) unlockedUpTo = Math.max(unlockedUpTo, i + 1);
    CAMPAIGN.forEach((s) => {
      const b = document.createElement("button");
      const stars = starsFor("campaign", s.id);
      const locked = s.id > unlockedUpTo;
      b.className = "circuit-row" + (s.id === ui.circuitId ? " active" : "") + (locked ? " locked" : "");
      b.innerHTML = '<span class="num">' + String(s.id).padStart(2, "0") + '</span><span class="name">' + s.name + "<small>" + s.tier + "</small></span><span class=\"stars\">" + (locked ? "▣" : "★".repeat(stars) + "☆".repeat(3 - stars)) + "</span>";
      b.disabled = locked;
      b.addEventListener("click", () => { ui.circuitId = s.id; loadCircuit(); });
      list.appendChild(b);
    });
  } else if (ui.mode === "daily") {
    $("select-title").textContent = "DAILY PATCH";
    list.hidden = true; info.hidden = false;
    const st = starsFor("daily", ui.dateKey);
    const streak = ui.progress && ui.progress.streak ? ui.progress.streak.currentStreak || 0 : 0;
    info.innerHTML = "<b>" + ui.dateKey + "</b> UTC<br>Status: " + (st ? '<b>LOCKED ' + "★".repeat(st) + "</b>" : "OPEN") + "<br>Streak: <b>" + streak + "</b> day" + (streak === 1 ? "" : "s") + "<br>New rack at 00:00 UTC.";
  } else {
    $("select-title").textContent = "ENDLESS LOGIC";
    list.hidden = true; info.hidden = false;
    info.innerHTML = "Rack <b>" + String(ui.round).padStart(2, "0") + "</b><br>Seed <b>" + ui.runSeed.toUpperCase() + "</b><br>Racks grow from 4 to 6 toggles and add patch jumpers.";
  }
}
function renderSide() {
  const c = ui.circuit;
  const ev = currentEval();
  const matched = ev.outputs.filter((v, i) => v === c.outputs[i].target).length;
  $("nx-flips").textContent = String(ui.moves.length).padStart(2, "0");
  $("nx-par").textContent = String(c.par).padStart(2, "0");
  $("nx-lamps").textContent = matched + "/" + c.outputs.length;
  $("lock-lamp").classList.toggle("on", matched === c.outputs.length);
  $("truth-body").innerHTML = c.outputs.map((o, i) => {
    const ok = ev.outputs[i] === o.target;
    return '<tr><td class="lamp">' + o.label + '</td><td><span class="bit' + (ev.outputs[i] ? " on" : "") + '">' + ev.outputs[i] + '</span></td><td><span class="bit' + (o.target ? " on" : "") + '">' + o.target + '</span></td><td class="' + (ok ? "match" : "miss") + '">' + (ok ? "■" : "×") + "</td></tr>";
  }).join("");
  $("register").innerHTML = c.inputs.map((inp, i) => '<button data-kind="switch" data-id="' + inp.id + '" class="' + (ui.sw[i] ? "on" : "") + '" aria-label="Toggle ' + inp.label + '">' + inp.label + "<small>" + ui.sw[i] + "</small></button>").join("");
  $("jumper-register").innerHTML = c.jumpers.map((j, i) => '<button data-kind="jumper" data-id="' + j.id + '" class="' + (ui.jp[i] ? "b" : "") + '" aria-label="Patch jumper ' + j.label + '">' + j.label + ":" + (ui.jp[i] ? "B" : "A") + "</button>").join("");
  document.querySelectorAll(".register button").forEach((b) => b.addEventListener("click", () => applyMove(b.dataset.kind, b.dataset.id)));
}
function renderRecords() {
  const done = CAMPAIGN.filter((s) => starsFor("campaign", s.id) > 0).length;
  const starSum = CAMPAIGN.reduce((a, s) => a + starsFor("campaign", s.id), 0);
  const daily = starsFor("daily", ui.dateKey);
  $("records").innerHTML = "Campaign locked: <b>" + done + "/8</b><br>Campaign stars: <b>" + starSum + "/24</b><br>Daily " + ui.dateKey + ": <b>" + (daily ? "★".repeat(daily) : "open") + "</b>";
}

// ---------------- Rendering ----------------
function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  canvas.style.width = rect.width + "px";
  canvas.style.height = rect.height + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

function tracePath(x1, y1, x2, y2, bend) {
  const mx = bend;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(mx, y1);
  ctx.lineTo(mx, y2);
  ctx.lineTo(x2, y2);
}

function drawGate(g, x, y, w, h, out) {
  const inverted = g.type === "NAND" || g.type === "NOT";
  const stroke = "#c9d3d7";
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = stroke;
  ctx.fillStyle = "#161d21";
  const bubbleR = Math.max(3, h * 0.11);
  const bodyW = inverted ? w - bubbleR * 2.2 : w;
  ctx.beginPath();
  if (g.type === "AND" || g.type === "NAND") {
    ctx.moveTo(x, y);
    ctx.lineTo(x + bodyW * 0.5, y);
    ctx.arc(x + bodyW * 0.5, y + h / 2, h / 2, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else if (g.type === "NOT") {
    ctx.moveTo(x, y);
    ctx.lineTo(x + bodyW, y + h / 2);
    ctx.lineTo(x, y + h);
    ctx.closePath();
  } else {
    // OR / XOR
    const k = g.type === "XOR" ? h * 0.22 : 0;
    const ox = x + k;
    ctx.moveTo(ox, y);
    ctx.quadraticCurveTo(ox + bodyW * 0.55, y, ox + bodyW, y + h / 2);
    ctx.quadraticCurveTo(ox + bodyW * 0.55, y + h, ox, y + h);
    ctx.quadraticCurveTo(ox + bodyW * 0.3, y + h / 2, ox, y);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  if (g.type === "XOR") {
    const k = h * 0.22;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + bodyW * 0.3, y + h / 2, x, y + h);
    ctx.stroke();
    void k;
  }
  let tipX = x + bodyW;
  if (inverted) {
    ctx.beginPath();
    ctx.arc(x + bodyW + bubbleR * 1.1, y + h / 2, bubbleR, 0, Math.PI * 2);
    ctx.fillStyle = "#161d21";
    ctx.fill();
    ctx.strokeStyle = COL.crimson;
    ctx.stroke();
    tipX = x + bodyW + bubbleR * 2.2;
  }
  // label
  ctx.fillStyle = inverted ? "#ff8a95" : "#9fb0b6";
  ctx.font = "600 " + Math.max(8, Math.min(11, h * 0.3)) + "px 'DejaVu Sans Mono', monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lx = g.type === "NOT" ? x + bodyW * 0.36 : x + bodyW * 0.45 + (g.type === "XOR" ? h * 0.1 : 0);
  ctx.fillText(g.type, lx, y + h / 2 + 0.5);
  ctx.restore();
  return { tipX, inverted };
}

function draw() {
  if (!ui.circuit) return;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (!W || !H) return;
  const c = ui.circuit;
  const mobile = W < 560;
  ctx.clearRect(0, 0, W, H);
  // slate board with faint grid and mounting holes
  ctx.fillStyle = COL.slate;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255,179,71,0.045)";
  ctx.lineWidth = 1;
  const grid = mobile ? 18 : 24;
  for (let x = 0.5; x < W; x += grid) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0.5; y < H; y += grid) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.fillStyle = "#2a3338";
  [[8, 8], [W - 8, 8], [8, H - 8], [W - 8, H - 8]].forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); });

  const ev = evaluate(c, ui.sw, ui.jp);
  const vals = ev.vals;

  // columns
  const padL = mobile ? 10 : 26;
  const padR = mobile ? 8 : 26;
  const swW = mobile ? 40 : 62;
  const lampW = mobile ? 70 : 118;
  const gateW = mobile ? 40 : 64;
  const gateH = mobile ? 26 : 38;
  const topPad = mobile ? 26 : 34;
  const botPad = mobile ? 12 : 18;
  const xSw = padL;
  const xLamp = W - padR - lampW;
  const layers = c.layers;
  const gateAreaL = xSw + swW + (mobile ? 22 : 50);
  const gateAreaR = xLamp - (mobile ? 18 : 44);
  const colStep = layers > 1 ? (gateAreaR - gateAreaL - gateW) / (layers - 1) : 0;

  const pos = {}; // node id -> {x (output tip), y, inX}
  const nIn = c.inputs.length;
  const usableH = H - topPad - botPad;
  const swStep = usableH / nIn;
  c.inputs.forEach((inp, i) => {
    const cy = topPad + swStep * (i + 0.5);
    pos[inp.id] = { x: xSw + swW, y: cy, cy };
  });
  const byLayer = {};
  c.gates.forEach((g) => { (byLayer[g.layer] = byLayer[g.layer] || []).push(g); });
  for (let l = 1; l <= layers; l++) {
    const gs = byLayer[l] || [];
    const step = usableH / gs.length;
    gs.forEach((g, i) => {
      const x = gateAreaL + colStep * (l - 1);
      const cy = topPad + step * (i + 0.5);
      pos[g.id] = { x: x + gateW, inX: x, y: cy, gx: x, gy: cy - gateH / 2 };
    });
  }
  const nOut = c.outputs.length;
  const outStep = usableH / nOut;
  const lampPos = c.outputs.map((o, i) => ({ o, i, cy: topPad + outStep * (i + 0.5) }));

  // header labels
  ctx.font = "600 " + (mobile ? 8.5 : 10) + "px 'DejaVu Sans Mono', monospace";
  ctx.fillStyle = COL.muted;
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.fillText("INPUT REGISTER", xSw, mobile ? 15 : 20);
  ctx.textAlign = "right";
  ctx.fillText("OUTPUT LAMPS", W - padR, mobile ? 15 : 20);
  ctx.textAlign = "center";
  ctx.fillText("LOGIC RACK", (gateAreaL + gateAreaR) / 2, mobile ? 15 : 20);

  // resolve source position and value for a gate input ref
  const srcOf = (ref, gate, slot) => {
    if (ref && typeof ref === "object" && ref.jumper) {
      const jIdx = c.jumpers.findIndex((j) => j.id === ref.jumper);
      const j = c.jumpers[jIdx];
      const chosen = ui.jp[jIdx] ? j.b : j.a;
      return { jumper: j, jIdx, chosen, from: pos[chosen], value: vals[chosen] ? 1 : 0 };
    }
    return { from: pos[ref], value: vals[ref] ? 1 : 0 };
  };

  const jumperDraws = [];
  // wires into gates
  c.gates.forEach((g) => {
    const p = pos[g.id];
    const n = g.inputs.length;
    g.inputs.forEach((ref, slot) => {
      const s = srcOf(ref, g, slot);
      const iy = n === 1 ? p.y : p.y + (slot === 0 ? -gateH * 0.25 : gateH * 0.25);
      let targetX = p.inX;
      if (s.jumper) {
        // jumper socket sits left of the gate
        const jx = p.inX - (mobile ? 12 : 24);
        jumperDraws.push({ j: s.jumper, jIdx: s.jIdx, x: jx, y: iy, gateX: p.inX, chosen: s.chosen });
        targetX = jx - (mobile ? 7 : 11);
        // draw both candidate sources faintly? draw only active source
      }
      const from = s.from;
      if (!from) return;
      const bend = from.x + (targetX - from.x) * (0.35 + 0.12 * slot) + (mobile ? 2 : 6);
      const hi = s.value === 1;
      ctx.lineWidth = hi ? (mobile ? 2 : 2.6) : (mobile ? 1.2 : 1.6);
      ctx.strokeStyle = hi ? COL.amber : COL.lo;
      ctx.shadowColor = hi ? "rgba(255,179,71,0.55)" : "transparent";
      ctx.shadowBlur = hi ? 6 : 0;
      tracePath(from.x, from.y, targetX, iy, Math.min(bend, targetX - 2));
      ctx.stroke();
      ctx.shadowBlur = 0;
      // node dot at source
      ctx.fillStyle = hi ? COL.amber : "#4a565c";
      ctx.beginPath(); ctx.arc(from.x, from.y, mobile ? 1.8 : 2.6, 0, Math.PI * 2); ctx.fill();
    });
  });

  // wires from gates/outputs to lamps
  lampPos.forEach(({ o, cy }) => {
    const from = pos[o.source];
    const v = vals[o.source] ? 1 : 0;
    const src = c.gates.find((g) => g.id === o.source);
    const inverted = src && (src.type === "NAND" || src.type === "NOT");
    ctx.lineWidth = v ? (mobile ? 2 : 2.6) : (mobile ? 1.2 : 1.6);
    ctx.strokeStyle = inverted ? (v ? COL.crimson : "#5a2a30") : (v ? COL.amber : COL.lo);
    ctx.shadowColor = v ? (inverted ? "rgba(255,59,78,0.5)" : "rgba(255,179,71,0.55)") : "transparent";
    ctx.shadowBlur = v ? 6 : 0;
    const bend = from.x + (xLamp - from.x) * 0.5;
    tracePath(from.x, from.y, xLamp, cy, bend);
    ctx.stroke();
    ctx.shadowBlur = 0;
  });

  // gates
  c.gates.forEach((g) => {
    const p = pos[g.id];
    const res = drawGate(g, p.gx, p.gy, gateW, gateH, vals[g.id]);
    p.x = res.tipX;
    // gate id tag
    ctx.fillStyle = "#5f6d73";
    ctx.font = (mobile ? 7.5 : 9) + "px 'DejaVu Sans Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText(g.id, p.gx + gateW * 0.45, p.gy - 3);
    // output value pip
    const v = vals[g.id] ? 1 : 0;
    ctx.fillStyle = v ? (res.inverted ? COL.crimson : COL.amber) : "#2a3338";
    ctx.fillRect(res.tipX + 2, p.y - 2, 4, 4);
  });

  // jumpers
  jumperDraws.forEach((jd) => {
    const j = jd.j;
    const r = mobile ? 5 : 7;
    const onB = ui.jp[jd.jIdx] === 1;
    // socket plate
    const pw = mobile ? 22 : 32, ph = mobile ? 34 : 48;
    ctx.fillStyle = "#0a0d0f";
    ctx.strokeStyle = "#3a464d";
    ctx.lineWidth = 1;
    ctx.fillRect(jd.x - pw / 2, jd.y - ph / 2, pw, ph);
    ctx.strokeRect(jd.x - pw / 2 + 0.5, jd.y - ph / 2 + 0.5, pw, ph);
    const ay = jd.y - ph * 0.24, by = jd.y + ph * 0.24;
    // output to gate
    const v = vals[jd.chosen] ? 1 : 0;
    ctx.strokeStyle = v ? COL.amber : COL.lo;
    ctx.lineWidth = v ? 2.2 : 1.4;
    ctx.beginPath(); ctx.moveTo(jd.x + pw / 2, jd.y); ctx.lineTo(jd.gateX, jd.y); ctx.stroke();
    // jumper plug from center to A or B
    ctx.strokeStyle = onB ? COL.crimson : COL.emerald;
    ctx.lineWidth = mobile ? 2 : 3;
    ctx.beginPath(); ctx.moveTo(jd.x + pw * 0.22, jd.y); ctx.lineTo(jd.x - pw * 0.18, onB ? by : ay); ctx.stroke();
    [[ay, "A", !onB], [by, "B", onB]].forEach(([sy, lab, active]) => {
      ctx.beginPath(); ctx.arc(jd.x - pw * 0.18, sy, r * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = active ? (lab === "B" ? COL.crimson : COL.emerald) : "#1c2328";
      ctx.fill();
      ctx.strokeStyle = "#6b7a80"; ctx.lineWidth = 1; ctx.stroke();
    });
    ctx.font = "700 " + (mobile ? 7 : 9) + "px 'DejaVu Sans Mono', monospace";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = onB ? "#7f8c92" : "#062214";
    ctx.fillText("A", jd.x - pw * 0.18, ay + 0.5);
    ctx.fillStyle = onB ? "#2a060a" : "#7f8c92";
    ctx.fillText("B", jd.x - pw * 0.18, by + 0.5);
    const lw = mobile ? 16 : 22;
    ctx.fillStyle = "#0a0d0f";
    ctx.fillRect(jd.x - lw / 2, jd.y - ph / 2 - (mobile ? 11 : 14), lw, mobile ? 9 : 12);
    ctx.fillStyle = COL.amber;
    ctx.font = "700 " + (mobile ? 8 : 10) + "px 'DejaVu Sans Mono', monospace";
    ctx.fillText(j.label, jd.x, jd.y - ph / 2 - (mobile ? 6.5 : 8));
    jd.hit = { x: jd.x - pw / 2 - 6, y: jd.y - ph / 2 - 6, w: pw + 12, h: ph + 12 };
    // alternate source B trace (thin dashed crimson) from B source to socket
    const bFrom = pos[j.b];
    if (bFrom) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = onB ? COL.crimson : "rgba(255,59,78,0.35)";
      ctx.lineWidth = 1.2;
      tracePath(bFrom.x, bFrom.y, jd.x - pw / 2, by, bFrom.x + (jd.x - bFrom.x) * 0.7);
      ctx.stroke();
      ctx.restore();
    }
    const aFrom = pos[j.a];
    if (aFrom && !onB) {
      // active A feed already drawn by srcOf chosen; nothing extra
    } else if (aFrom) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(34,229,138,0.3)";
      ctx.lineWidth = 1.2;
      tracePath(aFrom.x, aFrom.y, jd.x - pw / 2, ay, aFrom.x + (jd.x - aFrom.x) * 0.6);
      ctx.stroke();
      ctx.restore();
    }
    if (ui.hint && ui.hint.kind === "jumper" && ui.hint.id === j.id && performance.now() < ui.hintUntil) {
      ctx.strokeStyle = COL.emerald; ctx.lineWidth = 2;
      ctx.strokeRect(jd.hit.x, jd.hit.y, jd.hit.w, jd.hit.h);
    }
  });

  // input switches
  ui.hits = { switches: [], jumpers: jumperDraws.map((j) => ({ id: j.j.id, ...j.hit })) };
  c.inputs.forEach((inp, i) => {
    const cy = pos[inp.id].cy;
    const on = ui.sw[i] === 1;
    const w = swW, h = Math.min(swStep - 6, mobile ? 62 : 78);
    const x = xSw, y = cy - h / 2;
    // brushed faceplate
    const plate = ctx.createLinearGradient(x, y, x + w, y + h);
    plate.addColorStop(0, "#2a3136"); plate.addColorStop(0.5, "#1b2125"); plate.addColorStop(1, "#12171a");
    ctx.fillStyle = plate;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = on ? "#6e4f26" : "#343e44";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = "#4b565c";
    [[x + 4, y + 4], [x + w - 4, y + h - 4]].forEach(([px, py]) => { ctx.beginPath(); ctx.arc(px, py, 1.4, 0, Math.PI * 2); ctx.fill(); });
    // engraved ON / OFF legends
    ctx.font = "600 " + (mobile ? 6.5 : 8) + "px 'DejaVu Sans Mono', monospace";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const batX = x + w * (mobile ? 0.66 : 0.68);
    ctx.fillStyle = on ? COL.amber : "#56636a";
    ctx.fillText("ON", x + w - (mobile ? 8 : 11), y + (mobile ? 6 : 8));
    ctx.fillStyle = on ? "#56636a" : "#9aa7ad";
    ctx.textAlign = "left";
    ctx.fillText("OFF", x + (mobile ? 4 : 7), y + h - (mobile ? 6 : 8));
    ctx.textAlign = "center";
    // hex mounting nut
    const nutR = mobile ? 6 : 9;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const an = Math.PI / 6 + k * Math.PI / 3; const px = batX + Math.cos(an) * nutR, py = cy + Math.sin(an) * nutR; if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
    ctx.closePath();
    ctx.fillStyle = "#6d787e"; ctx.fill();
    ctx.strokeStyle = "#2a3237"; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(batX, cy, nutR * 0.55, 0, Math.PI * 2); ctx.fillStyle = "#1a2024"; ctx.fill();
    // bakelite bat lever: throws UP for 1, DOWN for 0
    const dir = on ? -1 : 1;
    const len = Math.min(h * 0.40, mobile ? 16 : 24);
    const tipY = cy + dir * len;
    const bw = mobile ? 6 : 9;
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(batX - bw / 2 + 1.5, Math.min(cy, tipY) + 2, bw, len);
    const bat = ctx.createLinearGradient(batX - bw / 2, 0, batX + bw / 2, 0);
    bat.addColorStop(0, "#2b1a10"); bat.addColorStop(0.4, "#8a5a38"); bat.addColorStop(0.6, "#6b4429"); bat.addColorStop(1, "#24150c");
    ctx.fillStyle = bat;
    ctx.beginPath();
    ctx.roundRect(batX - bw / 2, Math.min(cy, tipY), bw, len, bw / 2);
    ctx.fill();
    // bakelite ball tip
    const ballR = mobile ? 4.2 : 6;
    const ball = ctx.createRadialGradient(batX - ballR * 0.35, tipY - ballR * 0.35, ballR * 0.15, batX, tipY, ballR);
    ball.addColorStop(0, "#b9825a"); ball.addColorStop(0.55, "#6e4529"); ball.addColorStop(1, "#2a180d");
    ctx.fillStyle = ball;
    ctx.beginPath(); ctx.arc(batX, tipY, ballR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#1a0f08"; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
    // label + bit
    ctx.fillStyle = on ? COL.amber : "#c3cccf";
    ctx.font = "700 " + (mobile ? 13 : 18) + "px 'DejaVu Sans Mono', monospace";
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(inp.label, x + (mobile ? 4 : 7), cy - (mobile ? 7 : 9));
    ctx.font = "700 " + (mobile ? 9 : 12) + "px 'DejaVu Sans Mono', monospace";
    ctx.fillStyle = on ? COL.emerald : "#6b7a80";
    ctx.fillText(String(ui.sw[i]), x + (mobile ? 5 : 9), cy + (mobile ? 9 : 12));
    ctx.fillStyle = on ? COL.amber : "#4a565c";
    ctx.beginPath(); ctx.arc(x + w, cy, mobile ? 2.5 : 3.5, 0, Math.PI * 2); ctx.fill();
    if (ui.hint && ui.hint.kind === "switch" && ui.hint.id === inp.id && performance.now() < ui.hintUntil) {
      ctx.strokeStyle = COL.emerald; ctx.lineWidth = 2;
      ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
    }
    ui.hits.switches.push({ id: inp.id, x: x - 4, y: y - 3, w: w + 8, h: h + 6 });
  });

  // output lamps
  lampPos.forEach(({ o, i, cy }) => {
    const v = ev.outputs[i];
    const ok = v === o.target;
    const r = mobile ? 9 : 15;
    const lx = xLamp + (mobile ? 14 : 24);
    // bezel
    ctx.beginPath(); ctx.arc(lx, cy, r + (mobile ? 3 : 5), 0, Math.PI * 2);
    ctx.fillStyle = "#07090a"; ctx.fill();
    ctx.strokeStyle = ok ? COL.emerald : "#4a2a2e"; ctx.lineWidth = ok ? 2 : 1.5; ctx.stroke();
    // lamp
    ctx.beginPath(); ctx.arc(lx, cy, r, 0, Math.PI * 2);
    if (v) {
      const g = ctx.createRadialGradient(lx - r * 0.3, cy - r * 0.3, r * 0.1, lx, cy, r);
      g.addColorStop(0, "#c8ffe4"); g.addColorStop(0.45, COL.emerald); g.addColorStop(1, "#0d7a49");
      ctx.fillStyle = g;
      ctx.shadowColor = "rgba(34,229,138,0.8)"; ctx.shadowBlur = 14;
    } else {
      ctx.fillStyle = "#12301f";
    }
    ctx.fill();
    ctx.shadowBlur = 0;
    // target indicator
    const tx = lx + r + (mobile ? 12 : 26);
    const ts = mobile ? 16 : 24;
    ctx.fillStyle = "#07090a";
    ctx.strokeStyle = o.target ? COL.emerald : "#3a464d";
    ctx.lineWidth = 1.2;
    ctx.fillRect(tx - ts / 2, cy - ts / 2, ts, ts);
    ctx.strokeRect(tx - ts / 2 + 0.5, cy - ts / 2 + 0.5, ts, ts);
    ctx.fillStyle = o.target ? COL.emerald : "#6b7a80";
    ctx.font = "700 " + (mobile ? 10 : 14) + "px 'DejaVu Sans Mono', monospace";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(o.target), tx, cy + 0.5);
    if (!mobile) {
      ctx.fillStyle = COL.muted;
      ctx.font = "8px 'DejaVu Sans Mono', monospace";
      ctx.fillText("TGT", tx, cy - ts / 2 - 6);
    }
    // label
    ctx.fillStyle = ok ? COL.emerald : COL.crimson;
    ctx.font = "700 " + (mobile ? 9 : 11) + "px 'DejaVu Sans Mono', monospace";
    ctx.fillText(o.label, lx, cy - r - (mobile ? 8 : 12));
    {
      const tag = ok ? "OK" : "MISS";
      ctx.font = "700 " + (mobile ? 7.5 : 9.5) + "px 'DejaVu Sans Mono', monospace";
      const tw = ctx.measureText(tag).width + (mobile ? 6 : 8);
      const ty = cy + r + (mobile ? 8 : 12);
      ctx.fillStyle = ok ? "rgba(34,229,138,0.14)" : "rgba(255,59,78,0.16)";
      ctx.fillRect(lx - tw / 2, ty - (mobile ? 5 : 6), tw, mobile ? 10 : 12);
      ctx.fillStyle = ok ? COL.emerald : COL.crimson;
      ctx.fillText(tag, lx, ty + 0.5);
    }
  });
  ui.layout = { W, H };
}

// ---------------- Input ----------------
canvas.addEventListener("pointerdown", (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  const inside = (h) => h && x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h;
  for (const s of ui.hits.switches || []) if (inside(s)) { applyMove("switch", s.id); return; }
  for (const j of ui.hits.jumpers || []) if (inside(j)) { applyMove("jumper", j.id); return; }
});
window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (/^[1-6]$/.test(k)) {
    const inp = ui.circuit.inputs[Number(k) - 1];
    if (inp) applyMove("switch", inp.id);
  } else if (["q", "w", "e"].includes(k)) {
    const j = ui.circuit.jumpers[["q", "w", "e"].indexOf(k)];
    if (j) applyMove("jumper", j.id);
  } else if (k === "z") undo();
  else if (k === "h") hint();
  else if (k === "r") reset();
  else if (k === "m") toggleMute();
});
function toggleMute() {
  const m = engine.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
}
$("btn-mute").textContent = engine.isMuted() ? "SOUND OFF" : "SOUND ON";
$("btn-mute").addEventListener("click", toggleMute);
$("btn-undo").addEventListener("click", undo);
$("btn-hint").addEventListener("click", hint);
$("btn-reset").addEventListener("click", reset);
$("btn-next").addEventListener("click", nextCircuit);
$("btn-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("btn-copy").dataset.card || ""); $("btn-copy").textContent = "COPIED"; } catch { $("btn-copy").textContent = "SELECT CARD"; }
});
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
window.addEventListener("resize", resize);
new ResizeObserver(resize).observe(canvas.parentElement);

// hint highlight animation
setInterval(() => { if (ui.hint && performance.now() < ui.hintUntil + 100) draw(); }, 250);

window.__LOGICLOCK__ = {
  ui,
  loadCircuit,
  setMode,
  applyMove,
  solve() {
    const r = solveFrom(ui.circuit, ui.sw, ui.jp);
    return r.path;
  },
  playSolution() {
    const path = solveFrom(ui.circuit, ui.sw, ui.jp).path;
    path.forEach((m) => applyMove(m.kind, m.id));
    return path.length;
  }
};

window.__FORGE_SMOKE__ = async () => {
  const before = ui.moves.length;
  const inp = ui.circuit.inputs[0];
  applyMove("switch", inp.id);
  const toggled = ui.moves.length === before + 1;
  undo();
  setMode("daily");
  const dailyOk = ui.circuit.mode === "daily" && ui.circuit.outputs.length >= 3;
  setMode("endless");
  const endlessOk = ui.circuit.mode === "endless";
  setMode("campaign");
  ui.circuitId = 6;
  loadCircuit();
  const n = window.__LOGICLOCK__.playSolution();
  const solved = ui.solved;
  $("lock-overlay").hidden = true;
  return { ok: toggled && dailyOk && endlessOk && solved && n >= 1, toggled, dailyOk, endlessOk, solved, solutionMoves: n };
};

await loadProgress();
loadCircuit();
resize();

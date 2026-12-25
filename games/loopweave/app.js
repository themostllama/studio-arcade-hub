import {
  CAMPAIGN,
  buildDailyShareCard,
  evaluateMarks,
  getCampaignPuzzle,
  getDailyPuzzle,
  getEndlessPuzzle,
  lattice,
  scoreRun,
  utcDateKey
} from "./shared/circuit.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";
import { dailySeed } from "./vendor/core.mjs";

const canvas = document.getElementById("sheet");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "loopweave_muted", masterGain: 0.55 });
audio.attachAutoUnlock();
const $ = (id) => document.getElementById(id);

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "circuit",
  date: utcDateKey(),
  puzzle: null,
  marks: [],
  history: [],
  marksUsed: 0,
  hints: 0,
  pen: "line",
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: { currentStreak: 0 } },
  solved: false,
  submitted: false,
  shareCard: null,
  startedAt: performance.now(),
  hover: -1,
  flash: null,
  campaign: CAMPAIGN
};

// ---------- procedural drafting audio ----------
let actx = null;
function ac() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx) actx = new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function penClick(kind) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  const len = Math.floor(c.sampleRate * 0.035);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = kind === "cross" ? 1800 : kind === "erase" ? 900 : 3200;
  bp.Q.value = 1.4;
  const g = c.createGain();
  g.gain.value = 0.5;
  src.connect(bp).connect(g).connect(c.destination);
  src.start(t);
  const osc = c.createOscillator();
  osc.type = "square";
  osc.frequency.setValueAtTime(kind === "cross" ? 520 : 740, t);
  osc.frequency.exponentialRampToValueAtTime(180, t + 0.03);
  const og = c.createGain();
  og.gain.setValueAtTime(0.08, t);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  osc.connect(og).connect(c.destination);
  osc.start(t);
  osc.stop(t + 0.05);
}
function loopChime() {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  [880, 1318.5, 1760, 2637].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = i % 2 ? "triangle" : "sine";
    o.frequency.value = f;
    const g = c.createGain();
    const s = t + i * 0.07;
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(0.22 / (i + 1), s + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.9);
    o.connect(g).connect(c.destination);
    o.start(s);
    o.stop(s + 0.95);
  });
}

// ---------- persistence helpers ----------
async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function refreshState() {
  try {
    const { data } = await api("/api/state?date=" + state.date);
    state.revision = data.revision ?? state.revision;
    state.progress = data;
    if (Array.isArray(data.campaign)) state.campaign = data.campaign;
    $("revision-pill").textContent = "REV " + state.revision;
  } catch {}
  renderRail();
  renderStats();
}

function starsFor(levelId) {
  const row = (state.progress.levels || []).find((l) => l.levelId === levelId);
  return row ? row.stars : 0;
}
function starText(n) { return "★".repeat(n) + "☆".repeat(3 - n); }

// ---------- puzzle loading ----------
function localPuzzle() {
  if (state.mode === "daily") return getDailyPuzzle(state.date);
  if (state.mode === "endless") return getEndlessPuzzle(state.round, state.seed);
  return getCampaignPuzzle(state.levelId);
}

async function loadPuzzle() {
  let puzzle = null;
  const q = new URLSearchParams({ mode: state.mode });
  if (state.mode === "daily") q.set("date", state.date);
  if (state.mode === "endless") { q.set("round", String(state.round)); q.set("seed", state.seed); }
  if (state.mode === "campaign") q.set("id", String(state.levelId));
  try {
    const { status, data } = await api("/api/puzzle?" + q.toString());
    if (status === 200 && data.puzzle) puzzle = data.puzzle;
  } catch {}
  if (!puzzle) puzzle = localPuzzle();
  state.puzzle = puzzle;
  const L = lattice(puzzle.dots);
  state.marks = new Array(L.edgeCount).fill(0);
  state.history = [];
  state.marksUsed = 0;
  state.hints = 0;
  state.solved = false;
  state.submitted = false;
  state.shareCard = null;
  state.startedAt = performance.now();
  state.hover = -1;
  $("banner").hidden = true;
  $("btn-next-round").hidden = true;
  renderAll();
}

// ---------- geometry ----------
function geom() {
  const p = state.puzzle;
  const dots = p.dots;
  const W = canvas.width, H = canvas.height;
  const margin = Math.round(Math.min(W, H) * 0.15);
  const span = Math.min(W, H) - margin * 2;
  const step = span / (dots - 1);
  const ox = (W - span) / 2;
  const oy = (H - span) / 2;
  return { dots, step, ox, oy, W, H };
}
function dotPos(g, r, c) { return [g.ox + c * g.step, g.oy + r * g.step]; }

function edgeAt(x, y) {
  const L = lattice(state.puzzle.dots);
  const g = geom();
  let best = -1, bestD = g.step * 0.32;
  for (let e = 0; e < L.edgeCount; e++) {
    const [[r1, c1], [r2, c2]] = L.edgeEnds[e];
    const [x1, y1] = dotPos(g, r1, c1);
    const [x2, y2] = dotPos(g, r2, c2);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const d = Math.hypot(x - mx, y - my);
    // keep clear of pins so taps near a pin don't pick a random edge
    const pinD = Math.min(Math.hypot(x - x1, y - y1), Math.hypot(x - x2, y - y2));
    if (d < bestD && pinD > g.step * 0.16) { bestD = d; best = e; }
  }
  return best;
}

function canvasPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  return [(ev.clientX - rect.left) * (canvas.width / rect.width), (ev.clientY - rect.top) * (canvas.height / rect.height)];
}

// ---------- moves ----------
function pushHistory() {
  state.history.push({ marks: state.marks.slice(), marksUsed: state.marksUsed });
  if (state.history.length > 400) state.history.shift();
}

function toggleEdge(e) {
  if (state.solved || e < 0) return;
  pushHistory();
  const cur = state.marks[e];
  let next;
  if (state.pen === "line") next = cur === 1 ? 0 : 1;
  else next = cur === 2 ? 0 : 2;
  state.marks[e] = next;
  state.marksUsed++;
  penClick(next === 0 ? "erase" : next === 2 ? "cross" : "line");
  afterChange();
}

function undo() {
  const h = state.history.pop();
  if (!h) return;
  state.marks = h.marks;
  state.marksUsed = h.marksUsed;
  state.solved = false;
  state.submitted = false;
  $("banner").hidden = true;
  penClick("erase");
  renderAll();
}

function reset() {
  if (!state.puzzle) return;
  pushHistory();
  state.marks = state.marks.map(() => 0);
  state.solved = false;
  state.submitted = false;
  $("banner").hidden = true;
  penClick("erase");
  renderAll();
}

function hint() {
  if (state.solved || !state.puzzle) return;
  const sol = new Set(state.puzzle.solution);
  // First fix a wrong line, then draw a missing solution edge.
  let target = -1, kind = "";
  for (let e = 0; e < state.marks.length; e++) {
    if (state.marks[e] === 1 && !sol.has(e)) { target = e; kind = "wrong"; break; }
  }
  if (target < 0) {
    for (const e of state.puzzle.solution) {
      if (state.marks[e] !== 1) { target = e; kind = "missing"; break; }
    }
  }
  if (target < 0) return;
  pushHistory();
  state.marks[target] = kind === "wrong" ? 2 : 1;
  state.hints++;
  state.flash = { edge: target, until: performance.now() + 900 };
  penClick("line");
  afterChange();
  requestAnimationFrame(drawLoop);
}

function currentEval() {
  return evaluateMarks(state.puzzle, state.marks);
}

function afterChange() {
  const ev = currentEval();
  if (ev.solved && !state.solved) {
    state.solved = true;
    loopChime();
    submitSolve();
  }
  renderAll();
}

async function submitSolve() {
  if (state.submitted) return;
  state.submitted = true;
  const timeMs = Math.round(performance.now() - state.startedAt);
  const body = {
    expectedRevision: state.revision,
    mode: state.mode,
    marks: state.marks,
    marksUsed: state.marksUsed,
    hints: state.hints,
    timeMs
  };
  if (state.mode === "campaign") body.id = state.levelId;
  if (state.mode === "daily") body.date = state.date;
  if (state.mode === "endless") { body.round = state.round; body.seed = state.seed; }
  let scoring = scoreRun({ puzzle: state.puzzle, marksUsed: state.marksUsed, hints: state.hints, timeMs });
  try {
    let res = await api("/api/solve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409 && Number.isInteger(res.data.currentRevision)) {
      body.expectedRevision = res.data.currentRevision;
      res = await api("/api/solve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    }
    if (res.status === 200 && res.data.solved) {
      scoring = res.data.scoring || scoring;
      state.revision = res.data.revision ?? state.revision;
      if (res.data.shareCard) state.shareCard = res.data.shareCard;
      if (res.data.state) state.progress = res.data.state;
    }
  } catch {}
  if (state.mode === "daily" && !state.shareCard) {
    state.shareCard = buildDailyShareCard(state.date, state.puzzle, { marksUsed: state.marksUsed, hints: state.hints, stars: scoring.stars, streak: 0 });
  }
  state.lastScoring = scoring;
  const banner = $("banner");
  banner.hidden = false;
  banner.textContent = "CIRCUIT CLOSED · " + starText(scoring.stars) + " · SCORE " + scoring.score;
  if (state.mode === "endless") $("btn-next-round").hidden = false;
  $("revision-pill").textContent = "REV " + state.revision;
  renderAll();
}

// ---------- drawing ----------
function drawSheet() {
  const p = state.puzzle;
  if (!p) return;
  const L = lattice(p.dots);
  const g = geom();
  const W = g.W, H = g.H;
  ctx.clearRect(0, 0, W, H);
  // sheet
  ctx.fillStyle = "#0a2239";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(240,247,255,0.07)";
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 20) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
  for (let y = 0; y < H; y += 20) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }
  // border frame with corner ticks
  ctx.strokeStyle = "rgba(240,247,255,0.45)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(10.5, 10.5, W - 21, H - 21);
  ctx.strokeStyle = "rgba(240,247,255,0.2)";
  ctx.strokeRect(15.5, 15.5, W - 31, H - 31);
  ctx.fillStyle = "rgba(240,247,255,0.55)";
  ctx.font = "11px " + "Menlo, Consolas, monospace";
  ctx.textAlign = "left";
  ctx.fillText("LW / " + String(p.mode).toUpperCase() + " / " + p.dots + "×" + p.dots + " DOT LATTICE", 24, 32);
  ctx.textAlign = "right";
  ctx.fillText("REV " + state.revision + " · RULES-BASED GEN", W - 24, 32);

  const ev = currentEval();

  // guide edges (faint dashed potential edges)
  ctx.save();
  ctx.setLineDash([3, 6]);
  ctx.strokeStyle = "rgba(240,247,255,0.22)";
  ctx.lineWidth = 1.5;
  for (let e = 0; e < L.edgeCount; e++) {
    if (state.marks[e] !== 0) continue;
    const [[r1, c1], [r2, c2]] = L.edgeEnds[e];
    const [x1, y1] = dotPos(g, r1, c1);
    const [x2, y2] = dotPos(g, r2, c2);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  ctx.restore();

  // hover
  if (state.hover >= 0 && !state.solved) {
    const [[r1, c1], [r2, c2]] = L.edgeEnds[state.hover];
    const [x1, y1] = dotPos(g, r1, c1);
    const [x2, y2] = dotPos(g, r2, c2);
    ctx.strokeStyle = state.pen === "line" ? "rgba(56,232,255,0.45)" : "rgba(251,191,36,0.5)";
    ctx.lineWidth = Math.max(6, g.step * 0.12);
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  // clues
  const fs = Math.round(g.step * 0.4);
  ctx.font = "600 " + fs + "px Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let ci = 0; ci < p.clues.length; ci++) {
    const k = p.clues[ci];
    if (k === null) continue;
    const r = Math.floor(ci / L.n), c = ci % L.n;
    const x = g.ox + (c + 0.5) * g.step;
    const y = g.oy + (r + 0.5) * g.step;
    let st = ev.cellStatus[ci].status;
    // A 0 clue is trivially "met" on an untouched cell; only light it once every edge around it is decided.
    if (st === "ok" && k === 0 && !state.solved && L.cellEdges[ci].some((e) => state.marks[e] === 0)) st = "under";
    ctx.fillStyle = st === "ok" ? "#38e8ff" : st === "over" ? "#ff8a5c" : "#f0f7ff";
    ctx.fillText(String(k), x, y + 1);
  }

  // X marks
  for (let e = 0; e < L.edgeCount; e++) {
    if (state.marks[e] !== 2) continue;
    const [[r1, c1], [r2, c2]] = L.edgeEnds[e];
    const [x1, y1] = dotPos(g, r1, c1);
    const [x2, y2] = dotPos(g, r2, c2);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const s = Math.max(5, g.step * 0.09);
    ctx.strokeStyle = "rgba(240,247,255,0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx - s, my - s); ctx.lineTo(mx + s, my + s);
    ctx.moveTo(mx + s, my - s); ctx.lineTo(mx - s, my + s);
    ctx.stroke();
  }

  // loop lines
  ctx.save();
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(56,232,255,0.85)";
  ctx.shadowBlur = state.solved ? 22 : 12;
  ctx.strokeStyle = "#38e8ff";
  ctx.lineWidth = Math.max(4, g.step * 0.075);
  for (let e = 0; e < L.edgeCount; e++) {
    if (state.marks[e] !== 1) continue;
    const [[r1, c1], [r2, c2]] = L.edgeEnds[e];
    const [x1, y1] = dotPos(g, r1, c1);
    const [x2, y2] = dotPos(g, r2, c2);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  ctx.restore();

  // hint flash
  if (state.flash && performance.now() < state.flash.until) {
    const [[r1, c1], [r2, c2]] = L.edgeEnds[state.flash.edge];
    const [x1, y1] = dotPos(g, r1, c1);
    const [x2, y2] = dotPos(g, r2, c2);
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc((x1 + x2) / 2, (y1 + y2) / 2, g.step * 0.22, 0, Math.PI * 2); ctx.stroke();
  }

  // amber vertex pins
  const pr = Math.max(3.5, g.step * 0.065);
  for (let r = 0; r < g.dots; r++) {
    for (let c = 0; c < g.dots; c++) {
      const [x, y] = dotPos(g, r, c);
      ctx.beginPath();
      ctx.fillStyle = "#fbbf24";
      ctx.arc(x, y, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#0a2239";
      ctx.stroke();
    }
  }

  // dimension ticks along top
  ctx.fillStyle = "rgba(251,191,36,0.95)";
  ctx.font = "10px Menlo, Consolas, monospace";
  ctx.textBaseline = "alphabetic";
  for (let c = 0; c < g.dots; c++) {
    const [x] = dotPos(g, 0, c);
    ctx.textAlign = "center";
    ctx.fillText(String.fromCharCode(65 + c), x, g.oy - g.step * 0.28);
  }
}

let rafPending = false;
function drawLoop() {
  drawSheet();
  if (state.flash && performance.now() < state.flash.until && !rafPending) {
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; drawLoop(); });
  }
}

// ---------- panels ----------
function renderRail() {
  const list = $("level-list");
  list.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const st = starsFor("campaign:" + c.id);
    b.className = (state.mode === "campaign" && state.levelId === c.id ? "active " : "") + (st ? "done" : "");
    b.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="nm"></span><span class="stars">' + (st ? "★".repeat(st) : "") + "</span>";
    b.querySelector(".nm").textContent = c.name;
    b.setAttribute("aria-label", "Blueprint " + c.id + " " + c.name);
    b.addEventListener("click", () => { state.levelId = c.id; setMode("campaign", true); });
    li.appendChild(b);
    list.appendChild(li);
  }
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("daily-date").textContent = state.date + " UTC";
  const streak = state.progress?.streak?.currentStreak ?? 0;
  $("daily-streak").textContent = "STREAK " + streak;
  $("share-card").textContent = state.shareCard || "Close today's circuit to draft a share card.";
  $("endless-round").textContent = "LOOP " + String(state.round).padStart(2, "0");
}

function renderStats() {
  const p = state.puzzle;
  if (!p) return;
  const ev = currentEval();
  const clueTotal = p.clues.filter((k) => k !== null).length;
  const sat = p.clues.filter((k, i) => k !== null && ev.cellStatus[i].status === "ok").length;
  const lines = state.marks.filter((m) => m === 1).length;
  $("stat-grid").textContent = p.dots + "×" + p.dots;
  $("stat-clues").textContent = String(clueTotal);
  $("stat-edges").textContent = lines + " drawn";
  $("stat-sat").textContent = sat + "/" + clueTotal;
  $("stat-marks").textContent = String(state.marksUsed);
  $("stat-hints").textContent = String(state.hints);
  const sc = state.solved ? (state.lastScoring || scoreRun({ puzzle: p, marksUsed: state.marksUsed, hints: state.hints, timeMs: 0 })) : null;
  $("stat-stars").textContent = sc ? starText(sc.stars) : "☆☆☆";
  const best = state.mode === "campaign" ? starsFor("campaign:" + p.id) : 0;
  $("stat-best").textContent = best ? starText(best) : "—";
  $("move-readout").textContent = "EDGES " + lines + " · MARKS " + state.marksUsed;
  $("tb-sheet").textContent = "LW-" + (state.mode === "campaign" ? String(p.id).padStart(2, "0") : state.mode === "daily" ? "D" : "E" + String(state.round).padStart(2, "0"));
  $("tb-scale").textContent = p.dots + "×" + p.dots;
  $("tb-check").textContent = state.solved ? "CLOSED" : ev.loop ? "LOOP · CHECK CLUES" : "OPEN";
  const ll = $("loop-line");
  ll.textContent = state.solved ? "CIRCUIT CLOSED" : ev.loop ? "LOOP CLOSED · CLUES " + sat + "/" + clueTotal : "CIRCUIT OPEN · CLUES " + sat + "/" + clueTotal;
  ll.classList.toggle("closed", state.solved);

  if (state.mode === "campaign") {
    const spec = CAMPAIGN.find((c) => c.id === p.id);
    $("sheet-kicker").textContent = "BLUEPRINT " + String(p.id).padStart(2, "0");
    $("sheet-name").textContent = p.name;
    $("sheet-brief").textContent = spec ? spec.teaches : "";
  } else if (state.mode === "daily") {
    $("sheet-kicker").textContent = "DAILY CIRCUIT · " + state.date;
    $("sheet-name").textContent = "UTC Seed " + (dailySeed(state.date, "loopweave").seed >>> 0).toString(16).toUpperCase();
    $("sheet-brief").textContent = "One shared sheet per UTC day. Close it to draft a spoiler-free share card.";
  } else {
    $("sheet-kicker").textContent = "ENDLESS LOOP " + String(state.round).padStart(2, "0");
    $("sheet-name").textContent = p.name;
    $("sheet-brief").textContent = "Seeded generative sheet. Every loop is verified solvable and unique.";
  }
}

function renderAll() {
  renderRail();
  renderStats();
  drawSheet();
}

function setMode(mode, force) {
  if (state.mode === mode && !force) return;
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  loadPuzzle();
}

// ---------- events ----------
canvas.addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  const [x, y] = canvasPoint(ev);
  toggleEdge(edgeAt(x, y));
});
canvas.addEventListener("pointermove", (ev) => {
  if (ev.pointerType === "touch") return;
  const [x, y] = canvasPoint(ev);
  const e = edgeAt(x, y);
  if (e !== state.hover) { state.hover = e; drawSheet(); }
});
canvas.addEventListener("pointerleave", () => { state.hover = -1; drawSheet(); });
canvas.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  const [x, y] = canvasPoint(ev);
  const e = edgeAt(x, y);
  if (e < 0 || state.solved) return;
  pushHistory();
  state.marks[e] = state.marks[e] === 2 ? 0 : 2;
  state.marksUsed++;
  penClick("cross");
  afterChange();
});

function setPen(pen) {
  state.pen = pen;
  $("pen-line").classList.toggle("active", pen === "line");
  $("pen-cross").classList.toggle("active", pen === "cross");
  $("pen-line").setAttribute("aria-pressed", String(pen === "line"));
  $("pen-cross").setAttribute("aria-pressed", String(pen === "cross"));
}
$("pen-line").addEventListener("click", () => setPen("line"));
$("pen-cross").addEventListener("click", () => setPen("cross"));
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", reset);
$("btn-hint").addEventListener("click", hint);
$("btn-next-round").addEventListener("click", () => { state.round = Math.min(99, state.round + 1); loadPuzzle(); });
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("btn-share").addEventListener("click", async () => {
  if (!state.shareCard) return;
  try { await navigator.clipboard.writeText(state.shareCard); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY CIRCUIT CARD"; }, 1200); } catch {}
});
function syncMute() {
  const m = audio.isMuted();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
}
$("btn-mute").addEventListener("click", () => { audio.toggleMute(); syncMute(); });
window.addEventListener("keydown", (ev) => {
  if (ev.key === "x" || ev.key === "X") setPen(state.pen === "line" ? "cross" : "line");
  if (ev.key === "z" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); undo(); }
  if (ev.key === "h" || ev.key === "H") hint();
});

function fitCanvas() {
  const mobile = window.innerWidth <= 900;
  if (mobile) {
    canvas.width = 720; canvas.height = 720;
  } else {
    canvas.width = 720; canvas.height = 640;
  }
  drawSheet();
}
window.addEventListener("resize", fitCanvas);

// ---------- test hooks ----------
function orderLoop(p) {
  const L = lattice(p.dots);
  const remaining = new Set(p.solution);
  const first = p.solution[0];
  remaining.delete(first);
  const ordered = [first];
  let [, cur] = L.edgeVertices[first];
  while (remaining.size) {
    let next = -1;
    for (const e of remaining) {
      const [a, b] = L.edgeVertices[e];
      if (a === cur || b === cur) { next = e; cur = a === cur ? b : a; break; }
    }
    if (next < 0) break;
    remaining.delete(next);
    ordered.push(next);
  }
  return ordered;
}

window.__LOOPWEAVE__ = {
  state,
  loadPuzzle,
  setMode,
  drawPartial(count) {
    const sol = state.puzzle.solution;
    const ordered = orderLoop(state.puzzle);
    for (let i = 0; i < Math.min(count, ordered.length); i++) state.marks[ordered[i]] = 1;
    // sprinkle a few X marks for visual texture
    const solSet = new Set(sol);
    let placed = 0;
    for (let e = 0; e < state.marks.length && placed < 6; e += 5) {
      if (state.marks[e] === 0 && !solSet.has(e)) { state.marks[e] = 2; placed++; }
    }
    state.marksUsed = state.marks.filter((m) => m !== 0).length;
    renderAll();
  },
  solveWithHints(n) { for (let i = 0; i < n; i++) hint(); },
  evaluate: () => currentEval()
};
window.__FORGE_SMOKE__ = () => {
  const p = state.puzzle;
  if (!p) return { ok: false, reason: "no puzzle" };
  const marks = new Array(state.marks.length).fill(0);
  for (const e of p.solution) marks[e] = 1;
  const ev = evaluateMarks(p, marks);
  return { ok: ev.solved === true, dots: p.dots, loopEdges: p.solution.length, clues: p.clueCount };
};

syncMute();
fitCanvas();
refreshState().then(loadPuzzle);

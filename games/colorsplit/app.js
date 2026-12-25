import {
  CAMPAIGN,
  COLOR_INFO,
  DX,
  DY,
  INK,
  ROTATABLE,
  applyClicks,
  buildDailyShareCard,
  cloneTiles,
  getCampaignBoard,
  getDailyBoard,
  getEndlessBoard,
  portsOf,
  scoreRun,
  simulate,
  solutionClicks,
  utcDateKey
} from "./shared/ink.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "colorsplit_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const PAPER = "#f6f1e7";
const BLACK = "#141414";
const DRY = "#b9b1a1";

const state = {
  mode: "campaign",
  levelId: 1,
  date: utcDateKey(),
  round: 1,
  seed: "press",
  board: null,
  tiles: [],
  history: [],
  turns: 0,
  solved: false,
  hint: null,
  revision: 0,
  progress: null,
  startedAt: performance.now(),
  localStars: {},
  shareText: "",
  cursor: null,
  anim: null
};
try { state.localStars = JSON.parse(localStorage.getItem("colorsplit_stars") || "{}"); } catch { state.localStars = {}; }

// ---------- procedural sound ----------
function ctx() { audio.unlock(); return audio.isUnlocked() ? (window.__csctx ||= new (window.AudioContext || window.webkitAudioContext)()) : null; }
function valveClick() {
  if (audio.isMuted()) return;
  const c = ctx(); if (!c) return;
  const t = c.currentTime;
  // soft ink-valve click: short filtered noise tick + low body
  const len = Math.floor(c.sampleRate * 0.035);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource(); src.buffer = buf;
  const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1800; bp.Q.value = 1.2;
  const g = c.createGain(); g.gain.value = 0.35;
  src.connect(bp).connect(g).connect(c.destination); src.start(t);
  const o = c.createOscillator(); o.type = "triangle"; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.05);
  const og = c.createGain(); og.gain.setValueAtTime(0.18, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  o.connect(og).connect(c.destination); o.start(t); o.stop(t + 0.07);
}
function registerChord() {
  if (audio.isMuted()) return;
  const c = ctx(); if (!c) return;
  const t = c.currentTime;
  // crisp print-register chord: C6 E6 G6 B6 with fast attack
  [1046.5, 1318.5, 1568.0, 1975.5].forEach((f, i) => {
    const o = c.createOscillator(); o.type = i % 2 ? "triangle" : "sine"; o.frequency.value = f;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t + i * 0.035);
    g.gain.exponentialRampToValueAtTime(0.16, t + i * 0.035 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.035 + 0.55);
    o.connect(g).connect(c.destination); o.start(t + i * 0.035); o.stop(t + i * 0.035 + 0.6);
  });
}
function matchTick() {
  if (audio.isMuted()) return;
  const c = ctx(); if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator(); o.type = "square"; o.frequency.value = 1320;
  const g = c.createGain(); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.13);
}

// ---------- board loading ----------
function loadBoard() {
  if (state.mode === "daily") state.board = getDailyBoard(state.date);
  else if (state.mode === "endless") state.board = getEndlessBoard(state.round, state.seed);
  else state.board = getCampaignBoard(state.levelId);
  state.tiles = cloneTiles(state.board.tiles);
  state.history = [];
  state.turns = 0;
  state.solved = false;
  state.hint = null;
  state.startedAt = performance.now();
  $("banner").hidden = true;
  $("btn-next-round").hidden = true;
  updateMeta();
  render();
  updateHud();
}

function updateMeta() {
  const b = state.board;
  if (state.mode === "campaign") {
    $("sheet-kicker").textContent = "PRESS " + String(b.id).padStart(2, "0") + " · " + b.w + "×" + b.h;
    $("sheet-name").textContent = b.name;
  } else if (state.mode === "daily") {
    $("sheet-kicker").textContent = "DAILY PROOF · " + b.date;
    $("sheet-name").textContent = b.template;
    $("daily-date").textContent = "UTC " + b.date;
  } else {
    $("sheet-kicker").textContent = "PRINT RUN " + b.round;
    $("sheet-name").textContent = b.template;
    $("endless-round").textContent = "PRINT RUN " + b.round;
  }
  $("sheet-brief").textContent = b.teaches;
  renderLevelList();
}

function renderLevelList() {
  const ol = $("level-list");
  ol.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    const stars = state.localStars["campaign:" + c.id] || 0;
    btn.innerHTML = '<span class="no">' + String(c.id).padStart(2, "0") + '</span><span class="nm">' + c.name + '</span><span class="st">' + (stars ? "★".repeat(stars) : "") + "</span>";
    if (state.mode === "campaign" && c.id === state.levelId) btn.classList.add("current");
    btn.addEventListener("click", () => { state.levelId = c.id; if (state.mode !== "campaign") setMode("campaign"); else loadBoard(); });
    li.appendChild(btn);
    ol.appendChild(li);
  }
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  if (mode === "daily") $("share-card").textContent = state.shareText || "Match today's proof swatches to print a share card.";
  loadBoard();
}

// ---------- interaction ----------
function rotateTile(x, y) {
  if (state.solved) return;
  const t = state.tiles.find((q) => q.x === x && q.y === y);
  if (!t || !ROTATABLE.has(t.kind)) { valveClick(); return; }
  const before = simulate(state.board, state.tiles).matched;
  t.rot = (t.rot + 1) & 3;
  state.history.push({ x, y });
  state.turns++;
  state.hint = null;
  valveClick();
  afterChange(before);
}

function afterChange(beforeMatched) {
  const sim = simulate(state.board, state.tiles);
  if (sim.solved) {
    state.solved = true;
    registerChord();
    onSolved();
  } else if (sim.matched > beforeMatched) {
    matchTick();
    $("status-line").textContent = "SWATCH IN REGISTER · " + sim.matched + "/" + sim.total + " MATCHED";
  } else {
    $("status-line").textContent = "TAP A CHANNEL, SPLITTER OR MIXER TO ROTATE IT 90°";
  }
  render();
  updateHud();
}

function undo() {
  if (!state.history.length || state.solved) return;
  const c = state.history.pop();
  const t = state.tiles.find((q) => q.x === c.x && q.y === c.y);
  t.rot = (t.rot + 3) & 3;
  state.turns = Math.max(0, state.turns - 1);
  state.hint = null;
  valveClick();
  render(); updateHud();
}

function showHint() {
  if (state.solved) return;
  const sol = solutionClicks(state.board, state.tiles);
  if (!sol.length) return;
  const c = sol[0];
  const t = state.tiles.find((q) => q.x === c.x && q.y === c.y);
  state.hint = { x: c.x, y: c.y, turns: (t.sol - t.rot + 4) % 4 };
  $("status-line").textContent = "HINT · TURN THE MARKED TILE " + state.hint.turns + "× CLOCKWISE";
  render();
}

async function postJson(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

function nextBoard() {
  if (state.mode === "campaign" && state.levelId < CAMPAIGN.length) state.levelId++;
  if (state.mode === "endless") state.round++;
  loadBoard();
}

async function onSolved() {
  const b = state.board;
  const scoring = scoreRun(b, state.turns);
  const timeMs = Math.round(performance.now() - state.startedAt);
  let share = state.mode === "daily" ? buildDailyShareCard(b.date, b, state.turns) : null;
  try {
    const { res, data } = await postJson("/api/solve", {
      expectedRevision: state.revision,
      mode: state.mode,
      pressId: state.levelId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      clicks: state.history,
      timeMs
    });
    if (res.ok && data.authoritative) {
      state.revision = data.revision;
      if (data.state) state.progress = data.state;
      if (data.shareCard) share = data.shareCard;
    } else if (res.status === 409 && data.currentRevision !== undefined) {
      state.revision = data.currentRevision;
    }
  } catch {}
  state.localStars[b.key] = Math.max(state.localStars[b.key] || 0, scoring.stars);
  try { localStorage.setItem("colorsplit_stars", JSON.stringify(state.localStars)); } catch {}
  if (share) { $("share-card").textContent = share; state.shareText = share; }
  const banner = $("banner");
  let nextBtn = "";
  if (state.mode === "campaign" && state.levelId < CAMPAIGN.length) nextBtn = '<button type="button" class="tool" id="banner-next">NEXT PRESS</button>';
  if (state.mode === "endless") nextBtn = '<button type="button" class="tool" id="banner-next">NEXT PRINT RUN</button>';
  banner.innerHTML = "<h3>PROOF APPROVED</h3><p>" + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) + "</p><p>" + state.turns + " TURNS · PAR " + b.par + (state.turns <= b.par ? " · WITHIN PAR" : "") + "</p>" + nextBtn;
  banner.hidden = false;
  const nb = $("banner-next");
  if (nb) nb.addEventListener("click", nextBoard);
  if (state.mode === "endless") $("btn-next-round").hidden = false;
  $("status-line").textContent = "PROOF APPROVED IN " + state.turns + " TURNS";
  renderLevelList();
  updateHud();
}

// ---------- rendering ----------
const canvas = $("sheet");
const g = canvas.getContext("2d");

function layout() {
  const b = state.board;
  const W = canvas.width, H = canvas.height;
  const margin = 46;
  const cell = Math.floor(Math.min((W - margin * 2) / b.w, (H - margin * 2) / b.h));
  const ox = Math.round((W - cell * b.w) / 2);
  const oy = Math.round((H - cell * b.h) / 2);
  return { cell, ox, oy };
}

function cropMark(x, y, sx, sy) {
  g.strokeStyle = BLACK; g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(x + sx * 6, y); g.lineTo(x + sx * 26, y);
  g.moveTo(x, y + sy * 6); g.lineTo(x, y + sy * 26);
  g.stroke();
}

function drawSheetBase() {
  const W = canvas.width, H = canvas.height;
  g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
  // paper speckle
  g.fillStyle = "rgba(20,20,20,0.05)";
  for (let i = 0; i < 900; i++) {
    const x = (i * 97) % W, y = (i * 53 + (i * i) % 17) % H;
    g.fillRect(x, y, 1, 1);
  }
  cropMark(18, 18, 1, 1); cropMark(W - 18, 18, -1, 1); cropMark(18, H - 18, 1, -1); cropMark(W - 18, H - 18, -1, -1);
  // registration targets mid-edges
  for (const [x, y] of [[W / 2, 18], [W / 2, H - 18], [18, H / 2], [W - 18, H / 2]]) {
    g.strokeStyle = BLACK; g.lineWidth = 1;
    g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(x - 11, y); g.lineTo(x + 11, y); g.moveTo(x, y - 11); g.lineTo(x, y + 11); g.stroke();
  }
  // CMYK calibration bar bottom-left
  const cols = ["#00a8e8", "#e6007e", "#ffd100", "#141414"];
  cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(50 + i * 16, H - 24, 14, 8); });
  g.strokeStyle = BLACK; g.lineWidth = 1; g.strokeRect(49.5, H - 24.5, 65, 9);
  g.fillStyle = BLACK; g.font = "9px Menlo, monospace";
  g.fillText("COLORSPLIT · PROOF " + (state.board ? state.board.key.toUpperCase() : ""), 124, H - 17);
}

function inkColor(mask) { return mask ? COLOR_INFO[mask].hex : DRY; }

function center(t, L) { return [L.ox + t.x * L.cell + L.cell / 2, L.oy + t.y * L.cell + L.cell / 2]; }

function drawChannel(t, L, mask) {
  const [cx, cy] = center(t, L);
  const half = L.cell / 2;
  const p = portsOf(t);
  const w = Math.max(8, L.cell * 0.2);
  const col = inkColor(mask);
  const drawArm = (d, width, color) => {
    g.strokeStyle = color; g.lineWidth = width; g.lineCap = "butt";
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + DX[d] * half, cy + DY[d] * half); g.stroke();
  };
  // ink body with a slight misregistered offset like a riso pass
  if (mask) {
    g.save(); g.globalAlpha = 0.35; g.translate(1.5, 1.5);
    for (const d of [...p.inputs, ...p.outputs]) drawArm(d, w, col);
    g.restore();
  }
  for (const d of [...p.inputs, ...p.outputs]) drawArm(d, w + 3, BLACK);
  for (const d of [...p.inputs, ...p.outputs]) drawArm(d, w, mask ? col : "#e9e2d3");
  // flow arrow on each output
  for (const d of p.outputs) {
    const ax = cx + DX[d] * half * 0.62, ay = cy + DY[d] * half * 0.62;
    const s = Math.max(6, L.cell * 0.13);
    g.fillStyle = BLACK;
    g.beginPath();
    g.moveTo(ax + DX[d] * s, ay + DY[d] * s);
    g.lineTo(ax - DX[d] * s * 0.6 + DY[d] * s * 0.8, ay - DY[d] * s * 0.6 + DX[d] * s * 0.8);
    g.lineTo(ax - DX[d] * s * 0.6 - DY[d] * s * 0.8, ay - DY[d] * s * 0.6 - DX[d] * s * 0.8);
    g.closePath(); g.fill();
  }
}

function drawTile(t, L, sim) {
  const [cx, cy] = center(t, L);
  const cell = L.cell;
  const mask = t.kind === "nozzle" ? INK[t.ink] : sim.recv.get(t.x + "," + t.y);
  // tile plate
  g.fillStyle = "rgba(255,255,255,0.35)";
  g.fillRect(L.ox + t.x * cell + 2, L.oy + t.y * cell + 2, cell - 4, cell - 4);
  g.strokeStyle = "rgba(20,20,20,0.18)"; g.lineWidth = 1;
  g.strokeRect(L.ox + t.x * cell + 2.5, L.oy + t.y * cell + 2.5, cell - 5, cell - 5);

  if (t.kind === "nozzle") {
    const p = portsOf(t);
    const d = p.outputs[0];
    const col = COLOR_INFO[INK[t.ink]].hex;
    g.strokeStyle = BLACK; g.lineWidth = Math.max(8, cell * 0.2) + 3;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + DX[d] * cell / 2, cy + DY[d] * cell / 2); g.stroke();
    g.strokeStyle = col; g.lineWidth = Math.max(8, cell * 0.2);
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + DX[d] * cell / 2, cy + DY[d] * cell / 2); g.stroke();
    // ink drum
    const r = cell * 0.3;
    g.fillStyle = col; g.beginPath(); g.arc(cx + 1.5, cy + 1.5, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = col; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = BLACK; g.lineWidth = 2; g.stroke();
    g.fillStyle = t.ink === "Y" ? BLACK : "#fffdf7";
    g.font = "bold " + Math.round(cell * 0.3) + "px Menlo, monospace";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(t.ink, cx, cy + 1);
    return;
  }

  if (t.kind === "swatch") {
    const p = portsOf(t);
    const d = p.inputs[0];
    const got = mask || 0;
    const sw = sim.swatches.find((s) => s.x === t.x && s.y === t.y);
    // feed pipe
    g.strokeStyle = BLACK; g.lineWidth = Math.max(8, cell * 0.2) + 3;
    g.beginPath(); g.moveTo(cx + DX[d] * cell / 2, cy + DY[d] * cell / 2); g.lineTo(cx, cy); g.stroke();
    g.strokeStyle = got ? inkColor(got) : "#e9e2d3"; g.lineWidth = Math.max(8, cell * 0.2);
    g.beginPath(); g.moveTo(cx + DX[d] * cell / 2, cy + DY[d] * cell / 2); g.lineTo(cx, cy); g.stroke();
    const s = cell * 0.7;
    // target ring
    g.fillStyle = COLOR_INFO[t.target].hex;
    g.fillRect(cx - s / 2 + 2, cy - s / 2 + 2, s, s);
    g.fillStyle = got ? inkColor(got) : "#fffdf7";
    g.fillRect(cx - s / 2, cy - s / 2, s, s);
    g.lineWidth = sw && sw.match ? 3.5 : 2;
    g.strokeStyle = BLACK; g.strokeRect(cx - s / 2, cy - s / 2, s, s);
    g.fillStyle = !got || got === 4 ? BLACK : (got === 7 ? "#f6f1e7" : BLACK);
    if (got === 3 || got === 2) g.fillStyle = "#fffdf7";
    g.font = "bold " + Math.round(cell * 0.26) + "px Menlo, monospace";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(got ? COLOR_INFO[got].code : "?", cx, cy + 1);
    // target label tag
    // target tab pinned to the tile's top-left corner, clear of the printed swatch
    const tx = L.ox + t.x * cell, ty = L.oy + t.y * cell;
    const tw = cell * 0.34, th = cell * 0.2;
    g.fillStyle = COLOR_INFO[t.target].hex;
    g.fillRect(tx + 3, ty + 3, tw, th);
    g.strokeStyle = BLACK; g.lineWidth = 1.2; g.strokeRect(tx + 3, ty + 3, tw, th);
    g.fillStyle = t.target === 3 || t.target === 7 || t.target === 2 ? "#fffdf7" : BLACK;
    g.font = "bold " + Math.round(cell * 0.13) + "px Menlo, monospace";
    g.fillText(COLOR_INFO[t.target].code, tx + 3 + tw / 2, ty + 3 + th / 2 + 0.5);
    if (sw && sw.match) {
      g.strokeStyle = "#1f9a55"; g.lineWidth = 3;
      g.beginPath(); g.arc(cx + s / 2, cy + s / 2, cell * 0.11, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#1f9a55"; g.font = "bold " + Math.round(cell * 0.16) + "px Menlo, monospace"; g.fillText("✓", cx + s / 2, cy + s / 2 + 1);
    }
    return;
  }

  drawChannel(t, L, mask);

  // device markers
  if (t.kind === "splitter") {
    g.fillStyle = PAPER; g.beginPath(); g.arc(cx, cy, cell * 0.13, 0, Math.PI * 2); g.fill();
    g.strokeStyle = BLACK; g.lineWidth = 2; g.stroke();
    g.fillStyle = BLACK;
    g.fillRect(cx - cell * 0.06, cy - 1, cell * 0.12, 2);
  } else if (t.kind === "mixer") {
    const r = cell * 0.15;
    g.globalAlpha = 0.9;
    g.fillStyle = "#00a8e8"; g.beginPath(); g.arc(cx - r * 0.5, cy, r * 0.7, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#e6007e"; g.beginPath(); g.arc(cx + r * 0.5, cy, r * 0.7, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = BLACK; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r * 1.25, 0, Math.PI * 2); g.stroke();
  } else if (ROTATABLE.has(t.kind)) {
    g.fillStyle = BLACK; g.beginPath(); g.arc(cx, cy, Math.max(2, cell * 0.035), 0, Math.PI * 2); g.fill();
  }
}

function render() {
  if (!state.board) return;
  const b = state.board;
  const L = layout();
  drawSheetBase();
  // grid guides
  g.strokeStyle = "rgba(20,20,20,0.10)"; g.lineWidth = 1;
  for (let x = 0; x <= b.w; x++) { g.beginPath(); g.moveTo(L.ox + x * L.cell + 0.5, L.oy); g.lineTo(L.ox + x * L.cell + 0.5, L.oy + b.h * L.cell); g.stroke(); }
  for (let y = 0; y <= b.h; y++) { g.beginPath(); g.moveTo(L.ox, L.oy + y * L.cell + 0.5); g.lineTo(L.ox + b.w * L.cell, L.oy + y * L.cell + 0.5); g.stroke(); }
  const sim = simulate(b, state.tiles);
  for (const t of state.tiles) drawTile(t, L, sim);
  if (state.hint) {
    const x = L.ox + state.hint.x * L.cell, y = L.oy + state.hint.y * L.cell;
    g.strokeStyle = "#e6007e"; g.lineWidth = 3; g.setLineDash([6, 4]);
    g.strokeRect(x + 3, y + 3, L.cell - 6, L.cell - 6);
    g.setLineDash([]);
  }
  if (state.cursor) {
    const x = L.ox + state.cursor.x * L.cell, y = L.oy + state.cursor.y * L.cell;
    g.strokeStyle = "#00a8e8"; g.lineWidth = 2;
    g.strokeRect(x + 5, y + 5, L.cell - 10, L.cell - 10);
  }
  state.lastSim = sim;
}

function renderSwatches() {
  const sim = state.lastSim || simulate(state.board, state.tiles);
  const box = $("swatch-list");
  box.innerHTML = "";
  for (const s of sim.swatches) {
    const row = document.createElement("div");
    row.className = "swatch-row" + (s.match ? " ok" : "");
    row.innerHTML = '<span class="chip" style="background:' + COLOR_INFO[s.target].hex + '" title="Target"></span>' +
      '<span class="lbl">TARGET ' + COLOR_INFO[s.target].code + '<br>NOW ' + (s.got ? COLOR_INFO[s.got].code : "—") + "</span>" +
      '<span class="chip now" style="background:' + (s.got ? COLOR_INFO[s.got].hex : "#fffdf7") + '" title="Current"></span>';
    box.appendChild(row);
  }
  return sim;
}

function updateHud() {
  const b = state.board;
  const sim = renderSwatches();
  const scoring = scoreRun(b, state.turns);
  $("stat-turns").textContent = String(state.turns);
  $("stat-par").textContent = String(b.par);
  $("stat-matched").textContent = sim.matched + "/" + sim.total;
  $("stat-stars").textContent = state.solved ? "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) : "☆☆☆";
  const best = state.localStars[b.key];
  $("stat-best").textContent = best ? "★".repeat(best) : "—";
  $("turn-readout").textContent = "TURNS " + state.turns + " / PAR " + b.par;
  $("proof-line").textContent = state.solved ? "PROOF APPROVED" : sim.matched + " OF " + sim.total + " SWATCHES IN REGISTER";
  $("btn-undo").disabled = !state.history.length || state.solved;
}

// ---------- events ----------
function cellFromEvent(ev) {
  const rect = canvas.getBoundingClientRect();
  const px = (ev.clientX - rect.left) * (canvas.width / rect.width);
  const py = (ev.clientY - rect.top) * (canvas.height / rect.height);
  const L = layout();
  const x = Math.floor((px - L.ox) / L.cell);
  const y = Math.floor((py - L.oy) / L.cell);
  if (x < 0 || y < 0 || x >= state.board.w || y >= state.board.h) return null;
  return { x, y };
}
canvas.addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  const c = cellFromEvent(ev);
  if (c) rotateTile(c.x, c.y);
});
window.addEventListener("keydown", (ev) => {
  const b = state.board;
  if (!state.cursor) state.cursor = { x: 0, y: 0 };
  if (ev.key === "ArrowLeft") state.cursor.x = Math.max(0, state.cursor.x - 1);
  else if (ev.key === "ArrowRight") state.cursor.x = Math.min(b.w - 1, state.cursor.x + 1);
  else if (ev.key === "ArrowUp") state.cursor.y = Math.max(0, state.cursor.y - 1);
  else if (ev.key === "ArrowDown") state.cursor.y = Math.min(b.h - 1, state.cursor.y + 1);
  else if (ev.key === " " || ev.key === "Enter") { ev.preventDefault(); rotateTile(state.cursor.x, state.cursor.y); return; }
  else if (ev.key === "u" || ev.key === "U") { undo(); return; }
  else if (ev.key === "h" || ev.key === "H") { showHint(); return; }
  else return;
  ev.preventDefault();
  render();
});
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", () => loadBoard());
$("btn-hint").addEventListener("click", showHint);
$("btn-next-round").addEventListener("click", nextBoard);
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY PROOF CARD"; }, 1200); } catch {}
});
window.addEventListener("resize", () => render());

async function boot() {
  try {
    const res = await fetch("/api/state");
    if (res.ok) {
      const data = await res.json();
      if (typeof data.revision === "number") state.revision = data.revision;
      state.progress = data;
      if (Array.isArray(data.levels)) for (const l of data.levels) state.localStars[l.levelId] = Math.max(state.localStars[l.levelId] || 0, l.stars || 0);
    }
  } catch {}
  if (audio.isMuted()) {
    $("btn-mute").textContent = "SOUND OFF";
    $("btn-mute").setAttribute("aria-pressed", "true");
  }
  setMode("campaign");
}

window.__COLORSPLIT__ = {
  state,
  setMode,
  loadBoard,
  rotateTile,
  undo,
  showHint,
  nextBoard,
  solveWithSolution() {
    const sol = solutionClicks(state.board, state.tiles);
    state.tiles = applyClicks(state.board, state.tiles, sol);
    state.history.push(...sol);
    state.turns += sol.length;
    if (simulate(state.board, state.tiles).solved) { state.solved = true; onSolved(); }
    render(); updateHud();
  },
  applySolutionSteps(k) {
    const sol = solutionClicks(state.board, state.tiles).slice(0, k);
    state.tiles = applyClicks(state.board, state.tiles, sol);
    state.history.push(...sol);
    state.turns += sol.length;
    render(); updateHud();
  }
};

window.__FORGE_SMOKE__ = () => {
  const b = getCampaignBoard(3);
  const ok = simulate(b, applyClicks(b, b.tiles, solutionClicks(b))).solved;
  return { ok, mode: state.mode, tiles: state.tiles.length, matched: state.lastSim ? state.lastSim.matched : 0 };
};

boot();

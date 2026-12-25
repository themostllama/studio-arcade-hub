import {
  CAMPAIGN,
  bounds,
  buildShareCard,
  evaluatePlacements,
  getCampaignFloorplan,
  getDailyFloorplan,
  getEndlessFloorplan,
  orient,
  scoreFloorplan,
  solutionPlacements,
  utcDateKey
} from "./shared/tiles.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const board = $("board");
const ctx = board.getContext("2d");
const audio = createAudioEngine({ storageKey: "tileforge_muted", masterGain: 0.6 });
audio.attachAutoUnlock();

const FINISH = {
  travertine: { base: "#e6dfd3", chip: ["#c9bfae", "#b3a894", "#d4a24c", "#8f8577"] },
  sienna: { base: "#c85a32", chip: ["#e6dfd3", "#8e3a1f", "#d4a24c", "#e08a62"] },
  teal: { base: "#1d6b6e", chip: ["#e6dfd3", "#d4a24c", "#13484a", "#4f9a9b"] },
  brass: { base: "#c79a4a", chip: ["#e6dfd3", "#8c6a2f", "#f0d79a", "#c85a32"] },
  limestone: { base: "#cfc6b4", chip: ["#a89d8a", "#e6dfd3", "#1d6b6e", "#7d7466"] },
  umber: { base: "#8a5e44", chip: ["#e6dfd3", "#d4a24c", "#4a3022", "#c85a32"] }
};

const state = {
  mode: "campaign",
  floorId: 1,
  round: 1,
  seed: "blueprint",
  date: utcDateKey(),
  fp: null,
  pieces: new Map(), // id -> { rot, flip, placed: [[x,y]] | null }
  selected: null,
  history: [],
  moves: 0,
  hints: 0,
  mistakes: 0,
  hintCells: null,
  startedAt: performance.now(),
  elapsedMs: 0,
  solved: false,
  scoring: null,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0 },
  localStars: {},
  shareText: "",
  endlessCleared: 0,
  drag: null,
  layout: null,
  settle: new Map()
};

// ------------------------------------------------------------ persistence
function loadLocal() {
  try { state.localStars = JSON.parse(localStorage.getItem("tileforge_stars") || "{}") || {}; } catch { state.localStars = {}; }
  try { state.endlessCleared = Number(localStorage.getItem("tileforge_endless") || 0) || 0; } catch { state.endlessCleared = 0; }
}
function saveLocalStars(key, stars) {
  state.localStars[key] = Math.max(state.localStars[key] || 0, stars);
  try { localStorage.setItem("tileforge_stars", JSON.stringify(state.localStars)); } catch {}
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function loadProgress() {
  try {
    const { data } = await api("/api/bootstrap");
    const rev = typeof data.revision === "number" ? data.revision : data.globalRevision;
    if (typeof rev === "number") state.revision = rev;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (typeof data.streak === "number") state.progress.streak = data.streak;
  } catch {}
  $("revision-pill").textContent = "REV " + state.revision;
}

function starsFor(key) {
  const lvl = state.progress.levels.find((l) => l.levelId === key);
  return Math.max(lvl ? lvl.stars : 0, state.localStars[key] || 0);
}
function currentKey() {
  if (state.mode === "daily") return "daily:" + state.date;
  if (state.mode === "endless") return "endless:" + state.round;
  return "campaign:" + state.floorId;
}

// ------------------------------------------------------------ audio (procedural stone + brass)
function noiseBurst(duration, freq, q, gain, type = "bandpass") {
  if (audio.isMuted()) return;
  const c = audio.context || null;
  void c;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!noiseBurst.ctx) noiseBurst.ctx = new AC();
  const ac = noiseBurst.ctx;
  if (ac.state === "suspended") ac.resume().catch(() => {});
  const len = Math.floor(ac.sampleRate * duration);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const f = ac.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(ac.destination);
  src.start();
}
function sfxClack() {
  // stone-slab placement: low stone knock + short grit
  noiseBurst(0.09, 420, 1.2, 0.9, "lowpass");
  noiseBurst(0.05, 1800, 3, 0.25, "bandpass");
  audio.play("hardware-click", { pitchShift: 0.55 });
}
function sfxTick() { audio.play("hardware-click", { pitchShift: 1.6 }); noiseBurst(0.025, 3200, 4, 0.18); }
function sfxReject() { audio.play("alarm-buzz", { pitchShift: 0.7 }); }
function sfxLift() { noiseBurst(0.06, 900, 1.5, 0.35, "bandpass"); }
function sfxChime() {
  // brass chime: stacked inharmonic partials
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    setTimeout(() => audio.play("synth-chime", { pitchShift: f / 523.25 }), i * 110);
  });
}

// ------------------------------------------------------------ floorplan lifecycle
function floorplanForMode() {
  if (state.mode === "daily") return getDailyFloorplan(state.date);
  if (state.mode === "endless") return getEndlessFloorplan(state.round, state.seed);
  return getCampaignFloorplan(state.floorId);
}

function loadFloorplan() {
  state.fp = floorplanForMode();
  state.pieces = new Map();
  for (const p of state.fp.pieces) state.pieces.set(p.id, { rot: 0, flip: false, placed: null });
  state.selected = state.fp.pieces[0]?.id || null;
  state.history = [];
  state.moves = 0;
  state.hints = 0;
  state.mistakes = 0;
  state.hintCells = null;
  state.solved = false;
  state.scoring = null;
  state.startedAt = performance.now();
  state.elapsedMs = 0;
  state.settle.clear();
  $("banner").hidden = true;
  renderMeta();
  renderFloorList();
  renderTray();
  updateStats();
  setStatus(isTouch() ? "DRAG SLABS ONTO THE FLOORPLAN · ROTATE / MIRROR BUTTONS" : "DRAG SLABS ONTO THE FLOORPLAN · R ROTATE · F MIRROR");
}

function snapshot() {
  const snap = [];
  for (const [id, p] of state.pieces) snap.push([id, { rot: p.rot, flip: p.flip, placed: p.placed ? p.placed.map((c) => c.slice()) : null }]);
  state.history.push(snap);
  if (state.history.length > 60) state.history.shift();
}

function pieceCells(id) {
  const def = state.fp.pieces.find((p) => p.id === id);
  const st = state.pieces.get(id);
  return orient(def.cells, st.rot, st.flip);
}

function occupancy(exceptId = null) {
  const occ = new Map();
  for (const [id, p] of state.pieces) {
    if (!p.placed || id === exceptId) continue;
    for (const [x, y] of p.placed) occ.set(x + "," + y, id);
  }
  return occ;
}

function canPlace(id, cells) {
  const sil = new Set(state.fp.silhouette.map(([x, y]) => x + "," + y));
  const occ = occupancy(id);
  return cells.every(([x, y]) => sil.has(x + "," + y) && !occ.has(x + "," + y));
}

function placePiece(id, cells) {
  if (state.solved) return false;
  if (!canPlace(id, cells)) {
    state.mistakes++;
    sfxReject();
    setStatus("SLAB DOESN'T SEAT THERE");
    return false;
  }
  snapshot();
  const st = state.pieces.get(id);
  st.placed = cells.map(([x, y]) => [x, y]);
  state.moves++;
  state.hintCells = null;
  state.settle.set(id, performance.now());
  sfxClack();
  state.selected = nextUnlaid(id);
  renderTray();
  updateStats();
  checkSolved();
  return true;
}

function nextUnlaid(after) {
  const ids = state.fp.pieces.map((p) => p.id);
  const start = ids.indexOf(after);
  for (let i = 1; i <= ids.length; i++) {
    const id = ids[(start + i) % ids.length];
    if (!state.pieces.get(id).placed) return id;
  }
  return null;
}

function liftPiece(id) {
  const st = state.pieces.get(id);
  if (!st || !st.placed || state.solved) return;
  snapshot();
  st.placed = null;
  state.moves++;
  sfxLift();
  state.selected = id;
  renderTray();
  updateStats();
}

function rotateSelected() {
  const id = state.selected;
  if (!id || state.solved) return;
  const st = state.pieces.get(id);
  if (st.placed) { setStatus("LIFT THE SLAB BEFORE ROTATING"); return; }
  st.rot = (st.rot + 1) % 4;
  sfxTick();
  renderTray();
}
function flipSelected() {
  const id = state.selected;
  if (!id || state.solved) return;
  const st = state.pieces.get(id);
  if (st.placed) { setStatus("LIFT THE SLAB BEFORE MIRRORING"); return; }
  st.flip = !st.flip;
  sfxTick();
  renderTray();
}
function undo() {
  if (state.solved || !state.history.length) return;
  const snap = state.history.pop();
  for (const [id, p] of snap) state.pieces.set(id, p);
  sfxLift();
  renderTray();
  updateStats();
}
function hint() {
  if (state.solved) return;
  // Find a solution slab whose piece is unlaid or misplaced; lay it correctly.
  const sol = state.fp.solution;
  for (const s of sol) {
    const st = state.pieces.get(s.pieceId);
    const same = st.placed && st.placed.length === s.cells.length && s.cells.every(([x, y]) => st.placed.some(([a, b]) => a === x && b === y));
    if (same) continue;
    // remove any laid piece overlapping target cells
    snapshot();
    const target = new Set(s.cells.map(([x, y]) => x + "," + y));
    for (const [id, p] of state.pieces) {
      if (p.placed && (id === s.pieceId || p.placed.some(([x, y]) => target.has(x + "," + y)))) p.placed = null;
    }
    st.placed = s.cells.map(([x, y]) => [x, y]);
    state.hints++;
    state.moves++;
    state.settle.set(s.pieceId, performance.now());
    sfxClack();
    state.selected = nextUnlaid(s.pieceId);
    setStatus("HINT LAID SLAB " + s.pieceId + " · 3★ NEEDS NO HINTS");
    renderTray();
    updateStats();
    checkSolved();
    return;
  }
}

function currentPlacements() {
  const out = [];
  for (const [id, p] of state.pieces) if (p.placed) out.push({ pieceId: id, cells: p.placed });
  return out;
}

async function checkSolved() {
  const placements = currentPlacements();
  const ev = evaluatePlacements(state.fp, placements);
  if (!ev.solved) {
    const laid = placements.length;
    setStatus(laid + "/" + state.fp.pieceCount + " SLABS LAID · " + (ev.total - ev.covered) + " RECESS CELLS OPEN");
    return;
  }
  state.solved = true;
  state.elapsedMs = performance.now() - state.startedAt;
  const local = scoreFloorplan(state.fp, { timeMs: state.elapsedMs, moves: state.moves, hints: state.hints, mistakes: state.mistakes });
  state.scoring = local;
  sfxChime();
  saveLocalStars(currentKey(), local.stars);
  let share = state.mode === "daily" ? buildShareCard(state.fp, local, state.progress.streak) : "";
  try {
    const body = {
      expectedRevision: state.revision,
      mode: state.mode,
      id: state.floorId,
      floorplanId: state.floorId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      placements,
      timeMs: Math.round(state.elapsedMs),
      moves: state.moves,
      hints: state.hints,
      mistakes: state.mistakes
    };
    let { res, data } = await api("/api/floorplan/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409 && typeof data.currentRevision === "number") {
      body.expectedRevision = data.currentRevision;
      ({ res, data } = await api("/api/floorplan/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    }
    if (data && typeof data.revision === "number") state.revision = data.revision;
    if (data && data.state) {
      if (Array.isArray(data.state.levels)) state.progress.levels = data.state.levels;
      if (Array.isArray(data.state.dailyRuns)) state.progress.dailyRuns = data.state.dailyRuns;
      if (typeof data.state.streak === "number") state.progress.streak = data.state.streak;
    }
    if (data && data.scoring) state.scoring = data.scoring;
    if (data && typeof data.shareCard === "string") share = data.shareCard;
  } catch {}
  if (state.mode === "endless") {
    state.endlessCleared = Math.max(state.endlessCleared, state.round);
    try { localStorage.setItem("tileforge_endless", String(state.endlessCleared)); } catch {}
  }
  state.shareText = share;
  $("revision-pill").textContent = "REV " + state.revision;
  showBanner(share);
  renderFloorList();
  renderMeta();
  updateStats();
  setStatus("FLOORPLAN COMPLETE");
}

function fmt(sec) {
  sec = Math.max(0, Math.floor(sec));
  return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
}

function showBanner(share) {
  const sc = state.scoring;
  const b = $("banner");
  const nextLabel = state.mode === "campaign" ? (state.floorId < CAMPAIGN.length ? "NEXT FLOORPLAN" : "REPLAY") : state.mode === "endless" ? "NEXT BLUEPRINT" : "REPLAY";
  b.innerHTML = "";
  const h = document.createElement("h3");
  h.textContent = "FLOORPLAN COMPLETE";
  const st = document.createElement("div");
  st.className = "stars";
  st.textContent = "★".repeat(sc.stars) + "☆".repeat(3 - sc.stars);
  const p = document.createElement("p");
  p.textContent = "TIME " + fmt(sc.timeSec) + " · PAR " + fmt(state.fp.parTimeSec) + " · MOVES " + state.moves + " · SCORE " + sc.score;
  b.append(h, st, p);
  if (share) {
    const pre = document.createElement("p");
    pre.textContent = "SHARE CARD READY";
    b.append(pre);
  }
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = nextLabel;
  btn.addEventListener("click", () => {
    if (state.mode === "campaign" && state.floorId < CAMPAIGN.length) state.floorId++;
    else if (state.mode === "endless") state.round++;
    loadFloorplan();
  });
  b.append(btn);
  b.hidden = false;
}

// ------------------------------------------------------------ rendering
function renderMeta() {
  const fp = state.fp;
  $("floor-name").textContent = fp.name;
  $("floor-brief").textContent = fp.brief || "";
  const styleName = fp.style.replace("-", " ").toUpperCase();
  $("floor-kicker").textContent = (state.mode === "campaign" ? "FLOORPLAN " + String(fp.id).padStart(2, "0") : state.mode === "daily" ? "DAILY · " + fp.date : "ENDLESS · " + String(fp.round).padStart(2, "0")) + " · " + fp.size + "×" + fp.size + " · " + styleName;
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("campaign-panel").hidden = state.mode !== "campaign";
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date + " UTC";
    const run = state.progress.dailyRuns.find((d) => d.dateStr === state.date);
    $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0) + (run && run.completed ? " · CLEARED" : "");
    $("share-card").textContent = state.shareText || (run && run.shareGrid) || "Finish today's mosaic to mint a share card.";
  }
  if (state.mode === "endless") {
    $("endless-round").textContent = "BLUEPRINT " + String(state.round).padStart(2, "0");
    $("endless-cleared").textContent = "CLEARED " + state.endlessCleared;
  }
  $("tray-count").textContent = fp.pieceCount + " SLABS";
}

function renderFloorList() {
  const list = $("floor-list");
  list.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = c.id === state.floorId ? "active" : "";
    const s = starsFor("campaign:" + c.id);
    b.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="nm"></span><span class="st">' + "★".repeat(s) + "☆".repeat(3 - s) + "</span>";
    b.querySelector(".nm").textContent = c.name;
    b.setAttribute("aria-label", "Floorplan " + c.id + " " + c.name);
    b.addEventListener("click", () => { state.floorId = c.id; loadFloorplan(); });
    li.append(b);
    list.append(li);
  }
}

function drawPieceOn(c, cells, finish, cell, ox, oy, opts = {}) {
  const f = FINISH[finish] || FINISH.travertine;
  const set = new Set(cells.map(([x, y]) => x + "," + y));
  for (const [x, y] of cells) {
    const px = ox + x * cell;
    const py = oy + y * cell;
    c.fillStyle = f.base;
    c.fillRect(px, py, cell + 0.5, cell + 0.5);
    // terrazzo aggregate chips, deterministic per cell
    let seed = ((x + 7) * 73856093) ^ ((y + 3) * 19349663) ^ (finish.length * 83492791);
    const rnd = () => { seed = (Math.imul(seed ^ (seed >>> 13), 0x5bd1e995) >>> 0); return seed / 4294967296; };
    const chips = Math.max(3, Math.floor(cell / 7));
    for (let i = 0; i < chips; i++) {
      const cx = px + 3 + rnd() * (cell - 6);
      const cy = py + 3 + rnd() * (cell - 6);
      const r = 1 + rnd() * Math.max(1.2, cell / 16);
      c.fillStyle = f.chip[Math.floor(rnd() * f.chip.length)];
      c.beginPath();
      c.moveTo(cx, cy - r);
      c.lineTo(cx + r * 0.9, cy + r * 0.3);
      c.lineTo(cx - r * 0.4, cy + r);
      c.closePath();
      c.fill();
    }
    // subtle top-left bevel
    c.fillStyle = "rgba(255,255,255,.10)";
    c.fillRect(px, py, cell, 1.5);
  }
  // brass inlay outline around the slab union
  c.strokeStyle = opts.outline || "#d4a24c";
  c.lineWidth = opts.lineWidth || Math.max(1.2, cell / 22);
  c.beginPath();
  for (const [x, y] of cells) {
    const px = ox + x * cell;
    const py = oy + y * cell;
    if (!set.has(x + "," + (y - 1))) { c.moveTo(px, py); c.lineTo(px + cell, py); }
    if (!set.has(x + "," + (y + 1))) { c.moveTo(px, py + cell); c.lineTo(px + cell, py + cell); }
    if (!set.has((x - 1) + "," + y)) { c.moveTo(px, py); c.lineTo(px, py + cell); }
    if (!set.has((x + 1) + "," + y)) { c.moveTo(px + cell, py); c.lineTo(px + cell, py + cell); }
  }
  c.stroke();
}

function renderTray() {
  const tray = $("tray");
  tray.innerHTML = "";
  for (const def of state.fp.pieces) {
    const st = state.pieces.get(def.id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "piece" + (state.selected === def.id ? " selected" : "") + (st.placed ? " laid" : "");
    btn.dataset.id = def.id;
    btn.setAttribute("aria-label", "Slab " + def.id + " " + def.shape);
    const cv = document.createElement("canvas");
    cv.width = 124;
    cv.height = 124;
    const c = cv.getContext("2d");
    const cells = orient(def.cells, st.rot, st.flip);
    const b = bounds(cells);
    const cell = Math.min(26, Math.floor(104 / Math.max(b.w, b.h)));
    drawPieceOn(c, cells, def.finish, cell, (124 - b.w * cell) / 2, (124 - b.h * cell) / 2);
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = def.shape;
    btn.append(cv, tag);
    btn.addEventListener("pointerdown", (ev) => onTrayPointerDown(ev, def.id));
    tray.append(btn);
  }
}

function resizeBoard() {
  const wrap = $("canvas-wrap");
  const r = wrap.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  board.width = Math.max(1, Math.floor(r.width * dpr));
  board.height = Math.max(1, Math.floor(r.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  state.view = { w: r.width, h: r.height };
}

function computeLayout() {
  const { w, h } = state.view || { w: 600, h: 600 };
  const n = state.fp.size;
  const margin = Math.max(30, Math.min(w, h) * 0.08);
  const cell = Math.floor(Math.min((w - margin * 2) / n, (h - margin * 2) / n));
  const ox = Math.round((w - cell * n) / 2);
  const oy = Math.round((h - cell * n) / 2);
  state.layout = { cell, ox, oy, n };
  return state.layout;
}

function draw() {
  if (!state.fp || !state.view) return;
  const { w, h } = state.view;
  const { cell, ox, oy, n } = computeLayout();
  ctx.clearRect(0, 0, w, h);
  // drafting sheet ground
  ctx.fillStyle = "#12110f";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(212,162,76,.06)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x < w; x += 16) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
  for (let y = 0; y < h; y += 16) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
  ctx.stroke();

  // dimension lines
  ctx.strokeStyle = "rgba(212,162,76,.55)";
  ctx.fillStyle = "#d4a24c";
  ctx.font = "10px " + getComputedStyle(document.body).getPropertyValue("--mono");
  ctx.lineWidth = 1;
  const dy = oy - 14;
  ctx.beginPath();
  ctx.moveTo(ox, dy); ctx.lineTo(ox + n * cell, dy);
  for (let i = 0; i <= n; i++) { ctx.moveTo(ox + i * cell, dy - 4); ctx.lineTo(ox + i * cell, dy + 4); }
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillText(n * 600 + " mm", ox + (n * cell) / 2, dy - 6);
  const dx = ox - 14;
  ctx.beginPath();
  ctx.moveTo(dx, oy); ctx.lineTo(dx, oy + n * cell);
  for (let i = 0; i <= n; i++) { ctx.moveTo(dx - 4, oy + i * cell); ctx.lineTo(dx + 4, oy + i * cell); }
  ctx.stroke();
  ctx.save();
  ctx.translate(dx - 6, oy + (n * cell) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(n * 600 + " mm", 0, 0);
  ctx.restore();

  // slab footprint (full grid) as poured concrete base
  ctx.fillStyle = "#1a1815";
  ctx.fillRect(ox - 6, oy - 6, n * cell + 12, n * cell + 12);
  ctx.strokeStyle = "rgba(212,162,76,.5)";
  ctx.strokeRect(ox - 6.5, oy - 6.5, n * cell + 13, n * cell + 13);

  const sil = new Set(state.fp.silhouette.map(([x, y]) => x + "," + y));
  // recesses
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const px = ox + x * cell;
      const py = oy + y * cell;
      if (sil.has(x + "," + y)) {
        ctx.fillStyle = "#0d0c0b";
        ctx.fillRect(px, py, cell, cell);
        ctx.strokeStyle = "rgba(230,223,211,.07)";
        ctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
      } else {
        // outside / courtyard: hatched site
        ctx.fillStyle = "#1f1d1a";
        ctx.fillRect(px, py, cell, cell);
        ctx.save();
        ctx.beginPath();
        ctx.rect(px, py, cell, cell);
        ctx.clip();
        ctx.strokeStyle = "rgba(212,162,76,.16)";
        ctx.beginPath();
        for (let k = -cell; k < cell * 2; k += 7) { ctx.moveTo(px + k, py); ctx.lineTo(px + k + cell, py + cell); }
        ctx.stroke();
        ctx.restore();
      }
    }
  }
  // silhouette outline in brass
  ctx.strokeStyle = "rgba(212,162,76,.75)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const [x, y] of state.fp.silhouette) {
    const px = ox + x * cell;
    const py = oy + y * cell;
    if (!sil.has(x + "," + (y - 1))) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
    if (!sil.has(x + "," + (y + 1))) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
    if (!sil.has((x - 1) + "," + y)) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
    if (!sil.has((x + 1) + "," + y)) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
  }
  ctx.stroke();

  // placed slabs
  const now = performance.now();
  for (const def of state.fp.pieces) {
    const st = state.pieces.get(def.id);
    if (!st.placed) continue;
    const t = state.settle.get(def.id);
    const age = t ? Math.min(1, (now - t) / 180) : 1;
    ctx.save();
    if (age < 1) {
      const s = 1 + (1 - age) * 0.06;
      const cx = ox + (Math.min(...st.placed.map((c) => c[0])) + 0.5) * cell;
      const cy = oy + (Math.min(...st.placed.map((c) => c[1])) + 0.5) * cell;
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      ctx.translate(-cx, -cy);
    }
    drawPieceOn(ctx, st.placed, def.finish, cell, ox, oy);
    ctx.restore();
  }

  // drag ghost
  const d = state.drag;
  if (d && d.active && d.hover) {
    const ok = canPlace(d.id, d.hover);
    ctx.save();
    ctx.globalAlpha = 0.72;
    const def = state.fp.pieces.find((p) => p.id === d.id);
    drawPieceOn(ctx, d.hover, def.finish, cell, ox, oy, { outline: ok ? "#f0d79a" : "#c85a32", lineWidth: 2.5 });
    if (!ok) {
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = "#c85a32";
      for (const [x, y] of d.hover) ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
    }
    ctx.restore();
  }

  // north arrow + title strip
  ctx.fillStyle = "rgba(230,223,211,.55)";
  ctx.font = "9px " + getComputedStyle(document.body).getPropertyValue("--mono");
  ctx.textAlign = "left";
  ctx.fillText("TILEFORGE · " + state.fp.name.toUpperCase() + " · SCALE 1:50", ox, oy + n * cell + 20);
  ctx.textAlign = "right";
  ctx.fillText("N ↑", ox + n * cell, oy + n * cell + 20);
}

function updateStats() {
  const fp = state.fp;
  const elapsed = state.solved ? state.elapsedMs : performance.now() - state.startedAt;
  $("stat-time").textContent = fmt(elapsed / 1000);
  $("stat-par").textContent = fmt(fp.parTimeSec);
  $("stat-moves").textContent = String(state.moves);
  const placements = currentPlacements();
  const ev = evaluatePlacements(fp, placements);
  $("stat-laid").textContent = placements.length + "/" + fp.pieceCount;
  $("coverage-fill").style.width = Math.round((ev.covered / ev.total) * 100) + "%";
  if (state.scoring) {
    $("stat-score").textContent = String(state.scoring.score);
    $("stat-stars").textContent = "★".repeat(state.scoring.stars) + "☆".repeat(3 - state.scoring.stars);
  } else {
    $("stat-score").textContent = "0";
    $("stat-stars").textContent = "☆☆☆";
  }
}

function setStatus(t) { $("status").textContent = t; }
function isTouch() { return window.matchMedia("(max-width: 760px), (pointer: coarse)").matches; }

// ------------------------------------------------------------ pointer interaction
function boardCellAt(clientX, clientY) {
  const r = board.getBoundingClientRect();
  const { cell, ox, oy } = state.layout;
  return [Math.floor((clientX - r.left - ox) / cell), Math.floor((clientY - r.top - oy) / cell)];
}

function hoverCellsFor(id, clientX, clientY, grab) {
  const cells = pieceCells(id);
  const [cx, cy] = boardCellAt(clientX, clientY);
  const gx = grab ? grab[0] : 0;
  const gy = grab ? grab[1] : 0;
  return cells.map(([x, y]) => [x - gx + cx, y - gy + cy]);
}

function onTrayPointerDown(ev, id) {
  ev.preventDefault();
  const st = state.pieces.get(id);
  if (state.solved) return;
  if (st.placed) {
    // tapping a laid slab in the tray lifts it
    liftPiece(id);
    return;
  }
  state.selected = id;
  renderTray();
  const cells = pieceCells(id);
  // grab cell = cell nearest pointer within the tray thumbnail
  const cv = ev.currentTarget.querySelector("canvas").getBoundingClientRect();
  const b = bounds(cells);
  const cell = Math.min(26, Math.floor(104 / Math.max(b.w, b.h))) * (cv.width / 124);
  const ox = (cv.width - b.w * cell) / 2;
  const oy = (cv.height - b.h * cell) / 2;
  let gx = Math.floor((ev.clientX - cv.left - ox) / cell);
  let gy = Math.floor((ev.clientY - cv.top - oy) / cell);
  if (!cells.some(([x, y]) => x === gx && y === gy)) { gx = cells[0][0]; gy = cells[0][1]; }
  state.drag = { id, startX: ev.clientX, startY: ev.clientY, active: false, grab: [gx, gy], hover: null, fromBoard: false, pointerId: ev.pointerId };
}

board.addEventListener("pointerdown", (ev) => {
  if (state.solved) return;
  const [cx, cy] = boardCellAt(ev.clientX, ev.clientY);
  const occ = occupancy();
  const id = occ.get(cx + "," + cy);
  if (id) {
    const st = state.pieces.get(id);
    const cells = pieceCells(id);
    // compute grab relative to current orientation: find orientation matching placed cells
    const minX = Math.min(...st.placed.map((c) => c[0]));
    const minY = Math.min(...st.placed.map((c) => c[1]));
    void cells;
    state.selected = id;
    state.drag = { id, startX: ev.clientX, startY: ev.clientY, active: false, grab: [cx - minX, cy - minY], hover: null, fromBoard: true, origin: st.placed.map((c) => c.slice()), pointerId: ev.pointerId };
    ev.preventDefault();
  }
});

window.addEventListener("pointermove", (ev) => {
  const d = state.drag;
  if (!d) return;
  if (!d.active && Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) > 6) {
    d.active = true;
    if (d.fromBoard) {
      // lift visually: keep orientation of placed cells
      const st = state.pieces.get(d.id);
      d.liftedFrom = st.placed;
      st.placed = null;
      renderTray();
    }
    showGhost(d);
  }
  if (d.active) {
    d.hover = hoverCellsForOriented(d, ev.clientX, ev.clientY);
    moveGhost(d, ev.clientX, ev.clientY);
  }
});

function dragCells(d) {
  if (d.fromBoard && d.liftedFrom) {
    const minX = Math.min(...d.liftedFrom.map((c) => c[0]));
    const minY = Math.min(...d.liftedFrom.map((c) => c[1]));
    return d.liftedFrom.map(([x, y]) => [x - minX, y - minY]);
  }
  return pieceCells(d.id);
}

function hoverCellsForOriented(d, clientX, clientY) {
  const cells = dragCells(d);
  const [cx, cy] = boardCellAt(clientX, clientY);
  return cells.map(([x, y]) => [x - d.grab[0] + cx, y - d.grab[1] + cy]);
}

function showGhost(d) {
  const g = document.createElement("canvas");
  g.id = "drag-ghost";
  document.body.append(g);
  d.ghost = g;
}
function moveGhost(d, x, y) {
  if (!d.ghost) return;
  // ghost is hidden when over board (board draws snapped preview); show when outside
  const r = board.getBoundingClientRect();
  const over = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  const g = d.ghost;
  if (over) { g.style.display = "none"; return; }
  const cells = dragCells(d);
  const b = bounds(cells);
  const cell = Math.max(18, Math.round((state.layout?.cell || 40) * 0.8));
  g.style.display = "block";
  g.width = b.w * cell + 4;
  g.height = b.h * cell + 4;
  g.style.width = g.width + "px";
  g.style.height = g.height + "px";
  const def = state.fp.pieces.find((p) => p.id === d.id);
  drawPieceOn(g.getContext("2d"), cells, def.finish, cell, 2, 2);
  g.style.left = x - (d.grab[0] + 0.5) * cell + "px";
  g.style.top = y - (d.grab[1] + 0.5) * cell + "px";
}

window.addEventListener("pointerup", (ev) => {
  const d = state.drag;
  if (!d) return;
  state.drag = null;
  if (d.ghost) d.ghost.remove();
  if (!d.active) {
    if (d.fromBoard) liftPiece(d.id);
    else setStatus("SLAB " + d.id + " SELECTED · DRAG TO PLACE");
    return;
  }
  const hover = hoverCellsForOriented(d, ev.clientX, ev.clientY);
  if (d.fromBoard) {
    const st = state.pieces.get(d.id);
    // piece is currently lifted (placed null)
    if (canPlace(d.id, hover)) {
      snapshot();
      st.placed = hover;
      state.moves++;
      state.settle.set(d.id, performance.now());
      sfxClack();
      renderTray();
      updateStats();
      checkSolved();
    } else {
      // return to origin if still free, else send to tray
      if (canPlace(d.id, d.origin)) {
        st.placed = d.origin;
        sfxLift();
      } else {
        st.placed = null;
      }
      state.mistakes++;
      renderTray();
      updateStats();
    }
    return;
  }
  placePiece(d.id, hover);
});

window.addEventListener("pointercancel", () => {
  const d = state.drag;
  if (!d) return;
  state.drag = null;
  if (d.ghost) d.ghost.remove();
  if (d.fromBoard && d.liftedFrom) state.pieces.get(d.id).placed = d.liftedFrom;
  renderTray();
});

// ------------------------------------------------------------ controls
$("btn-rotate").addEventListener("click", rotateSelected);
$("btn-flip").addEventListener("click", flipSelected);
$("btn-undo").addEventListener("click", undo);
$("btn-hint").addEventListener("click", hint);
$("btn-reset").addEventListener("click", loadFloorplan);
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", m ? "true" : "false");
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setStatus("SHARE CARD COPIED"); } catch { setStatus("COPY UNAVAILABLE"); }
});
document.querySelectorAll(".mode").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".mode").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.mode = btn.dataset.mode;
    if (state.mode === "daily") state.date = utcDateKey();
    loadFloorplan();
  });
});
window.addEventListener("keydown", (ev) => {
  const k = ev.key.toLowerCase();
  if (k === "r") rotateSelected();
  else if (k === "f") flipSelected();
  else if (k === "z") undo();
  else if (k === "h") hint();
  else if (k === "escape" && state.selected) { state.selected = null; renderTray(); }
});
window.addEventListener("resize", () => resizeBoard());
new ResizeObserver(() => resizeBoard()).observe($("canvas-wrap"));

// ------------------------------------------------------------ test hooks
window.__FORGE_SMOKE__ = async () => {
  if (!state.fp) return { ok: false };
  const ev = evaluatePlacements(state.fp, solutionPlacements(state.fp));
  return { ok: ev.solved === true, pieces: state.fp.pieceCount, area: state.fp.area, mode: state.mode };
};

window.__TILEFORGE__ = {
  state,
  loadFloorplan,
  solveWithSolution() {
    for (const s of state.fp.solution) {
      state.pieces.get(s.pieceId).placed = s.cells.map((c) => c.slice());
    }
    renderTray();
    updateStats();
    return checkSolved();
  },
  placeSolutionPartial(count) {
    state.fp.solution.slice(0, count).forEach((s) => {
      state.pieces.get(s.pieceId).placed = s.cells.map((c) => c.slice());
    });
    renderTray();
    updateStats();
  },
  setMode(mode, opts = {}) {
    state.mode = mode;
    if (opts.floorId) state.floorId = opts.floorId;
    if (opts.round) state.round = opts.round;
    document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    loadFloorplan();
  }
};

function loop() {
  draw();
  if (state.fp && !state.solved) $("stat-time").textContent = fmt((performance.now() - state.startedAt) / 1000);
  requestAnimationFrame(loop);
}

loadLocal();
await loadProgress();
loadFloorplan();
resizeBoard();
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
requestAnimationFrame(loop);

import {
  CAMPAIGN,
  COLORS,
  GLAZES,
  applyMove,
  buildDailyShareCard,
  getCampaignBoard,
  getDailyBoard,
  getEndlessBoard,
  greedySolve,
  isSolved,
  ownedCount,
  ownedRegion,
  previewGains,
  scoreRun,
  utcDateKey
} from "./shared/flood.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("tray");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "colorflood_muted" });

const state = {
  mode: "campaign",
  levelId: 1,
  date: utcDateKey(),
  round: 1,
  seed: "glaze",
  board: null,
  grid: [],
  history: [],
  moves: 0,
  solved: false,
  hint: null,
  revision: 0,
  progress: null,
  startedAt: performance.now(),
  shareText: "",
  localStars: {},
  anim: null,
  bannerTimer: null
};
try { state.localStars = JSON.parse(localStorage.getItem("colorflood_stars") || "{}"); } catch { state.localStars = {}; }

function starsFor(key) {
  const server = state.progress && Array.isArray(state.progress.levels) ? state.progress.levels.find((l) => l.levelId === key) : null;
  return Math.max(state.localStars[key] || 0, server ? server.stars : 0);
}

function boardForMode() {
  if (state.mode === "daily") return getDailyBoard(state.date);
  if (state.mode === "endless") return getEndlessBoard(state.round, state.seed);
  return getCampaignBoard(state.levelId);
}

function loadBoard() {
  state.board = boardForMode();
  state.grid = state.board.grid.slice();
  state.history = [];
  state.moves = 0;
  state.solved = false;
  state.hint = null;
  state.anim = null;
  state.startedAt = performance.now();
  clearTimeout(state.bannerTimer);
  $("banner").hidden = true;
  $("btn-next-round").hidden = true;
  updateHeader();
  renderLevelList();
  updateHud();
  fitCanvas();
  render();
}

function updateHeader() {
  const b = state.board;
  const sizeLabel = b.size + "×" + b.size;
  if (state.mode === "campaign") $("board-kicker").textContent = "TRAY " + String(b.id).padStart(2, "0") + " · " + sizeLabel;
  else if (state.mode === "daily") $("board-kicker").textContent = "DAILY FLOOD " + state.date + " · " + sizeLabel;
  else $("board-kicker").textContent = "ENDLESS ROUND " + String(state.round).padStart(2, "0") + " · " + sizeLabel;
  $("board-name").textContent = b.name;
  $("board-brief").textContent = b.brief;
  $("daily-date").textContent = state.date;
  $("endless-round").textContent = "ROUND " + String(state.round).padStart(2, "0") + " · " + sizeLabel;
  const streak = state.progress && state.progress.streak ? state.progress.streak.current ?? state.progress.streak : 0;
  $("daily-streak").textContent = "STREAK " + (Number(streak) || 0);
}

function renderLevelList() {
  const ol = $("level-list");
  ol.innerHTML = "";
  let prevStars = 3;
  CAMPAIGN.forEach((c, idx) => {
    const b = getCampaignBoard(c.id);
    const stars = starsFor(b.key);
    const unlocked = idx === 0 || prevStars > 0 || stars > 0 || c.id <= state.levelId;
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = (c.id === state.levelId && state.mode === "campaign" ? "current " : "") + (unlocked ? "" : "locked");
    btn.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span class="nm">' + c.name + '</span><span class="stars">' + "★".repeat(stars) + "<span class=\"off\">" + "★".repeat(3 - stars) + "</span></span>";
    btn.setAttribute("aria-label", "Tray " + c.id + " " + c.name + ", " + stars + " stars");
    btn.addEventListener("click", () => {
      if (!unlocked) return;
      state.levelId = c.id;
      loadBoard();
    });
    li.appendChild(btn);
    ol.appendChild(li);
    prevStars = stars;
  });
}

function buildSwatches() {
  const bar = $("swatch-bar");
  bar.innerHTML = "";
  GLAZES.forEach((g, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "swatch";
    btn.dataset.color = String(i);
    btn.style.setProperty("--c", g.hex);
    btn.innerHTML = '<span class="key">' + (i + 1) + '</span><span class="dish">' + g.mark + '</span><span class="nm">' + g.name + '</span><span class="gain"></span>';
    btn.setAttribute("aria-label", "Pour " + g.name.toLowerCase() + " glaze");
    btn.addEventListener("click", () => pour(i));
    bar.appendChild(btn);
  });
  const legend = $("glaze-legend");
  legend.innerHTML = GLAZES.map((g) => '<li><span class="chip" style="background:' + g.hex + '">' + g.mark + "</span>" + g.name + "</li>").join("");
}

function pour(color) {
  if (state.solved || !state.board) return;
  if (color === state.grid[0]) {
    $("status-line").textContent = GLAZES[color].name + " IS ALREADY YOUR TERRITORY GLAZE";
    audio.play("hardware-click", { pitchShift: 0.6 });
    return;
  }
  const before = ownedRegion(state.grid, state.board.size);
  state.history.push(state.grid.slice());
  state.grid = applyMove(state.grid, state.board.size, color);
  state.moves++;
  state.hint = null;
  const after = ownedRegion(state.grid, state.board.size);
  const gained = [];
  for (let i = 0; i < after.length; i++) if (after[i] && !before[i]) gained.push(i);
  state.anim = { start: performance.now(), gained, color };
  audio.play("hardware-click", { step: state.moves % 6, pitchShift: 0.9 + color * 0.06 });
  $("status-line").textContent = "POURED " + GLAZES[color].name + " · +" + gained.length + " TILES";
  if (isSolved(state.grid)) {
    state.solved = true;
    onSolved();
  }
  updateHud();
  animate();
}

function undo() {
  if (!state.history.length) return;
  clearTimeout(state.bannerTimer);
  state.grid = state.history.pop();
  state.moves = Math.max(0, state.moves - 1);
  state.solved = false;
  state.hint = null;
  state.anim = null;
  $("banner").hidden = true;
  $("status-line").textContent = "UNDID LAST POUR";
  updateHud();
  render();
}

function reset() {
  loadBoard();
  $("status-line").textContent = "TRAY RESET";
}

function showHint() {
  if (state.solved) return;
  const sol = greedySolve(state.grid, state.board.size);
  if (!sol || !sol.length) return;
  state.hint = sol[0];
  $("status-line").textContent = "GREEDY HINT: POUR " + GLAZES[sol[0]].name + " (BIGGEST TERRITORY GAIN)";
  updateHud();
}

function nextBoard() {
  if (state.mode === "campaign") state.levelId = Math.min(CAMPAIGN.length, state.levelId + 1);
  if (state.mode === "endless") state.round = Math.min(99, state.round + 1);
  loadBoard();
}

function updateHud() {
  const b = state.board;
  const total = b.size * b.size;
  const owned = ownedCount(state.grid, b.size);
  const pct = Math.round((owned / total) * 100);
  const stars = state.solved ? scoreRun(b, state.moves).stars : Math.max(0, state.moves <= b.par ? 3 : state.moves <= b.par + 2 ? 2 : 1);
  const starStr = "★".repeat(stars) + "☆".repeat(3 - stars);
  $("stat-moves").textContent = String(state.moves);
  $("stat-par").textContent = String(b.par);
  $("stat-pct").textContent = pct + "%";
  $("stat-tiles").textContent = owned + "/" + total;
  $("stat-stars").textContent = starStr;
  $("stat-stars").classList.add("stars");
  const best = starsFor(b.key);
  $("stat-best").textContent = best ? "★".repeat(best) + "☆".repeat(3 - best) : "—";
  $("meter-fill").style.width = pct + "%";
  $("m-moves").textContent = String(state.moves);
  $("m-par").textContent = String(b.par);
  $("m-pct").textContent = pct + "%";
  $("m-stars").textContent = starStr;
  $("move-readout").textContent = "POURS " + state.moves + " / PAR " + b.par;
  $("lock-line").textContent = state.solved ? "TRAY FLOODED" : state.moves > b.par ? "OVER PAR" : "TRAY IN PROGRESS";
  $("btn-undo").disabled = state.history.length === 0;

  // reconstruct pour sequence from history
  const seq = state.history.map((_, i) => (i + 1 < state.history.length ? state.history[i + 1][0] : state.grid[0]));
  $("pour-log").innerHTML = seq.length ? seq.map((c) => '<i style="background:' + GLAZES[c].hex + '" title="' + GLAZES[c].name + '"></i>').join("") : "—";
  state.seq = seq;

  const gains = previewGains(state.grid, b.size);
  const maxGain = Math.max(...gains.filter((g) => g !== null));
  document.querySelectorAll(".swatch").forEach((el) => {
    const c = Number(el.dataset.color);
    const cur = c === state.grid[0];
    el.classList.toggle("current", cur);
    el.classList.toggle("best", !cur && !state.solved && gains[c] === maxGain && maxGain > 0);
    el.classList.toggle("hinted", state.hint === c);
    el.querySelector(".gain").textContent = cur ? "YOURS" : state.solved ? "" : "+" + gains[c];
    el.disabled = cur || state.solved;
  });
}

async function postJson(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function onSolved() {
  const b = state.board;
  const scoring = scoreRun(b, state.moves);
  const timeMs = Math.round(performance.now() - state.startedAt);
  const pours = state.seq ? state.seq.slice() : [];
  let share = state.mode === "daily" ? buildDailyShareCard(state.date, b, state.moves, pours) : null;
  try {
    const { res, data } = await postJson("/api/solve", {
      expectedRevision: state.revision,
      mode: state.mode,
      levelId: state.levelId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      moves: pours,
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
  try { localStorage.setItem("colorflood_stars", JSON.stringify(state.localStars)); } catch {}
  $("revision-pill").textContent = "REV " + state.revision;
  if (share) { $("share-card").textContent = share; state.shareText = share; }
  audio.play("hardware-click", { pitchShift: 1.6 });
  const banner = $("banner");
  let nextBtn = "";
  if (state.mode === "campaign" && state.levelId < CAMPAIGN.length) nextBtn = '<button type="button" class="tool" id="banner-next">NEXT TRAY</button>';
  if (state.mode === "endless") nextBtn = '<button type="button" class="tool" id="banner-next">NEXT TRAY</button>';
  const verdict = scoring.stars === 3 ? "AT PAR" : scoring.stars === 2 ? "NEAR PAR" : "FLOODED";
  banner.innerHTML = "<h3>TRAY FLOODED</h3><p class=\"stars-big\">" + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars) + "</p><p class=\"mono\">" + state.moves + " POURS · PAR " + b.par + " · " + verdict + "</p>" + nextBtn;
  state.bannerTimer = setTimeout(() => { banner.hidden = false; }, 520);
  const attach = () => { const nb = $("banner-next"); if (nb) nb.addEventListener("click", nextBoard); };
  setTimeout(attach, 540);
  if (state.mode === "endless") $("btn-next-round").hidden = false;
  renderLevelList();
}

// ---------- rendering ----------
let cssSize = 600;
function fitCanvas() {
  const mobile = window.innerWidth <= 760;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  let size;
  if (mobile) {
    const avail = window.innerHeight - 400;
    size = Math.max(240, Math.min(window.innerWidth - 16, avail, 400));
  } else {
    const stageW = $("stage").clientWidth;
    const availH = $("stage").clientHeight - 250;
    size = Math.max(320, Math.min(stageW, availH, 620));
  }
  cssSize = Math.floor(size);
  canvas.style.width = cssSize + "px";
  canvas.style.height = cssSize + "px";
  canvas.width = Math.round(cssSize * dpr);
  canvas.height = Math.round(cssSize * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.max(0, Math.min(255, r + amt));
  g = Math.max(0, Math.min(255, g + amt));
  b = Math.max(0, Math.min(255, b + amt));
  return "rgb(" + r + "," + g + "," + b + ")";
}

function drawTile(x, y, s, color, owned, lift) {
  const g = GLAZES[color];
  const pad = Math.max(1, s * 0.06);
  const tx = x + pad, ty = y + pad - lift, ts = s - pad * 2;
  // bisque body edge
  ctx.fillStyle = "#0d0c0b";
  ctx.fillRect(x, y, s, s);
  const grad = ctx.createLinearGradient(tx, ty, tx + ts, ty + ts);
  grad.addColorStop(0, shade(g.hex, 26));
  grad.addColorStop(0.55, g.hex);
  grad.addColorStop(1, shade(g.hex, -30));
  ctx.fillStyle = grad;
  ctx.fillRect(tx, ty, ts, ts);
  // glaze gloss
  ctx.fillStyle = "rgba(255,255,255," + (owned ? 0.26 : 0.16) + ")";
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx + ts * 0.62, ty);
  ctx.lineTo(tx, ty + ts * 0.62);
  ctx.closePath();
  ctx.fill();
  // lower rim shadow
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(tx, ty + ts - Math.max(1, ts * 0.08), ts, Math.max(1, ts * 0.08));
  ctx.fillRect(tx + ts - Math.max(1, ts * 0.08), ty, Math.max(1, ts * 0.08), ts);
  if (s >= 26) {
    ctx.fillStyle = color === 4 ? "rgba(22,21,19,0.45)" : "rgba(244,239,228,0.55)";
    ctx.font = Math.floor(ts * 0.34) + "px Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(g.mark, tx + ts * 0.56, ty + ts * 0.58);
  }
}

function render() {
  const b = state.board;
  if (!b) return;
  const S = cssSize;
  ctx.clearRect(0, 0, S, S);
  // studio slab with Bauhaus corner geometry
  ctx.fillStyle = "#211f1c";
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = "#e63946";
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(S * 0.12, 0); ctx.arc(0, 0, S * 0.12, 0, Math.PI / 2); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#2563eb";
  ctx.beginPath(); ctx.moveTo(S, S); ctx.lineTo(S - S * 0.12, S); ctx.arc(S, S, S * 0.12, Math.PI, Math.PI * 1.5); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#f4efe4";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, S - 2, S - 2);

  const margin = Math.max(14, S * 0.045);
  const board = S - margin * 2;
  const cell = board / b.size;
  const owned = ownedRegion(state.grid, b.size);

  // grout bed
  ctx.fillStyle = "#0b0a09";
  ctx.fillRect(margin - 4, margin - 4, board + 8, board + 8);

  const anim = state.anim;
  const t = anim ? Math.min(1, (performance.now() - anim.start) / 420) : 1;
  const gainedSet = new Set(anim ? anim.gained : []);
  for (let r = 0; r < b.size; r++) {
    for (let c = 0; c < b.size; c++) {
      const i = r * b.size + c;
      let lift = 0;
      if (anim && owned[i] && t < 1) {
        const d = (r + c) / (2 * b.size);
        const local = Math.max(0, Math.min(1, (t * 1.4) - d * 0.4));
        lift = Math.sin(local * Math.PI) * cell * 0.12;
      }
      drawTile(margin + c * cell, margin + r * cell, cell, state.grid[i], owned[i], lift);
      if (anim && gainedSet.has(i) && t < 1) {
        ctx.strokeStyle = "rgba(244,239,228," + (1 - t) * 0.9 + ")";
        ctx.lineWidth = 2;
        ctx.strokeRect(margin + c * cell + 2, margin + r * cell + 2, cell - 4, cell - 4);
      }
    }
  }

  // territory boundary: cream outline around owned region edges
  ctx.strokeStyle = "#f4efe4";
  ctx.lineWidth = Math.max(2, cell * 0.09);
  ctx.lineCap = "square";
  ctx.beginPath();
  for (let r = 0; r < b.size; r++) {
    for (let c = 0; c < b.size; c++) {
      const i = r * b.size + c;
      if (!owned[i]) continue;
      const x = margin + c * cell, y = margin + r * cell;
      if (r === 0 || !owned[i - b.size]) { ctx.moveTo(x, y); ctx.lineTo(x + cell, y); }
      if (r === b.size - 1 || !owned[i + b.size]) { ctx.moveTo(x, y + cell); ctx.lineTo(x + cell, y + cell); }
      if (c === 0 || !owned[i - 1]) { ctx.moveTo(x, y); ctx.lineTo(x, y + cell); }
      if (c === b.size - 1 || !owned[i + 1]) { ctx.moveTo(x + cell, y); ctx.lineTo(x + cell, y + cell); }
    }
  }
  ctx.stroke();

  // origin marker: Bauhaus ring on the top-left tile
  ctx.strokeStyle = "#161513";
  ctx.lineWidth = Math.max(2, cell * 0.08);
  ctx.beginPath();
  ctx.arc(margin + cell * 0.5, margin + cell * 0.5, cell * 0.26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "#f4efe4";
  ctx.lineWidth = Math.max(1, cell * 0.04);
  ctx.stroke();
}

let raf = 0;
function animate() {
  cancelAnimationFrame(raf);
  const step = () => {
    render();
    if (state.anim && performance.now() - state.anim.start < 440) raf = requestAnimationFrame(step);
    else { state.anim = null; render(); }
  };
  step();
}

// ---------- input ----------
document.querySelectorAll(".mode").forEach((btn) => {
  btn.addEventListener("click", () => setMode(btn.dataset.mode));
});
function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  if (mode === "daily") state.date = utcDateKey();
  loadBoard();
}

$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", reset);
$("btn-hint").addEventListener("click", showHint);
$("btn-next-round").addEventListener("click", nextBoard);
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
});
window.addEventListener("keydown", (e) => {
  if (e.target && /input|textarea/i.test(e.target.tagName)) return;
  if (e.key >= "1" && e.key <= "6") pour(Number(e.key) - 1);
  else if (e.key === "u" || e.key === "U" || e.key === "z") undo();
  else if (e.key === "r" || e.key === "R") reset();
  else if (e.key === "h" || e.key === "H") showHint();
});
window.addEventListener("resize", () => { fitCanvas(); render(); });

async function boot() {
  buildSwatches();
  try {
    const res = await fetch("/api/state");
    if (res.ok) {
      const data = await res.json();
      if (typeof data.revision === "number") state.revision = data.revision;
      state.progress = data;
      $("revision-pill").textContent = "REV " + state.revision;
    }
  } catch {}
  if (audio.isMuted()) {
    $("btn-mute").textContent = "SOUND OFF";
    $("btn-mute").setAttribute("aria-pressed", "true");
  }
  setMode("campaign");
}

window.__COLORFLOOD__ = {
  state,
  setMode,
  loadBoard,
  pour,
  undo,
  reset,
  showHint,
  nextBoard,
  applySolutionSteps(k) {
    state.grid = state.board.grid.slice();
    state.history = [];
    state.moves = 0;
    state.solved = false;
    $("banner").hidden = true;
    for (const c of state.board.solution.slice(0, k)) {
      state.history.push(state.grid.slice());
      state.grid = applyMove(state.grid, state.board.size, c);
      state.moves++;
    }
    state.solved = isSolved(state.grid);
    state.anim = null;
    updateHud();
    render();
  },
  showBanner() {
    if (state.solved) { clearTimeout(state.bannerTimer); onSolved(); clearTimeout(state.bannerTimer); $("banner").hidden = false; }
  }
};

boot();

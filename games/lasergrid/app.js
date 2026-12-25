import {
  CAMPAIGN,
  buildDailyShareCard,
  clueOf,
  evaluate,
  getCampaignGallery,
  getDailyGallery,
  getEndlessGallery,
  isWall,
  scoreRun,
  utcDateKey
} from "./shared/gallery.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "lasergrid_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const $ = (id) => document.getElementById(id);

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "wing",
  date: utcDateKey(),
  gallery: null,
  lamps: [],
  marks: [],
  history: [],
  hints: 0,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: { currentStreak: 0 } },
  solved: false,
  cursor: [0, 0],
  startedAt: performance.now(),
  share: ""
};

function keyOf(r, c) { return r + "," + c; }
function hasLamp(r, c) { return state.lamps.some((p) => p[0] === r && p[1] === c); }
function hasMark(r, c) { return state.marks.some((p) => p[0] === r && p[1] === c); }

function dimmerClick() {
  audio.play("hardware-click", { pitchShift: 0.72 });
}

function warmChord() {
  audio.play("pentatonic-marimba", { step: 0 });
  setTimeout(() => audio.play("pentatonic-marimba", { step: 2 }), 90);
  setTimeout(() => audio.play("synth-chime", { step: 3 }), 180);
}

function snapshot() {
  return {
    lamps: state.lamps.map((p) => p.slice()),
    marks: state.marks.map((p) => p.slice())
  };
}

function pushHistory() {
  state.history.push(snapshot());
  if (state.history.length > 200) state.history.shift();
}

function currentGallery() {
  if (state.mode === "daily") return getDailyGallery(state.date);
  if (state.mode === "endless") return getEndlessGallery(state.round, state.seed);
  return getCampaignGallery(state.levelId);
}

function loadGallery() {
  state.gallery = currentGallery();
  state.lamps = [];
  state.marks = [];
  state.history = [];
  state.hints = 0;
  state.solved = false;
  state.startedAt = performance.now();
  state.cursor = firstFloor(state.gallery.grid);
  $("banner").hidden = true;
  $("btn-next").hidden = true;
  renderLists();
  render();
  updateHud();
}

function firstFloor(grid) {
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid.length; c++) if (!isWall(grid[r][c])) return [r, c];
  }
  return [0, 0];
}

function cycleCell(r, c) {
  const g = state.gallery.grid;
  if (isWall(g[r][c]) || state.solved) return;
  pushHistory();
  if (hasLamp(r, c)) {
    state.lamps = state.lamps.filter((p) => !(p[0] === r && p[1] === c));
    if (!hasMark(r, c)) state.marks.push([r, c]);
  } else if (hasMark(r, c)) {
    state.marks = state.marks.filter((p) => !(p[0] === r && p[1] === c));
  } else {
    state.lamps.push([r, c]);
  }
  dimmerClick();
  afterChange();
}

function afterChange() {
  const v = evaluate(state.gallery.grid, state.lamps);
  if (v.solved) {
    state.solved = true;
    warmChord();
    $("banner").hidden = false;
    $("banner").textContent = "GALLERY LIT";
    $("solve-line").textContent = "FULL ILLUMINATION";
    if (state.mode === "endless") $("btn-next").hidden = false;
    onSolved();
  } else if (v.glare.length) {
    $("status-line").textContent = "GLARE · TWO LAMPS SEE EACH OTHER";
    $("solve-line").textContent = "CONFLICT";
  } else {
    $("status-line").textContent = "TAP A FLOOR TO HANG A LAMP";
    $("solve-line").textContent = v.litOpen + " / " + v.open + " FLOORS LIT";
  }
  render();
  updateHud();
}

function undo() {
  const prev = state.history.pop();
  if (!prev) return;
  state.lamps = prev.lamps;
  state.marks = prev.marks;
  state.solved = false;
  $("banner").hidden = true;
  dimmerClick();
  afterChange();
}

function resetBoard() {
  if (!state.lamps.length && !state.marks.length) return;
  pushHistory();
  state.lamps = [];
  state.marks = [];
  state.solved = false;
  $("banner").hidden = true;
  dimmerClick();
  afterChange();
}

function hint() {
  if (state.solved) return;
  const sol = state.gallery.solution;
  const missing = sol.find(([r, c]) => !hasLamp(r, c));
  if (!missing) {
    $("status-line").textContent = "SOLUTION LAMPS ARE SET · CLEAR ANY EXTRA LAMP";
    return;
  }
  pushHistory();
  state.lamps.push(missing.slice());
  state.marks = state.marks.filter((p) => !(p[0] === missing[0] && p[1] === missing[1]));
  state.hints++;
  dimmerClick();
  $("status-line").textContent = "CURATOR PLACED A LAMP FROM THE LIGHTING PLAN";
  afterChange();
}

function starsText(n) {
  return "★".repeat(n) + "☆".repeat(3 - n);
}

function updateHud() {
  const g = state.gallery;
  const v = evaluate(g.grid, state.lamps);
  const scoring = scoreRun(g, state.lamps.length, state.hints);
  $("kicker").textContent = state.mode === "daily"
    ? "DAILY EXHIBITION"
    : state.mode === "endless"
      ? "ENDLESS WING " + String(state.round).padStart(2, "0")
      : "GALLERY " + String(g.id).padStart(2, "0");
  $("gallery-name").textContent = g.name;
  $("brief").textContent = g.teaches || "";
  $("stat-lit").textContent = v.litOpen + "/" + v.open;
  $("stat-lamps").textContent = String(state.lamps.length);
  $("stat-par").textContent = String(g.par);
  $("stat-glare").textContent = String(v.glare.length);
  $("stat-clues").textContent = v.cluesOk + "/" + v.clues;
  $("stat-stars").textContent = state.solved ? starsText(scoring.stars) : "☆☆☆";
  $("lamp-readout").textContent = "LAMPS " + state.lamps.length + " / PAR " + g.par;
  $("revision-pill").textContent = "REV " + state.revision;
  $("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", audio.isMuted() ? "true" : "false");
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date + " UTC";
    const streak = state.progress.streak;
    const n = typeof streak === "number" ? streak : (streak && streak.currentStreak) || 0;
    $("daily-streak").textContent = "STREAK " + n;
  }
  if (state.mode === "endless") $("endless-round").textContent = "WING " + String(state.round).padStart(2, "0");
}

function renderLists() {
  const list = $("level-list");
  list.innerHTML = "";
  for (const spec of CAMPAIGN) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.id = String(spec.id);
    if (state.mode === "campaign" && spec.id === state.levelId) btn.className = "active";
    const g = getCampaignGallery(spec.id);
    btn.innerHTML = '<span class="num">' + String(spec.id).padStart(2, "0") + '</span><span class="nm">' + spec.name + '</span><span class="sz">' + g.size + "×" + g.size + "</span>";
    btn.addEventListener("click", () => {
      state.mode = "campaign";
      state.levelId = spec.id;
      setModeButtons();
      loadGallery();
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
}

function setModeButtons() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
}

function fitCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const css = Math.max(240, Math.floor(Math.min(rect.width, rect.height) || 320));
  canvas.width = Math.floor(css * dpr);
  canvas.height = Math.floor(css * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return css;
}

function render() {
  if (!state.gallery) return;
  const css = fitCanvas();
  const grid = state.gallery.grid;
  const n = grid.length;
  const v = evaluate(grid, state.lamps);
  const pad = css * 0.045;
  const cell = (css - pad * 2) / n;
  ctx.clearRect(0, 0, css, css);
  ctx.fillStyle = "#101114";
  ctx.fillRect(0, 0, css, css);

  // plan border ticks
  ctx.strokeStyle = "rgba(245,184,65,0.35)";
  ctx.lineWidth = 1;
  ctx.strokeRect(pad - 6, pad - 6, cell * n + 12, cell * n + 12);

  const glare = new Set(v.glareCells);
  const bad = new Set(v.badClues.filter((b) => b.count > b.clue).map((b) => keyOf(b.r, b.c)));

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const x = pad + c * cell;
      const y = pad + r * cell;
      const val = grid[r][c];
      if (isWall(val)) {
        ctx.fillStyle = bad.has(keyOf(r, c)) ? "#5a3034" : "#2b303a";
        ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        ctx.strokeStyle = "rgba(244,239,230,0.08)";
        ctx.strokeRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
        const clue = clueOf(val);
        if (clue !== null) {
          ctx.fillStyle = bad.has(keyOf(r, c)) ? "#ffb4b4" : "#f4efe6";
          ctx.font = "600 " + Math.floor(cell * 0.46) + "px 'Avenir Next', 'Segoe UI', sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(clue), x + cell / 2, y + cell / 2 + 1);
        }
      } else {
        const lit = v.lit[r][c];
        ctx.fillStyle = lit ? "#f3d48a" : "#e7e0d2";
        if (!lit) ctx.fillStyle = "#d9d1c3";
        ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        if (lit) {
          const grd = ctx.createRadialGradient(x + cell / 2, y + cell / 2, cell * 0.05, x + cell / 2, y + cell / 2, cell * 0.72);
          grd.addColorStop(0, "rgba(255, 236, 180, 0.95)");
          grd.addColorStop(1, "rgba(245, 184, 65, 0.55)");
          ctx.fillStyle = grd;
          ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        }
        if (hasMark(r, c) && !hasLamp(r, c)) {
          ctx.fillStyle = "rgba(43,48,58,0.55)";
          ctx.beginPath();
          ctx.arc(x + cell / 2, y + cell / 2, Math.max(2, cell * 0.07), 0, Math.PI * 2);
          ctx.fill();
        }
        if (hasLamp(r, c)) {
          const glaring = glare.has(keyOf(r, c));
          ctx.beginPath();
          ctx.arc(x + cell / 2, y + cell / 2, cell * 0.28, 0, Math.PI * 2);
          ctx.fillStyle = glaring ? "#e24b4b" : "#f5b841";
          ctx.fill();
          ctx.lineWidth = Math.max(1.5, cell * 0.045);
          ctx.strokeStyle = glaring ? "#7a1d1d" : "#6d4e12";
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x + cell / 2, y + cell / 2, cell * 0.12, 0, Math.PI * 2);
          ctx.fillStyle = glaring ? "#ffd0d0" : "#fff8e4";
          ctx.fill();
        }
      }
      if (state.cursor[0] === r && state.cursor[1] === c) {
        ctx.strokeStyle = "rgba(20,21,24,0.55)";
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 3, y + 3, cell - 6, cell - 6);
      }
    }
  }
}

function cellFromEvent(ev) {
  const rect = canvas.getBoundingClientRect();
  const css = rect.width;
  const n = state.gallery.size;
  const pad = css * 0.045;
  const cell = (css - pad * 2) / n;
  const x = ev.clientX - rect.left;
  const y = ev.clientY - rect.top;
  const c = Math.floor((x - pad) / cell);
  const r = Math.floor((y - pad) / cell);
  if (r < 0 || c < 0 || r >= n || c >= n) return null;
  return [r, c];
}

canvas.addEventListener("pointerdown", (ev) => {
  const cell = cellFromEvent(ev);
  if (!cell) return;
  state.cursor = cell;
  cycleCell(cell[0], cell[1]);
});

window.addEventListener("keydown", (ev) => {
  if (!state.gallery) return;
  const [r, c] = state.cursor;
  if (ev.key === "ArrowUp") { state.cursor = [Math.max(0, r - 1), c]; render(); ev.preventDefault(); }
  else if (ev.key === "ArrowDown") { state.cursor = [Math.min(state.gallery.size - 1, r + 1), c]; render(); ev.preventDefault(); }
  else if (ev.key === "ArrowLeft") { state.cursor = [r, Math.max(0, c - 1)]; render(); ev.preventDefault(); }
  else if (ev.key === "ArrowRight") { state.cursor = [r, Math.min(state.gallery.size - 1, c + 1)]; render(); ev.preventDefault(); }
  else if (ev.key === " " || ev.key === "Enter") { cycleCell(r, c); ev.preventDefault(); }
  else if (ev.key === "z" || ev.key === "Z") undo();
});

$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", resetBoard);
$("btn-hint").addEventListener("click", hint);
$("btn-mute").addEventListener("click", () => {
  audio.toggleMute();
  updateHud();
});
$("btn-next").addEventListener("click", () => {
  state.round = Math.min(99, state.round + 1);
  loadGallery();
});
$("btn-share").addEventListener("click", async () => {
  const text = state.share || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("status-line").textContent = "EXHIBITION CARD COPIED"; }
  catch { $("status-line").textContent = "COPY UNAVAILABLE · SELECT THE CARD"; }
});

document.querySelectorAll(".mode").forEach((b) => {
  b.addEventListener("click", () => {
    state.mode = b.dataset.mode;
    setModeButtons();
    loadGallery();
  });
});

async function refreshState() {
  try {
    const res = await fetch("/api/state?date=" + encodeURIComponent(state.date));
    if (!res.ok) return;
    const data = await res.json();
    if (Number.isInteger(data.revision)) state.revision = data.revision;
    state.progress = data;
    updateHud();
  } catch {}
}

async function onSolved() {
  const g = state.gallery;
  const scoring = scoreRun(g, state.lamps.length, state.hints);
  let share = state.mode === "daily" ? buildDailyShareCard(state.date, g, state.lamps.length, scoring.stars) : null;
  try {
    const res = await fetch("/api/solve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedRevision: state.revision,
        mode: state.mode,
        galleryId: state.levelId,
        date: state.date,
        round: state.round,
        seed: state.seed,
        lamps: state.lamps,
        hints: state.hints,
        timeMs: Math.round(performance.now() - state.startedAt)
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.authoritative) {
      state.revision = data.revision;
      if (data.state) state.progress = data.state;
      if (data.shareCard) share = data.shareCard;
    } else if (res.status === 409 && data.currentRevision !== undefined) {
      state.revision = data.currentRevision;
    }
  } catch {}
  if (share) {
    state.share = share;
    $("share-card").textContent = share;
  }
  updateHud();
}

window.addEventListener("resize", () => render());

window.__LASERGRID__ = {
  state,
  loadGallery,
  cycleCell,
  hint,
  applySolution() {
    state.lamps = state.gallery.solution.map((p) => p.slice());
    state.marks = [];
    afterChange();
  },
  placePartial(count) {
    state.lamps = state.gallery.solution.slice(0, count).map((p) => p.slice());
    state.marks = [];
    state.solved = false;
    render();
    updateHud();
  }
};

window.__FORGE_SMOKE__ = async () => {
  const g = getCampaignGallery(1);
  const v = evaluate(g.grid, g.solution);
  return { ok: v.solved === true && evaluate(g.grid, []).solved === false, gallery: g.name, par: g.par };
};

loadGallery();
refreshState();
renderLists();

import {
  COLS,
  ROWS,
  TICKS,
  SPEED,
  CAMPAIGN,
  groundAt,
  towerResponse,
  simulate,
  scoreResult,
  sanitizePlacements,
  solveLevel,
  buildDailyShareCard,
  getCampaignLevel,
  getDailyLevel,
  getEndlessLevel,
  utcDateKey
} from "./shared/seismic.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("grid");
const ctx = canvas.getContext("2d");
const drum = $("drum");
const dctx = drum.getContext("2d");
const forgeAudio = createAudioEngine({ storageKey: "quakegrid_muted", masterGain: 0.5 });
forgeAudio.attachAutoUnlock();

const PAPER = "#f2ede4";
const GRID = "#d7cfc2";
const GRID_MAJOR = "#c6bcaa";
const INK = "#16181a";
const VERM = "#d93829";
const STEEL = "#1e5f8a";

// ---------------------------------------------------------------- audio
const sfx = (() => {
  let ac = null;
  const muted = () => forgeAudio.isMuted();
  function context() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ac = new AC();
    }
    if (ac && ac.state === "suspended") ac.resume().catch(() => {});
    return ac;
  }
  function noiseBuffer(c, seconds) {
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
    return buf;
  }
  return {
    unlock: context,
    rumble(dur = 3.2) {
      const c = context();
      if (!c || muted()) return;
      const t = c.currentTime;
      const src = c.createBufferSource();
      src.buffer = noiseBuffer(c, dur);
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(90, t);
      lp.frequency.linearRampToValueAtTime(45, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.9, t + 0.25);
      g.gain.setValueAtTime(0.9, t + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const sub = c.createOscillator();
      sub.type = "sine";
      sub.frequency.setValueAtTime(38, t);
      sub.frequency.linearRampToValueAtTime(27, t + dur);
      const sg = c.createGain();
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.exponentialRampToValueAtTime(0.35, t + 0.3);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(lp).connect(g).connect(c.destination);
      sub.connect(sg).connect(c.destination);
      src.start(t); src.stop(t + dur);
      sub.start(t); sub.stop(t + dur);
    },
    thump() {
      const c = context();
      if (!c || muted()) return;
      const t = c.currentTime;
      const o = c.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
      const g = c.createGain();
      g.gain.setValueAtTime(0.8, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      const click = c.createOscillator();
      click.type = "square";
      click.frequency.value = 1800;
      const cg = c.createGain();
      cg.gain.setValueAtTime(0.08, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
      o.connect(g).connect(c.destination);
      click.connect(cg).connect(c.destination);
      o.start(t); o.stop(t + 0.3);
      click.start(t); click.stop(t + 0.04);
    },
    chime() {
      const c = context();
      if (!c || muted()) return;
      const t = c.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        const o = c.createOscillator();
        o.type = "sine";
        o.frequency.value = f;
        const g = c.createGain();
        const s = t + i * 0.07;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(0.16, s + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 0.9);
        o.connect(g).connect(c.destination);
        o.start(s); o.stop(s + 0.95);
      });
    },
    creak() {
      const c = context();
      if (!c || muted()) return;
      const t = c.currentTime;
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(210, t);
      const lfo = c.createOscillator();
      lfo.frequency.value = 9;
      const lg = c.createGain();
      lg.gain.value = 40;
      lfo.connect(lg).connect(o.frequency);
      const bp = c.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 620;
      bp.Q.value = 6;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      o.connect(bp).connect(g).connect(c.destination);
      o.start(t); lfo.start(t);
      o.stop(t + 0.75); lfo.stop(t + 0.75);
    },
    place() {
      const c = context();
      if (!c || muted()) return;
      const t = c.currentTime;
      const o = c.createOscillator();
      o.type = "triangle";
      o.frequency.setValueAtTime(880, t);
      o.frequency.exponentialRampToValueAtTime(300, t + 0.05);
      const g = c.createGain();
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      o.connect(g).connect(c.destination);
      o.start(t); o.stop(t + 0.08);
    }
  };
})();

// ---------------------------------------------------------------- state
const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "aftershock",
  date: utcDateKey(),
  level: null,
  placements: [],
  tool: "tmd",
  delay: 0,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  bare: null,
  preview: null,
  run: null, // { result, scoring, start, done, shareCard }
  hover: null,
  unlocked: 1,
  bestRound: 0,
  startedAt: performance.now(),
  selectedThumper: null
};

const levelCache = new Map();
function localLevel() {
  let k, fn;
  if (state.mode === "daily") { k = "d" + state.date; fn = () => getDailyLevel(state.date); }
  else if (state.mode === "endless") { k = "e" + state.seed + state.round; fn = () => getEndlessLevel(state.round, state.seed); }
  else { k = "c" + state.levelId; fn = () => getCampaignLevel(state.levelId); }
  if (!levelCache.has(k)) levelCache.set(k, fn());
  return levelCache.get(k);
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function loadProgress() {
  try {
    const { data } = await api("/api/state");
    if (typeof data.revision === "number") state.revision = data.revision;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (typeof data.streak === "number") state.progress.streak = data.streak;
    if (Array.isArray(data.leaderboard)) state.progress.leaderboard = data.leaderboard;
  } catch {}
  try {
    const u = Number(localStorage.getItem("quakegrid_unlocked") || 1);
    state.unlocked = Math.max(state.unlocked, u || 1);
    state.bestRound = Number(localStorage.getItem("quakegrid_best_round") || 0);
  } catch {}
  for (const lp of state.progress.levels || []) {
    const m = /^campaign:(\d+)$/.exec(lp.level_id || lp.levelId || "");
    if (m && (lp.stars || 0) > 0) state.unlocked = Math.max(state.unlocked, Math.min(6, Number(m[1]) + 1));
  }
  $("revision-pill").textContent = "REV " + state.revision;
}

function starsFor(key) {
  const lp = (state.progress.levels || []).find((l) => (l.level_id || l.levelId) === key);
  return lp ? lp.stars || 0 : 0;
}

function setStatus(text) { $("status-line").textContent = text; }

function loadLevel() {
  state.level = localLevel();
  state.placements = [];
  state.run = null;
  state.selectedThumper = null;
  state.startedAt = performance.now();
  state.bare = simulate(state.level, []);
  state.preview = state.bare;
  $("banner").hidden = true;
  const lv = state.level;
  if (state.mode === "campaign") $("level-kicker").textContent = "FAULT " + String(lv.id).padStart(2, "0") + " · CAMPAIGN";
  else if (state.mode === "daily") $("level-kicker").textContent = "DAILY TREMOR · " + state.date;
  else $("level-kicker").textContent = "AFTERSHOCK ROUND " + state.round;
  $("level-name").textContent = lv.name;
  $("level-brief").textContent = lv.teaches || "";
  $("stat-par").textContent = lv.par ?? "—";
  $("stat-score").textContent = "0";
  $("stat-stars").textContent = "☆☆☆";
  $("stat-cancel").textContent = "0%";
  $("campaign-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("daily-date").textContent = state.date;
  $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  $("endless-round").textContent = "ROUND " + state.round;
  $("endless-best").textContent = "BEST ROUND " + state.bestRound;
  renderFaultList();
  refreshPreview();
  setStatus("PLACE DAMPERS · RELEASE TREMOR · KEEP THE SKYLINE STANDING");
  // pick a usable default tool
  const inv = lv.inventory;
  if (!inv[state.tool]) state.tool = ["tmd", "isolator", "thumper"].find((t) => inv[t]) || "tmd";
  syncTools();
}

function renderFaultList() {
  const ol = $("fault-list");
  ol.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const locked = c.id > state.unlocked;
    b.className = (c.id === state.levelId ? "current " : "") + (locked ? "locked" : "");
    const st = starsFor("campaign:" + c.id);
    b.innerHTML = "<span>" + String(c.id).padStart(2, "0") + "</span><span>" + c.name.toUpperCase() + "</span><span class='stars'>" + (locked ? "LOCK" : "★".repeat(st) + "☆".repeat(3 - st)) + "</span>";
    b.addEventListener("click", () => {
      if (locked) { setStatus("CLEAR FAULT " + String(c.id - 1).padStart(2, "0") + " TO UNLOCK"); return; }
      state.levelId = c.id;
      loadLevel();
    });
    li.appendChild(b);
    ol.appendChild(li);
  }
}

function refreshPreview() {
  state.preview = simulate(state.level, state.placements);
  renderTowers(state.run && state.run.done ? state.run.result : state.preview, !(state.run && state.run.done));
  syncTools();
}

function syncTools() {
  const inv = state.level.inventory;
  for (const t of ["tmd", "isolator", "thumper"]) {
    const used = state.placements.filter((p) => p.type === t).length;
    $("inv-" + t).textContent = Math.max(0, (inv[t] || 0) - used) + "/" + (inv[t] || 0);
  }
  document.querySelectorAll(".dev").forEach((b) => {
    b.classList.toggle("active", b.dataset.dev === state.tool);
    const t = b.dataset.dev;
    if (t !== "erase") b.classList.toggle("spent", !(inv[t] > 0));
  });
  const sel = state.selectedThumper;
  $("delay-readout").textContent = "DELAY " + (sel ? sel.delay : state.delay) + (sel ? " · SEL" : "");
}

function renderTowers(result, predicted) {
  const ul = $("tower-list");
  ul.innerHTML = "";
  const bare = state.bare;
  result.towers.forEach((t, i) => {
    const li = document.createElement("li");
    if (t.collapsed) li.className = "collapsed";
    const pct = Math.round(t.ratio * 100);
    const barePct = Math.round((bare.towers[i].peak / t.limit) * 100);
    const scale = Math.max(1.5, bare.towers[i].peak / t.limit, t.ratio);
    li.innerHTML = "<span>" + t.name + "</span><span class='v'>" + (t.collapsed ? "COLLAPSE " : "") + pct + "% " + (predicted ? "PRED" : "") + "</span>" +
      "<div class='bar'><i class='" + (t.ratio > 1 ? "hot" : "") + "' style='width:" + Math.min(100, (t.ratio / scale) * 100) + "%'></i><u style='left:" + (1 / scale) * 100 + "%'></u></div>";
    li.title = "Unprotected peak " + barePct + "% of limit";
    ul.appendChild(li);
  });
}

// ---------------------------------------------------------------- placement
const PAD = { l: 46, t: 40, r: 22, b: 34 };
function geom() {
  const w = canvas.width, h = canvas.height;
  const cell = Math.min((w - PAD.l - PAD.r) / COLS, (h - PAD.t - PAD.b) / ROWS);
  const ox = PAD.l + ((w - PAD.l - PAD.r) - cell * COLS) / 2;
  const oy = PAD.t + ((h - PAD.t - PAD.b) - cell * ROWS) / 2;
  return { cell, ox, oy };
}

function cellFromEvent(ev) {
  const rect = canvas.getBoundingClientRect();
  const px = ((ev.clientX - rect.left) / rect.width) * canvas.width;
  const py = ((ev.clientY - rect.top) / rect.height) * canvas.height;
  const { cell, ox, oy } = geom();
  const x = Math.floor((px - ox) / cell);
  const y = Math.floor((py - oy) / cell);
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
  return { x, y };
}

function placeAt(c) {
  if (!c || (state.run && !state.run.done)) return;
  if (state.run && state.run.done) { state.run = null; $("banner").hidden = true; }
  const idx = state.placements.findIndex((p) => p.x === c.x && p.y === c.y);
  if (state.tool === "erase") {
    if (idx >= 0) { state.placements.splice(idx, 1); sfx.place(); setStatus("DEVICE REMOVED"); }
    state.selectedThumper = null;
    refreshPreview();
    return;
  }
  if (idx >= 0) {
    const p = state.placements[idx];
    if (p.type === "thumper") {
      p.delay = (p.delay + 1) % 13;
      state.selectedThumper = p;
      sfx.thump();
      setStatus("THUMPER DELAY " + p.delay + " · FIRES IN COUNTER-PHASE");
    } else {
      state.placements.splice(idx, 1);
      sfx.place();
      setStatus("DEVICE REMOVED");
    }
    refreshPreview();
    return;
  }
  const lv = state.level;
  if (lv.faults.some((f) => f.x === c.x && f.y === c.y)) { setStatus("CANNOT BUILD ON A FAULT EPICENTER"); return; }
  if (state.tool === "isolator" && !lv.towers.some((t) => t.x === c.x && t.y === c.y)) { setStatus("BASE ISOLATORS GO UNDER A TOWER"); return; }
  const inv = lv.inventory[state.tool] || 0;
  const used = state.placements.filter((p) => p.type === state.tool).length;
  if (used >= inv) { setStatus(inv ? "NO " + state.tool.toUpperCase() + " LEFT IN THE BUDGET" : "THIS FAULT ISSUES NO " + state.tool.toUpperCase()); return; }
  const item = { type: state.tool, x: c.x, y: c.y };
  if (state.tool === "thumper") { item.delay = state.delay; item.phase = Math.PI; state.selectedThumper = item; sfx.thump(); }
  else { state.selectedThumper = null; sfx.place(); }
  state.placements.push(item);
  refreshPreview();
  const pr = state.preview;
  setStatus(pr.survived ? "PREDICTION: ALL TOWERS HOLD · RELEASE TREMOR TO CONFIRM" : "PREDICTION: " + pr.collapsed + " TOWER" + (pr.collapsed > 1 ? "S" : "") + " OVER LIMIT");
}

canvas.addEventListener("pointerdown", (ev) => { sfx.unlock(); placeAt(cellFromEvent(ev)); });
canvas.addEventListener("pointermove", (ev) => { state.hover = cellFromEvent(ev); });
canvas.addEventListener("pointerleave", () => { state.hover = null; });
canvas.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  const c = cellFromEvent(ev);
  if (!c) return;
  const idx = state.placements.findIndex((p) => p.x === c.x && p.y === c.y);
  if (idx >= 0) { state.placements.splice(idx, 1); refreshPreview(); }
});

document.querySelectorAll(".dev").forEach((b) => b.addEventListener("click", () => { state.tool = b.dataset.dev; syncTools(); }));
function bumpDelay(d) {
  const sel = state.selectedThumper;
  if (sel && state.placements.includes(sel)) {
    sel.delay = Math.max(0, Math.min(12, sel.delay + d));
  } else {
    state.delay = Math.max(0, Math.min(12, state.delay + d));
  }
  sfx.place();
  refreshPreview();
}
$("delay-minus").addEventListener("click", () => bumpDelay(-1));
$("delay-plus").addEventListener("click", () => bumpDelay(1));

$("btn-reset").addEventListener("click", () => {
  state.placements = [];
  state.run = null;
  state.selectedThumper = null;
  $("banner").hidden = true;
  refreshPreview();
  setStatus("GRID CLEARED");
});

$("btn-hint").addEventListener("click", () => {
  let placements = state.level.verifiedSolution;
  if (!placements) placements = solveLevel(state.level).placements;
  if (!placements) { setStatus("NO SURVEY SOLUTION FOUND"); return; }
  state.run = null;
  $("banner").hidden = true;
  state.placements = sanitizePlacements(state.level, placements);
  state.selectedThumper = state.placements.find((p) => p.type === "thumper") || null;
  refreshPreview();
  setStatus("SURVEY HINT APPLIED · STUDY THE PLACEMENT, THEN RELEASE");
});

function requestBody() {
  return { mode: state.mode, levelId: state.levelId, date: state.date, round: state.round, seed: state.seed };
}

async function release() {
  if (state.run && !state.run.done) return;
  sfx.unlock();
  const body = { ...requestBody(), placements: state.placements, expectedRevision: state.revision, timeMs: performance.now() - state.startedAt };
  let result = null, scoring = null, shareCard = null;
  try {
    const { res, data } = await api("/api/tremor/release", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (res.status === 409) {
      state.revision = data.currentRevision ?? state.revision;
      $("revision-pill").textContent = "REV " + state.revision;
      body.expectedRevision = state.revision;
      const retry = await api("/api/tremor/release", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (retry.data && retry.data.authoritative) Object.assign(data, retry.data);
    }
    if (data && data.authoritative && data.result) {
      result = data.result;
      scoring = data.scoring;
      shareCard = data.shareCard;
      if (typeof data.revision === "number") state.revision = data.revision;
      if (data.state) {
        if (Array.isArray(data.state.levels)) state.progress.levels = data.state.levels;
        if (Array.isArray(data.state.dailyRuns)) state.progress.dailyRuns = data.state.dailyRuns;
        if (typeof data.state.streak === "number") state.progress.streak = data.state.streak;
      }
    }
  } catch {}
  if (!result) {
    // Static hosting (PublishKit) or offline: run the same deterministic engine locally.
    const r = simulate(state.level, state.placements);
    result = r;
    scoring = scoreResult(state.level, r);
    if (r.survived && state.mode === "daily") shareCard = buildDailyShareCard(state.date, r, scoring);
    if (r.survived) saveLocal(scoring);
  }
  $("revision-pill").textContent = "REV " + state.revision;
  state.run = { result, scoring, shareCard, start: performance.now(), done: false, sounded: new Set() };
  $("banner").hidden = true;
  sfx.rumble(4.2);
  setStatus("TREMOR RELEASED · WATCH THE DRUM");
}

function saveLocal(scoring) {
  try {
    if (state.mode === "campaign") {
      const k = "quakegrid_stars_" + state.levelId;
      localStorage.setItem(k, String(Math.max(Number(localStorage.getItem(k) || 0), scoring.stars)));
    }
  } catch {}
}

$("btn-release").addEventListener("click", release);

function finishRun() {
  const run = state.run;
  run.done = true;
  const { result, scoring } = run;
  const banner = $("banner");
  banner.hidden = false;
  if (result.survived) {
    banner.className = "banner win";
    banner.textContent = "SKYLINE STANDING · " + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
    sfx.chime();
    setStatus("ALL TOWERS HELD · SCORE " + scoring.score + " · CANCELLED " + Math.round(result.cancelled * 100) + "%");
    if (state.mode === "campaign" && state.levelId < 6) {
      state.unlocked = Math.max(state.unlocked, state.levelId + 1);
      try { localStorage.setItem("quakegrid_unlocked", String(state.unlocked)); } catch {}
    }
    if (state.mode === "endless") {
      state.bestRound = Math.max(state.bestRound, state.round);
      try { localStorage.setItem("quakegrid_best_round", String(state.bestRound)); } catch {}
      $("endless-best").textContent = "BEST ROUND " + state.bestRound;
      setTimeout(() => {
        if (state.mode === "endless" && state.run === run) { state.round += 1; loadLevel(); }
      }, 2600);
    }
    if (state.mode === "daily" && run.shareCard) $("share-card").textContent = run.shareCard;
  } else {
    banner.className = "banner fail";
    banner.textContent = result.collapsed + " TOWER" + (result.collapsed > 1 ? "S" : "") + " COLLAPSED · REVISE DAMPERS";
    setStatus("STRUCTURAL COLLAPSE · ADJUST PLACEMENT AND RELEASE AGAIN");
  }
  $("stat-score").textContent = String(scoring.score);
  $("stat-stars").textContent = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  $("stat-cancel").textContent = Math.round(result.cancelled * 100) + "%";
  $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  renderTowers(result, false);
  renderFaultList();
}

$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setStatus("DRUM CARD COPIED"); } catch { setStatus("COPY UNAVAILABLE · SELECT THE CARD TEXT"); }
});

$("btn-mute").addEventListener("click", () => {
  const m = forgeAudio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", m ? "true" : "false");
});

document.querySelectorAll(".mode").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".mode").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.mode = btn.dataset.mode;
    if (state.mode === "endless") state.round = Math.max(1, state.round);
    loadLevel();
  });
});

window.addEventListener("keydown", (ev) => {
  if (ev.code === "Space") { ev.preventDefault(); release(); }
  if (ev.key === "c" || ev.key === "C") $("btn-reset").click();
  if (ev.key === "1") { state.tool = "tmd"; syncTools(); }
  if (ev.key === "2") { state.tool = "isolator"; syncTools(); }
  if (ev.key === "3") { state.tool = "thumper"; syncTools(); }
});

// ---------------------------------------------------------------- drawing
function runTime() {
  if (!state.run) return -1;
  if (state.run.done) return TICKS;
  return ((performance.now() - state.run.start) / 1000) * 7; // 7 ticks per second
}

function fitCanvas() {
  if (window.innerWidth <= 760) {
    if (canvas.width !== 880 || canvas.height !== 600) { canvas.width = 880; canvas.height = 600; }
    return;
  }
  const wrap = canvas.parentElement;
  const w = Math.max(320, Math.floor(wrap.clientWidth) - 2);
  const h = Math.max(240, Math.floor(wrap.clientHeight) - 2);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}

function drawGrid() {
  fitCanvas();
  const w = canvas.width, h = canvas.height;
  const { cell, ox, oy } = geom();
  const lv = state.level;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  // sheet border ticks like chart paper
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.strokeRect(8.5, 8.5, w - 17, h - 17);

  const t = runTime();
  const placements = state.run ? state.run.result.placements : state.placements;

  // peak shading (survey) when idle: show where unprotected ground peaks are
  if (!state.run) {
    const pm = state.preview.peakMap;
    const mx = Math.max(...pm, 0.001);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const v = pm[y * COLS + x] / mx;
      if (v > 0.55) {
        ctx.fillStyle = "rgba(217,56,41," + ((v - 0.55) * 0.5).toFixed(3) + ")";
        ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
      }
    }
  }

  // soft soil hatch
  for (const s of lv.soft || []) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox + s.x * cell, oy + s.y * cell, cell, cell);
    ctx.clip();
    ctx.strokeStyle = GRID_MAJOR;
    ctx.lineWidth = 1.2;
    for (let k = -cell; k < cell * 2; k += 6) {
      ctx.beginPath();
      ctx.moveTo(ox + s.x * cell + k, oy + s.y * cell + cell);
      ctx.lineTo(ox + s.x * cell + k + cell, oy + s.y * cell);
      ctx.stroke();
    }
    ctx.restore();
  }

  // millimeter grid
  ctx.lineWidth = 1;
  for (let x = 0; x <= COLS; x++) {
    ctx.strokeStyle = x % 5 === 0 ? GRID_MAJOR : GRID;
    ctx.beginPath(); ctx.moveTo(ox + x * cell + 0.5, oy); ctx.lineTo(ox + x * cell + 0.5, oy + ROWS * cell); ctx.stroke();
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.strokeStyle = y % 5 === 0 ? GRID_MAJOR : GRID;
    ctx.beginPath(); ctx.moveTo(ox, oy + y * cell + 0.5); ctx.lineTo(ox + COLS * cell, oy + y * cell + 0.5); ctx.stroke();
  }
  // coordinate labels
  ctx.fillStyle = "#5b5852";
  ctx.font = "10px " + "Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  for (let x = 0; x < COLS; x++) ctx.fillText(String.fromCharCode(65 + x), ox + x * cell + cell / 2, oy - 8);
  ctx.textAlign = "right";
  for (let y = 0; y < ROWS; y++) ctx.fillText(String(y + 1), ox - 8, oy + y * cell + cell / 2 + 3);

  // title block
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = "bold 11px Menlo, Consolas, monospace";
  ctx.fillText("FOUNDATION PLAN · " + lv.name.toUpperCase(), 16, 26);
  ctx.textAlign = "right";
  ctx.font = "10px Menlo, Consolas, monospace";
  ctx.fillText("SCALE 1 CELL = 40 m · GRID 11×7", w - 16, 26);

  // waves
  if (state.run && t >= 0) {
    drawWaves(lv, placements, t, cell, ox, oy);
    drawInterference(lv, placements, t, cell, ox, oy);
  }

  // hover
  if (state.hover && !state.run) {
    ctx.strokeStyle = STEEL;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(ox + state.hover.x * cell + 2, oy + state.hover.y * cell + 2, cell - 4, cell - 4);
    ctx.setLineDash([]);
  }

  // faults
  for (const f of lv.faults) {
    const cx = ox + f.x * cell + cell / 2, cy = oy + f.y * cell + cell / 2;
    ctx.strokeStyle = VERM;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, cell * 0.3, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - cell * 0.42, cy); ctx.lineTo(cx + cell * 0.42, cy);
    ctx.moveTo(cx, cy - cell * 0.42); ctx.lineTo(cx, cy + cell * 0.42);
    ctx.stroke();
    ctx.fillStyle = VERM;
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill();
    ctx.font = "bold 9px Menlo, Consolas, monospace";
    ctx.textAlign = "left";
    ctx.fillText("F", cx + cell * 0.3, cy - cell * 0.28);
  }

  // towers
  const shown = state.run ? state.run.result : state.preview;
  lv.towers.forEach((tw, i) => {
    drawTower(tw, i, shown, cell, ox, oy, t);
  });

  // devices
  for (const p of placements) drawDevice(p, cell, ox, oy, t);

  // footer annotation
  ctx.fillStyle = "#5b5852";
  ctx.font = "10px Menlo, Consolas, monospace";
  ctx.textAlign = "left";
  const note = state.run ? "DRUM RUNNING · INK = DISPLACEMENT" : "SURVEY SHADING = PREDICTED GROUND PEAKS · CLICK TO PLACE · CLICK THUMPER TO RETIME";
  ctx.fillText(note, 16, h - 16);
}

function drawWaves(lv, placements, t, cell, ox, oy) {
  const sources = [];
  for (const f of lv.faults) for (const p of f.pulses) sources.push({ x: f.x, y: f.y, ...p, thump: false });
  for (const d of placements) if (d.type === "thumper") {
    sources.push({ x: d.x, y: d.y, kind: "S", t0: d.delay, thump: true });
    sources.push({ x: d.x, y: d.y, kind: "P", t0: d.delay, thump: true });
  }
  for (const s of sources) {
    const r = (t - s.t0) * SPEED[s.kind];
    if (r <= 0) continue;
    const cx = ox + s.x * cell + cell / 2, cy = oy + s.y * cell + cell / 2;
    for (let k = 0; k < 3; k++) {
      const rr = (r - k * (SPEED[s.kind] / (0.16 * 2))) * cell; // half-wavelength spacing
      if (rr <= 0) continue;
      const fade = Math.max(0, 1 - k * 0.3) * Math.max(0.35, 1 - rr / (cell * 22));
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      if (s.thump) {
        ctx.strokeStyle = "rgba(30,95,138," + (0.85 * fade).toFixed(3) + ")";
        ctx.lineWidth = s.kind === "S" ? 2 : 1;
        ctx.setLineDash([6, 4]);
      } else if (s.kind === "S") {
        ctx.strokeStyle = "rgba(217,56,41," + (0.95 * fade).toFixed(3) + ")";
        ctx.lineWidth = 2.4;
      } else {
        ctx.strokeStyle = "rgba(22,24,26," + (0.85 * fade).toFixed(3) + ")";
        ctx.lineWidth = 1.4;
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function drawInterference(lv, placements, t, cell, ox, oy) {
  // mark cells where instantaneous ground motion is a constructive peak
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const v = groundAt(lv, placements, x, y, t);
    const a = Math.abs(v);
    if (a < 0.75) continue;
    const cx = ox + x * cell + cell / 2, cy = oy + y * cell + cell / 2;
    const s = Math.min(cell * 0.22, 4 + a * 5);
    ctx.fillStyle = "rgba(217,56,41," + Math.min(0.85, 0.35 + a * 0.25).toFixed(3) + ")";
    ctx.beginPath();
    ctx.moveTo(cx, cy - s); ctx.lineTo(cx + s, cy); ctx.lineTo(cx, cy + s); ctx.lineTo(cx - s, cy);
    ctx.closePath();
    ctx.fill();
  }
}

function drawTower(tw, i, shown, cell, ox, oy, t) {
  const cx = ox + tw.x * cell + cell / 2;
  const base = oy + tw.y * cell + cell * 0.86;
  const info = shown.towers[i];
  const collapsed = state.run && (state.run.done || t >= info.peakT) && info.collapsed;
  let sway = 0;
  if (state.run && t >= 0) sway = towerResponse(state.level, state.run.result.placements, tw, Math.min(t, TICKS)) * cell * 0.12;
  const hgt = cell * (0.32 + tw.h * 0.1);
  const wdt = cell * 0.34;
  if (state.run && !state.run.sounded.has(i) && t >= info.peakT && info.ratio > 0.8) {
    state.run.sounded.add(i);
    sfx.creak();
  }
  ctx.save();
  ctx.translate(cx, base);
  if (collapsed) ctx.rotate(0.9);
  else ctx.transform(1, 0, sway / hgt, 1, 0, 0);
  // CAD elevation
  ctx.fillStyle = collapsed ? "rgba(217,56,41,0.18)" : PAPER;
  ctx.strokeStyle = collapsed ? VERM : INK;
  ctx.lineWidth = 1.6;
  ctx.fillRect(-wdt / 2, -hgt, wdt, hgt);
  ctx.strokeRect(-wdt / 2, -hgt, wdt, hgt);
  ctx.lineWidth = 0.8;
  const floors = tw.h + 1;
  for (let f = 1; f < floors; f++) {
    const fy = -hgt + (hgt / floors) * f;
    ctx.beginPath(); ctx.moveTo(-wdt / 2, fy); ctx.lineTo(wdt / 2, fy); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(0, -hgt); ctx.lineTo(0, -hgt - cell * 0.12); ctx.stroke();
  // foundation line
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-wdt * 0.9, 0); ctx.lineTo(wdt * 0.9, 0); ctx.stroke();
  ctx.restore();
  // label + ratio
  ctx.font = "bold 8.5px Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = collapsed ? VERM : INK;
  ctx.fillText(tw.name, cx, oy + tw.y * cell + cell - 3);
  const ratio = state.run && t < info.peakT && !state.run.done ? null : info.ratio;
  if (!state.run || ratio !== null) {
    ctx.fillStyle = info.ratio > 1 ? VERM : STEEL;
    ctx.fillText(Math.round(info.ratio * 100) + "%", cx, oy + tw.y * cell + 10);
  }
}

function drawDevice(p, cell, ox, oy, t) {
  const cx = ox + p.x * cell + cell / 2, cy = oy + p.y * cell + cell / 2;
  if (p.type === "tmd") {
    ctx.strokeStyle = STEEL;
    ctx.fillStyle = STEEL;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, cell * 0.26, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, cell * 0.1, 0, Math.PI * 2); ctx.fill();
    // spring ticks
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 4; k++) {
      const a = (Math.PI / 2) * k + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * cell * 0.26, cy + Math.sin(a) * cell * 0.26);
      ctx.lineTo(cx + Math.cos(a) * cell * 0.36, cy + Math.sin(a) * cell * 0.36);
      ctx.stroke();
    }
  } else if (p.type === "isolator") {
    ctx.strokeStyle = STEEL;
    ctx.lineWidth = 2;
    const w = cell * 0.7;
    ctx.strokeRect(cx - w / 2, cy + cell * 0.3, w, cell * 0.1);
    for (let k = -2; k <= 2; k++) {
      ctx.beginPath();
      ctx.arc(cx + k * w * 0.2, cy + cell * 0.35, cell * 0.045, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (p.type === "thumper") {
    const onTower = state.level.towers.some((t) => t.x === p.x && t.y === p.y);
    const gx = onTower ? cx - cell * 0.34 : cx;
    const gy = onTower ? cy - cell * 0.36 : cy;
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = PAPER;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    const s = cell * 0.2;
    ctx.fillRect(-s, -s, s * 2, s * 2);
    ctx.strokeRect(-s, -s, s * 2, s * 2);
    ctx.restore();
    ctx.fillStyle = STEEL;
    ctx.font = "bold 10px Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText("-", gx, gy + 3);
    ctx.fillStyle = INK;
    ctx.font = "bold 9px Menlo, Consolas, monospace";
    ctx.fillStyle = STEEL;
    ctx.fillText("d" + p.delay, onTower ? ox + p.x * cell + cell - 8 : cx, onTower ? oy + p.y * cell + cell - 3 : oy + p.y * cell + cell - 4);
    if (state.selectedThumper === p && !state.run) {
      ctx.strokeStyle = STEEL;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(ox + p.x * cell + 3, oy + p.y * cell + 3, cell - 6, cell - 6);
      ctx.setLineDash([]);
    }
  }
}

function drawDrum() {
  const w = drum.width, h = drum.height;
  dctx.fillStyle = PAPER;
  dctx.fillRect(0, 0, w, h);
  const lv = state.level;
  const n = lv.towers.length;
  const left = 34, right = w - 8;
  const rowH = (h - 18) / n;
  const t = runTime();
  const placements = state.run ? state.run.result.placements : state.placements;
  // time grid
  dctx.strokeStyle = GRID;
  dctx.lineWidth = 1;
  for (let k = 0; k <= TICKS; k += 2) {
    const x = left + ((right - left) * k) / TICKS;
    dctx.beginPath(); dctx.moveTo(x + 0.5, 4); dctx.lineTo(x + 0.5, h - 12); dctx.stroke();
  }
  lv.towers.forEach((tw, i) => {
    const mid = 6 + rowH * i + rowH / 2;
    dctx.strokeStyle = GRID_MAJOR;
    dctx.beginPath(); dctx.moveTo(left, mid + 0.5); dctx.lineTo(right, mid + 0.5); dctx.stroke();
    // limit lines
    const lim = tw.limit;
    const amp = (rowH * 0.42) / Math.max(lim * 1.6, state.bare.towers[i].peak * 1.1);
    dctx.strokeStyle = "rgba(217,56,41,0.55)";
    dctx.setLineDash([3, 3]);
    for (const sgn of [-1, 1]) {
      const y = mid - sgn * lim * amp;
      dctx.beginPath(); dctx.moveTo(left, y); dctx.lineTo(right, y); dctx.stroke();
    }
    dctx.setLineDash([]);
    dctx.fillStyle = INK;
    dctx.font = "bold 9px Menlo, Consolas, monospace";
    dctx.textAlign = "right";
    dctx.fillText(String(i + 1), left - 6, mid + 3);

    const endT = state.run ? Math.max(0, Math.min(TICKS, t)) : TICKS;
    // unprotected ghost trace
    dctx.strokeStyle = "rgba(22,24,26,0.22)";
    dctx.lineWidth = 1;
    dctx.beginPath();
    for (let s = 0; s <= TICKS * 4; s++) {
      const tt = s / 4;
      const v = towerResponse(lv, [], tw, tt);
      const x = left + ((right - left) * tt) / TICKS;
      if (s === 0) dctx.moveTo(x, mid - v * amp); else dctx.lineTo(x, mid - v * amp);
    }
    dctx.stroke();
    // protected trace
    dctx.strokeStyle = INK;
    dctx.lineWidth = 1.4;
    dctx.beginPath();
    let peakV = 0, peakX = left, peakY = mid;
    for (let s = 0; s <= endT * 4; s++) {
      const tt = s / 4;
      const v = towerResponse(lv, placements, tw, tt);
      const x = left + ((right - left) * tt) / TICKS;
      const y = mid - v * amp;
      if (Math.abs(v) > Math.abs(peakV)) { peakV = v; peakX = x; peakY = y; }
      if (s === 0) dctx.moveTo(x, y); else dctx.lineTo(x, y);
    }
    dctx.stroke();
    if (Math.abs(peakV) > lim) {
      dctx.fillStyle = VERM;
      dctx.beginPath(); dctx.arc(peakX, peakY, 3.2, 0, Math.PI * 2); dctx.fill();
    }
    if (state.run && t >= 0 && t < TICKS) {
      const x = left + ((right - left) * t) / TICKS;
      dctx.strokeStyle = VERM;
      dctx.beginPath(); dctx.moveTo(x, 4); dctx.lineTo(x, h - 12); dctx.stroke();
    }
  });
  dctx.fillStyle = "#5b5852";
  dctx.font = "8.5px Menlo, Consolas, monospace";
  dctx.textAlign = "left";
  dctx.fillText("GHOST = UNPROTECTED · DASH = LIMIT", left, h - 3);
}

function frame() {
  if (state.level) {
    if (state.run && !state.run.done) {
      const t = runTime();
      $("time-line").textContent = "T+" + Math.min(TICKS, t).toFixed(1);
      for (const p of state.run.result.placements) {
        if (p.type === "thumper" && t >= p.delay && !state.run.sounded.has("th" + p.x + "," + p.y)) {
          state.run.sounded.add("th" + p.x + "," + p.y);
          sfx.thump();
        }
      }
      if (t >= TICKS) finishRun();
    }
    drawGrid();
    drawDrum();
  }
  requestAnimationFrame(frame);
}

window.__FORGE_SMOKE__ = async () => {
  if (!state.level) return { ok: false };
  const bare = simulate(state.level, []);
  const sol = state.level.verifiedSolution || solveLevel(state.level).placements || [];
  const r = simulate(state.level, sol);
  return { ok: true, bareCollapsed: bare.collapsed, solutionSurvives: r.survived, towers: state.level.towers.length };
};

window.__QUAKEGRID__ = {
  state,
  loadLevel,
  release,
  placeAt,
  simulate: () => simulate(state.level, state.placements),
  hint: () => $("btn-hint").click(),
  finish: () => { if (state.run) { state.run.start = performance.now() - 100000; } }
};

await loadProgress();
loadLevel();
$("btn-mute").textContent = forgeAudio.isMuted() ? "SOUND OFF" : "SOUND ON";
requestAnimationFrame(frame);

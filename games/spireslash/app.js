import {
  CAMPAIGN,
  DT,
  GAMEPLAY_STATS,
  THEME_PALETTES,
  beginStroke,
  botInputs,
  buildShareCard,
  cosmeticFor,
  createRun,
  endStroke,
  moveStroke,
  starsFor,
  stepTick,
  summarize,
  utcDateKey
} from "./shared/engine.mjs";
import {
  COSMETIC_IDS,
  PACKS,
  addShards,
  equip,
  getPack,
  isOwned,
  readLocker,
  unlockWithShards,
  writeLocker
} from "./shared/locker.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("arena");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "spireslash_muted" });

const PROGRESS_KEY = "spireslash_progress_v1";
const CORE_HUES = [
  ["#bff4ff", "#3fb6d8", "#0f4c63"],
  ["#fff1bf", "#e0b04a", "#6b4a12"],
  ["#d6ffe6", "#4ccf8a", "#145a38"],
  ["#ffe0d2", "#f08a5a", "#6e2f16"]
];

const state = {
  mode: "campaign",
  trialId: 1,
  date: utcDateKey(),
  seed: "dojo",
  run: null,
  phase: "menu", // menu | playing | over
  inputs: [],
  pointerDown: false,
  trail: [],
  halves: [],
  particles: [],
  floats: [],
  shake: 0,
  flash: 0,
  acc: 0,
  lastFrame: 0,
  revision: 0,
  server: null,
  locker: readLocker(safeStorage()),
  progress: loadProgress(),
  lastSummary: null,
  bannerTimer: 0,
  dpr: 1,
  w: 0,
  h: 0
};

function safeStorage() {
  try { return window.localStorage; } catch { return null; }
}

function loadProgress() {
  try {
    const p = JSON.parse(safeStorage()?.getItem(PROGRESS_KEY) || "{}");
    return { stars: p.stars || {}, endlessBest: p.endlessBest || 0, dailyBest: p.dailyBest || {} };
  } catch { return { stars: {}, endlessBest: 0, dailyBest: {} }; }
}
function saveProgress() {
  try { safeStorage()?.setItem(PROGRESS_KEY, JSON.stringify(state.progress)); } catch {}
}

function saveLocker() {
  state.locker = writeLocker(safeStorage(), state.locker);
  renderLockerBits();
}

// ---------- sizing ----------
function fitCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  if (w !== state.w || h !== state.h || dpr !== state.dpr) {
    state.w = w; state.h = h; state.dpr = dpr;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
}
window.addEventListener("resize", fitCanvas);

// ---------- audio ----------
let actx = null;
function slashSfx(comboStep = 0) {
  if (audio.muted) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  actx = actx || new AC();
  if (actx.state === "suspended") actx.resume().catch(() => {});
  const sfx = cosmeticFor(state.locker.equipped.trail).sfx;
  const now = actx.currentTime;
  const pitch = 1 + Math.min(6, comboStep) * 0.06;
  const osc = actx.createOscillator();
  const g = actx.createGain();
  osc.type = sfx.wave;
  osc.frequency.setValueAtTime(sfx.baseFreq * pitch, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, sfx.endFreq * pitch), now + sfx.duration);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.linearRampToValueAtTime(0.12, now + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, now + sfx.duration);
  osc.connect(g).connect(actx.destination);
  osc.start(now); osc.stop(now + sfx.duration + 0.02);
  // noise swish
  const len = Math.floor(actx.sampleRate * sfx.duration);
  const buf = actx.createBuffer(1, len, actx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = actx.createBufferSource();
  src.buffer = buf;
  const bp = actx.createBiquadFilter();
  bp.type = "bandpass"; bp.frequency.value = sfx.ring * pitch; bp.Q.value = 1.2;
  const ng = actx.createGain(); ng.gain.value = 0.18 * sfx.noise;
  src.connect(bp).connect(ng).connect(actx.destination);
  src.start(now);
}

// ---------- run control ----------
function optionsForMode() {
  if (state.mode === "daily") return { mode: "daily", date: state.date };
  if (state.mode === "endless") return { mode: "endless", seed: state.seed };
  return { mode: "campaign", trialId: state.trialId };
}

function modeLabel() {
  if (state.mode === "daily") return "UTC DAILY CUT · " + state.date;
  if (state.mode === "endless") return "ENDLESS DOJO";
  const t = CAMPAIGN[state.trialId - 1];
  return "TRIAL 0" + t.id + " · " + t.name.toUpperCase();
}

function unlockedTrial(id) {
  if (id === 1) return true;
  return (state.progress.stars[id - 1] || 0) >= 1;
}

function prepareRun() {
  state.run = createRun(optionsForMode());
  state.inputs = [];
  state.halves = [];
  state.particles = [];
  state.floats = [];
  state.trail = [];
  state.phase = "menu";
  $("mode-label").textContent = modeLabel();
  showMenu();
  updateHud();
}

function startRun() {
  state.run = createRun(optionsForMode());
  state.inputs = [];
  state.halves = [];
  state.particles = [];
  state.floats = [];
  state.trail = [];
  state.phase = "playing";
  state.holdFx = false;
  state.acc = 0;
  $("overlay").hidden = true;
  showBanner("DRAW!");
  updateHud();
}

function showBanner(text) {
  const b = $("banner");
  b.textContent = text;
  b.hidden = false;
  state.bannerTimer = 0.9;
}

function record(k, x, y) {
  state.inputs.push({ t: state.run.tick, k, x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
}

function handleEvents() {
  const run = state.run;
  const trailCos = cosmeticFor(state.locker.equipped.trail).trail;
  for (const ev of run.events) {
    if (ev.type === "slice") {
      slashSfx(run.stroke ? run.stroke.hits : 0);
      const hue = CORE_HUES[ev.hue % CORE_HUES.length];
      for (const side of [-1, 1]) {
        state.halves.push({ x: ev.x, y: ev.y, vx: Math.cos(ev.angle + Math.PI / 2) * 0.22 * side + (Math.random() - 0.5) * 0.1, vy: Math.sin(ev.angle + Math.PI / 2) * 0.22 * side - 0.05, angle: ev.angle, side, hue, life: 1.3, r: GAMEPLAY_STATS.coreRadius });
      }
      const n = trailCos.particles === "crystal" ? 12 : 9;
      for (let i = 0; i < n; i++) {
        const a = ev.angle + (Math.random() - 0.5) * 1.2 + (i % 2 ? Math.PI : 0);
        state.particles.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * (0.3 + Math.random() * 0.5), vy: Math.sin(a) * (0.3 + Math.random() * 0.5), life: 0.5 + Math.random() * 0.3, color: i % 3 === 0 ? trailCos.core : trailCos.glow, kind: trailCos.particles });
      }
      state.floats.push({ x: ev.x, y: ev.y - 0.04, text: ev.precise ? "PRECISION +18" : "+10", color: ev.precise ? "#fff4c2" : "#dfe8ee", life: 0.9 });
    } else if (ev.type === "combo") {
      state.floats.push({ x: 0.5, y: 0.3, text: "COMBO ×" + ev.n + "  +" + ev.bonus, color: "#ffd98a", life: 1.2, big: true });
      audio.play("hardware-click", { step: ev.n });
    } else if (ev.type === "mine") {
      state.shake = 1;
      state.flash = 1;
      for (let i = 0; i < 30; i++) {
        const a = Math.random() * Math.PI * 2;
        state.particles.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * (0.3 + Math.random() * 0.8), vy: Math.sin(a) * (0.3 + Math.random() * 0.8), life: 0.8, color: i % 2 ? "#ff5a4a" : "#ffb199", kind: "spark" });
      }
      audio.play("alarm-buzz");
    } else if (ev.type === "miss") {
      state.shake = 0.35;
      audio.play("hardware-click", { pitchShift: 0.5 });
    }
  }
  run.events.length = 0;
}

async function finishRun() {
  state.phase = "over";
  const run = state.run;
  const summary = summarize(run);
  state.lastSummary = summary;
  if (summary.mode === "campaign" && summary.stars > 0) {
    state.progress.stars[state.trialId] = Math.max(state.progress.stars[state.trialId] || 0, summary.stars);
  }
  if (summary.mode === "endless") state.progress.endlessBest = Math.max(state.progress.endlessBest, summary.score);
  if (summary.mode === "daily" && summary.status === "cleared") state.progress.dailyBest[state.date] = Math.max(state.progress.dailyBest[state.date] || 0, summary.score);
  saveProgress();
  state.locker = addShards(state.locker, summary.shards);
  saveLocker();
  let streak = 0;
  try {
    const res = await fetch("/api/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: state.revision, ...optionsForMode(), inputs: state.inputs })
    });
    if (res.status === 409) {
      const boot = await (await fetch("/api/state")).json();
      state.revision = boot.revision;
    } else if (res.ok) {
      const j = await res.json();
      if (j.authoritative) {
        state.revision = j.revision;
        if (j.state?.streak) streak = j.state.streak.currentStreak || 0;
        if (j.state) state.server = j.state;
      }
    }
  } catch {}
  showResults(summary, streak);
  renderRail();
}

// ---------- overlays ----------
function showMenu() {
  const ov = $("overlay");
  const card = $("overlay-card");
  ov.hidden = false;
  let eyebrow = "", title = "", copy = "", btn = "DRAW BLADE";
  if (state.mode === "campaign") {
    const t = CAMPAIGN[state.trialId - 1];
    eyebrow = "CAMPAIGN · TRIAL 0" + t.id + " OF 06";
    title = t.name.toUpperCase();
    copy = t.sub + ". Slice every core before it drops; three drops or one crimson mine ends the trial. Two stars at " + t.star2 + ", three stars at " + t.star3 + ".";
  } else if (state.mode === "daily") {
    eyebrow = "UTC DAILY CUT · " + state.date;
    title = "DAILY CUT";
    copy = "A 60-second seeded sky shared by every slicer today. Clear it to extend your streak.";
  } else {
    eyebrow = "ENDLESS DOJO";
    title = "ENDLESS DOJO";
    copy = "Waves accelerate every 12 seconds. Survive as long as your three lives allow.";
  }
  card.innerHTML = `
    <p class="eyebrow">${eyebrow}</p>
    <h2>${title}</h2>
    <p>${copy}</p>
    <p>Swipe or drag across cores. Cut through the center for <b>PRECISION</b>; slice several cores in one stroke for a <b>COMBO</b>.</p>
    <div class="overlay-actions"><button type="button" class="btn primary" id="btn-start">${btn}</button></div>`;
  $("btn-start").addEventListener("click", () => { audio.unlock?.(); startRun(); });
}

function showResults(s, streak) {
  const ov = $("overlay");
  const card = $("overlay-card");
  ov.hidden = false;
  const cleared = s.mode === "endless" ? s.score > 0 : s.status === "cleared";
  const stars = "★".repeat(s.stars) + "☆".repeat(3 - s.stars);
  const title = s.mode === "endless" ? "DOJO RUN OVER" : cleared ? "TRIAL CLEARED" : s.failReason === "mine" ? "MINE DETONATED" : "CORES DROPPED";
  const nextOk = s.mode === "campaign" && s.stars >= 1 && state.trialId < 6;
  card.innerHTML = `
    <p class="eyebrow">${modeLabel()}</p>
    <h2>${title}</h2>
    <div class="stars">${stars}</div>
    <div class="result-grid">
      <div><span>SCORE</span><b>${s.score}</b></div>
      <div><span>PRECISION</span><b>${s.precision}/${s.sliced}</b></div>
      <div><span>BEST COMBO</span><b>×${Math.max(1, s.bestCombo)}</b></div>
      <div><span>MISSED</span><b>${s.missed}</b></div>
      <div><span>SHARDS</span><b>+${s.shards}</b></div>
      <div><span>TIME</span><b>${s.time.toFixed(1)}s</b></div>
    </div>
    ${s.mode === "daily" ? `<p>Daily streak: <b>${streak}</b> day${streak === 1 ? "" : "s"}</p>` : ""}
    <div class="overlay-actions">
      ${nextOk ? '<button type="button" class="btn primary" id="btn-next">NEXT TRIAL</button>' : ""}
      <button type="button" class="btn ${nextOk ? "" : "primary"}" id="btn-retry">RETRY</button>
      <button type="button" class="btn" id="btn-result-share">SHARE CARD</button>
      <button type="button" class="btn" id="btn-result-locker">LOCKER</button>
    </div>`;
  $("btn-retry").addEventListener("click", startRun);
  if (nextOk) $("btn-next").addEventListener("click", () => { state.trialId++; prepareRun(); renderRail(); });
  $("btn-result-share").addEventListener("click", copyShare);
  $("btn-result-locker").addEventListener("click", openLocker);
}

// ---------- HUD / rail ----------
function updateHud() {
  const run = state.run;
  if (!run) return;
  $("hud-score").textContent = String(run.score);
  const live = run.stroke ? run.stroke.hits : 0;
  $("hud-combo").textContent = "×" + Math.max(1, live, live ? 0 : run.bestCombo);
  const lives = Math.max(0, run.lives);
  $("hud-lives").textContent = "◆".repeat(lives) + "◇".repeat(3 - lives);
  $("stat-sliced").textContent = String(run.sliced);
  $("stat-precision").textContent = run.sliced ? run.precision + "/" + run.sliced : "0";
  $("stat-bestcombo").textContent = "×" + Math.max(1, run.bestCombo);
}

function renderLockerBits() {
  $("hud-shards").textContent = String(state.locker.shards);
  $("locker-shards").textContent = String(state.locker.shards);
  $("stat-blade").textContent = cosmeticFor(state.locker.equipped.trail).name;
  const pal = THEME_PALETTES[state.locker.equipped.theme] || THEME_PALETTES["standard-steel"];
  document.documentElement.style.setProperty("--theme-bg0", pal.bg0);
  document.documentElement.style.setProperty("--theme-bg1", pal.bg1);
  document.documentElement.style.setProperty("--theme-line", pal.line);
}

function renderRail() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("trials-panel").hidden = state.mode !== "campaign";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  const list = $("trial-list");
  list.innerHTML = "";
  let total = 0;
  for (const t of CAMPAIGN) {
    const st = state.progress.stars[t.id] || 0;
    total += st;
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const locked = !unlockedTrial(t.id);
    b.className = "trial" + (t.id === state.trialId ? " current" : "") + (locked ? " locked" : "");
    b.innerHTML = `<span class="num">0${t.id}</span><span class="nm">${t.name}<small>${t.sub}</small></span><span class="st">${locked ? "LOCK" : "★".repeat(st) + "☆".repeat(3 - st)}</span>`;
    b.addEventListener("click", () => {
      if (locked) return;
      state.trialId = t.id;
      prepareRun();
      renderRail();
    });
    li.appendChild(b);
    list.appendChild(li);
  }
  $("trial-stars-total").textContent = total + "/18★";
  $("daily-date").textContent = state.date;
  $("daily-best").textContent = state.progress.dailyBest[state.date] ? String(state.progress.dailyBest[state.date]) : "—";
  const streak = state.server?.streak?.currentStreak ?? 0;
  $("daily-streak").textContent = streak + (streak === 1 ? " day" : " days");
  $("endless-best").textContent = String(state.progress.endlessBest);
  $("mode-label").textContent = modeLabel();
}

// ---------- share ----------
async function copyShare() {
  const s = state.lastSummary || (state.run ? summarize(state.run) : null);
  if (!s) return;
  const streak = state.server?.streak?.currentStreak ?? 0;
  const text = buildShareCard(s, { date: state.date, streak: s.mode === "daily" ? streak : 0 });
  const pre = $("share-card");
  pre.hidden = false;
  pre.textContent = text;
  try { await navigator.clipboard.writeText(text); } catch {}
}

// ---------- locker UI ----------
const SLOT_LABEL = { theme: "DOJO THEME", trail: "BLADE TRAIL", badge: "SPIRE BADGE" };
function swatch(id) { return cosmeticFor(id).trail.glow; }

function renderLocker() {
  const slots = $("locker-slots");
  slots.innerHTML = "";
  for (const slot of ["theme", "trail", "badge"]) {
    const div = document.createElement("div");
    div.className = "slot";
    div.innerHTML = `<h3>${SLOT_LABEL[slot]}</h3><div class="opts"></div>`;
    const opts = div.querySelector(".opts");
    for (const id of COSMETIC_IDS) {
      const c = document.createElement("button");
      c.type = "button";
      const owned = isOwned(state.locker, id);
      c.className = "chip" + (state.locker.equipped[slot] === id ? " on" : "");
      c.disabled = !owned;
      c.innerHTML = `<span class="sw" style="background:${swatch(id)}"></span>${cosmeticFor(id).name.toUpperCase()}${owned ? "" : " 🔒"}`;
      c.addEventListener("click", () => {
        const r = equip(state.locker, slot, id);
        if (r.ok) { state.locker = r.locker; saveLocker(); renderLocker(); }
      });
      opts.appendChild(c);
    }
    slots.appendChild(div);
  }
  const packs = $("locker-packs");
  packs.innerHTML = "";
  for (const p of PACKS) {
    const owned = p.id === "standard-steel" || state.locker.owned.includes(p.id) || p.unlocks.every((u) => isOwned(state.locker, u));
    const div = document.createElement("div");
    div.className = "pack" + (owned ? " owned" : "");
    const cos = cosmeticFor(p.unlocks[0]);
    div.innerHTML = `
      <div class="preview"><canvas width="200" height="54" data-pack="${p.unlocks[0]}"></canvas></div>
      <h3>${p.name}</h3>
      <div class="price">${p.priceLabel}${p.shardCost ? " · " + p.shardCost + " shards" : ""}</div>
      <p>${p.blurb}</p>`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn" + (owned ? "" : " primary");
    if (owned) { btn.textContent = "OWNED"; btn.disabled = true; }
    else {
      btn.textContent = state.locker.shards >= p.shardCost ? "UNLOCK · " + p.shardCost + " SHARDS" : "NEED " + p.shardCost + " SHARDS";
      btn.disabled = state.locker.shards < p.shardCost;
      btn.addEventListener("click", () => {
        const r = unlockWithShards(state.locker, p.id);
        if (r.ok) {
          state.locker = r.locker;
          const first = p.unlocks[0];
          for (const slot of ["theme", "trail", "badge"]) { const e = equip(state.locker, slot, first); if (e.ok) state.locker = e.locker; }
          saveLocker();
          renderLocker();
          $("locker-note").textContent = p.name + " unlocked across your SpireLocker vault.";
        }
      });
    }
    div.appendChild(btn);
    packs.appendChild(div);
    drawPreview(div.querySelector("canvas"), cos);
  }
}

function drawPreview(cv, cos) {
  const c = cv.getContext("2d");
  c.fillStyle = "#0a0f13"; c.fillRect(0, 0, 200, 54);
  c.lineCap = "round";
  c.strokeStyle = cos.trail.glow; c.lineWidth = 12 * cos.trail.width; c.globalAlpha = 0.35;
  c.beginPath(); c.moveTo(14, 42); c.quadraticCurveTo(100, -10, 186, 40); c.stroke();
  c.globalAlpha = 1;
  c.strokeStyle = cos.trail.core; c.lineWidth = 3.5;
  c.beginPath(); c.moveTo(14, 42); c.quadraticCurveTo(100, -10, 186, 40); c.stroke();
  if (cos.trail.style === "prism") {
    c.strokeStyle = cos.trail.edge; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(20, 46); c.quadraticCurveTo(100, 0, 180, 44); c.stroke();
  }
}

function openLocker() { $("locker-modal").hidden = false; renderLocker(); }
function closeLocker() { $("locker-modal").hidden = true; }

// ---------- input ----------
function playfield() {
  const size = Math.min(state.w, state.h);
  return { ox: (state.w - size) / 2, oy: (state.h - size) / 2, size };
}
function toNorm(ev) {
  const rect = canvas.getBoundingClientRect();
  const pf = playfield();
  return { x: (ev.clientX - rect.left - pf.ox) / pf.size, y: (ev.clientY - rect.top - pf.oy) / pf.size };
}
canvas.addEventListener("pointerdown", (ev) => {
  audio.unlock?.();
  if (state.phase !== "playing") return;
  ev.preventDefault();
  canvas.setPointerCapture?.(ev.pointerId);
  const p = toNorm(ev);
  state.pointerDown = true;
  beginStroke(state.run, p.x, p.y);
  record("d", p.x, p.y);
  strokeSeq++;
  state.trail.push({ x: p.x, y: p.y, life: 0.22, brk: true, sid: strokeSeq });
});
canvas.addEventListener("pointermove", (ev) => {
  const p = toNorm(ev);
  if (!state.pointerDown || state.phase !== "playing") return;
  const events = typeof ev.getCoalescedEvents === "function" ? ev.getCoalescedEvents() : [];
  const pts = events.length ? events.map(toNorm) : [p];
  for (const q of pts) {
    moveStroke(state.run, q.x, q.y);
    record("m", q.x, q.y);
    state.trail.push({ x: q.x, y: q.y, life: 0.22, sid: strokeSeq });
  }
  handleEvents();
  updateHud();
});
function releasePointer() {
  if (!state.pointerDown) return;
  state.pointerDown = false;
  if (state.run && state.run.stroke) {
    record("u", state.run.stroke.x, state.run.stroke.y);
    endStroke(state.run);
    handleEvents();
    updateHud();
  }
}
canvas.addEventListener("pointerup", releasePointer);
canvas.addEventListener("pointercancel", releasePointer);
window.addEventListener("keydown", (ev) => {
  if (ev.code === "Space" && state.phase !== "playing" && $("locker-modal").hidden) { ev.preventDefault(); startRun(); }
  if (ev.code === "Escape") closeLocker();
});

// ---------- render ----------
function drawBackground(w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  const cs = getComputedStyle(document.documentElement);
  g.addColorStop(0, cs.getPropertyValue("--theme-bg1").trim() || "#172129");
  g.addColorStop(1, cs.getPropertyValue("--theme-bg0").trim() || "#0e1419");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // moon gate
  const cx = w * 0.5, cy = h * 0.42, R = Math.min(w, h) * 0.34;
  ctx.save();
  ctx.strokeStyle = "rgba(201,162,90,0.22)";
  ctx.lineWidth = Math.max(2, R * 0.035);
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = "rgba(201,162,90,0.10)";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.86, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "rgba(190, 215, 230, 0.035)";
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.86, 0, Math.PI * 2); ctx.fill();
  // radial spokes
  ctx.strokeStyle = "rgba(201,162,90,0.07)";
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.86, cy + Math.sin(a) * R * 0.86); ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.stroke();
  }
  ctx.restore();
  // vertical lacquer slats
  ctx.strokeStyle = "rgba(255,255,255,0.025)";
  for (let x = 0; x < w; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  // floor band
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(0, h * 0.93, w, h * 0.07);
  ctx.fillStyle = "rgba(201,162,90,0.55)";
  ctx.fillRect(0, h * 0.93, w, 2);
  // hanging banners
  const badge = cosmeticFor(state.locker.equipped.badge);
  for (const bx of [w * 0.08, w * 0.92]) {
    const bw = Math.max(18, w * 0.045);
    ctx.fillStyle = "rgba(20, 12, 10, 0.85)";
    ctx.fillRect(bx - bw / 2, 0, bw, h * 0.26);
    ctx.beginPath();
    ctx.moveTo(bx - bw / 2, h * 0.26); ctx.lineTo(bx, h * 0.22); ctx.lineTo(bx + bw / 2, h * 0.26);
    ctx.fillStyle = cs.getPropertyValue("--theme-bg0").trim() || "#0e1419";
    ctx.fill();
    ctx.fillStyle = badge.trail.glow;
    ctx.fillRect(bx - bw / 2, h * 0.2, bw, 3);
    ctx.fillStyle = "rgba(201,162,90,0.8)";
    ctx.fillRect(bx - bw / 2 - 3, 0, bw + 6, 4);
  }
}

function drawCore(o, w, h, t) {
  const pf = playfield();
  const x = pf.ox + o.x * pf.size, y = pf.oy + o.y * pf.size, r = o.r * pf.size;
  if (o.kind === "mine") {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 1.4 + o.id);
    ctx.fillStyle = "#3a0d0d";
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rr = i % 2 ? r * 0.78 : r * 1.22;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
    g.addColorStop(0, "#ff8a7a"); g.addColorStop(0.5, "#d8262a"); g.addColorStop(1, "#5c0b0e");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#ffd2c8"; ctx.lineWidth = Math.max(1.5, r * 0.1);
    ctx.beginPath(); ctx.moveTo(-r * 0.3, -r * 0.3); ctx.lineTo(r * 0.3, r * 0.3); ctx.moveTo(r * 0.3, -r * 0.3); ctx.lineTo(-r * 0.3, r * 0.3); ctx.stroke();
    ctx.restore();
    // danger ring
    ctx.strokeStyle = "rgba(255,80,70," + (0.35 + 0.25 * Math.sin(t * 8)) + ")";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, r * 1.45, 0, Math.PI * 2); ctx.stroke();
    return;
  }
  const hue = CORE_HUES[o.hue % CORE_HUES.length];
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = hue[1];
  ctx.shadowBlur = r * 0.9;
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
  g.addColorStop(0, hue[0]); g.addColorStop(0.55, hue[1]); g.addColorStop(1, hue[2]);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  // faceted energy core
  ctx.rotate(t * 0.8 + o.id);
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = Math.max(1, r * 0.06);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.lineTo(Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62);
  }
  ctx.closePath(); ctx.stroke();
  // precision equator ring
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.beginPath(); ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.beginPath(); ctx.arc(0, 0, r * 0.1, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawHalves(w, h) {
  for (const p of state.halves) {
    const pf = playfield();
    const x = pf.ox + p.x * pf.size, y = pf.oy + p.y * pf.size, r = p.r * pf.size;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.2));
    ctx.translate(x, y);
    ctx.rotate(p.angle);
    const off = p.side * r * 0.3;
    ctx.translate(0, off);
    ctx.beginPath();
    ctx.rect(-r * 1.5, p.side < 0 ? -r * 1.5 : 0, r * 3, r * 1.5);
    ctx.clip();
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
    g.addColorStop(0, p.hue[0]); g.addColorStop(0.55, p.hue[1]); g.addColorStop(1, p.hue[2]);
    ctx.fillStyle = g;
    ctx.shadowColor = p.hue[1];
    ctx.shadowBlur = r * 0.45;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.92)";
    ctx.lineWidth = Math.max(1.5, r * 0.08);
    ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.stroke();
    ctx.restore();
  }
}

function drawTrail() {
  const tr = state.trail;
  if (tr.length < 2) return;
  const cos = cosmeticFor(state.locker.equipped.trail).trail;
  const pf = playfield();
  const w = pf.size, h = pf.size;
  ctx.save();
  ctx.translate(pf.ox, pf.oy);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 1; i < tr.length; i++) {
    const a = tr[i - 1], b = tr[i];
    if (b.brk) continue;
    const life = Math.max(0, b.life / 0.22);
    const width = (2 + 12 * life) * cos.width * (w / 900 + 0.4);
    ctx.globalAlpha = 0.28 * life;
    ctx.strokeStyle = cos.glow;
    ctx.lineWidth = width * 2.2;
    ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h); ctx.stroke();
    ctx.globalAlpha = 0.95 * life;
    ctx.strokeStyle = cos.core;
    ctx.lineWidth = width * 0.55;
    ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h); ctx.stroke();
    if (cos.style === "brass" || cos.style === "prism") {
      ctx.globalAlpha = 0.7 * life;
      ctx.strokeStyle = cos.edge;
      ctx.lineWidth = Math.max(1, width * 0.18);
      ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h + width * 0.6); ctx.lineTo(b.x * w, b.y * h + width * 0.6); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawParticles(w, h) {
  for (const p of state.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
    ctx.fillStyle = p.color;
    const pf = playfield();
    const x = pf.ox + p.x * pf.size, y = pf.oy + p.y * pf.size;
    if (p.kind === "crystal" || p.kind === "shard") {
      ctx.translate(x, y); ctx.rotate(p.life * 9);
      ctx.fillRect(-3, -3, 6, 6);
    } else {
      ctx.beginPath(); ctx.arc(x, y, p.kind === "ember" ? 3.2 : 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  for (const f of state.floats) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.3));
    ctx.fillStyle = f.color;
    ctx.font = (f.big ? "700 30px " : "700 15px ") + "Arial Narrow, sans-serif";
    ctx.textAlign = "center";
    ctx.shadowColor = "#000"; ctx.shadowBlur = 6;
    const pf = playfield(); ctx.fillText(f.text, pf.ox + f.x * pf.size, pf.oy + f.y * pf.size);
    ctx.restore();
  }
}

function render(time) {
  fitCanvas();
  const w = state.w, h = state.h;
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  ctx.save();
  if (state.shake > 0) ctx.translate((Math.random() - 0.5) * 14 * state.shake, (Math.random() - 0.5) * 14 * state.shake);
  drawBackground(w, h);
  const run = state.run;
  if (run) {
    for (const o of run.objects) if (!o.gone) drawCore(o, w, h, time);
  }
  drawHalves(w, h);
  drawParticles(w, h);
  drawTrail();
  if (state.flash > 0) {
    ctx.fillStyle = "rgba(226, 59, 59," + 0.35 * state.flash + ")";
    ctx.fillRect(0, 0, w, h);
  }
  // timer bar for daily
  if (run && state.mode === "daily" && state.phase === "playing") {
    const frac = Math.min(1, run.time / GAMEPLAY_STATS.dailySeconds);
    ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(0, 0, w, 5);
    ctx.fillStyle = "#c9a25a"; ctx.fillRect(0, 0, w * (1 - frac), 5);
  }
  ctx.restore();
}

function updateFx(dt) {
  if (state.holdFx && state.phase === "playing") return;
  for (const p of state.trail) p.life -= dt;
  state.trail = state.trail.filter((p) => p.life > 0);
  for (const p of state.halves) {
    p.vy += 1.6 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.life -= dt;
  }
  state.halves = state.halves.filter((p) => p.life > 0 && p.y < 1.2);
  for (const p of state.particles) {
    p.vy += 0.9 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.life -= dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const f of state.floats) { f.y -= 0.12 * dt; f.life -= dt; }
  state.floats = state.floats.filter((f) => f.life > 0);
  state.shake = Math.max(0, state.shake - dt * 2.2);
  state.flash = Math.max(0, state.flash - dt * 1.8);
  if (state.bannerTimer > 0) {
    state.bannerTimer -= dt;
    if (state.bannerTimer <= 0) $("banner").hidden = true;
  }
}

let finishing = false;
let strokeSeq = 0;
function frame(now) {
  const t = now / 1000;
  const dt = Math.min(0.1, state.lastFrame ? t - state.lastFrame : 0.016);
  state.lastFrame = t;
  if (state.phase === "playing" && state.run) {
    state.acc += dt;
    let guard = 0;
    while (state.acc >= DT && guard++ < 8) {
      stepTick(state.run);
      state.acc -= DT;
      handleEvents();
      if (state.run.status !== "playing") break;
    }
    updateHud();
    if (state.run.status !== "playing" && !finishing) {
      finishing = true;
      releasePointer();
      finishRun().finally(() => { finishing = false; });
    }
  }
  updateFx(dt);
  render(t);
  requestAnimationFrame(frame);
}

// ---------- wiring ----------
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  prepareRun();
  renderRail();
}));
$("btn-daily-start").addEventListener("click", startRun);
$("btn-endless-start").addEventListener("click", startRun);
$("btn-share").addEventListener("click", copyShare);
$("btn-locker").addEventListener("click", openLocker);
$("btn-locker-close").addEventListener("click", closeLocker);
$("locker-modal").addEventListener("click", (e) => { if (e.target === $("locker-modal")) closeLocker(); });
$("btn-sound").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-sound").textContent = m ? "SFX OFF" : "SFX ON";
});
$("btn-sound").textContent = audio.muted ? "SFX OFF" : "SFX ON";

window.addEventListener("storage", (e) => {
  if (e.key === "spire_locker_v1") { state.locker = readLocker(safeStorage()); renderLockerBits(); }
});

async function boot() {
  fitCanvas();
  try {
    const s = await (await fetch("/api/state")).json();
    if (s && typeof s.revision === "number") {
      state.revision = s.revision;
      state.server = s;
      if (s.today) state.date = s.today;
      for (const l of s.levels || []) {
        const m = /^trial:(\d+)$/.exec(l.levelId);
        if (m) state.progress.stars[m[1]] = Math.max(state.progress.stars[m[1]] || 0, l.stars || 0);
      }
    }
  } catch {}
  // resume at highest unlocked trial
  for (let i = 6; i >= 1; i--) if (unlockedTrial(i)) { state.trialId = i; break; }
  renderLockerBits();
  prepareRun();
  renderRail();
  requestAnimationFrame(frame);
}

window.__SPIRESLASH__ = {
  state,
  startRun,
  prepareRun,
  setMode(mode) { state.mode = mode; prepareRun(); renderRail(); },
  selectTrial(id) { state.mode = "campaign"; state.trialId = id; prepareRun(); renderRail(); },
  openLocker,
  /** Demo: run the expert bot visually for a few seconds and freeze mid-action for screenshots. */
  async demo(seconds = 6, { finish = false } = {}) {
    startRun();
    const { inputs } = botInputs(optionsForMode());
    const target = Math.floor(seconds * 60);
    let i = 0;
    while (state.run.status === "playing" && (finish || state.run.tick < target)) {
      while (i < inputs.length && inputs[i].t <= state.run.tick) {
        const e = inputs[i++];
        if (e.k === "d") { beginStroke(state.run, e.x, e.y); if (e.k === "d") strokeSeq++;
        state.trail.push({ x: e.x, y: e.y, life: 0.22, brk: e.k === "d", sid: strokeSeq }); }
        else if (e.k === "m") { moveStroke(state.run, e.x, e.y); if (e.k === "d") strokeSeq++;
        state.trail.push({ x: e.x, y: e.y, life: 0.22, brk: e.k === "d", sid: strokeSeq }); }
        else endStroke(state.run);
        state.inputs.push(e);
      }
      stepTick(state.run);
      handleEvents();
      updateFx(DT);
      for (const p of state.trail) p.life = Math.max(p.life, 0.12);
    }
    $("banner").hidden = true;
    state.trail = state.trail.filter((p) => p.sid >= strokeSeq - 1).map((p) => ({ ...p, life: 0.22 }));
    state.floats = state.floats.slice(-1);
    for (const p of state.halves) p.life = Math.max(p.life, 0.8);
    state.holdFx = true;
    updateHud();
    render(state.run.time);
    return summarize(state.run);
  },
  equipPack(id) {
    if (!state.locker.owned.includes(id)) state.locker.owned.push(id);
    for (const slot of ["theme", "trail", "badge"]) { const r = equip(state.locker, slot, getPack(id)?.unlocks?.[0] || id); if (r.ok) state.locker = r.locker; }
    saveLocker();
    render(0);
  }
};

window.__FORGE_SMOKE__ = async () => {
  const s = await window.__SPIRESLASH__.demo(5);
  return { ok: s.sliced > 0 && document.documentElement.scrollWidth <= window.innerWidth, sliced: s.sliced, score: s.score };
};

boot();

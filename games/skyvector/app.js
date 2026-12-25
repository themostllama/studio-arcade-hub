// SkyVector client — TRACON scope renderer, vector drag controls, procedural radio audio.
import {
  AIRPORTS,
  PERF,
  SCOPE_NM,
  SEP_NM,
  WARN_NM,
  angDiff,
  applyCommand,
  autopilotCommands,
  buildScenario,
  buildShareCard,
  createSim,
  dist,
  hdgVec,
  isActive,
  localizerGeometry,
  norm360,
  runwayById,
  separationPairs,
  starsFor,
  stepSim,
  utcDateKey
} from "./shared/atc.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "skyvector_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const SIM_PER_SEC = 2.2; // sim ticks per real second (TIME_SCALE handles motion pacing)

const state = {
  mode: "campaign",
  airportId: 1,
  date: utcDateKey(),
  wave: 1,
  seed: "",
  scenario: null,
  sim: null,
  selected: null,
  paused: false,
  log: [],
  sessionId: null,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  drag: null,
  hover: null,
  sweep: 0,
  lastFrame: performance.now(),
  acc: 0,
  finished: false,
  bannerTimer: 0,
  lastConflictBeep: -99,
  shareText: "",
  endlessScore: 0,
  labelOffsets: new Map(),
  startedAt: performance.now()
};

// ------------------------------------------------------------------ API
async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    return { res, data };
  } catch {
    return { res: { ok: false, status: 0 }, data: {} };
  }
}

async function loadProgress() {
  const { data } = await api("/api/bootstrap");
  if (typeof data.revision === "number") state.revision = data.revision;
  if (Array.isArray(data.levels)) state.progress.levels = data.levels;
  if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
  if (data.streak && typeof data.streak.currentStreak === "number") state.progress.streak = data.streak.currentStreak;
  if (Array.isArray(data.leaderboard)) state.progress.leaderboard = data.leaderboard;
}

// ------------------------------------------------------------------ audio (procedural)
let actx = null;
function ctx() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function tone({ freq = 440, end = null, dur = 0.12, type = "sine", gain = 0.08, delay = 0 }) {
  if (audio.isMuted()) return;
  const c = ctx();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (end) o.frequency.exponentialRampToValueAtTime(Math.max(30, end), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}
function noiseClick(dur = 0.035, gain = 0.12, hp = 1800) {
  if (audio.isMuted()) return;
  const c = ctx();
  if (!c) return;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "highpass";
  f.frequency.value = hp;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination);
  src.start();
}
const sfx = {
  sweep: () => tone({ freq: 1320, dur: 0.09, type: "sine", gain: 0.025 }),
  mic: () => { noiseClick(0.03, 0.14, 2200); tone({ freq: 180, end: 120, dur: 0.05, type: "square", gain: 0.03, delay: 0.03 }); },
  select: () => tone({ freq: 880, dur: 0.05, type: "triangle", gain: 0.05 }),
  conflict: () => { tone({ freq: 980, dur: 0.11, type: "square", gain: 0.07 }); tone({ freq: 980, dur: 0.11, type: "square", gain: 0.07, delay: 0.17 }); },
  warn: () => tone({ freq: 660, dur: 0.08, type: "triangle", gain: 0.035 }),
  touchdown: () => { tone({ freq: 784, dur: 0.16, type: "sine", gain: 0.07 }); tone({ freq: 1175, dur: 0.28, type: "sine", gain: 0.06, delay: 0.12 }); },
  capture: () => tone({ freq: 520, end: 780, dur: 0.12, type: "sine", gain: 0.04 }),
  bad: () => tone({ freq: 300, end: 160, dur: 0.3, type: "sawtooth", gain: 0.05 }),
  win: () => { [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.22, type: "triangle", gain: 0.06, delay: i * 0.11 })); }
};

function syncMuteButton() {
  const m = audio.isMuted();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
}

// ------------------------------------------------------------------ session
function starsForAirport(id) {
  const l = state.progress.levels.find((x) => x.levelId === "campaign:" + id);
  return l ? l.stars : 0;
}
function unlockedCount() {
  let n = 1;
  for (let i = 1; i < AIRPORTS.length; i++) {
    if (starsForAirport(i) > 0) n = i + 1; else break;
  }
  return Math.max(n, 1);
}

async function startSession() {
  const body = { expectedRevision: state.revision, mode: state.mode, airportId: state.airportId, date: state.date, wave: state.wave, seed: state.seed };
  state.sessionId = null;
  const { res, data } = await api("/api/session/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  let scenario;
  if (res.ok && data.scenario) {
    scenario = data.scenario;
    state.sessionId = data.sessionId;
    if (typeof data.revision === "number") state.revision = data.revision;
  } else {
    if (res.status === 409 && typeof data.currentRevision === "number") state.revision = data.currentRevision;
    scenario = buildScenario(body);
  }
  state.scenario = scenario;
  state.sim = createSim(scenario);
  state.log = [];
  state.selected = null;
  state.finished = false;
  state.paused = false;
  state.acc = 0;
  state.startedAt = performance.now();
  state.labelOffsets.clear();
  $("result").hidden = true;
  $("banner").hidden = true;
  $("btn-pause").textContent = "PAUSE";
  // pick first track
  const first = state.sim.aircraft.find(isActive);
  if (first) state.selected = first.id;
  renderChrome();
  radio(scenario.airport.facility + " · " + scenario.label + " · GOAL " + scenario.goal + " LANDED");
}

function radio(text) {
  $("radio-log").textContent = text;
}

function issue(cmd) {
  const sim = state.sim;
  if (!sim || sim.status !== "running" || state.finished) return;
  const r = applyCommand(sim, cmd);
  if (r.ok) {
    state.log.push({ tick: sim.tick, ...cmd });
    sfx.mic();
  }
  radio(r.message.toUpperCase());
  renderPanels();
}

// ------------------------------------------------------------------ rendering chrome
function renderChrome() {
  const sc = state.scenario;
  $("facility-label").textContent = sc.airport.facility + " · " + sc.airport.icao;
  $("scenario-kicker").textContent = (state.mode === "daily" ? "DAILY APPROACH " + state.date : state.mode === "endless" ? "ENDLESS TRAFFIC · WAVE " + state.wave : "SECTOR 0" + sc.airport.id) + " · " + sc.airport.name.toUpperCase();
  $("scenario-name").textContent = state.mode === "daily" ? "Daily Approach" : state.mode === "endless" ? "Wave " + state.wave + " · " + sc.airport.name : sc.airport.name;
  $("scenario-brief").textContent = sc.airport.brief;
  $("wind-line").textContent = "WIND " + String(sc.airport.wind.dir).padStart(3, "0") + "/" + String(sc.airport.wind.kt).padStart(2, "0") + " · REV " + state.revision;

  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("airport-list").hidden = state.mode !== "campaign";
  $("left-label").textContent = state.mode === "campaign" ? "AIRSPACE CAMPAIGN" : state.mode === "daily" ? "DAILY APPROACH" : "ENDLESS TRAFFIC";

  const list = $("airport-list");
  list.innerHTML = "";
  const unlocked = unlockedCount();
  for (const a of AIRPORTS) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const st = starsForAirport(a.id);
    b.innerHTML = '<span class="num">0' + a.id + '</span><span>' + a.name.toUpperCase() + '</span><span class="stars">' + "★".repeat(st) + "☆".repeat(3 - st) + "</span>";
    b.classList.toggle("active", a.id === state.airportId);
    b.disabled = a.id > unlocked;
    if (b.disabled) b.title = "Clear the previous sector to unlock";
    b.addEventListener("click", () => { state.airportId = a.id; startSession(); });
    li.appendChild(b);
    list.appendChild(li);
  }
  $("daily-date").textContent = state.date + " UTC";
  if (state.mode === "daily") $("daily-airport").textContent = sc.airport.icao + " · " + sc.airport.name.toUpperCase();
  $("daily-streak").textContent = "STREAK " + state.progress.streak;
  $("endless-wave").textContent = "WAVE " + state.wave;
  const best = state.progress.leaderboard.reduce((m, e) => Math.max(m, e.score || 0), 0);
  $("endless-best").textContent = "BEST " + best;

  const rb = $("rwy-buttons");
  rb.innerHTML = "";
  for (const r of sc.airport.runways) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "step rwy";
    b.dataset.rwy = r.id;
    b.textContent = "RWY " + r.id;
    b.addEventListener("click", () => { if (state.selected) issue({ type: "runway", id: state.selected, value: r.id }); });
    rb.appendChild(b);
  }
  renderPanels();
}

function fmtAlt(ft) { return String(Math.round(ft / 100)).padStart(3, "0"); }
function fmtHdg(h) { const v = Math.round(norm360(h)) % 360; return String(v === 0 ? 360 : v).padStart(3, "0"); }

function renderPanels() {
  const sim = state.sim;
  if (!sim) return;
  const strips = $("strips");
  strips.innerHTML = "";
  const visible = sim.aircraft.filter((a) => isActive(a) || (a.doneAt != null && sim.tick - a.doneAt < 12));
  for (const a of visible) {
    const li = document.createElement("li");
    li.className = "strip" + (a.id === state.selected ? " sel" : "") + (a.conflict ? " conflict" : a.warn ? " warn" : "") + (a.type === "priority" ? " priority" : "") + (a.phase === "final" ? " final" : "");
    const typeTag = a.type === "priority" ? "LOW FUEL" : a.type.toUpperCase();
    const st = isActive(a) ? fmtAlt(a.alt) + " " + fmtAlt(a.targetAlt) + " · " + Math.round(a.spd) + "KT · " + a.runway : a.phase.toUpperCase();
    const fuel = a.type === "priority" && isActive(a) ? ' <span class="fuel-low">F' + Math.max(0, Math.round(a.fuel)) + "</span>" : "";
    li.innerHTML = '<span class="cs">' + a.callsign + '</span><span>' + typeTag + fuel + '</span><span class="sub">' + st + "</span>";
    li.addEventListener("click", () => { if (isActive(a)) { state.selected = a.id; sfx.select(); renderPanels(); } });
    strips.appendChild(li);
  }
  $("stat-tracks").textContent = String(sim.aircraft.filter(isActive).length);

  if (state.selected && !sim.aircraft.some((x) => x.id === state.selected && isActive(x))) {
    const n = sim.aircraft.find(isActive);
    state.selected = n ? n.id : null;
  }
  if (!state.selected) {
    const n = sim.aircraft.find(isActive);
    if (n) state.selected = n.id;
  }
  const a = sim.aircraft.find((x) => x.id === state.selected && isActive(x));
  if (a) {
    $("sel-callsign").textContent = a.callsign;
    $("sel-type").textContent = a.phase === "final" ? "ILS " + a.runway : a.type === "priority" ? "LOW FUEL" : a.type.toUpperCase();
    $("sel-type").className = "tag" + (a.type === "priority" ? " priority" : "");
    $("sel-alt").textContent = fmtAlt(a.alt);
    $("sel-aalt").textContent = a.phase === "final" ? "GS" : fmtAlt(a.targetAlt);
    $("sel-spd").textContent = String(Math.round(a.spd));
    $("sel-hdg").textContent = fmtHdg(a.hdg);
    $("sel-rwy").textContent = a.runway;
    $("sel-fuel").textContent = String(Math.max(0, Math.round(a.fuel)));
    $("alt-readout").textContent = fmtAlt(a.targetAlt);
    $("spd-readout").textContent = String(Math.round(a.targetSpd));
    $("hdg-readout").textContent = fmtHdg(a.targetHdg);
    $("approach-rwy").textContent = a.runway;
    document.querySelectorAll("#rwy-buttons .rwy").forEach((b) => b.classList.toggle("active", b.dataset.rwy === a.runway));
  } else {
    $("sel-callsign").textContent = "— — —";
    $("sel-type").textContent = "NO TRACK";
    $("sel-type").className = "tag";
    for (const id of ["sel-alt", "sel-aalt", "sel-spd", "sel-hdg", "sel-rwy", "sel-fuel", "alt-readout", "spd-readout", "hdg-readout"]) $(id).textContent = "—";
    document.querySelectorAll("#rwy-buttons .rwy").forEach((b) => b.classList.remove("active"));
  }
  $("stat-landed").textContent = sim.landed + "/" + state.scenario.goal;
  $("stat-score").textContent = String(Math.round(sim.score + (state.mode === "endless" ? state.endlessScore : 0)));
  $("stat-loss").textContent = sim.sepLosses + "/" + state.scenario.sepLossLimit;
  $("stat-loss").style.color = sim.sepLosses > 0 ? "var(--crimson)" : "";
  $("stat-ga").textContent = String(sim.goArounds);
  const left = Math.max(0, state.scenario.duration - sim.tick);
  $("stat-time").textContent = String(Math.ceil(left));
  const mm = String(Math.floor(sim.tick / 60)).padStart(2, "0");
  const ss = String(Math.floor(sim.tick % 60)).padStart(2, "0");
  $("clock").textContent = "T+" + mm + ":" + ss;
}

// ------------------------------------------------------------------ scope drawing
const canvas = $("scope");
const g = canvas.getContext("2d");
let view = { size: 600, cx: 300, cy: 300, scale: 12 };

function resizeScope() {
  const wrap = canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  const size = Math.max(200, Math.floor(Math.min(rect.width, rect.height)) - 4);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = size + "px";
  canvas.style.height = size + "px";
  canvas.width = Math.floor(size * dpr);
  canvas.height = Math.floor(size * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  view = { size, cx: size / 2, cy: size / 2, scale: (size / 2 - 18) / (SCOPE_NM + 1) };
}
const sx = (x) => view.cx + x * view.scale;
const sy = (y) => view.cy - y * view.scale;
function pointerNM(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: (ev.clientX - r.left - view.cx) / view.scale, y: -(ev.clientY - r.top - view.cy) / view.scale };
}

function drawScope(dt) {
  const sim = state.sim;
  const { size, cx, cy, scale } = view;
  g.clearRect(0, 0, size, size);
  // glass
  g.fillStyle = "#07120e";
  g.fillRect(0, 0, size, size);
  const vg = g.createRadialGradient(cx, cy, size * 0.1, cx, cy, size * 0.72);
  vg.addColorStop(0, "rgba(41,242,156,0.045)");
  vg.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = vg;
  g.fillRect(0, 0, size, size);

  // video map grid (subtle)
  g.strokeStyle = "rgba(41,242,156,0.05)";
  g.lineWidth = 1;
  for (let k = -20; k <= 20; k += 5) {
    g.beginPath(); g.moveTo(sx(k), 0); g.lineTo(sx(k), size); g.stroke();
    g.beginPath(); g.moveTo(0, sy(k)); g.lineTo(size, sy(k)); g.stroke();
  }

  // range rings
  g.strokeStyle = "rgba(41,242,156,0.22)";
  for (const rr of [5, 10, 15, 20]) {
    g.beginPath();
    g.arc(cx, cy, rr * scale, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = "rgba(41,242,156,0.45)";
    g.font = "9px " + "monospace";
    g.fillText(String(rr), cx + 3, cy - rr * scale + 10);
  }
  // outer boundary + compass ticks
  const R = (SCOPE_NM + 0.6) * scale;
  g.strokeStyle = "rgba(41,242,156,0.5)";
  g.lineWidth = 1.5;
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
  for (let d = 0; d < 360; d += 5) {
    const v = hdgVec(d);
    const long = d % 30 === 0;
    const r1 = R, r2 = R - (long ? 10 : 5);
    g.strokeStyle = long ? "rgba(41,242,156,0.7)" : "rgba(41,242,156,0.35)";
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(cx + v.x * r1, cy - v.y * r1); g.lineTo(cx + v.x * r2, cy - v.y * r2); g.stroke();
    if (long && size > 420) {
      g.fillStyle = "rgba(41,242,156,0.6)";
      g.font = "9px monospace";
      const lbl = String(d / 10).padStart(2, "0");
      g.fillText(lbl, cx + v.x * (R - 19) - 5, cy - v.y * (R - 19) + 3);
    }
  }
  g.lineWidth = 1;

  if (!sim) return;
  const ap = sim.scenario.airport;

  // storm cell
  if (sim.storm) {
    const st = sim.storm;
    const grd = g.createRadialGradient(sx(st.x), sy(st.y), 2, sx(st.x), sy(st.y), st.r * scale);
    grd.addColorStop(0, "rgba(255,59,59,0.55)");
    grd.addColorStop(0.55, "rgba(255,120,40,0.32)");
    grd.addColorStop(0.8, "rgba(255,184,48,0.22)");
    grd.addColorStop(1, "rgba(255,184,48,0)");
    g.fillStyle = grd;
    g.beginPath(); g.arc(sx(st.x), sy(st.y), st.r * scale, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(255,184,48,0.55)";
    g.setLineDash([3, 4]);
    g.beginPath(); g.arc(sx(st.x), sy(st.y), st.r * scale, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    g.fillStyle = "rgba(255,184,48,0.8)";
    g.font = "9px monospace";
    g.fillText("WX", sx(st.x) - 6, sy(st.y) + 3);
  }

  // runways + localizer centerlines with range ticks
  for (const rwy of ap.runways) {
    const fwd = hdgVec(rwy.hdg);
    const end = { x: rwy.x + fwd.x * rwy.len, y: rwy.y + fwd.y * rwy.len };
    // extended centerline out to 16 NM on approach side
    const far = { x: rwy.x - fwd.x * 16, y: rwy.y - fwd.y * 16 };
    g.strokeStyle = "rgba(216,255,238,0.55)";
    g.setLineDash([6, 5]);
    g.beginPath(); g.moveTo(sx(rwy.x), sy(rwy.y)); g.lineTo(sx(far.x), sy(far.y)); g.stroke();
    g.setLineDash([]);
    // range ticks every 1 NM, longer every 5
    for (let d = 1; d <= 16; d++) {
      const px = rwy.x - fwd.x * d, py = rwy.y - fwd.y * d;
      const L = d % 5 === 0 ? 0.55 : 0.28;
      g.strokeStyle = d % 5 === 0 ? "rgba(216,255,238,0.7)" : "rgba(216,255,238,0.4)";
      g.beginPath(); g.moveTo(sx(px - fwd.y * L), sy(py + fwd.x * L)); g.lineTo(sx(px + fwd.y * L), sy(py - fwd.x * L)); g.stroke();
      if (d % 5 === 0) {
        g.fillStyle = "rgba(216,255,238,0.55)";
        g.font = "8px monospace";
        g.fillText(d + "", sx(px + fwd.y * (L + 0.5)) - 3, sy(py - fwd.x * (L + 0.5)) + 3);
      }
    }
    // runway
    g.strokeStyle = "#d8ffee";
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(sx(rwy.x), sy(rwy.y)); g.lineTo(sx(end.x), sy(end.y)); g.stroke();
    g.lineWidth = 1;
    g.fillStyle = "#d8ffee";
    g.font = "bold 10px monospace";
    g.fillText(rwy.id, sx(end.x + fwd.x * 0.8) - 6, sy(end.y + fwd.y * 0.8) + 12);
  }

  // sweep arm
  state.sweep = (state.sweep + dt * 1.05) % (Math.PI * 2);
  const sweepAng = state.sweep - Math.PI / 2;
  g.save();
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
  const trail = 0.55;
  const steps = 26;
  for (let i = 0; i < steps; i++) {
    const a0 = sweepAng - trail * (i + 1) / steps;
    const a1 = sweepAng - trail * i / steps;
    g.fillStyle = "rgba(41,242,156," + (0.13 * (1 - i / steps)).toFixed(3) + ")";
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a0, a1); g.closePath(); g.fill();
  }
  g.strokeStyle = "rgba(120,255,190,0.85)";
  g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(sweepAng) * R, cy + Math.sin(sweepAng) * R); g.stroke();
  g.restore();
  g.lineWidth = 1;

  // aircraft
  const placed = [];
  const blocks = [];
  const act = sim.aircraft.filter(isActive);
  for (const a of sim.aircraft) {
    if (!isActive(a)) {
      if (a.doneAt != null && sim.tick - a.doneAt < 6 && a.phase === "landed") {
        g.fillStyle = "rgba(41,242,156,0.5)";
        g.font = "9px monospace";
        g.fillText("LANDED", sx(a.x) + 6, sy(a.y) - 4);
      }
      continue;
    }
    const px = sx(a.x), py = sy(a.y);
    const color = a.conflict ? "#ff3b3b" : a.warn ? "#ffb830" : "#29f29c";

    // history trail
    g.fillStyle = color;
    a.trail.forEach((p, i) => {
      g.globalAlpha = 0.15 + 0.5 * (i / a.trail.length);
      g.fillRect(sx(p[0]) - 1, sy(p[1]) - 1, 2, 2);
    });
    g.globalAlpha = 1;

    // separation ring
    if (a.conflict || a.warn || a.id === state.selected) {
      g.strokeStyle = a.conflict ? "rgba(255,59,59,0.9)" : a.warn ? "rgba(255,184,48,0.85)" : "rgba(41,242,156,0.45)";
      g.lineWidth = a.conflict ? 1.6 : 1;
      if (a.id === state.selected && !a.conflict && !a.warn) g.setLineDash([2, 3]);
      g.beginPath(); g.arc(px, py, (SEP_NM / 2) * scale, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      g.lineWidth = 1;
    }
    if (a.type === "priority") {
      g.strokeStyle = "rgba(255,184,48,0.9)";
      g.beginPath(); g.arc(px, py, 8, 0, Math.PI * 2); g.stroke();
    }

    // target symbol: primary return + secondary square
    g.fillStyle = color;
    g.fillRect(px - 1.5, py - 1.5, 3, 3);
    g.strokeStyle = color;
    g.strokeRect(px - 4.5, py - 4.5, 9, 9);
    if (a.id === state.selected) {
      g.strokeStyle = "#d8ffee";
      g.strokeRect(px - 8, py - 8, 16, 16);
    }
    // velocity vector (1 minute at current speed)
    const v = hdgVec(a.hdg);
    const vlen = (a.spd / 60) * 1.0 * 1.0; // NM per minute (display length ~ 1 min * factor)
    const vl = Math.max(1.2, vlen * 0.6);
    g.strokeStyle = color;
    g.beginPath(); g.moveTo(px + v.x * 6, py - v.y * 6); g.lineTo(px + v.x * (6 + vl * scale), py - v.y * (6 + vl * scale)); g.stroke();

    // assigned heading vector (dashed) if turning
    if (a.phase === "inbound" && Math.abs(angDiff(a.targetHdg, a.hdg)) > 3) {
      const tv = hdgVec(a.targetHdg);
      g.strokeStyle = "rgba(216,255,238,0.45)";
      g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(px, py); g.lineTo(px + tv.x * 3.5 * scale, py - tv.y * 3.5 * scale); g.stroke();
      g.setLineDash([]);
    }

    // data block placement: score candidate slots, prefer previous slot for stability
    const lines = [
      a.callsign + (a.type === "priority" ? " LF" : ""),
      fmtAlt(a.alt) + (Math.abs(a.alt - a.targetAlt) > 60 && a.phase !== "final" ? (a.targetAlt < a.alt ? "↓" : "↑") : " ") + " " + fmtAlt(a.phase === "final" ? a.alt : a.targetAlt) + (a.phase === "final" ? " ILS" : ""),
      String(Math.round(a.spd)).padStart(3, "0") + " " + a.runway + (a.type === "prop" ? " P" : a.type === "jet" ? " J" : "")
    ];
    g.font = "10px monospace";
    const w = Math.max(...lines.map((t) => g.measureText(t).width)) + 4;
    const h = 34;
    const cands = [
      { dx: 12, dy: -38 }, { dx: 12, dy: 10 }, { dx: -w - 12, dy: -38 }, { dx: -w - 12, dy: 10 },
      { dx: -w / 2, dy: -52 }, { dx: -w / 2, dy: 22 }, { dx: 22, dy: -17 }, { dx: -w - 22, dy: -17 },
      { dx: 26, dy: -60 }, { dx: -w - 26, dy: 26 }, { dx: 26, dy: 30 }, { dx: -w - 26, dy: -60 }
    ];
    const prev = state.labelOffsets.get(a.id);
    let best = null, bestScore = Infinity;
    for (const c of cands) {
      const bx = px + c.dx, by = py + c.dy;
      let score = 0;
      if (bx < 4 || bx + w > size - 4 || by < 20 || by + h > size - 18) score += 1000;
      for (const q of placed) {
        const ox = Math.min(bx + w, q.x + q.w) - Math.max(bx, q.x);
        const oy = Math.min(by + h, q.y + q.h) - Math.max(by, q.y);
        if (ox > 0 && oy > 0) score += 50 + ox * oy * 0.05;
      }
      for (const t of act) {
        const tx = sx(t.x), ty = sy(t.y);
        if (tx > bx - 7 && tx < bx + w + 7 && ty > by - 7 && ty < by + h + 7) score += t === a ? 30 : 60;
      }
      for (const rwy of ap.runways) {
        const fwd = hdgVec(rwy.hdg);
        for (let d = -1; d <= rwy.len + 1; d += 0.5) {
          const rx = sx(rwy.x + fwd.x * d), ry = sy(rwy.y + fwd.y * d);
          if (rx > bx && rx < bx + w && ry > by && ry < by + h) score += 8;
        }
      }
      if (prev && prev.dx === c.dx && prev.dy === c.dy) score -= 6;
      score += Math.hypot(c.dx + (c.dx < 0 ? w : 0), c.dy) * 0.02;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    const off = best;
    const bx = px + off.dx, by = py + off.dy;
    state.labelOffsets.set(a.id, off);
    placed.push({ x: bx, y: by, w, h });
    blocks.push({ a, px, py, bx, by, w, h, color, lines });
  }

  // separate overlapping data blocks, then draw leaders + blocks
  for (let iter = 0; iter < 14; iter++) {
    let moved = false;
    for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        const A = blocks[i], B = blocks[j];
        const ox = Math.min(A.bx + A.w, B.bx + B.w) - Math.max(A.bx, B.bx);
        const oy = Math.min(A.by + A.h, B.by + B.h) - Math.max(A.by, B.by);
        if (ox > -3 && oy > -3) {
          const push = (oy + 4) / 2;
          if (A.by <= B.by) { A.by -= push; B.by += push; } else { A.by += push; B.by -= push; }
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  for (const blk of blocks) {
    blk.by = Math.max(20, Math.min(size - 18 - blk.h, blk.by));
    blk.bx = Math.max(4, Math.min(size - 4 - blk.w, blk.bx));
  }
  for (const { a, px, py, bx, by, w, h, color, lines } of blocks) {
    g.strokeStyle = color;
    g.globalAlpha = 0.7;
    const ax = Math.max(bx, Math.min(px, bx + w)), ay = Math.max(by, Math.min(py, by + h));
    const ld = Math.hypot(ax - px, ay - py) || 1;
    g.beginPath(); g.moveTo(px + (ax - px) / ld * 7, py + (ay - py) / ld * 7); g.lineTo(ax, ay); g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = "rgba(7,18,14,0.82)";
    g.fillRect(bx, by, w, h);
    g.font = "10px monospace";
    lines.forEach((t, i) => {
      g.fillStyle = i === 0 && a.type === "priority" && !a.conflict ? "#ffb830" : color;
      g.fillText(t, bx + 2, by + 10 + i * 11);
    });
    if (a.id === state.selected) {
      g.strokeStyle = "rgba(216,255,238,0.6)";
      g.strokeRect(bx - 1, by - 1, w + 2, h + 2);
    }
  }

  // conflict connectors
  for (const p of separationPairs(sim)) {
    if (p.level !== "loss") continue;
    const A = sim.aircraft.find((x) => x.id === p.a), B = sim.aircraft.find((x) => x.id === p.b);
    g.strokeStyle = "rgba(255,59,59,0.8)";
    g.setLineDash([4, 3]);
    g.beginPath(); g.moveTo(sx(A.x), sy(A.y)); g.lineTo(sx(B.x), sy(B.y)); g.stroke();
    g.setLineDash([]);
    g.fillStyle = "#ff3b3b";
    g.font = "bold 10px monospace";
    g.fillText("CA " + p.d.toFixed(1), (sx(A.x) + sx(B.x)) / 2 + 4, (sy(A.y) + sy(B.y)) / 2 - 4);
  }

  // drag vector preview
  if (state.drag && state.drag.active) {
    const a = sim.aircraft.find((x) => x.id === state.drag.id);
    if (a) {
      const h = state.drag.hdg;
      const v = hdgVec(h);
      g.strokeStyle = "#d8ffee";
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(sx(a.x), sy(a.y)); g.lineTo(sx(a.x) + v.x * 7 * scale, sy(a.y) - v.y * 7 * scale); g.stroke();
      g.lineWidth = 1;
      // heading ticks every 10 degrees around aircraft
      g.strokeStyle = "rgba(216,255,238,0.35)";
      for (let d = 0; d < 360; d += 10) {
        const tv = hdgVec(d);
        g.beginPath(); g.moveTo(sx(a.x) + tv.x * 5.6 * scale, sy(a.y) - tv.y * 5.6 * scale); g.lineTo(sx(a.x) + tv.x * 6 * scale, sy(a.y) - tv.y * 6 * scale); g.stroke();
      }
      g.fillStyle = "#d8ffee";
      g.font = "bold 12px monospace";
      g.fillText("HDG " + fmtHdg(h), sx(a.x) + v.x * 7 * scale + 6, sy(a.y) - v.y * 7 * scale - 4);
    }
  }

  // scope furniture: corner readouts
  g.font = "10px monospace";
  g.fillStyle = "rgba(41,242,156,0.75)";
  g.fillText(ap.icao + " " + ap.facility, 10, size - 24);
  g.fillText("RNG " + (SCOPE_NM + 1) + "NM · SEP " + SEP_NM.toFixed(0) + "NM/1000FT", 10, size - 10);
  g.textAlign = "right";
  g.fillText(state.paused ? "PAUSED" : sim.status === "running" ? "LIVE" : sim.status.toUpperCase(), size - 10, size - 24);
  g.fillText("QNH 2992 · MODE C", size - 10, size - 10);
  g.textAlign = "left";
}

// ------------------------------------------------------------------ pointer: click select, drag vector
function pickAircraft(p) {
  const sim = state.sim;
  if (!sim) return null;
  let best = null, bd = 1.6;
  for (const a of sim.aircraft.filter(isActive)) {
    const d = dist(a, p);
    if (d < bd) { bd = d; best = a; }
  }
  return best;
}

canvas.addEventListener("pointerdown", (ev) => {
  if (!state.sim || state.finished) return;
  ctx();
  const p = pointerNM(ev);
  const a = pickAircraft(p);
  if (!a) return;
  canvas.setPointerCapture(ev.pointerId);
  state.selected = a.id;
  state.drag = { id: a.id, start: p, active: false, hdg: a.hdg, pointerId: ev.pointerId };
  sfx.select();
  renderPanels();
});
canvas.addEventListener("pointermove", (ev) => {
  const d = state.drag;
  if (!d || d.pointerId !== ev.pointerId) return;
  const p = pointerNM(ev);
  const a = state.sim.aircraft.find((x) => x.id === d.id);
  if (!a) return;
  if (!d.active && dist(p, a) > 1.2) d.active = true;
  if (d.active) {
    const h = Math.atan2(p.x - a.x, p.y - a.y) * 180 / Math.PI;
    d.hdg = Math.round(norm360(h) / 5) * 5 % 360;
  }
});
function endDrag(ev) {
  const d = state.drag;
  if (!d || (ev && d.pointerId !== ev.pointerId)) return;
  state.drag = null;
  if (d.active) issue({ type: "heading", id: d.id, value: d.hdg });
}
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

// ------------------------------------------------------------------ controls
document.querySelectorAll("[data-alt]").forEach((b) => b.addEventListener("click", () => {
  const a = state.sim?.aircraft.find((x) => x.id === state.selected);
  if (!a) return;
  issue({ type: "altitude", id: a.id, value: a.targetAlt + Number(b.dataset.alt) });
}));
document.querySelectorAll("[data-spd]").forEach((b) => b.addEventListener("click", () => {
  const a = state.sim?.aircraft.find((x) => x.id === state.selected);
  if (!a) return;
  issue({ type: "speed", id: a.id, value: a.targetSpd + Number(b.dataset.spd) });
}));
document.querySelectorAll("[data-hdg]").forEach((b) => b.addEventListener("click", () => {
  const a = state.sim?.aircraft.find((x) => x.id === state.selected);
  if (!a) return;
  issue({ type: "heading", id: a.id, value: norm360(a.targetHdg + Number(b.dataset.hdg)) });
}));
$("btn-approach").addEventListener("click", () => {
  if (state.selected) issue({ type: "approach", id: state.selected });
});
$("btn-mute").addEventListener("click", () => { audio.toggleMute(); syncMuteButton(); });
$("btn-pause").addEventListener("click", () => {
  state.paused = !state.paused;
  $("btn-pause").textContent = state.paused ? "RESUME" : "PAUSE";
});
$("btn-restart").addEventListener("click", () => startSession());
$("btn-retry").addEventListener("click", () => startSession());
$("btn-next").addEventListener("click", () => {
  const sim = state.sim;
  if (state.mode === "campaign") {
    if (sim.status === "won" && state.airportId < AIRPORTS.length) state.airportId++;
  } else if (state.mode === "endless") {
    if (sim.status === "won") { state.endlessScore += Math.round(sim.score); state.wave++; }
    else { state.wave = 1; state.endlessScore = 0; }
  }
  startSession();
});
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  if (state.mode === "endless") { state.wave = 1; state.endlessScore = 0; }
  startSession();
}));
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); radio("SHARE CARD COPIED"); } catch { radio("COPY UNAVAILABLE — SELECT THE CARD TEXT"); }
});

window.addEventListener("keydown", (ev) => {
  const a = state.sim?.aircraft.find((x) => x.id === state.selected);
  if (ev.key === "Tab") {
    ev.preventDefault();
    const act = state.sim.aircraft.filter(isActive);
    if (!act.length) return;
    const i = act.findIndex((x) => x.id === state.selected);
    state.selected = act[(i + 1) % act.length].id;
    renderPanels();
    return;
  }
  if (!a) return;
  if (ev.key === "ArrowUp") issue({ type: "altitude", id: a.id, value: a.targetAlt + 1000 });
  else if (ev.key === "ArrowDown") issue({ type: "altitude", id: a.id, value: a.targetAlt - 1000 });
  else if (ev.key === "ArrowLeft") issue({ type: "heading", id: a.id, value: norm360(a.targetHdg - 10) });
  else if (ev.key === "ArrowRight") issue({ type: "heading", id: a.id, value: norm360(a.targetHdg + 10) });
  else if (ev.key === "-" || ev.key === "_") issue({ type: "speed", id: a.id, value: a.targetSpd - 10 });
  else if (ev.key === "=" || ev.key === "+") issue({ type: "speed", id: a.id, value: a.targetSpd + 10 });
  else if (ev.key === "a" || ev.key === "A") issue({ type: "approach", id: a.id });
  else if (ev.key === " ") { ev.preventDefault(); $("btn-pause").click(); }
});

// ------------------------------------------------------------------ end of shift
async function finishSession() {
  if (state.finished) return;
  state.finished = true;
  const sim = state.sim;
  const won = sim.status === "won";
  const summary = {
    status: sim.status, score: Math.round(sim.score), stars: starsFor(sim), landed: sim.landed, goal: state.scenario.goal,
    sepLosses: sim.sepLosses, goArounds: sim.goArounds
  };
  if (won) sfx.win(); else sfx.bad();
  $("result").hidden = false;
  $("result-kicker").textContent = won ? "SHIFT COMPLETE" : "SECTOR LOST";
  $("result-title").textContent = won ? (state.mode === "endless" ? "Wave " + state.wave + " cleared" : "All arrivals handled") : sim.sepLosses > state.scenario.sepLossLimit ? "Separation breakdown" : "Shift ended short";
  $("result-stars").textContent = "★".repeat(summary.stars) + "☆".repeat(3 - summary.stars);
  $("result-score").textContent = String(summary.score);
  $("result-landed").textContent = summary.landed + "/" + summary.goal;
  $("result-losses").textContent = String(summary.sepLosses);
  $("btn-next").textContent = state.mode === "endless" ? (won ? "NEXT WAVE" : "NEW RUN") : state.mode === "campaign" && won && state.airportId < AIRPORTS.length ? "NEXT SECTOR" : "PLAY AGAIN";
  const share = $("result-share");
  share.hidden = true;
  if (state.mode === "daily") {
    state.shareText = buildShareCard(state.date, summary, state.progress.streak);
    share.hidden = false;
    share.textContent = state.shareText;
  }
  $("result-verify").textContent = "VERIFYING WITH TRACON SERVER…";

  const body = {
    expectedRevision: state.revision,
    sessionId: state.sessionId,
    mode: state.mode,
    airportId: state.airportId,
    date: state.date,
    wave: state.wave,
    seed: state.seed,
    commands: state.log,
    untilTick: sim.tick,
    durationMs: Math.round(performance.now() - state.startedAt)
  };
  const { res, data } = await api("/api/session/finish", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.ok && data.summary) {
    if (typeof data.revision === "number") state.revision = data.revision;
    if (data.state) {
      if (Array.isArray(data.state.levels)) state.progress.levels = data.state.levels;
      if (data.state.streak) state.progress.streak = data.state.streak.currentStreak;
      if (Array.isArray(data.state.leaderboard)) state.progress.leaderboard = data.state.leaderboard;
    }
    if (data.shareCard) { state.shareText = data.shareCard; share.textContent = data.shareCard; }
    const match = data.summary.landed === summary.landed && data.summary.score === summary.score;
    $("result-verify").textContent = match ? "SERVER REPLAY VERIFIED · REV " + state.revision : "SERVER REPLAY: " + data.summary.landed + " LANDED · SCORE " + data.summary.score;
  } else {
    // static hosting (PublishKit) — keep local result
    if (state.mode === "daily" && won) state.progress.streak = Math.max(1, state.progress.streak);
    if (state.mode === "campaign" && won) {
      const id = "campaign:" + state.airportId;
      const ex = state.progress.levels.find((l) => l.levelId === id);
      if (ex) ex.stars = Math.max(ex.stars, Math.max(1, summary.stars));
      else state.progress.levels.push({ levelId: id, stars: Math.max(1, summary.stars), bestScore: summary.score });
    }
    $("result-verify").textContent = "LOCAL SESSION LOG · " + state.log.length + " INSTRUCTIONS";
  }
  if (state.mode === "daily") {
    $("share-card").textContent = state.shareText;
    $("daily-streak").textContent = "STREAK " + state.progress.streak;
  }
  renderChrome();
}

function banner(text, bad = false) {
  const b = $("banner");
  b.hidden = false;
  b.textContent = text;
  b.classList.toggle("bad", bad);
  state.bannerTimer = 2.2;
}

// ------------------------------------------------------------------ loop
let lastEventCount = 0;
function handleEvents() {
  const sim = state.sim;
  const evs = sim.events;
  if (evs.length < lastEventCount) lastEventCount = 0;
  // events array is capped; track by last seen tick+text
  for (const e of evs) {
    const key = e.tick + "|" + e.text;
    if (state.seenEvents.has(key)) continue;
    state.seenEvents.add(key);
    if (e.type === "landed") { sfx.touchdown(); banner(e.text.toUpperCase()); }
    else if (e.type === "conflict") { sfx.conflict(); banner(e.text.toUpperCase(), true); }
    else if (e.type === "capture") sfx.capture();
    else if (e.type === "goaround" || e.type === "fuel" || e.type === "storm") { sfx.bad(); banner(e.text.toUpperCase(), true); }
    if (e.type !== "end") radio(e.text.toUpperCase());
  }
  if (state.seenEvents.size > 400) state.seenEvents.clear();
}
state.seenEvents = new Set();

let sweepPingAt = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - state.lastFrame) / 1000);
  state.lastFrame = now;
  const sim = state.sim;
  if (sim && !state.paused && !state.captureFreeze && sim.status === "running" && !state.finished) {
    state.acc += dt * SIM_PER_SEC;
    let steps = 0;
    while (state.acc >= 1 && steps < 8) {
      stepSim(sim, 1);
      state.acc -= 1;
      steps++;
    }
    handleEvents();
    if (state.selected && !sim.aircraft.some((a) => a.id === state.selected && isActive(a))) {
      const n = sim.aircraft.find(isActive);
      state.selected = n ? n.id : null;
    }
    renderPanels();
    if (sim.status !== "running") finishSession();
  }
  if (state.bannerTimer > 0) {
    state.bannerTimer -= dt;
    if (state.bannerTimer <= 0) $("banner").hidden = true;
  }
  const prevSweep = state.sweep;
  drawScope(state.paused ? 0 : dt);
  if (state.sweep < prevSweep) sfx.sweep();
  requestAnimationFrame(frame);
}

window.addEventListener("resize", resizeScope);
if (window.ResizeObserver) new ResizeObserver(resizeScope).observe(canvas.parentElement);

// demo/testing hook
window.__skyvector = {
  state,
  advise: () => autopilotCommands(state.sim),
  issue,
  step: (n = 1) => { for (let i = 0; i < n; i++) stepSim(state.sim, 1); handleEvents(); renderPanels(); if (state.sim.status !== "running") finishSession(); }
};

syncMuteButton();
resizeScope();
await loadProgress();
await startSession();
requestAnimationFrame(frame);

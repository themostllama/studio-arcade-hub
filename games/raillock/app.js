// RailLock client — CTC tower board renderer, input, audio, and server sync.
import {
  CAMPAIGN,
  DEST_COLORS,
  DT,
  KINDS,
  TICK_HZ,
  applyAction,
  autopilotActions,
  buildDailyShareCard,
  createSim,
  getCampaignLevel,
  getDailyLevel,
  getEndlessWave,
  occupancyByEdge,
  pointAt,
  scoreResult,
  snapshot,
  stepSim,
  utcDateKey
} from "./shared/rail.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("board");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "raillock_muted", masterGain: 0.55 });
audio.attachAutoUnlock?.();

const state = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  seed: "rush",
  date: utcDateKey(),
  level: null,
  sim: null,
  actions: [],
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0, leaderboard: [] },
  paused: false,
  slow: false,
  acc: 0,
  last: performance.now(),
  startedAt: performance.now(),
  submitted: false,
  shareText: "",
  flashes: [],
  eventCursor: 0,
  clackAt: 0,
  hornAt: 0,
  view: { scale: 1, ox: 0, oy: 0, w: 0, h: 0 }
};

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function loadProgress() {
  try {
    const { data } = await api("/api/bootstrap");
    if (typeof data.revision === "number") state.revision = data.revision;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (data.streak && typeof data.streak.currentStreak === "number") state.progress.streak = data.streak.currentStreak;
    if (Array.isArray(data.leaderboard)) state.progress.leaderboard = data.leaderboard;
  } catch {
    // static bundle without backend keeps local progress
  }
  $("revision-pill").textContent = "REV " + state.revision;
}

function levelForMode() {
  if (state.mode === "daily") return getDailyLevel(state.date);
  if (state.mode === "endless") return getEndlessWave(state.round, state.seed);
  return getCampaignLevel(state.levelId);
}

function loadLevel() {
  state.level = levelForMode();
  state.sim = createSim(state.level);
  state.actions = [];
  state.paused = false;
  state.submitted = false;
  state.shareText = "";
  state.eventCursor = 0;
  state.flashes = [];
  state.startedAt = performance.now();
  state.acc = 0;
  $("overlay").hidden = true;
  $("btn-pause").setAttribute("aria-pressed", "false");
  $("btn-pause").textContent = "INSPECT";
  renderSide();
  renderTimetable();
  renderLevers();
  $("log").innerHTML = "";
  logLine("TOWER OPEN · " + state.level.subtitle.toUpperCase(), "");
  setStatus("SET ROUTES BEFORE THE CONSIST REACHES THE POINTS");
  resize();
}

function starsFor(levelId) {
  const row = state.progress.levels.find((l) => l.levelId === "campaign:" + levelId);
  return row ? row.stars : 0;
}

function renderSide() {
  const list = $("yard-list");
  list.innerHTML = "";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  list.hidden = state.mode !== "campaign";
  if (state.mode === "campaign") {
    for (const c of CAMPAIGN) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      const st = starsFor(c.id);
      b.innerHTML = c.id + " · " + c.name.toUpperCase() + "<small>" + "★".repeat(st) + "☆".repeat(3 - st) + "</small>";
      if (c.id === state.levelId) b.classList.add("active");
      b.addEventListener("click", () => { state.levelId = c.id; loadLevel(); });
      li.appendChild(b);
      list.appendChild(li);
    }
  }
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date + " UTC · " + state.level.yard.name.toUpperCase();
    $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
    const run = state.progress.dailyRuns.find((d) => d.dateStr === state.date && d.completed);
    $("share-card").textContent = state.shareText || (run && run.shareGrid) || "Clear today's timetable to punch a dispatch card.";
  }
  if (state.mode === "endless") {
    $("endless-wave").textContent = "WAVE " + state.round;
    const best = state.progress.leaderboard[0];
    $("endless-best").textContent = "BEST " + (best ? best.score : 0);
  }
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  $("yard-name").textContent = state.level.name.toUpperCase();
  $("yard-sub").textContent = state.level.subtitle.toUpperCase();
}

function fmtTick(t) {
  const s = Math.floor(t / TICK_HZ);
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

function renderTimetable() {
  const sim = state.sim;
  const strip = $("tt-strip");
  strip.innerHTML = "";
  for (const s of state.level.schedule) {
    const li = document.createElement("li");
    const arr = sim.arrivals.find((a) => a.id === s.id);
    const live = sim.trains.find((t) => t.id === s.id && (t.state === "run" || t.state === "held"));
    li.style.setProperty("--dc", DEST_COLORS[s.dest] || "#ccc");
    const kind = KINDS[s.kind].label;
    li.innerHTML = '<b>' + kind + ' ' + s.no + '</b><span class="tt-time">' + fmtTick(s.spawnTick) + '</span><span class="tt-dest" style="color:' + (DEST_COLORS[s.dest] || '#fff') + '">' + s.dest + '</span>';
    if (arr) li.classList.add(arr.late ? "late" : "done");
    else if (live) li.classList.add("live");
    strip.appendChild(li);
  }
  $("stat-score").textContent = String(sim.score);
  $("stat-combo").textContent = "x" + sim.multiplier;
  $("stat-ontime").textContent = sim.arrivals.filter((a) => !a.late).length + "/" + state.level.schedule.length;
  $("clock").textContent = fmtTick(sim.tick);
}

function renderLevers() {
  const yard = state.sim.yard;
  const grid = $("lever-grid");
  grid.innerHTML = "";
  for (const sw of yard.switches) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.switch = sw.id;
    b.addEventListener("click", () => issue({ type: "switch", id: sw.id }));
    grid.appendChild(b);
  }
  for (const sg of yard.signals) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.signal = sg.id;
    b.addEventListener("click", () => issue({ type: "signal", id: sg.id }));
    grid.appendChild(b);
  }
  refreshLevers();
}

function refreshLevers() {
  const sim = state.sim;
  document.querySelectorAll("[data-switch]").forEach((b) => {
    const v = sim.switches[b.dataset.switch];
    b.textContent = b.dataset.switch + " " + (v === "reverse" ? "REV" : "NOR");
    b.classList.toggle("rev", v === "reverse");
  });
  document.querySelectorAll("[data-signal]").forEach((b) => {
    const v = sim.signals[b.dataset.signal];
    b.textContent = b.dataset.signal + " " + (v === "stop" ? "STOP" : "CLR");
    b.classList.toggle("stop", v === "stop");
    b.classList.toggle("clear", v !== "stop");
  });
}

function logLine(text, cls) {
  const li = document.createElement("li");
  li.textContent = fmtTick(state.sim ? state.sim.tick : 0) + " " + text;
  if (cls) li.className = cls;
  const log = $("log");
  log.prepend(li);
  while (log.children.length > 14) log.removeChild(log.lastChild);
}

function setStatus(text) { $("status-line").textContent = text; }

function issue(action) {
  const sim = state.sim;
  if (!sim || sim.status !== "running") return;
  audio.unlock();
  const ok = applyAction(sim, action);
  if (!ok) {
    const locked = sim.events.length && sim.events[sim.events.length - 1].type === "locked";
    if (locked) {
      setStatus("POINTS LOCKED — CONSIST IS ON THE SWITCH");
      relayClick(false);
    }
    state.eventCursor = sim.events.length;
    return;
  }
  const value = action.type === "switch" ? sim.switches[action.id] : sim.signals[action.id];
  state.actions.push({ tick: sim.tick, type: action.type, id: action.id, value });
  if (action.type === "switch") {
    relayClick(true);
    logLine(action.id + " THROWN " + value.toUpperCase(), "");
  } else {
    signalClick();
    logLine(action.id + " " + (value === "stop" ? "AT STOP" : "CLEARED"), value === "stop" ? "bad" : "good");
  }
  refreshLevers();
}

// ---- procedural soundscape ----
function relayClick(thrown) {
  audio.play("hardware-click", { pitchShift: thrown ? 1 : 0.6 });
  setTimeout(() => audio.play("hardware-click", { pitchShift: thrown ? 1.35 : 0.8 }), 45);
}
function signalClick() { audio.play("hardware-click", { pitchShift: 0.75 }); }
function railClack() { audio.play("hardware-click", { pitchShift: 2.2 }); }
function bell() {
  audio.play("synth-chime", { step: 0 });
  setTimeout(() => audio.play("synth-chime", { step: 2 }), 120);
}
function horn() { audio.play("alarm-buzz", { pitchShift: 0.5 }); }
function failTone() { audio.play("alarm-buzz", { pitchShift: 0.8 }); }

// ---- simulation clock ----
function advance(now) {
  const dtReal = Math.min(0.1, (now - state.last) / 1000);
  state.last = now;
  const sim = state.sim;
  if (!sim) return;
  if (sim.status === "running" && !state.paused) {
    const speed = state.slow ? 0.3 : 1;
    state.acc += dtReal * speed;
    let guard = 0;
    while (state.acc >= DT && guard++ < 12) {
      state.acc -= DT;
      stepSim(sim, []);
      processEvents();
      if (sim.status !== "running") break;
    }
    if (now - state.clackAt > (state.slow ? 900 : 420) && sim.trains.some((t) => t.state === "run")) {
      state.clackAt = now;
      railClack();
    }
    warnConflicts(now);
  }
  if (sim.status !== "running" && !state.submitted) finish();
}

function processEvents() {
  const sim = state.sim;
  for (; state.eventCursor < sim.events.length; state.eventCursor++) {
    const ev = sim.events[state.eventCursor];
    if (ev.type === "arrive") { bell(); logLine(ev.id + " ARRIVED " + ev.dest + " · COMBO " + ev.combo, "good"); setStatus("ON TIME — DISPATCH COMBO " + ev.combo); }
    else if (ev.type === "late") { logLine(ev.id + " ARRIVED LATE AT " + ev.dest, "warn"); setStatus("LATE ARRIVAL — COMBO RESET"); }
    else if (ev.type === "spawn") { logLine(ev.id + " " + KINDS[ev.kind].label + " ENTERING → " + ev.dest, ""); }
    else if (ev.type === "fail") { failTone(); logLine("INCIDENT: " + String(ev.reason).toUpperCase(), "bad"); }
  }
  renderTimetable();
  refreshLevers();
}

function warnConflicts(now) {
  const sim = state.sim;
  const live = sim.trains.filter((t) => t.state === "run" || t.state === "held");
  let risk = false;
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = pose(live[i]);
      const b = pose(live[j]);
      if (a && b && Math.hypot(a.x - b.x, a.y - b.y) < 90) risk = true;
    }
  }
  if (risk && now - state.hornAt > 1800) {
    state.hornAt = now;
    horn();
    setStatus("HORN — CONSISTS CLOSING, HOLD A BLOCK SIGNAL");
  }
}

async function finish() {
  const sim = state.sim;
  state.submitted = true;
  const local = { ...scoreResult(sim), arrivals: sim.arrivals };
  let result = local;
  let share = null;
  try {
    const { res, data } = await api("/api/dispatch/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expectedRevision: state.revision,
        mode: state.mode,
        levelId: state.levelId,
        date: state.date,
        round: state.round,
        seed: state.seed,
        actions: state.actions,
        timeMs: Math.round(performance.now() - state.startedAt)
      })
    });
    if (res.status === 409 && typeof data.currentRevision === "number") {
      state.revision = data.currentRevision;
    } else if (data && data.authoritative) {
      state.revision = data.revision;
      if (data.state) {
        state.progress.levels = data.state.levels || state.progress.levels;
        state.progress.dailyRuns = data.state.dailyRuns || state.progress.dailyRuns;
        state.progress.streak = data.state.streak ? data.state.streak.currentStreak || 0 : state.progress.streak;
        state.progress.leaderboard = data.state.leaderboard || state.progress.leaderboard;
      }
      if (data.result && data.result.checksum === local.checksum) result = { ...local, ...data.result };
      share = data.shareCard;
    }
  } catch {
    // local simulation remains authoritative for static play
  }
  $("revision-pill").textContent = "REV " + state.revision;
  if (state.mode === "daily" && sim.status === "complete") {
    state.shareText = share || buildDailyShareCard(state.date, result);
  }
  showOverlay(result);
  renderSide();
}

function showOverlay(result) {
  const sim = state.sim;
  const ok = sim.status === "complete";
  $("ov-kicker").textContent = state.mode === "daily" ? "DAILY TIMETABLE · " + state.date : state.mode === "endless" ? "RUSH HOUR · WAVE " + state.round : "SHIFT REPORT";
  $("ov-title").textContent = ok ? "YARD CLEAR" : "INCIDENT — " + String(sim.failReason || "FAILED").toUpperCase().replace("-", " ");
  $("ov-stars").textContent = "★".repeat(result.stars) + "☆".repeat(3 - result.stars);
  $("ov-detail").textContent = "SCORE " + result.score + " · ARRIVED " + result.arrived + "/" + result.total + " · BEST COMBO " + result.bestCombo + " · LEVER THROWS " + result.throws;
  const shareEl = $("ov-share");
  if (state.shareText) { shareEl.hidden = false; shareEl.textContent = state.shareText; } else shareEl.hidden = true;
  const next = $("ov-next");
  if (state.mode === "campaign") { next.hidden = !ok || state.levelId >= CAMPAIGN.length; next.textContent = "NEXT YARD"; }
  else if (state.mode === "endless") { next.hidden = false; next.textContent = ok ? "NEXT WAVE" : "NEW RUN"; }
  else next.hidden = true;
  $("overlay").hidden = false;
  setStatus(ok ? "SHIFT COMPLETE" : "RESTART TO REOPEN THE TOWER");
}

// ---- rendering ----
function resize() {
  const wrap = $("board-wrap");
  const rect = wrap.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  canvas.style.width = rect.width + "px";
  canvas.style.height = rect.height + "px";
  const yard = state.sim ? state.sim.yard : { width: 1000, height: 560 };
  const mobile = rect.width < 600;
  const rot = mobile && rect.height > rect.width * 1.05;
  const padX = mobile ? 10 : 26;
  const padTop = rot ? 30 : mobile ? 26 : 30;
  const padBot = rot ? 34 : mobile ? 30 : 26;
  const lw = rot ? yard.height : yard.width;
  const lh = rot ? yard.width : yard.height;
  const scale = Math.min((rect.width - padX * 2) / lw, (rect.height - padTop - padBot) / lh);
  state.view = {
    scale,
    rot,
    ox: (rect.width - lw * scale) / 2,
    oy: padTop + (rect.height - padTop - padBot - lh * scale) / 2,
    w: rect.width,
    h: rect.height,
    dpr,
    mobile
  };
}

// On narrow portrait boards the yard is rotated a quarter turn so the
// left-to-right track plan runs top-to-bottom and fills the tall stage.
function wx(x, y = 0) {
  const v = state.view;
  return v.rot ? v.ox + y * v.scale : v.ox + x * v.scale;
}
function wy(y, x = 0) {
  const v = state.view;
  return v.rot ? v.oy + x * v.scale : v.oy + y * v.scale;
}
function wpt(x, y) { return [wx(x, y), wy(y, x)]; }
function wang(a) { return state.view.rot ? a + Math.PI / 2 : a; }
function wdir(tx, ty) { return state.view.rot ? [-ty, tx] : [tx, ty]; }

function pose(tr) {
  const edge = state.sim.yard.edges[tr.edge];
  if (!edge) return null;
  const p = pointAt(edge, tr.s);
  return { x: p.x, y: p.y, angle: Math.atan2(p.ty * tr.dir, p.tx * tr.dir) };
}

const FONT = () => getComputedStyle(document.body).fontFamily;

function drawPanel() {
  const v = state.view;
  ctx.fillStyle = "#101b18";
  ctx.fillRect(0, 0, v.w, v.h);
  ctx.strokeStyle = "rgba(220, 232, 227, 0.025)";
  ctx.lineWidth = 1;
  for (let y = 0; y < v.h; y += 4) {
    ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(v.w, y + 0.5); ctx.stroke();
  }
  ctx.fillStyle = "#2b3f39";
  const s = 9;
  for (const [x, y] of [[s, s], [v.w - s, s], [s, v.h - s], [v.w - s, v.h - s]]) {
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#070c0b"; ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.lineTo(x + 3, y); ctx.stroke();
  }
  if (v.rot) return;
  ctx.fillStyle = "#8f7c5a";
  ctx.fillRect(v.w / 2 - 110, 6, 220, 16);
  ctx.fillStyle = "#0e1715";
  ctx.font = "700 10px " + FONT();
  ctx.textAlign = "center";
  ctx.fillText("INTERLOCKING DIAGRAM · " + (state.level ? state.level.yard.name.toUpperCase() : ""), v.w / 2, 18);
}

function tracePath(pts) {
  ctx.beginPath();
  ctx.moveTo(...wpt(pts[0][0], pts[0][1]));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(...wpt(pts[i][0], pts[i][1]));
}

function drawTracks() {
  const sim = state.sim;
  const occ = occupancyByEdge(sim);
  const v = state.view;
  const base = Math.max(2, 3.2 * v.scale * 1.4);
  for (const e of sim.yard.edgeList) {
    tracePath(e.pts);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#07100e";
    ctx.lineWidth = base + 4;
    ctx.stroke();
  }
  for (const e of sim.yard.edgeList) {
    tracePath(e.pts);
    if (occ[e.id]) {
      ctx.strokeStyle = "#ffd166";
      ctx.shadowColor = "#ffd166";
      ctx.shadowBlur = 10;
      ctx.lineWidth = base + 1;
    } else {
      ctx.strokeStyle = "#dce8e3";
      ctx.shadowBlur = 0;
      ctx.lineWidth = base;
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  for (const e of sim.yard.edgeList) {
    const m = pointAt(e, e.length / 2);
    const r = Math.max(2.5, 3.4 * v.scale * 1.3);
    ctx.beginPath();
    const [mx, my] = wpt(m.x, m.y);
    const [px, py] = wdir(-m.ty, m.tx);
    ctx.arc(mx + px * 9, my + py * 9, r, 0, Math.PI * 2);
    ctx.fillStyle = occ[e.id] ? "#ffd166" : "#233530";
    if (occ[e.id]) { ctx.shadowColor = "#ffd166"; ctx.shadowBlur = 8; }
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#050a09";
    ctx.stroke();
  }
}

function drawPortals() {
  const sim = state.sim;
  for (const p of sim.yard.portals) {
    const n = sim.yard.nodes[p.node];
    const [x, y] = wpt(n.x, n.y);
    ctx.fillStyle = "#1b2b27";
    ctx.strokeStyle = "#dce8e3";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 12, y - 12); ctx.lineTo(x + 4, y - 12); ctx.lineTo(x + 12, y); ctx.lineTo(x + 4, y + 12); ctx.lineTo(x - 12, y + 12);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#dce8e3";
    ctx.font = "700 9px " + FONT();
    if (state.view.rot) {
      ctx.textAlign = "center";
      ctx.fillText(p.label, x, y - 18);
    } else {
      ctx.textAlign = "left";
      ctx.fillText(p.label, x - 10, y - 17);
    }
    const queued = sim.queue.filter((q) => q.portal === p.id).length;
    if (queued) {
      ctx.fillStyle = "#ffd166";
      ctx.fillText("+" + queued, x - 8, y + 4);
    }
  }
}

function drawSidings() {
  const sim = state.sim;
  for (const s of sim.yard.sidings) {
    const n = sim.yard.nodes[s.node];
    const [x, y] = wpt(n.x, n.y);
    const col = DEST_COLORS[s.code] || "#dce8e3";
    ctx.fillStyle = "#0a1210";
    ctx.fillRect(x - 4, y - 13, 30, 26);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 4, y - 13, 30, 26);
    ctx.fillStyle = col;
    ctx.font = "700 15px " + FONT();
    ctx.textAlign = "center";
    ctx.fillText(s.code, x + 11, y + 5);
    ctx.strokeStyle = "#dce8e3";
    ctx.beginPath(); ctx.moveTo(x - 2, y - 9); ctx.lineTo(x - 2, y + 9); ctx.stroke();
  }
}

function switchPos(sw) {
  const n = state.sim.yard.nodes[sw.node];
  const [x, y] = wpt(n.x, n.y);
  return { x, y };
}

function drawSwitches() {
  const sim = state.sim;
  const v = state.view;
  for (const sw of sim.yard.switches) {
    const p = switchPos(sw);
    const rev = sim.switches[sw.id] === "reverse";
    const R = v.mobile ? 15 : 12;
    const legId = rev ? sw.reverse : sw.normal;
    const leg = sim.yard.edges[legId];
    if (leg) {
      const nodeIsA = leg.a === sw.node;
      const q = pointAt(leg, nodeIsA ? Math.min(34, leg.length) : Math.max(0, leg.length - 34));
      ctx.strokeStyle = rev ? "#e8b15a" : "#d08a4a";
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(...wpt(q.x, q.y)); ctx.stroke();
    }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = rev ? "#e8b15a" : "#b8743a";
    ctx.fillRect(-R * 0.62, -R * 0.62, R * 1.24, R * 1.24);
    ctx.strokeStyle = "#1a1008";
    ctx.lineWidth = 2;
    ctx.strokeRect(-R * 0.62, -R * 0.62, R * 1.24, R * 1.24);
    ctx.restore();
    ctx.strokeStyle = "#f1d3a8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + (rev ? 9 : -9), p.y - 12);
    ctx.stroke();
    ctx.fillStyle = "#f3e6cf";
    ctx.font = "700 9px " + FONT();
    ctx.textAlign = "center";
    ctx.fillText(sw.id, p.x, p.y + R + 12);
  }
}

function signalPos(g) {
  const e = state.sim.yard.edges[g.edge];
  const p = pointAt(e, g.at);
  const [x, y] = wpt(p.x, p.y);
  const [tx, ty] = wdir(p.tx, p.ty);
  return { x, y, tx, ty };
}

function drawSignals() {
  const sim = state.sim;
  const v = state.view;
  for (const g of sim.yard.signals) {
    const p = signalPos(g);
    const stop = sim.signals[g.id] === "stop";
    const nx = -p.ty, ny = p.tx;
    const hx = p.x + nx * 18, hy = p.y + ny * 18;
    ctx.strokeStyle = "#9fb3ab";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(hx, hy); ctx.stroke();
    const R = v.mobile ? 11 : 9;
    ctx.fillStyle = "#0a1210";
    ctx.fillRect(hx - R - 3, hy - R - 3, (R + 3) * 2, (R + 3) * 2);
    ctx.strokeStyle = "#465c55";
    ctx.strokeRect(hx - R - 3, hy - R - 3, (R + 3) * 2, (R + 3) * 2);
    ctx.beginPath();
    ctx.arc(hx, hy, R * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = stop ? "#ff3b3b" : "#1ee38b";
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#dce8e3";
    ctx.font = "700 8px " + FONT();
    ctx.textAlign = "center";
    if (v.rot) {
      ctx.textAlign = "left";
      ctx.fillText(g.id, hx + R + 6, hy + 3);
    } else {
      ctx.fillText(g.id, hx, hy - R - 6);
    }
  }
}

function drawTrains() {
  const sim = state.sim;
  const v = state.view;
  for (const tr of sim.trains) {
    if (tr.state === "arrived") continue;
    const edge = sim.yard.edges[tr.edge];
    if (!edge) continue;
    const col = DEST_COLORS[tr.dest] || "#dce8e3";
    const cars = tr.kind === "freight" ? 4 : tr.kind === "hazmat" ? 3 : 2;
    const carLen = tr.length / cars;
    const h = Math.max(v.mobile ? 10 : 9, 11 * Math.min(1.6, v.scale * 1.8));
    for (let c = cars - 1; c >= 0; c--) {
      const back = c * carLen + carLen * 0.5;
      const seg = sampleBack(tr, back);
      if (!seg) continue;
      const [x, y] = wpt(seg.x, seg.y);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(wang(seg.angle));
      const w = Math.max(8, carLen * v.scale * 0.82);
      ctx.fillStyle = c === 0 ? "#1d2a26" : col;
      ctx.strokeStyle = tr.state === "crashed" ? "#ff3b3b" : "#07100e";
      ctx.lineWidth = 1.5;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      if (c === 0) {
        ctx.fillStyle = col;
        ctx.fillRect(w / 2 - 4, -h / 2, 4, h);
      }
      if (tr.kind === "hazmat" && c > 0) {
        ctx.fillStyle = "#0e1715";
        ctx.fillRect(-2, -h / 2 + 1, 4, h - 2);
      }
      ctx.restore();
    }
    const nose = pointAt(edge, tr.s);
    const [lx, ly] = wpt(nose.x, nose.y);
    ctx.font = "700 " + (v.mobile ? 12 : 11) + "px " + FONT();
    const label = KINDS[tr.kind].label + " " + tr.no + "→" + tr.dest + (tr.state === "held" ? " ■" : "");
    const tw = ctx.measureText(label).width + 8;
    // rotated boards run vertically, so tags sit beside the consist instead of above it
    const bx = v.rot ? lx + h + 8 : lx - tw / 2;
    const by = v.rot ? ly - 8 : ly - h - 22;
    ctx.fillStyle = "#070d0b";
    ctx.fillRect(bx, by, tw, 16);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, tw, 16);
    ctx.fillStyle = col;
    ctx.textAlign = "left";
    ctx.fillText(label, bx + 4, by + 12);
  }
}

function sampleBack(tr, back) {
  const sim = state.sim;
  let need = back;
  const trail = tr.trail;
  for (let i = trail.length - 1; i >= 0; i--) {
    const seg = trail[i];
    const edge = sim.yard.edges[seg.edge];
    const noseS = i === trail.length - 1 ? tr.s : seg.toS;
    const backLimit = seg.dir === 1 ? 0 : edge.length;
    const avail = Math.abs(noseS - backLimit);
    if (need <= avail) {
      const s = noseS - seg.dir * need;
      const p = pointAt(edge, s);
      return { x: p.x, y: p.y, angle: Math.atan2(p.ty * seg.dir, p.tx * seg.dir) };
    }
    need -= avail;
  }
  const first = trail[0];
  const edge = sim.yard.edges[first.edge];
  const p = pointAt(edge, first.dir === 1 ? 0 : edge.length);
  return { x: p.x, y: p.y, angle: Math.atan2(p.ty * first.dir, p.tx * first.dir) };
}

function drawHud() {
  const sim = state.sim;
  const v = state.view;
  ctx.font = "700 10px " + FONT();
  ctx.textAlign = "left";
  if (state.paused) {
    ctx.fillStyle = "#ffd166";
    ctx.fillText("INSPECT — TOWER PAUSED, LEVERS LIVE", 14, v.h - 10);
  } else if (state.slow) {
    ctx.fillStyle = "#e8b15a";
    ctx.fillText("SLOW-MO 0.3×", 14, v.h - 10);
  }
  if (sim.combo >= 2) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#1ee38b";
    ctx.fillText("DISPATCH COMBO " + sim.combo + " · x" + sim.multiplier, v.w - 14, v.h - 10);
  }
}

function draw() {
  if (!state.sim) return;
  const v = state.view;
  ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
  drawPanel();
  drawTracks();
  drawPortals();
  drawSidings();
  drawSwitches();
  drawSignals();
  drawTrains();
  drawHud();
}

function frame(now) {
  advance(now);
  draw();
  requestAnimationFrame(frame);
}

function boardPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
}

function hitTest(pt) {
  const sim = state.sim;
  const radius = state.view.mobile ? 30 : 22;
  let best = null;
  for (const sw of sim.yard.switches) {
    const p = switchPos(sw);
    const d = Math.hypot(p.x - pt.x, p.y - pt.y);
    if (d < radius && (!best || d < best.d)) best = { d, type: "switch", id: sw.id };
  }
  for (const g of sim.yard.signals) {
    const p = signalPos(g);
    const nx = -p.ty, ny = p.tx;
    const d = Math.min(Math.hypot(p.x - pt.x, p.y - pt.y), Math.hypot(p.x + nx * 18 - pt.x, p.y + ny * 18 - pt.y));
    if (d < radius && (!best || d < best.d)) best = { d, type: "signal", id: g.id };
  }
  return best;
}

canvas.addEventListener("pointerdown", (ev) => {
  ev.preventDefault();
  const hit = hitTest(boardPoint(ev));
  if (hit) issue({ type: hit.type, id: hit.id });
});

function togglePause() {
  if (!state.sim || state.sim.status !== "running") return;
  state.paused = !state.paused;
  $("btn-pause").setAttribute("aria-pressed", String(state.paused));
  $("btn-pause").textContent = state.paused ? "RESUME" : "INSPECT";
  setStatus(state.paused ? "INSPECT — SIMULATION HELD, LEVERS STILL LIVE" : "RUNNING");
}
function toggleSlow() {
  state.slow = !state.slow;
  $("btn-slow").setAttribute("aria-pressed", String(state.slow));
}
function toggleMute() {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
}

$("btn-pause").addEventListener("click", togglePause);
$("btn-slow").addEventListener("click", toggleSlow);
$("btn-restart").addEventListener("click", () => loadLevel());
$("btn-mute").addEventListener("click", toggleMute);
$("ov-retry").addEventListener("click", () => loadLevel());
$("ov-next").addEventListener("click", () => {
  if (state.mode === "campaign") state.levelId = Math.min(CAMPAIGN.length, state.levelId + 1);
  else if (state.mode === "endless") state.round = state.sim.status === "complete" ? state.round + 1 : 1;
  loadLevel();
});
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  state.mode = b.dataset.mode;
  if (state.mode === "endless") state.round = 1;
  loadLevel();
}));
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setStatus("DISPATCH CARD COPIED"); } catch { setStatus("COPY UNAVAILABLE — SELECT THE CARD TEXT"); }
});
window.addEventListener("keydown", (ev) => {
  if (ev.code === "Space") { ev.preventDefault(); togglePause(); }
  else if (ev.key === "r" || ev.key === "R") loadLevel();
  else if (ev.key === "f" || ev.key === "F") toggleSlow();
  else if (ev.key === "m" || ev.key === "M") toggleMute();
});
window.addEventListener("resize", resize);

window.__RAILLOCK__ = {
  state,
  loadLevel,
  issue,
  autopilotStep() {
    const acts = autopilotActions(state.sim);
    for (const a of acts) {
      if (applyAction(state.sim, a)) state.actions.push({ tick: state.sim.tick, ...a });
    }
  },
  runTicks(n, auto = true) {
    for (let i = 0; i < n && state.sim.status === "running"; i++) {
      if (auto) this.autopilotStep();
      stepSim(state.sim, []);
    }
    processEvents();
    refreshLevers();
  },
  snapshot: () => snapshot(state.sim)
};

await loadProgress();
loadLevel();
requestAnimationFrame(frame);

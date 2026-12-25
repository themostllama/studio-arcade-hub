// Airlock9 client — flight deck UI, schematic renderer, procedural audio.
import * as E from "./shared/engine.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";
import { formatShareCard } from "./vendor/core.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("stage");
const ctx = canvas.getContext("2d");

const S = {
  staticMode: false,
  revision: 0,
  sessionId: null,
  game: null,       // public view
  local: null,      // authoritative local state in static mode
  profile: null,
  paused: false,
  selectedBay: null,
  selectedPod: null,
  tool: "drone",
  hover: null,
  hits: [],
  panel: "missions",
  overlayOpen: true,
  lastFrame: 0,
  tickAcc: 0,
  busy: false,
  queue: Promise.resolve(),
  bannerKind: null,
  upgradeChoices: [],
  telemetry: "",
  flash: new Map(),
  shake: 0,
  klaxonAt: 0,
  prevStatus: new Map(),
  prevFire: new Map(),
  timeScale: 1,
};

// ------------------------------------------------------------------ audio
const forgeAudio = createAudioEngine({ storageKey: "airlock9_muted", masterGain: 0.5 });
forgeAudio.attachAutoUnlock();
const Snd = {
  ctx: null,
  master: null,
  noiseBuf: null,
  get muted() { return forgeAudio.isMuted(); },
  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 1.2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return this.ctx;
  },
  unlock() {
    const c = this.ensure();
    if (c && c.state === "suspended") c.resume().catch(() => {});
    forgeAudio.unlock();
  },
  noise(dur, { type = "bandpass", freq = 1200, q = 0.8, gain = 0.3, sweep = null, delay = 0 } = {}) {
    const c = this.ensure(); if (!c || this.muted) return;
    const t = c.currentTime + delay;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  },
  tone(freq, dur, { type = "sine", gain = 0.2, end = null, delay = 0 } = {}) {
    const c = this.ensure(); if (!c || this.muted) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (end) o.frequency.exponentialRampToValueAtTime(end, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.03);
  },
  play(name) {
    if (this.muted) return;
    switch (name) {
      case "doorSlam": // metallic bulkhead slam
        this.tone(92, 0.22, { type: "square", gain: 0.28, end: 38 });
        this.noise(0.16, { type: "bandpass", freq: 2400, q: 3, gain: 0.35 });
        this.tone(410, 0.35, { type: "triangle", gain: 0.08, end: 180, delay: 0.01 });
        break;
      case "doorOpen":
        this.noise(0.3, { type: "bandpass", freq: 600, q: 2, gain: 0.18, sweep: 1400 });
        this.tone(160, 0.12, { type: "square", gain: 0.08 });
        break;
      case "vent": // pressurized hiss
        this.noise(1.1, { type: "highpass", freq: 1800, gain: 0.32, sweep: 5200 });
        break;
      case "klaxon": // low klaxon pulse
        this.tone(196, 0.42, { type: "sawtooth", gain: 0.12, end: 146 });
        this.tone(98, 0.42, { type: "square", gain: 0.06 });
        break;
      case "weld": // welding arc crackle
        for (let i = 0; i < 6; i++) this.noise(0.05, { type: "bandpass", freq: 3000 + Math.random() * 3000, q: 4, gain: 0.22, delay: i * 0.06 });
        this.tone(120, 0.4, { type: "sawtooth", gain: 0.04 });
        break;
      case "chime": // clear chime on re-pressurization
        this.tone(880, 0.5, { type: "sine", gain: 0.16 });
        this.tone(1318, 0.7, { type: "sine", gain: 0.12, delay: 0.12 });
        break;
      case "drone":
        this.tone(520, 0.18, { type: "triangle", gain: 0.1, end: 780 });
        break;
      case "lose":
        this.tone(220, 0.9, { type: "sawtooth", gain: 0.14, end: 70 });
        break;
      case "win":
        [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.45, { type: "triangle", gain: 0.12, delay: i * 0.13 }));
        break;
      default:
        forgeAudio.play("hardware-click");
    }
  },
};

// ------------------------------------------------------------------ API
async function api(pathname, body) {
  try {
    const res = await fetch(pathname, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "network" } };
  }
}

function localProfile() {
  try { return JSON.parse(localStorage.getItem("airlock9_profile") || "{}"); } catch { return {}; }
}
function saveLocalProfile(p) { try { localStorage.setItem("airlock9_profile", JSON.stringify(p)); } catch {} }

function buildStaticProfile() {
  const p = localProfile();
  const missions = E.MISSIONS.map((m) => {
    const r = (p.missions || {})[m.id] || {};
    return { id: m.id, index: m.index, name: m.name, brief: m.brief, duration: m.duration, bestStars: r.bestStars || 0, bestScore: r.bestScore || 0, completions: r.completions || 0, attempts: r.attempts || 0 };
  });
  const daily = p.daily || {};
  const today = E.utcDateKey();
  const done = Object.keys(daily).filter((k) => daily[k].completions > 0).sort().reverse();
  let streak = 0;
  if (done.length) {
    const prev = (d) => new Date(Date.parse(d + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
    let cur = daily[today]?.completions ? today : prev(today);
    while (daily[cur]?.completions) { streak++; cur = prev(cur); }
  }
  return { revision: S.revision, today, missions, daily, dailyToday: daily[today] || null, dailyStreak: streak, endlessBest: p.endlessBest || { score: 0, wave: 0 }, leaderboard: p.leaderboard || [] };
}

function recordStaticResult(g) {
  const p = localProfile();
  p.missions = p.missions || {}; p.daily = p.daily || {};
  const stars = E.rateStars(g), score = g.score || E.computeScore(g), won = g.status === "won";
  const telemetry = E.telemetryCard(g);
  if (g.mode === "mission") {
    const r = p.missions[g.scenarioId] || { bestStars: 0, bestScore: 0, completions: 0, attempts: 0 };
    p.missions[g.scenarioId] = { bestStars: Math.max(r.bestStars, stars), bestScore: Math.max(r.bestScore, score), completions: r.completions + (won ? 1 : 0), attempts: r.attempts + 1 };
  } else if (g.mode === "daily") {
    const r = p.daily[g.dateKey] || { bestStars: 0, bestScore: 0, completions: 0, telemetry: "" };
    const better = score >= r.bestScore;
    p.daily[g.dateKey] = { bestStars: Math.max(r.bestStars, stars), bestScore: Math.max(r.bestScore, score), completions: r.completions + (won ? 1 : 0), telemetry: better ? telemetry : r.telemetry, crewSaved: E.crewAlive(g), crewTotal: g.crewTotal };
  } else {
    const eb = p.endlessBest || { score: 0, wave: 0 };
    p.endlessBest = { score: Math.max(eb.score, score), wave: Math.max(eb.wave, g.wave) };
  }
  saveLocalProfile(p);
  S.profile = buildStaticProfile();
  return telemetry;
}

async function refreshProfile() {
  if (S.staticMode) { S.profile = buildStaticProfile(); return S.profile; }
  const { data } = await api("/api/airlock/profile");
  if (data && data.missions) { S.profile = data; S.revision = data.revision; }
  return S.profile;
}

function syncView(data) {
  if (typeof data.revision === "number") S.revision = data.revision;
  if (data.sessionId) S.sessionId = data.sessionId;
  S.upgradeChoices = data.upgradeChoices || [];
  if (data.game) applyView(data.game);
  if (data.telemetry) S.telemetry = data.telemetry;
}

function applyView(view) {
  const prev = S.game;
  S.game = view;
  if (prev) {
    for (const b of view.bays) {
      const pb = prev.bays[b.id];
      if (pb && !pb.breathable && b.breathable && pb.p < E.K.safePressure) Snd.play("chime");
      if (pb && pb.fire > 0.05 && b.fire <= 0.05) Snd.play("chime");
      if (pb && pb.breach > 0.01 && b.breach <= 0.01) Snd.play("weld");
    }
  }
  if (view.status !== "running" && (!prev || prev.status === "running")) onShiftEnd(view);
  renderHud();
}

async function startShift(mode, opts = {}) {
  S.paused = false;
  S.selectedBay = null; S.selectedPod = null;
  hideBanner();
  S.prevStatus.clear();
  if (S.staticMode) {
    let g;
    if (mode === "mission") g = E.createGame(E.getMission(opts.missionId || "m1"), { mode: "mission" });
    else if (mode === "daily") g = E.createGame(E.generateDaily(opts.dateKey || E.utcDateKey()), { mode: "daily" });
    else g = E.startEndless(opts.seed || Math.random().toString(16).slice(2, 10), 1, null);
    S.local = g;
    S.sessionId = "local";
    S.localMeta = { recorded: false, carried: 0 };
    applyView(E.publicView(g));
  } else {
    const body = { mode, expectedRevision: S.revision, ...opts };
    let r = await api("/api/airlock/start", body);
    if (r.status === 409) { await refreshProfile(); r = await api("/api/airlock/start", { ...body, expectedRevision: S.revision }); }
    if (!r.ok) { setHint("Could not start shift: " + (r.data.error || r.status)); return; }
    syncView(r.data);
  }
  closeOverlay();
  updatePauseBtn();
  portalGameplayStart();
}

function enqueue(fn) {
  S.queue = S.queue.then(fn).catch((e) => console.error(e));
  return S.queue;
}

function sendAction(action) {
  if (!S.game || S.game.status !== "running") return Promise.resolve();
  return enqueue(async () => {
    if (S.staticMode) {
      const r = E.applyAction(S.local, action);
      if (r.ok && r.sound) Snd.play(r.sound);
      if (!r.ok) setHint(explainError(r.error));
      applyView(E.publicView(S.local));
      return;
    }
    let r = await api("/api/airlock/action", { sessionId: S.sessionId, expectedRevision: S.revision, action });
    if (r.status === 409) {
      const s = await api("/api/airlock/session?id=" + encodeURIComponent(S.sessionId));
      if (s.ok) syncView(s.data);
      r = await api("/api/airlock/action", { sessionId: S.sessionId, expectedRevision: S.revision, action });
    }
    if (r.status === 422) { setHint(explainError(r.data.error)); syncView(r.data); return; }
    if (!r.ok) return;
    if (r.data.action?.sound) Snd.play(r.data.action.sound);
    syncView(r.data);
  });
}

function sendTick(seconds) {
  return enqueue(async () => {
    if (!S.game || S.game.status !== "running" || S.paused || S.overlayOpen) return;
    if (S.staticMode) {
      const before = S.local.status;
      E.advance(S.local, seconds);
      if (before === "running" && S.local.status !== "running" && !S.localMeta.recorded) {
        S.localMeta.recorded = true;
        S.telemetry = recordStaticResult(S.local);
      }
      applyView(E.publicView(S.local));
      return;
    }
    let r = await api("/api/airlock/tick", { sessionId: S.sessionId, expectedRevision: S.revision, seconds });
    if (r.status === 409) {
      const s = await api("/api/airlock/session?id=" + encodeURIComponent(S.sessionId));
      if (s.ok) syncView(s.data);
      return;
    }
    if (r.ok) {
      const wasRunning = S.game.status === "running";
      syncView(r.data);
      if (wasRunning && S.game.status !== "running") refreshProfile();
    }
  });
}

function explainError(code) {
  return ({
    no_open_route: "No open route — open the bulkhead doors along the escort path first.",
    bay_collapsed: "That bay has collapsed.",
    already_there: "Pod is already in that bay.",
    no_drone: "No repair drone available.",
  })[code] || ("Action rejected: " + code);
}

async function chooseUpgrade(id) {
  if (S.staticMode) {
    const g = S.local;
    const carry = E.endlessCarry(g);
    E.applyUpgrade(carry, id);
    const carried = (S.localMeta.carried || 0) + (g.score || 0);
    const next = E.startEndless(String(g.seed), g.wave + 1, carry);
    S.local = next;
    S.localMeta = { recorded: false, carried };
    S.upgradeChoices = [];
    hideBanner();
    applyView(E.publicView(next));
    portalGameplayStart();
    return;
  }
  await enqueue(async () => {
    let r = await api("/api/airlock/upgrade", { sessionId: S.sessionId, expectedRevision: S.revision, upgrade: id });
    if (r.status === 409) {
      const s = await api("/api/airlock/session?id=" + encodeURIComponent(S.sessionId));
      if (s.ok) syncView(s.data);
      r = await api("/api/airlock/upgrade", { sessionId: S.sessionId, expectedRevision: S.revision, upgrade: id });
    }
    if (r.ok) { syncView(r.data); hideBanner(); portalGameplayStart(); }
  });
}

// ------------------------------------------------------------------ HUD
function fmtTime(t) {
  const s = Math.max(0, Math.floor(t));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}
function setHint(text) { $("hint").textContent = text; }

function renderHud() {
  const g = S.game;
  if (!g) return;
  $("clock-val").textContent = fmtTime(g.t);
  $("shift-name").textContent = g.name.toUpperCase() + (g.mode === "endless" ? "" : "  ·  SHIFT " + fmtTime(g.duration));
  const st = g.status === "running" ? (S.paused ? "PAUSED" : g.t < g.duration ? "T−" + fmtTime(g.duration - g.t) + " TO SHIFT END" : "CLEAR REMAINING HAZARDS") : g.status === "won" ? "SHIFT SURVIVED" : "SHIFT LOST";
  $("shift-status").textContent = st;
  $("t-crew").textContent = g.crewAlive + "/" + g.crewTotal;
  $("t-crew").className = "g-val" + (g.crewAlive < g.crewTotal ? " bad" : "");
  $("t-hull").textContent = Math.round(g.hull) + "%";
  $("t-hull").className = "g-val" + (g.hull < 50 ? " bad" : g.hull < 75 ? " warn" : "");
  $("t-reserve").textContent = Math.round(g.reserve);
  $("t-reserve").className = "g-val" + (g.reserve < 15 ? " warn" : "");
  $("t-haz").textContent = String(g.hazards);
  $("t-haz").className = "g-val" + (g.hazards > 0 ? " bad" : "");
  $("t-score").textContent = String(g.score);
  $("t-stars").textContent = g.status === "won" ? "★".repeat(g.stars) + "☆".repeat(3 - g.stars) : "☆☆☆";

  renderInspector();
  const fleet = $("fleet");
  fleet.innerHTML = "";
  for (const d of g.drones) {
    const row = document.createElement("div");
    row.className = "fleet-row" + (d.state !== "idle" ? " busy" : "");
    const what = d.state === "idle" ? "STANDBY" : (d.task === "escort" ? "ESCORT POD " + d.crewId : "REPAIR") + " · " + d.state.toUpperCase();
    row.innerHTML = "<span>DRONE " + d.id + " @ " + E.BAY_DEFS[d.bay].code + "</span><span>" + what + "</span>";
    fleet.appendChild(row);
  }
  const scrubs = g.bays.filter((b) => b.scrubber).map((b) => E.BAY_DEFS[b.id].code).join(" ");
  const sr = document.createElement("div");
  sr.className = "fleet-row";
  sr.innerHTML = "<span>SCRUBBERS ×" + g.scrubberCount + "</span><span>" + (scrubs || "NONE ROUTED") + "</span>";
  fleet.appendChild(sr);

  const log = $("log");
  log.innerHTML = "";
  for (const l of g.log.slice().reverse()) {
    const li = document.createElement("li");
    if (l.text.startsWith("⚠") || l.text.startsWith("✖")) li.className = "alert";
    else if (/WELDED|SNUFFED|PATCHED|COMPLETE/.test(l.text)) li.className = "good";
    li.innerHTML = "<b>" + fmtTime(l.t) + "</b>" + escapeHtml(l.text);
    log.appendChild(li);
  }
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function renderInspector() {
  const g = S.game;
  const box = $("insp");
  if (S.selectedBay == null || !g) {
    $("insp-code").textContent = "";
    box.innerHTML = '<p class="insp-empty">Tap a bay on the schematic to inspect pressure, O2 and crew.</p>';
    $("cmd-drone").disabled = true; $("cmd-scrub").disabled = true; $("cmd-escort").disabled = true;
    return;
  }
  const b = g.bays[S.selectedBay];
  const def = E.BAY_DEFS[b.id];
  $("insp-code").textContent = def.code;
  const pods = g.crew.filter((c) => c.bay === b.id);
  const worst = pods.filter((c) => c.alive).reduce((m, c) => Math.max(m, c.hypoxia), 0);
  const cls = ["VACUUM", "FIRE", "BREACH", "COLLAPSED"].includes(b.status) ? "bad" : ["LOW O2", "COOLANT"].includes(b.status) ? "warn" : "ok";
  box.innerHTML =
    '<div class="insp-grid">' +
    "<div><small>PRESSURE</small><b>" + b.p.toFixed(1) + "</b> <small>kPa</small></div>" +
    "<div><small>OXYGEN</small><b>" + (b.o2 * 100).toFixed(1) + "</b> <small>%</small></div>" +
    "<div><small>HULL</small><b>" + Math.round(b.hull) + "</b> <small>%</small></div>" +
    "</div>" +
    '<p class="insp-status ' + cls + '">' + def.name + " · " + b.status + (b.breach > 0.01 ? " · BREACH " + b.breach.toFixed(2) : "") + (b.fire > 0.05 ? " · FIRE " + Math.round(b.fire * 100) + "%" : "") + (b.coolant > 0.01 ? " · COOLANT LEAK" : "") + (b.scrubber ? " · SCRUBBER ACTIVE" : "") + "</p>" +
    '<div class="crew-chips">' + (pods.length ? pods.map((c) => '<button class="chip' + (S.selectedPod === c.id ? " sel" : "") + (c.alive ? "" : " dead") + '" data-pod="' + c.id + '">POD ' + c.id + " · HYPOXIA " + Math.round(c.hypoxia) + "%</button>").join("") : '<span class="insp-empty">No crew pods in this bay.</span>') + "</div>" +
    (worst > 0 ? '<p class="insp-status warn">CREW HYPOXIA PEAK ' + Math.round(worst) + "%</p>" : "");
  const running = g.status === "running";
  $("cmd-drone").disabled = !running || b.collapsed;
  $("cmd-scrub").disabled = !running;
  $("cmd-scrub").textContent = b.scrubber ? "RECALL SCRUBBER" : "ROUTE SCRUBBER";
  $("cmd-escort").disabled = !running || S.selectedPod == null;
}

// ------------------------------------------------------------------ canvas
const COL = { bg: "#0e1217", ink: "#eef3f8", dim: "#93a3b5", blue: "#2997ff", yellow: "#f5c518", red: "#ff3b30", line: "#46566a", green: "#4cd97b" };

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function layout() {
  const rect = canvas.getBoundingClientRect();
  const W = rect.width, H = rect.height;
  const margin = Math.max(26, Math.min(W, H) * 0.075);
  const size = Math.max(60, Math.min(W - margin * 2, H - margin * 2));
  const gap = Math.max(14, size * 0.07);
  const cell = (size - gap * 2) / 3;
  const ox = (W - size) / 2 + gap * 0; // outer edge of first bay
  const oy = (H - size) / 2;
  return { W, H, size, gap, cell, ox, oy };
}

function bayRect(L, id) {
  const r = Math.floor(id / 3), c = id % 3;
  return { x: L.ox + c * (L.cell + L.gap), y: L.oy + r * (L.cell + L.gap), w: L.cell, h: L.cell };
}

function chamferRect(x, y, w, h, c) {
  ctx.beginPath();
  ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c); ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c); ctx.lineTo(x, y + c); ctx.closePath();
}

function draw(now) {
  const L = layout();
  S.hits = [];
  ctx.clearRect(0, 0, L.W, L.H);
  // registration marks
  ctx.strokeStyle = "rgba(147,163,181,0.35)"; ctx.lineWidth = 1;
  for (const [x, y] of [[10, 10], [L.W - 10, 10], [10, L.H - 10], [L.W - 10, L.H - 10]]) {
    ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y); ctx.moveTo(x, y - 6); ctx.lineTo(x, y + 6); ctx.stroke();
  }
  const g = S.game;
  if (!g) {
    ctx.fillStyle = COL.dim; ctx.font = "12px " + "monospace"; ctx.textAlign = "center";
    ctx.fillText("STATION SCHEMATIC STANDBY — SELECT A SHIFT", L.W / 2, L.H / 2);
    drawStandbySchematic(L);
    return;
  }
  const t = now / 1000;

  // outer station truss frame
  ctx.strokeStyle = "rgba(70,86,106,0.55)";
  ctx.strokeRect(L.ox - L.gap * 0.55, L.oy - L.gap * 0.55, L.size + 0, L.size + 0);

  // bays
  for (const b of g.bays) drawBay(L, g, b, t);
  // doors
  for (const d of g.doors) drawDoor(L, g, d, t);
  // vents
  for (const v of g.vents) drawVent(L, g, v, t);
  // drones
  for (const d of g.drones) drawDrone(L, g, d, t);

  if (S.paused && g.status === "running") {
    ctx.fillStyle = "rgba(41,151,255,0.9)";
    ctx.font = "bold 13px monospace"; ctx.textAlign = "left";
    ctx.fillText("❚❚ TACTICAL PAUSE", 16, 24);
  }
}

function drawStandbySchematic(L) {
  for (let i = 0; i < 9; i++) {
    const r = bayRect(L, i);
    chamferRect(r.x, r.y, r.w, r.h, 8);
    ctx.strokeStyle = "rgba(70,86,106,0.6)"; ctx.stroke();
  }
}

function pressureFill(b) {
  if (b.collapsed) return "#1a0d0d";
  const f = Math.max(0, Math.min(1, b.p / E.NOMINAL));
  // vacuum: near-black; pressurized: technical blue
  const r = Math.round(10 + 20 * f), gg = Math.round(14 + 70 * f), bl = Math.round(20 + 150 * f);
  return "rgb(" + r + "," + gg + "," + bl + ")";
}

function drawBay(L, g, b, t) {
  const r = bayRect(L, b.id);
  const def = E.BAY_DEFS[b.id];
  chamferRect(r.x, r.y, r.w, r.h, Math.min(12, r.w * 0.08));
  ctx.fillStyle = pressureFill(b);
  ctx.fill();
  const hazard = b.status !== "NOMINAL";
  ctx.lineWidth = S.selectedBay === b.id ? 2.5 : 1.5;
  ctx.strokeStyle = b.collapsed ? COL.red : b.fire > 0.05 || b.breach > 0.01 || b.status === "VACUUM" ? COL.red : S.selectedBay === b.id ? COL.yellow : hazard ? "#7fa8d6" : "#c9d6e3";
  ctx.stroke();

  // hull integrity ticks along bottom edge
  const ticks = 10;
  for (let i = 0; i < ticks; i++) {
    const on = b.hull > i * 10;
    ctx.fillStyle = on ? (b.hull < 40 ? COL.red : "rgba(238,243,248,0.55)") : "rgba(238,243,248,0.12)";
    ctx.fillRect(r.x + 8 + i * ((r.w - 16) / ticks), r.y + r.h - 6, (r.w - 16) / ticks - 2, 2.5);
  }

  const fs = Math.max(9, Math.min(13, r.w * 0.085));
  ctx.textAlign = "left";
  ctx.fillStyle = COL.ink;
  ctx.font = "bold " + fs + "px monospace";
  ctx.fillText(def.code, r.x + 8, r.y + fs + 6);
  ctx.font = (fs - 2) + "px monospace";
  ctx.fillStyle = "rgba(238,243,248,0.75)";
  if (r.w > 110) ctx.fillText(def.name, r.x + 8 + fs * 1.9, r.y + fs + 6);

  // telemetry
  ctx.font = "bold " + Math.max(12, Math.min(22, r.w * 0.15)) + "px monospace";
  ctx.fillStyle = b.p < 20 ? COL.red : b.p < E.K.safePressure ? COL.yellow : COL.ink;
  ctx.fillText(b.p.toFixed(1), r.x + 8, r.y + r.h * 0.46);
  const pw = ctx.measureText(b.p.toFixed(1)).width;
  ctx.font = (fs - 2) + "px monospace";
  ctx.fillStyle = COL.dim;
  ctx.fillText("kPa", r.x + 12 + pw, r.y + r.h * 0.46);
  ctx.font = "bold " + Math.max(10, Math.min(15, r.w * 0.1)) + "px monospace";
  ctx.fillStyle = b.o2 < E.K.safeO2 ? COL.yellow : "#bfe0ff";
  ctx.fillText("O2 " + (b.o2 * 100).toFixed(1) + "%", r.x + 8, r.y + r.h * 0.62);

  // status tag
  if (b.status !== "NOMINAL") {
    ctx.font = "bold " + (fs - 1) + "px monospace";
    ctx.fillStyle = ["LOW O2", "COOLANT"].includes(b.status) ? COL.yellow : COL.red;
    ctx.textAlign = "right";
    ctx.fillText(b.status, r.x + r.w - 8, r.y + fs + 6);
    ctx.textAlign = "left";
  }

  // fire
  if (b.fire > 0.05) {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const fx = r.x + r.w * (0.55 + 0.08 * i);
      const fh = r.h * (0.12 + 0.16 * b.fire) * (0.7 + 0.3 * Math.sin(t * 9 + i * 1.7));
      ctx.fillStyle = i % 2 ? "rgba(255,140,40,0.85)" : "rgba(255,59,48,0.85)";
      ctx.beginPath();
      ctx.moveTo(fx - 5, r.y + r.h * 0.66);
      ctx.quadraticCurveTo(fx, r.y + r.h * 0.66 - fh, fx + 5, r.y + r.h * 0.66);
      ctx.closePath(); ctx.fill();
    }
  }
  // breach crack
  if (b.breach > 0.01) {
    ctx.strokeStyle = COL.red; ctx.lineWidth = 2;
    const bx = r.x + r.w - 14, by = r.y + r.h * 0.36;
    ctx.beginPath();
    ctx.moveTo(bx - 10, by - 8); ctx.lineTo(bx - 3, by - 2); ctx.lineTo(bx - 7, by + 3); ctx.lineTo(bx + 2, by + 9);
    ctx.stroke();
    // escaping atmosphere streaks
    ctx.strokeStyle = "rgba(255,59,48," + (0.35 + 0.3 * Math.sin(t * 6)) + ")";
    ctx.beginPath(); ctx.moveTo(bx + 2, by + 9); ctx.lineTo(bx + 10, by + 16); ctx.stroke();
  }
  if (b.coolant > 0.01) {
    ctx.fillStyle = "rgba(76,217,123,0.75)";
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.arc(r.x + r.w - 16 - i * 7, r.y + r.h * 0.5 + Math.sin(t * 3 + i) * 3, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  // scrubber
  if (b.scrubber) {
    ctx.strokeStyle = COL.blue; ctx.lineWidth = 1.5;
    const sx = r.x + r.w - 20, sy = r.y + r.h - 22;
    ctx.strokeRect(sx, sy, 12, 12);
    ctx.beginPath(); ctx.moveTo(sx + 6, sy + 12); ctx.lineTo(sx + 6, sy + 3); ctx.lineTo(sx + 3, sy + 6); ctx.moveTo(sx + 6, sy + 3); ctx.lineTo(sx + 9, sy + 6); ctx.stroke();
  }

  // crew pods
  const pods = g.crew.filter((c) => c.bay === b.id);
  const pr = Math.max(5, Math.min(9, r.w * 0.055));
  pods.forEach((p, i) => {
    const px = r.x + 10 + pr + (i % 6) * (pr * 2 + 4);
    const py = r.y + r.h * 0.78;
    ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fillStyle = !p.alive ? "#3a2020" : p.hypoxia > 60 ? COL.red : p.hypoxia > 20 ? COL.yellow : "#dfe9f3";
    ctx.fill();
    ctx.lineWidth = S.selectedPod === p.id ? 2.5 : 1;
    ctx.strokeStyle = S.selectedPod === p.id ? COL.yellow : p.escorted ? COL.blue : "#0e1217";
    ctx.stroke();
    ctx.fillStyle = "#0e1217"; ctx.font = "bold " + Math.max(7, pr) + "px monospace"; ctx.textAlign = "center";
    ctx.fillText(p.alive ? String(p.id) : "×", px, py + pr * 0.38);
    ctx.textAlign = "left";
    const hit = pr + 6;
    S.hits.push({ kind: "pod", id: p.id, bay: b.id, x: px - hit, y: py - hit, w: hit * 2, h: hit * 2 });
  });

  S.hits.push({ kind: "bay", id: b.id, x: r.x, y: r.y, w: r.w, h: r.h });
}

function doorGeom(L, d) {
  const a = bayRect(L, d.a);
  if (d.a + 1 === d.b) {
    // vertical door between left and right
    const x = a.x + a.w, y = a.y + a.h / 2;
    return { cx: x + L.gap / 2, cy: y, vertical: true, x1: x, x2: x + L.gap };
  }
  const y = a.y + a.h, x = a.x + a.w / 2;
  return { cx: x, cy: y + L.gap / 2, vertical: false, y1: y, y2: y + L.gap };
}

function drawDoor(L, g, d, t) {
  const gm = doorGeom(L, d);
  const a = g.bays[d.a], b = g.bays[d.b];
  const thick = Math.max(8, L.gap * 0.42);
  const len = Math.max(18, L.cell * 0.34);
  // corridor
  ctx.fillStyle = "#0b0f14";
  if (gm.vertical) ctx.fillRect(gm.x1, gm.cy - len / 2, L.gap, len);
  else ctx.fillRect(gm.cx - len / 2, gm.y1, len, L.gap);

  // flow arrow when open and pressure differs
  if (d.open && Math.abs(a.p - b.p) > 1.5) {
    const fromA = a.p > b.p;
    ctx.strokeStyle = "rgba(41,151,255,0.9)"; ctx.fillStyle = "rgba(41,151,255,0.9)"; ctx.lineWidth = 1.5;
    const dir = fromA ? 1 : -1;
    ctx.beginPath();
    if (gm.vertical) {
      const y = gm.cy - len / 2 - 4;
      ctx.moveTo(gm.cx - dir * 8, y); ctx.lineTo(gm.cx + dir * 8, y);
      ctx.moveTo(gm.cx + dir * 8, y); ctx.lineTo(gm.cx + dir * 4, y - 3);
      ctx.moveTo(gm.cx + dir * 8, y); ctx.lineTo(gm.cx + dir * 4, y + 3);
    } else {
      const x = gm.cx + len / 2 + 4;
      ctx.moveTo(x, gm.cy - dir * 8); ctx.lineTo(x, gm.cy + dir * 8);
      ctx.moveTo(x, gm.cy + dir * 8); ctx.lineTo(x - 3, gm.cy + dir * 4);
      ctx.moveTo(x, gm.cy + dir * 8); ctx.lineTo(x + 3, gm.cy + dir * 4);
    }
    ctx.stroke();
  }

  // Draw in corridor-local axes: u runs across the bulkhead gap, v runs along the doorway.
  ctx.save();
  ctx.translate(gm.cx, gm.cy);
  if (!gm.vertical) ctx.rotate(Math.PI / 2);
  const span = L.gap; // distance across the gap between the two bay walls
  if (d.open) {
    // open: both leaves retracted into the bulkhead pockets, clear blue passage between
    ctx.fillStyle = "rgba(41,151,255,0.16)";
    ctx.fillRect(-span / 2, -len / 2, span, len);
    ctx.strokeStyle = COL.blue; ctx.lineWidth = 1.5;
    ctx.fillStyle = "#17324d";
    const leaf = Math.max(4, len * 0.2);
    ctx.fillRect(-span / 2, -len / 2, span, leaf);
    ctx.strokeRect(-span / 2, -len / 2, span, leaf);
    ctx.fillRect(-span / 2, len / 2 - leaf, span, leaf);
    ctx.strokeRect(-span / 2, len / 2 - leaf, span, leaf);
    ctx.strokeStyle = "rgba(41,151,255,0.75)";
    ctx.beginPath(); ctx.moveTo(0, -len / 2 + leaf + 2); ctx.lineTo(0, len / 2 - leaf - 2); ctx.stroke();
  } else {
    // slammed: solid hazard-striped bulkhead sealing the corridor
    ctx.fillStyle = "#2a2410"; ctx.fillRect(-span / 2, -len / 2, span, len);
    ctx.save();
    ctx.beginPath(); ctx.rect(-span / 2, -len / 2, span, len); ctx.clip();
    ctx.strokeStyle = COL.yellow; ctx.lineWidth = 2;
    for (let y = -len / 2 - span; y < len / 2 + span; y += 6) {
      ctx.beginPath(); ctx.moveTo(-span, y); ctx.lineTo(span, y + span); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = COL.yellow; ctx.lineWidth = 1.5;
    ctx.strokeRect(-span / 2, -len / 2, span, len);
  }
  ctx.restore();
  const hw = Math.max(22, L.gap + 10), hh = Math.max(26, len + 6);
  if (gm.vertical) S.hits.push({ kind: "door", id: d.id, x: gm.cx - hw / 2, y: gm.cy - hh / 2, w: hw, h: hh });
  else S.hits.push({ kind: "door", id: d.id, x: gm.cx - hh / 2, y: gm.cy - hw / 2, w: hh, h: hw });
}

function ventGeom(L, v) {
  const r = bayRect(L, v.bay);
  const off = L.gap * 0.55 + 9;
  if (v.side === "N") return { x: r.x + r.w / 2, y: r.y - off, horiz: true, bx: r.x + r.w / 2, by: r.y };
  if (v.side === "S") return { x: r.x + r.w / 2, y: r.y + r.h + off, horiz: true, bx: r.x + r.w / 2, by: r.y + r.h };
  if (v.side === "W") return { x: r.x - off, y: r.y + r.w / 2, horiz: false, bx: r.x, by: r.y + r.w / 2 };
  if (v.side === "E") return { x: r.x + r.w + off, y: r.y + r.w / 2, horiz: false, bx: r.x + r.w, by: r.y + r.w / 2 };
  // dorsal port for reactor: inside top-right
  return { x: r.x + 16, y: r.y + r.h - 20, horiz: true, bx: null, dorsal: true };
}

function drawVent(L, g, v, t) {
  const gm = ventGeom(L, v);
  const s = Math.max(9, Math.min(14, L.cell * 0.09));
  if (gm.bx != null) {
    ctx.strokeStyle = v.open ? COL.red : "rgba(245,197,24,0.55)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(gm.bx, gm.by); ctx.lineTo(gm.x, gm.y); ctx.stroke();
  }
  ctx.save();
  ctx.translate(gm.x, gm.y);
  ctx.fillStyle = v.open ? "#3a0f0d" : "#2a2410";
  ctx.strokeStyle = v.open ? COL.red : COL.yellow;
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (gm.horiz) ctx.rect(-s, -s * 0.6, s * 2, s * 1.2);
  else ctx.rect(-s * 0.6, -s, s * 1.2, s * 2);
  ctx.fill(); ctx.stroke();
  // latch
  ctx.strokeStyle = v.open ? COL.red : COL.yellow;
  ctx.beginPath();
  if (v.open) { ctx.moveTo(-s * 0.6, 0); ctx.lineTo(s * 0.6, 0); }
  else { ctx.moveTo(0, -s * 0.4); ctx.lineTo(0, s * 0.4); }
  ctx.stroke();
  ctx.restore();
  if (v.open) {
    // vent plume
    ctx.strokeStyle = "rgba(255,59,48," + (0.4 + 0.3 * Math.sin(t * 10)) + ")";
    ctx.lineWidth = 1;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      if (v.side === "N" || v.side === "D") { ctx.moveTo(gm.x + i * 4, gm.y - s * 0.6); ctx.lineTo(gm.x + i * 7, gm.y - s * 1.6); }
      else if (v.side === "S") { ctx.moveTo(gm.x + i * 4, gm.y + s * 0.6); ctx.lineTo(gm.x + i * 7, gm.y + s * 1.6); }
      else if (v.side === "W") { ctx.moveTo(gm.x - s * 0.6, gm.y + i * 4); ctx.lineTo(gm.x - s * 1.6, gm.y + i * 7); }
      else { ctx.moveTo(gm.x + s * 0.6, gm.y + i * 4); ctx.lineTo(gm.x + s * 1.6, gm.y + i * 7); }
      ctx.stroke();
    }
  }
  const hit = Math.max(18, s + 8);
  S.hits.push({ kind: "vent", id: v.id, x: gm.x - hit, y: gm.y - hit, w: hit * 2, h: hit * 2 });
}

function drawDrone(L, g, d, t) {
  const r = bayRect(L, d.bay);
  const x = r.x + r.w - 14 - (d.id - 1) * 12;
  const y = r.y + r.h * 0.3 + Math.sin(t * 4 + d.id) * 1.5;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = d.state === "idle" ? "#6f7f90" : COL.yellow;
  ctx.fillRect(-4.5, -4.5, 9, 9);
  ctx.restore();
  if (d.state === "working" && d.task === "repair") {
    ctx.strokeStyle = "rgba(245,197,24," + (0.5 + 0.5 * Math.random()) + ")";
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 8, y + 10); ctx.stroke();
  }
}

// ------------------------------------------------------------------ input
function hitTest(x, y) {
  const order = ["pod", "vent", "door", "bay"];
  for (const kind of order) {
    for (let i = S.hits.length - 1; i >= 0; i--) {
      const h = S.hits[i];
      if (h.kind === kind && x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
    }
  }
  return null;
}

function onPointer(ev) {
  Snd.unlock();
  if (!S.game) return;
  const rect = canvas.getBoundingClientRect();
  const x = ev.clientX - rect.left, y = ev.clientY - rect.top;
  const h = hitTest(x, y);
  if (!h) return;
  if (h.kind === "door") { sendAction({ type: "door", door: h.id }); return; }
  if (h.kind === "vent") { sendAction({ type: "vent", vent: h.id }); return; }
  if (h.kind === "pod") {
    S.selectedPod = S.selectedPod === h.id ? null : h.id;
    S.selectedBay = h.bay;
    setHint(S.selectedPod != null ? "POD " + S.selectedPod + " selected — tap a pressurized bay to escort it there through open doors." : "Pod deselected.");
    renderInspector();
    return;
  }
  if (h.kind === "bay") {
    S.selectedBay = h.id;
    if (S.selectedPod != null) {
      const pod = S.selectedPod;
      S.selectedPod = null;
      sendAction({ type: "escort", crew: pod, bay: h.id });
    } else if (S.tool === "drone") {
      sendAction({ type: "drone", bay: h.id });
    } else if (S.tool === "scrubber") {
      sendAction({ type: "scrubber", bay: h.id });
    }
    renderInspector();
  }
}

canvas.addEventListener("pointerdown", onPointer);
canvas.addEventListener("pointermove", (ev) => {
  const rect = canvas.getBoundingClientRect();
  const h = hitTest(ev.clientX - rect.left, ev.clientY - rect.top);
  canvas.style.cursor = h ? "pointer" : "default";
});

$("insp").addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-pod]");
  if (!btn) return;
  const id = Number(btn.dataset.pod);
  S.selectedPod = S.selectedPod === id ? null : id;
  renderInspector();
});
$("cmd-drone").addEventListener("click", () => { if (S.selectedBay != null) sendAction({ type: "drone", bay: S.selectedBay }); });
$("cmd-scrub").addEventListener("click", () => { if (S.selectedBay != null) sendAction({ type: "scrubber", bay: S.selectedBay }); });
$("cmd-escort").addEventListener("click", () => {
  if (S.selectedBay != null && S.selectedPod != null) {
    const pod = S.selectedPod; S.selectedPod = null;
    sendAction({ type: "escort", crew: pod, bay: S.selectedBay });
  }
});
document.querySelectorAll(".ts-btn").forEach((b) => b.addEventListener("click", () => {
  S.tool = b.dataset.tool;
  document.querySelectorAll(".ts-btn").forEach((x) => x.classList.toggle("active", x === b));
  setHint(S.tool === "drone" ? "Bay tap dispatches a repair drone · tap doors to slam/open · tap yellow latches to vent" : S.tool === "scrubber" ? "Bay tap routes an O2 scrubber to that bay" : "Bay tap inspects only · use the command buttons to act");
}));

function togglePause() {
  if (!S.game || S.game.status !== "running" || S.overlayOpen) return;
  S.paused = !S.paused;
  updatePauseBtn();
  renderHud();
}
function updatePauseBtn() { $("btn-pause").textContent = S.paused ? "▶ RESUME" : "❚❚ PAUSE"; }
$("btn-pause").addEventListener("click", togglePause);
window.addEventListener("keydown", (ev) => {
  if (ev.code === "Space" && ev.target === document.body) { ev.preventDefault(); togglePause(); }
  if (ev.key === "m" || ev.key === "M") toggleMute();
});

function toggleMute() {
  forgeAudio.setMuted(!forgeAudio.isMuted());
  const m = forgeAudio.isMuted();
  $("btn-mute").textContent = m ? "♪ MUTED" : "♪ SND";
  $("btn-mute").setAttribute("aria-pressed", String(m));
}
$("btn-mute").addEventListener("click", toggleMute);

// ------------------------------------------------------------------ overlay / menus
const overlay = $("overlay");
function openOverlay(panel) {
  S.overlayOpen = true;
  overlay.classList.add("open");
  $("ov-close").hidden = !(S.game && S.game.status === "running");
  showPanel(panel || S.panel);
}
function closeOverlay() {
  S.overlayOpen = false;
  overlay.classList.remove("open");
}
$("ov-close").addEventListener("click", closeOverlay);
$("btn-menu").addEventListener("click", () => openOverlay(S.panel));
document.querySelectorAll(".mode-btn, .ptab").forEach((b) => b.addEventListener("click", () => openOverlay(b.dataset.panel)));

function starStr(n) { return "★".repeat(n) + "☆".repeat(3 - n); }

async function showPanel(panel) {
  S.panel = panel;
  document.querySelectorAll(".ptab").forEach((x) => x.classList.toggle("active", x.dataset.panel === panel));
  document.querySelectorAll(".mode-btn").forEach((x) => x.classList.toggle("active", x.dataset.panel === panel));
  await refreshProfile();
  const p = S.profile || { missions: [], daily: {}, dailyStreak: 0, endlessBest: { score: 0, wave: 0 } };
  const body = $("panel-body");
  if (panel === "missions") {
    const list = p.missions.length ? p.missions : E.MISSIONS.map((m) => ({ ...m, bestStars: 0, bestScore: 0 }));
    body.innerHTML = '<p class="lead">Six handcrafted orbital emergencies. Survive the shift and earn up to three stars for crew safety and hull integrity.</p><div class="mission-grid">' +
      list.map((m) => '<button class="mission" data-mission="' + m.id + '"><span class="m-idx">MISSION 0' + m.index + " · " + fmtTime(m.duration) + '</span><span class="m-name">' + escapeHtml(m.name) + '</span><span class="m-brief">' + escapeHtml(m.brief) + '</span><span class="m-stars">' + starStr(m.bestStars || 0) + (m.bestScore ? "  " + m.bestScore : "") + "</span></button>").join("") +
      "</div>";
    body.querySelectorAll("[data-mission]").forEach((b) => b.addEventListener("click", () => startShift("mission", { missionId: b.dataset.mission })));
  } else if (panel === "daily") {
    const today = E.utcDateKey();
    const d = (p.daily || {})[today];
    const scen = E.generateDaily(today);
    body.innerHTML = '<p class="lead">One deterministic crisis shift per UTC day. Every flight director worldwide faces the same station, the same storm. Finish to mint a shareable mission telemetry card.</p>' +
      '<div class="kv"><div><small>UTC DATE</small><b>' + today + '</b></div><div><small>DAILY STREAK</small><b>' + (p.dailyStreak || 0) + 'd</b></div><div><small>BEST TODAY</small><b>' + (d ? starStr(d.bestStars) : "—") + "</b></div></div>" +
      '<p class="lead">' + escapeHtml(scen.name) + " · " + scen.events.length + " scheduled incidents · " + fmtTime(scen.duration) + " shift</p>" +
      '<button class="big-btn" id="start-daily">' + (d ? "REFLY TODAY'S BREACH" : "START DAILY BREACH") + "</button>" +
      (d && d.telemetry ? '<h3 style="font-family:monospace;font-size:11px;letter-spacing:.18em;color:#93a3b5;margin-top:14px">LAST TELEMETRY CARD</h3><pre class="share-card" id="share-card">' + escapeHtml(d.telemetry) + '</pre><button class="big-btn alt" id="shareBtn">COPY SHARE CARD</button>' : "");
    $("start-daily").addEventListener("click", () => startShift("daily", { dateKey: today }));
    const sb = $("shareBtn");
    if (sb) sb.addEventListener("click", () => copyText(d.telemetry, sb));
  } else if (panel === "endless") {
    body.innerHTML = '<p class="lead">Escalating orbital debris waves. Clear each wave\'s hazards before the clock runs out, then pick one station upgrade before the next wave hits.</p>' +
      '<div class="kv"><div><small>BEST SCORE</small><b>' + (p.endlessBest?.score || 0) + '</b></div><div><small>BEST WAVE</small><b>' + (p.endlessBest?.wave || 0) + '</b></div><div><small>START</small><b>WAVE 1</b></div></div>' +
      '<button class="big-btn" id="start-endless">LAUNCH ENDLESS ORBIT</button>';
    $("start-endless").addEventListener("click", () => startShift("endless", {}));
  } else {
    body.innerHTML = '<div class="manual"><h3>OBJECTIVE</h3><ul><li>Keep crew pods breathing (pressure ≥ 62 kPa, O2 ≥ 16%) and hulls intact until the shift clock ends and hazards are cleared.</li></ul>' +
      "<h3>CONTROLS</h3><ul><li><b>Bulkhead doors</b> between bays: tap to slam shut and isolate a breach, or open to equalize pressure.</li><li><b>Yellow airlock latches</b> on the hull: tap to vent a bay to vacuum and snuff electrical fires, then seal and re-pressurize.</li><li><b>Tap a bay</b>: dispatch a repair drone to weld breaches and patch coolant leaks.</li><li><b>Route scrubber</b>: sends an O2 scrubber to the inspected bay to refill pressure from reserve tanks.</li><li><b>Crew pods</b>: tap a pod, then tap a safe bay to have a drone escort it through open doors.</li><li><b>Space</b>: tactical pause. <b>M</b>: mute.</li></ul>" +
      "<h3>PRIVACY</h3><ul><li>All simulation runs locally; progress is stored on this device or the local game server.</li></ul></div>";
  }
}

function copyText(text, btn) {
  const done = () => { if (btn) { const old = btn.textContent; btn.textContent = "COPIED ✓"; setTimeout(() => (btn.textContent = old), 1400); } };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
  else fallbackCopy(text, done);
}
function fallbackCopy(text, done) {
  const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
  try { document.execCommand("copy"); } catch {}
  ta.remove(); done();
}

// ------------------------------------------------------------------ banners
function hideBanner() { $("banner").hidden = true; S.bannerKind = null; }

function onShiftEnd(view) {
  portalGameplayEnd();
  const won = view.status === "won";
  Snd.play(won ? "win" : "lose");
  const banner = $("banner");
  banner.hidden = false;
  banner.className = "banner" + (won ? "" : " lost");
  S.bannerKind = "end";
  const telemetry = S.telemetry || E.telemetryCard(S.local || { ...view, bays: view.bays, crew: view.crew, stats: view.stats });
  let html = "<h3>" + (won ? "SHIFT SURVIVED" : "SHIFT LOST") + "</h3>";
  if (won) html += '<div class="stars-big">' + starStr(view.stars) + "</div>";
  else html += "<p>" + escapeHtml(view.lossReason || "") + "</p>";
  html += "<p>CREW SAVED " + view.crewAlive + "/" + view.crewTotal + " · HULL " + Math.round(view.hull) + "% · SCORE " + view.score + "</p>";
  if (view.mode === "daily") html += '<pre id="share-card">' + escapeHtml(telemetry) + "</pre>";
  html += '<div class="row">';
  if (view.mode === "endless" && won) {
    html += "</div><p>CHOOSE A STATION UPGRADE FOR WAVE " + (view.wave + 1) + '</p><div class="upgrade-grid">' +
      S.upgradeChoices.map((u) => '<button class="upgrade" data-up="' + u.id + '"><b>' + escapeHtml(u.name) + "</b><span>" + escapeHtml(u.desc) + "</span></button>").join("") + "</div>";
  } else {
    if (view.mode === "daily") html += '<button class="big-btn" id="banner-share">COPY TELEMETRY CARD</button>';
    html += '<button class="big-btn alt" id="banner-retry">REFLY SHIFT</button><button class="big-btn alt" id="banner-menu">OPS MENU</button></div>';
  }
  banner.innerHTML = html;
  banner.querySelectorAll("[data-up]").forEach((b) => b.addEventListener("click", () => chooseUpgrade(b.dataset.up)));
  const sh = $("banner-share");
  if (sh) sh.addEventListener("click", () => copyText(telemetry, sh));
  const rt = $("banner-retry");
  if (rt) rt.addEventListener("click", () => {
    const g = S.game;
    if (g.mode === "mission") startShift("mission", { missionId: g.scenarioId });
    else if (g.mode === "daily") startShift("daily", { dateKey: g.dateKey });
    else startShift("endless", {});
  });
  const mn = $("banner-menu");
  if (mn) mn.addEventListener("click", () => { hideBanner(); openOverlay(view.mode === "mission" ? "missions" : view.mode); });
  refreshProfile();
}

// ------------------------------------------------------------------ loop
function frame(now) {
  const dt = Math.min(0.25, (now - (S.lastFrame || now)) / 1000);
  S.lastFrame = now;
  if (S.game && S.game.status === "running" && !S.paused && !S.overlayOpen) {
    S.tickAcc += dt * S.timeScale;
    if (S.tickAcc >= 0.25) {
      const secs = Math.min(1, Math.round(S.tickAcc * 10) / 10);
      S.tickAcc = 0;
      sendTick(secs);
    }
    // klaxon when any bay is in vacuum or breached
    const alarm = S.game.bays.some((b) => b.status === "VACUUM" || b.breach > 0.01 || b.collapsed);
    if (alarm && now - S.klaxonAt > 1600) { S.klaxonAt = now; Snd.play("klaxon"); }
  }
  draw(now);
  requestAnimationFrame(frame);
}

async function boot() {
  resize();
  window.addEventListener("resize", resize);
  try {
    const h = await api("/api/health");
    S.staticMode = !h.ok || h.data.mode === "static-localStorage";
    if (!S.staticMode) {
      const p = await api("/api/airlock/profile");
      if (!p.ok) S.staticMode = true;
    }
  } catch { S.staticMode = true; }
  await refreshProfile();
  if (forgeAudio.isMuted()) { $("btn-mute").textContent = "♪ MUTED"; $("btn-mute").setAttribute("aria-pressed", "true"); }
  openOverlay("missions");
  requestAnimationFrame(frame);
}

window.__FORGE_SMOKE__ = async () => {
  await startShift("mission", { missionId: "m1" });
  await sendAction({ type: "door", door: 0 });
  await sendTick(1);
  await S.queue;
  return { ok: !!S.game && S.game.mode === "mission", t: S.game?.t ?? 0 };
};

window.__AIRLOCK9__ = {
  state: () => S,
  startShift,
  sendAction,
  sendTick,
  async fastForward(seconds) {
    let left = seconds;
    while (left > 0) { const s = Math.min(5, left); await sendTick(s); left -= s; }
    await S.queue;
  },
  setPaused(p) { S.paused = !!p; updatePauseBtn(); },
};

boot();

// Optional web-portal ad hooks (AdBridge). Every call is a safe no-op when window.AdBridge is absent.
function portalGameplayStart() {
  try { window.AdBridge?.gameplayStart?.(); } catch { /* portal SDK optional */ }
}
function portalGameplayEnd() {
  try { window.AdBridge?.gameplayStop?.(); } catch { /* portal SDK optional */ }
  try {
    const pending = window.AdBridge?.requestMidroll?.();
    if (pending && typeof pending.catch === "function") pending.catch(() => {});
  } catch { /* portal SDK optional */ }
}

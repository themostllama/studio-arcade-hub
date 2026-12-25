import {
  CAMPAIGN,
  acousticSample,
  buildDailyShareCard,
  circDist,
  getCampaignSafe,
  getDailySafe,
  getEndlessSafe,
  judgeSet,
  normDial,
  replayAttempts,
  scoreCrack,
  utcDateKey
} from "./shared/lock.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const dialCanvas = document.getElementById("dial");
const dctx = dialCanvas.getContext("2d");
const scope = document.getElementById("scope");
const sctx = scope.getContext("2d");
const audio = createAudioEngine({ storageKey: "vaultcracker_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const state = {
  mode: "campaign",
  safeId: 1,
  round: 1,
  seed: "heist",
  date: utcDateKey(),
  safe: null,
  dial: 0,
  direction: "cw",
  pinIndex: 0,
  setPins: [],
  attempts: [],
  heat: 0,
  falseCount: 0,
  revision: 0,
  progress: { levels: [], dailyRuns: [], streak: 0 },
  startedAt: performance.now(),
  patrolLeft: 90,
  phase: "play",
  shareText: "",
  drag: null,
  lastTick: null,
  scopePhase: 0,
  flash: 0,
  flashKind: ""
};

function $(id) { return document.getElementById(id); }

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

function safeForMode() {
  if (state.mode === "daily") return getDailySafe(state.date);
  if (state.mode === "endless") return getEndlessSafe(state.round, state.seed);
  return getCampaignSafe(state.safeId);
}

async function loadProgress() {
  try {
    const { data } = await api("/api/bootstrap");
    if (typeof data.revision === "number") state.revision = data.revision;
    if (Array.isArray(data.levels)) state.progress.levels = data.levels;
    if (Array.isArray(data.dailyRuns)) state.progress.dailyRuns = data.dailyRuns;
    if (typeof data.streak === "number") state.progress.streak = data.streak;
    else if (data.streak && typeof data.streak.currentStreak === "number") state.progress.streak = data.streak.currentStreak;
  } catch {
    // static fallback
  }
  $("revision-pill").textContent = "REV " + state.revision;
}

function loadSafe() {
  state.safe = safeForMode();
  state.dial = 0;
  state.direction = "cw";
  state.pinIndex = 0;
  state.setPins = state.safe.pins.map(() => false);
  state.attempts = [];
  state.heat = 0;
  state.falseCount = 0;
  state.startedAt = performance.now();
  state.patrolLeft = state.safe.patrolSeconds;
  state.phase = "play";
  state.shareText = "";
  state.flash = 0;
  $("banner").hidden = true;
  renderMeta();
  renderLists();
  renderPins();
  updateHud();
  setStatus("LISTEN FOR THE DEEP RESONANCE · SET EACH BRASS PIN");
}

function renderMeta() {
  const s = state.safe;
  const kicker = state.mode === "daily"
    ? "DAILY SAFE · " + s.wheels + " WHEELS"
    : state.mode === "endless"
      ? "ENDLESS · ROUND " + String(state.round).padStart(2, "0")
      : "SAFE " + String(s.id).padStart(2, "0") + " · " + s.wheels + " WHEELS";
  $("safe-kicker").textContent = kicker;
  $("safe-name").textContent = s.name;
  $("safe-brief").textContent = s.brief;
  $("left-label").textContent = state.mode === "daily" ? "DAILY SAFE" : state.mode === "endless" ? "ENDLESS HEIST" : "HEIST CAMPAIGN";
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("safe-list").hidden = state.mode !== "campaign";
  if (state.mode === "daily") {
    $("daily-date").textContent = state.date + " UTC";
    $("daily-streak").textContent = "STREAK " + (state.progress.streak || 0);
  }
  if (state.mode === "endless") $("endless-round").textContent = "ROUND " + state.round;
}

function bestFor(id) {
  const row = (state.progress.levels || []).find((l) => l.levelId === "campaign:" + id);
  return row ? "★".repeat(row.stars) + "☆".repeat(Math.max(0, 3 - row.stars)) : "☆☆☆";
}

function renderLists() {
  const list = $("safe-list");
  list.innerHTML = "";
  for (const s of CAMPAIGN) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = s.id === state.safeId ? "active" : "";
    btn.innerHTML = "<span class=\"nm\">" + String(s.id).padStart(2, "0") + "  " + s.name + "</span><span class=\"meta\">" + s.wheels + " WHEELS · " + bestFor(s.id) + "</span>";
    btn.addEventListener("click", () => {
      state.safeId = s.id;
      loadSafe();
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
}

function renderPins() {
  const ol = $("pin-stack");
  ol.innerHTML = "";
  state.safe.pins.forEach((p, i) => {
    const li = document.createElement("li");
    if (state.setPins[i]) li.classList.add("set");
    if (i === state.pinIndex && state.phase === "play") li.classList.add("active");
    const label = state.setPins[i] ? "SEATED" : i === state.pinIndex ? "LISTENING" : "LOCKED";
    li.innerHTML = "<span>PIN " + (i + 1) + "</span><span>" + label + "</span>";
    ol.appendChild(li);
  });
  const pin = state.safe.pins[Math.min(state.pinIndex, state.safe.pins.length - 1)];
  $("dir-cue").textContent = pin.direction === "cw" ? "TURN CLOCKWISE →" : "← TURN COUNTER-CLOCKWISE";
}

function updateHud() {
  const sample = acousticSample(state.safe, Math.min(state.pinIndex, state.safe.pins.length - 1), state.dial);
  $("stat-dial").textContent = state.dial.toFixed(1).padStart(4, "0");
  $("stat-pin").textContent = Math.min(state.pinIndex + 1, state.safe.wheels) + "/" + state.safe.wheels;
  $("stat-false").textContent = String(state.falseCount);
  $("heat-value").textContent = String(Math.round(state.heat));
  $("heat-fill").style.width = Math.min(100, state.heat) + "%";
  const ratio = Math.max(0, state.patrolLeft / state.safe.patrolSeconds);
  $("patrol-fill").style.width = (ratio * 100).toFixed(1) + "%";
  $("patrol-value").textContent = Math.ceil(Math.max(0, state.patrolLeft)) + "s";
  let contact = "CONTACT —";
  let scopeLabel = "TRACE IDLE";
  if (sample.contact === "true") { contact = "TRUE GATE · DEEP RESONANCE"; scopeLabel = "HARMONIC LOCK"; }
  else if (sample.contact === "false") { contact = "FALSE GATE · DULL CLINK"; scopeLabel = "FALSE CONTACT"; }
  else if (sample.contact === "near-true") { contact = "RESONANCE RISING"; scopeLabel = "HARMONICS BUILDING"; }
  else if (sample.contact === "near-false") { contact = "DULL CONTACT NEARBY"; scopeLabel = "FLAT TRACE"; }
  $("contact-line").textContent = contact;
  $("scope-readout").textContent = scopeLabel + " · " + state.direction.toUpperCase();
}

function setStatus(text) { $("status-line").textContent = text; }

function ctxAudio() {
  if (audio.isMuted()) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctxAudio.ctx) ctxAudio.ctx = new AC();
  if (ctxAudio.ctx.state === "suspended") ctxAudio.ctx.resume().catch(() => {});
  return ctxAudio.ctx;
}

function envGain(c, peak, dur) {
  const g = c.createGain();
  const now = c.currentTime;
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(peak, now + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  g.connect(c.destination);
  return g;
}

function playTick() {
  const c = ctxAudio();
  if (!c) return;
  const now = c.currentTime;
  const osc = c.createOscillator();
  osc.type = "square";
  osc.frequency.setValueAtTime(1480, now);
  osc.frequency.exponentialRampToValueAtTime(620, now + 0.03);
  const g = envGain(c, 0.045, 0.035);
  osc.connect(g);
  osc.start(now);
  osc.stop(now + 0.04);
}

function playTrue() {
  const c = ctxAudio();
  if (!c) return;
  const now = c.currentTime;
  [110, 220, 330].forEach((f, i) => {
    const osc = c.createOscillator();
    osc.type = i === 0 ? "sine" : "triangle";
    osc.frequency.setValueAtTime(f, now);
    const g = envGain(c, 0.16 / (i + 1), 0.42);
    osc.connect(g);
    osc.start(now);
    osc.stop(now + 0.46);
  });
}

function playFalse() {
  const c = ctxAudio();
  if (!c) return;
  const now = c.currentTime;
  const osc = c.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(190, now);
  osc.frequency.exponentialRampToValueAtTime(120, now + 0.09);
  const g = envGain(c, 0.09, 0.1);
  osc.connect(g);
  osc.start(now);
  osc.stop(now + 0.12);
}

function playBolt() {
  const c = ctxAudio();
  if (!c) return;
  const now = c.currentTime;
  const osc = c.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(70, now);
  osc.frequency.exponentialRampToValueAtTime(38, now + 0.55);
  const g = envGain(c, 0.18, 0.6);
  const filter = c.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 280;
  osc.connect(filter);
  filter.connect(g);
  osc.start(now);
  osc.stop(now + 0.65);
}

function playAlarm() {
  const c = ctxAudio();
  if (!c) return;
  const now = c.currentTime;
  const osc = c.createOscillator();
  osc.type = "square";
  osc.frequency.setValueAtTime(420, now);
  osc.frequency.setValueAtTime(310, now + 0.12);
  const g = envGain(c, 0.08, 0.28);
  osc.connect(g);
  osc.start(now);
  osc.stop(now + 0.3);
}

function rotateBy(delta) {
  if (state.phase !== "play" || !state.safe) return;
  if (!delta) return;
  const prev = state.dial;
  state.dial = normDial(state.dial + delta);
  state.direction = delta > 0 ? "cw" : "ccw";
  const a = Math.floor(prev);
  const b = Math.floor(state.dial);
  if (a !== b) playTick();
  const sample = acousticSample(state.safe, state.pinIndex, state.dial);
  if (sample.contact === "true" && state.lastContact !== "true") playTrue();
  if (sample.contact === "false" && state.lastContact !== "false") playFalse();
  state.lastContact = sample.contact;
  updateHud();
}

function fail(reason) {
  state.phase = "lost";
  const banner = $("banner");
  banner.hidden = false;
  banner.textContent = reason;
  setStatus(reason + " · RESET THE SAFE");
  playAlarm();
}

function setPin() {
  if (state.phase !== "play" || !state.safe) return;
  const judged = judgeSet(state.safe, state.pinIndex, state.dial, state.direction);
  state.attempts.push({ pin: state.pinIndex, dial: state.dial, direction: state.direction });
  state.heat = Math.min(100, state.heat + judged.heat);
  state.flash = 1;
  state.flashKind = judged.kind;
  if (judged.kind === "true") {
    state.setPins[state.pinIndex] = true;
    state.pinIndex += 1;
    playTrue();
    setStatus(judged.message);
  } else if (judged.kind === "false") {
    state.falseCount += 1;
    playFalse();
    setStatus(judged.message);
  } else {
    playTick();
    setStatus(judged.message);
  }
  if (state.heat >= 100) {
    fail("ALARM TRIPPED");
  } else if (state.pinIndex >= state.safe.pins.length) {
    crack();
  }
  renderPins();
  updateHud();
}

async function persistCrack(replay, scoring) {
  const payload = {
    expectedRevision: state.revision,
    mode: state.mode,
    safeId: state.safeId,
    date: state.date,
    round: state.round,
    seed: state.seed,
    attempts: state.attempts,
    timeMs: Math.round(performance.now() - state.startedAt)
  };
  try {
    const { res, data } = await api("/api/crack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (res.status === 409 && typeof data.currentRevision === "number") {
      state.revision = data.currentRevision;
      payload.expectedRevision = state.revision;
      const retry = await api("/api/crack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (retry.data && retry.data.authoritative) return retry.data;
    } else if (data && data.authoritative) {
      return data;
    }
  } catch {
    // local result stands
  }
  // Static PublishKit shim does not implement /api/crack. Persist through ForgeKit routes.
  try {
    const rev = state.revision;
    if (state.mode === "daily") {
      const { data } = await api("/api/progress/daily", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: rev,
          dateStr: state.date,
          completed: true,
          score: scoring.score,
          stars: scoring.stars,
          durationMs: payload.timeMs,
          shareGrid: buildDailyShareCard(state.date, replay, scoring)
        })
      });
      if (typeof data.revision === "number") state.revision = data.revision;
    } else if (state.mode === "endless") {
      const { data } = await api("/api/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: rev,
          mode: "endless",
          playerName: "CRACKER",
          score: scoring.score,
          meta: { round: state.round }
        })
      });
      if (typeof data.revision === "number") state.revision = data.revision;
    } else {
      const { data } = await api("/api/progress/level", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: rev,
          levelId: "campaign:" + state.safeId,
          stars: scoring.stars,
          score: scoring.score,
          timeMs: payload.timeMs
        })
      });
      if (typeof data.revision === "number") state.revision = data.revision;
    }
  } catch {
    // ignore
  }
  return null;
}

async function crack() {
  state.phase = "cracked";
  const timeMs = Math.round(performance.now() - state.startedAt);
  const replay = replayAttempts(state.safe, state.attempts);
  const scoring = scoreCrack(state.safe, replay, timeMs);
  $("stat-score").textContent = String(scoring.score);
  const banner = $("banner");
  banner.hidden = false;
  banner.textContent = "VAULT OPEN · " + scoring.stars + "★ · " + scoring.score;
  setStatus("BOLTS WITHDRAWN · SAFE CRACKED");
  playBolt();
  const saved = await persistCrack(replay, scoring);
  if (saved) {
    state.revision = saved.revision;
    if (saved.state) {
      state.progress.levels = saved.state.levels || state.progress.levels;
      state.progress.dailyRuns = saved.state.dailyRuns || state.progress.dailyRuns;
      if (typeof saved.state.streak === "number") state.progress.streak = saved.state.streak;
      else if (saved.state.streak && typeof saved.state.streak.currentStreak === "number") state.progress.streak = saved.state.streak.currentStreak;
    }
    if (saved.shareCard) state.shareText = saved.shareCard;
    if (saved.scoring) $("stat-score").textContent = String(saved.scoring.score);
  }
  $("revision-pill").textContent = "REV " + state.revision;
  if (state.mode === "daily") {
    const card = state.shareText || buildDailyShareCard(state.date, replay, scoring);
    state.shareText = card;
    $("share-card").textContent = card;
  }
  if (state.mode === "campaign") renderLists();
  if (state.mode === "endless" && state.round < 40) {
    // advance happens on reset/next via button? auto next after crack would skip celebration.
  }
}

function drawDial() {
  const c = dialCanvas;
  const w = c.width;
  const h = c.height;
  dctx.clearRect(0, 0, w, h);
  dctx.fillStyle = "#15181d";
  dctx.fillRect(0, 0, w, h);

  // cutaway plate
  dctx.fillStyle = "#1a1f26";
  dctx.strokeStyle = "#3a3428";
  dctx.lineWidth = 2;
  roundRect(dctx, 18, 18, w - 36, h - 36, 8);
  dctx.fill();
  dctx.stroke();

  const cracked = state.phase === "cracked";
  const cx = 292;
  const cy = 246;
  const R = 176;

  // outer steel ring
  const ring = dctx.createRadialGradient(cx - 40, cy - 50, 30, cx, cy, R + 18);
  ring.addColorStop(0, "#3a424c");
  ring.addColorStop(0.55, "#232a33");
  ring.addColorStop(1, "#101318");
  dctx.beginPath();
  dctx.arc(cx, cy, R + 16, 0, Math.PI * 2);
  dctx.fillStyle = ring;
  dctx.fill();
  dctx.lineWidth = 3;
  dctx.strokeStyle = "#4a4336";
  dctx.stroke();

  // knurl
  dctx.save();
  dctx.translate(cx, cy);
  dctx.rotate((state.dial / 100) * Math.PI * 2);
  for (let i = 0; i < 100; i++) {
    const a = (i / 100) * Math.PI * 2 - Math.PI / 2;
    const major = i % 5 === 0;
    const inner = major ? R - 16 : R - 8;
    dctx.beginPath();
    dctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    dctx.lineTo(Math.cos(a) * (R + 8), Math.sin(a) * (R + 8));
    dctx.strokeStyle = major ? "#dfb04a" : "#6d6250";
    dctx.lineWidth = major ? 2 : 1;
    dctx.stroke();
    if (i % 10 === 0) {
      const spin = (state.dial / 100) * Math.PI * 2;
      const world = a + spin;
      const lx = cx + Math.cos(world) * (R - 32);
      const ly = cy + Math.sin(world) * (R - 32);
      dctx.save();
      dctx.setTransform(1, 0, 0, 1, 0, 0);
      dctx.fillStyle = "#f6e2b0";
      dctx.font = "14px ui-monospace, Menlo, monospace";
      dctx.textAlign = "center";
      dctx.textBaseline = "middle";
      dctx.fillText(String(i).padStart(2, "0"), lx, ly);
      dctx.restore();
    }
  }
  // knurled grip teeth on rim
  for (let i = 0; i < 80; i++) {
    const a = (i / 80) * Math.PI * 2;
    dctx.beginPath();
    dctx.arc(Math.cos(a) * (R + 12), Math.sin(a) * (R + 12), 1.6, 0, Math.PI * 2);
    dctx.fillStyle = i % 2 ? "#8d7030" : "#dfb04a";
    dctx.fill();
  }
  dctx.restore();

  // brass dial face
  const face = dctx.createRadialGradient(cx - 30, cy - 36, 10, cx, cy, 132);
  face.addColorStop(0, "#f0cc78");
  face.addColorStop(0.45, "#dfb04a");
  face.addColorStop(1, "#8a6824");
  dctx.beginPath();
  dctx.arc(cx, cy, 128, 0, Math.PI * 2);
  dctx.fillStyle = face;
  dctx.fill();
  dctx.lineWidth = 3;
  dctx.strokeStyle = "#5c4818";
  dctx.stroke();

  // brushed lines
  dctx.save();
  dctx.beginPath();
  dctx.arc(cx, cy, 124, 0, Math.PI * 2);
  dctx.clip();
  dctx.strokeStyle = "rgba(90, 64, 16, 0.18)";
  for (let y = cy - 124; y < cy + 124; y += 4) {
    dctx.beginPath();
    dctx.moveTo(cx - 130, y);
    dctx.lineTo(cx + 130, y + 8);
    dctx.stroke();
  }
  dctx.restore();

  dctx.beginPath();
  dctx.arc(cx, cy, 46, 0, Math.PI * 2);
  dctx.fillStyle = "#1a1e24";
  dctx.fill();
  dctx.strokeStyle = "#dfb04a";
  dctx.lineWidth = 2;
  dctx.stroke();
  dctx.fillStyle = "#ffb347";
  dctx.font = "20px ui-monospace, Menlo, monospace";
  dctx.textAlign = "center";
  dctx.textBaseline = "middle";
  dctx.fillText(state.dial.toFixed(1), cx, cy);

  // index mark at top, fixed
  dctx.beginPath();
  dctx.moveTo(cx, cy - R - 22);
  dctx.lineTo(cx - 8, cy - R - 36);
  dctx.lineTo(cx + 8, cy - R - 36);
  dctx.closePath();
  dctx.fillStyle = "#ffb347";
  dctx.fill();

  // tumbler cutaway stack on the right
  const stackX = 500;
  const pins = state.safe ? state.safe.pins : [];
  dctx.fillStyle = "#10141a";
  dctx.fillRect(470, 42, 150, 412);
  dctx.strokeStyle = "#3a3428";
  dctx.strokeRect(470, 42, 150, 412);
  dctx.fillStyle = "#dfb04a";
  dctx.font = "11px ui-monospace, Menlo, monospace";
  dctx.textAlign = "left";
  dctx.textBaseline = "alphabetic";
  dctx.fillText("CUTAWAY", 492, 68);

  pins.forEach((p, i) => {
    const y = 92 + i * 56;
    const seated = state.setPins[i];
    const active = i === state.pinIndex && state.phase === "play";
    // wheel
    dctx.beginPath();
    dctx.ellipse(528, y + 16, 40, 20, 0, 0, Math.PI * 2);
    dctx.fillStyle = seated ? "#dfb04a" : "#6e5a28";
    dctx.fill();
    dctx.strokeStyle = active ? "#ffb347" : "#3a3428";
    dctx.lineWidth = active ? 2 : 1;
    dctx.stroke();
    // gate notch
    dctx.fillStyle = "#15181d";
    dctx.fillRect(528, y + 4, 8, 10);
    // pin
    const pinDrop = seated ? 10 : 0;
    dctx.fillStyle = seated ? "#f0cc78" : "#c4963a";
    dctx.fillRect(574, y - 10 + pinDrop, 16, 44);
    dctx.fillStyle = "#e7e1d4";
    dctx.font = "11px ui-monospace, Menlo, monospace";
    dctx.fillText("W" + (i + 1), 596, y + 20);
  });

  // bolt channel drawn above the dial so the degree ring never covers it
  dctx.fillStyle = "#2a313a";
  dctx.fillRect(36, h - 62, w - 72, 26);
  dctx.fillStyle = cracked ? "#dfb04a" : "#8d7030";
  const boltX = cracked ? 78 : 46;
  dctx.fillRect(boltX, h - 56, 196, 14);
  dctx.fillStyle = "#f0d59a";
  dctx.font = "12px ui-monospace, Menlo, monospace";
  dctx.textAlign = "left";
  dctx.textBaseline = "middle";
  dctx.fillText(cracked ? "BOLT WITHDRAWN" : "BOLT THROWN", 258, h - 49);

  if (state.flash > 0.05) {
    dctx.strokeStyle = state.flashKind === "true" ? "rgba(255,179,71," + state.flash + ")" : "rgba(214,69,69," + state.flash * 0.8 + ")";
    dctx.lineWidth = 6;
    dctx.beginPath();
    dctx.arc(cx, cy, R + 20, 0, Math.PI * 2);
    dctx.stroke();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawScope() {
  const w = scope.width;
  const h = scope.height;
  sctx.fillStyle = "#0c0e11";
  sctx.fillRect(0, 0, w, h);
  sctx.strokeStyle = "rgba(255,179,71,0.12)";
  sctx.lineWidth = 1;
  for (let x = 0; x < w; x += 20) {
    sctx.beginPath(); sctx.moveTo(x, 0); sctx.lineTo(x, h); sctx.stroke();
  }
  for (let y = 0; y < h; y += 18) {
    sctx.beginPath(); sctx.moveTo(0, y); sctx.lineTo(w, y); sctx.stroke();
  }
  if (!state.safe) return;
  const sample = acousticSample(state.safe, Math.min(state.pinIndex, state.safe.pins.length - 1), state.dial);
  const mid = h / 2;
  sctx.beginPath();
  for (let x = 0; x < w; x++) {
    const t = x / w * Math.PI * 8 + state.scopePhase;
    const noise = Math.sin(t * 3.7) * 1.4 + Math.sin(t * 9.1) * 0.6;
    const trueWave = sample.trueProx * (
      Math.sin(t) * 34 +
      Math.sin(t * 2) * 16 +
      Math.sin(t * 3) * 9
    );
    const falseWave = sample.falseProx * Math.sin(t * 0.55) * 12;
    const y = mid + noise + trueWave + falseWave;
    if (x === 0) sctx.moveTo(x, y);
    else sctx.lineTo(x, y);
  }
  sctx.strokeStyle = sample.trueProx > sample.falseProx + 0.08 ? "#ffb347" : sample.falseProx > 0.25 ? "#c47a4a" : "#b8893e";
  sctx.lineWidth = 2;
  sctx.shadowColor = "#ffb347";
  sctx.shadowBlur = 6 + sample.trueProx * 10;
  sctx.stroke();
  sctx.shadowBlur = 0;
}

function frame(now) {
  if (state.phase === "play" && state.safe) {
    const elapsed = (now - state.startedAt) / 1000;
    state.patrolLeft = state.safe.patrolSeconds - elapsed;
    if (state.patrolLeft <= 0) {
      state.patrolLeft = 0;
      fail("GUARD PATROL");
    }
    updateHud();
  }
  if (state.flash > 0) state.flash = Math.max(0, state.flash - 0.03);
  state.scopePhase += 0.08;
  if (state.safe) {
    drawDial();
    drawScope();
  }
  requestAnimationFrame(frame);
}

function pointerAngle(ev) {
  const rect = dialCanvas.getBoundingClientRect();
  const x = (ev.clientX - rect.left) * (dialCanvas.width / rect.width);
  const y = (ev.clientY - rect.top) * (dialCanvas.height / rect.height);
  return Math.atan2(y - 246, x - 292);
}

dialCanvas.addEventListener("pointerdown", (ev) => {
  dialCanvas.setPointerCapture(ev.pointerId);
  state.drag = { angle: pointerAngle(ev) };
  audio.unlock();
});
dialCanvas.addEventListener("pointermove", (ev) => {
  if (!state.drag) return;
  const ang = pointerAngle(ev);
  let d = ang - state.drag.angle;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  state.drag.angle = ang;
  // pointer radians to dial units: full turn = 100
  rotateBy((d / (Math.PI * 2)) * 100);
});
dialCanvas.addEventListener("pointerup", () => { state.drag = null; });
dialCanvas.addEventListener("pointercancel", () => { state.drag = null; });
dialCanvas.addEventListener("wheel", (ev) => {
  ev.preventDefault();
  rotateBy(ev.deltaY > 0 ? 0.6 : -0.6);
}, { passive: false });

window.addEventListener("keydown", (ev) => {
  if (ev.key === "ArrowRight" || ev.key === "ArrowUp") { ev.preventDefault(); rotateBy(ev.shiftKey ? 1 : 0.4); }
  if (ev.key === "ArrowLeft" || ev.key === "ArrowDown") { ev.preventDefault(); rotateBy(ev.shiftKey ? -1 : -0.4); }
  if (ev.key === " " || ev.key === "Enter") { ev.preventDefault(); setPin(); }
});

$("btn-cw").addEventListener("click", () => rotateBy(0.5));
$("btn-ccw").addEventListener("click", () => rotateBy(-0.5));
$("btn-set").addEventListener("click", setPin);
$("btn-reset").addEventListener("click", () => {
  if (state.mode === "endless" && state.phase === "cracked") state.round = Math.min(40, state.round + 1);
  loadSafe();
});
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", muted ? "true" : "false");
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setStatus("GATE CARD COPIED"); }
  catch { setStatus("COPY BLOCKED · SELECT THE CARD"); }
});

document.querySelectorAll(".mode").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b === btn));
    state.mode = btn.dataset.mode;
    loadSafe();
  });
});

window.__FORGE_SMOKE__ = async () => {
  if (!state.safe) return { ok: false, reason: "no safe" };
  rotateBy(1.2);
  const sample = acousticSample(state.safe, 0, state.dial);
  return { ok: true, dial: Number(state.dial.toFixed(2)), wheels: state.safe.wheels, contact: sample.contact };
};

window.__VAULT__ = {
  state,
  rotateBy,
  setPin,
  loadSafe,
  judgeSet
};

await loadProgress();
loadSafe();
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
requestAnimationFrame(frame);

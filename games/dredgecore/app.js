// DredgeCore client — canvas renderer, input, procedural audio, persistence bridge.
import * as E from "./shared/engine.mjs";
import { createSimulationLoop, stateChecksum } from "./vendor/core.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const { T } = E;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const CAPTURE = params.get("capture");

const audio = createAudioEngine({ storageKey: "dredgecore_muted", masterGain: 0.7 });
audio.attachAutoUnlock();

// ---------------- persistence bridge ----------------
const LS_KEY = "dredgecore:records:v1";
const store = {
  mode: "server",
  revision: 0,
  records: null,
  runId: null,
};

function localRecords() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {
    kind: "dredgecore-records", revision: 0,
    campaign: E.ZONES.map((z, i) => ({ zone: z.id, name: z.name, stars: 0, bestScore: 0, bestTime: null, clears: 0, unlocked: i === 0 })),
    daily: [], dailyStreak: 0, endless: [], deepestDepth: 0, bestScore: 0, totalStars: 0,
  };
}
function saveLocal(rec) { try { localStorage.setItem(LS_KEY, JSON.stringify(rec)); } catch {} }

async function api(path, opts) {
  const res = await fetch(path, opts);
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

async function loadRecords() {
  try {
    const { status, data } = await api("./api/records".replace("./", "/"));
    if (status === 200 && data && data.kind === "dredgecore-records") {
      store.mode = "server"; store.records = data; store.revision = data.revision;
    } else {
      store.mode = "local"; store.records = localRecords(); store.revision = store.records.revision || 0;
    }
  } catch {
    store.mode = "local"; store.records = localRecords(); store.revision = store.records.revision || 0;
  }
  $("link-state").textContent = store.mode === "server" ? "SQLITE LINK" : "LOCAL SAVE";
  renderRecords();
}

async function refreshRevision() {
  if (store.mode !== "server") return;
  const { data } = await api("/api/records");
  if (data && data.kind === "dredgecore-records") { store.records = data; store.revision = data.revision; }
}

async function serverStart(mode, zone, date) {
  if (store.mode !== "server") return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { status, data } = await api("/api/run/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, zone, date, expectedRevision: store.revision }) });
    if (status === 200 && data && data.runId) { store.revision = data.revision; return data; }
    if (status === 409) { await refreshRevision(); continue; }
    break;
  }
  return null;
}

function localFinish(run, outcome) {
  const rec = store.records;
  const score = run.score || E.computeScore(run);
  if (run.mode === "campaign" && outcome === "won") {
    const c = rec.campaign.find((x) => x.zone === run.zone);
    if (c) { c.stars = Math.max(c.stars, run.stars); c.bestScore = Math.max(c.bestScore, score); c.bestTime = c.bestTime ? Math.min(c.bestTime, run.time) : run.time; c.clears++; }
    rec.campaign.forEach((x, i) => { x.unlocked = i === 0 || rec.campaign[i - 1].stars > 0; });
  }
  if (run.mode === "daily" && outcome === "won") {
    const prev = rec.daily.find((d) => d.date === run.date);
    if (!prev) rec.daily.unshift({ date: run.date, score, stars: run.stars, time: run.time, shareCard: E.buildShareCard(run) });
    else { prev.score = Math.max(prev.score, score); prev.stars = Math.max(prev.stars, run.stars); }
    rec.daily.sort((a, b) => b.date.localeCompare(a.date));
  }
  if (run.mode === "endless") {
    rec.endless.push({ score, depth: run.maxDepth, ore: run.banked, outcome });
    rec.endless.sort((a, b) => b.score - a.score);
    rec.endless = rec.endless.slice(0, 10);
  }
  rec.deepestDepth = Math.max(rec.deepestDepth || 0, run.maxDepth);
  rec.bestScore = Math.max(rec.bestScore || 0, score);
  rec.totalStars = rec.campaign.reduce((s, c) => s + c.stars, 0);
  rec.revision = (rec.revision || 0) + 1;
  saveLocal(rec);
}

async function submitFinish(run, outcome) {
  if (store.mode === "server" && store.runId) {
    const body = {
      runId: store.runId, outcome, score: run.score || E.computeScore(run), stars: run.stars || 0,
      depth: Math.round(run.maxDepth * 100) / 100, ore: Math.round(run.banked), time: Math.round(run.time * 100) / 100,
      shareCard: run.mode === "daily" ? E.buildShareCard(run) : "",
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      const { status, data } = await api("/api/run/finish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, expectedRevision: store.revision }) });
      if (status === 200 && data.records) { store.records = data.records; store.revision = data.revision; renderRecords(); return; }
      if (status === 409) { await refreshRevision(); continue; }
      break;
    }
  }
  if (store.mode === "local") localFinish(run, outcome);
  renderRecords();
}

// ---------------- procedural soundscape ----------------
let actx = null, master = null, drillNode = null, drillGain = null;
function ensureAudio() {
  if (audio.isMuted()) return null;
  if (!actx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    actx = new Ctx();
    master = actx.createGain();
    master.gain.value = 0.8;
    master.connect(actx.destination);
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function pingSound(aggressive) {
  const ctx = ensureAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const echoes = [0, 0.42, 0.95, 1.6];
  echoes.forEach((delay, i) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass"; bp.frequency.value = 1800; bp.Q.value = 4;
    osc.type = "sine";
    const f = aggressive ? 1480 : 1240;
    osc.frequency.setValueAtTime(f, now + delay);
    osc.frequency.exponentialRampToValueAtTime(f * 0.55, now + delay + 0.5);
    const peak = 0.22 / (i + 1) ** 1.3;
    g.gain.setValueAtTime(0.0001, now + delay);
    g.gain.exponentialRampToValueAtTime(peak, now + delay + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + delay + 1.1);
    osc.connect(bp); bp.connect(g); g.connect(master);
    osc.start(now + delay); osc.stop(now + delay + 1.2);
  });
}
function noiseBuffer(ctx, seconds = 1) {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
function setDrill(on, heat) {
  const ctx = on ? ensureAudio() : actx;
  if (!ctx) return;
  if (!drillNode) {
    drillNode = ctx.createBufferSource();
    drillNode.buffer = noiseBuffer(ctx, 2);
    drillNode.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 420;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 110; bp.Q.value = 2;
    drillGain = ctx.createGain(); drillGain.gain.value = 0;
    drillNode.connect(lp); lp.connect(bp); bp.connect(drillGain); drillGain.connect(master);
    drillNode.start();
  }
  drillGain.gain.setTargetAtTime(on && !audio.isMuted() ? 0.16 + heat * 0.0012 : 0, ctx.currentTime, 0.05);
}
function creak() {
  const ctx = ensureAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = "sawtooth";
  const f = 70 + Math.random() * 50;
  osc.frequency.setValueAtTime(f, now);
  osc.frequency.linearRampToValueAtTime(f * (0.7 + Math.random() * 0.2), now + 0.6);
  const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 300;
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.08, now + 0.15);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
  osc.connect(lp); lp.connect(g); g.connect(master);
  osc.start(now); osc.stop(now + 0.75);
}
function chime(kind) {
  const ctx = ensureAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const base = kind === "core-amber" ? 880 : kind === "iridium" ? 1175 : 988;
  [1, 1.5, 2.01].forEach((m, i) => {
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = i === 2 ? "triangle" : "sine";
    o.frequency.value = base * m;
    g.gain.setValueAtTime(0.0001, now + i * 0.04);
    g.gain.exponentialRampToValueAtTime(0.09 / (i + 1), now + i * 0.04 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.6 + i * 0.1);
    o.connect(g); g.connect(master);
    o.start(now + i * 0.04); o.stop(now + 0.9);
  });
}
function thud(freq = 60, dur = 0.5, gain = 0.3) {
  const ctx = ensureAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = "sine"; o.frequency.setValueAtTime(freq * 2.2, now); o.frequency.exponentialRampToValueAtTime(freq * 0.5, now + dur);
  g.gain.setValueAtTime(gain, now); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  o.connect(g); g.connect(master);
  o.start(now); o.stop(now + dur + 0.05);
  const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, dur);
  const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 600;
  const ng = ctx.createGain(); ng.gain.setValueAtTime(gain * 0.6, now); ng.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.7);
  n.connect(lp); lp.connect(ng); ng.connect(master); n.start(now);
}
function syncMuteLabel() {
  const m = audio.isMuted();
  $("btn-mute").textContent = m ? "MUTED" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
  if (m && drillGain && actx) drillGain.gain.setTargetAtTime(0, actx.currentTime, 0.02);
}
function toggleMute() { audio.toggleMute(); syncMuteLabel(); }

// ---------------- game state ----------------
const G = {
  run: null,
  loop: null,
  keys: { up: false, down: false, left: false, right: false, winch: false },
  target: null,
  camY: 0,
  particles: [],
  floats: [],
  shake: 0,
  bannerTimer: 0,
  lastCreak: 0,
  lockDismissed: null,
  ended: false,
  selectedZone: 1,
  mode: "campaign",
  time0: 0,
};

const canvas = $("game");
const ctx2d = canvas.getContext("2d");
let viewW = 0, viewH = 0, dpr = 1;

function resize() {
  const rect = canvas.getBoundingClientRect();
  dpr = Math.min(2, window.devicePixelRatio || 1);
  viewW = Math.max(1, rect.width); viewH = Math.max(1, rect.height);
  canvas.width = Math.round(viewW * dpr); canvas.height = Math.round(viewH * dpr);
}
window.addEventListener("resize", resize);

function tileSize() {
  // fit the borehole width (plus margins) into view, clamp for readability
  const fit = (viewW - (viewW < 500 ? 36 : 60)) / E.COLS;
  return Math.max(14, Math.min(viewW < 500 ? 26 : 34, fit));
}

// ---------------- logging / banners ----------------
function log(msg, cls = "") {
  const ol = $("log");
  const li = document.createElement("li");
  li.textContent = msg;
  if (cls) li.className = cls;
  ol.prepend(li);
  while (ol.children.length > 40) ol.removeChild(ol.lastChild);
}
function banner(msg, cls = "", secs = 2.2) {
  const b = $("banner");
  b.hidden = false; b.textContent = msg; b.className = "banner " + cls;
  G.bannerTimer = secs;
}

// ---------------- run lifecycle ----------------
async function startRun(mode, zone = 1) {
  audio.unlock();
  const date = E.utcDateString();
  G.mode = mode; G.selectedZone = zone;
  let seed = null;
  store.runId = null;
  const started = await serverStart(mode, zone, date);
  if (started) { store.runId = started.runId; seed = started.seed; }
  const run = E.createRun({ mode, zone, date, seed: mode === "endless" ? (seed ?? undefined) : null });
  G.run = run;
  G.ended = false;
  G.particles = []; G.floats = [];
  G.target = null;
  G.lockDismissed = null;
  G.camY = 0;
  $("overlay-menu").hidden = true;
  $("overlay-end").hidden = true;
  $("overlay-lock").hidden = true;
  $("overlay-pick").hidden = true;
  $("log").innerHTML = "";
  document.querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  const title = mode === "campaign" ? E.ZONES[zone - 1].name : mode === "daily" ? "Daily Borehole" : "Abyssal Endless";
  $("mission-mode").textContent = mode.toUpperCase();
  $("mission-title").textContent = title;
  $("mission-sub").textContent = mode === "campaign" ? E.ZONES[zone - 1].sub : mode === "daily" ? "UTC " + date + " seeded strata. Same borehole for every pilot today." : "Descend stratum by stratum. Choose a refit at each boundary.";
  $("ro-seed").textContent = run.map.seed.toString(16).toUpperCase();
  log("Rig released from surface winch.", "sonar");
  if (!CAPTURE) banner("SONAR READY — PRESS SPACE", "", 2.4);
  renderZones();
  if (CAPTURE) setupCapture(run);
}

function setupCapture(run) {
  // Deterministic mid-dive tableau for visual QA: descend, carve a pocket, ping.
  const map = run.map;
  const mid = Math.floor(map.cols / 2);
  const targetRow = CAPTURE === "mobile" ? 12 : 14;
  // carve a vertical shaft and a side gallery
  for (let r = E.SURFACE_ROWS; r <= targetRow + 1; r++) { map.tiles[r * map.cols + mid] = T.EMPTY; if (r > targetRow - 3) map.tiles[r * map.cols + mid - 1] = T.EMPTY; }
  for (let c = mid - 4; c <= mid + 3; c++) map.tiles[targetRow * map.cols + c] = T.EMPTY;
  run.rig.x = mid + 0.5; run.rig.y = targetRow + 0.5;
  run.cargo = [T.COBALT, T.COBALT, T.IRIDIUM, T.AMBER, T.COBALT];
  run.cargoValue = 10 + 10 + 25 + 60 + 10;
  run.heat = 46; run.hull = 38; run.tension = 31;
  run.time = 74;
  // stage showcase tiles around the rig
  const set = (c, r, t) => { if (c > 0 && c < map.cols - 1 && r > 1 && r < map.rows - 1) map.tiles[r * map.cols + c] = t; };
  set(mid + 3, targetRow - 1, T.COBALT); set(mid + 4, targetRow - 1, T.COBALT); set(mid + 4, targetRow, T.COBALT);
  set(mid - 3, targetRow - 2, T.IRIDIUM); set(mid - 4, targetRow - 2, T.IRIDIUM);
  set(mid + 2, targetRow + 2, T.AMBER); set(mid + 3, targetRow + 3, T.AMBER);
  set(mid - 2, targetRow + 2, T.METHANE); set(mid - 3, targetRow + 3, T.METHANE);
  set(mid + 5, targetRow + 1, T.FAULT); set(mid - 5, targetRow, T.FAULT);
  set(mid - 4, targetRow + 1, T.HARD);
  if (!run.leviathans.length) run.leviathans.push({ id: 0, x: mid + 5.5, y: targetRow - 3.5, homeX: mid + 5.5, homeY: targetRow - 3.5, awake: 0, seen: -99, biteCd: 0, phase: 0 });
  else { run.leviathans[0].x = mid + 5.5; run.leviathans[0].y = targetRow - 3.5; }
  E.emitPing(run);
  for (let i = 0; i < 26; i++) E.stepRun(run, {}, 1 / 60);
  run.events.length = 0;
  log("Echo return: cobalt vein starboard.", "ore");
  log("Methane pocket detected port-down.", "warn");
  log("Contact: large signature, dormant.", "warn");
  G.captureFreeze = true;
}

function finishAndShow(outcome) {
  const run = G.run;
  if (!run || G.ended) return;
  G.ended = true;
  setDrill(false);
  submitFinish(run, outcome);
  const end = $("overlay-end");
  end.hidden = false;
  const won = outcome === "won" || outcome === "extracted";
  $("end-kicker").textContent = run.mode === "daily" ? "DAILY BOREHOLE " + run.date : run.mode === "campaign" ? "STRATA CAMPAIGN // ZONE " + run.zone : "ABYSSAL ENDLESS // STRATUM " + run.stratumReached;
  $("end-title").textContent = outcome === "won" ? "SURFACED WITH QUOTA" : outcome === "extracted" ? "WINCH RECOVERED" : ({ hull_breach: "HULL BREACH", tether_snap: "TETHER SNAPPED" }[run.loseReason] || "RIG LOST");
  $("end-stars").textContent = run.mode === "endless" ? "" : "★".repeat(run.stars) + "☆".repeat(3 - run.stars);
  $("end-stats").innerHTML = [
    ["SCORE", run.score], ["ORE BANKED", Math.round(run.banked) + " cr"], ["MAX DEPTH", Math.round(run.maxDepth * 10) + " m"],
    ["HULL INTACT", Math.round(100 - run.hull) + "%"], ["PINGS", run.stats.pings], ["TIME", E.formatTime(run.time)],
  ].map(([k, v]) => "<div><span>" + k + "</span><b>" + v + "</b></div>").join("");
  const share = $("share-card");
  if (run.mode === "daily") { share.hidden = false; share.textContent = E.buildShareCard(run); $("btn-copy").hidden = false; }
  else { share.hidden = true; $("btn-copy").hidden = true; }
  void won;
}

function tryExtract() {
  const run = G.run;
  if (!run || run.status !== "playing") return;
  if (!E.atSurface(run)) { banner("RETURN TO THE SURFACE WINCH TO EXTRACT", "warn"); return; }
  if (run.mode === "endless") { E.endEndless(run); finishAndShow("extracted"); return; }
  const res = E.extractRun(run);
  if (!res.ok) { banner("QUOTA " + Math.round(run.banked) + "/" + run.quota + " cr — KEEP DREDGING", "warn"); return; }
  thud(50, 0.6, 0.25);
  finishAndShow("won");
}

// ---------------- input ----------------
const keyMap = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
window.addEventListener("keydown", (e) => {
  if (e.repeat && e.code !== "Space") { if (keyMap[e.code]) e.preventDefault(); return; }
  if (keyMap[e.code]) { G.keys[keyMap[e.code]] = true; G.target = null; e.preventDefault(); }
  if (e.code === "Space") { e.preventDefault(); doPing(); }
  if (e.code === "KeyE") tryExtract();
  if (e.code === "KeyM") toggleMute();
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") G.keys.winch = true;
  if (G.run && G.run.pendingPick && ["Digit1", "Digit2", "Digit3"].includes(e.code)) {
    const k = G.run.pendingPick[Number(e.code.slice(5)) - 1];
    if (k) { E.choosePick(G.run, k); chime("iridium"); }
  }
});
window.addEventListener("keyup", (e) => {
  if (keyMap[e.code]) G.keys[keyMap[e.code]] = false;
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") G.keys.winch = false;
});

function doPing() {
  const run = G.run;
  if (!run || run.status !== "playing" || !$("overlay-menu").hidden) return;
  const res = E.emitPing(run);
  if (res.ok) { pingSound(res.aggressive); if (!$("banner").hidden && $("banner").textContent.startsWith("SONAR READY")) $("banner").hidden = true; }
}

function canvasToWorld(ev) {
  const rect = canvas.getBoundingClientRect();
  const ts = tileSize();
  const ox = (viewW - E.COLS * ts) / 2;
  const px = ev.clientX - rect.left, py = ev.clientY - rect.top;
  return { x: (px - ox) / ts, y: (py + G.camY) / ts };
}
let pointerDown = false;
canvas.addEventListener("pointerdown", (e) => {
  if (!G.run) return;
  pointerDown = true;
  G.target = canvasToWorld(e);
});
canvas.addEventListener("pointermove", (e) => { if (pointerDown && G.run) G.target = canvasToWorld(e); });
window.addEventListener("pointerup", () => { pointerDown = false; });

function bindHold(el, on, off) {
  el.addEventListener("pointerdown", (e) => { e.preventDefault(); el.classList.add("held"); on(); });
  const end = () => { el.classList.remove("held"); off(); };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("pointerleave", end);
}
document.querySelectorAll(".dpad .tbtn").forEach((b) => bindHold(b, () => { G.keys[b.dataset.dir] = true; G.target = null; }, () => { G.keys[b.dataset.dir] = false; }));
bindHold($("btn-winch"), () => { G.keys.winch = true; }, () => { G.keys.winch = false; });
$("btn-sonar").addEventListener("pointerdown", (e) => { e.preventDefault(); doPing(); });
$("btn-extract").addEventListener("click", tryExtract);
$("btn-mute").addEventListener("click", toggleMute);
$("btn-help").addEventListener("click", () => { $("overlay-menu").hidden = false; });
document.querySelectorAll(".mode-btn").forEach((b) => b.addEventListener("click", () => {
  if (b.dataset.mode === "campaign") { $("overlay-menu").hidden = false; renderZones(); }
  else startRun(b.dataset.mode);
}));
document.querySelectorAll(".plate-mode").forEach((b) => b.addEventListener("click", () => startRun(b.dataset.start, G.selectedZone)));
$("btn-again").addEventListener("click", () => startRun(G.mode, G.selectedZone));
$("btn-menu").addEventListener("click", () => { $("overlay-end").hidden = true; $("overlay-menu").hidden = false; });
$("btn-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("share-card").textContent); $("btn-copy").textContent = "COPIED"; } catch { $("btn-copy").textContent = "SELECT & COPY"; }
});

// ---------------- simulation ----------------
function currentInput() {
  const run = G.run;
  const input = { ...G.keys };
  if (G.target) {
    input.targetX = G.target.x; input.targetY = G.target.y;
    if (Math.hypot(G.target.x - run.rig.x, G.target.y - run.rig.y) < 0.35) G.target = null;
  }
  // winch: if at surface, treat as extract
  return input;
}

function handleEvents(run) {
  for (const ev of run.events) {
    switch (ev.type) {
      case "ore":
        chime(ev.ore);
        log("Recovered " + ev.ore + " (+" + ev.value + " cr)", "ore");
        G.floats.push({ x: ev.c + 0.5, y: ev.r + 0.5, text: "+" + ev.value, life: 1.2, color: "#f59e0b" });
        burst(ev.c + 0.5, ev.r + 0.5, ev.ore === "core-amber" ? "#f59e0b" : "#2bf2ff", 10);
        break;
      case "cargo_full": banner("CARGO HOLD FULL — RETURN TO WINCH OR REFIT", "ore"); log("Cargo full, " + ev.ore + " left behind.", "warn"); break;
      case "methane": thud(45, 0.7, 0.4); G.shake = 10; banner("METHANE IGNITION — HULL STRESS", "warn"); log("Methane pocket ignited.", "warn"); burst(ev.c + 0.5, ev.r + 0.5, "#ff3b4e", 22); break;
      case "fault": creak(); G.shake = 4; log("Bedrock fault cracked the plating.", "warn"); break;
      case "overheat": banner("DRILL OVERHEATED — COOLING", "warn"); log("Drill overheated.", "warn"); break;
      case "bedrock": log("Bedrock. Impassable.", ""); thud(80, 0.15, 0.1); break;
      case "leviathan_wake": banner("VOID-LEVIATHAN AWAKE — IT HEARD YOU", "warn", 3); log("Leviathan awakened by sonar.", "warn"); creak(); break;
      case "bite": thud(38, 0.5, 0.45); G.shake = 12; log("Leviathan struck the hull.", "warn"); break;
      case "deposit": chime("core-amber"); banner("WINCH HOISTED " + Math.round(ev.value) + " cr — BANKED " + Math.round(ev.banked), "ore"); log("Deposited " + Math.round(ev.value) + " cr at surface.", "ore"); break;
      case "quota_met": banner("QUOTA MET — EXTRACT AT THE WINCH (E)", "", 3); log("Pressure quota satisfied.", "sonar"); break;
      case "pick": renderPicks(run); break;
      case "upgrade": log("Refit installed: " + E.UPGRADES[ev.key].name + " L" + ev.level, "sonar"); break;
      case "lost": finishAndShow("lost"); break;
      default: break;
    }
  }
  run.events.length = 0;
}

function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 0.5 + Math.random() * 2.5;
    G.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + Math.random() * 0.4, color });
  }
}

function tick(state, dt) {
  const run = G.run;
  if (!run) return state;
  if (G.captureFreeze) return state;
  if (run.status === "playing") {
    const input = currentInput();
    if (input.winch && E.atSurface(run) && run.mode === "endless") { /* ignore */ }
    E.stepRun(run, input, dt);
    handleEvents(run);
    setDrill(run.rig.drilling, run.heat);
    if (run.rig.drilling && Math.random() < 0.5) {
      const a = run.rig.facing;
      G.particles.push({ x: run.rig.x + Math.cos(a) * 0.5, y: run.rig.y + Math.sin(a) * 0.5, vx: (Math.random() - 0.5) * 2 - Math.cos(a), vy: (Math.random() - 0.5) * 2 - Math.sin(a), life: 0.35, color: "#8a6a3a" });
    }
    if (run.hull > 55 && run.time - G.lastCreak > 4 + Math.random() * 4) { G.lastCreak = run.time; creak(); }
  }
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  G.particles = G.particles.filter((p) => p.life > 0);
  for (const f of G.floats) { f.y -= dt * 0.8; f.life -= dt; }
  G.floats = G.floats.filter((f) => f.life > 0);
  G.shake = Math.max(0, G.shake - dt * 30);
  if (G.bannerTimer > 0) { G.bannerTimer -= dt; if (G.bannerTimer <= 0) $("banner").hidden = true; }
  return state;
}

// ---------------- rendering ----------------
function hash2(c, r) { let h = Math.imul(c + 101, 374761393) ^ Math.imul(r + 17, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

function drawTile(map, c, r, x, y, ts, vis) {
  const t = E.tileAt(map, c, r);
  const h = hash2(c, r);
  if (t === T.EMPTY || t === T.LOCK) {
    ctx2d.fillStyle = "#020405";
    ctx2d.fillRect(x, y, ts + 0.5, ts + 0.5);
    ctx2d.fillStyle = "rgba(43,242,255,.05)";
    ctx2d.fillRect(x, y, ts + 0.5, 1);
    if (vis > 0.05) {
      ctx2d.strokeStyle = "rgba(43,242,255," + (0.05 + vis * 0.08) + ")";
      ctx2d.strokeRect(x + 0.5, y + 0.5, ts - 1, ts - 1);
    }
    if (t === T.LOCK) drawLock(x, y, ts, vis);
    return;
  }
  // strata base: sedimentary bedding that stays legible as rock even in darkness
  const band = Math.floor(r / 4) % 3;
  const layer = hash2(0, Math.floor(r / 4));
  const base = t === T.BEDROCK ? [20, 24, 28] : [34 + band * 5 + layer * 6, 40 + band * 4 + layer * 5, 44 + band * 4 + layer * 5];
  const light = 0.62 + vis * 0.55;
  ctx2d.fillStyle = "rgb(" + Math.round(base[0] * light) + "," + Math.round(base[1] * light) + "," + Math.round(base[2] * light) + ")";
  ctx2d.fillRect(x, y, ts + 0.5, ts + 0.5);
  // bedding line along the top of each stratum band
  if (r % 4 === 0) {
    ctx2d.fillStyle = "rgba(0,0,0,.35)";
    ctx2d.fillRect(x, y, ts + 0.5, 1);
  }
  ctx2d.fillStyle = "rgba(255,255,255," + (0.025 + vis * 0.03) + ")";
  ctx2d.fillRect(x, y + ts * (0.45 + h * 0.3), ts, 1);
  // grain
  ctx2d.fillStyle = "rgba(160,200,210," + (0.05 + vis * 0.08) + ")";
  for (let i = 0; i < 3; i++) {
    const gx = x + ((h * 97 + i * 31) % 1) * ts, gy = y + ((h * 53 + i * 17) % 1) * ts;
    ctx2d.fillRect(gx, gy, 1.5, 1.5);
  }
  if (vis < 0.08) return; // buried features stay hidden until an echo or the headlamp reaches them
  if (t === T.HARD) {
    ctx2d.strokeStyle = "rgba(120,150,160," + 0.35 * vis + ")";
    ctx2d.beginPath(); ctx2d.moveTo(x + 3, y + ts - 4); ctx2d.lineTo(x + ts - 3, y + 4); ctx2d.stroke();
  } else if (t === T.BEDROCK) {
    ctx2d.strokeStyle = "rgba(90,110,120," + 0.4 * vis + ")";
    ctx2d.beginPath(); ctx2d.moveTo(x + 2, y + ts * 0.35); ctx2d.lineTo(x + ts - 2, y + ts * 0.3); ctx2d.moveTo(x + 2, y + ts * 0.7); ctx2d.lineTo(x + ts - 2, y + ts * 0.66); ctx2d.stroke();
  } else if (t === T.COBALT || t === T.IRIDIUM || t === T.AMBER) {
    const col = t === T.COBALT ? "43,242,255" : t === T.IRIDIUM ? "232,251,255" : "245,158,11";
    ctx2d.save();
    ctx2d.shadowColor = "rgba(" + col + "," + vis + ")"; ctx2d.shadowBlur = 10 * vis;
    ctx2d.fillStyle = "rgba(" + col + "," + (0.35 + 0.6 * vis) + ")";
    const cx = x + ts / 2, cy = y + ts / 2;
    for (let k = 0; k < 3; k++) {
      const ox = ((hash2(c + k, r - k) - 0.5) * ts * 0.5), oy = ((hash2(c - k, r + k) - 0.5) * ts * 0.5);
      const s = ts * (0.13 + 0.05 * k % 2);
      ctx2d.beginPath();
      if (t === T.AMBER) { ctx2d.moveTo(cx + ox, cy + oy - s); ctx2d.lineTo(cx + ox + s, cy + oy); ctx2d.lineTo(cx + ox, cy + oy + s); ctx2d.lineTo(cx + ox - s, cy + oy); }
      else if (t === T.COBALT) { ctx2d.moveTo(cx + ox, cy + oy - s * 1.3); ctx2d.lineTo(cx + ox + s * 0.7, cy + oy); ctx2d.lineTo(cx + ox, cy + oy + s * 1.3); ctx2d.lineTo(cx + ox - s * 0.7, cy + oy); }
      else { ctx2d.rect(cx + ox - s * 0.7, cy + oy - s * 0.7, s * 1.4, s * 1.4); }
      ctx2d.closePath(); ctx2d.fill();
    }
    ctx2d.restore();
  } else if (t === T.METHANE) {
    ctx2d.strokeStyle = "rgba(185,245,90," + (0.3 + 0.6 * vis) + ")";
    ctx2d.fillStyle = "rgba(185,245,90," + 0.12 * vis + ")";
    ctx2d.beginPath(); ctx2d.arc(x + ts * 0.5, y + ts * 0.52, ts * 0.28, 0, Math.PI * 2); ctx2d.fill(); ctx2d.stroke();
    ctx2d.beginPath(); ctx2d.arc(x + ts * 0.32, y + ts * 0.34, ts * 0.1, 0, Math.PI * 2); ctx2d.stroke();
    ctx2d.beginPath(); ctx2d.arc(x + ts * 0.68, y + ts * 0.66, ts * 0.08, 0, Math.PI * 2); ctx2d.stroke();
  } else if (t === T.FAULT) {
    ctx2d.strokeStyle = "rgba(255,59,78," + (0.35 + 0.6 * vis) + ")";
    ctx2d.lineWidth = 1.4;
    ctx2d.beginPath();
    ctx2d.moveTo(x + ts * 0.15, y + ts * 0.1);
    ctx2d.lineTo(x + ts * 0.45, y + ts * 0.4);
    ctx2d.lineTo(x + ts * 0.35, y + ts * 0.6);
    ctx2d.lineTo(x + ts * 0.8, y + ts * 0.9);
    ctx2d.moveTo(x + ts * 0.45, y + ts * 0.4);
    ctx2d.lineTo(x + ts * 0.7, y + ts * 0.3);
    ctx2d.stroke();
    ctx2d.lineWidth = 1;
  }
}

function drawLock(x, y, ts, vis) {
  ctx2d.strokeStyle = "rgba(245,158,11," + (0.4 + 0.6 * Math.max(vis, 0.3)) + ")";
  ctx2d.setLineDash([3, 3]);
  ctx2d.strokeRect(x - ts + 3, y - ts + 3, ts * 3 - 6, ts * 3 - 6);
  ctx2d.setLineDash([]);
  ctx2d.fillStyle = "rgba(245,158,11,.85)";
  ctx2d.beginPath(); ctx2d.arc(x + ts / 2, y + ts / 2, ts * 0.22, 0, Math.PI * 2); ctx2d.fill();
  ctx2d.fillStyle = "#060a0d";
  ctx2d.fillRect(x + ts * 0.44, y + ts * 0.42, ts * 0.12, ts * 0.22);
}

function drawSurface(ox, ts, camY) {
  const y0 = -camY;
  const h = E.SURFACE_ROWS * ts;
  const g = ctx2d.createLinearGradient(0, y0, 0, y0 + h);
  g.addColorStop(0, "#0e1a20"); g.addColorStop(1, "#060b0e");
  ctx2d.fillStyle = g;
  ctx2d.fillRect(0, y0 - ts * 4, viewW, h + ts * 4);
  // gantry
  const mid = ox + (Math.floor(E.COLS / 2) + 0.5) * ts;
  ctx2d.strokeStyle = "#f59e0b"; ctx2d.lineWidth = 2;
  ctx2d.beginPath();
  ctx2d.moveTo(mid - ts * 2.2, y0 + h - 2); ctx2d.lineTo(mid - ts * 1.6, y0 + ts * 0.3); ctx2d.lineTo(mid + ts * 1.6, y0 + ts * 0.3); ctx2d.lineTo(mid + ts * 2.2, y0 + h - 2);
  ctx2d.stroke();
  ctx2d.fillStyle = "#f59e0b";
  ctx2d.fillRect(mid - ts * 0.35, y0 + ts * 0.3, ts * 0.7, ts * 0.25);
  ctx2d.lineWidth = 1;
  ctx2d.fillStyle = "rgba(43,242,255,.8)";
  ctx2d.font = "bold " + Math.max(9, ts * 0.38) + "px monospace";
  ctx2d.textAlign = "left";
  ctx2d.fillText("SURFACE WINCH", ox + ts * 0.4, y0 + ts * 0.8);
  ctx2d.strokeStyle = "rgba(245,158,11,.5)";
  ctx2d.beginPath(); ctx2d.moveTo(0, y0 + h); ctx2d.lineTo(viewW, y0 + h); ctx2d.stroke();
}

function drawRig(run, ox, ts, camY) {
  const rig = run.rig;
  const x = ox + rig.x * ts, y = rig.y * ts - camY;
  // tether
  const mid = ox + (Math.floor(E.COLS / 2) + 0.5) * ts;
  ctx2d.strokeStyle = run.tension > 85 ? "rgba(255,59,78,.95)" : "rgba(245,158,11,.9)";
  ctx2d.lineWidth = 2.5;
  ctx2d.shadowColor = run.tension > 85 ? "#ff3b4e" : "#f59e0b"; ctx2d.shadowBlur = 6;
  ctx2d.beginPath();
  ctx2d.moveTo(mid, E.SURFACE_ROWS * ts - camY - ts * 0.2);
  const sway = Math.sin(run.time * 1.7) * ts * 0.08;
  ctx2d.quadraticCurveTo((mid + x) / 2 + sway, (E.SURFACE_ROWS * ts - camY + y) / 2, x, y - ts * 0.35);
  ctx2d.stroke();
  ctx2d.shadowBlur = 0;
  ctx2d.lineWidth = 1;

  // headlamp cone
  const a = rig.facing;
  const cone = ctx2d.createRadialGradient(x, y, ts * 0.2, x, y, ts * 2.8);
  cone.addColorStop(0, "rgba(245,190,90,.20)"); cone.addColorStop(1, "rgba(245,190,90,0)");
  ctx2d.fillStyle = cone;
  ctx2d.beginPath(); ctx2d.moveTo(x, y); ctx2d.arc(x, y, ts * 2.8, a - 0.6, a + 0.6); ctx2d.closePath(); ctx2d.fill();

  ctx2d.save();
  ctx2d.translate(x, y);
  ctx2d.rotate(a);
  // hull
  ctx2d.fillStyle = "#223a44";
  ctx2d.strokeStyle = "#2bf2ff";
  ctx2d.lineWidth = 2;
  ctx2d.shadowColor = "rgba(43,242,255,.7)"; ctx2d.shadowBlur = 8;
  ctx2d.beginPath();
  ctx2d.moveTo(-ts * 0.56, -ts * 0.38); ctx2d.lineTo(ts * 0.26, -ts * 0.38); ctx2d.lineTo(ts * 0.44, 0); ctx2d.lineTo(ts * 0.26, ts * 0.38); ctx2d.lineTo(-ts * 0.56, ts * 0.38);
  ctx2d.closePath(); ctx2d.fill(); ctx2d.stroke();
  ctx2d.shadowBlur = 0;
  // hull plate seam + amber beacon
  ctx2d.strokeStyle = "rgba(43,242,255,.45)";
  ctx2d.beginPath(); ctx2d.moveTo(-ts * 0.2, -ts * 0.34); ctx2d.lineTo(-ts * 0.2, ts * 0.34); ctx2d.stroke();
  ctx2d.fillStyle = "#f59e0b";
  ctx2d.fillRect(-ts * 0.5, -ts * 0.08, ts * 0.18, ts * 0.16);
  // treads
  ctx2d.fillStyle = "#0a1116";
  ctx2d.fillRect(-ts * 0.54, -ts * 0.5, ts * 0.8, ts * 0.12);
  ctx2d.fillRect(-ts * 0.54, ts * 0.38, ts * 0.8, ts * 0.12);
  ctx2d.fillStyle = "rgba(160,200,210,.35)";
  for (let i = 0; i < 4; i++) { ctx2d.fillRect(-ts * 0.5 + i * ts * 0.19, -ts * 0.5, 1.5, ts * 0.12); ctx2d.fillRect(-ts * 0.5 + i * ts * 0.19, ts * 0.38, 1.5, ts * 0.12); }
  // drill bit
  ctx2d.fillStyle = run.overheated ? "#ff3b4e" : "#f59e0b";
  ctx2d.beginPath();
  ctx2d.moveTo(ts * 0.42, -ts * 0.22); ctx2d.lineTo(ts * 0.82, 0); ctx2d.lineTo(ts * 0.42, ts * 0.22);
  ctx2d.closePath(); ctx2d.fill();
  if (rig.drilling) {
    ctx2d.strokeStyle = "rgba(245,158,11,.8)";
    const spin = (run.time * 30) % 1;
    for (let i = 0; i < 3; i++) {
      const px = ts * (0.38 + ((spin + i / 3) % 1) * 0.24);
      ctx2d.beginPath(); ctx2d.moveTo(px, -ts * 0.12); ctx2d.lineTo(px + ts * 0.05, ts * 0.12); ctx2d.stroke();
    }
  }
  // lamp
  ctx2d.fillStyle = "#fff3d6";
  ctx2d.fillRect(ts * 0.2, -ts * 0.05, ts * 0.08, ts * 0.1);
  ctx2d.restore();
  ctx2d.lineWidth = 1;

  // drill progress arc
  if (rig.drilling && rig.drillProgress > 0) {
    ctx2d.strokeStyle = "#f59e0b"; ctx2d.lineWidth = 2;
    ctx2d.beginPath(); ctx2d.arc(x, y, ts * 0.62, -Math.PI / 2, -Math.PI / 2 + rig.drillProgress * Math.PI * 2); ctx2d.stroke();
    ctx2d.lineWidth = 1;
  }
}

function drawLeviathans(run, ox, ts, camY) {
  for (const l of run.leviathans) {
    const seenAgo = run.time - l.seen;
    const dist = Math.hypot(l.x - run.rig.x, l.y - run.rig.y);
    const vis = Math.max(l.awake > 0 && dist < 4 ? 0.7 : 0, seenAgo < 5 ? 1 - seenAgo / 5 : 0, dist < 2.4 ? 0.8 : 0);
    if (vis <= 0.02) continue;
    const x = ox + l.x * ts, y = l.y * ts - camY;
    const awake = l.awake > 0;
    ctx2d.save();
    ctx2d.globalAlpha = vis;
    ctx2d.translate(x, y);
    const ang = Math.atan2(run.rig.y - l.y, run.rig.x - l.x);
    ctx2d.rotate(awake ? ang : Math.sin(l.phase) * 0.4);
    ctx2d.fillStyle = "#0b0406";
    ctx2d.strokeStyle = awake ? "#ff3b4e" : "rgba(255,59,78,.6)";
    ctx2d.lineWidth = 1.5;
    ctx2d.beginPath();
    ctx2d.moveTo(ts * 0.9, 0);
    ctx2d.quadraticCurveTo(ts * 0.2, -ts * 0.55, -ts * 1.1, -ts * 0.2);
    ctx2d.quadraticCurveTo(-ts * 1.5, 0, -ts * 1.1, ts * 0.2);
    ctx2d.quadraticCurveTo(ts * 0.2, ts * 0.55, ts * 0.9, 0);
    ctx2d.fill(); ctx2d.stroke();
    // segments
    ctx2d.strokeStyle = "rgba(255,59,78,.35)";
    for (let i = 0; i < 3; i++) { ctx2d.beginPath(); ctx2d.moveTo(-ts * (0.1 + i * 0.35), -ts * 0.3); ctx2d.lineTo(-ts * (0.1 + i * 0.35), ts * 0.3); ctx2d.stroke(); }
    ctx2d.fillStyle = awake ? "#ff3b4e" : "#f59e0b";
    ctx2d.beginPath(); ctx2d.arc(ts * 0.5, -ts * 0.1, ts * 0.08, 0, Math.PI * 2); ctx2d.fill();
    ctx2d.beginPath(); ctx2d.arc(ts * 0.5, ts * 0.1, ts * 0.08, 0, Math.PI * 2); ctx2d.fill();
    ctx2d.restore();
    ctx2d.lineWidth = 1;
  }
}

function drawSonar(run, ox, ts, camY) {
  for (const p of run.pings) {
    const x = ox + p.x * ts, y = p.y * ts - camY;
    const fade = Math.max(0, 1 - p.age / (p.life + p.maxRadius / E.SONAR.speed));
    ctx2d.strokeStyle = "rgba(43,242,255," + (0.85 * fade) + ")";
    ctx2d.lineWidth = 2;
    ctx2d.shadowColor = "#2bf2ff"; ctx2d.shadowBlur = 12;
    ctx2d.beginPath(); ctx2d.arc(x, y, p.front * ts, 0, Math.PI * 2); ctx2d.stroke();
    ctx2d.shadowBlur = 0;
    ctx2d.strokeStyle = "rgba(43,242,255," + (0.25 * fade) + ")";
    ctx2d.lineWidth = 6;
    ctx2d.beginPath(); ctx2d.arc(x, y, Math.max(0, p.front - 0.4) * ts, 0, Math.PI * 2); ctx2d.stroke();
    if (p.front > 1.5) {
      ctx2d.strokeStyle = "rgba(43,242,255," + (0.18 * fade) + ")";
      ctx2d.lineWidth = 1;
      ctx2d.beginPath(); ctx2d.arc(x, y, (p.front - 1.4) * ts, 0, Math.PI * 2); ctx2d.stroke();
    }
    ctx2d.lineWidth = 1;
  }
}

function drawRuler(run, ts, camY) {
  const ruler = $("depth-ruler");
  // drawn on canvas right edge
  const x0 = viewW - (viewW < 500 ? 34 : 46);
  ctx2d.fillStyle = "rgba(6,10,13,.35)";
  ctx2d.fillRect(x0, 0, viewW - x0, viewH);
  ctx2d.font = "9px monospace";
  ctx2d.textAlign = "right";
  const topRow = Math.floor(camY / ts) - 1;
  const botRow = Math.ceil((camY + viewH) / ts) + 1;
  for (let r = Math.max(0, topRow); r <= botRow; r++) {
    const y = r * ts - camY;
    const depthM = Math.max(0, r - E.SURFACE_ROWS) * 10;
    const major = r % 5 === 0;
    ctx2d.strokeStyle = major ? "rgba(43,242,255,.7)" : "rgba(43,242,255,.3)";
    ctx2d.beginPath(); ctx2d.moveTo(x0, y); ctx2d.lineTo(x0 + (major ? 12 : 6), y); ctx2d.stroke();
    if (major) { ctx2d.fillStyle = "rgba(43,242,255,.8)"; ctx2d.fillText(depthM + "m", viewW - 4, y + 3); }
  }
  // rig marker
  const ry = run.rig.y * ts - camY;
  ctx2d.fillStyle = "#f59e0b";
  ctx2d.beginPath(); ctx2d.moveTo(x0 - 1, ry); ctx2d.lineTo(x0 - 7, ry - 4); ctx2d.lineTo(x0 - 7, ry + 4); ctx2d.fill();
  void ruler;
}

function render() {
  ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx2d.fillStyle = "#030608";
  ctx2d.fillRect(0, 0, viewW, viewH);
  const run = G.run;
  if (!run) { drawIdle(); updateHud(); return; }
  const ts = tileSize();
  const mapW = E.COLS * ts;
  const ox = (viewW - mapW) / 2;
  const targetCam = run.rig.y * ts - viewH * 0.46;
  const maxCam = Math.max(0, run.map.rows * ts - viewH + ts);
  const camGoal = Math.max(-ts * 0.5, Math.min(maxCam, targetCam));
  G.camY += (camGoal - G.camY) * (G.captureFreeze ? 1 : 0.12);
  const camY = G.camY;
  const sx = G.shake ? (Math.random() - 0.5) * G.shake : 0;
  const sy = G.shake ? (Math.random() - 0.5) * G.shake : 0;
  ctx2d.save();
  ctx2d.translate(sx, sy);

  const c0 = Math.max(0, Math.floor(-ox / ts) - 1);
  const c1 = Math.min(E.COLS - 1, Math.ceil((viewW - ox) / ts) + 1);
  const r0 = Math.max(0, Math.floor(camY / ts) - 1);
  const r1 = Math.min(run.map.rows - 1, Math.ceil((camY + viewH) / ts) + 1);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const vis = run.revealed[r * run.map.cols + c] || 0;
      drawTile(run.map, c, r, ox + c * ts, r * ts - camY, ts, vis);
    }
  }
  // drill damage overlay
  const rig = run.rig;
  if (rig.drillTarget && rig.drillProgress > 0) {
    const [dc, dr] = rig.drillTarget.split(",").map(Number);
    ctx2d.fillStyle = "rgba(245,158,11," + (0.15 + rig.drillProgress * 0.35) + ")";
    ctx2d.fillRect(ox + dc * ts, dr * ts - camY, ts, ts);
  }
  if (camY < E.SURFACE_ROWS * ts + ts * 2) drawSurface(ox, ts, camY);
  drawLeviathans(run, ox, ts, camY);
  drawSonar(run, ox, ts, camY);
  drawRig(run, ox, ts, camY);

  for (const p of G.particles) {
    ctx2d.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
    ctx2d.fillStyle = p.color;
    ctx2d.fillRect(ox + p.x * ts, p.y * ts - camY, 2, 2);
  }
  ctx2d.globalAlpha = 1;
  ctx2d.font = "bold 11px monospace";
  ctx2d.textAlign = "center";
  for (const f of G.floats) {
    ctx2d.globalAlpha = Math.max(0, Math.min(1, f.life));
    ctx2d.fillStyle = f.color;
    ctx2d.fillText(f.text, ox + f.x * ts, f.y * ts - camY - ts * 0.4);
  }
  ctx2d.globalAlpha = 1;
  if (G.target) {
    ctx2d.strokeStyle = "rgba(43,242,255,.7)";
    ctx2d.strokeRect(ox + Math.floor(G.target.x) * ts + 2, Math.floor(G.target.y) * ts - camY + 2, ts - 4, ts - 4);
  }
  ctx2d.restore();
  drawRuler(run, ts, camY);
  updateHud();
  syncOverlays();
}

function drawIdle() {
  // ambient sonar sweep behind menu
  const t = performance.now() / 1000;
  const cx = viewW / 2, cy = viewH * 0.55;
  ctx2d.strokeStyle = "rgba(43,242,255,.08)";
  for (let i = 1; i < 9; i++) { ctx2d.beginPath(); ctx2d.arc(cx, cy, i * 46, 0, Math.PI * 2); ctx2d.stroke(); }
  const a = (t * 0.8) % (Math.PI * 2);
  ctx2d.strokeStyle = "rgba(43,242,255,.35)";
  ctx2d.beginPath(); ctx2d.moveTo(cx, cy); ctx2d.lineTo(cx + Math.cos(a) * 420, cy + Math.sin(a) * 420); ctx2d.stroke();
}

// ---------------- HUD ----------------
let hudTick = 0;
function updateHud() {
  const run = G.run;
  if (!run) return;
  const hull = Math.round(run.hull), heat = Math.round(run.heat);
  const load = run.cargo.length, cap = E.cargoCapacity(run);
  const tension = Math.round(run.tension);
  $("g-hull").style.width = hull + "%"; $("v-hull").textContent = hull + "%";
  $("g-heat").style.width = heat + "%"; $("v-heat").textContent = run.overheated ? "HOT" : heat + "%";
  $("g-cargo").style.width = Math.min(100, (load / cap) * 100) + "%"; $("v-cargo").textContent = load + "/" + cap;
  $("g-tether").style.width = tension + "%"; $("v-tether").textContent = tension + "%";
  document.querySelector('.gauge[data-g="hull"]').classList.toggle("danger", hull >= 75);
  document.querySelector('.gauge[data-g="heat"]').classList.toggle("danger", run.overheated);
  document.querySelector('.gauge[data-g="tether"]').classList.toggle("danger", tension >= 85);
  $("stress").style.opacity = String(Math.max(0, (run.hull - 50) / 50) * 0.8);
  const depthM = Math.round(run.depth * 10);
  $("depth-big").textContent = String(depthM);
  $("log-depth").textContent = depthM + "m";
  $("t-depth").textContent = depthM + "m";
  $("t-ore").textContent = Math.round(run.banked) + " banked · " + Math.round(E.spendableValue(run)) + " hold";
  $("ro-quota").textContent = run.quota ? Math.round(run.banked) + " / " + run.quota + " cr" : "NONE";
  $("ro-banked").textContent = Math.round(run.banked) + " cr";
  $("ro-par").textContent = run.par ? E.formatTime(run.par) : "—";
  $("ro-time").textContent = E.formatTime(run.time);
  $("rig-state").textContent = run.status !== "playing" ? run.status.toUpperCase() : run.overheated ? "OVERHEAT" : run.rig.drilling ? "DRILLING" : run.winchEngaged ? "WINCHING" : E.atSurface(run) ? "AT WINCH" : "DESCENDING";
  if ((hudTick++ % 10) === 0) {
    const counts = { cobalt: 0, iridium: 0, amber: 0 };
    for (const t of run.cargo) counts[t === T.COBALT ? "cobalt" : t === T.IRIDIUM ? "iridium" : "amber"]++;
    $("cargo-manifest").innerHTML = "<div><span>COBALT</span><b>" + counts.cobalt + "</b></div><div><span>IRIDIUM</span><b>" + counts.iridium + "</b></div><div><span>CORE-AMBER</span><b>" + counts.amber + "</b></div><div><span>HOLD VALUE</span><b>" + Math.round(E.spendableValue(run)) + " cr</b></div>";
    $("refits").innerHTML = Object.keys(E.UPGRADES).map((k) => "<li><span>" + E.UPGRADES[k].name.toUpperCase() + "</span><b>" + "▮".repeat(run.upgrades[k]) + "▯".repeat(E.UPGRADES[k].max - run.upgrades[k]) + "</b></li>").join("");
    $("refit-count").textContent = Object.values(run.upgrades).reduce((a, b) => a + b, 0);
  }
}

function renderZones() {
  const rec = store.records;
  const list = $("zone-list");
  list.innerHTML = E.ZONES.map((z, i) => {
    const c = rec && rec.campaign ? rec.campaign.find((x) => x.zone === z.id) : null;
    const unlocked = !c || c.unlocked;
    const stars = c ? c.stars : 0;
    const active = G.run && G.run.mode === "campaign" && G.run.zone === z.id;
    const tag = active ? "ACTIVE" : unlocked ? "★".repeat(stars) + "☆".repeat(3 - stars) : "CLEAR Z0" + (z.id - 1);
    return '<button class="zone' + (G.selectedZone === z.id || active ? " sel" : "") + (unlocked || active ? "" : " locked") + '" data-zone="' + z.id + '"><span class="zn">Z0' + z.id + '</span><span>' + z.name + '<small>QUOTA ' + z.quota + ' cr · ' + z.depth * 10 + 'm</small></span><span class="zs' + (active ? " active" : "") + '">' + tag + '</span></button>';
  }).join("");
  list.querySelectorAll(".zone").forEach((b) => b.addEventListener("click", () => {
    if (b.classList.contains("locked")) { banner("CLEAR THE PREVIOUS ZONE TO UNLOCK", "warn"); return; }
    G.selectedZone = Number(b.dataset.zone);
    startRun("campaign", G.selectedZone);
  }));
}

function renderRecords() {
  const rec = store.records;
  if (!rec) return;
  $("records").innerHTML = [
    ["CAMPAIGN STARS", (rec.totalStars || 0) + "/15"],
    ["DAILY STREAK", rec.dailyStreak || 0],
    ["DEEPEST", Math.round((rec.deepestDepth || 0) * 10) + "m"],
    ["BEST SCORE", rec.bestScore || 0],
    ["ENDLESS BEST", rec.endless && rec.endless[0] ? rec.endless[0].score : 0],
  ].map(([k, v]) => "<div><span>" + k + "</span><b>" + v + "</b></div>").join("");
  renderZones();
}

function syncOverlays() {
  const run = G.run;
  if (!run || G.captureFreeze) return;
  const lockEl = $("overlay-lock");
  const docked = run.dockedLock && run.status === "playing" && !run.pendingPick;
  if (docked) {
    const key = run.dockedLock.c + "," + run.dockedLock.r;
    if (G.lockDismissed !== key && lockEl.hidden) { renderLock(run); lockEl.hidden = false; }
  } else {
    lockEl.hidden = true;
    G.lockDismissed = null;
  }
  $("overlay-pick").hidden = !run.pendingPick;
}

function renderLock(run) {
  $("lock-ore").textContent = Math.round(E.spendableValue(run)) + " cr";
  $("lock-grid").innerHTML = Object.keys(E.UPGRADES).map((k) => {
    const u = E.UPGRADES[k];
    const lvl = run.upgrades[k];
    const maxed = lvl >= u.max;
    const cost = maxed ? null : u.costs[lvl];
    const afford = !maxed && E.spendableValue(run) >= cost;
    return '<button class="up-btn" data-up="' + k + '"' + (afford ? "" : " disabled") + '><b>' + u.name + ' · L' + lvl + '/' + u.max + '</b><span>' + u.desc + '</span><i>' + (maxed ? "MAX" : cost + " cr") + '</i></button>';
  }).join("") + '<button class="sq-btn" id="lock-leave">LEAVE LOCK</button>';
  $("lock-grid").querySelectorAll(".up-btn").forEach((b) => b.addEventListener("click", () => {
    const res = E.buyUpgrade(run, b.dataset.up);
    if (res.ok) { chime("core-amber"); handleEvents(run); }
    renderLock(run);
  }));
  $("lock-leave").addEventListener("click", () => {
    G.lockDismissed = run.dockedLock ? run.dockedLock.c + "," + run.dockedLock.r : "x";
    $("overlay-lock").hidden = true;
  });
}

function renderPicks(run) {
  if (!run.pendingPick) return;
  $("pick-kicker").textContent = "STRATUM " + run.stratumReached + " REACHED // CHOOSE ONE REFIT";
  $("pick-grid").innerHTML = run.pendingPick.map((k, i) => {
    const u = E.UPGRADES[k];
    return '<button class="up-btn" data-pick="' + k + '"><b>' + u.name + ' · L' + run.upgrades[k] + '</b><span>' + u.desc + '</span><i>[' + (i + 1) + ']</i></button>';
  }).join("");
  $("pick-grid").querySelectorAll(".up-btn").forEach((b) => b.addEventListener("click", () => { E.choosePick(run, b.dataset.pick); chime("iridium"); }));
  $("overlay-pick").hidden = false;
}

// ---------------- boot ----------------
async function boot() {
  resize();
  syncMuteLabel();
  await loadRecords();
  renderZones();
  G.loop = createSimulationLoop({
    fixedDt: 1 / 60,
    initialState: { t: 0 },
    cloneState: (s) => ({ ...s }),
    step: (s, dt) => { tick(s, dt); s.t += dt; return s; },
    render: () => render(),
  });
  G.loop.start();
  if (CAPTURE === "desktop" || CAPTURE === "mobile" || CAPTURE === "ping") {
    await startRun("campaign", 2);
  }
  window.__FORGE_SMOKE__ = async () => {
    await startRun("campaign", 1);
    doPing();
    for (let i = 0; i < 30; i++) E.stepRun(G.run, { down: true }, 1 / 60);
    return { ok: Boolean(G.run) && G.run.stats.pings >= 1, mode: G.run.mode, pings: G.run.stats.pings, checksum: stateChecksum({ seed: G.run.map.seed }) };
  };
  window.__DREDGE__ = G;
}
boot();

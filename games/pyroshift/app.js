// PyroShift client — renders the command table and sends typed orders.
// Server-authoritative when served by node src/server.mjs; falls back to the same
// isomorphic engine locally when packaged as a static PublishKit bundle.
import * as E from "./shared/engine.mjs";
import { createAudioEngine } from "./shared/audio.mjs";
import { formatShareCard } from "./shared/core.mjs";

const $ = (id) => document.getElementById(id);
const COLS = E.COLS, ROWS = E.ROWS;
const STATIC = Boolean(window.__PUBLISHKIT_SHIM__);
const LS_KEY = "pyroshift_static_profile_v1";

const state = {
  revision: 0,
  game: null,
  profile: null,
  sectors: E.SECTORS.map((s, i) => ({ id: s.id, name: s.name, codename: s.codename, brief: s.brief, index: i + 1 })),
  tool: "dozer",
  dir: 0,
  hover: null,
  speed: 1,
  busy: Promise.resolve(),
  lastTickAt: 0,
  view: "briefing",
  flash: null
};

const TOOL_DESC = {
  dozer: "Carves a bare-dirt line. Blocks low and medium flame; crown fire driven by wind can spot across.",
  retardant: "Paints a 3-cell strip along the drop axis. Cools burning cells and cuts ignition chance while it lasts.",
  backburn: "Ignites a low, slow fire in unburned fuel ahead of the front so the crown fire arrives to find nothing left."
};
const AXIS = ["E–W", "NW–SE", "N–S", "NE–SW", "E–W", "NW–SE", "N–S", "NE–SW"];

/* ---------------- persistence: server or static local profile ---------------- */
function loadLocal() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { revision: 0, game: null, campaign: {}, daily: {}, stats: { runsStarted: 0, runsContained: 0, runsLost: 0, townsSaved: 0, townsTotal: 0, forestSaved: 0, forestTotal: 0, bestEndlessScore: 0 }, leaderboard: [] };
}
function saveLocal(p) { try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch {} }
let local = STATIC ? loadLocal() : null;

function localStreak() {
  const dates = new Set(Object.keys(local.daily).filter((d) => local.daily[d].completed));
  const today = E.utcDateKey();
  const shift = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  let cur = dates.has(today) ? today : shift(today, -1);
  let n = 0;
  while (dates.has(cur)) { n++; cur = shift(cur, -1); }
  return { currentStreak: n, bestStreak: n, totalCompleted: dates.size };
}

function localProfile() {
  return {
    campaign: Object.values(local.campaign),
    daily: Object.entries(local.daily).map(([dateKey, v]) => ({ dateKey, ...v })),
    streak: localStreak(),
    stats: local.stats,
    leaderboard: local.leaderboard.slice(0, 10),
    auditCount: 0
  };
}

function localRecord(game) {
  if (!game || game.status === "active" || game.recorded) return;
  game.recorded = true;
  const s = E.summarize(game);
  const st = local.stats;
  if (game.status === "contained") st.runsContained++; else st.runsLost++;
  st.townsSaved += s.townsSaved; st.townsTotal += s.townsTotal;
  st.forestSaved += s.forestSaved; st.forestTotal += s.forestTotal;
  if (game.mode === "endless") st.bestEndlessScore = Math.max(st.bestEndlessScore, game.score);
  if (game.mode === "campaign") {
    const p = local.campaign[game.sectorId] || { sectorId: game.sectorId, stars: 0, bestScore: 0, attempts: 0 };
    p.stars = Math.max(p.stars, game.stars); p.bestScore = Math.max(p.bestScore, game.score); p.attempts++;
    local.campaign[game.sectorId] = p;
  } else if (game.mode === "daily") {
    const p = local.daily[game.dateKey] || { completed: 0, score: 0, stars: 0, shareCard: "" };
    if (game.status === "contained") p.completed = 1;
    if (game.score >= p.score) p.shareCard = E.buildShareCard(game);
    p.score = Math.max(p.score, game.score); p.stars = Math.max(p.stars, game.stars);
    local.daily[game.dateKey] = p;
  }
  local.leaderboard.push({ mode: game.mode, score: game.score });
  local.leaderboard.sort((a, b) => b.score - a.score);
}

function localState() {
  return { app: "pyroshift", revision: local.revision, game: E.publicGame(local.game), profile: localProfile(), sectors: state.sectors, todayUtc: E.utcDateKey() };
}

function localMutate(expectedRevision, fn) {
  if (expectedRevision !== local.revision) {
    const err = new Error("REVISION_CONFLICT"); err.status = 409; throw err;
  }
  const r = fn() || {};
  if (r.error) { const err = new Error(r.error); err.status = 400; throw err; }
  local.revision++;
  saveLocal(local);
  return { ok: true, state: localState() };
}

async function api(pathname, body) {
  if (STATIC) {
    if (pathname === "/api/state") return localState();
    const rev = body.expectedRevision;
    if (pathname === "/api/game/start") {
      return localMutate(rev, () => {
        let g;
        if (body.mode === "campaign") g = E.createCampaignGame(body.sectorId);
        else if (body.mode === "daily") g = E.createDailyGame(body.date || E.utcDateKey());
        else g = E.createEndlessGame(body.seed || String(Date.now()));
        local.game = g;
        local.stats.runsStarted++;
      });
    }
    if (pathname === "/api/game/action") return localMutate(rev, () => {
      if (!local.game) return { error: "NO_ACTIVE_GAME" };
      const r = E.applyTool(local.game, body.tool, body.x, body.y, body.dir || 0);
      if (!r.ok) return r;
      localRecord(local.game);
    });
    if (pathname === "/api/game/tick") return localMutate(rev, () => {
      if (!local.game) return { error: "NO_ACTIVE_GAME" };
      E.stepGame(local.game, body.steps || 1);
      localRecord(local.game);
    });
    if (pathname === "/api/game/pause") return localMutate(rev, () => {
      if (!local.game) return { error: "NO_ACTIVE_GAME" };
      return E.setPaused(local.game, body.paused);
    });
    if (pathname === "/api/game/abandon") return localMutate(rev, () => {
      const g = local.game;
      if (!g) return { error: "NO_ACTIVE_GAME" };
      if (g.mode === "endless" && g.status === "active") {
        g.status = "lost";
        const s = E.summarize(g);
        g.stars = s.townsSaved === s.townsTotal && g.tick >= 90 ? 3 : s.townsSaved >= Math.ceil(s.townsTotal * 0.5) ? 2 : 1;
        g.score = g.tick * 20 + s.townsSaved * 300 + s.forestSaved * 4 + g.strikes * 50;
        localRecord(g);
      } else local.game = null;
    });
  }
  const res = await fetch(pathname, body ? {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  } : { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (res.ok && json && json.ok === false) {
    const err = new Error(json.error || "REJECTED");
    err.status = 400;
    err.state = json.state;
    throw err;
  }
  if (!res.ok) {
    const err = new Error(json.error || ("HTTP " + res.status));
    err.status = res.status;
    err.state = json.state;
    throw err;
  }
  return json;
}

function applyState(s) {
  if (!s || s.app !== "pyroshift") return;
  const prev = state.game;
  state.revision = s.revision;
  state.game = s.game;
  state.profile = s.profile;
  if (s.sectors) state.sectors = s.sectors;
  if (prev && s.game) {
    if (s.game.stats.townsSaved < prev.stats.townsSaved) { banner("STRUCTURE LOST"); sfx.alarm(); }
    if (prev.status === "active" && s.game.status !== "active") { sfx.contained(); }
    if ((s.game.log || []).some((l) => l.text === "DRY LIGHTNING STRIKE" && l.tick === s.game.tick) && prev.tick !== s.game.tick) banner("DRY LIGHTNING STRIKE");
    const pw = prev.wind, nw = s.game.wind;
    if (pw && nw && pw.deg !== nw.deg && prev.tick !== s.game.tick) banner("WIND SHIFT → " + E.compassName(nw.deg));
  }
}

function mutate(pathname, body) {
  const run = async () => {
    try {
      const out = await api(pathname, { ...body, expectedRevision: state.revision });
      applyState(out.state);
      return out;
    } catch (err) {
      if (err.status === 409) {
        const fresh = await api("/api/state");
        applyState(fresh);
        try {
          const out = await api(pathname, { ...body, expectedRevision: state.revision });
          applyState(out.state);
          return out;
        } catch (e2) { note(e2.message, true); }
      } else if (err.status === 400) {
        if (err.state) applyState(err.state);
        note(humanError(err.message), true);
        sfx.deny();
      } else {
        note("LINK ERROR " + err.message, true);
      }
      return null;
    }
  };
  state.busy = state.busy.then(run, run);
  return state.busy;
}

function humanError(code) {
  return ({
    NOT_ENOUGH_CP: "INSUFFICIENT COMMAND POINTS",
    CELL_BURNING: "CANNOT DOZE A BURNING CELL",
    CELL_BURNED: "ALREADY BURNED OUT",
    ALREADY_FIREBREAK: "FIREBREAK ALREADY CUT",
    CANNOT_DOZE_RIVER: "RIVER IS ALREADY A BREAK",
    CANNOT_DOZE_TOWN: "CANNOT DOZE A TOWN",
    CANNOT_BURN_RIVER: "CANNOT BACKBURN WATER",
    CELL_IS_FIREBREAK: "FIREBREAK HAS NO FUEL",
    CELL_NOT_FUEL: "NO FUEL TO IGNITE HERE",
    GAME_OVER: "INCIDENT CLOSED"
  })[code] || code;
}

/* ---------------- audio: ForgeKit audio engine + pyro soundscape ---------------- */
const forgeAudio = createAudioEngine({ storageKey: "pyroshift_muted", masterGain: 0.7 });
forgeAudio.attachAutoUnlock();
const sfx = (() => {
  let ctx = null, master = null, fireGain = null, windGain = null, windFilter = null, noiseBuf = null;
  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = forgeAudio.isMuted() ? 0 : 0.8;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // fire roar bed
    const fire = ctx.createBufferSource();
    fire.buffer = noiseBuf; fire.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 520;
    fireGain = ctx.createGain(); fireGain.gain.value = 0;
    fire.connect(lp).connect(fireGain).connect(master);
    fire.start();
    // wind bed
    const wind = ctx.createBufferSource();
    wind.buffer = noiseBuf; wind.loop = true;
    windFilter = ctx.createBiquadFilter(); windFilter.type = "bandpass"; windFilter.frequency.value = 700; windFilter.Q.value = 0.8;
    windGain = ctx.createGain(); windGain.gain.value = 0.02;
    wind.connect(windFilter).connect(windGain).connect(master);
    wind.start();
    return ctx;
  }
  function unlock() { const c = ensure(); if (c && c.state === "suspended") c.resume().catch(() => {}); }
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock);
  function noiseBurst({ dur = 0.3, freq = 800, type = "bandpass", gain = 0.3, sweep = null }) {
    if (forgeAudio.isMuted()) return;
    const c = ensure(); if (!c) return;
    const src = c.createBufferSource(); src.buffer = noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    if (sweep) { f.frequency.setValueAtTime(sweep[0], c.currentTime); f.frequency.exponentialRampToValueAtTime(sweep[1], c.currentTime + dur); }
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.linearRampToValueAtTime(gain, c.currentTime + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    src.connect(f).connect(g).connect(master);
    src.start(); src.stop(c.currentTime + dur + 0.05);
  }
  function crackle() {
    if (forgeAudio.isMuted()) return;
    const c = ensure(); if (!c) return;
    const o = c.createOscillator(); o.type = "square"; o.frequency.value = 1400 + Math.random() * 2200;
    const g = c.createGain();
    g.gain.setValueAtTime(0.05, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.03);
    o.connect(g).connect(master); o.start(); o.stop(c.currentTime + 0.04);
  }
  return {
    unlock,
    setBed(burning, windSpeed) {
      if (!ctx) return;
      const level = Math.min(0.32, burning / 140 * 0.32);
      fireGain.gain.setTargetAtTime(level, ctx.currentTime, 0.4);
      windGain.gain.setTargetAtTime(0.015 + windSpeed * 0.05, ctx.currentTime, 0.6);
      windFilter.frequency.setTargetAtTime(500 + windSpeed * 600, ctx.currentTime, 0.6);
      if (burning > 0 && Math.random() < Math.min(0.8, burning / 40)) crackle();
    },
    dozer() { noiseBurst({ dur: 0.45, freq: 180, type: "lowpass", gain: 0.5 }); forgeAudio.play("drop-d-pluck", { step: 0, pitchShift: 0.5 }); },
    tanker() { noiseBurst({ dur: 1.1, freq: 300, sweep: [220, 1400], gain: 0.35 }); },
    backburn() { noiseBurst({ dur: 0.5, freq: 1800, type: "highpass", gain: 0.25 }); forgeAudio.play("hardware-click"); },
    deny() { forgeAudio.play("alarm-buzz", { pitchShift: 1.4 }); },
    alarm() { forgeAudio.play("alarm-buzz"); },
    contained() {
      // radio squelch + chime
      noiseBurst({ dur: 0.12, freq: 2600, type: "highpass", gain: 0.25 });
      forgeAudio.play("synth-chime", { step: 0 });
      setTimeout(() => forgeAudio.play("synth-chime", { step: 2 }), 160);
      setTimeout(() => forgeAudio.play("synth-chime", { step: 3 }), 320);
    },
    syncMute() { if (master && ctx) master.gain.setTargetAtTime(forgeAudio.isMuted() ? 0 : 0.8, ctx.currentTime, 0.02); }
  };
})();

/* ---------------- UI helpers ---------------- */
const localLog = [];
function note(text, warn = false) {
  localLog.push({ tick: state.game ? state.game.tick : 0, text, warn });
  if (localLog.length > 12) localLog.shift();
  renderLog();
}
let bannerTimer = null;
function banner(text) {
  const b = $("banner");
  b.textContent = text;
  b.hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { b.hidden = true; }, 1800);
}

function renderLog() {
  const g = state.game;
  const entries = [...((g && g.log) || []), ...localLog].slice(-9).reverse();
  $("log").innerHTML = entries.map((e) => `<li class="${e.warn ? "warn" : ""}"><b>T${String(e.tick).padStart(3, "0")}</b>${escapeHtml(e.text)}</li>`).join("");
  $("logState").textContent = !g ? "STANDBY" : g.status !== "active" ? "CLOSED" : g.paused ? "PLANNING" : "LIVE";
}
function escapeHtml(s) { return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])); }

function renderHud() {
  const g = state.game;
  const p = state.profile;
  $("tStreak").textContent = (p && p.streak ? p.streak.currentStreak : 0) + "d";
  document.querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("active", !!g && b.dataset.mode === g.mode && state.view === "play"));
  if (!g) {
    $("sectorLabel").textContent = "USFS INCIDENT COMMAND · TOPO TABLE";
    return;
  }
  $("sectorLabel").textContent = (g.mode === "campaign" ? "CAMPAIGN · " : g.mode === "daily" ? "DAILY · " : "ENDLESS · ") + g.sectorName.toUpperCase();
  $("tTick").textContent = String(g.tick).padStart(3, "0");
  $("tFlame").textContent = String(g.stats.burning);
  $("tTowns").textContent = g.stats.townsSaved + "/" + g.stats.townsTotal;
  $("tForest").textContent = g.stats.forestPct + "%";
  $("btnPause").textContent = g.paused ? "▶ RESUME" : "❚❚ PLAN";
  $("btnPause").classList.toggle("on", !!g.paused);
  $("btnPause").disabled = g.status !== "active";

  // CP
  $("cpText").textContent = g.cp + " / " + g.cpMax;
  const cost = E.TOOLS[state.tool].cost;
  $("cpTrack").innerHTML = Array.from({ length: g.cpMax }, (_, i) => {
    const on = i < g.cp;
    const isCost = on && i >= g.cp - cost;
    return `<i class="${on ? "on" : ""} ${isCost ? "cost" : ""}"></i>`;
  }).join("");

  // wind
  const w = g.wind;
  $("windCompass").textContent = E.compassName(w.deg) + " · " + Math.round(w.speed * 40) + " MPH";
  $("cornerTR").textContent = "WIND → " + E.compassName(w.deg) + " " + Math.round(w.speed * 40) + " MPH";
  if (w.next) {
    $("forecastNext").textContent = E.compassName(w.next.deg);
    $("forecastEta").textContent = "SHIFT IN " + w.next.inTicks + " TICKS";
    $("forecastArrow").style.transform = `rotate(${w.next.deg + 90}deg)`;
    $("forecastArrow").style.display = "grid";
  } else {
    $("forecastNext").textContent = "—";
    $("forecastEta").textContent = "HOLDING PATTERN";
  }
  $("forecastSched").innerHTML = g.windSchedule.map((s) => `<span class="${s.at <= g.tick && (!w.next || s.at + w.next.inTicks > g.tick) && s.deg === w.deg ? "now" : ""}">${E.compassName(s.deg)}</span>`).join("");

  document.querySelectorAll(".tool").forEach((b) => {
    const t = b.dataset.tool;
    b.setAttribute("aria-pressed", String(t === state.tool));
    b.classList.toggle("unaffordable", g.cp < E.TOOLS[t].cost);
  });
  $("toolDesc").textContent = TOOL_DESC[state.tool];
  $("dirVal").textContent = AXIS[state.dir];
  $("dirRow").style.opacity = state.tool === "retardant" ? "1" : "0.55";
  renderLog();
}

function renderSectors() {
  const prog = new Map(((state.profile && state.profile.campaign) || []).map((c) => [c.sectorId, c]));
  $("sectorList").innerHTML = state.sectors.map((s) => {
    const p = prog.get(s.id);
    const stars = p ? "★".repeat(p.stars) + "☆".repeat(3 - p.stars) : "☆☆☆";
    return `<li><button data-sector="${s.id}"><span><small>${s.codename}</small>${escapeHtml(s.name)}</span><span class="stars">${stars}</span></button></li>`;
  }).join("");
}

function showBriefing() {
  state.view = "briefing";
  renderSectors();
  $("briefing").hidden = false;
  $("result").hidden = true;
  renderHud();
}

function showResult() {
  const g = state.game;
  if (!g || g.status === "active") { $("result").hidden = true; return; }
  state.view = "result";
  $("briefing").hidden = true;
  $("result").hidden = false;
  const contained = g.status === "contained";
  $("resultKicker").textContent = g.mode === "daily" ? "DAILY CONTAINMENT REPORT" : "CONTAINMENT REPORT";
  $("resultTitle").textContent = contained ? "FIRE CONTAINED" : g.mode === "endless" ? "SEASON REPORT · TOWNS OVERRUN" : "INCIDENT CLOSED";
  $("resultStars").textContent = "★".repeat(g.stars) + "☆".repeat(3 - g.stars);
  let card = g.shareCard || E.buildShareCard(g);
  if (g.mode === "daily" && state.profile && state.profile.streak) {
    card = formatShareCard({
      title: "PYROSHIFT", dateStr: g.dateKey, mode: "DAILY FIRELINE", score: g.score, stars: g.stars,
      streak: state.profile.streak.currentStreak,
      gridRows: card.split("\n").slice(2)
    });
  }
  $("shareCard").textContent = card;
  const idx = state.sectors.findIndex((s) => s.id === g.sectorId);
  $("btnNext").hidden = !(g.mode === "campaign" && idx >= 0 && idx < state.sectors.length - 1);
}

/* ---------------- map rendering ---------------- */
const map = $("map");
const mctx = map.getContext("2d");
let geom = { ox: 0, oy: 0, cw: 10, chh: 10 };

function resizeCanvas(c) {
  const r = c.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return { w, h, dpr };
}

function terrainColor(c, x, y) {
  const n = ((x * 73856093) ^ (y * 19349663)) >>> 0;
  const v = (n % 7) - 3;
  const base = { pine: [58, 74, 42], brush: [104, 102, 58], ridge: [92, 90, 80], river: [38, 80, 98], town: [150, 128, 86] }[c.t];
  return `rgb(${base[0] + v},${base[1] + v},${base[2] + v})`;
}

function drawMap(time) {
  const { w, h } = resizeCanvas(map);
  mctx.setTransform(1, 0, 0, 1, 0, 0);
  mctx.fillStyle = "#111619";
  mctx.fillRect(0, 0, w, h);
  const g = state.game;
  if (!g) { drawIdleTopo(w, h); return; }
  const pad = Math.round(Math.min(w, h) * 0.018) + 4;
  // Fill the plotting table: independent cell width/height, capped so cells never stretch past 1.6:1.
  let cellW = (w - pad * 2) / COLS;
  let cellH = (h - pad * 2) / ROWS;
  // Portrait screens: let rows stretch up to 2.1:1 so the plotting table fills the bay instead of letterboxing.
  const maxStretch = h > w ? 3.2 : 1.35;
  if (cellH > cellW * maxStretch) cellH = cellW * maxStretch;
  if (cellW > cellH * 1.6) cellW = cellH * 1.6;
  const ox = Math.round((w - cellW * COLS) / 2);
  const oy = Math.round((h - cellH * ROWS) / 2);
  const cell = Math.min(cellW, cellH);
  geom = { ox, oy, cell, cellW, cellH };

  // terrain
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = g.cells[y * COLS + x];
      const px = ox + x * cellW, py = oy + y * cellH;
      mctx.fillStyle = terrainColor(c, x, y);
      mctx.fillRect(px, py, cellW + 0.5, cellH + 0.5);
      if (c.t === "pine" && c.fire === 0 && !c.brk) {
        mctx.fillStyle = "rgba(20, 30, 16, 0.55)";
        const s = Math.max(1, cell * 0.16);
        mctx.beginPath();
        mctx.moveTo(px + cell * 0.5, py + cell * 0.22);
        mctx.lineTo(px + cell * 0.72, py + cell * 0.62);
        mctx.lineTo(px + cell * 0.28, py + cell * 0.62);
        mctx.fill();
        mctx.fillRect(px + cell * 0.47, py + cell * 0.62, s * 0.4, cell * 0.14);
      } else if (c.t === "brush" && c.fire === 0 && !c.brk) {
        mctx.strokeStyle = "rgba(40, 38, 18, 0.35)";
        mctx.lineWidth = 1;
        mctx.beginPath();
        mctx.moveTo(px + cell * 0.3, py + cell * 0.7);
        mctx.lineTo(px + cell * 0.4, py + cell * 0.45);
        mctx.moveTo(px + cell * 0.6, py + cell * 0.72);
        mctx.lineTo(px + cell * 0.66, py + cell * 0.5);
        mctx.stroke();
      } else if (c.t === "ridge") {
        mctx.strokeStyle = "rgba(220, 214, 190, 0.16)";
        mctx.lineWidth = 1;
        mctx.beginPath();
        mctx.moveTo(px + cell * 0.2, py + cell * 0.75);
        mctx.lineTo(px + cell * 0.5, py + cell * 0.3);
        mctx.lineTo(px + cell * 0.8, py + cell * 0.75);
        mctx.stroke();
      }
    }
  }

  // contour lines from elevation (marching squares-lite: draw segments between cell centers)
  drawContours(g, ox, oy, cellW, cellH);

  // grid
  mctx.strokeStyle = "rgba(17, 22, 25, 0.35)";
  mctx.lineWidth = 1;
  mctx.beginPath();
  for (let x = 0; x <= COLS; x++) { mctx.moveTo(ox + x * cellW + 0.5, oy); mctx.lineTo(ox + x * cellW + 0.5, oy + ROWS * cellH); }
  for (let y = 0; y <= ROWS; y++) { mctx.moveTo(ox, oy + y * cellH + 0.5); mctx.lineTo(ox + COLS * cellW, oy + y * cellH + 0.5); }
  mctx.stroke();

  // cell states
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = g.cells[y * COLS + x];
      const px = ox + x * cellW, py = oy + y * cellH;
      if (c.fire === 2) {
        mctx.fillStyle = c.t === "town" ? "rgba(28, 20, 18, 0.88)" : "rgba(24, 20, 18, 0.82)";
        mctx.fillRect(px, py, cellW + 0.5, cellH + 0.5);
        mctx.fillStyle = "rgba(90, 70, 55, 0.25)";
        if ((x + y) % 2 === 0) mctx.fillRect(px + cell * 0.4, py + cell * 0.4, Math.max(1, cell * 0.12), Math.max(1, cell * 0.12));
      }
      if (c.brk && c.fire !== 2) {
        mctx.fillStyle = "#a8845a";
        mctx.fillRect(px + 1, py + 1, cellW - 2, cellH - 2);
        mctx.strokeStyle = "rgba(60, 42, 24, 0.55)";
        mctx.lineWidth = 1;
        mctx.beginPath();
        mctx.moveTo(px + cell * 0.15, py + cell * 0.35); mctx.lineTo(px + cell * 0.85, py + cell * 0.35);
        mctx.moveTo(px + cell * 0.15, py + cell * 0.65); mctx.lineTo(px + cell * 0.85, py + cell * 0.65);
        mctx.stroke();
      }
      if (c.ret > 0 && c.fire !== 2) {
        const a = 0.28 + 0.3 * Math.min(1, c.ret / 10);
        mctx.fillStyle = `rgba(56, 189, 248, ${a})`;
        mctx.fillRect(px, py, cellW + 0.5, cellH + 0.5);
        mctx.strokeStyle = "rgba(125, 211, 252, 0.8)";
        mctx.lineWidth = 1;
        mctx.strokeRect(px + 1.5, py + 1.5, cell - 3, cell - 3);
      }
      if (c.t === "town") drawTown(c, px, py, cell);
      if (c.fire === 1) drawFlame(c, px, py, cell, time, x, y);
    }
  }

  // hover preview
  if (state.hover && g.status === "active" && state.view === "play") drawPreview(g, state.hover);

  // neatline ticks
  mctx.fillStyle = "#8b9a92";
  mctx.font = `${Math.max(8, Math.round(cell * 0.38))}px ${getComputedStyle(document.body).fontFamily}`;
  mctx.textAlign = "center";
}

function drawTown(c, px, py, cell) {
  const lost = c.fire === 2;
  const burning = c.fire === 1;
  const w = cell * 0.26, h = cell * 0.24;
  const spots = [[0.2, 0.22], [0.54, 0.22], [0.2, 0.56], [0.54, 0.56]];
  for (const [sx, sy] of spots) {
    const bx = px + cell * sx, by = py + cell * sy;
    mctx.fillStyle = lost ? "#3a2a26" : burning ? "#ffb347" : "#e6d3a3";
    mctx.fillRect(bx, by + h * 0.35, w, h * 0.65);
    mctx.fillStyle = lost ? "#2a1e1b" : "#7a3b22";
    mctx.beginPath();
    mctx.moveTo(bx - w * 0.12, by + h * 0.38);
    mctx.lineTo(bx + w * 0.5, by);
    mctx.lineTo(bx + w * 1.12, by + h * 0.38);
    mctx.fill();
  }
  if (!lost && !burning) {
    mctx.strokeStyle = "rgba(255, 236, 190, 0.55)";
    mctx.lineWidth = 1;
    mctx.strokeRect(px + 1.5, py + 1.5, cell - 3, cell - 3);
  }
}

function drawFlame(c, px, py, cell, time, x, y) {
  const flick = 0.85 + 0.15 * Math.sin(time / 90 + x * 1.7 + y * 0.9);
  const inten = c.inten || 0.5;
  const cx = px + cell / 2, cy = py + cell * 0.62;
  const glow = mctx.createRadialGradient(cx, cy, cell * 0.05, cx, cy, cell * (0.75 + inten * 0.35));
  glow.addColorStop(0, `rgba(255, 209, 102, ${0.55 * flick})`);
  glow.addColorStop(0.45, `rgba(255, 90, 31, ${0.45 * flick})`);
  glow.addColorStop(1, "rgba(255, 90, 31, 0)");
  mctx.fillStyle = glow;
  mctx.fillRect(px - cell * 0.4, py - cell * 0.4, cell * 1.8, cell * 1.8);
  const fh = cell * (0.45 + inten * 0.4) * flick;
  mctx.fillStyle = c.bb ? "#c2410c" : "#ff5a1f";
  mctx.beginPath();
  mctx.moveTo(cx, cy - fh);
  mctx.quadraticCurveTo(cx + cell * 0.34, cy - fh * 0.35, cx + cell * 0.26, cy);
  mctx.lineTo(cx - cell * 0.26, cy);
  mctx.quadraticCurveTo(cx - cell * 0.34, cy - fh * 0.35, cx, cy - fh);
  mctx.fill();
  mctx.fillStyle = c.bb ? "#ffd166" : "#fff1b8";
  mctx.beginPath();
  mctx.moveTo(cx, cy - fh * 0.55);
  mctx.quadraticCurveTo(cx + cell * 0.16, cy - fh * 0.15, cx + cell * 0.11, cy);
  mctx.lineTo(cx - cell * 0.11, cy);
  mctx.quadraticCurveTo(cx - cell * 0.16, cy - fh * 0.15, cx, cy - fh * 0.55);
  mctx.fill();
  if (c.bb) {
    mctx.save();
    mctx.setLineDash([4, 2]);
    mctx.strokeStyle = "#ffe08a";
    mctx.lineWidth = 2;
    mctx.strokeRect(px + 1.5, py + 1.5, geom.cellW - 3, geom.cellH - 3);
    mctx.setLineDash([]);
    mctx.fillStyle = "#1a1208";
    mctx.fillRect(px + 2, py + 2, Math.max(12, cell * 0.7), Math.max(8, cell * 0.38));
    mctx.fillStyle = "#ffe08a";
    mctx.font = `700 ${Math.max(7, Math.round(cell * 0.32))}px ${getComputedStyle(document.body).fontFamily}`;
    mctx.textAlign = "left";
    mctx.textBaseline = "top";
    mctx.fillText("BB", px + 3, py + 2);
    mctx.restore();
  }
}

function drawContours(g, ox, oy, cellW, cellH) {
  const e = g.elev;
  mctx.strokeStyle = "rgba(34, 48, 54, 0.0)";
  const levels = [1.5, 2.5, 3.5, 4.5, 5.5, 6.5];
  mctx.lineWidth = 1;
  for (const L of levels) {
    mctx.strokeStyle = L >= 5.5 ? "rgba(176, 196, 184, 0.38)" : "rgba(150, 176, 172, 0.32)";
    mctx.beginPath();
    for (let y = 0; y < ROWS - 1; y++) {
      for (let x = 0; x < COLS - 1; x++) {
        const a = e[y * COLS + x], b = e[y * COLS + x + 1], c = e[(y + 1) * COLS + x + 1], d = e[(y + 1) * COLS + x];
        const pts = [];
        const cross = (v1, v2, x1, y1, x2, y2) => {
          if ((v1 < L) !== (v2 < L)) {
            const t = (L - v1) / (v2 - v1);
            pts.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]);
          }
        };
        const X = ox + (x + 0.5) * cellW, Y = oy + (y + 0.5) * cellH;
        cross(a, b, X, Y, X + cellW, Y);
        cross(b, c, X + cellW, Y, X + cellW, Y + cellH);
        cross(d, c, X, Y + cellH, X + cellW, Y + cellH);
        cross(a, d, X, Y, X, Y + cellH);
        if (pts.length >= 2) {
          mctx.moveTo(pts[0][0], pts[0][1]);
          mctx.lineTo(pts[1][0], pts[1][1]);
          if (pts.length === 4) { mctx.moveTo(pts[2][0], pts[2][1]); mctx.lineTo(pts[3][0], pts[3][1]); }
        }
      }
    }
    mctx.stroke();
  }
}

function drawIdleTopo(w, h) {
  mctx.strokeStyle = "#223036";
  mctx.lineWidth = 1.2;
  for (let k = 0; k < 9; k++) {
    mctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y = h * (0.12 + k * 0.095) + Math.sin(x * 0.011 + k) * 26 + Math.cos(x * 0.004 + k * 2) * 18;
      if (x === 0) mctx.moveTo(x, y); else mctx.lineTo(x, y);
    }
    mctx.stroke();
  }
}

function drawPreview(g, hov) {
  const { ox, oy, cell } = geom;
  const { x, y } = hov;
  let cells = [[x, y]];
  if (state.tool === "retardant") cells = E.stripCells(x, y, state.dir);
  const color = state.tool === "dozer" ? "#e0bf6a" : state.tool === "retardant" ? "#38bdf8" : "#ffd166";
  mctx.save();
  mctx.strokeStyle = color;
  mctx.lineWidth = 2;
  mctx.setLineDash(state.tool === "backburn" ? [4, 3] : []);
  for (const [cx, cy] of cells) {
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) continue;
    mctx.strokeRect(ox + cx * cellW + 1.5, oy + cy * cellH + 1.5, cellW - 3, cellH - 3);
  }
  mctx.restore();
}

/* ---------------- compass ---------------- */
const compass = $("compass");
const cctx = compass.getContext("2d");
function drawCompass() {
  const { w, h } = resizeCanvas(compass);
  const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 4 * (window.devicePixelRatio || 1);
  cctx.clearRect(0, 0, w, h);
  cctx.fillStyle = "#0d1215";
  cctx.beginPath(); cctx.arc(cx, cy, R, 0, Math.PI * 2); cctx.fill();
  cctx.strokeStyle = "#c9a24a"; cctx.lineWidth = Math.max(2, R * 0.045);
  cctx.beginPath(); cctx.arc(cx, cy, R, 0, Math.PI * 2); cctx.stroke();
  cctx.strokeStyle = "#2c3d44"; cctx.lineWidth = 1;
  cctx.beginPath(); cctx.arc(cx, cy, R * 0.78, 0, Math.PI * 2); cctx.stroke();
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const long = i % 9 === 0;
    cctx.strokeStyle = long ? "#e0bf6a" : "#6f7f78";
    cctx.lineWidth = long ? 2 : 1;
    cctx.beginPath();
    cctx.moveTo(cx + Math.cos(a) * R * (long ? 0.8 : 0.88), cy + Math.sin(a) * R * (long ? 0.8 : 0.88));
    cctx.lineTo(cx + Math.cos(a) * R * 0.95, cy + Math.sin(a) * R * 0.95);
    cctx.stroke();
  }
  cctx.fillStyle = "#d9c58a";
  cctx.font = `600 ${Math.round(R * 0.17)}px ${getComputedStyle(document.body).fontFamily}`;
  cctx.textAlign = "center"; cctx.textBaseline = "middle";
  cctx.fillText("N", cx, cy - R * 0.66);
  cctx.fillText("S", cx, cy + R * 0.66);
  cctx.fillText("E", cx + R * 0.66, cy);
  cctx.fillText("W", cx - R * 0.66, cy);
  const g = state.game;
  if (!g) return;
  const wcur = g.wind;
  // forecast ghost
  if (wcur.next) drawArrow(cx, cy, R * 0.62, (wcur.next.deg * Math.PI) / 180, "rgba(255, 209, 102, 0.35)", true);
  drawArrow(cx, cy, R * 0.7 * (0.7 + wcur.speed * 0.3), (wcur.deg * Math.PI) / 180, "#ff5a1f", false);
  cctx.fillStyle = "#c9a24a";
  cctx.beginPath(); cctx.arc(cx, cy, R * 0.06, 0, Math.PI * 2); cctx.fill();
}
function drawArrow(cx, cy, len, ang, color, dashed) {
  const tx = cx + Math.cos(ang) * len, ty = cy + Math.sin(ang) * len;
  const bx = cx - Math.cos(ang) * len * 0.55, by = cy - Math.sin(ang) * len * 0.55;
  cctx.save();
  cctx.strokeStyle = color; cctx.fillStyle = color;
  cctx.lineWidth = Math.max(2, len * 0.08);
  if (dashed) cctx.setLineDash([4, 4]);
  cctx.beginPath(); cctx.moveTo(bx, by); cctx.lineTo(tx, ty); cctx.stroke();
  cctx.setLineDash([]);
  const hs = len * 0.26;
  cctx.beginPath();
  cctx.moveTo(tx + Math.cos(ang) * hs * 0.6, ty + Math.sin(ang) * hs * 0.6);
  cctx.lineTo(tx + Math.cos(ang + 2.5) * hs, ty + Math.sin(ang + 2.5) * hs);
  cctx.lineTo(tx + Math.cos(ang - 2.5) * hs, ty + Math.sin(ang - 2.5) * hs);
  cctx.fill();
  cctx.restore();
}

/* ---------------- input ---------------- */
function cellFromEvent(ev) {
  const r = map.getBoundingClientRect();
  const dpr = map.width / r.width;
  const px = (ev.clientX - r.left) * dpr;
  const py = (ev.clientY - r.top) * dpr;
  const x = Math.floor((px - geom.ox) / geom.cellW);
  const y = Math.floor((py - geom.oy) / geom.cellH);
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
  return { x, y };
}

map.addEventListener("pointermove", (ev) => { state.hover = cellFromEvent(ev); });
map.addEventListener("pointerleave", () => { state.hover = null; });
map.addEventListener("pointerdown", async (ev) => {
  if (state.view !== "play") return;
  const c = cellFromEvent(ev);
  if (!c || !state.game || state.game.status !== "active") return;
  state.hover = c;
  const tool = state.tool;
  const out = await mutate("/api/game/action", { tool, x: c.x, y: c.y, dir: state.dir });
  if (out) {
    if (tool === "dozer") sfx.dozer();
    else if (tool === "retardant") sfx.tanker();
    else sfx.backburn();
  }
  renderAll();
});

function selectTool(t) {
  state.tool = t;
  renderHud();
}
document.querySelectorAll(".tool").forEach((b) => b.addEventListener("click", () => selectTool(b.dataset.tool)));
$("btnRotate").addEventListener("click", () => { state.dir = (state.dir + 1) % 4; renderHud(); });

async function startGame(mode, sectorId) {
  const body = { mode };
  if (mode === "campaign") body.sectorId = sectorId || state.sectors[0].id;
  if (mode === "daily") body.date = E.utcDateKey();
  if (mode === "endless") body.seed = "season-" + Date.now().toString(36);
  await mutate("/api/game/start", body);
  state.view = "play";
  $("briefing").hidden = true;
  $("result").hidden = true;
  localLog.length = 0;
  note("INCIDENT OPEN · " + (state.game ? state.game.sectorName.toUpperCase() : ""));
  renderAll();
}

document.querySelectorAll("[data-start]").forEach((b) => b.addEventListener("click", () => {
  if (b.dataset.start === "campaign") {
    // highlight sector list; start first uncleared or sector 1
    const prog = new Map(((state.profile && state.profile.campaign) || []).map((c) => [c.sectorId, c]));
    const next = state.sectors.find((s) => !prog.get(s.id) || prog.get(s.id).stars < 1) || state.sectors[0];
    startGame("campaign", next.id);
  } else startGame(b.dataset.start);
}));
$("sectorList").addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-sector]");
  if (b) startGame("campaign", b.dataset.sector);
});
$("modeCampaign").addEventListener("click", showBriefing);
$("modeDaily").addEventListener("click", () => startGame("daily"));
$("modeEndless").addEventListener("click", () => startGame("endless"));

$("btnPause").addEventListener("click", async () => {
  if (!state.game || state.game.status !== "active") return;
  await mutate("/api/game/pause", { paused: !state.game.paused });
  renderAll();
});
$("btnSpeed").addEventListener("click", () => {
  state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 0.5 : 1;
  $("btnSpeed").textContent = state.speed + "×";
});
function syncMuteBtn() {
  const m = forgeAudio.isMuted();
  $("btnMute").textContent = m ? "MUTED" : "SOUND ON";
  $("btnMute").setAttribute("aria-pressed", String(m));
}
$("btnMute").addEventListener("click", () => { forgeAudio.toggleMute(); sfx.syncMute(); syncMuteBtn(); });
syncMuteBtn();

$("btnRetry").addEventListener("click", () => {
  const g = state.game;
  if (!g) return showBriefing();
  startGame(g.mode, g.sectorId);
});
$("btnNext").addEventListener("click", () => {
  const idx = state.sectors.findIndex((s) => s.id === state.game.sectorId);
  if (idx >= 0 && idx < state.sectors.length - 1) startGame("campaign", state.sectors[idx + 1].id);
});
$("btnBriefing").addEventListener("click", showBriefing);
$("btnCopyShare").addEventListener("click", async () => {
  const text = $("shareCard").textContent;
  try { await navigator.clipboard.writeText(text); $("btnCopyShare").textContent = "COPIED"; }
  catch { $("btnCopyShare").textContent = "SELECT & COPY"; }
  setTimeout(() => { $("btnCopyShare").textContent = "COPY SHARE CARD"; }, 1500);
});

window.addEventListener("keydown", (ev) => {
  if (ev.key === "1") selectTool("dozer");
  else if (ev.key === "2") selectTool("retardant");
  else if (ev.key === "3") selectTool("backburn");
  else if (ev.key === "r" || ev.key === "R") { state.dir = (state.dir + 1) % 4; renderHud(); }
  else if (ev.key === " ") { ev.preventDefault(); $("btnPause").click(); }
  else if (ev.key === "m" || ev.key === "M") $("btnMute").click();
});

/* ---------------- loop ---------------- */
const TICK_MS = 750;
function loop(time) {
  const g = state.game;
  if (g && g.status === "active" && !g.paused && state.view === "play" && !state.staging) {
    if (time - state.lastTickAt > TICK_MS / state.speed) {
      state.lastTickAt = time;
      mutate("/api/game/tick", { steps: 1 }).then(() => {
        renderHud();
        if (state.game && state.game.status !== "active") showResult();
      });
    }
  }
  if (g) sfx.setBed(g.status === "active" ? g.stats.burning : 0, g.wind ? g.wind.speed : 0.3);
  drawMap(time);
  drawCompass();
  requestAnimationFrame(loop);
}

function renderAll() {
  renderHud();
  if (state.game && state.game.status !== "active" && state.view === "play") showResult();
}

async function showcase() {
  // Staged scene for screenshots: active fire front held by a dozer line, with retardant strips and backburns ahead.
  state.staging = true;
  await startGame("campaign", "ridge-pass");
  for (let i = 0; i < 5; i++) await mutate("/api/game/tick", { steps: 1 });
  const cellAt = (x, y) => state.game.cells[y * COLS + x];
  const order = async (tool, x, y, dir = 0) => {
    let guard = 0;
    while (state.game.cp < E.TOOLS[tool].cost && guard++ < 12) {
      await mutate("/api/game/pause", { paused: false });
      await mutate("/api/game/tick", { steps: 1 });
    }
    await mutate("/api/game/pause", { paused: true });
    await mutate("/api/game/action", { tool, x, y, dir });
  };
  await mutate("/api/game/pause", { paused: true });
  for (let y = 0; y <= 15; y++) {
    const c = cellAt(14, y);
    if (c.fire === 0 && !c.brk && c.t !== "river" && c.t !== "town") await order("dozer", 14, y);
  }
  await order("retardant", 18, 3, 2);
    for (const [x, y] of [[16, 6], [17, 10]]) {
    const c = cellAt(x, y);
    if (c.fire === 0 && !c.brk && c.t !== "river") await order("backburn", x, y);
  }
  if (!state.game.paused) await mutate("/api/game/pause", { paused: true });
  state.tool = "retardant";
  state.dir = 2;
  localLog.length = 0;
  state.staging = false;
  state.lastTickAt = performance.now();
  renderAll();
}

async function boot() {
  try {
    const s = await api("/api/state");
    if (s && s.app === "pyroshift") applyState(s);
    else if (STATIC) applyState(localState());
  } catch (e) {
    note("STATE LOAD FAILED", true);
  }
  const params = new URLSearchParams(location.search);
  if (params.get("showcase") === "1") {
    await showcase();
  } else if (state.game && state.game.status === "active") {
    state.view = "play";
    $("briefing").hidden = true;
  } else {
    showBriefing();
  }
  renderAll();
  requestAnimationFrame(loop);
}

window.__FORGE_SMOKE__ = async () => {
  await state.busy;
  return {
    ok: true,
    static: STATIC,
    view: state.view,
    tick: state.game ? state.game.tick : null,
    status: state.game ? state.game.status : null,
    revision: state.revision
  };
};
window.__PYROSHIFT__ = { state, startGame, mutate };

boot();

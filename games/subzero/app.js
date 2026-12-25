// SubZero client — polar survey chart, conduit placement, blizzard fronts.
import {
  BATTERY_CAP,
  BOILER,
  CAMPAIGN,
  FREEZE_C,
  PIECE,
  advance,
  ambientAt,
  applyAction,
  createGame,
  domeSupply,
  frontCenter,
  frontWeight,
  getCampaignLevel,
  getDailyLevel,
  getEndlessLevel,
  heatNetwork,
  key,
  pieceCounts,
  scoreGame,
  shareCard,
  terrainAt,
  utcDateKey
} from "./shared/thermal.mjs";
import { findSolution } from "./shared/solver.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "subzero_muted", masterGain: 0.5 });
audio.attachAutoUnlock();

// ---------------------------------------------------------------- arctic audio
const sfx = {
  ctx: null,
  wind: null,
  ensure() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!this.ctx) this.ctx = new AC();
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  },
  noiseBuffer(ctx, seconds = 1.5) {
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
    return buf;
  },
  startWind() {
    if (audio.isMuted()) return;
    const ctx = this.ensure();
    if (!ctx || this.wind) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx, 3);
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 320;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    gain.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 2);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain).connect(lp.frequency);
    src.connect(lp).connect(gain).connect(ctx.destination);
    src.start();
    lfo.start();
    this.wind = { src, gain, lfo };
  },
  stopWind() {
    if (!this.wind || !this.ctx) return;
    const { src, gain, lfo } = this.wind;
    gain.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 0.3);
    setTimeout(() => { try { src.stop(); lfo.stop(); } catch {} }, 400);
    this.wind = null;
  },
  hiss() {
    if (audio.isMuted()) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(ctx, 0.6);
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 2400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
    src.connect(hp).connect(g).connect(ctx.destination);
    src.start();
    src.stop(ctx.currentTime + 0.5);
  },
  clunk() {
    if (audio.isMuted()) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(180, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(70, ctx.currentTime + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.35, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.16);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.18);
  },
  alarm() {
    if (audio.isMuted()) return;
    const ctx = this.ensure();
    if (!ctx) return;
    [1318, 988, 1318].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = ctx.createGain();
      const t = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.32);
    });
  },
  warm() {
    if (audio.isMuted()) return;
    const ctx = this.ensure();
    if (!ctx) return;
    [392, 523, 659, 784].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = ctx.createGain();
      const t = ctx.currentTime + i * 0.12;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.55);
    });
  }
};

// ---------------------------------------------------------------- state
const ui = {
  mode: "campaign",
  levelId: 1,
  dateKey: utcDateKey(),
  round: 1,
  seed: "whiteout",
  tool: "pipe",
  game: null,
  actions: [],
  revision: 0,
  progress: null,
  hint: null,
  hover: null,
  submitted: false,
  startedAt: Date.now(),
  sweep: 0
};

function levelForMode() {
  if (ui.mode === "daily") return getDailyLevel(ui.dateKey);
  if (ui.mode === "endless") return getEndlessLevel(ui.round, ui.seed);
  return getCampaignLevel(ui.levelId);
}

function loadLevel() {
  const lv = levelForMode();
  ui.game = createGame(lv);
  ui.actions = [];
  ui.hint = null;
  ui.submitted = false;
  ui.startedAt = Date.now();
  $("banner").hidden = true;
  if ((lv.budget[ui.tool] || 0) === 0 && ui.tool !== "remove") ui.tool = "pipe";
  renderAll();
}

// ---------------------------------------------------------------- persistence
async function api(path, opts) {
  const res = await fetch(path, opts);
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

async function loadProgress() {
  try {
    const r = await api("./api/state?date=" + ui.dateKey);
    if (r.status === 200 && r.json) {
      ui.progress = r.json;
      ui.revision = Number(r.json.revision) || 0;
    }
  } catch {}
  if (!ui.progress) {
    try { ui.progress = JSON.parse(localStorage.getItem("subzero_local") || "null"); } catch {}
  }
  $("rev-pill").textContent = "REV " + ui.revision;
}

function localSave(entry) {
  let p = {};
  try { p = JSON.parse(localStorage.getItem("subzero_local") || "{}") || {}; } catch {}
  p.levels = p.levels || {};
  const prev = p.levels[entry.levelId];
  if (!prev || entry.stars > prev.stars || (entry.stars === prev.stars && entry.score > prev.score)) p.levels[entry.levelId] = entry;
  localStorage.setItem("subzero_local", JSON.stringify(p));
}

function starsFor(levelId) {
  const lv = ui.progress && Array.isArray(ui.progress.levels) ? ui.progress.levels.find((l) => l.levelId === levelId) : null;
  if (lv) return lv.stars || 0;
  try {
    const p = JSON.parse(localStorage.getItem("subzero_local") || "{}");
    return (p.levels && p.levels[levelId] && p.levels[levelId].stars) || 0;
  } catch { return 0; }
}

async function submitResult() {
  const g = ui.game;
  if (ui.submitted) return;
  ui.submitted = true;
  const s = scoreGame(g);
  const path = ui.mode === "campaign" ? "./api/campaign/complete" : ui.mode === "daily" ? "./api/daily/complete" : "./api/endless/score";
  const body = {
    expectedRevision: ui.revision,
    mode: ui.mode,
    levelId: ui.levelId,
    dateKey: ui.dateKey,
    date: ui.dateKey,
    round: ui.round,
    seed: ui.seed,
    actions: ui.actions,
    timeMs: Date.now() - ui.startedAt,
    playerName: "SURVEYOR"
  };
  const localId = ui.mode === "campaign" ? "polar-" + ui.levelId : ui.mode === "daily" ? "daily-" + ui.dateKey : "endless-" + ui.round;
  try {
    let r = await api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 409 && r.json && Number.isInteger(r.json.currentRevision)) {
      body.expectedRevision = r.json.currentRevision;
      r = await api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    }
    if (r.status === 200 && r.json) {
      ui.revision = Number(r.json.revision) || ui.revision;
      if (r.json.state) ui.progress = { ...ui.progress, ...r.json.state };
      else await loadProgress();
      $("rev-pill").textContent = "REV " + ui.revision;
      if (r.json.verified && r.json.verified.shareCard) showShare(r.json.verified.shareCard);
    } else {
      localSave({ levelId: localId, stars: s.won ? s.stars : 0, score: s.score });
      if (ui.mode === "daily") showShare(shareCard(g, ui.dateKey));
    }
  } catch {
    localSave({ levelId: localId, stars: s.won ? s.stars : 0, score: s.score });
    if (ui.mode === "daily") showShare(shareCard(g, ui.dateKey));
  }
  localSave({ levelId: localId, stars: s.won ? s.stars : 0, score: s.score });
  renderLeft();
}

function showShare(card) {
  $("share-card").textContent = card;
}

// ---------------------------------------------------------------- actions
function act(a) {
  const g = ui.game;
  const res = applyAction(g, a);
  if (!res.ok) {
    const msg = res.error === "budget" ? "No more of that conduit on the sled." : res.error === "not_buildable" ? "Can't build there." : "";
    if (msg) setReadout(msg);
    return false;
  }
  if (!res.noop) ui.actions.push(a);
  return true;
}

function setReadout(text) { $("readout").textContent = text; }

function placeAt(c, r) {
  const g = ui.game;
  if (g.status !== "running") return;
  sfx.startWind();
  const k = key(c, r);
  if (ui.tool === "remove") {
    if (g.placements[k] && act({ t: "remove", c, r })) { sfx.clunk(); ui.hint = null; }
  } else if (g.placements[k] === ui.tool) {
    if (act({ t: "remove", c, r })) sfx.clunk();
    ui.hint = null;
  } else if (act({ t: "place", c, r, k: ui.tool })) {
    if (ui.tool === "relay") sfx.clunk(); else sfx.hiss();
    ui.hint = null;
  }
  renderAll();
}

function setBoiler(v) {
  if (ui.game.status !== "running") return;
  if (act({ t: "boiler", v })) sfx.clunk();
  renderAll();
}

function advanceFront() {
  const g = ui.game;
  if (g.status !== "running") return;
  sfx.startWind();
  const before = g.domes.map((d) => d.temp);
  act({ t: "advance" });
  sfx.hiss();
  if (g.domes.some((d) => d.temp <= FREEZE_C + 6) && g.status === "running") sfx.alarm();
  if (g.status !== "running") {
    if (g.status === "won") sfx.warm(); else sfx.alarm();
    showBanner();
    submitResult();
  }
  void before;
  renderAll();
}

function resetLevel() {
  loadLevel();
}

function surveyHint() {
  const lv = ui.game.level;
  setReadout("Surveying conduit routes…");
  setTimeout(() => {
    const sol = findSolution(lv, { limit: 6000 });
    if (!sol) { setReadout("No surveyed route found — try relays on the long runs."); return; }
    ui.hint = sol.placements;
    setReadout("Survey hint: dashed marks show a route that holds the station.");
    renderAll();
  }, 20);
}

// ---------------------------------------------------------------- rendering
const canvas = $("chart");
const ctx = canvas.getContext("2d");
let view = { ox: 0, oy: 0, cell: 40, w: 0, h: 0 };

function fitCanvas() {
  const wrap = canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(200, Math.floor(rect.width));
  const h = Math.max(160, Math.floor(rect.height));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  view.w = w;
  view.h = h;
  const lv = ui.game.level;
  const margin = w < 520 ? 22 : 38;
  const cell = Math.floor(Math.min((w - margin * 2) / lv.cols, (h - margin * 2) / lv.rows));
  view.cell = Math.max(18, cell);
  view.ox = Math.floor((w - view.cell * lv.cols) / 2);
  view.oy = Math.floor((h - view.cell * lv.rows) / 2);
}

function drawMarginInstruments() {
  const g = ui.game;
  const lv = g.level;
  const { ox, oy, cell, w, h } = view;
  const gridBottom = oy + lv.rows * cell;
  const topGap = oy;
  const bottomGap = h - gridBottom;

  // Top margin: column-by-column forecast of the shelf ambient for the next fronts.
  if (topGap >= 64) {
    const rowsN = Math.min(3, lv.ticks - g.tick);
    const rowH = 15;
    const blockH = 16 + rowsN * rowH;
    const y0 = Math.max(4, oy - blockH - 26);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = "10px monospace";
    ctx.fillStyle = "rgba(220,235,245,0.6)";
    ctx.fillText("FRONT FORECAST · SHELF AMBIENT BY COLUMN", ox, y0 + 6);
    for (let i = 0; i < rowsN; i++) {
      const t = g.tick + i;
      const y = y0 + 16 + i * rowH;
      ctx.fillStyle = i === 0 ? "#38bdf8" : "rgba(220,235,245,0.55)";
      ctx.textAlign = "right";
      ctx.fillText("F" + (t + 1), ox - 6, y + rowH / 2 - 1);
      for (let c = 0; c < lv.cols; c++) {
        const amb = ambientAt(lv, t, c);
        const [cr, cg, cb] = tempColor(amb);
        ctx.fillStyle = "rgb(" + cr + "," + cg + "," + cb + ")";
        ctx.fillRect(ox + c * cell + 1, y, cell - 2, rowH - 2);
        ctx.fillStyle = amb <= FREEZE_C ? "#eaf6ff" : "#dcebf5";
        ctx.font = "9px monospace";
        ctx.textAlign = "center";
        ctx.fillText(String(Math.round(amb)), ox + c * cell + cell / 2, y + rowH / 2 - 1);
      }
    }
  }

  // Bottom margin: dome temperature trace across fronts already survived.
  if (bottomGap >= 78) {
    const y0 = gridBottom + 34;
    const plotH = Math.min(90, bottomGap - 44);
    const x0 = ox + 30;
    const x1 = ox + lv.cols * cell;
    ctx.textAlign = "left";
    ctx.font = "10px monospace";
    ctx.fillStyle = "rgba(220,235,245,0.6)";
    ctx.fillText("DOME TRACE · −80°C TO 0°C · FREEZE LINE −40°C", ox, y0 - 10);
    const yFor = (t) => y0 + plotH * (1 - (Math.max(-80, Math.min(0, t)) + 80) / 80);
    ctx.strokeStyle = "rgba(220,235,245,0.18)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, plotH);
    ctx.strokeStyle = "rgba(56,189,248,0.8)";
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(x0, yFor(FREEZE_C)); ctx.lineTo(x1, yFor(FREEZE_C)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(220,235,245,0.55)";
    ctx.textAlign = "right";
    ctx.fillText("0", x0 - 4, yFor(0));
    ctx.fillStyle = "#38bdf8";
    ctx.fillText("−40", x0 - 4, yFor(-40));
    ctx.fillStyle = "rgba(220,235,245,0.55)";
    ctx.fillText("−80", x0 - 4, yFor(-80));
    const n = lv.ticks;
    const xFor = (i) => x0 + ((i + 0.5) / n) * (x1 - x0);
    const colors = ["#ff7a2f", "#ffd2b0", "#ffb27a"];
    g.domes.forEach((d, di) => {
      ctx.strokeStyle = colors[di % colors.length];
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(xFor(-0.0) - (x1 - x0) / n * 0.5 + 4, yFor(lv.startTemp));
      g.history.forEach((hh, i) => ctx.lineTo(xFor(i), yFor(hh.domes[di])));
      ctx.stroke();
      g.history.forEach((hh, i) => {
        ctx.fillStyle = hh.domes[di] <= FREEZE_C ? "#38bdf8" : colors[di % colors.length];
        ctx.beginPath(); ctx.arc(xFor(i), yFor(hh.domes[di]), 2.5, 0, Math.PI * 2); ctx.fill();
      });
      ctx.fillStyle = colors[di % colors.length];
      ctx.textAlign = "left";
      const lastT = g.history.length ? g.history[g.history.length - 1].domes[di] : lv.startTemp;
      const lx = g.history.length ? xFor(g.history.length - 1) + 6 : xFor(0);
      ctx.fillText(d.id, Math.min(lx, x1 - 18), yFor(lastT) - 6 + di * 2);
    });
    ctx.fillStyle = "rgba(220,235,245,0.45)";
    ctx.textAlign = "center";
    for (let i = 0; i < n; i++) ctx.fillText(String(i + 1), xFor(i), y0 + plotH + 9);
  }
}

function tempColor(t) {
  // -80 cobalt -> -40 pale frost -> -20 slate -> warm tungsten
  const stops = [
    [-80, [24, 78, 140]],
    [-56, [36, 120, 180]],
    [-40, [110, 180, 220]],
    [-26, [30, 58, 84]],
    [-10, [120, 70, 40]],
    [5, [255, 122, 47]]
  ];
  let a = stops[0], b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (t >= stops[i][0] && t <= stops[i + 1][0]) { a = stops[i]; b = stops[i + 1]; break; }
  }
  if (t < -80) return stops[0][1];
  const f = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0] || 1)));
  return a[1].map((v, i) => Math.round(v + (b[1][i] - v) * f));
}

function draw() {
  if (!ui.game) return;
  fitCanvas();
  const g = ui.game;
  const lv = g.level;
  const { ox, oy, cell, w, h } = view;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#0b1926";
  ctx.fillRect(0, 0, w, h);

  // chart margin ticks
  ctx.strokeStyle = "rgba(220,235,245,0.35)";
  ctx.fillStyle = "rgba(220,235,245,0.55)";
  ctx.lineWidth = 1;
  ctx.font = Math.max(9, Math.floor(cell * 0.2)) + "px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let c = 0; c < lv.cols; c++) {
    const x = ox + c * cell + cell / 2;
    if (oy >= 64 && w >= 560) {
      ctx.save();
      ctx.fillStyle = "rgba(220,235,245,0.75)";
      ctx.fillText(String.fromCharCode(65 + c), x, oy + Math.max(7, cell * 0.14));
      ctx.restore();
    } else {
      ctx.fillText(String.fromCharCode(65 + c), x, oy - Math.min(16, oy / 2 + 2));
    }
    ctx.beginPath(); ctx.moveTo(ox + c * cell, oy - 4); ctx.lineTo(ox + c * cell, oy); ctx.stroke();
  }
  ctx.textAlign = "right";
  for (let r = 0; r < lv.rows; r++) {
    const y = oy + r * cell + cell / 2;
    ctx.fillText(String(r + 1), ox - 6, y);
  }

  // shelf cells colored by temperature
  for (let r = 0; r < lv.rows; r++) {
    for (let c = 0; c < lv.cols; c++) {
      const t = g.temps[key(c, r)];
      const [cr, cg, cb] = tempColor(t);
      ctx.fillStyle = "rgb(" + cr + "," + cg + "," + cb + ")";
      ctx.globalAlpha = 0.55;
      ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
      ctx.globalAlpha = 1;
    }
  }

  // isotherm contours via marching squares on cell-center temps
  drawIsotherms(-40, "rgba(56,189,248,0.85)", [4, 3]);
  drawIsotherms(-30, "rgba(220,235,245,0.42)", []);
  drawIsotherms(-50, "rgba(220,235,245,0.35)", []);

  // grid
  ctx.strokeStyle = "rgba(220,235,245,0.14)";
  ctx.lineWidth = 1;
  for (let c = 0; c <= lv.cols; c++) { ctx.beginPath(); ctx.moveTo(ox + c * cell + 0.5, oy); ctx.lineTo(ox + c * cell + 0.5, oy + lv.rows * cell); ctx.stroke(); }
  for (let r = 0; r <= lv.rows; r++) { ctx.beginPath(); ctx.moveTo(ox, oy + r * cell + 0.5); ctx.lineTo(ox + lv.cols * cell, oy + r * cell + 0.5); ctx.stroke(); }
  ctx.strokeStyle = "rgba(220,235,245,0.5)";
  ctx.strokeRect(ox + 0.5, oy + 0.5, lv.cols * cell, lv.rows * cell);

  // blizzard front band for the upcoming tick
  const tickIdx = Math.min(g.tick, lv.ticks - 1);
  const fc = frontCenter(lv, tickIdx);
  const fx = ox + fc * cell;
  const fw = cell * (lv.frontWidth + 0.9);
  const grad = ctx.createLinearGradient(fx - fw, 0, fx + fw, 0);
  grad.addColorStop(0, "rgba(56,189,248,0)");
  grad.addColorStop(0.5, "rgba(56,189,248,0.28)");
  grad.addColorStop(1, "rgba(56,189,248,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(Math.max(ox, fx - fw), oy, Math.min(ox + lv.cols * cell, fx + fw) - Math.max(ox, fx - fw), lv.rows * cell);
  if (fx > ox && fx < ox + lv.cols * cell) {
    ctx.strokeStyle = "rgba(220,235,245,0.7)";
    ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.moveTo(fx, oy); ctx.lineTo(fx, oy + lv.rows * cell); ctx.stroke();
    ctx.setLineDash([]);
  }
  // snow streaks
  ctx.strokeStyle = "rgba(220,235,245,0.35)";
  const drift = (performance.now() / 40) % cell;
  for (let i = 0; i < 26; i++) {
    const sx = fx - fw + ((i * 37) % Math.max(1, fw * 2));
    const sy = oy + ((i * 53 + drift * 3) % (lv.rows * cell));
    if (sx < ox || sx > ox + lv.cols * cell) continue;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - 4, sy + 7); ctx.stroke();
  }

  // ridges
  for (const [c, r] of lv.ridges) {
    const x = ox + c * cell, y = oy + r * cell;
    ctx.save();
    ctx.beginPath(); ctx.rect(x + 1, y + 1, cell - 2, cell - 2); ctx.clip();
    ctx.fillStyle = "#16293a";
    ctx.fillRect(x, y, cell, cell);
    ctx.strokeStyle = "#4a6a82";
    ctx.lineWidth = 1.5;
    for (let i = -cell; i < cell * 2; i += 6) {
      ctx.beginPath(); ctx.moveTo(x + i, y + cell); ctx.lineTo(x + i + cell, y); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = "#5d7f97";
    ctx.strokeRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
  }

  const dist = heatNetwork(g);
  const supply = domeSupply(g, dist);

  // conduits: connections first
  const conductors = new Set(Object.keys(g.placements));
  conductors.add(key(...lv.reactor));
  ctx.lineCap = "round";
  for (const k of Object.keys(g.placements)) {
    const [c, r] = k.split(",").map(Number);
    const cx = ox + c * cell + cell / 2, cy = oy + r * cell + cell / 2;
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const nk = key(c + dx, r + dy);
      const domeThere = lv.domes.some(([dc, dr]) => dc === c + dx && dr === r + dy);
      if (!conductors.has(nk) && !domeThere) continue;
      const nx = ox + (c + dx) * cell + cell / 2, ny = oy + (r + dy) * cell + cell / 2;
      const live = dist[k] != null;
      ctx.strokeStyle = live ? "#ff7a2f" : "#8a5a3c";
      ctx.shadowColor = live ? "rgba(255,122,47,0.8)" : "transparent";
      ctx.shadowBlur = live ? 10 : 0;
      ctx.lineWidth = Math.max(3, cell * 0.13);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(nx, ny); ctx.stroke();
      ctx.shadowBlur = 0;
    }
    // connect left/up to domes
    for (const [dx, dy] of [[-1, 0], [0, -1]]) {
      const domeThere = lv.domes.some(([dc, dr]) => dc === c + dx && dr === r + dy);
      if (!domeThere) continue;
      const nx = ox + (c + dx) * cell + cell / 2, ny = oy + (r + dy) * cell + cell / 2;
      ctx.strokeStyle = dist[k] != null ? "#ff7a2f" : "#8a5a3c";
      ctx.lineWidth = Math.max(3, cell * 0.13);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(nx, ny); ctx.stroke();
    }
  }

  // pieces
  for (const [k, kind] of Object.entries(g.placements)) {
    const [c, r] = k.split(",").map(Number);
    const cx = ox + c * cell + cell / 2, cy = oy + r * cell + cell / 2;
    const live = dist[k] != null;
    if (kind === "pipe") {
      ctx.fillStyle = live ? "#ffb27a" : "#8a5a3c";
      ctx.beginPath(); ctx.arc(cx, cy, Math.max(2.5, cell * 0.08), 0, Math.PI * 2); ctx.fill();
    } else if (kind === "relay") {
      const s = cell * 0.3;
      ctx.fillStyle = "#2a1a10";
      ctx.fillRect(cx - s, cy - s * 0.7, s * 2, s * 1.4);
      ctx.strokeStyle = live ? "#ffd2b0" : "#8a5a3c";
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - s, cy - s * 0.7, s * 2, s * 1.4);
      ctx.strokeStyle = live ? "#ff7a2f" : "#8a5a3c";
      ctx.beginPath(); ctx.moveTo(cx - s * 0.6, cy); ctx.lineTo(cx + s * 0.6, cy); ctx.stroke();
    } else if (kind === "battery") {
      const s = cell * 0.32;
      ctx.fillStyle = "#0b1926";
      ctx.fillRect(cx - s, cy - s, s * 2, s * 2);
      const charge = (g.batteries[k] || 0) / BATTERY_CAP;
      ctx.fillStyle = "#ff7a2f";
      ctx.fillRect(cx - s + 2, cy + s - 2 - (s * 2 - 4) * charge, s * 2 - 4, (s * 2 - 4) * charge);
      ctx.strokeStyle = "#dcebf5";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx - s, cy - s, s * 2, s * 2);
      ctx.fillStyle = "#dcebf5";
      ctx.font = "bold " + Math.max(8, Math.floor(cell * 0.2)) + "px monospace";
      ctx.textAlign = "center";
      ctx.fillText("PCM", cx, cy - s - 5 > oy + r * cell ? cy : cy);
    }
  }

  // hint overlay
  if (ui.hint) {
    ctx.setLineDash([4, 3]);
    for (const [k, kind] of Object.entries(ui.hint)) {
      if (g.placements[k] === kind) continue;
      const [c, r] = k.split(",").map(Number);
      ctx.strokeStyle = kind === "battery" ? "#dcebf5" : "#ffb27a";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(ox + c * cell + 4, oy + r * cell + 4, cell - 8, cell - 8);
      ctx.fillStyle = "rgba(255,178,122,0.9)";
      ctx.font = Math.max(8, Math.floor(cell * 0.18)) + "px monospace";
      ctx.textAlign = "center";
      ctx.fillText(kind === "pipe" ? "PIPE" : kind === "relay" ? "RELAY" : "BATT", ox + c * cell + cell / 2, oy + r * cell + cell - Math.max(7, cell * 0.16));
    }
    ctx.setLineDash([]);
  }

  // reactor
  {
    const [c, r] = lv.reactor;
    const cx = ox + c * cell + cell / 2, cy = oy + r * cell + cell / 2;
    const rad = cell * 0.36;
    ctx.fillStyle = "#1a0f08";
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#ff7a2f";
    ctx.lineWidth = 2.5;
    ctx.shadowColor = "rgba(255,122,47,0.9)";
    ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(cx, cy, rad * 0.55, 0, Math.PI * 2); ctx.fillStyle = g.pressure > 0 ? "#ff7a2f" : "#38bdf8"; ctx.fill();
    ctx.fillStyle = "#ffd2b0";
    ctx.font = "bold " + Math.max(8, Math.floor(cell * 0.18)) + "px monospace";
    ctx.textAlign = "center";
    {
      const ry = cy + rad + Math.max(6, cell * 0.12);
      ctx.font = "bold " + Math.max(7, Math.floor(cell * 0.15)) + "px monospace";
      const rw = ctx.measureText("REACTOR").width + 6;
      ctx.fillStyle = "rgba(7,19,31,0.8)";
      ctx.fillRect(cx - rw / 2, ry - 6, rw, 12);
      ctx.fillStyle = "#ffd2b0";
      ctx.fillText("REACTOR", cx, ry);
    }
  }

  // domes
  g.domes.forEach((d, i) => {
    const cx = ox + d.c * cell + cell / 2, cy = oy + d.r * cell + cell / 2;
    const rad = cell * 0.34;
    const cold = d.temp <= FREEZE_C + 6;
    ctx.fillStyle = "#0d1e2e";
    ctx.beginPath(); ctx.arc(cx, cy, rad, Math.PI, 0); ctx.lineTo(cx + rad, cy + rad * 0.35); ctx.lineTo(cx - rad, cy + rad * 0.35); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = d.temp <= FREEZE_C ? "#38bdf8" : cold ? "#9fdcff" : "#dcebf5";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad * 0.35); ctx.moveTo(cx - rad * 0.7, cy - rad * 0.7); ctx.lineTo(cx - rad * 0.35, cy + rad * 0.35); ctx.moveTo(cx + rad * 0.7, cy - rad * 0.7); ctx.lineTo(cx + rad * 0.35, cy + rad * 0.35); ctx.strokeStyle = "rgba(220,235,245,0.45)"; ctx.lineWidth = 1; ctx.stroke();
    // temperature label plate
    const label = d.temp.toFixed(1) + "°";
    ctx.font = "bold " + Math.max(10, Math.floor(cell * 0.24)) + "px monospace";
    const tw = ctx.measureText(label).width + 8;
    const ly = oy + d.r * cell + cell - Math.max(8, cell * 0.16);
    ctx.fillStyle = "rgba(7,19,31,0.85)";
    ctx.fillRect(cx - tw / 2, ly - Math.max(7, cell * 0.14), tw, Math.max(13, cell * 0.28));
    ctx.fillStyle = d.temp <= FREEZE_C ? "#38bdf8" : cold ? "#9fdcff" : "#ffb27a";
    ctx.textAlign = "center";
    ctx.fillText(label, cx, ly);
    ctx.fillStyle = "#dcebf5";
    ctx.font = Math.max(8, Math.floor(cell * 0.18)) + "px monospace";
    ctx.fillText(d.id, cx, cy - rad - 4);
    void i; void supply;
  });

  // hover
  if (ui.hover) {
    const { c, r } = ui.hover;
    ctx.strokeStyle = "rgba(255,178,122,0.9)";
    ctx.lineWidth = 2;
    ctx.strokeRect(ox + c * cell + 2, oy + r * cell + 2, cell - 4, cell - 4);
  }

  drawMarginInstruments();

  // scale note
  ctx.fillStyle = "rgba(220,235,245,0.5)";
  ctx.font = "10px monospace";
  ctx.textAlign = "left";
  const amb = ambientAt(lv, tickIdx, Math.round(fc));
  {
    const cap = "ISOTHERMS −30/−40/−50° · FRONT " + Math.round(amb) + "°";
    const cw = ctx.measureText(cap).width + 10;
    const gridBottom2 = oy + lv.rows * cell;
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(220,235,245,0.7)";
    if (oy >= 64 && w >= 560) {
      const cy = Math.max(8, oy - 16 - 3 * 15 - 26 + 6);
      ctx.fillText(cap, ox + lv.cols * cell - cw + 5, cy);
    } else if (h - gridBottom2 >= 78 && w >= 560) {
      ctx.fillText(cap, ox + lv.cols * cell - cw + 5, gridBottom2 + 24);
    } else if (h - gridBottom2 >= 14 && !(w < 560 && h - gridBottom2 >= 78)) {
      ctx.fillText(cap, ox, gridBottom2 + Math.min(14, (h - gridBottom2) / 2 + 2));
    } else if (oy >= 16 && w >= 560) {
      ctx.fillText(cap, ox + lv.cols * cell - cw + 5, oy - 8);
    }
  }
}

function drawIsotherms(level, stroke, dash) {
  const g = ui.game;
  const lv = g.level;
  const { ox, oy, cell } = view;
  const val = (c, r) => {
    c = Math.max(0, Math.min(lv.cols - 1, c));
    r = Math.max(0, Math.min(lv.rows - 1, r));
    return g.temps[key(c, r)];
  };
  const px = (c) => ox + c * cell + cell / 2;
  const py = (r) => oy + r * cell + cell / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, lv.cols * cell, lv.rows * cell);
  ctx.clip();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.2;
  ctx.setLineDash(dash);
  ctx.beginPath();
  for (let r = -1; r < lv.rows; r++) {
    for (let c = -1; c < lv.cols; c++) {
      const v = [val(c, r), val(c + 1, r), val(c + 1, r + 1), val(c, r + 1)];
      const pts = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]];
      const cross = [];
      for (let e = 0; e < 4; e++) {
        const a = v[e], b = v[(e + 1) % 4];
        if ((a < level) !== (b < level)) {
          const t = (level - a) / (b - a);
          const [x1, y1] = pts[e], [x2, y2] = pts[(e + 1) % 4];
          cross.push([px(x1 + (x2 - x1) * t), py(y1 + (y2 - y1) * t)]);
        }
      }
      if (cross.length >= 2) {
        ctx.moveTo(cross[0][0], cross[0][1]);
        ctx.lineTo(cross[1][0], cross[1][1]);
        if (cross.length === 4) { ctx.moveTo(cross[2][0], cross[2][1]); ctx.lineTo(cross[3][0], cross[3][1]); }
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawGauge(id, label, value, min, max, unit, zones) {
  const cv = $(id);
  const c = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  c.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H * 0.72, R = W * 0.4;
  c.fillStyle = "#08141f";
  c.beginPath(); c.arc(cx, cy, R + 8, Math.PI, 0); c.lineTo(cx + R + 8, cy + 14); c.lineTo(cx - R - 8, cy + 14); c.closePath(); c.fill();
  c.strokeStyle = "rgba(220,235,245,0.4)";
  c.lineWidth = 1;
  c.stroke();
  // upper arc from 200deg to 340deg? Use 180 -> 360 (upper half)
  const a0 = Math.PI, a1 = Math.PI * 2;
  for (const z of zones) {
    c.strokeStyle = z.color;
    c.lineWidth = 5;
    c.beginPath();
    c.arc(cx, cy, R, a0 + (a1 - a0) * z.from, a0 + (a1 - a0) * z.to);
    c.stroke();
  }
  c.strokeStyle = "rgba(220,235,245,0.6)";
  c.lineWidth = 1;
  for (let i = 0; i <= 8; i++) {
    const a = a0 + (a1 - a0) * (i / 8);
    const r1 = R - 7, r2 = i % 2 === 0 ? R - 14 : R - 11;
    c.beginPath(); c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); c.stroke();
  }
  const f = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const a = a0 + (a1 - a0) * f;
  c.strokeStyle = "#ff7a2f";
  c.lineWidth = 2;
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * (R - 12), cy + Math.sin(a) * (R - 12)); c.stroke();
  c.fillStyle = "#dcebf5";
  c.beginPath(); c.arc(cx, cy, 3, 0, Math.PI * 2); c.fill();
  c.font = "bold 12px monospace";
  c.textAlign = "center";
  c.fillStyle = "#dcebf5";
  c.fillText(value + unit, cx, cy + 12);
  c.font = "8px monospace";
  c.fillStyle = "#8fb0c6";
  c.fillText(label, cx, 12);
  c.textAlign = "left";
  c.fillText(String(min), cx - R - 2, cy + 12);
  c.textAlign = "right";
  c.fillText(String(max), cx + R + 2, cy + 12);
}

function renderGauges() {
  const g = ui.game;
  const lv = g.level;
  const tickIdx = Math.min(g.tick, lv.ticks - 1);
  const coldestAmb = Math.min(...lv.domes.map(([c]) => ambientAt(lv, tickIdx, c)));
  drawGauge("gauge-baro", "BAROMETER · FRONT", Math.round(coldestAmb), -80, -10, "°", [
    { from: 0, to: 0.5, color: "#1d6fa8" },
    { from: 0.5, to: 0.72, color: "#38bdf8" },
    { from: 0.72, to: 1, color: "#8fb0c6" }
  ]);
  drawGauge("gauge-boiler", "BOILER PRESSURE", Math.round(g.pressure), 0, Math.max(lv.pressure, 10), "", [
    { from: 0, to: 0.2, color: "#38bdf8" },
    { from: 0.2, to: 0.5, color: "#ffb27a" },
    { from: 0.5, to: 1, color: "#ff7a2f" }
  ]);
}

function renderLeft() {
  const list = $("map-list");
  $("daily-panel").hidden = ui.mode !== "daily";
  $("endless-panel").hidden = ui.mode !== "endless";
  list.innerHTML = "";
  if (ui.mode === "campaign") {
    $("left-label").textContent = "POLAR CAMPAIGN";
    let unlockedUpTo = 1;
    for (const m of CAMPAIGN) if (starsFor("polar-" + m.id) > 0) unlockedUpTo = Math.max(unlockedUpTo, m.id + 1);
    for (const m of CAMPAIGN) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      const locked = m.id > unlockedUpTo;
      b.className = (m.id === ui.levelId ? "current " : "") + (locked ? "locked" : "");
      const st = starsFor("polar-" + m.id);
      b.innerHTML = '<span class="num">' + String(m.id).padStart(2, "0") + '</span><span class="nm">' + m.name + '</span><span class="st">' + (locked ? "LOCK" : "★".repeat(st) + "☆".repeat(3 - st)) + "</span>";
      b.addEventListener("click", () => { if (locked) return; ui.levelId = m.id; loadLevel(); });
      li.appendChild(b);
      list.appendChild(li);
    }
  } else if (ui.mode === "daily") {
    $("left-label").textContent = "DAILY BLIZZARD";
    $("daily-date").textContent = ui.dateKey + " UTC";
    const streak = ui.progress && ui.progress.streak != null ? ui.progress.streak : (ui.progress && ui.progress.daily && ui.progress.daily.streak) || 0;
    $("daily-streak").textContent = "STREAK " + streak;
  } else {
    $("left-label").textContent = "ENDLESS WHITEOUT";
    $("endless-round").textContent = "WHITEOUT " + String(ui.round).padStart(2, "0");
    const board = ui.progress && Array.isArray(ui.progress.leaderboard) ? ui.progress.leaderboard : [];
    $("endless-best").textContent = "BEST " + (board.length ? board[0].score : 0);
  }
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === ui.mode));
}

function renderRight() {
  const g = ui.game;
  const lv = g.level;
  const counts = pieceCounts(g);
  for (const k of ["pipe", "relay", "battery"]) {
    const left = (lv.budget[k] || 0) - counts[k];
    $("cnt-" + k).textContent = String(left);
    const btn = document.querySelector('.piece[data-tool="' + k + '"]');
    btn.disabled = (lv.budget[k] || 0) === 0;
    btn.classList.toggle("active", ui.tool === k);
  }
  document.querySelector('.piece[data-tool="remove"]').classList.toggle("active", ui.tool === "remove");
  document.querySelectorAll("#boiler button").forEach((b) => b.classList.toggle("active", Number(b.dataset.boiler) === g.boiler));
  const dl = $("dome-list");
  dl.innerHTML = "";
  for (const d of g.domes) {
    const row = document.createElement("div");
    row.className = "dome-row" + (d.temp <= FREEZE_C + 6 ? " cold" : "");
    const pct = Math.max(0, Math.min(100, ((d.temp + 80) / 80) * 100));
    const freezePct = ((FREEZE_C + 80) / 80) * 100;
    const fed = d.supply == null ? "unfed" : "";
    row.innerHTML = '<span>' + d.id + '</span><span class="bar"><i style="width:' + pct + '%"></i><u style="left:' + freezePct + '%"></u></span><span class="tv">' + d.temp.toFixed(1) + "°</span>";
    row.title = d.id + " " + d.temp + "°C " + fed;
    dl.appendChild(row);
  }
  $("btn-advance").disabled = g.status !== "running";
  $("btn-advance").textContent = g.status === "running" ? "ADVANCE FRONT ▸ " + Math.min(g.tick + 1, lv.ticks) + "/" + lv.ticks : g.status === "won" ? "STATION HELD" : "STATION LOST";
  renderGauges();
}

function renderMeta() {
  const g = ui.game;
  const lv = g.level;
  $("station-kicker").textContent = lv.station;
  $("map-name").textContent = lv.name;
  $("map-brief").textContent = lv.brief;
  const ft = $("front-track");
  ft.innerHTML = "";
  for (let i = 0; i < lv.ticks; i++) {
    const el = document.createElement("i");
    if (i < g.tick) el.className = "done";
    else if (i === g.tick) el.className = "now";
    ft.appendChild(el);
  }
}

function showBanner() {
  const g = ui.game;
  const s = scoreGame(g);
  const b = $("banner");
  b.hidden = false;
  b.className = "banner " + g.status;
  const nextLabel = ui.mode === "campaign" && g.status === "won" && ui.levelId < CAMPAIGN.length ? "NEXT MAP ▸" : ui.mode === "endless" && g.status === "won" ? "NEXT WHITEOUT ▸" : "RETRY";
  b.innerHTML = "<h3>" + (g.status === "won" ? "STATION HELD" : "STATION FROZEN") + "</h3>" +
    "<p>" + "★".repeat(s.stars) + "☆".repeat(3 - s.stars) + " · SCORE " + s.score + "</p>" +
    "<p>Coldest dome " + s.coldest + "°C · fuel left " + Math.round(g.pressure) + "</p>" +
    '<button type="button" class="primary" id="btn-next">' + nextLabel + "</button>";
  $("btn-next").addEventListener("click", () => {
    if (ui.mode === "campaign" && g.status === "won" && ui.levelId < CAMPAIGN.length) ui.levelId++;
    else if (ui.mode === "endless" && g.status === "won") ui.round++;
    loadLevel();
  });
}

function renderAll() {
  renderMeta();
  renderLeft();
  renderRight();
  draw();
}

// ---------------------------------------------------------------- input
function cellFromEvent(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = ev.clientX - rect.left;
  const y = ev.clientY - rect.top;
  const c = Math.floor((x - view.ox) / view.cell);
  const r = Math.floor((y - view.oy) / view.cell);
  const lv = ui.game.level;
  if (c < 0 || r < 0 || c >= lv.cols || r >= lv.rows) return null;
  return { c, r };
}

canvas.addEventListener("pointerdown", (ev) => {
  audio.unlock();
  const cell = cellFromEvent(ev);
  if (!cell) return;
  placeAt(cell.c, cell.r);
});
canvas.addEventListener("pointermove", (ev) => {
  const cell = cellFromEvent(ev);
  const prev = ui.hover;
  ui.hover = cell;
  if ((prev && cell && (prev.c !== cell.c || prev.r !== cell.r)) || (!prev !== !cell)) {
    if (cell) {
      const g = ui.game;
      const t = terrainAt(g.level, cell.c, cell.r);
      const p = g.placements[key(cell.c, cell.r)];
      const temp = g.temps[key(cell.c, cell.r)];
      const w = frontWeight(g.level, Math.min(g.tick, g.level.ticks - 1), cell.c);
      setReadout(String.fromCharCode(65 + cell.c) + (cell.r + 1) + " · " + (p ? PIECE[p].label : t) + " · shelf " + temp.toFixed(1) + "°C" + (w > 0.3 ? " · in blizzard front" : ""));
    }
    draw();
  }
});
canvas.addEventListener("pointerleave", () => { ui.hover = null; draw(); });

document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => {
  ui.mode = b.dataset.mode;
  loadLevel();
}));
document.querySelectorAll(".piece").forEach((b) => b.addEventListener("click", () => {
  if (b.disabled) return;
  ui.tool = b.dataset.tool;
  audio.play("hardware-click");
  renderRight();
}));
document.querySelectorAll("#boiler button").forEach((b) => b.addEventListener("click", () => setBoiler(Number(b.dataset.boiler))));
$("btn-advance").addEventListener("click", advanceFront);
$("btn-reset").addEventListener("click", resetLevel);
$("btn-hint").addEventListener("click", surveyHint);
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
  if (m) sfx.stopWind(); else sfx.startWind();
});
$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); setReadout("Blizzard card copied."); } catch { setReadout("Copy unavailable — select the card text."); }
});
window.addEventListener("keydown", (ev) => {
  if (ev.key === " ") { ev.preventDefault(); advanceFront(); }
  if (ev.key === "1") { ui.tool = "pipe"; renderRight(); }
  if (ev.key === "2") { ui.tool = "relay"; renderRight(); }
  if (ev.key === "3") { ui.tool = "battery"; renderRight(); }
  if (ev.key === "Backspace") { ui.tool = "remove"; renderRight(); }
});
window.addEventListener("resize", () => draw());

function loop() {
  draw();
  requestAnimationFrame(loop);
}

window.__FORGE_SMOKE__ = async () => {
  if (!ui.game) return { ok: false };
  return { ok: true, mode: ui.mode, map: ui.game.level.name, domes: ui.game.domes.length, tick: ui.game.tick };
};

window.__SUBZERO__ = {
  ui,
  loadLevel,
  placeAt,
  advanceFront,
  setBoiler,
  surveyHint,
  applySolution() {
    const sol = findSolution(ui.game.level, { limit: 6000 });
    if (!sol) return false;
    for (const [k, kind] of Object.entries(sol.placements)) {
      const [c, r] = k.split(",").map(Number);
      act({ t: "place", c, r, k: kind });
    }
    renderAll();
    return true;
  }
};

await loadProgress();
loadLevel();
$("btn-mute").textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
requestAnimationFrame(loop);
void advance;
void BOILER;

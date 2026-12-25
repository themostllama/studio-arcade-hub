import {
  CAMPAIGN,
  DIRS,
  analyze,
  applyTurn,
  buildDailyShareCard,
  getCampaignBoard,
  getDailyBoard,
  getEndlessBoard,
  scoreRun,
  turnsToSolve,
  streakCount,
  utcDateKey
} from "./shared/hexroute.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("reactor");
const ctx = canvas.getContext("2d");

const state = {
  mode: "campaign",
  levelId: 1,
  date: utcDateKey(),
  round: 1,
  seed: "core",
  board: null,
  rots: [],
  history: [],
  turns: 0,
  solved: false,
  revision: 0,
  progress: null,
  startedAt: performance.now(),
  anim: null,
  hintTile: -1,
  hintUntil: 0,
  shareText: "",
  endlessBest: Number(localStorage.getItem("hexroute_endless_best") || 0)
};

// ---------------- Procedural Web Audio ----------------
const sound = {
  ctx: null,
  master: null,
  muted: localStorage.getItem("hexroute_muted") === "1",
  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  },
  unlock() {
    const c = this.ensure();
    if (c && c.state === "suspended") c.resume().catch(() => {});
  },
  setMuted(m) {
    this.muted = m;
    localStorage.setItem("hexroute_muted", m ? "1" : "0");
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.01);
  },
  noiseBuffer(c, seconds) {
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  },
  // Heavy magnetic hex-turn click: low thunk + metallic detent + filtered noise snap.
  click(dir = 1) {
    const c = this.ensure();
    if (!c || this.muted) return;
    const t = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(dir > 0 ? 150 : 120, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.09);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    osc.connect(g).connect(this.master);
    osc.start(t); osc.stop(t + 0.15);

    const metal = c.createOscillator();
    const mg = c.createGain();
    metal.type = "square";
    metal.frequency.setValueAtTime(dir > 0 ? 880 : 740, t);
    metal.frequency.exponentialRampToValueAtTime(420, t + 0.05);
    mg.gain.setValueAtTime(0.0001, t);
    mg.gain.exponentialRampToValueAtTime(0.12, t + 0.002);
    mg.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    metal.connect(mg).connect(this.master);
    metal.start(t); metal.stop(t + 0.07);

    const n = c.createBufferSource();
    n.buffer = this.noiseBuffer(c, 0.05);
    const bp = c.createBiquadFilter();
    bp.type = "bandpass"; bp.frequency.value = 2400; bp.Q.value = 1.2;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.35, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    n.connect(bp).connect(ng).connect(this.master);
    n.start(t);
  },
  sealTick() {
    const c = this.ensure();
    if (!c || this.muted) return;
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(1320, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.2);
  },
  // Reactor power-up chord: rising hum into a stacked cyan chord.
  powerUp() {
    const c = this.ensure();
    if (!c || this.muted) return;
    const t = c.currentTime;
    const hum = c.createOscillator();
    const hg = c.createGain();
    hum.type = "sawtooth";
    hum.frequency.setValueAtTime(40, t);
    hum.frequency.exponentialRampToValueAtTime(110, t + 0.7);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.setValueAtTime(200, t); lp.frequency.exponentialRampToValueAtTime(1800, t + 0.8);
    hg.gain.setValueAtTime(0.0001, t);
    hg.gain.exponentialRampToValueAtTime(0.25, t + 0.3);
    hg.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    hum.connect(lp).connect(hg).connect(this.master);
    hum.start(t); hum.stop(t + 1.7);
    const chord = [220, 277.18, 329.63, 440, 554.37, 659.25];
    chord.forEach((f, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      const s = t + 0.45 + i * 0.07;
      o.type = i % 2 ? "triangle" : "sine";
      o.frequency.setValueAtTime(f, s);
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.16, s + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 1.4);
      o.connect(g).connect(this.master);
      o.start(s); o.stop(s + 1.5);
    });
  }
};
window.addEventListener("pointerdown", () => sound.unlock(), { once: true });

// ---------------- Board loading ----------------
function loadBoard() {
  let b;
  if (state.mode === "daily") b = getDailyBoard(state.date);
  else if (state.mode === "endless") b = getEndlessBoard(state.round, state.seed);
  else b = getCampaignBoard(state.levelId);
  state.board = b;
  state.rots = b.start.slice();
  state.history = [];
  state.turns = 0;
  state.solved = false;
  state.startedAt = performance.now();
  state.hintTile = -1;
  $("banner").hidden = true;
  $("btn-next-round").hidden = true;
  updateMeta();
  updateHud();
  renderLevels();
  fitCanvas();
  render();
}

function updateMeta() {
  const b = state.board;
  if (state.mode === "campaign") $("core-kicker").textContent = "CORE " + String(b.id).padStart(2, "0") + " \u00B7 RADIUS " + b.radius;
  else if (state.mode === "daily") $("core-kicker").textContent = "DAILY REACTOR \u00B7 " + b.date;
  else $("core-kicker").textContent = "ENDLESS \u00B7 CORE " + b.round + " \u00B7 RADIUS " + b.radius;
  $("core-name").textContent = b.name;
  $("core-brief").textContent = b.brief;
  $("daily-date").textContent = state.date + " UTC";
  $("endless-round").textContent = "CORE " + state.round;
  $("endless-best").textContent = "BEST CORE " + state.endlessBest;
  const streak = state.progress ? streakCount(state.progress.streak) : 0;
  $("daily-streak").textContent = "STREAK " + (streak || 0);
  $("revision-pill").textContent = "REV " + state.revision;
}

function bestFor(key) {
  const lv = state.progress && state.progress.levels ? state.progress.levels.find((l) => l.levelId === key) : null;
  return lv || null;
}

function renderLevels() {
  const ol = $("level-list");
  ol.innerHTML = "";
  for (const c of CAMPAIGN) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    const lv = bestFor("campaign:" + c.id);
    const stars = lv ? "\u2605".repeat(lv.stars) + "\u2606".repeat(3 - lv.stars) : "\u2606\u2606\u2606";
    btn.innerHTML = '<span class="num">' + String(c.id).padStart(2, "0") + '</span><span>' + c.name + '</span><span class="stars">' + stars + "</span>";
    if (state.mode === "campaign" && c.id === state.levelId) btn.classList.add("active");
    btn.addEventListener("click", () => { state.levelId = c.id; loadBoard(); });
    li.appendChild(btn);
    ol.appendChild(li);
  }
}

function updateHud() {
  const b = state.board;
  const a = analyze(b, state.rots);
  $("stat-turns").textContent = state.turns;
  $("stat-par").textContent = b.par;
  $("stat-sealed").textContent = a.sealedPorts + "/" + a.totalPorts;
  $("stat-open").textContent = a.openPorts;
  $("stat-energized").textContent = a.energizedCount + "/" + b.cells.length;
  $("stat-loops").textContent = b.loops;
  const s = scoreRun(b, state.turns);
  $("stat-stars").textContent = state.solved ? "\u2605".repeat(s.stars) + "\u2606".repeat(3 - s.stars) : "\u2606\u2606\u2606";
  const lv = state.mode === "campaign" ? bestFor(b.key) : null;
  $("stat-best").textContent = lv ? lv.bestScore : "\u2014";
  $("move-readout").textContent = "TURNS " + state.turns + " / PAR " + b.par;
  const pct = Math.round((a.sealedPorts / Math.max(1, a.totalPorts)) * 100);
  $("gauge-fill").style.width = "calc(" + pct + "% - 4px)";
  $("gauge-text").textContent = "SEAL " + pct + "% \u00B7 POWER " + Math.round((a.energizedCount / b.cells.length) * 100) + "%";
  $("seal-line").textContent = a.solved ? "REACTOR CORE ENERGIZED" : a.openPorts + " OPEN PORT" + (a.openPorts === 1 ? "" : "S") + " \u00B7 " + (b.cells.length - a.energizedCount) + " HEX OFFLINE";
  $("btn-undo").disabled = state.history.length === 0;
  return a;
}

// ---------------- Rendering ----------------
const SQRT3 = Math.sqrt(3);
function hexPixel(q, r, size) {
  return [size * SQRT3 * (q + r / 2), size * 1.5 * r];
}
// Direction angles (screen coords, y down): E, SE, SW, W, NW, NE.
const DIR_ANGLE = [0, 60, 120, 180, 240, 300].map((d) => (d * Math.PI) / 180);

let view = { size: 40, cx: 0, cy: 0, dpr: 1 };

function fitCanvas() {
  const wrap = canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  const mobile = window.innerWidth <= 760;
  const w = mobile ? 372 : Math.max(200, Math.floor(rect.width));
  const h = mobile ? 372 : Math.max(200, Math.floor(rect.height));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  view.dpr = dpr;
  const radius = state.board ? state.board.radius : 2;
  const size = Math.min(w / (SQRT3 * (2 * radius + 1) + 0.9), h / (1.5 * (2 * radius + 1) + 1.2)) * 0.96;
  view.size = size;
  view.cx = w / 2;
  view.cy = h / 2;
}

function hexPath(x, y, size, rotDeg = 0) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i - 30 + rotDeg);
    const px = x + size * Math.cos(ang);
    const py = y + size * Math.sin(ang);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawBackground(w, h) {
  const g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, Math.max(w, h) * 0.7);
  g.addColorStop(0, "#132530");
  g.addColorStop(1, "#070e13");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // hull plate seams and rivets
  ctx.strokeStyle = "rgba(159,179,200,0.08)";
  ctx.lineWidth = 1;
  const step = 64;
  for (let x = step; x < w; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = step; y < h; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  ctx.fillStyle = "rgba(159,179,200,0.28)";
  for (let x = step; x < w; x += step) for (let y = step; y < h; y += step) {
    ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
  }
  // outer panel frame
  ctx.strokeStyle = "rgba(159,179,200,0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.strokeStyle = "rgba(212,162,76,0.25)";
  ctx.lineWidth = 1;
  ctx.strokeRect(11, 11, w - 22, h - 22);
}

function render() {
  const b = state.board;
  if (!b) return;
  const w = canvas.width / view.dpr, h = canvas.height / view.dpr;
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  drawBackground(w, h);
  const a = analyze(b, state.rots);
  const size = view.size;
  const now = performance.now();

  // backing plate under the honeycomb
  const plateR = size * (1.5 * b.radius + 1) + size * 0.55;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i - 30);
    const px = view.cx + plateR * Math.cos(ang) * 1.0;
    const py = view.cy + plateR * Math.sin(ang) * 1.0;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = "#0a151c";
  ctx.fill();
  ctx.strokeStyle = "rgba(159,179,200,0.4)";
  ctx.lineWidth = 2;
  ctx.stroke();

  b.cells.forEach((c, i) => {
    const [px, py] = hexPixel(c.q, c.r, size);
    const x = view.cx + px, y = view.cy + py;
    let extra = 0;
    if (state.anim && state.anim.i === i) {
      const t = Math.min(1, (now - state.anim.t0) / 140);
      const e = 1 - Math.pow(1 - t, 3);
      extra = -state.anim.dir * (1 - e) * 60;
    }
    const energized = a.energized[i];
    // tile plate
    hexPath(x, y, size * 0.94);
    const tg = ctx.createLinearGradient(x - size, y - size, x + size, y + size);
    if (energized) { tg.addColorStop(0, "#1b3a47"); tg.addColorStop(1, "#0f242e"); }
    else { tg.addColorStop(0, "#22343f"); tg.addColorStop(1, "#14222b"); }
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.lineWidth = energized ? 1.6 : 1.2;
    ctx.strokeStyle = energized ? "rgba(56,232,255,0.75)" : "rgba(159,179,200,0.55)";
    ctx.stroke();
    hexPath(x, y, size * 0.84);
    ctx.strokeStyle = "rgba(159,179,200,0.12)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // corner bolts
    ctx.fillStyle = "rgba(159,179,200,0.45)";
    for (let k = 0; k < 6; k++) {
      const ang = (Math.PI / 180) * (60 * k - 30);
      ctx.beginPath();
      ctx.arc(x + size * 0.89 * Math.cos(ang), y + size * 0.89 * Math.sin(ang), Math.max(1, size * 0.035), 0, Math.PI * 2);
      ctx.fill();
    }

    if (state.hintTile === i && now < state.hintUntil) {
      hexPath(x, y, size * 0.94);
      ctx.strokeStyle = "#d4a24c";
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // conduits
    const mask = a.masks[i];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((extra * Math.PI) / 180);
    const reach = size * 0.94 * (SQRT3 / 2);
    for (let d = 0; d < 6; d++) {
      if (!(mask & (1 << d))) continue;
      const ang = DIR_ANGLE[d];
      const ex = Math.cos(ang) * reach, ey = Math.sin(ang) * reach;
      const sealed = a.sealed[i][d];
      const lit = sealed && energized;
      // channel groove
      ctx.lineCap = "butt";
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.lineWidth = size * 0.24;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ex, ey); ctx.stroke();
      // conduit
      ctx.strokeStyle = lit ? "#38e8ff" : sealed ? "#9fb3c8" : "#6f8396";
      ctx.lineWidth = size * 0.13;
      if (lit) { ctx.shadowColor = "#38e8ff"; ctx.shadowBlur = size * 0.35; }
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.shadowBlur = 0;
      if (!sealed) {
        // open port: brass coupling collar at the edge
        ctx.fillStyle = "#d4a24c";
        ctx.beginPath();
        ctx.arc(ex * 0.9, ey * 0.9, size * 0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#5a431c";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    // hub
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.15, 0, Math.PI * 2);
    ctx.fillStyle = energized ? "#38e8ff" : "#9fb3c8";
    if (energized) { ctx.shadowColor = "#38e8ff"; ctx.shadowBlur = size * 0.3; }
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.restore();

    if (i === b.core) {
      // brass central reactor core
      ctx.beginPath();
      ctx.arc(x, y, size * 0.34, 0, Math.PI * 2);
      const bg = ctx.createRadialGradient(x - size * 0.1, y - size * 0.1, size * 0.05, x, y, size * 0.34);
      bg.addColorStop(0, "#f1cf86");
      bg.addColorStop(0.6, "#d4a24c");
      bg.addColorStop(1, "#7d5c24");
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#3d2c10";
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, size * 0.2, 0, Math.PI * 2);
      ctx.strokeStyle = a.solved ? "#eaffff" : "#38e8ff";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, size * 0.08, 0, Math.PI * 2);
      ctx.fillStyle = a.energizedCount > 1 || a.solved ? "#38e8ff" : "#0b141a";
      ctx.fill();
    }
  });

  if (state.anim && now - state.anim.t0 < 150) requestAnimationFrame(render);
  else if (state.hintTile >= 0 && now < state.hintUntil) requestAnimationFrame(render);
  else if (state.anim) state.anim = null;
}

function tileAt(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const x = clientX - rect.left - view.cx;
  const y = clientY - rect.top - view.cy;
  const size = view.size;
  // pixel -> axial (pointy top)
  const q = ((SQRT3 / 3) * x - (1 / 3) * y) / size;
  const r = ((2 / 3) * y) / size;
  // cube round
  let cx = q, cz = r, cy = -cx - cz;
  let rx = Math.round(cx), ry = Math.round(cy), rz = Math.round(cz);
  const dx = Math.abs(rx - cx), dy = Math.abs(ry - cy), dz = Math.abs(rz - cz);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy > dz) ry = -rx - rz;
  else rz = -rx - ry;
  return state.board.cells.findIndex((c) => c.q === rx && c.r === rz);
}

function turn(i, dir) {
  if (state.solved || i < 0) return;
  const before = analyze(state.board, state.rots);
  state.rots = applyTurn(state.rots, { i, dir });
  state.history.push({ i, dir });
  state.turns++;
  state.anim = { i, dir, t0: performance.now() };
  state.hintTile = -1;
  sound.click(dir);
  const a = updateHud();
  if (a.solved) {
    onSolved(a);
  } else {
    if (a.sealedPorts > before.sealedPorts) sound.sealTick();
    $("status-line").textContent = "HEX " + String(i + 1).padStart(2, "0") + " TURNED " + (dir > 0 ? "CLOCKWISE" : "COUNTER-CLOCKWISE");
  }
  render();
}

async function postJson(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function onSolved() {
  state.solved = true;
  sound.powerUp();
  const b = state.board;
  const scoring = scoreRun(b, state.turns);
  const timeMs = Math.round(performance.now() - state.startedAt);
  let share = state.mode === "daily" ? buildDailyShareCard(state.date, b, state.turns, state.progress ? streakCount(state.progress.streak) : 0) : "";
  try {
    const { res, data } = await postJson("/api/solve", {
      expectedRevision: state.revision,
      mode: state.mode,
      coreId: state.levelId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      turns: state.history,
      timeMs
    });
    if (res.ok && data.authoritative) {
      state.revision = data.revision;
      if (data.state) state.progress = data.state;
      if (data.shareCard) share = data.shareCard;
    } else if (res.status === 409 && data.currentRevision !== undefined) {
      state.revision = data.currentRevision;
    }
  } catch {}
  if (state.mode === "endless" && state.round > state.endlessBest) {
    state.endlessBest = state.round;
    localStorage.setItem("hexroute_endless_best", String(state.endlessBest));
  }
  if (state.mode === "daily") {
    state.shareText = share;
    $("share-card").textContent = share;
  }
  updateMeta();
  updateHud();
  renderLevels();
  $("banner-title").textContent = "CORE ENERGIZED";
  $("banner-stats").textContent = "\u2605".repeat(scoring.stars) + "\u2606".repeat(3 - scoring.stars) + "  \u00B7  " + state.turns + " TURNS \u00B7 PAR " + b.par + "  \u00B7  SCORE " + scoring.score;
  const nextBtn = $("btn-banner-next");
  if (state.mode === "campaign") { nextBtn.hidden = state.levelId >= 8; nextBtn.textContent = "NEXT CORE"; }
  else if (state.mode === "endless") { nextBtn.hidden = false; nextBtn.textContent = "NEXT CORE"; $("btn-next-round").hidden = false; }
  else { nextBtn.hidden = true; }
  $("banner").hidden = false;
  $("status-line").textContent = "ALL PORTS SEALED \u00B7 REACTOR AT FULL POWER";
  render();
}

function nextCore() {
  if (state.mode === "campaign" && state.levelId < 8) state.levelId++;
  else if (state.mode === "endless") state.round++;
  loadBoard();
}

// pointer: tap = CW, long-press = CCW, right-click = CCW
let press = null;
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointerdown", (e) => {
  sound.unlock();
  const i = tileAt(e.clientX, e.clientY);
  press = { i, x: e.clientX, y: e.clientY, t: performance.now(), button: e.button, moved: false };
});
canvas.addEventListener("pointermove", (e) => {
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 12) press.moved = true;
});
canvas.addEventListener("pointerup", (e) => {
  if (!press) return;
  const p = press;
  press = null;
  if (p.moved || p.i < 0) return;
  const long = performance.now() - p.t > 420;
  turn(p.i, p.button === 2 || long ? -1 : 1);
});
canvas.addEventListener("pointercancel", () => { press = null; });

$("btn-undo").addEventListener("click", () => {
  if (!state.history.length || state.solved) return;
  const last = state.history.pop();
  state.rots = applyTurn(state.rots, { i: last.i, dir: -last.dir });
  state.turns = Math.max(0, state.turns - 1);
  state.anim = { i: last.i, dir: -last.dir, t0: performance.now() };
  sound.click(-last.dir);
  updateHud();
  render();
});
$("btn-reset").addEventListener("click", () => loadBoard());
$("btn-hint").addEventListener("click", () => {
  if (state.solved) return;
  const b = state.board;
  let pick = -1;
  for (let i = 0; i < b.cells.length; i++) {
    if (turnsToSolve(b.masks[i], state.rots[i]) !== 0) { pick = i; break; }
  }
  if (pick < 0) return;
  state.hintTile = pick;
  state.hintUntil = performance.now() + 2200;
  const t = turnsToSolve(b.masks[pick], state.rots[pick]);
  $("status-line").textContent = "HINT: BRASS-RINGED HEX NEEDS " + Math.abs(t) + " TURN" + (Math.abs(t) === 1 ? "" : "S") + (t < 0 ? " COUNTER-CLOCKWISE" : " CLOCKWISE");
  render();
});
$("btn-banner-next").addEventListener("click", nextCore);
$("btn-next-round").addEventListener("click", nextCore);
$("btn-mute").addEventListener("click", () => {
  sound.setMuted(!sound.muted);
  $("btn-mute").textContent = sound.muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(sound.muted));
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareText || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
});

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("campaign-panel").hidden = mode !== "campaign";
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  loadBoard();
}
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

window.addEventListener("resize", () => { fitCanvas(); render(); });

async function refreshState() {
  try {
    const res = await fetch("/api/state");
    if (res.ok) {
      const data = await res.json();
      if (typeof data.revision === "number") state.revision = data.revision;
      state.progress = data;
    }
  } catch {}
}

async function boot() {
  await refreshState();
  if (sound.muted) {
    $("btn-mute").textContent = "SOUND OFF";
    $("btn-mute").setAttribute("aria-pressed", "true");
  }
  setMode("campaign");
}

window.__HEXROUTE__ = {
  state,
  loadBoard,
  setMode,
  turn,
  solveWithSolution() {
    for (const t of state.board.solution) {
      state.rots = applyTurn(state.rots, t);
      state.history.push(t);
      state.turns++;
    }
    const a = updateHud();
    if (a.solved) onSolved();
    render();
  },
  applySolutionSteps(n) {
    const sol = state.board.solution.slice(0, n);
    for (const t of sol) {
      state.rots = applyTurn(state.rots, t);
      state.history.push(t);
      state.turns++;
    }
    updateHud();
    render();
  },
  analyze: () => analyze(state.board, state.rots)
};

boot();

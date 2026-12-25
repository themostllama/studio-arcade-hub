import { createAudioEngine } from "./vendor/audio.mjs";
import {
  CAMPAIGN,
  DIR_NAME,
  DX,
  DY,
  SIZE,
  buildShareCard,
  getCampaignBlueprint,
  getDailyBlueprint,
  getEndlessBlueprint,
  sanitizePlacements,
  scoreRun,
  simulate,
  utcDateKey
} from "./shared/factory.mjs";

const audio = createAudioEngine({ storageKey: "forgeline_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const TOOLS = [
  { type: "conveyor", label: "BELT", sub: "Directional" },
  { type: "splitter", label: "SPLIT", sub: "Alternating" },
  { type: "stamper", label: "STAMP", sub: "Raw → plate" },
  { type: "heater", label: "HEAT", sub: "Plate → temper" },
  { type: "welder", label: "WELD", sub: "Pair → assembly" }
];

const ui = {
  mode: "campaign",
  levelId: 1,
  round: 1,
  date: utcDateKey(),
  bp: null,
  placements: [],
  tool: "conveyor",
  dir: 1,
  erase: false,
  revision: 0,
  progress: {},
  running: false,
  frame: 0,
  anim: 0,
  result: null,
  history: [],
  events: [],
  share: "",
  status: "Idle. Place tooling, then run the line.",
  timer: null,
  hum: null
};

const canvas = document.getElementById("deck");
const ctx = canvas.getContext("2d");

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

function localBlueprint() {
  if (ui.mode === "daily") return getDailyBlueprint(ui.date);
  if (ui.mode === "endless") return getEndlessBlueprint(ui.round, "quota");
  return getCampaignBlueprint(ui.levelId);
}

function cellAt(x, y) {
  return ui.placements.find((p) => p.x === x && p.y === y) || null;
}

function fixedKind(bp, x, y) {
  if (bp.inputs.some((p) => p.x === x && p.y === y)) return "input";
  if (bp.outputs.some((p) => p.x === x && p.y === y)) return "output";
  if ((bp.blocks || []).some((p) => p.x === x && p.y === y)) return "block";
  return "floor";
}

function stopRun() {
  ui.running = false;
  if (ui.timer) { clearTimeout(ui.timer); ui.timer = null; }
  stopHum();
}

function loadBlueprint(keepPlacements = false) {
  stopRun();
  ui.bp = localBlueprint();
  if (!keepPlacements) ui.placements = [];
  ui.frame = 0;
  ui.anim = 0;
  ui.result = null;
  ui.history = [];
  ui.events = [];
  ui.status = "Idle. Place tooling, then run the line.";
  document.getElementById("banner").hidden = true;
  renderAll();
}

function renderTools() {
  const host = document.getElementById("tools");
  host.innerHTML = "";
  for (const t of TOOLS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tool-btn" + (!ui.erase && ui.tool === t.type ? " active" : "");
    b.innerHTML = "<b>" + t.label + "</b><small>" + t.sub + "</small>";
    b.addEventListener("click", () => {
      ui.tool = t.type;
      ui.erase = false;
      audio.play("hardware-click");
      renderTools();
    });
    host.appendChild(b);
  }
  document.getElementById("facing-readout").textContent = DIR_NAME[ui.dir];
  document.getElementById("btn-erase").classList.toggle("active", ui.erase);
}

function starText(n) {
  return "★".repeat(n) + "☆".repeat(Math.max(0, 3 - n));
}

function renderLists() {
  const list = document.getElementById("blueprint-list");
  list.innerHTML = "";
  for (const b of CAMPAIGN) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = b.id === ui.levelId && ui.mode === "campaign" ? "active" : "";
    const stars = ui.progress["campaign:" + b.id] || 0;
    btn.innerHTML = "<span>" + String(b.id).padStart(2, "0") + " " + b.name + "</span><span class='stars'>" + starText(stars) + "</span>";
    btn.addEventListener("click", () => {
      ui.mode = "campaign";
      ui.levelId = b.id;
      setModeButtons();
      loadBlueprint();
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
  document.getElementById("campaign-panel").hidden = ui.mode !== "campaign";
  document.getElementById("daily-panel").hidden = ui.mode !== "daily";
  document.getElementById("endless-panel").hidden = ui.mode !== "endless";
  document.getElementById("daily-date").textContent = ui.date + " UTC";
  document.getElementById("endless-round").textContent = "QUOTA " + String(ui.round).padStart(2, "0");
}

function setModeButtons() {
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === ui.mode));
}

function currentSnapshot() {
  if (ui.history.length) return ui.history[Math.min(ui.frame, ui.history.length - 1)];
  return { cycle: 0, items: [], delivered: 0, scrap: 0, buffers: [] };
}

function renderStats() {
  const bp = ui.bp;
  const snap = currentSnapshot();
  const tiles = ui.placements.length;
  document.getElementById("bp-kicker").textContent =
    ui.mode === "daily" ? "DAILY ORDER · " + ui.date :
    ui.mode === "endless" ? "ENDLESS · QUOTA " + String(ui.round).padStart(2, "0") :
    "BLUEPRINT " + String(bp.id).padStart(2, "0") + " · " + bp.teaches.toUpperCase();
  document.getElementById("bp-name").textContent = bp.name;
  document.getElementById("bp-brief").textContent = bp.brief;
  document.getElementById("stat-target").textContent = bp.target.toUpperCase();
  document.getElementById("stat-quota").textContent = snap.delivered + " / " + bp.quota;
  document.getElementById("stat-tiles").textContent = tiles + " / " + bp.parTiles;
  document.getElementById("stat-cycles").textContent = snap.cycle + " / " + bp.parCycles;
  document.getElementById("stat-scrap").textContent = String(snap.scrap);
  const scoring = ui.result ? scoreRun(bp, ui.result) : { stars: 0 };
  document.getElementById("stat-stars").textContent = starText(scoring.stars || 0);
  document.getElementById("led-cycle").textContent = String(snap.cycle).padStart(2, "0");
  document.getElementById("status-line").textContent = ui.status;
  document.getElementById("revision-pill").textContent = "REV " + ui.revision;
  const recipe = document.getElementById("recipe");
  const steps = bp.target === "plate"
    ? ["Raw alloy enters from the input port", "Hydraulic stamper presses plate", "Plate reaches the output chute"]
    : bp.target === "tempered"
      ? ["Raw alloy enters from the input port", "Stamper presses plate", "Heat-treater tempers the plate", "Tempered plate reaches the chute"]
      : ["Split raw alloy into two branches", "Stamp and heat-treat each branch", "Welder joins two tempered plates", "Welded assembly reaches the chute"];
  recipe.innerHTML = steps.map((s) => "<li>" + s + "</li>").join("");
  const mute = document.getElementById("btn-mute");
  mute.textContent = audio.isMuted() ? "SOUND OFF" : "SOUND ON";
  mute.setAttribute("aria-pressed", audio.isMuted() ? "true" : "false");
  if (ui.share) document.getElementById("share-card").textContent = ui.share;
}

function renderAll() {
  renderTools();
  renderLists();
  renderStats();
  draw();
}

// ---------- drawing ----------

function screw(x, y) {
  ctx.fillStyle = "#8d969e";
  ctx.beginPath();
  ctx.arc(x, y, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#3a4148";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - 1.4, y);
  ctx.lineTo(x + 1.4, y);
  ctx.stroke();
}

function arrow(cx, cy, dir, color, len) {
  const ang = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][dir];
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(len, 0);
  ctx.lineTo(-len * 0.45, -len * 0.55);
  ctx.lineTo(-len * 0.45, len * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawBelt(x, y, s, dir) {
  ctx.fillStyle = "#9aa3ab";
  ctx.fillRect(x + 6, y + 6, s - 12, s - 12);
  ctx.fillStyle = "#b8c0c8";
  ctx.fillRect(x + 10, y + 10, s - 20, s - 20);
  ctx.strokeStyle = "#6e787f";
  ctx.lineWidth = 2;
  const horiz = dir === 1 || dir === 3;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    if (horiz) {
      const yy = y + 16 + i * ((s - 32) / 3);
      ctx.moveTo(x + 12, yy);
      ctx.lineTo(x + s - 12, yy);
    } else {
      const xx = x + 16 + i * ((s - 32) / 3);
      ctx.moveTo(xx, y + 12);
      ctx.lineTo(xx, y + s - 12);
    }
    ctx.stroke();
  }
  arrow(x + s / 2, y + s / 2, dir, "#ff6200", s * 0.16);
}

function drawMachine(x, y, s, tile) {
  if (tile.type === "conveyor") { drawBelt(x, y, s, tile.dir); return; }
  ctx.fillStyle = "#2a2f34";
  ctx.fillRect(x + 7, y + 7, s - 14, s - 14);
  ctx.strokeStyle = "#b8c0c8";
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 7, y + 7, s - 14, s - 14);
  if (tile.type === "splitter") {
    ctx.strokeStyle = "#b8c0c8";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x + s / 2, y + s / 2);
    const left = (tile.dir + 3) % 4;
    const right = (tile.dir + 1) % 4;
    ctx.lineTo(x + s / 2 + DX[left] * s * 0.32, y + s / 2 + DY[left] * s * 0.32);
    ctx.moveTo(x + s / 2, y + s / 2);
    ctx.lineTo(x + s / 2 + DX[right] * s * 0.32, y + s / 2 + DY[right] * s * 0.32);
    ctx.stroke();
    arrow(x + s / 2 + DX[left] * s * 0.28, y + s / 2 + DY[left] * s * 0.28, left, "#ff6200", s * 0.1);
    arrow(x + s / 2 + DX[right] * s * 0.28, y + s / 2 + DY[right] * s * 0.28, right, "#ff6200", s * 0.1);
    ctx.fillStyle = "#b8c0c8";
    ctx.font = "600 11px Helvetica, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("SPLIT", x + s / 2, y + s - 12);
  } else if (tile.type === "stamper") {
    ctx.fillStyle = "#ff6200";
    ctx.fillRect(x + s * 0.28, y + s * 0.18, s * 0.44, s * 0.22);
    ctx.fillStyle = "#c44c00";
    ctx.fillRect(x + s * 0.42, y + s * 0.40, s * 0.16, s * 0.22);
    ctx.fillStyle = "#b8c0c8";
    ctx.fillRect(x + s * 0.24, y + s * 0.64, s * 0.52, s * 0.1);
    arrow(x + s * 0.78, y + s * 0.78, tile.dir, "#2ee87c", s * 0.08);
  } else if (tile.type === "heater") {
    ctx.strokeStyle = "#ff6200";
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      const yy = y + s * 0.32 + i * s * 0.12;
      ctx.moveTo(x + s * 0.24, yy);
      ctx.bezierCurveTo(x + s * 0.38, yy - 8, x + s * 0.55, yy + 8, x + s * 0.76, yy);
      ctx.stroke();
    }
    arrow(x + s * 0.78, y + s * 0.78, tile.dir, "#2ee87c", s * 0.08);
  } else if (tile.type === "welder") {
    ctx.fillStyle = "#ff6200";
    ctx.fillRect(x + s * 0.18, y + s * 0.28, s * 0.16, s * 0.36);
    ctx.fillRect(x + s * 0.66, y + s * 0.28, s * 0.16, s * 0.36);
    ctx.fillStyle = "#b8c0c8";
    ctx.fillRect(x + s * 0.36, y + s * 0.42, s * 0.28, s * 0.12);
    arrow(x + s / 2, y + s * 0.74, tile.dir, "#2ee87c", s * 0.09);
  }
}

function drawItem(px, py, s, kind) {
  const cx = px + s / 2;
  const cy = py + s / 2;
  const w = s * 0.46;
  const h = s * 0.34;
  ctx.save();
  ctx.lineWidth = Math.max(2, s * 0.025);
  ctx.font = "700 " + Math.max(11, Math.round(s * 0.2)) + "px Helvetica, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (kind === "raw") {
    ctx.fillStyle = "#8a684c";
    ctx.strokeStyle = "#1a120c";
    ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
    ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
    ctx.fillStyle = "#f3e6d8";
    ctx.fillText("R", cx, cy + 1);
  } else if (kind === "plate") {
    ctx.fillStyle = "#e7eef3";
    ctx.strokeStyle = "#1c242b";
    ctx.fillRect(cx - w * 0.58, cy - h * 0.42, w * 1.16, h * 0.84);
    ctx.strokeRect(cx - w * 0.58, cy - h * 0.42, w * 1.16, h * 0.84);
    ctx.fillStyle = "#1c242b";
    ctx.fillText("P", cx, cy + 1);
  } else if (kind === "tempered") {
    ctx.fillStyle = "#d5efe4";
    ctx.strokeStyle = "#146b3e";
    ctx.fillRect(cx - w * 0.58, cy - h * 0.42, w * 1.16, h * 0.84);
    ctx.strokeRect(cx - w * 0.58, cy - h * 0.42, w * 1.16, h * 0.84);
    ctx.fillStyle = "#0d3d24";
    ctx.fillText("T", cx, cy + 1);
  } else {
    ctx.fillStyle = "#ff6200";
    ctx.strokeStyle = "#3a1600";
    ctx.fillRect(cx - w * 0.62, cy - h * 0.55, w * 0.56, h * 1.1);
    ctx.fillRect(cx + w * 0.06, cy - h * 0.55, w * 0.56, h * 1.1);
    ctx.strokeRect(cx - w * 0.62, cy - h * 0.55, w * 0.56, h * 1.1);
    ctx.strokeRect(cx + w * 0.06, cy - h * 0.55, w * 0.56, h * 1.1);
    ctx.fillStyle = "#1a1008";
    ctx.fillText("W", cx, cy + 1);
  }
  ctx.restore();
}

function draw() {
  const bp = ui.bp;
  if (!bp) return;
  const W = canvas.width;
  const pad = 28;
  const s = (W - pad * 2) / SIZE;
  ctx.fillStyle = "#1e2124";
  ctx.fillRect(0, 0, W, W);
  // brushed deck
  ctx.fillStyle = "#2b3036";
  ctx.fillRect(12, 12, W - 24, W - 24);
  ctx.strokeStyle = "#3e464e";
  ctx.lineWidth = 1;
  for (let i = 18; i < W - 18; i += 7) {
    ctx.beginPath();
    ctx.moveTo(16, i);
    ctx.lineTo(W - 16, i + 2);
    ctx.stroke();
  }
  screw(22, 22); screw(W - 22, 22); screw(22, W - 22); screw(W - 22, W - 22);

  const snap = currentSnapshot();
  const next = ui.history[Math.min(ui.frame + 1, Math.max(0, ui.history.length - 1))] || snap;
  const t = ui.anim;

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const px = pad + x * s;
      const py = pad + y * s;
      ctx.fillStyle = "#262b30";
      ctx.fillRect(px + 2, py + 2, s - 4, s - 4);
      ctx.strokeStyle = "#171a1d";
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 2, py + 2, s - 4, s - 4);
      ctx.strokeStyle = "#3c444c";
      ctx.strokeRect(px + 4, py + 4, s - 8, s - 8);
      screw(px + 10, py + 10);
      screw(px + s - 10, py + s - 10);

      const kind = fixedKind(bp, x, y);
      if (kind === "block") {
        ctx.fillStyle = "#1a1d20";
        ctx.fillRect(px + 12, py + 12, s - 24, s - 24);
        ctx.strokeStyle = "#ff6200";
        ctx.lineWidth = 2;
        for (let i = -s; i < s; i += 12) {
          ctx.beginPath();
          ctx.moveTo(px + 14 + i, py + s - 14);
          ctx.lineTo(px + 14 + i + s * 0.4, py + 14);
          ctx.stroke();
        }
        ctx.fillStyle = "#b8c0c8";
        ctx.font = "700 " + Math.max(12, Math.round(s * 0.16)) + "px Helvetica, Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("BLOCK", px + s / 2, py + s / 2 + 4);
      } else if (kind === "input") {
        const inp = bp.inputs.find((p) => p.x === x && p.y === y);
        ctx.fillStyle = "#3a332c";
        ctx.fillRect(px + 14, py + 14, s - 28, s - 28);
        ctx.fillStyle = "#ff6200";
        ctx.fillRect(px + 18, py + s - 28, s - 36, 8);
        ctx.fillStyle = "#e6eaed";
        ctx.font = "700 " + Math.max(14, Math.round(s * 0.22)) + "px Helvetica, Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("IN", px + s / 2, py + s / 2);
        arrow(px + s / 2, py + s / 2 + 16, inp.dir, "#ff6200", s * 0.1);
      } else if (kind === "output") {
        ctx.fillStyle = "#142018";
        ctx.fillRect(px + 14, py + 14, s - 28, s - 28);
        ctx.strokeStyle = "#2ee87c";
        ctx.lineWidth = 3;
        ctx.strokeRect(px + 18, py + 18, s - 36, s - 36);
        ctx.fillStyle = "#2ee87c";
        ctx.font = "700 " + Math.max(14, Math.round(s * 0.22)) + "px Helvetica, Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("OUT", px + s / 2, py + s / 2 + 4);
      } else {
        const tile = cellAt(x, y);
        if (tile) drawMachine(px, py, s, tile);
      }
    }
  }

  // welder buffers
  for (const b of snap.buffers || []) {
    if (!b.held) continue;
    const px = pad + b.x * s;
    const py = pad + b.y * s;
    ctx.fillStyle = "#2ee87c";
    ctx.font = "700 14px ui-monospace, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.fillText("H" + b.held, px + 12, py + s - 14);
  }

  const nextById = new Map((next.items || []).map((it) => [it.id, it]));
  for (const it of snap.items || []) {
    const dest = nextById.get(it.id) || it;
    const ix = it.x + (dest.x - it.x) * t;
    const iy = it.y + (dest.y - it.y) * t;
    drawItem(pad + ix * s, pad + iy * s, s, t > 0.55 ? dest.kind : it.kind);
  }
}

// ---------- audio extras ----------

let actx = null;
function audioCtx() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}

function thump() {
  if (audio.isMuted()) return;
  const c = audioCtx();
  if (!c) return;
  const now = c.currentTime;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(90, now);
  osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.5, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
  osc.connect(g); g.connect(c.destination);
  osc.start(now); osc.stop(now + 0.2);
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * 0.05), c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const noise = c.createBufferSource();
  const ng = c.createGain();
  noise.buffer = buf;
  ng.gain.value = 0.18;
  noise.connect(ng); ng.connect(c.destination);
  noise.start(now);
}

function chime() {
  if (audio.isMuted()) return;
  const c = audioCtx();
  if (!c) return;
  const now = c.currentTime;
  [523.25, 659.25, 783.99].forEach((f, i) => {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = "triangle";
    osc.frequency.value = f;
    g.gain.setValueAtTime(0.0001, now + i * 0.04);
    g.gain.exponentialRampToValueAtTime(0.16, now + i * 0.04 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55 + i * 0.05);
    osc.connect(g); g.connect(c.destination);
    osc.start(now + i * 0.04);
    osc.stop(now + 0.7);
  });
}

function startHum() {
  if (audio.isMuted() || ui.hum) return;
  const c = audioCtx();
  if (!c) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = "sawtooth";
  osc.frequency.value = 72;
  g.gain.value = 0.025;
  const lfo = c.createOscillator();
  const lg = c.createGain();
  lfo.frequency.value = 6;
  lg.gain.value = 8;
  lfo.connect(lg); lg.connect(osc.frequency);
  osc.connect(g); g.connect(c.destination);
  osc.start(); lfo.start();
  ui.hum = { osc, lfo, g };
}
function stopHum() {
  if (!ui.hum) return;
  try { ui.hum.osc.stop(); ui.hum.lfo.stop(); } catch {}
  ui.hum = null;
}

function playCycleEvents(cycleIndex) {
  const row = ui.events.find((e) => e.cycle === cycleIndex);
  if (!row) return;
  let stamped = false;
  let delivered = false;
  for (const ev of row.events) {
    if (ev.type === "stamp" || ev.type === "weld") stamped = true;
    if (ev.type === "deliver") delivered = true;
  }
  if (stamped) thump();
  if (delivered) chime();
}

// ---------- interaction ----------

function pointerCell(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = ((ev.clientX - rect.left) / rect.width) * canvas.width;
  const y = ((ev.clientY - rect.top) / rect.height) * canvas.height;
  const pad = 28;
  const s = (canvas.width - pad * 2) / SIZE;
  const cx = Math.floor((x - pad) / s);
  const cy = Math.floor((y - pad) / s);
  if (cx < 0 || cy < 0 || cx >= SIZE || cy >= SIZE) return null;
  return { x: cx, y: cy };
}

canvas.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  const cell = pointerCell(ev);
  if (!cell) return;
  removeAt(cell.x, cell.y);
});

canvas.addEventListener("pointerdown", (ev) => {
  if (ev.button === 2) return;
  const cell = pointerCell(ev);
  if (!cell) return;
  if (ui.running) return;
  const kind = fixedKind(ui.bp, cell.x, cell.y);
  if (kind !== "floor") return;
  const existing = cellAt(cell.x, cell.y);
  if (ui.erase) {
    removeAt(cell.x, cell.y);
    return;
  }
  if (existing) {
    existing.dir = (existing.dir + 1) % 4;
    audio.play("hardware-click");
  } else {
    ui.placements.push({ x: cell.x, y: cell.y, type: ui.tool, dir: ui.dir });
    audio.play("hardware-click", { step: 2 });
  }
  ui.result = null;
  ui.history = [];
  ui.frame = 0;
  renderAll();
});

function removeAt(x, y) {
  const before = ui.placements.length;
  ui.placements = ui.placements.filter((p) => !(p.x === x && p.y === y));
  if (ui.placements.length !== before) audio.play("hardware-click", { pitchShift: 0.7 });
  ui.result = null;
  ui.history = [];
  ui.frame = 0;
  renderAll();
}

function prepareRun() {
  const placements = sanitizePlacements(ui.bp, ui.placements);
  ui.placements = placements;
  const result = simulate(ui.bp, placements);
  ui.result = result;
  ui.history = result.history;
  ui.events = result.events;
  ui.frame = 0;
  ui.anim = 0;
  return result;
}

function finishRun() {
  stopRun();
  const result = ui.result;
  if (!result) return;
  const scoring = scoreRun(ui.bp, result);
  if (result.solved) {
    ui.status = "Order filled in " + result.cycles + " cycles with " + result.tiles + " tiles. " + starText(scoring.stars);
    const banner = document.getElementById("banner");
    banner.hidden = false;
    banner.textContent = "ORDER FILLED · " + starText(scoring.stars);
    chime();
    submitResult(scoring);
  } else {
    ui.status = "Quota missed: " + result.delivered + "/" + result.quota + " " + ui.bp.target + " after " + result.cycles + " cycles.";
    const banner = document.getElementById("banner");
    banner.hidden = false;
    banner.textContent = "QUOTA MISSED";
  }
  renderAll();
}

async function submitResult(scoring) {
  const path = ui.mode === "daily" ? "./api/daily/complete" : ui.mode === "endless" ? "./api/endless/score" : "./api/campaign/complete";
  const body = {
    expectedRevision: ui.revision,
    mode: ui.mode,
    levelId: ui.levelId,
    date: ui.date,
    dateKey: ui.date,
    round: ui.round,
    seed: "quota",
    placements: ui.placements,
    timeMs: 1000,
    stars: scoring.stars,
    score: scoring.score,
    moves: ui.result.tiles
  };
  try {
    const { res, data } = await api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409) {
      ui.revision = data.currentRevision ?? ui.revision;
      ui.status += " Revision refreshed; run again to save.";
      renderStats();
      return;
    }
    if (data && typeof data.revision === "number") ui.revision = data.revision;
    if (data && data.solved === false) return;
    if (ui.mode === "campaign") ui.progress["campaign:" + ui.levelId] = Math.max(ui.progress["campaign:" + ui.levelId] || 0, scoring.stars);
    if (ui.mode === "daily") {
      ui.share = (data && data.shareCard) || buildShareCard(ui.bp, ui.placements, ui.result, scoring, ui.date);
      document.getElementById("share-card").textContent = ui.share;
    }
    if (ui.mode === "endless") document.getElementById("btn-next-quota").hidden = false;
    renderLists();
    renderStats();
  } catch {
    if (ui.mode === "daily") {
      ui.share = buildShareCard(ui.bp, ui.placements, ui.result, scoring, ui.date);
      document.getElementById("share-card").textContent = ui.share;
    }
  }
}

function animateToEnd() {
  ui.running = true;
  startHum();
  const stepMs = 280;
  const tick = () => {
    if (!ui.running) return;
    if (ui.frame >= ui.history.length - 1) {
      finishRun();
      return;
    }
    const start = performance.now();
    const from = ui.frame;
    const animStep = (now) => {
      if (!ui.running) return;
      const p = Math.min(1, (now - start) / stepMs);
      ui.anim = p;
      draw();
      if (p < 1) requestAnimationFrame(animStep);
      else {
        ui.frame = from + 1;
        ui.anim = 0;
        playCycleEvents(ui.history[ui.frame].cycle);
        renderStats();
        draw();
        ui.timer = setTimeout(tick, 30);
      }
    };
    requestAnimationFrame(animStep);
  };
  tick();
}

document.getElementById("btn-run").addEventListener("click", () => {
  audio.unlock();
  stopRun();
  prepareRun();
  ui.status = "Line running.";
  document.getElementById("banner").hidden = true;
  renderStats();
  animateToEnd();
});

document.getElementById("btn-step").addEventListener("click", () => {
  stopRun();
  if (!ui.history.length || ui.frame >= ui.history.length - 1) prepareRun();
  if (ui.frame < ui.history.length - 1) {
    ui.frame++;
    playCycleEvents(ui.history[ui.frame].cycle);
  }
  if (ui.frame >= ui.history.length - 1) finishRun();
  else {
    ui.status = "Stepped to cycle " + ui.history[ui.frame].cycle + ".";
    renderAll();
  }
});

document.getElementById("btn-reset").addEventListener("click", () => {
  stopRun();
  ui.history = [];
  ui.frame = 0;
  ui.anim = 0;
  ui.result = null;
  ui.status = "Run reset. Layout kept.";
  document.getElementById("banner").hidden = true;
  renderAll();
});

document.getElementById("btn-clear").addEventListener("click", () => {
  stopRun();
  ui.placements = [];
  ui.history = [];
  ui.result = null;
  ui.frame = 0;
  ui.status = "Floor cleared.";
  document.getElementById("banner").hidden = true;
  renderAll();
});

document.getElementById("btn-hint").addEventListener("click", () => {
  const sol = ui.bp.solution || [];
  const missing = sol.find((s) => {
    const cur = cellAt(s.x, s.y);
    return !cur || cur.type !== s.type || cur.dir !== s.dir;
  });
  if (!missing) {
    ui.status = "Layout already matches the verified line.";
    renderStats();
    return;
  }
  ui.placements = ui.placements.filter((p) => !(p.x === missing.x && p.y === missing.y));
  ui.placements.push({ x: missing.x, y: missing.y, type: missing.type, dir: missing.dir });
  ui.status = "Hint placed a " + missing.type + " facing " + DIR_NAME[missing.dir] + ".";
  audio.play("synth-chime", { step: 1 });
  renderAll();
});

document.getElementById("btn-rot").addEventListener("click", () => {
  ui.dir = (ui.dir + 1) % 4;
  audio.play("hardware-click");
  renderTools();
});
document.getElementById("btn-erase").addEventListener("click", () => {
  ui.erase = !ui.erase;
  renderTools();
});
document.getElementById("btn-mute").addEventListener("click", () => {
  audio.toggleMute();
  if (audio.isMuted()) stopHum();
  renderStats();
});
document.getElementById("btn-share").addEventListener("click", async () => {
  const text = ui.share || document.getElementById("share-card").textContent;
  try { await navigator.clipboard.writeText(text); ui.status = "Share card copied."; }
  catch { ui.status = "Copy failed. Select the card text."; }
  renderStats();
});
document.getElementById("btn-next-quota").addEventListener("click", () => {
  ui.round = Math.min(40, ui.round + 1);
  document.getElementById("btn-next-quota").hidden = true;
  loadBlueprint();
});

document.querySelectorAll(".mode").forEach((b) => {
  b.addEventListener("click", () => {
    ui.mode = b.dataset.mode;
    setModeButtons();
    loadBlueprint();
  });
});

window.addEventListener("keydown", (ev) => {
  if (ev.key === "r" || ev.key === "R") {
    ui.dir = (ui.dir + 1) % 4;
    renderTools();
  }
});

async function boot() {
  try {
    const { data } = await api("./api/state?date=" + ui.date);
    if (data && typeof data.revision === "number") ui.revision = data.revision;
    const levels = data && (data.levels || data.progress);
    if (Array.isArray(data?.levelProgress)) {
      for (const row of data.levelProgress) ui.progress[row.levelId || row.level_id] = row.stars;
    }
    void levels;
  } catch {}
  loadBlueprint();
}

window.__FORGE_SMOKE__ = () => ({
  ok: Boolean(ui.bp) && canvas.width > 0,
  mode: ui.mode,
  tiles: ui.placements.length,
  blueprint: ui.bp && ui.bp.name
});

boot();

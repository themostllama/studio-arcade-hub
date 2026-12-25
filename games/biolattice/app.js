import { createAudioEngine } from "./vendor/audio.mjs";
import {
  SHAPES,
  SHAPE_IDS,
  SATURATION_LIMIT,
  applyMove,
  attachSolution,
  buildShareCard,
  createCulture,
  hexDistance,
  keyOf,
  placementError,
  publicCulture,
  saturation,
  scoreCulture,
  shapeCells,
  sporeCount,
  utcDateKey
} from "./shared/lattice.mjs";

const audio = createAudioEngine({ storageKey: "biolattice_muted", masterGain: 0.55 });
audio.attachAutoUnlock();

const state = {
  mode: "campaign",
  strainId: 1,
  round: 1,
  seed: "lab",
  date: utcDateKey(),
  spec: null,
  culture: null,
  shape: "triad",
  rot: 0,
  hover: null,
  revision: 0,
  bootstrap: null,
  hint: null,
  startedAt: Date.now(),
  shareCard: "",
  busy: false
};

const dish = document.getElementById("dish");
const ctx = dish.getContext("2d");

function $(id) { return document.getElementById(id); }

async function api(path, opts) {
  const res = await fetch(path, opts);
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  return { res, data };
}

function tone(kind) {
  if (audio.isMuted()) return;
  audio.unlock();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  const c = tone.ctx || (tone.ctx = new AC());
  if (c.state === "suspended") c.resume().catch(() => {});
  const now = c.currentTime;
  const master = c.createGain();
  master.gain.value = 0.7;
  master.connect(c.destination);

  if (kind === "pipette") {
    const o = c.createOscillator();
    const g = c.createGain();
    const f = c.createBiquadFilter();
    o.type = "triangle";
    o.frequency.setValueAtTime(1480, now);
    o.frequency.exponentialRampToValueAtTime(620, now + 0.06);
    f.type = "highpass";
    f.frequency.value = 500;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.08, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    o.connect(f); f.connect(g); g.connect(master);
    o.start(now); o.stop(now + 0.08);
    audio.play("hardware-click", { pitchShift: 1.4 });
    return;
  }
  if (kind === "fold") {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = i % 2 ? "sine" : "triangle";
      o.frequency.setValueAtTime(freq, now + i * 0.035);
      g.gain.setValueAtTime(0.0001, now + i * 0.035);
      g.gain.exponentialRampToValueAtTime(0.07, now + i * 0.035 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55 + i * 0.04);
      o.connect(g); g.connect(master);
      o.start(now + i * 0.035);
      o.stop(now + 0.7);
    });
    return;
  }
  if (kind === "spread") {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(92, now);
    o.frequency.exponentialRampToValueAtTime(58, now + 0.22);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.09, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    o.connect(g); g.connect(master);
    o.start(now); o.stop(now + 0.3);
  }
}

function syncMuteButton() {
  const btn = $("btn-mute");
  const muted = audio.isMuted();
  btn.textContent = muted ? "SOUND OFF" : "SOUND ON";
  btn.setAttribute("aria-pressed", muted ? "true" : "false");
}

function starsText(n) {
  return "★".repeat(n) + "☆".repeat(Math.max(0, 3 - n));
}

function levelStars(levelId) {
  const levels = state.bootstrap?.levels || [];
  const row = levels.find((l) => l.levelId === levelId);
  return row ? row.stars : 0;
}

async function loadBootstrap() {
  const { data } = await api("/api/bootstrap");
  if (data && typeof data.revision === "number") {
    state.revision = data.revision;
    state.bootstrap = data;
    $("revision-pill").textContent = "REV " + state.revision;
  }
  const st = await api("/api/state");
  if (st.data && typeof st.data.revision === "number") {
    state.revision = st.data.revision;
    state.bootstrap = st.data;
    $("revision-pill").textContent = "REV " + state.revision;
  }
}

async function loadCulture() {
  const params = new URLSearchParams({ mode: state.mode });
  if (state.mode === "campaign") params.set("id", String(state.strainId));
  if (state.mode === "daily") params.set("date", state.date);
  if (state.mode === "endless") {
    params.set("round", String(state.round));
    params.set("seed", state.seed);
  }
  const { data } = await api("/api/culture?" + params.toString());
  let spec;
  if (data && data.culture && data.culture.spores) {
    spec = data.culture;
    if (typeof data.revision === "number") state.revision = data.revision;
  } else {
    spec = fallbackSpec();
  }
  state.spec = spec;
  state.culture = createCulture(spec);
  state.hint = null;
  state.shareCard = "";
  state.startedAt = Date.now();
  $("banner").hidden = true;
  renderStrainList();
  renderPanels();
  renderTray();
  updateHud();
  draw();
}

function fallbackSpec() {
  if (state.mode === "daily") {
    return {
      id: "daily",
      name: "Daily Culture",
      strain: "DAILY · " + state.date,
      radius: 3,
      budget: 6,
      par: 4,
      brief: "Today's culture is seeded from the UTC date.",
      teaches: "",
      spores: [{ q: 0, r: 0 }, { q: 1, r: -1 }],
      verifiedSolution: []
    };
  }
  return {
    id: state.strainId,
    name: "Inoculum",
    strain: "STRAIN A · INOCULUM",
    radius: 3,
    budget: 5,
    par: 3,
    brief: "A single colony sits in the well.",
    spores: [{ q: 0, r: 0 }],
    verifiedSolution: []
  };
}

function renderStrainList() {
  const list = $("strain-list");
  const strains = state.bootstrap?.strains || [
    { id: 1, name: "Inoculum" }, { id: 2, name: "Filament" }, { id: 3, name: "Twin Wells" },
    { id: 4, name: "Rim Bloom" }, { id: 5, name: "Mutant Pocket" }, { id: 6, name: "Saturation Clock" }
  ];
  list.innerHTML = "";
  if (state.mode !== "campaign") {
    list.hidden = true;
    return;
  }
  list.hidden = false;
  for (const s of strains) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = s.id === state.strainId ? "active" : "";
    const stars = levelStars("campaign:" + s.id);
    b.innerHTML = '<span class="idx">' + String(s.id).padStart(2, "0") + '</span><span class="nm"></span><span class="st">' + starsText(stars) + "</span>";
    b.querySelector(".nm").textContent = s.name;
    b.addEventListener("click", () => {
      state.strainId = s.id;
      tone("pipette");
      loadCulture();
    });
    li.appendChild(b);
    list.appendChild(li);
  }
}

function renderPanels() {
  $("daily-panel").hidden = state.mode !== "daily";
  $("endless-panel").hidden = state.mode !== "endless";
  $("left-label").textContent = state.mode === "campaign" ? "STRAINS" : state.mode === "daily" ? "CULTURE LOG" : "MUTATION LOG";
  $("daily-date").textContent = "UTC " + state.date;
  const streak = state.bootstrap?.streak?.currentStreak || 0;
  $("daily-streak").textContent = "STREAK " + streak;
  $("endless-round").textContent = "ROUND " + state.round;
  if (state.shareCard) $("share-card").textContent = state.shareCard;
  else if (state.mode === "daily") $("share-card").textContent = "Clear today's culture to mint a lattice card.";
}

function drawMini(canvas, shapeId, rot) {
  const c = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  c.clearRect(0, 0, w, h);
  const cells = shapeCells(shapeId, rot, 0, 0);
  const pts = cells.map((p) => hexToPixel(p.q, p.r, 11, 0, 0));
  const minX = Math.min(...pts.map((p) => p.x));
  const maxX = Math.max(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxY = Math.max(...pts.map((p) => p.y));
  const ox = w / 2 - (minX + maxX) / 2;
  const oy = h / 2 - (minY + maxY) / 2;
  c.strokeStyle = "#8ef538";
  c.lineWidth = 1.5;
  c.beginPath();
  pts.forEach((p, i) => {
    if (i === 0) c.moveTo(p.x + ox, p.y + oy);
    else c.lineTo(p.x + ox, p.y + oy);
  });
  c.stroke();
  for (const p of pts) {
    c.beginPath();
    c.arc(p.x + ox, p.y + oy, 4.2, 0, Math.PI * 2);
    c.fillStyle = "#0b1215";
    c.fill();
    c.strokeStyle = "#8ef538";
    c.stroke();
  }
}

function renderTray() {
  const tray = $("shape-tray");
  tray.innerHTML = "";
  for (const id of SHAPE_IDS) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.shape = id;
    b.className = id === state.shape ? "active" : "";
    const cv = document.createElement("canvas");
    cv.width = 144;
    cv.height = 92;
    const label = document.createElement("span");
    label.textContent = SHAPES[id].code + " · " + SHAPES[id].nodes;
    b.appendChild(cv);
    b.appendChild(label);
    b.addEventListener("click", () => {
      state.shape = id;
      tone("pipette");
      renderTray();
      draw();
    });
    tray.appendChild(b);
    drawMini(cv, id, state.rot);
  }
}

function updateHud() {
  const c = state.culture;
  if (!c) return;
  const sat = saturation(c);
  $("strain-kicker").textContent = c.strain || "";
  $("strain-name").textContent = c.name || "";
  $("strain-brief").textContent = c.brief || "";
  $("stat-sat").textContent = Math.round(sat * 100) + "%";
  $("sat-fill").style.width = Math.min(100, sat * 100) + "%";
  $("stat-spores").textContent = String(sporeCount(c));
  $("stat-turn").textContent = String(c.turn);
  $("stat-splices").textContent = c.splicesUsed + "/" + c.budget;
  $("stat-par").textContent = String(c.par);
  $("stat-bound").textContent = String((c.lastEvents.bound || []).length);
  $("stat-starved").textContent = String((c.lastEvents.starved || []).length);
  const scoring = scoreCulture(c);
  $("stat-score").textContent = c.status === "playing" ? "—" : String(scoring.score);
  $("stat-stars").textContent = starsText(c.status === "won" ? scoring.stars : 0);
  $("rot-readout").textContent = "ROT " + state.rot * 60 + "°";
  $("revision-pill").textContent = "REV " + state.revision;

  const banner = $("banner");
  if (c.status === "won") {
    banner.hidden = false;
    banner.className = "banner";
    banner.textContent = "OUTBREAK NEUTRALIZED";
    $("status-line").textContent = "CULTURE CLEARED · SATURATION HELD UNDER 45%";
  } else if (c.status === "lost") {
    banner.hidden = false;
    banner.className = "banner lost";
    banner.textContent = c.lossReason === "saturation" ? "SATURATION BREACH" : "CONTAINMENT FAILED";
    $("status-line").textContent = c.lossReason === "saturation" ? "CULTURE EXCEEDED 45% SATURATION" : "SPLICES EXHAUSTED · SPORES REMAIN";
  } else {
    banner.hidden = true;
    $("status-line").textContent = "SELECT A FOLD · ROTATE · PLACE ON EMPTY LATTICE";
  }
  const ev = c.lastEvents || {};
  if (c.turn === 0) $("event-line").textContent = "CULTURE STABLE";
  else $("event-line").textContent = "BOUND " + (ev.bound || []).length + " · SPREAD " + (ev.spread || []).length + " · STARVED " + (ev.starved || []).length;
}

function hexToPixel(q, r, size, ox, oy) {
  const x = size * Math.sqrt(3) * (q + r / 2) + ox;
  const y = size * 1.5 * r + oy;
  return { x, y };
}

function layout() {
  const rect = dish.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (dish.width !== w || dish.height !== h) {
    dish.width = w;
    dish.height = h;
  }
  return { w, h, dpr, cssW: rect.width, cssH: rect.height };
}

function drawHex(x, y, size, stroke, fill) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 180 * (60 * i - 30);
    const px = x + size * Math.cos(a);
    const py = y + size * Math.sin(a);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(1, size * 0.045); ctx.stroke(); }
}

function draw() {
  if (!state.culture) return;
  const { w, h } = layout();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#090d10";
  ctx.fillRect(0, 0, w, h);

  const radius = state.culture.radius;
  const pad = Math.min(w, h) * 0.08;
  const size = Math.min(
    (w - pad * 2) / (Math.sqrt(3) * (radius * 2 + 1.6)),
    (h - pad * 2) / (1.5 * (radius * 2) + 2.4)
  );
  const ox = w / 2;
  const oy = h / 2 - size * 0.15;
  const dishR = size * (1.5 * radius + 1.35);

  // glass rim
  ctx.beginPath();
  ctx.arc(ox, oy, dishR + size * 0.55, 0, Math.PI * 2);
  ctx.fillStyle = "#0b1114";
  ctx.fill();
  ctx.lineWidth = Math.max(2, size * 0.08);
  ctx.strokeStyle = "#314248";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(ox, oy, dishR + size * 0.28, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(138,160,168,0.35)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // reticle
  ctx.save();
  ctx.strokeStyle = "rgba(138,160,168,0.28)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ox - dishR - size * 0.2, oy);
  ctx.lineTo(ox + dishR + size * 0.2, oy);
  ctx.moveTo(ox, oy - dishR - size * 0.2);
  ctx.lineTo(ox, oy + dishR + size * 0.2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(138,160,168,0.45)";
  for (let i = -radius - 1; i <= radius + 1; i++) {
    const tx = ox + i * size * 0.55;
    ctx.beginPath();
    ctx.moveTo(tx, oy - 4);
    ctx.lineTo(tx, oy + 4);
    ctx.stroke();
    const ty = oy + i * size * 0.55;
    ctx.beginPath();
    ctx.moveTo(ox - 4, ty);
    ctx.lineTo(ox + 4, ty);
    ctx.stroke();
  }
  ctx.restore();

  const ghost = state.hover && state.culture.status === "playing"
    ? shapeCells(state.shape, state.rot, state.hover.q, state.hover.r)
    : null;
  const ghostKeys = new Set((ghost || []).map((c) => keyOf(c.q, c.r)));
  const ghostBad = state.hover ? Boolean(placementError(state.culture, { shape: state.shape, rot: state.rot, q: state.hover.q, r: state.hover.r })) : false;
  const hintKeys = new Set();
  if (state.hint) {
    for (const c of shapeCells(state.hint.shape, state.hint.rot, state.hint.q, state.hint.r)) hintKeys.add(keyOf(c.q, c.r));
  }

  for (const cell of state.culture.cells) {
    const p = hexToPixel(cell.q, cell.r, size, ox, oy);
    const k = keyOf(cell.q, cell.r);
    const fill = "rgba(16, 24, 28, 0.92)";
    drawHex(p.x, p.y, size * 0.92, "rgba(90, 116, 122, 0.45)", fill);
    if (hintKeys.has(k)) {
      ctx.save();
      ctx.setLineDash([Math.max(3, size * 0.16), Math.max(2, size * 0.1)]);
      drawHex(p.x, p.y, size * 0.78, "#8ef538", "rgba(142, 245, 56, 0.08)");
      ctx.restore();
      ctx.beginPath();
      ctx.arc(p.x, p.y, size * 0.12, 0, Math.PI * 2);
      ctx.strokeStyle = "#8ef538";
      ctx.lineWidth = Math.max(1.2, size * 0.05);
      ctx.stroke();
    }
  }

  // antibody bonds
  const blockCells = Object.keys(state.culture.blocks).map((k) => {
    const [q, r] = k.split(",").map(Number);
    return { q, r, k };
  });
  ctx.strokeStyle = "#8ef538";
  ctx.lineWidth = Math.max(1.5, size * 0.08);
  for (const a of blockCells) {
    for (const b of blockCells) {
      if (a.k >= b.k) continue;
      const dq = a.q - b.q, dr = a.r - b.r;
      if (hexDistance(dq, dr) !== 1) continue;
      const pa = hexToPixel(a.q, a.r, size, ox, oy);
      const pb = hexToPixel(b.q, b.r, size, ox, oy);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
  }

  for (const cell of state.culture.cells) {
    const p = hexToPixel(cell.q, cell.r, size, ox, oy);
    const k = keyOf(cell.q, cell.r);
    if (state.culture.blocks[k]) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "#10200c";
      ctx.strokeStyle = "#8ef538";
      ctx.lineWidth = Math.max(1.5, size * 0.07);
      const s = size * 0.38;
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.strokeRect(-s, -s, s * 2, s * 2);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(p.x, p.y, size * 0.08, 0, Math.PI * 2);
      ctx.fillStyle = "#8ef538";
      ctx.fill();
    }
    const spore = state.culture.spores[k];
    if (spore) {
      const grd = ctx.createRadialGradient(p.x - size * 0.08, p.y - size * 0.1, size * 0.05, p.x, p.y, size * 0.42);
      grd.addColorStop(0, "#ff8aa0");
      grd.addColorStop(0.45, "#ff4f6d");
      grd.addColorStop(1, "#8d1d34");
      ctx.beginPath();
      ctx.arc(p.x, p.y, size * 0.40, 0, Math.PI * 2);
      ctx.fillStyle = grd;
      ctx.fill();
      ctx.lineWidth = Math.max(1, size * 0.05);
      ctx.strokeStyle = spore === 2 ? "#ffe1e6" : "rgba(255, 180, 192, 0.7)";
      ctx.stroke();
      if (spore === 2) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, size * 0.52, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffd0d8";
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  if (ghost) {
    ctx.strokeStyle = ghostBad ? "rgba(255,79,109,0.9)" : "rgba(142,245,56,0.95)";
    ctx.fillStyle = ghostBad ? "rgba(255,79,109,0.16)" : "rgba(142,245,56,0.16)";
    ctx.lineWidth = Math.max(1.5, size * 0.06);
    const pts = [];
    for (const c of ghost) {
      if (hexDistance(c.q, c.r) > radius) continue;
      const p = hexToPixel(c.q, c.r, size, ox, oy);
      pts.push(p);
      drawHex(p.x, p.y, size * 0.78, ctx.strokeStyle, ctx.fillStyle);
    }
    ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.stroke();
  }

  // scale bar: 50 µm
  const barY = Math.min(h - 16, oy + dishR + size * 0.85);
  const umPerPx = 10 / size; // one hex radius ~ 10 µm
  const barPx = 50 / umPerPx;
  const barX = ox - dishR;
  ctx.strokeStyle = "#c5d2cc";
  ctx.fillStyle = "#c5d2cc";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(barX, barY);
  ctx.lineTo(barX + barPx, barY);
  ctx.moveTo(barX, barY - 4);
  ctx.lineTo(barX, barY + 4);
  ctx.moveTo(barX + barPx, barY - 4);
  ctx.lineTo(barX + barPx, barY + 4);
  ctx.stroke();
  ctx.font = Math.max(10, size * 0.28) + "px 'IBM Plex Mono', monospace";
  ctx.fillText("50 µm", barX, barY - 7);

  ctx.fillStyle = "rgba(138,160,168,0.7)";
  ctx.font = Math.max(9, size * 0.22) + "px 'IBM Plex Mono', monospace";
  ctx.fillText("DF · 40×", ox + dishR - size * 1.6, barY - 7);
}

function pointerToHex(ev) {
  const rect = dish.getBoundingClientRect();
  const { w, h } = { w: dish.width, h: dish.height };
  const dprX = w / rect.width;
  const dprY = h / rect.height;
  const x = (ev.clientX - rect.left) * dprX;
  const y = (ev.clientY - rect.top) * dprY;
  const radius = state.culture.radius;
  const pad = Math.min(w, h) * 0.08;
  const size = Math.min(
    (w - pad * 2) / (Math.sqrt(3) * (radius * 2 + 1.6)),
    (h - pad * 2) / (1.5 * (radius * 2) + 2.4)
  );
  const ox = w / 2;
  const oy = h / 2 - size * 0.15;
  const px = (x - ox) / size;
  const py = (y - oy) / size;
  const q = (Math.sqrt(3) / 3) * px - (1 / 3) * py;
  const r = (2 / 3) * py;
  return cubeRound(q, r);
}

function cubeRound(q, r) {
  const x = q, z = r, y = -x - z;
  let rx = Math.round(x), ry = Math.round(y), rz = Math.round(z);
  const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy > dz) ry = -rx - rz;
  else rz = -rx - ry;
  return { q: rx, r: rz };
}

async function placeAt(q, r) {
  if (!state.culture || state.culture.status !== "playing" || state.busy) return;
  const move = { shape: state.shape, rot: state.rot, q, r };
  const err = placementError(state.culture, move);
  if (err) {
    $("status-line").textContent = err.toUpperCase();
    tone("pipette");
    return;
  }
  const history = state.culture.history.slice();
  const local = applyMove(state.culture, move);
  if (!local.ok) return;
  state.culture = local.state;
  state.hint = null;
  tone("fold");
  if ((local.events.spread || []).length) setTimeout(() => tone("spread"), 140);
  updateHud();
  draw();

  state.busy = true;
  try {
    const { res, data } = await api("/api/turn", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedRevision: state.revision,
        mode: state.mode,
        chamberId: state.strainId,
        strainId: state.strainId,
        date: state.date,
        round: state.round,
        seed: state.seed,
        history,
        move,
        timeMs: Date.now() - state.startedAt
      })
    });
    if (res.status === 409 && data && typeof data.currentRevision === "number") {
      state.revision = data.currentRevision;
      $("revision-pill").textContent = "REV " + state.revision;
    } else if (data && typeof data.revision === "number") {
      state.revision = data.revision;
      if (data.state) state.bootstrap = data.state;
      if (data.shareCard) {
        state.shareCard = data.shareCard;
        $("share-card").textContent = data.shareCard;
      }
      $("revision-pill").textContent = "REV " + state.revision;
      renderStrainList();
    }
    if (state.culture.status === "won" && state.mode === "daily" && !state.shareCard) {
      const scoring = scoreCulture(state.culture);
      state.shareCard = buildShareCard(state.date, state.culture, scoring, state.bootstrap?.streak?.currentStreak || 0);
      $("share-card").textContent = state.shareCard;
    }
  } catch {
    // Static or offline: local authoritative simulation already applied.
    if (state.culture.status === "won" && state.mode === "daily") {
      const scoring = scoreCulture(state.culture);
      state.shareCard = buildShareCard(state.date, state.culture, scoring, 0);
      $("share-card").textContent = state.shareCard;
    }
  } finally {
    state.busy = false;
  }
}

function nextHint() {
  const sol = state.spec?.verifiedSolution || [];
  const hist = state.culture?.history || [];
  if (!sol.length) return null;
  for (let i = 0; i < hist.length; i++) {
    const a = hist[i], b = sol[i];
    if (!b || a.q !== b.q || a.r !== b.r || a.shape !== b.shape || a.rot !== b.rot) return sol[Math.min(hist.length, sol.length - 1)] || null;
  }
  return sol[hist.length] || null;
}

dish.addEventListener("pointermove", (ev) => {
  if (!state.culture) return;
  state.hover = pointerToHex(ev);
  draw();
});
dish.addEventListener("pointerleave", () => { state.hover = null; draw(); });
dish.addEventListener("pointerdown", (ev) => {
  if (!state.culture) return;
  const hex = pointerToHex(ev);
  state.hover = hex;
  placeAt(hex.q, hex.r);
});

$("btn-rotate").addEventListener("click", () => {
  state.rot = (state.rot + 1) % 6;
  tone("pipette");
  renderTray();
  updateHud();
  draw();
});
$("btn-reset").addEventListener("click", () => {
  tone("pipette");
  loadCulture();
});
$("btn-hint").addEventListener("click", () => {
  const hint = nextHint();
  if (!hint) {
    $("status-line").textContent = "NO STORED FOLD FOR THIS LINE";
    return;
  }
  state.hint = hint;
  state.shape = hint.shape;
  state.rot = hint.rot;
  renderTray();
  updateHud();
  draw();
  $("status-line").textContent = "HINT MARKS THE NEXT VERIFIED FOLD";
  tone("pipette");
});
$("btn-mute").addEventListener("click", () => {
  audio.toggleMute();
  syncMuteButton();
});
$("btn-share").addEventListener("click", async () => {
  const text = state.shareCard || $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("status-line").textContent = "CULTURE CARD COPIED"; }
  catch { $("status-line").textContent = "COPY UNAVAILABLE"; }
});
$("btn-next-round").addEventListener("click", () => {
  state.round = Math.min(40, state.round + 1);
  loadCulture();
});

document.querySelectorAll(".mode").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".mode").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.mode = btn.dataset.mode;
    tone("pipette");
    loadCulture();
  });
});

window.addEventListener("keydown", (ev) => {
  if (ev.key === "r" || ev.key === "R") {
    state.rot = (state.rot + 1) % 6;
    renderTray();
    updateHud();
    draw();
  }
});
window.addEventListener("resize", () => draw());

window.__FORGE_SMOKE__ = async () => {
  if (!state.culture) await loadCulture();
  const sol = state.spec?.verifiedSolution || [];
  if (sol[0] && state.culture.status === "playing" && state.culture.turn === 0) {
    state.shape = sol[0].shape;
    state.rot = sol[0].rot;
    const local = applyMove(state.culture, sol[0]);
    if (local.ok) state.culture = local.state;
    updateHud();
    draw();
  }
  return { ok: true, spores: sporeCount(state.culture), turn: state.culture.turn, mode: state.mode };
};

window.__BIOLATTICE__ = {
  state,
  loadCulture,
  placeAt,
  draw,
  hint() { $("btn-hint").click(); }
};

syncMuteButton();
await loadBootstrap();
await loadCulture();

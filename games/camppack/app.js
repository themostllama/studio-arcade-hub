import {
  GEAR,
  TRIPS,
  buildDailyShareCard,
  cellsFor,
  evaluate,
  getDaily,
  getEndless,
  getTrip,
  kg,
  rotationsOf,
  scoreRun,
  utcDateKey
} from "./shared/pack.mjs";
import "./shared/core.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "camppack_muted", masterGain: 0.5 });
audio.attachAutoUnlock?.();

const canvas = $("pack");
const ctx = canvas.getContext("2d");

const state = {
  mode: "campaign",
  tripId: 1,
  date: utcDateKey(),
  round: 1,
  seed: "expedition",
  board: null,
  placements: {},
  rots: {},
  selected: null,
  hover: null,
  history: [],
  revision: 0,
  progress: null,
  startedAt: performance.now(),
  sealed: false,
  hint: null,
  shareText: "",
  irlHidden: false
};

const LOCAL_KEY = "camppack_progress_v1";
function loadLocal() {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}"); } catch { return {}; }
}
function saveLocal(patch) {
  const cur = loadLocal();
  const next = { ...cur, ...patch };
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(next)); } catch {}
  return next;
}

function boardForMode() {
  if (state.mode === "daily") return getDaily(state.date);
  if (state.mode === "endless") return getEndless(state.round, state.seed);
  return getTrip(state.tripId);
}

function loadBoard() {
  state.board = boardForMode();
  state.placements = {};
  state.rots = { ...state.board.startRot };
  state.history = [];
  state.sealed = false;
  state.hint = null;
  state.startedAt = performance.now();
  const first = state.board.tray.find((uid) => true);
  state.selected = first || null;
  $("result").hidden = true;
  $("seal-line").textContent = "PACK OPEN";
  renderAll();
  setStatus("PICK GEAR FROM THE LOCKER, ROTATE, THEN TAP A CELL IN THE PACK");
}

function itemByUid(uid) { return state.board.items.find((i) => i.uid === uid); }
function isPlaced(uid) { return Boolean(state.placements[uid]); }

function snapshot() {
  state.history.push({ placements: JSON.parse(JSON.stringify(state.placements)), rots: { ...state.rots } });
  if (state.history.length > 200) state.history.shift();
}

function setStatus(t) { $("status-line").textContent = t; }

// ---------------------------------------------------------------- placement
function occupantGrid() {
  const b = state.board;
  const grid = Array.from({ length: b.h }, () => Array(b.w).fill(null));
  for (const [x, y] of b.blocked) grid[y][x] = "#";
  for (const item of b.items) {
    const p = state.placements[item.uid];
    if (!p) continue;
    for (const [cx, cy] of cellsFor(item, p.rot, p.x, p.y)) {
      if (cy >= 0 && cx >= 0 && cy < b.h && cx < b.w) grid[cy][cx] = item.uid;
    }
  }
  return grid;
}

function canPlace(uid, rot, x, y, ignoreSelf = true) {
  const b = state.board;
  const item = itemByUid(uid);
  const grid = occupantGrid();
  for (const [cx, cy] of cellsFor(item, rot, x, y)) {
    if (cx < 0 || cy < 0 || cx >= b.w || cy >= b.h) return false;
    const v = grid[cy][cx];
    if (v === "#") return false;
    if (v !== null && !(ignoreSelf && v === uid)) return false;
  }
  return true;
}

function placeSelected(x, y) {
  const uid = state.selected;
  if (!uid || state.sealed) return;
  const rot = state.rots[uid] || 0;
  // Anchor: tapped cell becomes the top-left of the piece bounding box.
  if (!canPlace(uid, rot, x, y)) {
    audio.play("alarm-buzz", { pitchShift: 0.8 });
    setStatus("WON'T FIT THERE — ROTATE OR PICK ANOTHER SPOT");
    flash = { x, y, t: performance.now() };
    render();
    return;
  }
  snapshot();
  state.placements[uid] = { rot, x, y };
  state.hint = null;
  audio.play("drop-d-pluck", { step: GEAR[itemByUid(uid).gear].cells.length });
  const next = state.board.tray.find((u) => !isPlaced(u));
  state.selected = next || uid;
  afterChange();
}

function pickUp(uid) {
  if (!isPlaced(uid) || state.sealed) return;
  snapshot();
  state.rots[uid] = state.placements[uid].rot;
  delete state.placements[uid];
  state.selected = uid;
  audio.play("hardware-click");
  afterChange();
}

function rotateSelected() {
  const uid = state.selected;
  if (!uid || state.sealed) return;
  const n = rotationsOf(itemByUid(uid).gear).length;
  if (isPlaced(uid)) {
    const p = state.placements[uid];
    const next = (p.rot + 1) % n;
    // try rotate in place, nudging back inside if needed
    const r = rotationsOf(itemByUid(uid).gear)[next];
    const nx = Math.min(p.x, state.board.w - r.w);
    const ny = Math.min(p.y, state.board.h - r.h);
    const saved = state.placements[uid];
    delete state.placements[uid];
    if (canPlace(uid, next, nx, ny)) {
      snapshot();
      state.history[state.history.length - 1].placements[uid] = saved;
      state.placements[uid] = { rot: next, x: nx, y: ny };
      state.rots[uid] = next;
      audio.play("hardware-click", { step: 2 });
    } else {
      state.placements[uid] = saved;
      audio.play("alarm-buzz", { pitchShift: 0.8 });
      setStatus("NO ROOM TO ROTATE IN PLACE — PICK IT UP FIRST");
    }
  } else {
    state.rots[uid] = ((state.rots[uid] || 0) + 1) % n;
    audio.play("hardware-click", { step: 2 });
  }
  afterChange();
}

function undo() {
  const prev = state.history.pop();
  if (!prev) return;
  state.placements = prev.placements;
  state.rots = prev.rots;
  state.sealed = false;
  audio.play("hardware-click", { step: -2 });
  afterChange();
}

function resetPack() {
  snapshot();
  state.placements = {};
  state.sealed = false;
  state.selected = state.board.tray[0];
  afterChange();
}

function showHint() {
  const sol = state.board.solution || {};
  const uid = state.board.tray.find((u) => {
    const s = sol[u];
    const p = state.placements[u];
    if (!s) return false;
    return !p || p.rot !== s.rot || p.x !== s.x || p.y !== s.y;
  });
  if (!uid) {
    // a misplaced comfort item or everything matches
    setStatus("YOUR PACK MATCHES THE RANGER'S LAYOUT — SEAL IT");
    return;
  }
  state.hint = { uid, ...sol[uid] };
  state.selected = uid;
  if (isPlaced(uid)) {
    setStatus("HINT: " + GEAR[itemByUid(uid).gear].name.toUpperCase() + " IS MISPLACED — TAP IT TO PICK IT UP");
  } else {
    state.rots[uid] = sol[uid].rot;
    setStatus("HINT: GHOST OUTLINE SHOWS WHERE " + GEAR[itemByUid(uid).gear].name.toUpperCase() + " FITS");
  }
  audio.play("synth-chime", { step: 3 });
  renderAll();
}

function afterChange() {
  renderAll();
  const ev = evaluate(state.board, state.placements);
  if (ev.complete) {
    setStatus("LOAD-OUT CHECKS OUT — PRESS SEAL PACK");
  } else if (ev.overweight) {
    setStatus("OVER BASE-WEIGHT LIMIT — LEAVE SOME COMFORT GEAR BEHIND");
  } else if (ev.buried.length) {
    setStatus("ESSENTIAL BURIED — MOVE " + ev.buried.map((u) => GEAR[itemByUid(u).gear].short).join(", ") + " UP TO THE LID ZONE");
  } else if (ev.high.length) {
    setStatus("HEAVY GEAR RIDES HIGH — MOVE " + ev.high.map((u) => GEAR[itemByUid(u).gear].short).join(", ") + " INTO THE BASE HALF");
  } else if (ev.missing.length) {
    setStatus(ev.missing.length + " REQUIRED ITEM" + (ev.missing.length === 1 ? "" : "S") + " STILL IN THE LOCKER");
  }
}

// ---------------------------------------------------------------- rendering
let flash = null;
let layout = { cell: 40, ox: 0, oy: 0, pad: 30 };

function fitCanvas() {
  const wrap = $("pack-wrap");
  const rect = wrap.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = Math.max(120, Math.floor(rect.width));
  const cssH = Math.max(120, Math.floor(rect.height));
  canvas.style.width = cssW + "px";
  canvas.style.height = cssH + "px";
  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const b = state.board;
  if (!b) return;
  const padX = 46, padTop = 34, padBot = 30;
  const cell = Math.floor(Math.min((cssW - padX * 2) / b.w, (cssH - padTop - padBot) / b.h));
  const gw = cell * b.w, gh = cell * b.h;
  layout = { cell, ox: Math.floor((cssW - gw) / 2) + 8, oy: Math.floor(padTop + (cssH - padTop - padBot - gh) / 2), gw, gh, cssW, cssH };
}

function topoContours(w, h) {
  ctx.save();
  ctx.strokeStyle = "rgba(107,143,113,0.16)";
  ctx.lineWidth = 1;
  for (let k = 0; k < 9; k++) {
    ctx.beginPath();
    const base = 20 + k * 26;
    for (let x = 0; x <= w; x += 8) {
      const y = base + Math.sin(x * 0.013 + k * 0.9) * 18 + Math.sin(x * 0.031 + k) * 7 + (x / w) * 40;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let k = 0; k < 5; k++) {
    ctx.beginPath();
    const cx = w * (0.2 + k * 0.17), cy = h * 0.75;
    for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.15) {
      const rr = 30 + k * 9 + Math.sin(a * 3 + k) * 6;
      const x = cx + Math.cos(a) * rr * 1.4, y = cy + Math.sin(a) * rr;
      if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function ripstop(x, y, w, h, step = 7) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.strokeStyle = "rgba(243,239,228,0.045)";
  ctx.lineWidth = 1;
  for (let i = x; i < x + w; i += step) { ctx.beginPath(); ctx.moveTo(i + 0.5, y); ctx.lineTo(i + 0.5, y + h); ctx.stroke(); }
  for (let j = y; j < y + h; j += step) { ctx.beginPath(); ctx.moveTo(x, j + 0.5); ctx.lineTo(x + w, j + 0.5); ctx.stroke(); }
  ctx.strokeStyle = "rgba(243,239,228,0.08)";
  for (let i = x; i < x + w; i += step * 4) { ctx.beginPath(); ctx.moveTo(i + 0.5, y); ctx.lineTo(i + 0.5, y + h); ctx.stroke(); }
  for (let j = y; j < y + h; j += step * 4) { ctx.beginPath(); ctx.moveTo(x, j + 0.5); ctx.lineTo(x + w, j + 0.5); ctx.stroke(); }
  ctx.restore();
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return "rgb(" + r + "," + g + "," + b + ")";
}

function drawPiece(c, item, rot, ox, oy, cell, opts = {}) {
  const g = GEAR[item.gear];
  const cells = cellsFor(item, rot, 0, 0);
  const inset = Math.max(2, cell * 0.06);
  c.save();
  if (opts.ghost) c.globalAlpha = 0.85;
  for (const [cx, cy] of cells) {
    const x = ox + cx * cell, y = oy + cy * cell;
    c.fillStyle = opts.ghost ? "rgba(255,106,0,0.18)" : g.color;
    c.fillRect(x + inset, y + inset, cell - inset * 2, cell - inset * 2);
    if (!opts.ghost) {
      c.fillStyle = "rgba(255,255,255,0.10)";
      c.fillRect(x + inset, y + inset, cell - inset * 2, Math.max(2, cell * 0.08));
      c.fillStyle = "rgba(0,0,0,0.18)";
      c.fillRect(x + inset, y + cell - inset - Math.max(2, cell * 0.08), cell - inset * 2, Math.max(2, cell * 0.08));
    }
  }
  // outline + stitching along outer edges
  const set = new Set(cells.map(([x, y]) => x + "," + y));
  c.lineWidth = opts.ghost ? 2 : Math.max(1.5, cell * 0.05);
  c.strokeStyle = opts.ghost ? "#ff6a00" : shade(g.color, -50);
  if (opts.ghost) c.setLineDash([6, 4]);
  c.beginPath();
  for (const [cx, cy] of cells) {
    const x = ox + cx * cell + inset, y = oy + cy * cell + inset, s = cell - inset * 2;
    if (!set.has(cx + "," + (cy - 1))) { c.moveTo(x, y); c.lineTo(x + s, y); }
    if (!set.has(cx + "," + (cy + 1))) { c.moveTo(x, y + s); c.lineTo(x + s, y + s); }
    if (!set.has((cx - 1) + "," + cy)) { c.moveTo(x, y); c.lineTo(x, y + s); }
    if (!set.has((cx + 1) + "," + cy)) { c.moveTo(x + s, y); c.lineTo(x + s, y + s); }
  }
  c.stroke();
  c.setLineDash([]);
  if (!opts.ghost && !opts.noLabel) {
    // label at centroid
    const mx = cells.reduce((s, [x]) => s + x, 0) / cells.length;
    const my = cells.reduce((s, [, y]) => s + y, 0) / cells.length;
    let best = cells[0], bd = Infinity;
    for (const cc of cells) { const d = (cc[0] - mx) ** 2 + (cc[1] - my) ** 2; if (d < bd) { bd = d; best = cc; } }
    const lx = ox + (best[0] + 0.5) * cell, ly = oy + (best[1] + 0.5) * cell;
    const lum = parseInt(g.color.slice(1), 16);
    const light = ((lum >> 16) * 0.3 + ((lum >> 8) & 255) * 0.6 + (lum & 255) * 0.1) > 140;
    c.font = "600 " + Math.max(8, Math.floor(cell * 0.24)) + "px 'IBM Plex Mono', monospace";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineJoin = "round";
    c.lineWidth = Math.max(2, cell * 0.07);
    c.strokeStyle = light ? "rgba(243,239,228,0.55)" : "rgba(10,13,10,0.75)";
    c.strokeText(g.short, lx, ly + (item.essential ? cell * 0.06 : 0));
    c.fillStyle = light ? "#141914" : "#f3efe4";
    c.fillText(g.short, lx, ly + (item.essential ? cell * 0.06 : 0));
    if (item.essential) {
      // orange lid-pull tab
      c.fillStyle = "#ff6a00";
      c.fillRect(lx - cell * 0.18, oy + best[1] * cell + inset, cell * 0.36, Math.max(3, cell * 0.1));
    }
    if (item.heavy) {
      c.fillStyle = "#f3efe4";
      c.font = Math.max(7, Math.floor(cell * 0.18)) + "px 'IBM Plex Mono', monospace";
      c.fillText("▼ HEAVY", lx, ly + cell * 0.26);
    }
  }
  if (opts.bad) {
    c.strokeStyle = "#ff6a00";
    c.lineWidth = 3;
    for (const [cx, cy] of cells) c.strokeRect(ox + cx * cell + 3, oy + cy * cell + 3, cell - 6, cell - 6);
  }
  c.restore();
}

function render() {
  const b = state.board;
  if (!b) return;
  const { cell, ox, oy, gw, gh, cssW, cssH } = layout;
  ctx.clearRect(0, 0, cssW, cssH);
  topoContours(cssW, cssH);

  // backpack silhouette: rounded body + lid flap + side straps
  const bx = ox - cell * 0.42, by = oy - cell * 0.5, bw = gw + cell * 0.84, bh = gh + cell * 0.92;
  ctx.save();
  ctx.fillStyle = "#0f130e";
  roundRect(ctx, bx - 8, by + cell * 0.6, 10, bh * 0.55, 5); ctx.fill();
  roundRect(ctx, bx + bw - 2, by + cell * 0.6, 10, bh * 0.55, 5); ctx.fill();
  ctx.fillStyle = "#394636";
  roundRect(ctx, bx, by, bw, bh, cell * 0.45); ctx.fill();
  ripstop(bx, by, bw, bh, 6);
  ctx.strokeStyle = "#6b8f71";
  ctx.lineWidth = 2;
  roundRect(ctx, bx, by, bw, bh, cell * 0.45); ctx.stroke();
  // lid flap seam
  ctx.strokeStyle = "rgba(243,239,228,0.35)";
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(bx + 6, oy - cell * 0.18);
  ctx.quadraticCurveTo(bx + bw / 2, oy + cell * 0.05, bx + bw - 6, oy - cell * 0.18);
  ctx.stroke();
  ctx.setLineDash([]);
  // base compression straps
  ctx.fillStyle = "#1b221a";
  ctx.fillRect(bx, by + bh - cell * 0.3, bw, cell * 0.12);
  ctx.fillStyle = "#ff6a00";
  ctx.fillRect(bx + bw / 2 - cell * 0.18, by + bh - cell * 0.34, cell * 0.36, cell * 0.2);
  ctx.restore();

  const ev = evaluate(b, state.placements);
  const bad = new Set([...ev.buried, ...ev.high]);

  // cells
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const px = ox + x * cell, py = oy + y * cell;
      ctx.fillStyle = y < b.accessRows ? "rgba(255,106,0,0.10)" : "rgba(20,25,20,0.55)";
      ctx.fillRect(px + 1, py + 1, cell - 2, cell - 2);
      ctx.strokeStyle = "rgba(243,239,228,0.10)";
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
    }
  }
  // lid zone boundary
  ctx.save();
  ctx.strokeStyle = "#ff6a00";
  ctx.setLineDash([7, 5]);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ox + 1, oy + 1, gw - 2, b.accessRows * cell - 2);
  ctx.restore();
  // heavy base half marker
  if (b.heavyRule) {
    ctx.save();
    ctx.strokeStyle = "rgba(243,239,228,0.35)";
    ctx.setLineDash([2, 5]);
    ctx.beginPath(); ctx.moveTo(ox, oy + (b.h / 2) * cell); ctx.lineTo(ox + gw, oy + (b.h / 2) * cell); ctx.stroke();
    ctx.restore();
  }
  // labels on margins
  ctx.save();
  ctx.font = "600 " + Math.max(8, Math.floor(cell * 0.22)) + "px 'IBM Plex Mono', monospace";
  ctx.fillStyle = "#ff6a00";
  ctx.textAlign = "center";
  ctx.save();
  ctx.translate(Math.max(9, ox - cell * 0.62), oy + (b.accessRows * cell) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("LID · ACCESS", 0, 0);
  ctx.restore();
  ctx.fillStyle = "rgba(243,239,228,0.6)";
  ctx.textAlign = "right";
  ctx.fillText("BASE", ox + gw, by + bh - cell * 0.06 + 2);
  ctx.restore();

  // frame stays
  for (const [x, y] of b.blocked) {
    const px = ox + x * cell, py = oy + y * cell;
    ctx.save();
    ctx.fillStyle = "#3a372f";
    ctx.fillRect(px + 2, py + 2, cell - 4, cell - 4);
    ctx.strokeStyle = "rgba(243,239,228,0.25)";
    ctx.beginPath();
    for (let k = -cell; k < cell * 2; k += 6) { ctx.moveTo(px + k, py + 2); ctx.lineTo(px + k + cell, py + cell - 2); }
    ctx.clip();
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = "#8a8474";
    ctx.strokeRect(px + 2.5, py + 2.5, cell - 5, cell - 5);
  }

  // hint ghost
  if (state.hint && !isPlaced(state.hint.uid)) {
    const it = itemByUid(state.hint.uid);
    drawPiece(ctx, it, state.hint.rot, ox + state.hint.x * cell, oy + state.hint.y * cell, cell, { ghost: true });
  }

  // placed pieces
  for (const item of b.items) {
    const p = state.placements[item.uid];
    if (!p) continue;
    drawPiece(ctx, item, p.rot, ox + p.x * cell, oy + p.y * cell, cell, { bad: bad.has(item.uid) });
  }

  // hover preview
  if (state.hover && state.selected && !isPlaced(state.selected) && !state.sealed) {
    const it = itemByUid(state.selected);
    const rot = state.rots[state.selected] || 0;
    const ok = canPlace(state.selected, rot, state.hover.x, state.hover.y);
    ctx.save();
    ctx.globalAlpha = ok ? 0.55 : 0.3;
    drawPiece(ctx, it, rot, ox + state.hover.x * cell, oy + state.hover.y * cell, cell, { ghost: !ok, noLabel: true });
    if (ok) {
      ctx.strokeStyle = "#f3efe4";
      for (const [cx, cy] of cellsFor(it, rot, state.hover.x, state.hover.y)) ctx.strokeRect(ox + cx * cell + 2, oy + cy * cell + 2, cell - 4, cell - 4);
    }
    ctx.restore();
  }

  if (flash && performance.now() - flash.t < 350) {
    ctx.strokeStyle = "#ff6a00";
    ctx.lineWidth = 3;
    ctx.strokeRect(ox + flash.x * cell + 2, oy + flash.y * cell + 2, cell - 4, cell - 4);
    requestAnimationFrame(render);
  }
}

// ---------------------------------------------------------------- panels
function starStr(n) { return "★".repeat(n) + "☆".repeat(3 - n); }

function bestFor(key) {
  const local = loadLocal();
  const l = local.best?.[key];
  const lv = state.progress?.levels?.find?.((x) => x.levelId === key || x.level_id === key);
  const s = Math.max(l?.stars || 0, lv?.stars || lv?.best_stars || 0);
  return s;
}

function renderTripList() {
  const list = $("trip-list");
  list.innerHTML = "";
  list.className = "trip-list " + state.mode;
  if (state.mode === "campaign") {
    $("left-label").textContent = "TRAIL CAMPAIGN · 8 TRIPS";
    const local = loadLocal();
    const unlocked = Math.max(1, local.unlocked || 1);
    for (const t of TRIPS) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "trip";
      btn.setAttribute("aria-current", String(t.id === state.tripId));
      const stars = bestFor("trip:" + t.id);
      if (t.id > unlocked && !stars) btn.classList.add("fresh");
      btn.innerHTML = '<span class="num">' + String(t.id).padStart(2, "0") + '</span><span><span class="nm">' + t.name + '</span><span class="rg">' + t.region.toUpperCase() + " · " + t.w + "×" + t.h + '</span></span><span class="st">' + (stars ? "★".repeat(stars) : "☆☆☆") + "</span>";
      btn.addEventListener("click", () => { state.tripId = t.id; loadBoard(); });
      li.appendChild(btn);
      list.appendChild(li);
    }
  } else if (state.mode === "daily") {
    $("left-label").textContent = "UTC DAILY PACK";
    const li = document.createElement("li");
    li.innerHTML = '<div class="trip" aria-current="true"><span class="num">DAILY</span><span><span class="nm">Daily Pack</span><span class="rg">' + state.date + ' UTC</span></span><span class="st">' + (bestFor("daily:" + state.date) ? "★".repeat(bestFor("daily:" + state.date)) : "") + "</span></div>";
    list.appendChild(li);
  } else {
    $("left-label").textContent = "ENDLESS EXPEDITION";
    for (let r = Math.max(1, state.round - 2); r <= state.round + 3; r++) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "trip";
      btn.setAttribute("aria-current", String(r === state.round));
      btn.innerHTML = '<span class="num">LEG ' + String(r).padStart(2, "0") + '</span><span><span class="nm">Expedition Leg ' + r + '</span><span class="rg">SEEDED · ' + state.seed.toUpperCase() + '</span></span><span class="st"></span>';
      btn.addEventListener("click", () => { state.round = r; loadBoard(); });
      li.appendChild(btn);
      list.appendChild(li);
    }
  }
}

function drawGearIcon(cv, item, rot) {
  const r = rotationsOf(item.gear)[rot % rotationsOf(item.gear).length];
  const cell = Math.floor(Math.min(56 / r.w, 40 / r.h));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = r.w * cell, h = 42;
  cv.width = w * dpr; cv.height = h * dpr;
  cv.style.width = w + "px"; cv.style.height = h + "px";
  const c = cv.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawPiece(c, item, rot, 0, Math.floor((h - r.h * cell) / 2), cell, { noLabel: true });
}

function renderLocker() {
  const locker = $("locker");
  locker.innerHTML = "";
  let packed = 0;
  for (const uid of state.board.tray) {
    const item = itemByUid(uid);
    const g = GEAR[item.gear];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "gear" + (isPlaced(uid) ? " packed" : "");
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", String(state.selected === uid));
    btn.dataset.uid = uid;
    btn.title = g.name + " · " + g.grams + " g" + (item.essential ? " · essential" : "") + (item.optional ? " · optional comfort" : "");
    if (item.essential) btn.insertAdjacentHTML("beforeend", '<span class="tag ess">LID</span>');
    else if (item.optional) btn.insertAdjacentHTML("beforeend", '<span class="tag opt">OPT</span>');
    const cv = document.createElement("canvas");
    btn.appendChild(cv);
    btn.insertAdjacentHTML("beforeend", '<span class="lbl">' + g.short + '</span><span class="wt">' + (g.grams / 1000).toFixed(2) + " kg</span>");
    btn.addEventListener("click", () => {
      if (isPlaced(uid)) { pickUp(uid); return; }
      if (state.selected === uid) rotateSelected();
      else { state.selected = uid; audio.play("hardware-click"); renderAll(); }
    });
    locker.appendChild(btn);
    const rot = isPlaced(uid) ? state.placements[uid].rot : (state.rots[uid] || 0);
    drawGearIcon(cv, item, rot);
    if (isPlaced(uid)) packed++;
  }
  $("locker-count").textContent = packed + "/" + state.board.items.length;
}

function renderStats() {
  const b = state.board;
  const ev = evaluate(b, state.placements);
  const req = b.items.filter((i) => !i.optional);
  const packedReq = req.filter((i) => isPlaced(i.uid)).length;
  $("stat-weight").textContent = kg(ev.grams);
  $("stat-limit").textContent = kg(b.weightLimit);
  const pct = Math.min(100, (ev.grams / b.weightLimit) * 100);
  $("weight-fill").style.width = pct + "%";
  $("weight-bar").classList.toggle("over", ev.overweight);
  const reqGrams = req.reduce((s, i) => s + i.grams, 0);
  $("weight-req").style.left = Math.min(100, (reqGrams / b.weightLimit) * 100) + "%";
  $("stat-packed").textContent = packedReq + "/" + req.length + (ev.optionalCount ? " +" + ev.packedOptional : "");
  const ess = b.items.filter((i) => i.essential);
  const essPlaced = ess.filter((i) => isPlaced(i.uid));
  const lidOk = essPlaced.length === ess.length && ev.buried.length === 0;
  $("stat-lid").textContent = ess.length ? (essPlaced.length - ev.buried.length) + "/" + ess.length : "—";
  $("stat-lid").classList.toggle("bad", ev.buried.length > 0);
  const heavy = b.items.filter((i) => i.heavy);
  $("stat-low").textContent = b.heavyRule ? (heavy.filter((i) => isPlaced(i.uid)).length - ev.high.length) + "/" + heavy.length : "ANY";
  $("stat-low").classList.toggle("bad", ev.high.length > 0);
  const best = bestFor(b.key);
  $("stat-best").textContent = best ? starStr(best) : "—";
  $("trip-stars").textContent = ev.complete ? starStr(ev.stars) : "☆☆☆";
  $("m-weight").textContent = (ev.grams / 1000).toFixed(2);
  $("m-limit").textContent = (b.weightLimit / 1000).toFixed(2);
  $("m-lid").textContent = $("stat-lid").textContent;
  $("m-packed").textContent = $("stat-packed").textContent;
  $("m-stars").textContent = $("trip-stars").textContent;
  $("btn-seal").classList.toggle("ready", ev.complete && !state.sealed);

  if (state.mode === "campaign") {
    $("trip-kicker").textContent = "TRIP " + String(b.id).padStart(2, "0") + " · " + b.region.toUpperCase();
  } else if (state.mode === "daily") {
    $("trip-kicker").textContent = "UTC DAILY PACK · " + b.date + " · " + b.region.toUpperCase();
  } else {
    $("trip-kicker").textContent = "ENDLESS EXPEDITION · LEG " + String(b.round).padStart(2, "0") + " · " + b.region.toUpperCase();
  }
  $("trip-name").textContent = b.name;
  $("trip-size").textContent = b.w + "×" + b.h + " PACK";
  void lidOk;
}

function renderAll() {
  renderTripList();
  renderLocker();
  fitCanvas();
  render();
  renderStats();
}

// ---------------------------------------------------------------- sealing
async function postJson(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

function recordBest(key, stars, score) {
  const local = loadLocal();
  const best = { ...(local.best || {}) };
  if (!best[key] || stars > best[key].stars) best[key] = { stars, score };
  const patch = { best };
  if (state.mode === "campaign") patch.unlocked = Math.max(local.unlocked || 1, Math.min(TRIPS.length, state.tripId + 1));
  saveLocal(patch);
}

const IRL = {
  tent: "Ultralight 2P backpacking tent",
  bag: "Down quilt / sleeping bag",
  power: "Compact power station",
  stove: "Canister backpacking stove",
  lamp: "Rechargeable headlamp",
  aid: "Trail first-aid kit",
  shell: "Packable rain shell",
  filter: "Squeeze water filter",
  pot: "Titanium cook pot",
  fuel: "Isobutane fuel canister",
  rope: "Reflective cordage",
  chair: "Ultralight camp chair",
  pillow: "Inflatable camp pillow",
  lantern: "Collapsible camp lantern"
};

function showResult(ev, scoring, shareCard, streak) {
  const b = state.board;
  $("result-kicker").textContent = state.mode === "daily" ? "DAILY PACK · " + b.date : state.mode === "endless" ? "LEG " + b.round + " COMPLETE" : "TRIP " + String(b.id).padStart(2, "0") + " COMPLETE";
  $("result-title").textContent = ev.stars === 3 ? "Perfect Load-Out" : "Pack Sealed";
  $("result-stars").textContent = starStr(ev.stars);
  $("result-score").textContent = String(scoring.score);
  $("result-weight").textContent = kg(ev.grams);
  $("result-fill").textContent = scoring.fillPct + "%";
  $("result-streak").textContent = streak + "d";
  if (shareCard) {
    state.shareText = shareCard;
    $("share-card").textContent = shareCard;
    $("share-card").hidden = false;
    $("btn-share").hidden = false;
  } else {
    $("share-card").hidden = true;
    $("btn-share").hidden = true;
  }
  $("btn-next").textContent = state.mode === "endless" ? "NEXT LEG" : state.mode === "daily" ? "TRY EXPEDITION" : state.tripId >= TRIPS.length ? "ENDLESS EXPEDITION" : "NEXT TRIP";
  const list = $("irl-list");
  list.innerHTML = "";
  const seen = new Set();
  for (const uid of b.tray) {
    if (!isPlaced(uid)) continue;
    const gear = itemByUid(uid).gear;
    if (seen.has(gear)) continue;
    seen.add(gear);
    if (list.children.length >= 5) break;
    const li = document.createElement("li");
    li.innerHTML = "<span>" + IRL[gear] + '</span><button type="button" class="irl-link" disabled aria-disabled="true">LINK PLACEHOLDER</button>';
    list.appendChild(li);
  }
  $("irl-card").hidden = state.irlHidden;
  document.querySelector(".result-card").classList.toggle("no-irl", state.irlHidden);
  $("result").hidden = false;
}

async function sealPack() {
  const b = state.board;
  const ev = evaluate(b, state.placements);
  if (!ev.complete) {
    audio.play("alarm-buzz");
    afterChange();
    if (ev.missing.length) setStatus("CAN'T SEAL — " + ev.missing.length + " REQUIRED ITEM(S) STILL IN THE LOCKER");
    return;
  }
  state.sealed = true;
  $("seal-line").textContent = "PACK SEALED";
  audio.play("synth-chime", { step: 5 });
  const timeMs = Math.round(performance.now() - state.startedAt);
  let scoring = scoreRun(b, ev, timeMs);
  let shareCard = null;
  let streak = 0;
  try {
    const { res, data } = await postJson("/api/pack", {
      expectedRevision: state.revision,
      mode: state.mode,
      tripId: state.tripId,
      id: state.tripId,
      date: state.date,
      round: state.round,
      seed: state.seed,
      placements: state.placements,
      timeMs
    });
    if (res.status === 409 && typeof data.currentRevision === "number") {
      state.revision = data.currentRevision;
      const retry = await postJson("/api/pack", { expectedRevision: state.revision, mode: state.mode, tripId: state.tripId, id: state.tripId, date: state.date, round: state.round, seed: state.seed, placements: state.placements, timeMs });
      if (retry.data && typeof retry.data.revision === "number") state.revision = retry.data.revision;
      if (retry.data?.shareCard) shareCard = retry.data.shareCard;
      if (retry.data?.state) { state.progress = retry.data.state; streak = retry.data.state.streak?.currentStreak || 0; }
    } else if (data && data.authoritative) {
      state.revision = data.revision;
      state.progress = data.state;
      shareCard = data.shareCard;
      streak = data.state?.streak?.currentStreak || 0;
    } else if (data && typeof data.revision === "number") {
      state.revision = data.revision;
    }
  } catch {}
  if (state.mode === "daily" && !shareCard) shareCard = buildDailyShareCard(state.date, b, ev, streak);
  recordBest(b.key, ev.stars, scoring.score);
  renderTripList();
  showResult(ev, scoring, shareCard, streak);
}

function nextBoard() {
  if (state.mode === "campaign") {
    if (state.tripId >= TRIPS.length) { setMode("endless"); return; }
    state.tripId++;
  } else if (state.mode === "endless") {
    state.round++;
  } else {
    setMode("endless");
    return;
  }
  loadBoard();
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode").forEach((m) => m.setAttribute("aria-pressed", String(m.dataset.mode === mode)));
  loadBoard();
}

// ---------------------------------------------------------------- input
function cellFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor((e.clientX - rect.left - layout.ox) / layout.cell);
  const y = Math.floor((e.clientY - rect.top - layout.oy) / layout.cell);
  if (x < 0 || y < 0 || x >= state.board.w || y >= state.board.h) return null;
  return { x, y };
}

canvas.addEventListener("pointermove", (e) => {
  const c = cellFromEvent(e);
  const prev = state.hover;
  state.hover = c;
  if ((prev?.x !== c?.x) || (prev?.y !== c?.y)) render();
});
canvas.addEventListener("pointerleave", () => { state.hover = null; render(); });
canvas.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  const c = cellFromEvent(e);
  if (!c) return;
  const grid = occupantGrid();
  const occ = grid[c.y][c.x];
  if (occ && occ !== "#") {
    if (state.selected && !isPlaced(state.selected)) {
      // try placing over? no — pick up occupant instead
    }
    pickUp(occ);
    return;
  }
  placeSelected(c.x, c.y);
});

window.addEventListener("keydown", (e) => {
  if (e.target && /input|textarea/i.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === "r") rotateSelected();
  else if (k === "u") undo();
  else if (k === "h") showHint();
  else if (k === "enter") sealPack();
  else if (k === "escape") $("result").hidden = true;
});

$("btn-rotate").addEventListener("click", rotateSelected);
$("btn-undo").addEventListener("click", undo);
$("btn-reset").addEventListener("click", resetPack);
$("btn-hint").addEventListener("click", showHint);
$("btn-seal").addEventListener("click", sealPack);
$("btn-next").addEventListener("click", nextBoard);
$("btn-close-result").addEventListener("click", () => { $("result").hidden = true; state.sealed = false; });
$("btn-hide-irl").addEventListener("click", () => {
  state.irlHidden = true;
  $("irl-card").hidden = true;
  document.querySelector(".result-card").classList.add("no-irl");
});
$("btn-share").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(state.shareText); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
});
$("btn-mute").addEventListener("click", () => {
  const m = audio.toggleMute();
  $("btn-mute").textContent = m ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(m));
});
document.querySelectorAll(".mode").forEach((m) => m.addEventListener("click", () => setMode(m.dataset.mode)));
window.addEventListener("resize", () => { fitCanvas(); render(); renderLocker(); });

async function boot() {
  try {
    const res = await fetch("/api/state");
    if (res.ok) {
      const data = await res.json();
      if (typeof data.revision === "number") state.revision = data.revision;
      state.progress = data;
      const s = data.streak?.currentStreak ?? data.streak?.current ?? 0;
      $("streak-chip").textContent = "STREAK " + s + "d";
    }
  } catch {}
  if (audio.isMuted?.()) {
    $("btn-mute").textContent = "SOUND OFF";
    $("btn-mute").setAttribute("aria-pressed", "true");
  }
  setMode("campaign");
}

window.__CAMPPACK__ = {
  state,
  setMode,
  loadBoard,
  rotateSelected,
  sealPack,
  showHint,
  evaluate: () => evaluate(state.board, state.placements),
  placeUid(uid, rot, x, y) { state.placements[uid] = { rot, x, y }; afterChange(); },
  applySolution(skip = 0) {
    const sol = state.board.solution;
    const uids = state.board.tray.filter((u) => sol[u]);
    state.placements = {};
    uids.slice(0, Math.max(0, uids.length - skip)).forEach((u) => { state.placements[u] = { ...sol[u] }; });
    state.selected = uids.find((u) => !state.placements[u]) || uids[0];
    afterChange();
  },
  showResultCard() { return sealPack(); }
};

window.__FORGE_SMOKE__ = async () => {
  const b = state.board;
  const ev0 = evaluate(b, {});
  state.placements = JSON.parse(JSON.stringify(b.solution));
  const ev = evaluate(b, state.placements);
  state.placements = {};
  afterChange();
  return { ok: Boolean(b && b.items.length >= 5 && ev.complete && !ev0.complete), items: b.items.length, stars: ev.stars, size: b.w + "x" + b.h };
};

boot();

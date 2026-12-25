import {
  RINGS, SECTORS, SYMMETRIES, CHAMBERS, createGame, startCampaign, getChamber, getDailyChamber, getEndlessChamber,
  applyAction, cloneGame, seamSectors, isSeamSector, cellKind, isBlocked, portalLocked, starsFor, buildShareCard,
  utcDateKey, solveChamber
} from "./shared/kaleido.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("chamber");
const ctx = canvas.getContext("2d");

const COL = {
  obsidian: "#0b0d12", ivory: "#f4efe4", turquoise: "#00f5d4", vermilion: "#ff3b30", gold: "#ffb703", dim: "#cfc8b8"
};

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

// ---------------------------------------------------------------- audio
let actx = null;
let muted = store.get("kaleidoshift_muted", false);
let master = null;
function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
    master = actx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(actx.destination);
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function tone(freq, dur, type = "triangle", gain = 0.18, when = 0, slide = null) {
  const ac = audio();
  if (!ac || muted) return;
  const t0 = ac.currentTime + when;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
// Lydian / pentatonic hybrid; symmetry dial shifts the interval set.
const SCALE = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18];
const SYM_ROTATE = { 1: 0, 2: 1, 4: 2, 6: 4 };
function noteFreq(step, sym) {
  const idx = Math.abs(step + SYM_ROTATE[sym]) % SCALE.length;
  const oct = Math.floor(Math.abs(step) / SCALE.length);
  return 220 * Math.pow(2, (SCALE[idx] + 12 * oct) / 12);
}
let arpStep = 0;
let arpTimer = null;
function startArp() {
  if (arpTimer) return;
  arpTimer = setInterval(() => {
    if (!game || muted) return;
    const pattern = [0, 2, 4, 6, 4, 2, 7, 4];
    const s = pattern[arpStep % pattern.length] + (game.shards % 3);
    arpStep++;
    tone(noteFreq(s, game.sym), 0.28, game.inverted ? "sine" : "triangle", 0.045);
    if (arpStep % 4 === 0) tone(noteFreq(s, game.sym) / 2, 0.5, "sine", 0.035);
  }, 260);
}
function sfx(kind) {
  if (!game) return;
  if (kind === "move") tone(noteFreq(game.moves % 7, game.sym), 0.12, "triangle", 0.12);
  if (kind === "blocked") tone(110, 0.12, "square", 0.06, 0, 80);
  if (kind === "fold") { [0, 2, 4, 6].forEach((s, i) => tone(noteFreq(s, game.sym), 0.3, "sawtooth", 0.06, i * 0.05)); }
  if (kind === "invert" || kind === "seam") { tone(180, 0.6, "sine", 0.16, 0, 720); tone(720, 0.6, "triangle", 0.08, 0.05, 180); }
  if (kind === "shard") { tone(1320, 0.25, "sine", 0.12); tone(1760, 0.35, "sine", 0.08, 0.06); }
  if (kind === "key") { tone(880, 0.2, "triangle", 0.14); tone(1174, 0.3, "triangle", 0.12, 0.1); }
  if (kind === "portal") { [0, 4, 6, 7, 11].forEach((s, i) => tone(noteFreq(s, game.sym) * 2, 0.9, "sine", 0.1, i * 0.08)); }
  if (kind === "jump") tone(noteFreq(3, game.sym), 0.18, "triangle", 0.1, 0, noteFreq(6, game.sym));
}
function syncMute() {
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
  if (master) master.gain.value = muted ? 0 : 0.5;
}

// ---------------------------------------------------------------- state
let mode = "campaign";
let chamberId = 1;
let game = null;
let revision = 0;
let history = [];
let progress = store.get("kaleidoshift_progress", {});
let endlessDepth = 1;
let endlessScore = 0;
let endlessSeed = 1337;
const dailyDate = utcDateKey();
let anim = { fold: 0, invert: 0, shake: 0 };
let particles = [];
let startedAt = Date.now();
let submitted = false;

function loadChamber() {
  history = [];
  submitted = false;
  startedAt = Date.now();
  $("banner").hidden = true;
  if (mode === "campaign") game = startCampaign(chamberId);
  else if (mode === "daily") game = createGame(getDailyChamber(dailyDate));
  else game = createGame(getEndlessChamber(endlessDepth, endlessSeed));
  renderAll();
}

// ---------------------------------------------------------------- actions
function act(action) {
  if (!game) return;
  audio(); startArp();
  if (game.status !== "playing") return;
  const before = cloneGame(game);
  const ok = applyAction(game, action);
  if (!ok) { sfx("blocked"); anim.shake = 1; return; }
  history.push(before);
  if (history.length > 200) history.shift();
  const ev = game.events || [];
  if (action.startsWith("sym")) { sfx("fold"); anim.fold = 1; }
  else if (ev.includes("seam") || action === "invert") { sfx("invert"); anim.invert = 1; burst(game.ring, game.sector, COL.turquoise); }
  else if (action === "jump") sfx("jump");
  else sfx("move");
  if (ev.includes("shard")) { sfx("shard"); burst(game.ring, game.sector, COL.gold); }
  if (ev.includes("key")) sfx("key");
  if (game.status === "won") onWin();
  renderAll();
}
function undo() {
  if (!history.length || !game || game.status !== "playing") return;
  game = history.pop();
  renderAll();
}
function burst(r, s, color) {
  for (let i = 0; i < 14; i++) particles.push({ r, s, a: Math.random() * Math.PI * 2, v: 0.6 + Math.random() * 1.4, life: 1, color });
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  return { status: res.status, data };
}

async function submit(body) {
  body.expectedRevision = revision;
  let res = await api("./api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 409 && res.data) {
    body.expectedRevision = res.data.currentRevision;
    res = await api("./api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  }
  if (res.data && Number.isInteger(res.data.revision)) revision = res.data.revision;
  return res;
}

async function onWin() {
  sfx("portal");
  const stars = starsFor(game);
  const score = Math.max(100, 2000 - game.moves * 40 + game.shards * 150 + stars * 200);
  const banner = $("banner");
  banner.hidden = false;
  if (mode === "campaign") {
    progress[chamberId] = Math.max(progress[chamberId] || 0, stars);
    store.set("kaleidoshift_progress", progress);
    banner.innerHTML = "CHAMBER ALIGNED<div></div><small>" + "◈".repeat(stars) + "◇".repeat(3 - stars) + " · " + game.moves + " moves · par " + game.chamber.par + "</small><small>" + (chamberId < 6 ? "Next chamber unlocked" : "Campaign complete") + "</small>";
    if (!submitted) { submitted = true; submit({ mode: "campaign", chamberId, stars, score, timeMs: Date.now() - startedAt }).catch(() => {}); }
  } else if (mode === "daily") {
    const card = buildShareCard(game, dailyDate);
    $("share-card").textContent = card;
    store.set("kaleidoshift_daily_" + dailyDate, card);
    banner.innerHTML = "MIRAGE ESCAPED<small>" + "◈".repeat(stars) + "◇".repeat(3 - stars) + " · " + game.moves + " moves</small>";
    if (!submitted) { submitted = true; submit({ mode: "daily", date: dailyDate, won: true, stars, score, timeMs: Date.now() - startedAt, shareCard: card }).catch(() => {}); }
  } else {
    endlessScore += score;
    banner.innerHTML = "MANDALA " + endlessDepth + " FOLDED<small>Score " + endlessScore + "</small><small>Tap Endless Mandala or Restart for the next depth</small>";
    const best = Math.max(store.get("kaleidoshift_endless_best", 0), endlessDepth);
    store.set("kaleidoshift_endless_best", best);
    if (!submitted) { submitted = true; submit({ mode: "endless", depth: endlessDepth, score: endlessScore }).catch(() => {}); }
    endlessDepth++;
  }
  renderLists();
}

// ---------------------------------------------------------------- rendering
let viewSym = 1;
function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = Math.max(200, Math.round(rect.width * dpr));
  if (canvas.width !== size) { canvas.width = size; canvas.height = size; }
}

function cellPath(cx, cy, r0, r1, a0, a1) {
  ctx.beginPath();
  ctx.arc(cx, cy, r1, a0, a1);
  ctx.arc(cx, cy, r0, a1, a0, true);
  ctx.closePath();
}
function cellCenter(cx, cy, R, r, s) {
  const band = R / (RINGS + 0.55);
  const rr = band * (r + 1.05);
  const a = ((s + 0.5) / SECTORS) * Math.PI * 2 - Math.PI / 2;
  return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, a];
}

function draw(t) {
  resizeCanvas();
  const W = canvas.width;
  const cx = W / 2, cy = W / 2;
  const R = W * 0.47;
  ctx.clearRect(0, 0, W, W);
  if (!game) return;
  const ch = game.chamber;
  const inv = game.inverted;
  const resonance = Math.min(1, game.shards / 3);

  // background field: figure = obsidian void, ground = ivory void
  ctx.fillStyle = inv ? COL.ivory : COL.obsidian;
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2); ctx.fill();

  // animated concentric moire rings
  const spin = t * 0.00012 * (1 + game.sym * 0.25);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.04, 0, Math.PI * 2); ctx.clip();
  for (let i = 0; i < 26; i++) {
    const rr = R * (0.08 + i * 0.04);
    ctx.lineWidth = Math.max(1, W * 0.0016);
    ctx.strokeStyle = inv ? "rgba(11,13,18," + (0.10 + resonance * 0.12) + ")" : "rgba(244,239,228," + (0.07 + resonance * 0.12) + ")";
    ctx.beginPath();
    ctx.arc(cx + Math.cos(spin * 3 + i) * W * 0.006 * (1 + resonance * 3), cy + Math.sin(spin * 2 + i * 0.7) * W * 0.006 * (1 + resonance * 3), rr, 0, Math.PI * 2);
    ctx.stroke();
  }
  // moire spokes
  const spokes = 24 * (game.sym === 1 ? 1 : 1);
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2 + spin;
    ctx.strokeStyle = inv ? "rgba(11,13,18,0.07)" : "rgba(0,245,212,0.07)";
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.stroke();
  }
  ctx.restore();

  const band = R / (RINGS + 0.55);
  const innerCore = band * 0.55;
  const foldEase = anim.fold > 0 ? anim.fold : 0;
  const rot = foldEase * (Math.PI / 12) * Math.sin(foldEase * Math.PI);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.translate(-cx, -cy);

  for (let r = 0; r < RINGS; r++) {
    const r0 = innerCore + band * r;
    const r1 = r === RINGS - 1 ? R * 1.0 : innerCore + band * (r + 1) - band * 0.06;
    for (let s = 0; s < SECTORS; s++) {
      const a0 = (s / SECTORS) * Math.PI * 2 - Math.PI / 2 + 0.006;
      const a1 = ((s + 1) / SECTORS) * Math.PI * 2 - Math.PI / 2 - 0.006;
      const seam = isSeamSector(s, game.sym, ch);
      const kind = cellKind(ch, game.sym, r, s);
      const blocked = isBlocked(game, r, s);
      if (seam) {
        cellPath(cx, cy, r0, r1, a0, a1);
        ctx.fillStyle = COL.turquoise;
        ctx.globalAlpha = 0.85;
        ctx.fill();
        ctx.globalAlpha = 1;
        // hatch
        ctx.save(); ctx.clip();
        ctx.strokeStyle = "rgba(11,13,18,0.55)"; ctx.lineWidth = 1;
        for (let k = -W; k < W * 2; k += 6) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k - W, W); ctx.stroke(); }
        ctx.restore();
        continue;
      }
      if (kind === "solid") {
        cellPath(cx, cy, r0, r1, a0, a1);
        if (!inv) {
          ctx.fillStyle = COL.ivory; ctx.fill();
          // op-art line engraving on glass
          ctx.save(); ctx.clip();
          ctx.strokeStyle = "rgba(11,13,18,0.35)"; ctx.lineWidth = 1;
          const [mx, my] = cellCenter(cx, cy, R, r, s);
          for (let k = 1; k <= 3; k++) { ctx.beginPath(); ctx.arc(mx, my, k * band * 0.13, 0, Math.PI * 2); ctx.stroke(); }
          ctx.restore();
          ctx.strokeStyle = COL.obsidian; ctx.lineWidth = Math.max(1, W * 0.002); ctx.stroke();
        } else {
          // solid becomes a negative obsidian hole in the ivory ground
          ctx.fillStyle = COL.obsidian; ctx.fill();
          ctx.save(); ctx.clip();
          ctx.strokeStyle = "rgba(244,239,228,0.28)"; ctx.lineWidth = 1;
          const [mx, my] = cellCenter(cx, cy, R, r, s);
          for (let k = 1; k <= 3; k++) { ctx.beginPath(); ctx.arc(mx, my, k * band * 0.13, 0, Math.PI * 2); ctx.stroke(); }
          ctx.restore();
          ctx.strokeStyle = COL.ivory; ctx.lineWidth = Math.max(1, W * 0.002); ctx.stroke();
        }
      } else if (kind === "laser") {
        cellPath(cx, cy, r0, r1, a0, a1);
        if (!inv) {
          ctx.fillStyle = COL.vermilion; ctx.fill();
          ctx.strokeStyle = COL.ivory; ctx.lineWidth = 1; ctx.stroke();
        } else {
          ctx.fillStyle = COL.ivory; ctx.fill();
          ctx.strokeStyle = COL.vermilion; ctx.lineWidth = 3; ctx.stroke();
          ctx.save(); ctx.clip();
          ctx.strokeStyle = "rgba(255,59,48,0.7)"; ctx.lineWidth = 1.5;
          for (let k = -W; k < W * 2; k += 8) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + W, W); ctx.stroke(); }
          ctx.restore();
        }
      } else {
        // void / key / shard cell
        if (inv && kind === "empty") {
          cellPath(cx, cy, r0, r1, a0, a1);
          ctx.fillStyle = COL.ivory; ctx.fill();
          ctx.save(); ctx.clip();
          ctx.strokeStyle = "rgba(11,13,18,0.20)"; ctx.lineWidth = 1;
          for (let k = -W; k < W * 2; k += 7) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + W, W); ctx.stroke(); }
          ctx.restore();
          ctx.strokeStyle = "rgba(11,13,18,0.55)"; ctx.lineWidth = 1; ctx.stroke();
        } else if (!inv) {
          cellPath(cx, cy, r0, r1, a0, a1);
          ctx.strokeStyle = "rgba(244,239,228,0.10)"; ctx.lineWidth = 1; ctx.stroke();
        } else {
          cellPath(cx, cy, r0, r1, a0, a1);
          ctx.fillStyle = COL.ivory; ctx.fill();
        }
      }
      void blocked;
      // key / shard glyphs
      if (kind === "key" && !game.keyTaken) {
        const [mx, my] = cellCenter(cx, cy, R, r, s);
        const sz = band * 0.28;
        ctx.save(); ctx.translate(mx, my); ctx.rotate(t * 0.001);
        ctx.fillStyle = COL.gold; ctx.strokeStyle = inv ? COL.ivory : COL.obsidian; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, -sz); ctx.lineTo(sz * 0.7, 0); ctx.lineTo(0, sz); ctx.lineTo(-sz * 0.7, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      if (kind === "shard") {
        const sid = (r * SECTORS + s) + "@" + game.sym;
        if (!game.shardTaken.has(sid)) {
          const [mx, my] = cellCenter(cx, cy, R, r, s);
          const sz = band * 0.2;
          ctx.save(); ctx.translate(mx, my); ctx.rotate(-t * 0.0015);
          ctx.strokeStyle = COL.gold; ctx.lineWidth = 2;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; const x = Math.cos(a) * sz, y = Math.sin(a) * sz; if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
          ctx.closePath(); ctx.stroke();
          ctx.fillStyle = COL.gold; ctx.beginPath(); ctx.arc(0, 0, sz * 0.3, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  // radial fold lines
  for (const s of seamSectors(game.sym, ch)) {
    const a = (s / SECTORS) * Math.PI * 2 - Math.PI / 2;
    ctx.strokeStyle = COL.turquoise; ctx.lineWidth = Math.max(2, W * 0.004);
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * innerCore * 0.4, cy + Math.sin(a) * innerCore * 0.4); ctx.lineTo(cx + Math.cos(a) * R * 1.02, cy + Math.sin(a) * R * 1.02); ctx.stroke();
  }

  // portal
  {
    const [pr, ps] = ch.portal;
    const [mx, my] = cellCenter(cx, cy, R, pr, ps);
    const locked = portalLocked(game);
    const sz = band * 0.36;
    ctx.save(); ctx.translate(mx, my);
    for (let k = 0; k < 3; k++) {
      ctx.strokeStyle = locked ? COL.vermilion : COL.turquoise;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, sz * (1 - k * 0.28), t * 0.001 * (k % 2 ? -1 : 1), t * 0.001 * (k % 2 ? -1 : 1) + Math.PI * 1.5); ctx.stroke();
    }
    ctx.fillStyle = locked ? COL.vermilion : COL.gold;
    ctx.beginPath(); ctx.arc(0, 0, sz * 0.18, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // player shard
  {
    const [mx, my] = cellCenter(cx, cy, R, game.ring, game.sector);
    const sz = band * 0.3 * (anim.shake > 0 ? 1 + anim.shake * 0.2 : 1);
    ctx.save(); ctx.translate(mx, my);
    const [, , a] = cellCenter(cx, cy, R, game.ring, game.sector);
    ctx.rotate(a + Math.PI / 2 + (game.facing < 0 ? Math.PI : 0));
    ctx.shadowColor = COL.turquoise; ctx.shadowBlur = W * 0.02;
    ctx.fillStyle = inv ? COL.turquoise : COL.gold;
    ctx.strokeStyle = inv ? COL.ivory : COL.obsidian;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sz, 0); ctx.lineTo(-sz * 0.6, sz * 0.7); ctx.lineTo(-sz * 0.25, 0); ctx.lineTo(-sz * 0.6, -sz * 0.7); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // particles
  particles = particles.filter((p) => p.life > 0);
  for (const p of particles) {
    const [mx, my] = cellCenter(cx, cy, R, p.r, p.s);
    const d = (1 - p.life) * band * 1.6 * p.v;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(mx + Math.cos(p.a) * d - 2, my + Math.sin(p.a) * d - 2, 4, 4);
    p.life -= 0.03;
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // outer rim ticks
  ctx.strokeStyle = inv ? COL.ivory : COL.ivory; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.045, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const l = i % 4 === 0 ? 0.035 : 0.018;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 1.045, cy + Math.sin(a) * R * 1.045); ctx.lineTo(cx + Math.cos(a) * R * (1.045 + l), cy + Math.sin(a) * R * (1.045 + l)); ctx.stroke();
  }
  // core
  ctx.fillStyle = inv ? COL.obsidian : COL.ivory;
  ctx.beginPath(); ctx.arc(cx, cy, innerCore * 0.8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = COL.vermilion;
  ctx.beginPath(); ctx.arc(cx, cy, innerCore * 0.3, 0, Math.PI * 2); ctx.fill();

  anim.fold = Math.max(0, anim.fold - 0.03);
  anim.invert = Math.max(0, anim.invert - 0.04);
  anim.shake = Math.max(0, anim.shake - 0.1);
  viewSym = game.sym;
}

function loop(t) { draw(t); requestAnimationFrame(loop); }

// ---------------------------------------------------------------- UI
function renderLists() {
  const list = $("chamber-list");
  list.innerHTML = "";
  for (const c of CHAMBERS) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const st = progress[c.id] || 0;
    const unlocked = c.id === 1 || (progress[c.id - 1] || 0) > 0 || store.get("kaleidoshift_unlock_all", false);
    b.disabled = !unlocked;
    b.className = mode === "campaign" && c.id === chamberId ? "current" : "";
    b.innerHTML = "<span>" + String(c.id).padStart(2, "0") + " · " + c.name + "</span><span class=\"stars\">" + "◈".repeat(st) + "◇".repeat(3 - st) + "</span>";
    b.addEventListener("click", () => { chamberId = c.id; mode = "campaign"; setMode("campaign", true); });
    li.appendChild(b);
    list.appendChild(li);
  }
  $("endless-best").textContent = "BEST DEPTH " + store.get("kaleidoshift_endless_best", 0);
  $("endless-depth").textContent = "MANDALA " + endlessDepth;
  const saved = store.get("kaleidoshift_daily_" + dailyDate, null);
  if (saved && $("share-card").textContent.startsWith("Escape")) $("share-card").textContent = saved;
}

function renderAll() {
  if (!game) return;
  const ch = game.chamber;
  $("mode-kicker").textContent = mode === "campaign" ? "CHAMBER " + String(ch.id).padStart(2, "0") : mode === "daily" ? "UTC DAILY MIRAGE" : "ENDLESS MANDALA";
  $("mode-title").textContent = ch.name;
  $("mode-brief").textContent = ch.lesson || "";
  $("lesson-hint").textContent = ch.lesson || "";
  $("sym-readout").textContent = "SYMMETRY " + game.sym + "×";
  $("polarity-readout").textContent = game.inverted ? "GROUND · INVERTED" : "FIGURE";
  $("move-readout").textContent = "MOVES " + game.moves;
  $("stat-moves").textContent = game.moves;
  $("stat-par").textContent = ch.par || "—";
  $("stat-folds").textContent = game.folds;
  $("stat-inverts").textContent = game.inverts + game.seamCrossings;
  $("stat-shards").textContent = game.shards;
  $("stat-key").textContent = game.keysTotal ? (game.keyTaken ? "HELD" : "NEEDED") : "NONE";
  const lamp = $("polarity-lamp");
  lamp.classList.toggle("ground", game.inverted);
  lamp.querySelector("span").textContent = game.inverted ? "GROUND · WALK THE VOID" : "FIGURE · WALK THE GLASS";
  $("resonance-fill").style.width = Math.min(100, game.shards * 34) + "%";
  for (const b of document.querySelectorAll(".dial-key")) {
    const n = Number(b.dataset.sym);
    b.classList.toggle("active", n === game.sym);
    b.disabled = !(ch.allowedSym || SYMMETRIES).includes(n);
  }
  $("btn-invert").classList.toggle("armed", true);
  renderLists();
}

function setMode(next, keepChamber = false) {
  mode = next;
  for (const b of document.querySelectorAll(".mode")) b.classList.toggle("active", b.dataset.mode === mode);
  $("daily-panel").hidden = mode !== "daily";
  $("endless-panel").hidden = mode !== "endless";
  $("chamber-list").hidden = mode !== "campaign";
  $("left-label").textContent = mode === "campaign" ? "NON-EUCLIDEAN CAMPAIGN" : mode === "daily" ? "DAILY MIRAGE" : "ENDLESS MANDALA";
  if (mode === "daily") { $("daily-date").textContent = dailyDate; $("daily-par").textContent = "PAR " + getDailyChamber(dailyDate).par; }
  if (mode === "endless" && !keepChamber) { /* keep depth */ }
  loadChamber();
}

// ---------------------------------------------------------------- input
window.addEventListener("keydown", (e) => {
  const k = e.key;
  const map = { ArrowRight: "cw", d: "cw", D: "cw", ArrowLeft: "ccw", a: "ccw", A: "ccw", ArrowUp: "in", w: "in", W: "in", ArrowDown: "out", s: "out", S: "out" };
  if (map[k]) { e.preventDefault(); act(map[k]); }
  else if (k === "Shift") { e.preventDefault(); act("jump"); }
  else if (k === " ") { e.preventDefault(); act("invert"); }
  else if (["1", "2", "3", "4"].includes(k)) { e.preventDefault(); act("sym" + [1, 2, 4, 6][Number(k) - 1]); }
  else if (k === "z" || k === "Z" || k === "u" || k === "U") { undo(); }
  else if (k === "j" || k === "J") { act("jump"); }
});
for (const b of document.querySelectorAll(".pad")) b.addEventListener("click", () => act(b.dataset.act));
for (const b of document.querySelectorAll(".dial-key")) b.addEventListener("click", () => act("sym" + b.dataset.sym));
$("btn-invert").addEventListener("click", () => act("invert"));
$("btn-restart").addEventListener("click", () => { if (mode === "endless" && game && game.status === "won") { loadChamber(); } else loadChamber(); });
$("btn-mute").addEventListener("click", () => { muted = !muted; store.set("kaleidoshift_muted", muted); syncMute(); });
for (const b of document.querySelectorAll(".mode")) b.addEventListener("click", () => setMode(b.dataset.mode));
$("btn-share").addEventListener("click", async () => {
  const text = $("share-card").textContent;
  try { await navigator.clipboard.writeText(text); $("btn-share").textContent = "COPIED"; setTimeout(() => { $("btn-share").textContent = "COPY SHARE CARD"; }, 1200); } catch {}
});

// swipe on canvas
let touchStart = null;
canvas.addEventListener("pointerdown", (e) => { touchStart = [e.clientX, e.clientY]; });
canvas.addEventListener("pointerup", (e) => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart[0], dy = e.clientY - touchStart[1];
  touchStart = null;
  if (Math.hypot(dx, dy) < 24) return;
  if (Math.abs(dx) > Math.abs(dy)) act(dx > 0 ? "cw" : "ccw");
  else act(dy > 0 ? "out" : "in");
});

// ---------------------------------------------------------------- boot
async function boot() {
  syncMute();
  try {
    const res = await api("./api/state");
    if (res.data && Number.isInteger(res.data.revision)) revision = res.data.revision;
    if (res.data && Array.isArray(res.data.levels)) {
      for (const lv of res.data.levels) {
        const m = /^chamber:(\d+)$/.exec(lv.levelId || lv.level_id || "");
        if (m) progress[m[1]] = Math.max(progress[m[1]] || 0, lv.stars || 0);
      }
    }
  } catch {}
  setMode("campaign");
  requestAnimationFrame(loop);
}
boot();

window.__FORGE_SMOKE__ = () => {
  const ok = !!game && canvas.width > 0 && document.documentElement.scrollWidth <= window.innerWidth + 1;
  return { ok, mode, chamber: game ? game.chamber.name : null, sym: game ? game.sym : null, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth };
};

window.__KALEIDO__ = {
  stageDemo() {
    // Mid-fold demo: Prism Vault folded to 6x, shard standing in inverted ground after a seam crossing.
    store.set("kaleidoshift_unlock_all", true);
    mode = "campaign"; chamberId = 4;
    for (const b of document.querySelectorAll(".mode")) b.classList.toggle("active", b.dataset.mode === "campaign");
    game = startCampaign(4);
    history = [];
    for (const a of ["ccw", "sym6", "ccw", "in"]) applyAction(game, a);
    $("banner").hidden = true;
    anim.fold = 0;
    renderAll();
    draw(performance.now());
    return { sym: game.sym, inverted: game.inverted, pos: [game.ring, game.sector] };
  },
  state() { return game ? { ring: game.ring, sector: game.sector, sym: game.sym, inverted: game.inverted, status: game.status, moves: game.moves } : null; },
  act
};

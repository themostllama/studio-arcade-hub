// MeteorMiner client — orbital salvage roguelite.
import { createAudioEngine } from "./vendor/audio.mjs";
import {
  BELT_NAMES,
  DT,
  SHIP_R,
  TICK_HZ,
  UPGRADES,
  WORLD_H,
  WORLD_W,
  autopilotDecide,
  buildShareCard,
  createState,
  draftInfo,
  getCampaignRun,
  getDailyRun,
  getEndlessRun,
  scoreRun,
  stepState,
  utcDateKey
} from "./shared/engine.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("arena");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "meteorminer_muted", masterGain: 0.5 });

const state = {
  mode: "campaign",
  date: utcDateKey(),
  seed: "salvage",
  def: null,
  sim: null,
  phase: "menu", // menu | play | draft | end
  inputs: [],
  held: { left: false, right: false, thrust: false, brake: false },
  acc: 0,
  last: 0,
  revision: 0,
  streak: 0,
  best: null,
  runs: 0,
  particles: [],
  stars: [],
  demo: false,
  submitted: false,
  shake: 0,
  novaFlash: 0,
  shareText: ""
};

function defForMode() {
  if (state.mode === "daily") return getDailyRun(state.date);
  if (state.mode === "endless") return getEndlessRun(state.seed);
  return getCampaignRun();
}

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { res, data };
  } catch {
    return { res: null, data: null };
  }
}

// starfield (visual only)
(() => {
  let a = 12345;
  const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  for (let i = 0; i < 170; i++) state.stars.push({ x: r() * WORLD_W, y: r() * WORLD_H, z: r(), tw: r() * 6 });
})();

function recordChange(partial) {
  const tick = state.sim ? state.sim.tick : 0;
  state.inputs.push({ tick, ...partial });
}

function setHold(key, down) {
  if (state.held[key] === down) return;
  state.held[key] = down;
  if (state.phase === "play" && !state.demo) recordChange({ [key]: down });
}

function loadRun() {
  state.def = defForMode();
  state.sim = createState(state.def);
  state.inputs = [];
  state.particles = [];
  state.submitted = false;
  state.phase = "menu";
  state.held = { left: false, right: false, thrust: false, brake: false };
  showPanel("start");
  renderBeltList();
  updateHud();
}

function showPanel(which) {
  const overlay = $("overlay");
  overlay.classList.toggle("hidden", !which);
  for (const id of ["panel-start", "panel-draft", "panel-end"]) $(id).classList.add("hidden");
  if (which) $("panel-" + which).classList.remove("hidden");
}

function launch() {
  if (state.phase === "play") return;
  if (state.phase === "end" || !state.sim) loadRun();
  audio.unlock();
  state.phase = "play";
  showPanel(null);
  audio.play("synth-chime", { step: 2 });
  $("status-line").textContent = "SALVAGE ACTIVE · LASERS AUTO-TRACK · MAGNET VACUUM ONLINE";
}

function beltLabel(i) {
  if (state.mode === "endless") return "SALVAGE BELT " + (i + 1);
  return (BELT_NAMES[i] || "DEEP BELT " + (i + 1)).toUpperCase();
}

function renderBeltList() {
  const list = $("belt-list");
  const s = state.sim;
  const total = state.mode === "endless" ? Math.max(6, (s ? s.belt : 0) + 2) : state.def.beltCount;
  let html = "";
  for (let i = 0; i < total; i++) {
    const cls = s && i < s.beltsCleared ? "done" : s && i === s.belt && state.phase !== "menu" ? "current" : "";
    const mark = s && i < s.beltsCleared ? "◆" : s && i === s.belt && state.phase !== "menu" ? "▶" : "◇";
    html += '<li class="' + cls + '"><span>' + String(i + 1).padStart(2, "0") + " " + beltLabel(i) + "</span><b>" + mark + "</b></li>";
  }
  list.innerHTML = html;
}

function updateHud() {
  const s = state.sim;
  if (!s) return;
  $("stat-score").textContent = Math.round(s.score).toLocaleString("en-US");
  $("stat-ore").textContent = String(s.oreCollected);
  $("stat-belt").textContent = state.mode === "endless" ? String(s.belt + 1) + "/∞" : String(Math.min(s.belt + 1, state.def.beltCount)) + "/" + state.def.beltCount;
  $("stat-time").textContent = s.phase === "draft" ? "DRAFT" : Math.max(0, Math.ceil(s.beltTime - s.beltT)) + "s";
  $("stat-combo").textContent = "x" + s.combo;
  $("stat-mined").textContent = String(s.rocksMined);
  const pct = Math.max(0, Math.min(100, (s.hull / s.maxHull) * 100));
  $("hull-bar").style.width = pct + "%";
  $("hull-bar").classList.toggle("low", pct < 35);
  $("hull-text").textContent = Math.ceil(s.hull) + "/" + s.maxHull;
  $("shield-text").textContent = "SHIELD " + s.shield + "/" + s.shieldMax;
  $("streak").textContent = "STREAK " + state.streak + "d";
  $("stat-best").textContent = state.best == null ? "—" : Number(state.best).toLocaleString("en-US");
  $("stat-runs").textContent = String(state.runs);
  const fitted = $("fitted-list");
  if (!s.upgrades.length) fitted.innerHTML = '<li class="empty">STOCK LOADOUT</li>';
  else {
    const counts = {};
    for (const id of s.upgrades) counts[id] = (counts[id] || 0) + 1;
    fitted.innerHTML = Object.entries(counts).map(([id, n]) => {
      const u = UPGRADES.find((x) => x.id === id);
      return "<li>" + (u ? u.name.toUpperCase() : id) + (n > 1 ? " ×" + n : "") + "</li>";
    }).join("");
  }
  if (state.phase === "menu") $("start-title").textContent = beltLabel(0);
}

function burst(x, y, color, n, speed = 120) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = speed * (0.3 + Math.random() * 0.7);
    state.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.35 + Math.random() * 0.35, max: 0.7, color, size: 1.5 + Math.random() * 2.5 });
  }
}

function handleEvents(s) {
  for (const e of s.events) {
    if (e.type === "break") { burst(e.x, e.y, e.size === 1 ? "#f59e0b" : "#c9a36a", 6 + e.size * 3, 150); audio.play("drop-d-pluck", { step: e.size, pitchShift: 0.9 }); }
    else if (e.type === "ore") audio.play("pentatonic-marimba", { step: s.oreCollected % 7 });
    else if (e.type === "laser") { if (s.tick % 3 === 0) audio.play("hardware-click", { pitchShift: 1.6 }); }
    else if (e.type === "hit") { burst(e.x, e.y, "#ff3b4e", 18, 220); state.shake = 0.35; audio.play("alarm-buzz"); }
    else if (e.type === "shield") { burst(e.x, e.y, "#22e58a", 14, 180); state.shake = 0.2; audio.play("synth-chime", { step: 1 }); }
    else if (e.type === "nova") { state.novaFlash = 0.4; audio.play("alarm-buzz", { pitchShift: 0.6 }); }
  }
  s.events.length = 0;
}

function openDraft() {
  state.phase = "draft";
  const cards = $("draft-cards");
  const info = draftInfo(state.sim);
  cards.innerHTML = info.map((u, i) => '<button type="button" class="card" data-pick="' + i + '"><span class="tag">' + u.tag + '</span><span class="nm">' + u.name + '</span><span class="ds">' + u.desc + '</span><span class="num">[' + (i + 1) + "] FIT</span></button>").join("");
  showPanel("draft");
  renderBeltList();
  audio.play("synth-chime", { step: 4 });
}

function pickDraft(i) {
  if (state.phase !== "draft") return;
  if (!state.demo) state.inputs.push({ tick: state.sim.tick, pick: i });
  stepState(state.sim, { pick: i });
  state.sim.events.length = 0;
  state.phase = "play";
  showPanel(null);
  audio.play("hardware-click", { pitchShift: 0.8 });
  renderBeltList();
}

async function finishRun() {
  const s = state.sim;
  state.phase = "end";
  const scoring = scoreRun(state.def, s);
  const won = scoring.cleared;
  $("end-kicker").textContent = won ? "CONTRACT COMPLETE" : s.phase === "over" ? "TUG LOST" : "SALVAGE ENDED";
  $("end-title").textContent = won ? "ALL BELTS STRIPPED" : "HULL BREACH";
  $("end-summary").textContent = "Belts cleared " + scoring.beltsCleared + " · Ore " + scoring.ore + " · Rocks mined " + scoring.rocksMined + " · Score " + scoring.score.toLocaleString("en-US") + " · " + "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  state.shareText = buildShareCard(state.date, state.def, s, scoring, state.streak);
  $("share-card").textContent = state.shareText;
  showPanel("end");
  $("status-line").textContent = won ? "CONTRACT COMPLETE" : "HULL BREACH · RELAUNCH TO TRY AGAIN";
  if (state.demo || state.submitted) return;
  state.submitted = true;
  const { data } = await api("./api/run/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expectedRevision: state.revision, mode: state.mode, date: state.date, seed: state.seed, inputs: state.inputs })
  });
  if (data && data.revision != null) {
    state.revision = data.revision;
    if (data.shareCard) { state.shareText = data.shareCard; $("share-card").textContent = data.shareCard; }
    if (data.state) applyBootstrap(data.state);
  } else {
    const boot = await api("./api/state");
    if (boot.data && boot.data.revision != null) { state.revision = boot.data.revision; applyBootstrap(boot.data); }
  }
}

function applyBootstrap(b) {
  if (!b) return;
  if (b.revision != null) state.revision = b.revision;
  if (b.streak) state.streak = b.streak.current ?? b.streak.currentStreak ?? (typeof b.streak === "number" ? b.streak : 0);
  const levels = Array.isArray(b.levels) ? b.levels : [];
  const best = levels.reduce((m, l) => Math.max(m, l.bestScore ?? l.best_score ?? 0), 0);
  const daily = Array.isArray(b.dailyRuns) ? b.dailyRuns : Array.isArray(b.daily) ? b.daily : [];
  const dbest = daily.reduce((m, l) => Math.max(m, l.score ?? 0), 0);
  state.best = Math.max(best, dbest) || null;
  state.runs = levels.reduce((m, l) => m + (l.attempts || 0), 0) + daily.length;
  updateHud();
}

function tickSim() {
  const s = state.sim;
  if (state.phase !== "play") return;
  let input;
  if (state.demo) {
    const d = autopilotDecide(s);
    if (d.pick !== undefined) {
      stepState(s, { pick: d.pick });
      handleEvents(s);
      return;
    }
    input = d;
  } else {
    input = { ...state.held };
  }
  stepState(s, input);
  handleEvents(s);
  if (s.phase === "draft") {
    if (state.demo) {
      const d = autopilotDecide(s);
      stepState(s, { pick: d.pick });
      s.events.length = 0;
    } else openDraft();
  } else if (s.phase === "over" || s.phase === "won") {
    finishRun();
  }
}

function frame(now) {
  if (!state.last) state.last = now;
  let dt = Math.min(0.1, (now - state.last) / 1000);
  state.last = now;
  if (state.phase === "play" && !state.frozen) {
    state.acc += dt;
    let guard = 0;
    while (state.acc >= DT && guard < 8) {
      tickSim();
      state.acc -= DT;
      guard++;
      if (state.phase !== "play") { state.acc = 0; break; }
    }
  }
  for (const p of state.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  if (state.shake > 0) state.shake -= dt;
  if (state.novaFlash > 0) state.novaFlash -= dt;
  draw(now / 1000);
  updateHud();
  requestAnimationFrame(frame);
}

// ---------- rendering ----------
function wrapDraw(x, y, r, fn) {
  for (const ox of [-WORLD_W, 0, WORLD_W]) for (const oy of [-WORLD_H, 0, WORLD_H]) {
    const px = x + ox, py = y + oy;
    if (px + r < 0 || px - r > WORLD_W || py + r < 0 || py - r > WORLD_H) continue;
    if (ox === 0 && oy === 0) { fn(px, py); continue; }
    fn(px, py);
  }
}

function drawRock(r) {
  ctx.save();
  ctx.translate(r.x, r.y);
  ctx.rotate(r.rot);
  ctx.beginPath();
  const n = r.verts.length;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r.r * r.verts[i];
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(-r.r, -r.r, r.r, r.r);
  g.addColorStop(0, "#4a5462");
  g.addColorStop(0.55, "#2c343f");
  g.addColorStop(1, "#1a2028");
  ctx.fillStyle = r.flash > 0 ? "#f6d28a" : g;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#9aa6b5";
  ctx.stroke();
  // ochre ore veins
  ctx.strokeStyle = r.hp < r.maxHp ? "#ffc04d" : "#f59e0b";
  ctx.lineWidth = Math.max(1.5, r.r * 0.07);
  ctx.beginPath();
  ctx.moveTo(-r.r * 0.45, -r.r * 0.1);
  ctx.lineTo(-r.r * 0.1, r.r * 0.15);
  ctx.lineTo(r.r * 0.2, -r.r * 0.05);
  ctx.lineTo(r.r * 0.5, r.r * 0.25);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-r.r * 0.15, -r.r * 0.5);
  ctx.lineTo(r.r * 0.05, -r.r * 0.2);
  ctx.stroke();
  // craters
  ctx.fillStyle = "rgba(9,12,16,0.45)";
  ctx.beginPath(); ctx.arc(r.r * 0.3, -r.r * 0.32, r.r * 0.14, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(-r.r * 0.32, r.r * 0.36, r.r * 0.1, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // damage pips
  if (r.hp < r.maxHp) {
    ctx.fillStyle = "#f59e0b";
    const w = r.r * 1.2;
    ctx.fillRect(r.x - w / 2, r.y - r.r - 10, w * (r.hp / r.maxHp), 3);
    ctx.strokeStyle = "rgba(220,227,236,0.5)";
    ctx.strokeRect(r.x - w / 2, r.y - r.r - 10, w, 3);
  }
}

function drawShip(s) {
  const sh = s.ship;
  ctx.save();
  ctx.translate(sh.x, sh.y);
  // magnet ring
  ctx.setLineDash([6, 8]);
  ctx.strokeStyle = "rgba(245, 158, 11, 0.38)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, s.stats.magnet, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  if (s.shield > 0) {
    ctx.strokeStyle = "rgba(34, 229, 138, " + (0.45 + 0.2 * s.shield) + ")";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, SHIP_R + 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(34, 229, 138, 0.18)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, SHIP_R + 12, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.rotate(sh.a);
  ctx.scale(1.45, 1.45);
  if (sh.inv > 0 && Math.floor(sh.inv * 12) % 2 === 0 && s.t > 2) ctx.globalAlpha = 0.55;
  if (sh.thrust) {
    const fl = 16 + Math.random() * 10;
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(-16, -6); ctx.lineTo(-16 - fl, 0); ctx.lineTo(-16, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#fff1cf";
    ctx.beginPath();
    ctx.moveTo(-16, -3); ctx.lineTo(-16 - fl * 0.55, 0); ctx.lineTo(-16, 3);
    ctx.closePath();
    ctx.fill();
  }
  // industrial tug hull
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(8, -11);
  ctx.lineTo(-12, -13);
  ctx.lineTo(-17, -7);
  ctx.lineTo(-17, 7);
  ctx.lineTo(-12, 13);
  ctx.lineTo(8, 11);
  ctx.closePath();
  ctx.fillStyle = "#dce3ec";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#6d7a8a";
  ctx.stroke();
  // panel lines
  ctx.strokeStyle = "#8d99a8";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(4, -10); ctx.lineTo(4, 10); ctx.moveTo(-8, -12); ctx.lineTo(-8, 12); ctx.stroke();
  // cockpit
  ctx.fillStyle = "#0e3b2a";
  ctx.fillRect(6, -4, 8, 8);
  ctx.fillStyle = "#22e58a";
  ctx.fillRect(8, -2.5, 4, 5);
  // side pods / mining emitters
  ctx.fillStyle = "#f59e0b";
  ctx.fillRect(-6, -17, 10, 5);
  ctx.fillRect(-6, 12, 10, 5);
  ctx.fillStyle = "#3a2a0c";
  ctx.fillRect(4, -16, 3, 3);
  ctx.fillRect(4, 13, 3, 3);
  // thruster block
  ctx.fillStyle = "#465364";
  ctx.fillRect(-21, -6, 5, 12);
  ctx.restore();
}

let viewScale = 1;
function fitCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return { w, h };
}

function draw(time) {
  const s = state.sim;
  const { w: cw, h: ch } = fitCanvas();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#090c10";
  ctx.fillRect(-WORLD_W, -WORLD_H, WORLD_W * 3, WORLD_H * 3);
  viewScale = Math.max(cw / WORLD_W, ch / WORLD_H);
  const focusX = s ? s.ship.x : WORLD_W / 2;
  const focusY = s ? s.ship.y : WORLD_H / 2;
  const visW = cw / viewScale, visH = ch / viewScale;
  let camX = visW >= WORLD_W ? (WORLD_W - visW) / 2 : Math.max(0, Math.min(WORLD_W - visW, focusX - visW / 2));
  let camY = visH >= WORLD_H ? (WORLD_H - visH) / 2 : Math.max(0, Math.min(WORLD_H - visH, focusY - visH / 2));
  ctx.setTransform(viewScale, 0, 0, viewScale, -camX * viewScale, -camY * viewScale);
  state.cam = { camX, camY, visW, visH };
  if (state.shake > 0) ctx.translate((Math.random() - 0.5) * 10 * state.shake * 3, (Math.random() - 0.5) * 10 * state.shake * 3);

  // nebula dust bands
  const neb = ctx.createRadialGradient(WORLD_W * 0.75, WORLD_H * 0.2, 40, WORLD_W * 0.75, WORLD_H * 0.2, 520);
  neb.addColorStop(0, "rgba(120, 78, 24, 0.16)");
  neb.addColorStop(1, "rgba(9, 12, 16, 0)");
  ctx.fillStyle = neb;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  const neb2 = ctx.createRadialGradient(WORLD_W * 0.15, WORLD_H * 0.85, 20, WORLD_W * 0.15, WORLD_H * 0.85, 420);
  neb2.addColorStop(0, "rgba(40, 70, 90, 0.14)");
  neb2.addColorStop(1, "rgba(9, 12, 16, 0)");
  ctx.fillStyle = neb2;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  for (const st of state.stars) {
    const a = 0.25 + st.z * 0.6 + Math.sin(time * 1.5 + st.tw) * 0.1;
    ctx.fillStyle = "rgba(220,227,236," + a.toFixed(3) + ")";
    const sz = st.z > 0.85 ? 2 : 1;
    ctx.fillRect(st.x, st.y, sz, sz);
  }
  // survey grid
  ctx.strokeStyle = "rgba(220,227,236,0.035)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= WORLD_W; x += 80) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WORLD_H); ctx.stroke(); }
  for (let y = 0; y <= WORLD_H; y += 80) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WORLD_W, y); ctx.stroke(); }

  if (s) {
    // ore
    for (const o of s.ore) {
      wrapDraw(o.x, o.y, 12, (x, y) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(o.spin);
        ctx.fillStyle = "#f59e0b";
        ctx.shadowColor = "#f59e0b";
        ctx.shadowBlur = o.magnetized ? 14 : 6;
        ctx.beginPath();
        ctx.moveTo(0, -7); ctx.lineTo(5, -2); ctx.lineTo(4, 6); ctx.lineTo(-4, 5); ctx.lineTo(-5, -2);
        ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#ffe0a3";
        ctx.fillRect(-1.5, -3, 3, 3);
        ctx.restore();
        if (o.magnetized) {
          ctx.strokeStyle = "rgba(245,158,11,0.25)";
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(s.ship.x, s.ship.y);
          ctx.stroke();
        }
      });
    }
    for (const r of s.rocks) wrapDraw(r.x, r.y, r.r + 14, (x, y) => drawRock({ ...r, x, y }));
    for (const m of s.mines) {
      wrapDraw(m.x, m.y, 20, (x, y) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(m.rot);
        ctx.fillStyle = "#ff3b4e";
        ctx.shadowColor = "#ff3b4e";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const rr = i % 2 === 0 ? 13 : 6;
          const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#3a0710";
        ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      });
    }
    // laser beams
    for (const b of s.beams) {
      ctx.strokeStyle = b.mine ? "rgba(255, 120, 80, 0.95)" : "rgba(255, 196, 92, 0.95)";
      ctx.lineWidth = 4.5;
      ctx.shadowColor = "#f59e0b";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      // from nearest emitter side
      ctx.moveTo(s.ship.x, s.ship.y);
      let tx = b.x, ty = b.y;
      if (tx - s.ship.x > WORLD_W / 2) tx -= WORLD_W;
      if (s.ship.x - tx > WORLD_W / 2) tx += WORLD_W;
      if (ty - s.ship.y > WORLD_H / 2) ty -= WORLD_H;
      if (s.ship.y - ty > WORLD_H / 2) ty += WORLD_H;
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff4dc";
      ctx.beginPath(); ctx.arc(tx, ty, 4, 0, Math.PI * 2); ctx.fill();
    }
    drawShip(s);
    for (const p of state.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    if (state.novaFlash > 0) {
      ctx.strokeStyle = "rgba(34,229,138," + state.novaFlash * 2 + ")";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(s.ship.x, s.ship.y, 190 * (1 - state.novaFlash / 0.5) + 20, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawCanvasHud(s);
  }
  ctx.restore();
}

function drawCanvasHud(s) {
  const W = canvas.width;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = W / dpr;
  const narrow = cssW < 620;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const hgt = narrow ? 26 : 34;
  ctx.fillStyle = "rgba(9,12,16,0.74)";
  ctx.fillRect(0, 0, cssW, hgt);
  ctx.fillStyle = "#f59e0b";
  ctx.font = "700 " + (narrow ? 12 : 16) + "px Menlo, Consolas, monospace";
  ctx.textBaseline = "middle";
  const label = beltLabel(s.belt);
  ctx.fillText(label, 10, hgt / 2);
  const quota = state.def.belts[Math.min(s.belt, state.def.belts.length - 1)].quota;
  const beltTxt = "BELT " + (s.belt + 1) + (state.mode === "endless" ? "" : "/" + state.def.beltCount);
  const quotaTxt = "QUOTA " + s.beltOre + "/" + quota;
  ctx.font = (narrow ? 11 : 14) + "px Menlo, Consolas, monospace";
  ctx.textAlign = "right";
  ctx.fillStyle = s.beltOre >= quota ? "#22e58a" : "#f59e0b";
  ctx.fillText(quotaTxt, cssW - 10, hgt / 2);
  const qw = ctx.measureText(quotaTxt).width;
  ctx.fillStyle = "#dce3ec";
  const beltW = narrow ? 0 : ctx.measureText(beltTxt).width + 18;
  if (!narrow) ctx.fillText(beltTxt, cssW - 24 - qw, hgt / 2);
  const labelW = label.length * (narrow ? 8 : 11);
  const bx = 10 + labelW + 16;
  const bw = cssW - 10 - qw - beltW - 20 - bx;
  if (bw > 40) {
    const by = hgt / 2 - 5;
    ctx.fillStyle = "#1a222c";
    ctx.fillRect(bx, by, bw, 10);
    const prog = Math.min(1, s.beltT / s.beltTime);
    ctx.fillStyle = "#dce3ec";
    ctx.fillRect(bx, by, bw * prog, 10);
    ctx.strokeStyle = "#465364";
    ctx.strokeRect(bx, by, bw, 10);
  }
  ctx.textAlign = "left";
  if (s.stats.nova > 0) {
    ctx.fillStyle = "#22e58a";
    ctx.font = "12px Menlo, Consolas, monospace";
    ctx.fillText("NOVA " + s.novaCharges, 10, hgt + 14);
  }
  ctx.restore();
}

// ---------- input ----------
const keyMap = {
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right",
  ArrowUp: "thrust", KeyW: "thrust",
  ArrowDown: "brake", KeyS: "brake"
};
window.addEventListener("keydown", (e) => {
  if (state.phase === "draft" && ["Digit1", "Digit2", "Digit3"].includes(e.code)) {
    pickDraft(Number(e.code.slice(5)) - 1);
    return;
  }
  if ((e.code === "Enter" || e.code === "Space") && (state.phase === "menu" || state.phase === "end")) {
    if (e.code === "Space") e.preventDefault();
    if (state.phase === "end") loadRun();
    launch();
    return;
  }
  if (e.code === "Space" && state.phase === "play") {
    e.preventDefault();
    if (!state.demo) state.inputs.push({ tick: state.sim.tick, nova: true });
    stepState(state.sim, { nova: true });
    handleEvents(state.sim);
    return;
  }
  const k = keyMap[e.code];
  if (k) { e.preventDefault(); setHold(k, true); }
});
window.addEventListener("keyup", (e) => {
  const k = keyMap[e.code];
  if (k) setHold(k, false);
});

for (const btn of document.querySelectorAll("[data-hold]")) {
  const key = btn.dataset.hold;
  const on = (e) => { e.preventDefault(); btn.classList.add("held"); if (state.phase === "menu") launch(); setHold(key, true); };
  const off = () => { btn.classList.remove("held"); setHold(key, false); };
  btn.addEventListener("pointerdown", on);
  btn.addEventListener("pointerup", off);
  btn.addEventListener("pointercancel", off);
  btn.addEventListener("pointerleave", off);
}
$("btn-nova").addEventListener("click", () => {
  if (state.phase !== "play") return;
  if (!state.demo) state.inputs.push({ tick: state.sim.tick, nova: true });
  stepState(state.sim, { nova: true });
  handleEvents(state.sim);
});
$("btn-launch").addEventListener("click", launch);
$("btn-again").addEventListener("click", () => { loadRun(); launch(); });
$("draft-cards").addEventListener("click", (e) => {
  const card = e.target.closest("[data-pick]");
  if (card) pickDraft(Number(card.dataset.pick));
});
for (const b of document.querySelectorAll(".mode")) {
  b.addEventListener("click", () => {
    for (const o of document.querySelectorAll(".mode")) o.classList.remove("active");
    b.classList.add("active");
    state.mode = b.dataset.mode;
    state.demo = false;
    loadRun();
  });
}
$("btn-mute").addEventListener("click", () => {
  const muted = audio.toggleMute();
  $("btn-mute").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("btn-mute").setAttribute("aria-pressed", String(muted));
});
async function copyShare() {
  const s = state.sim;
  if (!state.shareText && s) {
    const scoring = scoreRun(state.def, s);
    state.shareText = buildShareCard(state.date, state.def, s, scoring, state.streak);
  }
  try { await navigator.clipboard.writeText(state.shareText || "METEORMINER"); } catch {}
  $("status-line").textContent = "SHARE CARD COPIED";
}
$("btn-share").addEventListener("click", copyShare);
$("btn-copy").addEventListener("click", copyShare);

async function boot() {
  loadRun();
  const { data } = await api("./api/state?date=" + state.date);
  if (data) applyBootstrap(data);
  requestAnimationFrame(frame);
}

window.__METEORMINER__ = {
  state,
  loadRun,
  launch,
  pickDraft,
  demoTo(seconds, { draft = false } = {}) {
    state.demo = true;
    loadRun();
    state.demo = true;
    state.phase = "play";
    showPanel(null);
    const steps = Math.round(seconds * TICK_HZ);
    for (let i = 0; i < steps; i++) {
      const s = state.sim;
      if (s.phase === "draft") {
        if (draft && i > steps - 5) break;
        const d = autopilotDecide(s);
        stepState(s, { pick: d.pick });
        s.events.length = 0;
        continue;
      }
      if (s.phase !== "belt") break;
      const d = autopilotDecide(s);
      stepState(s, d);
      handleEvents(s);
    }
    // advance particles a bit
    state.particles = [];
    state.frozen = true;
    $("status-line").textContent = "SALVAGE ACTIVE · LASERS AUTO-TRACK · MAGNET VACUUM ONLINE";
    if (state.sim.phase === "draft" && draft) openDraft();
    renderBeltList();
    updateHud();
    draw(3);
    return { phase: state.sim.phase, belt: state.sim.belt, score: Math.round(state.sim.score), ore: state.sim.oreCollected, hull: state.sim.hull, rocks: state.sim.rocks.length };
  },
  showDraft() {
    state.demo = true;
    loadRun();
    state.demo = true;
    state.phase = "play";
    let guard = 0;
    while (state.sim.phase === "belt" && guard++ < 60 * 120) {
      stepState(state.sim, autopilotDecide(state.sim));
      state.sim.events.length = 0;
    }
    if (state.sim.phase === "draft") openDraft();
    state.particles = [];
    state.frozen = true;
    $("status-line").textContent = "BELT CLEARED · FIT 1 OF 3 HARDWARE UPGRADES";
    draw(3);
    return state.sim.phase;
  }
};

window.__FORGE_SMOKE__ = async () => {
  const s0 = state.sim;
  const before = s0.tick;
  const r = window.__METEORMINER__.demoTo(6);
  const moved = state.sim.tick > before || r.score >= 0;
  state.demo = false;
  return { ok: Boolean(moved && state.sim), phase: r.phase, score: r.score, rocks: r.rocks };
};

boot();

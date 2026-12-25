import {
  DT,
  ARENA,
  PLAYER,
  ENEMY_TYPES,
  CAMPAIGN,
  createGame,
  stepGame,
  botInput,
  recordTick,
  scoreGame,
  buildShareCard,
  getCampaignArena,
  getDailyArena,
  getEndlessArena,
  utcDateKey
} from "./shared/blast.mjs";
import {
  PACKS,
  ALL_ACCESS,
  SLOTS,
  readLocker,
  writeLocker,
  addShards,
  unlockPack,
  equip,
  resolveCosmetics
} from "./shared/locker.mjs";
import { createAudioEngine } from "./vendor/audio.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("arena");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine({ storageKey: "spireblast_muted", masterGain: 0.55 });

const S = {
  mode: "campaign",
  phase: "menu", // menu | play | result
  game: null,
  arena: null,
  log: [],
  demo: false,
  revision: 0,
  state: null,
  locker: readLocker(),
  keys: new Set(),
  stick: { active: false, id: null, mx: 0, my: 0 },
  aimTouch: { active: false, id: null, x: 0, y: 0 },
  mouse: { seen: false, x: 0, y: 0, down: false },
  dashQueued: false,
  particles: [],
  floats: [],
  shake: 0,
  bannerT: 0,
  lastEventIdx: 0,
  view: { scale: 1, ox: 0, oy: 0, w: 0, h: 0 },
  submitted: false
};

// ------------------------------------------------------------------ persistence helpers
function loadLocal(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v ?? fallback; } catch { return fallback; }
}
function saveLocal(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }

async function api(path, opts) {
  try {
    const res = await fetch(path, opts);
    let data = null;
    try { data = await res.json(); } catch {}
    return { res, data };
  } catch {
    return { res: null, data: null };
  }
}

async function refreshState() {
  const { data } = await api("/api/state?date=" + utcDateKey());
  if (data && typeof data.revision === "number") {
    S.state = data;
    S.revision = data.revision;
    $("revPill").textContent = "REV " + data.revision;
    const streak = data.streak?.currentStreak ?? data.streak?.current ?? 0;
    $("streakPill").textContent = "STREAK " + streak;
  }
}

// ------------------------------------------------------------------ locker UI
function refreshLockerBadge() {
  S.locker = readLocker();
  $("shardCount").textContent = String(S.locker.shards);
  $("lockerShards").textContent = String(S.locker.shards);
}

function swatchCanvas(pack, kind) {
  const c = document.createElement("canvas");
  c.width = 160; c.height = 92;
  const g = c.getContext("2d");
  g.fillStyle = "#0c0b09"; g.fillRect(0, 0, 160, 92);
  if (kind === "all") {
    PACKS.forEach((p, i) => { g.fillStyle = p.rider.hull; g.fillRect(8 + i * 37, 16, 32, 60); g.fillStyle = p.rider.trim; g.fillRect(8 + i * 37, 16, 32, 6); });
    return c;
  }
  drawRider(g, 44, 48, -Math.PI / 2, { theme: pack, trail: pack, badge: pack }, 1.5, 0);
  g.strokeStyle = pack.trail.a; g.lineWidth = 4;
  g.beginPath(); g.moveTo(78, 48); g.lineTo(112, 48); g.stroke();
  drawBolt(g, 124, 48, 0, { theme: pack, trail: pack, badge: pack }, 1.4);
  return c;
}

function renderLocker() {
  refreshLockerBadge();
  const L = S.locker;
  const grid = $("packGrid");
  grid.innerHTML = "";
  const all = [...PACKS, ALL_ACCESS];
  for (const p of all) {
    const owned = L.owned.includes(p.id);
    const el = document.createElement("div");
    el.className = "pack" + (owned ? " owned" : "");
    el.dataset.pack = p.id;
    const sw = swatchCanvas(p, p.id === ALL_ACCESS.id ? "all" : "pack");
    sw.className = "swatch";
    el.appendChild(sw);
    const h = document.createElement("h3"); h.textContent = p.name; el.appendChild(h);
    const pr = document.createElement("div"); pr.className = "price"; pr.textContent = owned ? (p.free ? "FREE · OWNED" : "OWNED") : p.price; el.appendChild(pr);
    if (!owned) {
      const b = document.createElement("button");
      b.className = "ghost"; b.type = "button"; b.textContent = "PREVIEW UNLOCK";
      b.addEventListener("click", () => {
        S.locker = writeLocker(unlockPack(readLocker(), p.id));
        audio.play("synth-chime", { step: 2 });
        renderLocker();
      });
      el.appendChild(b);
    }
    grid.appendChild(el);
  }
  $("lockerOwned").textContent = " · " + L.owned.filter((x) => x !== ALL_ACCESS.id).length + "/" + PACKS.length + " PACKS" + (L.owned.includes(ALL_ACCESS.id) ? " · ALL-ACCESS" : "");
  const row = $("slotRow");
  row.innerHTML = "";
  for (const slot of SLOTS) {
    const s = document.createElement("div");
    s.className = "slot";
    const h = document.createElement("h4");
    h.textContent = slot === "theme" ? "RIDER THEME" : slot === "trail" ? "BOLT TRAIL" : "BADGE & BOLT";
    s.appendChild(h);
    const ch = document.createElement("div"); ch.className = "choices";
    for (const p of PACKS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip" + (L.equipped[slot] === p.id ? " on" : "");
      b.textContent = p.name;
      b.disabled = !L.owned.includes(p.id);
      b.dataset.slot = slot; b.dataset.pack = p.id;
      b.addEventListener("click", () => {
        S.locker = writeLocker(equip(readLocker(), slot, p.id));
        audio.play("hardware-click");
        renderLocker();
      });
      ch.appendChild(b);
    }
    s.appendChild(ch);
    row.appendChild(s);
  }
}

// ------------------------------------------------------------------ menus
function arenaFor(mode) {
  if (mode === "daily") return getDailyArena(utcDateKey());
  if (mode === "endless") return getEndlessArena("swarm");
  return getCampaignArena();
}

function setMode(mode) {
  S.mode = mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  const a = arenaFor(mode);
  S.arena = a;
  $("menuKicker").textContent = mode === "daily" ? "UTC DAILY ARENA · " + a.date : mode === "endless" ? "ENDLESS SWARM" : "6-WAVE CAMPAIGN";
  $("menuTitle").textContent = a.name;
  $("menuBrief").textContent = a.brief;
  const list = $("waveList");
  list.innerHTML = "";
  const waves = a.waves || [1, 2, 3, 4, 5, 6].map((n) => ({ label: n % 5 === 0 ? "Warden Swarm" : "Swarm " + n, boss: n % 5 === 0 }));
  waves.forEach((w, i) => {
    const li = document.createElement("li");
    if (w.boss) li.className = "boss";
    const n = w.spawns ? w.spawns.reduce((s, x) => s + x[1], 0) : null;
    li.innerHTML = "<b>" + String(i + 1).padStart(2, "0") + "</b><span></span>";
    li.querySelector("span").textContent = w.label + (n ? " · " + n : "");
    list.appendChild(li);
  });
  if (!a.waves) {
    const li = document.createElement("li");
    li.innerHTML = "<b>∞</b><span>Until you fall</span>";
    list.appendChild(li);
  }
  $("footerMode").textContent = mode === "daily" ? "DAILY ARENA · " + a.date : mode === "endless" ? "ENDLESS SWARM" : "CAMPAIGN · 6 WAVES";
  const best = loadLocal("spireblast_best", {});
  const key = mode === "daily" ? "daily:" + a.date : mode;
  $("bestText").textContent = best[key] ? "BEST " + best[key].score + " · " + "◆".repeat(best[key].stars || 0) : "";
  showMenu();
}

function showMenu() {
  S.phase = "menu";
  S.game = createGame(S.arena || arenaFor(S.mode));
  // populate a preview skirmish so the menu backdrop shows the arena alive
  $("menu").classList.remove("hidden");
  $("result").classList.add("hidden");
  $("hud").classList.remove("on");
}

function launch(demo = false) {
  S.arena = arenaFor(S.mode);
  S.game = createGame(S.arena);
  S.log = [];
  S.demo = demo;
  S.phase = "play";
  S.particles = [];
  S.floats = [];
  S.submitted = false;
  S.lastEventIdx = 0;
  $("menu").classList.add("hidden");
  $("result").classList.add("hidden");
  $("hud").classList.add("on");
  banner(demo ? "PILOT DEMO" : "WAVE 1");
  audio.play("synth-chime", { step: 1 });
}

function banner(text) {
  const b = $("banner");
  b.textContent = text;
  b.classList.remove("hidden");
  S.bannerT = 1.4;
}

// ------------------------------------------------------------------ input
function currentInput() {
  if (S.demo) return botInput(S.game, {});
  let mx = 0, my = 0;
  if (S.keys.has("KeyA") || S.keys.has("ArrowLeft")) mx -= 1;
  if (S.keys.has("KeyD") || S.keys.has("ArrowRight")) mx += 1;
  if (S.keys.has("KeyW") || S.keys.has("ArrowUp")) my -= 1;
  if (S.keys.has("KeyS") || S.keys.has("ArrowDown")) my += 1;
  if (S.stick.active) { mx = S.stick.mx; my = S.stick.my; }
  const input = { mx, my, dash: false, fire: true, manual: false };
  if (S.aimTouch.active) {
    const w = screenToWorld(S.aimTouch.x, S.aimTouch.y);
    input.manual = true; input.ax = w.x; input.ay = w.y;
  } else if (S.mouse.seen) {
    const w = screenToWorld(S.mouse.x, S.mouse.y);
    input.manual = true; input.ax = w.x; input.ay = w.y;
  }
  if (S.dashQueued) { input.dash = true; S.dashQueued = false; }
  return input;
}

function screenToWorld(sx, sy) {
  const rect = canvas.getBoundingClientRect();
  const v = S.view;
  return { x: (sx - rect.left - v.ox) / v.scale, y: (sy - rect.top - v.oy) / v.scale };
}

window.addEventListener("keydown", (e) => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  S.keys.add(e.code);
  if ((e.code === "Space" || e.code === "ShiftLeft" || e.code === "ShiftRight") && !e.repeat) S.dashQueued = true;
  if (e.code === "Enter" && S.phase !== "play") launch(false);
  if (e.code === "Escape") { $("locker").classList.add("hidden"); }
  if (e.code === "KeyP" && S.phase === "play") S.paused = !S.paused;
});
window.addEventListener("keyup", (e) => S.keys.delete(e.code));

canvas.addEventListener("pointermove", (e) => {
  if (e.pointerType === "mouse") {
    S.mouse.seen = true;
    S.mouse.x = e.clientX; S.mouse.y = e.clientY;
  } else if (S.aimTouch.active && e.pointerId === S.aimTouch.id) {
    S.aimTouch.x = e.clientX; S.aimTouch.y = e.clientY;
  }
});
canvas.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse") {
    S.mouse.seen = true; S.mouse.x = e.clientX; S.mouse.y = e.clientY;
    if (e.button === 2) S.dashQueued = true;
  } else if (!S.aimTouch.active) {
    S.aimTouch = { active: true, id: e.pointerId, x: e.clientX, y: e.clientY };
  }
});
const endAim = (e) => { if (S.aimTouch.active && e.pointerId === S.aimTouch.id) S.aimTouch.active = false; };
canvas.addEventListener("pointerup", endAim);
canvas.addEventListener("pointercancel", endAim);
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

// touch stick
const stick = $("stick"), knob = $("knob");
function stickUpdate(e) {
  const r = stick.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const max = r.width * 0.36;
  const l = Math.hypot(dx, dy);
  if (l > max) { dx = dx / l * max; dy = dy / l * max; }
  knob.style.transform = "translate(" + dx + "px," + dy + "px)";
  S.stick.mx = dx / max; S.stick.my = dy / max;
}
stick.addEventListener("pointerdown", (e) => {
  S.stick.active = true; S.stick.id = e.pointerId;
  stick.setPointerCapture?.(e.pointerId);
  stickUpdate(e);
});
stick.addEventListener("pointermove", (e) => { if (S.stick.active && e.pointerId === S.stick.id) stickUpdate(e); });
const stickEnd = (e) => {
  if (S.stick.active && e.pointerId === S.stick.id) {
    S.stick.active = false; S.stick.mx = 0; S.stick.my = 0;
    knob.style.transform = "translate(0,0)";
  }
};
stick.addEventListener("pointerup", stickEnd);
stick.addEventListener("pointercancel", stickEnd);
$("dashBtn").addEventListener("pointerdown", (e) => { e.preventDefault(); S.dashQueued = true; $("dashBtn").classList.add("held"); });
$("dashBtn").addEventListener("pointerup", () => $("dashBtn").classList.remove("held"));
$("dashBtn").addEventListener("pointercancel", () => $("dashBtn").classList.remove("held"));

// ------------------------------------------------------------------ buttons
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => { audio.play("hardware-click"); setMode(b.dataset.mode); }));
$("startBtn").addEventListener("click", () => launch(false));
$("demoBtn").addEventListener("click", () => launch(true));
$("againBtn").addEventListener("click", () => launch(false));
$("menuBtn").addEventListener("click", () => setMode(S.mode));
$("lockerBtn").addEventListener("click", () => { renderLocker(); $("locker").classList.remove("hidden"); audio.play("hardware-click"); });
$("lockerClose").addEventListener("click", () => $("locker").classList.add("hidden"));
$("soundBtn").addEventListener("click", () => {
  const m = audio.toggleMute ? audio.toggleMute() : false;
  $("soundBtn").textContent = m ? "SOUND OFF" : "SOUND ON";
});
$("shareBtn").addEventListener("click", async () => {
  const text = $("shareCard").textContent;
  try { await navigator.clipboard.writeText(text); $("shareBtn").textContent = "COPIED"; setTimeout(() => ($("shareBtn").textContent = "COPY SHARE CARD"), 1200); } catch { $("shareBtn").textContent = "COPY FAILED"; }
});

// ------------------------------------------------------------------ effects
function burst(x, y, color, n = 8, speed = 160) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    S.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35 + Math.random() * 0.3, max: 0.6, color, size: 2 + Math.random() * 3 });
  }
}

function handleEvents() {
  const g = S.game;
  const evs = g.events;
  // events array is capped; process by tick
  for (const ev of evs) {
    if (ev.tick <= S.lastEventTick) continue;
    if (ev.type === "shot") audio.play("hardware-click", { pitchShift: 1.6 });
    else if (ev.type === "hit") burst(ev.x, ev.y, "#f3cf7a", 3, 90);
    else if (ev.type === "kill") {
      burst(ev.x, ev.y, ev.kind === "warden" ? "#e2553f" : "#3fb7a0", ev.kind === "warden" ? 40 : 12, 220);
      S.shake = Math.max(S.shake, ev.kind === "warden" ? 14 : 4);
      audio.play("drop-d-pluck", { step: 1 });
    } else if (ev.type === "shard") audio.play("pentatonic-marimba", { step: (g.stats.shards % 8) });
    else if (ev.type === "hurt") { S.shake = Math.max(S.shake, 9); audio.play("alarm-buzz"); }
    else if (ev.type === "dash") burst(ev.x, ev.y, "#f1e8d6", 6, 120);
    else if (ev.type === "wave") banner("WAVE " + ev.wave + " · " + ev.label.toUpperCase());
    else if (ev.type === "waveclear") banner("WAVE " + ev.wave + " CLEAR");
  }
  if (evs.length) S.lastEventTick = Math.max(S.lastEventTick || 0, evs[evs.length - 1].tick);
}

// ------------------------------------------------------------------ simulation loop
let acc = 0, last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (S.phase === "play" && S.game && !S.paused) {
    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 6) {
      if (S.game.status === "playing") {
        const input = currentInput();
        if (!S.demo) recordTick(S.log, S.game.tick + 1, input);
        else recordTick(S.log, S.game.tick + 1, input);
        stepGame(S.game, input);
        handleEvents();
      }
      acc -= DT;
      steps++;
    }
    if (S.game.status !== "playing" && S.phase === "play") finishRun();
  } else if (S.phase === "menu" && S.game) {
    // idle ambient drift on menu: nothing simulated
  }
  updateFx(dt);
  draw();
  requestAnimationFrame(frame);
}

function updateFx(dt) {
  for (let i = S.particles.length - 1; i >= 0; i--) {
    const p = S.particles[i];
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.92; p.vy *= 0.92;
    if (p.life <= 0) S.particles.splice(i, 1);
  }
  S.shake *= Math.pow(0.001, dt);
  if (S.bannerT > 0) {
    S.bannerT -= dt;
    if (S.bannerT <= 0) $("banner").classList.add("hidden");
  }
}

async function finishRun() {
  S.phase = "result";
  const g = S.game;
  const s = scoreGame(g);
  const demo = S.demo;
  $("hud").classList.add("on");
  $("resultKicker").textContent = (S.mode === "daily" ? "DAILY ARENA · " + S.arena.date : S.mode === "endless" ? "ENDLESS SWARM" : "6-WAVE CAMPAIGN") + (demo ? " · PILOT DEMO" : "");
  $("resultTitle").textContent = s.won ? (S.mode === "daily" ? "DAILY ARENA CLEARED" : "SPIRE CLEARED") : "RIDER DOWN";
  $("resultStars").textContent = "◆".repeat(s.stars) + "◇".repeat(3 - s.stars);
  $("rScore").textContent = s.score;
  $("rWaves").textContent = s.wavesCleared + (S.arena.waves ? " / " + S.arena.waves.length : "");
  $("rKills").textContent = s.kills;
  $("rShards").textContent = s.shards;
  const card = S.mode === "daily"
    ? buildShareCard(S.arena.date, s)
    : ["SPIREBLAST " + (S.mode === "endless" ? "ENDLESS SWARM" : "CAMPAIGN"), "◆".repeat(s.stars) + "◇".repeat(3 - s.stars) + "  " + (s.won ? "CLEARED" : "WAVE " + s.wavesCleared), "Score " + s.score + " · Shards " + s.shards + " · Combo x" + s.maxCombo, "#SpireBlast #SpireLocker"].join("\n");
  $("shareCard").textContent = card;

  if (!demo) {
    // bank shards into the shared SpireLocker vault
    S.locker = writeLocker(addShards(readLocker(), s.shards));
    refreshLockerBadge();
    $("bankText").textContent = "+" + s.shards + " SHARDS BANKED TO SPIRELOCKER · VAULT " + S.locker.shards;
    const best = loadLocal("spireblast_best", {});
    const key = S.mode === "daily" ? "daily:" + S.arena.date : S.mode;
    if (!best[key] || s.score > best[key].score) best[key] = { score: s.score, stars: s.stars };
    saveLocal("spireblast_best", best);

    const body = { expectedRevision: S.revision, mode: S.mode, inputs: S.log };
    if (S.mode === "daily") body.date = S.arena.date;
    if (S.mode === "endless") body.seed = S.arena.seed;
    const { res, data } = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res && res.status === 409) {
      await refreshState();
      body.expectedRevision = S.revision;
      const retry = await api("/api/run/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (retry.data && typeof retry.data.revision === "number") S.revision = retry.data.revision;
    } else if (data && typeof data.revision === "number") {
      S.revision = data.revision;
    }
    await refreshState();
  } else {
    $("bankText").textContent = "PILOT DEMO · SHARDS NOT BANKED";
  }
  $("result").classList.remove("hidden");
  audio.play(s.won ? "synth-chime" : "alarm-buzz", { step: 3 });
}

// ------------------------------------------------------------------ rendering
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  S.view.dpr = dpr;
  S.view.w = r.width; S.view.h = r.height;
}
window.addEventListener("resize", resize);

function computeView() {
  const v = S.view;
  const w = v.w, h = v.h;
  const fit = Math.min(w / ARENA.w, h / ARENA.h);
  const cover = Math.max(w / ARENA.w, h / ARENA.h);
  // portrait: zoom toward cover so the arena fills the tall stage, camera follows rider
  const portrait = h > w * 1.05;
  v.scale = portrait ? Math.max(v.w / 880, Math.min(fit * 1.0, v.h / ARENA.h)) : fit;
  void cover;
  const vw = w / v.scale, vh = h / v.scale;
  const p = S.game ? S.game.player : { x: ARENA.w / 2, y: ARENA.h / 2 };
  let fx = p.x, fy = p.y;
  if (S.game && S.phase === "play") {
    // bias the camera toward the centroid of nearby hostiles so threats stay framed on tall phone screens
    let sx = 0, sy = 0, n = 0;
    for (const e of S.game.enemies) {
      if (e.spawnT > 0) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < 520) { sx += e.x; sy += e.y; n++; }
    }
    if (n) {
      const tx = sx / n, ty = sy / n;
      const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1;
      const pull = Math.min(d * 0.38, 170);
      fx = p.x + (dx / d) * pull; fy = p.y + (dy / d) * pull;
    }
    if (!v.fx && v.fx !== 0) { v.fx = fx; v.fy = fy; }
    v.fx += (fx - v.fx) * 0.12; v.fy += (fy - v.fy) * 0.12;
    fx = v.fx; fy = v.fy;
  }
  let cx = ARENA.w / 2, cy = ARENA.h / 2;
  if (vw < ARENA.w) cx = Math.max(vw / 2, Math.min(ARENA.w - vw / 2, fx));
  if (vh < ARENA.h) cy = Math.max(vh / 2, Math.min(ARENA.h - vh / 2, fy));
  v.ox = w / 2 - cx * v.scale;
  v.oy = h / 2 - cy * v.scale;
  // if view bigger than arena on an axis, center arena
  if (vw >= ARENA.w) v.ox = (w - ARENA.w * v.scale) / 2;
  if (vh >= ARENA.h) v.oy = (h - ARENA.h * v.scale) / 2;
}

function facetFloor(g, x, y, w, h) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  const size = 80;
  for (let yy = y; yy < y + h; yy += size) {
    for (let xx = x; xx < x + w; xx += size) {
      const k = ((xx / size) * 7 + (yy / size) * 13) % 5;
      g.fillStyle = k < 1 ? "#1c1914" : k < 2.5 ? "#191612" : "#171410";
      g.fillRect(xx, yy, size, size);
      g.strokeStyle = "rgba(217,164,65,0.07)";
      g.lineWidth = 1;
      g.beginPath();
      if (((xx + yy) / size) % 2 === 0) { g.moveTo(xx, yy); g.lineTo(xx + size, yy + size); }
      else { g.moveTo(xx + size, yy); g.lineTo(xx, yy + size); }
      g.stroke();
    }
  }
  // citrine seam
  g.strokeStyle = "rgba(217,164,65,0.16)";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(x + 40, y + h * 0.72);
  g.lineTo(x + w * 0.3, y + h * 0.6);
  g.lineTo(x + w * 0.52, y + h * 0.68);
  g.lineTo(x + w * 0.78, y + h * 0.42);
  g.lineTo(x + w - 30, y + h * 0.5);
  g.stroke();
  g.restore();
}

function drawCrystal(g, x, y, s, color, dark) {
  g.save();
  g.translate(x, y);
  g.fillStyle = dark;
  g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.55, -s * 0.2); g.lineTo(s * 0.35, s); g.lineTo(-s * 0.35, s); g.lineTo(-s * 0.55, -s * 0.2); g.closePath(); g.fill();
  g.fillStyle = color;
  g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.55, -s * 0.2); g.lineTo(0, s * 0.2); g.lineTo(-s * 0.55, -s * 0.2); g.closePath(); g.fill();
  g.restore();
}

function drawArena(g) {
  const A = ARENA;
  g.fillStyle = "#0e0c0a";
  g.fillRect(-2000, -2000, 6000, 6000);
  // geode cavern surround: visible above/below the arena on tall phone screens
  for (let i = 0; i < 14; i++) {
    const x = -60 + i * 100;
    drawCrystal(g, x, -70 - (i % 3) * 46, 30 + (i % 4) * 9, i % 2 ? "#2f8c7b" : "#9a7428", i % 2 ? "#163f38" : "#4a3612");
    drawCrystal(g, x + 50, ARENA.h + 80 + (i % 3) * 50, 32 + ((i + 2) % 4) * 9, i % 2 ? "#9a7428" : "#2f8c7b", i % 2 ? "#4a3612" : "#163f38");
  }
  g.strokeStyle = "rgba(217,164,65,0.12)";
  g.lineWidth = 2;
  for (let y = -400; y < 0; y += 64) { g.beginPath(); g.moveTo(-600, y); g.lineTo(ARENA.w + 600, y + 30); g.stroke(); }
  for (let y = ARENA.h + 64; y < ARENA.h + 500; y += 64) { g.beginPath(); g.moveTo(-600, y); g.lineTo(ARENA.w + 600, y - 30); g.stroke(); }
  facetFloor(g, 0, 0, A.w, A.h);
  // boundary wall: chiseled basalt blocks
  const p = A.pad;
  g.fillStyle = "#2b251d";
  g.fillRect(0, 0, A.w, p);
  g.fillRect(0, A.h - p, A.w, p);
  g.fillRect(0, 0, p, A.h);
  g.fillRect(A.w - p, 0, p, A.h);
  g.strokeStyle = "#4a3f2f";
  g.lineWidth = 2;
  for (let x = 0; x < A.w; x += 56) {
    g.strokeRect(x + 2, 3, 52, p - 6);
    g.strokeRect(x + 2, A.h - p + 3, 52, p - 6);
  }
  for (let y = 0; y < A.h; y += 56) {
    g.strokeRect(3, y + 2, p - 6, 52);
    g.strokeRect(A.w - p + 3, y + 2, p - 6, 52);
  }
  g.strokeStyle = "#d9a441";
  g.lineWidth = 2;
  g.strokeRect(p, p, A.w - 2 * p, A.h - 2 * p);
  // corner crystal clusters
  drawCrystal(g, 70, 80, 34, "#3fb7a0", "#1d5f54");
  drawCrystal(g, 104, 96, 20, "#d9a441", "#7a5a1e");
  drawCrystal(g, A.w - 76, A.h - 84, 36, "#d9a441", "#7a5a1e");
  drawCrystal(g, A.w - 112, A.h - 70, 20, "#3fb7a0", "#1d5f54");
  drawCrystal(g, A.w - 80, 84, 30, "#3fb7a0", "#1d5f54");
  drawCrystal(g, 80, A.h - 84, 30, "#d9a441", "#7a5a1e");
  // center spire sigil
  g.save();
  g.translate(A.w / 2, A.h / 2);
  g.strokeStyle = "rgba(241,232,214,0.10)";
  g.lineWidth = 3;
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * 120, y = Math.sin(a) * 120;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath(); g.stroke();
  g.beginPath(); g.arc(0, 0, 40, 0, Math.PI * 2); g.stroke();
  g.restore();
}

function drawRider(g, x, y, aim, cos, scale = 1, dashT = 0) {
  const t = cos.theme.rider;
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  // trail glow from trail pack
  if (dashT > 0) {
    g.globalAlpha = 0.5;
    g.fillStyle = cos.trail.trail.a;
    g.beginPath(); g.arc(0, 0, 30, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
  }
  // hover disc
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.beginPath(); g.ellipse(2, 8, 24, 12, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = t.hullDark;
  g.beginPath(); g.ellipse(0, 4, 23, 13, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = t.trim; g.lineWidth = 2;
  g.beginPath(); g.ellipse(0, 4, 23, 13, 0, 0, Math.PI * 2); g.stroke();
  // body
  g.rotate(aim + Math.PI / 2);
  g.fillStyle = t.hull;
  g.beginPath();
  g.moveTo(0, -18); g.lineTo(12, -4); g.lineTo(9, 12); g.lineTo(-9, 12); g.lineTo(-12, -4);
  g.closePath(); g.fill();
  g.fillStyle = t.hullDark;
  g.beginPath(); g.moveTo(0, -18); g.lineTo(12, -4); g.lineTo(0, 0); g.closePath(); g.fill();
  g.strokeStyle = t.trim; g.lineWidth = 1.5; g.stroke();
  // head crystal
  g.fillStyle = t.core;
  g.beginPath(); g.moveTo(0, -14); g.lineTo(5, -7); g.lineTo(0, -1); g.lineTo(-5, -7); g.closePath(); g.fill();
  // blaster prongs
  g.fillStyle = t.trim;
  g.fillRect(-3, -30, 6, 14);
  g.fillStyle = cos.badge.bolt.body;
  g.fillRect(-2, -33, 4, 5);
  g.restore();
  // badge
  const b = cos.badge.badge;
  g.save();
  g.translate(x + 16 * scale, y + 12 * scale);
  g.fillStyle = b.fill;
  g.beginPath();
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const px = Math.cos(a) * 6 * scale, py = Math.sin(a) * 6 * scale; if (i) g.lineTo(px, py); else g.moveTo(px, py); }
  g.closePath(); g.fill();
  g.strokeStyle = b.ring; g.lineWidth = 1.2; g.stroke();
  g.restore();
}

function drawBolt(g, x, y, ang, cos, scale = 1) {
  const b = cos.badge.bolt;
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.scale(scale, scale);
  g.fillStyle = b.body;
  g.beginPath(); g.moveTo(12, 0); g.lineTo(0, 4.5); g.lineTo(-9, 0); g.lineTo(0, -4.5); g.closePath(); g.fill();
  g.strokeStyle = b.edge; g.lineWidth = 1.2; g.stroke();
  g.fillStyle = b.core;
  g.beginPath(); g.moveTo(8, 0); g.lineTo(0, 2); g.lineTo(-4, 0); g.lineTo(0, -2); g.closePath(); g.fill();
  g.restore();
}

const ENEMY_COLORS = {
  mite: ["#e2553f", "#7a2418", "#ffb199"],
  spitter: ["#c8742b", "#6b3710", "#ffd08a"],
  brute: ["#8c7b66", "#3e352b", "#d9c7aa"],
  splitter: ["#3fb7a0", "#1b5a4f", "#b8f3e6"],
  warden: ["#b8412f", "#4a1710", "#f3cf7a"]
};

const VIS = 1.45;
function drawEnemy(g, e, tick) {
  const [c, d, hi] = ENEMY_COLORS[e.type];
  g.save();
  g.translate(e.x, e.y);
  g.scale(VIS, VIS);
  if (e.spawnT > 0) {
    g.globalAlpha = 0.35 + 0.4 * (1 - e.spawnT / 18);
    g.strokeStyle = hi; g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, e.r + e.spawnT * 1.5, 0, Math.PI * 2); g.stroke();
  }
  const flash = e.flash > 0;
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.beginPath(); g.ellipse(2, e.r * 0.5, e.r, e.r * 0.45, 0, 0, Math.PI * 2); g.fill();
  const sides = e.type === "mite" ? 4 : e.type === "spitter" ? 5 : e.type === "brute" ? 6 : e.type === "splitter" ? 3 : 8;
  const rot = e.type === "mite" ? tick * 0.05 + e.phase : e.phase;
  g.rotate(rot);
  g.fillStyle = flash ? "#fff6e0" : d;
  g.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const rr = e.r * (i % 2 && e.type === "warden" ? 0.8 : 1.05);
    const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  g.closePath(); g.fill();
  g.fillStyle = flash ? "#ffffff" : c;
  g.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const px = Math.cos(a) * e.r * 0.7, py = Math.sin(a) * e.r * 0.7;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  g.closePath(); g.fill();
  g.fillStyle = hi;
  g.beginPath(); g.arc(0, 0, e.r * 0.24, 0, Math.PI * 2); g.fill();
  if (e.type === "splitter") {
    g.strokeStyle = d; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -e.r * 0.7); g.lineTo(0, e.r * 0.7); g.stroke();
  }
  g.restore();
  if ((e.type === "brute" || e.type === "warden") && e.hp < e.maxHp) {
    g.fillStyle = "rgba(12,11,9,0.7)";
    g.fillRect(e.x - e.r, e.y - e.r - 12, e.r * 2, 5);
    g.fillStyle = e.type === "warden" ? "#e2553f" : "#d9a441";
    g.fillRect(e.x - e.r, e.y - e.r - 12, e.r * 2 * Math.max(0, e.hp / e.maxHp), 5);
  }
}

function draw() {
  const dpr = S.view.dpr || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#0e0c0a";
  ctx.fillRect(0, 0, S.view.w, S.view.h);
  computeView();
  const v = S.view;
  const sx = S.shake ? (Math.random() - 0.5) * S.shake : 0;
  const sy = S.shake ? (Math.random() - 0.5) * S.shake : 0;
  ctx.save();
  ctx.translate(v.ox + sx, v.oy + sy);
  ctx.scale(v.scale, v.scale);
  drawArena(ctx);
  const g = S.game;
  const cos = resolveCosmetics(S.locker);
  if (g) {
    // shards
    for (const s of g.shards) {
      const bob = Math.sin((g.tick + s.id * 7) * 0.15) * 2;
      ctx.save();
      ctx.translate(s.x, s.y + bob);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "#f3cf7a";
      ctx.fillRect(-6.5, -6.5, 13, 13);
      ctx.fillStyle = "#fff4d6";
      ctx.fillRect(-2, -2, 4, 4);
      ctx.restore();
    }
    for (const e of g.enemies) drawEnemy(ctx, e, g.tick);
    // player bolts with trails
    for (const b of g.bolts) {
      const ang = Math.atan2(b.vy, b.vx);
      const tr = cos.trail.trail;
      const grad = ctx.createLinearGradient(b.x, b.y, b.x - Math.cos(ang) * 34, b.y - Math.sin(ang) * 34);
      grad.addColorStop(0, tr.a);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - Math.cos(ang) * 34, b.y - Math.sin(ang) * 34); ctx.stroke();
      drawBolt(ctx, b.x, b.y, ang, cos, 1.5);
    }
    for (const b of g.ebolts) {
      ctx.fillStyle = "#ff7a5c";
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffd2c4";
      ctx.beginPath(); ctx.arc(b.x - 1, b.y - 1, b.r * 0.45, 0, Math.PI * 2); ctx.fill();
    }
    const p = g.player;
    if (S.phase !== "menu") {
      // aim line
      ctx.strokeStyle = "rgba(241,232,214,0.22)";
      ctx.setLineDash([6, 8]);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(p.x + Math.cos(p.aim) * 28, p.y + Math.sin(p.aim) * 28); ctx.lineTo(p.x + Math.cos(p.aim) * 150, p.y + Math.sin(p.aim) * 150); ctx.stroke();
      ctx.setLineDash([]);
      if (p.invuln > 0 && Math.floor(g.tick / 4) % 2 === 0) ctx.globalAlpha = 0.45;
      drawRider(ctx, p.x, p.y, p.aim, cos, 1.6, p.dashT);
      ctx.globalAlpha = 1;
      if (p.dashT > 0) {
        ctx.strokeStyle = cos.trail.trail.b;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(p.x, p.y, 30, 0, Math.PI * 2); ctx.stroke();
      }
    } else {
      drawRider(ctx, ARENA.w / 2, ARENA.h / 2, -Math.PI / 2, cos, 1.8, 0);
    }
    for (const pt of S.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // offscreen enemy markers when zoomed
  if (g && S.phase === "play") {
    for (const e of g.enemies) {
      const x = e.x * v.scale + v.ox, y = e.y * v.scale + v.oy;
      if (x < 0 || y < 0 || x > v.w || y > v.h) {
        const cx = Math.max(10, Math.min(v.w - 10, x));
        const cy = Math.max(10, Math.min(v.h - 10, y));
        ctx.fillStyle = "#e2553f";
        ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill();
      }
    }
    updateHud();
  }
}

function updateHud() {
  const g = S.game;
  const p = g.player;
  $("hpFill").style.width = Math.max(0, (p.hp / p.maxHp) * 100) + "%";
  $("hpText").textContent = String(Math.ceil(p.hp));
  $("dashFill").style.width = (p.dashCd === 0 ? 100 : (1 - p.dashCd / PLAYER.dashCooldown) * 100) + "%";
  const total = g.arena.waves ? " / " + g.arena.waves.length : "";
  $("waveText").textContent = "WAVE " + Math.max(1, g.waveIndex + 1) + total;
  $("waveLabel").textContent = g.intermission > 0 && g.waveIndex >= 0 ? "INCOMING" : (g.waveLabel || "PREPARE");
  $("scoreText").textContent = String(g.stats.score);
  $("comboText").textContent = "COMBO x" + g.stats.combo;
  $("runShards").textContent = "◆ " + g.stats.shards;
}

// ------------------------------------------------------------------ boot
window.__SPIRE__ = {
  state: S,
  setMode,
  launch,
  metrics() {
    const g = S.game;
    return {
      phase: S.phase,
      mode: S.mode,
      status: g?.status,
      tick: g?.tick ?? 0,
      wave: g ? g.waveIndex + 1 : 0,
      enemies: g?.enemies.length ?? 0,
      bolts: g?.bolts.length ?? 0,
      shards: g?.shards.length ?? 0,
      hp: g?.player.hp ?? 0,
      locker: readLocker(),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    };
  },
  pose(ticks = 900) {
    // advance demo pilot deterministically for captures
    launch(true);
    for (let i = 0; i < ticks && S.game.status === "playing"; i++) {
      const input = botInput(S.game, {});
      stepGame(S.game, input);
    }
    S.particles = [];
    return this.metrics();
  }
};

resize();
refreshLockerBadge();
setMode("campaign");
refreshState();
requestAnimationFrame(frame);

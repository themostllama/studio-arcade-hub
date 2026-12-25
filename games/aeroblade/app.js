import { createAudioEngine } from "./vendor/audio.mjs";
import {
  BASE_WEAPONS,
  WEAPON_IDS,
  RIDERS,
  COSMETIC_CATALOG,
  CAMPAIGN_ARENAS,
  DEFAULT_LOADOUT,
  computeRiderPowerBudget,
  getWeaponSkinsFor,
  isTwinBladeLoadout,
  validateLoadout,
  createMatchState,
  stepMatch,
  computeStars,
  formatShareCard
} from "./game-logic.mjs";
import { renderAeroBlade3D } from "./renderer3d.mjs";

const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine();

let revision = 0;
let streak = 0;
let arcadeXp = 0;
let currentMode = "campaign";
let currentArenaIdx = 0;
let endlessWave = 1;
let loadout = { ...DEFAULT_LOADOUT };
let state = createMatchState({ mode: currentMode, arenaIndex: currentArenaIdx, loadout });
let muted = false;
let resultSaved = false;

const keys = new Set();
const touchInput = { steerX: 0, steerY: 0, fireLeft: false, fireRight: false, spin: false, ability: false };

// DOM refs
const streakPill = document.getElementById("streakPill");
const xpPill = document.getElementById("xpPill");
const arenaTitle = document.getElementById("arenaTitle");
const stanceBadge = document.getElementById("stanceBadge");
const hpFill = document.getElementById("hpFill");
const hpText = document.getElementById("hpText");
const scoreText = document.getElementById("scoreText");
const objectiveText = document.getElementById("objectiveText");
const timerText = document.getElementById("timerText");
const resultOverlay = document.getElementById("resultOverlay");
const resultKicker = document.getElementById("resultKicker");
const resultTitle = document.getElementById("resultTitle");
const resultStars = document.getElementById("resultStars");
const resultStats = document.getElementById("resultStats");
const sharePreview = document.getElementById("sharePreview");
const hangarPanel = document.getElementById("hangarPanel");

function playEventSfx(ev) {
  if (muted) return;
  try {
    if (ev.type === "fire") {
      if (ev.weaponId === "plasma-blade") audio.playTone(ev.twin ? 520 : 410, 0.09, "sawtooth", 0.08);
      else if (ev.sfx?.includes("candy") || ev.sfx?.includes("origami")) audio.playTone(760, 0.07, "triangle", 0.08);
      else if (ev.weaponId === "piercing-arbalest") audio.playTone(220, 0.12, "square", 0.09);
      else audio.playTone(620, 0.06, "triangle", 0.07);
    } else if (ev.type === "bullseye") {
      audio.playTone(880, 0.11, "sine", 0.11);
    } else if (ev.type === "ko") {
      audio.playTone(160, 0.18, "sawtooth", 0.12);
    } else if (ev.type === "spin" || ev.type === "ability" || ev.type === "ring-boost") {
      audio.playTone(690, 0.1, "sine", 0.09);
    }
  } catch { /* ignore audio unlock errors */ }
}

async function bootstrap() {
  try {
    const res = await fetch("./api/bootstrap");
    if (res.ok) {
      const data = await res.json();
      revision = data.revision || 0;
      streak = data.daily?.streak || 0;
      if (data.saves?.loadout?.payload) {
        loadout = validateLoadout(data.saves.loadout.payload);
      }
      arcadeXp = (Object.keys(data.levels || {}).length * 120) + streak * 60;
      streakPill.textContent = `Streak ${streak}d`;
      xpPill.textContent = `${arcadeXp} XP`;
      restartMatch();
      renderHangarUI();
    }
  } catch {
    renderHangarUI();
  }
}

async function persistLoadout() {
  try {
    const res = await fetch("./api/loadout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ loadout, expectedRevision: revision })
    });
    if (res.ok) {
      const d = await res.json();
      if (typeof d.revision === "number") revision = d.revision;
    }
  } catch { /* offline static shim fallback */ }
}

async function saveMatchResult() {
  if (resultSaved || state.status !== "victory") return;
  resultSaved = true;
  const stars = computeStars(state);
  arcadeXp += 100 + stars * 30;
  xpPill.textContent = `${arcadeXp} XP`;

  try {
    if (currentMode === "daily") {
      const res = await fetch("./api/progress/daily", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: state.dateStr,
          score: state.score,
          stars,
          moves: Math.round(state.elapsed),
          expectedRevision: revision
        })
      });
      if (res.ok) {
        const d = await res.json();
        revision = d.revision ?? revision;
        streak = d.streak ?? Math.max(1, streak);
        streakPill.textContent = `Streak ${streak}d`;
      }
    } else if (currentMode === "campaign") {
      const res = await fetch("./api/progress/level", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          levelId: `arena-${currentArenaIdx + 1}`,
          score: state.score,
          stars,
          moves: Math.round(state.elapsed),
          expectedRevision: revision
        })
      });
      if (res.ok) {
        const d = await res.json();
        revision = d.revision ?? revision;
      }
    } else if (currentMode === "endless") {
      const res = await fetch("./api/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "endless",
          player: state.fighters[0].rider.name,
          score: state.score,
          expectedRevision: revision
        })
      });
      if (res.ok) {
        const d = await res.json();
        revision = d.revision ?? revision;
      }
    }
  } catch { /* ignore in static preview */ }
}

function restartMatch() {
  resultSaved = false;
  portalGameplayStart();
  resultOverlay.classList.add("hidden");
  state = createMatchState({
    mode: currentMode,
    arenaIndex: currentArenaIdx,
    loadout,
    endlessWave
  });
  updateHud();
}

function updateHud() {
  const p1 = state.fighters.find((f) => f.id === "p1") || state.fighters[0];
  arenaTitle.textContent = state.arena.name;
  stanceBadge.textContent = p1.twinBlade
    ? "TWIN-BLADE 360°"
    : `${p1.leftStats.name.split(" ")[0].toUpperCase()} + ${p1.rightStats.name.split(" ")[0].toUpperCase()}`;

  const pct = Math.max(0, Math.min(100, (p1.hp / p1.maxHp) * 100));
  hpFill.style.width = `${pct}%`;
  hpText.textContent = `${p1.rider.name.toUpperCase()} HP ${p1.hp}/${p1.maxHp}`;
  scoreText.textContent = `${state.score} PTS`;

  const rivalsLeft = state.fighters.filter((f) => f.team !== "alpha" && f.alive).length;
  const targetsLeft = state.precisionTargets.filter((t) => t.alive).length;
  objectiveText.textContent = targetsLeft > 0
    ? `Bullseyes: ${targetsLeft} | Rivals: ${rivalsLeft}`
    : `Rivals: ${rivalsLeft}`;
  timerText.textContent = `${state.elapsed.toFixed(1)}s`;
}

function renderHangarUI() {
  const arenaSel = document.getElementById("arenaSelector");
  arenaSel.innerHTML = CAMPAIGN_ARENAS.map((a, idx) => `
    <button class="arena-btn ${idx === currentArenaIdx ? "active" : ""}" data-arena="${idx}">
      A${a.id} ${a.kind === "precision" ? "◎" : a.boss ? "★" : "⚔"}
      <small>${a.kind.toUpperCase()}</small>
    </button>
  `).join("");
  document.getElementById("arenaKindTag").textContent = CAMPAIGN_ARENAS[currentArenaIdx].kind.toUpperCase();

  const renderWeaponGrid = (elId, side) => {
    const current = side === "left" ? loadout.leftWeapon : loadout.rightWeapon;
    document.getElementById(elId).innerHTML = WEAPON_IDS.map((wid) => {
      const w = BASE_WEAPONS[wid];
      return `
        <button class="weapon-btn ${current === wid ? "active" : ""}" data-side="${side}" data-weapon="${wid}">
          ${w.name}
          <small>DMG ${w.damage} · ${w.category === "melee" ? "DEFLECT" : w.pellets > 1 ? w.pellets + "-BOLT" : "ARROW"}</small>
        </button>
      `;
    }).join("");
  };
  renderWeaponGrid("leftWeaponGrid", "left");
  renderWeaponGrid("rightWeaponGrid", "right");

  const twin = isTwinBladeLoadout(loadout);
  document.getElementById("twinCallout").innerHTML = twin
    ? "<b>DUAL-ENDED TWIN-BLADE ACTIVE!</b> 360° spin-slash &amp; extended plasma deflection arc unlocked."
    : "Equip <b>Plasma Blade</b> on both mounts to unlock <b>Dual-Ended Twin-Blade</b> 360° spin-duel stance!";

  // Riders tab
  document.getElementById("riderList").innerHTML = RIDERS.map((r) => `
    <div class="rider-card ${loadout.riderId === r.id ? "active" : ""}" data-rider="${r.id}">
      <div class="rider-top">
        <span>${r.name} <small style="color:${r.accent}">[${r.role}]</small></span>
        <span>${r.unlockType === "free" ? "FREE" : r.xpCost + " XP / PASS"}</span>
      </div>
      <div class="rider-meta">HP ${r.hp} · SPD ${Math.round(r.speed * 100)}% · Budget ${computeRiderPowerBudget(r)} · ${r.ability.name}</div>
    </div>
  `).join("");

  // Cosmetics tab
  document.getElementById("riderSkinGrid").innerHTML = COSMETIC_CATALOG.riderSkins.map((s) => `
    <button class="cos-btn ${loadout.riderSkin === s.id ? "active" : ""}" data-cattype="riderSkin" data-cid="${s.id}">
      <span class="swatch" style="background:${s.suitColor}"></span>${s.name}
    </button>
  `).join("");

  document.getElementById("boardSkinGrid").innerHTML = COSMETIC_CATALOG.boardSkins.map((s) => `
    <button class="cos-btn ${loadout.boardSkin === s.id ? "active" : ""}" data-cattype="boardSkin" data-cid="${s.id}">
      <span class="swatch" style="background:${s.hullColor};border:1px solid ${s.trimColor}"></span>${s.name}
    </button>
  `).join("");

  document.getElementById("leftSkinGrid").innerHTML = getWeaponSkinsFor(loadout.leftWeapon).map((s) => `
    <button class="cos-btn ${loadout.leftWeaponSkin === s.id ? "active" : ""}" data-cattype="leftWeaponSkin" data-cid="${s.id}">
      <span class="swatch" style="background:${s.primaryColor}"></span>${s.name}
    </button>
  `).join("");

  document.getElementById("rightSkinGrid").innerHTML = getWeaponSkinsFor(loadout.rightWeapon).map((s) => `
    <button class="cos-btn ${loadout.rightWeaponSkin === s.id ? "active" : ""}" data-cattype="rightWeaponSkin" data-cid="${s.id}">
      <span class="swatch" style="background:${s.primaryColor}"></span>${s.name}
    </button>
  `).join("");
}

// Event delegation for Hangar UI
hangarPanel.addEventListener("click", (e) => {
  const htab = e.target.closest(".h-tab");
  if (htab) {
    document.querySelectorAll(".h-tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".h-pane").forEach((p) => p.classList.remove("active"));
    htab.classList.add("active");
    document.getElementById(`pane-${htab.dataset.htab}`).classList.add("active");
    return;
  }

  const arenaBtn = e.target.closest(".arena-btn");
  if (arenaBtn) {
    currentMode = "campaign";
    currentArenaIdx = Number(arenaBtn.dataset.arena);
    document.querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === "campaign"));
    restartMatch();
    renderHangarUI();
    return;
  }

  const wBtn = e.target.closest(".weapon-btn");
  if (wBtn) {
    const side = wBtn.dataset.side;
    const wid = wBtn.dataset.weapon;
    if (side === "left") {
      loadout.leftWeapon = wid;
      loadout.leftWeaponSkin = BASE_WEAPONS[wid].defaultSkin;
    } else {
      loadout.rightWeapon = wid;
      loadout.rightWeaponSkin = BASE_WEAPONS[wid].defaultSkin;
    }
    loadout = validateLoadout(loadout);
    persistLoadout();
    restartMatch();
    renderHangarUI();
    return;
  }

  const rCard = e.target.closest(".rider-card");
  if (rCard) {
    loadout.riderId = rCard.dataset.rider;
    loadout = validateLoadout(loadout);
    persistLoadout();
    restartMatch();
    renderHangarUI();
    return;
  }

  const cBtn = e.target.closest(".cos-btn");
  if (cBtn) {
    loadout[cBtn.dataset.cattype] = cBtn.dataset.cid;
    loadout = validateLoadout(loadout);
    persistLoadout();
    restartMatch();
    renderHangarUI();
  }
});

document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentMode = btn.dataset.mode;
    document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    restartMatch();
  });
});

document.getElementById("hangarToggleBtn").addEventListener("click", () => {
  hangarPanel.classList.toggle("open");
});

document.getElementById("muteBtn").addEventListener("click", (e) => {
  muted = !muted;
  e.target.textContent = muted ? "SFX OFF" : "SFX ON";
});

document.getElementById("retryBtn").addEventListener("click", () => restartMatch());
document.getElementById("nextArenaBtn").addEventListener("click", () => {
  if (currentMode === "campaign") currentArenaIdx = (currentArenaIdx + 1) % CAMPAIGN_ARENAS.length;
  else if (currentMode === "endless") endlessWave++;
  restartMatch();
  renderHangarUI();
});
document.getElementById("shareBtn").addEventListener("click", async () => {
  const txt = formatShareCard({ state, streak: Math.max(1, streak) });
  try { await navigator.clipboard.writeText(txt); } catch { /* ignore */ }
  document.getElementById("shareBtn").textContent = "Copied!";
  setTimeout(() => { document.getElementById("shareBtn").textContent = "Copy Share Card"; }, 1400);
});

// Keyboard + Mouse controls
window.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", " "].includes(e.key)) e.preventDefault();
  keys.add(e.code);
});
window.addEventListener("keyup", (e) => keys.delete(e.code));

canvas.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse") {
    if (e.button === 2) touchInput.fireRight = true;
    else touchInput.fireLeft = true;
  }
});
canvas.addEventListener("pointerup", () => {
  touchInput.fireLeft = false;
  touchInput.fireRight = false;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

// Virtual thumb-stick for phone browsers
const thumbZone = document.getElementById("thumbZone");
const thumbKnob = document.getElementById("thumbKnob");
let stickActive = false;
function updateStick(clientX, clientY) {
  const rect = thumbZone.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const maxR = rect.width * 0.36;
  const dx = clientX - cx;
  const dy = clientY - cy;
  const dist = Math.hypot(dx, dy) || 1;
  const clamped = Math.min(maxR, dist);
  const nx = (dx / dist) * (clamped / maxR);
  const ny = (dy / dist) * (clamped / maxR);
  touchInput.steerX = nx;
  touchInput.steerY = -ny;
  thumbKnob.style.transform = `translate(${nx * maxR}px, ${ny * maxR}px)`;
}
thumbZone.addEventListener("pointerdown", (e) => {
  stickActive = true;
  thumbZone.setPointerCapture(e.pointerId);
  updateStick(e.clientX, e.clientY);
});
thumbZone.addEventListener("pointermove", (e) => { if (stickActive) updateStick(e.clientX, e.clientY); });
thumbZone.addEventListener("pointerup", () => {
  stickActive = false;
  touchInput.steerX = 0;
  touchInput.steerY = 0;
  thumbKnob.style.transform = "translate(0px, 0px)";
});

function bindTouchBtn(id, prop) {
  const el = document.getElementById(id);
  el.addEventListener("pointerdown", () => { touchInput[prop] = true; });
  el.addEventListener("pointerup", () => { touchInput[prop] = false; });
  el.addEventListener("pointercancel", () => { touchInput[prop] = false; });
}
bindTouchBtn("btnTouchLeft", "fireLeft");
bindTouchBtn("btnTouchRight", "fireRight");
bindTouchBtn("btnTouchSpin", "spin");
bindTouchBtn("btnTouchAbility", "ability");

function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(320, Math.floor(rect.width * dpr));
  canvas.height = Math.max(240, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

let lastTs = performance.now();
function loop(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;

  const p1Input = {
    steerX: (keys.has("KeyD") || (currentMode !== "duel2p" && keys.has("ArrowRight")) ? 1 : 0)
      - (keys.has("KeyA") || (currentMode !== "duel2p" && keys.has("ArrowLeft")) ? 1 : 0)
      + touchInput.steerX,
    steerY: (keys.has("KeyW") || (currentMode !== "duel2p" && keys.has("ArrowUp")) ? 1 : 0)
      - (keys.has("KeyS") || (currentMode !== "duel2p" && keys.has("ArrowDown")) ? 1 : 0)
      + touchInput.steerY,
    fireLeft: keys.has("KeyJ") || touchInput.fireLeft,
    fireRight: keys.has("KeyK") || touchInput.fireRight,
    spin: keys.has("Space") || touchInput.spin,
    ability: keys.has("KeyE") || keys.has("ShiftLeft") || touchInput.ability
  };

  const inputs = { p1: p1Input };
  if (currentMode === "duel2p") {
    inputs.p2 = {
      steerX: (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0),
      steerY: (keys.has("ArrowUp") ? 1 : 0) - (keys.has("ArrowDown") ? 1 : 0),
      fireLeft: keys.has("KeyN"),
      fireRight: keys.has("KeyM"),
      spin: keys.has("Enter"),
      ability: keys.has("ShiftRight")
    };
  }

  stepMatch(state, dt, inputs);
  for (const ev of state.events) playEventSfx(ev);

  const rect = canvas.parentElement.getBoundingClientRect();
  renderAeroBlade3D(ctx, state, rect.width, rect.height);
  updateHud();

  if (state.status !== "playing" && resultOverlay.classList.contains("hidden")) {
    resultOverlay.classList.remove("hidden");
    portalGameplayEnd();
    const stars = computeStars(state);
    resultKicker.textContent = state.status === "victory" ? "SKY ARENA CLEARED" : "HOVERBOARD DOWN";
    resultTitle.textContent = state.status === "victory" ? "VICTORY" : "DEFEAT";
    resultStars.textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
    resultStats.textContent = `Score ${state.score} · Time ${state.elapsed.toFixed(1)}s · KOs ${state.kills} · Bullseyes ${state.targetsHit} · Deflections ${state.deflections}`;
    sharePreview.textContent = formatShareCard({ state, streak: Math.max(1, streak) });
    saveMatchResult();
  }

  requestAnimationFrame(loop);
}

// Expose test hook for screenshot capture scripts
window.__AEROBLADE__ = {
  getState: () => state,
  setLoadout: (l) => { loadout = validateLoadout(l); restartMatch(); renderHangarUI(); },
  setArena: (idx) => { currentMode = "campaign"; currentArenaIdx = idx; restartMatch(); renderHangarUI(); }
};

renderHangarUI();
bootstrap();
portalGameplayStart();
requestAnimationFrame(loop);

// Optional web-portal ad hooks (AdBridge). Every call is a safe no-op when window.AdBridge is absent.
function portalGameplayStart() {
  try { window.AdBridge?.gameplayStart?.(); } catch { /* portal SDK optional */ }
}
function portalGameplayEnd() {
  try { window.AdBridge?.gameplayStop?.(); } catch { /* portal SDK optional */ }
  try {
    const pending = window.AdBridge?.requestMidroll?.();
    if (pending && typeof pending.catch === "function") pending.catch(() => {});
  } catch { /* portal SDK optional */ }
}

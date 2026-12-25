import { createAudioEngine } from "./vendor/audio.mjs";
import { installWindowAdBridge } from "./ad-bridge.mjs";
import {
  BASE_WEAPONS,
  RIDERS,
  COSMETIC_CATALOG,
  CONTENT_ROLLOUT_PACKS,
  CAMPAIGN_ARENAS,
  PRECISION_EXPANSION_TRIALS,
  DEFAULT_LOADOUT,
  computeRiderPowerBudget,
  isTwinBladeLoadout,
  validateLoadout,
  createMatchState,
  setWingmanOrder,
  fireMount,
  triggerSpinDodge,
  triggerRiderAbility,
  stepMatch,
  formatShareCard
} from "./game-logic.mjs";
import { renderMatch3D } from "./renderer3d.mjs";

const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");
const audio = createAudioEngine();
const adBridge = installWindowAdBridge(window);

let mode = "campaign";
let arenaIndex = 0;
let bossWave = 1;
let activeTab = "loadout";
let revision = 0;
let streak = 0;
let totalXp = 0;
let muted = false;
let loadout = validateLoadout(DEFAULT_LOADOUT);
let state = createMatchState({ mode, arenaIndex, loadout, bossWave });

const keys = new Set();
const touchState = { moveX: 0, moveY: 0, fireLeft: false, fireRight: false };

const el = {
  arenaNameHud: document.getElementById("arenaNameHud"),
  stanceBadge: document.getElementById("stanceBadge"),
  playerHpFill: document.getElementById("playerHpFill"),
  playerHpLabel: document.getElementById("playerHpLabel"),
  wingmanLabel: document.getElementById("wingmanLabel"),
  orderFocusBtn: document.getElementById("orderFocusBtn"),
  orderGuardBtn: document.getElementById("orderGuardBtn"),
  scoreHud: document.getElementById("scoreHud"),
  objectiveHud: document.getElementById("objectiveHud"),
  timerHud: document.getElementById("timerHud"),
  calloutBanner: document.getElementById("calloutBanner"),
  trialBanner: document.getElementById("trialBanner"),
  streakPill: document.getElementById("streakPill"),
  xpPill: document.getElementById("xpPill"),
  hangarPanel: document.getElementById("hangarPanel"),
  panelBody: document.getElementById("panelBody"),
  resultOverlay: document.getElementById("resultOverlay"),
  resultKicker: document.getElementById("resultKicker"),
  resultTitle: document.getElementById("resultTitle"),
  resultSummary: document.getElementById("resultSummary"),
  sharePreview: document.getElementById("sharePreview")
};

function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(320, Math.floor(rect.width * dpr));
  canvas.height = Math.max(240, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

function playEventSfx(ev) {
  if (muted) return;
  try {
    if (ev.type === "fire") audio.playTone(540, 0.05, "triangle", 0.06);
    else if (ev.type === "slash") audio.playTone(320, 0.08, "sawtooth", 0.07);
    else if (ev.type === "deflect" || ev.type === "ring-hit") audio.playTone(880, 0.11, "sine", 0.09);
    else if (ev.type === "turret-destroyed" || ev.type === "dreadnought-destroyed") audio.playTone(190, 0.22, "sawtooth", 0.11);
    else if (ev.type === "boost-tunnel" || ev.type === "updraft") audio.playTone(720, 0.12, "sine", 0.08);
    else if (ev.type === "wingman-order") audio.playTone(620, 0.07, "square", 0.05);
  } catch { /* ignore audio unlock errors */ }
}

function startMatch(newMode = mode, newArenaIndex = arenaIndex, newBossWave = bossWave) {
  mode = newMode;
  arenaIndex = newArenaIndex;
  bossWave = newBossWave;
  el.resultOverlay.hidden = true;
  el.sharePreview.hidden = true;
  state = createMatchState({ mode, arenaIndex, loadout, bossWave });
  portalGameplayStart();
  updateModeButtons();
  updateHud();
  renderPanel();
}

function updateModeButtons() {
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });
}

function updateHud() {
  const player = state.fighters[0];
  const wingman = state.fighters[1];
  el.arenaNameHud.textContent = state.arena.name;
  el.stanceBadge.textContent = player.twinBlade
    ? "TWIN-BLADE 360"
    : (player.loadout.leftWeapon.split("-")[0] + " + " + player.loadout.rightWeapon.split("-")[0]).toUpperCase();

  const pct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
  el.playerHpFill.style.width = pct.toFixed(1) + "%";
  el.playerHpLabel.textContent = player.riderName.toUpperCase() + " HP " + Math.ceil(player.hp) + "/" + player.maxHp;

  el.wingmanLabel.textContent = "WINGMAN: " + (wingman ? wingman.riderName.toUpperCase() : "NONE");
  el.orderFocusBtn.classList.toggle("active", state.wingmanOrder === "focus");
  el.orderGuardBtn.classList.toggle("active", state.wingmanOrder === "guard");

  el.scoreHud.textContent = state.score + " PTS";
  if (state.dreadnought && state.dreadnought.alive) {
    const aliveT = state.dreadnought.turrets.filter((t) => t.alive).length;
    el.objectiveHud.textContent = aliveT > 0 ? "Turrets: " + aliveT : "CORE EXPOSED!";
  } else if (state.rings.length > 0) {
    el.objectiveHud.textContent = "Rings: " + state.ringsCleared + "/" + state.rings.length;
  } else {
    const rivalsAlive = state.fighters.filter((f) => f.team === "enemy" && f.alive).length;
    el.objectiveHud.textContent = "Rivals: " + rivalsAlive;
  }
  el.timerHud.textContent = Math.ceil(state.timeLeft) + "s";

  if (state.wingmanCalloutTimer > 0) {
    el.calloutBanner.hidden = false;
    el.calloutBanner.textContent = state.wingmanCalloutText;
  } else {
    el.calloutBanner.hidden = true;
  }

  const trial = adBridge.getActiveTrial();
  if (trial) {
    el.trialBanner.hidden = false;
    el.trialBanner.textContent = "AD TRIAL: " + trial.skinId + " (" + trial.matchesRemaining + " match)";
  } else {
    el.trialBanner.hidden = true;
  }
}

async function saveLoadout() {
  try {
    const res = await fetch("./api/loadout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ loadout, expectedRevision: revision })
    });
    if (res.ok) {
      const data = await res.json();
      if (data.revision) revision = data.revision;
    }
  } catch { /* offline static mode fallback */ }
}

function applyPackPreview(pack) {
  const next = { ...loadout };
  for (const item of pack.items) {
    if (item.category === "riderSkin") next.riderSkinId = item.id;
    else if (item.category === "boardSkin") next.boardSkinId = item.id;
    else if (item.category === "weaponSkin") {
      if (item.weaponId === next.leftWeapon) next.leftWeaponSkinId = item.id;
      else if (item.weaponId === next.rightWeapon) next.rightWeaponSkinId = item.id;
      else {
        next.rightWeapon = item.weaponId;
        next.rightWeaponSkinId = item.id;
      }
    }
  }
  loadout = validateLoadout(next);
  state.fighters[0].loadout = loadout;
  state.fighters[0].twinBlade = isTwinBladeLoadout(loadout);
  saveLoadout();
  updateHud();
  renderPanel();
}

function renderPanel() {
  document.querySelectorAll(".panel-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === activeTab));
  const body = el.panelBody;
  body.innerHTML = "";

  if (activeTab === "loadout") {
    const stageList = mode === "precision-expansion" ? PRECISION_EXPANSION_TRIALS : CAMPAIGN_ARENAS;
    const secStage = document.createElement("div");
    secStage.innerHTML = '<div class="section-title">' + (mode === "precision-expansion" ? "PACK 4 PRECISION TRIALS" : "SKY-CITADEL CAMPAIGN") + '</div>';
    const gStage = document.createElement("div");
    gStage.className = "grid-3";
    stageList.forEach((a, idx) => {
      const btn = document.createElement("button");
      btn.className = "card-btn" + (arenaIndex === idx ? " selected" : "");
      btn.innerHTML = "<strong>" + a.code + "</strong><small>" + a.kind.replace("-", " ").toUpperCase() + "</small>";
      btn.onclick = () => startMatch(mode === "precision-expansion" ? "precision-expansion" : "campaign", idx, 1);
      gStage.appendChild(btn);
    });
    secStage.appendChild(gStage);
    body.appendChild(secStage);

    // Left Mount
    const secL = document.createElement("div");
    secL.innerHTML = '<div class="section-title">LEFT MOUNT (J / L-CLICK)</div>';
    const gL = document.createElement("div");
    gL.className = "grid-2";
    Object.values(BASE_WEAPONS).forEach((w) => {
      const btn = document.createElement("button");
      btn.className = "card-btn" + (loadout.leftWeapon === w.id ? " selected" : "");
      btn.innerHTML = "<strong>" + w.name + "</strong><small>DMG " + w.damage + (w.deflects ? " · DEFLECT" : " · BOLT") + "</small>";
      btn.onclick = () => {
        loadout = validateLoadout({ ...loadout, leftWeapon: w.id });
        state.fighters[0].loadout = loadout;
        state.fighters[0].twinBlade = isTwinBladeLoadout(loadout);
        saveLoadout(); updateHud(); renderPanel();
      };
      gL.appendChild(btn);
    });
    secL.appendChild(gL);
    body.appendChild(secL);

    // Right Mount
    const secR = document.createElement("div");
    secR.innerHTML = '<div class="section-title">RIGHT MOUNT (K / R-CLICK)</div>';
    const gR = document.createElement("div");
    gR.className = "grid-2";
    Object.values(BASE_WEAPONS).forEach((w) => {
      const btn = document.createElement("button");
      btn.className = "card-btn" + (loadout.rightWeapon === w.id ? " selected" : "");
      btn.innerHTML = "<strong>" + w.name + "</strong><small>DMG " + w.damage + (w.deflects ? " · DEFLECT" : " · BOLT") + "</small>";
      btn.onclick = () => {
        loadout = validateLoadout({ ...loadout, rightWeapon: w.id });
        state.fighters[0].loadout = loadout;
        state.fighters[0].twinBlade = isTwinBladeLoadout(loadout);
        saveLoadout(); updateHud(); renderPanel();
      };
      gR.appendChild(btn);
    });
    secR.appendChild(gR);
    body.appendChild(secR);

    const tip = document.createElement("div");
    tip.className = "notice-box";
    tip.innerHTML = "<b>2v2 Wingman + Twin-Blade:</b> Equip <b>Plasma Blade</b> on both mounts for Dual-Ended 360° deflection. Press <b>1 / 2</b> to order your Wingman to Focus or Guard.";
    body.appendChild(tip);
  } else if (activeTab === "riders") {
    const sec = document.createElement("div");
    sec.innerHTML = '<div class="section-title">8 BALANCED RIDERS (POWER BUDGET 98–102)</div>';
    const g = document.createElement("div");
    g.className = "grid-2";
    RIDERS.forEach((r) => {
      const budget = computeRiderPowerBudget(r);
      const btn = document.createElement("button");
      btn.className = "card-btn" + (loadout.riderId === r.id ? " selected" : "");
      btn.innerHTML = "<strong>" + r.name + "</strong><small>" + r.role + " · " + (r.unlockType === "free" ? "FREE" : r.xpCost + " XP") + " · PWR " + budget + "</small>";
      btn.onclick = () => {
        loadout = validateLoadout({ ...loadout, riderId: r.id });
        saveLoadout();
        startMatch(mode, arenaIndex, bossWave);
      };
      g.appendChild(btn);
    });
    sec.appendChild(g);
    body.appendChild(sec);
  } else if (activeTab === "cosmetics") {
    const note = document.createElement("div");
    note.className = "notice-box";
    note.innerHTML = "<b>100% Zero-P2W Stat Parity:</b> All Rider, Hoverboard, and Novelty Crossbow/Blade skins inherit identical combat stats.";
    body.appendChild(note);

    const secB = document.createElement("div");
    secB.innerHTML = '<div class="section-title">HOVERBOARD DECK & TRAIL SKINS</div>';
    const gB = document.createElement("div");
    gB.className = "grid-2";
    COSMETIC_CATALOG.boardSkins.forEach((s) => {
      const btn = document.createElement("button");
      btn.className = "card-btn" + (loadout.boardSkinId === s.id ? " selected" : "");
      btn.innerHTML = "<strong>" + s.name + "</strong><small>" + (s.priceLabel || "Free") + "</small>";
      btn.onclick = () => {
        loadout = validateLoadout({ ...loadout, boardSkinId: s.id });
        state.fighters[0].loadout = loadout;
        saveLoadout(); renderPanel();
      };
      gB.appendChild(btn);
    });
    secB.appendChild(gB);
    body.appendChild(secB);

    const secW = document.createElement("div");
    secW.innerHTML = '<div class="section-title">NOVELTY WEAPON & ARROW SKINS</div>';
    const gW = document.createElement("div");
    gW.className = "grid-2";
    COSMETIC_CATALOG.weaponSkins.forEach((s) => {
      const active = loadout.leftWeaponSkinId === s.id || loadout.rightWeaponSkinId === s.id;
      const btn = document.createElement("button");
      btn.className = "card-btn" + (active ? " selected" : "");
      btn.innerHTML = "<strong>" + s.name + "</strong><small>" + s.weaponId + " · " + (s.priceLabel || "Free") + "</small>";
      btn.onclick = () => {
        const next = { ...loadout };
        if (next.leftWeapon === s.weaponId) next.leftWeaponSkinId = s.id;
        else { next.rightWeapon = s.weaponId; next.rightWeaponSkinId = s.id; }
        loadout = validateLoadout(next);
        state.fighters[0].loadout = loadout;
        saveLoadout(); updateHud(); renderPanel();
      };
      gW.appendChild(btn);
    });
    secW.appendChild(gW);
    body.appendChild(secW);
  } else if (activeTab === "store") {
    const head = document.createElement("div");
    head.className = "notice-box";
    head.innerHTML = "<b>4-Pack Content Rollout Preview:</b> Try any Pack 1–3 skin live or watch an optional portal ad for a <b>1-Match Free Trial</b> (zero-error offline fallback).";
    body.appendChild(head);

    CONTENT_ROLLOUT_PACKS.forEach((pack) => {
      const card = document.createElement("div");
      card.className = "pack-card";
      card.innerHTML =
        '<div class="pack-head"><strong>Pack ' + pack.number + ': ' + pack.name + '</strong><span class="price-tag">' + pack.priceLabel + '</span></div>' +
        '<p class="pack-desc">' + pack.tagline + '</p>' +
        '<div class="pack-parity">' + pack.statParity + '</div>';
      const actions = document.createElement("div");
      actions.className = "pack-actions";

      if (pack.type !== "content-expansion") {
        const prevBtn = document.createElement("button");
        prevBtn.className = "mini-btn accent";
        prevBtn.textContent = "Preview Live";
        prevBtn.onclick = () => applyPackPreview(pack);
        actions.appendChild(prevBtn);

        const adBtn = document.createElement("button");
        adBtn.className = "mini-btn gold";
        adBtn.textContent = "Watch Ad: 1-Match Trial";
        adBtn.onclick = async () => {
          const firstSkin = pack.items[0];
          await adBridge.showRewardedTrial(firstSkin);
          applyPackPreview(pack);
        };
        actions.appendChild(adBtn);
      } else {
        const tBtn = document.createElement("button");
        tBtn.className = "mini-btn accent";
        tBtn.textContent = "Play 4 Trials";
        tBtn.onclick = () => startMatch("precision-expansion", 0, 1);
        actions.appendChild(tBtn);

        const bBtn = document.createElement("button");
        bBtn.className = "mini-btn gold";
        bBtn.textContent = "Launch Boss Rush";
        bBtn.onclick = () => startMatch("boss-rush", 0, 1);
        actions.appendChild(bBtn);
      }

      card.appendChild(actions);
      body.appendChild(card);
    });
  }
}

// Event bindings
document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => startMatch(btn.dataset.mode, 0, 1));
});
document.querySelectorAll(".panel-tab").forEach((btn) => {
  btn.addEventListener("click", () => { activeTab = btn.dataset.tab; renderPanel(); });
});
document.getElementById("hangarToggleBtn").addEventListener("click", () => {
  el.hangarPanel.classList.toggle("open");
});
document.getElementById("muteBtn").addEventListener("click", (e) => {
  muted = !muted;
  e.target.textContent = muted ? "SFX OFF" : "SFX ON";
});
el.orderFocusBtn.addEventListener("click", () => { setWingmanOrder(state, "focus"); updateHud(); });
el.orderGuardBtn.addEventListener("click", () => { setWingmanOrder(state, "guard"); updateHud(); });

document.getElementById("nextStageBtn").addEventListener("click", async () => {
  await adBridge.showMidroll("between-stage");
  adBridge.consumeMatchTrial();
  if (mode === "boss-rush") startMatch("boss-rush", 0, bossWave + 1);
  else if (mode === "precision-expansion") startMatch("precision-expansion", (arenaIndex + 1) % PRECISION_EXPANSION_TRIALS.length, 1);
  else startMatch("campaign", (arenaIndex + 1) % CAMPAIGN_ARENAS.length, 1);
});
document.getElementById("retryBtn").addEventListener("click", () => startMatch(mode, arenaIndex, bossWave));
document.getElementById("shareBtn").addEventListener("click", () => {
  const card = formatShareCard(state);
  el.sharePreview.textContent = card;
  el.sharePreview.hidden = false;
  navigator.clipboard?.writeText(card).catch(() => {});
});

// Keyboard controls
window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === " ") { e.preventDefault(); triggerSpinDodge(state, "player"); }
  if (k === "e") triggerRiderAbility(state, "player");
  if (k === "1") { setWingmanOrder(state, "focus"); updateHud(); }
  if (k === "2") { setWingmanOrder(state, "guard"); updateHud(); }
});
window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));

canvas.addEventListener("mousedown", (e) => {
  if (e.button === 0) fireMount(state, "player", "left");
  if (e.button === 2) fireMount(state, "player", "right");
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

// Mobile Touch Thumbstick & Buttons
const thumbPad = document.getElementById("thumbPad");
const thumbKnob = document.getElementById("thumbKnob");
let padActive = false;
function updatePad(clientX, clientY) {
  const r = thumbPad.getBoundingClientRect();
  const cx = r.left + r.width * 0.5;
  const cy = r.top + r.height * 0.5;
  const maxR = r.width * 0.36;
  const dx = Math.max(-maxR, Math.min(maxR, clientX - cx));
  const dy = Math.max(-maxR, Math.min(maxR, clientY - cy));
  touchState.moveX = dx / maxR;
  touchState.moveY = -dy / maxR;
  thumbKnob.style.left = (r.width * 0.5 - 19 + dx) + "px";
  thumbKnob.style.top = (r.height * 0.5 - 19 + dy) + "px";
}
thumbPad.addEventListener("pointerdown", (e) => { padActive = true; thumbPad.setPointerCapture(e.pointerId); updatePad(e.clientX, e.clientY); });
thumbPad.addEventListener("pointermove", (e) => { if (padActive) updatePad(e.clientX, e.clientY); });
thumbPad.addEventListener("pointerup", () => { padActive = false; touchState.moveX = 0; touchState.moveY = 0; thumbKnob.style.left = "27px"; thumbKnob.style.top = "27px"; });

const bindHold = (id, fn) => {
  const b = document.getElementById(id);
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); fn(true); });
  b.addEventListener("pointerup", () => fn(false));
  b.addEventListener("pointercancel", () => fn(false));
};
bindHold("touchLeftBtn", (v) => { touchState.fireLeft = v; if (v) fireMount(state, "player", "left"); });
bindHold("touchRightBtn", (v) => { touchState.fireRight = v; if (v) fireMount(state, "player", "right"); });
document.getElementById("touchSpinBtn").addEventListener("pointerdown", () => triggerSpinDodge(state, "player"));
document.getElementById("touchSkillBtn").addEventListener("pointerdown", () => triggerRiderAbility(state, "player"));

// Bootstrap from ForgeKit server
async function bootstrap() {
  try {
    const res = await fetch("./api/bootstrap");
    if (res.ok) {
      const data = await res.json();
      revision = data.revision || 0;
      streak = data.daily?.streak || 0;
      totalXp = data.stats?.xp || 0;
      if (data.saves?.loadout?.payload) {
        loadout = validateLoadout(data.saves.loadout.payload);
        state = createMatchState({ mode, arenaIndex, loadout, bossWave });
      }
      el.streakPill.textContent = "Streak " + streak + "d";
      el.xpPill.textContent = totalXp + " XP";
      updateHud();
      renderPanel();
    }
  } catch { /* static bundle fallback */ }
}

// Main 60fps loop
let lastTs = performance.now();
let endedHandled = false;
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;

  const moveX = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0) + touchState.moveX;
  const moveY = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0) + touchState.moveY;

  if (state.status === "playing") {
    endedHandled = false;
    stepMatch(state, dt, {
      moveX,
      moveY,
      fireLeft: keys.has("j") || touchState.fireLeft,
      fireRight: keys.has("k") || touchState.fireRight
    });
    for (const ev of state.events) playEventSfx(ev);
    updateHud();
  } else if (!endedHandled) {
    endedHandled = true;
    portalGameplayEnd();
    totalXp += Math.max(50, Math.round(state.score / 10));
    el.xpPill.textContent = totalXp + " XP";
    el.resultKicker.textContent = state.arena.name.toUpperCase();
    el.resultTitle.textContent = state.status === "victory" ? "CITADEL CLEARED" : "SQUAD DOWN";
    el.resultSummary.textContent = "Score " + state.score + " · Turrets " + state.turretsDestroyed + " · Rivals " + state.rivalsDowned + " · Deflects " + state.boltsDeflected;
    el.resultOverlay.hidden = false;
  }

  const rect = canvas.parentElement.getBoundingClientRect();
  renderMatch3D(ctx, state, rect.width, rect.height);
  requestAnimationFrame(frame);
}

renderPanel();
updateHud();
bootstrap();
portalGameplayStart();
requestAnimationFrame(frame);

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

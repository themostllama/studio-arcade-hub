import {
  CANVAS_W,
  CANVAS_H,
  ROOM_COLS,
  ROOM_ROWS,
  TILE_SIZE,
  ROOM_META,
  createGameState,
  stepGame,
  dirVector,
  serializeAdventureSave,
  buildSolaraShareCard,
} from "./game-logic.mjs";
import { createSolaraAudio } from "./audio-solara.mjs"; // wraps ./vendor/audio.mjs createAudioEngine

const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");
const miniCanvas = document.getElementById("minimap");
const miniCtx = miniCanvas.getContext("2d");

const heartsEl = document.getElementById("hud-hearts");
const keysEl = document.getElementById("hud-keys");
const gemsEl = document.getElementById("hud-gems");
const timerEl = document.getElementById("hud-timer");
const streakEl = document.getElementById("hud-streak");
const scoreEl = document.getElementById("hud-score");
const roomNameEl = document.getElementById("hud-room-name");
const hintEl = document.getElementById("objectiveHint");
const bannerEl = document.getElementById("roomBanner");
const saveStatusEl = document.getElementById("saveStatus");
const muteBtn = document.getElementById("muteBtn");
const shareBtn = document.getElementById("shareBtn");

const victoryModal = document.getElementById("victoryModal");
const modalTitle = document.getElementById("modalTitle");
const modalSummary = document.getElementById("modalSummary");
const sharePreview = document.getElementById("sharePreview");
const copyShareBtn = document.getElementById("copyShareBtn");
const playAgainBtn = document.getElementById("playAgainBtn");
const closeModalBtn = document.getElementById("closeModalBtn");
const copyToast = document.getElementById("copyToast");

const audio = createSolaraAudio();
const todayStr = new Date().toISOString().slice(0, 10);

let state = createGameState({ mode: "adventure", dateStr: todayStr });
let revision = 0;
let dailyStreak = Number(localStorage.getItem("solara_streak") || 0);
let victoryShown = false;
let animClock = 0;

// Input state
const keysDown = new Set();
const touchDirs = { up: false, down: false, left: false, right: false };
const touchActs = { sword: false, shield: false };
const pendingPresses = { sword: false, boomerang: false, lantern: false };

const ROOM_HINTS = {
  meadow: "Slash emerald bushes for hearts & gems, snag the Key across the brook, then head North.",
  courtyard: "Parry Octo-Turret stones with Shield (K), push the rune block onto the switch, or use Boomerang (E) for the moat Key!",
  sanctum: "Light all 4 ancient braziers with the Sun Lantern (Q) to unseal the Heart Container & Key.",
  vault: "Throw the Gale Boomerang (E) across the moat to flip the Crystal Switch and lower the blue barriers!",
  spire: "Parry the Spire Guardian's golden orbs with Shield (K) or stun with Boomerang (E), then unleash your Sword Spin!",
  daily: "Solve the Daily Shrine: push the block, light every brazier with Lantern (Q), and flip the Crystal Switch with Boomerang (E)!",
};

function startMode(mode) {
  state = createGameState({ mode, dateStr: todayStr });
  portalGameplayStart();
  victoryShown = false;
  victoryModal.classList.add("hidden");
  document.querySelectorAll(".mode-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === mode);
  });
  updateHud();
}

// Keyboard handlers
window.addEventListener("keydown", (e) => {
  audio.startBgm();
  const code = e.code;
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(code)) {
    e.preventDefault();
  }
  if (!keysDown.has(code)) {
    if (code === "Space" || code === "KeyJ") pendingPresses.sword = true;
    if (code === "KeyE") pendingPresses.boomerang = true;
    if (code === "KeyQ") pendingPresses.lantern = true;
    if (code === "KeyR") startMode(state.mode);
    if (code === "KeyM") toggleAudio();
  }
  keysDown.add(code);
});

window.addEventListener("keyup", (e) => {
  keysDown.delete(e.code);
});

function toggleAudio() {
  const m = audio.toggleMute();
  muteBtn.textContent = m ? "🔇" : "🔊";
}
muteBtn.addEventListener("click", () => {
  audio.startBgm();
  toggleAudio();
});

// Relic HUD slot clicks
document.querySelectorAll(".relic-slot").forEach((btn) => {
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    audio.startBgm();
    const act = btn.dataset.action;
    if (act === "sword") pendingPresses.sword = true;
    if (act === "boomerang") pendingPresses.boomerang = true;
    if (act === "lantern") pendingPresses.lantern = true;
    if (act === "shield") touchActs.shield = true;
  });
  btn.addEventListener("pointerup", () => {
    if (btn.dataset.action === "shield") touchActs.shield = false;
  });
});

// Mode buttons
document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    audio.startBgm();
    startMode(btn.dataset.mode);
  });
});

// Mobile Touch D-Pad & Action Buttons
document.querySelectorAll(".dpad-btn").forEach((btn) => {
  const dir = btn.dataset.dir;
  const on = (e) => {
    e.preventDefault();
    audio.startBgm();
    touchDirs[dir] = true;
    btn.classList.add("pressed");
  };
  const off = () => {
    touchDirs[dir] = false;
    btn.classList.remove("pressed");
  };
  btn.addEventListener("pointerdown", on);
  btn.addEventListener("pointerup", off);
  btn.addEventListener("pointercancel", off);
  btn.addEventListener("pointerleave", off);
});

document.querySelectorAll(".act-btn").forEach((btn) => {
  const act = btn.dataset.act;
  const on = (e) => {
    e.preventDefault();
    audio.startBgm();
    btn.classList.add("pressed");
    if (act === "sword") {
      pendingPresses.sword = true;
      touchActs.sword = true;
    } else if (act === "shield") {
      touchActs.shield = true;
    } else if (act === "boomerang") {
      pendingPresses.boomerang = true;
    } else if (act === "lantern") {
      pendingPresses.lantern = true;
    }
  };
  const off = () => {
    btn.classList.remove("pressed");
    if (act === "sword") touchActs.sword = false;
    if (act === "shield") touchActs.shield = false;
  };
  btn.addEventListener("pointerdown", on);
  btn.addEventListener("pointerup", off);
  btn.addEventListener("pointercancel", off);
  btn.addEventListener("pointerleave", off);
});

// Share & Modal
function openShareModal(titleText) {
  modalTitle.textContent = titleText || (state.status === "victory" ? "Solara Restored!" : "Field Chronicle");
  modalSummary.textContent = `Score ${state.score} • ${Math.round(state.elapsed)}s • ${state.enemiesDefeated} foes • ${state.parries} parries`;
  sharePreview.textContent = buildSolaraShareCard(state, Math.max(1, dailyStreak));
  copyToast.textContent = "";
  victoryModal.classList.remove("hidden");
}

shareBtn.addEventListener("click", () => openShareModal("Solara Share Card"));
closeModalBtn.addEventListener("click", () => victoryModal.classList.add("hidden"));
playAgainBtn.addEventListener("click", () => startMode(state.mode));
copyShareBtn.addEventListener("click", async () => {
  const text = sharePreview.textContent;
  try {
    await navigator.clipboard.writeText(text);
    copyToast.textContent = "Copied to clipboard!";
  } catch {
    copyToast.textContent = "Share card ready to copy above.";
  }
});

// Save Slots (SQLite API + localStorage fallback)
function renderSaveMeta(slots) {
  for (let s = 1; s <= 3; s++) {
    const el = document.getElementById(`slot-meta-${s}`);
    const data = slots[s];
    if (data && data.roomId) {
      el.textContent = `${ROOM_META[data.roomId]?.name || data.roomId} • ${data.gems || 0}◆`;
    } else {
      el.textContent = "Empty";
    }
  }
}

function getLocalSaves() {
  try { return JSON.parse(localStorage.getItem("solara_saves") || "{}"); } catch { return {}; }
}

async function fetchBootstrapAndSaves() {
  streakEl.textContent = String(dailyStreak);
  renderSaveMeta(getLocalSaves());
  try {
    const [bRes, sRes] = await Promise.all([
      fetch(`/api/bootstrap?date=${todayStr}`),
      fetch("/api/saves"),
    ]);
    if (bRes.ok) {
      const b = await bRes.json();
      revision = b.revision || 0;
      if (b.streak && b.streak.current > dailyStreak) {
        dailyStreak = b.streak.current;
        streakEl.textContent = String(dailyStreak);
      }
    }
    if (sRes.ok) {
      const s = await sRes.json();
      if (s.revision) revision = s.revision;
      if (s.slots) {
        localStorage.setItem("solara_saves", JSON.stringify(s.slots));
        renderSaveMeta(s.slots);
      }
    }
  } catch {
    // Offline static HTML5 mode — localStorage active
  }
}

async function saveToSlot(slot) {
  const payload = serializeAdventureSave(state);
  const local = getLocalSaves();
  local[slot] = payload;
  localStorage.setItem("solara_saves", JSON.stringify(local));
  renderSaveMeta(local);
  saveStatusEl.textContent = `Saved Slot ${slot}`;
  try {
    const res = await fetch("/api/saves", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot, expectedRevision: revision, data: payload }),
    });
    if (res.ok) {
      const j = await res.json();
      revision = j.revision;
    }
  } catch {
    // static mode
  }
}

function loadFromSlot(slot) {
  const local = getLocalSaves();
  const data = local[slot];
  if (!data) {
    saveStatusEl.textContent = `Slot ${slot} empty`;
    return;
  }
  startMode(data.mode || "adventure");
  if (state.rooms[data.roomId]) {
    state.roomId = data.roomId;
    state.rooms[data.roomId].visited = true;
  }
  state.player.hp = Math.min(data.maxHp || 6, data.hp || 6);
  state.player.maxHp = data.maxHp || 6;
  state.player.keys = data.keys || 0;
  state.player.gems = data.gems || 0;
  state.score = data.score || 0;
  saveStatusEl.textContent = `Loaded Slot ${slot}`;
  updateHud();
}

document.querySelectorAll("[data-save]").forEach((btn) => {
  btn.addEventListener("click", () => saveToSlot(Number(btn.dataset.save)));
});
document.querySelectorAll("[data-load]").forEach((btn) => {
  btn.addEventListener("click", () => loadFromSlot(Number(btn.dataset.load)));
});

async function submitRunCompletion() {
  if (state.mode === "daily") {
    dailyStreak = Math.max(1, dailyStreak + 1);
    localStorage.setItem("solara_streak", String(dailyStreak));
    streakEl.textContent = String(dailyStreak);
    try {
      const res = await fetch("/api/progress/daily", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: revision,
          dateStr: state.dateStr,
          moves: Math.round(state.elapsed),
          par: 45,
          stars: state.elapsed <= 45 ? 3 : 2,
          score: state.score,
        }),
      });
      if (res.ok) {
        const j = await res.json();
        revision = j.revision;
      }
    } catch {}
  } else {
    try {
      const res = await fetch("/api/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: revision,
          mode: state.mode,
          playerName: "Solara",
          score: state.score,
          moves: Math.round(state.elapsed),
        }),
      });
      if (res.ok) {
        const j = await res.json();
        revision = j.revision;
      }
    } catch {}
  }
}

// HUD Updater
function updateHud() {
  const p = state.player;
  const maxContainers = Math.ceil(p.maxHp / 2);
  let heartsHtml = "";
  for (let i = 0; i < maxContainers; i++) {
    const val = p.hp - i * 2;
    if (val >= 2) heartsHtml += '<span class="heart-icon">♥</span>';
    else if (val === 1) heartsHtml += '<span class="heart-icon" style="opacity:0.65">♥</span>';
    else heartsHtml += '<span class="heart-icon empty">♥</span>';
  }
  heartsEl.innerHTML = heartsHtml;
  keysEl.textContent = String(p.keys);
  gemsEl.textContent = String(p.gems);
  scoreEl.textContent = `${state.score} PTS`;

  const mins = String(Math.floor(state.elapsed / 60)).padStart(2, "0");
  const secs = String(Math.floor(state.elapsed % 60)).padStart(2, "0");
  timerEl.textContent = `${mins}:${secs}`;

  const meta = ROOM_META[state.roomId];
  roomNameEl.textContent = meta?.name || state.roomId;
  hintEl.textContent = ROOM_HINTS[state.roomId] || "";

  document.getElementById("slot-sword").classList.toggle("active", p.swordTimer > 0 || p.swordCharge > 0.1);
  document.getElementById("slot-shield").classList.toggle("active", p.shielding);
  document.getElementById("slot-boomerang").classList.toggle("active", p.activeRelic === "boomerang" && !p.shielding);
  document.getElementById("slot-lantern").classList.toggle("active", p.activeRelic === "lantern" || p.lanternTimer > 0);

  if (state.bannerTimer > 0) {
    bannerEl.textContent = state.bannerText;
    bannerEl.classList.add("visible");
  } else {
    bannerEl.classList.remove("visible");
  }
}

// ==========================================
// 16-BIT SUNLIT CARTOGRAPHY CANVAS RENDERER
// ==========================================
function drawTile(g, room, biome, ch, col, row, ox, oy) {
  const x = ox + col * TILE_SIZE;
  const y = oy + row * TILE_SIZE;
  const S = TILE_SIZE;

  // Base floor
  if (biome === "meadow") {
    g.fillStyle = (col + row) % 2 === 0 ? "#28583e" : "#2f6547";
    g.fillRect(x, y, S, S);
    // Sandstone footpath leading up the center aisle to the bridge & north temple gate
    if (col === 7 && (row <= 2 || (row >= 6 && row <= 9))) {
      g.fillStyle = "#bfa775";
      g.fillRect(x + 6, y + 4, S - 12, S - 8);
      g.fillStyle = "#d9c598";
      g.fillRect(x + 9, y + 7, S - 18, S - 14);
    } else if ((col * 7 + row * 13) % 5 === 0) {
      g.fillStyle = "#3c7c57";
      g.fillRect(x + 10, y + 14, 3, 6);
      g.fillRect(x + 15, y + 16, 3, 5);
    }
  } else if (biome === "courtyard" || biome === "spire") {
    // Warm sandstone temple flagstones
    g.fillStyle = (col + row) % 2 === 0 ? "#cbb483" : "#d9c598";
    g.fillRect(x, y, S, S);
    g.strokeStyle = "rgba(116, 97, 62, 0.35)";
    g.lineWidth = 1;
    g.strokeRect(x + 1, y + 1, S - 2, S - 2);
  } else if (biome === "sanctum") {
    g.fillStyle = (col + row) % 2 === 0 ? "#4a4337" : "#564e3f";
    g.fillRect(x, y, S, S);
    g.strokeStyle = "rgba(28, 22, 16, 0.35)";
    g.strokeRect(x + 1, y + 1, S - 2, S - 2);
  } else {
    // Crystal Vault
    g.fillStyle = (col + row) % 2 === 0 ? "#364c52" : "#3f5860";
    g.fillRect(x, y, S, S);
    g.strokeStyle = "rgba(20, 32, 38, 0.35)";
    g.strokeRect(x + 1, y + 1, S - 2, S - 2);
  }

  if (ch === "f") {
    // Sunlit wildflowers
    const sway = Math.sin(animClock * 3 + col + row) * 1.5;
    g.fillStyle = "#f5b841";
    g.fillRect(x + 12 + sway, y + 14, 5, 5);
    g.fillStyle = "#fff3d1";
    g.fillRect(x + 30 - sway, y + 28, 5, 5);
    g.fillStyle = "#e63946";
    g.fillRect(x + 22 + sway, y + 34, 4, 4);
  } else if (ch === "#") {
    // Handcrafted stone/hedgerow wall
    if (biome === "meadow") {
      g.fillStyle = "#183625";
      g.fillRect(x, y, S, S);
      g.fillStyle = "#234d36";
      g.fillRect(x + 3, y + 3, S - 6, S - 10);
      g.fillStyle = "#326b49";
      g.fillRect(x + 6, y + 6, S - 12, 10);
    } else {
      g.fillStyle = "#5c5240";
      g.fillRect(x, y, S, S);
      g.fillStyle = "#8c7b5d";
      g.fillRect(x + 3, y + 3, S - 6, S - 9);
      g.fillStyle = "#b09e7a";
      g.fillRect(x + 4, y + 4, S - 8, 6);
    }
  } else if (ch === "~") {
    // Shimmering cerulean water with sunlit foam
    g.fillStyle = "#246eb9";
    g.fillRect(x, y, S, S);
    g.fillStyle = "#2e86de";
    g.fillRect(x, y + 3, S, S - 6);
    const wave = Math.sin(animClock * 4 + col * 0.9 + row * 0.6) * 4;
    g.fillStyle = "#7cc4ff";
    g.fillRect(x + 6 + wave, y + 12, 15, 3);
    g.fillRect(x + 20 - wave, y + 30, 13, 3);
  } else if (ch === "=") {
    // Stone & timber bridge
    g.fillStyle = "#8a623c";
    g.fillRect(x, y, S, S);
    g.fillStyle = "#a87b4f";
    for (let i = 4; i < S; i += 11) {
      g.fillRect(x + 3, y + i, S - 6, 7);
    }
    g.fillStyle = "#5e4023";
    g.fillRect(x, y, 4, S);
    g.fillRect(x + S - 4, y, 4, S);
  } else if (ch === "B") {
    // Lush cuttable emerald bush
    g.fillStyle = "#183b27";
    g.beginPath();
    g.arc(x + S / 2, y + S / 2 + 3, 19, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2d7548";
    g.beginPath();
    g.arc(x + S / 2, y + S / 2, 17, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#4ca868";
    g.beginPath();
    g.arc(x + S / 2 - 4, y + S / 2 - 5, 8, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f5b841";
    g.fillRect(x + 28, y + 18, 4, 4);
  } else if (ch === "S") {
    // Sunken bronze floor switch
    g.fillStyle = "#7a6338";
    g.fillRect(x + 8, y + 8, S - 16, S - 16);
    g.fillStyle = "#f5b841";
    g.fillRect(x + 14, y + 14, S - 28, S - 28);
  } else if (ch === "P") {
    // Carved sandstone rune push-block
    g.fillStyle = "#6e5c3e";
    g.fillRect(x + 3, y + 4, S - 6, S - 6);
    g.fillStyle = "#d9c598";
    g.fillRect(x + 5, y + 5, S - 10, S - 12);
    g.strokeStyle = "#8a6d3b";
    g.lineWidth = 2;
    g.strokeRect(x + 12, y + 12, S - 24, S - 24);
    g.fillStyle = "#2e86de";
    g.fillRect(x + 20, y + 20, 8, 8);
  } else if (ch === "T" || ch === "L") {
    // Ancient brazier
    g.fillStyle = "#3a3530";
    g.fillRect(x + 10, y + 14, S - 20, S - 18);
    g.fillStyle = "#70655a";
    g.fillRect(x + 13, y + 10, S - 26, 10);
    if (ch === "L") {
      const flick = Math.sin(animClock * 16 + col) * 2;
      g.fillStyle = "rgba(245, 184, 65, 0.25)";
      g.beginPath();
      g.arc(x + S / 2, y + 18, 30 + flick, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#ff7b00";
      g.beginPath();
      g.arc(x + S / 2, y + 18, 10 + flick * 0.4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#fff1a8";
      g.beginPath();
      g.arc(x + S / 2, y + 19, 5, 0, Math.PI * 2);
      g.fill();
    }
  } else if (ch === "C") {
    // Faceted Crystal Switch
    const isRed = room.crystalState === 1;
    g.fillStyle = "#2674c4";
    g.fillRect(x, y, S, S);
    g.fillStyle = "#6e6556";
    g.fillRect(x + 10, y + 10, S - 20, S - 20);
    g.fillStyle = isRed ? "#e63946" : "#38a3ff";
    g.beginPath();
    g.moveTo(x + S / 2, y + 8);
    g.lineTo(x + S - 10, y + S / 2);
    g.lineTo(x + S / 2, y + S - 8);
    g.lineTo(x + 10, y + S / 2);
    g.closePath();
    g.fill();
  } else if (ch === "b" || ch === "r") {
    const raised = (ch === "b" && room.crystalState === 0) || (ch === "r" && room.crystalState === 1);
    const colHex = ch === "b" ? "#2e86de" : "#e63946";
    if (raised) {
      g.fillStyle = colHex;
      g.fillRect(x + 4, y + 4, S - 8, S - 8);
      g.fillStyle = "rgba(255,255,255,0.35)";
      g.fillRect(x + 8, y + 8, S - 16, 8);
    } else {
      g.strokeStyle = colHex;
      g.lineWidth = 2;
      g.strokeRect(x + 8, y + 8, S - 16, S - 16);
    }
  } else if (ch === "D") {
    // Brass-banded Locked Door
    g.fillStyle = "#6b4724";
    g.fillRect(x + 2, y + 2, S - 4, S - 4);
    g.strokeStyle = "#f5b841";
    g.lineWidth = 3;
    g.strokeRect(x + 5, y + 5, S - 10, S - 10);
    g.fillStyle = "#181410";
    g.beginPath();
    g.arc(x + S / 2, y + S / 2 - 2, 5, 0, Math.PI * 2);
    g.fill();
    g.fillRect(x + S / 2 - 2, y + S / 2, 4, 8);
  } else if (ch === "G") {
    // Puzzle Gate
    g.fillStyle = "#3f382e";
    g.fillRect(x + 2, y + 2, S - 4, S - 4);
    g.fillStyle = "#f5b841";
    for (let i = 9; i < S - 6; i += 10) {
      g.fillRect(x + i, y + 5, 4, S - 10);
    }
  } else if (ch === "K") {
    // Golden Small Key
    const bob = Math.sin(animClock * 5) * 3;
    g.fillStyle = "#f5b841";
    g.beginPath();
    g.arc(x + S / 2, y + 16 + bob, 7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2674c4";
    g.beginPath();
    g.arc(x + S / 2, y + 16 + bob, 3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f5b841";
    g.fillRect(x + S / 2 - 2, y + 22 + bob, 4, 15);
    g.fillRect(x + S / 2 + 2, y + 30 + bob, 5, 3);
    g.fillRect(x + S / 2 + 2, y + 34 + bob, 4, 3);
  } else if (ch === "H") {
    // Heart Container
    const bob = Math.sin(animClock * 5) * 3;
    g.fillStyle = "#f5b841";
    g.beginPath();
    g.arc(x + S / 2, y + S / 2 + bob, 14, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#e63946";
    g.beginPath();
    g.arc(x + S / 2 - 4, y + S / 2 - 2 + bob, 5, 0, Math.PI * 2);
    g.arc(x + S / 2 + 4, y + S / 2 - 2 + bob, 5, 0, Math.PI * 2);
    g.moveTo(x + S / 2 - 9, y + S / 2 + bob);
    g.lineTo(x + S / 2, y + S / 2 + 10 + bob);
    g.lineTo(x + S / 2 + 9, y + S / 2 + bob);
    g.fill();
  } else if (ch === "A") {
    // Crown of Solara / Shrine Altar
    const pulse = Math.sin(animClock * 6) * 4;
    g.fillStyle = "rgba(245, 184, 65, 0.3)";
    g.beginPath();
    g.arc(x + S / 2, y + S / 2, 22 + pulse, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f5b841";
    g.beginPath();
    g.moveTo(x + 12, y + 34);
    g.lineTo(x + 14, y + 14);
    g.lineTo(x + 20, y + 22);
    g.lineTo(x + 24, y + 10);
    g.lineTo(x + 28, y + 22);
    g.lineTo(x + 34, y + 14);
    g.lineTo(x + 36, y + 34);
    g.closePath();
    g.fill();
  }
}

function drawRoom(g, roomId, ox, oy) {
  const room = state.rooms[roomId];
  const biome = ROOM_META[roomId]?.biome || "meadow";
  for (let r = 0; r < ROOM_ROWS; r++) {
    for (let c = 0; c < ROOM_COLS; c++) {
      drawTile(g, room, biome, room.grid[r][c], c, r, ox, oy);
    }
  }

  // Loose pickups
  for (const pk of room.pickups) {
    const px = ox + pk.x;
    const py = oy + pk.y + Math.sin(animClock * 6 + pk.x) * 2;
    if (pk.kind === "heart") {
      g.fillStyle = "#e63946";
      g.beginPath();
      g.arc(px - 3, py - 2, 4, 0, Math.PI * 2);
      g.arc(px + 3, py - 2, 4, 0, Math.PI * 2);
      g.lineTo(px, py + 6);
      g.fill();
    } else {
      g.fillStyle = "#5ce1e6";
      g.beginPath();
      g.moveTo(px, py - 8);
      g.lineTo(px + 6, py);
      g.lineTo(px, py + 8);
      g.lineTo(px - 6, py);
      g.closePath();
      g.fill();
    }
  }

  // Enemies
  for (const e of room.enemies) {
    if (!e.alive) continue;
    const ex = ox + e.x;
    const ey = oy + e.y;
    const flash = e.hurtTimer > 0 && Math.floor(animClock * 30) % 2 === 0;

    if (e.type === "slime") {
      const sq = Math.sin(animClock * 6 + e.id) * 2;
      g.fillStyle = flash ? "#ffffff" : e.stun > 0 ? "#5ce1e6" : "#3ecf71";
      g.beginPath();
      g.ellipse(ex, ey + 2, 15 + sq, 12 - sq * 0.5, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#122119";
      g.fillRect(ex - 6, ey - 2, 3, 4);
      g.fillRect(ex + 3, ey - 2, 3, 4);
    } else if (e.type === "octo") {
      g.fillStyle = flash ? "#ffffff" : e.stun > 0 ? "#5ce1e6" : "#d94e34";
      g.beginPath();
      g.arc(ex, ey, 16, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#f5b841";
      g.fillRect(ex - 7, ey - 5, 4, 4);
      g.fillRect(ex + 3, ey - 5, 4, 4);
      g.fillStyle = "#4d1a10";
      g.beginPath();
      g.arc(ex, ey + 6, 4, 0, Math.PI * 2);
      g.fill();
    } else if (e.type === "wisp") {
      g.fillStyle = flash ? "#ffffff" : e.stun > 0 ? "#5ce1e6" : "#f5b841";
      g.beginPath();
      g.arc(ex, ey, 13, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#1b3426";
      g.fillRect(ex - 5, ey - 3, 3, 5);
      g.fillRect(ex + 2, ey - 3, 3, 5);
    } else if (e.type === "knight") {
      g.fillStyle = flash ? "#ffffff" : e.stun > 0 ? "#5ce1e6" : "#3a7ca5";
      g.fillRect(ex - 14, ey - 16, 28, 30);
      g.fillStyle = "#d9c598";
      g.fillRect(ex - 10, ey - 12, 20, 10);
      g.fillStyle = "#122119";
      g.fillRect(ex - 6, ey - 9, 12, 4);
    } else if (e.type === "boss") {
      // Spire Guardian
      const pulse = Math.sin(animClock * 5) * 3;
      g.strokeStyle = e.phase === 2 ? "#e63946" : "#f5b841";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(ex, ey, e.r + 8 + pulse, animClock, animClock + Math.PI * 1.5);
      g.stroke();

      g.fillStyle = flash ? "#ffffff" : e.stun > 0 ? "#5ce1e6" : e.phase === 2 ? "#8c2332" : "#3f5860";
      g.beginPath();
      g.arc(ex, ey, e.r, 0, Math.PI * 2);
      g.fill();

      // Golden core eye
      g.fillStyle = "#f5b841";
      g.beginPath();
      g.arc(ex, ey, 11, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#122119";
      g.beginPath();
      g.arc(ex, ey, 5, 0, Math.PI * 2);
      g.fill();

      // Boss Health Bar at top of screen
      if (ox === 0 && oy === 0) {
        const bw = 280;
        const bx = (CANVAS_W - bw) / 2;
        g.fillStyle = "rgba(18, 33, 25, 0.85)";
        g.fillRect(bx - 4, 48, bw + 8, 18);
        g.fillStyle = "#e63946";
        g.fillRect(bx, 52, bw * Math.max(0, e.hp / e.maxHp), 10);
        g.strokeStyle = "#f5b841";
        g.lineWidth = 1.5;
        g.strokeRect(bx - 4, 48, bw + 8, 18);
      }
    }
  }

  // Projectiles
  for (const prj of room.projectiles) {
    g.fillStyle = prj.reflected ? "#5ce1e6" : prj.color;
    g.beginPath();
    g.arc(ox + prj.x, oy + prj.y, prj.r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(ox + prj.x - 2, oy + prj.y - 2, prj.r * 0.4, 0, Math.PI * 2);
    g.fill();
  }

  // Torch Sanctum warm ambient darkness that lifts as braziers are lit
  if (biome === "sanctum") {
    let unlit = 0;
    for (let r = 0; r < ROOM_ROWS; r++) {
      for (let c = 0; c < ROOM_COLS; c++) {
        if (room.grid[r][c] === "T") unlit++;
      }
    }
    if (unlit > 0) {
      g.fillStyle = `rgba(12, 18, 14, ${Math.min(0.32, unlit * 0.08)})`;
      g.fillRect(ox, oy, CANVAS_W, CANVAS_H);
    }
  }
}

function drawPlayer(g) {
  const p = state.player;
  if (p.invuln > 0 && Math.floor(animClock * 20) % 2 === 0) return;

  const dv = dirVector(p.dir);
  const bob = Math.sin(p.walkAnim) * 2;

  // Shadow
  g.fillStyle = "rgba(0,0,0,0.3)";
  g.beginPath();
  g.ellipse(p.x, p.y + 13, 12, 6, 0, 0, Math.PI * 2);
  g.fill();

  // Spin-charge aura
  if (p.swordCharge > 0.15) {
    g.strokeStyle = p.swordCharge >= 0.52 ? "#f5b841" : "rgba(245,184,65,0.5)";
    g.lineWidth = 3;
    g.beginPath();
    g.arc(p.x, p.y, 20 + p.swordCharge * 12, 0, Math.PI * 2);
    g.stroke();
  }

  // Emerald Tunic body
  g.fillStyle = "#237a47";
  g.fillRect(p.x - 10, p.y - 6 + bob, 20, 18);
  // Golden belt & trim
  g.fillStyle = "#f5b841";
  g.fillRect(p.x - 10, p.y + 4 + bob, 20, 3);
  // Head
  g.fillStyle = "#f4d3a1";
  g.beginPath();
  g.arc(p.x, p.y - 10 + bob, 9, 0, Math.PI * 2);
  g.fill();
  // Expressive directional eyes
  if (p.dir !== "north") {
    g.fillStyle = "#122119";
    const exOff = p.dir === "east" ? 3 : p.dir === "west" ? -3 : 0;
    g.fillRect(p.x - 4 + exOff, p.y - 10 + bob, 2.5, 3);
    g.fillRect(p.x + 1.5 + exOff, p.y - 10 + bob, 2.5, 3);
  }
  // Flowing golden cloak collar & sword hilt
  g.fillStyle = "#f5b841";
  g.fillRect(p.x - 11, p.y - 5 + bob, 22, 3);
  // Iconic Adventure Cap
  g.fillStyle = "#2ea05b";
  g.beginPath();
  g.arc(p.x, p.y - 13 + bob, 9, Math.PI, 0);
  g.fill();
  g.fillStyle = "#f5b841";
  g.fillRect(p.x - 9, p.y - 14 + bob, 18, 3);
  // Side kite shield resting when not raised
  if (!p.shielding) {
    g.fillStyle = "#2e86de";
    g.fillRect(p.x - 14, p.y - 2 + bob, 5, 11);
    g.fillStyle = "#f5b841";
    g.fillRect(p.x - 13, p.y + 1 + bob, 3, 5);
  }

  // Shield raised
  if (p.shielding) {
    const sx = p.x + dv.x * 16;
    const sy = p.y + dv.y * 16;
    g.fillStyle = "#2e86de";
    g.strokeStyle = "#f5b841";
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(sx, sy, 10, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }

  // Sword-Arc Slash / 360 Spin
  if (p.swordTimer > 0) {
    const baseAngle = Math.atan2(dv.y, dv.x);
    g.strokeStyle = "#fff7d6";
    g.lineWidth = p.swordSpin ? 9 : 7;
    g.beginPath();
    if (p.swordSpin) {
      g.arc(p.x, p.y, 44, 0, Math.PI * 2);
    } else {
      g.arc(p.x, p.y, 38, baseAngle - 1.05, baseAngle + 1.05);
    }
    g.stroke();
    g.strokeStyle = "#f5b841";
    g.lineWidth = 3;
    g.stroke();
  }

  // Sun Lantern flame wave
  if (p.lanternTimer > 0) {
    const fx = p.x + dv.x * 32;
    const fy = p.y + dv.y * 32;
    g.fillStyle = "rgba(245, 184, 65, 0.45)";
    g.beginPath();
    g.arc(fx, fy, 26, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#ff8800";
    g.beginPath();
    g.arc(fx, fy, 14, 0, Math.PI * 2);
    g.fill();
  }

  // Gale Boomerang
  if (p.boomerang) {
    const bm = p.boomerang;
    g.save();
    g.translate(bm.x, bm.y);
    g.rotate(bm.spin);
    g.strokeStyle = "#5ce1e6";
    g.lineWidth = 5;
    g.beginPath();
    g.arc(0, 0, 11, -0.7, 1.8);
    g.stroke();
    g.strokeStyle = "#f5b841";
    g.lineWidth = 2;
    g.stroke();
    g.restore();
  }
}

function drawMinimap() {
  miniCtx.fillStyle = "#13251b";
  miniCtx.fillRect(0, 0, miniCanvas.width, miniCanvas.height);

  const cellW = 56;
  const cellH = 32;
  const ox = 21;
  const oy = 14;

  const list = state.mode === "adventure"
    ? ["meadow", "courtyard", "sanctum", "vault", "spire"]
    : [state.roomId];

  // Draw doorway connector bridges between adjacent adventure rooms
  if (state.mode === "adventure") {
    miniCtx.strokeStyle = "#8c7a56";
    miniCtx.lineWidth = 3;
    const cx = ox + 1 * (cellW + 6) + cellW / 2;
    const cy = oy + 1 * (cellH + 6) + cellH / 2;
    miniCtx.beginPath();
    miniCtx.moveTo(cx, oy + cellH);
    miniCtx.lineTo(cx, oy + 2 * (cellH + 6));
    miniCtx.moveTo(ox + cellW, cy);
    miniCtx.lineTo(ox + 2 * (cellW + 6), cy);
    miniCtx.stroke();
  }

  for (const id of list) {
    const meta = ROOM_META[id];
    const room = state.rooms[id];
    if (!meta || !room) continue;
    const x = ox + meta.mx * (cellW + 6);
    const y = oy + meta.my * (cellH + 6);
    miniCtx.fillStyle = id === state.roomId ? "#326b49" : room.visited ? "#234d36" : "#1a2f24";
    miniCtx.fillRect(x, y, cellW, cellH);
    miniCtx.strokeStyle = id === state.roomId ? "#f5b841" : "#6c6348";
    miniCtx.lineWidth = id === state.roomId ? 2 : 1;
    miniCtx.strokeRect(x, y, cellW, cellH);

    miniCtx.fillStyle = id === state.roomId ? "#fff3d1" : "#d9c598";
    miniCtx.font = "bold 7.5px sans-serif";
    miniCtx.fillText(meta.shortLabel || meta.name.toUpperCase(), x + 4, y + 19);

    if (id === state.roomId) {
      miniCtx.fillStyle = "#f5b841";
      miniCtx.beginPath();
      miniCtx.arc(x + cellW - 8, y + 8, 3.5, 0, Math.PI * 2);
      miniCtx.fill();
    }
  }
}

function render() {
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

  if (state.transition) {
    const { fromId, toId, dir, progress } = state.transition;
    const p = Math.min(1, progress);
    let dx = 0, dy = 0;
    if (dir === "north") dy = CANVAS_H;
    if (dir === "south") dy = -CANVAS_H;
    if (dir === "west")  dx = CANVAS_W;
    if (dir === "east")  dx = -CANVAS_W;
    drawRoom(ctx, fromId, dx * p, dy * p);
    drawRoom(ctx, toId, dx * (p - 1), dy * (p - 1));
  } else {
    drawRoom(ctx, state.roomId, 0, 0);
    drawPlayer(ctx);
  }

  // Particles
  for (const pt of state.particles) {
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;

  drawMinimap();
}

// Main 60fps loop
let lastTs = performance.now();
function loop(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  animClock += dt;

  const input = {
    up: keysDown.has("KeyW") || keysDown.has("ArrowUp") || touchDirs.up,
    down: keysDown.has("KeyS") || keysDown.has("ArrowDown") || touchDirs.down,
    left: keysDown.has("KeyA") || keysDown.has("ArrowLeft") || touchDirs.left,
    right: keysDown.has("KeyD") || keysDown.has("ArrowRight") || touchDirs.right,
    shield: keysDown.has("ShiftLeft") || keysDown.has("ShiftRight") || keysDown.has("KeyK") || touchActs.shield,
    swordHeld: keysDown.has("Space") || keysDown.has("KeyJ") || touchActs.sword,
    swordPress: pendingPresses.sword,
    boomerangPress: pendingPresses.boomerang,
    lanternPress: pendingPresses.lantern,
  };
  pendingPresses.sword = false;
  pendingPresses.boomerang = false;
  pendingPresses.lantern = false;

  stepGame(state, input, dt);

  while (state.events.length) {
    const ev = state.events.shift();
    audio.playEvent(ev);
  }

  if (state.status === "playing") solaraEndSignaled = false;
  else if (!solaraEndSignaled) {
    solaraEndSignaled = true;
    if (state.status !== "victory") portalGameplayEnd();
  }

  if (state.status === "victory" && !victoryShown) {
    victoryShown = true;
    portalGameplayEnd();
    submitRunCompletion();
    openShareModal(state.mode === "daily" ? "Daily Shrine Cleared!" : "Solara Restored!");
  }

  updateHud();
  render();
  requestAnimationFrame(loop);
}

// Expose test hook for automated screenshots / QA
window.__SOLARA__ = {
  getState: () => state,
  startMode,
};

let solaraEndSignaled = false;
portalGameplayStart();
fetchBootstrapAndSaves();
updateHud();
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

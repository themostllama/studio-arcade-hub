// SignalSprint V1 — Precision PCB CAD / Oscilloscope 60fps Renderer & Controller
import {
  DIR,
  DR,
  DC,
  ROT_PERIOD,
  getCellPorts,
  isRotatable,
  rotateTile,
  evaluateCircuit,
  computeStars,
  buildDailyShareCard,
} from "./shared/circuit.mjs";
import { SynthAudio } from "./audio.js";

const audio = new SynthAudio();

const dom = {
  tabs: {
    campaign: document.getElementById("tab-campaign"),
    daily: document.getElementById("tab-daily"),
    endless: document.getElementById("tab-endless"),
  },
  panels: {
    campaign: document.getElementById("panel-campaign"),
    daily: document.getElementById("panel-daily"),
    endless: document.getElementById("panel-endless"),
  },
  badgeStars: document.getElementById("badge-stars"),
  badgeStreak: document.getElementById("badge-streak"),
  btnSound: document.getElementById("btn-sound"),
  btnHint: document.getElementById("btn-hint"),
  btnReset: document.getElementById("btn-reset"),
  telVoltage: document.getElementById("tel-voltage"),
  telCurrent: document.getElementById("tel-current"),
  telTraces: document.getElementById("tel-traces"),
  telStatus: document.getElementById("tel-status"),
  hudBar: document.querySelector(".hud-bar"),
  hudModeLabel: document.getElementById("hud-mode-label"),
  hudBoardName: document.getElementById("hud-board-name"),
  hudCores: document.getElementById("hud-cores"),
  hudMoves: document.getElementById("hud-moves"),
  hudComboCard: document.getElementById("hud-combo-card"),
  hudCombo: document.getElementById("hud-combo"),
  hudScoreCard: document.getElementById("hud-score-card"),
  hudScore: document.getElementById("hud-score"),
  hudTimer: document.getElementById("hud-timer"),
  overloadFill: document.getElementById("overload-fill"),
  boardFrame: document.getElementById("board-frame"),
  canvas: document.getElementById("circuit-canvas"),
  banner: document.getElementById("board-banner"),
  bannerKicker: document.getElementById("banner-kicker"),
  bannerTitle: document.getElementById("banner-title"),
  bannerStars: document.getElementById("banner-stars"),
  bannerStats: document.getElementById("banner-stats"),
  bannerSharePreview: document.getElementById("banner-share-preview"),
  btnCopyShare: document.getElementById("btn-copy-share"),
  btnBannerPrimary: document.getElementById("btn-banner-primary"),
  btnBannerSecondary: document.getElementById("btn-banner-secondary"),
  copyToast: document.getElementById("copy-toast"),
  campaignStarsSummary: document.getElementById("campaign-stars-summary"),
  campaignList: document.getElementById("campaign-list"),
  dailyDatePill: document.getElementById("daily-date-pill"),
  dailyStreakVal: document.getElementById("daily-streak-val"),
  dailyTotalVal: document.getElementById("daily-total-val"),
  dailyCardBox: document.getElementById("daily-card-box"),
  panelShareText: document.getElementById("panel-share-text"),
  btnPanelCopyShare: document.getElementById("btn-panel-copy-share"),
  panelCopyToast: document.getElementById("panel-copy-toast"),
  dailyHistoryList: document.getElementById("daily-history-list"),
  rushRoundPill: document.getElementById("rush-round-pill"),
  playerTagInput: document.getElementById("player-tag-input"),
  btnStartRush: document.getElementById("btn-start-rush"),
  leaderboardList: document.getElementById("leaderboard-list"),
};

const ctx = dom.canvas.getContext("2d");

const state = {
  mode: "campaign",
  serverState: null,
  revision: 1,
  currentLevelId: 1,
  dailyDateKey: null,
  board: null,
  evaluation: null,
  moves: 0,
  elapsedMs: 0,
  timeLeftMs: 45000,
  timeLimitMs: 45000,
  running: false,
  solved: false,
  failed: false,
  cursor: { r: 0, c: 0 },
  hintCell: null,
  lastFrameAt: performance.now(),
  surgeUntil: 0,
  particles: [],
  visualAngles: {},
  rush: {
    active: false,
    seed: "",
    round: 1,
    score: 0,
    combo: 1,
    maxCombo: 1,
    boardsCleared: 0,
    startedAt: 0,
    timeLeftMs: 30000,
    maxTimeMs: 45000,
  },
  lastShareText: "",
};

async function apiGet(path) {
  const res = await fetch(path, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.json();
}

async function apiPost(path, payload) {
  const body = { ...payload, expectedRevision: state.revision };
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (res.status === 409 && data.currentRevision) {
    state.revision = data.currentRevision;
    const retry = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ ...payload, expectedRevision: state.revision }),
    });
    const retryData = await retry.json();
    if (!retry.ok) throw new Error(retryData.error || "API error");
    state.revision = retryData.revision;
    return retryData;
  }
  if (!res.ok) throw new Error(data.error || `POST ${path} failed`);
  if (data.revision) state.revision = data.revision;
  return data;
}

function updateSoundIcon() {
  dom.btnSound.textContent = audio.muted ? "SFX:OFF" : "SFX:ON";
}

function renderServerState() {
  const s = state.serverState;
  if (!s) return;
  dom.badgeStars.textContent = `${s.totalStars}/${s.maxStars}★`;
  dom.badgeStreak.textContent = `🔥${s.daily.streak}`;
  dom.campaignStarsSummary.textContent = `${s.totalStars} / ${s.maxStars} ★`;

  dom.campaignList.innerHTML = "";
  for (const spec of s.campaignSpecs || []) {
    const rec = s.campaign[spec.id];
    const btn = document.createElement("button");
    btn.className = "level-btn";
    if (state.mode === "campaign" && state.currentLevelId === spec.id) btn.classList.add("active");
    if (rec) btn.classList.add("cleared");
    const starsStr = rec ? "★".repeat(rec.bestStars) + "☆".repeat(3 - rec.bestStars) : "☆☆☆";
    const idLabel = String(spec.id).padStart(2, "0");
    btn.innerHTML = `
      <div class="lvl-top"><span>SEC-${idLabel}</span><span class="lvl-stars">${starsStr}</span></div>
      <div class="lvl-name">${spec.name}</div>
      <div class="lvl-sub">${spec.subtitle}${rec ? ` · ${(rec.bestTimeMs / 1000).toFixed(1)}s` : ""}</div>
    `;
    btn.addEventListener("click", () => {
      switchMode("campaign", false);
      loadCampaignLevel(spec.id);
    });
    dom.campaignList.appendChild(btn);
  }

  dom.dailyDatePill.textContent = s.daily.today;
  dom.dailyStreakVal.textContent = `🔥 ${s.daily.streak}`;
  dom.dailyTotalVal.textContent = String(s.daily.totalCompleted);
  if (s.daily.todayRecord) {
    dom.dailyCardBox.hidden = false;
    dom.panelShareText.textContent = s.daily.todayRecord.shareText;
    state.lastShareText = s.daily.todayRecord.shareText;
  } else {
    dom.dailyCardBox.hidden = true;
  }

  dom.dailyHistoryList.innerHTML = "";
  if (s.daily.history.length === 0) {
    const li = document.createElement("li");
    li.className = "history-item";
    li.innerHTML = `<span class="lb-meta">No daily schematics logged yet.</span>`;
    dom.dailyHistoryList.appendChild(li);
  } else {
    for (const h of s.daily.history) {
      const li = document.createElement("li");
      li.className = "history-item";
      li.innerHTML = `
        <strong>${h.dateKey}</strong>
        <span>${"⭐".repeat(h.stars)}</span>
        <span class="lb-meta">${(h.timeMs / 1000).toFixed(1)}s · ${h.moves}m</span>
      `;
      dom.dailyHistoryList.appendChild(li);
    }
  }

  dom.leaderboardList.innerHTML = "";
  if (s.leaderboard.length === 0) {
    const li = document.createElement("li");
    li.className = "lb-item";
    li.innerHTML = `<span class="lb-meta">No rush runs recorded yet.</span>`;
    dom.leaderboardList.appendChild(li);
  } else {
    s.leaderboard.slice(0, 10).forEach((entry, idx) => {
      const li = document.createElement("li");
      li.className = "lb-item";
      li.innerHTML = `
        <span class="lb-rank">#${idx + 1}</span>
        <span class="lb-tag">${entry.playerTag}</span>
        <span class="lb-meta">${entry.boardsCleared} clr · x${entry.maxCombo}</span>
        <span class="lb-score">${entry.score.toLocaleString()}</span>
      `;
      dom.leaderboardList.appendChild(li);
    });
  }
}

function initBoardState(board, { timeLimitMs = null } = {}) {
  state.board = board;
  state.moves = 0;
  state.elapsedMs = 0;
  state.timeLimitMs = timeLimitMs || board.timeLimitSec * 1000;
  state.timeLeftMs = state.timeLimitMs;
  state.running = true;
  state.solved = false;
  state.failed = false;
  state.hintCell = null;
  state.cursor = { r: 0, c: 0 };
  state.visualAngles = {};
  for (let r = 0; r < board.rows; r++) {
    for (let c = 0; c < board.cols; c++) {
      state.visualAngles[`${r},${c}`] = (board.grid[r][c].rot || 0) * (Math.PI / 2);
    }
  }
  state.evaluation = evaluateCircuit(board);
  dom.banner.hidden = true;
  dom.boardFrame.classList.remove("surge-glow");
  updateHud();
}

function updateHud() {
  const b = state.board;
  const ev = state.evaluation;
  if (!b || !ev) return;

  const isRush = state.mode === "endless";
  dom.hudBar.classList.toggle("rush-mode", isRush);
  dom.hudComboCard.hidden = !isRush;
  dom.hudScoreCard.hidden = !isRush;

  if (state.mode === "campaign") {
    dom.hudModeLabel.textContent = `CAMPAIGN // SEC-${String(state.currentLevelId).padStart(2, "0")}`;
  } else if (state.mode === "daily") {
    dom.hudModeLabel.textContent = `DAILY // ${state.dailyDateKey || ""}`;
  } else {
    dom.hudModeLabel.textContent = `ENDLESS // SECTOR #${String(state.rush.round).padStart(2, "0")}`;
    dom.rushRoundPill.textContent = `SECTOR #${String(state.rush.round).padStart(2, "0")}`;
  }

  dom.hudBoardName.textContent = b.name;
  dom.hudCores.textContent = `${ev.poweredCores} / ${ev.totalCores}`;
  dom.hudCores.className = "hud-val " + (ev.solved ? "phosphor" : "gold");
  dom.hudMoves.textContent = `${state.moves} / ${b.parMoves}`;
  dom.hudCombo.textContent = `x${state.rush.combo}`;
  dom.hudScore.textContent = state.rush.score.toLocaleString();

  // Live Oscilloscope Telemetry Readout
  const voltage = ev.solved ? 12.0 : 5.0 + (ev.poweredCores / Math.max(1, ev.totalCores)) * 4.8;
  const currentMa = 80 + ev.poweredCount * 42 + ev.poweredCores * 115;
  dom.telVoltage.textContent = `${voltage.toFixed(2)} V`;
  dom.telVoltage.className = "tel-val " + (ev.solved ? "phosphor" : "gold");
  dom.telCurrent.textContent = `${currentMa} mA`;
  dom.telTraces.textContent = `${String(ev.poweredCount).padStart(2, "0")} NODES`;
  if (ev.solved) {
    dom.telStatus.textContent = "LOCKED";
    dom.telStatus.className = "tel-val phosphor";
  } else if (state.failed) {
    dom.telStatus.textContent = "TRIPPED";
    dom.telStatus.className = "tel-val crimson";
  } else {
    dom.telStatus.textContent = "ROUTING";
    dom.telStatus.className = "tel-val amber";
  }

  const leftSec = Math.max(0, state.timeLeftMs / 1000);
  dom.hudTimer.textContent = leftSec.toFixed(1) + "s";
  const ratio = Math.max(0, Math.min(1, state.timeLeftMs / state.timeLimitMs));
  dom.overloadFill.style.width = `${(ratio * 100).toFixed(1)}%`;
  dom.overloadFill.classList.toggle("warn", ratio <= 0.45 && ratio > 0.22);
  dom.overloadFill.classList.toggle("danger", ratio <= 0.22);
  dom.hudTimer.className = "hud-val " + (ratio <= 0.22 ? "crimson" : "amber");
}

function spawnSurgeParticles(intensity = 46) {
  const w = dom.canvas.clientWidth || 500;
  const h = dom.canvas.clientHeight || 500;
  const b = state.board;
  if (!b) return;
  const pad = 18;
  const cellW = (w - pad * 2) / b.cols;
  const cellH = (h - pad * 2) / b.rows;
  const colors = ["#f5b82e", "#ffe28a", "#39ff88", "#ffffff"];

  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < b.cols; c++) {
      const cell = b.grid[r][c];
      if (cell.type === "core" || cell.type === "source") {
        const cx = pad + (c + 0.5) * cellW;
        const cy = pad + (r + 0.5) * cellH;
        for (let i = 0; i < Math.ceil(intensity / 3); i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 1.6 + Math.random() * 4.2;
          state.particles.push({
            x: cx,
            y: cy,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 1,
            decay: 0.016 + Math.random() * 0.018,
            size: 2 + Math.random() * 2.8,
            color: colors[Math.floor(Math.random() * colors.length)],
          });
        }
      }
    }
  }
}

async function handleTileRotate(r, c, steps = 1) {
  if (!state.board || !state.running || state.solved || state.failed) return;
  const cell = state.board.grid[r]?.[c];
  if (!isRotatable(cell)) return;

  const prevCores = state.evaluation.poweredCores;
  const prevVisual = state.visualAngles[`${r},${c}`] ?? (cell.rot || 0) * (Math.PI / 2);
  rotateTile(state.board, r, c, steps);
  state.moves++;
  state.cursor = { r, c };
  state.hintCell = null;

  state.visualAngles[`${r},${c}`] = prevVisual;
  state.evaluation = evaluateCircuit(state.board);
  updateHud();

  if (state.evaluation.solved) {
    await onCircuitSolved();
  } else if (state.evaluation.poweredCores > prevCores) {
    audio.playCoreLit(state.evaluation.poweredCores);
  } else {
    audio.playRotate(state.evaluation.poweredCount);
  }
}

async function onCircuitSolved() {
  state.solved = true;
  state.running = false;
  state.surgeUntil = performance.now() + 2000;
  dom.boardFrame.classList.add("surge-glow");
  spawnSurgeParticles(56);
  audio.playSurge(state.mode === "endless" ? state.rush.combo : 1);

  const timeMs = Math.max(100, Math.round(state.elapsedMs));
  const b = state.board;

  if (state.mode === "campaign") {
    const stars = computeStars({ moves: state.moves, parMoves: b.parMoves, timeMs, timeLimitSec: b.timeLimitSec });
    try {
      const res = await apiPost("/api/campaign/complete", {
        levelId: state.currentLevelId,
        timeMs,
        moves: state.moves,
      });
      state.serverState = { ...state.serverState, ...res.state };
      renderServerState();
    } catch (e) {
      console.error(e);
    }
    showBanner({
      kicker: `SEC-${String(state.currentLevelId).padStart(2, "0")} CONTINUITY LOCKED`,
      title: "HIGH-VOLTAGE SURGE",
      stars,
      stats: `${(timeMs / 1000).toFixed(1)}s · ${state.moves} ops (Par ${b.parMoves})`,
      primaryLabel: state.currentLevelId < 10 ? `NEXT SEC-${String(state.currentLevelId + 1).padStart(2, "0")} →` : "REPLAY CAMPAIGN",
      onPrimary: () => loadCampaignLevel(state.currentLevelId < 10 ? state.currentLevelId + 1 : 1),
      onSecondary: () => loadCampaignLevel(state.currentLevelId),
    });
  } else if (state.mode === "daily") {
    const stars = computeStars({ moves: state.moves, parMoves: b.parMoves, timeMs, timeLimitSec: b.timeLimitSec });
    const projectedStreak = state.serverState?.daily?.todayRecord
      ? Math.max(1, state.serverState.daily.streak)
      : (state.serverState?.daily?.streak || 0) + 1;
    const shareText = buildDailyShareCard({
      dateKey: state.dailyDateKey,
      stars,
      timeMs,
      moves: state.moves,
      parMoves: b.parMoves,
      streak: projectedStreak,
      board: b,
    });
    state.lastShareText = shareText;
    try {
      const res = await apiPost("/api/daily/complete", {
        dateKey: state.dailyDateKey,
        timeMs,
        moves: state.moves,
        shareText,
      });
      state.serverState = { ...state.serverState, ...res.state };
      renderServerState();
    } catch (e) {
      console.error(e);
    }
    showBanner({
      kicker: `DAILY SCHEMATIC ${state.dailyDateKey}`,
      title: "BUS CONTINUITY LOCKED",
      stars,
      stats: `${(timeMs / 1000).toFixed(1)}s · ${state.moves} ops (Par ${b.parMoves})`,
      shareText,
      primaryLabel: "PLAY ENDLESS RUSH →",
      onPrimary: () => switchMode("endless"),
      onSecondary: () => loadDailyCircuit(),
    });
  } else if (state.mode === "endless") {
    const timeBonus = Math.round(state.timeLeftMs / 100);
    const efficiencyBonus = state.moves <= b.parMoves + 2 ? 150 : 50;
    const gained = (250 + timeBonus + efficiencyBonus) * state.rush.combo;
    state.rush.score += gained;
    state.rush.boardsCleared++;
    state.rush.combo = Math.min(5, state.rush.combo + 1);
    state.rush.maxCombo = Math.max(state.rush.maxCombo, state.rush.combo);
    state.rush.round++;
    state.rush.timeLeftMs = Math.min(state.rush.maxTimeMs, state.timeLeftMs + 10000);
    updateHud();

    setTimeout(() => {
      if (state.mode === "endless" && state.rush.active) {
        loadEndlessRound();
      }
    }, 650);
  }
}

async function onOverload() {
  state.failed = true;
  state.running = false;
  audio.playOverload();
  updateHud();

  if (state.mode === "endless" && state.rush.active) {
    state.rush.active = false;
    const durationMs = Math.max(500, Math.round(performance.now() - state.rush.startedAt));
    const playerTag = (dom.playerTagInput.value || "VOLT").trim().slice(0, 16) || "VOLT";
    try {
      const res = await apiPost("/api/endless/score", {
        playerTag,
        score: state.rush.score,
        boardsCleared: state.rush.boardsCleared,
        maxCombo: state.rush.maxCombo,
        durationMs,
      });
      state.serverState = { ...state.serverState, ...res.state };
      renderServerState();
    } catch (e) {
      console.error(e);
    }
    showBanner({
      kicker: "ENDLESS RUSH THERMAL TRIP",
      title: `SCORE: ${state.rush.score.toLocaleString()}`,
      stars: 0,
      stats: `${state.rush.boardsCleared} sectors cleared · Max Multiplier x${state.rush.maxCombo}`,
      primaryLabel: "NEW RUSH",
      onPrimary: () => startEndlessRush(),
      onSecondary: () => switchMode("campaign"),
    });
  } else {
    showBanner({
      kicker: "THERMAL OVERLOAD",
      title: "BREAKER TRIPPED",
      stars: 0,
      stats: `Locked ${state.evaluation.poweredCores}/${state.evaluation.totalCores} cores in ${state.moves} ops`,
      primaryLabel: "RETRY SECTOR",
      onPrimary: () => resetCurrentBoard(),
      onSecondary: () => switchMode("campaign"),
    });
  }
}

function showBanner({ kicker, title, stars, stats, shareText = "", primaryLabel, onPrimary, onSecondary }) {
  dom.bannerKicker.textContent = kicker;
  dom.bannerTitle.textContent = title;
  dom.bannerStars.textContent = stars > 0 ? "⭐".repeat(stars) + "☆".repeat(3 - stars) : "⚡";
  dom.bannerStats.textContent = stats;
  dom.copyToast.textContent = "";
  if (shareText) {
    dom.bannerSharePreview.hidden = false;
    dom.bannerSharePreview.textContent = shareText;
    dom.btnCopyShare.hidden = false;
  } else {
    dom.bannerSharePreview.hidden = true;
    dom.btnCopyShare.hidden = true;
  }
  dom.btnBannerPrimary.textContent = primaryLabel;
  dom.btnBannerPrimary.onclick = onPrimary;
  dom.btnBannerSecondary.onclick = onSecondary;
  dom.banner.hidden = false;
}

async function copyShareText(text, toastEl) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toastEl.textContent = "COPIED SHARE CARD TO CLIPBOARD";
  } catch {
    toastEl.textContent = "SHARE CARD READY IN BUFFER";
  }
}

async function loadCampaignLevel(levelId) {
  state.currentLevelId = levelId;
  const data = await apiGet(`/api/campaign/${levelId}`);
  state.revision = data.revision || state.revision;
  initBoardState(data.board);
  renderServerState();
}

async function loadDailyCircuit() {
  const data = await apiGet("/api/daily");
  state.dailyDateKey = data.dateKey;
  state.revision = data.revision || state.revision;
  initBoardState(data.board);
  renderServerState();
}

async function startEndlessRush() {
  state.rush = {
    active: true,
    seed: `rush-${Date.now().toString(36)}`,
    round: 1,
    score: 0,
    combo: 1,
    maxCombo: 1,
    boardsCleared: 0,
    startedAt: performance.now(),
    timeLeftMs: 30000,
    maxTimeMs: 45000,
  };
  await loadEndlessRound();
}

async function loadEndlessRound() {
  const data = await apiGet(`/api/endless/board?round=${state.rush.round}&seed=${encodeURIComponent(state.rush.seed)}`);
  initBoardState(data.board, { timeLimitMs: state.rush.maxTimeMs });
  state.timeLeftMs = state.rush.timeLeftMs;
  updateHud();
}

function resetCurrentBoard() {
  if (state.mode === "campaign") loadCampaignLevel(state.currentLevelId);
  else if (state.mode === "daily") loadDailyCircuit();
  else startEndlessRush();
}

function switchMode(mode, loadBoard = true) {
  state.mode = mode;
  for (const key of ["campaign", "daily", "endless"]) {
    const active = key === mode;
    dom.tabs[key].classList.toggle("active", active);
    dom.tabs[key].setAttribute("aria-selected", String(active));
    dom.panels[key].hidden = !active;
  }
  if (!loadBoard) return;
  if (mode === "campaign") loadCampaignLevel(state.currentLevelId);
  else if (mode === "daily") loadDailyCircuit();
  else startEndlessRush();
}

function triggerHint() {
  const b = state.board;
  if (!b || !state.running) return;
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < b.cols; c++) {
      const cell = b.grid[r][c];
      if (!cell.locked && !cell.decoy && typeof cell.solutionRot === "number") {
        const period = ROT_PERIOD[cell.type] || 1;
        if (period > 1 && cell.rot % period !== cell.solutionRot % period) {
          state.hintCell = { r, c, until: performance.now() + 2600 };
          state.cursor = { r, c };
          audio.playRotate(6);
          return;
        }
      }
    }
  }
}

function resizeCanvas() {
  const rect = dom.boardFrame.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = Math.max(240, Math.floor(Math.min(rect.width, rect.height)));
  if (dom.canvas.width !== Math.floor(size * dpr) || dom.canvas.height !== Math.floor(size * dpr)) {
    dom.canvas.width = Math.floor(size * dpr);
    dom.canvas.height = Math.floor(size * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return size;
}

function getBoardGeometry() {
  const b = state.board;
  const rect = dom.canvas.getBoundingClientRect();
  const size = Math.max(240, Math.floor(Math.min(rect.width, rect.height) || 500));
  const pad = Math.max(16, Math.floor(size * 0.042));
  const cols = b ? b.cols : 4;
  const rows = b ? b.rows : 4;
  const cellSize = (size - pad * 2) / Math.max(cols, rows);
  const offsetX = (size - cellSize * cols) / 2;
  const offsetY = (size - cellSize * rows) / 2;
  return { size, pad, cols, rows, cellSize, offsetX, offsetY };
}

function drawCircuit(now) {
  const size = resizeCanvas();
  ctx.clearRect(0, 0, size, size);

  const b = state.board;
  const ev = state.evaluation;
  if (!b || !ev) return;

  const { cellSize, offsetX, offsetY } = getBoardGeometry();
  const surgeActive = now < state.surgeUntil;
  const gap = Math.max(3, cellSize * 0.055);
  const pipeW = Math.max(5, cellSize * 0.165);
  const pulsePhase = (now * 0.0026) % 1;

  // Subtle oscilloscope graticule & micro-via grid dots across the PCB substrate
  ctx.save();
  ctx.strokeStyle = "rgba(124, 141, 156, 0.07)";
  ctx.lineWidth = 1;
  for (let r = 0; r <= b.rows; r++) {
    const y = offsetY + r * cellSize;
    ctx.beginPath();
    ctx.moveTo(offsetX - 8, y);
    ctx.lineTo(offsetX + b.cols * cellSize + 8, y);
    ctx.stroke();
  }
  for (let c = 0; c <= b.cols; c++) {
    const x = offsetX + c * cellSize;
    ctx.beginPath();
    ctx.moveTo(x, offsetY - 8);
    ctx.lineTo(x, offsetY + b.rows * cellSize + 8);
    ctx.stroke();
  }
  // Micro-via gold annular dots at every grid intersection
  for (let r = 0; r <= b.rows; r++) {
    for (let c = 0; c <= b.cols; c++) {
      const x = offsetX + c * cellSize;
      const y = offsetY + r * cellSize;
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = "#5e3d26";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, 0.9, 0, Math.PI * 2);
      ctx.fillStyle = "#0b0e11";
      ctx.fill();
    }
  }
  ctx.restore();

  let coreIdx = 0;
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < b.cols; c++) {
      const cell = b.grid[r][c];
      if (cell.type === "core") coreIdx++;
      const key = `${r},${c}`;
      const x = offsetX + c * cellSize;
      const y = offsetY + r * cellSize;
      const cx = x + cellSize / 2;
      const cy = y + cellSize / 2;
      const pInfo = ev.poweredCells[key];
      const isPowered = Boolean(pInfo);
      const isCursor = state.cursor.r === r && state.cursor.c === c;
      const isHint = state.hintCell && state.hintCell.r === r && state.hintCell.c === c && now < state.hintCell.until;

      // Smooth angle interpolation
      const targetAngle = (cell.rot || 0) * (Math.PI / 2);
      let curAngle = state.visualAngles[key] ?? targetAngle;
      let diff = targetAngle - curAngle;
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      curAngle += diff * 0.28;
      if (Math.abs(diff) < 0.005) curAngle = targetAngle;
      state.visualAngles[key] = curAngle;

      // Sharp-cornered PCB Substrate Pad Plate
      const px = x + gap / 2;
      const py = y + gap / 2;
      const pw = cellSize - gap;
      const ph = cellSize - gap;

      if (cell.type === "blocker") {
        // Keepout Firewall Zone
        ctx.fillStyle = "#191114";
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeStyle = "rgba(255, 59, 78, 0.55)";
        ctx.lineWidth = 1.25;
        ctx.strokeRect(px, py, pw, ph);
        // Diagonal keepout hatching
        ctx.save();
        ctx.beginPath();
        ctx.rect(px + 2, py + 2, pw - 4, ph - 4);
        ctx.clip();
        ctx.strokeStyle = "rgba(255, 59, 78, 0.26)";
        ctx.lineWidth = 1.6;
        for (let k = -ph; k < pw + ph; k += 10) {
          ctx.beginPath();
          ctx.moveTo(px + k, py);
          ctx.lineTo(px + k - ph, py + ph);
          ctx.stroke();
        }
        ctx.restore();
        // Silkscreen label
        ctx.fillStyle = "rgba(255, 59, 78, 0.78)";
        ctx.font = `700 ${Math.max(8, Math.round(cellSize * 0.13))}px monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("KEEPOUT", cx, cy);
        continue;
      }

      if (cell.type === "empty") {
        ctx.fillStyle = "rgba(14, 19, 24, 0.55)";
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeStyle = "rgba(124, 141, 156, 0.08)";
        ctx.lineWidth = 1;
        ctx.strokeRect(px, py, pw, ph);
        continue;
      }

      // Matte dark solder-mask tile plate
      ctx.fillStyle = isPowered
        ? surgeActive
          ? "#102119"
          : "#171c19"
        : "#12171c";
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = isHint
        ? "#ffe28a"
        : isPowered
        ? surgeActive
          ? "rgba(57, 255, 136, 0.75)"
          : "rgba(245, 184, 46, 0.48)"
        : isCursor
        ? "rgba(245, 184, 46, 0.35)"
        : "#232d35";
      ctx.lineWidth = isHint ? 2 : isPowered ? 1.4 : 1;
      ctx.strokeRect(px, py, pw, ph);

      // Tiny silkscreen reference designator in corner (R0C0)
      ctx.fillStyle = "rgba(124, 141, 156, 0.32)";
      ctx.font = `600 ${Math.max(7, Math.round(cellSize * 0.1))}px monospace`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`U${r}${c}`, px + 4, py + 3);

      // Draw Copper & Gold Conduits
      const half = cellSize / 2 - gap * 0.15;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.lineCap = "butt";
      ctx.lineJoin = "miter";

      if (cell.type === "source" || cell.type === "core") {
        const ports = getCellPorts(cell);
        for (const d of ports) {
          drawPortSegment(d, half, pipeW, isPowered, surgeActive);
        }
        const padS = cellSize * 0.44;
        if (cell.type === "source") {
          // Square chamfered VCC Power Terminal
          ctx.fillStyle = "#102419";
          ctx.fillRect(-padS / 2, -padS / 2, padS, padS);
          ctx.strokeStyle = "#39ff88";
          ctx.lineWidth = 2.4;
          ctx.shadowColor = "#39ff88";
          ctx.shadowBlur = 14;
          ctx.strokeRect(-padS / 2, -padS / 2, padS, padS);
          ctx.shadowBlur = 0;
          ctx.fillStyle = "#39ff88";
          ctx.font = `800 ${Math.max(9, Math.round(cellSize * 0.16))}px monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("VCC", 0, 1);
        } else {
          // Precision IC Test-Point Core Pad
          const coreColor = isPowered ? "#39ff88" : "#f5b82e";
          ctx.fillStyle = isPowered ? "#10281b" : "#1f1910";
          ctx.fillRect(-padS / 2, -padS / 2, padS, padS);
          ctx.strokeStyle = coreColor;
          ctx.lineWidth = 2.2;
          ctx.shadowColor = coreColor;
          ctx.shadowBlur = isPowered ? 16 : 6;
          ctx.strokeRect(-padS / 2, -padS / 2, padS, padS);
          ctx.shadowBlur = 0;
          ctx.fillStyle = coreColor;
          ctx.font = `800 ${Math.max(9, Math.round(cellSize * 0.15))}px monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(`TP${coreIdx}`, 0, 1);
        }
      } else if (cell.type === "bridge") {
        // 2-Layer PCB Crossover Bridge (Copper underpass EW, Gold overpass NS)
        const nsLit = pInfo?.channels?.includes("NS");
        const ewLit = pInfo?.channels?.includes("EW");
        drawBridgeChannel(true, half, pipeW * 0.88, ewLit, surgeActive, false);
        // Solder-mask bridge insulator
        ctx.fillStyle = "#11161b";
        ctx.fillRect(-pipeW * 0.78, -pipeW * 0.78, pipeW * 1.56, pipeW * 1.56);
        ctx.strokeStyle = "#3c4c59";
        ctx.lineWidth = 1;
        ctx.strokeRect(-pipeW * 0.78, -pipeW * 0.78, pipeW * 1.56, pipeW * 1.56);
        drawBridgeChannel(false, half, pipeW * 0.94, nsLit, surgeActive, true);
      } else {
        ctx.rotate(curAngle);
        const baseDirs =
          cell.type === "straight"
            ? [DIR.N, DIR.S]
            : cell.type === "elbow"
            ? [DIR.N, DIR.E]
            : cell.type === "tee"
            ? [DIR.N, DIR.E, DIR.S]
            : [DIR.N, DIR.E, DIR.S, DIR.W];
        for (const d of baseDirs) {
          drawPortSegment(d, half, pipeW, isPowered, surgeActive);
        }
        // Precision Via Annular Joint Pad
        ctx.beginPath();
        ctx.arc(0, 0, pipeW * 0.62, 0, Math.PI * 2);
        ctx.fillStyle = isPowered ? (surgeActive ? "#39ff88" : "#f5b82e") : "#9b643b";
        if (isPowered) {
          ctx.shadowColor = surgeActive ? "#39ff88" : "#f5b82e";
          ctx.shadowBlur = 10;
        }
        ctx.fill();
        ctx.shadowBlur = 0;
        // Center drilled via hole
        ctx.beginPath();
        ctx.arc(0, 0, pipeW * 0.24, 0, Math.PI * 2);
        ctx.fillStyle = "#0b0e11";
        ctx.fill();
      }

      ctx.restore();
    }
  }

  // Oscilloscope Voltage Pulses traveling along energized gold/phosphor traces
  for (const edge of ev.poweredEdges) {
    const x1 = offsetX + (edge.c1 + 0.5) * cellSize;
    const y1 = offsetY + (edge.r1 + 0.5) * cellSize;
    const x2 = offsetX + (edge.c2 + 0.5) * cellSize;
    const y2 = offsetY + (edge.r2 + 0.5) * cellSize;
    const t = (pulsePhase + edge.dist * 0.17) % 1;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(2.6, pipeW * 0.34), 0, Math.PI * 2);
    ctx.fillStyle = surgeActive ? "#ffffff" : "#fff4cc";
    ctx.shadowColor = surgeActive ? "#39ff88" : "#f5b82e";
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // Surge spark particles
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vx *= 0.96;
    p.vy *= 0.96;
    p.life -= p.decay;
    if (p.life <= 0) {
      state.particles.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 8;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    ctx.restore();
  }
}

function drawPortSegment(dir, half, pipeW, isPowered, surgeActive) {
  const dx = DC[dir] * half;
  const dy = DR[dir] * half;

  // Etched dark copper trace clearance border
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(dx, dy);
  ctx.strokeStyle = "#080b0e";
  ctx.lineWidth = pipeW + 3;
  ctx.stroke();

  // Main copper/gold trace
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(dx, dy);
  ctx.strokeStyle = isPowered
    ? surgeActive
      ? "#39ff88"
      : "#f5b82e"
    : "#8b5a34";
  ctx.lineWidth = pipeW;
  if (isPowered) {
    ctx.shadowColor = surgeActive ? "#39ff88" : "#f5b82e";
    ctx.shadowBlur = 12;
  }
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Bright gold/phosphor center filament on live traces
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(dx, dy);
  ctx.strokeStyle = isPowered
    ? surgeActive
      ? "#d9ffe8"
      : "#fff2c2"
    : "#b07648";
  ctx.lineWidth = Math.max(1.5, pipeW * 0.28);
  ctx.stroke();
}

function drawBridgeChannel(isEW, half, pipeW, isLit, surgeActive, isOverpass) {
  ctx.beginPath();
  if (isEW) {
    ctx.moveTo(-half, 0);
    ctx.lineTo(half, 0);
  } else {
    ctx.moveTo(0, -half);
    ctx.lineTo(0, half);
  }
  ctx.strokeStyle = isLit
    ? surgeActive
      ? "#39ff88"
      : isOverpass
      ? "#ffe28a"
      : "#f5b82e"
    : isOverpass
    ? "#a66c3e"
    : "#6e4629";
  ctx.lineWidth = pipeW;
  if (isLit) {
    ctx.shadowColor = surgeActive ? "#39ff88" : "#f5b82e";
    ctx.shadowBlur = 12;
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  if (isLit) {
    ctx.beginPath();
    if (isEW) {
      ctx.moveTo(-half, 0);
      ctx.lineTo(half, 0);
    } else {
      ctx.moveTo(0, -half);
      ctx.lineTo(0, half);
    }
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(1.5, pipeW * 0.26);
    ctx.stroke();
  }
}

function tick(now) {
  const dt = Math.min(100, Math.max(0, now - state.lastFrameAt));
  state.lastFrameAt = now;

  if (state.running && !state.solved && !state.failed) {
    state.elapsedMs += dt;
    state.timeLeftMs = Math.max(0, state.timeLeftMs - dt);
    updateHud();
    if (state.timeLeftMs <= 0) {
      onOverload();
    }
  }

  drawCircuit(now);
  requestAnimationFrame(tick);
}

function canvasPointToCell(clientX, clientY) {
  const rect = dom.canvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const { cellSize, offsetX, offsetY, rows, cols } = getBoardGeometry();
  const c = Math.floor((x - offsetX) / cellSize);
  const r = Math.floor((y - offsetY) / cellSize);
  if (r < 0 || r >= rows || c < 0 || c >= cols) return null;
  return { r, c };
}

dom.canvas.addEventListener("click", (ev) => {
  const cell = canvasPointToCell(ev.clientX, ev.clientY);
  if (!cell) return;
  handleTileRotate(cell.r, cell.c, ev.shiftKey ? -1 : 1);
});

dom.canvas.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  const cell = canvasPointToCell(ev.clientX, ev.clientY);
  if (!cell) return;
  handleTileRotate(cell.r, cell.c, -1);
});

window.addEventListener("keydown", (ev) => {
  if (document.activeElement === dom.playerTagInput) return;
  const b = state.board;
  if (!b) return;
  if (ev.key === "ArrowUp" || ev.key === "w" || ev.key === "W") {
    ev.preventDefault();
    state.cursor.r = (state.cursor.r - 1 + b.rows) % b.rows;
  } else if (ev.key === "ArrowDown" || ev.key === "s" || ev.key === "S") {
    ev.preventDefault();
    state.cursor.r = (state.cursor.r + 1) % b.rows;
  } else if (ev.key === "ArrowLeft" || ev.key === "a" || ev.key === "A") {
    ev.preventDefault();
    state.cursor.c = (state.cursor.c - 1 + b.cols) % b.cols;
  } else if (ev.key === "ArrowRight" || ev.key === "d" || ev.key === "D") {
    ev.preventDefault();
    state.cursor.c = (state.cursor.c + 1) % b.cols;
  } else if (ev.key === "r" || ev.key === "R" || ev.key === " " || ev.key === "Enter") {
    ev.preventDefault();
    handleTileRotate(state.cursor.r, state.cursor.c, ev.shiftKey ? -1 : 1);
  } else if (ev.key === "h" || ev.key === "H") {
    ev.preventDefault();
    triggerHint();
  }
});

dom.tabs.campaign.addEventListener("click", () => switchMode("campaign"));
dom.tabs.daily.addEventListener("click", () => switchMode("daily"));
dom.tabs.endless.addEventListener("click", () => switchMode("endless"));
dom.btnSound.addEventListener("click", () => {
  audio.toggleMute();
  updateSoundIcon();
});
dom.btnHint.addEventListener("click", () => triggerHint());
dom.btnReset.addEventListener("click", () => resetCurrentBoard());
dom.btnCopyShare.addEventListener("click", () => copyShareText(state.lastShareText, dom.copyToast));
dom.btnPanelCopyShare.addEventListener("click", () => copyShareText(state.lastShareText, dom.panelCopyToast));
dom.btnStartRush.addEventListener("click", () => startEndlessRush());

window.__SIGNALSPRINT__ = {
  getState: () => ({
    mode: state.mode,
    levelId: state.currentLevelId,
    solved: state.solved,
    moves: state.moves,
    revision: state.revision,
    rush: { ...state.rush },
    evaluation: state.evaluation,
    board: state.board,
    lastShareText: state.lastShareText,
  }),
  getTileCenter: (r, c) => {
    const rect = dom.canvas.getBoundingClientRect();
    const { cellSize, offsetX, offsetY } = getBoardGeometry();
    return {
      x: rect.left + offsetX + (c + 0.5) * cellSize,
      y: rect.top + offsetY + (r + 0.5) * cellSize,
    };
  },
};

async function boot() {
  updateSoundIcon();
  state.serverState = await apiGet("/api/state");
  state.revision = state.serverState.revision;
  renderServerState();
  await loadCampaignLevel(1);
  requestAnimationFrame(tick);
}

boot().catch((err) => console.error("Boot failed:", err));

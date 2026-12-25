/* PublishKit V1 — Zero-Server localStorage API Shim (auto-injected) */
(function () {
  "use strict";
  if (window.__PUBLISHKIT_SHIM__) return;

  var CONFIG = {"slug":"mystic-crossroads","appName":"mystic-crossroads","storageKey":"publishkit:mystic-crossroads:v1","hasPresets":false,"hasCircuit":false,"presetsPath":"./presets.js","circuitPath":"./shared/circuit.mjs"};
  var origFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;

  // Safe localStorage wrapper (falls back to in-memory map in restricted iframes)
  var memStore = Object.create(null);
  function readStore() {
    try {
      var raw = window.localStorage.getItem(CONFIG.storageKey);
      if (raw) return JSON.parse(raw);
    } catch (_) {
      if (memStore[CONFIG.storageKey]) return JSON.parse(memStore[CONFIG.storageKey]);
    }
    return null;
  }

  function writeStore(obj) {
    var raw = JSON.stringify(obj);
    memStore[CONFIG.storageKey] = raw;
    try {
      window.localStorage.setItem(CONFIG.storageKey, raw);
    } catch (_) {
      // ignore quota/sandbox errors; memStore remains active
    }
  }

  function getTodayKey() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function computeStreak(dateKeys, anchorKey) {
    var set = new Set(dateKeys || []);
    if (!set.size) return 0;
    var sorted = Array.from(set).sort().reverse();
    var startStr = anchorKey && set.has(anchorKey) ? anchorKey : sorted[0];
    var parts = startStr.split("-").map(Number);
    var cur = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    var streak = 0;
    while (true) {
      var k = cur.toISOString().slice(0, 10);
      if (!set.has(k)) break;
      streak += 1;
      cur.setUTCDate(cur.getUTCDate() - 1);
    }
    return streak;
  }

  function jsonResponse(body, status) {
    return new Response(JSON.stringify(body), {
      status: status || 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-PublishKit-Shim": "localStorage"
      }
    });
  }

  function parseJsonBody(init) {
    if (!init || init.body == null) return {};
    if (typeof init.body === "string") {
      try { return JSON.parse(init.body || "{}"); } catch (_) { return {}; }
    }
    return {};
  }

  function makeId(prefix) {
    return (prefix || "id") + "-" + Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-4);
  }

  // Lazy module loaders (resolved relative to current embed directory)
  var presetsModPromise = null;
  function loadPresets() {
    if (!CONFIG.hasPresets) return Promise.resolve(null);
    if (!presetsModPromise) {
      var href = new URL(CONFIG.presetsPath, window.location.href).href;
      presetsModPromise = import(href).catch(function () { return null; });
    }
    return presetsModPromise;
  }

  var circuitModPromise = null;
  function loadCircuit() {
    if (!CONFIG.hasCircuit) return Promise.resolve(null);
    if (!circuitModPromise) {
      var href = new URL(CONFIG.circuitPath, window.location.href).href;
      circuitModPromise = import(href).catch(function () { return null; });
    }
    return circuitModPromise;
  }

  // --- State initializers ---
  function ensureState() {
    var s = readStore();
    if (!s || typeof s !== "object") {
      s = {
        revision: 1,
        gs: {
          levels: {},
          leaderboard: [],
          daily: {},
          contraptions: []
        },
        ss: {
          campaign: {},
          daily: {},
          leaderboard: []
        },
        generic: {}
      };
      writeStore(s);
    }
    if (!s.gs) s.gs = { levels: {}, leaderboard: [], daily: {}, contraptions: [] };
    if (!s.ss) s.ss = { campaign: {}, daily: {}, leaderboard: [] };
    if (!s.generic) s.generic = {};
    return s;
  }

  // --- GravitySynth helpers ---
  function gsBuildProgress(s, gameLevels) {
    var levels = gameLevels || [];
    var byLevel = {};
    var totalStars = 0;
    var totalBestScore = 0;
    for (var i = 0; i < levels.length; i++) {
      var lv = levels[i];
      var existing = s.gs.levels[lv.id] || {
        levelId: lv.id,
        bestStars: 0,
        bestScore: 0,
        bestCombo: 0,
        bestPieces: 99,
        completions: 0,
        revision: 1,
        updatedAt: new Date().toISOString()
      };
      s.gs.levels[lv.id] = existing;
      byLevel[lv.id] = existing;
      totalStars += existing.bestStars || 0;
      totalBestScore += existing.bestScore || 0;
    }
    return {
      globalRevision: s.revision,
      totalStars: totalStars,
      maxPossibleStars: levels.length * 3,
      totalBestScore: totalBestScore,
      levels: byLevel,
      leaderboard: (s.gs.leaderboard || []).slice(0, 15)
    };
  }

  function gsBuildDaily(s, dateStr) {
    var keys = Object.keys(s.gs.daily || {}).sort().reverse();
    var recent = keys.slice(0, 7).map(function (k) { return s.gs.daily[k]; });
    return {
      today: dateStr ? (s.gs.daily[dateStr] || null) : null,
      currentStreak: computeStreak(keys),
      totalDaysCleared: keys.length,
      recent: recent,
      globalRevision: s.revision
    };
  }

  function gsListContraptions(s, sandboxPresets) {
    var builtins = (sandboxPresets || []).map(function (p) {
      return {
        id: p.id,
        name: p.name,
        description: p.description || "",
        kit: p.kit || "drop-d-rock",
        bpm: p.bpm || 118,
        isPreset: true,
        payload: p.payload || { kit: p.kit || "drop-d-rock", bpm: p.bpm || 118, pieces: p.pieces || [] },
        revision: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z"
      };
    });
    return builtins.concat(s.gs.contraptions || []);
  }

  // --- SignalSprint helpers ---
  function ssBuildState(s, todayKey) {
    var campaign = s.ss.campaign || {};
    var totalStars = 0;
    var levelsCompleted = 0;
    var keys = Object.keys(campaign);
    for (var i = 0; i < keys.length; i++) {
      var rec = campaign[keys[i]];
      if (rec) {
        totalStars += rec.bestStars || 0;
        levelsCompleted += 1;
      }
    }
    var dailyKeys = Object.keys(s.ss.daily || {}).sort().reverse();
    var todayRecord = s.ss.daily[todayKey] || null;
    var streak = computeStreak(dailyKeys, todayKey);
    return {
      revision: s.revision,
      campaign: campaign,
      totalStars: totalStars,
      maxStars: 30,
      levelsCompleted: levelsCompleted,
      daily: {
        today: todayKey,
        streak: streak,
        totalCompleted: dailyKeys.length,
        todayRecord: todayRecord,
        history: dailyKeys.slice(0, 14).map(function (k) { return s.ss.daily[k]; })
      },
      leaderboard: (s.ss.leaderboard || []).slice(0, 20)
    };
  }

  async function handleApi(apiPath, urlObj, method, init) {
    var s = ensureState();
    var body = parseJsonBody(init);
    var now = new Date().toISOString();

    if (apiPath === "/api/health" && method === "GET") {
      return jsonResponse({ ok: true, app: CONFIG.appName, mode: "static-localStorage", revision: s.revision, globalRevision: s.revision });
    }

    // ---- GravitySynth API Routes ----
    if (apiPath === "/api/bootstrap" && method === "GET") {
      var presets = await loadPresets();
      var dateStr = urlObj.searchParams.get("date") || (presets && presets.getDailyDateString ? presets.getDailyDateString() : getTodayKey());
      var gameLevels = presets && presets.GAME_LEVELS ? presets.GAME_LEVELS : [];
      var sandboxPresets = presets && presets.SANDBOX_PRESETS ? presets.SANDBOX_PRESETS : [];
      var dailyPuzzle = presets && presets.getDailyPuzzle ? presets.getDailyPuzzle(dateStr) : null;
      var progress = gsBuildProgress(s, gameLevels);
      writeStore(s);
      return jsonResponse({
        levels: gameLevels,
        progress: progress,
        dailyPuzzle: dailyPuzzle,
        daily: gsBuildDaily(s, dateStr),
        contraptions: gsListContraptions(s, sandboxPresets),
        globalRevision: s.revision
      });
    }

    var gsDailyComplete = apiPath.match(/^\/api\/daily\/(\d{4}-\d{2}-\d{2})\/complete$/);
    if (gsDailyComplete && method === "POST") {
      var dStr = gsDailyComplete[1];
      var prev = s.gs.daily[dStr];
      var stars = Math.max(1, Math.min(3, Math.round(Number(body.stars || 1))));
      var score = Math.max(0, Math.round(Number(body.score || 0)));
      var maxCombo = Math.max(1, Math.round(Number(body.maxCombo || 1)));
      var piecesUsed = Math.max(1, Math.round(Number(body.piecesUsed || 1)));
      s.revision += 1;
      s.gs.daily[dStr] = {
        dateStr: dStr,
        bestStars: prev ? Math.max(prev.bestStars, stars) : stars,
        bestScore: prev ? Math.max(prev.bestScore, score) : score,
        bestCombo: prev ? Math.max(prev.bestCombo, maxCombo) : maxCombo,
        bestPieces: prev ? Math.min(prev.bestPieces, piecesUsed) : piecesUsed,
        completions: prev ? prev.completions + 1 : 1,
        revision: prev ? prev.revision + 1 : 1,
        updatedAt: now
      };
      writeStore(s);
      return jsonResponse({
        recorded: s.gs.daily[dStr],
        daily: gsBuildDaily(s, dStr),
        globalRevision: s.revision
      }, 201);
    }

    var gsLevelClear = apiPath.match(/^\/api\/levels\/([a-zA-Z0-9_-]+)\/clear$/);
    if (gsLevelClear && method === "POST") {
      var presets2 = await loadPresets();
      var lvId = gsLevelClear[1];
      var stars2 = Math.max(1, Math.min(3, Math.round(Number(body.stars || 1))));
      var score2 = Math.max(0, Math.round(Number(body.score || 0)));
      var combo2 = Math.max(1, Math.round(Number(body.maxCombo || 1)));
      var pieces2 = Math.max(1, Math.round(Number(body.piecesUsed || 1)));
      var playerName = String(body.playerName || "Player").trim().slice(0, 24) || "Player";
      var cur = s.gs.levels[lvId] || { levelId: lvId, bestStars: 0, bestScore: 0, bestCombo: 0, bestPieces: 99, completions: 0, revision: 1, updatedAt: now };
      s.revision += 1;
      s.gs.levels[lvId] = {
        levelId: lvId,
        bestStars: Math.max(cur.bestStars, stars2),
        bestScore: Math.max(cur.bestScore, score2),
        bestCombo: Math.max(cur.bestCombo, combo2),
        bestPieces: Math.min(cur.bestPieces, pieces2),
        completions: cur.completions + 1,
        revision: cur.revision + 1,
        updatedAt: now
      };
      var scoreRec = { id: makeId("hs"), levelId: lvId, playerName: playerName, score: score2, stars: stars2, maxCombo: combo2, piecesUsed: pieces2, createdAt: now };
      s.gs.leaderboard.unshift(scoreRec);
      s.gs.leaderboard.sort(function (a, b) { return b.score - a.score || b.stars - a.stars; });
      s.gs.leaderboard = s.gs.leaderboard.slice(0, 15);
      writeStore(s);
      return jsonResponse({
        recorded: scoreRec,
        progress: gsBuildProgress(s, presets2 ? presets2.GAME_LEVELS : [])
      }, 201);
    }

    if (apiPath === "/api/progress" && method === "GET") {
      var presets3 = await loadPresets();
      return jsonResponse(gsBuildProgress(s, presets3 ? presets3.GAME_LEVELS : []));
    }

    if (apiPath === "/api/contraptions" && method === "GET") {
      var presets4 = await loadPresets();
      return jsonResponse({ contraptions: gsListContraptions(s, presets4 ? presets4.SANDBOX_PRESETS : []), globalRevision: s.revision });
    }

    if (apiPath === "/api/contraptions" && method === "POST") {
      s.revision += 1;
      var item = {
        id: makeId("ct"),
        name: String(body.name || "Untitled Contraption").trim().slice(0, 64),
        description: String(body.description || "").trim().slice(0, 180),
        kit: (body.payload && body.payload.kit) || body.kit || "drop-d-rock",
        bpm: (body.payload && body.payload.bpm) || body.bpm || 118,
        isPreset: false,
        payload: body.payload || { kit: "drop-d-rock", bpm: 118, pieces: [] },
        revision: 1,
        createdAt: now,
        updatedAt: now
      };
      s.gs.contraptions.unshift(item);
      writeStore(s);
      return jsonResponse({ contraption: item, globalRevision: s.revision }, 201);
    }

    var gsContraption = apiPath.match(/^\/api\/contraptions\/([a-zA-Z0-9_-]+)$/);
    if (gsContraption) {
      var cid = gsContraption[1];
      var idx = s.gs.contraptions.findIndex(function (c) { return c.id === cid; });
      if (method === "GET") {
        if (idx < 0) return jsonResponse({ error: "Not found" }, 404);
        return jsonResponse({ contraption: s.gs.contraptions[idx] });
      }
      if (method === "PATCH") {
        if (idx < 0) return jsonResponse({ error: "Not found" }, 404);
        var target = s.gs.contraptions[idx];
        s.revision += 1;
        target.name = body.name !== undefined ? String(body.name).trim().slice(0, 64) : target.name;
        target.description = body.description !== undefined ? String(body.description).trim().slice(0, 180) : target.description;
        if (body.payload) target.payload = body.payload;
        target.revision += 1;
        target.updatedAt = now;
        writeStore(s);
        return jsonResponse({ contraption: target, globalRevision: s.revision });
      }
      if (method === "DELETE") {
        if (idx < 0) return jsonResponse({ error: "Not found" }, 404);
        s.gs.contraptions.splice(idx, 1);
        s.revision += 1;
        writeStore(s);
        return jsonResponse({ deletedId: cid, globalRevision: s.revision });
      }
    }

    // ---- SignalSprint API Routes ----
    if (apiPath === "/api/state" && method === "PUT") {
      return jsonResponse({ error: "method_not_allowed", message: "Full state overwrite is disabled" }, 405);
    }

    if (apiPath === "/api/state" && method === "GET") {
      var circuit = await loadCircuit();
      var todayKey = urlObj.searchParams.get("today") || getTodayKey();
      var st = ssBuildState(s, todayKey);
      var campaignSpecs = circuit && circuit.CAMPAIGN_SPECS
        ? circuit.CAMPAIGN_SPECS.map(function (sp) {
            return {
              id: sp.id, name: sp.name, subtitle: sp.subtitle, rows: sp.rows, cols: sp.cols,
              coreCount: sp.coreCount, blockerCount: sp.blockerCount, timeLimitSec: sp.timeLimitSec
            };
          })
        : [];
      return jsonResponse(Object.assign({}, st, { campaignSpecs: campaignSpecs }));
    }

    if (apiPath.indexOf("/api/campaign/") === 0 && method === "GET") {
      var circuit2 = await loadCircuit();
      var levelId = Number(apiPath.slice("/api/campaign/".length));
      if (!circuit2 || !circuit2.getCampaignLevel || !Number.isInteger(levelId) || levelId < 1 || levelId > circuit2.CAMPAIGN_SPECS.length) {
        return jsonResponse({ error: "level_not_found" }, 404);
      }
      return jsonResponse({ board: circuit2.getCampaignLevel(levelId), revision: s.revision });
    }

    if (apiPath === "/api/daily" && method === "GET") {
      if (CONFIG.hasCircuit) {
        var circuit3 = await loadCircuit();
        var dk = urlObj.searchParams.get("date") || getTodayKey();
        var board = circuit3 && circuit3.getDailyCircuit ? circuit3.getDailyCircuit(dk) : null;
        var st2 = ssBuildState(s, dk);
        return jsonResponse({
          dateKey: dk,
          board: board,
          completed: st2.daily.todayRecord,
          streak: st2.daily.streak,
          revision: st2.revision
        });
      }
      var presets5 = await loadPresets();
      var dStr2 = urlObj.searchParams.get("date") || getTodayKey();
      return jsonResponse({
        puzzle: presets5 && presets5.getDailyPuzzle ? presets5.getDailyPuzzle(dStr2) : null,
        daily: gsBuildDaily(s, dStr2)
      });
    }

    if (apiPath === "/api/endless/board" && method === "GET") {
      var circuit4 = await loadCircuit();
      var round = Math.max(1, Math.min(999, Number(urlObj.searchParams.get("round") || 1)));
      var seed = String(urlObj.searchParams.get("seed") || "rush").slice(0, 40);
      var board2 = circuit4 && circuit4.getEndlessBoard ? circuit4.getEndlessBoard(round, seed) : null;
      return jsonResponse({ board: board2, round: round });
    }

    if (apiPath === "/api/campaign/complete" && method === "POST") {
      var circuit5 = await loadCircuit();
      var lvId2 = Number(body.levelId);
      var timeMs = Math.max(1, Math.round(Number(body.timeMs || 1000)));
      var moves = Math.max(1, Math.round(Number(body.moves || 1)));
      var lvBoard = circuit5 && circuit5.getCampaignLevel ? circuit5.getCampaignLevel(lvId2) : { parMoves: moves, timeLimitSec: 90 };
      var stars3 = circuit5 && circuit5.computeStars
        ? circuit5.computeStars({ moves: moves, parMoves: lvBoard.parMoves, timeMs: timeMs, timeLimitSec: lvBoard.timeLimitSec })
        : 3;
      s.revision += 1;
      var prevC = s.ss.campaign[lvId2];
      s.ss.campaign[lvId2] = {
        levelId: lvId2,
        bestStars: prevC ? Math.max(prevC.bestStars, stars3) : stars3,
        bestTimeMs: prevC ? Math.min(prevC.bestTimeMs, timeMs) : timeMs,
        bestMoves: prevC ? Math.min(prevC.bestMoves, moves) : moves,
        completions: prevC ? prevC.completions + 1 : 1,
        updatedAt: now
      };
      writeStore(s);
      return jsonResponse({ ok: true, stars: stars3, revision: s.revision, state: ssBuildState(s, getTodayKey()) });
    }

    if (apiPath === "/api/daily/complete" && method === "POST") {
      var circuit6 = await loadCircuit();
      var dk2 = String(body.dateKey || getTodayKey());
      var timeMs2 = Math.max(1, Math.round(Number(body.timeMs || 1000)));
      var moves2 = Math.max(1, Math.round(Number(body.moves || 1)));
      var dBoard = circuit6 && circuit6.getDailyCircuit ? circuit6.getDailyCircuit(dk2) : { parMoves: moves2, timeLimitSec: 90 };
      var stars4 = circuit6 && circuit6.computeStars
        ? circuit6.computeStars({ moves: moves2, parMoves: dBoard.parMoves, timeMs: timeMs2, timeLimitSec: dBoard.timeLimitSec })
        : 3;
      var prevD = s.ss.daily[dk2];
      s.revision += 1;
      var shareText = typeof body.shareText === "string" && body.shareText.trim()
        ? body.shareText.trim()
        : (CONFIG.appName + " Daily " + dk2 + " — " + stars4 + "★ in " + moves2 + " moves");
      s.ss.daily[dk2] = {
        dateKey: dk2,
        stars: prevD ? Math.max(prevD.stars, stars4) : stars4,
        timeMs: prevD ? Math.min(prevD.timeMs, timeMs2) : timeMs2,
        moves: prevD ? Math.min(prevD.moves, moves2) : moves2,
        parMoves: dBoard.parMoves || moves2,
        shareText: shareText,
        completedAt: now
      };
      writeStore(s);
      return jsonResponse({ ok: true, stars: stars4, shareText: shareText, revision: s.revision, state: ssBuildState(s, dk2) });
    }

    if (apiPath === "/api/endless/score" && method === "POST") {
      var tag = String(body.playerTag || "RUNNER").trim().replace(/[^A-Za-z0-9 _-]/g, "").slice(0, 16) || "RUNNER";
      s.revision += 1;
      var entry = {
        id: s.ss.leaderboard.length + 1,
        playerTag: tag,
        score: Math.max(0, Math.round(Number(body.score || 0))),
        boardsCleared: Math.max(0, Math.round(Number(body.boardsCleared || 0))),
        maxCombo: Math.max(1, Math.round(Number(body.maxCombo || 1))),
        durationMs: Math.max(1, Math.round(Number(body.durationMs || 1000))),
        createdAt: now
      };
      s.ss.leaderboard.push(entry);
      s.ss.leaderboard.sort(function (a, b) { return b.score - a.score || b.boardsCleared - a.boardsCleared; });
      s.ss.leaderboard = s.ss.leaderboard.slice(0, 20);
      writeStore(s);
      return jsonResponse({ ok: true, entry: entry, revision: s.revision, state: ssBuildState(s, getTodayKey()) });
    }

    // ---- Generic REST Fallback (for any other browser game / SnapGrid / ForgeKit app) ----
    var parts = apiPath.replace(/^\/api\//, "").split("/").filter(Boolean);
    var col = parts[0] || "data";
    var itemId = parts[1] || null;
    if (!Array.isArray(s.generic[col])) s.generic[col] = [];

    if (method === "GET") {
      if (itemId) {
        var found = s.generic[col].find(function (x) { return String(x.id) === String(itemId); });
        return found ? jsonResponse(found) : jsonResponse({ error: "not_found" }, 404);
      }
      return jsonResponse({ ok: true, items: s.generic[col], revision: s.revision });
    }
    if (method === "POST") {
      s.revision += 1;
      var rec2 = Object.assign({ id: makeId(col), createdAt: now, updatedAt: now }, body);
      s.generic[col].unshift(rec2);
      writeStore(s);
      return jsonResponse({ ok: true, item: rec2, revision: s.revision }, 201);
    }
    if ((method === "PUT" || method === "PATCH") && itemId) {
      var idx2 = s.generic[col].findIndex(function (x) { return String(x.id) === String(itemId); });
      s.revision += 1;
      if (idx2 >= 0) {
        s.generic[col][idx2] = Object.assign({}, s.generic[col][idx2], body, { updatedAt: now });
      } else {
        s.generic[col].unshift(Object.assign({ id: itemId, createdAt: now, updatedAt: now }, body));
      }
      writeStore(s);
      return jsonResponse({ ok: true, revision: s.revision });
    }
    if (method === "DELETE" && itemId) {
      s.generic[col] = s.generic[col].filter(function (x) { return String(x.id) !== String(itemId); });
      s.revision += 1;
      writeStore(s);
      return jsonResponse({ ok: true, deletedId: itemId, revision: s.revision });
    }

    return jsonResponse({ ok: true, mode: "static-localStorage", revision: s.revision });
  }

  function extractApiPath(rawUrl) {
    try {
      var parsed = new URL(rawUrl, window.location.href);
      var p = parsed.pathname;
      if (p.indexOf("/api/") === 0) return { apiPath: p, urlObj: parsed };
      var idx = p.indexOf("/api/");
      if (idx > 0) return { apiPath: p.slice(idx), urlObj: parsed };
      return null;
    } catch (_) {
      return null;
    }
  }

  window.fetch = function publishKitFetch(input, init) {
    var urlStr = typeof input === "string" ? input : (input && input.url ? input.url : String(input));
    var method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
    var match = extractApiPath(urlStr);
    if (match) {
      return handleApi(match.apiPath, match.urlObj, method, init);
    }
    if (!origFetch) {
      return Promise.reject(new Error("fetch is not available"));
    }
    return origFetch(input, init);
  };

  window.__PUBLISHKIT_SHIM__ = {
    version: "1.0.0",
    slug: CONFIG.slug,
    storageKey: CONFIG.storageKey,
    mode: "static-localStorage"
  };
})();

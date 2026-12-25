/* Studio Arcade Hub — catalog rendering, filters, daily rotation, cross-game streak, player. */
(function () {
  "use strict";

  var LOG_KEY = "studio-arcade:daily-log:v1";
  var state = { catalog: null, games: [], genre: "all", mode: "all", query: "", featured: null, playing: null };

  function $(id) { return document.getElementById(id); }

  function utcKey(d) {
    d = d || new Date();
    return d.toISOString().slice(0, 10);
  }
  function shiftDay(key, delta) {
    var p = key.split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + delta));
    return d.toISOString().slice(0, 10);
  }
  function dayOfYear(key) {
    var p = key.split("-").map(Number);
    var start = Date.UTC(p[0], 0, 1);
    return Math.floor((Date.UTC(p[0], p[1] - 1, p[2]) - start) / 86400000);
  }

  // ---------- storage ----------
  function readLog() {
    try { return JSON.parse(localStorage.getItem(LOG_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function writeLog(log) {
    try { localStorage.setItem(LOG_KEY, JSON.stringify(log)); } catch (e) { /* private mode */ }
  }
  function recordPlay(slug, key) {
    var log = readLog();
    key = key || utcKey();
    if (!Array.isArray(log[key])) log[key] = [];
    if (log[key].indexOf(slug) < 0) log[key].push(slug);
    writeLog(log);
  }

  // Pull completed Daily dates out of each game's own saved state (same origin).
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  function collectDates(node, out, depth, underDaily) {
    if (!node || typeof node !== "object" || depth > 6) return;
    if (Array.isArray(node)) {
      node.forEach(function (item) {
        if (typeof item === "string" && DATE_RE.test(item) && underDaily) out.add(item);
        else if (item && typeof item === "object") {
          var dk = item.dateKey || item.date || item.day;
          if (underDaily && typeof dk === "string" && DATE_RE.test(dk)) out.add(dk);
          collectDates(item, out, depth + 1, underDaily);
        }
      });
      return;
    }
    Object.keys(node).forEach(function (k) {
      var v = node[k];
      var dailyHere = underDaily || /daily/i.test(k);
      if (DATE_RE.test(k) && dailyHere) out.add(k);
      if (dailyHere && typeof v === "string" && DATE_RE.test(v) && /date|day/i.test(k)) out.add(v);
      if (v && typeof v === "object") collectDates(v, out, depth + 1, dailyHere);
    });
  }

  function syncGameDailies() {
    var found = {};
    var keys = [];
    try { for (var i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)); } catch (e) { return found; }
    state.games.forEach(function (g) {
      var dates = new Set();
      keys.forEach(function (k) {
        if (!k || k === LOG_KEY) return;
        if (k.toLowerCase().indexOf(g.slug) < 0) return;
        var raw;
        try { raw = localStorage.getItem(k); } catch (e) { return; }
        if (!raw || (raw[0] !== "{" && raw[0] !== "[")) return;
        try { collectDates(JSON.parse(raw), dates, 0, /daily/i.test(k)); } catch (e) { /* ignore */ }
      });
      if (dates.size) found[g.slug] = Array.from(dates);
    });
    var log = readLog();
    Object.keys(found).forEach(function (slug) {
      found[slug].forEach(function (d) {
        if (!Array.isArray(log[d])) log[d] = [];
        if (log[d].indexOf(slug) < 0) log[d].push(slug);
      });
    });
    writeLog(log);
    return found;
  }

  function computeStreak(log) {
    var today = utcKey();
    var cur = log[today] && log[today].length ? today : shiftDay(today, -1);
    var streak = 0;
    while (log[cur] && log[cur].length) { streak++; cur = shiftDay(cur, -1); }
    return streak;
  }

  function renderStreak() {
    var log = readLog();
    var today = utcKey();
    $("streak-count").textContent = String(computeStreak(log));
    var wrap = $("streak-days");
    wrap.innerHTML = "";
    var names = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    for (var i = 6; i >= 0; i--) {
      var key = shiftDay(today, -i);
      var p = key.split("-").map(Number);
      var dow = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
      var el = document.createElement("div");
      var played = log[key] && log[key].length;
      el.className = "lamp" + (played ? " on" : "") + (i === 0 ? " today" : "");
      el.title = key + (played ? " · played " + log[key].join(", ") : "");
      el.innerHTML = "<span>" + names[dow] + "</span><br><span>" + key.slice(8) + "</span>";
      wrap.appendChild(el);
    }
    var todays = log[today] || [];
    $("streak-note").textContent = todays.length
      ? "Today's lamp is lit by " + todays.length + " cabinet" + (todays.length === 1 ? "" : "s") + ": " + todays.join(", ") + "."
      : "Play any cabinet's Daily to light today's lamp. Streaks carry across every game.";
    $("mark-played").hidden = todays.length > 0;
  }

  // ---------- catalog ----------
  function loadCatalog() {
    if (window.__STUDIO_ARCADE_CATALOG__) return Promise.resolve(window.__STUDIO_ARCADE_CATALOG__);
    return fetch("./catalog.json", { cache: "no-store" }).then(function (r) { return r.json(); });
  }

  function seedTag(g) {
    return String(g.dailySeedTag || ("DAILY-" + g.slug.toUpperCase() + "-{UTC}")).replace("{UTC}", utcKey());
  }
  function launchUrl(g, daily) {
    return g.launchUrl + (daily ? "?daily=" + encodeURIComponent(utcKey()) + "&mode=daily" : "");
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function scoreText(g) {
    return g.marketabilityScore == null ? "" : g.marketabilityScore + "/100" + (g.marketabilityGrade ? " " + g.marketabilityGrade : "");
  }

  function pickFeatured() {
    var pool = state.games.filter(function (g) { return g.dailyChallenge !== false; });
    if (!pool.length) pool = state.games;
    if (!pool.length) return null;
    return pool[dayOfYear(utcKey()) % pool.length];
  }

  function renderFeatured() {
    var g = state.featured;
    if (!g) { $("featured").hidden = true; return; }
    $("featured-cover").src = g.cover || "";
    $("featured-cover").alt = g.title + " cover art";
    $("featured-seed-tag").textContent = seedTag(g);
    $("featured-title").textContent = g.title;
    $("featured-hook").textContent = g.hook;
    $("featured-meta").innerHTML =
      '<span class="chip">' + esc(g.genreLabel) + "</span>" +
      '<span class="chip theme">' + esc(g.themeLabel) + "</span>" +
      (scoreText(g) ? '<span class="chip score">Marketability ' + esc(scoreText(g)) + "</span>" : "");
    $("featured-direct").href = launchUrl(g, true);
    $("play-daily").onclick = function () { openGame(g.slug, true); };
  }

  function countBy(fn) {
    var m = {};
    state.games.forEach(function (g) { fn(g).forEach(function (k) { m[k] = (m[k] || 0) + 1; }); });
    return m;
  }

  function renderFilters() {
    var genres = countBy(function (g) { return [g.genreLabel]; });
    var modes = countBy(function (g) { return g.modes || []; });
    function fill(el, items, current, kind, allLabel) {
      el.innerHTML = "";
      var all = [["all", allLabel, state.games.length]].concat(items);
      all.forEach(function (it) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "filter";
        b.dataset[kind] = it[0];
        b.setAttribute("aria-pressed", String(current === it[0]));
        b.innerHTML = esc(it[1]) + '<span class="n">' + it[2] + "</span>";
        b.onclick = function () {
          if (kind === "genre") state.genre = it[0]; else state.mode = it[0];
          renderFilters();
          renderSlots();
        };
        el.appendChild(b);
      });
    }
    fill($("genre-filters"), Object.keys(genres).sort().map(function (k) { return [k, k, genres[k]]; }), state.genre, "genre", "All genres");
    var modeNames = { daily: "Daily Seed", campaign: "Campaign", endless: "Endless", sandbox: "Sandbox", arcade: "Arcade" };
    fill($("mode-filters"), Object.keys(modes).sort().map(function (k) { return [k, modeNames[k] || k, modes[k]]; }), state.mode, "mode", "All modes");
  }

  function filtered() {
    var q = state.query.trim().toLowerCase();
    return state.games.filter(function (g) {
      if (state.genre !== "all" && g.genreLabel !== state.genre) return false;
      if (state.mode !== "all" && (g.modes || []).indexOf(state.mode) < 0) return false;
      if (!q) return true;
      return [g.title, g.hook, g.genreLabel, g.themeLabel, g.slug].join(" ").toLowerCase().indexOf(q) >= 0;
    });
  }

  function renderSlots() {
    var list = filtered();
    var ol = $("slots");
    ol.innerHTML = "";
    list.forEach(function (g) {
      var idx = state.games.indexOf(g) + 1;
      var li = document.createElement("li");
      li.className = "slot";
      li.dataset.slug = g.slug;
      li.innerHTML =
        '<button class="slot-screen" type="button" aria-label="Play ' + esc(g.title) + '">' +
          (g.cover ? '<img src="' + esc(g.cover) + '" alt="' + esc(g.title) + ' cover" width="1280" height="800">' : '<span class="cover-fallback" aria-hidden="true">' + esc(g.title) + '</span>') +
          '<span class="slot-num">CAB ' + String(idx).padStart(2, "0") + "</span>" +
          (g.dailyChallenge !== false ? '<span class="slot-daily">DAILY</span>' : "") +
        "</button>" +
        '<div class="slot-body">' +
          '<h3 class="slot-title">' + esc(g.title) + "</h3>" +
          '<p class="slot-hook">' + esc(g.hook) + "</p>" +
          '<div class="slot-meta"><span class="chip">' + esc(g.genreLabel) + '</span><span class="chip theme">' + esc(g.themeLabel) + "</span>" +
            (scoreText(g) ? '<span class="chip score">' + esc(scoreText(g)) + "</span>" : "") + "</div>" +
          '<div class="slot-actions"><button class="slot-play" type="button">▶ Insert Coin · Play</button>' +
            '<a class="slot-tab" href="' + esc(g.launchUrl) + '" target="_blank" rel="noopener" aria-label="Open ' + esc(g.title) + ' in a new tab">↗</a></div>' +
          '<div class="slot-seed">' + esc(seedTag(g)) + "</div>" +
        "</div>";
      li.querySelector(".slot-screen").onclick = function () { openGame(g.slug, false); };
      li.querySelector(".slot-play").onclick = function () { openGame(g.slug, false); };
      ol.appendChild(li);
    });
    $("empty").hidden = list.length > 0;
    $("result-line").textContent = "Showing " + list.length + " of " + state.games.length + " cabinets" +
      (state.genre !== "all" ? " · " + state.genre : "") + (state.mode !== "all" ? " · " + state.mode : "");
  }

  // ---------- player ----------
  function openGame(slug, daily, push) {
    var g = state.games.find(function (x) { return x.slug === slug; });
    if (!g) return;
    state.playing = slug;
    if (daily) recordPlay(slug);
    $("player-title").textContent = g.title;
    $("player-seed").textContent = seedTag(g);
    $("player-direct").href = launchUrl(g, daily);
    $("player-frame").title = g.title;
    $("player-frame").src = launchUrl(g, daily);
    $("player").hidden = false;
    $("hub").hidden = true;
    document.body.style.overflow = "hidden";
    if (push !== false) {
      var hash = "#play/" + slug + (daily ? "/daily" : "");
      if (location.hash !== hash) history.pushState({ slug: slug }, "", hash);
    }
    renderStreak();
  }

  function closeGame(fromPop) {
    if ($("player").hidden) return;
    $("player").hidden = true;
    $("player-frame").src = "about:blank";
    $("hub").hidden = false;
    document.body.style.overflow = "";
    state.playing = null;
    if (!fromPop && /^#play\//.test(location.hash)) history.pushState({}, "", location.pathname + location.search);
    syncGameDailies();
    renderStreak();
  }

  function stepGame(dir) {
    if (!state.playing || !state.games.length) return;
    var i = state.games.findIndex(function (g) { return g.slug === state.playing; });
    var next = state.games[(i + dir + state.games.length) % state.games.length];
    openGame(next.slug, false);
  }

  function routeFromHash() {
    var m = location.hash.match(/^#play\/([a-z0-9_-]+)(\/daily)?/i);
    if (m) openGame(m[1], !!m[2], false);
    else closeGame(true);
  }

  function boot(catalog) {
    state.catalog = catalog;
    state.games = (catalog.games || []).slice();
    var today = utcKey();
    $("utc-seed").textContent = today;
    $("game-count").textContent = String(state.games.length);
    $("footer-build").textContent = "CATALOG " + (catalog.generatedAt || "").replace("T", " ").slice(0, 16) + " UTC · " + state.games.length + " CABINETS";
    state.featured = pickFeatured();
    renderFeatured();
    renderFilters();
    renderSlots();
    syncGameDailies();
    renderStreak();

    $("search").addEventListener("input", function (e) { state.query = e.target.value; renderSlots(); });
    $("clear-filters").onclick = function () {
      state.genre = "all"; state.mode = "all"; state.query = ""; $("search").value = "";
      renderFilters(); renderSlots();
    };
    $("mark-played").onclick = function () {
      if (state.featured) recordPlay(state.featured.slug);
      renderStreak();
    };
    $("back-hub").onclick = function () { closeGame(false); };
    $("prev-game").onclick = function () { stepGame(-1); };
    $("next-game").onclick = function () { stepGame(1); };
    window.addEventListener("popstate", routeFromHash);
    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !$("player").hidden && document.activeElement === $("back-hub")) closeGame(false);
    });
    window.addEventListener("focus", function () { if ($("player").hidden) { syncGameDailies(); renderStreak(); } });
    routeFromHash();
    window.__STUDIO_ARCADE_READY__ = true;
  }

  loadCatalog().then(boot).catch(function (err) {
    $("featured-title").textContent = "Catalog unavailable";
    $("featured-hook").textContent = String(err && err.message || err);
  });
})();

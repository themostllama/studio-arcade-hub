import {
  POLARITIES, MODALITIES, ELEMENTS, SIGNS, PLANETS, HOUSES, ASPECTS, WORLDS, deriveSign,
} from "./shared/curriculum.mjs";
import {
  generateWorldQuestions, generateDailySprint, utcDateKey, createRun, answerCurrent, advance,
  summarizeRun, applyRunToProgress, loadProgress, saveProgress, isWorldUnlocked, unlockedWorlds,
  totalStars, levelForXp, useHint, dailyShareText, COMBO_SECONDS,
} from "./shared/engine.mjs";

const $ = (s) => document.querySelector(s);
const panel = $("#panel");
const svg = $("#astrolabe");
const store = (() => { try { return window.localStorage; } catch { return null; } })();
let progress = loadProgress(store);

// ---------------- Audio: brass chimes & celestial chords ----------------
const Audio = (() => {
  let ctx = null;
  const ensure = () => {
    if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) ctx = new AC(); }
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  };
  function tone(freq, t0, dur, gain, type = "sine", partials = []) {
    const c = ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    g.connect(c.destination);
    const oscs = [[freq, 1, type], ...partials];
    for (const [f, amp, tp] of oscs) {
      const o = c.createOscillator();
      o.type = tp; o.frequency.setValueAtTime(f, t0);
      const pg = c.createGain(); pg.gain.value = amp;
      o.connect(pg).connect(g);
      o.start(t0); o.stop(t0 + dur + 0.05);
    }
  }
  const play = (fn) => { if (progress.muted) return; const c = ensure(); if (!c) return; try { fn(c.currentTime + 0.01); } catch {} };
  return {
    unlock: () => { ensure(); },
    tick: () => play((t) => tone(1320, t, 0.09, 0.08, "triangle", [[1320 * 2.76, 0.35, "sine"], [1320 * 5.4, 0.12, "sine"]])),
    correct: (streak = 1) => play((t) => {
      const base = 523.25 * Math.pow(2, Math.min(streak, 6) / 12);
      tone(base, t, 0.9, 0.12, "sine", [[base * 2.76, 0.25, "sine"], [base * 5.4, 0.08, "sine"]]);
      tone(base * 1.5, t + 0.07, 1.0, 0.08, "sine", [[base * 1.5 * 2.76, 0.2, "sine"]]);
    }),
    wrong: () => play((t) => { tone(146.83, t, 0.45, 0.14, "triangle", [[155.56, 0.6, "sine"]]); }),
    hint: () => play((t) => { [880, 1174.66, 1567.98].forEach((f, i) => tone(f, t + i * 0.06, 0.7, 0.05, "sine", [[f * 2.76, 0.15, "sine"]])); }),
    fanfare: () => play((t) => {
      [261.63, 329.63, 392.0, 523.25, 659.25].forEach((f, i) => tone(f, t + i * 0.11, 1.4, 0.09, "sine", [[f * 2.76, 0.18, "sine"], [f * 2, 0.1, "triangle"]]));
    }),
  };
})();

// ---------------- Astrolabe SVG ----------------
const CX = 320, CY = 320;
const NS = "http://www.w3.org/2000/svg";
const ELEMENT_COLOR = { Fire: "#c8642a", Earth: "#7f8f42", Air: "#d8bf70", Water: "#477f99" };
const MOD_SHADE = { Cardinal: 0.0, Fixed: -0.12, Mutable: 0.12 };

function polar(r, deg) { const a = (deg - 90) * Math.PI / 180; return [CX + r * Math.cos(a), CY + r * Math.sin(a)]; }
function sectorPath(r0, r1, a0, a1) {
  const [x0, y0] = polar(r1, a0), [x1, y1] = polar(r1, a1), [x2, y2] = polar(r0, a1), [x3, y3] = polar(r0, a0);
  const large = a1 - a0 > 180 ? 1 : 0;
  return "M" + x0 + " " + y0 + " A" + r1 + " " + r1 + " 0 " + large + " 1 " + x1 + " " + y1 + " L" + x2 + " " + y2 + " A" + r0 + " " + r0 + " 0 " + large + " 0 " + x3 + " " + y3 + " Z";
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = (v) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
  return "rgb(" + f(r) + "," + f(g) + "," + f(b) + ")";
}
function el(name, attrs = {}, text) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}
function arcTextPath(id, r, a0, a1, flip) {
  // path along arc for text
  const [sx, sy] = polar(r, flip ? a1 : a0), [ex, ey] = polar(r, flip ? a0 : a1);
  return el("path", { id, d: "M" + sx + " " + sy + " A" + r + " " + r + " 0 0 " + (flip ? 0 : 1) + " " + ex + " " + ey, fill: "none" });
}

const R = {
  outer0: 312, outer1: 300,
  signOut: 298, signIn: 236,
  elemOut: 232, elemIn: 196,
  modOut: 192, modIn: 160,
  polOut: 156, polIn: 128,
  houseOut: 124, houseIn: 100,
  hub: 96,
};

const astro = { highlight: {}, preview: null, mode: "menu", rotation: 0 };

function buildAstrolabe() {
  svg.innerHTML = "";
  const defs = el("defs");
  defs.innerHTML = [
    '<radialGradient id="brassGrad" cx="38%" cy="32%" r="75%"><stop offset="0%" stop-color="#f3d98f"/><stop offset="45%" stop-color="#d4a853"/><stop offset="80%" stop-color="#a37d34"/><stop offset="100%" stop-color="#6e5320"/></radialGradient>',
    '<radialGradient id="brassDark" cx="40%" cy="35%" r="75%"><stop offset="0%" stop-color="#b8903f"/><stop offset="70%" stop-color="#7d5f26"/><stop offset="100%" stop-color="#4d3a15"/></radialGradient>',
    '<radialGradient id="hubGrad" cx="50%" cy="45%" r="60%"><stop offset="0%" stop-color="#1a2130"/><stop offset="100%" stop-color="#07090d"/></radialGradient>',
    '<radialGradient id="copperGrad" cx="40%" cy="35%" r="70%"><stop offset="0%" stop-color="#e0955f"/><stop offset="60%" stop-color="#b86b3a"/><stop offset="100%" stop-color="#6e3a1c"/></radialGradient>',
    '<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
  ].join("");
  svg.appendChild(defs);

  // Throne & suspension ring
  svg.appendChild(el("circle", { cx: CX, cy: 14, r: 11, fill: "none", stroke: "url(#brassGrad)", "stroke-width": 4 }));
  svg.appendChild(el("path", { d: "M306 24 L334 24 L328 40 L312 40 Z", fill: "url(#brassGrad)", stroke: "#4d3a15", "stroke-width": 1 }));

  // Outer limb with degree ticks
  svg.appendChild(el("circle", { cx: CX, cy: CY, r: R.outer0, fill: "url(#brassGrad)", stroke: "#3d2c0f", "stroke-width": 2 }));
  svg.appendChild(el("circle", { cx: CX, cy: CY, r: R.outer1, fill: "url(#brassDark)", stroke: "#3d2c0f", "stroke-width": 1 }));
  for (let d = 0; d < 360; d += 2) {
    const major = d % 30 === 0, mid = d % 10 === 0;
    const [x0, y0] = polar(R.outer0 - 1, d);
    const [x1, y1] = polar(major ? R.outer0 - 11 : mid ? R.outer0 - 8 : R.outer0 - 5, d);
    svg.appendChild(el("line", { x1: x0, y1: y0, x2: x1, y2: y1, class: "tick" + (major ? " major" : ""), stroke: major ? "#2a1d08" : "#3d2c0f" }));
  }
  // degree numerals every 30
  for (let d = 0; d < 360; d += 30) {
    const [x, y] = polar(R.outer0 - 1, d + 15);
  }

  // Rotating zodiac + element + modality + polarity assembly
  const rotor = el("g", { class: "wheel-rotor", id: "rotor" });
  svg.appendChild(rotor);

  // Sign ring (brass plate)
  rotor.appendChild(el("circle", { cx: CX, cy: CY, r: R.signOut, fill: "url(#brassGrad)" }));
  SIGNS.forEach((s, i) => {
    const a0 = i * 30 - 15 + 15 * 0, start = i * 30, end = start + 30;
    const g = el("g", { class: "sign-sector", "data-sign": s.name });
    g.appendChild(el("path", { d: sectorPath(R.signIn, R.signOut, start, end), fill: i % 2 ? "#d9b05c" : "#cfa34c", class: "sector", id: "sign-" + s.name }));
    // radial divider
    const [dx0, dy0] = polar(R.signIn, start), [dx1, dy1] = polar(R.signOut, start);
    g.appendChild(el("line", { x1: dx0, y1: dy0, x2: dx1, y2: dy1, stroke: "#4d3a15", "stroke-width": 1.2 }));
    const mid = start + 15;
    const [lx, ly] = polar(278, mid);
    let rot = mid > 90 && mid < 270 ? mid + 180 : mid;
    const t = el("text", { class: "sign-label", id: "signlabel-" + s.name, x: lx, y: ly, "text-anchor": "middle", "dominant-baseline": "middle", transform: "rotate(" + rot + " " + lx + " " + ly + ")" }, s.name.toUpperCase());
    g.appendChild(t);
    const [gx, gy] = polar(244, mid);
    const gl = el("text", { x: gx, y: gy + 7, class: "sign-glyph", id: "signglyph-" + s.name, "text-anchor": "middle" }, s.glyph + "\uFE0E");
    g.appendChild(gl);
    rotor.appendChild(g);
  });

  // Element ring
  rotor.appendChild(el("circle", { cx: CX, cy: CY, r: R.elemOut + 2, fill: "#3d2c0f" }));
  SIGNS.forEach((s, i) => {
    const start = i * 30, end = start + 30;
    rotor.appendChild(el("path", { d: sectorPath(R.elemIn, R.elemOut, start, end), fill: ELEMENT_COLOR[s.element], class: "sector", id: "elem-" + s.name, "data-element": s.element }));
    const mid = start + 15, flip = mid > 90 && mid < 270;
    defs.appendChild(arcTextPath("el-" + s.name, 209, start + 1, end - 1, flip));
    const t = el("text", { class: "band-label", dy: 4 });
    const tp = el("textPath", { href: "#el-" + s.name, startOffset: "50%", "text-anchor": "middle" });
    tp.textContent = s.element.toUpperCase();
    t.appendChild(tp);
    rotor.appendChild(t);
  });

  // Modality ring
  rotor.appendChild(el("circle", { cx: CX, cy: CY, r: R.modOut + 2, fill: "#3d2c0f" }));
  SIGNS.forEach((s, i) => {
    const start = i * 30, end = start + 30;
    const base = s.modality === "Cardinal" ? "#b86b3a" : s.modality === "Fixed" ? "#8c4e28" : "#cf8a55";
    rotor.appendChild(el("path", { d: sectorPath(R.modIn, R.modOut, start, end), fill: base, class: "sector", id: "mod-" + s.name, "data-modality": s.modality }));
    const mid = start + 15, flip = mid > 90 && mid < 270;
    defs.appendChild(arcTextPath("mo-" + s.name, 171, start + 1, end - 1, flip));
    const t = el("text", { class: "band-label", dy: 4, style: "font-size:10.5px" });
    const tp = el("textPath", { href: "#mo-" + s.name, startOffset: "50%", "text-anchor": "middle" });
    tp.textContent = s.modality.toUpperCase();
    t.appendChild(tp);
    rotor.appendChild(t);
  });

  // Polarity ring: each sign's polarity
  rotor.appendChild(el("circle", { cx: CX, cy: CY, r: R.polOut + 2, fill: "#3d2c0f" }));
  SIGNS.forEach((s, i) => {
    const start = i * 30, end = start + 30;
    rotor.appendChild(el("path", { d: sectorPath(R.polIn, R.polOut, start, end), fill: s.polarity === "active" ? "#e6d3a3" : "#2a3142", class: "sector", id: "pol-" + s.name, "data-polarity": s.polarity }));
  });

  // House ring (fixed relative to rotor; houses align with signs naturally)
  rotor.appendChild(el("circle", { cx: CX, cy: CY, r: R.houseOut + 2, fill: "#3d2c0f" }));
  HOUSES.forEach((h, i) => {
    const start = i * 30, end = start + 30;
    rotor.appendChild(el("path", { d: sectorPath(R.houseIn, R.houseOut, start, end), fill: i % 2 ? "#161c28" : "#1d2433", class: "sector", id: "house-" + h.num }));
    const [x, y] = polar((R.houseIn + R.houseOut) / 2, start + 15);
    rotor.appendChild(el("text", { x, y: y + 4, class: "house-num", id: "housenum-" + h.num, "text-anchor": "middle" }, String(h.num)));
  });

  // Hub
  svg.appendChild(el("circle", { cx: CX, cy: CY, r: R.hub + 2, fill: "url(#brassGrad)", stroke: "#3d2c0f", "stroke-width": 1.5 }));
  svg.appendChild(el("circle", { cx: CX, cy: CY, r: R.hub - 6, fill: "url(#hubGrad)", stroke: "#6e5320", "stroke-width": 1 }));
  svg.appendChild(el("circle", { cx: CX, cy: CY, r: R.hub - 12, fill: "none", stroke: "rgba(212,168,83,0.35)", "stroke-width": 0.8, "stroke-dasharray": "2 4" }));
  const hub = el("g", { id: "hub" });
  svg.appendChild(hub);

  // Rete: a delicate pierced brass pointer that swings to the active sign
  const rete = el("g", { class: "rete", id: "rete" });
  rete.appendChild(el("path", { d: "M320 214 L313 236 L327 236 Z", fill: "url(#copperGrad)", stroke: "#4a2610", "stroke-width": 1 }));
  rete.appendChild(el("line", { x1: 320, y1: 236, x2: 320, y2: 224 + 0, stroke: "url(#brassGrad)", "stroke-width": 3 }));
  rete.appendChild(el("circle", { cx: 320, cy: 320, r: 7, fill: "url(#copperGrad)", stroke: "#4a2610" }));
  svg.appendChild(rete);

  // Alidade (sighting rule) across the back, subtle
  const alidade = el("g", { opacity: 0.0, id: "aspect-layer" });
  svg.appendChild(alidade);

  renderHub({ title: "Astrolabe", sub: "Forge", glyph: "\u263C" });
}

function renderHub({ title, sub, glyph, color }) {
  const hub = $("#hub");
  hub.innerHTML = "";
  if (glyph) hub.appendChild(el("text", { x: CX, y: CY - 18, "text-anchor": "middle", style: "font-size:40px;font-family:'Segoe UI Symbol','Noto Sans Symbols','DejaVu Sans',serif", fill: color || "#f1d58c" }, glyph + "\uFE0E"));
  const t = (title || "").toUpperCase();
  hub.appendChild(el("text", { x: CX, y: glyph ? CY + 22 : CY - 2, "text-anchor": "middle", class: "hub-title", style: "font-size:" + (t.length > 11 ? 13 : 17) + "px" }, t));
  if (sub) hub.appendChild(el("text", { x: CX, y: glyph ? CY + 42 : CY + 20, "text-anchor": "middle", class: "hub-sub", style: "font-size:15px" }, sub));
}

function clearLights() {
  svg.querySelectorAll(".sector").forEach((p) => { p.classList.remove("lit", "dim"); p.style.stroke = ""; p.style.strokeWidth = ""; });
  svg.querySelectorAll(".sign-label, .sign-glyph").forEach((p) => p.classList.remove("lit"));
  const layer = $("#aspect-layer"); if (layer) layer.innerHTML = "";
}

function lightSector(id, strong = true) {
  const p = document.getElementById(id);
  if (!p) return;
  p.classList.add("lit");
  if (strong) { p.style.stroke = "#fff1c4"; p.style.strokeWidth = "3"; }
}

/** Apply a highlight descriptor to the wheel. */
function applyHighlight(h = {}, opts = {}) {
  clearLights();
  astro.highlight = h;
  const all = svg.querySelectorAll(".sector");
  const anyKey = h.sign || h.element || h.modality || h.polarity || h.house;
  if (anyKey && !opts.noDim) all.forEach((p) => p.classList.add("dim"));
  SIGNS.forEach((s) => {
    if (h.sign && s.name === h.sign) {
      ["sign-", "elem-", "mod-", "pol-"].forEach((pre) => lightSector(pre + s.name));
      const l = document.getElementById("signlabel-" + s.name); if (l) l.classList.add("lit");
    } else {
      if (h.element && s.element === h.element && !h.sign) lightSector("elem-" + s.name);
      if (h.modality && s.modality === h.modality && !h.sign) lightSector("mod-" + s.name);
      if (h.polarity && s.polarity === h.polarity && !h.sign && !h.element) lightSector("pol-" + s.name);
    }
  });
  if (h.house) lightSector("house-" + h.house);
  if (h.planet) {
    const p = PLANETS.find((x) => x.name === h.planet);
    if (p && !h.sign) renderHub({ title: p.name, sub: "to " + p.verb.split(" & ")[0], glyph: p.glyph });
  }
  // rotate rete to sign
  const rete = $("#rete");
  if (h.sign) {
    const s = SIGNS.find((x) => x.name === h.sign);
    const target = s.index * 30 + 15;
    astro.rotation = nearestAngle(astro.rotation, target);
    rete.style.transform = "rotate(" + astro.rotation + "deg)";
    rete.style.opacity = "1";
    renderHub({ title: s.name, sub: s.modality + " \u00B7 " + s.element, glyph: s.glyph, color: "#f1d58c" });
  } else if (h.element || h.modality || h.polarity) {
    rete.style.opacity = "0.35";
    if (h.element && h.modality) renderHub({ title: h.modality, sub: "+ " + h.element, glyph: null });
    else if (h.element) renderHub({ title: h.element, sub: ELEMENTS[h.element].gift, glyph: null });
    else if (h.modality) renderHub({ title: h.modality, sub: MODALITIES[h.modality].verb, glyph: null });
    else { const p = POLARITIES[h.polarity]; renderHub({ title: p.name, sub: p.alt, glyph: h.polarity === "active" ? "\u2609" : "\u263D" }); }
  }
  if (h.house && !h.sign) {
    const hh = HOUSES.find((x) => x.num === h.house);
    renderHub({ title: hh.name, sub: hh.arena, glyph: null });
  }
  if (h.aspect && h.sign) drawAspect(h);
}

function nearestAngle(current, target) {
  let t = target;
  while (t - current > 180) t -= 360;
  while (current - t > 180) t += 360;
  return t;
}

function drawAspect(h) {
  const layer = $("#aspect-layer");
  layer.setAttribute("opacity", "0.9");
}

function showMenuWheel() {
  clearLights();
  $("#rete").style.opacity = "0.5";
  const stars = totalStars(progress);
  renderHub({ title: "Level " + levelForXp(progress.xp), sub: stars + " of 18 stars", glyph: "\u263C" });
}

// ---------------- UI helpers ----------------
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function starHtml(n, cls = "") { let s = ""; for (let i = 1; i <= 3; i++) s += i <= n ? "\u2605" : '<span class="off">\u2605</span>'; return '<span class="stars ' + cls + '">' + s + "</span>"; }

function refreshStats() {
  $("#stat-level").textContent = String(levelForXp(progress.xp));
  $("#stat-xp").textContent = String(progress.xp);
  $("#stat-stars").textContent = totalStars(progress) + "/18";
  const m = $("#btn-mute");
  m.setAttribute("aria-pressed", progress.muted ? "true" : "false");
  m.innerHTML = progress.muted ? "&#x266A; Muted" : "&#x266A; Sound";
}

$("#btn-mute").addEventListener("click", () => {
  progress.muted = !progress.muted;
  saveProgress(store, progress);
  refreshStats();
  if (!progress.muted) Audio.tick();
});

// ---------------- Screens ----------------
let session = null; // { run, forge:{element,modality}, answered, timer }

function showMenu() {
  session = null;
  stopTimer();
  showMenuWheel();
  const today = utcDateKey();
  const daily = progress.daily[today];
  const rows = WORLDS.map((w) => {
    const unlocked = isWorldUnlocked(progress, w.id);
    const st = progress.worlds[w.id]?.stars || 0;
    return '<li><button class="world-row" type="button" data-world="' + w.id + '"' + (unlocked ? "" : " disabled") + '>' +
      '<span class="world-num">' + (unlocked ? w.id : "&#x1F512;") + "</span>" +
      '<span><span class="world-title">World ' + w.id + " \u00B7 " + esc(w.title) + '</span><br><span class="world-sub">' + esc(w.subtitle) + " \u2014 " + esc(w.goal) + "</span></span>" +
      (unlocked ? starHtml(st) : '<span class="lock">Locked</span>') +
      "</button></li>";
  }).join("");
  panel.innerHTML =
    '<p class="eyebrow">The Observatory</p>' +
    "<h2>Learn the sky by its energies</h2>" +
    '<p class="lede">Six worlds take you from the simplest split of energy to reading a live chart. Each answer turns the brass rings, so you see <em>why</em> the zodiac fits together.</p>' +
    '<ol class="worlds">' + rows + "</ol>" +
    '<button class="daily-row" type="button" id="btn-daily"><span><span class="world-title">Daily Astro-Sprint</span><br><span class="world-sub">' + today + " \u00B7 10 seeded rounds across your unlocked worlds</span></span>" +
    '<span class="world-title">' + (daily ? daily.bestScore + " pts" : "Play") + "</span></button>";
  panel.querySelectorAll("[data-world]").forEach((b) => b.addEventListener("click", () => { Audio.unlock(); Audio.tick(); showLesson(Number(b.dataset.world)); }));
  $("#btn-daily").addEventListener("click", () => { Audio.unlock(); Audio.tick(); startDaily(); });
}

function showLesson(world) {
  if (window.innerWidth <= 900) window.scrollTo({ top: 0 });
  const w = WORLDS[world - 1];
  let rules = "";
  if (world === 1) rules = "<li><b>Active / Outward:</b> " + esc(POLARITIES.active.essence) + "</li><li><b>Receptive / Inward:</b> " + esc(POLARITIES.receptive.essence) + "</li>";
  if (world === 2) rules = Object.values(MODALITIES).map((m) => "<li><b>" + m.name + "</b> (" + m.verb + "): " + esc(m.essence) + "</li>").join("");
  if (world === 3) rules = Object.values(ELEMENTS).map((e) => "<li><b>" + e.name + "</b> (" + e.gift + "): " + esc(e.essence) + "</li>").join("");
  if (world === 4) rules = "<li>Cardinal, Fixed, Mutable repeat in that order around the wheel.</li><li>Fire, Earth, Air, Water repeat in that order around the wheel.</li><li>Where a modality and an element meet, one sign is forged.</li>";
  if (world === 5) rules = "<li><b>Planets = actors.</b> Each is a verb: what kind of energy is acting.</li><li><b>Houses = stages.</b> Each is an arena: where in life it plays out.</li>";
  if (world === 6) rules = "<li>Read the planet's verb, color it with the sign's modality and element, place it in the house's arena, then add how the aspect links it to another planet.</li><li>A gentle " + COMBO_SECONDS + "s combo clock rewards quick intuition, but running out never ends the round.</li>";
  panel.innerHTML =
    '<p class="eyebrow">World ' + world + " \u00B7 " + esc(w.subtitle) + "</p>" +
    "<h2>" + esc(w.title) + "</h2>" +
    '<p class="lesson-body">' + esc(w.lesson) + "</p>" +
    '<ul class="rule-list">' + rules + "</ul>" +
    '<div class="actions"><button class="btn" type="button" id="btn-begin">Begin \u00B7 ' + w.rounds + ' rounds</button><button class="btn ghost" type="button" id="btn-back">Observatory</button></div>';
  // preview highlight for the lesson
  const preview = { 1: { polarity: "active" }, 2: { modality: "Cardinal" }, 3: { element: "Fire" }, 4: { sign: "Aries" }, 5: { planet: "Mars", house: 1 }, 6: { sign: "Leo", planet: "Sun", house: 5 } }[world];
  applyHighlight(preview);
  $("#btn-begin").addEventListener("click", () => { Audio.tick(); startWorld(world); });
  $("#btn-back").addEventListener("click", () => { Audio.tick(); showMenu(); });
}

function startWorld(world) {
  const qs = generateWorldQuestions(world, "world-" + world + "-" + Date.now());
  session = { run: createRun({ mode: "world", world, questions: qs }), answered: false, forge: { element: null, modality: null } };
  renderQuestion();
}

function startDaily() {
  const key = utcDateKey();
  const qs = generateDailySprint(key, unlockedWorlds(progress));
  session = { run: createRun({ mode: "daily", questions: qs, dateKey: key }), answered: false, forge: { element: null, modality: null } };
  renderQuestion();
}

let timerId = null, timerStart = 0;
function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }
function timeLeftRatio() {
  if (!timerId && !session?.timerActive) return session?.frozenRatio ?? null;
  const elapsed = (performance.now() - timerStart) / 1000;
  return Math.max(0, 1 - elapsed / COMBO_SECONDS);
}

function renderQuestion() {
  stopTimer();
  const run = session.run;
  const q = run.questions[run.index];
  session.answered = false;
  session.forge = { element: null, modality: null };
  session.frozenRatio = null;
  const total = run.questions.length;
  const worldLabel = run.mode === "daily" ? "Daily Astro-Sprint \u00B7 World " + q.world : "World " + run.world + " \u00B7 " + WORLDS[run.world - 1].title;
  const timed = !!q.timed || run.mode === "daily";

  let body = "";
  if (q.type === "forge") {
    body = renderForgeControls();
  } else {
    const n = q.choices.length;
    const cls = q.type === "reading" ? "" : n === 2 ? " two" : n === 4 && q.type !== "reverse" ? " grid2" : "";
    body = '<div class="choices' + cls + '">' + q.choices.map((c, i) =>
      '<button class="choice' + (q.type === "reading" ? " reading" : "") + '" type="button" data-choice="' + esc(c.id) + '">' +
      '<span class="key">' + (i + 1) + "</span><span><span class=\"lbl\">" + esc(c.label) + "</span>" + (c.sub ? '<span class="sub">' + esc(c.sub) + "</span>" : "") + "</span></button>").join("") + "</div>";
  }

  const detailCls = q.type === "reading" ? "scenario placement" : "scenario";
  panel.innerHTML =
    '<div class="q-head"><p class="eyebrow">' + esc(worldLabel) + '</p>' +
    '<div class="q-meta"><span>Round <b>' + (run.index + 1) + "/" + total + '</b></span><span>Score <b id="q-score">' + run.score + '</b></span><span>Streak <b>' + run.streak + "</b></span></div></div>" +
    '<div class="progress-track"><div class="progress-fill" style="width:' + (run.index / total * 100) + '%"></div></div>' +
    (timed ? '<div class="timer" id="timer"><i style="width:100%"></i></div>' : "") +
    '<p class="prompt">' + esc(q.prompt) + "</p>" +
    (q.detail ? '<p class="' + detailCls + '">' + esc(q.detail) + "</p>" : "") +
    body +
    '<div id="clue-slot"></div>' +
    '<div class="actions"><button class="btn ghost" type="button" id="btn-hint"' + (run.hintsLeft <= 0 ? " disabled" : "") + ">Peek Energy Clue \u00B7 " + run.hintsLeft + ' left</button>' +
    '<button class="btn ghost" type="button" id="btn-quit">Leave</button></div>' +
    '<div id="feedback-slot"></div>';

  if (window.innerWidth <= 900) window.scrollTo({ top: 0 });
  // Wheel preview before answering: show the given info without giving away the answer.
  previewWheelFor(q);

  panel.querySelectorAll("[data-choice]").forEach((b) => b.addEventListener("click", () => submitAnswer(b.dataset.choice)));
  $("#btn-hint").addEventListener("click", onHint);
  $("#btn-quit").addEventListener("click", () => { Audio.tick(); showMenu(); });
  if (q.type === "forge") bindForge(q);

  if (timed) {
    session.timerActive = true;
    timerStart = performance.now();
    timerId = setInterval(() => {
      const r = timeLeftRatio();
      const bar = $("#timer");
      if (!bar) return stopTimer();
      bar.firstElementChild.style.width = (r * 100) + "%";
      bar.classList.toggle("low", r < 0.25);
    }, 200);
  } else session.timerActive = false;
}

function previewWheelFor(q) {
  clearLights();
  const rete = $("#rete");
  if (q.world === 1) { renderHub({ title: "Polarity", sub: "outward or inward?", glyph: "\u25D1" }); rete.style.opacity = "0.3"; }
  else if (q.world === 2) { renderHub({ title: "Modality", sub: "start, hold, bridge", glyph: "\u25F3" }); rete.style.opacity = "0.3"; }
  else if (q.world === 3) { renderHub({ title: "Elements", sub: "four kinds of energy", glyph: "\u2726" }); rete.style.opacity = "0.3"; }
  else if (q.world === 4) {
    if (q.type === "forge") { renderHub({ title: q.modality, sub: "+ " + q.element, glyph: null }); rete.style.opacity = "0.3"; lightGiven(q.element, q.modality); }
    else if (q.type === "reverse") { applyHighlight({ sign: q.highlight.sign }); }
    else { applyHighlight({ sign: q.id.replace("w4-next-", "").replace(/^daily-\d+-w4-next-/, "") }); }
  } else if (q.world === 5) { renderHub({ title: q.type === "planet" ? "Actors" : "Stages", sub: q.type === "planet" ? "planets as verbs" : "houses as arenas", glyph: q.type === "planet" ? "\u2642" : "\u2302" }); rete.style.opacity = "0.3"; }
  else {
    if (q.placement) applyHighlight({ sign: q.placement.sign, house: q.placement.house });
    else { renderHub({ title: "Aspects", sub: "how planets talk", glyph: "\u25B3" }); }
  }
}

function lightGiven(element, modality) {
  svg.querySelectorAll(".sector").forEach((p) => p.classList.add("dim"));
  SIGNS.forEach((s) => {
    if (element && s.element === element) lightSector("elem-" + s.name, false);
    if (modality && s.modality === modality) lightSector("mod-" + s.name, false);
  });
}

function renderForgeControls() {
  const mods = Object.values(MODALITIES).map((m) => '<button type="button" data-mod="' + m.name + '" aria-pressed="false">' + m.name + "<small>" + m.verb + "</small></button>").join("");
  const els = Object.values(ELEMENTS).map((e) => '<button type="button" data-el="' + e.name + '" aria-pressed="false">' + e.name + "<small>" + e.gift + "</small></button>").join("");
  return '<div class="forge">' +
    '<div class="forge-group"><span class="forge-label">Modality ring</span><div class="seg">' + mods + "</div></div>" +
    '<div class="forge-group"><span class="forge-label">Element ring</span><div class="seg">' + els + "</div></div>" +
    '<div class="forge-readout" id="forge-readout">Set both rings to see the sign they forge.</div>' +
    '<button class="btn copper" type="button" id="btn-lock" disabled>Lock the Forge</button>' +
    "</div>";
}

function bindForge(q) {
  const sync = () => {
    panel.querySelectorAll("[data-mod]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mod === session.forge.modality ? "true" : "false"));
    panel.querySelectorAll("[data-el]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.el === session.forge.element ? "true" : "false"));
    const { element, modality } = session.forge;
    const readout = $("#forge-readout");
    if (element && modality) {
      const s = deriveSign(element, modality);
      readout.textContent = modality + " + " + element + " \u2192 " + s.name;
      $("#btn-lock").disabled = false;
      applyHighlight({ sign: s.name });
    } else {
      readout.textContent = "Set both rings to see the sign they forge.";
      $("#btn-lock").disabled = true;
      clearLights();
      lightGiven(element, modality);
      if (element || modality) renderHub({ title: modality || element, sub: modality ? MODALITIES[modality].verb : ELEMENTS[element].gift, glyph: null });
    }
  };
  panel.querySelectorAll("[data-mod]").forEach((b) => b.addEventListener("click", () => { if (session.answered) return; session.forge.modality = b.dataset.mod; Audio.tick(); sync(); }));
  panel.querySelectorAll("[data-el]").forEach((b) => b.addEventListener("click", () => { if (session.answered) return; session.forge.element = b.dataset.el; Audio.tick(); sync(); }));
  $("#btn-lock").addEventListener("click", () => {
    const { element, modality } = session.forge;
    if (!element || !modality) return;
    submitAnswer(deriveSign(element, modality).name);
  });
}

function onHint() {
  if (!session || session.answered) return;
  const res = useHint(session.run);
  if (!res.ok) return;
  session.run = res.run;
  Audio.hint();
  $("#clue-slot").innerHTML = '<div class="clue">Energy clue: ' + esc(res.clue) + "</div>";
  const b = $("#btn-hint");
  b.textContent = "Clue revealed \u00B7 " + session.run.hintsLeft + " left";
  b.disabled = true;
}

function submitAnswer(choiceId) {
  if (!session || session.answered) return;
  session.answered = true;
  const q = session.run.questions[session.run.index];
  const ratio = session.timerActive ? timeLeftRatio() : null;
  session.frozenRatio = ratio;
  stopTimer();
  const res = answerCurrent(session.run, choiceId, { timeLeftRatio: ratio });
  session.run = res.run;
  const correct = res.correct;

  if (q.type === "forge") {
    panel.querySelectorAll(".seg button, #btn-lock").forEach((b) => (b.disabled = true));
  } else {
    panel.querySelectorAll("[data-choice]").forEach((b) => {
      b.disabled = true;
      const id = b.dataset.choice;
      if (String(id) === String(q.answer)) b.classList.add("correct");
      else if (String(id) === String(choiceId)) b.classList.add("wrong");
      else b.classList.add("faded");
    });
  }
  $("#btn-hint").disabled = true;

  // Light the wheel with the true answer's energies.
  applyHighlight(q.highlight || {});
  if (q.type === "forge" && !correct) {
    const s = SIGNS.find((x) => x.name === q.answer);
    $("#forge-readout").textContent = "The forge needed " + s.modality + " + " + s.element + " \u2192 " + s.name;
  }

  if (correct) Audio.correct(session.run.streak); else Audio.wrong();

  const sc = res.score;
  const ptsLine = correct ? '<span class="pts">+' + sc.points + " pts" + (sc.multiplier > 1 ? " \u00B7 combo \u00D7" + sc.multiplier : "") + (sc.timeBonus ? " \u00B7 time bonus +" + sc.timeBonus : "") + "</span>" : '<span class="pts">Streak reset</span>';
  const last = session.run.index + 1 >= session.run.questions.length;
  $("#feedback-slot").innerHTML =
    '<div class="feedback ' + (correct ? "good" : "bad") + '"><h3>' + (correct ? "Aligned" : "Not quite") + " " + ptsLine + "</h3><p>" + esc(q.explain) + "</p></div>" +
    '<div class="actions"><button class="btn" type="button" id="btn-next">' + (last ? "See results" : "Next round") + "</button></div>";
  $("#q-score").textContent = String(session.run.score);
  const next = $("#btn-next");
  next.addEventListener("click", () => {
    Audio.tick();
    session.run = advance(session.run);
    if (session.run.finished) showResults(); else renderQuestion();
  });
  next.focus({ preventScroll: true });
}

function showResults() {
  stopTimer();
  const run = session.run;
  const sum = summarizeRun(run);
  const before = progress;
  progress = applyRunToProgress(progress, run);
  saveProgress(store, progress);
  refreshStats();
  Audio.fanfare();

  let html = "";
  if (run.mode === "world") {
    const w = WORLDS[run.world - 1];
    const best = progress.worlds[run.world].stars;
    const unlockedNext = run.world < 6 && isWorldUnlocked(progress, run.world + 1) && !isWorldUnlocked(before, run.world + 1);
    html =
      '<p class="eyebrow">World ' + run.world + " complete \u00B7 " + esc(w.subtitle) + "</p>" +
      "<h2>" + (sum.stars === 3 ? "Master of the rings" : sum.stars >= 1 ? "The astrolabe turns" : "Keep studying the sky") + "</h2>" +
      '<div class="result-stars">' + starHtml(sum.stars).replace('class="stars "', 'class="stars"') + "</div>" +
      '<p class="lede" style="text-align:center">' + (sum.stars === 0 ? "Score at least 60% to earn a star and open the next world." : sum.stars < 3 ? "Best mastery: " + best + " star" + (best === 1 ? "" : "s") + ". A perfect run with no clues earns 3 stars." : "Perfect reading, no clues needed.") +
      (unlockedNext ? " <b>World " + (run.world + 1) + " unlocked!</b>" : "") + "</p>";
    applyHighlight({ sign: SIGNS[(run.world * 2) % 12].name });
  } else {
    html =
      '<p class="eyebrow">Daily Astro-Sprint \u00B7 ' + esc(run.dateKey) + "</p>" +
      "<h2>Sprint complete</h2>" +
      '<p class="lede">Best today: ' + progress.daily[run.dateKey].bestScore + " pts.</p>" +
      '<textarea class="share-box" id="share-text" readonly>' + esc(dailyShareText(run, run.dateKey)) + "</textarea>";
  }
  html +=
    '<div class="result-grid">' +
    '<div class="result-cell"><span class="k">Correct</span><span class="v">' + sum.correct + "/" + sum.total + "</span></div>" +
    '<div class="result-cell"><span class="k">Score</span><span class="v">' + sum.score + "</span></div>" +
    '<div class="result-cell"><span class="k">Best streak</span><span class="v">' + sum.bestStreak + "</span></div>" +
    '<div class="result-cell"><span class="k">XP gained</span><span class="v">+' + sum.xp + "</span></div>" +
    "</div>" +
    '<div class="actions">' +
    (run.mode === "daily" ? '<button class="btn copper" type="button" id="btn-share">Copy share summary</button><button class="btn ghost" type="button" id="btn-retry">Run again</button>' :
      '<button class="btn" type="button" id="btn-retry">Replay world</button>' + (run.world < 6 && isWorldUnlocked(progress, run.world + 1) ? '<button class="btn copper" type="button" id="btn-nextworld">Next world</button>' : "")) +
    '<button class="btn ghost" type="button" id="btn-menu">Observatory</button></div>';
  panel.innerHTML = html;
  $("#btn-menu").addEventListener("click", () => { Audio.tick(); showMenu(); });
  $("#btn-retry").addEventListener("click", () => { Audio.tick(); if (run.mode === "daily") startDaily(); else startWorld(run.world); });
  const nw = $("#btn-nextworld");
  if (nw) nw.addEventListener("click", () => { Audio.tick(); showLesson(run.world + 1); });
  const sh = $("#btn-share");
  if (sh) sh.addEventListener("click", async () => {
    const text = dailyShareText(run, run.dateKey);
    try { await navigator.clipboard.writeText(text); sh.textContent = "Copied!"; }
    catch { const ta = $("#share-text"); ta.select(); sh.textContent = "Select & copy"; }
  });
}

// Keyboard: 1-4 choose, Enter advances, H hint
document.addEventListener("keydown", (e) => {
  if (!session) return;
  if (e.key === "Enter") { const n = $("#btn-next"); if (n) { n.click(); e.preventDefault(); } return; }
  if ((e.key === "h" || e.key === "H") && !session.answered) { onHint(); return; }
  const k = Number(e.key);
  if (k >= 1 && k <= 9 && !session.answered) {
    const btns = panel.querySelectorAll("[data-choice]");
    if (btns[k - 1]) btns[k - 1].click();
  }
});

buildAstrolabe();
refreshStats();
showMenu();

// Expose a tiny hook for smoke tests.
window.__astrolabe = { get session() { return session; }, get progress() { return progress; }, deriveSign };

// CacheDrop AR client — live camera + GPS scanner, deterministic capsules, moderated geocache drops.
import { createAudioEngine } from "./vendor/audio.mjs";
import { formatShareCard } from "./vendor/core.mjs";
import {
  generateCreature, generateBuildingAnchorId, parseScanBundle, silhouettePoints, haversineMeters, bearingDeg, cardinal,
  normalizeHeading, dailyExpedition, TIERS, TIER_META
} from "./shared/creatures.mjs";
import { validateArtifactInput, SHELL_COLORS, SIGIL_GLYPHS } from "./shared/moderation.mjs";

const $ = (id) => document.getElementById(id);
const audio = createAudioEngine({ storageKey: "cachedrop_muted" });
audio.attachAutoUnlock();

const DEMO_ORIGIN = { lat: 32.7836, lng: -96.7892 };
const state = {
  revision: 0,
  sites: [],
  artifacts: [],
  vault: [],
  daily: null,
  moderation: null,
  activeAnchor: null,
  mode: "demo",
  gps: { ...DEMO_ORIGIN, accuracy: 8 },
  headingDeg: 184,
  locked: false,
  stream: null,
  serverBacked: true,
  sigil: "compass",
  shell: "#f5b841",
  queue: []
};

// ---------- local fallback store (static PublishKit build) ----------
const LS_KEY = "cachedrop_local_v1";
function localLoad() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "null"); } catch { return null; }
}
function localSave(data) { try { localStorage.setItem(LS_KEY, JSON.stringify(data)); } catch {} }
const DEMO_LOCAL_SITES = [
  { buildingAnchorId: "ANC-DAL-32784-96785-H184", lat: 32.7844, lng: -96.7849, headingDeg: 184, name: "Elm St. Underpass Concrete", district: "Deep Ellum", addressBlock: "2600 Elm St · Underpass Pier N", surfaceType: "concrete", scanMode: "lidar-mesh", source: "tagmap-demo-anchor" },
  { buildingAnchorId: "ANC-DAL-32781-96796-H092", lat: 32.7812, lng: -96.7955, headingDeg: 92, name: "Commerce St. Loading Brick", district: "Downtown Dallas", addressBlock: "1910 Commerce St · Alley West", surfaceType: "brick", scanMode: "lidar-mesh", source: "tagmap-demo-anchor" },
  { buildingAnchorId: "ANC-DAL-32781-96793-H270", lat: 32.7805, lng: -96.7931, headingDeg: 270, name: "Commerce St. Loading Bay", district: "Downtown Dallas", addressBlock: "1908 Commerce St · Dock #3", surfaceType: "concrete", scanMode: "lidar-mesh", source: "tagmap-demo-anchor" },
  { buildingAnchorId: "ANC-DAL-32786-96788-H048", lat: 32.7858, lng: -96.7876, headingDeg: 48, name: "Good-Latimer Rail Wall", district: "Deep Ellum", addressBlock: "612 N Good-Latimer Expy · East Spandrel", surfaceType: "weathered-brick", scanMode: "camera-vps", source: "tagmap-demo-anchor" }
];
function localDb() {
  let d = localLoad();
  if (!d) {
    d = {
      revision: 0,
      sites: DEMO_LOCAL_SITES,
      artifacts: [
        { artifactId: "art-local-1", buildingAnchorId: "ANC-DAL-32784-96785-H184", title: "Underpass Brass Token", lore: "Left by the night survey crew. Count the rivets on pier N and the trail continues.", sigil: "compass", shellColor: "#f5b841", hiderHandle: "SURVEY_CREW", status: "APPROVED" },
        { artifactId: "art-local-2", buildingAnchorId: "ANC-DAL-32786-96788-H048", title: "Rail Spire rubbing", lore: "A charcoal rubbing of the old rail marker. Trade it for a story at the next cache.", sigil: "peak", shellColor: "#14f195", hiderHandle: "NORA_TX", status: "PENDING_REVIEW" }
      ],
      vault: [], daily: []
    };
    localSave(d);
  }
  return d;
}
function localState() {
  const d = localDb();
  const today = new Date().toISOString().slice(0, 10);
  const daily = dailyExpedition(today, d.sites);
  const cc = new Set(d.vault.filter((v) => v.kind === "creature").map((v) => v.refId));
  const ca = new Set(d.vault.filter((v) => v.kind === "artifact").map((v) => v.refId));
  const counts = { PENDING_REVIEW: 0, APPROVED: 0, REJECTED: 0, prescreenRejected: d.prescreenRejected || 0 };
  d.artifacts.forEach((a) => { counts[a.status]++; });
  return {
    service: "cachedrop-ar", revision: d.revision,
    sites: d.sites.map((s) => ({ ...s, creature: generateCreature(s), collected: cc.has(s.buildingAnchorId) })),
    artifacts: d.artifacts.filter((a) => a.status === "APPROVED").map((a) => ({ ...a, collected: ca.has(a.artifactId) })),
    vault: d.vault, moderation: counts,
    daily: daily ? { date: today, buildingAnchorId: daily.site.buildingAnchorId, name: daily.site.name, streak: d.daily.length, completedToday: d.daily.includes(today) } : { date: today, streak: 0 }
  };
}

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { status: res.status, body };
}

async function refresh() {
  try {
    const { status, body } = await api("/api/cachedrop/state");
    if (status === 200 && body && Array.isArray(body.sites)) {
      state.serverBacked = true;
      applyState(body);
      return;
    }
  } catch {}
  state.serverBacked = false;
  applyState(localState());
}

function applyState(body) {
  state.revision = body.revision ?? 0;
  state.sites = body.sites || [];
  state.artifacts = body.artifacts || [];
  state.vault = body.vault || [];
  state.daily = body.daily || null;
  state.moderation = body.moderation || null;
  if (!state.activeAnchor || !state.sites.find((s) => s.buildingAnchorId === state.activeAnchor)) {
    state.activeAnchor = state.sites[0]?.buildingAnchorId ?? null;
  }
  renderAll();
}

async function mutate(path, payload, localFn) {
  if (state.serverBacked) {
    const { status, body } = await api(path, { method: "POST", body: JSON.stringify({ ...payload, expectedRevision: state.revision }) });
    if (status === 409) { await refresh(); return mutate(path, payload, localFn); }
    if (status >= 400 && status !== 422) throw new Error(body?.message || body?.error || "Request failed");
    await refresh();
    return { status, body };
  }
  const d = localDb();
  const out = localFn(d);
  d.revision++;
  localSave(d);
  applyState(localState());
  return out;
}

// ---------- rendering helpers ----------
function ptsAttr(sil) {
  return silhouettePoints(sil).map((p) => `<line x1="0" y1="0" x2="${p.x.toFixed(3)}" y2="${p.y.toFixed(3)}" stroke="#d9e0e6" stroke-opacity="0.14" stroke-width="0.012"/>`).join("");
}
function creatureSvgMarkup(creature, size = 100) {
  const sil = creature.silhouette;
  const pts = silhouettePoints(sil).map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(" ");
  const inner = silhouettePoints({ ...sil, spikes: 0 }).map((p) => `${(p.x * sil.innerRatio).toFixed(3)},${(p.y * sil.innerRatio).toFixed(3)}`).join(" ");
  const eyes = [];
  for (let i = 0; i < sil.eyeCount; i++) {
    const x = (i - (sil.eyeCount - 1) / 2) * 0.26;
    eyes.push(`<circle cx="${x.toFixed(3)}" cy="-0.08" r="0.075" fill="#0b0f13"/><circle cx="${(x + 0.02).toFixed(3)}" cy="-0.1" r="0.03" fill="${creature.tierColor}"/>`);
  }
  const crest = sil.crest === 1 ? `<path d="M-0.3,-0.72 L0,-1.08 L0.3,-0.72" fill="none" stroke="${creature.elementColor}" stroke-width="0.06"/>`
    : sil.crest === 2 ? `<circle cx="0" cy="-0.95" r="0.09" fill="${creature.tierColor}"/>` : "";
  const spokes = ptsAttr(sil);
  return `<g>
    ${spokes}
    <circle r="1.12" fill="none" stroke="${creature.tierColor}" stroke-opacity="0.35" stroke-width="0.02" stroke-dasharray="0.06 0.05"/>
    <polygon points="${pts}" fill="${creature.elementColor}" fill-opacity="0.22" stroke="${creature.elementColor}" stroke-width="0.045" stroke-linejoin="round"/>
    <polygon points="${inner}" fill="#0b0f13" fill-opacity="0.55" stroke="${creature.tierColor}" stroke-width="0.025"/>
    ${crest}${eyes.join("")}
    <text y="0.36" text-anchor="middle" font-size="0.22" font-family="monospace" fill="${creature.elementColor}">${creature.elementGlyph}</text>
  </g>`;
}

function drawCapsuleOrb(ctx, x, y, r, creature, t, shellColor) {
  ctx.save();
  ctx.translate(x, y + Math.sin(t / 700) * r * 0.08);
  // ground shadow / anchor ring on facade plane (perspective ellipse)
  ctx.save();
  ctx.translate(0, r * 1.55);
  ctx.scale(1, 0.32);
  ctx.strokeStyle = "rgba(20,241,149,0.75)";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.arc(0, 0, r * 1.25, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  // beam
  const beam = ctx.createLinearGradient(0, r * 0.6, 0, r * 1.55);
  beam.addColorStop(0, "rgba(20,241,149,0.0)");
  beam.addColorStop(1, "rgba(20,241,149,0.28)");
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(-r * 0.35, r * 0.7); ctx.lineTo(r * 0.35, r * 0.7); ctx.lineTo(r * 1.1, r * 1.55); ctx.lineTo(-r * 1.1, r * 1.55);
  ctx.closePath(); ctx.fill();
  // orbit ring tilted
  ctx.save();
  ctx.rotate(-0.35 + Math.sin(t / 1600) * 0.08);
  ctx.scale(1, 0.36);
  ctx.strokeStyle = creature.tierColor; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, r * 1.35, 0, Math.PI * 2); ctx.stroke();
  const oa = t / 900;
  ctx.fillStyle = "#f5b841";
  ctx.beginPath(); ctx.arc(Math.cos(oa) * r * 1.35, Math.sin(oa) * r * 1.35, 4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // sphere
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
  g.addColorStop(0, "#f4f7f9");
  g.addColorStop(0.25, shellColor || "#f5b841");
  g.addColorStop(0.75, "#6b4e12");
  g.addColorStop(1, "#1a1408");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(11,15,19,0.85)"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.28, 0, 0, Math.PI * 2); ctx.stroke();
  // creature inside window band
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, 0, r * 0.92, r * 0.26, 0, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = "rgba(11,15,19,0.9)"; ctx.fillRect(-r, -r * 0.3, r * 2, r * 0.6);
  ctx.fillStyle = creature.elementColor;
  ctx.font = `${Math.round(r * 0.34)}px monospace`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(creature.elementGlyph, 0, 1);
  ctx.restore();
  ctx.strokeStyle = creature.tierColor; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

// Demo facade: drawn brick/concrete building with perspective.
function drawDemoFacade(ctx, w, h, site, t) {
  const surface = site?.surfaceType || "brick";
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.35);
  sky.addColorStop(0, "#1b2733"); sky.addColorStop(1, "#2c3a45");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
  // distant skyline
  ctx.fillStyle = "#16202a";
  for (let i = 0; i < 9; i++) { const bw = w / 9; const bh = 40 + ((i * 53) % 90); ctx.fillRect(i * bw + 4, h * 0.36 - bh, bw - 8, bh); }
  const wallTop = h * 0.2;
  const base = surface.includes("brick") ? "#5a3a30" : "#4b5158";
  const wg = ctx.createLinearGradient(0, wallTop, 0, h);
  wg.addColorStop(0, base); wg.addColorStop(1, "#1d2024");
  ctx.fillStyle = wg; ctx.fillRect(0, wallTop, w, h - wallTop);
  if (surface.includes("brick")) {
    const bh = Math.max(10, h / 38), bw = bh * 2.6;
    ctx.strokeStyle = "rgba(20,16,14,0.55)"; ctx.lineWidth = 1.2;
    for (let row = 0, y = wallTop; y < h; row++, y += bh) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      const off = row % 2 ? bw / 2 : 0;
      for (let x = -off; x < w; x += bw) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + bh); ctx.stroke(); }
    }
    if (surface.includes("weathered")) {
      ctx.fillStyle = "rgba(200,190,170,0.06)";
      for (let i = 0; i < 40; i++) ctx.fillRect((i * 97) % w, wallTop + ((i * 61) % (h - wallTop)), 30, 8);
    }
  } else {
    ctx.strokeStyle = "rgba(10,12,14,0.45)"; ctx.lineWidth = 2;
    for (let x = 0; x < w; x += w / 5) { ctx.beginPath(); ctx.moveTo(x, wallTop); ctx.lineTo(x, h); ctx.stroke(); }
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    for (let i = 0; i < 120; i++) ctx.fillRect((i * 71) % w, wallTop + ((i * 43) % (h - wallTop)), 2, 2);
  }
  // windows
  const cols = 4, rows = 3;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const ww = w * 0.12, wh = h * 0.15;
    const x = w * 0.08 + c * (w * 0.23), y = wallTop + h * 0.07 + r * (h * 0.22);
    ctx.fillStyle = "#0d1216"; ctx.fillRect(x - 4, y - 4, ww + 8, wh + 8);
    const lit = ((r * 7 + c * 3 + Math.floor(t / 4000)) % 5) === 0;
    const gl = ctx.createLinearGradient(x, y, x + ww, y + wh);
    gl.addColorStop(0, lit ? "#6b5a2c" : "#1d2a33"); gl.addColorStop(1, lit ? "#3a3118" : "#0f171d");
    ctx.fillStyle = gl; ctx.fillRect(x, y, ww, wh);
    ctx.strokeStyle = "rgba(174,184,193,0.35)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + ww / 2, y); ctx.lineTo(x + ww / 2, y + wh); ctx.moveTo(x, y + wh / 2); ctx.lineTo(x + ww, y + wh / 2); ctx.stroke();
  }
  // sidewalk
  ctx.fillStyle = "#23282d"; ctx.fillRect(0, h * 0.9, w, h * 0.1);
  ctx.strokeStyle = "rgba(174,184,193,0.2)"; ctx.beginPath(); ctx.moveTo(0, h * 0.9); ctx.lineTo(w, h * 0.9); ctx.stroke();
  // graffiti tag hint from TagMap
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = "#14f195"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(w * 0.06, h * 0.86); ctx.quadraticCurveTo(w * 0.12, h * 0.76, w * 0.18, h * 0.86); ctx.quadraticCurveTo(w * 0.22, h * 0.8, w * 0.27, h * 0.85); ctx.stroke();
  ctx.restore();
}

const facade = $("facade");
const fctx = facade.getContext("2d");
function activeSite() { return state.sites.find((s) => s.buildingAnchorId === state.activeAnchor) || null; }

function fitCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr)), h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return { w, h };
}

function renderStage(t) {
  const { w, h } = fitCanvas(facade);
  const site = activeSite();
  fctx.clearRect(0, 0, w, h);
  if (state.mode !== "live") {
    if (site?.snapshotUrl) {
      // imported reference snapshot drawn as facade
    }
    drawDemoFacade(fctx, w, h, site, t);
  } else {
    // camera shows through; draw scan grid overlay
    fctx.strokeStyle = "rgba(20,241,149,0.12)"; fctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) { fctx.beginPath(); fctx.moveTo((w * i) / 6, 0); fctx.lineTo((w * i) / 6, h); fctx.stroke(); }
    for (let i = 1; i < 6; i++) { fctx.beginPath(); fctx.moveTo(0, (h * i) / 6); fctx.lineTo(w, (h * i) / 6); fctx.stroke(); }
  }
  if (site) {
    const r = Math.min(w, h) * 0.15;
    drawCapsuleOrb(fctx, w * 0.5, h * 0.44, r, site.creature, t);
    // 3D projected label plate
    const label = `${site.creature.name} · ${site.creature.tier}`;
    fctx.font = `${Math.round(Math.min(w, h) * 0.032)}px monospace`;
    const tw = fctx.measureText(label).width;
    const ly = h * 0.44 + r * 2.05;
    fctx.fillStyle = "rgba(11,15,19,0.82)";
    fctx.fillRect(w * 0.5 - tw / 2 - 10, ly - 14, tw + 20, 24);
    fctx.strokeStyle = site.creature.tierColor; fctx.lineWidth = 1;
    fctx.strokeRect(w * 0.5 - tw / 2 - 10, ly - 14, tw + 20, 24);
    fctx.fillStyle = site.creature.tierColor; fctx.textAlign = "center"; fctx.textBaseline = "middle";
    fctx.fillText(label, w * 0.5, ly - 2);
    // lock brackets around facade plane
    if (state.locked) {
      fctx.strokeStyle = "rgba(245,184,65,0.9)"; fctx.lineWidth = 2;
      const bx = w * 0.18, by = h * 0.2, bw = w * 0.64, bh = h * 0.66, L = 22;
      [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]].forEach(([x, y, sx, sy]) => {
        fctx.beginPath(); fctx.moveTo(x + sx * L, y); fctx.lineTo(x, y); fctx.lineTo(x, y + sy * L); fctx.stroke();
      });
    }
  }
  // sweep line
  const sy = ((t / 18) % (h + 80)) - 40;
  const sg = fctx.createLinearGradient(0, sy - 30, 0, sy);
  sg.addColorStop(0, "rgba(41,151,255,0)"); sg.addColorStop(1, "rgba(41,151,255,0.18)");
  fctx.fillStyle = sg; fctx.fillRect(0, sy - 30, w, 30);
  requestAnimationFrame(renderStage);
}

// ---------- radar ----------
function nearbyItems(radius) {
  const o = state.gps;
  const items = [];
  const byId = new Map(state.sites.map((s) => [s.buildingAnchorId, s]));
  for (const s of state.sites) {
    const d = haversineMeters(o.lat, o.lng, s.lat, s.lng);
    if (d <= radius) items.push({ kind: "creature", id: s.buildingAnchorId, anchor: s.buildingAnchorId, label: s.creature.name, sub: `${s.name} · ${s.creature.tier}`, color: s.creature.tierColor, d, b: bearingDeg(o.lat, o.lng, s.lat, s.lng), collected: s.collected });
  }
  for (const a of state.artifacts) {
    const s = byId.get(a.buildingAnchorId);
    if (!s) continue;
    const d = haversineMeters(o.lat, o.lng, s.lat, s.lng);
    if (d <= radius) items.push({ kind: "artifact", id: a.artifactId, anchor: a.buildingAnchorId, label: a.title, sub: `Geocache by ${a.hiderHandle} · ${s.name}`, color: a.shellColor, d, b: bearingDeg(o.lat, o.lng, s.lat, s.lng), collected: a.collected, artifact: a });
  }
  return items.sort((x, y) => x.d - y.d);
}

function renderRadar() {
  const canvas = $("radar");
  const { w, h } = fitCanvas(canvas);
  const ctx = canvas.getContext("2d");
  const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.44;
  const radius = Number($("radarRange").value) || 1500;
  ctx.fillStyle = "#070b0d"; ctx.fillRect(0, 0, w, h);
  // topo rings
  ctx.strokeStyle = "rgba(20,241,149,0.22)"; ctx.lineWidth = 1;
  for (let i = 1; i <= 4; i++) { ctx.beginPath(); ctx.arc(cx, cy, (R * i) / 4, 0, Math.PI * 2); ctx.stroke(); }
  ctx.strokeStyle = "rgba(41,151,255,0.18)";
  for (let a = 0; a < 360; a += 15) {
    const rad = ((a - 90) * Math.PI) / 180;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(rad) * R * 0.96, cy + Math.sin(rad) * R * 0.96); ctx.lineTo(cx + Math.cos(rad) * R, cy + Math.sin(rad) * R); ctx.stroke();
  }
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate((state.headingDeg * Math.PI) / 180);
  ctx.strokeStyle = "rgba(41,151,255,0.35)";
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -R); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#2997ff"; ctx.font = `${Math.round(w * 0.022)}px monospace`; ctx.textAlign = "center";
  ["N", "E", "S", "W"].forEach((c, i) => { const rad = ((i * 90 - 90) * Math.PI) / 180; ctx.fillText(c, cx + Math.cos(rad) * (R + w * 0.035), cy + Math.sin(rad) * (R + w * 0.035) + 5); });
  const items = nearbyItems(radius);
  const placed = [];
  const blips = items.map((it) => {
    const rr = Math.min(1, it.d / radius) * R;
    const rad = ((it.b - 90) * Math.PI) / 180;
    return { x: cx + Math.cos(rad) * rr, y: cy + Math.sin(rad) * rr };
  });
  for (const it of items) {
    const rr = Math.min(1, it.d / radius) * R;
    const rad = ((it.b - 90) * Math.PI) / 180;
    const x = cx + Math.cos(rad) * rr, y = cy + Math.sin(rad) * rr;
    ctx.fillStyle = it.color;
    if (it.kind === "artifact") {
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.fillRect(-7, -7, 14, 14); ctx.restore();
    } else {
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
    }
    if (it.collected) { ctx.strokeStyle = "#d9e0e6"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2); ctx.stroke(); }
    ctx.font = `${Math.round(w * 0.02)}px monospace`;
    const lw = ctx.measureText(it.label).width;
    const cands = [[16, 4, "left"], [16, -12, "left"], [16, 20, "left"], [-16, 4, "right"], [-16, -12, "right"], [-16, 20, "right"], [0, -18, "center"], [0, 26, "center"]];
    let chosen = null;
    for (const [dx, dy, align] of cands) {
      const ax = x + dx, ay = y + dy;
      const x0 = align === "left" ? ax : align === "right" ? ax - lw : ax - lw / 2;
      const box = { x0, y0: ay - 11, x1: x0 + lw, y1: ay + 4 };
      if (box.x0 < 4 || box.x1 > w - 4) continue;
      const hit = placed.some((b) => !(box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1)) ||
        blips.some((b) => b.x > box.x0 - 9 && b.x < box.x1 + 9 && b.y > box.y0 - 9 && b.y < box.y1 + 9);
      if (!hit) { chosen = { ax, ay, align, box }; break; }
    }
    if (!chosen) { const ax = x + 16; chosen = { ax, ay: y + 4, align: "left", box: { x0: ax, y0: y - 7, x1: ax + lw, y1: y + 8 } }; }
    placed.push(chosen.box);
    ctx.fillStyle = "#d9e0e6"; ctx.textAlign = chosen.align;
    ctx.fillText(it.label, chosen.ax, chosen.ay);
  }
  // player
  ctx.fillStyle = "#14f195"; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#8593a0"; ctx.font = `${Math.round(w * 0.02)}px monospace`; ctx.textAlign = "left";
  ctx.fillText(`RANGE ${radius >= 1000 ? radius / 1000 + " km" : radius + " m"} · ${items.length} CONTACTS`, 12, h - 12);

  const list = $("contactList");
  list.innerHTML = "";
  for (const it of items) {
    const li = document.createElement("li");
    li.innerHTML = `<i class="dot ${it.kind}"></i><span>${escapeHtml(it.label)}<small>${escapeHtml(it.sub)} · ${Math.round(it.b)}° ${cardinal(it.b)}</small></span><span>${formatDist(it.d)}</span>`;
    const btn = document.createElement("button");
    btn.className = "btn" + (it.collected ? "" : " gold");
    btn.type = "button";
    btn.textContent = it.collected ? "IN VAULT" : "COLLECT";
    btn.disabled = Boolean(it.collected);
    btn.addEventListener("click", () => collect(it.kind, it.id));
    li.appendChild(btn);
    list.appendChild(li);
  }
  $("radarCount").textContent = `${items.length} CONTACTS`;
}
function formatDist(m) { return m >= 1000 ? (m / 1000).toFixed(2) + " km" : Math.round(m) + " m"; }
function escapeHtml(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

// ---------- panels ----------
function renderCreature() {
  const site = activeSite();
  if (!site) return;
  const c = site.creature;
  $("creatureSvg").innerHTML = creatureSvgMarkup(c);
  $("crName").textContent = c.name;
  $("crTier").textContent = c.tier;
  $("crTier").style.color = c.tierColor;
  $("crElem").textContent = `${c.elementGlyph} ${c.elementName.toUpperCase()} ELEMENT`;
  $("crElem").style.color = c.elementColor;
  $("crArch").textContent = `ARCHETYPE · ${c.archetypeName.toUpperCase()}`;
  $("crTrait").textContent = c.trait;
  $("crSpecies").textContent = c.speciesId;
  $("crKey").textContent = c.siteKey;
  $("crStats").textContent = `SHELL ${c.stats.shell} · RES ${c.stats.resonance} · DRIFT ${c.stats.drift}`;
  $("siteName").textContent = site.name;
  $("siteAddr").textContent = `${site.district} · ${site.addressBlock} · ${site.lat.toFixed(4)}, ${site.lng.toFixed(4)} · AZ ${Math.round(site.headingDeg)}°`;
  $("siteSource").textContent = (site.source || "").includes("scan-bundle") ? "TAGMAP BUNDLE" : (site.source || "").includes("live") ? "LIVE SCAN" : "TAGMAP ANCHOR";
  $("collectBtn").textContent = site.collected ? "CAPSULE IN VAULT" : "COLLECT CAPSULE";
  $("collectBtn").disabled = Boolean(site.collected);
  const picker = $("sitePicker");
  picker.innerHTML = "";
  for (const s of state.sites) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip" + (s.buildingAnchorId === state.activeAnchor ? " active" : "");
    b.textContent = s.buildingAnchorId;
    b.addEventListener("click", () => { state.activeAnchor = s.buildingAnchorId; state.locked = true; audio.play("hardware-click"); renderAll(); });
    picker.appendChild(b);
  }
  $("hudAnchor").textContent = "ANCHOR " + site.buildingAnchorId;
  $("telAnchor").textContent = site.buildingAnchorId;
  $("hudLock").textContent = state.locked ? "FACADE LOCKED" : "LOCKING…";
  $("hudLock").parentElement.classList.toggle("locked", state.locked);
}

function renderTelemetry() {
  const g = state.gps;
  const txt = `${g.lat.toFixed(5)}, ${g.lng.toFixed(5)} (±${Math.round(g.accuracy || 0)}m)`;
  $("telGps").textContent = txt;
  $("hudGps").textContent = "GPS " + txt;
  const hd = `${Math.round(state.headingDeg)}° ${cardinal(state.headingDeg)}`;
  $("telHdg").textContent = hd;
  $("telRev").textContent = String(state.revision);
  $("hudMode").textContent = state.mode === "live" ? "LIVE CAMERA" : "DEMO FACADE";
}

function renderDaily() {
  const d = state.daily;
  if (!d) return;
  $("dailyDate").textContent = d.date;
  $("dailyTarget").textContent = d.buildingAnchorId ? `Target: ${d.name} (${d.buildingAnchorId})` : "No sites yet";
  $("streakVal").textContent = String(d.streak ?? 0);
  $("dailyDone").textContent = d.completedToday ? "COMPLETE" : "OPEN";
  const sd = $("stripDaily");
  if (sd) { sd.textContent = d.name ? d.name.toUpperCase() : "—"; $("stripStreak").textContent = String(d.streak ?? 0); }
}

function renderVault() {
  const grid = $("vaultGrid");
  grid.innerHTML = "";
  const collected = state.sites.filter((s) => s.collected).length;
  $("vaultCount").textContent = String(state.vault.length);
  $("vaultSummary").textContent = `${collected}/${state.sites.length} site-native capsules · ${state.vault.filter((v) => v.kind === "artifact").length} geocache artifacts recovered`;
  const bars = $("tierBars");
  bars.innerHTML = "";
  for (const t of TIERS) {
    const n = state.sites.filter((s) => s.collected && s.creature.tier === t).length;
    const span = document.createElement("span");
    span.style.color = TIER_META[t].color;
    span.textContent = `${t} ${n}`;
    bars.appendChild(span);
  }
  for (const s of state.sites) {
    const div = document.createElement("div");
    div.className = "vault-item" + (s.collected ? "" : " locked");
    div.innerHTML = `<svg viewBox="-1.2 -1.2 2.4 2.4">${s.collected ? creatureSvgMarkup(s.creature) : '<circle r="0.8" fill="none" stroke="#46535e" stroke-dasharray="0.08 0.06" stroke-width="0.03"/><text text-anchor="middle" y="0.12" font-size="0.5" fill="#46535e" font-family="monospace">?</text>'}</svg>
      <h4>${s.collected ? escapeHtml(s.creature.name) : "UNDISCOVERED"}</h4>
      <p>${escapeHtml(s.name)}</p>
      <p class="tier" style="color:${s.creature.tierColor}">${s.collected ? s.creature.tier : "COLLECT TO LOG"}</p>`;
    grid.appendChild(div);
  }
  for (const a of state.artifacts.filter((x) => x.collected)) {
    const div = document.createElement("div");
    div.className = "vault-item";
    div.innerHTML = `${capsuleSvg(a.shellColor, a.sigil, 110)}<h4>${escapeHtml(a.title)}</h4><p>by ${escapeHtml(a.hiderHandle)}</p><p class="tier" style="color:${a.shellColor}">GEOCACHE ARTIFACT</p>`;
    grid.appendChild(div);
  }
}

const SIGIL_PATHS = {
  anchor: "M12 3v16M6 11a6 6 0 0 0 12 0M9 6h6",
  compass: "M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z",
  peak: "M3 19l6-10 4 6 3-4 5 8z",
  wave: "M2 14c3-4 6-4 9 0s6 4 9 0M2 9c3-4 6-4 9 0s6 4 9 0",
  star: "M12 2l2.5 7H22l-6 4.5 2.3 7L12 16l-6.3 4.5L8 13.5 2 9h7.5z",
  spiral: "M12 12a2 2 0 1 1 2 2 4 4 0 1 1-4-4 6 6 0 1 1 6 6",
  key: "M8 14a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM11 11l9 0M17 11v3M20 11v3",
  eye: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"
};
function sigilSvg(sigil, size = 36, color = "#d9e0e6") {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${SIGIL_PATHS[sigil] || SIGIL_PATHS.compass}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
}
function capsuleSvg(color, sigil, size = 60) {
  return `<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="${color}" fill-opacity="0.85" stroke="#0b0f13" stroke-width="2"/><path d="M6 32h52" stroke="#0b0f13" stroke-width="3"/><g transform="translate(20 8) scale(1)">${sigilSvg(sigil, 24, "#0b0f13")}</g><circle cx="32" cy="32" r="5" fill="#0b0f13" stroke="${color}" stroke-width="2"/></svg>`;
}

function renderHideForm() {
  const sel = $("hideSite");
  const prev = sel.value;
  sel.innerHTML = state.sites.map((s) => `<option value="${escapeHtml(s.buildingAnchorId)}">${escapeHtml(s.name)} · ${escapeHtml(s.buildingAnchorId)}</option>`).join("");
  if (prev && state.sites.find((s) => s.buildingAnchorId === prev)) sel.value = prev;
  else if (state.activeAnchor) sel.value = state.activeAnchor;
  const sp = $("sigilPicker");
  if (!sp.childElementCount) {
    for (const g of SIGIL_GLYPHS) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "sigil-btn" + (g === state.sigil ? " active" : ""); b.dataset.sigil = g;
      b.setAttribute("aria-label", "Sigil " + g);
      b.innerHTML = sigilSvg(g, 32);
      b.addEventListener("click", () => { state.sigil = g; audio.play("hardware-click"); updateDropPreview(); });
      sp.appendChild(b);
    }
    const sh = $("shellPicker");
    for (const c of SHELL_COLORS) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "shell-btn" + (c === state.shell ? " active" : ""); b.dataset.color = c; b.style.background = c;
      b.setAttribute("aria-label", "Shell " + c);
      b.addEventListener("click", () => { state.shell = c; audio.play("hardware-click"); updateDropPreview(); });
      sh.appendChild(b);
    }
  }
  updateDropPreview();
}
function updateDropPreview() {
  document.querySelectorAll(".sigil-btn").forEach((b) => b.classList.toggle("active", b.dataset.sigil === state.sigil));
  document.querySelectorAll(".shell-btn").forEach((b) => b.classList.toggle("active", b.dataset.color === state.shell));
  $("dropPreview").innerHTML = `${capsuleSvg(state.shell, state.sigil, 64)}<div><b style="font-family:var(--mono)">${escapeHtml($("hideTitle").value || "Untitled capsule")}</b><br><small class="muted">${escapeHtml($("hideLore").value || "Lore preview")}</small></div>`;
}

async function loadModeration() {
  if (state.serverBacked) {
    const { status, body } = await api("/api/cachedrop/moderation");
    if (status === 200 && body && Array.isArray(body.artifacts)) { state.queue = body.artifacts; state.moderation = body.counts; }
  } else {
    state.queue = localDb().artifacts;
  }
  renderModeration();
}
function renderModeration() {
  const counts = state.moderation || { PENDING_REVIEW: 0, APPROVED: 0, REJECTED: 0 };
  $("modCount").textContent = String(counts.PENDING_REVIEW || 0);
  $("modCounts").innerHTML = `<span style="color:var(--fk-gold)">PENDING ${counts.PENDING_REVIEW || 0}</span><span style="color:var(--fk-accent)">APPROVED ${counts.APPROVED || 0}</span><span style="color:var(--fk-danger)">REJECTED ${counts.REJECTED || 0}</span><span>PRE-SCREEN BLOCKED ${counts.prescreenRejected || 0}</span>`;
  const list = $("modList");
  list.innerHTML = "";
  const order = { PENDING_REVIEW: 0, APPROVED: 1, REJECTED: 2 };
  const rows = [...state.queue].sort((a, b) => order[a.status] - order[b.status]);
  if (!rows.length) list.innerHTML = '<p class="muted">No drops submitted yet.</p>';
  for (const a of rows) {
    const div = document.createElement("div");
    div.className = "mod-item";
    div.innerHTML = `<div>${capsuleSvg(a.shellColor, a.sigil, 56)}</div><div><h4>${escapeHtml(a.title)} <span class="badge ${a.status}">${a.status.replace("_", " ")}</span></h4><p>${escapeHtml(a.lore)}</p><small>${escapeHtml(a.buildingAnchorId)} · by ${escapeHtml(a.hiderHandle)} · pre-screen clean</small></div>`;
    const actions = document.createElement("div");
    actions.className = "mod-actions";
    if (a.status !== "APPROVED") {
      const ok = document.createElement("button"); ok.className = "btn primary"; ok.type = "button"; ok.textContent = "APPROVE";
      ok.addEventListener("click", () => review(a.artifactId, "approve"));
      actions.appendChild(ok);
    }
    if (a.status !== "REJECTED") {
      const no = document.createElement("button"); no.className = "btn danger"; no.type = "button"; no.textContent = "REJECT";
      no.addEventListener("click", () => review(a.artifactId, "reject"));
      actions.appendChild(no);
    }
    div.appendChild(actions);
    list.appendChild(div);
  }
}

function renderAll() {
  renderCreature();
  renderTelemetry();
  renderDaily();
  renderVault();
  renderRadar();
  renderHideForm();
  loadModeration();
}

// ---------- actions ----------
let toastTimer;
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
}
function setStatus(msg, kind = "") { const s = $("scanStatus"); s.textContent = msg; s.className = "status " + kind; }

async function collect(kind, refId) {
  try {
    const out = await mutate("/api/cachedrop/collect", { kind, refId }, (d) => {
      if (!d.vault.find((v) => v.kind === kind && v.refId === refId)) {
        const anchor = kind === "creature" ? refId : d.artifacts.find((a) => a.artifactId === refId)?.buildingAnchorId;
        d.vault.push({ entryId: "v" + Date.now(), kind, refId, buildingAnchorId: anchor, collectedAt: new Date().toISOString() });
        if (kind === "creature") {
          const today = new Date().toISOString().slice(0, 10);
          const daily = dailyExpedition(today, d.sites);
          if (daily && daily.site.buildingAnchorId === refId && !d.daily.includes(today)) d.daily.push(today);
        }
      }
      return { status: 200, body: { ok: true } };
    });
    audio.play("synth-chime");
    toast(out.body?.dailyCompleted ? "CAPSULE SECURED · DAILY EXPEDITION COMPLETE" : "CAPSULE SECURED IN VAULT");
  } catch (err) { toast("COLLECT FAILED: " + err.message); }
}

async function importBundleFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const bundle = JSON.parse(text);
    const site = parseScanBundle(bundle);
    await mutate("/api/cachedrop/import", { bundle }, (d) => {
      const i = d.sites.findIndex((s) => s.buildingAnchorId === site.buildingAnchorId);
      const rec = { ...site, source: "tagmap-ar-scan-bundle/v1" };
      delete rec.referenceSnapshot;
      if (i >= 0) d.sites[i] = rec; else d.sites.push(rec);
      return { status: 200 };
    });
    state.activeAnchor = site.buildingAnchorId;
    state.locked = true;
    renderAll();
    const c = generateCreature(site);
    audio.play("synth-chime");
    setStatus(`IMPORTED TAGMAP AR BUNDLE ${site.buildingAnchorId} → ${c.name} (${c.tier})`, "ok");
    toast(`TAGMAP SCAN LINKED: ${site.name}`);
  } catch (err) {
    setStatus("IMPORT FAILED: " + err.message, "err");
  }
}

async function startLive() {
  audio.unlock();
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera API unavailable");
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    state.stream = stream;
    const v = $("cam"); v.srcObject = stream; await v.play().catch(() => {});
    state.mode = "live";
    setStatus("Live rear camera active. Hold steady on a building facade.", "ok");
  } catch (err) {
    state.mode = "demo";
    setStatus("Camera unavailable (" + err.message + "). Desktop demo facade active.", "");
  }
  if (navigator.geolocation) {
    navigator.geolocation.watchPosition((pos) => {
      state.gps = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
      if (Number.isFinite(pos.coords.heading) && pos.coords.heading !== null) state.headingDeg = pos.coords.heading;
      renderTelemetry(); renderRadar();
    }, () => {}, { enableHighAccuracy: true, maximumAge: 2000 });
  }
  renderTelemetry();
}

async function enableCompass() {
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      const p = await DeviceOrientationEvent.requestPermission();
      if (p !== "granted") { toast("COMPASS PERMISSION DENIED"); return; }
    }
    window.addEventListener("deviceorientation", (e) => {
      const h = Number.isFinite(e.webkitCompassHeading) ? e.webkitCompassHeading : (e.alpha !== null ? 360 - e.alpha : null);
      if (h !== null) { state.headingDeg = normalizeHeading(h); renderTelemetry(); }
    }, true);
    toast("COMPASS ENABLED");
  } catch (err) { toast("COMPASS UNAVAILABLE"); }
}

async function lockLiveScan() {
  if (state.mode !== "live") return;
  const anchor = generateBuildingAnchorId(state.gps.lat, state.gps.lng, state.headingDeg);
  if (state.sites.find((s) => s.buildingAnchorId === anchor)) { state.activeAnchor = anchor; state.locked = true; renderAll(); return; }
  await mutate("/api/cachedrop/scan", { lat: state.gps.lat, lng: state.gps.lng, headingDeg: state.headingDeg, buildingAnchorId: anchor }, (d) => {
    d.sites.push({ buildingAnchorId: anchor, lat: state.gps.lat, lng: state.gps.lng, headingDeg: state.headingDeg, name: "Live Scan " + anchor, district: "Live Field Scan", addressBlock: "GPS field scan", surfaceType: "concrete", scanMode: "live-camera-gps", source: "cachedrop-live-scan" });
    return { status: 200 };
  });
  state.activeAnchor = anchor; state.locked = true; renderAll();
}

// ---------- wiring ----------
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => { t.classList.toggle("active", t === tab); t.setAttribute("aria-selected", String(t === tab)); });
    document.querySelectorAll(".panel-view").forEach((v) => v.classList.toggle("active", v.id === "view-" + tab.dataset.tab));
    audio.play("hardware-click");
    if (tab.dataset.tab === "radar") renderRadar();
    if (tab.dataset.tab === "mod") loadModeration();
  });
});
$("startCamBtn").addEventListener("click", startLive);
$("compassBtn").addEventListener("click", enableCompass);
$("collectBtn").addEventListener("click", () => { const s = activeSite(); if (s) collect("creature", s.buildingAnchorId); });
$("stage").addEventListener("pointerdown", () => { lockLiveScan(); });
$("importFile").addEventListener("change", (e) => importBundleFile(e.target.files[0]));
$("importFileRadar").addEventListener("change", (e) => importBundleFile(e.target.files[0]));
$("radarRange").addEventListener("change", renderRadar);
$("muteBtn").addEventListener("click", () => { const m = audio.toggleMute(); $("muteBtn").textContent = m ? "SND OFF" : "SND ON"; });
$("muteBtn").textContent = audio.isMuted() ? "SND OFF" : "SND ON";
$("hideTitle").addEventListener("input", updateDropPreview);
$("hideLore").addEventListener("input", updateDropPreview);

$("hideForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    buildingAnchorId: $("hideSite").value,
    title: $("hideTitle").value,
    lore: $("hideLore").value,
    sigil: state.sigil,
    shellColor: state.shell,
    hiderHandle: $("hideHandle").value
  };
  const v = validateArtifactInput(payload);
  const st = $("hideStatus");
  if (!v.ok) {
    st.textContent = "PRE-SCREEN REJECTED: " + [...v.errors, ...v.flags].map((f) => f.message).join(" ");
    st.className = "status err";
    audio.play("alarm-buzz");
    return;
  }
  try {
    const out = await mutate("/api/cachedrop/artifacts", payload, (d) => {
      d.artifacts.push({ artifactId: "art-" + Date.now().toString(36), ...v.clean, status: "PENDING_REVIEW" });
      return { status: 201, body: { ok: true } };
    });
    if (out.status === 422) {
      st.textContent = "PRE-SCREEN REJECTED: " + (out.body?.flags || []).map((f) => f.message).join(" ");
      st.className = "status err";
      return;
    }
    st.textContent = "SEALED · PENDING_REVIEW in the moderator queue.";
    st.className = "status ok";
    $("hideTitle").value = ""; $("hideLore").value = "";
    updateDropPreview();
    audio.play("synth-chime");
  } catch (err) {
    st.textContent = "SUBMIT FAILED: " + err.message; st.className = "status err";
  }
});

async function review(id, decision) {
  try {
    await mutate("/api/cachedrop/moderation/" + encodeURIComponent(id), { decision }, (d) => {
      const a = d.artifacts.find((x) => x.artifactId === id);
      if (a) a.status = decision === "approve" ? "APPROVED" : "REJECTED";
      return { status: 200 };
    });
    audio.play(decision === "approve" ? "synth-chime" : "hardware-click");
    toast(decision === "approve" ? "APPROVED · NOW ON NEARBY RADAR" : "REJECTED · HIDDEN FROM RADAR");
    loadModeration();
  } catch (err) { toast("REVIEW FAILED: " + err.message); }
}

$("shareBtn").addEventListener("click", async () => {
  const collected = state.sites.filter((s) => s.collected);
  const rows = TIERS.map((t) => {
    const total = state.sites.filter((s) => s.creature.tier === t).length;
    const got = collected.filter((s) => s.creature.tier === t).length;
    return `${t.padEnd(15, " ")} ${"▰".repeat(got)}${"▱".repeat(Math.max(0, total - got))}`;
  });
  const card = formatShareCard({
    title: "CacheDrop AR", mode: "DAILY EXPEDITION", dateStr: state.daily?.date,
    score: state.vault.length, stars: Math.min(3, collected.length), streak: state.daily?.streak || 0,
    gridRows: rows, tag: "#CacheDropAR"
  });
  try { await navigator.clipboard.writeText(card); toast("SHARE CARD COPIED"); } catch { toast(card.split("\n")[0]); }
});

window.__CACHEDROP__ = {
  state,
  importBundle: async (bundle) => {
    const site = parseScanBundle(bundle);
    await mutate("/api/cachedrop/import", { bundle }, (d) => { d.sites.push({ ...site, source: "tagmap-ar-scan-bundle/v1" }); return {}; });
    state.activeAnchor = site.buildingAnchorId; renderAll();
    return site;
  },
  showTab: (name) => document.querySelector(`.tab[data-tab="${name}"]`)?.click(),
  creatureFor: (site) => generateCreature(site)
};
window.__FORGE_SMOKE__ = () => ({ ok: state.sites.length > 0, sites: state.sites.length, mode: state.mode });

setTimeout(() => { state.locked = true; renderCreature(); }, 900);
refresh();
requestAnimationFrame(renderStage);
window.addEventListener("resize", () => renderRadar());

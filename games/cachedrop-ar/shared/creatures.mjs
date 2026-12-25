// CacheDrop AR — isomorphic deterministic site-native Capsule Creature generator.
// Runs unchanged in Node (server/tests) and the browser (static PublishKit build).
// NOTHING here is random: the same (buildingAnchorId, quantizedLat, quantizedLng, headingBucket)
// always yields the exact same site-native species, for every player.

export const SCAN_BUNDLE_FORMAT = "tagmap-ar-scan-bundle/v1";
export const TIERS = ["COMMON", "UNCOMMON", "RARE", "MYTHIC", "LANDMARK 1-OF-1"];
export const HEADING_BUCKET_DEG = 15;

// Exact TagMap AR anchor-id algorithm (tagmap-ar/src/domain.mjs generateBuildingAnchorId).
export function generateBuildingAnchorId(lat, lng, headingDeg = 0) {
  const inDallas = lat >= 32.5 && lat <= 33.2 && lng >= -97.5 && lng <= -96.4;
  const prefix = inDallas ? "ANC-DAL" : "ANC-GPS";
  const latCode = Math.abs(Math.round(lat * 1000)).toString().padStart(5, "0");
  const lngCode = Math.abs(Math.round(lng * 1000)).toString().padStart(5, "0");
  const hdgCode = Math.round(((headingDeg % 360) + 360) % 360).toString().padStart(3, "0");
  return `${prefix}-${latCode}-${lngCode}-H${hdgCode}`;
}

export function normalizeHeading(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  return ((n % 360) + 360) % 360;
}

// ~11 m grid (4 decimals) so GPS jitter around one facade keeps the same species.
export function quantizeCoord(v) {
  return Math.round(Number(v) * 10000) / 10000;
}

export function headingBucket(headingDeg) {
  return Math.floor(normalizeHeading(headingDeg) / HEADING_BUCKET_DEG) % (360 / HEADING_BUCKET_DEG);
}

// FNV-1a 32-bit + avalanche finalizer (stable across JS engines).
export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function stream(seedStr) {
  let s = fnv1a(seedStr) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

export const ELEMENTS = [
  { id: "basalt", name: "Basalt", color: "#9aa3ad", glyph: "▲" },
  { id: "ember", name: "Ember", color: "#ff7a3d", glyph: "◆" },
  { id: "tide", name: "Tide", color: "#2997ff", glyph: "≈" },
  { id: "verdant", name: "Verdant", color: "#14f195", glyph: "✦" },
  { id: "brass", name: "Brass", color: "#f5b841", glyph: "⬢" },
  { id: "frost", name: "Frost", color: "#cfe8f5", glyph: "✳" },
  { id: "signal", name: "Signal", color: "#ff4f6d", glyph: "◉" },
  { id: "loam", name: "Loam", color: "#b08a5a", glyph: "■" }
];

export const ARCHETYPES = [
  { id: "warden", name: "Warden", trait: "Guards the facade it was born on." },
  { id: "scout", name: "Scout", trait: "Maps sightlines between nearby anchors." },
  { id: "mason", name: "Mason", trait: "Shaped by the brick and mortar around it." },
  { id: "echo", name: "Echo", trait: "Repeats the street noise of its block." },
  { id: "drifter", name: "Drifter", trait: "Rides the wind along the building edge." },
  { id: "sentinel", name: "Sentinel", trait: "Watches the compass bearing of its wall." },
  { id: "forager", name: "Forager", trait: "Collects dropped sigils from hidden caches." },
  { id: "oracle", name: "Oracle", trait: "Reads the survey marks left by scanners." }
];

const NAME_A = ["Kor", "Vel", "Ash", "Mor", "Tal", "Bry", "Ond", "Ser", "Dun", "Hal", "Riv", "Quen", "Zor", "Elm", "Pyr", "Gal"];
const NAME_B = ["a", "o", "i", "e", "u", "ae", "ia", "ou"];
const NAME_C = ["drix", "mar", "lith", "vane", "rok", "wyn", "dell", "thorn", "kast", "mire", "spire", "holt", "garn", "wick", "lox", "fen"];

export const TIER_META = {
  "COMMON": { rank: 1, color: "#9aa3ad", xp: 10 },
  "UNCOMMON": { rank: 2, color: "#14f195", xp: 25 },
  "RARE": { rank: 3, color: "#2997ff", xp: 60 },
  "MYTHIC": { rank: 4, color: "#f5b841", xp: 150 },
  "LANDMARK 1-OF-1": { rank: 5, color: "#ff7a3d", xp: 400 }
};

export function tierFromRoll(roll) {
  // roll in [0, 1). Fixed thresholds: 55% / 25% / 13% / 6% / 1%.
  if (roll < 0.55) return "COMMON";
  if (roll < 0.80) return "UNCOMMON";
  if (roll < 0.93) return "RARE";
  if (roll < 0.99) return "MYTHIC";
  return "LANDMARK 1-OF-1";
}

export function siteKey({ buildingAnchorId, lat, lng, headingDeg }) {
  const qLat = quantizeCoord(lat);
  const qLng = quantizeCoord(lng);
  const bucket = headingBucket(headingDeg);
  return {
    buildingAnchorId: String(buildingAnchorId),
    quantizedLat: qLat,
    quantizedLng: qLng,
    headingBucket: bucket,
    key: `${buildingAnchorId}|${qLat.toFixed(4)}|${qLng.toFixed(4)}|B${bucket}`
  };
}

export function generateCreature(site) {
  const sk = siteKey(site);
  const seed = fnv1a(sk.key);
  const rnd = stream(sk.key + "#traits");
  const pick = (arr) => arr[Math.floor(rnd() * arr.length) % arr.length];

  const element = pick(ELEMENTS);
  const archetype = pick(ARCHETYPES);
  const name = pick(NAME_A) + pick(NAME_B) + pick(NAME_C);
  const tierRoll = stream(sk.key + "#tier")();
  const tier = tierFromRoll(tierRoll);

  // Geometric silhouette parameters (drawn as SVG/canvas polygons client-side).
  const sides = 3 + Math.floor(rnd() * 6); // 3..8
  const spikes = Math.floor(rnd() * 5); // 0..4
  const innerRatio = 0.35 + rnd() * 0.4;
  const lobes = 1 + Math.floor(rnd() * 4);
  const eyeCount = 1 + Math.floor(rnd() * 3);
  const rotationDeg = Math.round(rnd() * 360);
  const crest = Math.floor(rnd() * 3);
  const symmetry = rnd() < 0.7 ? "radial" : "bilateral";

  const stats = {
    shell: 20 + Math.floor(rnd() * 80),
    resonance: 20 + Math.floor(rnd() * 80),
    drift: 20 + Math.floor(rnd() * 80)
  };

  return {
    speciesId: "SPC-" + seed.toString(16).padStart(8, "0").toUpperCase(),
    seed,
    siteKey: sk.key,
    quantizedLat: sk.quantizedLat,
    quantizedLng: sk.quantizedLng,
    headingBucket: sk.headingBucket,
    name: name.toUpperCase(),
    element: element.id,
    elementName: element.name,
    elementColor: element.color,
    elementGlyph: element.glyph,
    archetype: archetype.id,
    archetypeName: archetype.name,
    trait: archetype.trait,
    tier,
    tierRank: TIER_META[tier].rank,
    tierColor: TIER_META[tier].color,
    xp: TIER_META[tier].xp,
    silhouette: { sides, spikes, innerRatio: Math.round(innerRatio * 1000) / 1000, lobes, eyeCount, rotationDeg, crest, symmetry },
    stats
  };
}

// Silhouette outline: a crisp faceted polygon (straight edges) whose vertex radii are driven by
// the deterministic silhouette genes, so each species reads as a distinct geometric sigil-creature.
export function silhouettePoints(sil) {
  const verts = Math.max(6, sil.sides * 2 + sil.spikes * 2);
  const pts = [];
  const rot = (sil.rotationDeg * Math.PI) / 180 - Math.PI / 2;
  for (let i = 0; i < verts; i++) {
    const a = (i / verts) * Math.PI * 2;
    let r = 0.72;
    // facet rhythm from side count
    r += (i % 2 === 0 ? 0.1 : -0.08) * (sil.sides % 2 === 0 ? 1 : 0.6);
    // lobes
    r += 0.1 * Math.cos(a * sil.lobes);
    // spikes on every k-th vertex
    if (sil.spikes > 0 && i % Math.max(1, Math.round(verts / (sil.spikes * 2))) === 0) r += 0.26;
    if (sil.symmetry === "bilateral") {
      // mirror left/right: use |cos| so both halves match
      r += 0.06 * Math.abs(Math.cos(a));
    }
    let x = Math.cos(a + rot) * r;
    const y = Math.sin(a + rot) * r;
    if (sil.symmetry === "bilateral") {
      // snap mirrored pairs by computing from angle relative to vertical axis
    }
    pts.push({ x, y });
  }
  if (sil.symmetry === "bilateral") {
    // enforce exact mirror symmetry across the vertical axis
    for (let i = 0; i < pts.length; i++) {
      const m = pts.findIndex((q) => Math.abs(q.y - pts[i].y) < 1e-6 && Math.sign(q.x) === -Math.sign(pts[i].x) && Math.abs(Math.abs(q.x) - Math.abs(pts[i].x)) > 1e-6);
      if (m >= 0) {
        const avg = (Math.abs(pts[i].x) + Math.abs(pts[m].x)) / 2;
        pts[i].x = Math.sign(pts[i].x) * avg;
      }
    }
  }
  return pts;
}

export class BundleError extends Error {
  constructor(message) {
    super(message);
    this.name = "BundleError";
    this.statusCode = 400;
  }
}

const ANCHOR_RE = /^[A-Za-z0-9_\-]{4,48}$/;

// Validates a TagMap AR tagmap-ar-scan-bundle/v1 export and normalizes it into a CacheDrop site.
export function parseScanBundle(bundle) {
  if (typeof bundle === "string") {
    try { bundle = JSON.parse(bundle); } catch { throw new BundleError("Scan bundle is not valid JSON"); }
  }
  if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) {
    throw new BundleError("Scan bundle must be a JSON object");
  }
  if (bundle.format !== SCAN_BUNDLE_FORMAT) {
    throw new BundleError(`Unsupported bundle format: expected ${SCAN_BUNDLE_FORMAT}`);
  }
  const geo = bundle.geoAnchor;
  if (!geo || typeof geo !== "object") throw new BundleError("Scan bundle is missing geoAnchor");
  const lat = Number(geo.lat);
  const lng = Number(geo.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new BundleError("geoAnchor lat/lng must be valid GPS coordinates");
  }
  let headingDeg = geo.headingDeg === undefined || geo.headingDeg === null ? 0 : Number(geo.headingDeg);
  if (!Number.isFinite(headingDeg)) throw new BundleError("geoAnchor headingDeg must be a number");
  headingDeg = Math.round(normalizeHeading(headingDeg) * 10) / 10;
  let buildingAnchorId = typeof bundle.buildingAnchorId === "string" ? bundle.buildingAnchorId.trim() : "";
  if (!ANCHOR_RE.test(buildingAnchorId)) buildingAnchorId = generateBuildingAnchorId(lat, lng, headingDeg);
  const wall = bundle.wall && typeof bundle.wall === "object" ? bundle.wall : {};
  const clean = (v, max, fallback) => {
    const s = typeof v === "string" ? v.trim().slice(0, max) : "";
    return s || fallback;
  };
  const snapshot = typeof bundle.referenceSnapshot === "string" &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(bundle.referenceSnapshot) &&
    bundle.referenceSnapshot.length <= 300_000 ? bundle.referenceSnapshot : null;
  return {
    buildingAnchorId,
    lat: Math.round(lat * 1e5) / 1e5,
    lng: Math.round(lng * 1e5) / 1e5,
    headingDeg,
    name: clean(wall.name, 64, buildingAnchorId),
    district: clean(wall.district, 40, "Field Scan"),
    addressBlock: clean(wall.addressBlock, 72, `GPS ${lat.toFixed(4)}, ${lng.toFixed(4)}`),
    surfaceType: clean(geo.surfaceType, 24, "concrete"),
    scanMode: clean(geo.scanMode, 24, "live-camera-gps"),
    meshQuality: Number.isFinite(Number(geo.meshQuality)) ? Math.round(Number(geo.meshQuality)) : null,
    meshHash: typeof geo.meshHash === "string" ? geo.meshHash.slice(0, 32) : null,
    widthMeters: Number.isFinite(Number(geo.widthMeters)) ? Number(geo.widthMeters) : null,
    heightMeters: Number.isFinite(Number(geo.heightMeters)) ? Number(geo.heightMeters) : null,
    wallId: clean(wall.wallId, 64, null),
    layerCount: Array.isArray(bundle.layers) ? bundle.layers.length : 0,
    objectCount: Array.isArray(bundle.objects) ? bundle.objects.length : 0,
    referenceSnapshot: snapshot,
    sourceFormat: SCAN_BUNDLE_FORMAT
  };
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function bearingDeg(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

export function cardinal(deg) {
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(normalizeHeading(deg) / 45) % 8];
}

// UTC Daily Expedition: deterministic pick of one known site per UTC date.
export function dailyExpedition(dateStr, sites) {
  if (!sites || sites.length === 0) return null;
  const sorted = [...sites].sort((a, b) => a.buildingAnchorId.localeCompare(b.buildingAnchorId));
  const idx = fnv1a("cachedrop-daily|" + dateStr) % sorted.length;
  return { date: dateStr, site: sorted[idx] };
}

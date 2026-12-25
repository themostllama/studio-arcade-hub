// ChromaShift — isomorphic environmental-color puzzle-platformer engine.
// Runs identically in Node (solver / server verification) and the browser (gameplay).
// Tile units; fixed 120 Hz physics. Every color changes physics:
//   coral    -> super-bounce spring surfaces
//   cobalt   -> frictionless ice-slide; phase bridges become solid
//   marigold -> energizes electric gates & moving lifts
//   emerald  -> climbable vine walls; absorbs hazard spikes

export const COLORS = ["coral", "cobalt", "marigold", "emerald"];
export const PALETTE = {
  chalk: "#f4f0e8",
  coral: "#ff4f5e",
  cobalt: "#2589ff",
  marigold: "#ffb703",
  emerald: "#10d97d"
};
export const COLOR_INFO = {
  coral: { name: "Coral", key: "1", effect: "Super-bounce spring" },
  cobalt: { name: "Cobalt", key: "2", effect: "Ice slide · phase bridges" },
  marigold: { name: "Marigold", key: "3", effect: "Gates & lifts powered" },
  emerald: { name: "Emerald", key: "4", effect: "Vine walls · absorbs spikes" }
};

export const TILE = 40;
export const DT = 1 / 120;
export const PHYS = {
  gravity: 34,
  maxFall: 24,
  runSpeed: 6.4,
  groundAccel: 60,
  airAccel: 42,
  groundFriction: 50,
  iceAccel: 9,
  iceFriction: 1.1,
  jumpVel: 14.2,
  bounceVel: 22.0,
  jumpCut: 0.45,
  coyote: 0.09,
  buffer: 0.12,
  climbSpeed: 3.6,
  climbJumpX: 6.2,
  pw: 0.62,
  ph: 0.9
};

export const IN = { L: 1, R: 2, U: 4, D: 8, J: 16, P: 32 };

// ---------------------------------------------------------------- levels
// Legend: '#' fixed architecture  '=' paintable stone  '^' spikes  '|' electric gate
// '~' phase bridge  'X' prism switch  'O' chromatic portal  '@' spawn
// 'c' marigold conduit  'v' vine lattice (paintable, climbable when emerald)
// '1'-'4' pre-painted coral/cobalt/marigold/emerald
export const CAMPAIGN = [
  {
    id: 1, name: "First Wash", teaches: "Coral turns stone into a super-bounce spring.",
    par: 1,
    map: [
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "...............#................",
      "...............#................",
      "...............#............O...",
      "@........===...#................",
      "################################",
      "################################"
    ]
  },
  {
    id: 2, name: "Cobalt Crossing", teaches: "Cobalt freezes a phase bridge into solid glass.",
    par: 1,
    map: [
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "@....==~~~~~~~~~~~~~~~~~~...O...",
      "######.....###########.....#####",
      "######.....###########.....#####"
    ]
  },
  {
    id: 3, name: "Marigold Current", teaches: "Marigold conduits power electric gates.",
    par: 1,
    map: [
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "...................|............",
      "...................|............",
      "...................|............",
      "...................|........O...",
      "@....==....c.......|............",
      "################################",
      "################################"
    ]
  },
  {
    id: 4, name: "Emerald Trellis", teaches: "Emerald grows climbable vines up lattice walls.",
    par: 1,
    map: [
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "...............O................",
      ".............#####..............",
      ".............#####..............",
      "..........vvv#####..............",
      "..........vvv#####..............",
      "@...==....vvv#####..............",
      "################################",
      "################################"
    ]
  },
  {
    id: 5, name: "Moss Over Thorns", teaches: "Emerald moss swallows spikes; coral springs you to the gallery.",
    par: 2,
    map: [
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "......................O.........",
      "................................",
      "....................#####.......",
      "....................#####.......",
      "....................#####.......",
      "@...==....^^^^^^.==.#####.......",
      "################################",
      "################################"
    ]
  },
  {
    id: 6, name: "Prism Hall", teaches: "Prism switches flood the whole room with one ambient color.",
    par: 2,
    map: [
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "@...X....==~~~~~~~~~~~~~~~..O...",
      "#########.....##########...#####",
      "#########.....##########...#####"
    ],
    prismCycle: ["chalk", "cobalt"]
  },
  {
    id: 7, name: "Lift & Lattice", teaches: "Marigold lifts carry you; emerald vines finish the climb.",
    par: 2,
    map: [
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "......................O.........",
      "................vvvv#####.......",
      "................vvvv#####.......",
      "................vvvv#####.......",
      "@...c...........vvvv#####.......",
      "##########......................",
      "##########......................"
    ],
    lifts: [{ x: 9.6, y: 16, w: 3.4, top: 11.6, bottom: 16, speed: 1.8 }]
  },
  {
    id: 8, name: "Chromatic Finale", teaches: "Every color, one gallery: moss, spring, prism bridge, powered gate.",
    par: 4,
    map: [
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "................................",
      "..............................|.",
      "..............................|.",
      "..............................|.",
      "..............................|.",
      "@..==..^^^..==.....X..~~~~~~~~|O",
      "######################........##",
      "######################........##"
    ],
    prismCycle: ["chalk", "marigold"]
  }
];

// Daily templates: handcrafted rooms whose solution is replayed by the verifier.
// Each daily picks a template and a mirrored variant deterministically from the UTC date.
export const DAILY_TEMPLATES = [
  { name: "Sunlit Spring", base: 1, par: 1 },
  { name: "Glasswater Gap", base: 2, par: 1 },
  { name: "Brass Gate", base: 3, par: 1 },
  { name: "Ivy Stair", base: 4, par: 1 },
  { name: "Thornbed", base: 5, par: 2 },
  { name: "Prism Tide", base: 6, par: 2 },
  { name: "Counterweight", base: 7, par: 2 },
  { name: "Full Spectrum", base: 8, par: 4 }
];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mirrorMap(map) {
  return map.map((row) => row.split("").reverse().join(""));
}

function cloneLevel(level) {
  return JSON.parse(JSON.stringify(level));
}

export function getCampaignLevel(id) {
  const n = Math.floor(Number(id) || 1);
  const lvl = CAMPAIGN.find((l) => l.id === n);
  if (!lvl) return null;
  const out = cloneLevel(lvl);
  out.mode = "campaign";
  out.key = "campaign:" + out.id;
  out.w = out.map[0].length;
  out.h = out.map.length;
  return out;
}

export function getDailyLevel(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? dateStr : utcDateKey();
  const seed = hashStr("chromashift-daily-" + date);
  const rnd = mulberry32(seed);
  const idx = Math.floor(rnd() * DAILY_TEMPLATES.length);
  const tpl = DAILY_TEMPLATES[idx];
  const mirrored = rnd() < 0.5;
  const base = CAMPAIGN.find((l) => l.id === tpl.base);
  const out = cloneLevel(base);
  out.mode = "daily";
  out.date = date;
  out.name = tpl.name + (mirrored ? " (Mirrored)" : "");
  out.par = tpl.par;
  out.mirrored = mirrored;
  out.key = "daily:" + date;
  out.template = tpl.base;
  if (mirrored) {
    out.map = mirrorMap(out.map);
    if (out.lifts) {
      const w = out.map[0].length;
      out.lifts = out.lifts.map((l) => ({ ...l, x: w - l.x - l.w }));
    }
  }
  out.w = out.map[0].length;
  out.h = out.map.length;
  out.seed = seed;
  return out;
}

export function getSpeedrunLevel() {
  return { mode: "speedrun", rooms: CAMPAIGN.map((c) => c.id), key: "speedrun" };
}

// ---------------------------------------------------------------- world
const PAINT_CODE = { "1": "coral", "2": "cobalt", "3": "marigold", "4": "emerald" };

export function createWorld(level) {
  const h = level.map.length;
  const w = level.map[0].length;
  const tiles = [];
  const paint = [];
  let spawn = { x: 1, y: 1 };
  let portal = null;
  const prisms = [];
  for (let y = 0; y < h; y++) {
    const row = level.map[y];
    if (row.length !== w) throw new Error("ragged map row " + y);
    const trow = [];
    const prow = [];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      let t = ch;
      let p = null;
      if (PAINT_CODE[ch]) {
        p = PAINT_CODE[ch];
        t = "=";
      }
      if (ch === "@") {
        spawn = { x, y };
        t = ".";
      }
      if (ch === "O") {
        portal = { x, y };
        t = ".";
      }
      if (ch === "X") prisms.push({ x, y });
      trow.push(t);
      prow.push(p);
    }
    tiles.push(trow);
    paint.push(prow);
  }
  const lifts = (level.lifts || []).map((l) => ({ ...l, cy: l.y, dir: -1 }));
  return {
    level,
    w,
    h,
    tiles,
    paint,
    spawn,
    portal,
    prisms,
    lifts,
    ambient: "chalk",
    prismIndex: 0,
    prismCycle: level.prismCycle || ["chalk", "coral", "cobalt", "marigold", "emerald"],
    player: {
      x: spawn.x + 0.5 - PHYS.pw / 2,
      y: spawn.y + 1 - PHYS.ph,
      vx: 0,
      vy: 0,
      face: 1,
      grounded: false,
      coyote: 0,
      buffer: 0,
      climbing: false,
      onIce: false,
      riding: -1,
      squash: 0
    },
    prevJump: false,
    prevPaint: false,
    prismTouch: new Set(),
    shifts: 0,
    paints: 0,
    frames: 0,
    time: 0,
    won: false,
    deaths: 0,
    events: [],
    selected: "coral",
    checkpoint: null
  };
}

export function tileAt(world, x, y) {
  if (x < 0 || x >= world.w) return "#";
  if (y < 0) return ".";
  if (y >= world.h) return ".";
  return world.tiles[y][x];
}

export function paintAt(world, x, y) {
  if (x < 0 || y < 0 || x >= world.w || y >= world.h) return null;
  return world.paint[y][x];
}

export function isPaintable(t) {
  return t === "=" || t === "^" || t === "v" || t === "c" || t === "~";
}

export function conduitPowered(world) {
  if (world.ambient === "marigold") return true;
  for (let y = 0; y < world.h; y++) {
    for (let x = 0; x < world.w; x++) {
      if (world.tiles[y][x] === "c" && world.paint[y][x] === "marigold") return true;
    }
  }
  return false;
}

export function isSolid(world, x, y) {
  const t = tileAt(world, x, y);
  if (t === "#" || t === "=" || t === "c" || t === "v") return true;
  if (t === "|") return !conduitPowered(world);
  if (t === "~") return world.ambient === "cobalt" || paintAt(world, x, y) === "cobalt";
  return false;
}

function liftRects(world) {
  if (!conduitPowered(world) && world.lifts.every((l) => !l.everPowered)) {
    // unpowered lifts rest at the bottom but remain standable
  }
  return world.lifts.map((l, i) => ({ i, x: l.x, y: l.cy, w: l.w, h: 0.35 }));
}

function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function solidAtPoint(world, x, y) {
  return isSolid(world, Math.floor(x), Math.floor(y));
}

function collidesSolid(world, px, py) {
  const { pw, ph } = PHYS;
  const x0 = Math.floor(px);
  const x1 = Math.floor(px + pw - 1e-6);
  const y0 = Math.floor(py);
  const y1 = Math.floor(py + ph - 1e-6);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (isSolid(world, x, y)) return true;
    }
  }
  for (const r of liftRects(world)) {
    if (rectsOverlap(px, py, pw, ph, r.x, r.y, r.w, r.h)) return true;
  }
  return false;
}

function surfaceColorBelow(world, p) {
  const { pw, ph } = PHYS;
  const fy = p.y + ph + 0.04;
  const ty = Math.floor(fy);
  const x0 = Math.floor(p.x + 0.05);
  const x1 = Math.floor(p.x + pw - 0.05);
  let found = null;
  let any = false;
  for (let x = x0; x <= x1; x++) {
    if (isSolid(world, x, ty)) {
      any = true;
      const c = paintAt(world, x, ty);
      if (c) found = c;
    }
  }
  for (const r of liftRects(world)) {
    if (p.x + pw > r.x && p.x < r.x + r.w && fy >= r.y && fy <= r.y + r.h + 0.1) any = true;
  }
  return { any, color: found };
}

function touchingVine(world, p) {
  const { pw, ph } = PHYS;
  const y0 = Math.floor(p.y + 0.05);
  const y1 = Math.floor(p.y + ph - 0.05);
  const sides = [Math.floor(p.x - 0.06), Math.floor(p.x + pw + 0.06)];
  for (const sx of sides) {
    for (let y = y0; y <= y1; y++) {
      const t = tileAt(world, sx, y);
      if ((t === "v" || t === "=" || t === "c") && paintAt(world, sx, y) === "emerald") {
        return sx < p.x ? -1 : 1;
      }
    }
  }
  // also inside a vine tile (lattice is solid, so player clings to its face; check overlap just in case)
  return 0;
}

function hazardHit(world, p) {
  const { pw, ph } = PHYS;
  const x0 = Math.floor(p.x + 0.08);
  const x1 = Math.floor(p.x + pw - 0.08);
  const y0 = Math.floor(p.y + 0.1);
  const y1 = Math.floor(p.y + ph + 0.02);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (tileAt(world, x, y) === "^" && paintAt(world, x, y) !== "emerald") return true;
    }
  }
  return false;
}

function portalReached(world, p) {
  if (!world.portal) return false;
  const o = world.portal;
  return rectsOverlap(p.x, p.y, PHYS.pw, PHYS.ph, o.x + 0.05, o.y - 1.0, 0.9, 2.25);
}

export function respawn(world) {
  const p = world.player;
  const s = world.checkpoint || world.spawn;
  p.x = s.x + 0.5 - PHYS.pw / 2;
  p.y = s.y + 1 - PHYS.ph;
  p.vx = 0;
  p.vy = 0;
  p.climbing = false;
  world.deaths++;
  world.events.push({ type: "death" });
}

// Find the paint target for a splash: explicit tile (click/tap) or auto-aim.
export function findPaintTarget(world, aim) {
  const p = world.player;
  const cx = p.x + PHYS.pw / 2;
  const cy = p.y + PHYS.ph / 2;
  if (aim && Number.isInteger(aim.x) && Number.isInteger(aim.y)) {
    const t = tileAt(world, aim.x, aim.y);
    if (!isPaintable(t)) return null;
    const dx = aim.x + 0.5 - cx;
    const dy = aim.y + 0.5 - cy;
    if (Math.hypot(dx, dy) > 20) return null;
    return { x: aim.x, y: aim.y };
  }
  // auto: nearest paintable tile in front (including under feet), within range
  let best = null;
  let bestScore = Infinity;
  for (let y = 0; y < world.h; y++) {
    for (let x = 0; x < world.w; x++) {
      if (!isPaintable(world.tiles[y][x])) continue;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > 3.4) continue;
      const ahead = dx * p.face;
      if (ahead < -0.9) continue;
      const score = dist + (ahead < 0 ? 1.5 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}

export function applyPaint(world, color, aim) {
  if (!COLORS.includes(color)) return null;
  const target = findPaintTarget(world, aim);
  world.events.push({ type: "splash", color, target });
  if (!target) return null;
  // A splash soaks the whole connected surface of the same material (pads, spike beds, lattices).
  const kind = world.tiles[target.y][target.x];
  const group = [];
  const seen = new Set([target.x + "," + target.y]);
  const queue = [target];
  while (queue.length && group.length < 48) {
    const c = queue.shift();
    group.push(c);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = c.x + dx, ny = c.y + dy;
      const k = nx + "," + ny;
      if (seen.has(k)) continue;
      if (tileAt(world, nx, ny) !== kind) continue;
      seen.add(k);
      queue.push({ x: nx, y: ny });
    }
  }
  const changed = group.filter((c) => world.paint[c.y][c.x] !== color);
  if (!changed.length) return target;
  for (const c of changed) world.paint[c.y][c.x] = color;
  world.shifts++;
  world.paints++;
  world.events.push({ type: "paint", color, x: target.x, y: target.y, cells: changed });
  return target;
}

function cyclePrism(world, key) {
  const cyc = world.prismCycle;
  world.prismIndex = (world.prismIndex + 1) % cyc.length;
  world.ambient = cyc[world.prismIndex];
  world.shifts++;
  world.events.push({ type: "prism", ambient: world.ambient, key });
}

// Advance one fixed step. input: bitmask; opts.paintColor; opts.aim {x,y}
export function stepWorld(world, input = 0, opts = {}) {
  const p = world.player;
  world.events = [];
  if (world.won) return world;
  world.frames++;
  world.time += DT;
  const left = !!(input & IN.L);
  const right = !!(input & IN.R);
  const up = !!(input & IN.U);
  const down = !!(input & IN.D);
  const jump = !!(input & IN.J);
  const paintBtn = !!(input & IN.P);
  if (opts.color && COLORS.includes(opts.color)) world.selected = opts.color;

  // lifts: a powered lift waits at the bottom, rises while the runner rides, and returns when they step off
  const powered = conduitPowered(world);
  for (const l of world.lifts) {
    const prev = l.cy;
    const pc = p.x + PHYS.pw / 2;
    const aboard = p.riding === world.lifts.indexOf(l) && pc > l.x + 0.05 && pc < l.x + l.w - 0.05;
    if (powered) {
      l.everPowered = true;
      if (aboard) {
        l.cy = Math.max(l.top, l.cy - l.speed * DT);
        l.dir = -1;
      } else if (l.cy < l.bottom) {
        l.cy = Math.min(l.bottom, l.cy + l.speed * DT);
        l.dir = 1;
      }
    } else if (l.cy < l.bottom) {
      l.cy = Math.min(l.bottom, l.cy + l.speed * DT);
    }
    l.dy = l.cy - prev;
  }

  // painting (edge triggered)
  if (paintBtn && !world.prevPaint) applyPaint(world, world.selected, opts.aim || null);
  world.prevPaint = paintBtn;

  // prism switches
  const pcx = Math.floor(p.x + PHYS.pw / 2);
  const pcy = Math.floor(p.y + PHYS.ph / 2);
  for (const s of world.prisms) {
    const key = s.x + "," + s.y;
    const hit = rectsOverlap(p.x, p.y, PHYS.pw, PHYS.ph, s.x + 0.15, s.y - 0.6, 0.7, 1.6);
    if (hit && !world.prismTouch.has(key)) {
      world.prismTouch.add(key);
      cyclePrism(world, key);
    } else if (!hit && world.prismTouch.has(key) && Math.abs(pcx - s.x) > 1) {
      world.prismTouch.delete(key);
    }
  }

  // horizontal input
  const surf = surfaceColorBelow(world, p);
  const onIce = p.grounded && surf.color === "cobalt";
  p.onIce = onIce;
  const dir = (right ? 1 : 0) - (left ? 1 : 0);
  if (dir !== 0) p.face = dir;
  const accel = p.grounded ? (onIce ? PHYS.iceAccel : PHYS.groundAccel) : PHYS.airAccel;
  const maxV = PHYS.runSpeed * (onIce ? 1.35 : 1);
  if (dir !== 0) {
    p.vx += dir * accel * DT;
    if (Math.abs(p.vx) > maxV && Math.sign(p.vx) === dir) p.vx = dir * maxV;
  } else if (p.grounded) {
    const fr = (onIce ? PHYS.iceFriction : PHYS.groundFriction) * DT;
    if (Math.abs(p.vx) <= fr) p.vx = 0;
    else p.vx -= Math.sign(p.vx) * fr;
  } else {
    const fr = 4 * DT;
    if (Math.abs(p.vx) <= fr) p.vx = 0;
    else p.vx -= Math.sign(p.vx) * fr;
  }

  // vines
  const vineSide = touchingVine(world, p);
  if (vineSide !== 0 && (up || (dir === vineSide && !p.grounded) || p.climbing)) {
    p.climbing = true;
  }
  if (vineSide === 0) p.climbing = false;

  // jump
  if (jump && !world.prevJump) p.buffer = PHYS.buffer;
  else p.buffer = Math.max(0, p.buffer - DT);
  if (p.grounded) p.coyote = PHYS.coyote;
  else p.coyote = Math.max(0, p.coyote - DT);

  if (p.climbing) {
    p.vy = up ? -PHYS.climbSpeed : down ? PHYS.climbSpeed : 0;
    if (p.buffer > 0) {
      p.climbing = false;
      p.vy = PHYS.jumpVel * 0.92;
      p.vx = -vineSide * PHYS.climbJumpX;
      p.buffer = 0;
      world.events.push({ type: "jump" });
    }
  } else {
    if (p.buffer > 0 && p.coyote > 0) {
      p.vy = -PHYS.jumpVel;
      p.buffer = 0;
      p.coyote = 0;
      p.grounded = false;
      world.events.push({ type: "jump" });
    }
    if (!jump && world.prevJump && p.vy < -4) p.vy *= PHYS.jumpCut + 0.55;
    p.vy = Math.min(PHYS.maxFall, p.vy + PHYS.gravity * DT);
  }
  world.prevJump = jump;

  // integrate X
  let nx = p.x + p.vx * DT;
  let stepped = false;
  if (collidesSolid(world, nx, p.y)) {
    const sx = Math.sign(p.vx);
    if (sx !== 0) {
      for (let i = 0; i < 40 && collidesSolid(world, nx, p.y); i++) nx -= sx * 0.01;
      if (collidesSolid(world, nx, p.y)) nx = p.x;
    } else nx = p.x;
    // step-up: low painted plinths (<= 1 tile) are walked onto, never walls
    if (p.grounded && sx !== 0 && collidesSolid(world, p.x + sx * (PHYS.pw + 0.02) + (sx < 0 ? 0 : 0), p.y)) {
      for (const lift of [0.25, 0.5, 0.75, 1.02]) {
        const tx = p.x + sx * 0.08;
        if (!collidesSolid(world, tx, p.y - lift) && !collidesSolid(world, p.x, p.y - lift)) {
          const ahead = sx > 0 ? Math.floor(p.x + PHYS.pw + 0.02) : Math.floor(p.x - 0.02);
          const footRow = Math.floor(p.y + PHYS.ph + 0.02);
          const t = tileAt(world, ahead, footRow - 1);
          if ((t === "=" || t === "c" || t === "~") && !isSolid(world, ahead, footRow - 2)) {
            p.y -= lift;
            nx = p.x + sx * 0.08;
            stepped = true;
          }
          break;
        }
      }
    }
    if (!stepped) p.vx = 0;
  }
  p.x = nx;

  // integrate Y
  const wasGrounded = p.grounded;
  const fallSpeed = p.vy;
  let ny = p.y + p.vy * DT;
  let landed = false;
  // riding lift moving down
  if (p.riding >= 0 && world.lifts[p.riding] && p.vy >= 0) {
    const l = world.lifts[p.riding];
    if (l.dy > 0) ny += l.dy;
  }
  p.riding = -1;
  if (collidesSolid(world, p.x, ny)) {
    const sy = Math.sign(ny - p.y) || Math.sign(p.vy);
    if (sy !== 0) {
      for (let i = 0; i < 60 && collidesSolid(world, p.x, ny); i++) ny -= sy * 0.01;
      if (collidesSolid(world, p.x, ny)) ny = p.y;
    }
    if (sy > 0) landed = true;
    p.vy = 0;
  }
  p.y = ny;

  // lift landing: feet crossing lift top
  if (!landed && p.vy >= 0) {
    for (const r of liftRects(world)) {
      const feet = p.y + PHYS.ph;
      if (p.x + PHYS.pw > r.x + 0.02 && p.x < r.x + r.w - 0.02 && feet >= r.y - 0.02 && feet <= r.y + r.h + 0.12) {
        p.y = r.y - PHYS.ph;
        landed = true;
        p.riding = r.i;
        p.vy = 0;
      }
    }
  } else if (landed) {
    for (const r of liftRects(world)) {
      const feet = p.y + PHYS.ph;
      if (p.x + PHYS.pw > r.x + 0.02 && p.x < r.x + r.w - 0.02 && Math.abs(feet - r.y) < 0.08) p.riding = r.i;
    }
  }
  if (p.riding >= 0) {
    const l = world.lifts[p.riding];
    if (l.dy < 0) p.y += l.dy;
  }

  // ground check
  const below = surfaceColorBelow(world, p);
  p.grounded = landed || (p.vy >= 0 && below.any && !p.climbing);
  if (p.grounded && p.riding < 0) {
    for (const r of liftRects(world)) {
      const feet = p.y + PHYS.ph;
      if (p.x + PHYS.pw > r.x + 0.02 && p.x < r.x + r.w - 0.02 && Math.abs(feet - r.y) < 0.08) p.riding = r.i;
    }
  }

  if (landed && fallSpeed > 3) {
    p.squash = Math.min(1, fallSpeed / 18);
    if (below.color === "coral") {
      p.vy = -PHYS.bounceVel;
      p.grounded = false;
      world.events.push({ type: "bounce" });
    } else {
      world.events.push({ type: "land", speed: fallSpeed });
    }
  } else if (landed && below.color === "coral" && fallSpeed > 0.5) {
    p.vy = -PHYS.bounceVel;
    p.grounded = false;
    world.events.push({ type: "bounce" });
  }
  p.squash = Math.max(0, p.squash - DT * 5);

  // hazards & pits
  if (hazardHit(world, p)) respawn(world);
  else if (p.y > world.h) respawn(world);

  if (portalReached(world, p)) {
    world.won = true;
    world.events.push({ type: "win" });
  }
  void wasGrounded;
  return world;
}

export function snapshot(world) {
  const p = world.player;
  return {
    x: p.x, y: p.y, vx: p.vx, vy: p.vy, shifts: world.shifts, won: world.won,
    ambient: world.ambient, deaths: world.deaths, frames: world.frames
  };
}

export function worldChecksum(world) {
  const p = world.player;
  const s = [p.x.toFixed(4), p.y.toFixed(4), p.vx.toFixed(4), p.vy.toFixed(4), world.shifts, world.ambient, world.deaths,
    world.paint.map((r) => r.map((c) => (c ? c[0] : ".")).join("")).join("/"),
    world.lifts.map((l) => l.cy.toFixed(3)).join(",")].join("|");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

// ---------------------------------------------------------------- solutions
// A solution is a list of [frames, inputMask, color?] segments replayed at fixed DT.
export function replaySolution(level, segments, maxFrames = 60 * 120) {
  const world = createWorld(level);
  let frames = 0;
  for (const seg of segments) {
    const n = seg[0] | 0;
    const mask = seg[1] | 0;
    const color = seg[2];
    for (let i = 0; i < n; i++) {
      stepWorld(world, mask, color ? { color } : {});
      frames++;
      if (world.won || frames > maxFrames) break;
    }
    if (world.won || frames > maxFrames) break;
  }
  return { won: world.won, shifts: world.shifts, deaths: world.deaths, frames, time: world.time, world };
}

export function scoreRun(level, shifts, timeMs, deaths = 0) {
  const par = level.par || 1;
  let stars = 1;
  if (shifts <= par) stars = 3;
  else if (shifts <= par + 2) stars = 2;
  const score = Math.max(100, 1000 + Math.max(0, par - shifts) * 150 + stars * 200 - deaths * 50 - Math.floor(timeMs / 1000) * 2);
  return { stars, score, par };
}

export function buildDailyShareCard(dateStr, level, shifts, timeMs = 0) {
  const par = level.par || 1;
  const stars = shifts <= par ? "★★★" : shifts <= par + 2 ? "★★☆" : "★☆☆";
  const swatch = { coral: "🟥", cobalt: "🟦", marigold: "🟨", emerald: "🟩" };
  const used = [];
  for (const row of level.map) for (const ch of row) void ch;
  const secs = (timeMs / 1000).toFixed(1);
  return [
    "CHROMASHIFT DAILY PALETTE " + dateStr,
    level.name,
    "SHIFTS " + shifts + " / PAR " + par + "  " + stars,
    "TIME " + secs + "s",
    COLORS.map((c) => swatch[c]).join("") + " Paint the room, shift the world."
  ].join("\n");
}

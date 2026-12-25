import { dailySeed, formatShareCard } from "./vendor/core.mjs";

export const ROOM_COLS = 15;
export const ROOM_ROWS = 11;
export const TILE_SIZE = 48;
export const CANVAS_W = ROOM_COLS * TILE_SIZE; // 720
export const CANVAS_H = ROOM_ROWS * TILE_SIZE; // 528

export const ROOM_META = {
  meadow:    { id: "meadow",    name: "Sunlit Meadow",    shortLabel: "MEADOW",    biome: "meadow",    mx: 1, my: 2, exits: { north: "courtyard" } },
  courtyard: { id: "courtyard", name: "Sunken Courtyard", shortLabel: "COURTYARD", biome: "courtyard", mx: 1, my: 1, exits: { south: "meadow", west: "sanctum", east: "vault", north: "spire" } },
  sanctum:   { id: "sanctum",   name: "Torch Sanctum",    shortLabel: "SANCTUM",   biome: "sanctum",   mx: 0, my: 1, exits: { east: "courtyard" } },
  vault:     { id: "vault",     name: "Crystal Vault",    shortLabel: "VAULT",     biome: "vault",     mx: 2, my: 1, exits: { west: "courtyard" } },
  spire:     { id: "spire",     name: "The Spire Sanctum",shortLabel: "SPIRE",     biome: "spire",     mx: 1, my: 0, exits: { south: "courtyard" } },
  daily:     { id: "daily",     name: "Daily Shrine",     shortLabel: "SHRINE",    biome: "sanctum",   mx: 1, my: 1, exits: {} },
};

// Legend:
// # wall/cliff, . floor, f flowers, ~ water, = bridge, B bush, P push-block, S switch
// T unlit brazier, L lit brazier, C crystal switch, r red barrier, b blue barrier
// D locked door (1 key), G puzzle gate, K key, H heart container, A altar/crown
const ADVENTURE_TEMPLATES = {
  meadow: {
    grid: [
      "######...######",
      "#ff..B...B..ff#",
      "#..B.......B..#",
      "#~~~~~~=~~~~~~#",
      "#~K..~~=~~..f~#",
      "#~~~~~~=~~~~~~#",
      "#..f.......B..#",
      "#..B...f...B..#",
      "#..f.......f..#",
      "#ff....f....ff#",
      "###############",
    ],
    enemies: [
      { type: "slime", col: 4, row: 7 },
      { type: "slime", col: 10, row: 2 },
    ],
    puzzle: null,
  },
  courtyard: {
    grid: [
      "#######D#######",
      "#..~.......~..#",
      "#..~..f.f..~..#",
      "#..~.......~..#",
      "#.............#",
      "....P.S......G.",
      "#.............#",
      "#..~.......~..#",
      "#..~K.....~~..#",
      "#..~.......~..#",
      "######...######",
    ],
    enemies: [
      { type: "octo", col: 5, row: 2, dir: "south" },
      { type: "octo", col: 9, row: 2, dir: "south" },
    ],
    puzzle: { type: "switch", gateReward: "open_gates" },
  },
  sanctum: {
    grid: [
      "###############",
      "#..#..H.K..#..#",
      "#..####G####..#",
      "#..T.......T..#",
      "#.............#",
      "#.............#",
      "#.............#",
      "#..T.......T..#",
      "#.............#",
      "#.............#",
      "###############",
    ],
    enemies: [
      { type: "wisp", col: 7, row: 5 },
      { type: "slime", col: 5, row: 6 },
    ],
    puzzle: { type: "braziers", gateReward: "open_gates" },
  },
  vault: {
    grid: [
      "###############",
      "#.....~C~..H..#",
      "#.....~~~..K..#",
      "#..r..bbb..r..#",
      "#.............#",
      ".....P..S.....#",
      "#.............#",
      "#..b..rrr..b..#",
      "#.............#",
      "#.............#",
      "###############",
    ],
    enemies: [
      { type: "knight", col: 10, row: 5 },
      { type: "octo", col: 4, row: 8, dir: "east" },
    ],
    puzzle: { type: "switch", gateReward: "open_gates" },
  },
  spire: {
    grid: [
      "###############",
      "#.............#",
      "#..#.......#..#",
      "#.............#",
      "#.............#",
      "#.............#",
      "#.............#",
      "#.............#",
      "#..#.......#..#",
      "#.............#",
      "######...######",
    ],
    enemies: [
      { type: "boss", col: 7, row: 3, tier: 1 },
    ],
    puzzle: { type: "boss" },
  },
};

// Fix sanctum east exit (row 5 col 14 must be open ".")
ADVENTURE_TEMPLATES.sanctum.grid[5] = "#..............";
// Fix vault west exit (row 5 col 0 is already open ".")

function cloneGrid(rows) {
  return rows.map((r) => r.split(""));
}

export function generateDailyShrine(dateStr) {
  const { seed, rng } = dailySeed(dateStr, "solara-shrine");
  const g = Array.from({ length: ROOM_ROWS }, (_, r) =>
    Array.from({ length: ROOM_COLS }, (_, c) =>
      r === 0 || r === ROOM_ROWS - 1 || c === 0 || c === ROOM_COLS - 1 ? "#" : "."
    )
  );

  // North Altar chamber behind Puzzle Gate G + Blue Crystal Barrier b
  for (let c = 5; c <= 9; c++) g[2][c] = "#";
  g[1][5] = "#";
  g[1][9] = "#";
  g[1][7] = "A"; // Shrine Altar
  g[2][7] = "G"; // Puzzle Gate (opens when switch + braziers solved)
  g[3][7] = "b"; // Blue barrier (drops when crystal switch C toggled!)
  g[3][6] = "#";
  g[3][8] = "#";

  // Water pocket with Crystal Switch C reachable via Boomerang from center aisle
  const switchSide = rng() < 0.5 ? "left" : "right";
  const cCol = switchSide === "left" ? 2 : 12;
  const cRow = 4 + Math.floor(rng() * 2); // row 4 or 5
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const rr = cRow + dr;
      const cc = cCol + dc;
      if (rr > 0 && rr < ROOM_ROWS - 1 && cc > 0 && cc < ROOM_COLS - 1) {
        g[rr][cc] = "~";
      }
    }
  }
  g[cRow][cCol] = "C";

  // Push-block P and Floor Switch S on opposite side, guaranteed pushable horizontally
  const pushSide = switchSide === "left" ? 1 : -1;
  const pRow = 6 + Math.floor(rng() * 2); // row 6 or 7
  const pCol = pushSide === 1 ? 10 : 4;
  const sCol = pushSide === 1 ? 11 : 3;
  g[pRow][pCol] = "P";
  g[pRow][sCol] = "S";

  // 2 or 3 Braziers in accessible symmetric spots
  const brazierCount = rng() < 0.5 ? 2 : 3;
  const brazierSpots = [
    [4, 5],
    [4, 9],
    [8, 5],
  ];
  for (let i = 0; i < brazierCount; i++) {
    const [br, bc] = brazierSpots[i];
    if (g[br][bc] === ".") g[br][bc] = "T";
  }

  // Decorative cuttable bushes for hearts/gems
  const bushCandidates = [[8, 2], [8, 12], [2, 2], [2, 12]];
  for (const [br, bc] of bushCandidates) {
    if (g[br][bc] === ".") g[br][bc] = "B";
  }

  const enemies = [
    { type: "slime", col: switchSide === "left" ? 9 : 5, row: 5 },
    { type: "octo", col: 7, row: 6, dir: "south" },
  ];

  return {
    dateStr,
    seed,
    grid: g.map((r) => r.join("")),
    enemies,
    puzzle: { type: "shrine" },
    parTimeSec: 38,
  };
}

export function verifyDailyShrineSolvable(dateStr) {
  const shrine = generateDailyShrine(dateStr);
  const g = cloneGrid(shrine.grid);
  const start = { r: 9, c: 7 };

  const isWalkableBase = (ch) => ch === "." || ch === "f" || ch === "=" || ch === "S" || ch === "K" || ch === "H" || ch === "B";

  // BFS reachable from start
  const bfs = (walkFn) => {
    const vis = new Set([`${start.r},${start.c}`]);
    const q = [start];
    while (q.length) {
      const { r, c } = q.shift();
      for (const [dr, dc] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= ROOM_ROWS || nc < 0 || nc >= ROOM_COLS) continue;
        const key = `${nr},${nc}`;
        if (vis.has(key)) continue;
        if (walkFn(g[nr][nc], nr, nc)) {
          vis.add(key);
          q.push({ r: nr, c: nc });
        }
      }
    }
    return vis;
  };

  const reach1 = bfs((ch) => isWalkableBase(ch));

  // 1. Check push-block P can be pushed onto S
  let pPos = null, sPos = null, cPos = null, aPos = null;
  const braziers = [];
  for (let r = 0; r < ROOM_ROWS; r++) {
    for (let c = 0; c < ROOM_COLS; c++) {
      const ch = g[r][c];
      if (ch === "P") pPos = { r, c };
      if (ch === "S") sPos = { r, c };
      if (ch === "C") cPos = { r, c };
      if (ch === "A") aPos = { r, c };
      if (ch === "T") braziers.push({ r, c });
    }
  }
  if (!pPos || !sPos || !cPos || !aPos || braziers.length === 0) {
    return { solvable: false, reason: "Missing shrine elements" };
  }

  // Push-from tile: opposite of S relative to P
  const pushFrom = { r: pPos.r - (sPos.r - pPos.r), c: pPos.c - (sPos.c - pPos.c) };
  if (!reach1.has(`${pushFrom.r},${pushFrom.c}`)) {
    return { solvable: false, reason: "Push-block approach unreachable" };
  }

  // 2. Every brazier must have at least one orthogonally adjacent reachable tile
  for (const b of braziers) {
    const adj = [[1,0],[-1,0],[0,1],[0,-1]].some(([dr, dc]) => reach1.has(`${b.r + dr},${b.c + dc}`));
    if (!adj) return { solvable: false, reason: "Brazier unreachable" };
  }

  // 3. Crystal switch C must have an unobstructed boomerang line-of-sight along row or col from a reachable tile
  let canHitCrystal = false;
  for (const [dr, dc] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    for (let dist = 1; dist <= 7; dist++) {
      const rr = cPos.r + dr * dist, cc = cPos.c + dc * dist;
      if (rr < 0 || rr >= ROOM_ROWS || cc < 0 || cc >= ROOM_COLS) break;
      const ch = g[rr][cc];
      if (ch === "#") break;
      if (reach1.has(`${rr},${cc}`)) {
        canHitCrystal = true;
        break;
      }
    }
  }
  if (!canHitCrystal) return { solvable: false, reason: "Crystal switch has no boomerang line-of-sight" };

  // 4. After gate G opens and blue barrier b lowers, Altar A must be reachable
  const reach2 = bfs((ch) => isWalkableBase(ch) || ch === "G" || ch === "b" || ch === "A");
  if (!reach2.has(`${aPos.r},${aPos.c}`)) {
    return { solvable: false, reason: "Shrine Altar unreachable after unlock" };
  }

  return {
    solvable: true,
    dateStr,
    seed: shrine.seed,
    braziers: braziers.length,
    parTimeSec: shrine.parTimeSec,
  };
}

function makeEnemy(def, id) {
  const x = (def.col + 0.5) * TILE_SIZE;
  const y = (def.row + 0.5) * TILE_SIZE;
  if (def.type === "slime") {
    return { id, type: "slime", x, y, vx: 0, vy: 0, r: 15, hp: 2, maxHp: 2, stun: 0, hurtTimer: 0, aiTimer: 0.6, dir: "south", alive: true };
  }
  if (def.type === "octo") {
    return { id, type: "octo", x, y, vx: 0, vy: 0, r: 16, hp: 2, maxHp: 2, stun: 0, hurtTimer: 0, aiTimer: 1.4, dir: def.dir || "south", alive: true };
  }
  if (def.type === "wisp") {
    return { id, type: "wisp", x, y, vx: 0, vy: 0, r: 15, hp: 3, maxHp: 3, stun: 0, hurtTimer: 0, aiTimer: 0.8, dir: "south", alive: true };
  }
  if (def.type === "knight") {
    return { id, type: "knight", x, y, vx: 0, vy: 0, r: 17, hp: 4, maxHp: 4, stun: 0, hurtTimer: 0, aiTimer: 0.7, dir: "west", alive: true };
  }
  if (def.type === "boss") {
    const tier = def.tier || 1;
    const maxHp = 10 + tier * 2;
    return {
      id,
      type: "boss",
      name: tier === 1 ? "Spire Guardian" : tier === 2 ? "Solar Warden" : "Eclipse Sovereign",
      tier,
      x,
      y,
      vx: 0,
      vy: 0,
      r: 28,
      hp: maxHp,
      maxHp,
      phase: 1,
      stun: 0,
      hurtTimer: 0,
      aiTimer: 1.2,
      attackIndex: 0,
      angle: 0,
      alive: true,
    };
  }
  return { id, type: "slime", x, y, vx: 0, vy: 0, r: 15, hp: 2, maxHp: 2, stun: 0, hurtTimer: 0, aiTimer: 0.8, dir: "south", alive: true };
}

function initRoomState(roomId, template) {
  let nextId = 1;
  return {
    id: roomId,
    grid: cloneGrid(template.grid),
    enemies: (template.enemies || []).map((e) => makeEnemy(e, nextId++)),
    projectiles: [],
    pickups: [],
    crystalState: 0, // 0 = blue up / red down; 1 = red up / blue down
    puzzleSolved: false,
    puzzle: template.puzzle || null,
    visited: false,
  };
}

export function createGameState(opts = {}) {
  const mode = opts.mode || "adventure"; // "adventure" | "daily" | "boss-rush"
  const dateStr = opts.dateStr || new Date().toISOString().slice(0, 10);

  const rooms = {};
  let startRoom = "meadow";
  let startCol = 7;
  let startRow = 8;

  if (mode === "adventure") {
    for (const [id, tpl] of Object.entries(ADVENTURE_TEMPLATES)) {
      rooms[id] = initRoomState(id, tpl);
    }
    rooms.meadow.visited = true;
  } else if (mode === "daily") {
    const shrine = generateDailyShrine(dateStr);
    rooms.daily = initRoomState("daily", shrine);
    rooms.daily.visited = true;
    startRoom = "daily";
    startCol = 7;
    startRow = 9;
  } else if (mode === "boss-rush") {
    rooms.spire = initRoomState("spire", ADVENTURE_TEMPLATES.spire);
    rooms.spire.visited = true;
    startRoom = "spire";
    startCol = 7;
    startRow = 8;
  }

  return {
    mode,
    dateStr,
    roomId: startRoom,
    rooms,
    bossRushWave: 1,
    bossRushMaxWaves: 3,
    player: {
      x: (startCol + 0.5) * TILE_SIZE,
      y: (startRow + 0.5) * TILE_SIZE,
      r: 14,
      dir: "north",
      hp: mode === "boss-rush" ? 8 : 6,      // half-hearts (6 = 3 full hearts)
      maxHp: mode === "boss-rush" ? 8 : 6,
      keys: 0,
      gems: 0,
      speed: 176,
      invuln: 0,
      // Sword & Spin
      swordTimer: 0,
      swordCooldown: 0,
      swordSpin: false,
      swordCharge: 0,
      // Shield
      shielding: false,
      parryWindow: 0,
      // Relics
      activeRelic: "boomerang", // "boomerang" | "lantern"
      lanternTimer: 0,
      lanternCooldown: 0,
      boomerang: null,
      // Pushing
      pushTimer: 0,
      pushDir: null,
      walkAnim: 0,
    },
    transition: null, // { fromId, toId, dir, progress }
    elapsed: 0,
    score: 0,
    enemiesDefeated: 0,
    puzzlesSolved: 0,
    parries: 0,
    status: "playing", // "playing" | "victory" | "gameover"
    bannerText: mode === "adventure" ? "Sunlit Meadow" : mode === "daily" ? `Daily Shrine • ${dateStr}` : "Boss Rush • Wave 1/3",
    bannerTimer: 2.2,
    events: [],
    particles: [],
  };
}

export function dirVector(dir) {
  if (dir === "north") return { x: 0, y: -1 };
  if (dir === "south") return { x: 0, y: 1 };
  if (dir === "west")  return { x: -1, y: 0 };
  return { x: 1, y: 0 };
}

export function isTileSolid(room, ch) {
  if (ch === "#" || ch === "~" || ch === "B" || ch === "P" || ch === "T" || ch === "L" || ch === "C" || ch === "D" || ch === "G") {
    return true;
  }
  if (ch === "b" && room.crystalState === 0) return true;
  if (ch === "r" && room.crystalState === 1) return true;
  return false;
}

function addEvent(state, type, data = {}) {
  state.events.push({ type, ...data });
}

function addParticle(state, x, y, color, vx = 0, vy = 0, life = 0.45, size = 4) {
  if (state.particles.length > 140) state.particles.shift();
  state.particles.push({ x, y, color, vx, vy, life, maxLife: life, size });
}

function burstParticles(state, x, y, color, count = 8) {
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count + (i % 2) * 0.25;
    const spd = 45 + (i % 3) * 32;
    addParticle(state, x, y, color, Math.cos(a) * spd, Math.sin(a) * spd, 0.42, 4 + (i % 2) * 2);
  }
}

export function triggerSwordSlash(state, isSpin = false) {
  const p = state.player;
  if (state.status !== "playing" || state.transition) return false;
  if (p.swordCooldown > 0 && !isSpin) return false;
  p.swordTimer = isSpin ? 0.34 : 0.22;
  p.swordCooldown = isSpin ? 0.42 : 0.28;
  p.swordSpin = isSpin;
  p.swordCharge = 0;
  addEvent(state, isSpin ? "spin" : "sword");

  const room = state.rooms[state.roomId];
  const dv = dirVector(p.dir);
  const reach = isSpin ? 58 : 50;
  const hitX = isSpin ? p.x : p.x + dv.x * 30;
  const hitY = isSpin ? p.y : p.y + dv.y * 30;
  const dmg = isSpin ? 2 : 1;

  // 1. Cut bushes & hit crystal switches in sword arc
  const minC = Math.max(0, Math.floor((hitX - reach) / TILE_SIZE));
  const maxC = Math.min(ROOM_COLS - 1, Math.floor((hitX + reach) / TILE_SIZE));
  const minR = Math.max(0, Math.floor((hitY - reach) / TILE_SIZE));
  const maxR = Math.min(ROOM_ROWS - 1, Math.floor((hitY + reach) / TILE_SIZE));
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      const cx = (c + 0.5) * TILE_SIZE;
      const cy = (r + 0.5) * TILE_SIZE;
      if (Math.hypot(cx - hitX, cy - hitY) > reach) continue;
      const ch = room.grid[r][c];
      if (ch === "B") {
        room.grid[r][c] = ".";
        addEvent(state, "bush");
        burstParticles(state, cx, cy, "#4ea867", 8);
        // Deterministic drop based on tile coordinates
        const dropKind = (r + c) % 3 === 0 ? "heart" : "gem";
        room.pickups.push({ kind: dropKind, x: cx, y: cy, r: 10 });
      } else if (ch === "C") {
        toggleCrystalSwitch(state, room, cx, cy);
      }
    }
  }

  // 2. Hit enemies
  for (const e of room.enemies) {
    if (!e.alive) continue;
    const dist = Math.hypot(e.x - hitX, e.y - hitY);
    if (dist <= reach + e.r * 0.7) {
      damageEnemy(state, room, e, dmg, e.x - p.x, e.y - p.y);
    }
  }

  return true;
}

export function triggerBoomerang(state) {
  const p = state.player;
  if (state.status !== "playing" || state.transition) return false;
  if (p.boomerang) return false;
  p.activeRelic = "boomerang";
  const dv = dirVector(p.dir);
  p.boomerang = {
    x: p.x + dv.x * 16,
    y: p.y + dv.y * 16,
    vx: dv.x * 340,
    vy: dv.y * 340,
    dist: 0,
    maxDist: 270,
    returning: false,
    spin: 0,
    carriedPickup: null,
  };
  addEvent(state, "boomerang");
  return true;
}

export function triggerLantern(state) {
  const p = state.player;
  if (state.status !== "playing" || state.transition) return false;
  if (p.lanternCooldown > 0) return false;
  p.activeRelic = "lantern";
  p.lanternTimer = 0.34;
  p.lanternCooldown = 0.44;
  addEvent(state, "lantern");

  const room = state.rooms[state.roomId];
  const dv = dirVector(p.dir);
  const fx = p.x + dv.x * 36;
  const fy = p.y + dv.y * 36;
  burstParticles(state, fx, fy, "#f5b841", 10);

  // Light any unlit brazier T or burn bush B within lantern flame cone
  for (let r = 0; r < ROOM_ROWS; r++) {
    for (let c = 0; c < ROOM_COLS; c++) {
      const ch = room.grid[r][c];
      if (ch !== "T" && ch !== "B") continue;
      const cx = (c + 0.5) * TILE_SIZE;
      const cy = (r + 0.5) * TILE_SIZE;
      if (Math.hypot(cx - fx, cy - fy) <= 46) {
        if (ch === "T") {
          room.grid[r][c] = "L";
          burstParticles(state, cx, cy, "#ff9f1c", 12);
          state.score += 75;
          checkRoomPuzzle(state, room);
        } else if (ch === "B") {
          room.grid[r][c] = ".";
          burstParticles(state, cx, cy, "#ff9f1c", 8);
        }
      }
    }
  }

  // Slight burn damage to enemies right in front
  for (const e of room.enemies) {
    if (!e.alive) continue;
    if (Math.hypot(e.x - fx, e.y - fy) <= 42 + e.r) {
      damageEnemy(state, room, e, 1, e.x - p.x, e.y - p.y);
    }
  }
  return true;
}

function toggleCrystalSwitch(state, room, cx, cy) {
  room.crystalState = room.crystalState === 0 ? 1 : 0;
  burstParticles(state, cx, cy, room.crystalState === 1 ? "#e63946" : "#2e86de", 12);
  addEvent(state, "secret");
  state.score += 50;
  checkRoomPuzzle(state, room);
}

function checkRoomPuzzle(state, room) {
  if (room.puzzleSolved || !room.puzzle) return;

  if (room.puzzle.type === "braziers") {
    let remaining = 0;
    for (let r = 0; r < ROOM_ROWS; r++) {
      for (let c = 0; c < ROOM_COLS; c++) {
        if (room.grid[r][c] === "T") remaining++;
      }
    }
    if (remaining === 0) {
      solveRoomPuzzle(state, room, "Secret Shrine Door Unlocked!");
    }
  } else if (room.puzzle.type === "switch") {
    // Solved when no "S" remains (covered by pushed block)
    let hasSwitch = false;
    for (let r = 0; r < ROOM_ROWS; r++) {
      for (let c = 0; c < ROOM_COLS; c++) {
        if (room.grid[r][c] === "S") hasSwitch = true;
      }
    }
    if (!hasSwitch) {
      solveRoomPuzzle(state, room, "Stone Gate Unlocked!");
    }
  } else if (room.puzzle.type === "shrine") {
    let unlit = 0;
    let openSwitch = 0;
    for (let r = 0; r < ROOM_ROWS; r++) {
      for (let c = 0; c < ROOM_COLS; c++) {
        if (room.grid[r][c] === "T") unlit++;
        if (room.grid[r][c] === "S") openSwitch++;
      }
    }
    if (unlit === 0 && openSwitch === 0) {
      solveRoomPuzzle(state, room, "Shrine Sanctum Unsealed!");
    }
  }
}

function solveRoomPuzzle(state, room, msg) {
  room.puzzleSolved = true;
  state.puzzlesSolved++;
  state.score += 250;
  for (let r = 0; r < ROOM_ROWS; r++) {
    for (let c = 0; c < ROOM_COLS; c++) {
      if (room.grid[r][c] === "G") {
        room.grid[r][c] = ".";
        burstParticles(state, (c + 0.5) * TILE_SIZE, (r + 0.5) * TILE_SIZE, "#f5b841", 14);
      }
    }
  }
  state.bannerText = msg;
  state.bannerTimer = 2.2;
  addEvent(state, "secret");
}

function damageEnemy(state, room, e, dmg, kx, ky) {
  if (!e.alive || e.hurtTimer > 0) return;
  // Boss takes full damage when stunned or phase-vulnerable; partial otherwise
  e.hp -= dmg;
  e.hurtTimer = 0.24;
  const len = Math.hypot(kx, ky) || 1;
  const knock = e.type === "boss" ? 55 : 190;
  e.vx = (kx / len) * knock;
  e.vy = (ky / len) * knock;
  burstParticles(state, e.x, e.y, "#f5b841", 8);
  addEvent(state, "hit");

  if (e.type === "boss" && e.hp > 0 && e.hp <= Math.ceil(e.maxHp * 0.55) && e.phase === 1) {
    e.phase = 2;
    state.bannerText = `${e.name} — Solar Tempest!`;
    state.bannerTimer = 2.0;
    addEvent(state, "boss_roar");
    // Spawn a crystal wisp minion
    room.enemies.push(makeEnemy({ type: "wisp", col: 3, row: 5 }, Date.now() % 100000));
  }

  if (e.hp <= 0) {
    e.alive = false;
    state.enemiesDefeated++;
    state.score += e.type === "boss" ? 1200 : 120;
    burstParticles(state, e.x, e.y, e.type === "boss" ? "#f5b841" : "#e63946", e.type === "boss" ? 28 : 14);

    if (e.type === "boss") {
      if (state.mode === "boss-rush" && state.bossRushWave < state.bossRushMaxWaves) {
        state.bossRushWave++;
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + 2);
        room.enemies = [makeEnemy({ type: "boss", col: 7, row: 3, tier: state.bossRushWave }, state.bossRushWave * 100)];
        state.bannerText = `Boss Rush • Wave ${state.bossRushWave}/${state.bossRushMaxWaves}`;
        state.bannerTimer = 2.2;
        addEvent(state, "boss_roar");
      } else {
        // Spawn Crown of Solara at center of Spire
        room.grid[5][7] = "A";
        room.puzzleSolved = true;
        state.bannerText = "Crown of Solara Revealed!";
        state.bannerTimer = 2.6;
        addEvent(state, "secret");
      }
    } else {
      room.pickups.push({ kind: state.enemiesDefeated % 2 === 0 ? "heart" : "gem", x: e.x, y: e.y, r: 10 });
    }
  }
}

export function hurtPlayer(state, amount, fromX, fromY) {
  const p = state.player;
  if (p.invuln > 0 || state.status !== "playing") return false;
  // Shield blocks frontal attacks
  if (p.shielding) {
    const dv = dirVector(p.dir);
    const dx = fromX - p.x;
    const dy = fromY - p.y;
    const dot = dx * dv.x + dy * dv.y;
    if (dot > 0) {
      addEvent(state, "parry");
      burstParticles(state, p.x + dv.x * 16, p.y + dv.y * 16, "#f5b841", 6);
      return false;
    }
  }
  p.hp = Math.max(0, p.hp - amount);
  p.invuln = 1.05;
  addEvent(state, "hurt");
  burstParticles(state, p.x, p.y, "#e63946", 10);
  if (p.hp <= 0) {
    state.status = "gameover";
    state.bannerText = "Fallen in the Spire — Press R to Retry";
    state.bannerTimer = 5;
  }
  return true;
}

function tryPushBlock(state, room, col, row, dir) {
  const dv = dirVector(dir);
  const targetC = col + dv.x;
  const targetR = row + dv.y;
  if (targetC <= 0 || targetC >= ROOM_COLS - 1 || targetR <= 0 || targetR >= ROOM_ROWS - 1) return false;
  const dest = room.grid[targetR][targetC];
  if (dest !== "." && dest !== "S" && dest !== "f") return false;

  room.grid[row][col] = ".";
  if (dest === "S") {
    // Block locks onto switch!
    room.grid[targetR][targetC] = "P";
    burstParticles(state, (targetC + 0.5) * TILE_SIZE, (targetR + 0.5) * TILE_SIZE, "#f5b841", 12);
    checkRoomPuzzle(state, room);
  } else {
    room.grid[targetR][targetC] = "P";
  }
  return true;
}

function collidesRoom(state, room, x, y, r, inputDir) {
  const corners = [
    [x - r, y - r],
    [x + r, y - r],
    [x - r, y + r],
    [x + r, y + r],
  ];
  for (const [cx, cy] of corners) {
    const col = Math.floor(cx / TILE_SIZE);
    const row = Math.floor(cy / TILE_SIZE);
    if (col < 0 || col >= ROOM_COLS || row < 0 || row >= ROOM_ROWS) continue;
    const ch = room.grid[row][col];
    if (ch === "D" && state.player.keys > 0) {
      // Auto-unlock door!
      state.player.keys--;
      room.grid[row][col] = ".";
      burstParticles(state, (col + 0.5) * TILE_SIZE, (row + 0.5) * TILE_SIZE, "#f5b841", 14);
      state.bannerText = "Door Unlocked!";
      state.bannerTimer = 1.6;
      addEvent(state, "secret");
      continue;
    }
    if (isTileSolid(room, ch)) {
      if (ch === "P" && inputDir) {
        return { hit: true, pushTarget: { col, row } };
      }
      return { hit: true, pushTarget: null };
    }
  }
  return { hit: false, pushTarget: null };
}

function startTransition(state, dir) {
  const meta = ROOM_META[state.roomId];
  const nextId = meta?.exits?.[dir];
  if (!nextId || !state.rooms[nextId]) return false;
  state.transition = { fromId: state.roomId, toId: nextId, dir, progress: 0 };
  state.player.boomerang = null;
  addEvent(state, "room_change", { toId: nextId });
  return true;
}

export function stepGame(state, input, dt = 1 / 60) {
  if (state.status !== "playing") {
    // Still tick particles gently
    updateParticles(state, dt);
    return state;
  }

  state.elapsed += dt;
  if (state.bannerTimer > 0) state.bannerTimer = Math.max(0, state.bannerTimer - dt);

  // Smooth room-to-room screen scroll transition
  if (state.transition) {
    state.transition.progress += dt / 0.34;
    if (state.transition.progress >= 1) {
      const { toId, dir } = state.transition;
      state.roomId = toId;
      state.rooms[toId].visited = true;
      const p = state.player;
      if (dir === "north") p.y = CANVAS_H - TILE_SIZE * 0.85;
      if (dir === "south") p.y = TILE_SIZE * 0.85;
      if (dir === "west")  p.x = CANVAS_W - TILE_SIZE * 0.85;
      if (dir === "east")  p.x = TILE_SIZE * 0.85;
      state.transition = null;
      state.bannerText = ROOM_META[toId]?.name || toId;
      state.bannerTimer = 1.9;
    }
    updateParticles(state, dt);
    return state;
  }

  const p = state.player;
  const room = state.rooms[state.roomId];

  if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
  if (p.swordTimer > 0) p.swordTimer = Math.max(0, p.swordTimer - dt);
  if (p.swordCooldown > 0) p.swordCooldown = Math.max(0, p.swordCooldown - dt);
  if (p.lanternTimer > 0) p.lanternTimer = Math.max(0, p.lanternTimer - dt);
  if (p.lanternCooldown > 0) p.lanternCooldown = Math.max(0, p.lanternCooldown - dt);
  if (p.parryWindow > 0) p.parryWindow = Math.max(0, p.parryWindow - dt);

  // Shield input
  const wasShielding = p.shielding;
  p.shielding = Boolean(input.shield);
  if (p.shielding && !wasShielding) {
    p.parryWindow = 0.28;
  }

  // Sword hold-to-charge spin attack
  if (input.swordHeld) {
    p.swordCharge = Math.min(0.6, p.swordCharge + dt);
  } else if (p.swordCharge >= 0.52) {
    triggerSwordSlash(state, true);
  } else {
    p.swordCharge = 0;
  }

  if (input.swordPress) triggerSwordSlash(state, false);
  if (input.boomerangPress) triggerBoomerang(state);
  if (input.lanternPress) triggerLantern(state);

  // Movement
  let mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let my = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (mx !== 0 && my !== 0) {
    mx *= 0.7071;
    my *= 0.7071;
  }

  let moveDir = null;
  if (Math.abs(mx) > Math.abs(my)) moveDir = mx > 0 ? "east" : "west";
  else if (Math.abs(my) > 0) moveDir = my > 0 ? "south" : "north";
  if (moveDir) {
    p.dir = moveDir;
    p.walkAnim += dt * 10;
  }

  const spd = p.shielding ? p.speed * 0.58 : p.speed;
  const nx = p.x + mx * spd * dt;
  const ny = p.y + my * spd * dt;

  // Separate axis collision + push-block detection
  let pushedBlock = null;
  if (mx !== 0) {
    const cx = collidesRoom(state, room, nx, p.y, p.r, mx > 0 ? "east" : "west");
    if (!cx.hit) {
      p.x = nx;
    } else if (cx.pushTarget) {
      pushedBlock = { ...cx.pushTarget, dir: mx > 0 ? "east" : "west" };
    }
  }
  if (my !== 0) {
    const cy = collidesRoom(state, room, p.x, ny, p.r, my > 0 ? "south" : "north");
    if (!cy.hit) {
      p.y = ny;
    } else if (cy.pushTarget) {
      pushedBlock = { ...cy.pushTarget, dir: my > 0 ? "south" : "north" };
    }
  }

  if (pushedBlock) {
    p.pushTimer += dt;
    if (p.pushTimer >= 0.22) {
      tryPushBlock(state, room, pushedBlock.col, pushedBlock.row, pushedBlock.dir);
      p.pushTimer = 0;
    }
  } else {
    p.pushTimer = 0;
  }

  // Room boundary exits
  if (p.y < 18 && startTransition(state, "north")) return state;
  if (p.y > CANVAS_H - 18 && startTransition(state, "south")) return state;
  if (p.x < 18 && startTransition(state, "west")) return state;
  if (p.x > CANVAS_W - 18 && startTransition(state, "east")) return state;
  p.x = Math.max(16, Math.min(CANVAS_W - 16, p.x));
  p.y = Math.max(16, Math.min(CANVAS_H - 16, p.y));

  // Tile pickups under player (K, H, A)
  const pc = Math.floor(p.x / TILE_SIZE);
  const pr = Math.floor(p.y / TILE_SIZE);
  if (pr >= 0 && pr < ROOM_ROWS && pc >= 0 && pc < ROOM_COLS) {
    const tile = room.grid[pr][pc];
    if (tile === "K") {
      room.grid[pr][pc] = ".";
      p.keys++;
      state.score += 150;
      addEvent(state, "key");
      burstParticles(state, p.x, p.y, "#f5b841", 10);
    } else if (tile === "H") {
      room.grid[pr][pc] = ".";
      p.maxHp = Math.min(12, p.maxHp + 2);
      p.hp = p.maxHp;
      state.score += 300;
      state.bannerText = "Heart Container Acquired!";
      state.bannerTimer = 2.0;
      addEvent(state, "secret");
      burstParticles(state, p.x, p.y, "#e63946", 14);
    } else if (tile === "A") {
      room.grid[pr][pc] = ".";
      state.status = "victory";
      state.score += 1000 + p.hp * 100 + p.gems * 25;
      state.bannerText = state.mode === "daily" ? "Daily Shrine Cleared!" : "Solara Restored!";
      state.bannerTimer = 6.0;
      addEvent(state, "victory");
      burstParticles(state, p.x, p.y, "#f5b841", 28);
    }
  }

  // Loose pickups
  for (let i = room.pickups.length - 1; i >= 0; i--) {
    const pk = room.pickups[i];
    if (Math.hypot(pk.x - p.x, pk.y - p.y) <= p.r + pk.r + 4) {
      collectPickup(state, pk);
      room.pickups.splice(i, 1);
    }
  }

  // Update Boomerang
  if (p.boomerang) {
    const bm = p.boomerang;
    bm.spin += dt * 22;
    if (!bm.returning) {
      bm.x += bm.vx * dt;
      bm.y += bm.vy * dt;
      bm.dist += Math.hypot(bm.vx * dt, bm.vy * dt);
      const bc = Math.floor(bm.x / TILE_SIZE);
      const br = Math.floor(bm.y / TILE_SIZE);
      if (bc < 0 || bc >= ROOM_COLS || br < 0 || br >= ROOM_ROWS) {
        bm.returning = true;
      } else {
        const ch = room.grid[br][bc];
        if (ch === "#") {
          bm.returning = true;
        } else if (ch === "C") {
          toggleCrystalSwitch(state, room, (bc + 0.5) * TILE_SIZE, (br + 0.5) * TILE_SIZE);
          bm.returning = true;
        } else if (ch === "K" && !bm.carriedPickup) {
          room.grid[br][bc] = ".";
          bm.carriedPickup = { kind: "key" };
          bm.returning = true;
        }
      }
      if (bm.dist >= bm.maxDist) bm.returning = true;
    } else {
      const dx = p.x - bm.x;
      const dy = p.y - bm.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 22) {
        if (bm.carriedPickup) collectPickup(state, bm.carriedPickup);
        p.boomerang = null;
      } else {
        bm.x += (dx / dist) * 380 * dt;
        bm.y += (dy / dist) * 380 * dt;
      }
    }

    if (p.boomerang) {
      // Stun enemies
      for (const e of room.enemies) {
        if (!e.alive) continue;
        if (Math.hypot(e.x - bm.x, e.y - bm.y) <= e.r + 14) {
          e.stun = Math.max(e.stun, e.type === "boss" ? 1.8 : 2.6);
          burstParticles(state, e.x, e.y, "#5ce1e6", 6);
          bm.returning = true;
        }
      }
      // Grab loose pickups
      if (!bm.carriedPickup) {
        for (let i = room.pickups.length - 1; i >= 0; i--) {
          const pk = room.pickups[i];
          if (Math.hypot(pk.x - bm.x, pk.y - bm.y) <= 20) {
            bm.carriedPickup = pk;
            room.pickups.splice(i, 1);
            bm.returning = true;
            break;
          }
        }
      }
    }
  }

  // Update Enemies
  for (const e of room.enemies) {
    if (!e.alive) continue;
    if (e.hurtTimer > 0) e.hurtTimer = Math.max(0, e.hurtTimer - dt);
    if (e.stun > 0) {
      e.stun = Math.max(0, e.stun - dt);
      e.vx *= 0.85;
      e.vy *= 0.85;
    } else {
      updateEnemyAI(state, room, e, dt);
    }

    // Apply velocity with tile collision
    const ex = e.x + e.vx * dt;
    const ey = e.y + e.vy * dt;
    if (e.type === "wisp" || e.type === "boss") {
      e.x = Math.max(TILE_SIZE + e.r, Math.min(CANVAS_W - TILE_SIZE - e.r, ex));
      e.y = Math.max(TILE_SIZE + e.r, Math.min(CANVAS_H - TILE_SIZE - e.r, ey));
    } else {
      if (!collidesRoom(state, room, ex, e.y, e.r * 0.85, null).hit) e.x = ex;
      else e.vx = -e.vx;
      if (!collidesRoom(state, room, e.x, ey, e.r * 0.85, null).hit) e.y = ey;
      else e.vy = -e.vy;
    }

    // Contact damage with player
    if (e.stun <= 0 && Math.hypot(e.x - p.x, e.y - p.y) < e.r + p.r - 2) {
      hurtPlayer(state, 1, e.x, e.y);
    }
  }

  // Update Projectiles
  for (let i = room.projectiles.length - 1; i >= 0; i--) {
    const prj = room.projectiles[i];
    prj.x += prj.vx * dt;
    prj.y += prj.vy * dt;
    prj.life -= dt;
    const pc2 = Math.floor(prj.x / TILE_SIZE);
    const pr2 = Math.floor(prj.y / TILE_SIZE);
    if (prj.life <= 0 || pc2 < 0 || pc2 >= ROOM_COLS || pr2 < 0 || pr2 >= ROOM_ROWS || room.grid[pr2][pc2] === "#") {
      room.projectiles.splice(i, 1);
      continue;
    }

    if (!prj.reflected) {
      if (Math.hypot(prj.x - p.x, prj.y - p.y) <= p.r + prj.r) {
        if (p.shielding) {
          // PARRY / REFLECT!
          prj.reflected = true;
          prj.vx = -prj.vx * 1.65;
          prj.vy = -prj.vy * 1.65;
          prj.life = 2.0;
          state.parries++;
          state.score += 100;
          addEvent(state, "parry");
          burstParticles(state, prj.x, prj.y, "#f5b841", 10);
        } else {
          hurtPlayer(state, 1, prj.x, prj.y);
          room.projectiles.splice(i, 1);
        }
      }
    } else {
      // Reflected projectile damages & stuns enemies / boss!
      for (const e of room.enemies) {
        if (!e.alive) continue;
        if (Math.hypot(prj.x - e.x, prj.y - e.y) <= e.r + prj.r) {
          if (e.type === "boss") e.stun = 2.2;
          damageEnemy(state, room, e, 2, prj.vx, prj.vy);
          room.projectiles.splice(i, 1);
          break;
        }
      }
    }
  }

  updateParticles(state, dt);
  return state;
}

function collectPickup(state, pk) {
  const p = state.player;
  if (pk.kind === "heart") {
    p.hp = Math.min(p.maxHp, p.hp + 2);
    state.score += 25;
    addEvent(state, "heart");
  } else if (pk.kind === "key") {
    p.keys++;
    state.score += 150;
    addEvent(state, "key");
  } else {
    p.gems++;
    state.score += 40;
    addEvent(state, "gem");
  }
}

function updateEnemyAI(state, room, e, dt) {
  const p = state.player;
  const dx = p.x - e.x;
  const dy = p.y - e.y;
  const dist = Math.hypot(dx, dy) || 1;
  e.aiTimer -= dt;

  if (e.type === "slime") {
    if (e.aiTimer <= 0) {
      e.aiTimer = 1.1;
      e.vx = (dx / dist) * 62;
      e.vy = (dy / dist) * 62;
    } else {
      e.vx *= 0.96;
      e.vy *= 0.96;
    }
  } else if (e.type === "octo") {
    e.vx *= 0.85;
    e.vy *= 0.85;
    if (e.aiTimer <= 0) {
      e.aiTimer = 2.1;
      const spd = 210;
      room.projectiles.push({
        x: e.x,
        y: e.y,
        vx: (dx / dist) * spd,
        vy: (dy / dist) * spd,
        r: 7,
        life: 3.0,
        reflected: false,
        color: "#e67e22",
      });
    }
  } else if (e.type === "wisp") {
    e.vx = (dx / dist) * 76;
    e.vy = (dy / dist) * 76;
  } else if (e.type === "knight") {
    e.vx = (dx / dist) * 86;
    e.vy = (dy / dist) * 86;
  } else if (e.type === "boss") {
    e.angle += dt * (e.phase === 2 ? 2.4 : 1.4);
    const orbitX = CANVAS_W * 0.5 + Math.cos(e.angle) * 165;
    const orbitY = CANVAS_H * 0.36 + Math.sin(e.angle * 1.3) * 85;
    e.vx = (orbitX - e.x) * (e.phase === 2 ? 2.6 : 1.8);
    e.vy = (orbitY - e.y) * (e.phase === 2 ? 2.6 : 1.8);

    if (e.aiTimer <= 0) {
      e.aiTimer = e.phase === 2 ? 1.45 : 1.95;
      const baseAngle = Math.atan2(dy, dx);
      const spread = e.phase === 2 ? [-0.28, 0, 0.28] : [0];
      const spd = e.phase === 2 ? 245 : 205;
      for (const off of spread) {
        room.projectiles.push({
          x: e.x,
          y: e.y,
          vx: Math.cos(baseAngle + off) * spd,
          vy: Math.sin(baseAngle + off) * spd,
          r: 9,
          life: 3.4,
          reflected: false,
          color: "#f5b841",
        });
      }
    }
  }
}

function updateParticles(state, dt) {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.life -= dt;
    if (pt.life <= 0) state.particles.splice(i, 1);
  }
}

export function serializeAdventureSave(state) {
  const visitedRooms = Object.values(state.rooms).filter((r) => r.visited).map((r) => r.id);
  const solvedRooms = Object.values(state.rooms).filter((r) => r.puzzleSolved).map((r) => r.id);
  return {
    mode: state.mode,
    roomId: state.roomId,
    hp: state.player.hp,
    maxHp: state.player.maxHp,
    keys: state.player.keys,
    gems: state.player.gems,
    score: state.score,
    elapsed: Math.round(state.elapsed),
    visitedRooms,
    solvedRooms,
  };
}

export function buildSolaraShareCard(state, streak = 1) {
  const heartsFull = Math.ceil(state.player.hp / 2);
  const heartsMax = Math.ceil(state.player.maxHp / 2);
  const stars = state.elapsed <= 45 && state.player.hp >= state.player.maxHp - 2 ? 3 : state.elapsed <= 90 ? 2 : 1;
  return formatShareCard({
    title: "Solara: Echoes of the Spire",
    dateStr: state.mode === "daily" ? state.dateStr : null,
    mode: state.mode === "daily" ? "Daily Shrine" : state.mode === "boss-rush" ? "Boss Rush" : "Spire Adventure",
    moves: Math.round(state.elapsed),
    par: 45,
    stars,
    streak,
    rows: [
      "🟩".repeat(heartsFull) + "⬛".repeat(Math.max(0, heartsMax - heartsFull)),
      `⚔️ ${state.enemiesDefeated}  🛡️ ${state.parries}  💎 ${state.player.gems}  ⏱️ ${Math.round(state.elapsed)}s`,
    ],
  });
}

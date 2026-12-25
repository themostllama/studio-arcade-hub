// VaultStack — isomorphic rules engine.
// 10x16 Swiss bank-vault well. Seeded 7-bag of $LLAMA gold ingots, brass ledger
// polyominoes, and diamond-hand keystones. Fictional arcade points only.
// Zero deps. PRNG matches ForgeKit core (FNV-1a + mulberry32).

export const COLS = 10;
export const ROWS = 16;
export const DISCLAIMER = "Fictional Arcade Points · Not Real Crypto";

export const TYPES = ["I", "O", "T", "S", "Z", "J", "L"];

export const FAMILY = {
  I: "gold",
  O: "gold",
  T: "brass",
  S: "brass",
  Z: "brass",
  J: "keystone",
  L: "keystone"
};

export const FAMILY_LABEL = {
  gold: "$LLAMA GOLD INGOT",
  brass: "BRASS LEDGER",
  keystone: "DIAMOND-HAND KEYSTONE"
};

const BASE_SHAPES = {
  I: [[0, 0], [1, 0], [2, 0], [3, 0]],
  O: [[0, 0], [1, 0], [0, 1], [1, 1]],
  T: [[0, 0], [1, 0], [2, 0], [1, 1]],
  S: [[1, 0], [2, 0], [0, 1], [1, 1]],
  Z: [[0, 0], [1, 0], [1, 1], [2, 1]],
  J: [[0, 0], [0, 1], [1, 1], [2, 1]],
  L: [[2, 0], [0, 1], [1, 1], [2, 1]]
};

export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dailySeed(dateStr, salt = "vaultstack") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) {
    throw new Error("dailySeed requires YYYY-MM-DD, got: " + dateStr);
  }
  const seed = hashString(salt + "::" + dateStr);
  return { dateStr, salt, seed, rng: mulberry32(seed) };
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function addDaysUtc(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function normalize(cells) {
  let minX = Infinity, minY = Infinity;
  for (const [x, y] of cells) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
  }
  const out = cells.map(([x, y]) => [x - minX, y - minY]);
  out.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return out;
}

function rotateCW(cells) {
  return normalize(cells.map(([x, y]) => [-y, x]));
}

const ROTATIONS = {};
for (const t of TYPES) {
  const rots = [];
  let cur = normalize(BASE_SHAPES[t]);
  for (let i = 0; i < 4; i++) {
    const key = JSON.stringify(cur);
    if (!rots.some((r) => JSON.stringify(r) === key)) rots.push(cur);
    cur = rotateCW(cur);
  }
  ROTATIONS[t] = rots;
}

export function rotationsOf(type) {
  return ROTATIONS[type];
}

export function shapeOf(type, rot) {
  const rots = ROTATIONS[type];
  return rots[((rot % rots.length) + rots.length) % rots.length];
}

export function emptyBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function boardFromRows(rows) {
  if (!Array.isArray(rows) || rows.length !== ROWS) throw new Error("board needs " + ROWS + " rows");
  return rows.map((line) => {
    const s = String(line);
    if (s.length !== COLS) throw new Error("row width " + s.length);
    return [...s].map((ch) => (ch === "." ? null : ch));
  });
}

export function boardKey(board) {
  let s = "";
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) s += board[r][c] || ".";
  }
  return s;
}

export function createBag(seed) {
  const rng = mulberry32(hashString(String(seed)));
  let bag = [];
  const drawn = [];
  function refill() {
    bag = TYPES.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = bag[i];
      bag[i] = bag[j];
      bag[j] = tmp;
    }
  }
  return {
    next() {
      if (bag.length === 0) refill();
      const t = bag.shift();
      drawn.push(t);
      return t;
    },
    drawn
  };
}

export function sequenceFromSeed(seed, count) {
  const bag = createBag(seed);
  const out = [];
  for (let i = 0; i < count; i++) out.push(bag.next());
  return out;
}

function cellsOf(piece) {
  return shapeOf(piece.type, piece.rot).map(([x, y]) => [piece.x + x, piece.y + y]);
}

export function collides(board, piece) {
  for (const [x, y] of cellsOf(piece)) {
    if (x < 0 || x >= COLS || y >= ROWS) return true;
    if (y < 0) continue;
    if (board[y][x]) return true;
  }
  return false;
}

export function spawnPiece(type) {
  const shape = shapeOf(type, 0);
  let maxX = 0;
  for (const [x] of shape) if (x > maxX) maxX = x;
  const width = maxX + 1;
  return { type, rot: 0, x: Math.floor((COLS - width) / 2), y: 0 };
}

const KICKS = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [-1, -1], [1, -1]];

export function tryRotate(board, piece, dir = 1) {
  const rots = ROTATIONS[piece.type];
  const nextRot = (piece.rot + (dir >= 0 ? 1 : rots.length - 1)) % rots.length;
  for (const [kx, ky] of KICKS) {
    const cand = { type: piece.type, rot: nextRot, x: piece.x + kx, y: piece.y + ky };
    if (!collides(board, cand)) return cand;
  }
  return null;
}

export function clearShelves(board) {
  const kept = [];
  const clearedRows = [];
  for (let r = 0; r < ROWS; r++) {
    if (board[r].every((c) => c)) clearedRows.push(r);
    else kept.push(board[r]);
  }
  const cleared = clearedRows.length;
  while (kept.length < ROWS) kept.unshift(Array(COLS).fill(null));
  return { board: kept, cleared, clearedRows };
}

const SHELF_BASE = [0, 100, 300, 500, 800];

export function scoreSeal(cleared, comboAfter) {
  if (cleared <= 0) return 0;
  const base = SHELF_BASE[Math.min(4, cleared)] || 800;
  return base * Math.max(1, comboAfter);
}

function refillQueue(game) {
  while (game.queue.length < 5) {
    if (game.fixedQueue) {
      if (game.fixedIndex >= game.fixedQueue.length) break;
      game.queue.push(game.fixedQueue[game.fixedIndex++]);
    } else {
      game.queue.push(game.bag.next());
    }
  }
}

function spawnNext(game) {
  refillQueue(game);
  if (game.queue.length === 0) {
    game.piece = null;
    game.over = true;
    game.won = game.shelves >= game.goal && game.goal > 0;
    game.reason = game.won ? "sealed" : "budget";
    return false;
  }
  const type = game.queue.shift();
  refillQueue(game);
  const piece = spawnPiece(type);
  game.piece = piece;
  game.piecesPlaced = game.piecesPlaced; // keep
  if (collides(game.board, piece)) {
    game.over = true;
    game.piece = null;
    game.won = false;
    game.reason = "topout";
    return false;
  }
  return true;
}

export function createGame(opts = {}) {
  const mode = opts.mode || "endless";
  const seed = String(opts.seed || "reserve");
  const game = {
    mode,
    seed,
    board: opts.board ? cloneBoard(opts.board) : emptyBoard(),
    bag: createBag(seed),
    fixedQueue: opts.queue ? opts.queue.slice() : null,
    fixedIndex: 0,
    queue: [],
    piece: null,
    hold: null,
    holdUsed: false,
    score: 0,
    shelves: 0,
    combo: 0,
    maxCombo: 0,
    multiplier: 1,
    piecesPlaced: 0,
    goal: opts.goal || 0,
    budget: opts.budget || 0,
    over: false,
    won: false,
    reason: null,
    lastClear: 0,
    seals: []
  };
  if (game.fixedQueue) game.fixedIndex = 0;
  spawnNext(game);
  return game;
}

export function cloneGame(game) {
  return {
    ...game,
    board: cloneBoard(game.board),
    bag: game.bag,
    fixedQueue: game.fixedQueue ? game.fixedQueue.slice() : null,
    queue: game.queue.slice(),
    piece: game.piece ? { ...game.piece } : null,
    seals: game.seals.slice()
  };
}

export function movePiece(game, dx, dy) {
  if (game.over || !game.piece) return { moved: false };
  const cand = { ...game.piece, x: game.piece.x + dx, y: game.piece.y + dy };
  if (collides(game.board, cand)) return { moved: false };
  game.piece = cand;
  return { moved: true };
}

export function rotatePiece(game, dir = 1) {
  if (game.over || !game.piece) return { rotated: false };
  const next = tryRotate(game.board, game.piece, dir);
  if (!next) return { rotated: false };
  game.piece = next;
  return { rotated: true };
}

export function ghostY(game) {
  if (!game.piece) return 0;
  let y = game.piece.y;
  while (!collides(game.board, { ...game.piece, y: y + 1 })) y++;
  return y;
}

function lockPiece(game) {
  const piece = game.piece;
  for (const [x, y] of cellsOf(piece)) {
    if (y >= 0 && y < ROWS && x >= 0 && x < COLS) game.board[y][x] = piece.type;
  }
  game.piecesPlaced += 1;
  game.holdUsed = false;
  const cleared = clearShelves(game.board);
  game.board = cleared.board;
  game.lastClear = cleared.cleared;
  let gained = 0;
  if (cleared.cleared > 0) {
    game.combo += 1;
    game.maxCombo = Math.max(game.maxCombo, game.combo);
    game.multiplier = game.combo;
    gained = scoreSeal(cleared.cleared, game.multiplier);
    game.score += gained;
    game.shelves += cleared.cleared;
    game.seals.push({ cleared: cleared.cleared, multiplier: game.multiplier, gained });
  } else {
    game.combo = 0;
    game.multiplier = 1;
    game.score += 4;
  }
  // Packing challenges and the Daily Vault run until the piece budget closes,
  // so sealing the goal does not cut the vault short.
  if (game.budget > 0 && game.piecesPlaced >= game.budget) {
    game.over = true;
    game.won = game.goal > 0 ? game.shelves >= game.goal : true;
    game.reason = "budget";
    game.piece = null;
    return { locked: true, cleared: cleared.cleared, gained, rows: cleared.clearedRows };
  }
  spawnNext(game);
  return { locked: true, cleared: cleared.cleared, gained, rows: cleared.clearedRows };
}

export function softDrop(game) {
  if (game.over || !game.piece) return { moved: false, locked: false };
  const cand = { ...game.piece, y: game.piece.y + 1 };
  if (!collides(game.board, cand)) {
    game.piece = cand;
    game.score += 1;
    return { moved: true, locked: false };
  }
  return { moved: false, ...lockPiece(game) };
}

export function stepFall(game) {
  if (game.over || !game.piece) return { moved: false, locked: false };
  const cand = { ...game.piece, y: game.piece.y + 1 };
  if (!collides(game.board, cand)) {
    game.piece = cand;
    return { moved: true, locked: false };
  }
  return { moved: false, ...lockPiece(game) };
}

export function hardDrop(game) {
  if (game.over || !game.piece) return { locked: false, dropped: 0 };
  let dropped = 0;
  while (!collides(game.board, { ...game.piece, y: game.piece.y + 1 })) {
    game.piece = { ...game.piece, y: game.piece.y + 1 };
    dropped++;
  }
  game.score += dropped * 2;
  const locked = lockPiece(game);
  return { dropped, ...locked };
}

export function holdPiece(game) {
  if (game.over || !game.piece || game.holdUsed) return { held: false };
  const current = game.piece.type;
  if (game.hold) {
    const swap = game.hold;
    game.hold = current;
    const piece = spawnPiece(swap);
    if (collides(game.board, piece)) {
      game.hold = swap;
      return { held: false };
    }
    game.piece = piece;
  } else {
    game.hold = current;
    spawnNext(game);
  }
  game.holdUsed = true;
  return { held: true };
}

// Reachable lock placements, including slides and tucks before lock.
export function enumeratePlacements(board, type) {
  const start = spawnPiece(type);
  if (collides(board, start)) return [];
  const seen = new Set();
  const q = [start];
  seen.add(start.x + "," + start.y + "," + start.rot);
  const locks = [];
  const lockSeen = new Set();
  while (q.length) {
    const cur = q.shift();
    const grounded = collides(board, { ...cur, y: cur.y + 1 });
    if (grounded) {
      const key = cellsOf(cur).map((p) => p.join(",")).sort().join("|");
      if (!lockSeen.has(key)) {
        lockSeen.add(key);
        locks.push({ type, rot: cur.rot, x: cur.x, y: cur.y });
      }
    }
    const nexts = [
      { ...cur, x: cur.x - 1 },
      { ...cur, x: cur.x + 1 },
      { ...cur, y: cur.y + 1 }
    ];
    const rot = tryRotate(board, cur, 1);
    if (rot) nexts.push(rot);
    for (const n of nexts) {
      if (n.y < -2) continue;
      if (collides(board, n)) continue;
      const k = n.x + "," + n.y + "," + n.rot;
      if (seen.has(k)) continue;
      seen.add(k);
      q.push(n);
    }
  }
  return locks;
}

export function applyPlacement(board, placement) {
  const piece = { type: placement.type, rot: placement.rot, x: placement.x, y: placement.y };
  const next = cloneBoard(board);
  for (const [x, y] of cellsOf(piece)) {
    if (y >= 0 && y < ROWS && x >= 0 && x < COLS) next[y][x] = piece.type;
  }
  const cleared = clearShelves(next);
  return { board: cleared.board, cleared: cleared.cleared };
}

export function solvePacking(board, queue, goal, opts = {}) {
  const nodeLimit = opts.nodeLimit || 80000;
  let nodes = 0;
  const memo = new Set();
  let found = null;

  function dfs(b, index, shelves, path) {
    if (found) return;
    if (shelves >= goal) {
      found = path.slice();
      return;
    }
    if (index >= queue.length) return;
    if (nodes++ > nodeLimit) return;
    const key = boardKey(b) + "#" + index + "#" + shelves;
    if (memo.has(key)) return;
    memo.add(key);
    const type = queue[index];
    const places = enumeratePlacements(b, type);
    const ranked = places.map((p) => {
      const applied = applyPlacement(b, p);
      return { p, applied };
    });
    ranked.sort((a, c) => c.applied.cleared - a.applied.cleared);
    for (const item of ranked) {
      path.push({ type, rot: item.p.rot, x: item.p.x, y: item.p.y, cleared: item.applied.cleared });
      dfs(item.applied.board, index + 1, shelves + item.applied.cleared, path);
      path.pop();
      if (found) return;
    }
  }

  dfs(cloneBoard(board), 0, 0, []);
  return { ok: Boolean(found), solution: found || [], nodes, goal };
}

export function replaySolution(board, queue, solution) {
  let b = cloneBoard(board);
  let shelves = 0;
  const steps = [];
  for (let i = 0; i < solution.length; i++) {
    const type = queue[i];
    const step = solution[i];
    if (!type || step.type !== type) return { ok: false, shelves, reason: "piece mismatch at " + i };
    const legal = enumeratePlacements(b, type).some((p) => p.rot === step.rot && p.x === step.x && p.y === step.y);
    if (!legal) return { ok: false, shelves, reason: "illegal placement at " + i };
    const applied = applyPlacement(b, step);
    b = applied.board;
    shelves += applied.cleared;
    steps.push(applied.cleared);
  }
  return { ok: true, shelves, board: b, steps };
}

function dropTypeOnFloor(type, rot, x) {
  const piece = { type, rot, x, y: 0 };
  const board = emptyBoard();
  if (collides(board, piece)) return null;
  while (!collides(board, { ...piece, y: piece.y + 1 })) piece.y += 1;
  return piece;
}

// Build a vault whose bottom shelf is completed by one reachable placement of `type`.
export function scaffoldForPiece(type) {
  const rots = ROTATIONS[type];
  for (let rot = 0; rot < rots.length; rot++) {
    for (let x = -2; x < COLS; x++) {
      const landed = dropTypeOnFloor(type, rot, x);
      if (!landed) continue;
      const cells = cellsOf(landed);
      if (cells.some(([cx, cy]) => cx < 0 || cx >= COLS || cy < 0 || cy >= ROWS)) continue;
      const bottomCells = cells.filter(([, cy]) => cy === ROWS - 1).map(([cx]) => cx);
      if (bottomCells.length === 0) continue;
      const board = emptyBoard();
      const occupied = new Set(cells.map(([cx, cy]) => cx + "," + cy));
      for (let c = 0; c < COLS; c++) {
        if (!occupied.has(c + "," + (ROWS - 1))) board[ROWS - 1][c] = "T";
      }
      // stamp a couple of serial-looking brass/gold neighbors above, without filling a shelf
      if (board[ROWS - 2].every((v) => !v)) {
        // leave upper row empty unless piece occupies it; no extra fill
      }
      const piece = spawnPiece(type);
      if (collides(board, piece)) continue;
      const placements = enumeratePlacements(board, type);
      const hit = placements.find((p) => p.rot === landed.rot && p.x === landed.x && p.y === landed.y);
      if (!hit) continue;
      const applied = applyPlacement(board, hit);
      if (applied.cleared >= 1) {
        return { board, placement: hit, cleared: applied.cleared };
      }
    }
  }
  return null;
}

export const CHALLENGE_SPECS = [
  { id: 1, name: "Night Deposit", brief: "Seat the opening bullion so the bottom shelf seals.", seed: "vault-challenge-1", pieces: 3, goal: 1 },
  { id: 2, name: "Ledger Shelf", brief: "Pack the brass ledger run and bank one sealed shelf.", seed: "vault-challenge-2", pieces: 4, goal: 1 },
  { id: 3, name: "Keystone Lock", brief: "Drop the diamond-hand keystone into the waiting gap.", seed: "vault-challenge-3", pieces: 4, goal: 1 },
  { id: 4, name: "Double Seal", brief: "Chain shelf seals. Two shelves bank a Vault Multiplier.", seed: "vault-challenge-4", pieces: 6, goal: 2 },
  { id: 5, name: "Reserve Cage", brief: "Work the seeded 7-bag through a tighter reserve.", seed: "vault-challenge-5", pieces: 7, goal: 2 },
  { id: 6, name: "Master Vault", brief: "Seal three shelves before the packing budget closes.", seed: "vault-challenge-6", pieces: 8, goal: 3 }
];

function wellOpen(board, cols, topRow) {
  for (let r = topRow; r < ROWS; r++) {
    for (const c of cols) if (board[r][c]) return false;
  }
  return true;
}

function buildWell(kind) {
  const board = emptyBoard();
  if (kind === "O") {
    const cols = [8, 9];
    for (let r = ROWS - 2; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) board[r][c] = cols.includes(c) ? null : (c % 2 === 0 ? "T" : "S");
    }
    // titanium ledger caps on the rim, leaving the well mouth open
    board[ROWS - 3][0] = "J";
    board[ROWS - 3][1] = "J";
    board[ROWS - 3][2] = "L";
    return { board, cols, topRow: ROWS - 2, sealer: "O", clears: 2 };
  }
  const cols = [9];
  for (let r = ROWS - 4; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) board[r][c] = cols.includes(c) ? null : ((r + c) % 3 === 0 ? "I" : c % 2 === 0 ? "T" : "Z");
  }
  board[ROWS - 5][0] = "L";
  board[ROWS - 5][1] = "L";
  board[ROWS - 5][2] = "J";
  return { board, cols, topRow: ROWS - 4, sealer: "I", clears: 4 };
}

function placementRecord(type, p, cleared) {
  return { type, rot: p.rot, x: p.x, y: p.y, cleared };
}

function parkPiece(board, type, well) {
  const places = enumeratePlacements(board, type);
  const ranked = [];
  for (const p of places) {
    const applied = applyPlacement(board, p);
    if (applied.cleared !== 0) continue;
    if (!wellOpen(applied.board, well.cols, well.topRow)) continue;
    const right = p.x + Math.max(...shapeOf(type, p.rot).map((c) => c[0]));
    ranked.push({ p, applied, right });
  }
  ranked.sort((a, b) => a.right - b.right || a.p.y - b.p.y);
  return ranked[0] || null;
}

function sealWell(board, type, well) {
  const places = enumeratePlacements(board, type);
  let best = null;
  for (const p of places) {
    const applied = applyPlacement(board, p);
    if (applied.cleared >= well.clears && (!best || applied.cleared > best.applied.cleared)) {
      best = { p, applied };
    }
  }
  return best;
}

// Construct a verified packing line: park the prefix on the left rim, then
// drop the sealer into a well that completes 2 shelves (O) or 4 shelves (I).
export function constructWellSolution(queue, goal) {
  const want = goal >= 3 ? "I" : "O";
  const well = buildWell(want);
  const idx = queue.indexOf(want);
  if (idx < 0) return { ok: false, board: well.board, solution: [], reason: "missing " + want };
  let board = cloneBoard(well.board);
  const solution = [];
  for (let i = 0; i < idx; i++) {
    const parked = parkPiece(board, queue[i], well);
    if (!parked) return { ok: false, board: well.board, solution, reason: "park failed at " + i };
    solution.push(placementRecord(queue[i], parked.p, parked.applied.cleared));
    board = parked.applied.board;
  }
  const sealed = sealWell(board, want, well);
  if (!sealed) return { ok: false, board: well.board, solution, reason: "seal failed" };
  solution.push(placementRecord(want, sealed.p, sealed.applied.cleared));
  const replay = replaySolution(well.board, queue, solution);
  const ok = replay.ok && replay.shelves >= goal;
  return { ok, board: well.board, solution, shelves: replay.shelves, reason: ok ? null : "replay short" };
}

function constructSingle(queue) {
  const scaffold = scaffoldForPiece(queue[0]);
  if (!scaffold) return { ok: false, board: emptyBoard(), solution: [], shelves: 0 };
  const solution = [placementRecord(queue[0], scaffold.placement, scaffold.cleared)];
  const replay = replaySolution(scaffold.board, queue, solution);
  return { ok: replay.ok && replay.shelves >= 1, board: scaffold.board, solution, shelves: replay.shelves };
}

const challengeCache = new Map();

export function getChallenge(id) {
  const spec = CHALLENGE_SPECS.find((s) => s.id === Number(id));
  if (!spec) return null;
  if (challengeCache.has(spec.id)) return challengeCache.get(spec.id);
  const queue = sequenceFromSeed(spec.seed, spec.pieces);
  const built = spec.goal <= 1 ? constructSingle(queue) : constructWellSolution(queue, spec.goal);
  const replay = built.ok ? replaySolution(built.board, queue, built.solution) : { ok: false, shelves: 0 };
  const challenge = {
    id: spec.id,
    name: spec.name,
    brief: spec.brief,
    seed: spec.seed,
    goal: spec.goal,
    pieces: spec.pieces,
    queue,
    board: built.board,
    verifiedSolution: built.solution,
    solverOk: Boolean(built.ok && replay.ok && replay.shelves >= spec.goal),
    solverShelves: replay.shelves || 0
  };
  challengeCache.set(spec.id, challenge);
  return challenge;
}

const dailyCache = new Map();

export function getDailyVault(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? dateStr : utcDateKey();
  if (dailyCache.has(date)) return dailyCache.get(date);
  const ds = dailySeed(date, "vaultstack-daily");
  const seed = "daily-" + date + "-" + ds.seed;
  const pieces = 8;
  const queue = sequenceFromSeed(seed, pieces);
  const goal = 2;
  const built = constructWellSolution(queue, goal);
  const replay = built.ok ? replaySolution(built.board, queue, built.solution) : { ok: false, shelves: 0 };
  const daily = {
    date,
    seed: ds.seed,
    seedKey: seed,
    goal,
    pieces,
    queue,
    board: built.board,
    verifiedSolution: built.solution,
    solverOk: Boolean(built.ok && replay.ok && replay.shelves >= goal),
    solverShelves: replay.shelves || 0
  };
  dailyCache.set(date, daily);
  return daily;
}

export function buildDailyShareCard(date, stats = {}) {
  const score = Math.max(0, Math.round(Number(stats.score) || 0));
  const shelves = Math.max(0, Math.round(Number(stats.shelves) || 0));
  const mult = Math.max(1, Math.round(Number(stats.multiplier) || 1));
  const goal = Math.max(1, Math.round(Number(stats.goal) || 1));
  const filled = Math.max(0, Math.min(8, shelves));
  const ticker = Array.from({ length: 8 }, (_, i) => (i < filled ? "▰" : "▱")).join("");
  return [
    "VAULTSTACK DAILY " + date,
    "$LLAMA " + score.toLocaleString("en-US") + " pts · " + shelves + "/" + goal + " SHELVES · ×" + mult + " VAULT",
    ticker + "  TICKER",
    DISCLAIMER
  ].join("\n");
}

export function challengeStars(challenge, shelves) {
  if (shelves >= challenge.goal + 1) return 3;
  if (shelves >= challenge.goal) return 2;
  if (shelves > 0) return 1;
  return 0;
}

export function startChallengeGame(id) {
  const ch = getChallenge(id);
  if (!ch) return null;
  return createGame({
    mode: "challenge",
    seed: ch.seed,
    board: ch.board,
    queue: ch.queue,
    goal: ch.goal,
    budget: ch.pieces
  });
}

export function startDailyGame(dateStr) {
  const d = getDailyVault(dateStr);
  return createGame({
    mode: "daily",
    seed: d.seedKey,
    board: d.board,
    queue: d.queue,
    goal: d.goal,
    budget: d.pieces
  });
}

export function startEndlessGame(seed = "reserve") {
  return createGame({ mode: "endless", seed: String(seed) });
}

export function fallIntervalMs(game) {
  if (game.mode !== "endless") return 1100;
  const level = 1 + Math.floor(game.shelves / 4);
  return Math.max(140, 900 - (level - 1) * 70);
}

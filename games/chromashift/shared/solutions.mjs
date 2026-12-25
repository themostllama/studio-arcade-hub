// Hand-authored, replay-verified input scripts for the 8 campaign rooms.
// Segment: [frames, inputMask, color?, aim?]
const R = 2, L = 1, J = 16, U = 4, P = 32;
export const SOLUTIONS = {
  1: [[150, R], [1, P, "coral"], [45, R], [8, R | J], [500, R]],
  2: [[100, R], [1, P, "cobalt", { x: 13, y: 15 }], [20, 0], [600, R]],
  3: [[120, R], [1, P, "marigold", { x: 11, y: 15 }], [20, 0], [600, R]],
  4: [[110, R], [1, P, "emerald", { x: 10, y: 14 }], [20, 0], [80, R], [220, U | R], [10, 0], [30, R | J], [60, R], [200, 0]],
  5: [[70, R], [1, P, "emerald", { x: 12, y: 15 }], [150, R], [1, P, "coral", { x: 17, y: 15 }], [30, 0], [16, R | J], [400, R]],
  6: [[700, R]],
  7: [[60, R], [1, P, "marigold", { x: 4, y: 15 }], [150, R], [20, 0], [10, L], [330, 0], [40, R | J], [300, R]],
  8: [[40, R], [1, P, "emerald", { x: 8, y: 15 }], [190, R], [1, P, "coral", { x: 12, y: 15 }], [4, 0], [1, P, "cobalt", { x: 25, y: 15 }], [12, R | J], [700, R]]
};

export function mirrorSolution(segments, width) {
  return segments.map((seg) => {
    let mask = seg[1];
    const left = mask & L;
    const right = mask & R;
    mask = (mask & ~(L | R)) | (left ? R : 0) | (right ? L : 0);
    const out = [seg[0], mask];
    if (seg[2]) out.push(seg[2]);
    if (seg[3]) out.push({ x: width - 1 - seg[3].x, y: seg[3].y });
    else if (seg[2]) out.push(undefined);
    return out;
  });
}

export function solutionForLevel(level) {
  const base = level.mode === "daily" ? level.template : level.id;
  const sol = SOLUTIONS[base];
  if (!sol) return null;
  if (level.mode === "daily" && level.mirrored) return mirrorSolution(sol, level.w);
  return sol;
}

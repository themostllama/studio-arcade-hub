// Bespoke Major Arcana mini-games for The Fool's Road.
// Each mechanic is built to carry Rachel Pollack's meaning of its card:
//   0  The Fool          tutorial  — walk the cliff, leap, gather the rose, feel a power-up
//   II The High Priestess silence  — hands-off stillness; the only save sanctuary
//   III The Empress       bloom    — tend sprouts until wheat & roses bloom
//   IV The Emperor        keystone — snap foundation blocks into rigid order
//   V  The Hierophant     echo     — ritual call-and-response chime
//   VI The Lovers         choice   — choose a path / join twin currents
//   IX The Hermit         lantern  — sweep the lantern through mountain fog
//   XII The Hanged Man    invert   — let go; stillness turns the world upside down
//   XIII Death            shed     — clear withered husks so a green shoot rises
//   XV The Devil          temptation — resist the bait, slip the loose chain
//   XVIII The Moon        mirage   — follow true moonlit stones past decoys
//   XIX The Sun           clouds   — part the clouds over the sunflowers
//   XX Judgement          trumpet  — answer the rising horn so figures rise
//   XXI The World         mandala  — seat the four elemental corners
// Coordinates are normalized 0..1 across the mini-game panel.

export const BESPOKE_TYPES = new Set([
  "tutorial", "silence", "bloom", "keystone", "echo", "choice", "lantern",
  "invert", "shed", "temptation", "mirage", "clouds", "trumpet", "mandala",
]);

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function good(g) { g.flash = 1; g.flashColor = "#ffe896"; }
function bad(g) { g.mistakes += 1; g.flash = 1; g.flashColor = "#ff8a7a"; }

export function initBespoke(g, rng, m) {
  const sweet = m.sweet;
  switch (g.type) {
    case "tutorial":
      g.phase = "walk";
      g.fx = 0.16;
      g.walkTarget = 0.66;
      g.leapT = 0;
      g.rose = { x: 0.8, y: 0.46 };
      g.roseTaken = false;
      g.powerT = 0;
      g.powerFelt = false;
      break;
    case "silence":
      g.calm = 0;
      g.needed = 3.6 * (m.calmHold ? 0.85 : 1);
      g.resets = 0;
      g.veil = 0;
      break;
    case "invert":
      g.still = 0;
      g.needed = 3.4 * (m.calmHold ? 0.85 : 1);
      g.flip = 0;
      g.resets = 0;
      break;
    case "bloom": {
      g.sprouts = [];
      const n = 7;
      for (let i = 0; i < n; i++) {
        g.sprouts.push({
          x: 0.16 + (i / (n - 1)) * 0.68 + (rng() - 0.5) * 0.05,
          y: 0.62 + Math.sin(i * 1.7) * 0.1,
          bloom: 0,
          kind: i % 2 ? "rose" : "wheat",
        });
      }
      g.bloomRate = 1.5 * sweet * (m.calmHold ? 1.15 : 1);
      break;
    }
    case "keystone": {
      g.slots = [];
      const n = 5;
      for (let i = 0; i < n; i++) {
        const sx = 0.2 + (i / (n - 1)) * 0.6;
        g.slots.push({
          sx, sy: 0.66,
          x: clamp(sx + (rng() - 0.5) * 0.3, 0.1, 0.9),
          y: 0.3 + rng() * 0.14,
          locked: false,
        });
      }
      g.snapR = 0.085 * sweet;
      break;
    }
    case "echo": {
      g.keys = [
        { x: 0.26, y: 0.58, f: 523.25 },
        { x: 0.5, y: 0.5, f: 659.25 },
        { x: 0.74, y: 0.58, f: 783.99 },
      ];
      g.seq = [Math.floor(rng() * 3), Math.floor(rng() * 3), Math.floor(rng() * 3)];
      if (g.seq[0] === g.seq[1] && g.seq[1] === g.seq[2]) g.seq[2] = (g.seq[2] + 1) % 3;
      g.rounds = 0;
      g.roundsNeeded = 2;
      g.phase = "show";
      g.phaseT = 0;
      g.inputIdx = 0;
      g.litKey = -1;
      g.beat = 0.62 / Math.sqrt(m.speed);
      break;
    }
    case "choice":
      g.left = { x: 0.22, y: 0.42 };
      g.right = { x: 0.78, y: 0.42 };
      g.chosen = null;
      g.join = 0;
      g.draggingFrom = null;
      g.unions = 0;
      g.unionsNeeded = 3;
      break;
    case "lantern":
      g.lx = 0.5; g.ly = 0.78;
      g.relic = { x: 0.2 + rng() * 0.6, y: 0.3 + rng() * 0.22 };
      g.reveal = 0;
      g.lightR = 0.15 * sweet * (m.lantern ? 1.35 : 1) * (m.clarity ? 1.15 : 1);
      g.needed = 2.0;
      break;
    case "shed": {
      g.husks = [];
      for (let i = 0; i < 6; i++) {
        g.husks.push({ x: 0.16 + (i / 5) * 0.68 + (rng() - 0.5) * 0.04, y: 0.62 + (rng() - 0.5) * 0.12, gone: 0 });
      }
      g.sprout = 0;
      break;
    }
    case "temptation":
      g.bait = { x: 0.5, y: 0.3 };
      g.chainTight = 0;
      g.slipped = 0;
      g.chainGrab = false;
      g.figure = { x: 0.5, y: 0.66 };
      g.baitHits = 0;
      break;
    case "mirage": {
      g.stones = [];
      const n = 5;
      for (let i = 0; i < n; i++) {
        const y = 0.78 - (i / (n - 1)) * 0.5;
        const x = 0.5 + Math.sin(i * 1.3) * 0.16;
        g.stones.push({ x, y, real: true });
      }
      g.decoys = g.stones.slice(0, n - 1).map((s, i) => ({
        x: s.x + (i % 2 ? 0.24 : -0.24), y: s.y - 0.06, base: s.x + (i % 2 ? 0.24 : -0.24), phase: rng() * 6,
      }));
      g.next = 0;
      g.stoneR = 0.075 * sweet;
      break;
    }
    case "clouds":
      g.clouds = [
        { x: 0.28, y: 0.36, r: 0.13, push: 0, dir: -1 },
        { x: 0.52, y: 0.3, r: 0.15, push: 0, dir: 1 },
        { x: 0.72, y: 0.4, r: 0.12, push: 0, dir: 1 },
        { x: 0.42, y: 0.48, r: 0.12, push: 0, dir: -1 },
      ];
      g.lastPX = null;
      break;
    case "trumpet":
      g.wave = 0;
      g.calls = 0;
      g.callsNeeded = 4;
      g.risen = 0;
      g.period = 1.5 / Math.sqrt(m.speed);
      g.window = 0.16 * sweet;
      g.armed = true;
      break;
    case "mandala": {
      g.spin = 0;
      const glyphs = ["wand", "cup", "sword", "pentacle"];
      g.seals = glyphs.map((k, i) => ({
        kind: k,
        corner: i,
        x: 0.14 + (i % 2) * 0.72 + (rng() - 0.5) * 0.03,
        y: (i < 2 ? 0.27 : 0.8) + (rng() - 0.5) * 0.02,
        hx: 0,
        hy: 0,
        seated: false,
      }));
      g.seals.forEach((s) => { s.hx = s.x; s.hy = s.y; });
      g.held = -1;
      g.snapR = 0.1 * sweet;
      break;
    }
    default:
      break;
  }
}

export function mandalaSocket(g, corner) {
  const a = -Math.PI * 0.75 + corner * (Math.PI / 2) + g.spin * 0.0;
  return { x: 0.5 + Math.cos(a) * 0.27, y: 0.52 + Math.sin(a) * 0.24 };
}

export function stepBespoke(g, dt) {
  const p = g.pointer;
  const m = g.mods;
  switch (g.type) {
    case "tutorial": {
      if (g.phase === "walk") {
        if (p.down) g.fx += (clamp(p.x, 0.1, 0.7) - g.fx) * Math.min(1, dt * (m.inertia < 1 ? 4 : 9));
        else if (p.justDown) { /* handled below */ }
        // tapping ahead also steps the Fool forward
        if (p.justDown && p.x > g.fx) g.fx = Math.min(g.walkTarget, g.fx + 0.12);
        g.progress = Math.min(0.35, (g.fx - 0.16) / (g.walkTarget - 0.16) * 0.35);
        if (g.fx >= g.walkTarget - 0.01) { g.phase = "leap"; good(g); }
      } else if (g.phase === "leap") {
        g.progress = 0.4;
        if (p.justDown) { g.phase = "air"; g.leapT = 0; good(g); }
      } else if (g.phase === "air") {
        g.leapT += dt;
        g.progress = 0.4 + Math.min(1, g.leapT / 0.7) * 0.2;
        if (g.leapT >= 0.7) g.phase = "rose";
      } else if (g.phase === "rose") {
        g.progress = 0.62;
        if (p.justDown && dist(p.x, p.y, g.rose.x, g.rose.y) < 0.14 * m.sweet + 0.04) {
          g.roseTaken = true;
          g.phase = "power";
          g.powerT = 0;
          good(g);
        }
      } else if (g.phase === "power") {
        g.powerT += dt;
        g.powerFelt = true;
        g.progress = 0.8 + Math.min(1, g.powerT / 1.1) * 0.2;
      }
      break;
    }
    case "silence": {
      const touched = p.down || p.justDown || p.touched;
      if (touched) {
        if (g.calm > 0.15) { g.resets += 1; g.flash = 0.8; g.flashColor = "#9fb6ff"; }
        g.calm = 0;
      } else {
        g.calm += dt;
      }
      g.veil = Math.min(1, g.calm / g.needed);
      g.progress = g.veil;
      break;
    }
    case "invert": {
      const touched = p.down || p.justDown || p.touched;
      if (touched) {
        if (g.still > 0.15) { g.resets += 1; g.flash = 0.8; g.flashColor = "#c9b6ff"; }
        g.still = Math.max(0, g.still - dt * 2.5);
        if (p.down) g.still = 0;
      } else {
        g.still += dt;
      }
      const target = Math.min(1, g.still / g.needed);
      g.flip += (target - g.flip) * Math.min(1, dt * 4);
      g.progress = target;
      break;
    }
    case "bloom": {
      if (p.down) {
        for (const s of g.sprouts) {
          if (s.bloom < 1 && dist(p.x, p.y, s.x, s.y) < 0.11) {
            s.bloom = Math.min(1, s.bloom + dt * g.bloomRate * 0.7);
            if (s.bloom >= 1) good(g);
          }
        }
      }
      g.progress = g.sprouts.reduce((a, s) => a + s.bloom, 0) / g.sprouts.length;
      break;
    }
    case "keystone": {
      if (p.justDown) {
        let best = null; let bd = Infinity;
        for (const s of g.slots) {
          if (s.locked) continue;
          const d = Math.min(dist(p.x, p.y, s.x, s.y), dist(p.x, p.y, s.sx, s.sy));
          if (d < bd) { bd = d; best = s; }
        }
        if (best && bd < 0.16) { best.locked = true; good(g); }
      }
      for (const s of g.slots) {
        if (s.locked) {
          s.x += (s.sx - s.x) * Math.min(1, dt * 12);
          s.y += (s.sy - s.y) * Math.min(1, dt * 12);
        }
      }
      g.progress = g.slots.filter((s) => s.locked).length / g.slots.length;
      break;
    }
    case "echo": {
      g.phaseT += dt;
      if (g.phase === "show") {
        const idx = Math.floor(g.phaseT / g.beat) - 1; // one beat of quiet first
        const within = (g.phaseT / g.beat) % 1 < 0.7;
        g.litKey = idx >= 0 && idx < 3 && within ? g.seq[idx] : -1;
        if (g.phaseT >= g.beat * 4.2) { g.phase = "input"; g.phaseT = 0; g.inputIdx = 0; g.litKey = -1; }
      } else if (g.phase === "input") {
        if (g.litT > 0) { g.litT -= dt; if (g.litT <= 0) g.litKey = -1; }
        if (p.justDown) {
          let k = -1; let bd = Infinity;
          g.keys.forEach((key, i) => { const d = dist(p.x, p.y, key.x, key.y); if (d < bd) { bd = d; k = i; } });
          if (k >= 0 && bd < 0.16) {
            g.litKey = k; g.litT = 0.3;
            if (k === g.seq[g.inputIdx]) {
              g.inputIdx += 1;
              good(g);
              if (g.inputIdx >= 3) {
                g.rounds += 1;
                if (g.rounds < g.roundsNeeded) {
                  g.seq = [Math.floor(g.rng() * 3), Math.floor(g.rng() * 3), Math.floor(g.rng() * 3)];
                  g.phase = "show"; g.phaseT = 0; g.litKey = -1;
                }
              }
            } else {
              bad(g);
              g.phase = "show"; g.phaseT = 0; g.inputIdx = 0;
            }
          }
        }
      }
      g.progress = Math.min(1, (g.rounds + (g.phase === "input" ? g.inputIdx / 3 : 0)) / g.roundsNeeded);
      break;
    }
    case "choice": {
      if (g.join > 0 && g.join < 1) {
        g.join = Math.min(1, g.join + dt * 1.6);
        if (g.join >= 1) {
          g.unions += 1;
          good(g);
          g.join = 1;
          g.joinHold = 0.5;
        }
      } else if (g.join >= 1) {
        g.joinHold -= dt;
        if (g.joinHold <= 0 && g.unions < g.unionsNeeded) { g.join = 0; g.chosen = null; }
      }
      if (g.join === 0) {
        if (p.justDown) {
          if (dist(p.x, p.y, g.left.x, g.left.y) < 0.16) g.draggingFrom = "left";
          else if (dist(p.x, p.y, g.right.x, g.right.y) < 0.16) g.draggingFrom = "right";
          else g.draggingFrom = null;
        }
        if (p.justUp) {
          const moved = p.moved || 0;
          const nearL = dist(p.x, p.y, g.left.x, g.left.y) < 0.18;
          const nearR = dist(p.x, p.y, g.right.x, g.right.y) < 0.18;
          if (moved < 0.04 && (nearL || nearR)) {
            // a choice: either path is honored, and choosing draws the other current in
            g.chosen = nearL ? "left" : "right";
            g.join = 0.001;
          } else if (g.draggingFrom && ((g.draggingFrom === "left" && nearR) || (g.draggingFrom === "right" && nearL))) {
            g.chosen = "both";
            g.join = 0.001;
          } else if (g.draggingFrom && Math.abs(p.x - 0.5) < 0.14) {
            g.chosen = "both";
            g.join = 0.001;
          }
          g.draggingFrom = null;
        }
      }
      g.progress = Math.min(1, (g.unions + (g.join > 0 && g.join < 1 ? g.join : 0)) / g.unionsNeeded);
      break;
    }
    case "lantern": {
      if (p.down) {
        const follow = m.inertia < 1 ? Math.min(1, dt * (2 + 5 * m.inertia)) : Math.min(1, dt * 10);
        g.lx += (p.x - g.lx) * follow;
        g.ly += (p.y - g.ly) * follow;
      }
      const d = dist(g.lx, g.ly, g.relic.x, g.relic.y);
      g.lit = d < g.lightR;
      if (g.lit) g.reveal = Math.min(1, g.reveal + dt / g.needed);
      else g.reveal = Math.max(0, g.reveal - dt * 0.25);
      g.progress = g.reveal;
      break;
    }
    case "shed": {
      const cleared = g.husks.filter((h) => h.gone >= 1).length;
      if (p.down) {
        for (const h of g.husks) {
          if (h.gone < 1 && dist(p.x, p.y, h.x, h.y) < 0.1) {
            h.gone = Math.min(1, h.gone + dt * 1.9 * m.sweet);
            if (h.gone >= 1) good(g);
          }
        }
      }
      for (const h of g.husks) if (h.gone >= 1 && h.drift == null) h.drift = 0;
      for (const h of g.husks) if (h.drift != null) h.drift += dt;
      if (cleared === g.husks.length) g.sprout = Math.min(1, g.sprout + dt / 1.3);
      g.progress = (cleared / g.husks.length) * 0.7 + g.sprout * 0.3;
      if (g.sprout >= 1) g.progress = 1;
      break;
    }
    case "temptation": {
      const chainY = g.figure.y + 0.08 + g.slipped * 0.12;
      if (p.justDown) {
        if (dist(p.x, p.y, g.bait.x, g.bait.y) < 0.12) {
          // taking the bait tightens the chains
          g.chainTight = Math.min(1, g.chainTight + 0.34);
          g.slipped = Math.max(0, g.slipped - 0.4);
          g.baitHits += 1;
          bad(g);
          g.chainGrab = false;
        } else if (Math.abs(p.y - chainY) < 0.14 || dist(p.x, p.y, g.figure.x, chainY) < 0.22) {
          g.chainGrab = true;
          g.grabY = p.y;
        }
      }
      if (p.down && g.chainGrab) {
        const need = 0.17 + g.chainTight * 0.16;
        const pull = clamp((p.y - g.grabY) / need, 0, 1);
        g.slipped = Math.max(g.slipped, pull);
      }
      if (p.justUp) {
        g.chainGrab = false;
        if (g.slipped < 1) g.slipped = Math.max(0, g.slipped - 0.0);
      }
      // a released, half-slipped chain slides back loosely (the chain is loose, never locked)
      if (!p.down && g.slipped < 1) g.slipped = Math.max(0, g.slipped - dt * 0.15);
      // loosened grip: tightness slowly eases while you resist
      if (!p.down) g.chainTight = Math.max(0, g.chainTight - dt * 0.12);
      g.progress = Math.min(1, g.slipped);
      break;
    }
    case "mirage": {
      for (const d of g.decoys) {
        d.x = d.base + Math.sin(g.t * 1.4 * m.speed + d.phase) * 0.05;
      }
      if (p.justDown) {
        const target = g.stones[g.next];
        if (target && dist(p.x, p.y, target.x, target.y) < g.stoneR + 0.03) {
          g.next += 1;
          good(g);
        } else if (g.decoys.some((d) => dist(p.x, p.y, d.x, d.y) < g.stoneR + 0.02)) {
          bad(g);
          g.next = Math.max(0, g.next - 1);
        }
      }
      g.progress = g.next / g.stones.length;
      break;
    }
    case "clouds": {
      if (p.down) {
        if (g.lastPX != null) {
          const dx = p.x - g.lastPX;
          for (const c of g.clouds) {
            if (c.push < 1 && Math.abs(p.y - c.y) < c.r + 0.1 && Math.abs(p.x - (c.x + c.dir * c.push * 0.5)) < c.r + 0.12) {
              const along = dx * c.dir;
              if (along > 0) c.push = Math.min(1, c.push + along * 0.75 * m.sweet);
            }
          }
        }
        g.lastPX = p.x;
      } else {
        g.lastPX = null;
      }
      const cleared = g.clouds.filter((c) => c.push >= 1).length;
      if (cleared > (g.clearedSeen || 0)) { g.clearedSeen = cleared; good(g); }
      g.sunlight = cleared / g.clouds.length;
      g.progress = g.sunlight;
      break;
    }
    case "trumpet": {
      const ph = (g.t % g.period) / g.period; // 0..1 rising
      g.waveY = 1 - ph;
      const atHorn = ph > 1 - g.window * 1.6 || ph < g.window * 0.6;
      const cycle = Math.floor(g.t / g.period);
      const answered = p.justDown || p.justUp;
      if (answered && g.answeredCycle !== cycle) {
        g.answeredCycle = cycle;
        if (atHorn) {
          g.calls += 1;
          good(g);
        } else {
          bad(g);
        }
      }
      g.risen = g.calls / g.callsNeeded;
      g.progress = Math.min(1, g.calls / g.callsNeeded);
      break;
    }
    case "mandala": {
      g.spin += dt * 0.35 * m.speed;
      if (p.justDown) {
        let best = -1; let bd = Infinity;
        g.seals.forEach((s, i) => {
          if (s.seated) return;
          const d = dist(p.x, p.y, s.x, s.y);
          if (d < bd) { bd = d; best = i; }
        });
        g.held = best >= 0 && bd < 0.14 ? best : -1;
      }
      if (g.held >= 0 && p.down) {
        const s = g.seals[g.held];
        s.x += (p.x - s.x) * Math.min(1, dt * 16);
        s.y += (p.y - s.y) * Math.min(1, dt * 16);
      }
      // tap-to-seat also works: tapping a seal then its corner is not required; releasing near socket seats it
      if (p.justUp && g.held >= 0) {
        const s = g.seals[g.held];
        const sock = mandalaSocket(g, s.corner);
        if (dist(s.x, s.y, sock.x, sock.y) < g.snapR || dist(p.x, p.y, sock.x, sock.y) < g.snapR) {
          s.seated = true; s.x = sock.x; s.y = sock.y; good(g);
        } else {
          s.x = s.hx; s.y = s.hy;
        }
        g.held = -1;
      }
      for (const s of g.seals) {
        if (s.seated) { const sock = mandalaSocket(g, s.corner); s.x = sock.x; s.y = sock.y; }
      }
      g.progress = g.seals.filter((s) => s.seated).length / 4;
      break;
    }
    default:
      break;
  }
  p.touched = false;
}

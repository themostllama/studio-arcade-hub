/**
 * SkyVault 3D — Zero-Dependency 3D Perspective Canvas Renderer
 * Painter's-algorithm depth-sorted shaded 3D polygons with near-plane clipping,
 * directional sunlight shading, Monument Valley floating stone architecture,
 * and razor-sharp 3D projected drop-shadow landing circles.
 */
import { getPlatformTransform, getHazardBeamSegment, computeDropShadow } from "./game-logic.mjs";

const SUN_DIR = normalize3(0.54, 0.78, -0.32);

function normalize3(x, y, z) {
  const l = Math.hypot(x, y, z) || 1;
  return { x: x / l, y: y / l, z: z / l };
}

function sub3(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross3(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  };
}

function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function parseHex(hex) {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16)
  ];
}

function shadeColor(baseRgb, ndotl, ambient = 0.48) {
  // Warm sunlit Mediterranean lighting with cool sky shadow tint
  const sun = Math.max(0, ndotl);
  const k = ambient + (1 - ambient) * sun;
  const cool = (1 - sun) * 0.14;
  const r = Math.min(255, Math.max(0, Math.round(baseRgb[0] * k + sun * 16 - cool * 18)));
  const g = Math.min(255, Math.max(0, Math.round(baseRgb[1] * k + sun * 10 - cool * 4)));
  const b = Math.min(255, Math.max(0, Math.round(baseRgb[2] * k - sun * 4 + cool * 22)));
  return `rgb(${r},${g},${b})`;
}

const PALETTE = {
  limestone: parseHex("#f2eadc"),
  limestonePlinth: parseHex("#d5c6b0"),
  terracotta: parseHex("#d96b43"),
  teal: parseHex("#326b5c"),
  gold: parseHex("#f5b841"),
  goldBright: parseHex("#ffe58a"),
  cobalt: parseHex("#1d5fd6"),
  cobaltDark: parseHex("#143f94"),
  ivory: parseHex("#f8f5ee"),
  hazard: parseHex("#e8483c"),
  portalCyan: parseHex("#3cd3e8")
};

const TRIM_RGB = {
  terracotta: PALETTE.terracotta,
  teal: PALETTE.teal,
  gold: PALETTE.gold
};

export function createRenderer3D() {
  const cam = {
    x: 0,
    y: 6.5,
    z: -11,
    lookX: 0,
    lookY: 2.0,
    lookZ: 3.0,
    initialized: false
  };

  const particles = [];

  function spawnEventParticles(events) {
    for (const ev of events) {
      if (ev.type === "shard") {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          particles.push({
            x: ev.x, y: ev.y, z: ev.z,
            vx: Math.cos(a) * (2.2 + Math.random() * 2.4),
            vy: 2.0 + Math.random() * 3.5,
            vz: Math.sin(a) * (2.2 + Math.random() * 2.4),
            life: 0.55, maxLife: 0.55,
            size: 0.16, color: "#f5b841"
          });
        }
      } else if (ev.type === "doubleJump" || ev.type === "jump") {
        const count = ev.type === "doubleJump" ? 10 : 6;
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          particles.push({
            x: ev.x, y: ev.y + 0.08, z: ev.z,
            vx: Math.cos(a) * 3.0, vy: 0.4, vz: Math.sin(a) * 3.0,
            life: 0.35, maxLife: 0.35,
            size: 0.13, color: ev.type === "doubleJump" ? "#ffffff" : "#f2eadc"
          });
        }
      } else if (ev.type === "dash") {
        for (let i = 0; i < 9; i++) {
          particles.push({
            x: ev.x + (Math.random() - 0.5) * 0.6,
            y: ev.y + (Math.random() - 0.5) * 0.5,
            z: ev.z + (Math.random() - 0.5) * 0.6,
            vx: (Math.random() - 0.5) * 1.4,
            vy: 0.8 + Math.random() * 1.2,
            vz: (Math.random() - 0.5) * 1.4,
            life: 0.38, maxLife: 0.38,
            size: 0.15, color: "#3b82f6"
          });
        }
      } else if (ev.type === "spring") {
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          particles.push({
            x: ev.x, y: ev.y + 0.1, z: ev.z,
            vx: Math.cos(a) * 4.2, vy: 4.0 + Math.random() * 2.5, vz: Math.sin(a) * 4.2,
            life: 0.5, maxLife: 0.5,
            size: 0.16, color: "#ffe58a"
          });
        }
      } else if (ev.type === "portal") {
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          particles.push({
            x: ev.x, y: ev.y + 1.0, z: ev.z,
            vx: Math.cos(a) * (3 + Math.random() * 3),
            vy: 2 + Math.random() * 5,
            vz: Math.sin(a) * (3 + Math.random() * 3),
            life: 0.9, maxLife: 0.9,
            size: 0.2, color: i % 2 === 0 ? "#f5b841" : "#3cd3e8"
          });
        }
      }
    }
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;
      pt.vy -= 8.0 * dt;
    }
  }

  function resetCamera(state) {
    const p = state.player;
    const dist = 11.4;
    const height = 6.2;
    const sinY = Math.sin(state.cameraYaw);
    const cosY = Math.cos(state.cameraYaw);
    cam.x = p.x - sinY * dist;
    cam.y = p.y + height;
    cam.z = p.z - cosY * dist;
    cam.lookX = p.x + sinY * 2.8;
    cam.lookY = p.y + 1.25;
    cam.lookZ = p.z + cosY * 2.8;
    cam.initialized = true;
  }

  function render(ctx, width, height, state, dt = 1 / 60) {
    if (!cam.initialized) resetCamera(state);
    spawnEventParticles(state.events || []);
    updateParticles(dt);

    const p = state.player;
    const sinY = Math.sin(state.cameraYaw);
    const cosY = Math.cos(state.cameraYaw);

    // Smooth spring-damped third-person follow camera
    const camDist = width < 520 ? 12.6 : 11.2;
    const camHeight = width < 520 ? 6.8 : 6.0;
    const targetCamX = p.x - sinY * camDist;
    const targetCamY = p.y + camHeight;
    const targetCamZ = p.z - cosY * camDist;

    const targetLookX = p.x + sinY * 3.0;
    const targetLookY = p.y + 1.3;
    const targetLookZ = p.z + cosY * 3.0;

    const smooth = 1 - Math.exp(-8.5 * dt);
    cam.x += (targetCamX - cam.x) * smooth;
    cam.y += (targetCamY - cam.y) * smooth;
    cam.z += (targetCamZ - cam.z) * smooth;
    cam.lookX += (targetLookX - cam.lookX) * smooth;
    cam.lookY += (targetLookY - cam.lookY) * smooth;
    cam.lookZ += (targetLookZ - cam.lookZ) * smooth;

    // 1. Sunlit Mediterranean Sky Backdrop
    drawSkyBackdrop(ctx, width, height, state.cameraYaw, state.time);

    // Build Camera Orthonormal Basis
    const fwd = normalize3(cam.lookX - cam.x, cam.lookY - cam.y, cam.lookZ - cam.z);
    const worldUp = { x: 0, y: 1, z: 0 };
    const right = normalize3(
      worldUp.y * fwd.z - worldUp.z * fwd.y,
      worldUp.z * fwd.x - worldUp.x * fwd.z,
      worldUp.x * fwd.y - worldUp.y * fwd.x
    );
    const up = cross3(fwd, right);

    const fovScale = Math.min(width, height) * (width < 520 ? 0.96 : 0.92);
    const halfW = width * 0.5;
    const halfH = height * 0.5;
    const NEAR = 0.35;

    function toCamera(pt) {
      const dx = pt.x - cam.x;
      const dy = pt.y - cam.y;
      const dz = pt.z - cam.z;
      return {
        x: dx * right.x + dy * right.y + dz * right.z,
        y: dx * up.x + dy * up.y + dz * up.z,
        z: dx * fwd.x + dy * fwd.y + dz * fwd.z
      };
    }

    function projectCam(c) {
      const inv = fovScale / c.z;
      return { x: halfW + c.x * inv, y: halfH - c.y * inv, z: c.z };
    }

    function clipNear(camPts) {
      const out = [];
      for (let i = 0; i < camPts.length; i++) {
        const a = camPts[i];
        const b = camPts[(i + 1) % camPts.length];
        const aIn = a.z >= NEAR;
        const bIn = b.z >= NEAR;
        if (aIn && bIn) {
          out.push(b);
        } else if (aIn && !bIn) {
          const t = (NEAR - a.z) / (b.z - a.z);
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: NEAR });
        } else if (!aIn && bIn) {
          const t = (NEAR - a.z) / (b.z - a.z);
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: NEAR });
          out.push(b);
        }
      }
      return out;
    }

    const drawList = [];

    function pushPoly(worldPts, fillStyle, strokeStyle = null, depthBias = 0, lineWidth = 1) {
      const camPts = worldPts.map(toCamera);
      // Quick reject if all vertices behind near plane
      if (camPts.every((c) => c.z < NEAR)) return;
      const clipped = clipNear(camPts);
      if (clipped.length < 3) return;
      const proj = clipped.map(projectCam);
      let avgZ = 0;
      for (const c of clipped) avgZ += c.z;
      avgZ /= clipped.length;
      drawList.push({
        type: "poly",
        pts: proj,
        depth: avgZ + depthBias,
        fillStyle,
        strokeStyle,
        lineWidth
      });
    }

    function pushShadedBox(cx, cy, cz, w, h, d, baseRgb, rotY = 0, stroke = "rgba(28,44,58,0.26)", depthBias = 0) {
      const hw = w / 2, hh = h / 2, hd = d / 2;
      const c = Math.cos(rotY), s = Math.sin(rotY);
      const corners = [
        [-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd],
        [-hw, hh, -hd],  [hw, hh, -hd],  [hw, hh, hd],  [-hw, hh, hd]
      ].map(([lx, ly, lz]) => ({
        x: cx + lx * c - lz * s,
        y: cy + ly,
        z: cz + lx * s + lz * c
      }));

      // 6 faces with outward CCW winding
      const faces = [
        [4, 5, 6, 7], // +Y top
        [0, 3, 2, 1], // -Y bottom
        [0, 1, 5, 4], // -Z back
        [2, 3, 7, 6], // +Z front
        [1, 2, 6, 5], // +X right
        [3, 0, 4, 7]  // -X left
      ];

      for (const [i0, i1, i2, i3] of faces) {
        const v0 = corners[i0], v1 = corners[i1], v2 = corners[i2], v3 = corners[i3];
        const e1 = sub3(v1, v0);
        const e2 = sub3(v2, v0);
        const n = normalize3(
          e1.y * e2.z - e1.z * e2.y,
          e1.z * e2.x - e1.x * e2.z,
          e1.x * e2.y - e1.y * e2.x
        );
        // Backface cull against camera view vector
        const faceCenter = {
          x: (v0.x + v2.x) * 0.5,
          y: (v0.y + v2.y) * 0.5,
          z: (v0.z + v2.z) * 0.5
        };
        const toCam = sub3(cam, faceCenter);
        if (dot3(n, toCam) <= 0) continue;

        const ndotl = dot3(n, SUN_DIR);
        const fill = shadeColor(baseRgb, ndotl);
        pushPoly([v0, v1, v2, v3], fill, stroke, depthBias);
      }
    }

    // 2. Render Floating Stone Monoliths, Moving Viaducts, Springs & Rotating Crowns
    for (const plat of state.course.platforms) {
      const tr = getPlatformTransform(plat, state.time);
      const trimRgb = TRIM_RGB[plat.trim] || PALETTE.terracotta;

      if (plat.kind === "rotating" && plat.rot) {
        // Two perpendicular limestone cross-arms + bronze hub
        const { armLength, armWidth, height: rh } = plat.rot;
        pushShadedBox(tr.x, tr.y, tr.z, armLength, rh, armWidth, PALETTE.limestone, tr.angle);
        pushShadedBox(tr.x, tr.y, tr.z, armWidth, rh, armLength, PALETTE.limestone, tr.angle);
        pushShadedBox(tr.x, tr.y + rh * 0.55, tr.z, 1.5, 0.36, 1.5, PALETTE.gold, tr.angle, "rgba(28,44,58,0.35)", -0.05);
        pushShadedBox(tr.x, tr.y - rh * 0.72, tr.z, 1.8, 1.1, 1.8, PALETTE.teal, tr.angle);
      } else {
        // Architectural Mediterranean side trim collar (strictly below top surface so limestone top stays sunlit cream)
        pushShadedBox(tr.x, tr.y + plat.h * 0.14, tr.z, plat.w + 0.1, 0.26, plat.d + 0.1, trimRgb, 0, "rgba(28,44,58,0.22)", 0.01);
        // Main sunlit warm limestone monolith slab
        pushShadedBox(tr.x, tr.y, tr.z, plat.w, plat.h, plat.d, PALETTE.limestone, 0, "rgba(28,44,58,0.28)", -0.02);
        // Crisp inset architectural border frame on top limestone deck
        const topY = tr.y + plat.h / 2 + 0.012;
        const iw = Math.max(0.6, plat.w * 0.5 - 0.34);
        const id = Math.max(0.6, plat.d * 0.5 - 0.34);
        pushPoly(
          [
            { x: tr.x - iw, y: topY, z: tr.z - id },
            { x: tr.x + iw, y: topY, z: tr.z - id },
            { x: tr.x + iw, y: topY, z: tr.z + id },
            { x: tr.x - iw, y: topY, z: tr.z + id }
          ],
          "rgba(255, 251, 242, 0.34)",
          `rgba(${trimRgb[0]}, ${trimRgb[1]}, ${trimRgb[2]}, 0.52)`,
          -0.04,
          1.4
        );
        // Sculptural tapered Monument-Valley under-plinth
        if (plat.kind === "stone" || plat.kind === "spring") {
          pushShadedBox(tr.x, tr.y - plat.h * 0.5 - 0.75, tr.z, plat.w * 0.64, 1.5, plat.d * 0.64, PALETTE.limestonePlinth, 0, "rgba(28,44,58,0.18)", 0.04);
          pushShadedBox(tr.x, tr.y - plat.h * 0.5 - 1.9, tr.z, plat.w * 0.32, 0.9, plat.d * 0.32, trimRgb, 0, "rgba(28,44,58,0.18)", 0.06);
        }

        // Golden Spring Launch-Pad plate on top
        if (plat.kind === "spring") {
          const pulse = 0.06 * Math.sin(state.time * 6.5);
          pushShadedBox(
            tr.x, tr.y + plat.h / 2 + 0.14 + pulse, tr.z,
            plat.w * 0.68, 0.22, plat.d * 0.68,
            PALETTE.gold, 0, "rgba(120,70,10,0.45)", -0.08
          );
          pushShadedBox(
            tr.x, tr.y + plat.h / 2 + 0.28 + pulse, tr.z,
            plat.w * 0.38, 0.1, plat.d * 0.38,
            PALETTE.goldBright, Math.PI / 4, "rgba(120,70,10,0.35)", -0.10
          );
        }

        // Checkpoint stone obelisk marker on side corner
        if (plat.checkpoint) {
          pushShadedBox(
            tr.x - plat.w / 2 + 0.45, tr.y + plat.h / 2 + 0.65, tr.z - plat.d / 2 + 0.45,
            0.34, 1.3, 0.34, PALETTE.teal, 0, "rgba(20,45,40,0.35)", -0.05
          );
        }
      }
    }

    // 3. Sweeping Hazard Beams
    for (const beam of state.course.hazards || []) {
      const seg = getHazardBeamSegment(beam, state.time);
      // Central terracotta emitter pylon
      pushShadedBox(beam.cx, beam.cy - 0.35, beam.cz, 0.68, 0.9, 0.68, PALETTE.terracotta, seg.angle, "rgba(60,20,10,0.4)", -0.06);
      pushShadedBox(beam.cx, beam.cy + 0.15, beam.cz, 0.42, 0.3, 0.42, PALETTE.hazard, seg.angle, null, -0.08);
      // Sweeping glowing beam bar
      pushShadedBox(beam.cx, beam.cy, beam.cz, beam.length, 0.18, 0.18, PALETTE.hazard, -seg.angle, "rgba(255,215,180,0.75)", -0.12);
    }

    // 4. Sky Portal Monument Archway
    const portal = state.course.portal;
    const allCollected = state.collectedShardIds.size >= state.course.shards.length;
    const portalBaseY = portal.y;
    pushShadedBox(portal.x - 1.55, portalBaseY + 1.8, portal.z, 0.62, 3.6, 0.68, PALETTE.limestone, 0);
    pushShadedBox(portal.x + 1.55, portalBaseY + 1.8, portal.z, 0.62, 3.6, 0.68, PALETTE.limestone, 0);
    pushShadedBox(portal.x, portalBaseY + 3.75, portal.z, 4.1, 0.62, 0.88, allCollected ? PALETTE.gold : PALETTE.terracotta, 0);
    // Glowing Vortex Ring inside archway
    const vortexPts = [];
    const vSegs = 14;
    const vRad = allCollected ? 1.18 + Math.sin(state.time * 5) * 0.08 : 0.86;
    for (let i = 0; i < vSegs; i++) {
      const a = (i / vSegs) * Math.PI * 2 + state.time * (allCollected ? 2.4 : 0.7);
      vortexPts.push({
        x: portal.x + Math.cos(a) * vRad,
        y: portalBaseY + 1.85 + Math.sin(a) * (vRad * 1.15),
        z: portal.z
      });
    }
    pushPoly(
      vortexPts,
      allCollected ? "rgba(60, 211, 232, 0.56)" : "rgba(217, 107, 67, 0.24)",
      allCollected ? "#ffe58a" : "rgba(242, 234, 220, 0.65)",
      -0.06,
      allCollected ? 3 : 1.5
    );

    // 5. Rotating Golden Solar Shards (3D Octahedrons)
    for (const shard of state.course.shards) {
      if (state.collectedShardIds.has(shard.id)) continue;
      const bob = Math.sin(state.time * 3.4 + shard.z * 0.5) * 0.22;
      const sy = shard.y + bob;
      const rot = state.time * 2.2 + shard.x;
      const r = 0.42;
      const h = 0.68;
      const top = { x: shard.x, y: sy + h, z: shard.z };
      const bot = { x: shard.x, y: sy - h, z: shard.z };
      const ring = [];
      for (let i = 0; i < 4; i++) {
        const a = rot + (i * Math.PI) / 2;
        ring.push({ x: shard.x + Math.cos(a) * r, y: sy, z: shard.z + Math.sin(a) * r });
      }
      for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4;
        // Upper pyramid facet
        const nTop = normalize3(
          (ring[i].x + ring[next].x) * 0.5 - shard.x,
          0.45,
          (ring[i].z + ring[next].z) * 0.5 - shard.z
        );
        pushPoly([top, ring[i], ring[next]], shadeColor(PALETTE.goldBright, dot3(nTop, SUN_DIR), 0.65), "rgba(145, 92, 12, 0.5)", -0.14);
        // Lower pyramid facet
        pushPoly([bot, ring[next], ring[i]], shadeColor(PALETTE.gold, dot3(nTop, SUN_DIR) * 0.75, 0.5), "rgba(145, 92, 12, 0.45)", -0.14);
      }
    }

    // 6. Razor-Sharp Dark Drop-Shadow Landing Circle directly beneath player
    const shadow = computeDropShadow(state);
    if (shadow.hit) {
      const sPts = [];
      const segs = 16;
      const rad = shadow.radius;
      const sy = shadow.y + 0.035;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        sPts.push({ x: p.x + Math.cos(a) * rad, y: sy, z: p.z + Math.sin(a) * rad });
      }
      const alpha = Math.max(0.28, 0.72 - shadow.dist * 0.045);
      pushPoly(
        sPts,
        `rgba(14, 28, 44, ${alpha.toFixed(2)})`,
        p.grounded ? "rgba(255,255,255,0.22)" : "rgba(255, 245, 210, 0.85)",
        -0.18,
        p.grounded ? 1 : 2
      );
      // Inner landing bullseye dot when airborne for surgical 3D depth clarity
      if (!p.grounded) {
        const innerPts = [];
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          innerPts.push({ x: p.x + Math.cos(a) * (rad * 0.28), y: sy + 0.01, z: p.z + Math.sin(a) * (rad * 0.28) });
        }
        pushPoly(innerPts, "rgba(245, 184, 65, 0.96)", null, -0.2);
        // Subtle 3D vertical plumb-line connecting runner feet to landing target
        const cTop = toCamera({ x: p.x, y: p.y + 0.04, z: p.z });
        const cBot = toCamera({ x: p.x, y: sy, z: p.z });
        if (cTop.z >= NEAR && cBot.z >= NEAR) {
          drawList.push({
            type: "plumb",
            p1: projectCam(cTop),
            p2: projectCam(cBot),
            depth: (cTop.z + cBot.z) * 0.5 - 0.17
          });
        }
      }
    }

    // 7. Articulated Cobalt Runner Figure
    const facing = p.facing;
    const legSwing = p.grounded ? Math.sin(p.runPhase) * 0.24 : 0.16;
    const sinF = Math.sin(facing), cosF = Math.cos(facing);
    const rightX = cosF, rightZ = -sinF;

    // Legs
    pushShadedBox(
      p.x - rightX * 0.16 + sinF * legSwing, p.y + 0.22, p.z - rightZ * 0.16 + cosF * legSwing,
      0.2, 0.44, 0.22, PALETTE.cobaltDark, -facing, "rgba(10,24,52,0.4)", -0.15
    );
    pushShadedBox(
      p.x + rightX * 0.16 - sinF * legSwing, p.y + 0.22, p.z + rightZ * 0.16 - cosF * legSwing,
      0.2, 0.44, 0.22, PALETTE.cobaltDark, -facing, "rgba(10,24,52,0.4)", -0.15
    );
    // Cobalt Runner Tunic / Torso + Articulated Shoulders
    const dashGlow = p.dashTimer > 0 ? PALETTE.portalCyan : PALETTE.cobalt;
    pushShadedBox(p.x, p.y + 0.66, p.z, 0.58, 0.54, 0.38, dashGlow, -facing, "rgba(10,24,52,0.52)", -0.16);
    const armLift = p.grounded ? -legSwing * 0.5 : 0.22;
    pushShadedBox(p.x - rightX * 0.36, p.y + 0.68 + armLift * 0.3, p.z - rightZ * 0.36, 0.16, 0.4, 0.18, PALETTE.cobaltDark, -facing, "rgba(10,24,52,0.45)", -0.16);
    pushShadedBox(p.x + rightX * 0.36, p.y + 0.68 - armLift * 0.3, p.z + rightZ * 0.36, 0.16, 0.4, 0.18, PALETTE.cobaltDark, -facing, "rgba(10,24,52,0.45)", -0.16);
    // Ivory Sun-Visor Head + Gold Crown Band
    pushShadedBox(p.x, p.y + 1.1, p.z, 0.42, 0.38, 0.42, PALETTE.ivory, -facing, "rgba(20,34,54,0.48)", -0.17);
    pushShadedBox(p.x, p.y + 1.18, p.z, 0.44, 0.1, 0.44, PALETTE.gold, -facing, "rgba(100,60,10,0.45)", -0.18);
    // Flowing Terracotta-Gold Scarf streaming behind runner
    const scarfFlutter = Math.sin(state.time * 12) * 0.08;
    pushShadedBox(
      p.x - sinF * 0.36, p.y + 0.8 + scarfFlutter, p.z - cosF * 0.36,
      0.26, 0.12, 0.42, PALETTE.terracotta, -facing, "rgba(90,30,15,0.35)", -0.16
    );

    // 8. 3D Burst Particles
    for (const pt of particles) {
      const c = toCamera(pt);
      if (c.z < NEAR) continue;
      const pr = projectCam(c);
      const radPx = Math.max(2, (pt.size * fovScale) / c.z);
      drawList.push({
        type: "circle",
        x: pr.x,
        y: pr.y,
        r: radPx,
        depth: c.z - 0.2,
        fillStyle: pt.color,
        alpha: Math.max(0, pt.life / pt.maxLife)
      });
    }

    // Painter's Algorithm Sort (furthest first)
    drawList.sort((a, b) => b.depth - a.depth);

    for (const item of drawList) {
      if (item.type === "poly") {
        ctx.beginPath();
        ctx.moveTo(item.pts[0].x, item.pts[0].y);
        for (let i = 1; i < item.pts.length; i++) {
          ctx.lineTo(item.pts[i].x, item.pts[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = item.fillStyle;
        ctx.fill();
        if (item.strokeStyle) {
          ctx.strokeStyle = item.strokeStyle;
          ctx.lineWidth = item.lineWidth || 1;
          ctx.lineJoin = "round";
          ctx.stroke();
        }
      } else if (item.type === "plumb") {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = "rgba(255, 250, 232, 0.58)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(item.p1.x, item.p1.y);
        ctx.lineTo(item.p2.x, item.p2.y);
        ctx.stroke();
        ctx.restore();
      } else if (item.type === "circle") {
        ctx.save();
        ctx.globalAlpha = item.alpha;
        ctx.beginPath();
        ctx.arc(item.x, item.y, item.r, 0, Math.PI * 2);
        ctx.fillStyle = item.fillStyle;
        ctx.fill();
        ctx.restore();
      }
    }

    // Subtle floating portal distance / shard prompt when portal is on screen
    const pCam = toCamera({ x: portal.x, y: portal.y + 4.4, z: portal.z });
    if (pCam.z > 1.2) {
      const pScr = projectCam(pCam);
      if (pScr.x > 40 && pScr.x < width - 40 && pScr.y > 40 && pScr.y < height - 60) {
        const remaining = state.course.shards.length - state.collectedShardIds.size;
        const label = remaining <= 0 ? "SKY PORTAL OPEN" : `${remaining} SHARD${remaining === 1 ? "" : "S"} LEFT`;
        ctx.save();
        ctx.font = "700 11px 'JetBrains Mono', ui-monospace, monospace";
        ctx.textAlign = "center";
        const tw = ctx.measureText(label).width + 16;
        ctx.fillStyle = remaining <= 0 ? "rgba(29, 95, 214, 0.88)" : "rgba(24, 38, 52, 0.72)";
        ctx.beginPath();
        ctx.roundRect(pScr.x - tw / 2, pScr.y - 12, tw, 22, 4);
        ctx.fill();
        ctx.fillStyle = remaining <= 0 ? "#ffe58a" : "#f2eadc";
        ctx.fillText(label, pScr.x, pScr.y + 3);
        ctx.restore();
      }
    }
  }

  return { render, resetCamera };
}

function drawSkyBackdrop(ctx, width, height, cameraYaw, time) {
  // Vibrant Mediterranean azure-to-warm-horizon gradient
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, "#2b7cd3");
  grad.addColorStop(0.54, "#67ace6");
  grad.addColorStop(0.84, "#d8d6c8");
  grad.addColorStop(1, "#f6d8ae");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Sunlit Mediterranean Sun Disc
  const sunOffset = ((-cameraYaw * 180) % (width * 1.4));
  const sunX = ((width * 0.78 + sunOffset) % (width * 1.4) + width * 1.4) % (width * 1.4) - width * 0.2;
  const sunY = height * 0.2;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, Math.min(width, height) * 0.28);
  sunGlow.addColorStop(0, "rgba(255, 250, 228, 0.95)");
  sunGlow.addColorStop(0.22, "rgba(255, 232, 174, 0.45)");
  sunGlow.addColorStop(1, "rgba(255, 224, 160, 0)");
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, width, height);

  // Distant Hazy Monument Valley Stepped Floating Spire Silhouettes (parallax)
  ctx.save();
  const spires = [
    { base: 0.11, w: 40, h: 98, y: 0.65 },
    { base: 0.27, w: 26, h: 72, y: 0.70 },
    { base: 0.58, w: 48, h: 118, y: 0.62 },
    { base: 0.84, w: 34, h: 84, y: 0.68 }
  ];
  for (const sp of spires) {
    const px = ((sp.base * width - cameraYaw * 95) % (width + 140) + (width + 140)) % (width + 140) - 70;
    const py = sp.y * height;
    // Stepped upper temple crown
    ctx.fillStyle = "rgba(68, 118, 168, 0.22)";
    ctx.fillRect(px - sp.w * 0.34, py - 14, sp.w * 0.68, 14);
    ctx.fillRect(px - sp.w * 0.5, py, sp.w, 12);
    // Tapered floating stone underside
    ctx.fillStyle = "rgba(58, 102, 148, 0.18)";
    ctx.beginPath();
    ctx.moveTo(px - sp.w * 0.44, py + 12);
    ctx.lineTo(px + sp.w * 0.44, py + 12);
    ctx.lineTo(px + sp.w * 0.14, py + sp.h);
    ctx.lineTo(px - sp.w * 0.14, py + sp.h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Layered Sunlit Mediterranean Cumulus Clouds
  ctx.save();
  for (let i = 0; i < 6; i++) {
    const drift = (time * (3.5 + i * 0.9) - cameraYaw * 65) % (width + 280);
    const cx = ((i * 240 + drift) % (width + 280) + (width + 280)) % (width + 280) - 140;
    const cy = height * (0.24 + (i % 3) * 0.18);
    const s = 0.85 + (i % 3) * 0.22;
    // Soft underside shadow
    ctx.fillStyle = "rgba(180, 212, 238, 0.34)";
    ctx.beginPath();
    ctx.roundRect(cx, cy + 8 * s, 116 * s, 18 * s, 9 * s);
    ctx.fill();
    // Sunlit cream cumulus puffs
    ctx.fillStyle = "rgba(255, 250, 238, 0.58)";
    ctx.beginPath();
    ctx.arc(cx + 28 * s, cy + 10 * s, 17 * s, 0, Math.PI * 2);
    ctx.arc(cx + 54 * s, cy + 4 * s, 23 * s, 0, Math.PI * 2);
    ctx.arc(cx + 82 * s, cy + 10 * s, 16 * s, 0, Math.PI * 2);
    ctx.roundRect(cx + 12 * s, cy + 6 * s, 88 * s, 18 * s, 9 * s);
    ctx.fill();
  }
  ctx.restore();
}

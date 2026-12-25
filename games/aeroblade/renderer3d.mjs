/**
 * AeroBlade — Zero-Dependency 3D Perspective Canvas Renderer (v2 Polish)
 * Third-person behind-the-hoverboard follow camera, painter's-algorithm depth-sorted
 * shaded 3D polygons, sculpted surf-stance aerospace pilot, machined delta-wing glider,
 * recurve energy-crossbow mounts, Dual-Ended Twin-Blade arcs, and precision bullseyes.
 */
import { COSMETIC_CATALOG } from "./game-logic.mjs";

function getRiderSkin(id) {
  return COSMETIC_CATALOG.riderSkins.find((s) => s.id === id) || COSMETIC_CATALOG.riderSkins[0];
}
function getBoardSkin(id) {
  return COSMETIC_CATALOG.boardSkins.find((s) => s.id === id) || COSMETIC_CATALOG.boardSkins[0];
}

export function createCamera(focusFighter) {
  const dist = 52;
  const heightOffset = 16.5;
  const cy = Math.cos(focusFighter.yaw);
  const sy = Math.sin(focusFighter.yaw);
  return {
    x: focusFighter.x - sy * dist,
    y: focusFighter.y + heightOffset - focusFighter.pitch * 12,
    z: focusFighter.z - cy * dist,
    yaw: focusFighter.yaw,
    pitch: focusFighter.pitch * 0.55 - 0.14,
    roll: focusFighter.roll * 0.30
  };
}

export function projectPoint(wx, wy, wz, cam, w, h, fov = 520) {
  const dx = wx - cam.x;
  const dy = wy - cam.y;
  const dz = wz - cam.z;

  const cy = Math.cos(-cam.yaw);
  const sy = Math.sin(-cam.yaw);
  const rx = dx * cy + dz * sy;
  const rz1 = -dx * sy + dz * cy;

  const cp = Math.cos(-cam.pitch);
  const sp = Math.sin(-cam.pitch);
  const ry1 = dy * cp - rz1 * sp;
  const rz = dy * sp + rz1 * cp;

  const cr = Math.cos(-cam.roll);
  const sr = Math.sin(-cam.roll);
  const fx = rx * cr - ry1 * sr;
  const fy = rx * sr + ry1 * cr;

  if (rz <= 2.5) return null;
  const scale = fov / rz;
  return {
    sx: w * 0.5 + fx * scale,
    sy: h * 0.50 - fy * scale,
    scale,
    depth: rz
  };
}

function drawPolygon(ctx, pts, fill, stroke = null, lineWidth = 1) {
  if (!pts || pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].sx, pts[0].sy);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].sx, pts[i].sy);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
}

export function renderAeroBlade3D(ctx, state, width, height) {
  const p1 = state.fighters.find((f) => f.id === "p1") || state.fighters[0];
  const cam = createCamera(p1);
  const fov = Math.min(width, height) * 0.86;

  ctx.save();
  // 1. Aerospace twilight-to-sunset sky dome
  const horizonY = Math.max(height * 0.24, Math.min(height * 0.72, height * 0.46 + cam.pitch * height * 0.55));
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, "#0c1a2b");
  skyGrad.addColorStop(0.36, "#163150");
  skyGrad.addColorStop(Math.max(0.42, Math.min(0.76, horizonY / height)), "#e87a41");
  skyGrad.addColorStop(Math.max(0.52, Math.min(0.88, (horizonY + 45) / height)), "#f5b841");
  skyGrad.addColorStop(1, "#182433");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Sun disc & atmospheric halo
  const sunX = width * 0.5 + Math.sin(-cam.yaw) * width * 0.52;
  const sunY = horizonY - 18;
  const sunR = Math.min(width, height) * 0.072;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, sunR * 0.15, sunX, sunY, sunR * 3.6);
  sunGlow.addColorStop(0, "rgba(255, 248, 224, 0.96)");
  sunGlow.addColorStop(0.28, "rgba(245, 184, 65, 0.52)");
  sunGlow.addColorStop(1, "rgba(232, 122, 65, 0)");
  ctx.fillStyle = sunGlow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR * 3.6, 0, Math.PI * 2);
  ctx.fill();

  // Layered sunlit cloud-wisp bands along horizon
  ctx.fillStyle = "rgba(255, 225, 185, 0.14)";
  for (let i = 0; i < 5; i++) {
    const cx = ((i * 230 - cam.yaw * 140) % (width + 260) + width + 260) % (width + 260) - 130;
    const cy = horizonY + 12 + (i % 3) * 18;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 95 + (i % 2) * 45, 9 + (i % 3) * 3, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Cloud-deck perspective grid
  ctx.strokeStyle = "rgba(220, 227, 236, 0.13)";
  ctx.lineWidth = 1;
  for (let gx = -240; gx <= 240; gx += 48) {
    const pA = projectPoint(gx, 0, -240, cam, width, height, fov);
    const pB = projectPoint(gx, 0, 240, cam, width, height, fov);
    if (pA && pB) { ctx.beginPath(); ctx.moveTo(pA.sx, pA.sy); ctx.lineTo(pB.sx, pB.sy); ctx.stroke(); }
  }
  for (let gz = -240; gz <= 240; gz += 48) {
    const pA = projectPoint(-240, 0, gz, cam, width, height, fov);
    const pB = projectPoint(240, 0, gz, cam, width, height, fov);
    if (pA && pB) { ctx.beginPath(); ctx.moveTo(pA.sx, pA.sy); ctx.lineTo(pB.sx, pB.sy); ctx.stroke(); }
  }

  const drawList = [];

  // 3a. Sky-Towers with illuminated telemetry window strips
  for (const tw of state.towers) {
    const centerP = projectPoint(tw.x, tw.height * 0.5, tw.z, cam, width, height, fov);
    if (!centerP || centerP.depth > 520) continue;
    drawList.push({
      depth: centerP.depth,
      draw() {
        const r = tw.radius;
        const hTop = tw.height;
        const corners = [[-r, -r], [r, -r], [r, r], [-r, r]];
        const bot = corners.map(([ox, oz]) => projectPoint(tw.x + ox, 0, tw.z + oz, cam, width, height, fov));
        const top = corners.map(([ox, oz]) => projectPoint(tw.x + ox * 0.72, hTop, tw.z + oz * 0.72, cam, width, height, fov));
        const faceColors = ["#233447", "#314660", "#1a2838", "#3e5570"];
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          if (bot[i] && bot[j] && top[j] && top[i]) {
            drawPolygon(ctx, [bot[i], bot[j], top[j], top[i]], faceColors[i], "rgba(220,227,236,0.22)", 1);
          }
        }
        // Illuminated vertical telemetry strip on front-facing spine
        const stripBot = projectPoint(tw.x, 12, tw.z - r * 0.96, cam, width, height, fov);
        const stripTop = projectPoint(tw.x, hTop - 8, tw.z - r * 0.70, cam, width, height, fov);
        if (stripBot && stripTop) {
          ctx.strokeStyle = "rgba(34, 229, 255, 0.52)";
          ctx.lineWidth = Math.max(1.2, 2.2 * stripTop.scale * 0.35);
          ctx.beginPath();
          ctx.moveTo(stripBot.sx, stripBot.sy);
          ctx.lineTo(stripTop.sx, stripTop.sy);
          ctx.stroke();
        }
        if (top[0] && top[1] && top[2] && top[3]) {
          drawPolygon(ctx, top, "#dce3ec", "#22e5ff", 1.2);
        }
        const beacon = projectPoint(tw.x, hTop + 5, tw.z, cam, width, height, fov);
        if (beacon) {
          const pulse = 0.65 + 0.35 * Math.sin(state.elapsed * 3.5 + tw.beaconPhase);
          ctx.fillStyle = `rgba(34, 229, 255, ${pulse})`;
          ctx.beginPath();
          ctx.arc(beacon.sx, beacon.sy, Math.max(2, 4 * beacon.scale), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });
  }

  // 3b. Floating Speed-Gate Sky-Rings
  for (const ring of state.rings) {
    const rp = projectPoint(ring.x, ring.y, ring.z, cam, width, height, fov);
    if (!rp || rp.depth > 480) continue;
    drawList.push({
      depth: rp.depth,
      draw() {
        const rad = ring.radius * rp.scale;
        ctx.save();
        ctx.strokeStyle = ring.cooldown > 0 ? "rgba(245, 184, 65, 0.6)" : "#3be8b0";
        ctx.lineWidth = Math.max(2, 3.0 * rp.scale * 0.25);
        ctx.beginPath();
        ctx.ellipse(rp.sx, rp.sy, rad, rad * 0.92, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,0.45)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(rp.sx, rp.sy, rad * 0.82, rad * 0.74, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  // 3c. Precision-Shot Bullseye Targets & Weak-Point Switches
  for (const pt of state.precisionTargets) {
    if (!pt.alive) continue;
    const pp = projectPoint(pt.x, pt.y, pt.z, cam, width, height, fov);
    if (!pp) continue;
    drawList.push({
      depth: pp.depth,
      draw() {
        const rad = Math.max(6, pt.radius * pp.scale);
        ctx.save();
        if (pt.kind === "switch") {
          ctx.fillStyle = "#ff3355";
          ctx.strokeStyle = "#f5b841";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(pp.sx, pp.sy - rad);
          ctx.lineTo(pp.sx + rad, pp.sy);
          ctx.lineTo(pp.sx, pp.sy + rad);
          ctx.lineTo(pp.sx - rad, pp.sy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = "#ff3355";
          ctx.beginPath();
          ctx.arc(pp.sx, pp.sy, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#f8f9fa";
          ctx.beginPath();
          ctx.arc(pp.sx, pp.sy, rad * 0.66, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#f5b841";
          ctx.beginPath();
          ctx.arc(pp.sx, pp.sy, rad * 0.32, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    });
  }

  // 3d. Fighters
  for (const f of state.fighters) {
    if (!f.alive) continue;
    const fp = projectPoint(f.x, f.y, f.z, cam, width, height, fov);
    if (!fp) continue;
    drawList.push({
      depth: fp.depth,
      draw() {
        drawFighter3D(ctx, f, fp, p1, cam, width, height, fov, state.elapsed);
      }
    });
  }

  // 3e. Projectiles (Crossbow Energy-Arrows & Novelty Skins)
  for (const p of state.projectiles) {
    const pp = projectPoint(p.x, p.y, p.z, cam, width, height, fov);
    if (!pp) continue;
    const tail = projectPoint(p.x - p.vx * 0.045, p.y - p.vy * 0.045, p.z - p.vz * 0.045, cam, width, height, fov);
    drawList.push({
      depth: pp.depth,
      draw() {
        drawProjectile3D(ctx, p, pp, tail);
      }
    });
  }

  // 3f. 3D Effects
  for (const fx of state.effects) {
    const ep = projectPoint(fx.x, fx.y, fx.z, cam, width, height, fov);
    if (!ep) continue;
    drawList.push({
      depth: ep.depth - 0.5,
      draw() {
        const t = 1 - fx.life / fx.maxLife;
        const r = Math.max(6, (10 + t * 26) * ep.scale);
        ctx.save();
        ctx.globalAlpha = Math.max(0, fx.life / fx.maxLife);
        ctx.strokeStyle = fx.color || "#22e5ff";
        ctx.lineWidth = fx.type === "twin-slash" ? 5 : 3;
        ctx.beginPath();
        ctx.arc(ep.sx, ep.sy, r, 0, Math.PI * 2);
        ctx.stroke();
        if (fx.type === "twin-slash" || fx.type === "slash") {
          ctx.strokeStyle = fx.secondaryColor || "#ffffff";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(ep.sx, ep.sy, r * 0.72, -0.8 + t * 4, 2.2 + t * 4);
          ctx.stroke();
        }
        ctx.restore();
      }
    });
  }

  drawList.sort((a, b) => b.depth - a.depth);
  for (const item of drawList) item.draw();

  drawInCanvasHUD(ctx, state, p1, cam, width, height, fov);
  ctx.restore();
}

function drawFighter3D(ctx, f, fp, p1, cam, w, h, fov, elapsed) {
  const bSkin = getBoardSkin(f.loadout.boardSkin);
  const rSkin = getRiderSkin(f.loadout.riderSkin);
  const s = fp.scale;

  // Contrail ribbon
  if (f.trail.length > 2) {
    ctx.save();
    ctx.strokeStyle = bSkin.trailColor;
    ctx.lineWidth = Math.max(1.5, 2.4 * s * 0.25);
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    let started = false;
    for (const pt of f.trail) {
      const tp = projectPoint(pt.x, pt.y - 1.5, pt.z, cam, w, h, fov);
      if (!tp) continue;
      if (!started) { ctx.moveTo(tp.sx, tp.sy); started = true; }
      else ctx.lineTo(tp.sx, tp.sy);
    }
    ctx.stroke();
    ctx.restore();
  }

  const spinAngle = f.spinTimer > 0 ? (f.spinTimer / 0.45) * Math.PI * 2 : 0;
  ctx.save();
  ctx.translate(fp.sx, fp.sy);
  ctx.rotate(f.roll + spinAngle);

  const deckW = Math.max(14, 9.8 * s);
  const deckH = Math.max(4, 2.8 * s);
  const bodyH = Math.max(10, 6.6 * s);

  // Twin jet-thruster glow plumes
  const jetPulse = 0.8 + 0.2 * Math.sin(elapsed * 28);
  ctx.fillStyle = bSkin.trailColor;
  ctx.beginPath();
  ctx.ellipse(-deckW * 0.36, deckH * 1.15, Math.max(2, 2.2 * s * jetPulse), Math.max(3, 3.8 * s * jetPulse), 0, 0, Math.PI * 2);
  ctx.ellipse(deckW * 0.36, deckH * 1.15, Math.max(2, 2.2 * s * jetPulse), Math.max(3, 3.8 * s * jetPulse), 0, 0, Math.PI * 2);
  ctx.fill();

  // Machined Multi-Panel Titanium Delta-Wing Hoverboard
  ctx.fillStyle = bSkin.hullColor;
  ctx.strokeStyle = bSkin.trimColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -deckH * 1.8);
  ctx.lineTo(deckW * 1.18, deckH * 0.15);
  ctx.lineTo(deckW * 0.86, deckH * 1.1);
  ctx.lineTo(deckW * 0.26, deckH * 0.72);
  ctx.lineTo(-deckW * 0.26, deckH * 0.72);
  ctx.lineTo(-deckW * 0.86, deckH * 1.1);
  ctx.lineTo(-deckW * 1.18, deckH * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Center titanium spine & footpads
  ctx.fillStyle = "#162638";
  ctx.fillRect(-deckW * 0.44, -deckH * 0.2, deckW * 0.24, deckH * 0.65);
  ctx.fillRect(deckW * 0.20, -deckH * 0.2, deckW * 0.24, deckH * 0.65);

  // Sculpted Crouched Surf-Stance Rider
  ctx.strokeStyle = "#0c1a2b";
  ctx.lineWidth = 1.2;

  // Bent legs anchored to hoverboard footpads
  ctx.fillStyle = "#1d2c3d";
  ctx.beginPath();
  ctx.moveTo(-deckW * 0.36, deckH * 0.15);
  ctx.lineTo(-deckW * 0.18, -bodyH * 0.45);
  ctx.lineTo(-deckW * 0.04, -bodyH * 0.45);
  ctx.lineTo(-deckW * 0.20, deckH * 0.15);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(deckW * 0.36, deckH * 0.15);
  ctx.lineTo(deckW * 0.18, -bodyH * 0.45);
  ctx.lineTo(deckW * 0.04, -bodyH * 0.45);
  ctx.lineTo(deckW * 0.20, deckH * 0.15);
  ctx.closePath();
  ctx.fill();

  // Armored Torso & Shoulder Pauldrons
  ctx.fillStyle = rSkin.suitColor;
  ctx.beginPath();
  ctx.moveTo(-deckW * 0.22, -bodyH * 0.42);
  ctx.lineTo(-deckW * 0.34, -bodyH * 1.02);
  ctx.lineTo(deckW * 0.34, -bodyH * 1.02);
  ctx.lineTo(deckW * 0.22, -bodyH * 0.42);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Aero-scarf streaming in the slipstream
  ctx.strokeStyle = rSkin.scarfColor;
  ctx.lineWidth = Math.max(2, 2.2 * s * 0.35);
  ctx.beginPath();
  ctx.moveTo(0, -bodyH * 0.96);
  ctx.quadraticCurveTo(deckW * 0.48, -bodyH * 0.80 + Math.sin(elapsed * 14) * 3, deckW * 0.82, -bodyH * 0.48);
  ctx.stroke();

  // Tapered Aerospace Helmet & Glowing Visor
  const headR = Math.max(3.4, 2.6 * s);
  ctx.fillStyle = rSkin.suitColor;
  ctx.beginPath();
  ctx.ellipse(0, -bodyH * 1.24, headR * 1.05, headR * 0.92, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = rSkin.visorColor;
  ctx.beginPath();
  ctx.roundRect(-headR * 0.85, -bodyH * 1.32, headR * 1.7, headR * 0.55, 2);
  ctx.fill();

  // Left & Right Mounted Weapons (fully visible inside viewport!)
  drawWeaponMount(ctx, f.leftStats, -1, deckW, bodyH, s, f.slashFx, f.twinBlade);
  drawWeaponMount(ctx, f.rightStats, 1, deckW, bodyH, s, f.slashFx, f.twinBlade);

  if (f.shieldActive) {
    ctx.strokeStyle = "rgba(245, 184, 65, 0.88)";
    ctx.fillStyle = "rgba(245, 184, 65, 0.16)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, -bodyH * 0.55, deckW * 1.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();

  // Rival targeting bracket, HP bar & distance meter
  if (f.id !== "p1") {
    const barW = Math.max(28, 34 * s * 0.45);
    const topY = fp.sy - Math.max(20, 14 * s);
    ctx.fillStyle = "rgba(12, 26, 43, 0.82)";
    ctx.fillRect(fp.sx - barW * 0.5, topY - 7, barW, 5);
    ctx.fillStyle = f.isBoss ? "#f5b841" : "#ff3355";
    ctx.fillRect(fp.sx - barW * 0.5, topY - 7, barW * (f.hp / f.maxHp), 5);

    const distM = Math.round(Math.hypot(f.x - p1.x, f.y - p1.y, f.z - p1.z));
    ctx.fillStyle = "rgba(220, 227, 236, 0.88)";
    ctx.font = "600 9px monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${distM}m`, fp.sx, topY - 10);

    if (f.markedTimer > 0) {
      ctx.strokeStyle = "#ff8c42";
      ctx.lineWidth = 1.6;
      ctx.strokeRect(fp.sx - barW * 0.65, topY - 14, barW * 1.3, barW * 1.1);
    }
  }
}

function drawWeaponMount(ctx, stats, dir, deckW, bodyH, s, slashFx, twinBlade) {
  const mx = dir * deckW * 1.05;
  const my = -bodyH * 0.25;
  const col = stats.skin.primaryColor;
  const sec = stats.skin.secondaryColor;

  if (stats.category === "melee") {
    // Machined hilt + blazing Plasma Blade / Dual-Ended Twin-Blade!
    const len = Math.max(16, (twinBlade ? 16 : 13) * s);
    ctx.save();
    ctx.fillStyle = "#1c2a3a";
    ctx.fillRect(mx - 3, my - 3, 6, 6);

    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(3, (slashFx > 0 ? 5.6 : 4.0) * s * 0.30);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(mx + dir * len, my - len * 0.55);
    ctx.stroke();

    ctx.strokeStyle = sec;
    ctx.lineWidth = Math.max(1.2, 1.8 * s * 0.25);
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(mx + dir * len * 0.94, my - len * 0.50);
    ctx.stroke();
    ctx.restore();
  } else {
    // Recurve Energy-Crossbow limbs + taut glowing bowstring + nocked arrow tip
    const bowR = Math.max(7, 5.2 * s);
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(2, 2.2 * s * 0.32);
    ctx.beginPath();
    ctx.arc(mx, my, bowR, -Math.PI * 0.48, Math.PI * 0.48, dir < 0);
    ctx.stroke();

    // Glowing bowstring
    ctx.strokeStyle = sec;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(mx, my - bowR);
    ctx.lineTo(mx - dir * bowR * 0.35, my);
    ctx.lineTo(mx, my + bowR);
    ctx.stroke();

    // Nocked arrow tip
    ctx.fillStyle = sec;
    ctx.beginPath();
    ctx.arc(mx + dir * bowR * 0.65, my, Math.max(2, 1.5 * s * 0.3), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawProjectile3D(ctx, p, pp, tail) {
  const r = Math.max(2.5, p.radius * pp.scale * 0.65);
  ctx.save();
  if (p.skinStyle === "candy-bolt") {
    ctx.strokeStyle = p.color;
    ctx.lineWidth = Math.max(2.5, r * 1.1);
    ctx.beginPath();
    ctx.moveTo(pp.sx, pp.sy);
    if (tail) ctx.lineTo(tail.sx, tail.sy);
    ctx.stroke();
    ctx.strokeStyle = p.secondaryColor;
    ctx.lineWidth = Math.max(1.2, r * 0.55);
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pp.sx, pp.sy);
    if (tail) ctx.lineTo(tail.sx, tail.sy);
    ctx.stroke();
  } else if (p.skinStyle === "origami-dart") {
    ctx.fillStyle = p.color;
    ctx.strokeStyle = p.secondaryColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pp.sx, pp.sy - r * 1.5);
    ctx.lineTo(pp.sx + r * 1.3, pp.sy + r);
    ctx.lineTo(pp.sx, pp.sy + r * 0.4);
    ctx.lineTo(pp.sx - r * 1.3, pp.sy + r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.strokeStyle = p.color;
    ctx.lineWidth = Math.max(2, r * 0.9);
    ctx.beginPath();
    ctx.moveTo(pp.sx, pp.sy);
    if (tail) ctx.lineTo(tail.sx, tail.sy);
    ctx.stroke();

    ctx.fillStyle = p.secondaryColor;
    ctx.beginPath();
    ctx.arc(pp.sx, pp.sy, Math.max(2, r * 0.72), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawInCanvasHUD(ctx, state, p1, cam, w, h, fov) {
  const cx = w * 0.5;
  const cy = h * 0.41;
  ctx.save();
  ctx.strokeStyle = "rgba(34, 229, 255, 0.78)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 22, cy); ctx.lineTo(cx - 10, cy);
  ctx.moveTo(cx + 10, cy); ctx.lineTo(cx + 22, cy);
  ctx.moveTo(cx, cy - 22); ctx.lineTo(cx, cy - 10);
  ctx.moveTo(cx, cy + 10); ctx.lineTo(cx, cy + 22);
  ctx.stroke();

  // Altimeter tape
  const altX = w - 26;
  const altTop = h * 0.24;
  const altH = h * 0.36;
  ctx.fillStyle = "rgba(12, 26, 43, 0.62)";
  ctx.fillRect(altX - 18, altTop, 32, altH);
  ctx.strokeStyle = "rgba(220, 227, 236, 0.35)";
  ctx.strokeRect(altX - 18, altTop, 32, altH);
  const altRatio = Math.max(0, Math.min(1, (p1.y - 16) / 119));
  const markerY = altTop + altH * (1 - altRatio);
  ctx.fillStyle = "#22e5ff";
  ctx.fillRect(altX - 16, markerY - 2, 28, 4);
  ctx.fillStyle = "#dce3ec";
  ctx.font = "600 10px monospace";
  ctx.textAlign = "center";
  ctx.fillText(`${Math.round(p1.y * 10)}m`, altX - 2, altTop - 6);

  const markers = [
    ...state.fighters.filter((f) => f.team !== "alpha" && f.alive).map((f) => ({ x: f.x, y: f.y, z: f.z, color: f.isBoss ? "#f5b841" : "#ff3355" })),
    ...state.precisionTargets.filter((t) => t.alive).map((t) => ({ x: t.x, y: t.y, z: t.z, color: "#3be8b0" }))
  ];
  for (const m of markers) {
    const mp = projectPoint(m.x, m.y, m.z, cam, w, h, fov);
    if (!mp || mp.sx < 24 || mp.sx > w - 24 || mp.sy < 24 || mp.sy > h - 24) {
      const dx = m.x - p1.x;
      const dz = m.z - p1.z;
      const relAng = Math.atan2(dx, dz) - p1.yaw;
      const ex = w * 0.5 + Math.sin(relAng) * Math.min(w * 0.42, 220);
      const ey = Math.max(54, Math.min(h - 54, h * 0.5 - Math.cos(relAng) * Math.min(h * 0.34, 150)));
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(ex, ey, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * AeroBlade 2: Sky-Citadel — Next-Gen 3D Perspective Canvas Renderer
 * Renders multi-tier Sky-Citadel canyons, elevated air-bridges, boost-tunnels,
 * swirling wind updrafts, colossal Boss Dreadnought Airships with multi-turret
 * weak-points, 2v2 Wingman formation, and all 4-Pack cosmetic visuals.
 */
import { COSMETIC_CATALOG } from "./game-logic.mjs";

const PALETTES = {
  "dawn-citadel": {
    skyTop: "#091426",
    skyMid: "#173352",
    skyHorizon: "#e88d4f",
    cloudDeck: "#243b55",
    sunCore: "#fff7d6",
    sunGlow: "rgba(255, 196, 110, 0.42)",
    towerFront: "#1c2c42",
    towerSide: "#101b2c",
    towerTop: "#7dd3fc",
    accent: "#38e8ff"
  },
  "azure-spire": {
    skyTop: "#07172b",
    skyMid: "#0e3a5c",
    skyHorizon: "#56cfe1",
    cloudDeck: "#163b54",
    sunCore: "#f0fdff",
    sunGlow: "rgba(86, 207, 225, 0.36)",
    towerFront: "#1d354f",
    towerSide: "#0f2033",
    towerTop: "#a5f3fc",
    accent: "#22e5ff"
  },
  "amber-storm": {
    skyTop: "#14101d",
    skyMid: "#362135",
    skyHorizon: "#f59e0b",
    cloudDeck: "#2c1f2e",
    sunCore: "#fef3c7",
    sunGlow: "rgba(245, 158, 11, 0.42)",
    towerFront: "#2c2438",
    towerSide: "#1a1424",
    towerTop: "#fcd34d",
    accent: "#f59e0b"
  },
  "cobalt-zenith": {
    skyTop: "#050d1e",
    skyMid: "#122a54",
    skyHorizon: "#60a5fa",
    cloudDeck: "#152a4a",
    sunCore: "#eff6ff",
    sunGlow: "rgba(96, 165, 250, 0.38)",
    towerFront: "#1e3252",
    towerSide: "#101c33",
    towerTop: "#93c5fd",
    accent: "#38bdf8"
  }
};

function project(wx, wy, wz, cam, w, h) {
  const dz = wz - cam.z;
  if (dz <= 4) return null;
  const focal = Math.min(w, h) * 0.92;
  const scale = focal / dz;
  const sx = w * 0.5 + (wx - cam.x) * scale;
  const sy = h * 0.50 - (wy - cam.y) * scale;
  return { sx, sy, scale, dz };
}

function getRiderSkin(id) {
  return COSMETIC_CATALOG.riderSkins.find((s) => s.id === id) || COSMETIC_CATALOG.riderSkins[0];
}
function getBoardSkin(id) {
  return COSMETIC_CATALOG.boardSkins.find((s) => s.id === id) || COSMETIC_CATALOG.boardSkins[0];
}
function getWeaponSkin(id) {
  return COSMETIC_CATALOG.weaponSkins.find((s) => s.id === id) || COSMETIC_CATALOG.weaponSkins[0];
}

function drawMonolith(ctx, m, cam, w, h, pal) {
  const pTop = project(m.x, m.y + m.h, m.z, cam, w, h);
  const pBot = project(m.x, m.y - 24, m.z, cam, w, h);
  if (!pTop || !pBot) return;
  const halfW = m.w * 0.5 * pTop.scale;
  const sideW = halfW * 0.36;
  const topY = pTop.sy;
  const botY = pBot.sy;
  const cx = pTop.sx;

  // Main citadel face
  ctx.fillStyle = pal.towerFront;
  ctx.beginPath();
  ctx.moveTo(cx - halfW, topY);
  ctx.lineTo(cx + halfW, topY);
  ctx.lineTo(cx + halfW * 0.88, botY);
  ctx.lineTo(cx - halfW * 0.88, botY);
  ctx.closePath();
  ctx.fill();

  // Shaded side bevel
  ctx.fillStyle = pal.towerSide;
  ctx.beginPath();
  ctx.moveTo(cx + halfW, topY);
  ctx.lineTo(cx + halfW + sideW, topY + 6 * pTop.scale);
  ctx.lineTo(cx + halfW * 0.88 + sideW * 0.8, botY);
  ctx.lineTo(cx + halfW * 0.88, botY);
  ctx.closePath();
  ctx.fill();

  // Sun-lit terraced cap
  ctx.fillStyle = pal.towerTop;
  ctx.fillRect(cx - halfW, topY - Math.max(2, 3 * pTop.scale), halfW * 2, Math.max(2, 3.5 * pTop.scale));

  // Glowing vertical aerospace conduit strip
  ctx.strokeStyle = pal.accent;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = Math.max(1, 1.5 * pTop.scale);
  ctx.beginPath();
  ctx.moveTo(cx - halfW * 0.28, topY + 6 * pTop.scale);
  ctx.lineTo(cx - halfW * 0.24, botY - 8 * pTop.scale);
  ctx.stroke();

  // Floating island underside thruster crystal
  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  ctx.moveTo(cx - halfW * 0.45, botY);
  ctx.lineTo(cx + halfW * 0.45, botY);
  ctx.lineTo(cx, botY + Math.max(6, 14 * pTop.scale));
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawAirBridge(ctx, ab, cam, w, h, pal) {
  const p1 = project(ab.x1, ab.y, ab.z, cam, w, h);
  const p2 = project(ab.x2, ab.y, ab.z, cam, w, h);
  if (!p1 || !p2) return;
  const thick = Math.max(3, ab.thickness * p1.scale);

  // Bridge deck beam
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.moveTo(p1.sx, p1.sy - thick * 0.5);
  ctx.lineTo(p2.sx, p2.sy - thick * 0.5);
  ctx.lineTo(p2.sx, p2.sy + thick * 0.5);
  ctx.lineTo(p1.sx, p1.sy + thick * 0.5);
  ctx.closePath();
  ctx.fill();

  // Glowing energy guardrails
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = Math.max(1.2, 1.8 * p1.scale);
  ctx.beginPath();
  ctx.moveTo(p1.sx, p1.sy - thick * 0.65);
  ctx.lineTo(p2.sx, p2.sy - thick * 0.65);
  ctx.stroke();

  // Under-truss amber strip
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = Math.max(1, 1.2 * p1.scale);
  ctx.beginPath();
  ctx.moveTo(p1.sx, p1.sy + thick * 0.6);
  ctx.lineTo(p2.sx, p2.sy + thick * 0.6);
  ctx.stroke();
}

function drawUpdraft(ctx, u, cam, w, h, elapsed) {
  const pBot = project(u.x, u.yMin, u.z, cam, w, h);
  const pTop = project(u.x, u.yMax, u.z, cam, w, h);
  if (!pBot || !pTop) return;
  const rad = Math.max(6, u.radius * 0.55 * pTop.scale);

  const grad = ctx.createLinearGradient(0, pBot.sy, 0, pTop.sy);
  grad.addColorStop(0, "rgba(56, 232, 255, 0.04)");
  grad.addColorStop(0.5, "rgba(52, 211, 153, 0.16)");
  grad.addColorStop(1, "rgba(56, 232, 255, 0.02)");
  ctx.fillStyle = grad;
  ctx.fillRect(pTop.sx - rad, pTop.sy, rad * 2, pBot.sy - pTop.sy);

  // Rising wind chevrons
  ctx.strokeStyle = "rgba(110, 231, 183, 0.65)";
  ctx.lineWidth = Math.max(1.2, 1.8 * pTop.scale);
  const span = pBot.sy - pTop.sy;
  for (let i = 0; i < 4; i++) {
    const t = ((elapsed * 0.9 + i * 0.25) % 1);
    const cy = pBot.sy - t * span;
    const cw = rad * 0.65;
    ctx.beginPath();
    ctx.moveTo(pTop.sx - cw, cy + cw * 0.45);
    ctx.lineTo(pTop.sx, cy);
    ctx.lineTo(pTop.sx + cw, cy + cw * 0.45);
    ctx.stroke();
  }
}

function drawBoostTunnel(ctx, bt, cam, w, h, elapsed) {
  const p = project(bt.x, bt.y, bt.z, cam, w, h);
  if (!p) return;
  const r = Math.max(6, bt.radius * p.scale);
  const pulse = 1 + Math.sin(elapsed * 6) * 0.05;

  // Outer glowing accelerator ring
  ctx.strokeStyle = "#22e5ff";
  ctx.lineWidth = Math.max(2, 3.2 * p.scale);
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, r * pulse, 0, Math.PI * 2);
  ctx.stroke();

  // Inner golden speed-gate ring
  ctx.strokeStyle = "#fbbf24";
  ctx.lineWidth = Math.max(1.2, 1.6 * p.scale);
  ctx.setLineDash([Math.max(4, 6 * p.scale), Math.max(3, 4 * p.scale)]);
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, r * 0.78, elapsed * 1.5, elapsed * 1.5 + Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawPrecisionRing(ctx, ring, cam, w, h, elapsed) {
  const p = project(ring.x, ring.y, ring.z, cam, w, h);
  if (!p) return;
  const r = Math.max(6, ring.radius * p.scale);
  ctx.strokeStyle = ring.hit ? "#34d399" : "#fbbf24";
  ctx.lineWidth = Math.max(2, 3.0 * p.scale);
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Bullseye center pip
  if (!ring.hit) {
    ctx.fillStyle = "#f43f5e";
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, Math.max(2.5, r * 0.24 * (1 + Math.sin(elapsed * 8) * 0.12)), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawDreadnought(ctx, dn, cam, w, h, elapsed) {
  if (!dn || !dn.alive) return;
  const p = project(dn.x, dn.y, dn.z, cam, w, h);
  if (!p) return;
  const hw = dn.hullWidth * 0.5 * p.scale;
  const hh = dn.hullHeight * 0.5 * p.scale;

  ctx.save();
  ctx.translate(p.sx, p.sy);

  // Twin glowing aft propulsion nacelles
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(-hw * 0.85, -hh * 0.35, hw * 0.22, hh * 0.7);
  ctx.fillRect(hw * 0.63, -hh * 0.35, hw * 0.22, hh * 0.7);
  ctx.fillStyle = "#38e8ff";
  ctx.beginPath();
  ctx.arc(-hw * 0.74, 0, Math.max(3, hh * 0.22), 0, Math.PI * 2);
  ctx.arc(hw * 0.74, 0, Math.max(3, hh * 0.22), 0, Math.PI * 2);
  ctx.fill();

  // Colossal armored Dreadnought hull
  ctx.fillStyle = dn.hitFlash > 0 ? "#fef3c7" : "#1e293b";
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = Math.max(1.5, 2 * p.scale);
  ctx.beginPath();
  ctx.moveTo(-hw, 0);
  ctx.lineTo(-hw * 0.68, -hh * 0.95);
  ctx.lineTo(hw * 0.68, -hh * 0.95);
  ctx.lineTo(hw, 0);
  ctx.lineTo(hw * 0.62, hh * 0.85);
  ctx.lineTo(-hw * 0.62, hh * 0.85);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Command bridge superstructure & glowing slit
  ctx.fillStyle = "#334155";
  ctx.fillRect(-hw * 0.32, -hh * 1.45, hw * 0.64, hh * 0.55);
  ctx.fillStyle = "#f59e0b";
  ctx.fillRect(-hw * 0.24, -hh * 1.28, hw * 0.48, Math.max(2, hh * 0.16));

  // Center Citadel Core (glows gold/crimson when exposed)
  const corePulse = 1 + Math.sin(elapsed * 8) * 0.14;
  ctx.fillStyle = dn.coreExposed ? "#fbbf24" : "#334155";
  ctx.strokeStyle = dn.coreExposed ? "#f43f5e" : "#64748b";
  ctx.lineWidth = Math.max(1.5, 2.2 * p.scale);
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(5, hh * 0.42 * corePulse), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();

  // Boss nameplate clamped inside viewport bounds (never clips on 390px mobile)
  const aliveTurrets = dn.turrets.filter((t) => t.alive).length;
  const labelText = (w < 460 ? "DREADNOUGHT" : dn.name.toUpperCase()) + (dn.coreExposed ? " [CORE OPEN]" : " [" + aliveTurrets + " TURRETS]");
  const labelX = Math.max(92, Math.min(w - 92, p.sx));
  ctx.font = "700 " + (w < 460 ? 10 : 11) + "px ui-monospace, SFMono-Regular, monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = "#fde68a";
  ctx.fillText(labelText, labelX, p.sy - hh * 1.68);

  // Draw individual destructible Turret Weak-Points
  for (const t of dn.turrets) {
    if (!t.alive) continue;
    const tp = project(dn.x + t.ox, dn.y + t.oy, dn.z + t.oz, cam, w, h);
    if (!tp) continue;
    const tr = Math.max(5.5, 8.5 * tp.scale);
    ctx.save();
    ctx.translate(tp.sx, tp.sy);

    // Weak-point target lock brackets
    ctx.strokeStyle = t.hitFlash > 0 ? "#ffffff" : "#f43f5e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, tr * (1.2 + Math.sin(elapsed * 7) * 0.08), 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = t.hitFlash > 0 ? "#fef08a" : "#fb7185";
    ctx.beginPath();
    ctx.arc(0, 0, tr * 0.65, 0, Math.PI * 2);
    ctx.fill();

    // Mini turret HP bar
    const bw = Math.max(24, tr * 3.0);
    ctx.fillStyle = "rgba(15,23,42,0.85)";
    ctx.fillRect(-bw * 0.5, -tr - 10, bw, 4);
    ctx.fillStyle = "#f43f5e";
    ctx.fillRect(-bw * 0.5, -tr - 10, bw * (t.hp / t.maxHp), 4);
    ctx.restore();
  }
}

function drawFighter3D(ctx, f, cam, w, h, elapsed, wingmanOrder) {
  if (!f.alive) return;
  const p = project(f.x, f.y, f.z, cam, w, h);
  if (!p) return;

  const s = p.scale;
  const deckW = 10.4 * s;
  const deckH = 3.8 * s;
  const bodyH = 6.8 * s;

  const rSkin = getRiderSkin(f.loadout.riderSkinId);
  const bSkin = getBoardSkin(f.loadout.boardSkinId);
  const lSkin = getWeaponSkin(f.loadout.leftWeaponSkinId);
  const rwSkin = getWeaponSkin(f.loadout.rightWeaponSkinId);

  ctx.save();
  ctx.translate(p.sx, p.sy);
  ctx.rotate((f.bank || 0) * 0.45 + (f.spinTimer > 0 ? (0.45 - f.spinTimer) * 14 : 0));

  // Twin afterburner thruster plumes
  const thrustLen = (f.boostTimer > 0 ? 10.5 : 6.0) * s * (0.85 + Math.sin(elapsed * 24) * 0.15);
  ctx.fillStyle = bSkin.trailColor || "#38e8ff";
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.moveTo(-deckW * 0.32, deckH * 0.7);
  ctx.lineTo(-deckW * 0.16, deckH * 0.7);
  ctx.lineTo(-deckW * 0.24, deckH * 0.7 + thrustLen);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(deckW * 0.16, deckH * 0.7);
  ctx.lineTo(deckW * 0.32, deckH * 0.7);
  ctx.lineTo(deckW * 0.24, deckH * 0.7 + thrustLen);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Machined delta-wing hoverboard deck
  ctx.fillStyle = f.hitFlash > 0 ? "#ffffff" : (bSkin.deckColor || "#cbd5e1");
  ctx.strokeStyle = bSkin.accent || f.accent;
  ctx.lineWidth = Math.max(1.2, 1.8 * s);
  ctx.beginPath();
  ctx.moveTo(0, -deckH * 1.1);
  ctx.lineTo(deckW, deckH * 0.25);
  ctx.lineTo(deckW * 0.62, deckH * 0.95);
  ctx.lineTo(-deckW * 0.62, deckH * 0.95);
  ctx.lineTo(-deckW, deckH * 0.25);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cosmetic board pattern accent (Solara sun-glyph / carbon / chrome)
  ctx.strokeStyle = bSkin.accent || "#38e8ff";
  ctx.lineWidth = Math.max(1, 1.1 * s);
  ctx.beginPath();
  ctx.moveTo(-deckW * 0.45, deckH * 0.25);
  ctx.lineTo(0, -deckH * 0.55);
  ctx.lineTo(deckW * 0.45, deckH * 0.25);
  ctx.stroke();

  // Crouched aerospace pilot silhouette
  // Split boots anchored to deck
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = Math.max(2, 2.2 * s);
  ctx.beginPath();
  ctx.moveTo(-deckW * 0.24, deckH * 0.35);
  ctx.lineTo(-deckW * 0.14, -bodyH * 0.32);
  ctx.moveTo(deckW * 0.24, deckH * 0.35);
  ctx.lineTo(deckW * 0.14, -bodyH * 0.32);
  ctx.stroke();

  // Armored torso + pauldrons
  ctx.fillStyle = rSkin.suitColor || "#1e293b";
  ctx.beginPath();
  ctx.moveTo(-deckW * 0.30, -bodyH * 0.92);
  ctx.lineTo(deckW * 0.30, -bodyH * 0.92);
  ctx.lineTo(deckW * 0.18, -bodyH * 0.26);
  ctx.lineTo(-deckW * 0.18, -bodyH * 0.26);
  ctx.closePath();
  ctx.fill();

  // Dynamic wind-swept scarf
  ctx.strokeStyle = rSkin.scarfColor || "#f97316";
  ctx.lineWidth = Math.max(1.5, 1.8 * s);
  ctx.beginPath();
  ctx.moveTo(0, -bodyH * 0.95);
  ctx.quadraticCurveTo(deckW * 0.42, -bodyH * 0.8 + Math.sin(elapsed * 12) * 2 * s, deckW * 0.72, -bodyH * 0.52);
  ctx.stroke();

  // Tapered aero-visor helmet
  ctx.fillStyle = rSkin.helmetColor || "#e2e8f0";
  ctx.beginPath();
  ctx.arc(0, -bodyH * 1.18, Math.max(3, 2.5 * s), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = rSkin.visorColor || f.accent;
  ctx.fillRect(-2.0 * s, -bodyH * 1.24, 4.0 * s, Math.max(1.5, 1.1 * s));

  // Left & Right Weapon Mounts
  const drawMount = (side, weaponId, wSkin, slashAnim) => {
    const dir = side === "left" ? -1 : 1;
    const mx = dir * deckW * 0.95;
    const my = -deckH * 0.1;
    if (weaponId === "plasma-blade") {
      const bladeLen = (slashAnim > 0 ? 18 : 13) * s;
      ctx.strokeStyle = wSkin.glowColor || "#22e5ff";
      ctx.lineWidth = Math.max(2.5, 3.2 * s);
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + dir * bladeLen, my - bladeLen * 0.42);
      ctx.stroke();
      ctx.strokeStyle = wSkin.bladeColor || "#ffffff";
      ctx.lineWidth = Math.max(1, 1.3 * s);
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + dir * bladeLen, my - bladeLen * 0.42);
      ctx.stroke();
    } else {
      // Recurve energy crossbow bow-limbs
      const bowR = Math.max(4, 4.8 * s);
      ctx.strokeStyle = wSkin.boltColor || "#38bdf8";
      ctx.lineWidth = Math.max(1.5, 1.8 * s);
      ctx.beginPath();
      ctx.arc(mx, my, bowR, dir < 0 ? Math.PI * 0.6 : -Math.PI * 0.4, dir < 0 ? Math.PI * 1.4 : Math.PI * 0.4);
      ctx.stroke();
    }
  };
  drawMount("left", f.loadout.leftWeapon, lSkin, f.slashAnimLeft);
  drawMount("right", f.loadout.rightWeapon, rwSkin, f.slashAnimRight);

  // Vanguard Shield Dome
  if (f.shieldActive) {
    ctx.strokeStyle = "rgba(56, 232, 255, 0.78)";
    ctx.fillStyle = "rgba(56, 232, 255, 0.12)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -bodyH * 0.4, deckW * 1.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // Floating HUD tags for Wingman & Rivals
  if (!f.isPlayer) {
    const tagY = p.sy - bodyH * 1.8 - 10;
    const bw = Math.max(30, 38);
    ctx.fillStyle = "rgba(15,23,42,0.8)";
    ctx.fillRect(p.sx - bw * 0.5, tagY, bw, 4);
    ctx.fillStyle = f.isWingman ? "#34d399" : "#f43f5e";
    ctx.fillRect(p.sx - bw * 0.5, tagY, bw * (f.hp / f.maxHp), 4);

    ctx.font = "700 10px ui-monospace, SFMono-Regular, monospace";
    ctx.textAlign = "center";
    ctx.fillStyle = f.isWingman ? "#6ee7b7" : "#fda4af";
    const label = f.isWingman
      ? "WINGMAN [" + (wingmanOrder || "FOCUS").toUpperCase() + "]"
      : f.riderName.toUpperCase() + " " + Math.round(p.dz) + "m";
    ctx.fillText(label, p.sx, tagY - 4);
  }
}

function drawProjectile(ctx, proj, cam, w, h) {
  const p = project(proj.x, proj.y, proj.z, cam, w, h);
  if (!p) return;
  const r = Math.max(2.2, Math.min(7.5, proj.radius * 0.65 * p.scale));
  const tag = proj.skin?.visualTag || "standard-bolt";
  const color = proj.skin?.boltColor || (proj.team === "ally" ? "#38e8ff" : "#fb7185");
  const trail = proj.skin?.trailColor || "#ffffff";

  ctx.save();
  ctx.translate(p.sx, p.sy);
  if (tag === "origami-dart" || tag === "origami-crane") {
    ctx.fillStyle = color;
    ctx.strokeStyle = trail;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.7);
    ctx.lineTo(r * 1.4, r * 1.2);
    ctx.lineTo(0, r * 0.4);
    ctx.lineTo(-r * 1.4, r * 1.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (tag === "gale-boomerang") {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, r * 0.55);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.35, 0, Math.PI * 1.15);
    ctx.stroke();
  } else if (tag === "flak-orb") {
    ctx.fillStyle = trail;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Crisp feathered energy crossbow arrow dart
    ctx.strokeStyle = trail;
    ctx.lineWidth = Math.max(1.4, r * 0.42);
    ctx.beginPath();
    ctx.moveTo(0, -r * 2.1);
    ctx.lineTo(0, r * 1.8);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -r * 2.3);
    ctx.lineTo(r * 0.9, -r * 0.6);
    ctx.lineTo(-r * 0.9, -r * 0.6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function renderMatch3D(ctx, st, width, height) {
  const pal = PALETTES[st.arena?.skyPalette] || PALETTES["dawn-citadel"];
  const player = st.fighters[0];

  // Camera cleanly framed behind & slightly above player so rider sits in lower third
  const cam = {
    x: player.x * 0.78,
    y: player.y + 15.5,
    z: player.z - 52
  };

  // 1. Multi-stop Sky-Citadel backdrop
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, pal.skyTop);
  skyGrad.addColorStop(0.48, pal.skyMid);
  skyGrad.addColorStop(0.76, pal.skyHorizon);
  skyGrad.addColorStop(1, pal.cloudDeck);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // High-altitude solar halo
  const sunX = width * 0.50;
  const sunY = height * 0.34;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, width * 0.24);
  sunGrad.addColorStop(0, pal.sunCore);
  sunGrad.addColorStop(0.22, pal.sunGlow);
  sunGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, width, height);

  // Lower volumetric cloud deck lines
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    const gy = height * (0.68 + i * 0.055);
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }

  // 2. Depth-sorted 3D Sky-Citadel World Objects (painter's algorithm)
  const drawables = [];
  for (const m of st.monoliths) drawables.push({ z: m.z, draw: () => drawMonolith(ctx, m, cam, width, height, pal) });
  for (const ab of st.airBridges) drawables.push({ z: ab.z, draw: () => drawAirBridge(ctx, ab, cam, width, height, pal) });
  for (const u of st.updrafts) drawables.push({ z: u.z, draw: () => drawUpdraft(ctx, u, cam, width, height, st.elapsed) });
  for (const bt of st.boostTunnels) drawables.push({ z: bt.z, draw: () => drawBoostTunnel(ctx, bt, cam, width, height, st.elapsed) });
  for (const ring of st.rings) drawables.push({ z: ring.z, draw: () => drawPrecisionRing(ctx, ring, cam, width, height, st.elapsed) });
  if (st.dreadnought && st.dreadnought.alive) {
    drawables.push({ z: st.dreadnought.z, draw: () => drawDreadnought(ctx, st.dreadnought, cam, width, height, st.elapsed) });
  }
  for (const f of st.fighters) {
    drawables.push({ z: f.z, draw: () => drawFighter3D(ctx, f, cam, width, height, st.elapsed, st.wingmanOrder) });
  }
  for (const pr of st.projectiles) {
    drawables.push({ z: pr.z, draw: () => drawProjectile(ctx, pr, cam, width, height) });
  }
  drawables.sort((a, b) => b.z - a.z);
  for (const item of drawables) item.draw();

  // 3. Center Crossbow Aiming Reticle
  const rx = width * 0.5;
  const ry = height * 0.44;
  ctx.strokeStyle = "rgba(56, 232, 255, 0.85)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(rx, ry, 11, 0, Math.PI * 2);
  ctx.moveTo(rx - 17, ry); ctx.lineTo(rx - 7, ry);
  ctx.moveTo(rx + 7, ry); ctx.lineTo(rx + 17, ry);
  ctx.moveTo(rx, ry - 17); ctx.lineTo(rx, ry - 7);
  ctx.moveTo(rx, ry + 7); ctx.lineTo(rx, ry + 17);
  ctx.stroke();

  // 4. Right-edge Altitude Ladder
  const ladX = width - 26;
  const ladTop = height * 0.24;
  const ladH = height * 0.44;
  ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
  ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
  ctx.lineWidth = 1;
  ctx.fillRect(ladX - 7, ladTop, 14, ladH);
  ctx.strokeRect(ladX - 7, ladTop, 14, ladH);
  const altRatio = Math.max(0, Math.min(1, (player.y - 12) / 116));
  const pipY = ladTop + ladH * (1 - altRatio);
  ctx.fillStyle = "#38e8ff";
  ctx.fillRect(ladX - 9, pipY - 2, 18, 4);
  ctx.font = "700 10px ui-monospace, SFMono-Regular, monospace";
  ctx.textAlign = "right";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText(Math.round(player.y * 4) + "m", ladX + 8, ladTop - 6);
}

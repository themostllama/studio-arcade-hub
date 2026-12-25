import {
  POLLACK_ACTS,
  POLLACK_COLUMNS,
  SYMBOLS_BY_ID,
  CARDS_BY_ID,
} from "./shared/data.mjs";
import {
  getPilgrimageStatus,
  getCardGateStatus,
  getColumnSightline,
} from "./shared/engine.mjs";

export class WorldRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.backdrops = {};
    this.particles = [];
    this.trails = [];
    this.time = 0;
    this.foolVisualX = 0.16;
    this.facing = 1;
    this.walkBob = 0;
    this.loadBackdrops();
  }

  loadBackdrops() {
    for (const act of POLLACK_ACTS) {
      const img = new Image();
      img.src = act.backdrop;
      this.backdrops[act.id] = img;
    }
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }

  spawnBurst(nx, ny, color = "#f5d276", count = 26) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 45 + Math.random() * 140;
      this.particles.push({
        nx,
        ny,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 25,
        r: 2 + Math.random() * 4.5,
        color: i % 3 === 0 ? "#3bc4c9" : i % 3 === 1 ? color : "#f3ead8",
        life: 1,
        decay: 0.7 + Math.random() * 0.6,
      });
    }
  }

  spawnSpellTrail(color) {
    this.trails.push({
      t: 0,
      color,
    });
  }

  drawBackdrop(ctx, w, h, actId) {
    const img = this.backdrops[actId];
    if (img && img.complete && img.naturalWidth > 0) {
      const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = (w - dw) * 0.5;
      const dy = (h - dh) * 0.5;
      ctx.drawImage(img, dx, dy, dw, dh);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#16263d");
      g.addColorStop(1, "#2a3c4d");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    // Warm illuminated vignette so UI and characters pop crisply
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    vig.addColorStop(0, "rgba(10, 18, 30, 0.04)");
    vig.addColorStop(1, "rgba(10, 16, 28, 0.52)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  // Draws natural foreground -> mid-distance -> far-horizon sightline for the focused Vertical Column
  drawHorizonSightline(ctx, w, h, state) {
    const focusedCard = CARDS_BY_ID[state.focusedCardId];
    const col = state.octaveSightCol || (focusedCard ? focusedCard.col : 1);
    const sight = getColumnSightline(state, col);
    if (!sight) return;

    const spotlight = state.octaveSightCol !== null;
    if (spotlight) {
      // Softly veil the rest of the world in translucent visionary mist
      ctx.save();
      ctx.fillStyle = "rgba(12, 20, 36, 0.62)";
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // Receding horizon trajectory: Foreground (Octave I) -> Mid-Distance (Octave II) -> Far Horizon (Octave III)
    const baseX = w * (0.28 + ((col - 1) / 6) * 0.44);
    const pts = [
      { x: baseX - 95, y: h * 0.64, r: spotlight ? 34 : 18, label: "Foreground · Octave I" },
      { x: baseX,      y: h * 0.46, r: spotlight ? 30 : 15, label: "Mid-Distance · Octave II" },
      { x: baseX + 90, y: h * 0.30, r: spotlight ? 26 : 12, label: "Far Horizon · Octave III" },
    ];

    ctx.save();
    // Luminous psychedelic filament connecting the 3 octaves along the receding horizon
    const grad = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[2].x, pts[2].y);
    grad.addColorStop(0, "rgba(245, 210, 118, " + (spotlight ? "0.95" : "0.42") + ")");
    grad.addColorStop(0.5, "rgba(59, 196, 201, " + (spotlight ? "0.95" : "0.42") + ")");
    grad.addColorStop(1, "rgba(224, 109, 136, " + (spotlight ? "0.95" : "0.42") + ")");

    ctx.strokeStyle = grad;
    ctx.lineWidth = spotlight ? 4 : 2;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -this.time * 28;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.quadraticCurveTo(pts[1].x - 24, pts[1].y + 18, pts[1].x, pts[1].y);
    ctx.quadraticCurveTo(pts[1].x + 28, pts[1].y - 24, pts[2].x, pts[2].y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw the 3 aligned horizon landmarks for JUST this column
    sight.cards.forEach((card, i) => {
      const p = pts[i];
      const isCurrentAct = card.row === state.activeAct;
      const pulse = 1 + Math.sin(this.time * 3 + i) * 0.08;

      if (spotlight || isCurrentAct) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 1.45 * pulse, 0, Math.PI * 2);
        ctx.fillStyle = card.gate.forged
          ? "rgba(245, 210, 118, 0.24)"
          : card.gate.unlocked
            ? "rgba(59, 196, 201, 0.26)"
            : "rgba(243, 234, 216, 0.14)";
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = card.gate.forged ? "#d9a53b" : "rgba(18, 30, 48, 0.9)";
      ctx.fill();
      ctx.lineWidth = isCurrentAct ? 2.5 : 1.5;
      ctx.strokeStyle = card.gate.unlocked ? "#52e0c8" : "#f5d276";
      ctx.stroke();

      ctx.fillStyle = card.gate.forged ? "#161310" : "#f3ead8";
      ctx.font = `bold ${spotlight ? 14 : 11}px Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(card.numeral, p.x, p.y);

      if (spotlight) {
        ctx.font = "bold 12px system-ui, sans-serif";
        ctx.fillStyle = "#fff4d1";
        ctx.fillText(`${card.numeral} ${card.name}`, p.x, p.y + p.r + 16);
        ctx.font = "10px system-ui, sans-serif";
        ctx.fillStyle = "#9be4df";
        ctx.fillText(p.label, p.x, p.y + p.r + 30);
      }
    });

    if (spotlight) {
      // Column Octave Evolution banner in the sky
      const bx = w * 0.5;
      const by = h * 0.16;
      ctx.fillStyle = "rgba(14, 24, 40, 0.88)";
      ctx.strokeStyle = "#d9a53b";
      ctx.lineWidth = 1.5;
      const bw = Math.min(540, w - 32);
      ctx.beginPath();
      ctx.roundRect(bx - bw / 2, by - 26, bw, 52, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f5d276";
      ctx.font = "bold 13px Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillText(`OCTAVE SIGHT · COLUMN ${sight.col}: ${sight.name.toUpperCase()}`, bx, by - 7);
      ctx.fillStyle = "#f3ead8";
      ctx.font = "11px system-ui, sans-serif";
      ctx.fillText(sight.octaveArc, bx, by + 12);
    }
    ctx.restore();
  }

  drawPilgrimageShrines(ctx, w, h, state) {
    const sym = SYMBOLS_BY_ID[state.activeSymbolId];
    if (!sym) return;
    const status = getPilgrimageStatus(state, sym.id);
    if (!status) return;

    const act = POLLACK_ACTS[state.activeAct - 1];
    const roadY = h * (w < 600 ? 0.56 : act.roadY);

    sym.stops.forEach((stop, idx) => {
      const x = w * stop.spotX;
      const y = roadY - 22;
      const done = idx < status.completedStops || status.earned;
      const isCurrent = !status.earned && idx === status.completedStops;
      const pulse = 1 + Math.sin(this.time * 4 + idx) * 0.12;

      ctx.save();
      // Iridescent prism halo
      if (isCurrent) {
        const halo = ctx.createRadialGradient(x, y - 16, 4, x, y - 16, 44 * pulse);
        halo.addColorStop(0, "rgba(245, 210, 118, 0.72)");
        halo.addColorStop(0.55, "rgba(59, 196, 201, 0.35)");
        halo.addColorStop(1, "rgba(224, 109, 136, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(x, y - 16, 44 * pulse, 0, Math.PI * 2);
        ctx.fill();
      }

      // Illuminated stone pedestal
      ctx.fillStyle = done ? "#264d47" : "#1c2c44";
      ctx.strokeStyle = done ? "#52e0c8" : isCurrent ? "#f5d276" : "rgba(243, 234, 216, 0.55)";
      ctx.lineWidth = isCurrent ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.roundRect(x - 20, y - 34, 40, 44, 10);
      ctx.fill();
      ctx.stroke();

      // Card Roman numeral
      ctx.fillStyle = done ? "#a6fff2" : "#f5d276";
      ctx.font = "bold 14px Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(done ? "✓" : stop.numeral, x, y - 12);

      // Compact floating label
      ctx.fillStyle = "rgba(12, 20, 34, 0.86)";
      ctx.beginPath();
      ctx.roundRect(x - 62, y - 62, 124, 20, 6);
      ctx.fill();
      ctx.fillStyle = isCurrent ? "#ffe596" : "#f3ead8";
      ctx.font = "bold 10px system-ui, sans-serif";
      ctx.fillText(`${stop.numeral} ${stop.cardName}`, x, y - 52);
      ctx.restore();
    });
  }

  drawFool(ctx, w, h, state, dt) {
    const targetX = state.foolX;
    const diff = targetX - this.foolVisualX;
    if (Math.abs(diff) > 0.002) {
      this.facing = diff >= 0 ? 1 : -1;
      this.foolVisualX += diff * Math.min(1, dt * 7);
      this.walkBob += dt * 13;
    } else {
      this.foolVisualX = targetX;
      this.walkBob *= 0.85;
    }

    const act = POLLACK_ACTS[state.activeAct - 1];
    const x = w * this.foolVisualX;
    const y = h * (w < 600 ? 0.56 : act.roadY) + Math.sin(this.walkBob) * 3;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(this.facing, 1);

    // Soft golden shadow on the stone road
    ctx.fillStyle = "rgba(12, 16, 24, 0.45)";
    ctx.beginPath();
    ctx.ellipse(0, 12, 22, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Walking staff over shoulder + The Fool's Bindle!
    ctx.strokeStyle = "#3a2515";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-24, -42);
    ctx.lineTo(18, -16);
    ctx.stroke();

    // The Fool's Bindle (glows brighter as relics fill it!)
    const bindleGlow = Math.min(1, state.bindle.length / 10);
    if (bindleGlow > 0) {
      ctx.fillStyle = `rgba(245, 210, 118, ${0.2 + bindleGlow * 0.45})`;
      ctx.beginPath();
      ctx.arc(-22, -30, 16, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#a83226";
    ctx.strokeStyle = "#161310";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-22, -30, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f5d276";
    ctx.beginPath();
    ctx.arc(-22, -30, 3, 0, Math.PI * 2);
    ctx.fill();

    // Tunic & cloak (illuminated woodcut gold & Prussian blue)
    ctx.fillStyle = "#1c3558";
    ctx.strokeStyle = "#161310";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-12, -26);
    ctx.lineTo(12, -26);
    ctx.lineTo(16, 4);
    ctx.lineTo(-14, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gold sash
    ctx.strokeStyle = "#f5d276";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-10, -14);
    ctx.lineTo(11, -14);
    ctx.stroke();

    // Boots
    ctx.fillStyle = "#d9a53b";
    ctx.fillRect(-9, 3, 6, 9);
    ctx.fillRect(3, 3, 6, 9);

    // Head + feathered cap
    ctx.fillStyle = "#f3ead8";
    ctx.strokeStyle = "#161310";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -37, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Vermilion feather
    ctx.strokeStyle = "#cf4436";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-4, -46);
    ctx.quadraticCurveTo(-14, -58, -2, -62);
    ctx.stroke();

    // White rose in outstretched hand
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#161310";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(17, -20, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  drawBossArena(ctx, w, h, state) {
    const boss = state.activeBoss;
    const card = CARDS_BY_ID[boss.cardId];
    if (!card) return;

    // Deep visionary stained-glass backdrop veil
    ctx.save();
    ctx.fillStyle = "rgba(10, 18, 32, 0.72)";
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.56;
    const radius = Math.min(w, h) * 0.22;

    // Breathing kaleidoscopic sacred-geometry mandala
    ctx.translate(cx, cy);
    for (let ring = 0; ring < 3; ring++) {
      ctx.save();
      ctx.rotate(this.time * (ring % 2 === 0 ? 0.35 : -0.25));
      const rr = radius * (1.25 - ring * 0.22);
      ctx.strokeStyle = ring === 0 ? card.hue : ring === 1 ? "#f5d276" : "#3bc4c9";
      ctx.globalAlpha = 0.65 - ring * 0.12;
      ctx.lineWidth = 2;
      const sides = 6 + ring * 2;
      ctx.beginPath();
      for (let i = 0; i <= sides; i++) {
        const a = (Math.PI * 2 * i) / sides;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Living Tarot Card Frame in Center
    const cw = 136;
    const ch = 204;
    ctx.fillStyle = "#f3ead8";
    ctx.strokeStyle = "#161310";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-cw / 2, -ch / 2, cw, ch, 12);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = "#d9a53b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-cw / 2 + 7, -ch / 2 + 7, cw - 14, ch - 14, 8);
    ctx.stroke();

    // Inner prism emblem
    const glow = ctx.createRadialGradient(0, -10, 8, 0, -10, 56);
    glow.addColorStop(0, card.hue);
    glow.addColorStop(1, "rgba(22, 38, 61, 0.92)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, -10, 44, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fff6db";
    ctx.font = "bold 30px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(card.numeral, 0, -10);

    ctx.fillStyle = "#161310";
    ctx.font = "bold 13px Georgia, serif";
    ctx.fillText(card.name.toUpperCase(), 0, 56);

    ctx.fillStyle = "#6b553b";
    ctx.font = "10px system-ui, sans-serif";
    ctx.fillText(`Phase ${boss.phaseIndex + 1} / ${boss.totalPhases}`, 0, 76);

    ctx.restore();
  }

  drawParticlesAndTrails(ctx, w, h, dt) {
    // Spell trails
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const tr = this.trails[i];
      tr.t += dt * 1.8;
      if (tr.t >= 1) {
        this.trails.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.strokeStyle = tr.color;
      ctx.globalAlpha = 1 - tr.t;
      ctx.lineWidth = 5 * (1 - tr.t);
      ctx.beginPath();
      ctx.moveTo(w * 0.2, h * 0.85);
      ctx.quadraticCurveTo(w * 0.5, h * (0.25 + Math.sin(tr.t * Math.PI) * 0.2), w * (0.2 + tr.t * 0.65), h * (0.85 - tr.t * 0.45));
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt * p.decay;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.nx += (p.vx * dt) / w;
      p.ny += (p.vy * dt) / h;
      p.vy += 120 * dt;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.nx * w, p.ny * h, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  render(state, dt) {
    this.time += dt;
    const { w, h } = this.resize();
    const ctx = this.ctx;

    this.drawBackdrop(ctx, w, h, state.activeAct);

    if (state.activeBoss) {
      this.drawBossArena(ctx, w, h, state);
    } else {
      this.drawHorizonSightline(ctx, w, h, state);
      this.drawPilgrimageShrines(ctx, w, h, state);
      this.drawFool(ctx, w, h, state, dt);
    }

    this.drawParticlesAndTrails(ctx, w, h, dt);
  }
}

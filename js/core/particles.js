/**
 * Canvas 2D 視覚フィードバック（Juice）システム
 * 無音環境でも手触りの良さが100%伝わるパーティクル・波紋・シェイク・フローティング表示を管理。
 */

export class JuiceFX {
  constructor() {
    this.particles = [];
    this.rings = [];
    this.floaters = [];
    this.shakeTime = 0;
    this.shakeDuration = 0.001;
    this.shakeIntensity = 0;
    this.flashAlpha = 0;
    this.flashColor = "#ffffff";
  }

  burst(x, y, options = {}) {
    const count = options.count ?? 14;
    const colors = options.colors ?? ["#38bdf8", "#fde047", "#f472b6", "#34d399"];
    const speed = options.speed ?? 190;
    const size = options.size ?? 5.5;
    const gravity = options.gravity ?? 260;
    const shape = options.shape ?? "star";

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const v = speed * (0.45 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v - 35,
        size: size * (0.7 + Math.random() * 0.7),
        color: colors[i % colors.length],
        life: 0.45 + Math.random() * 0.3,
        maxLife: 0.75,
        gravity,
        shape,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8
      });
    }
  }

  ring(x, y, { color = "#38bdf8", startR = 14, endR = 95, lineWidth = 5, life = 0.42 } = {}) {
    this.rings.push({
      x,
      y,
      color,
      startR,
      endR,
      lineWidth,
      life,
      maxLife: life
    });
  }

  floatSymbol(x, y, text, color = "#fde047", scale = 1) {
    this.floaters.push({
      x,
      y,
      text,
      color,
      scale,
      life: 0.75,
      maxLife: 0.75
    });
  }

  shake(intensity = 5, duration = 0.16) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeDuration = Math.max(duration, 0.01);
  }

  flash(color = "#ffffff", alpha = 0.22) {
    this.flashColor = color;
    this.flashAlpha = Math.max(this.flashAlpha, alpha);
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.rot += p.vrot * dt;
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }

    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= dt;
      f.y -= 52 * dt;
      if (f.life <= 0) this.floaters.splice(i, 1);
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.shakeTime === 0) this.shakeIntensity = 0;
    }

    if (this.flashAlpha > 0) {
      this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.4);
    }
  }

  applyShake(ctx) {
    if (this.shakeTime <= 0) return;
    const ratio = this.shakeTime / this.shakeDuration;
    const mag = this.shakeIntensity * ratio;
    const ox = (Math.random() - 0.5) * 2 * mag;
    const oy = (Math.random() - 0.5) * 2 * mag;
    ctx.translate(ox, oy);
  }

  render(ctx, width, height) {
    // 波紋リング
    for (const r of this.rings) {
      const t = 1 - r.life / r.maxLife;
      const easeOut = 1 - (1 - t) * (1 - t);
      const radius = r.startR + (r.endR - r.startR) * easeOut;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * (1 - t * 0.65);
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // パーティクル
    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;

      if (p.shape === "star") {
        drawMiniStar(ctx, 0, 0, 5, p.size, p.size * 0.45);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // フローティング記号（★やコンボ数）
    for (const f of this.floaters) {
      const t = 1 - f.life / f.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t * t);
      ctx.font = `900 ${Math.round(24 * f.scale)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = f.color;
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 8;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }

    // ソフトフラッシュ
    if (this.flashAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = this.flashAlpha;
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}

export function drawMiniStar(ctx, cx, cy, spikes, outerR, innerR) {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
  ctx.fill();
}

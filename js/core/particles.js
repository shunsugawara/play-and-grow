/**
 * Canvas 2D 視覚フィードバック（Juice）システム
 * 無音環境でも手触りの良さが100%伝わるパーティクル・紙吹雪・光の軌跡トレイル・
 * コンボ連動エッジ発光（Vignette Glow）・波紋・シェイク・フローティング表示を管理。
 */

export const MAX_PARTICLES = 140;
const MAX_TRAILS = 4;
const MAX_TRAIL_POINTS = 12;
const TRAIL_MIN_DIST = 4;

/**
 * 数値色相または #hex カラー文字列から色相（0〜359）を算出する
 * @param {number|string} colorOrHue
 * @returns {number}
 */
function parseHue(colorOrHue) {
  if (typeof colorOrHue === "number" && Number.isFinite(colorOrHue)) {
    return ((colorOrHue % 360) + 360) % 360;
  }
  if (typeof colorOrHue === "string") {
    const hex = colorOrHue.trim().replace(/^#/, "");
    let r = 0;
    let g = 0;
    let b = 0;
    if (hex.length === 3) {
      r = parseInt(hex[0] + hex[0], 16) / 255;
      g = parseInt(hex[1] + hex[1], 16) / 255;
      b = parseInt(hex[2] + hex[2], 16) / 255;
    } else if (hex.length === 6) {
      r = parseInt(hex.slice(0, 2), 16) / 255;
      g = parseInt(hex.slice(2, 4), 16) / 255;
      b = parseInt(hex.slice(4, 6), 16) / 255;
    } else {
      return 195;
    }
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      return 195;
    }
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    if (d === 0) return 195;
    let h = 0;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.round(h * 60);
    return h < 0 ? h + 360 : h;
  }
  return 195;
}

function createParticleSlot() {
  return {
    _pooled: true,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    size: 4,
    color: "#ffffff",
    life: 0,
    maxLife: 1,
    gravity: 0,
    shape: "star",
    priority: 1,
    rot: 0,
    vrot: 0,
    w: 0,
    h: 0,
    tilt: 0,
    vtilt: 0,
    swayAmp: 0,
    swayFreq: 0,
    swayPhase: 0
  };
}

export class JuiceFX {
  constructor() {
    this.particles = [];
    this._particlePool = Array.from({ length: MAX_PARTICLES }, createParticleSlot);
    this._freeParticles = this._particlePool.slice();
    this.rings = [];
    this._ringPool = [];
    this.floaters = [];
    this._floaterPool = [];
    this.trails = new Map();
    this._trailPointPool = [];
    this._trailArrayPool = [];
    this._vignetteCache = new WeakMap();
    this.shakeTime = 0;
    this.shakeDuration = 0.001;
    this.shakeIntensity = 0;
    this.flashAlpha = 0;
    this.flashColor = "#ffffff";
    this.comboLevel = 0;
    this.vignetteAlpha = 0;
    this.vignettePhase = 0;
    this.vignetteHue = 195;
    this.vignettePulseAlpha = 0;
    this.vignettePulseHue = 195;
    this.beatSyncActive = false;
    this.beatSyncPhase = 0;
    this.beatSyncInWindow = false;
    this.beatSyncHue = 198;
  }

  _acquireParticle() {
    if (this._freeParticles.length === 0) {
      if (this.particles.length === 0) {
        for (let i = 0; i < this._particlePool.length; i++) {
          this._freeParticles.push(this._particlePool[i]);
        }
      } else {
        return createParticleSlot();
      }
    }
    return this._freeParticles.pop();
  }

  _releaseParticle(p) {
    if (p && p._pooled && this._freeParticles.length < MAX_PARTICLES) {
      this._freeParticles.push(p);
    }
  }

  _acquireTrailPoint(x, y, safeLife, color, width) {
    const pt = this._trailPointPool.length > 0
      ? this._trailPointPool.pop()
      : { x: 0, y: 0, life: 0, maxLife: 1, color: "#38bdf8", width: 10 };
    pt.x = x;
    pt.y = y;
    pt.life = safeLife;
    pt.maxLife = safeLife;
    pt.color = color;
    pt.width = width;
    return pt;
  }

  _releaseTrailPoint(pt) {
    if (pt && this._trailPointPool.length < MAX_TRAILS * MAX_TRAIL_POINTS) {
      this._trailPointPool.push(pt);
    }
  }

  _releaseTrailArray(pts) {
    if (!pts) return;
    for (let i = 0; i < pts.length; i++) {
      this._releaseTrailPoint(pts[i]);
    }
    pts.length = 0;
    if (this._trailArrayPool.length < MAX_TRAILS) {
      this._trailArrayPool.push(pts);
    }
  }

  /**
   * 140個上限と優先度（0=トレイル微粒子, 1=通常burst, 2=confetti）を守って粒子を追加する
   */
  _pushParticle(p) {
    const priority = p.priority ?? 1;
    if (this.particles.length < MAX_PARTICLES) {
      this.particles.push(p);
      return true;
    }

    let victimIdx = -1;
    let bestPriority = priority;
    let bestLife = Infinity;

    for (let i = 0; i < this.particles.length; i++) {
      const cur = this.particles[i];
      const curPrio = cur.priority ?? 1;
      if (curPrio < bestPriority || (curPrio === bestPriority && curPrio < priority && cur.life < bestLife)) {
        bestPriority = curPrio;
        bestLife = cur.life;
        victimIdx = i;
      }
    }

    if (victimIdx === -1 && priority > 0) {
      for (let i = 0; i < this.particles.length; i++) {
        const cur = this.particles[i];
        const curPrio = cur.priority ?? 1;
        if (curPrio === priority && cur.life < bestLife) {
          bestLife = cur.life;
          victimIdx = i;
        }
      }
    }

    if (victimIdx === -1) {
      this._releaseParticle(p);
      return false;
    }

    this._releaseParticle(this.particles[victimIdx]);
    this.particles[victimIdx] = p;
    return true;
  }

  burst(x, y, options = {}) {
    const count = options.count ?? 14;
    const colors = options.colors ?? ["#38bdf8", "#fde047", "#f472b6", "#34d399"];
    const speed = options.speed ?? 190;
    const size = options.size ?? 5.5;
    const gravity = options.gravity ?? 260;
    const shape = options.shape ?? "star";
    const baseLife = options.life ?? 0.48;
    const priority = options.priority ?? 1;

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const v = speed * (0.45 + Math.random() * 0.75);
      const life = Math.max(0.05, baseLife + Math.random() * 0.28);
      const p = this._acquireParticle();
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * v;
      p.vy = Math.sin(angle) * v - 35;
      p.size = size * (0.7 + Math.random() * 0.7);
      p.color = colors[i % colors.length];
      p.life = life;
      p.maxLife = life;
      p.gravity = gravity;
      p.shape = shape;
      p.priority = priority;
      p.rot = Math.random() * Math.PI * 2;
      p.vrot = (Math.random() - 0.5) * 8;
      this._pushParticle(p);
    }
  }

  /**
   * 3D風フリップと空気抵抗スウェイを伴う祝福の紙吹雪（confetti）を発生させる
   */
  confetti(x, y, options = {}) {
    const count = options.count ?? 28;
    const spreadX = options.spreadX ?? 240;
    const vyMin = options.vyMin ?? -260;
    const vyMax = options.vyMax ?? -120;
    const gravity = options.gravity ?? 210;
    const baseLife = options.life ?? 1.25;
    const colors = options.colors ?? ["#fde047", "#38bdf8", "#f472b6", "#34d399", "#a78bfa", "#fb923c"];
    const priority = options.priority ?? 2;

    for (let i = 0; i < count; i++) {
      const life = Math.max(0.1, baseLife * (0.85 + Math.random() * 0.3));
      const p = this._acquireParticle();
      p.x = x + (Math.random() - 0.5) * 18;
      p.y = y + (Math.random() - 0.5) * 10;
      p.vx = (Math.random() - 0.5) * 2 * spreadX;
      p.vy = vyMin + Math.random() * (vyMax - vyMin);
      p.w = 6 + Math.random() * 3;
      p.h = 3.5 + Math.random() * 2;
      p.size = 7;
      p.color = colors[i % colors.length];
      p.life = life;
      p.maxLife = life;
      p.gravity = gravity;
      p.shape = "confetti";
      p.priority = priority;
      p.rot = Math.random() * Math.PI * 2;
      p.vrot = (Math.random() - 0.5) * 6;
      p.tilt = Math.random() * Math.PI * 2;
      p.vtilt = (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 7);
      p.swayAmp = 24 + Math.random() * 32;
      p.swayFreq = 4 + Math.random() * 4;
      p.swayPhase = Math.random() * Math.PI * 2;
      this._pushParticle(p);
    }
  }

  /**
   * 指定キーの光トレイルへ頂点を追加し、余裕があれば微細スパーク粒子を放出する
   */
  emitTrail(key, x, y, { color = "#38bdf8", width = 10, life = 0.24, spark = true } = {}) {
    if (!key && key !== 0) return;
    let pts = this.trails.get(key);
    if (!pts) {
      if (this.trails.size >= MAX_TRAILS) {
        const oldestKey = this.trails.keys().next().value;
        this._releaseTrailArray(this.trails.get(oldestKey));
        this.trails.delete(oldestKey);
      }
      pts = this._trailArrayPool.length > 0 ? this._trailArrayPool.pop() : [];
      this.trails.set(key, pts);
    }

    const prev = pts[pts.length - 1];
    if (prev && Math.hypot(x - prev.x, y - prev.y) < TRAIL_MIN_DIST) {
      return;
    }

    const safeLife = Math.max(0.04, life);
    if (pts.length >= MAX_TRAIL_POINTS) {
      const reused = pts[0];
      for (let i = 0; i < MAX_TRAIL_POINTS - 1; i++) {
        pts[i] = pts[i + 1];
      }
      reused.x = x;
      reused.y = y;
      reused.life = safeLife;
      reused.maxLife = safeLife;
      reused.color = color;
      reused.width = width;
      pts[MAX_TRAIL_POINTS - 1] = reused;
    } else {
      pts.push(this._acquireTrailPoint(x, y, safeLife, color, width));
    }

    if (spark && this.particles.length < MAX_PARTICLES) {
      const remaining = MAX_PARTICLES - this.particles.length;
      if (remaining <= 24 && Math.random() < 0.65) {
        return;
      }
      const sparkLife = 0.18 + Math.random() * 0.08;
      const p = this._acquireParticle();
      p.x = x + (Math.random() - 0.5) * 6;
      p.y = y + (Math.random() - 0.5) * 6;
      p.vx = (Math.random() - 0.5) * 30;
      p.vy = (Math.random() - 0.5) * 30;
      p.size = 2.2;
      p.color = color;
      p.life = sparkLife;
      p.maxLife = sparkLife;
      p.gravity = 0;
      p.shape = "spark";
      p.priority = 0;
      p.rot = Math.random() * Math.PI;
      p.vrot = (Math.random() - 0.5) * 4;
      this._pushParticle(p);
    }
  }

  clearTrail(key) {
    if (key !== undefined && this.trails.has(key)) {
      this._releaseTrailArray(this.trails.get(key));
      this.trails.delete(key);
    }
  }

  /**
   * コンボ数に応じて周辺エッジ発光（Vignette Glow）の強度と色相を設定する
   */
  setCombo(combo) {
    this.comboLevel = Math.max(0, Number(combo) || 0);
  }

  /**
   * ゲーム側の beatClock % 1 に同期した画面外周の拍パルスを設定する。
   * 未呼出または active: false の間は既存 Vignette Glow 契約に干渉しない。
   */
  setBeatSync(beatFrac, options = {}) {
    if (beatFrac === false || options === false || options?.active === false) {
      this.beatSyncActive = false;
      return;
    }
    this.beatSyncActive = options.active ?? true;
    const raw = Number(beatFrac);
    this.beatSyncPhase = Number.isFinite(raw) ? ((raw % 1) + 1) % 1 : 0;
    this.beatSyncInWindow = Boolean(options.inWindow);
    this.beatSyncHue = options.colorHue !== undefined ? parseHue(options.colorHue) : 198;
  }

  /**
   * 一時的な周辺エッジ発光の脈動を発生させる
   */
  pulseVignette(colorOrHue = 195, strength = 0.24) {
    this.vignettePulseHue = parseHue(colorOrHue);
    this.vignettePulseAlpha = Math.max(
      this.vignettePulseAlpha,
      Math.min(0.45, Math.max(0, strength))
    );
  }

  ring(x, y, { color = "#38bdf8", startR = 14, endR = 95, lineWidth = 5, life = 0.42 } = {}) {
    const r = this._ringPool.length > 0 ? this._ringPool.pop() : {};
    r.x = x;
    r.y = y;
    r.color = color;
    r.startR = startR;
    r.endR = endR;
    r.lineWidth = lineWidth;
    r.life = life;
    r.maxLife = life;
    this.rings.push(r);
  }

  floatSymbol(x, y, text, color = "#fde047", scale = 1) {
    const f = this._floaterPool.length > 0 ? this._floaterPool.pop() : {};
    f.x = x;
    f.y = y;
    f.text = text;
    f.color = color;
    f.scale = scale;
    f.life = 0.75;
    f.maxLife = 0.75;
    this.floaters.push(f);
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
    const safeDt = Math.max(0, dt || 0);
    if (safeDt === 0) return;

    const damp = Math.pow(0.08, safeDt);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= safeDt;
      if (p.life <= 0) {
        this._releaseParticle(p);
        const last = this.particles.length - 1;
        if (i !== last) {
          this.particles[i] = this.particles[last];
        }
        this.particles.pop();
        continue;
      }

      if (p.shape === "confetti") {
        p.vy = Math.min(p.vy + p.gravity * safeDt, 160);
        const age = p.maxLife - p.life;
        const swayVx = Math.sin(age * p.swayFreq + (p.swayPhase || 0)) * p.swayAmp;
        p.x += (p.vx + swayVx) * safeDt;
        p.y += p.vy * safeDt;
        p.vx *= damp;
        p.rot += p.vrot * safeDt;
        p.tilt += p.vtilt * safeDt;
      } else {
        p.vy += p.gravity * safeDt;
        p.x += p.vx * safeDt;
        p.y += p.vy * safeDt;
        p.vx *= damp;
        p.rot += p.vrot * safeDt;
      }
    }

    for (const [key, pts] of this.trails.entries()) {
      let writeIdx = 0;
      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        pt.life -= safeDt;
        if (pt.life > 0) {
          pts[writeIdx++] = pt;
        } else {
          this._releaseTrailPoint(pt);
        }
      }
      pts.length = writeIdx;
      if (writeIdx === 0) {
        if (this._trailArrayPool.length < MAX_TRAILS) {
          this._trailArrayPool.push(pts);
        }
        this.trails.delete(key);
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= safeDt;
      if (r.life <= 0) {
        if (this._ringPool.length < 32) this._ringPool.push(r);
        const last = this.rings.length - 1;
        if (i !== last) this.rings[i] = this.rings[last];
        this.rings.pop();
      }
    }

    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= safeDt;
      f.y -= 52 * safeDt;
      if (f.life <= 0) {
        if (this._floaterPool.length < 32) this._floaterPool.push(f);
        const last = this.floaters.length - 1;
        if (i !== last) this.floaters[i] = this.floaters[last];
        this.floaters.pop();
      }
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - safeDt);
      if (this.shakeTime === 0) this.shakeIntensity = 0;
    }

    if (this.flashAlpha > 0) {
      this.flashAlpha = Math.max(0, this.flashAlpha - safeDt * 1.4);
    }

    const targetVignetteAlpha = this.comboLevel >= 2
      ? Math.min(0.42, 0.14 + (this.comboLevel - 2) * 0.055)
      : 0;
    const interpRate = this.comboLevel >= 2 ? 7 : 5.5;
    this.vignetteAlpha += (targetVignetteAlpha - this.vignetteAlpha) * Math.min(1, safeDt * interpRate);
    if (this.comboLevel < 2 && this.vignetteAlpha < 0.004) {
      this.vignetteAlpha = 0;
    }
    this.vignettePhase += safeDt * (4 + Math.min(this.comboLevel, 8) * 0.6);

    if (this.comboLevel >= 6) {
      this.vignetteHue = (this.vignetteHue + safeDt * 110) % 360;
    } else if (this.comboLevel >= 4) {
      this.vignetteHue = 48;
    } else if (this.comboLevel >= 2) {
      this.vignetteHue = 198;
    }

    if (this.vignettePulseAlpha > 0) {
      this.vignettePulseAlpha = Math.max(0, this.vignettePulseAlpha - safeDt * 1.6);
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
    // 光の軌跡トレイル（パーティクル背面）
    if (this.trails.size > 0) {
      ctx.save();
      ctx.lineCap = "round";
      for (const pts of this.trails.values()) {
        if (pts.length < 2) continue;
        const lastIdx = pts.length - 1;
        for (let i = 1; i < pts.length; i++) {
          const p0 = pts[i - 1];
          const p1 = pts[i];
          const lifeRatio = Math.max(0, Math.min(1, p1.life / p1.maxLife));
          const posRatio = i / lastIdx;
          const taper = lifeRatio * (0.35 + 0.65 * posRatio);
          if (taper <= 0.01) continue;

          ctx.globalAlpha = 0.34 * taper;
          ctx.strokeStyle = p1.color;
          ctx.lineWidth = Math.max(1.5, p1.width * taper);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();

          ctx.globalAlpha = 0.78 * taper;
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = Math.max(1, p1.width * 0.36 * taper);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 波紋リング
    if (this.rings.length > 0) {
      ctx.save();
      for (const r of this.rings) {
        const t = 1 - r.life / r.maxLife;
        const easeOut = 1 - (1 - t) * (1 - t);
        const radius = r.startR + (r.endR - r.startR) * easeOut;
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = r.lineWidth * (1 - t * 0.65);
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // パーティクル（ループ外1回の save/restore + setTransform リセットで save/restore 140回を削減）
    if (this.particles.length > 0) {
      ctx.save();
      const baseMatrix = typeof ctx.getTransform === "function" ? ctx.getTransform() : null;
      let transformDirty = false;
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        if (p.shape === "confetti") {
          const cosTilt = Math.cos(p.tilt);
          const flipScale = Math.abs(cosTilt) < 0.15 ? (cosTilt >= 0 ? 0.15 : -0.15) : cosTilt;
          const alpha = Math.min(1, Math.max(0, p.life / p.maxLife) * 2.2);
          if (transformDirty) {
            if (baseMatrix) ctx.setTransform(baseMatrix);
            else ctx.setTransform(1, 0, 0, 1, 0, 0);
          }
          ctx.globalAlpha = alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.scale(1, flipScale);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          transformDirty = true;
        } else {
          if (transformDirty) {
            if (baseMatrix) ctx.setTransform(baseMatrix);
            else ctx.setTransform(1, 0, 0, 1, 0, 0);
            transformDirty = false;
          }
          ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
          ctx.fillStyle = p.color;
          if (p.shape === "star") {
            drawMiniStar(ctx, p.x, p.y, 5, p.size, p.size * 0.45, p.rot);
          } else if (p.shape === "spark") {
            drawMiniStar(ctx, p.x, p.y, 4, p.size * 1.45, p.size * 0.5, p.rot);
          } else {
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    // フローティング記号（shadowBlur を使わず暗色オフセット影で軽量視認性確保）
    if (this.floaters.length > 0) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let i = 0; i < this.floaters.length; i++) {
        const f = this.floaters[i];
        const t = 1 - f.life / f.maxLife;
        const alpha = Math.max(0, 1 - t * t);
        ctx.font = `900 ${Math.round(24 * f.scale)}px system-ui, sans-serif`;
        ctx.globalAlpha = alpha * 0.55;
        ctx.fillStyle = "#0f172a";
        ctx.fillText(f.text, f.x, f.y + 1.5);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
      }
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

    // コンボ連動画面エッジ発光（Vignette Glow：中央約80%の視認性を阻害しない周辺4辺グラデーション）
    if (width > 0 && height > 0) {
      const beat = 0.84 + 0.16 * Math.sin(this.vignettePhase);
      const comboA = this.vignetteAlpha * beat;
      const totalA = Math.min(0.46, comboA + this.vignettePulseAlpha);
      if (totalA > 0.005) {
        const hue = Math.round(this.vignettePulseAlpha > comboA ? this.vignettePulseHue : this.vignetteHue);
        const edge = Math.max(18, Math.min(width, height) * 0.095);
        this._renderEdgeVignette(ctx, width, height, edge, hue, totalA);
      }

      // ビートクロック完全同期：combo=0から機能する周辺視野エッジパルス＆ジャスト拍帯発光
      if (this.beatSyncActive) {
        const phase = this.beatSyncPhase;
        const pulse = Math.pow(1 - phase, 2.2);
        const distToBeat = Math.min(phase, 1 - phase);
        const inWin = this.beatSyncInWindow;
        const winStrength = inWin ? Math.max(0, 1 - distToBeat / 0.28) : 0;
        const beatAlpha = inWin
          ? 0.20 + 0.18 * (0.4 + 0.6 * winStrength)
          : 0.06 + 0.14 * pulse;
        const beatHue = inWin ? 48 : Math.round(this.beatSyncHue);
        const beatEdge = Math.max(12, Math.min(width, height) * (inWin ? 0.068 : 0.048));
        this._renderEdgeVignette(ctx, width, height, beatEdge, beatHue, beatAlpha);

        if (inWin) {
          const rim = 3;
          ctx.save();
          ctx.fillStyle = "#fde047";
          ctx.globalAlpha = 0.42 + 0.42 * winStrength;
          ctx.fillRect(0, 0, width, rim);
          ctx.fillRect(0, height - rim, width, rim);
          ctx.fillRect(0, rim, rim, Math.max(0, height - rim * 2));
          ctx.fillRect(width - rim, rim, rim, Math.max(0, height - rim * 2));
          ctx.restore();
        }
      }
    }
  }

  _getEdgeVignetteGradients(ctx, width, height, qEdge, qHue) {
    let entries = this._vignetteCache.get(ctx);
    if (!entries) {
      entries = [];
      this._vignetteCache.set(ctx, entries);
    }
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e.w === width && e.h === height && e.edge === qEdge && e.hue === qHue) {
        return e;
      }
    }

    const edgeColor = `hsla(${qHue}, 95%, 64%, 1)`;
    const clearColor = `hsla(${qHue}, 95%, 64%, 0)`;

    const topGrad = ctx.createLinearGradient(0, 0, 0, qEdge);
    topGrad.addColorStop(0, edgeColor);
    topGrad.addColorStop(1, clearColor);

    const bottomGrad = ctx.createLinearGradient(0, height, 0, height - qEdge);
    bottomGrad.addColorStop(0, edgeColor);
    bottomGrad.addColorStop(1, clearColor);

    const leftGrad = ctx.createLinearGradient(0, 0, qEdge, 0);
    leftGrad.addColorStop(0, edgeColor);
    leftGrad.addColorStop(1, clearColor);

    const rightGrad = ctx.createLinearGradient(width, 0, width - qEdge, 0);
    rightGrad.addColorStop(0, edgeColor);
    rightGrad.addColorStop(1, clearColor);

    const entry = {
      w: width,
      h: height,
      edge: qEdge,
      hue: qHue,
      top: topGrad,
      bottom: bottomGrad,
      left: leftGrad,
      right: rightGrad
    };
    if (entries.length >= 8) {
      entries.shift();
    }
    entries.push(entry);
    return entry;
  }

  _renderEdgeVignette(ctx, width, height, edge, hue, alpha) {
    const qHue = ((Math.round(hue / 6) * 6) % 360 + 360) % 360;
    const grads = this._getEdgeVignetteGradients(ctx, width, height, edge, qHue);
    const prevAlpha = ctx.globalAlpha ?? 1;
    ctx.globalAlpha = prevAlpha * Math.max(0, Math.min(1, alpha));

    ctx.fillStyle = grads.top;
    ctx.fillRect(0, 0, width, edge);

    ctx.fillStyle = grads.bottom;
    ctx.fillRect(0, height - edge, width, edge);

    ctx.fillStyle = grads.left;
    ctx.fillRect(0, 0, edge, height);

    ctx.fillStyle = grads.right;
    ctx.fillRect(width - edge, 0, edge, height);

    ctx.globalAlpha = prevAlpha;
  }
}

export function drawMiniStar(ctx, cx, cy, spikes, outerR, innerR, angleOffset = 0) {
  let rot = (Math.PI / 2) * 3 + angleOffset;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
  ctx.fill();
}

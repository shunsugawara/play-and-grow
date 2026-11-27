/**
 * 60fps デルタタイム対応 Canvas ゲームループ + 高DPI(devicePixelRatio)管理
 * ヒットストップ（気持ちいい瞬間停止）と完全なライフサイクル解放を備える。
 */

export class GameLoop {
  constructor(canvas, { onUpdate, onRender, onResize }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.onUpdate = onUpdate;
    this.onRender = onRender;
    this.onResize = onResize || null;

    this.rafId = null;
    this.running = false;
    this.lastTime = 0;
    this.hitStopTimer = 0;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this._boundFrame = this._frame.bind(this);
    this._boundResize = this.resize.bind(this);

    window.addEventListener("resize", this._boundResize);
    this.resize();
  }

  resize() {
    const rect = this.canvas.parentElement
      ? this.canvas.parentElement.getBoundingClientRect()
      : { width: window.innerWidth, height: window.innerHeight };

    const cssW = Math.max(300, Math.floor(rect.width));
    const cssH = Math.max(400, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    this.width = cssW;
    this.height = cssH;
    this.dpr = dpr;

    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (this.onResize) {
      this.onResize(cssW, cssH, dpr);
    }
  }

  triggerHitStop(seconds = 0.04) {
    this.hitStopTimer = Math.max(this.hitStopTimer, seconds);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this._boundFrame);
  }

  stop() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  destroy() {
    this.stop();
    window.removeEventListener("resize", this._boundResize);
  }

  _frame(now) {
    if (!this.running) return;
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    // タブ復帰時の巨大デルタを0.05秒にキャップ
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
    } else if (this.onUpdate) {
      this.onUpdate(dt, now);
    }

    if (this.onRender) {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.onRender(this.ctx, this.width, this.height, now);
    }

    this.rafId = requestAnimationFrame(this._boundFrame);
  }
}

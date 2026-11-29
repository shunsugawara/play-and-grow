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
    this.destroyed = false;
    this.lastTime = 0;
    this.hitStopTimer = 0;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this._boundFrame = this._frame.bind(this);
    this._boundResize = this.resize.bind(this);
    this._resizeObserver = null;
    this._visualViewport = null;

    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("resize", this._boundResize);
      if (window.visualViewport && typeof window.visualViewport.addEventListener === "function") {
        this._visualViewport = window.visualViewport;
        this._visualViewport.addEventListener("resize", this._boundResize);
      }
    }
    if (typeof ResizeObserver !== "undefined" && this.canvas?.parentElement) {
      this._resizeObserver = new ResizeObserver(() => {
        if (!this.destroyed) this.resize();
      });
      this._resizeObserver.observe(this.canvas.parentElement);
    }
    this.resize();
  }

  resize() {
    if (this.destroyed) return;
    const rect = this.canvas.parentElement
      ? this.canvas.parentElement.getBoundingClientRect()
      : {
          width: typeof window !== "undefined" ? window.innerWidth : 360,
          height: typeof window !== "undefined" ? window.innerHeight : 600
        };

    const cssW = Math.max(200, Math.floor(rect.width || 0));
    const cssH = Math.max(200, Math.floor(rect.height || 0));
    const dpr = Math.min((typeof window !== "undefined" ? window.devicePixelRatio : 1) || 1, 2.5);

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
    if (this.running || this.destroyed) return;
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
    this.destroyed = true;
    this.stop();
    if (typeof window !== "undefined" && window.removeEventListener) {
      window.removeEventListener("resize", this._boundResize);
    }
    if (this._visualViewport && typeof this._visualViewport.removeEventListener === "function") {
      this._visualViewport.removeEventListener("resize", this._boundResize);
    }
    this._visualViewport = null;
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  _frame(now) {
    if (!this.running || this.destroyed) return;
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    // タブ復帰時の巨大デルタを0.05秒にキャップ
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
    } else if (this.onUpdate) {
      this.onUpdate(dt, now);
    }

    if (!this.running || this.destroyed) return;

    if (this.onRender) {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.onRender(this.ctx, this.width, this.height, now);
    }

    if (!this.running || this.destroyed) return;

    this.rafId = requestAnimationFrame(this._boundFrame);
  }
}

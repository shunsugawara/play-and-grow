/**
 * 60fps デルタタイム対応 Canvas ゲームループ + 高DPI(devicePixelRatio)管理
 * ヒットストップ（気持ちいい瞬間停止）と完全なライフサイクル解放を備える。
 */

export class GameLoop {
  constructor(canvas, { onUpdate, onRender, onResize } = {}) {
    this.canvas = canvas || null;
    let ctx = null;
    try {
      ctx = this.canvas && typeof this.canvas.getContext === "function"
        ? this.canvas.getContext("2d", { alpha: false })
        : null;
    } catch (_) {
      ctx = null;
    }
    this.ctx = ctx || null;
    this.headless = !this.ctx;
    this.onUpdate = onUpdate || null;
    this.onRender = onRender || null;
    this.onResize = onResize || null;

    this.rafId = null;
    this.running = false;
    this.destroyed = false;
    this.lastTime = 0;
    this.hitStopTimer = 0;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.isZeroSized = true;
    this._hasNotifiedResize = false;
    this._lastCssW = 0;
    this._lastCssH = 0;
    this._lastDpr = 0;
    this._adaptiveDprCap = null;
    this._slowFrameCount = 0;
    this._resizeRafId = null;

    this._boundFrame = this._frame.bind(this);
    this._boundResize = this.resize.bind(this);
    this._boundScheduleResize = this._scheduleResize.bind(this);
    this._resizeObserver = null;
    this._visualViewport = null;

    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("resize", this._boundScheduleResize);
      if (window.visualViewport && typeof window.visualViewport.addEventListener === "function") {
        this._visualViewport = window.visualViewport;
        this._visualViewport.addEventListener("resize", this._boundScheduleResize);
      }
    }
    if (typeof ResizeObserver !== "undefined" && this.canvas?.parentElement) {
      this._resizeObserver = new ResizeObserver(() => {
        if (!this.destroyed) this._scheduleResize();
      });
      this._resizeObserver.observe(this.canvas.parentElement);
    }

    // コンストラクタ内で this.loop 代入前の onResize 呼び出しによる参照破壊を防ぐため、初期採寸のみ同期で行い onResize は start()/resize() 時に通知する
    this.resize({ notify: false });
  }

  _getMaxDpr() {
    let cap = 2.0;
    if (typeof navigator !== "undefined") {
      const mem = navigator.deviceMemory;
      const cores = navigator.hardwareConcurrency;
      if (
        (typeof mem === "number" && mem > 0 && mem <= 4) ||
        (typeof cores === "number" && cores > 0 && cores <= 4)
      ) {
        cap = 1.5;
      }
    }
    if (this._adaptiveDprCap !== null) {
      cap = Math.min(cap, this._adaptiveDprCap);
    }
    return cap;
  }

  _scheduleResize({ forceNotify = false } = {}) {
    if (this.destroyed) return;
    if (forceNotify) this._pendingNotifyResize = true;
    if (this._resizeRafId !== null) return;
    if (typeof requestAnimationFrame === "function") {
      this._resizeRafId = requestAnimationFrame(() => {
        this._resizeRafId = null;
        if (!this.destroyed) {
          const force = Boolean(this._pendingNotifyResize);
          this._pendingNotifyResize = false;
          this.resize({ forceNotify: force });
        }
      });
    } else {
      this._pendingNotifyResize = false;
      this.resize({ forceNotify });
    }
  }

  _applyCanvasSize(cssW, cssH, dpr, { notify = true } = {}) {
    this._lastCssW = cssW;
    this._lastCssH = cssH;
    this._lastDpr = dpr;
    this.width = cssW;
    this.height = cssH;
    this.dpr = dpr;
    this.isZeroSized = cssW <= 0 || cssH <= 0;

    if (this.canvas) {
      this.canvas.width = Math.max(0, Math.round(cssW * dpr));
      this.canvas.height = Math.max(0, Math.round(cssH * dpr));
      if (this.canvas.style) {
        this.canvas.style.width = `${cssW}px`;
        this.canvas.style.height = `${cssH}px`;
      }
    }

    if (this.ctx && cssW > 0 && cssH > 0) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    if (notify && this.onResize && cssW > 0 && cssH > 0) {
      this._hasNotifiedResize = true;
      this.onResize(cssW, cssH, dpr);
    }
  }

  resize({ notify = true, forceNotify = false } = {}) {
    if (this.destroyed) return;
    const rect = this.canvas?.parentElement && typeof this.canvas.parentElement.getBoundingClientRect === "function"
      ? this.canvas.parentElement.getBoundingClientRect()
      : (this.canvas && typeof this.canvas.getBoundingClientRect === "function"
        ? this.canvas.getBoundingClientRect()
        : {
            width: typeof window !== "undefined" ? window.innerWidth : 360,
            height: typeof window !== "undefined" ? window.innerHeight : 600
          });

    const rawW = rect && Number.isFinite(rect.width) ? rect.width : 0;
    const rawH = rect && Number.isFinite(rect.height) ? rect.height : 0;

    if (rawW <= 0 || rawH <= 0) {
      this._lastCssW = 0;
      this._lastCssH = 0;
      this._lastDpr = 0;
      this.width = 0;
      this.height = 0;
      this.isZeroSized = true;
      if (this.canvas) {
        this.canvas.width = 0;
        this.canvas.height = 0;
        if (this.canvas.style) {
          this.canvas.style.width = "0px";
          this.canvas.style.height = "0px";
        }
      }
      return;
    }

    const cssW = Math.max(1, Math.floor(rawW));
    const cssH = Math.max(1, Math.floor(rawH));
    const nativeDpr = (typeof window !== "undefined" ? window.devicePixelRatio : 1) || 1;
    const dpr = Math.min(nativeDpr, this._getMaxDpr());

    if (cssW === this._lastCssW && cssH === this._lastCssH && dpr === this._lastDpr) {
      if ((forceNotify || !this._hasNotifiedResize) && notify && this.onResize) {
        this._hasNotifiedResize = true;
        this.onResize(cssW, cssH, dpr);
      }
      return;
    }

    this._applyCanvasSize(cssW, cssH, dpr, { notify });
  }

  triggerHitStop(seconds = 0.04) {
    this.hitStopTimer = Math.max(this.hitStopTimer, seconds);
  }

  start() {
    if (this.running || this.destroyed) return;
    if (!this._hasNotifiedResize && this.onResize && this.width > 0 && this.height > 0) {
      this._hasNotifiedResize = true;
      this.onResize(this.width, this.height, this.dpr);
    }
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
    if (this._resizeRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this._resizeRafId);
      this._resizeRafId = null;
    }
    if (typeof window !== "undefined" && window.removeEventListener) {
      window.removeEventListener("resize", this._boundScheduleResize);
    }
    if (this._visualViewport && typeof this._visualViewport.removeEventListener === "function") {
      this._visualViewport.removeEventListener("resize", this._boundScheduleResize);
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
    // 連続的なフレーム遅延（rawDt > 24ms）を検知し、DPR を段階的に降下させる
    if (rawDt > 0.024 && rawDt < 0.1) {
      this._slowFrameCount += 1;
      if (this._slowFrameCount >= 6 && this.dpr > 1.0) {
        const nextCap = this.dpr > 1.5 ? 1.5 : this.dpr > 1.25 ? 1.25 : 1.0;
        this._adaptiveDprCap = nextCap;
        this._slowFrameCount = 0;
        const nativeDpr = (typeof window !== "undefined" ? window.devicePixelRatio : 1) || 1;
        const nextDpr = Math.min(nativeDpr, this._getMaxDpr());
        if (nextDpr < this.dpr && this._lastCssW > 0 && this._lastCssH > 0) {
          this._applyCanvasSize(this._lastCssW, this._lastCssH, nextDpr);
        }
      }
    } else if (rawDt <= 0.020) {
      this._slowFrameCount = 0;
    }
    // タブ復帰時の巨大デルタを0.05秒にキャップ
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
    } else if (this.onUpdate) {
      this.onUpdate(dt, now);
    }

    if (!this.running || this.destroyed) return;

    if (this.onRender && this.ctx && this.width > 0 && this.height > 0) {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.onRender(this.ctx, this.width, this.height, now);
    }

    if (!this.running || this.destroyed) return;

    this.rafId = requestAnimationFrame(this._boundFrame);
  }
}

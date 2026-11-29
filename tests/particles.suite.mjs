import { JuiceFX, MAX_PARTICLES } from "../js/core/particles.js";

function createStrictMockCtx() {
  const calls = {
    scale: [],
    fillRect: [],
    createLinearGradient: [],
    stroke: 0,
    save: 0,
    restore: 0
  };
  const noop = () => {};
  const ctx = {
    save: () => { calls.save += 1; },
    restore: () => { calls.restore += 1; },
    translate: noop,
    rotate: noop,
    scale: (sx, sy) => { calls.scale.push([sx, sy]); },
    setTransform: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    ellipse: noop,
    roundRect: noop,
    fillRect: (x, y, w, h) => { calls.fillRect.push([x, y, w, h]); },
    strokeRect: noop,
    fill: noop,
    stroke: () => { calls.stroke += 1; },
    fillText: noop,
    setLineDash: noop,
    measureText: () => ({ width: 40 }),
    createLinearGradient: (x0, y0, x1, y1) => {
      calls.createLinearGradient.push([x0, y0, x1, y1]);
      return { addColorStop: noop };
    },
    createRadialGradient: () => ({ addColorStop: noop })
  };
  return { ctx, calls };
}

export function registerParticlesTests({ describe, it, assert }) {
  describe("JuiceFX Particle Cap, Physics, Confetti, Trail & Vignette Glow", () => {
    it("enforces MAX_PARTICLES = 140 strictly across burst, confetti, and emitTrail", () => {
      assert.equal(MAX_PARTICLES, 140);
      const fx = new JuiceFX();

      for (let i = 0; i < 6; i++) {
        fx.burst(100 + i * 10, 120, { count: 40 });
      }
      assert.equal(fx.particles.length, MAX_PARTICLES);

      fx.confetti(180, 200, { count: 50 });
      assert.equal(fx.particles.length, MAX_PARTICLES);

      for (let i = 0; i < 20; i++) {
        fx.emitTrail("drag", 20 + i * 10, 80, { spark: true });
      }
      assert.ok(fx.particles.length <= MAX_PARTICLES);
    });

    it("evicts lowest-priority shortest-life particles first and protects confetti from lower-priority bursts/sparks", () => {
      const fx = new JuiceFX();

      for (let i = 0; i < MAX_PARTICLES; i++) {
        const life = i < 10 ? 0.05 + i * 0.005 : 0.8;
        fx._pushParticle({
          x: i,
          y: 0,
          vx: 0,
          vy: 0,
          size: 4,
          color: "#38bdf8",
          life,
          maxLife: life,
          gravity: 0,
          shape: "star",
          priority: 1,
          rot: 0,
          vrot: 0
        });
      }
      assert.equal(fx.particles.length, MAX_PARTICLES);

      fx.confetti(180, 180, { count: 10 });
      assert.equal(fx.particles.length, MAX_PARTICLES);
      const confettiCount = fx.particles.filter((p) => p.shape === "confetti").length;
      assert.equal(confettiCount, 10);
      assert.equal(fx.particles.some((p) => p.shape === "star" && p.life < 0.1), false);

      fx.particles = [];
      fx.confetti(180, 180, { count: MAX_PARTICLES });
      assert.equal(fx.particles.length, MAX_PARTICLES);
      fx.burst(100, 100, { count: 20 });
      fx.emitTrail("t1", 10, 10, { spark: true });
      assert.equal(fx.particles.length, MAX_PARTICLES);
      assert.equal(fx.particles.every((p) => p.priority === 2), true);
    });

    it("fixes burst life/maxLife consistency and applies dt-independent exponential vx damping", () => {
      const fx60 = new JuiceFX();
      fx60.burst(100, 100, { count: 12, life: 0.6 });
      for (const p of fx60.particles) {
        assert.equal(p.life, p.maxLife);
        assert.ok(p.life >= 0.6 && p.life <= 0.88 + 1e-9);
      }

      const a = new JuiceFX();
      const b = new JuiceFX();
      const base = {
        x: 0,
        y: 0,
        vx: 240,
        vy: 0,
        size: 4,
        color: "#fff",
        life: 2,
        maxLife: 2,
        gravity: 0,
        shape: "circle",
        priority: 1,
        rot: 0,
        vrot: 0
      };
      a._pushParticle({ ...base });
      b._pushParticle({ ...base });

      for (let i = 0; i < 30; i++) a.update(1 / 60);
      for (let i = 0; i < 60; i++) b.update(1 / 120);

      assert.ok(Math.abs(a.particles[0].vx - b.particles[0].vx) < 1e-9);
      assert.ok(Math.abs(a.particles[0].vx - 240 * Math.pow(0.08, 0.5)) < 1e-9);
    });

    it("renders confetti with 3D tilt flip scaleY >= 0.15, terminal velocity cap, and strict mock-ctx compatibility", () => {
      const fx = new JuiceFX();
      fx.confetti(180, 120, { count: 16 });
      assert.equal(fx.particles.length, 16);

      for (let i = 0; i < 40; i++) {
        fx.update(0.03);
      }
      for (const p of fx.particles) {
        assert.equal(p.shape, "confetti");
        assert.ok(p.vy <= 160 + 1e-9);
        assert.ok(p.w >= 6 && p.w <= 9);
        assert.ok(p.h >= 3.5 && p.h <= 5.5);
      }

      const { ctx, calls } = createStrictMockCtx();
      fx.render(ctx, 375, 667);
      assert.equal(calls.scale.length, fx.particles.length);
      for (const [, sy] of calls.scale) {
        assert.ok(Math.abs(sy) >= 0.15 - 1e-9);
      }
      assert.equal(calls.fillRect.length, fx.particles.length);
      assert.equal(calls.save, calls.restore);
    });

    it("manages emitTrail point deduplication, max 12 points, max 4 trails, and clean expiry", () => {
      const fx = new JuiceFX();

      fx.emitTrail("a", 100, 100, { spark: false });
      fx.emitTrail("a", 102, 101, { spark: false });
      assert.equal(fx.trails.get("a").length, 1);

      for (let i = 1; i <= 18; i++) {
        fx.emitTrail("a", 100 + i * 8, 100, { spark: false });
      }
      assert.equal(fx.trails.get("a").length, 12);

      fx.emitTrail("b", 10, 10, { spark: false });
      fx.emitTrail("c", 20, 20, { spark: false });
      fx.emitTrail("d", 30, 30, { spark: false });
      fx.emitTrail("e", 40, 40, { spark: false });
      assert.equal(fx.trails.size, 4);
      assert.equal(fx.trails.has("a"), false);

      const { ctx, calls } = createStrictMockCtx();
      fx.emitTrail("e", 55, 40, { spark: true });
      fx.render(ctx, 375, 667);
      assert.ok(calls.stroke > 0);
      assert.equal(calls.save, calls.restore);

      for (let i = 0; i < 20; i++) fx.update(0.05);
      assert.equal(fx.trails.size, 0);
    });

    it("renders combo Vignette Glow only at screen edges across tiers and fades smoothly on reset", () => {
      const fx = new JuiceFX();

      fx.setCombo(1);
      for (let i = 0; i < 10; i++) fx.update(0.05);
      assert.equal(fx.vignetteAlpha, 0);

      fx.setCombo(3);
      for (let i = 0; i < 20; i++) fx.update(0.05);
      assert.ok(fx.vignetteAlpha > 0.15 && fx.vignetteAlpha <= 0.42);
      assert.equal(fx.vignetteHue, 198);

      fx.setCombo(4);
      fx.update(0.05);
      assert.equal(fx.vignetteHue, 48);

      fx.setCombo(6);
      const h0 = fx.vignetteHue;
      fx.update(0.1);
      assert.notEqual(fx.vignetteHue, h0);

      for (const [w, h] of [[375, 667], [540, 315]]) {
        const { ctx, calls } = createStrictMockCtx();
        fx.render(ctx, w, h);
        assert.equal(calls.createLinearGradient.length, 4);
        assert.equal(calls.fillRect.length, 4);
        const expectedEdge = Math.max(18, Math.min(w, h) * 0.095);
        assert.ok(Math.abs(calls.fillRect[0][3] - expectedEdge) < 1e-6);
        assert.ok(Math.abs(calls.fillRect[1][3] - expectedEdge) < 1e-6);
        assert.ok(Math.abs(calls.fillRect[2][2] - expectedEdge) < 1e-6);
        assert.ok(Math.abs(calls.fillRect[3][2] - expectedEdge) < 1e-6);
      }

      fx.setCombo(0);
      for (let i = 0; i < 40; i++) fx.update(0.05);
      assert.equal(fx.vignetteAlpha, 0);
    });

    it("renders beat-sync edge pulse from combo=0 without interfering with Vignette Glow when inactive", () => {
      const fx = new JuiceFX();
      assert.equal(fx.beatSyncActive, false);

      {
        const { ctx, calls } = createStrictMockCtx();
        fx.render(ctx, 375, 667);
        assert.equal(calls.createLinearGradient.length, 0);
        assert.equal(calls.fillRect.length, 0);
      }

      fx.setBeatSync(0.5, { active: true, inWindow: false });
      fx.update(0.05);
      assert.equal(fx.vignetteAlpha, 0);
      {
        const { ctx, calls } = createStrictMockCtx();
        fx.render(ctx, 375, 667);
        assert.equal(calls.createLinearGradient.length, 4);
        assert.equal(calls.fillRect.length, 4);
        const maxEdge = Math.max(12, Math.min(375, 667) * 0.048);
        assert.ok(calls.fillRect[0][3] <= maxEdge + 1e-6);
        assert.ok(calls.fillRect[2][2] <= maxEdge + 1e-6);
      }

      fx.setBeatSync(0.02, { active: true, inWindow: true });
      {
        const { ctx, calls } = createStrictMockCtx();
        fx.render(ctx, 390, 844);
        assert.equal(calls.createLinearGradient.length, 4);
        assert.equal(calls.fillRect.length, 8);
        assert.equal(calls.save, calls.restore);
      }

      fx.setBeatSync(0, { active: false });
      {
        const { ctx, calls } = createStrictMockCtx();
        fx.render(ctx, 375, 667);
        assert.equal(calls.createLinearGradient.length, 0);
        assert.equal(calls.fillRect.length, 0);
      }
    });
  });
}

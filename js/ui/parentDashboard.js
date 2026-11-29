/**
 * 保護者向けダッシュボード（1.5秒長押しリングで開放）
 * 空間認識・ワーキングメモリ指標およびCanvas成長グラフを描画する。
 */
import { computeDomainScores } from "../core/dda.js";
import { PROFILES } from "../core/storage.js";

const HOLD_MS = 1400;
const RING_CIRCUMFERENCE = 145;

const GAME_LABELS = [
  { id: "numBeam", name: "NumBeam（数量×10の補数×暗算）", color: "#facc15" },
  { id: "readHop", name: "ReadHop（音読×読解アクション）", color: "#2dd4bf" },
  { id: "hiraganaBeat", name: "HiraganaBeat（ひらがな筆順×リズム）", color: "#fb923c" },
  { id: "kanjiSlash", name: "KanjiSlash（漢字筆順×アクション）", color: "#a78bfa" },
  { id: "starStep", name: "StarStep（記憶×リズムホップ）", color: "#38bdf8" },
  { id: "spinGate", name: "SpinGate（空間回転×記憶）", color: "#f472b6" },
  { id: "orbitCatch", name: "OrbitCatch（軌道予測×順序）", color: "#34d399" }
];

export class ParentDashboard {
  constructor({ storage, synth, onReset }) {
    this.storage = storage;
    this.synth = synth;
    this.onReset = onReset;

    this.holdBtn = document.getElementById("btn-parent-hold");
    this.holdRing = document.getElementById("parent-hold-ring");
    this.overlay = document.getElementById("overlay-parent");
    this.profileLabel = document.getElementById("parent-profile-label");
    this.spatialScoreEl = document.getElementById("parent-spatial-score");
    this.spatialBarEl = document.getElementById("parent-spatial-bar");
    this.wmScoreEl = document.getElementById("parent-wm-score");
    this.wmBarEl = document.getElementById("parent-wm-bar");
    this.chartCanvas = document.getElementById("parent-chart");
    this.statsListEl = document.getElementById("parent-stats-list");

    this.holdStart = 0;
    this.holdRaf = null;

    this._bindHoldEvents();

    document.getElementById("btn-parent-close").addEventListener("click", () => {
      this.close();
    });

    this.overlay.addEventListener("click", (e) => {
      if (e.target === this.overlay) this.close();
    });

    document.getElementById("btn-parent-reset").addEventListener("click", () => {
      const ok = window.confirm("現在選択中のプロファイルの記録・DDAレベル・図鑑を初期化しますか？");
      if (!ok) return;
      this.storage.resetActiveProfile();
      this.render();
      if (this.onReset) this.onReset();
    });
  }

  _bindHoldEvents() {
    const startHold = (e) => {
      e.preventDefault();
      this._cancelHold();
      this.holdStart = performance.now();
      const tick = (now) => {
        const elapsed = now - this.holdStart;
        const t = Math.min(1, elapsed / HOLD_MS);
        this.holdRing.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - t));
        if (t >= 1) {
          this._cancelHold();
          this.open();
          return;
        }
        this.holdRaf = requestAnimationFrame(tick);
      };
      this.holdRaf = requestAnimationFrame(tick);
    };

    const cancelHold = () => this._cancelHold();

    this.holdBtn.addEventListener("pointerdown", startHold);
    this.holdBtn.addEventListener("pointerup", cancelHold);
    this.holdBtn.addEventListener("pointerleave", cancelHold);
    this.holdBtn.addEventListener("pointercancel", cancelHold);
    this.holdBtn.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  _cancelHold() {
    if (this.holdRaf !== null) {
      cancelAnimationFrame(this.holdRaf);
      this.holdRaf = null;
    }
    this.holdRing.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
  }

  open() {
    this.synth.playTap();
    this.overlay.hidden = false;
    this.render();
  }

  close() {
    this.overlay.hidden = true;
  }

  render() {
    const profile = this.storage.getActiveProfile();
    const meta = PROFILES.find((p) => p.id === profile.id) || PROFILES[0];
    this.profileLabel.textContent = `${meta.emoji} ${meta.ageHint}`;

    const scores = computeDomainScores(profile.games);
    this.spatialScoreEl.textContent = `${scores.spatial} / 100`;
    this.spatialBarEl.style.width = `${scores.spatial}%`;
    this.wmScoreEl.textContent = `${scores.workingMemory} / 100`;
    this.wmBarEl.style.width = `${scores.workingMemory}%`;

    // ゲーム別詳細リスト
    this.statsListEl.innerHTML = "";
    for (const gMeta of GAME_LABELS) {
      const g = profile.games[gMeta.id];
      const total = g.hits + g.misses;
      const acc = total > 0 ? Math.round((g.hits / total) * 100) : 0;
      const avgSec = g.avgReactionMs > 0 ? `${(g.avgReactionMs / 1000).toFixed(2)}s` : "-";

      const row = document.createElement("div");
      row.className = "parent-stat-row";
      row.innerHTML = `
        <div>
          <div style="font-weight:800;color:${gMeta.color}">${gMeta.name}</div>
          <div style="font-size:0.75rem;color:#94a3b8">
            プレイ ${g.plays}回 ・ 正答率 ${acc}% ・ 反応 ${avgSec}
          </div>
        </div>
        <strong>Lv ${g.skill.toFixed(1)}</strong>
      `;
      this.statsListEl.appendChild(row);
    }

    this._renderChart(profile);
  }

  _renderChart(profile) {
    const canvas = this.chartCanvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || 360;
    const cssH = canvas.clientHeight || 130;

    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, cssW, cssH);

    const padL = 26;
    const padR = 12;
    const padT = 12;
    const padB = 18;
    const plotW = cssW - padL - padR;
    const plotH = cssH - padT - padB;

    // 水平グリッド（0, 5, 10）
    ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
    ctx.fillStyle = "#64748b";
    ctx.font = "700 10px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    [0, 5, 10].forEach((val) => {
      const y = padT + plotH * (1 - val / 10);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(cssW - padR, y);
      ctx.stroke();
      ctx.fillText(String(val), padL - 6, y);
    });

    // 全ゲームのスキル推移ライン
    for (const gMeta of GAME_LABELS) {
      const hist = profile.games[gMeta.id]?.history || [];
      if (hist.length === 0) continue;

      ctx.strokeStyle = gMeta.color;
      ctx.fillStyle = gMeta.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();

      hist.forEach((pt, idx) => {
        const x = hist.length === 1
          ? padL + plotW / 2
          : padL + (plotW * idx) / (hist.length - 1);
        const y = padT + plotH * (1 - Math.min(10, Math.max(0, pt.skill)) / 10);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // 端点ドット
      const last = hist[hist.length - 1];
      const lx = hist.length === 1 ? padL + plotW / 2 : padL + plotW;
      const ly = padT + plotH * (1 - Math.min(10, Math.max(0, last.skill)) / 10);
      ctx.beginPath();
      ctx.arc(lx, ly, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

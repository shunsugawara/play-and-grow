/**
 * 保護者向けダッシュボード（1.4秒長押しリングで開放）
 * 5大能力レーダーチャート・2大認知指標・DDA推移グラフを描画する。
 */
import { computeDomainScores, computeFiveAbilityScores, clamp, round2 } from "../core/dda.js";
import { PROFILES, getWeeklyStampCalendar, isValidDateKey, toDateKey } from "../core/storage.js";

const HOLD_MS = 1400;
const RING_CIRCUMFERENCE = 145;
const RADAR_ANIM_MS = 380;
const RADAR_HIT_RADIUS = 28;

const GAME_LABELS = [
  { id: "numBeam", shortName: "NumBeam", name: "NumBeam（数量×10の補数×暗算）", color: "#facc15" },
  { id: "readHop", shortName: "ReadHop", name: "ReadHop（音読×読解アクション）", color: "#2dd4bf" },
  { id: "hiraganaBeat", shortName: "HiraganaBeat", name: "HiraganaBeat（ひらがな筆順×リズム）", color: "#fb923c" },
  { id: "kanjiSlash", shortName: "KanjiSlash", name: "KanjiSlash（漢字筆順×アクション）", color: "#a78bfa" },
  { id: "starStep", shortName: "StarStep", name: "StarStep（記憶×リズムホップ）", color: "#38bdf8" },
  { id: "spinGate", shortName: "SpinGate", name: "SpinGate（空間回転×記憶）", color: "#f472b6" },
  { id: "orbitCatch", shortName: "OrbitCatch", name: "OrbitCatch（軌道予測×順序）", color: "#34d399" }
];

const GAME_SHORT_BY_ID = Object.fromEntries(GAME_LABELS.map((g) => [g.id, g.shortName]));

const ABILITY_GUIDANCE = {
  spatial: {
    desc: "図形の回転や跳ね返りを頭の中でイメージする力",
    highAdvice: "立体や軌道を頭の中で回す力が伸びています！記憶カーテンが出る中〜高レベルの SpinGate や複数回反射の OrbitCatch にも挑戦できます。",
    growAdvice: "『どっちに回るかな？』『どこに跳ね返るかな？』と声をかけながら SpinGate や OrbitCatch で遊ぶと、空間を予測する力がぐんと育ちます。"
  },
  workingMemory: {
    desc: "順番や数を一時的に覚えながら処理する力",
    highAdvice: "複数の手順や条件を覚えて動く力が安定しています！4×4盤面や90°回転ツイストが加わる StarStep でも力を発揮できます。",
    growAdvice: "『1・2・3』とリズムよく声に出して覚えながら StarStep を遊ぶと、情報を頭にとどめて処理する力が楽しく鍛えられます。"
  },
  writing: {
    desc: "ひらがな・漢字の正しい筆順と字形バランス",
    highAdvice: "筆順と文字の形を正確にとらえられています！ガイドが薄くなる記憶モードの HiraganaBeat・KanjiSlash にも挑戦してみましょう。",
    growAdvice: "『上から・左から』のリズムを意識しながら HiraganaBeat や KanjiSlash を1日1文字なぞると、きれいな文字の形が身につきます。"
  },
  reading: {
    desc: "言葉のまとまりを音読し意味をつかむ力",
    highAdvice: "文節を意識した音読と内容理解がとても順調です！ふりがなが薄くなるステップアップのお話も自信を持って進められます。",
    growAdvice: "音ONの『きく』お手本も活用しながら、1文節ずつ声に出して ReadHop を遊ぶと、音読の流暢さと読解の土台が育ちます。"
  },
  math: {
    desc: "数量のまとまり・10の補数・暗算感覚",
    highAdvice: "数のまとまりや10の補数を素早く見抜けています！くり上がり・くり下がりのさくらんぼ計算ステージもどんどん楽しめます。",
    growAdvice: "『あと幾つで10になるかな？』と遊び感覚で声をかけながら NumBeam を試すと、数のかたまりを直感でとらえる力が伸びます。"
  }
};

const COACHING_TONE_BADGES = {
  unplayed: "これからスタート",
  high: "バッチリ好調",
  steady: "安定して成長中",
  effort: "粘り強く挑戦中"
};

function selectFocusGameId(fiveScores, gamesMap, profileId) {
  const focusAxis = fiveScores?.growthFocusAxis || fiveScores?.axes?.[0];
  let candidates = Array.isArray(focusAxis?.relatedGames) && focusAxis.relatedGames.length > 0
    ? [...focusAxis.relatedGames]
    : ["starStep"];

  if (profileId === "fox" && candidates.includes("kanjiSlash") && candidates.includes("hiraganaBeat")) {
    candidates = ["kanjiSlash", ...candidates.filter((id) => id !== "kanjiSlash")];
  } else if (profileId === "chick" && candidates.includes("hiraganaBeat") && candidates.includes("kanjiSlash")) {
    candidates = ["hiraganaBeat", ...candidates.filter((id) => id !== "hiraganaBeat")];
  }

  const safeGames = gamesMap && typeof gamesMap === "object" ? gamesMap : {};
  const unplayed = candidates.find((id) => (Number(safeGames[id]?.plays) || 0) <= 0);
  if (unplayed) return unplayed;

  let bestId = candidates[0];
  let lowestSkill = Number.POSITIVE_INFINITY;
  for (const id of candidates) {
    const sk = Number(safeGames[id]?.skill);
    const val = Number.isFinite(sk) ? sk : 0;
    if (val < lowestSkill) {
      lowestSkill = val;
      bestId = id;
    }
  }
  return bestId;
}

/**
 * 未プレイ初期ダミー点（history[0]）を除外した実プレイ指標・今日の実績・年齢プロファイルから
 * 保護者向けの『今日の褒めポイント＆おすすめアドバイス（日本語2行）』を純粋生成する。
 */
export function buildParentCoachingAdvice({ profile = null, fiveScores = null, meta = null, calendarSummary = null, dateKey = null } = {}) {
  const safeProfileId = PROFILES.some((p) => p.id === (meta?.id || profile?.id))
    ? (meta?.id || profile?.id)
    : "chick";
  const resolvedMeta = meta && meta.id === safeProfileId
    ? meta
    : (PROFILES.find((p) => p.id === safeProfileId) || PROFILES[0]);

  const gamesMap = profile && typeof profile === "object" && !Array.isArray(profile) && profile.games && typeof profile.games === "object"
    ? profile.games
    : {};
  const resolvedFive = fiveScores && Array.isArray(fiveScores.axes)
    ? fiveScores
    : computeFiveAbilityScores(gamesMap, { baselineSkill: resolvedMeta.initialSkill });

  const todayKey = isValidDateKey(dateKey)
    ? dateKey
    : (isValidDateKey(calendarSummary?.baseDateKey) ? calendarSummary.baseDateKey : toDateKey());
  const calendar = calendarSummary && Array.isArray(calendarSummary.days)
    ? calendarSummary
    : getWeeklyStampCalendar(profile, todayKey);

  const todayDay = calendar.days[calendar.days.length - 1] || null;
  const directTodayLog = profile?.streak?.dailyLogs && Object.prototype.hasOwnProperty.call(profile.streak.dailyLogs, todayKey)
    ? profile.streak.dailyLogs[todayKey]
    : null;
  const todayPlays = directTodayLog ? Number(directTodayLog.plays) || 0 : (todayDay?.plays || 0);
  const todayStars = directTodayLog ? Number(directTodayLog.stars) || 0 : (todayDay?.stars || 0);
  const todayAvgAcc = directTodayLog && Number(directTodayLog.accCount) > 0
    ? clamp(Math.round((Number(directTodayLog.accSum) || 0) / Number(directTodayLog.accCount)), 0, 100)
    : (todayDay?.avgAccuracy ?? null);

  const playedStats = [];
  let totalHits = 0;
  let totalMisses = 0;
  let totalPlays = 0;
  let maxBestCombo = 0;
  let maxDeltaSkill = 0;

  for (const gMeta of GAME_LABELS) {
    const g = gamesMap[gMeta.id];
    const plays = Math.max(0, Math.round(Number(g?.plays) || 0));
    if (plays <= 0) continue;

    const hits = Math.max(0, Math.round(Number(g.hits) || 0));
    const misses = Math.max(0, Math.round(Number(g.misses) || 0));
    const attempts = hits + misses;
    const cumulativeAcc = attempts > 0 ? Math.round((hits / attempts) * 100) : null;

    // createGameStats() の初期ダミー点 history[0] を除外して実プレイ履歴のみを参照する
    const hist = Array.isArray(g.history) ? g.history : [];
    const realHist = hist.slice(1);
    const latestReal = realHist.length > 0 ? realHist[realHist.length - 1] : null;
    const latestSkill = latestReal && Number.isFinite(Number(latestReal.skill))
      ? Number(latestReal.skill)
      : (Number.isFinite(Number(g.skill)) ? Number(g.skill) : resolvedMeta.initialSkill);
    const baseHistSkill = hist.length >= 2 && Number.isFinite(Number(hist[0]?.skill))
      ? Number(hist[0].skill)
      : resolvedMeta.initialSkill;
    const deltaSkill = round2(latestSkill - baseHistSkill);
    const latestAcc = latestReal && Number.isFinite(Number(latestReal.accuracy))
      ? clamp(Math.round(Number(latestReal.accuracy)), 0, 100)
      : cumulativeAcc;

    totalHits += hits;
    totalMisses += misses;
    totalPlays += plays;
    maxBestCombo = Math.max(maxBestCombo, Math.max(0, Math.round(Number(g.bestCombo) || 0)));
    if (deltaSkill > maxDeltaSkill) maxDeltaSkill = deltaSkill;

    playedStats.push({
      id: gMeta.id,
      shortName: gMeta.shortName,
      plays,
      skill: latestSkill,
      deltaSkill,
      cumulativeAcc,
      latestAcc
    });
  }

  const focusGameId = selectFocusGameId(resolvedFive, gamesMap, safeProfileId);
  const focusGameName = GAME_SHORT_BY_ID[focusGameId] || focusGameId;

  if (playedStats.length === 0) {
    const unplayedByProfile = {
      chick: {
        praiseLine: "まだプレイきろくはありません。5さいぴったりのやさしい問題からスタートできます。",
        adviceLine: `「どれからあそぶ？」と声をかけて、まずは ${focusGameName} を1回いっしょに試してみましょう。`
      },
      fox: {
        praiseLine: "まだプレイきろくはありません。7さい向けの思考・漢字・暗算チャレンジの準備ができています。",
        adviceLine: `「どれからチャレンジする？」と声をかけて、まずは ${focusGameName} を1プレイ試してみましょう。`
      },
      cat: {
        praiseLine: "まだプレイきろくはありません。お子さまのペースに合わせて自動で難易度が調整されます。",
        adviceLine: `「きになるのを選んでみよう」と声をかけて、まずは ${focusGameName} から遊んでみましょう。`
      }
    };
    const copy = unplayedByProfile[safeProfileId] || unplayedByProfile.chick;
    return {
      praiseLine: copy.praiseLine,
      adviceLine: copy.adviceLine,
      tone: "unplayed",
      focusGameId
    };
  }

  const overallCumulativeAcc = (totalHits + totalMisses) > 0
    ? Math.round((totalHits / (totalHits + totalMisses)) * 100)
    : null;
  const latestAccValues = playedStats.map((s) => s.latestAcc).filter((v) => v !== null);
  const avgLatestAcc = latestAccValues.length > 0
    ? Math.round(latestAccValues.reduce((sum, v) => sum + v, 0) / latestAccValues.length)
    : null;
  const effectiveAcc = overallCumulativeAcc !== null
    ? overallCumulativeAcc
    : (avgLatestAcc !== null ? avgLatestAcc : (todayAvgAcc !== null ? todayAvgAcc : 75));

  const tone = effectiveAcc >= 85 ? "high" : effectiveAcc >= 70 ? "steady" : "effort";

  playedStats.sort((a, b) => (b.skill - a.skill) || (b.plays - a.plays));
  const topGameName = playedStats[0].shortName;

  const detailParts = [];
  if (todayPlays > 0) {
    detailParts.push(`きょう${todayPlays}回・⭐${todayStars}個`);
  } else if (calendar.activeDays > 0) {
    detailParts.push(`今週${calendar.activeDays}日プレイ`);
  } else {
    detailParts.push(`累計${totalPlays}回`);
  }
  if (maxBestCombo >= 3) {
    detailParts.push(`最大${maxBestCombo}コンボ`);
  } else if (maxDeltaSkill >= 0.2) {
    detailParts.push(`Lv+${maxDeltaSkill.toFixed(1)}`);
  }
  const statDetail = detailParts.join(" / ");

  const copyMap = {
    high: {
      chick: {
        praiseLine: `正答率${effectiveAcc}%でばっちり！（${statDetail}）${topGameName}など楽しく続けられています。`,
        adviceLine: `「よく見てできたね！」と集中を褒めて、次は ${focusGameName} にも触れてみましょう。`
      },
      fox: {
        praiseLine: `正答率${effectiveAcc}%の高水準！（${statDetail}）${topGameName}で確かな定着が見られます。`,
        adviceLine: `「考えるのが速くなったね！」と成長を言葉にして、次は ${focusGameName} で力を試してみましょう。`
      },
      cat: {
        praiseLine: `正答率${effectiveAcc}%と好調です！（${statDetail}）${topGameName}を中心に自分の力で伸ばせています。`,
        adviceLine: `「自分でよく気づけたね！」と工夫を褒めて、次は ${focusGameName} でバランスを広げましょう。`
      }
    },
    steady: {
      chick: {
        praiseLine: `正答率${effectiveAcc}%で安定しています！（${statDetail}）自分のペースでしっかり取り組めました。`,
        adviceLine: `「おちついてできてるね！」と声をかけて、つぎは ${focusGameName} をゆっくり1回遊んでみましょう。`
      },
      fox: {
        praiseLine: `正答率${effectiveAcc}%で着実に前進中！（${statDetail}）ちょうど良い手応えで力が伸びています。`,
        adviceLine: `「惜しいところもよく考えたね！」と粘りを認めて、つぎは ${focusGameName} に挑戦してみましょう。`
      },
      cat: {
        praiseLine: `正答率${effectiveAcc}%と安定したペースです！（${statDetail}）無理なく成長を積み上げられています。`,
        adviceLine: `「コツがつかめてきたね！」と声をかけて、つぎは ${focusGameName} で新しい刺激を入れてみましょう。`
      }
    },
    effort: {
      chick: {
        praiseLine: `むずかしい問題にもあきらめず挑戦できました！（${statDetail}・正答率${effectiveAcc}%）挑戦した経験が大きな力です。`,
        adviceLine: `「さいごまで頑張ったね！」と挑戦を丸ごと褒めて、次は ${focusGameName} で楽しく成功体験をつなげましょう。`
      },
      fox: {
        praiseLine: `手強い問題に粘り強く向き合えました！（${statDetail}・正答率${effectiveAcc}%）試行錯誤が思考力を育てています。`,
        adviceLine: `「難しいのに投げ出さなかったね！」と粘りを褒めて、次は ${focusGameName} でテンポ良く自信を伸ばしましょう。`
      },
      cat: {
        praiseLine: `自分の限界にチャレンジできたのが素晴らしいです！（${statDetail}・正答率${effectiveAcc}%）挑戦の積み重ねが土台になります。`,
        adviceLine: `「チャレンジできてえらいね！」と努力を認めて、次は ${focusGameName} を気楽に1プレイ楽しんでみましょう。`
      }
    }
  };

  const selectedCopy = (copyMap[tone] && (copyMap[tone][safeProfileId] || copyMap[tone].chick)) || copyMap.steady.chick;
  return {
    praiseLine: selectedCopy.praiseLine,
    adviceLine: selectedCopy.adviceLine,
    tone,
    focusGameId
  };
}

function easeOutCubic(t) {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - clamped, 3);
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;");
}

function prefersReducedMotion() {
  return typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)")?.matches === true;
}

function formatDurationMMSS(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}分${String(secs).padStart(2, "0")}秒`;
}

export class ParentDashboard {
  constructor({ storage, synth, onReset, onPlayLimitChanged, onClose }) {
    this.storage = storage;
    this.synth = synth;
    this.onReset = onReset;
    this.onPlayLimitChanged = onPlayLimitChanged;
    this.onClose = onClose;

    this.holdBtn = document.getElementById("btn-parent-hold");
    this.holdRing = document.getElementById("parent-hold-ring");
    this.overlay = document.getElementById("overlay-parent");
    this.profileLabel = document.getElementById("parent-profile-label");
    this.playtimeCardEl = document.getElementById("parent-playtime-card");
    this.playtimeLimitGroupEl = document.getElementById("parent-limit-group");
    this.playtimeStatusEl = document.getElementById("parent-playtime-status");
    this.playtimeBarEl = document.getElementById("parent-playtime-bar");
    this.playtimeExtendBtn = document.getElementById("btn-playtime-extend");
    this.playtimeResetBtn = document.getElementById("btn-playtime-reset");
    this.coachingCardEl = document.getElementById("parent-coaching-card");
    this.coachingBadgeEl = document.getElementById("parent-coaching-badge");
    this.coachingPraiseEl = document.getElementById("parent-coaching-praise");
    this.coachingAdviceEl = document.getElementById("parent-coaching-advice");
    this.weeklyGridEl = document.getElementById("parent-weekly-grid");
    this.weeklyMetaEl = document.getElementById("parent-weekly-meta");
    this.radarCanvas = document.getElementById("parent-radar");
    this.radarPillsEl = document.getElementById("parent-radar-pills");
    this.radarInsightEl = document.getElementById("parent-radar-insight");
    this.spatialScoreEl = document.getElementById("parent-spatial-score");
    this.spatialBarEl = document.getElementById("parent-spatial-bar");
    this.wmScoreEl = document.getElementById("parent-wm-score");
    this.wmBarEl = document.getElementById("parent-wm-bar");
    this.chartCanvas = document.getElementById("parent-chart");
    this.chartLegendEl = document.getElementById("parent-chart-legend");
    this.chartNoteEl = document.getElementById("parent-chart-note");
    this.statsListEl = document.getElementById("parent-stats-list");

    this.holdStart = 0;
    this.holdRaf = null;
    this._holdPointerId = null;
    this._onHoldInterrupt = null;
    this._onHoldVisibility = null;
    this.radarRaf = null;
    this.resizeRaf = null;
    this.selectedAxisKey = null;
    this._radarVertices = [];
    this._lastFiveScores = null;
    this._lastProfile = null;
    this._resizeObserver = null;

    this._onResize = () => {
      if (!this.overlay || this.overlay.hidden) return;
      if (this.resizeRaf !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this.resizeRaf);
      }
      if (typeof requestAnimationFrame === "function") {
        this.resizeRaf = requestAnimationFrame(() => {
          this.resizeRaf = null;
          if (!this.overlay || this.overlay.hidden) return;
          if (this._lastFiveScores) {
            this._renderRadarChart(this._lastFiveScores, 1);
          }
          if (this._lastProfile) {
            this._renderChart(this._lastProfile);
          }
        });
      } else {
        if (this._lastFiveScores) this._renderRadarChart(this._lastFiveScores, 1);
        if (this._lastProfile) this._renderChart(this._lastProfile);
      }
    };

    this._bindHoldEvents();
    this._bindRadarEvents();
    this._bindPlayTimeEvents();

    document.getElementById("btn-parent-close")?.addEventListener("click", () => {
      this.close();
    });

    this.overlay?.addEventListener("click", (e) => {
      if (e.target === this.overlay) this.close();
    });

    document.getElementById("btn-parent-reset")?.addEventListener("click", () => {
      const ok = typeof window !== "undefined" && typeof window.confirm === "function"
        ? window.confirm("現在選択中のプロファイルの記録・DDAレベル・図鑑を初期化しますか？")
        : true;
      if (!ok) return;
      this.selectedAxisKey = null;
      this.storage.resetActiveProfile();
      this.render({ animateRadar: true });
      if (this.onReset) this.onReset();
    });
  }

  _bindHoldEvents() {
    if (!this.holdBtn) return;
    const startHold = (e) => {
      e?.preventDefault?.();
      if (this._holdPointerId !== null) return;
      const pointerId = e?.pointerId ?? 0;
      this._cancelHold();
      this._holdPointerId = pointerId;
      try {
        this.holdBtn.setPointerCapture?.(pointerId);
      } catch (_) {}
      this.holdStart = performance.now();
      const tick = (now) => {
        if (this._holdPointerId !== pointerId) return;
        const elapsed = now - this.holdStart;
        const t = Math.min(1, elapsed / HOLD_MS);
        if (this.holdRing?.style) {
          this.holdRing.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - t));
        }
        if (t >= 1) {
          this._cancelHold();
          this.open();
          return;
        }
        this.holdRaf = requestAnimationFrame(tick);
      };
      if (typeof requestAnimationFrame === "function") {
        this.holdRaf = requestAnimationFrame(tick);
      } else {
        this._cancelHold();
        this.open();
      }
    };

    const cancelMatchingHold = (e) => {
      const pid = e?.pointerId;
      if (this._holdPointerId !== null && pid !== undefined && pid !== this._holdPointerId) {
        return;
      }
      this._cancelHold();
    };
    this._onHoldInterrupt = () => this._cancelHold();
    this._onHoldVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        this._cancelHold();
      }
    };

    this.holdBtn.addEventListener("pointerdown", startHold);
    this.holdBtn.addEventListener("pointerup", cancelMatchingHold);
    this.holdBtn.addEventListener("pointerleave", cancelMatchingHold);
    this.holdBtn.addEventListener("pointercancel", cancelMatchingHold);
    this.holdBtn.addEventListener("lostpointercapture", cancelMatchingHold);
    this.holdBtn.addEventListener("contextmenu", (e) => e?.preventDefault?.());
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("blur", this._onHoldInterrupt);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", this._onHoldVisibility);
    }
  }

  _cancelHold() {
    const pid = this._holdPointerId;
    this._holdPointerId = null;
    if (pid !== null && pid !== undefined) {
      try {
        if (this.holdBtn?.hasPointerCapture?.(pid)) {
          this.holdBtn.releasePointerCapture?.(pid);
        }
      } catch (_) {}
    }
    if (this.holdRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.holdRaf);
    }
    this.holdRaf = null;
    if (this.holdRing?.style) {
      this.holdRing.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
    }
  }

  destroy() {
    this._cancelHold();
    this._cancelRadarAnim();
    this._stopResizeTracking();
    if (this._onHoldInterrupt && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("blur", this._onHoldInterrupt);
      this._onHoldInterrupt = null;
    }
    if (this._onHoldVisibility && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", this._onHoldVisibility);
      this._onHoldVisibility = null;
    }
  }

  _cancelRadarAnim() {
    if (this.radarRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.radarRaf);
    }
    this.radarRaf = null;
  }

  _bindRadarEvents() {
    if (!this.radarCanvas || typeof this.radarCanvas.addEventListener !== "function") return;
    this.radarCanvas.addEventListener("pointerdown", (e) => {
      if (!this._lastFiveScores || this._radarVertices.length === 0) return;
      const rect = typeof this.radarCanvas.getBoundingClientRect === "function"
        ? this.radarCanvas.getBoundingClientRect()
        : null;
      if (!rect) return;

      const mx = Number(e.clientX) - rect.left;
      const my = Number(e.clientY) - rect.top;
      if (!Number.isFinite(mx) || !Number.isFinite(my)) return;

      let bestKey = null;
      let bestDist = RADAR_HIT_RADIUS;
      for (const v of this._radarVertices) {
        const dData = Math.hypot(mx - v.x, my - v.y);
        const dOuter = Math.hypot(mx - v.outerX, my - v.outerY);
        const dLabel = Number.isFinite(v.labelX) && Number.isFinite(v.labelY)
          ? Math.hypot(mx - v.labelX, my - v.labelY)
          : Infinity;
        const d = Math.min(dData, dOuter, dLabel);
        if (d <= bestDist) {
          bestDist = d;
          bestKey = v.key;
        }
      }
      if (!bestKey) return;

      this._selectAxis(bestKey);
    });
  }

  _selectAxis(axisKey) {
    this.selectedAxisKey = this.selectedAxisKey === axisKey ? null : axisKey;
    this.synth?.playTap?.();
    if (this._lastFiveScores) {
      this._renderRadarChart(this._lastFiveScores, 1);
      this._renderRadarPills(this._lastFiveScores);
      this._renderRadarInsight(this._lastFiveScores);
    }
  }

  _startResizeTracking() {
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("resize", this._onResize);
    }
    if (!this._resizeObserver && typeof ResizeObserver !== "undefined" && this.radarCanvas) {
      this._resizeObserver = new ResizeObserver(() => this._onResize());
      this._resizeObserver.observe(this.radarCanvas);
    }
  }

  _stopResizeTracking() {
    if (this.resizeRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.resizeRaf);
    }
    this.resizeRaf = null;
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("resize", this._onResize);
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  isOpen() {
    return Boolean(this.overlay && !this.overlay.hidden);
  }

  _getPlayLimitButtons() {
    if (!this.playtimeLimitGroupEl) return [];
    const queried = typeof this.playtimeLimitGroupEl.querySelectorAll === "function"
      ? [...this.playtimeLimitGroupEl.querySelectorAll(".parent-limit-btn")]
      : [];
    if (queried.length > 0) return queried;
    return Array.isArray(this.playtimeLimitGroupEl.children)
      ? this.playtimeLimitGroupEl.children
      : [];
  }

  _bindPlayTimeEvents() {
    const limitBtns = this._getPlayLimitButtons();
    for (const btn of limitBtns) {
      btn?.addEventListener?.("click", () => {
        const raw = btn.dataset?.limit ?? btn.getAttribute?.("data-limit");
        const nextLimit = Number(raw);
        if (typeof this.storage?.setPlayLimitMinutes === "function") {
          this.storage.setPlayLimitMinutes(nextLimit);
        }
        this.synth?.unlock?.();
        this.synth?.playTap?.();
        this._renderPlayTimeSettings();
        if (this.onPlayLimitChanged) {
          this.onPlayLimitChanged(this.storage?.getPlayTimeStatus?.() || null);
        }
      });
    }

    this.playtimeExtendBtn?.addEventListener?.("click", () => {
      if (typeof this.storage?.extendPlayTimeMinutes === "function") {
        this.storage.extendPlayTimeMinutes(5);
      }
      this.synth?.unlock?.();
      this.synth?.playTap?.();
      this._renderPlayTimeSettings();
      if (this.onPlayLimitChanged) {
        this.onPlayLimitChanged(this.storage?.getPlayTimeStatus?.() || null);
      }
    });

    this.playtimeResetBtn?.addEventListener?.("click", () => {
      if (typeof this.storage?.resetTodayPlayTime === "function") {
        this.storage.resetTodayPlayTime();
      }
      this.synth?.unlock?.();
      this.synth?.playTap?.();
      this._renderPlayTimeSettings();
      if (this.onPlayLimitChanged) {
        this.onPlayLimitChanged(this.storage?.getPlayTimeStatus?.() || null);
      }
    });
  }

  _renderPlayTimeSettings() {
    if (typeof this.storage?.getPlayTimeStatus !== "function") return;
    const status = this.storage.getPlayTimeStatus();

    const limitBtns = this._getPlayLimitButtons();
    for (const btn of limitBtns) {
      if (!btn) continue;
      const raw = btn.dataset?.limit ?? btn.getAttribute?.("data-limit");
      const isSelected = Number(raw) === status.limitMinutes;
      btn.classList?.toggle("is-selected", isSelected);
      btn.setAttribute?.("aria-checked", String(isSelected));
    }

    if (this.playtimeStatusEl) {
      if (!status.enabled) {
        this.playtimeStatusEl.textContent = status.elapsedMs > 0
          ? `OFF（きょう ${formatDurationMMSS(status.elapsedMs)}）`
          : "OFF（制限なし）";
      } else {
        const limitLabel = status.extraMinutesToday > 0
          ? `${status.limitMinutes}+${status.extraMinutesToday}分`
          : `${status.limitMinutes}分`;
        this.playtimeStatusEl.textContent = status.reached
          ? `${formatDurationMMSS(status.elapsedMs)} / ${limitLabel}（時間到達）`
          : `${formatDurationMMSS(status.elapsedMs)} / ${limitLabel}`;
      }
      this.playtimeStatusEl.classList?.toggle("is-reached", Boolean(status.reached));
    }

    if (this.playtimeBarEl?.style) {
      this.playtimeBarEl.style.width = `${status.enabled ? status.progressPct : 0}%`;
    }
    this.playtimeBarEl?.classList?.toggle("is-reached", Boolean(status.reached));

    if (this.playtimeExtendBtn) {
      this.playtimeExtendBtn.disabled = !status.enabled;
    }
  }

  open() {
    this.synth?.playTap?.();
    this.selectedAxisKey = null;
    if (this.overlay) {
      this.overlay.hidden = false;
    }
    this._startResizeTracking();
    this.render({ animateRadar: true });
  }

  close() {
    this._cancelRadarAnim();
    this._stopResizeTracking();
    if (this.overlay) {
      this.overlay.hidden = true;
    }
    if (this.onClose) {
      this.onClose();
    }
  }

  render({ animateRadar = false } = {}) {
    this._renderPlayTimeSettings();
    const profile = this.storage.getActiveProfile();
    this._lastProfile = profile;
    const meta = PROFILES.find((p) => p.id === profile.id) || PROFILES[0];
    if (this.profileLabel) {
      this.profileLabel.textContent = `${meta.emoji} ${meta.ageHint}`;
    }

    // 5大能力スコア算出 & ファーストビュー（2行コーチング＋直近7日間カレンダー）更新
    const fiveScores = computeFiveAbilityScores(profile.games, {
      baselineSkill: meta.initialSkill
    });
    this._lastFiveScores = fiveScores;

    const calendar = getWeeklyStampCalendar(profile);
    this._renderCoachingSummary({ profile, fiveScores, meta, calendar });
    this._renderWeeklyCalendar(calendar);

    if (animateRadar) {
      this._startRadarAnimation(fiveScores);
    } else {
      this._cancelRadarAnim();
      this._renderRadarChart(fiveScores, 1);
    }
    this._renderRadarPills(fiveScores);
    this._renderRadarInsight(fiveScores);

    // 既存2大認知ドメインサマリー（後方互換維持）
    const scores = computeDomainScores(profile.games);
    if (this.spatialScoreEl) this.spatialScoreEl.textContent = `${scores.spatial} / 100`;
    if (this.spatialBarEl?.style) this.spatialBarEl.style.width = `${scores.spatial}%`;
    if (this.wmScoreEl) this.wmScoreEl.textContent = `${scores.workingMemory} / 100`;
    if (this.wmBarEl?.style) this.wmBarEl.style.width = `${scores.workingMemory}%`;

    // ゲーム別詳細リスト
    if (this.statsListEl) {
      this.statsListEl.innerHTML = "";
      for (const gMeta of GAME_LABELS) {
        const g = profile.games[gMeta.id];
        if (!g) continue;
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
    }

    this._renderChartLegend(profile);
    this._renderChart(profile);
  }

  _renderCoachingSummary({ profile, fiveScores, meta, calendar }) {
    const advice = buildParentCoachingAdvice({
      profile,
      fiveScores,
      meta,
      calendarSummary: calendar
    });

    if (this.coachingCardEl?.dataset) {
      this.coachingCardEl.dataset.tone = advice.tone;
    }
    if (this.coachingBadgeEl) {
      this.coachingBadgeEl.textContent = COACHING_TONE_BADGES[advice.tone] || COACHING_TONE_BADGES.steady;
    }
    if (this.coachingPraiseEl) {
      this.coachingPraiseEl.textContent = advice.praiseLine;
    }
    if (this.coachingAdviceEl) {
      this.coachingAdviceEl.textContent = advice.adviceLine;
    }
  }

  _renderWeeklyCalendar(calendar) {
    if (this.weeklyMetaEl) {
      const starPart = calendar.totalStars > 0 ? ` ・ ⭐${calendar.totalStars}` : "";
      this.weeklyMetaEl.textContent = `今週 ${calendar.activeDays}/7日 ・ 連続 ${calendar.currentStreak}日${starPart}`;
    }
    if (!this.weeklyGridEl) return;

    this.weeklyGridEl.innerHTML = "";
    for (const day of calendar.days) {
      const cell = document.createElement("div");
      const classes = ["weekly-day-cell"];
      if (day.stamped) classes.push("is-stamped");
      if (day.isToday) classes.push("is-today");
      if (day.crown) classes.push("is-crown");
      cell.className = classes.join(" ");
      cell.setAttribute("role", "listitem");
      const statusText = day.stamped ? `${day.plays}回プレイ` : "おやすみ";
      const crownText = day.crown ? " デイリー達成王冠" : "";
      cell.setAttribute("aria-label", `${day.dayNum}日(${day.weekdayLabel}) ${statusText}${crownText}`);

      const stampSymbol = day.stamped ? "⭐" : "・";
      const countText = day.stamped ? `${day.plays}回` : (day.isToday ? "きょう" : "—");
      const crownHtml = day.crown ? `<span class="weekly-day-crown" aria-hidden="true">👑</span>` : "";

      cell.innerHTML = `
        ${crownHtml}
        <span class="weekly-day-top"><span>${escapeHtml(day.weekdayLabel)}</span><span>${day.dayNum}</span></span>
        <span class="weekly-day-stamp" aria-hidden="true">${stampSymbol}</span>
        <span class="weekly-day-count">${escapeHtml(countText)}</span>
      `;
      this.weeklyGridEl.appendChild(cell);
    }
  }

  _startRadarAnimation(fiveScores) {
    this._cancelRadarAnim();
    if (!this.radarCanvas || typeof this.radarCanvas.getContext !== "function") return;
    if (prefersReducedMotion() || typeof requestAnimationFrame !== "function" || typeof performance === "undefined") {
      this._renderRadarChart(fiveScores, 1);
      return;
    }

    const start = performance.now();
    const tick = (now) => {
      if (this.overlay?.hidden) {
        this.radarRaf = null;
        return;
      }
      const t = Math.min(1, Math.max(0, (now - start) / RADAR_ANIM_MS));
      this._renderRadarChart(fiveScores, easeOutCubic(t));
      if (t >= 1) {
        this.radarRaf = null;
        return;
      }
      this.radarRaf = requestAnimationFrame(tick);
    };
    this._renderRadarChart(fiveScores, 0);
    this.radarRaf = requestAnimationFrame(tick);
  }

  _renderRadarChart(fiveScores, animProgress = 1) {
    const canvas = this.radarCanvas;
    if (!canvas || typeof canvas.getContext !== "function") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, 2);
    const cssW = canvas.clientWidth || 315;
    const cssH = canvas.clientHeight || 248;

    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const axes = fiveScores?.axes || [];
    if (axes.length === 0) return;

    const labelFontSize = cssW < 305 ? 10 : 11;
    const labelFont = `700 ${labelFontSize}px system-ui, -apple-system, sans-serif`;
    const scoreFont = `800 ${labelFontSize}px system-ui, -apple-system, sans-serif`;
    const measure = (text) => (typeof ctx.measureText === "function" ? ctx.measureText(text).width : text.length * labelFontSize);

    ctx.font = labelFont;
    let maxSideWidth = 48;
    for (const idx of [1, 4]) {
      const ax = axes[idx];
      if (!ax) continue;
      for (const line of ax.lines) {
        maxSideWidth = Math.max(maxSideWidth, measure(line));
      }
      const sampleScore = ax.practiced ? String(ax.score) : `${ax.score}(未)`;
      ctx.font = scoreFont;
      maxSideWidth = Math.max(maxSideWidth, measure(sampleScore));
      ctx.font = labelFont;
    }

    const labelGap = 11;
    const padX = Math.max(62, Math.ceil(maxSideWidth + labelGap + 12));
    const padY = 44;
    const cx = cssW / 2;
    const cy = cssH / 2 + 4;
    const maxAvailR = Math.max(12, Math.min(cx - 8, cy - 8));
    const radius = Math.min(maxAvailR, Math.max(24, Math.min(cx - padX, cy - padY)));
    const angles = axes.map((_, i) => -Math.PI / 2 + (i * Math.PI * 2) / axes.length);

    // 1. 発光星図風の淡い中心グロー
    if (typeof ctx.createRadialGradient === "function") {
      const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius * 1.15);
      bgGrad.addColorStop(0, "rgba(56, 189, 248, 0.10)");
      bgGrad.addColorStop(0.65, "rgba(167, 139, 250, 0.05)");
      bgGrad.addColorStop(1, "rgba(15, 23, 42, 0)");
      ctx.fillStyle = bgGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.15, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. 5段階同心正五角形（20/40/60/80/100）
    const rings = [20, 40, 60, 80, 100];
    for (const lv of rings) {
      const r = (radius * lv) / 100;
      ctx.strokeStyle = lv === 100 ? "rgba(148, 163, 184, 0.34)" : "rgba(148, 163, 184, 0.17)";
      ctx.lineWidth = lv === 100 ? 1.25 : 1;
      ctx.beginPath();
      angles.forEach((ang, i) => {
        const x = cx + r * Math.cos(ang);
        const y = cy + r * Math.sin(ang);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.stroke();
    }

    // 3. 中心からの放射軸 + 目盛り数値
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1;
    for (const ang of angles) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + radius * Math.cos(ang), cy + radius * Math.sin(ang));
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(148, 163, 184, 0.62)";
    ctx.font = "700 8.5px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const lv of [20, 40, 60, 80, 100]) {
      const y = cy - (radius * lv) / 100;
      ctx.fillText(String(lv), cx + 4, y);
    }

    // 4. 年齢基準ポリゴン（破線）
    const baseR = (radius * (fiveScores.baselineScore ?? 15)) / 100;
    ctx.save();
    ctx.setLineDash?.([4, 4]);
    ctx.strokeStyle = "rgba(248, 250, 252, 0.48)";
    ctx.fillStyle = "rgba(248, 250, 252, 0.03)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    angles.forEach((ang, i) => {
      const x = cx + baseR * Math.cos(ang);
      const y = cy + baseR * Math.sin(ang);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 5. 実測データポリゴン（放射グラデーション + 発光ストローク）
    const eased = Math.min(1, Math.max(0, animProgress));
    const dataPts = axes.map((ax, i) => {
      const r = (radius * (ax.score * eased)) / 100;
      const ang = angles[i];
      return {
        ax,
        ang,
        x: cx + r * Math.cos(ang),
        y: cy + r * Math.sin(ang),
        outerX: cx + radius * Math.cos(ang),
        outerY: cy + radius * Math.sin(ang)
      };
    });

    ctx.save();
    if (typeof ctx.createRadialGradient === "function") {
      const polyGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
      polyGrad.addColorStop(0, "rgba(56, 189, 248, 0.34)");
      polyGrad.addColorStop(1, "rgba(167, 139, 250, 0.18)");
      ctx.fillStyle = polyGrad;
    } else {
      ctx.fillStyle = "rgba(56, 189, 248, 0.26)";
    }
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2.5;
    ctx.shadowColor = "rgba(56, 189, 248, 0.72)";
    ctx.shadowBlur = 10;

    ctx.beginPath();
    dataPts.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 6. 5頂点ノード・選択リング・ラベル＆数値バッジ
    this._radarVertices = [];

    for (let i = 0; i < dataPts.length; i++) {
      const pt = dataPts[i];
      const ax = pt.ax;
      const isSelected = this.selectedAxisKey === ax.key;

      // 選択ハイライト外輪
      if (isSelected) {
        ctx.save();
        ctx.strokeStyle = ax.color;
        ctx.lineWidth = 2.2;
        ctx.shadowColor = ax.color;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // ノード円（未プレイは破線リング、プレイ済みは塗り＋白縁）
      ctx.save();
      const nodeRadius = isSelected ? 6 : 4.8;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, nodeRadius, 0, Math.PI * 2);
      if (ax.practiced) {
        ctx.fillStyle = ax.color;
        ctx.fill();
        ctx.strokeStyle = "#f8fafc";
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else {
        ctx.fillStyle = "#0f172a";
        ctx.fill();
        ctx.setLineDash?.([2.5, 2]);
        ctx.strokeStyle = ax.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();

      // ラベル＆数値バッジ描画
      const labelCenter = this._drawAxisLabel(ctx, {
        axis: ax,
        index: i,
        outerX: pt.outerX,
        outerY: pt.outerY,
        cssW,
        cssH,
        labelGap,
        labelFont,
        scoreFont,
        labelFontSize,
        isSelected,
        measure
      });

      this._radarVertices.push({
        key: ax.key,
        x: pt.x,
        y: pt.y,
        outerX: pt.outerX,
        outerY: pt.outerY,
        labelX: labelCenter.x,
        labelY: labelCenter.y
      });
    }
  }

  _drawAxisLabel(ctx, opts) {
    const {
      axis,
      index,
      outerX,
      outerY,
      cssW,
      cssH,
      labelGap,
      labelFont,
      scoreFont,
      labelFontSize,
      isSelected,
      measure
    } = opts;

    const lineH = labelFontSize + 2;
    const scoreText = axis.practiced ? String(axis.score) : `${axis.score}(未)`;

    ctx.font = labelFont;
    let maxW = 0;
    for (const line of axis.lines) {
      maxW = Math.max(maxW, measure(line));
    }
    ctx.font = scoreFont;
    maxW = Math.max(maxW, measure(scoreText));

    let align = "center";
    let lx = outerX;
    let topY = outerY;

    if (index === 0) {
      // 真上
      align = "center";
      lx = Math.min(cssW - maxW / 2 - 4, Math.max(maxW / 2 + 4, outerX));
      const blockH = axis.lines.length * lineH + lineH;
      topY = Math.max(4, outerY - blockH - 5);
    } else if (index === 1) {
      // 右上
      align = "left";
      lx = Math.min(cssW - maxW - 4, outerX + labelGap);
      topY = Math.max(12, outerY - lineH * 1.1);
    } else if (index === 2) {
      // 右下
      align = "center";
      lx = Math.min(cssW - maxW / 2 - 4, outerX + 8);
      topY = Math.min(cssH - (axis.lines.length + 1) * lineH - 2, outerY + 10);
    } else if (index === 3) {
      // 左下
      align = "center";
      lx = Math.max(maxW / 2 + 4, outerX - 8);
      topY = Math.min(cssH - (axis.lines.length + 1) * lineH - 2, outerY + 10);
    } else {
      // 左上
      align = "right";
      lx = Math.max(maxW + 4, outerX - labelGap);
      topY = Math.max(12, outerY - lineH * 0.9);
    }

    ctx.save();
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    ctx.font = labelFont;
    ctx.fillStyle = isSelected ? "#ffffff" : "#e2e8f0";

    axis.lines.forEach((line, li) => {
      ctx.fillText(line, lx, topY + li * lineH);
    });

    ctx.font = scoreFont;
    ctx.fillStyle = axis.color;
    if (!axis.practiced) {
      ctx.globalAlpha = isSelected ? 0.95 : 0.72;
    }
    ctx.fillText(scoreText, lx, topY + axis.lines.length * lineH + 1);
    ctx.restore();

    const centerX = align === "left" ? lx + maxW / 2 : (align === "right" ? lx - maxW / 2 : lx);
    const centerY = topY + ((axis.lines.length + 1) * lineH) / 2;
    return { x: centerX, y: centerY };
  }

  _renderRadarPills(fiveScores) {
    if (!this.radarPillsEl) return;
    this.radarPillsEl.innerHTML = "";
    for (const ax of fiveScores.axes) {
      const btn = document.createElement("button");
      btn.type = "button";
      const isSelected = this.selectedAxisKey === ax.key;
      btn.className = `radar-pill${isSelected ? " is-selected" : ""}${ax.practiced ? "" : " is-unpracticed"}`;
      btn.style.setProperty("--pill-color", ax.color);
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(isSelected));
      const scoreBadge = ax.practiced ? String(ax.score) : `${ax.score}未`;
      btn.innerHTML = `
        <span class="radar-pill-left">
          <span class="radar-pill-dot" aria-hidden="true"></span>
          <span class="radar-pill-name">${escapeHtml(ax.label)}</span>
        </span>
        <span class="radar-pill-score">${escapeHtml(scoreBadge)}</span>
      `;
      btn.addEventListener("click", () => this._selectAxis(ax.key));
      this.radarPillsEl.appendChild(btn);
    }
  }

  _renderRadarInsight(fiveScores) {
    if (!this.radarInsightEl) return;
    const selected = this.selectedAxisKey
      ? fiveScores.axes.find((ax) => ax.key === this.selectedAxisKey) || null
      : null;

    if (selected) {
      const guide = ABILITY_GUIDANCE[selected.key] || { desc: "", highAdvice: "", growAdvice: "" };
      const diff = selected.score - fiveScores.baselineScore;
      const diffLabel = diff >= 0 ? `年齢めやす +${diff}` : `年齢めやす ${diff}`;
      const gameNames = selected.relatedGames.map((id) => GAME_SHORT_BY_ID[id] || id).join("・");
      const statusBadge = selected.practiced ? `プレイ ${selected.plays}回` : "未プレイ（初期めやす）";
      const advice = !selected.practiced || selected.score < fiveScores.baselineScore + 10
        ? guide.growAdvice
        : guide.highAdvice;

      this.radarInsightEl.innerHTML = `
        <div class="radar-insight-head">
          <span style="color:${selected.color}">${escapeHtml(selected.label)}：${selected.score} / 100</span>
          <span class="radar-insight-badge">${escapeHtml(statusBadge)}・${escapeHtml(diffLabel)}</span>
        </div>
        <div class="radar-insight-meta">対象ゲーム：${escapeHtml(gameNames)}（${escapeHtml(guide.desc)}）</div>
        <div>${escapeHtml(advice)}</div>
      `;
      return;
    }

    const anyPracticed = fiveScores.axes.some((ax) => ax.practiced);
    const strong = fiveScores.strongestAxis;
    const focus = fiveScores.growthFocusAxis;
    const focusGames = focus.relatedGames.map((id) => GAME_SHORT_BY_ID[id] || id).join("・");

    if (!anyPracticed) {
      this.radarInsightEl.innerHTML = `
        <div class="radar-insight-head">
          <span>まずは気になるゲームを1回あそんでみましょう</span>
          <span class="radar-insight-badge">年齢めやす ${fiveScores.baselineScore}点</span>
        </div>
        <div>現在は初期めやす値（未プレイ）を表示しています。1回クリアすると実力スコアが更新されます。</div>
        <div class="radar-insight-meta">つぎにおすすめ：${escapeHtml(focus.label)}（${escapeHtml(focusGames)}）</div>
      `;
      return;
    }

    const focusNote = focus.practiced
      ? `つぎの伸びしろ：${focus.label}（${focus.score}点 / ${focusGames}）`
      : `まだ未プレイの領域：${focus.label}（${focusGames}）`;

    this.radarInsightEl.innerHTML = `
      <div class="radar-insight-head">
        <span>いちばん得意：<span style="color:${strong.color}">${escapeHtml(strong.label)}（${strong.score}点）</span></span>
        <span class="radar-insight-badge">頂点・ピルで詳細表示</span>
      </div>
      <div>${escapeHtml(focusNote)}。タップすると詳しい声かけのヒントが見られます。</div>
    `;
  }

  _renderChartLegend(profile) {
    let multiPointCount = 0;
    if (this.chartLegendEl) {
      this.chartLegendEl.innerHTML = "";
    }
    for (const gMeta of GAME_LABELS) {
      const hist = profile.games[gMeta.id]?.history || [];
      const hasGrowth = hist.length >= 2;
      if (hasGrowth) multiPointCount += 1;

      if (this.chartLegendEl) {
        const chip = document.createElement("span");
        chip.className = `chart-legend-chip${hasGrowth ? "" : " is-initial"}`;
        chip.innerHTML = `
          <span class="chart-legend-dot" style="background:${gMeta.color}" aria-hidden="true"></span>
          <span>${escapeHtml(gMeta.shortName)}${hasGrowth ? "" : "(初期)"}</span>
        `;
        this.chartLegendEl.appendChild(chip);
      }
    }

    if (this.chartNoteEl) {
      this.chartNoteEl.textContent = multiPointCount > 0
        ? `実線：プレイによる成長記録（${multiPointCount}種が記録中）`
        : "※ まだ初期値のみです。1回クリアすると成長曲線が描かれます";
    }
  }

  _renderChart(profile) {
    const canvas = this.chartCanvas;
    if (!canvas || typeof canvas.getContext !== "function") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, 2);
    const cssW = canvas.clientWidth || 360;
    const cssH = canvas.clientHeight || 140;

    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const padL = 26;
    const padR = 14;
    const padT = 12;
    const padB = 22;
    const plotW = Math.max(40, cssW - padL - padR);
    const plotH = Math.max(40, cssH - padT - padB);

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

    // 横軸ラベル
    ctx.fillStyle = "rgba(148, 163, 184, 0.72)";
    ctx.font = "700 9.5px system-ui, sans-serif";
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText("はじめ", padL, padT + plotH + 6);
    ctx.textAlign = "right";
    ctx.fillText("最新", cssW - padR, padT + plotH + 6);

    const growthSeries = [];
    const initialOnlySeries = [];
    for (const gMeta of GAME_LABELS) {
      const hist = profile.games[gMeta.id]?.history || [];
      if (hist.length >= 2) growthSeries.push({ gMeta, hist });
      else if (hist.length === 1) initialOnlySeries.push({ gMeta, hist });
    }

    // 1点のみの初期ゲームは中央に重ねず整理表示
    if (growthSeries.length === 0 && initialOnlySeries.length > 0) {
      // 全ゲーム初期状態のときは左〜横へ分散配置＋初期Lv基準破線
      const baseSkill = Math.min(10, Math.max(0, initialOnlySeries[0].hist[0].skill));
      const baseY = padT + plotH * (1 - baseSkill / 10);
      ctx.save();
      ctx.setLineDash?.([4, 4]);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, baseY);
      ctx.lineTo(cssW - padR, baseY);
      ctx.stroke();
      ctx.restore();

      const count = initialOnlySeries.length;
      initialOnlySeries.forEach(({ gMeta, hist }, idx) => {
        const x = padL + (plotW * (idx + 1)) / (count + 1);
        const y = padT + plotH * (1 - Math.min(10, Math.max(0, hist[0].skill)) / 10);
        ctx.save();
        ctx.fillStyle = "#0f172a";
        ctx.strokeStyle = gMeta.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
      return;
    }

    // 2点以上記録があるゲームの成長曲線を優先描画
    for (const { gMeta, hist } of growthSeries) {
      ctx.strokeStyle = gMeta.color;
      ctx.fillStyle = gMeta.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();

      const coords = hist.map((pt, idx) => {
        const x = padL + (plotW * idx) / (hist.length - 1);
        const y = padT + plotH * (1 - Math.min(10, Math.max(0, pt.skill)) / 10);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        return { x, y };
      });
      ctx.stroke();

      // 途中点小ドット＋終点強調ドット
      for (let i = 0; i < coords.length - 1; i++) {
        ctx.beginPath();
        ctx.arc(coords[i].x, coords[i].y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      const last = coords[coords.length - 1];
      ctx.save();
      ctx.beginPath();
      ctx.arc(last.x, last.y, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }
}

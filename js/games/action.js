(function () {
  window.PlayGrow = window.PlayGrow || {};
  window.PlayGrow.Games = window.PlayGrow.Games || {};

  const EASY_WAVES = [
    {
      goal: 4,
      ruleText: "⭐ ほし と 🍓 いちご を タップ！ 🌩️ は ガマン！",
      voice: "ほし と いちご を タップしよう！ いたずらぐもは さわらないでね！",
      good: ["⭐", "🍓"],
      bad: ["🌩️"],
      spawnMs: 920,
      lifeMs: 2400,
      maxActive: 3
    },
    {
      goal: 5,
      ruleText: "⭐ ほし と 🍎 りんご を タップ！ 🌩️ 💣 は ガマン！",
      voice: "つぎは、ほし と りんご を キャッチしよう！ いたずらぐも と ばくだん は ガマンだよ！",
      good: ["⭐", "🍎"],
      bad: ["🌩️", "💣"],
      spawnMs: 860,
      lifeMs: 2250,
      maxActive: 3
    },
    {
      goal: 6,
      ruleText: "⭐ 💎 🍓 おたからを タップ！ 🌩️ 💣 は ガマン！",
      voice: "ラスト！ ほし、ほうせき、いちご を キャッチしよう！",
      good: ["⭐", "💎", "🍓"],
      bad: ["🌩️", "💣"],
      spawnMs: 800,
      lifeMs: 2100,
      maxActive: 3
    }
  ];

  const NORMAL_WAVES = [
    {
      goal: 5,
      ruleText: "おだい：⭐ ほし・💎 ほうせき だけ キャッチ！",
      voice: "ほし と ほうせき だけ キャッチしよう！ ほかは ガマンだよ！",
      good: ["⭐", "💎"],
      bad: ["🌩️", "💣", "🍌"],
      spawnMs: 740,
      lifeMs: 1750,
      maxActive: 4
    },
    {
      goal: 6,
      ruleText: "ルールチェンジ！ 🐶🐱🐰 どうぶつ だけ キャッチ！",
      voice: "ルールチェンジ！ こんどは、どうぶつ だけ キャッチしよう！",
      good: ["🐶", "🐱", "🐰", "🐼"],
      bad: ["🌩️", "🍎", "🍌", "💣"],
      spawnMs: 700,
      lifeMs: 1650,
      maxActive: 4
    },
    {
      goal: 7,
      ruleText: "ルールチェンジ！ 🍎🍓🍒 あかい くだもの だけ キャッチ！",
      voice: "さいごの ルールチェンジ！ あかい くだもの だけ キャッチしよう！",
      good: ["🍎", "🍓", "🍒"],
      bad: ["🍌", "🍇", "🌩️", "🐶"],
      spawnMs: 660,
      lifeMs: 1550,
      maxActive: 4
    }
  ];

  // 重なりを防ぐための8つの出現エリア（％座標）
  const SPOTS = [
    { x: 18, y: 28 }, { x: 40, y: 26 }, { x: 62, y: 28 }, { x: 82, y: 30 },
    { x: 20, y: 70 }, { x: 42, y: 72 }, { x: 64, y: 70 }, { x: 82, y: 68 }
  ];

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  window.PlayGrow.Games.action = {
    id: "action",
    totalRounds: 3,
    renderRound(ctx) {
      const waves = ctx.difficulty === "easy" ? EASY_WAVES : NORMAL_WAVES;
      const wave = waves[ctx.roundIndex % waves.length];

      let caught = 0;
      let finished = false;
      const occupiedSpots = new Set();
      const timers = [];

      const stage = ctx.stage;
      stage.innerHTML = "";

      const hud = document.createElement("div");
      hud.className = "action-hud";

      const ruleBanner = document.createElement("div");
      ruleBanner.className = "action-rule-banner rule-flash";
      ruleBanner.textContent = wave.ruleText;

      const scorePill = document.createElement("div");
      scorePill.className = "action-score-pill";
      scorePill.textContent = `あと ${wave.goal} こ！`;

      hud.appendChild(ruleBanner);
      hud.appendChild(scorePill);
      stage.appendChild(hud);

      const arena = document.createElement("div");
      arena.className = "action-arena";
      stage.appendChild(arena);

      function cleanup() {
        timers.forEach((t) => clearTimeout(t));
        timers.length = 0;
      }

      function addFloatText(xPct, yPct, text, kind) {
        const el = document.createElement("div");
        el.className = `action-float-text ${kind}`;
        el.style.left = `${xPct}%`;
        el.style.top = `${yPct}%`;
        el.textContent = text;
        arena.appendChild(el);
        const t = setTimeout(() => el.remove(), 680);
        timers.push(t);
      }

      function updateScore() {
        const remain = Math.max(0, wave.goal - caught);
        scorePill.textContent = remain === 0 ? "✨ クリア！" : `あと ${remain} こ！`;
      }

      function spawnOne() {
        if (!ctx.isActive() || finished) {
          cleanup();
          return;
        }

        if (occupiedSpots.size < wave.maxActive) {
          const freeIndices = [];
          for (let i = 0; i < SPOTS.length; i++) {
            if (!occupiedSpots.has(i)) freeIndices.push(i);
          }

          if (freeIndices.length > 0) {
            const spotIdx = pick(freeIndices);
            occupiedSpots.add(spotIdx);

            const base = SPOTS[spotIdx];
            const xPct = base.x + (Math.random() - 0.5) * 8;
            const yPct = base.y + (Math.random() - 0.5) * 10;

            // 約65%で正解ターゲット、35%でガマン対象
            const isGood = Math.random() < 0.65;
            const emoji = isGood ? pick(wave.good) : pick(wave.bad);

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `action-target ${isGood ? "good" : "bad"}`;
            btn.style.left = `${xPct}%`;
            btn.style.top = `${yPct}%`;
            btn.textContent = emoji;
            btn.setAttribute("aria-label", isGood ? "キャッチする" : "さわらない");

            let resolved = false;
            const removeTarget = () => {
              occupiedSpots.delete(spotIdx);
              if (btn.parentNode) btn.remove();
            };

            const lifeTimer = setTimeout(() => {
              if (resolved) return;
              resolved = true;
              btn.classList.remove("visible");
              const fadeTimer = setTimeout(removeTarget, 160);
              timers.push(fadeTimer);
            }, wave.lifeMs);
            timers.push(lifeTimer);

            btn.addEventListener("pointerdown", (e) => {
              e.preventDefault();
              if (resolved || finished || !ctx.isActive()) return;
              resolved = true;
              clearTimeout(lifeTimer);

              if (isGood) {
                caught += 1;
                btn.classList.add("caught");
                window.PlayGrow.Sound.playPop();
                ctx.burstAt(e.clientX, e.clientY, ["⭐", "✨", emoji]);
                addFloatText(xPct, yPct, "ナイス！+1", "good");
                updateScore();

                if (caught >= wave.goal) {
                  finished = true;
                  cleanup();
                  ctx.onCorrect(`やったね！ ${wave.goal}こ キャッチしたよ！`);
                }
              } else {
                btn.classList.add("oops");
                window.PlayGrow.Sound.playWrong();
                addFloatText(xPct, yPct, "ガマン！", "bad");
                if (ctx.difficulty === "normal" && caught > 0) {
                  caught -= 1;
                  updateScore();
                }
                ctx.setFeedback("おっと！ それは ガマンだよ！", "try");
              }

              const rmTimer = setTimeout(removeTarget, 160);
              timers.push(rmTimer);
            });

            arena.appendChild(btn);
            requestAnimationFrame(() => {
              if (!resolved) btn.classList.add("visible");
            });
          }
        }

        const nextTimer = setTimeout(spawnOne, wave.spawnMs);
        timers.push(nextTimer);
      }

      ctx.setVoicePrompt(wave.voice);

      // 最初のウェーブは少し待ってから出現開始
      const startTimer = setTimeout(spawnOne, 650);
      timers.push(startTimer);
    }
  };
})();

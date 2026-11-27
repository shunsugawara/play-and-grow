(function () {
  window.PlayGrow = window.PlayGrow || {};
  window.PlayGrow.Games = window.PlayGrow.Games || {};

  const FRUITS = [
    { emoji: "🍎", name: "りんご" },
    { emoji: "🍊", name: "みかん" },
    { emoji: "🍓", name: "いちご" },
    { emoji: "🍌", name: "ばなな" },
    { emoji: "🍇", name: "ぶどう" },
    { emoji: "🍑", name: "もも" }
  ];

  function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function buildChoices(answer, minVal, maxVal) {
    const set = new Set([answer]);
    const offsets = shuffle([-3, -2, -1, 1, 2, 3, 4, -4]);
    for (const diff of offsets) {
      if (set.size >= 4) break;
      const cand = answer + diff;
      if (cand >= minVal && cand <= maxVal) {
        set.add(cand);
      }
    }
    while (set.size < 4) {
      set.add(randInt(minVal, maxVal));
    }
    return shuffle(Array.from(set));
  }

  function generateQuestion(difficulty, roundIndex) {
    const fruit = pick(FRUITS);

    if (difficulty === "easy") {
      // ラウンド0〜2: 数えよう（1〜9）
      if (roundIndex <= 2) {
        const count = roundIndex === 0 ? randInt(2, 5) : randInt(4, 9);
        return {
          type: "count",
          fruit,
          count,
          answer: count,
          prompt: `${fruit.name}は いくつ あるかな？`,
          voice: `${fruit.name}は、いくつ あるかな？ タップして かぞえてみよう！`,
          hint: `フルーツを 1つずつ タップすると かぞえられるよ！`,
          choices: buildChoices(count, 1, 10)
        };
      }
      // ラウンド3: あと いくつで 5 に なる？
      if (roundIndex === 3) {
        const current = randInt(1, 4);
        const answer = 5 - current;
        return {
          type: "make5",
          fruit,
          current,
          target: 5,
          answer,
          prompt: `あと いくつで 5 に なるかな？`,
          voice: `${fruit.name}が ${current}こ あるよ。あと いくつで 5 に なるかな？`,
          hint: `「？」の マスを かぞえてみてね！`,
          choices: buildChoices(answer, 1, 5)
        };
      }
      // ラウンド4: あわせて いくつ？（合計3〜8）
      const a = randInt(1, 4);
      const b = randInt(1, 4);
      const fruit2 = pick(FRUITS.filter((f) => f.emoji !== fruit.emoji));
      return {
        type: "addVisual",
        fruit,
        fruit2,
        a,
        b,
        answer: a + b,
        prompt: `ぜんぶで いくつ あるかな？`,
        voice: `${fruit.name} ${a}こと、${fruit2.name} ${b}こ。ぜんぶで いくつ かな？`,
        hint: `ぜんぶ タップして かぞえてみよう！`,
        choices: buildChoices(a + b, 2, 10)
      };
    }

    // ふつう（小学1年生レベル）
    // ラウンド0〜1: 10をつくろう（補数）
    if (roundIndex <= 1) {
      const current = randInt(2, 8);
      const answer = 10 - current;
      return {
        type: "make10",
        fruit,
        current,
        target: 10,
        answer,
        prompt: `あわせて 10 に しよう！`,
        voice: `${current} たす なに で、10 に なるかな？`,
        hint: `あいている「？」の マスを かぞえてみてね！`,
        choices: buildChoices(answer, 1, 9)
      };
    }
    // ラウンド2〜3: たしざん（くり上がり含む）
    if (roundIndex <= 3) {
      const a = roundIndex === 2 ? randInt(3, 7) : randInt(6, 9);
      const b = roundIndex === 2 ? randInt(2, 5) : randInt(4, 8);
      const answer = a + b;
      return {
        type: "addEq",
        fruit,
        a,
        b,
        answer,
        prompt: `たしざんに チャレンジ！`,
        voice: `${a} たす ${b} は、いくつ かな？`,
        hint: `10の まとまりを つくると わかりやすいよ！`,
        choices: buildChoices(answer, Math.max(2, answer - 4), Math.min(20, answer + 4))
      };
    }
    // ラウンド4: ひきざん（くり下がり含む）
    const total = randInt(9, 14);
    const sub = randInt(3, Math.min(7, total - 2));
    const answer = total - sub;
    return {
      type: "subEq",
      fruit,
      total,
      sub,
      answer,
      prompt: `ひきざんに チャレンジ！`,
      voice: `${total} ひく ${sub} は、いくつ かな？`,
      hint: `バツが ついていない フルーツを かぞえてみよう！`,
      choices: buildChoices(answer, 1, 12)
    };
  }

  function renderCountCells(container, items) {
    let counted = 0;
    const frame = document.createElement("div");
    frame.className = "ten-frame";

    items.forEach((emoji) => {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "ten-cell interactive";
      cell.textContent = emoji;

      cell.addEventListener("click", () => {
        if (cell.classList.contains("counted")) return;
        counted += 1;
        cell.classList.add("counted");
        const tag = document.createElement("span");
        tag.className = "count-tag";
        tag.textContent = String(counted);
        cell.appendChild(tag);
        window.PlayGrow.Sound.playTap();
        window.PlayGrow.Sound.speak(String(counted));
      });

      frame.appendChild(cell);
    });

    container.appendChild(frame);
  }

  function renderVisual(visualBox, q) {
    if (q.type === "count") {
      const items = Array(q.count).fill(q.fruit.emoji);
      renderCountCells(visualBox, items);
      const hint = document.createElement("p");
      hint.className = "game-subhint";
      hint.textContent = "👆 タップすると いっしょに かぞえられるよ！";
      visualBox.appendChild(hint);
      return;
    }

    if (q.type === "addVisual") {
      const items = [
        ...Array(q.a).fill(q.fruit.emoji),
        ...Array(q.b).fill(q.fruit2.emoji)
      ];
      renderCountCells(visualBox, items);
      const eq = document.createElement("div");
      eq.className = "math-equation";
      eq.innerHTML = `<span>${q.a}</span><span>＋</span><span>${q.b}</span><span>＝</span><span class="eq-blank">？</span>`;
      visualBox.appendChild(eq);
      return;
    }

    if (q.type === "make5" || q.type === "make10") {
      const frame = document.createElement("div");
      frame.className = q.target === 5 ? "ten-frame single-row" : "ten-frame";
      for (let i = 0; i < q.target; i++) {
        const cell = document.createElement("div");
        if (i < q.current) {
          cell.className = "ten-cell";
          cell.textContent = q.fruit.emoji;
        } else {
          cell.className = "ten-cell missing";
          cell.textContent = "？";
        }
        frame.appendChild(cell);
      }
      visualBox.appendChild(frame);

      const eq = document.createElement("div");
      eq.className = "math-equation";
      eq.innerHTML = `<span>${q.current}</span><span>＋</span><span class="eq-blank">？</span><span>＝</span><span>${q.target}</span>`;
      visualBox.appendChild(eq);
      return;
    }

    if (q.type === "addEq") {
      const eq = document.createElement("div");
      eq.className = "math-equation";
      eq.innerHTML = `<span>${q.a}</span><span>＋</span><span>${q.b}</span><span>＝</span><span class="eq-blank">？</span>`;
      visualBox.appendChild(eq);

      // 視覚的サポート（10のまとまりが見えやすい5列グリッド）
      const frame = document.createElement("div");
      frame.className = "ten-frame";
      for (let i = 0; i < q.a; i++) {
        const c = document.createElement("div");
        c.className = "ten-cell";
        c.textContent = q.fruit.emoji;
        frame.appendChild(c);
      }
      for (let i = 0; i < q.b; i++) {
        const c = document.createElement("div");
        c.className = "ten-cell";
        c.style.background = "#e0f2fe";
        c.style.borderColor = "#7dd3fc";
        c.textContent = q.fruit.emoji;
        frame.appendChild(c);
      }
      visualBox.appendChild(frame);
      return;
    }

    if (q.type === "subEq") {
      const eq = document.createElement("div");
      eq.className = "math-equation";
      eq.innerHTML = `<span>${q.total}</span><span>−</span><span>${q.sub}</span><span>＝</span><span class="eq-blank">？</span>`;
      visualBox.appendChild(eq);

      const frame = document.createElement("div");
      frame.className = "ten-frame";
      for (let i = 0; i < q.total; i++) {
        const c = document.createElement("div");
        c.className = i >= q.total - q.sub ? "ten-cell crossed" : "ten-cell";
        c.textContent = q.fruit.emoji;
        frame.appendChild(c);
      }
      visualBox.appendChild(frame);
    }
  }

  window.PlayGrow.Games.math = {
    id: "math",
    totalRounds: 5,
    renderRound(ctx) {
      const q = generateQuestion(ctx.difficulty, ctx.roundIndex);
      let solved = false;

      const stage = ctx.stage;
      stage.innerHTML = "";

      const promptEl = document.createElement("h2");
      promptEl.className = "game-prompt";
      promptEl.textContent = q.prompt;
      stage.appendChild(promptEl);

      const visualBox = document.createElement("div");
      visualBox.className = "math-visual-box";
      renderVisual(visualBox, q);
      stage.appendChild(visualBox);

      const choiceGrid = document.createElement("div");
      choiceGrid.className = "choice-grid";

      q.choices.forEach((num, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `choice-btn balloon-btn balloon-c${idx % 4}`;
        btn.textContent = String(num);

        btn.addEventListener("click", (e) => {
          if (solved || !ctx.isActive()) return;
          if (num === q.answer) {
            solved = true;
            btn.classList.add("correct");
            window.PlayGrow.Sound.playPop();
            ctx.burstAt(e.clientX, e.clientY, ["🎈", "✨", "⭐"]);
            const blank = visualBox.querySelector(".eq-blank");
            if (blank) blank.textContent = String(q.answer);
            ctx.onCorrect(`パーン！ せいかい！ ${q.answer} だね！`);
          } else {
            btn.classList.remove("wrong");
            void btn.offsetWidth;
            btn.classList.add("wrong");
            ctx.onWrong(`おしい！ ${q.hint}`);
          }
        });

        choiceGrid.appendChild(btn);
      });

      stage.appendChild(choiceGrid);
      ctx.setVoicePrompt(q.voice);
    }
  };
})();

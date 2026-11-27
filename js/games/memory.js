(function () {
  window.PlayGrow = window.PlayGrow || {};
  window.PlayGrow.Games = window.PlayGrow.Games || {};

  const PADS = [
    { id: 0, emoji: "🐶", name: "いぬ", color: "#fee2e2", freq: 523.25 },
    { id: 1, emoji: "🐱", name: "ねこ", color: "#fef9c3", freq: 587.33 },
    { id: 2, emoji: "🐰", name: "うさぎ", color: "#dcfce7", freq: 659.25 },
    { id: 3, emoji: "🐻", name: "くま", color: "#dbeafe", freq: 783.99 },
    { id: 4, emoji: "🐼", name: "ぱんだ", color: "#f3e8ff", freq: 880.0 },
    { id: 5, emoji: "🐸", name: "かえる", color: "#ffedd5", freq: 1046.5 }
  ];

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function generateSequence(padCount, length) {
    const seq = [];
    for (let i = 0; i < length; i++) {
      let next = Math.floor(Math.random() * padCount);
      // 3回連続同じにならないようにする
      if (i >= 2 && seq[i - 1] === next && seq[i - 2] === next) {
        next = (next + 1) % padCount;
      }
      seq.push(next);
    }
    return seq;
  }

  window.PlayGrow.Games.memory = {
    id: "memory",
    totalRounds: 4,
    renderRound(ctx) {
      const isEasy = ctx.difficulty === "easy";
      const padCount = isEasy ? 4 : 6;
      const lengths = isEasy ? [2, 3, 3, 4] : [3, 4, 5, 6];
      const seqLen = lengths[ctx.roundIndex] || 3;
      const litMs = isEasy ? 560 : 440;
      const gapMs = isEasy ? 240 : 180;

      const sequence = generateSequence(padCount, seqLen);
      let inputIndex = 0;
      let playing = true;
      let solved = false;

      const stage = ctx.stage;
      stage.innerHTML = "";

      const promptEl = document.createElement("h2");
      promptEl.className = "game-prompt";
      promptEl.textContent = "ひかった じゅんばんを おぼえよう！";
      stage.appendChild(promptEl);

      const statusPill = document.createElement("div");
      statusPill.className = "memory-status-pill";
      statusPill.textContent = "👀 よく みてね…";
      stage.appendChild(statusPill);

      const stepsEl = document.createElement("div");
      stepsEl.className = "memory-steps";
      const stepDots = [];
      for (let i = 0; i < seqLen; i++) {
        const dot = document.createElement("span");
        dot.className = "memory-step-dot";
        stepsEl.appendChild(dot);
        stepDots.push(dot);
      }
      stage.appendChild(stepsEl);

      const board = document.createElement("div");
      board.className = `memory-board ${isEasy ? "cols-2" : "cols-3"}`;
      const padElements = [];

      for (let i = 0; i < padCount; i++) {
        const pad = PADS[i];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "memory-pad";
        btn.style.backgroundColor = pad.color;
        btn.disabled = true;
        btn.innerHTML = `
          <span class="pad-emoji">${pad.emoji}</span>
          <span class="pad-label">${pad.name}</span>
        `;

        btn.addEventListener("click", (e) => handlePadTap(i, e));
        board.appendChild(btn);
        padElements.push(btn);
      }
      stage.appendChild(board);

      function setPadsEnabled(enabled) {
        padElements.forEach((el) => {
          el.disabled = !enabled;
        });
      }

      function updateStepDots(count) {
        stepDots.forEach((dot, idx) => {
          dot.classList.toggle("done", idx < count);
        });
      }

      async function flashPad(padIndex, duration) {
        const el = padElements[padIndex];
        const pad = PADS[padIndex];
        if (!el) return;
        el.classList.add("lit");
        window.PlayGrow.Sound.playNote(pad.freq, (duration || 320) / 1000);
        await sleep(duration || 320);
        el.classList.remove("lit");
      }

      async function playSequence() {
        if (!ctx.isActive() || solved) return;
        playing = true;
        inputIndex = 0;
        updateStepDots(0);
        setPadsEnabled(false);
        statusPill.textContent = "👀 よく みてね…";

        await sleep(550);
        for (let i = 0; i < sequence.length; i++) {
          if (!ctx.isActive() || solved) return;
          await flashPad(sequence[i], litMs);
          await sleep(gapMs);
        }

        if (!ctx.isActive() || solved) return;
        playing = false;
        setPadsEnabled(true);
        statusPill.textContent = "👆 おなじ じゅんばんで タップしてね！";
      }

      async function handlePadTap(padIndex, e) {
        if (playing || solved || !ctx.isActive()) return;

        // 押した反応をすぐに出す
        flashPad(padIndex, 220);

        if (sequence[inputIndex] === padIndex) {
          inputIndex += 1;
          updateStepDots(inputIndex);
          if (e) {
            ctx.burstAt(e.clientX, e.clientY, ["🎵", "💧", "✨"]);
          }

          if (inputIndex === sequence.length) {
            solved = true;
            setPadsEnabled(false);
            statusPill.textContent = "🐬 ナイス ジャンプ！ ばっちり！";
            await sleep(260);
            if (ctx.isActive()) {
              ctx.onCorrect("すごい！ ぜんぶ あたりだよ！");
            }
          }
        } else {
          playing = true;
          setPadsEnabled(false);
          ctx.onWrong("おしい！ もういちど みてみよう！");
          await sleep(1100);
          if (ctx.isActive() && !solved) {
            ctx.setFeedback("", "");
            playSequence();
          }
        }
      }

      // 「🔊 きく」ボタン押下時にお手本を再再生できるようにフックを登録
      ctx.setCustomReplay(() => {
        if (!playing && !solved) {
          playSequence();
        }
      });

      if (ctx.roundIndex === 0) {
        ctx.setVoicePrompt("よく みて おぼえてね！");
        setTimeout(() => {
          playSequence();
        }, 1250);
      } else {
        ctx.setVoicePromptSilent("よく みて おぼえてね！");
        playSequence();
      }
    }
  };
})();

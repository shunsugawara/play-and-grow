(function () {
  window.PlayGrow = window.PlayGrow || {};
  window.PlayGrow.Games = window.PlayGrow.Games || {};

  const WORDS_EASY = [
    { word: "いぬ", emoji: "🐶", dummies: ["め", "あ"] },
    { word: "ねこ", emoji: "🐱", dummies: ["さ", "た"] },
    { word: "くま", emoji: "🐻", dummies: ["み", "の"] },
    { word: "かめ", emoji: "🐢", dummies: ["ぬ", "り"] },
    { word: "さる", emoji: "🐵", dummies: ["ろ", "ち"] },
    { word: "とり", emoji: "🐦", dummies: ["い", "け"] },
    { word: "かに", emoji: "🦀", dummies: ["こ", "す"] },
    { word: "わに", emoji: "🐊", dummies: ["ね", "れ"] },
    { word: "もも", emoji: "🍑", dummies: ["ま", "し"] },
    { word: "くり", emoji: "🌰", dummies: ["へ", "そ"] },
    { word: "ほし", emoji: "⭐", dummies: ["ま", "つ"] },
    { word: "つき", emoji: "🌙", dummies: ["さ", "く"] },
    { word: "はな", emoji: "🌸", dummies: ["ほ", "に"] },
    { word: "かさ", emoji: "☂️", dummies: ["き", "た"] },
    { word: "くつ", emoji: "👟", dummies: ["う", "て"] },
    { word: "りんご", emoji: "🍎", dummies: ["る"] },
    { word: "すいか", emoji: "🍉", dummies: ["き"] },
    { word: "とまと", emoji: "🍅", dummies: ["な"] },
    { word: "いちご", emoji: "🍓", dummies: ["ち"] },
    { word: "くるま", emoji: "🚗", dummies: ["み"] }
  ];

  const WORDS_NORMAL = [
    { word: "ぱんだ", emoji: "🐼", dummies: ["ば", "た"] },
    { word: "きりん", emoji: "🦒", dummies: ["ぎ", "る"] },
    { word: "うさぎ", emoji: "🐰", dummies: ["き", "さ"] },
    { word: "きつね", emoji: "🦊", dummies: ["ぬ", "て"] },
    { word: "いるか", emoji: "🐬", dummies: ["り", "が"] },
    { word: "くじら", emoji: "🐳", dummies: ["し", "り"] },
    { word: "ごりら", emoji: "🦍", dummies: ["こ", "る"] },
    { word: "ばなな", emoji: "🍌", dummies: ["ぱ", "ぬ"] },
    { word: "ぶどう", emoji: "🍇", dummies: ["ぷ", "と"] },
    { word: "けーき", emoji: "🍰", dummies: ["げ", "ぎ"] },
    { word: "ぷりん", emoji: "🍮", dummies: ["ぶ", "る"] },
    { word: "でんしゃ", emoji: "🚃", dummies: ["て", "し"] },
    { word: "ひこうき", emoji: "✈️", dummies: ["ぴ", "く"] },
    { word: "ろけっと", emoji: "🚀", dummies: ["る", "ど"] },
    { word: "にんじん", emoji: "🥕", dummies: ["し", "み"] },
    { word: "おにぎり", emoji: "🍙", dummies: ["き", "る"] },
    { word: "どーなつ", emoji: "🍩", dummies: ["と", "す"] },
    { word: "らいおん", emoji: "🦁", dummies: ["る", "あ"] },
    { word: "ぺんぎん", emoji: "🐧", dummies: ["べ", "き"] },
    { word: "たいよう", emoji: "☀️", dummies: ["だ", "ゆ"] },
    { word: "ちきゅう", emoji: "🌍", dummies: ["じ", "よ"] },
    { word: "めがね", emoji: "👓", dummies: ["ぬ", "か"] },
    { word: "とけい", emoji: "⏰", dummies: ["ど", "げ"] },
    { word: "ぴあの", emoji: "🎹", dummies: ["び", "め"] }
  ];

  // 小文字（ゃゅょっ）は直前の文字と1ブロックではなく、1文字ずつ並べるか？
  // 小1では「で・ん・し・ゃ」のように1文字ずつ並べる方がひらがな構成が明確になるため1文字単位にする。
  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  let sessionDeck = [];

  function prepareDeck(difficulty) {
    const source = difficulty === "easy" ? WORDS_EASY : WORDS_NORMAL;
    sessionDeck = shuffle(source);
  }

  window.PlayGrow.Games.word = {
    id: "word",
    totalRounds: 5,
    onStart(difficulty) {
      prepareDeck(difficulty);
    },
    renderRound(ctx) {
      if (!sessionDeck.length || ctx.roundIndex === 0) {
        prepareDeck(ctx.difficulty);
      }
      const item = sessionDeck[ctx.roundIndex % sessionDeck.length];
      const chars = Array.from(item.word);
      const dummyCount = ctx.difficulty === "easy" ? (chars.length <= 2 ? 1 : 0) : 2;
      const poolChars = chars.concat(item.dummies.slice(0, dummyCount));

      // 元の順番と全く同じにならないようにシャッフル（2文字以上で工夫）
      let tileData = shuffle(poolChars.map((ch, idx) => ({ id: idx, ch })));
      if (tileData.slice(0, chars.length).map((t) => t.ch).join("") === item.word) {
        tileData = tileData.reverse();
      }

      const selected = []; // tileData items in order
      let solved = false;
      let checking = false;
      const SILENT_SINGLE_CHARS = new Set(["ー", "っ", "ゃ", "ゅ", "ょ"]);

      const stage = ctx.stage;
      stage.innerHTML = "";

      const promptEl = document.createElement("h2");
      promptEl.className = "game-prompt";
      promptEl.textContent = "もじを ならべて ことばを つくろう！";
      stage.appendChild(promptEl);

      // 絵カード（タップで読み上げ）
      const picBtn = document.createElement("button");
      picBtn.type = "button";
      picBtn.className = "word-picture-card";
      picBtn.innerHTML = `
        <span class="word-picture-emoji">${item.emoji}</span>
        <span class="word-picture-hint">🔊 タップして ことばを きく</span>
      `;
      picBtn.addEventListener("click", () => {
        window.PlayGrow.Sound.playTap();
        window.PlayGrow.Sound.speak(item.word);
      });
      stage.appendChild(picBtn);

      // スロット
      const slotsEl = document.createElement("div");
      slotsEl.className = "word-slots";
      stage.appendChild(slotsEl);

      // ひらがなタイル
      const tilesEl = document.createElement("div");
      tilesEl.className = "word-tiles";
      stage.appendChild(tilesEl);

      // アクションボタン（1もじもどす・ヒント）
      const actionsEl = document.createElement("div");
      actionsEl.className = "word-actions";

      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "small-action-btn";
      undoBtn.textContent = "↩ 1もじ けす";

      const hintBtn = document.createElement("button");
      hintBtn.type = "button";
      hintBtn.className = "small-action-btn";
      hintBtn.textContent = "💡 ヒント";

      actionsEl.appendChild(undoBtn);
      actionsEl.appendChild(hintBtn);
      stage.appendChild(actionsEl);

      function renderSlotsAndTiles() {
        slotsEl.innerHTML = "";
        for (let i = 0; i < chars.length; i++) {
          const slot = document.createElement("button");
          slot.type = "button";
          slot.className = "word-slot";
          if (selected[i]) {
            slot.classList.add("filled");
            if (solved) slot.classList.add("correct");
            slot.textContent = selected[i].ch;
            slot.addEventListener("click", () => {
              if (solved || checking) return;
              selected.splice(i, 1);
              window.PlayGrow.Sound.playTap();
              renderSlotsAndTiles();
            });
          } else {
            slot.textContent = "";
          }
          slotsEl.appendChild(slot);
        }

        const usedIds = new Set(selected.map((s) => s.id));
        tilesEl.innerHTML = "";
        tileData.forEach((tile) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "word-tile";
          if (usedIds.has(tile.id)) btn.classList.add("used");
          btn.textContent = tile.ch;

          btn.addEventListener("click", (e) => {
            if (solved || checking || !ctx.isActive()) return;
            if (selected.length >= chars.length) return;
            selected.push(tile);
            window.PlayGrow.Sound.playPop();
            ctx.burstAt(e.clientX, e.clientY, ["✨", "🍀"]);
            if (!SILENT_SINGLE_CHARS.has(tile.ch)) {
              window.PlayGrow.Sound.speak(tile.ch);
            }
            renderSlotsAndTiles();

            if (selected.length === chars.length) {
              checkAnswer();
            }
          });
          tilesEl.appendChild(btn);
        });
      }

      function checkAnswer() {
        const built = selected.map((s) => s.ch).join("");
        if (built === item.word) {
          solved = true;
          picBtn.classList.add("cheer");
          const rect = picBtn.getBoundingClientRect();
          ctx.burstAt(rect.left + rect.width / 2, rect.top + rect.height / 2, ["✨", "🌟", item.emoji]);
          renderSlotsAndTiles();
          ctx.onCorrect(`まほう せいこう！「${item.word}」が できたね！`, item.word);
        } else {
          checking = true;
          ctx.onWrong(`おしい！ もういちど ならべてみよう！`);
          setTimeout(() => {
            checking = false;
            if (!ctx.isActive() || solved) return;
            selected.length = 0;
            renderSlotsAndTiles();
          }, 750);
        }
      }

      undoBtn.addEventListener("click", () => {
        if (solved || checking || selected.length === 0) return;
        selected.pop();
        window.PlayGrow.Sound.playTap();
        renderSlotsAndTiles();
      });

      hintBtn.addEventListener("click", () => {
        if (solved || checking) return;
        const nextIdx = selected.length < chars.length ? selected.length : 0;
        const hintChar = chars[nextIdx];
        ctx.setFeedback(`💡 ${nextIdx + 1}ばんめの もじは「${hintChar}」だよ！`, "try");
        window.PlayGrow.Sound.speak(`${nextIdx + 1}ばんめの もじは、${hintChar}、だよ`);
      });

      renderSlotsAndTiles();
      ctx.setVoicePrompt(`これは なあに？「${item.word}」の もじを ならべてみよう！`);
    }
  };
})();

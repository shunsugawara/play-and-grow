(function () {
  window.PlayGrow = window.PlayGrow || {};
  window.PlayGrow.Games = window.PlayGrow.Games || {};

  const EMOJI_SETS = [
    ["🍎", "🍌", "🍇", "🍓"],
    ["🐶", "🐱", "🐰", "🐻"],
    ["🚗", "🚌", "✈️", "🚂"],
    ["⭐", "🌙", "☀️", "☁️"],
    ["🌸", "🌻", "🍀", "🍄"]
  ];

  const SHAPES = [
    { id: "circle", name: "まる" },
    { id: "triangle", name: "さんかく" },
    { id: "square", name: "しかく" },
    { id: "star", name: "ほし" }
  ];

  const COLORS = [
    { id: "red", hex: "#ef4444", name: "あか" },
    { id: "blue", hex: "#3b82f6", name: "あお" },
    { id: "yellow", hex: "#f59e0b", name: "きいろ" },
    { id: "green", hex: "#10b981", name: "みどり" }
  ];

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function shapeSVG(shapeId, colorHex) {
    let inner = "";
    if (shapeId === "circle") {
      inner = `<circle cx="50" cy="50" r="36" fill="${colorHex}" />`;
    } else if (shapeId === "square") {
      inner = `<rect x="16" y="16" width="68" height="68" rx="14" fill="${colorHex}" />`;
    } else if (shapeId === "triangle") {
      inner = `<polygon points="50,12 88,84 12,84" fill="${colorHex}" stroke="${colorHex}" stroke-width="6" stroke-linejoin="round" />`;
    } else {
      inner = `<polygon points="50,10 61,36 90,38 68,57 75,86 50,70 25,86 32,57 10,38 39,36" fill="${colorHex}" stroke="${colorHex}" stroke-width="4" stroke-linejoin="round" />`;
    }
    return `<span class="shape-token"><svg viewBox="0 0 100 100" aria-hidden="true">${inner}</svg></span>`;
  }

  function tokenEquals(a, b) {
    if (a.kind !== b.kind) return false;
    if (a.kind === "emoji") return a.emoji === b.emoji;
    return a.shape.id === b.shape.id && a.color.id === b.color.id;
  }

  function renderToken(el, token) {
    if (token.kind === "emoji") {
      el.textContent = token.emoji;
    } else {
      el.innerHTML = shapeSVG(token.shape.id, token.color.hex);
      el.setAttribute("aria-label", `${token.color.name}の ${token.shape.name}`);
    }
  }

  function buildEasyQuestion(roundIndex) {
    const emojis = shuffle(pick(EMOJI_SETS));
    const A = { kind: "emoji", emoji: emojis[0] };
    const B = { kind: "emoji", emoji: emojis[1] };
    const C = { kind: "emoji", emoji: emojis[2] };
    const D = { kind: "emoji", emoji: emojis[3] };

    let sequence;
    let answer;
    let hint;

    if (roundIndex <= 1) {
      // ABABAB -> A or B
      sequence = [A, B, A, B, A];
      answer = B;
      hint = "こうごに ならんでいるよ！ 1つ まえを みてみよう！";
    } else if (roundIndex === 2) {
      // AAB AAB
      sequence = [A, A, B, A, A];
      answer = B;
      hint = "おなじものが 2こ つづいた つぎは なにかな？";
    } else if (roundIndex === 3) {
      // ABB ABB
      sequence = [A, B, B, A, B];
      answer = B;
      hint = "3こずつの まとまりで みてみよう！";
    } else {
      // ABC ABC
      sequence = [A, B, C, A, B];
      answer = C;
      hint = "3しゅるいが じゅんばんに ならんでいるよ！";
    }

    const choices = shuffle([A, B, C, D]);
    return {
      mode: "sequence",
      sequence,
      answer,
      choices,
      prompt: "「？」に はいるのは どれかな？",
      voice: "ならびかたの きそくを みつけて、はてなに はいるものを えらんでね！",
      hint
    };
  }

  function buildNormalQuestion(roundIndex) {
    // ラウンド0〜1: 図形または絵文字の高度シーケンス
    if (roundIndex === 0) {
      const shapes = shuffle(SHAPES);
      const colors = shuffle(COLORS);
      const A = { kind: "shape", shape: shapes[0], color: colors[0] };
      const B = { kind: "shape", shape: shapes[1], color: colors[1] };
      const C = { kind: "shape", shape: shapes[2], color: colors[2] };
      const D = { kind: "shape", shape: shapes[3], color: colors[3] };
      return {
        mode: "sequence",
        sequence: [A, B, C, A, B],
        answer: C,
        choices: shuffle([A, B, C, D]),
        prompt: "「？」に はいる かたちは どれかな？",
        voice: "3つの じゅんばんを よく みて、つぎの かたちを えらんでね！",
        hint: "3こずつの くりかえしに なっているよ！"
      };
    }

    if (roundIndex === 1) {
      const emojis = shuffle(pick(EMOJI_SETS));
      const A = { kind: "emoji", emoji: emojis[0] };
      const B = { kind: "emoji", emoji: emojis[1] };
      const C = { kind: "emoji", emoji: emojis[2] };
      const D = { kind: "emoji", emoji: emojis[3] };
      // AABBAA -> B
      return {
        mode: "sequence",
        sequence: [A, A, B, B, A, A],
        answer: B,
        choices: shuffle([A, B, C, D]),
        prompt: "きそくを みつけてね！「？」は どれ？",
        voice: "2こずつ ならんでいるよ。はてなに はいるのは どれかな？",
        hint: "2こずつ おなじものが つづいているよ！"
      };
    }

    // ラウンド2〜3: 2x2 色×形マトリックス推理
    if (roundIndex <= 3) {
      const shapes = shuffle(SHAPES);
      const colors = shuffle(COLORS);
      const s0 = shapes[0];
      const s1 = shapes[1];
      const c0 = colors[0];
      const c1 = colors[1];

      // 行が形、列が色
      const cells = [
        { kind: "shape", shape: s0, color: c0 },
        { kind: "shape", shape: s0, color: c1 },
        { kind: "shape", shape: s1, color: c0 },
        null // 答え: s1, c1
      ];
      const answer = { kind: "shape", shape: s1, color: c1 };
      const distractors = [
        { kind: "shape", shape: s0, color: c1 },
        { kind: "shape", shape: s1, color: c0 },
        { kind: "shape", shape: shapes[2], color: c1 }
      ];

      return {
        mode: "matrix",
        gridSize: 2,
        cells,
        answer,
        choices: shuffle([answer, ...distractors]),
        prompt: "たてと よこの ルールを みつけよう！",
        voice: "よこは おなじ かたち、たては おなじ いろだよ。はてなに はいるのは どれかな？",
        hint: "よこの かたちと、たての いろを あわせてみてね！"
      };
    }

    // ラウンド4: 3x3 マトリックス推理（色×形）
    const shapes = shuffle(SHAPES).slice(0, 3);
    const colors = shuffle(COLORS).slice(0, 3);
    const cells = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if (r === 2 && c === 2) {
          cells.push(null);
        } else {
          cells.push({ kind: "shape", shape: shapes[r], color: colors[c] });
        }
      }
    }
    const answer = { kind: "shape", shape: shapes[2], color: colors[2] };
    const distractors = [
      { kind: "shape", shape: shapes[2], color: colors[0] },
      { kind: "shape", shape: shapes[1], color: colors[2] },
      { kind: "shape", shape: shapes[0], color: colors[2] }
    ];

    return {
      mode: "matrix",
      gridSize: 3,
      cells,
      answer,
      choices: shuffle([answer, ...distractors]),
      prompt: "さいごの チャレンジ！「？」は どれ？",
      voice: "さいごの チャレンジ！ たての いろと、よこの かたちの ルールを みつけよう！",
      hint: "いちばん したの ぎょうの かたちと、みぎの れつの いろを みてね！"
    };
  }

  window.PlayGrow.Games.logic = {
    id: "logic",
    totalRounds: 5,
    renderRound(ctx) {
      const q = ctx.difficulty === "easy"
        ? buildEasyQuestion(ctx.roundIndex)
        : buildNormalQuestion(ctx.roundIndex);
      let solved = false;

      const stage = ctx.stage;
      stage.innerHTML = "";

      // ボスバトルアリーナ演出（いたずらぐもボスにひらめきビーム！）
      const remainBefore = ctx.totalRounds - ctx.roundIndex;
      const bossArena = document.createElement("div");
      bossArena.className = "boss-arena";
      bossArena.innerHTML = `
        <div class="battle-fighter">
          <span class="fighter-emoji" id="hero-emoji">🌟</span>
          <span class="fighter-name">ぽぽ</span>
        </div>
        <div class="boss-hp-wrap">
          <div class="boss-hearts" id="boss-hearts"></div>
        </div>
        <div class="battle-fighter">
          <span class="fighter-emoji" id="boss-emoji">🌩️</span>
          <span class="fighter-name">いたずらぐも</span>
        </div>
        <div class="beam-line" id="beam-line"></div>
      `;
      stage.appendChild(bossArena);

      const heartsWrap = bossArena.querySelector("#boss-hearts");
      const bossEmojiEl = bossArena.querySelector("#boss-emoji");
      const beamLineEl = bossArena.querySelector("#beam-line");

      function renderHearts(remain) {
        heartsWrap.innerHTML = "";
        for (let i = 0; i < ctx.totalRounds; i++) {
          const span = document.createElement("span");
          span.className = i < remain ? "boss-heart" : "boss-heart lost";
          span.textContent = "💜";
          heartsWrap.appendChild(span);
        }
      }
      renderHearts(remainBefore);

      const promptEl = document.createElement("h2");
      promptEl.className = "game-prompt";
      promptEl.textContent = q.prompt;
      stage.appendChild(promptEl);

      let questionCellEl = null;

      if (q.mode === "sequence") {
        const seqWrap = document.createElement("div");
        seqWrap.className = "logic-sequence";

        q.sequence.forEach((tok) => {
          const cell = document.createElement("div");
          cell.className = "logic-cell";
          renderToken(cell, tok);
          seqWrap.appendChild(cell);
        });

        questionCellEl = document.createElement("div");
        questionCellEl.className = "logic-cell question";
        questionCellEl.textContent = "？";
        seqWrap.appendChild(questionCellEl);
        stage.appendChild(seqWrap);
      } else {
        const matWrap = document.createElement("div");
        matWrap.className = `logic-matrix grid-${q.gridSize}`;

        q.cells.forEach((tok) => {
          const cell = document.createElement("div");
          if (tok) {
            cell.className = "logic-cell";
            renderToken(cell, tok);
          } else {
            cell.className = "logic-cell question";
            cell.textContent = "？";
            questionCellEl = cell;
          }
          matWrap.appendChild(cell);
        });
        stage.appendChild(matWrap);
      }

      const choiceGrid = document.createElement("div");
      choiceGrid.className = "choice-grid";

      q.choices.forEach((tok) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "choice-btn";
        renderToken(btn, tok);

        btn.addEventListener("click", (e) => {
          if (solved || !ctx.isActive()) return;
          if (tokenEquals(tok, q.answer)) {
            solved = true;
            btn.classList.add("correct");
            window.PlayGrow.Sound.playBeam();
            beamLineEl.classList.add("fire");
            bossEmojiEl.classList.add("boss-hit");
            const remainAfter = remainBefore - 1;
            renderHearts(remainAfter);
            if (remainAfter === 0) {
              bossEmojiEl.textContent = "☁️😊";
            }
            const bossRect = bossEmojiEl.getBoundingClientRect();
            ctx.burstAt(bossRect.left + bossRect.width / 2, bossRect.top + bossRect.height / 2, ["⚡", "✨", "🌈"]);
            ctx.burstAt(e.clientX, e.clientY, ["✨", "⭐"]);
            if (questionCellEl) {
              questionCellEl.classList.remove("question");
              questionCellEl.innerHTML = "";
              renderToken(questionCellEl, q.answer);
            }
            ctx.onCorrect(remainAfter === 0 ? "ボスを たおしたよ！ だいしょうり！" : "ひらめき ビーム ヒット！");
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

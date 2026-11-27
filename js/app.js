(function () {
  const { Sound, Storage, Games } = window.PlayGrow;

  const GAME_DESCRIPTIONS = {
    easy: {
      math: "いくつ あるかな？ かぞえてみよう！",
      word: "ひらがなを ならべて ことばをつくろう！",
      memory: "4つの どうぶつ、ひかった じゅんばんを おぼえよう！",
      logic: "つぎは なにが くるかな？"
    },
    normal: {
      math: "10をつくろう！ たしざん・ひきざんに チャレンジ！",
      word: "ちょっぴり むずかしい ことばを つくろう！",
      memory: "6つの どうぶつ！ ながい じゅんばんに チャレンジ！",
      logic: "かたちと いろの ルールを みつけよう！"
    }
  };

  let state = Storage.load();
  let currentGameId = null;
  let currentRound = 0;
  let sessionId = 0;
  let currentVoicePrompt = "";
  let customReplayFn = null;
  let lastRewardSticker = null;

  // DOM要素
  const screens = {
    home: document.getElementById("screen-home"),
    game: document.getElementById("screen-game"),
    result: document.getElementById("screen-result"),
    stickers: document.getElementById("screen-stickers")
  };

  const headerStarsEl = document.getElementById("header-stars");
  const soundToggleBtn = document.getElementById("btn-sound-toggle");
  const diffBtns = document.querySelectorAll(".diff-btn");
  const gameCards = document.querySelectorAll(".game-card");

  const gameModePill = document.getElementById("game-mode-pill");
  const gameProgressEl = document.getElementById("game-progress");
  const gameStageEl = document.getElementById("game-stage");
  const gameFeedbackEl = document.getElementById("game-feedback");
  const replayVoiceBtn = document.getElementById("btn-replay-voice");

  const resultSubtitleEl = document.getElementById("result-subtitle");
  const rewardLabelEl = document.getElementById("reward-label");
  const rewardStickerCard = document.getElementById("reward-sticker-card");
  const rewardStickerEmoji = document.getElementById("reward-sticker-emoji");
  const rewardStickerName = document.getElementById("reward-sticker-name");

  const stickersCountEl = document.getElementById("stickers-count");
  const stickersGridEl = document.getElementById("stickers-grid");

  const parentsModal = document.getElementById("modal-parents");
  const settingSoundInput = document.getElementById("setting-sound");
  const settingSpeechInput = document.getElementById("setting-speech");

  // ===== 紙吹雪アニメーション =====
  const confettiCanvas = document.getElementById("confetti-canvas");
  const confettiCtx = confettiCanvas.getContext("2d");
  let confettiPieces = [];
  let confettiRaf = null;

  function resizeCanvas() {
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;
  }

  function launchConfetti() {
    resizeCanvas();
    const colors = ["#fb7185", "#fbbf24", "#34d399", "#60a5fa", "#a78bfa", "#f472b6"];
    confettiPieces = [];
    for (let i = 0; i < 80; i++) {
      confettiPieces.push({
        x: Math.random() * confettiCanvas.width,
        y: -20 - Math.random() * 140,
        size: 8 + Math.random() * 8,
        color: colors[i % colors.length],
        vx: (Math.random() - 0.5) * 4,
        vy: 3 + Math.random() * 4.5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.2
      });
    }

    if (confettiRaf) cancelAnimationFrame(confettiRaf);
    const startTime = performance.now();

    function tick(now) {
      confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
      let alive = 0;

      for (const p of confettiPieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        if (p.y < confettiCanvas.height + 30) {
          alive += 1;
          confettiCtx.save();
          confettiCtx.translate(p.x, p.y);
          confettiCtx.rotate(p.rot);
          confettiCtx.fillStyle = p.color;
          confettiCtx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
          confettiCtx.restore();
        }
      }

      if (alive > 0 && now - startTime < 3500) {
        confettiRaf = requestAnimationFrame(tick);
      } else {
        confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        confettiRaf = null;
      }
    }

    confettiRaf = requestAnimationFrame(tick);
  }

  // ===== UI同期 =====
  function syncAudioSettings() {
    Sound.setMuted(state.muted);
    Sound.setSpeechEnabled(state.speechEnabled);
    soundToggleBtn.textContent = state.muted ? "🔇" : "🔊";
    soundToggleBtn.classList.toggle("is-muted", state.muted);
    settingSoundInput.checked = !state.muted;
    settingSpeechInput.checked = state.speechEnabled;
  }

  function syncHomeUI() {
    headerStarsEl.textContent = String(state.stars);

    diffBtns.forEach((btn) => {
      const isActive = btn.dataset.difficulty === state.difficulty;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
    });

    const descs = GAME_DESCRIPTIONS[state.difficulty];
    ["math", "word", "memory", "logic"].forEach((id) => {
      const descEl = document.getElementById(`desc-${id}`);
      const badgeEl = document.getElementById(`badge-${id}`);
      if (descEl) descEl.textContent = descs[id];
      if (badgeEl) {
        const clears = (state.clears[id] && state.clears[id][state.difficulty]) || 0;
        badgeEl.textContent = `⭐ ${clears}`;
      }
    });
  }

  function showScreen(name) {
    sessionId += 1;
    Sound.stopSpeech();

    Object.entries(screens).forEach(([key, el]) => {
      el.classList.toggle("active", key === name);
    });

    if (name === "home") {
      syncHomeUI();
    } else if (name === "stickers") {
      renderStickers();
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ===== ゲーム制御 =====
  function renderProgressDots(totalRounds, doneCount) {
    gameProgressEl.innerHTML = "";
    for (let i = 0; i < totalRounds; i++) {
      const dot = document.createElement("span");
      dot.className = "progress-dot";
      if (i < doneCount) {
        dot.classList.add("done");
        dot.textContent = "⭐";
      } else if (i === doneCount) {
        dot.classList.add("current");
        dot.textContent = String(i + 1);
      } else {
        dot.textContent = String(i + 1);
      }
      gameProgressEl.appendChild(dot);
    }
  }

  function setFeedback(text, type) {
    gameFeedbackEl.textContent = text || "";
    gameFeedbackEl.className = "game-feedback";
    if (type) gameFeedbackEl.classList.add(type);
  }

  function startGame(gameId) {
    const game = Games[gameId];
    if (!game) return;

    currentGameId = gameId;
    currentRound = 0;
    showScreen("game");

    gameModePill.textContent =
      state.difficulty === "easy" ? "🐣 やさしい" : "🚀 ふつう";

    if (typeof game.onStart === "function") {
      game.onStart(state.difficulty);
    }

    runRound();
  }

  function runRound() {
    const game = Games[currentGameId];
    if (!game) return;

    const mySession = sessionId;
    customReplayFn = null;
    currentVoicePrompt = "";
    setFeedback("", "");
    renderProgressDots(game.totalRounds, currentRound);

    const ctx = {
      stage: gameStageEl,
      difficulty: state.difficulty,
      roundIndex: currentRound,
      totalRounds: game.totalRounds,
      isActive: () => mySession === sessionId,
      setFeedback,
      setVoicePrompt: (text) => {
        currentVoicePrompt = text;
        Sound.speak(text);
      },
      setVoicePromptSilent: (text) => {
        currentVoicePrompt = text;
      },
      setCustomReplay: (fn) => {
        customReplayFn = fn;
      },
      onCorrect: (message, spokenExtra) => {
        if (mySession !== sessionId) return;
        Sound.playCorrect();
        setFeedback(`✨ ${message || "せいかい！"}`, "ok");
        renderProgressDots(game.totalRounds, currentRound + 1);

        if (spokenExtra) {
          setTimeout(() => {
            if (mySession === sessionId) Sound.speak(spokenExtra);
          }, 220);
        }

        setTimeout(() => {
          if (mySession !== sessionId) return;
          currentRound += 1;
          if (currentRound >= game.totalRounds) {
            finishGame();
          } else {
            runRound();
          }
        }, 1150);
      },
      onWrong: (hintText) => {
        if (mySession !== sessionId) return;
        Sound.playWrong();
        setFeedback(hintText || "おしい！ もういっかい やってみよう！", "try");
        if (hintText) {
          Sound.speak(hintText.replace(/[💡👆✨]/g, ""));
        }
      }
    };

    game.renderRound(ctx);
  }

  function finishGame() {
    const result = Storage.recordClear(currentGameId, state.difficulty);
    state = result.state;
    lastRewardSticker = result.sticker;
    headerStarsEl.textContent = String(state.stars);

    showScreen("result");
    Sound.playFanfare();
    launchConfetti();

    resultSubtitleEl.textContent = `ほしが ${state.stars}こ に なったよ！`;
    rewardLabelEl.textContent = result.isNew
      ? "✨ あたらしい シールを もらったよ！"
      : "🌟 シール ぜんぶ コンプリート！ きらきら ボーナス！";

    rewardStickerCard.style.backgroundColor = result.sticker.bg;
    rewardStickerEmoji.textContent = result.sticker.emoji;
    rewardStickerName.textContent = result.sticker.name;

    // アニメーション再トリガー
    rewardStickerCard.style.animation = "none";
    void rewardStickerCard.offsetWidth;
    rewardStickerCard.style.animation = "";

    setTimeout(() => {
      Sound.speak(`すごい！ ぜんぶ クリア！ ${result.sticker.name}の シールを もらったよ！`);
    }, 450);
  }

  // ===== シールずかん =====
  function renderStickers() {
    const unlockedSet = new Set(state.stickers);
    stickersCountEl.textContent = `${unlockedSet.size} / ${Storage.STICKERS.length}`;
    stickersGridEl.innerHTML = "";

    Storage.STICKERS.forEach((sticker) => {
      const unlocked = unlockedSet.has(sticker.id);
      const item = document.createElement("button");
      item.type = "button";
      item.className = `sticker-item ${unlocked ? "unlocked" : "locked"}`;
      if (unlocked) {
        item.style.backgroundColor = sticker.bg;
      }
      item.innerHTML = `
        <span class="sticker-item-emoji">${unlocked ? sticker.emoji : "❔"}</span>
        <span class="sticker-item-name">${unlocked ? sticker.name : "？？？"}</span>
      `;

      if (unlocked) {
        item.addEventListener("click", () => {
          Sound.playTap();
          Sound.speak(sticker.name);
          item.style.animation = "none";
          void item.offsetWidth;
          item.style.animation = "popBounce 0.35s ease";
        });
      }

      stickersGridEl.appendChild(item);
    });
  }

  // ===== モーダル =====
  function openParentsModal() {
    Sound.playTap();
    parentsModal.hidden = false;
  }

  function closeParentsModal() {
    parentsModal.hidden = true;
  }

  // ===== イベント登録 =====
  document.addEventListener("pointerdown", () => Sound.unlock(), { once: true });
  window.addEventListener("resize", resizeCanvas);

  document.getElementById("btn-logo").addEventListener("click", () => {
    Sound.playTap();
    showScreen("home");
  });

  document.getElementById("btn-stickers").addEventListener("click", () => {
    Sound.playTap();
    showScreen("stickers");
  });

  document.getElementById("btn-stickers-back").addEventListener("click", () => {
    Sound.playTap();
    showScreen("home");
  });

  soundToggleBtn.addEventListener("click", () => {
    state.muted = !state.muted;
    Storage.save(state);
    syncAudioSettings();
    if (!state.muted) Sound.playTap();
  });

  diffBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextDiff = btn.dataset.difficulty;
      if (state.difficulty === nextDiff) return;
      state.difficulty = nextDiff;
      Storage.save(state);
      Sound.playTap();
      syncHomeUI();
      Sound.speak(nextDiff === "easy" ? "やさしい モード" : "ふつう モード");
    });
  });

  gameCards.forEach((card) => {
    card.addEventListener("click", () => {
      Sound.playTap();
      startGame(card.dataset.game);
    });
  });

  document.getElementById("btn-back-home").addEventListener("click", () => {
    Sound.playTap();
    showScreen("home");
  });

  replayVoiceBtn.addEventListener("click", () => {
    Sound.playTap();
    if (typeof customReplayFn === "function") {
      customReplayFn();
    } else if (currentVoicePrompt) {
      Sound.speak(currentVoicePrompt);
    }
  });

  rewardStickerCard.addEventListener("click", () => {
    if (!lastRewardSticker) return;
    Sound.playTap();
    Sound.speak(lastRewardSticker.name);
  });

  document.getElementById("btn-play-again").addEventListener("click", () => {
    Sound.playTap();
    if (currentGameId) startGame(currentGameId);
  });

  document.getElementById("btn-result-stickers").addEventListener("click", () => {
    Sound.playTap();
    showScreen("stickers");
  });

  document.getElementById("btn-result-home").addEventListener("click", () => {
    Sound.playTap();
    showScreen("home");
  });

  // 保護者モーダル
  document.getElementById("btn-parents").addEventListener("click", openParentsModal);
  document.getElementById("btn-close-parents").addEventListener("click", closeParentsModal);
  parentsModal.addEventListener("click", (e) => {
    if (e.target === parentsModal) closeParentsModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !parentsModal.hidden) closeParentsModal();
  });

  settingSoundInput.addEventListener("change", () => {
    state.muted = !settingSoundInput.checked;
    Storage.save(state);
    syncAudioSettings();
  });

  settingSpeechInput.addEventListener("change", () => {
    state.speechEnabled = settingSpeechInput.checked;
    Storage.save(state);
    syncAudioSettings();
  });

  document.getElementById("btn-reset-data").addEventListener("click", () => {
    const ok = window.confirm("ほし や シールの きろくを すべて リセットしますか？");
    if (!ok) return;
    state = Storage.reset();
    syncAudioSettings();
    syncHomeUI();
    closeParentsModal();
    showScreen("home");
  });

  // 初期化
  resizeCanvas();
  syncAudioSettings();
  syncHomeUI();
})();

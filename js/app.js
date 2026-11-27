(function () {
  const { Sound, Storage, Story, Games } = window.PlayGrow;

  let state = Storage.load();
  let currentGameId = null;
  let currentRound = 0;
  let sessionId = 0;
  let currentVoicePrompt = "";
  let customReplayFn = null;
  let lastRewardSticker = null;
  let nextActionMode = "next"; // "next" | "ending"
  let nextChapterId = null;

  // DOM要素
  const screens = {
    home: document.getElementById("screen-home"),
    story: document.getElementById("screen-story"),
    game: document.getElementById("screen-game"),
    result: document.getElementById("screen-result"),
    ending: document.getElementById("screen-ending"),
    stickers: document.getElementById("screen-stickers")
  };

  const fxLayer = document.getElementById("fx-layer");
  const headerStarsEl = document.getElementById("header-stars");
  const soundToggleBtn = document.getElementById("btn-sound-toggle");
  const diffBtns = document.querySelectorAll(".diff-btn");

  const homeStoryMsgEl = document.getElementById("home-story-msg");
  const shardTrayEl = document.getElementById("shard-tray");
  const watchEndingBtn = document.getElementById("btn-watch-ending");
  const adventureMapEl = document.getElementById("adventure-map");

  const storyChapterPill = document.getElementById("story-chapter-pill");
  const storySpeakerEmoji = document.getElementById("story-speaker-emoji");
  const storySceneIcon = document.getElementById("story-scene-icon");
  const storyTitleEl = document.getElementById("story-title");
  const storySpeakerName = document.getElementById("story-speaker-name");
  const storyIntroText = document.getElementById("story-intro-text");

  const gameModePill = document.getElementById("game-mode-pill");
  const runnerFillEl = document.getElementById("runner-fill");
  const runnerDotsEl = document.getElementById("runner-dots");
  const runnerAvatarEl = document.getElementById("runner-avatar");
  const runnerGoalEl = document.getElementById("runner-goal");
  const gameStageEl = document.getElementById("game-stage");
  const gameFeedbackEl = document.getElementById("game-feedback");
  const replayVoiceBtn = document.getElementById("btn-replay-voice");

  const resultShardEmoji = document.getElementById("result-shard-emoji");
  const resultShardText = document.getElementById("result-shard-text");
  const resultStoryText = document.getElementById("result-story-text");
  const resultSubtitleEl = document.getElementById("result-subtitle");
  const rewardLabelEl = document.getElementById("reward-label");
  const rewardStickerCard = document.getElementById("reward-sticker-card");
  const rewardStickerEmoji = document.getElementById("reward-sticker-emoji");
  const rewardStickerName = document.getElementById("reward-sticker-name");
  const nextChapterBtn = document.getElementById("btn-next-chapter");

  const endingTitleEl = document.getElementById("ending-title");
  const endingSubtitleEl = document.getElementById("ending-subtitle");
  const endingTextEl = document.getElementById("ending-text");

  const stickersCountEl = document.getElementById("stickers-count");
  const stickersGridEl = document.getElementById("stickers-grid");

  const parentsModal = document.getElementById("modal-parents");
  const settingSoundInput = document.getElementById("setting-sound");
  const settingSpeechInput = document.getElementById("setting-speech");

  // ===== キラキラパーティクル =====
  function burstAt(x, y, emojis) {
    const cx = x && x > 0 ? x : window.innerWidth / 2;
    const cy = y && y > 0 ? y : window.innerHeight / 2;
    const list = emojis && emojis.length ? emojis : ["✨", "⭐", "🌟"];

    for (let i = 0; i < 7; i++) {
      const el = document.createElement("span");
      el.className = "fx-particle";
      el.textContent = list[i % list.length];
      el.style.left = `${cx}px`;
      el.style.top = `${cy}px`;
      const angle = (Math.PI * 2 * i) / 7 + (Math.random() - 0.5) * 0.5;
      const dist = 42 + Math.random() * 52;
      el.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
      el.style.setProperty("--dy", `${Math.sin(angle) * dist - 14}px`);
      el.style.setProperty("--rot", `${(Math.random() - 0.5) * 90}deg`);
      fxLayer.appendChild(el);
      setTimeout(() => el.remove(), 680);
    }
  }

  // ===== 紙吹雪アニメーション =====
  const confettiCanvas = document.getElementById("confetti-canvas");
  const confettiCtx = confettiCanvas.getContext("2d");
  let confettiPieces = [];
  let confettiRaf = null;

  function resizeCanvas() {
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;
  }

  function launchConfetti(count) {
    resizeCanvas();
    const colors = ["#fb7185", "#fbbf24", "#34d399", "#60a5fa", "#a78bfa", "#f472b6"];
    confettiPieces = [];
    const total = count || 80;
    for (let i = 0; i < total; i++) {
      confettiPieces.push({
        x: Math.random() * confettiCanvas.width,
        y: -20 - Math.random() * 180,
        size: 8 + Math.random() * 9,
        color: colors[i % colors.length],
        vx: (Math.random() - 0.5) * 4.5,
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

      if (alive > 0 && now - startTime < 3800) {
        confettiRaf = requestAnimationFrame(tick);
      } else {
        confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        confettiRaf = null;
      }
    }

    confettiRaf = requestAnimationFrame(tick);
  }

  // ===== UI同期・冒険マップ =====
  function syncAudioSettings() {
    Sound.setMuted(state.muted);
    Sound.setSpeechEnabled(state.speechEnabled);
    soundToggleBtn.textContent = state.muted ? "🔇" : "🔊";
    soundToggleBtn.classList.toggle("is-muted", state.muted);
    settingSoundInput.checked = !state.muted;
    settingSpeechInput.checked = state.speechEnabled;
  }

  function findRecommendedChapterId() {
    const nextUnfinished = Story.CHAPTERS.find((c) => !state.shards.includes(c.id));
    return nextUnfinished ? nextUnfinished.id : null;
  }

  function renderAdventureMap() {
    const shardsSet = new Set(state.shards);
    const recommendedId = findRecommendedChapterId();
    const collectedCount = Story.CHAPTERS.filter((c) => shardsSet.has(c.id)).length;
    const allCollected = collectedCount === Story.CHAPTERS.length;

    // ストーリーバナー更新
    if (allCollected) {
      homeStoryMsgEl.textContent = "5つの ほしが ぜんぶ あつまったよ！ すきな ステージで なんどでも ぼうけんしよう！";
      watchEndingBtn.hidden = false;
    } else if (collectedCount === 0) {
      homeStoryMsgEl.textContent = "5つの ほしの かけらを あつめて、にじの おしろに ひかりを とりもどそう！";
      watchEndingBtn.hidden = true;
    } else {
      const remain = Story.CHAPTERS.length - collectedCount;
      homeStoryMsgEl.textContent = `ほしの かけらを ${collectedCount}こ とりもどしたよ！ あと ${remain}こで にじの おしろが かがやくよ！`;
      watchEndingBtn.hidden = true;
    }

    // かけらトレイ
    shardTrayEl.innerHTML = "";
    Story.CHAPTERS.forEach((ch) => {
      const slot = document.createElement("span");
      const hasShard = shardsSet.has(ch.id);
      slot.className = `shard-slot ${hasShard ? "unlocked" : "locked"}`;
      slot.textContent = ch.shardEmoji;
      slot.title = hasShard ? `${ch.shardName}（ゲット！）` : `${ch.shardName}（まだ）`;
      shardTrayEl.appendChild(slot);
    });

    // 5ステージマップ描画
    adventureMapEl.innerHTML = "";
    Story.CHAPTERS.forEach((ch) => {
      const hasShard = shardsSet.has(ch.id);
      const isRec = ch.id === recommendedId;
      const clears = (state.clears[ch.id] && state.clears[ch.id][state.difficulty]) || 0;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `map-node ${ch.themeClass} ${isRec ? "is-recommended" : ""}`;
      btn.innerHTML = `
        <div class="node-marker">
          <span aria-hidden="true">${ch.icon}</span>
          ${hasShard ? `<span class="node-clear-mark" title="クリア済み">${ch.shardEmoji}</span>` : ""}
        </div>
        <div class="node-content">
          <div class="node-meta">
            <span class="node-chapter">${ch.chapterLabel}</span>
            ${isRec ? `<span class="node-next-tag">👆 つぎは ここ！</span>` : ""}
          </div>
          <h2 class="node-title">${ch.title}</h2>
          <p class="node-desc">${ch.desc[state.difficulty]}</p>
        </div>
        <div class="node-right">
          <span class="node-stars">⭐ ${clears}</span>
          <span class="node-go">いく ▶</span>
        </div>
      `;

      btn.addEventListener("click", () => {
        Sound.playTap();
        openChapterStory(ch.id);
      });

      adventureMapEl.appendChild(btn);
    });
  }

  function syncHomeUI() {
    headerStarsEl.textContent = String(state.stars);

    diffBtns.forEach((btn) => {
      const isActive = btn.dataset.difficulty === state.difficulty;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
    });

    renderAdventureMap();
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

  // ===== ストーリー導入画面 =====
  function openChapterStory(gameId) {
    const ch = Story.getChapter(gameId);
    currentGameId = ch.id;
    showScreen("story");

    storyChapterPill.textContent = ch.chapterLabel;
    storySpeakerEmoji.textContent = ch.speakerEmoji;
    storySceneIcon.textContent = ch.icon;
    storyTitleEl.textContent = ch.title;
    storySpeakerName.textContent = ch.speakerName;
    storyIntroText.textContent = ch.introText;

    Sound.speak(`${ch.chapterLabel}、${ch.title}。${ch.introText}`);
  }

  // ===== 冒険ランナー進捗 =====
  function updateRunner(totalRounds, doneCount, shouldHop) {
    const ch = Story.getChapter(currentGameId);
    runnerGoalEl.textContent = ch.id === "logic" ? "🌩️" : ch.shardEmoji;

    const ratio = totalRounds > 0 ? Math.min(1, doneCount / totalRounds) : 0;
    runnerFillEl.style.width = `${Math.round(ratio * 100)}%`;

    const avatarPct = 8 + ratio * 78;
    runnerAvatarEl.style.left = `${avatarPct}%`;

    if (shouldHop) {
      runnerAvatarEl.classList.remove("hop");
      void runnerAvatarEl.offsetWidth;
      runnerAvatarEl.classList.add("hop");
    }

    runnerDotsEl.innerHTML = "";
    for (let i = 0; i < totalRounds; i++) {
      const dot = document.createElement("span");
      dot.className = `runner-dot ${i < doneCount ? "done" : ""}`;
      runnerDotsEl.appendChild(dot);
    }
  }

  function setFeedback(text, type) {
    gameFeedbackEl.textContent = text || "";
    gameFeedbackEl.className = "game-feedback";
    if (type) gameFeedbackEl.classList.add(type);
  }

  // ===== ゲーム制御 =====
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
    updateRunner(game.totalRounds, currentRound, false);

    const ctx = {
      stage: gameStageEl,
      difficulty: state.difficulty,
      roundIndex: currentRound,
      totalRounds: game.totalRounds,
      isActive: () => mySession === sessionId,
      burstAt,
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
        updateRunner(game.totalRounds, currentRound + 1, true);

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
    const ch = Story.getChapter(currentGameId);
    const result = Storage.recordClear(currentGameId, state.difficulty);
    state = result.state;
    lastRewardSticker = result.sticker;
    headerStarsEl.textContent = String(state.stars);

    showScreen("result");
    Sound.playFanfare();
    launchConfetti(90);

    resultShardEmoji.textContent = ch.shardEmoji;
    resultShardText.textContent = result.isNewShard
      ? `「${ch.shardName}」を とりもどしたよ！`
      : `「${ch.shardName}」が さらに キラキラ！`;

    resultStoryText.textContent = ch.clearText;
    resultSubtitleEl.textContent = `あつめた ほし：⭐ ${state.stars}こ`;

    rewardLabelEl.textContent = result.isNew
      ? "✨ あたらしい シールを もらったよ！"
      : "🌟 シール ぜんぶ コンプリート！ きらきら ボーナス！";

    rewardStickerCard.style.backgroundColor = result.sticker.bg;
    rewardStickerEmoji.textContent = result.sticker.emoji;
    rewardStickerName.textContent = result.sticker.name;

    rewardStickerCard.style.animation = "none";
    void rewardStickerCard.offsetWidth;
    rewardStickerCard.style.animation = "";

    // 次のボタンの行き先を決定
    if (result.triggerEnding || (result.allShardsCollected && ch.id === "logic")) {
      nextActionMode = "ending";
      nextChapterId = null;
      nextChapterBtn.textContent = "🌈 エンディングを みる！";
    } else {
      const recId = findRecommendedChapterId();
      const idx = Story.CHAPTERS.findIndex((c) => c.id === ch.id);
      const fallbackNext = Story.CHAPTERS[(idx + 1) % Story.CHAPTERS.length].id;
      nextActionMode = "next";
      nextChapterId = recId || fallbackNext;
      const nextCh = Story.getChapter(nextChapterId);
      nextChapterBtn.textContent = `つぎの ぼうけん：${nextCh.shortTitle} ▶`;
    }

    setTimeout(() => {
      Sound.speak(`${ch.clearText} ${result.sticker.name}の シールを もらったよ！`);
    }, 450);
  }

  // ===== グランドエンディング =====
  function showEnding() {
    showScreen("ending");
    endingTitleEl.textContent = Story.ENDING.title;
    endingSubtitleEl.textContent = Story.ENDING.subtitle;
    endingTextEl.textContent = Story.ENDING.text;

    Sound.playGrandFanfare();
    launchConfetti(140);

    setTimeout(() => {
      Sound.speak(`${Story.ENDING.title} ${Story.ENDING.text}`);
    }, 600);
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
        item.addEventListener("click", (e) => {
          Sound.playPop();
          Sound.speak(sticker.name);
          burstAt(e.clientX, e.clientY, ["✨", sticker.emoji]);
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

  watchEndingBtn.addEventListener("click", () => {
    Sound.playTap();
    showEnding();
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

  // ストーリー画面ボタン
  document.getElementById("btn-story-back").addEventListener("click", () => {
    Sound.playTap();
    showScreen("home");
  });

  document.getElementById("btn-story-voice").addEventListener("click", () => {
    if (!currentGameId) return;
    const ch = Story.getChapter(currentGameId);
    Sound.playTap();
    Sound.speak(ch.introText);
  });

  document.getElementById("btn-story-start").addEventListener("click", (e) => {
    Sound.playJump();
    burstAt(e.clientX, e.clientY, ["🚀", "✨", "⭐"]);
    if (currentGameId) startGame(currentGameId);
  });

  // ゲーム画面ボタン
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

  // クリア画面ボタン
  rewardStickerCard.addEventListener("click", (e) => {
    if (!lastRewardSticker) return;
    Sound.playPop();
    Sound.speak(lastRewardSticker.name);
    burstAt(e.clientX, e.clientY, ["✨", lastRewardSticker.emoji]);
  });

  nextChapterBtn.addEventListener("click", () => {
    Sound.playTap();
    if (nextActionMode === "ending") {
      showEnding();
    } else if (nextChapterId) {
      openChapterStory(nextChapterId);
    } else {
      showScreen("home");
    }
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

  // エンディング画面ボタン
  document.getElementById("btn-ending-voice").addEventListener("click", () => {
    Sound.playTap();
    Sound.speak(`${Story.ENDING.title} ${Story.ENDING.text}`);
  });

  document.getElementById("btn-ending-home").addEventListener("click", () => {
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
    const ok = window.confirm("ぼうけんの きろく・ほし・シールを すべて リセットしますか？");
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

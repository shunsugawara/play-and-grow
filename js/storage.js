(function () {
  window.PlayGrow = window.PlayGrow || {};

  const STORAGE_KEY = "play_and_grow_v1";

  const STICKERS = [
    { id: "lion", emoji: "🦁", name: "らいおん", bg: "#fef3c7" },
    { id: "panda", emoji: "🐼", name: "ぱんだ", bg: "#f1f5f9" },
    { id: "rabbit", emoji: "🐰", name: "うさぎ", bg: "#fce7f3" },
    { id: "fox", emoji: "🦊", name: "きつね", bg: "#ffedd5" },
    { id: "koala", emoji: "🐨", name: "こあら", bg: "#e2e8f0" },
    { id: "giraffe", emoji: "🦒", name: "きりん", bg: "#fef9c3" },
    { id: "dolphin", emoji: "🐬", name: "いるか", bg: "#e0f2fe" },
    { id: "whale", emoji: "🐳", name: "くじら", bg: "#dbeafe" },
    { id: "turtle", emoji: "🐢", name: "かめ", bg: "#dcfce7" },
    { id: "octopus", emoji: "🐙", name: "たこ", bg: "#ffe4e6" },
    { id: "penguin", emoji: "🐧", name: "ぺんぎん", bg: "#e0f2fe" },
    { id: "seal", emoji: "🦭", name: "あざらし", bg: "#f1f5f9" },
    { id: "strawberry", emoji: "🍓", name: "いちご", bg: "#ffe4e6" },
    { id: "cake", emoji: "🍰", name: "けーき", bg: "#fef2f2" },
    { id: "icecream", emoji: "🍦", name: "あいす", bg: "#fef9c3" },
    { id: "onigiri", emoji: "🍙", name: "おにぎり", bg: "#f8fafc" },
    { id: "donut", emoji: "🍩", name: "どーなつ", bg: "#fce7f3" },
    { id: "watermelon", emoji: "🍉", name: "すいか", bg: "#dcfce7" },
    { id: "rocket", emoji: "🚀", name: "ろけっと", bg: "#e0e7ff" },
    { id: "dino", emoji: "🦖", name: "きょうりゅう", bg: "#dcfce7" },
    { id: "unicorn", emoji: "🦄", name: "ゆにこーん", bg: "#f3e8ff" },
    { id: "rainbow", emoji: "🌈", name: "にじ", bg: "#e0f2fe" },
    { id: "train", emoji: "🚂", name: "きしゃ", bg: "#ffedd5" },
    { id: "ufo", emoji: "🛸", name: "ゆーふぉー", bg: "#ede9fe" }
  ];

  const GAME_IDS = ["math", "word", "memory", "action", "logic"];

  function defaultState() {
    const clears = {};
    GAME_IDS.forEach((id) => {
      clears[id] = { easy: 0, normal: 0 };
    });
    return {
      stars: 0,
      difficulty: "easy",
      muted: false,
      speechEnabled: true,
      clears,
      shards: [],
      endingSeen: false,
      stickers: []
    };
  }

  function load() {
    const fallback = defaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      const mergedClears = {};
      GAME_IDS.forEach((id) => {
        mergedClears[id] = {
          ...fallback.clears[id],
          ...(parsed.clears && parsed.clears[id])
        };
      });
      return {
        ...fallback,
        ...parsed,
        clears: mergedClears,
        shards: Array.isArray(parsed.shards) ? parsed.shards : [],
        endingSeen: Boolean(parsed.endingSeen),
        stickers: Array.isArray(parsed.stickers) ? parsed.stickers : []
      };
    } catch (_) {
      return fallback;
    }
  }

  function save(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function recordClear(gameId, difficulty) {
    const state = load();
    state.stars += 1;
    if (!state.clears[gameId]) {
      state.clears[gameId] = { easy: 0, normal: 0 };
    }
    state.clears[gameId][difficulty] = (state.clears[gameId][difficulty] || 0) + 1;

    let isNewShard = false;
    if (!state.shards.includes(gameId)) {
      state.shards.push(gameId);
      isNewShard = true;
    }

    const allShardsCollected = GAME_IDS.every((id) => state.shards.includes(id));
    const triggerEnding = allShardsCollected && !state.endingSeen;
    if (triggerEnding) {
      state.endingSeen = true;
    }

    const locked = STICKERS.filter((s) => !state.stickers.includes(s.id));
    let sticker;
    let isNewSticker = false;

    if (locked.length > 0) {
      sticker = locked[Math.floor(Math.random() * locked.length)];
      state.stickers.push(sticker.id);
      isNewSticker = true;
    } else {
      sticker = STICKERS[Math.floor(Math.random() * STICKERS.length)];
      isNewSticker = false;
    }

    save(state);
    return {
      state,
      sticker,
      isNew: isNewSticker,
      isNewShard,
      allShardsCollected,
      triggerEnding
    };
  }

  function reset() {
    const fresh = defaultState();
    save(fresh);
    return fresh;
  }

  window.PlayGrow.Storage = {
    STICKERS,
    GAME_IDS,
    load,
    save,
    recordClear,
    reset
  };
})();

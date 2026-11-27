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

  function defaultState() {
    return {
      stars: 0,
      difficulty: "easy",
      muted: false,
      speechEnabled: true,
      clears: {
        math: { easy: 0, normal: 0 },
        word: { easy: 0, normal: 0 },
        memory: { easy: 0, normal: 0 },
        logic: { easy: 0, normal: 0 }
      },
      stickers: []
    };
  }

  function load() {
    const fallback = defaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        ...fallback,
        ...parsed,
        clears: {
          math: { ...fallback.clears.math, ...(parsed.clears && parsed.clears.math) },
          word: { ...fallback.clears.word, ...(parsed.clears && parsed.clears.word) },
          memory: { ...fallback.clears.memory, ...(parsed.clears && parsed.clears.memory) },
          logic: { ...fallback.clears.logic, ...(parsed.clears && parsed.clears.logic) }
        },
        stickers: Array.isArray(parsed.stickers) ? parsed.stickers : []
      };
    } catch (_) {
      return fallback;
    }
  }

  function save(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // ストレージ制限時はメモリ上のみで続行
    }
  }

  function recordClear(gameId, difficulty) {
    const state = load();
    state.stars += 1;
    if (!state.clears[gameId]) {
      state.clears[gameId] = { easy: 0, normal: 0 };
    }
    state.clears[gameId][difficulty] = (state.clears[gameId][difficulty] || 0) + 1;

    const locked = STICKERS.filter((s) => !state.stickers.includes(s.id));
    let sticker;
    let isNew = false;

    if (locked.length > 0) {
      sticker = locked[Math.floor(Math.random() * locked.length)];
      state.stickers.push(sticker.id);
      isNew = true;
    } else {
      sticker = STICKERS[Math.floor(Math.random() * STICKERS.length)];
      isNew = false;
    }

    save(state);
    return { state, sticker, isNew };
  }

  function reset() {
    const fresh = defaultState();
    save(fresh);
    return fresh;
  }

  window.PlayGrow.Storage = {
    STICKERS,
    load,
    save,
    recordClear,
    reset
  };
})();

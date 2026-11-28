/**
 * Game 6: ReadHop（よんで ぴょん！）音読ストーリー24話＆純粋ロジックモジュール
 * 小学1年生配当漢字には正確なふりがな（ruby）を付与し、5歳〜小1まで段階的に音読を楽しめる。
 */

// segment: { base: "山", ruby: "やま" } または { base: "の" }
export const READ_STORIES = [
  // ===== Tier 1: 5歳〜小1はじめ（ひらがな中心・リズミカルな短い文） =====
  {
    id: "t1_apple", tier: 1, sceneEmoji: "🌳", color: "#fb7185",
    chunks: [
      [{ base: "あかい" }],
      [{ base: "りんごが" }],
      [{ base: "きから" }],
      [{ base: "ぽとん。" }]
    ],
    answer: { id: "apple", emoji: "🍎", label: "りんご" },
    distractors: [
      { id: "banana", emoji: "🍌", label: "ばなな" },
      { id: "grape", emoji: "🍇", label: "ぶどう" }
    ]
  },
  {
    id: "t1_rabbit", tier: 1, sceneEmoji: "🌿", color: "#f472b6",
    chunks: [
      [{ base: "しろい" }],
      [{ base: "うさぎが" }],
      [{ base: "ぴょんと" }],
      [{ base: "はねた。" }]
    ],
    answer: { id: "rabbit", emoji: "🐰", label: "うさぎ" },
    distractors: [
      { id: "turtle", emoji: "🐢", label: "かめ" },
      { id: "whale", emoji: "🐳", label: "くじら" }
    ]
  },
  {
    id: "t1_umbrella", tier: 1, sceneEmoji: "🌧️", color: "#38bdf8",
    chunks: [
      [{ base: "あめが" }],
      [{ base: "ぽつぽつ。" }],
      [{ base: "かさを" }],
      [{ base: "さそう。" }]
    ],
    answer: { id: "umbrella", emoji: "☂️", label: "かさ" },
    distractors: [
      { id: "ice", emoji: "🍦", label: "あいす" },
      { id: "hat", emoji: "🎩", label: "ぼうし" }
    ]
  },
  {
    id: "t1_train", tier: 1, sceneEmoji: "🛤️", color: "#fbbf24",
    chunks: [
      [{ base: "ながい" }],
      [{ base: "でんしゃが" }],
      [{ base: "がたん" }],
      [{ base: "ごとん。" }]
    ],
    answer: { id: "train", emoji: "🚃", label: "でんしゃ" },
    distractors: [
      { id: "ship", emoji: "🚢", label: "ふね" },
      { id: "plane", emoji: "✈️", label: "ひこうき" }
    ]
  },
  {
    id: "t1_cat", tier: 1, sceneEmoji: "🛋️", color: "#c084fc",
    chunks: [
      [{ base: "ねむい" }],
      [{ base: "ねこが" }],
      [{ base: "まるく" }],
      [{ base: "ねてる。" }]
    ],
    answer: { id: "cat", emoji: "🐱", label: "ねこ" },
    distractors: [
      { id: "dog", emoji: "🐶", label: "いぬ" },
      { id: "monkey", emoji: "🐵", label: "さる" }
    ]
  },
  {
    id: "t1_riceball", tier: 1, sceneEmoji: "🧺", color: "#34d399",
    chunks: [
      [{ base: "さんかく" }],
      [{ base: "おにぎり" }],
      [{ base: "ぱくっと" }],
      [{ base: "たべた。" }]
    ],
    answer: { id: "onigiri", emoji: "🍙", label: "おにぎり" },
    distractors: [
      { id: "cake", emoji: "🍰", label: "けーき" },
      { id: "donut", emoji: "🍩", label: "どーなつ" }
    ]
  },
  {
    id: "t1_frog", tier: 1, sceneEmoji: "🪷", color: "#4ade80",
    chunks: [
      [{ base: "みどりの" }],
      [{ base: "かえるが" }],
      [{ base: "けろけろ" }],
      [{ base: "うたう。" }]
    ],
    answer: { id: "frog", emoji: "🐸", label: "かえる" },
    distractors: [
      { id: "panda", emoji: "🐼", label: "ぱんだ" },
      { id: "lion", emoji: "🦁", label: "らいおん" }
    ]
  },
  {
    id: "t1_star", tier: 1, sceneEmoji: "🌌", color: "#fde047",
    chunks: [
      [{ base: "よぞらに" }],
      [{ base: "ほしが" }],
      [{ base: "きらきら" }],
      [{ base: "ひかる。" }]
    ],
    answer: { id: "star", emoji: "⭐", label: "ほし" },
    distractors: [
      { id: "sun", emoji: "☀️", label: "たいよう" },
      { id: "rainbow", emoji: "🌈", label: "にじ" }
    ]
  },

  // ===== Tier 2: 小1中盤（小1配当漢字＋ふりがな付き・情景文） =====
  {
    id: "t2_sun_mountain", tier: 2, sceneEmoji: "🏞️", color: "#f97316",
    chunks: [
      [{ base: "おおきな" }],
      [{ base: "山", ruby: "やま" }, { base: "の" }],
      [{ base: "上", ruby: "うえ" }, { base: "に" }],
      [{ base: "お" }, { base: "日", ruby: "ひ" }, { base: "さまが" }],
      [{ base: "でた。" }]
    ],
    answer: { id: "sun", emoji: "☀️", label: "おひさま" },
    distractors: [
      { id: "snowman", emoji: "⛄", label: "ゆきだるま" },
      { id: "fish", emoji: "🐟", label: "さかな" }
    ]
  },
  {
    id: "t2_river_fish", tier: 2, sceneEmoji: "💧", color: "#0ea5e9",
    chunks: [
      [{ base: "きれいな" }],
      [{ base: "川", ruby: "かわ" }, { base: "の" }],
      [{ base: "水", ruby: "みず" }, { base: "を" }],
      [{ base: "さかなが" }],
      [{ base: "およぐ。" }]
    ],
    answer: { id: "fish", emoji: "🐟", label: "さかな" },
    distractors: [
      { id: "bird", emoji: "🐦", label: "とり" },
      { id: "car", emoji: "🚗", label: "くるま" }
    ]
  },
  {
    id: "t2_sky_bird", tier: 2, sceneEmoji: "☁️", color: "#38bdf8",
    chunks: [
      [{ base: "あおい" }],
      [{ base: "空", ruby: "そら" }, { base: "を" }],
      [{ base: "ちいさな" }],
      [{ base: "とりが" }],
      [{ base: "とぶよ。" }]
    ],
    answer: { id: "bird", emoji: "🐦", label: "とり" },
    distractors: [
      { id: "dog", emoji: "🐶", label: "いぬ" },
      { id: "octo", emoji: "🐙", label: "たこ" }
    ]
  },
  {
    id: "t2_flower_water", tier: 2, sceneEmoji: "🪴", color: "#ec4899",
    chunks: [
      [{ base: "あかい" }],
      [{ base: "花", ruby: "はな" }, { base: "に" }],
      [{ base: "水", ruby: "みず" }, { base: "を" }],
      [{ base: "たっぷり" }],
      [{ base: "あげた。" }]
    ],
    answer: { id: "flower", emoji: "🌷", label: "はな" },
    distractors: [
      { id: "book", emoji: "📖", label: "ほん" },
      { id: "shoe", emoji: "👟", label: "くつ" }
    ]
  },
  {
    id: "t2_dog_park", tier: 2, sceneEmoji: "🌳", color: "#fb923c",
    chunks: [
      [{ base: "木", ruby: "き" }, { base: "の" }],
      [{ base: "下", ruby: "した" }, { base: "で" }],
      [{ base: "犬", ruby: "いぬ" }, { base: "が" }],
      [{ base: "げんきに" }],
      [{ base: "はしる。" }]
    ],
    answer: { id: "dog", emoji: "🐶", label: "いぬ" },
    distractors: [
      { id: "penguin", emoji: "🐧", label: "ぺんぎん" },
      { id: "snail", emoji: "🐌", label: "かたつむり" }
    ]
  },
  {
    id: "t2_moon_night", tier: 2, sceneEmoji: "🌃", color: "#fde047",
    chunks: [
      [{ base: "しずかな" }],
      [{ base: "よるに" }],
      [{ base: "きいろい" }],
      [{ base: "月", ruby: "つき" }, { base: "が" }],
      [{ base: "うかぶ。" }]
    ],
    answer: { id: "moon", emoji: "🌙", label: "つき" },
    distractors: [
      { id: "fire", emoji: "🔥", label: "ひ" },
      { id: "watermelon", emoji: "🍉", label: "すいか" }
    ]
  },
  {
    id: "t2_bug_forest", tier: 2, sceneEmoji: "🌲", color: "#22c55e",
    chunks: [
      [{ base: "森", ruby: "もり" }, { base: "の" }],
      [{ base: "中", ruby: "なか" }, { base: "で" }],
      [{ base: "ちいさな" }],
      [{ base: "虫", ruby: "むし" }, { base: "を" }],
      [{ base: "みつけた！" }]
    ],
    answer: { id: "bug", emoji: "🐞", label: "むし" },
    distractors: [
      { id: "rocket", emoji: "🚀", label: "ろけっと" },
      { id: "piano", emoji: "🎹", label: "ぴあの" }
    ]
  },
  {
    id: "t2_rain_rainbow", tier: 2, sceneEmoji: "🌦️", color: "#a78bfa",
    chunks: [
      [{ base: "雨", ruby: "あめ" }, { base: "が" }],
      [{ base: "やんで" }],
      [{ base: "空", ruby: "そら" }, { base: "に" }],
      [{ base: "にじが" }],
      [{ base: "かかった。" }]
    ],
    answer: { id: "rainbow", emoji: "🌈", label: "にじ" },
    distractors: [
      { id: "thunder", emoji: "⚡", label: "かみなり" },
      { id: "snow", emoji: "❄️", label: "ゆき" }
    ]
  },

  // ===== Tier 3: 小1後半（なぞなぞ・推理読解を含むミニ物語文！） =====
  {
    id: "t3_riddle_rabbit", tier: 3, sceneEmoji: "🥕", color: "#f472b6",
    chunks: [
      [{ base: "ながい" }],
      [{ base: "耳", ruby: "みみ" }, { base: "を" }],
      [{ base: "ぴんと" }],
      [{ base: "たてて、" }],
      [{ base: "にんじんを" }],
      [{ base: "たべるよ。" }]
    ],
    answer: { id: "rabbit", emoji: "🐰", label: "うさぎ" },
    distractors: [
      { id: "bear", emoji: "🐻", label: "くま" },
      { id: "duck", emoji: "🦆", label: "あひる" }
    ]
  },
  {
    id: "t3_riddle_elephant", tier: 3, sceneEmoji: "🌍", color: "#38bdf8",
    chunks: [
      [{ base: "大", ruby: "おお" }, { base: "きな" }],
      [{ base: "からだに" }],
      [{ base: "ながい" }],
      [{ base: "はなで、" }],
      [{ base: "水", ruby: "みず" }, { base: "を" }],
      [{ base: "かけるよ。" }]
    ],
    answer: { id: "elephant", emoji: "🐘", label: "ぞう" },
    distractors: [
      { id: "giraffe", emoji: "🦒", label: "きりん" },
      { id: "fox", emoji: "🦊", label: "きつね" }
    ]
  },
  {
    id: "t3_riddle_rocket", tier: 3, sceneEmoji: "🌌", color: "#818cf8",
    chunks: [
      [{ base: "火", ruby: "ひ" }, { base: "を" }],
      [{ base: "ふいて" }],
      [{ base: "空", ruby: "そら" }, { base: "の" }],
      [{ base: "上", ruby: "うえ" }, { base: "の" }],
      [{ base: "月", ruby: "つき" }, { base: "まで" }],
      [{ base: "とぶよ！" }]
    ],
    answer: { id: "rocket", emoji: "🚀", label: "ろけっと" },
    distractors: [
      { id: "bike", emoji: "🚲", label: "じてんしゃ" },
      { id: "bus", emoji: "🚌", label: "ばす" }
    ]
  },
  {
    id: "t3_riddle_watermelon", tier: 3, sceneEmoji: "🏖️", color: "#22c55e",
    chunks: [
      [{ base: "そとは" }],
      [{ base: "みどり、" }],
      [{ base: "中", ruby: "なか" }, { base: "は" }],
      [{ base: "あかくて" }],
      [{ base: "あまい" }],
      [{ base: "くだもの。" }]
    ],
    answer: { id: "watermelon", emoji: "🍉", label: "すいか" },
    distractors: [
      { id: "lemon", emoji: "🍋", label: "れもん" },
      { id: "peach", emoji: "🍑", label: "もも" }
    ]
  },
  {
    id: "t3_riddle_clock", tier: 3, sceneEmoji: "🏠", color: "#fbbf24",
    chunks: [
      [{ base: "かちこち" }],
      [{ base: "うごいて、" }],
      [{ base: "いま" }],
      [{ base: "なんじか" }],
      [{ base: "おしえて" }],
      [{ base: "くれるよ。" }]
    ],
    answer: { id: "clock", emoji: "⏰", label: "とけい" },
    distractors: [
      { id: "pencil", emoji: "✏️", label: "えんぴつ" },
      { id: "bag", emoji: "🎒", label: "かばん" }
    ]
  },
  {
    id: "t3_riddle_giraffe", tier: 3, sceneEmoji: "🌳", color: "#f59e0b",
    chunks: [
      [{ base: "くびが" }],
      [{ base: "ながくて" }],
      [{ base: "たかい" }],
      [{ base: "木", ruby: "き" }, { base: "の" }],
      [{ base: "はっぱを" }],
      [{ base: "たべるよ。" }]
    ],
    answer: { id: "giraffe", emoji: "🦒", label: "きりん" },
    distractors: [
      { id: "pig", emoji: "🐷", label: "ぶた" },
      { id: "chick", emoji: "🐤", label: "ひよこ" }
    ]
  },
  {
    id: "t3_riddle_penguin", tier: 3, sceneEmoji: "🧊", color: "#60a5fa",
    chunks: [
      [{ base: "さむい" }],
      [{ base: "くにで" }],
      [{ base: "よちよち" }],
      [{ base: "あるく、" }],
      [{ base: "およぎが" }],
      [{ base: "じょうず。" }]
    ],
    answer: { id: "penguin", emoji: "🐧", label: "ぺんぎん" },
    distractors: [
      { id: "lion", emoji: "🦁", label: "らいおん" },
      { id: "camel", emoji: "🐪", label: "らくだ" }
    ]
  },
  {
    id: "t3_riddle_snowman", tier: 3, sceneEmoji: "❄️", color: "#bae6fd",
    chunks: [
      [{ base: "白", ruby: "しろ" }, { base: "い" }],
      [{ base: "まるを" }],
      [{ base: "二", ruby: "ふた" }, { base: "つ" }],
      [{ base: "かさねて" }],
      [{ base: "ふゆに" }],
      [{ base: "つくるよ。" }]
    ],
    answer: { id: "snowman", emoji: "⛄", label: "ゆきだるま" },
    distractors: [
      { id: "sunflower", emoji: "🌻", label: "ひまわり" },
      { id: "crab", emoji: "🦀", label: "かに" }
    ]
  }
];

/**
 * 1文節のセグメント配列から、音声読み上げ用のひらがな文字列を生成する。
 */
export function chunkToReadingText(chunk) {
  return chunk.map((seg) => seg.ruby || seg.base).join("");
}

/**
 * 1話全体の音声読み上げ用テキストを生成する。
 */
export function storyToFullReading(story) {
  return story.chunks.map(chunkToReadingText).join(" ");
}

/**
 * DDA maxTier に応じて重複なしで指定話数を選出する。
 */
export function selectReadDeck(maxTier, count = 4, rng = Math.random) {
  const eligible = READ_STORIES.filter((s) => s.tier <= maxTier);
  const pool = (eligible.length >= count ? eligible : READ_STORIES).slice();

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  // 最初は導入しやすいように低めTierを優先
  if (maxTier > 1) {
    const easierIdx = pool.findIndex((s) => s.tier <= Math.max(1, maxTier - 1));
    if (easierIdx > 0) {
      [pool[0], pool[easierIdx]] = [pool[easierIdx], pool[0]];
    }
  }
  return pool.slice(0, count);
}

/**
 * 読解クイズの選択肢（正解1＋ダミー2）をシャッフルして返す。
 */
export function buildReadQuizChoices(story, rng = Math.random) {
  const list = [
    { ...story.answer, isCorrect: true },
    ...story.distractors.map((d) => ({ ...d, isCorrect: false }))
  ];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/**
 * クイズ回答判定
 */
export function evaluateReadChoice(choiceId, story) {
  return {
    correct: choiceId === story.answer.id,
    expectedId: story.answer.id
  };
}

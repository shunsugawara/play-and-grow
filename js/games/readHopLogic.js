/**
 * Game 6: ReadHop（よんで ぴょん！）音読ストーリー36話＆純粋ロジックモジュール
 * Tier 1〜3 各12話（季節のうた・生き物観察・2文構成ミニ物語・ことばあそび 各3話）を収録。
 * 小学1年生配当漢字（80字）のみを使用し、すべて正確なふりがな（ruby）を付与する。
 */

export const READ_CATEGORIES = Object.freeze(["song", "nature", "story", "wordplay"]);

// 文部科学省 学年別漢字配当表 第1学年（80字）
export const GRADE1_KANJI_LIST =
  "一右雨円王音下火花貝学気九休玉金空月犬見" +
  "五口校左三山子四糸字耳七車手十出女小上森" +
  "人水正生青夕石赤千川先早草足村大男竹中虫" +
  "町天田土二日入年白八百文木本名目立力林六";

// segment: { base: "山", ruby: "やま" } または { base: "の" }
export const READ_STORIES = [
  // ===== Tier 1: 5歳〜小1はじめ（ひらがな中心・リズミカルな短い文：12話） =====
  // --- Tier 1: 季節のうた (song) ---
  {
    id: "t1_apple", tier: 1, category: "song", sceneEmoji: "🌳", color: "#fb7185",
    prompt: "✨ きから ぽとんと おちたのは？",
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
    id: "t1_star", tier: 1, category: "song", sceneEmoji: "🌌", color: "#fde047",
    prompt: "✨ よぞらで きらきら ひかるのは？",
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
  {
    id: "t1_sakura", tier: 1, category: "song", sceneEmoji: "🌬️", color: "#f9a8d4",
    prompt: "✨ はるかぜで ひらひら するのは？",
    chunks: [
      [{ base: "はるかぜ" }],
      [{ base: "ふわり" }],
      [{ base: "さくらが" }],
      [{ base: "ひらひら。" }]
    ],
    answer: { id: "sakura", emoji: "🌸", label: "さくら" },
    distractors: [
      { id: "snow", emoji: "❄️", label: "ゆき" },
      { id: "chestnut", emoji: "🌰", label: "くり" }
    ]
  },

  // --- Tier 1: 生き物観察 (nature) ---
  {
    id: "t1_rabbit", tier: 1, category: "nature", sceneEmoji: "🌿", color: "#f472b6",
    prompt: "✨ ぴょんと はねた いきものは？",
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
    id: "t1_frog", tier: 1, category: "nature", sceneEmoji: "🪷", color: "#4ade80",
    prompt: "✨ けろけろ うたう いきものは？",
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
    id: "t1_snail", tier: 1, category: "nature", sceneEmoji: "🍃", color: "#a3e635",
    prompt: "✨ はっぱを のそのそ あるくのは？",
    chunks: [
      [{ base: "はっぱの" }],
      [{ base: "うえを" }],
      [{ base: "かたつむり" }],
      [{ base: "のそのそ。" }]
    ],
    answer: { id: "snail", emoji: "🐌", label: "かたつむり" },
    distractors: [
      { id: "bee", emoji: "🐝", label: "みつばち" },
      { id: "crab", emoji: "🦀", label: "かに" }
    ]
  },

  // --- Tier 1: 2文構成ミニ物語 (story) ---
  {
    id: "t1_umbrella", tier: 1, category: "story", sceneEmoji: "🌧️", color: "#38bdf8",
    prompt: "✨ あめのひに さすものは なにかな？",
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
    id: "t1_cat", tier: 1, category: "story", sceneEmoji: "🛋️", color: "#c084fc",
    prompt: "✨ よるに まるく ねむるのは だれ？",
    chunks: [
      [{ base: "よるに" }],
      [{ base: "なった。" }],
      [{ base: "ねこが" }],
      [{ base: "まるく" }],
      [{ base: "ねむる。" }]
    ],
    answer: { id: "cat", emoji: "🐱", label: "ねこ" },
    distractors: [
      { id: "dog", emoji: "🐶", label: "いぬ" },
      { id: "monkey", emoji: "🐵", label: "さる" }
    ]
  },
  {
    id: "t1_riceball", tier: 1, category: "story", sceneEmoji: "🧺", color: "#34d399",
    prompt: "✨ ぱくりと たべた ものは なに？",
    chunks: [
      [{ base: "おなかが" }],
      [{ base: "すいた。" }],
      [{ base: "さんかく" }],
      [{ base: "おにぎり" }],
      [{ base: "ぱくり。" }]
    ],
    answer: { id: "onigiri", emoji: "🍙", label: "おにぎり" },
    distractors: [
      { id: "cake", emoji: "🍰", label: "けーき" },
      { id: "donut", emoji: "🍩", label: "どーなつ" }
    ]
  },

  // --- Tier 1: ことばあそび (wordplay) ---
  {
    id: "t1_train", tier: 1, category: "wordplay", sceneEmoji: "🛤️", color: "#fbbf24",
    prompt: "✨ がたん ごとんと はしるのは？",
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
    id: "t1_drum", tier: 1, category: "wordplay", sceneEmoji: "🎵", color: "#fb923c",
    prompt: "✨ どん どどんと なるものは なに？",
    chunks: [
      [{ base: "どん" }],
      [{ base: "どどん" }],
      [{ base: "たいこが" }],
      [{ base: "なるよ。" }]
    ],
    answer: { id: "drum", emoji: "🥁", label: "たいこ" },
    distractors: [
      { id: "bell", emoji: "🔔", label: "べる" },
      { id: "piano", emoji: "🎹", label: "ぴあの" }
    ]
  },
  {
    id: "t1_shiritori_panda", tier: 1, category: "wordplay", sceneEmoji: "🔤", color: "#2dd4bf",
    prompt: "✨ らっぱの つぎに でた どうぶつは？",
    chunks: [
      [{ base: "ごりら" }],
      [{ base: "らっぱ" }],
      [{ base: "つぎは" }],
      [{ base: "ぱんだ！" }]
    ],
    answer: { id: "panda", emoji: "🐼", label: "ぱんだ" },
    distractors: [
      { id: "bear", emoji: "🐻", label: "くま" },
      { id: "koala", emoji: "🐨", label: "こあら" }
    ]
  },

  // ===== Tier 2: 小1中盤（小1配当漢字＋ふりがな付き・4ジャンル：12話） =====
  // --- Tier 2: 季節のうた (song) ---
  {
    id: "t2_sun_mountain", tier: 2, category: "song", sceneEmoji: "🏞️", color: "#f97316",
    prompt: "✨ やまの うえに でたのは なにかな？",
    chunks: [
      [{ base: "大", ruby: "おお" }, { base: "きな" }],
      [{ base: "山", ruby: "やま" }, { base: "の" }],
      [{ base: "上", ruby: "うえ" }, { base: "に" }],
      [{ base: "お" }, { base: "日", ruby: "ひ" }, { base: "さまが" }],
      [{ base: "出", ruby: "で" }, { base: "た。" }]
    ],
    answer: { id: "sun", emoji: "☀️", label: "おひさま" },
    distractors: [
      { id: "moon", emoji: "🌙", label: "つき" },
      { id: "cloud", emoji: "☁️", label: "くも" }
    ]
  },
  {
    id: "t2_moon_night", tier: 2, category: "song", sceneEmoji: "🌃", color: "#fde047",
    prompt: "✨ しずかな よるに うかぶのは なに？",
    chunks: [
      [{ base: "しずかな" }],
      [{ base: "よるに" }],
      [{ base: "金", ruby: "きん" }, { base: "いろの" }],
      [{ base: "月", ruby: "つき" }, { base: "が" }],
      [{ base: "うかぶ。" }]
    ],
    answer: { id: "moon", emoji: "🌙", label: "つき" },
    distractors: [
      { id: "sun", emoji: "☀️", label: "たいよう" },
      { id: "cloud", emoji: "☁️", label: "くも" }
    ]
  },
  {
    id: "t2_sunset_field", tier: 2, category: "song", sceneEmoji: "🌾", color: "#fb923c",
    prompt: "✨ たんぼの うえを あかく そめるのは？",
    chunks: [
      [{ base: "田", ruby: "た" }, { base: "んぼの" }],
      [{ base: "上", ruby: "うえ" }, { base: "を" }],
      [{ base: "赤", ruby: "あか" }, { base: "く" }],
      [{ base: "夕", ruby: "ゆう" }, { base: "やけが" }],
      [{ base: "そめる。" }]
    ],
    answer: { id: "sunset", emoji: "🌅", label: "ゆうやけ" },
    distractors: [
      { id: "snow", emoji: "❄️", label: "ゆき" },
      { id: "cloud", emoji: "☁️", label: "くも" }
    ]
  },

  // --- Tier 2: 生き物観察 (nature) ---
  {
    id: "t2_river_fish", tier: 2, category: "nature", sceneEmoji: "💧", color: "#0ea5e9",
    prompt: "✨ きれいな かわで およぐのは だれ？",
    chunks: [
      [{ base: "きれいな" }],
      [{ base: "川", ruby: "かわ" }, { base: "で" }],
      [{ base: "さかなが" }],
      [{ base: "すいすい" }],
      [{ base: "およぐ。" }]
    ],
    answer: { id: "fish", emoji: "🐟", label: "さかな" },
    distractors: [
      { id: "bird", emoji: "🐦", label: "とり" },
      { id: "car", emoji: "🚗", label: "くるま" }
    ]
  },
  {
    id: "t2_sky_bird", tier: 2, category: "nature", sceneEmoji: "☁️", color: "#38bdf8",
    prompt: "✨ あおい そらを とぶのは だれかな？",
    chunks: [
      [{ base: "青", ruby: "あお" }, { base: "い" }],
      [{ base: "空", ruby: "そら" }, { base: "を" }],
      [{ base: "小", ruby: "ちい" }, { base: "さな" }],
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
    id: "t2_dog_park", tier: 2, category: "nature", sceneEmoji: "🌳", color: "#fb923c",
    prompt: "✨ きの したで はしるのは だれかな？",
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

  // --- Tier 2: 2文構成ミニ物語 (story) ---
  {
    id: "t2_flower_water", tier: 2, category: "story", sceneEmoji: "🪴", color: "#ec4899",
    prompt: "✨ みずを あげて さいたのは なにかな？",
    chunks: [
      [{ base: "赤", ruby: "あか" }, { base: "い" }],
      [{ base: "花", ruby: "はな" }, { base: "に" }],
      [{ base: "水", ruby: "みず" }, { base: "を" }],
      [{ base: "あげた。" }],
      [{ base: "にっこり" }],
      [{ base: "さいた。" }]
    ],
    answer: { id: "flower", emoji: "🌷", label: "はな" },
    distractors: [
      { id: "book", emoji: "📖", label: "ほん" },
      { id: "shoe", emoji: "👟", label: "くつ" }
    ]
  },
  {
    id: "t2_bug_forest", tier: 2, category: "story", sceneEmoji: "🌲", color: "#22c55e",
    prompt: "✨ もりの いしの したで みつけたのは？",
    chunks: [
      [{ base: "森", ruby: "もり" }, { base: "の" }],
      [{ base: "石", ruby: "いし" }, { base: "を" }],
      [{ base: "どかした。" }],
      [{ base: "下", ruby: "した" }, { base: "で" }],
      [{ base: "虫", ruby: "むし" }, { base: "を" }],
      [{ base: "見", ruby: "み" }, { base: "つけた！" }]
    ],
    answer: { id: "bug", emoji: "🐞", label: "むし" },
    distractors: [
      { id: "bird", emoji: "🐦", label: "とり" },
      { id: "fish", emoji: "🐟", label: "さかな" }
    ]
  },
  {
    id: "t2_rain_rainbow", tier: 2, category: "story", sceneEmoji: "🌦️", color: "#a78bfa",
    prompt: "✨ あめの あとに そらへ でたのは？",
    chunks: [
      [{ base: "雨", ruby: "あめ" }, { base: "が" }],
      [{ base: "やんだ。" }],
      [{ base: "青", ruby: "あお" }, { base: "い" }],
      [{ base: "空", ruby: "そら" }, { base: "に" }],
      [{ base: "にじが" }],
      [{ base: "出", ruby: "で" }, { base: "たよ！" }]
    ],
    answer: { id: "rainbow", emoji: "🌈", label: "にじ" },
    distractors: [
      { id: "thunder", emoji: "⚡", label: "かみなり" },
      { id: "snow", emoji: "❄️", label: "ゆき" }
    ]
  },

  // --- Tier 2: ことばあそび (wordplay) ---
  {
    id: "t2_wordplay_shell", tier: 2, category: "wordplay", sceneEmoji: "🏖️", color: "#38bdf8",
    prompt: "✨ みっつ かぞえた たからものは？",
    chunks: [
      [{ base: "白", ruby: "しろ" }, { base: "い" }],
      [{ base: "貝", ruby: "かい" }, { base: "がら" }],
      [{ base: "一", ruby: "ひと" }, { base: "つ" }],
      [{ base: "二", ruby: "ふた" }, { base: "つ" }],
      [{ base: "三", ruby: "みっ" }, { base: "つ！" }]
    ],
    answer: { id: "shell", emoji: "🐚", label: "かいがら" },
    distractors: [
      { id: "gem", emoji: "💎", label: "ほうせき" },
      { id: "leaf", emoji: "🍀", label: "はっぱ" }
    ]
  },
  {
    id: "t2_wordplay_bamboo", tier: 2, category: "wordplay", sceneEmoji: "🌬️", color: "#10b981",
    prompt: "✨ さらさら おとが なるのは なに？",
    chunks: [
      [{ base: "竹", ruby: "たけ" }, { base: "の" }],
      [{ base: "林", ruby: "はやし" }, { base: "で" }],
      [{ base: "さらさら" }],
      [{ base: "すてきな" }],
      [{ base: "音", ruby: "おと" }, { base: "だよ。" }]
    ],
    answer: { id: "bamboo", emoji: "🎋", label: "たけ" },
    distractors: [
      { id: "bell", emoji: "🔔", label: "べる" },
      { id: "car", emoji: "🚗", label: "くるま" }
    ]
  },
  {
    id: "t2_wordplay_car", tier: 2, category: "wordplay", sceneEmoji: "🚦", color: "#ef4444",
    prompt: "✨ ぶっぶーと まちを はしるのは？",
    chunks: [
      [{ base: "赤", ruby: "あか" }, { base: "い" }],
      [{ base: "車", ruby: "くるま" }, { base: "が" }],
      [{ base: "ぶっぶー" }],
      [{ base: "町", ruby: "まち" }, { base: "を" }],
      [{ base: "はしる。" }]
    ],
    answer: { id: "car", emoji: "🚗", label: "くるま" },
    distractors: [
      { id: "ship", emoji: "🚢", label: "ふね" },
      { id: "bike", emoji: "🚲", label: "じてんしゃ" }
    ]
  },

  // ===== Tier 3: 小1後半（幅広い小1漢字＋2文物語・観察・季節うた・ことばあそび：12話） =====
  // --- Tier 3: 季節のうた (song) ---
  {
    id: "t3_song_fireworks", tier: 3, category: "song", sceneEmoji: "🌃", color: "#f43f5e",
    prompt: "✨ どんと よぞらに さいたのは なに？",
    chunks: [
      [{ base: "よぞらに" }],
      [{ base: "大", ruby: "おお" }, { base: "きな" }],
      [{ base: "音", ruby: "おと" }, { base: "が" }],
      [{ base: "どん！" }],
      [{ base: "花", ruby: "はな" }, { base: "火", ruby: "び" }, { base: "が" }],
      [{ base: "さいたよ。" }]
    ],
    answer: { id: "fireworks", emoji: "🎆", label: "はなび" },
    distractors: [
      { id: "moon", emoji: "🌙", label: "つき" },
      { id: "balloon", emoji: "🎈", label: "ふうせん" }
    ]
  },
  {
    id: "t3_song_snowman", tier: 3, category: "song", sceneEmoji: "❄️", color: "#bae6fd",
    prompt: "✨ しろい たまを かさねて つくるのは？",
    chunks: [
      [{ base: "白", ruby: "しろ" }, { base: "い" }],
      [{ base: "玉", ruby: "たま" }, { base: "が" }],
      [{ base: "二", ruby: "ふた" }, { base: "つ。" }],
      [{ base: "目", ruby: "め" }, { base: "と" }],
      [{ base: "口", ruby: "くち" }, { base: "を" }],
      [{ base: "つけたよ。" }]
    ],
    answer: { id: "snowman", emoji: "⛄", label: "ゆきだるま" },
    distractors: [
      { id: "sunflower", emoji: "🌻", label: "ひまわり" },
      { id: "crab", emoji: "🦀", label: "かに" }
    ]
  },
  {
    id: "t3_song_chestnut", tier: 3, category: "song", sceneEmoji: "🍂", color: "#d97706",
    prompt: "✨ あきの はやしで おちたのは なに？",
    chunks: [
      [{ base: "あきの" }],
      [{ base: "林", ruby: "はやし" }, { base: "で" }],
      [{ base: "ころころ" }],
      [{ base: "土", ruby: "つち" }, { base: "に" }],
      [{ base: "くりが" }],
      [{ base: "おちたよ。" }]
    ],
    answer: { id: "chestnut", emoji: "🌰", label: "くり" },
    distractors: [
      { id: "strawberry", emoji: "🍓", label: "いちご" },
      { id: "peach", emoji: "🍑", label: "もも" }
    ]
  },

  // --- Tier 3: 生き物観察 (nature) ---
  {
    id: "t3_nature_elephant", tier: 3, category: "nature", sceneEmoji: "🌍", color: "#38bdf8",
    prompt: "✨ はなで みずを かける どうぶつは？",
    chunks: [
      [{ base: "大", ruby: "おお" }, { base: "きな" }],
      [{ base: "耳", ruby: "みみ" }, { base: "と" }],
      [{ base: "足", ruby: "あし" }, { base: "だよ。" }],
      [{ base: "水", ruby: "みず" }, { base: "を" }],
      [{ base: "はなで" }],
      [{ base: "かけるよ。" }]
    ],
    answer: { id: "elephant", emoji: "🐘", label: "ぞう" },
    distractors: [
      { id: "giraffe", emoji: "🦒", label: "きりん" },
      { id: "fox", emoji: "🦊", label: "きつね" }
    ]
  },
  {
    id: "t3_nature_giraffe", tier: 3, category: "nature", sceneEmoji: "🌳", color: "#f59e0b",
    prompt: "✨ きの はっぱを たべる どうぶつは？",
    chunks: [
      [{ base: "ながい" }],
      [{ base: "足", ruby: "あし" }, { base: "と" }],
      [{ base: "くびだよ。" }],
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
    id: "t3_nature_penguin", tier: 3, category: "nature", sceneEmoji: "🧊", color: "#60a5fa",
    prompt: "✨ よちよち あるき およぐ いきものは？",
    chunks: [
      [{ base: "白", ruby: "しろ" }, { base: "い" }],
      [{ base: "おなかで" }],
      [{ base: "よちよち。" }],
      [{ base: "水", ruby: "みず" }, { base: "の" }],
      [{ base: "中", ruby: "なか" }, { base: "で" }],
      [{ base: "およぐよ。" }]
    ],
    answer: { id: "penguin", emoji: "🐧", label: "ぺんぎん" },
    distractors: [
      { id: "lion", emoji: "🦁", label: "らいおん" },
      { id: "camel", emoji: "🐪", label: "らくだ" }
    ]
  },

  // --- Tier 3: 2文構成ミニ物語 (story) ---
  {
    id: "t3_story_rocket", tier: 3, category: "story", sceneEmoji: "🌌", color: "#818cf8",
    prompt: "✨ つきまで とんで いったのは なに？",
    chunks: [
      [{ base: "赤", ruby: "あか" }, { base: "い" }],
      [{ base: "火", ruby: "ひ" }, { base: "が" }],
      [{ base: "ごおっ！" }],
      [{ base: "空", ruby: "そら" }, { base: "の" }],
      [{ base: "月", ruby: "つき" }, { base: "まで" }],
      [{ base: "とんだよ！" }]
    ],
    answer: { id: "rocket", emoji: "🚀", label: "ろけっと" },
    distractors: [
      { id: "bike", emoji: "🚲", label: "じてんしゃ" },
      { id: "bus", emoji: "🚌", label: "ばす" }
    ]
  },
  {
    id: "t3_story_butterfly", tier: 3, category: "story", sceneEmoji: "🌼", color: "#facc15",
    prompt: "✨ はなで そっと やすんだのは だれ？",
    chunks: [
      [{ base: "草", ruby: "くさ" }, { base: "の" }],
      [{ base: "花", ruby: "はな" }, { base: "を" }],
      [{ base: "見", ruby: "み" }, { base: "つけた。" }],
      [{ base: "ちょうが" }],
      [{ base: "そっと" }],
      [{ base: "休", ruby: "やす" }, { base: "んだよ。" }]
    ],
    answer: { id: "butterfly", emoji: "🦋", label: "ちょう" },
    distractors: [
      { id: "ant", emoji: "🐜", label: "あり" },
      { id: "turtle", emoji: "🐢", label: "かめ" }
    ]
  },
  {
    id: "t3_story_school_book", tier: 3, category: "story", sceneEmoji: "🏫", color: "#6366f1",
    prompt: "✨ がっこうへ もって いくのは なに？",
    chunks: [
      [{ base: "早", ruby: "はや" }, { base: "く" }],
      [{ base: "学", ruby: "がっ" }, { base: "校", ruby: "こう" }, { base: "へ" }],
      [{ base: "いこう。" }],
      [{ base: "手", ruby: "て" }, { base: "に" }],
      [{ base: "本", ruby: "ほん" }, { base: "を" }],
      [{ base: "もったよ。" }]
    ],
    answer: { id: "book", emoji: "📖", label: "ほん" },
    distractors: [
      { id: "umbrella", emoji: "☂️", label: "かさ" },
      { id: "ball", emoji: "⚽", label: "ぼーる" }
    ]
  },

  // --- Tier 3: ことばあそび (wordplay) ---
  {
    id: "t3_wordplay_watermelon", tier: 3, category: "wordplay", sceneEmoji: "🏖️", color: "#22c55e",
    prompt: "✨ なかが あかい くだものは なにかな？",
    chunks: [
      [{ base: "そとは" }],
      [{ base: "みどり、" }],
      [{ base: "中", ruby: "なか" }, { base: "は" }],
      [{ base: "赤", ruby: "あか" }, { base: "いよ。" }],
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
    id: "t3_wordplay_clock", tier: 3, category: "wordplay", sceneEmoji: "🏠", color: "#fbbf24",
    prompt: "✨ なんじか おしえて くれるものは？",
    chunks: [
      [{ base: "かちこち" }],
      [{ base: "音", ruby: "おと" }, { base: "で" }],
      [{ base: "右", ruby: "みぎ" }, { base: "へ" }],
      [{ base: "まわる。" }],
      [{ base: "なんじか" }],
      [{ base: "おしえるよ。" }]
    ],
    answer: { id: "clock", emoji: "⏰", label: "とけい" },
    distractors: [
      { id: "pencil", emoji: "✏️", label: "えんぴつ" },
      { id: "bag", emoji: "🎒", label: "かばん" }
    ]
  },
  {
    id: "t3_wordplay_balloon", tier: 3, category: "wordplay", sceneEmoji: "☁️", color: "#f472b6",
    prompt: "✨ いとを もつと ふわふわ うくのは？",
    chunks: [
      [{ base: "糸", ruby: "いと" }, { base: "を" }],
      [{ base: "手", ruby: "て" }, { base: "で" }],
      [{ base: "もつよ。" }],
      [{ base: "右", ruby: "みぎ" }, { base: "へ" }],
      [{ base: "左", ruby: "ひだり" }, { base: "へ" }],
      [{ base: "ふわふわ！" }]
    ],
    answer: { id: "balloon", emoji: "🎈", label: "ふうせん" },
    distractors: [
      { id: "ball", emoji: "⚽", label: "ぼーる" },
      { id: "key", emoji: "🔑", label: "かぎ" }
    ]
  }
];

const SMALL_YOON_KANA = new Set([
  "ゃ", "ゅ", "ょ", "ぁ", "ぃ", "ぅ", "ぇ", "ぉ", "ゎ",
  "ャ", "ュ", "ョ", "ァ", "ィ", "ゥ", "ェ", "ォ", "ヮ"
]);
const PUNCT_CHAR_RE = /[。、！？!?・「」『』\s　]/;

/**
 * 1文節のセグメント配列から、音声読み上げ用のひらがな文字列を生成する。
 */
export function chunkToReadingText(chunk) {
  return chunk.map((seg) => seg.ruby || seg.base).join("");
}

/**
 * ひらがな・カタカナ文字列をモーラ（拍）単位と句読点トークンに分割する。
 * 拗音（ゃゅょ等）は直前の文字と結合して1拍扱いとする。
 */
export function splitReadingTokens(text) {
  const tokens = [];
  for (const ch of text) {
    if (PUNCT_CHAR_RE.test(ch)) {
      tokens.push({ type: "punct", text: ch });
    } else if (SMALL_YOON_KANA.has(ch) && tokens.length > 0 && tokens[tokens.length - 1].type === "mora") {
      tokens[tokens.length - 1].text += ch;
    } else {
      tokens.push({ type: "mora", text: ch });
    }
  }
  return tokens;
}

/**
 * 1文節の読みをモーラ（拍）単位の配列へ分割する。
 * 拗音（ゃゅょ等）は直前の文字と結合して1拍扱いとし、句読点・空白は除外する。
 */
export function splitChunkMoras(chunk) {
  const raw = typeof chunk === "string"
    ? chunk
    : chunkToReadingText(Array.isArray(chunk) ? chunk : []);
  return splitReadingTokens(raw)
    .filter((tok) => tok.type === "mora")
    .map((tok) => tok.text);
}

/**
 * 初見一発正解数に基づいてセッションの獲得スター数（1〜3）を算出する。
 */
export function computeReadSessionStars(firstTryHits) {
  return Math.max(1, Math.min(3, Math.ceil(firstTryHits / 1.5)));
}

export const RHYTHM_LABELS = Object.freeze({
  PERFECT: "♪ ぴったりリズム！",
  FLUENT: "⚡ すらすら！",
  CAREFUL: "🐢 じっくりていねい！"
});

/**
 * 1文節のお手本読み上げ目安時間（ms）をモーラ数と末尾句読点ポーズから算出する。
 */
export function computeChunkSpeechDurationMs(chunk) {
  const moras = splitChunkMoras(chunk);
  const reading = chunkToReadingText(Array.isArray(chunk) ? chunk : []);
  const pauseMs = /[。！？!?]$/.test(reading)
    ? 240
    : (/[、]$/.test(reading) ? 150 : 90);
  return {
    moraCount: Math.max(1, moras.length),
    moraStepMs: 135,
    pauseMs,
    totalMs: Math.max(1, moras.length) * 135 + pauseMs
  };
}

/**
 * 各文節の所要時間（ms）とストーリーのモーラ数・DDA Tierから
 * 音読リズム星評価（★1〜3）と肯定ラベルを純粋に算出する。
 * @param {number[]} chunkDeltasMs - 文節ごとの実測所要時間（ms）
 * @param {object} story - 対象ストーリー
 * @param {number} maxTier - 現在のDDA maxTier（1..3）
 */
export function evaluateReadRhythm(chunkDeltasMs, story, maxTier = 1) {
  const tier = Number(maxTier) >= 2 ? 2 : 1;
  const minGood = tier === 1 ? 360 : 240;
  const maxGood = tier === 1 ? 950 : 700;
  const mashLimit = Math.round(minGood * 0.55);

  const list = Array.isArray(chunkDeltasMs) ? chunkDeltasMs : [];
  const chunks = Array.isArray(story?.chunks) ? story.chunks : [];
  const rates = [];

  for (let i = 0; i < list.length; i++) {
    const raw = Number(list[i]);
    if (!Number.isFinite(raw) || raw <= 0) continue;
    const clampedMs = Math.min(15000, Math.max(20, raw));
    const chunk = chunks[i];
    const moraCount = chunk ? Math.max(1, splitChunkMoras(chunk).length) : 3;
    rates.push(clampedMs / moraCount);
  }

  if (rates.length === 0) {
    return {
      stars: 1,
      label: RHYTHM_LABELS.CAREFUL,
      avgMsPerMora: 0,
      cv: 0,
      zone: "slow",
      inBand: false,
      isMash: false
    };
  }

  const meanRate = rates.reduce((a, b) => a + b, 0) / rates.length;
  const variance = rates.reduce((a, r) => a + (r - meanRate) ** 2, 0) / rates.length;
  const cv = meanRate > 0 ? Math.sqrt(variance) / meanRate : 0;

  const inBand = meanRate >= minGood && meanRate <= maxGood;
  const isMash = meanRate < mashLimit;
  const zone = meanRate < minGood ? "fast" : (meanRate > maxGood ? "slow" : "ideal");

  let stars = 1;
  if (isMash) {
    stars = 1;
  } else if (inBand) {
    if (cv <= 0.30) stars = 3;
    else if (cv <= 0.55) stars = 2;
    else stars = 1;
  } else if (zone === "fast") {
    stars = (cv <= 0.35 && meanRate >= minGood * 0.72) ? 2 : 1;
  } else {
    stars = cv <= 0.35 ? 2 : 1;
  }

  let label;
  if (stars === 3 || (inBand && cv <= 0.45)) {
    label = RHYTHM_LABELS.PERFECT;
  } else if (zone === "fast" || meanRate <= (minGood + maxGood) / 2) {
    label = RHYTHM_LABELS.FLUENT;
  } else {
    label = RHYTHM_LABELS.CAREFUL;
  }

  return {
    stars,
    label,
    avgMsPerMora: Math.round(meanRate),
    cv: Math.round(cv * 100) / 100,
    zone,
    inBand,
    isMash
  };
}

/**
 * クイズ初見正解数・各話の音読リズム評価・合計モーラ数から
 * セッション全体の獲得スター数とフィナーレ／リザルト用サマリーを算出する。
 */
export function computeReadSessionSummary({ firstTryHits = 0, storyRhythms = [], totalMoras = 0 } = {}) {
  const safeHits = Math.max(0, Math.min(4, Number.isFinite(Number(firstTryHits)) ? Number(firstTryHits) : 0));
  const safeMoras = Math.max(0, Math.round(Number.isFinite(Number(totalMoras)) ? Number(totalMoras) : 0));
  const rhythmList = Array.isArray(storyRhythms) ? storyRhythms : [];

  const rhythmStarsList = rhythmList.map((r) => {
    const val = typeof r === "number" ? r : r?.stars;
    const n = Number.isFinite(Number(val)) ? Math.round(Number(val)) : 1;
    return Math.max(1, Math.min(3, n));
  });

  const avgRhythmStars = rhythmStarsList.length > 0
    ? Math.max(1, Math.min(3, Math.round(rhythmStarsList.reduce((a, b) => a + b, 0) / rhythmStarsList.length)))
    : 1;

  let rhythmLabel = RHYTHM_LABELS.CAREFUL;
  const labelCounts = new Map();
  for (const r of rhythmList) {
    if (r && typeof r === "object" && typeof r.label === "string") {
      labelCounts.set(r.label, (labelCounts.get(r.label) || 0) + 1);
    }
  }
  if (labelCounts.size > 0) {
    let bestCount = -1;
    for (const [lbl, cnt] of labelCounts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        rhythmLabel = lbl;
      }
    }
  } else {
    rhythmLabel = avgRhythmStars === 3
      ? RHYTHM_LABELS.PERFECT
      : (avgRhythmStars === 2 ? RHYTHM_LABELS.FLUENT : RHYTHM_LABELS.CAREFUL);
  }

  let starsEarned;
  if (rhythmStarsList.length === 0) {
    starsEarned = computeReadSessionStars(safeHits);
  } else {
    const quizScore = safeHits / 4;
    const rhythmScore = (avgRhythmStars - 1) / 2;
    const combined = quizScore * 0.6 + rhythmScore * 0.4;
    starsEarned = Math.max(1, Math.min(3, Math.round(1 + combined * 2)));
  }

  const moraPart = safeMoras > 0 ? `（${safeMoras}もじ）` : "";
  const customMessage = starsEarned === 3
    ? `4わ${moraPart} ぜんぶ よめたよ！ すごーい！！`
    : starsEarned === 2
      ? `4わ${moraPart} じょうずに よめたね！`
      : `4わ${moraPart} さいごまで よみきったね！`;

  return {
    starsEarned,
    avgRhythmStars,
    rhythmLabel,
    totalMoras: safeMoras,
    customMessage
  };
}

/**
 * 1話全体の音声読み上げ用テキストを生成する。
 */
export function storyToFullReading(story) {
  return story.chunks.map(chunkToReadingText).join(" ");
}

function shuffleInPlace(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/**
 * DDA maxTier に応じて重複なしで指定話数を選出する。
 * maxTier > 1 の場合は導入1話目を低めTier(tier <= maxTier - 1)、
 * 残り枠を現在maxTier(tier === maxTier)優先とし、4ジャンル分散とanswer.id非重複を両立する。
 */
export function selectReadDeck(maxTier, count = 4, rng = Math.random) {
  const targetCount = Math.max(0, Math.min(count, READ_STORIES.length));
  if (targetCount === 0) return [];

  const eligible = READ_STORIES.filter((s) => s.tier <= maxTier);
  const pool = shuffleInPlace(
    (eligible.length >= targetCount ? eligible : READ_STORIES).slice(),
    rng
  );

  const selected = [];
  const usedIds = new Set();
  const usedAnswerIds = new Set();
  const categoryCounts = new Map();

  const pickBest = (candidates) => {
    let best = null;
    let bestRank = Infinity;
    for (const s of candidates) {
      if (usedIds.has(s.id)) continue;
      const dupAnswer = usedAnswerIds.has(s.answer.id) ? 1 : 0;
      const catCount = categoryCounts.get(s.category) || 0;
      const rank = dupAnswer * 1000 + catCount;
      if (rank < bestRank) {
        bestRank = rank;
        best = s;
        if (rank === 0) break;
      }
    }
    return best;
  };

  const commit = (story) => {
    if (!story) return false;
    selected.push(story);
    usedIds.add(story.id);
    usedAnswerIds.add(story.answer.id);
    categoryCounts.set(story.category, (categoryCounts.get(story.category) || 0) + 1);
    return true;
  };

  const lowerTierPool = maxTier > 1 ? pool.filter((s) => s.tier <= maxTier - 1) : [];
  const currentTierPool = maxTier > 1 ? pool.filter((s) => s.tier === maxTier) : [];

  for (let slot = 0; slot < targetCount; slot++) {
    let chosen = null;
    if (maxTier > 1) {
      if (slot === 0) {
        chosen = pickBest(lowerTierPool) || pickBest(pool);
      } else {
        chosen = pickBest(currentTierPool) || pickBest(pool);
      }
    } else {
      chosen = pickBest(pool);
    }
    if (!commit(chosen)) break;
  }

  return selected;
}

/**
 * 読解クイズの選択肢（正解1＋ダミー2）をシャッフルして返す。
 */
export function buildReadQuizChoices(story, rng = Math.random) {
  const list = [
    { ...story.answer, isCorrect: true },
    ...story.distractors.map((d) => ({ ...d, isCorrect: false }))
  ];
  return shuffleInPlace(list, rng);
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

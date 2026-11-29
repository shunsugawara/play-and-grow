/**
 * 不思議な宇宙の生き物「ルミーズ（Lumies）」18体の定義＆プロシージャルSVGジェネレータ
 * 外部画像ファイルに一切依存せず、くっきり可愛い生き物を描画する。
 */

export const CREATURES = [
  {
    id: "lumi_bunny",
    name: "ぴょんルミ",
    desc: "ながい おみみで ほしの おとを きくよ",
    color: "#38bdf8",
    accent: "#fde047",
    pastel: "#dbeafe",
    body: "round",
    ears: "long",
    deco: "star"
  },
  {
    id: "lumi_jelly",
    name: "ぷかクラゲ",
    desc: "うちゅうの なみを ふわふわ およぐよ",
    color: "#f472b6",
    accent: "#bae6fd",
    pastel: "#fce7f3",
    body: "dome",
    ears: "none",
    deco: "tentacles"
  },
  {
    id: "lumi_owl",
    name: "ホーほし",
    desc: "よぞらを みまもる ものしりさん",
    color: "#a78bfa",
    accent: "#fef08a",
    pastel: "#ede9fe",
    body: "oval",
    ears: "tuft",
    deco: "wings"
  },
  {
    id: "lumi_fox",
    name: "こんルミ",
    desc: "ふさふさ しっぽが きらっと ひかるよ",
    color: "#fb923c",
    accent: "#fef3c7",
    pastel: "#ffedd5",
    body: "round",
    ears: "pointy",
    deco: "tail"
  },
  {
    id: "lumi_penguin",
    name: "ぺんお",
    desc: "こおりの ほしを すいすい すべるよ",
    color: "#60a5fa",
    accent: "#ffffff",
    pastel: "#e0f2fe",
    body: "oval",
    ears: "none",
    deco: "crown"
  },
  {
    id: "lumi_cat",
    name: "にゃんルミ",
    desc: "あたまの わっかが チャームポイント",
    color: "#c084fc",
    accent: "#f9a8d4",
    pastel: "#f3e8ff",
    body: "round",
    ears: "pointy",
    deco: "halo"
  },
  {
    id: "lumi_sprout",
    name: "めばえっち",
    desc: "げんきな はっぱが ぴょこんと はえた",
    color: "#34d399",
    accent: "#fde047",
    pastel: "#d1fae5",
    body: "blob",
    ears: "leaf",
    deco: "blush"
  },
  {
    id: "lumi_comet",
    name: "ぴかぼし",
    desc: "ながれぼしと いっしょに かけるよ",
    color: "#fde047",
    accent: "#fb7185",
    pastel: "#fef9c3",
    body: "star",
    ears: "none",
    deco: "ring"
  },
  {
    id: "lumi_whale",
    name: "ぷしゅくじら",
    desc: "みずの しぶきで にじを つくるよ",
    color: "#22d3ee",
    accent: "#e0f2fe",
    pastel: "#cffafe",
    body: "blob",
    ears: "none",
    deco: "fountain"
  },
  {
    id: "lumi_bear",
    name: "くまるみ",
    desc: "ほしの みつが だいすきな やさしいこ",
    color: "#f59e0b",
    accent: "#fde68a",
    pastel: "#fef3c7",
    body: "round",
    ears: "round",
    deco: "star"
  },
  {
    id: "lumi_dragon",
    name: "ちびドラ",
    desc: "ちいさな つばさで どこまでも とぶよ",
    color: "#10b981",
    accent: "#f472b6",
    pastel: "#dcfce7",
    body: "oval",
    ears: "horn",
    deco: "wings"
  },
  {
    id: "lumi_cloud",
    name: "もこぐも",
    desc: "わたあめみたいに ふわふわ やわらかい",
    color: "#e2e8f0",
    accent: "#38bdf8",
    pastel: "#e0f2fe",
    body: "cloud",
    ears: "none",
    deco: "halo"
  },
  {
    id: "lumi_crystal",
    name: "きらりん",
    desc: "きれいな ひかりを あつめる ほうせき",
    color: "#818cf8",
    accent: "#67e8f9",
    pastel: "#e0e7ff",
    body: "diamond",
    ears: "none",
    deco: "crown"
  },
  {
    id: "lumi_frog",
    name: "けろルミ",
    desc: "おおきく ジャンプして ほしに タッチ",
    color: "#4ade80",
    accent: "#fef08a",
    pastel: "#dcfce7",
    body: "blob",
    ears: "round",
    deco: "crown"
  },
  {
    id: "lumi_moth",
    name: "はなちょう",
    desc: "にじいろの はねで ゆらゆら おどる",
    color: "#fb7185",
    accent: "#fde047",
    pastel: "#ffe4e6",
    body: "oval",
    ears: "antenna",
    deco: "wings"
  },
  {
    id: "lumi_octo",
    name: "たこルミ",
    desc: "8ほんの あしで リズムを とるよ",
    color: "#f97316",
    accent: "#fed7aa",
    pastel: "#ffedd5",
    body: "dome",
    ears: "none",
    deco: "tentacles"
  },
  {
    id: "lumi_unicorn",
    name: "ゆにルミ",
    desc: "ふしぎな つのから キラキラが でるよ",
    color: "#f0abfc",
    accent: "#38bdf8",
    pastel: "#fae8ff",
    body: "round",
    ears: "horn",
    deco: "ring"
  },
  {
    id: "lumi_king",
    name: "ルミおうさま",
    desc: "おほしさまの おうかんを もつ リーダー",
    color: "#facc15",
    accent: "#a855f7",
    pastel: "#fef9c3",
    body: "star",
    ears: "none",
    deco: "crown"
  }
];

export const CREATURE_IDS = CREATURES.map((c) => c.id);

export function getCreatureById(id) {
  return CREATURES.find((c) => c.id === id) || CREATURES[0];
}

function buildSilhouetteParts(creature) {
  const fill = "#cbd5e1";
  const sub = "#e2e8f0";
  let back = "";
  let ears = "";
  let body = "";

  if (creature.deco === "wings") {
    back += `<ellipse cx="22" cy="64" rx="16" ry="11" transform="rotate(-22 22 64)" fill="${sub}"/>`;
    back += `<ellipse cx="98" cy="64" rx="16" ry="11" transform="rotate(22 98 64)" fill="${sub}"/>`;
  } else if (creature.deco === "tail") {
    back += `<ellipse cx="96" cy="80" rx="16" ry="10" transform="rotate(-25 96 80)" fill="${fill}"/>`;
  } else if (creature.deco === "ring") {
    back += `<ellipse cx="60" cy="70" rx="50" ry="14" transform="rotate(-14 60 70)" fill="none" stroke="${sub}" stroke-width="5"/>`;
  } else if (creature.deco === "tentacles") {
    back += `<path d="M36 86 Q32 104 40 108 M50 90 Q48 108 55 110 M70 90 Q72 108 65 110 M84 86 Q88 104 80 108" stroke="${fill}" stroke-width="6" stroke-linecap="round" fill="none"/>`;
  }

  if (creature.ears === "long") {
    ears = `
      <ellipse cx="44" cy="24" rx="9" ry="20" transform="rotate(-10 44 24)" fill="${fill}"/>
      <ellipse cx="76" cy="24" rx="9" ry="20" transform="rotate(10 76 24)" fill="${fill}"/>
    `;
  } else if (creature.ears === "pointy") {
    ears = `
      <polygon points="30,52 38,20 54,42" fill="${fill}"/>
      <polygon points="90,52 82,20 66,42" fill="${fill}"/>
    `;
  } else if (creature.ears === "round") {
    ears = `
      <circle cx="34" cy="38" r="12" fill="${fill}"/>
      <circle cx="86" cy="38" r="12" fill="${fill}"/>
    `;
  } else if (creature.ears === "tuft") {
    ears = `
      <polygon points="34,42 30,22 48,34" fill="${fill}"/>
      <polygon points="86,42 90,22 72,34" fill="${fill}"/>
    `;
  } else if (creature.ears === "leaf") {
    ears = `
      <path d="M60 36 Q52 16 38 18 Q44 34 60 36 Z" fill="${fill}"/>
      <path d="M60 36 Q68 14 82 18 Q76 34 60 36 Z" fill="${sub}"/>
    `;
  } else if (creature.ears === "horn") {
    ears = `<polygon points="60,10 51,38 69,38" fill="${fill}"/>`;
  } else if (creature.ears === "antenna") {
    ears = `
      <path d="M48 38 Q40 20 32 18" stroke="${fill}" stroke-width="4" fill="none" stroke-linecap="round"/>
      <circle cx="32" cy="18" r="5" fill="${fill}"/>
      <path d="M72 38 Q80 20 88 18" stroke="${fill}" stroke-width="4" fill="none" stroke-linecap="round"/>
      <circle cx="88" cy="18" r="5" fill="${fill}"/>
    `;
  }

  if (creature.body === "round") {
    body = `<circle cx="60" cy="66" r="34" fill="${fill}"/>`;
  } else if (creature.body === "oval") {
    body = `<ellipse cx="60" cy="68" rx="31" ry="36" fill="${fill}"/>`;
  } else if (creature.body === "dome") {
    body = `<path d="M26 78 C26 34 94 34 94 78 C94 90 26 90 26 78 Z" fill="${fill}"/>`;
  } else if (creature.body === "blob") {
    body = `<path d="M24 76 C22 44 42 32 60 34 C78 32 98 44 96 76 C94 94 26 94 24 76 Z" fill="${fill}"/>`;
  } else if (creature.body === "star") {
    body = `<polygon points="60,20 72,46 100,50 79,69 85,98 60,84 35,98 41,69 20,50 48,46" fill="${fill}" stroke="${fill}" stroke-width="6" stroke-linejoin="round"/>`;
  } else if (creature.body === "cloud") {
    body = `
      <circle cx="40" cy="70" r="20" fill="${fill}"/>
      <circle cx="60" cy="56" r="24" fill="${fill}"/>
      <circle cx="80" cy="70" r="20" fill="${fill}"/>
      <rect x="38" y="66" width="44" height="24" rx="12" fill="${fill}"/>
    `;
  } else {
    body = `<polygon points="60,24 94,64 60,104 26,64" fill="${fill}" stroke="${sub}" stroke-width="3" stroke-linejoin="round"/>`;
  }

  return `${back}${ears}${body}`;
}

export function renderCreatureSVG(creature, unlocked = true) {
  if (!unlocked) {
    const pastelBg = creature.pastel || "#e0f2fe";
    return `
      <svg viewBox="0 0 120 120" class="creature-svg locked" aria-hidden="true">
        <circle cx="60" cy="62" r="48" fill="${pastelBg}" opacity="0.72"/>
        <g opacity="0.78">
          ${buildSilhouetteParts(creature)}
        </g>
        <circle cx="60" cy="66" r="14" fill="#ffffff" opacity="0.88" stroke="#94a3b8" stroke-width="2" stroke-dasharray="3 3"/>
        <text x="60" y="72" text-anchor="middle" fill="#64748b" font-size="18" font-weight="900">?</text>
      </svg>
    `;
  }

  const c = creature.color;
  const a = creature.accent;

  let backPart = "";
  let earsPart = "";
  let bodyPart = "";
  let decoPart = "";

  // 背面パーツ（羽・しっぽ・リング）
  if (creature.deco === "wings") {
    backPart += `<ellipse cx="22" cy="64" rx="16" ry="11" transform="rotate(-22 22 64)" fill="${a}" opacity="0.9"/>`;
    backPart += `<ellipse cx="98" cy="64" rx="16" ry="11" transform="rotate(22 98 64)" fill="${a}" opacity="0.9"/>`;
  } else if (creature.deco === "tail") {
    backPart += `<ellipse cx="96" cy="80" rx="16" ry="10" transform="rotate(-25 96 80)" fill="${c}"/>`;
    backPart += `<circle cx="106" cy="74" r="6" fill="${a}"/>`;
  } else if (creature.deco === "ring") {
    backPart += `<ellipse cx="60" cy="70" rx="50" ry="14" transform="rotate(-14 60 70)" fill="none" stroke="${a}" stroke-width="5" opacity="0.85"/>`;
  } else if (creature.deco === "tentacles") {
    backPart += `
      <path d="M36 86 Q32 104 40 108 M50 90 Q48 108 55 110 M70 90 Q72 108 65 110 M84 86 Q88 104 80 108"
            stroke="${a}" stroke-width="6" stroke-linecap="round" fill="none"/>
    `;
  }

  // 耳・角・葉っぱ
  if (creature.ears === "long") {
    earsPart = `
      <ellipse cx="44" cy="24" rx="9" ry="20" transform="rotate(-10 44 24)" fill="${c}"/>
      <ellipse cx="44" cy="25" rx="4.5" ry="12" transform="rotate(-10 44 25)" fill="${a}"/>
      <ellipse cx="76" cy="24" rx="9" ry="20" transform="rotate(10 76 24)" fill="${c}"/>
      <ellipse cx="76" cy="25" rx="4.5" ry="12" transform="rotate(10 76 25)" fill="${a}"/>
    `;
  } else if (creature.ears === "pointy") {
    earsPart = `
      <polygon points="30,52 38,20 54,42" fill="${c}"/>
      <polygon points="35,47 40,29 49,42" fill="${a}"/>
      <polygon points="90,52 82,20 66,42" fill="${c}"/>
      <polygon points="85,47 80,29 71,42" fill="${a}"/>
    `;
  } else if (creature.ears === "round") {
    earsPart = `
      <circle cx="34" cy="38" r="12" fill="${c}"/><circle cx="34" cy="38" r="6" fill="${a}"/>
      <circle cx="86" cy="38" r="12" fill="${c}"/><circle cx="86" cy="38" r="6" fill="${a}"/>
    `;
  } else if (creature.ears === "tuft") {
    earsPart = `
      <polygon points="34,42 30,22 48,34" fill="${a}"/>
      <polygon points="86,42 90,22 72,34" fill="${a}"/>
    `;
  } else if (creature.ears === "leaf") {
    earsPart = `
      <path d="M60 36 Q52 16 38 18 Q44 34 60 36 Z" fill="${a}"/>
      <path d="M60 36 Q68 14 82 18 Q76 34 60 36 Z" fill="#86efac"/>
    `;
  } else if (creature.ears === "horn") {
    earsPart = `
      <polygon points="60,10 51,38 69,38" fill="${a}"/>
    `;
  } else if (creature.ears === "antenna") {
    earsPart = `
      <path d="M48 38 Q40 20 32 18" stroke="${a}" stroke-width="4" fill="none" stroke-linecap="round"/>
      <circle cx="32" cy="18" r="5" fill="${a}"/>
      <path d="M72 38 Q80 20 88 18" stroke="${a}" stroke-width="4" fill="none" stroke-linecap="round"/>
      <circle cx="88" cy="18" r="5" fill="${a}"/>
    `;
  }

  // ボディ
  if (creature.body === "round") {
    bodyPart = `<circle cx="60" cy="66" r="34" fill="${c}"/>`;
  } else if (creature.body === "oval") {
    bodyPart = `<ellipse cx="60" cy="68" rx="31" ry="36" fill="${c}"/><ellipse cx="60" cy="78" rx="19" ry="20" fill="${a}" opacity="0.5"/>`;
  } else if (creature.body === "dome") {
    bodyPart = `<path d="M26 78 C26 34 94 34 94 78 C94 90 26 90 26 78 Z" fill="${c}"/>`;
  } else if (creature.body === "blob") {
    bodyPart = `<path d="M24 76 C22 44 42 32 60 34 C78 32 98 44 96 76 C94 94 26 94 24 76 Z" fill="${c}"/>`;
  } else if (creature.body === "star") {
    bodyPart = `<polygon points="60,20 72,46 100,50 79,69 85,98 60,84 35,98 41,69 20,50 48,46" fill="${c}" stroke="${c}" stroke-width="6" stroke-linejoin="round"/>`;
  } else if (creature.body === "cloud") {
    bodyPart = `
      <circle cx="40" cy="70" r="20" fill="${c}"/>
      <circle cx="60" cy="56" r="24" fill="${c}"/>
      <circle cx="80" cy="70" r="20" fill="${c}"/>
      <rect x="38" y="66" width="44" height="24" rx="12" fill="${c}"/>
    `;
  } else {
    bodyPart = `<polygon points="60,24 94,64 60,104 26,64" fill="${c}" stroke="${a}" stroke-width="3" stroke-linejoin="round"/>`;
  }

  // 上部デコレーション
  if (creature.deco === "crown") {
    decoPart = `<polygon points="44,32 48,16 56,24 60,12 64,24 72,16 76,32" fill="#fde047" stroke="#f59e0b" stroke-width="2" stroke-linejoin="round"/>`;
  } else if (creature.deco === "halo") {
    decoPart = `<ellipse cx="60" cy="22" rx="22" ry="6" fill="none" stroke="#fde047" stroke-width="4"/>`;
  } else if (creature.deco === "star") {
    decoPart = `<polygon points="60,42 62.5,47 68,47.5 64,51 65,56 60,53 55,56 56,51 52,47.5 57.5,47" fill="${a}"/>`;
  } else if (creature.deco === "fountain") {
    decoPart = `
      <path d="M60 34 Q54 18 46 20 M60 34 Q66 18 74 20" stroke="#7dd3fc" stroke-width="4" stroke-linecap="round" fill="none"/>
    `;
  }

  return `
    <svg viewBox="0 0 120 120" class="creature-svg" aria-hidden="true">
      ${backPart}
      ${earsPart}
      ${bodyPart}
      ${decoPart}
      <!-- きらきらおめめ＆にっこり -->
      <circle cx="47" cy="64" r="5.5" fill="#0f172a"/>
      <circle cx="45.2" cy="62" r="2" fill="#ffffff"/>
      <circle cx="73" cy="64" r="5.5" fill="#0f172a"/>
      <circle cx="71.2" cy="62" r="2" fill="#ffffff"/>
      <ellipse cx="38" cy="72" rx="5.5" ry="3.2" fill="#fb7185" opacity="0.55"/>
      <ellipse cx="82" cy="72" rx="5.5" ry="3.2" fill="#fb7185" opacity="0.55"/>
      <path d="M53 73 Q60 80 67 73" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round" fill="none"/>
    </svg>
  `;
}

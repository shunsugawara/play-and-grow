/**
 * 不思議な宇宙の生き物「ルミーズ（Lumies）」24体の定義＆プロシージャルSVGジェネレータ
 * 外部画像ファイルに一切依存せず、くっきり可愛い生き物を描画する。
 */

let svgGradSeq = 0;

export const CREATURES = [
  {
    id: "lumi_bunny",
    name: "ぴょんルミ",
    hiraganaName: "ぴょんるみ",
    bubbleText: "ぴょん♪",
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
    hiraganaName: "ぷかくらげ",
    bubbleText: "ぷかぷか〜",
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
    hiraganaName: "ほーほし",
    bubbleText: "ほーほー✨",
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
    hiraganaName: "こんるみ",
    bubbleText: "こんこん♪",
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
    hiraganaName: "ぺんお",
    bubbleText: "すいっ！",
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
    hiraganaName: "にゃんるみ",
    bubbleText: "にゃ〜ん💛",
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
    hiraganaName: "めばえっち",
    bubbleText: "ぐんぐん🌱",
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
    hiraganaName: "ぴかぼし",
    bubbleText: "ぴかっ⭐",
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
    hiraganaName: "ぷしゅくじら",
    bubbleText: "ぷしゅー！",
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
    hiraganaName: "くまるみ",
    bubbleText: "ぎゅっ💛",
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
    hiraganaName: "ちびどら",
    bubbleText: "がおーっ！",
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
    hiraganaName: "もこぐも",
    bubbleText: "ふわふわ〜",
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
    hiraganaName: "きらりん",
    bubbleText: "きらーん💎",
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
    hiraganaName: "けろるみ",
    bubbleText: "けろっ♪",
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
    hiraganaName: "はなちょう",
    bubbleText: "ひらひら🌸",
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
    hiraganaName: "たこるみ",
    bubbleText: "くねくね〜",
    desc: "8ほんの あしで リズムを とるよ",
    color: "#f97316",
    accent: "#fed7aa",
    pastel: "#ffedd5",
    body: "dome",
    ears: "none",
    deco: "octoArms"
  },
  {
    id: "lumi_unicorn",
    name: "ゆにルミ",
    hiraganaName: "ゆにるみ",
    bubbleText: "きらめき✨",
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
    hiraganaName: "るみおうさま",
    bubbleText: "えっへん👑",
    desc: "おほしさまの おうかんを もつ リーダー",
    color: "#facc15",
    accent: "#a855f7",
    pastel: "#fef9c3",
    body: "star",
    ears: "none",
    deco: "crown"
  },
  {
    id: "lumi_dolphin",
    name: "いるルミ",
    hiraganaName: "いるるみ",
    bubbleText: "すいすい♪",
    desc: "うちゅうの うみを じゃーんぷするよ",
    color: "#0ea5e9",
    accent: "#7dd3fc",
    pastel: "#e0f2fe",
    body: "crescent",
    ears: "fin",
    deco: "fountain"
  },
  {
    id: "lumi_heart",
    name: "はーとっち",
    hiraganaName: "はーとっち",
    bubbleText: "だいすき💛",
    desc: "やさしくて あたたかい ハートの こ",
    color: "#ec4899",
    accent: "#fde047",
    pastel: "#fce7f3",
    body: "heart",
    ears: "ribbon",
    deco: "blush"
  },
  {
    id: "lumi_mushroom",
    name: "きのルミ",
    hiraganaName: "きのるみ",
    bubbleText: "ぽこんっ",
    desc: "ほしの もりで ぽこんと そだつよ",
    color: "#ef4444",
    accent: "#fef08a",
    pastel: "#fee2e2",
    body: "mushroom",
    ears: "none",
    deco: "star"
  },
  {
    id: "lumi_sheep",
    name: "めえぐも",
    hiraganaName: "めえぐも",
    bubbleText: "もふもふ〜",
    desc: "もふもふ けいとで ゆめを まもるよ",
    color: "#fef3c7",
    accent: "#fb7185",
    pastel: "#fffbeb",
    body: "cloud",
    ears: "round",
    deco: "bell"
  },
  {
    id: "lumi_bee",
    name: "ぶんルミ",
    hiraganaName: "ぶんるみ",
    bubbleText: "ぶんぶん✨",
    desc: "ほしの みつを あつめて とぶよ",
    color: "#eab308",
    accent: "#38bdf8",
    pastel: "#fef9c3",
    body: "bee",
    ears: "antenna",
    deco: "beeWings"
  },
  {
    id: "lumi_rainbow",
    name: "にじいろルミ",
    hiraganaName: "にじいろるみ",
    bubbleText: "きらきら にじ✨",
    desc: "7いろの ひかりを はなつ まぼろしの ルミ",
    rarity: "rare",
    isRainbow: true,
    color: "#f472b6",
    accent: "#38bdf8",
    pastel: "#fdf4ff",
    body: "rainbowStar",
    ears: "horn",
    deco: "rainbowArc"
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
  let front = "";

  if (creature.deco === "wings") {
    back += `<ellipse cx="22" cy="64" rx="16" ry="11" transform="rotate(-22 22 64)" fill="${sub}"/>`;
    back += `<ellipse cx="98" cy="64" rx="16" ry="11" transform="rotate(22 98 64)" fill="${sub}"/>`;
  } else if (creature.deco === "beeWings") {
    back += `<ellipse cx="24" cy="52" rx="15" ry="9" transform="rotate(-26 24 52)" fill="${sub}"/>`;
    back += `<ellipse cx="96" cy="52" rx="15" ry="9" transform="rotate(26 96 52)" fill="${sub}"/>`;
    back += `<ellipse cx="26" cy="67" rx="10" ry="6.5" transform="rotate(-10 26 67)" fill="${sub}"/>`;
    back += `<ellipse cx="94" cy="67" rx="10" ry="6.5" transform="rotate(10 94 67)" fill="${sub}"/>`;
  } else if (creature.deco === "tail") {
    back += `<ellipse cx="96" cy="80" rx="16" ry="10" transform="rotate(-25 96 80)" fill="${fill}"/>`;
  } else if (creature.deco === "ring") {
    back += `<ellipse cx="60" cy="70" rx="50" ry="14" transform="rotate(-14 60 70)" fill="none" stroke="${sub}" stroke-width="5"/>`;
  } else if (creature.deco === "tentacles") {
    back += `<path d="M36 86 Q32 104 40 108 M50 90 Q48 108 55 110 M70 90 Q72 108 65 110 M84 86 Q88 104 80 108" stroke="${fill}" stroke-width="6" stroke-linecap="round" fill="none"/>`;
    back += `<circle cx="24" cy="96" r="4" fill="${sub}"/><circle cx="96" cy="94" r="3.5" fill="${sub}"/>`;
  } else if (creature.deco === "octoArms") {
    back += `<path d="M32 82 Q16 88 18 100 M43 86 Q35 102 43 108 M54 88 Q50 104 56 108 M66 88 Q70 104 64 108 M77 86 Q85 102 77 108 M88 82 Q104 88 102 100" stroke="${fill}" stroke-width="6" stroke-linecap="round" fill="none"/>`;
    back += `<circle cx="18" cy="100" r="3.5" fill="${sub}"/><circle cx="102" cy="100" r="3.5" fill="${sub}"/>`;
  } else if (creature.deco === "rainbowArc") {
    back += `<path d="M16 66 A44 44 0 0 1 104 66" fill="none" stroke="${sub}" stroke-width="8" stroke-linecap="round"/>`;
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
  } else if (creature.ears === "fin") {
    ears = `
      <path d="M55 36 Q66 13 78 24 Q72 34 68 38 Z" fill="${fill}"/>
      <ellipse cx="32" cy="78" rx="9" ry="5" transform="rotate(26 32 78)" fill="${sub}"/>
    `;
  } else if (creature.ears === "ribbon") {
    ears = `
      <ellipse cx="48" cy="27" rx="11" ry="7" transform="rotate(-18 48 27)" fill="${fill}"/>
      <ellipse cx="72" cy="27" rx="11" ry="7" transform="rotate(18 72 27)" fill="${fill}"/>
      <circle cx="60" cy="27" r="4.5" fill="${sub}"/>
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
  } else if (creature.body === "rainbowStar") {
    body = `<polygon points="60,22 72,46 98,50 79,68 84,95 60,82 36,95 41,68 22,50 48,46" fill="${fill}" stroke="${sub}" stroke-width="4" stroke-linejoin="round"/>`;
  } else if (creature.body === "cloud") {
    body = `
      <circle cx="40" cy="70" r="20" fill="${fill}"/>
      <circle cx="60" cy="56" r="24" fill="${fill}"/>
      <circle cx="80" cy="70" r="20" fill="${fill}"/>
      <rect x="38" y="66" width="44" height="24" rx="12" fill="${fill}"/>
    `;
  } else if (creature.body === "crescent") {
    body = `<path d="M26 70 C24 44 48 32 72 38 C90 42 98 58 92 76 C96 86 105 90 104 96 C96 98 86 92 80 86 C64 96 30 92 26 70 Z" fill="${fill}"/>`;
  } else if (creature.body === "heart") {
    body = `<path d="M60 98 C34 82 22 64 24 47 C26 32 42 28 54 38 C57 41 59 44 60 46 C61 44 63 41 66 38 C78 28 94 32 96 47 C98 64 86 82 60 98 Z" fill="${fill}"/>`;
  } else if (creature.body === "mushroom") {
    body = `
      <path d="M22 58 C22 24 98 24 98 58 Z" fill="${fill}"/>
      <path d="M34 54 H86 C90 88 80 96 60 96 C40 96 30 88 34 54 Z" fill="${sub}"/>
    `;
  } else if (creature.body === "bee") {
    body = `
      <ellipse cx="60" cy="66" rx="30" ry="33" fill="${fill}"/>
      <polygon points="55,97 65,97 60,107" fill="${fill}"/>
    `;
  } else {
    body = `<polygon points="60,24 94,64 60,104 26,64" fill="${fill}" stroke="${sub}" stroke-width="3" stroke-linejoin="round"/>`;
  }

  if (creature.deco === "crown") {
    front = `<polygon points="44,32 48,16 56,24 60,12 64,24 72,16 76,32" fill="${sub}" stroke="${fill}" stroke-width="2" stroke-linejoin="round"/>`;
  } else if (creature.deco === "halo") {
    front = `<ellipse cx="60" cy="22" rx="22" ry="6" fill="none" stroke="${sub}" stroke-width="4"/>`;
  } else if (creature.deco === "fountain") {
    front = `<path d="M60 34 Q54 18 46 20 M60 34 Q66 18 74 20" stroke="${sub}" stroke-width="4" stroke-linecap="round" fill="none"/>`;
  } else if (creature.deco === "bell") {
    front = `<circle cx="60" cy="95" r="7" fill="${sub}" stroke="${fill}" stroke-width="2"/>`;
  }

  return `${back}${ears}${body}${front}`;
}

export function renderCreatureSVG(creature, unlocked = true) {
  const isRainbow = Boolean(creature.isRainbow);
  const seq = isRainbow ? ++svgGradSeq : 0;

  if (!unlocked) {
    if (isRainbow) {
      const lockedGradId = `lumi-rainbow-locked-${seq}`;
      return `
        <svg viewBox="0 0 120 120" class="creature-svg locked is-rainbow" aria-hidden="true">
          <defs>
            <linearGradient id="${lockedGradId}" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#fecdd3"/>
              <stop offset="22%" stop-color="#fed7aa"/>
              <stop offset="44%" stop-color="#fef08a"/>
              <stop offset="66%" stop-color="#bbf7d0"/>
              <stop offset="84%" stop-color="#bae6fd"/>
              <stop offset="100%" stop-color="#e9d5ff"/>
            </linearGradient>
          </defs>
          <circle cx="60" cy="62" r="48" fill="url(#${lockedGradId})" opacity="0.88"/>
          <g opacity="0.72">
            ${buildSilhouetteParts(creature)}
          </g>
          <path d="M22 28 L24 33 L29 35 L24 37 L22 42 L20 37 L15 35 L20 33 Z" fill="#facc15" opacity="0.9"/>
          <path d="M98 28 L100 32 L104 34 L100 36 L98 40 L96 36 L92 34 L96 32 Z" fill="#f472b6" opacity="0.9"/>
          <circle cx="60" cy="66" r="15" fill="#fffbeb" opacity="0.95" stroke="#f59e0b" stroke-width="2.5"/>
          <text x="60" y="72.5" text-anchor="middle" fill="#b45309" font-size="18" font-weight="900">?</text>
        </svg>
      `;
    }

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

  const bodyGradId = `lumi-rainbow-body-${seq}`;
  const decoGradId = `lumi-rainbow-deco-${seq}`;
  const c = isRainbow ? `url(#${bodyGradId})` : creature.color;
  const a = isRainbow ? `url(#${decoGradId})` : creature.accent;

  const defsPart = isRainbow
    ? `
      <defs>
        <linearGradient id="${bodyGradId}" x1="10%" y1="10%" x2="90%" y2="90%">
          <stop offset="0%" stop-color="#fda4af"/>
          <stop offset="20%" stop-color="#fdba74"/>
          <stop offset="40%" stop-color="#fef08a"/>
          <stop offset="60%" stop-color="#86efac"/>
          <stop offset="80%" stop-color="#7dd3fc"/>
          <stop offset="100%" stop-color="#d8b4fe"/>
        </linearGradient>
        <linearGradient id="${decoGradId}" x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stop-color="#f43f5e"/>
          <stop offset="20%" stop-color="#fb923c"/>
          <stop offset="40%" stop-color="#facc15"/>
          <stop offset="60%" stop-color="#34d399"/>
          <stop offset="80%" stop-color="#38bdf8"/>
          <stop offset="100%" stop-color="#a855f7"/>
        </linearGradient>
      </defs>
    `
    : "";

  let backPart = "";
  let earsPart = "";
  let bodyPart = "";
  let decoPart = "";

  // 背面パーツ（羽・しっぽ・リング・触手・虹アーチ）
  if (creature.deco === "wings") {
    backPart += `<ellipse cx="22" cy="64" rx="16" ry="11" transform="rotate(-22 22 64)" fill="${a}" opacity="0.9"/>`;
    backPart += `<ellipse cx="98" cy="64" rx="16" ry="11" transform="rotate(22 98 64)" fill="${a}" opacity="0.9"/>`;
  } else if (creature.deco === "beeWings") {
    backPart += `<ellipse cx="24" cy="52" rx="15" ry="9" transform="rotate(-26 24 52)" fill="${a}" opacity="0.88"/>`;
    backPart += `<ellipse cx="96" cy="52" rx="15" ry="9" transform="rotate(26 96 52)" fill="${a}" opacity="0.88"/>`;
    backPart += `<ellipse cx="26" cy="67" rx="10" ry="6.5" transform="rotate(-10 26 67)" fill="#bae6fd" opacity="0.85"/>`;
    backPart += `<ellipse cx="94" cy="67" rx="10" ry="6.5" transform="rotate(10 94 67)" fill="#bae6fd" opacity="0.85"/>`;
  } else if (creature.deco === "tail") {
    backPart += `<ellipse cx="96" cy="80" rx="16" ry="10" transform="rotate(-25 96 80)" fill="${c}"/>`;
    backPart += `<circle cx="106" cy="74" r="6" fill="${a}"/>`;
  } else if (creature.deco === "ring") {
    backPart += `<ellipse cx="60" cy="70" rx="50" ry="14" transform="rotate(-14 60 70)" fill="none" stroke="${a}" stroke-width="5" opacity="0.85"/>`;
  } else if (creature.deco === "tentacles") {
    backPart += `
      <path d="M36 86 Q32 104 40 108 M50 90 Q48 108 55 110 M70 90 Q72 108 65 110 M84 86 Q88 104 80 108"
            stroke="${a}" stroke-width="6" stroke-linecap="round" fill="none"/>
      <circle cx="24" cy="96" r="4" fill="#bae6fd" opacity="0.85"/>
      <circle cx="96" cy="94" r="3.5" fill="#bae6fd" opacity="0.85"/>
    `;
  } else if (creature.deco === "octoArms") {
    backPart += `
      <path d="M32 82 Q16 88 18 100 M43 86 Q35 102 43 108 M54 88 Q50 104 56 108 M66 88 Q70 104 64 108 M77 86 Q85 102 77 108 M88 82 Q104 88 102 100"
            stroke="${c}" stroke-width="6" stroke-linecap="round" fill="none"/>
      <circle cx="18" cy="100" r="3.5" fill="${a}"/>
      <circle cx="102" cy="100" r="3.5" fill="${a}"/>
    `;
  } else if (creature.deco === "rainbowArc") {
    backPart += `
      <path d="M16 66 A44 44 0 0 1 104 66" fill="none" stroke="${a}" stroke-width="9" stroke-linecap="round" opacity="0.92"/>
      <path d="M22 66 A38 38 0 0 1 98 66" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" opacity="0.72"/>
    `;
  }

  // 耳・角・葉っぱ・ヒレ・リボン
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
  } else if (creature.ears === "fin") {
    earsPart = `
      <path d="M55 36 Q66 13 78 24 Q72 34 68 38 Z" fill="${a}"/>
      <ellipse cx="32" cy="78" rx="9" ry="5" transform="rotate(26 32 78)" fill="${a}"/>
    `;
  } else if (creature.ears === "ribbon") {
    earsPart = `
      <ellipse cx="48" cy="27" rx="11" ry="7" transform="rotate(-18 48 27)" fill="${a}"/>
      <ellipse cx="72" cy="27" rx="11" ry="7" transform="rotate(18 72 27)" fill="${a}"/>
      <circle cx="60" cy="27" r="4.8" fill="#fb7185"/>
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
  } else if (creature.body === "rainbowStar") {
    bodyPart = `
      <polygon points="60,22 72,46 98,50 79,68 84,95 60,82 36,95 41,68 22,50 48,46"
               fill="${c}" stroke="#ffffff" stroke-width="3.2" stroke-linejoin="round"/>
      <circle cx="60" cy="66" r="20" fill="#ffffff" opacity="0.34"/>
    `;
  } else if (creature.body === "cloud") {
    bodyPart = `
      <circle cx="40" cy="70" r="20" fill="${c}"/>
      <circle cx="60" cy="56" r="24" fill="${c}"/>
      <circle cx="80" cy="70" r="20" fill="${c}"/>
      <rect x="38" y="66" width="44" height="24" rx="12" fill="${c}"/>
    `;
  } else if (creature.body === "crescent") {
    bodyPart = `
      <path d="M26 70 C24 44 48 32 72 38 C90 42 98 58 92 76 C96 86 105 90 104 96 C96 98 86 92 80 86 C64 96 30 92 26 70 Z" fill="${c}"/>
      <ellipse cx="58" cy="77" rx="18" ry="11" fill="#e0f2fe" opacity="0.72"/>
    `;
  } else if (creature.body === "heart") {
    bodyPart = `
      <path d="M60 98 C34 82 22 64 24 47 C26 32 42 28 54 38 C57 41 59 44 60 46 C61 44 63 41 66 38 C78 28 94 32 96 47 C98 64 86 82 60 98 Z" fill="${c}"/>
      <ellipse cx="42" cy="48" rx="6" ry="9" transform="rotate(-22 42 48)" fill="#ffffff" opacity="0.28"/>
    `;
  } else if (creature.body === "mushroom") {
    bodyPart = `
      <path d="M34 54 H86 C90 88 80 96 60 96 C40 96 30 88 34 54 Z" fill="#fffbeb" stroke="#fde68a" stroke-width="2"/>
      <path d="M22 58 C22 24 98 24 98 58 Z" fill="${c}"/>
      <circle cx="40" cy="42" r="5.5" fill="${a}"/>
      <circle cx="79" cy="44" r="5" fill="${a}"/>
      <circle cx="60" cy="31" r="4.5" fill="${a}"/>
    `;
  } else if (creature.body === "bee") {
    bodyPart = `
      <polygon points="55,97 65,97 60,107" fill="#78350f"/>
      <ellipse cx="60" cy="66" rx="30" ry="33" fill="${c}"/>
      <path d="M34 79 Q60 85 86 79" stroke="#78350f" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.78"/>
      <path d="M40 89 Q60 94 80 89" stroke="#78350f" stroke-width="4.5" stroke-linecap="round" fill="none" opacity="0.78"/>
    `;
  } else {
    bodyPart = `<polygon points="60,24 94,64 60,104 26,64" fill="${c}" stroke="${a}" stroke-width="3" stroke-linejoin="round"/>`;
  }

  // 上部・前面デコレーション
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
  } else if (creature.deco === "bell") {
    decoPart = `
      <path d="M44 86 Q60 92 76 86" stroke="${a}" stroke-width="4.5" stroke-linecap="round" fill="none"/>
      <circle cx="60" cy="95" r="7" fill="#fde047" stroke="#f59e0b" stroke-width="2"/>
      <circle cx="60" cy="96" r="2" fill="#92400e"/>
    `;
  } else if (creature.deco === "rainbowArc") {
    decoPart = `
      <path d="M18 32 L20 37 L25 39 L20 41 L18 46 L16 41 L11 39 L16 37 Z" fill="#fde047"/>
      <path d="M101 30 L103 35 L108 37 L103 39 L101 44 L99 39 L94 37 L99 35 Z" fill="#f472b6"/>
      <circle cx="24" cy="92" r="3" fill="#38bdf8"/>
      <circle cx="96" cy="92" r="3" fill="#a855f7"/>
    `;
  }

  return `
    <svg viewBox="0 0 120 120" class="creature-svg${isRainbow ? " is-rainbow" : ""}" aria-hidden="true">
      ${defsPart}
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

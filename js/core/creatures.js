/**
 * 不思議な宇宙の生き物「ルミーズ（Lumies）」18体の定義＆プロシージャルSVGジェネレータ
 * 外部画像ファイルに一切依存せず、くっきり可愛い生き物を描画する。
 */

export const CREATURES = [
  { id: "lumi_bunny", color: "#38bdf8", accent: "#fde047", body: "round", ears: "long", deco: "star" },
  { id: "lumi_jelly", color: "#f472b6", accent: "#bae6fd", body: "dome", ears: "none", deco: "tentacles" },
  { id: "lumi_owl", color: "#a78bfa", accent: "#fef08a", body: "oval", ears: "tuft", deco: "wings" },
  { id: "lumi_fox", color: "#fb923c", accent: "#fef3c7", body: "round", ears: "pointy", deco: "tail" },
  { id: "lumi_penguin", color: "#60a5fa", accent: "#ffffff", body: "oval", ears: "none", deco: "crown" },
  { id: "lumi_cat", color: "#c084fc", accent: "#f9a8d4", body: "round", ears: "pointy", deco: "halo" },
  { id: "lumi_sprout", color: "#34d399", accent: "#fde047", body: "blob", ears: "leaf", deco: "blush" },
  { id: "lumi_comet", color: "#fde047", accent: "#fb7185", body: "star", ears: "none", deco: "ring" },
  { id: "lumi_whale", color: "#22d3ee", accent: "#e0f2fe", body: "blob", ears: "none", deco: "fountain" },
  { id: "lumi_bear", color: "#f59e0b", accent: "#fde68a", body: "round", ears: "round", deco: "star" },
  { id: "lumi_dragon", color: "#10b981", accent: "#f472b6", body: "oval", ears: "horn", deco: "wings" },
  { id: "lumi_cloud", color: "#e2e8f0", accent: "#38bdf8", body: "cloud", ears: "none", deco: "halo" },
  { id: "lumi_crystal", color: "#818cf8", accent: "#67e8f9", body: "diamond", ears: "none", deco: "crown" },
  { id: "lumi_frog", color: "#4ade80", accent: "#fef08a", body: "blob", ears: "round", deco: "crown" },
  { id: "lumi_moth", color: "#fb7185", accent: "#fde047", body: "oval", ears: "antenna", deco: "wings" },
  { id: "lumi_octo", color: "#f97316", accent: "#fed7aa", body: "dome", ears: "none", deco: "tentacles" },
  { id: "lumi_unicorn", color: "#f0abfc", accent: "#38bdf8", body: "round", ears: "horn", deco: "ring" },
  { id: "lumi_king", color: "#facc15", accent: "#a855f7", body: "star", ears: "none", deco: "crown" }
];

export const CREATURE_IDS = CREATURES.map((c) => c.id);

export function getCreatureById(id) {
  return CREATURES.find((c) => c.id === id) || CREATURES[0];
}

export function renderCreatureSVG(creature, unlocked = true) {
  if (!unlocked) {
    return `
      <svg viewBox="0 0 120 120" class="creature-svg locked" aria-hidden="true">
        <defs>
          <radialGradient id="lockGlow" cx="50%" cy="45%" r="50%">
            <stop offset="0%" stop-color="#334155"/>
            <stop offset="100%" stop-color="#1e293b"/>
          </radialGradient>
        </defs>
        <circle cx="60" cy="64" r="36" fill="url(#lockGlow)" stroke="#475569" stroke-width="3" stroke-dasharray="6 5"/>
        <text x="60" y="75" text-anchor="middle" fill="#64748b" font-size="34" font-weight="900">?</text>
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

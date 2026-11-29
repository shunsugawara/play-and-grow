/**
 * 無音時・音あり時共通のキャラクター／生き物タップ視覚リアクション
 * マスコット・たまご・図鑑カード・詳細モーダルで共通利用する。
 */

const SOUND_SYMBOLS = ["🎵", "✨", "💛"];
const MUTED_SYMBOLS = ["♪", "💛", "✨"];
const RAINBOW_PARTICLE_COLORS = ["#f43f5e", "#fb923c", "#facc15", "#34d399", "#38bdf8", "#818cf8", "#ec4899"];
const STAR_GLYPHS = ["★", "✦", "✨"];
const MAX_JOY_BURSTS = 3;
const MAX_PET_HEART_CLUSTERS = 4;
const PET_HEART_GLYPHS = {
  0: ["💗", "🩷", "✨"],
  1: ["💗", "💖", "💕"],
  2: ["💖", "💗", "✨", "💛"],
  3: ["💖", "👑", "💗", "✨", "💛"]
};
const PET_HEART_COLORS = ["#fb7185", "#f472b6", "#ec4899", "#facc15", "#f43f5e"];

export function spawnTapReaction(anchorEl, { muted = false } = {}) {
  if (!anchorEl || typeof document === "undefined" || typeof anchorEl.appendChild !== "function") {
    return;
  }

  const existing = anchorEl.querySelectorAll?.(".tap-reaction-burst") || [];
  if (existing.length >= 3 && existing[0]?.remove) {
    existing[0].remove();
  }

  const burst = document.createElement("span");
  burst.className = `tap-reaction-burst ${muted ? "is-muted" : "is-sound"}`;
  burst.setAttribute("aria-hidden", "true");

  const symbols = muted ? MUTED_SYMBOLS : SOUND_SYMBOLS;
  const pick = symbols[Math.floor(Math.random() * symbols.length)];
  const sub = muted ? "♪" : "✨";

  burst.innerHTML = `
    <span class="tap-reaction-pill">${pick}</span>
    <span class="tap-reaction-spark">${sub}</span>
  `;

  anchorEl.appendChild(burst);

  const cleanup = () => {
    burst.remove?.();
  };
  burst.addEventListener?.("animationend", cleanup, { once: true });
  const tid = setTimeout(cleanup, 780);
  if (typeof tid?.unref === "function") tid.unref();
}

/**
 * ルミ図鑑カード・詳細モーダル向けの喜び演出（個別ひらがな名前吹き出し＋放射状キラキラ星パーティクル）
 */
export function spawnCreatureJoyBurst(anchorEl, creature, { muted = false, variant = "card" } = {}) {
  if (!anchorEl || !creature || typeof document === "undefined" || typeof anchorEl.appendChild !== "function") {
    return;
  }

  const isRainbow = Boolean(creature.isRainbow);
  const nameText = creature.hiraganaName || creature.name || "るみ";
  const sayTextRaw = creature.bubbleText || "ぴょん♪";
  const hasNote = /[♪🎵]/.test(sayTextRaw);
  const sayText = muted && !hasNote ? `${sayTextRaw} ♪` : sayTextRaw;

  // 連打時は古い吹き出しを即差し替えて視認性を維持する
  const oldBubbles = [...(anchorEl.querySelectorAll?.(".lumi-speech-bubble") || [])];
  for (const oldBubble of oldBubbles) {
    oldBubble?.remove?.();
  }

  const bubble = document.createElement("span");
  const variantCls = variant === "modal" ? " is-modal" : variant === "home" ? " is-home" : "";
  bubble.className = `lumi-speech-bubble lumi-name-bubble${isRainbow ? " is-rainbow" : ""}${variantCls}${muted ? " is-muted" : ""}`;
  bubble.setAttribute("aria-hidden", "true");
  if (bubble.style?.setProperty && creature.color && !isRainbow) {
    bubble.style.setProperty("--bubble-color", creature.color);
  }
  bubble.innerHTML = `
    <span class="lumi-bubble-name">${isRainbow ? "🌈 " : ""}${nameText}</span>
    <span class="lumi-bubble-say">${sayText}</span>
  `;
  anchorEl.appendChild(bubble);

  const removeBubble = () => {
    bubble.remove?.();
  };
  bubble.addEventListener?.("animationend", removeBubble, { once: true });
  const bubbleTid = setTimeout(removeBubble, 1250);
  if (typeof bubbleTid?.unref === "function") bubbleTid.unref();

  // 星パーティクルのバースト数を上限キャップ（最大3組）
  const existingBursts = [...(anchorEl.querySelectorAll?.(".lumi-joy-burst") || [])];
  while (existingBursts.length >= MAX_JOY_BURSTS) {
    const oldest = existingBursts.shift();
    oldest?.remove?.();
  }

  const burst = document.createElement("span");
  burst.className = `lumi-joy-burst${isRainbow ? " is-rainbow" : ""}${variantCls}`;
  burst.setAttribute("aria-hidden", "true");

  const palette = isRainbow
    ? RAINBOW_PARTICLE_COLORS
    : [creature.color || "#38bdf8", creature.accent || "#fde047", "#fde047", "#f472b6", "#38bdf8"];
  const count = isRainbow || variant === "modal" ? 8 : 7;
  const baseDist = variant === "modal" ? 56 : 42;

  for (let i = 0; i < count; i++) {
    const star = document.createElement("span");
    const sizeCls = i % 3 === 0 ? " is-lg" : i % 3 === 2 ? " is-sm" : "";
    star.className = `lumi-star-particle${sizeCls}`;
    star.textContent = STAR_GLYPHS[i % STAR_GLYPHS.length];

    const angle = (Math.PI * 2 * i) / count + ((i % 2) * 0.16 - 0.08);
    const dist = baseDist + (i % 3) * (variant === "modal" ? 13 : 9);
    const sx = Math.round(Math.cos(angle) * dist);
    const sy = Math.round(Math.sin(angle) * dist - 6);
    const srot = `${(i % 2 === 0 ? 1 : -1) * (105 + i * 24)}deg`;
    const scolor = palette[i % palette.length];
    const sdelay = `${(i % 4) * 26}ms`;

    if (star.style?.setProperty) {
      star.style.setProperty("--sx", `${sx}px`);
      star.style.setProperty("--sy", `${sy}px`);
      star.style.setProperty("--srot", srot);
      star.style.setProperty("--scolor", scolor);
      star.style.setProperty("--sdelay", sdelay);
    }
    burst.appendChild(star);
  }

  anchorEl.appendChild(burst);

  const removeBurst = () => {
    burst.remove?.();
  };
  burst.addEventListener?.("animationend", removeBurst, { once: true });
  const burstTid = setTimeout(removeBurst, 980);
  if (typeof burstTid?.unref === "function") burstTid.unref();
}

/**
 * なでなで・ハート上昇演出（ハート粒子バースト＋上限キャップ＋animationend/タイマー破棄）
 */
export function spawnPetHeartBurst(
  anchorEl,
  {
    level = 0,
    count = null,
    muted = false,
    offsetX = 0,
    offsetY = 0,
    leveledUp = false
  } = {}
) {
  if (!anchorEl || typeof document === "undefined" || typeof anchorEl.appendChild !== "function") {
    return;
  }

  const safeLevel = Math.max(0, Math.min(3, Math.round(Number(level) || 0)));
  const existingClusters = [...(anchorEl.querySelectorAll?.(".pet-heart-burst") || [])];
  while (existingClusters.length >= MAX_PET_HEART_CLUSTERS) {
    const oldest = existingClusters.shift();
    oldest?.remove?.();
  }

  if (leveledUp) {
    const oldPills = [...(anchorEl.querySelectorAll?.(".pet-levelup-pill") || [])];
    for (const pill of oldPills) {
      pill?.remove?.();
    }
    const pill = document.createElement("span");
    pill.className = `pet-levelup-pill is-lv-${safeLevel}${muted ? " is-muted" : ""}`;
    pill.setAttribute("aria-hidden", "true");
    pill.textContent = safeLevel >= 3 ? "👑 なかよし Lv.3！" : `💗 なかよし Lv.${safeLevel}！`;
    anchorEl.appendChild(pill);
    const removePill = () => pill.remove?.();
    pill.addEventListener?.("animationend", removePill, { once: true });
    const pillTid = setTimeout(removePill, 1250);
    if (typeof pillTid?.unref === "function") pillTid.unref();
  }

  const burst = document.createElement("span");
  burst.className = `pet-heart-burst is-lv-${safeLevel}${leveledUp ? " is-leveled-up" : ""}${muted ? " is-muted" : ""}`;
  burst.setAttribute("aria-hidden", "true");
  if (burst.style?.setProperty) {
    const ox = Number.isFinite(offsetX) ? Math.round(offsetX) : 0;
    const oy = Number.isFinite(offsetY) ? Math.round(offsetY) : 0;
    burst.style.setProperty("--pet-ox", `${ox}px`);
    burst.style.setProperty("--pet-oy", `${oy}px`);
  }

  const glyphPool = PET_HEART_GLYPHS[safeLevel] || PET_HEART_GLYPHS[0];
  const particleCount = Number.isFinite(count) && count > 0
    ? Math.min(10, Math.round(count))
    : leveledUp
      ? 8
      : Math.min(6, 3 + safeLevel);

  for (let i = 0; i < particleCount; i++) {
    const heart = document.createElement("span");
    const sizeCls = i % 3 === 0 ? " is-lg" : i % 3 === 2 ? " is-sm" : "";
    heart.className = `pet-heart-particle${sizeCls}`;
    heart.textContent = glyphPool[i % glyphPool.length];

    const spreadAngle = leveledUp
      ? (Math.PI * 2 * i) / particleCount - Math.PI / 2
      : -Math.PI * 0.85 + (particleCount > 1 ? (Math.PI * 0.7 * i) / (particleCount - 1) : Math.PI * 0.35);
    const dist = (leveledUp ? 44 : 30) + (i % 3) * 10;
    const hx = Math.round(Math.cos(spreadAngle) * dist);
    const hy = Math.round(Math.sin(spreadAngle) * dist - (leveledUp ? 10 : 14));
    const hrot = `${(i % 2 === 0 ? 1 : -1) * (12 + (i % 4) * 10)}deg`;
    const hdelay = `${(i % 4) * 28}ms`;
    const hcolor = PET_HEART_COLORS[i % PET_HEART_COLORS.length];

    if (heart.style?.setProperty) {
      heart.style.setProperty("--hx", `${hx}px`);
      heart.style.setProperty("--hy", `${hy}px`);
      heart.style.setProperty("--hrot", hrot);
      heart.style.setProperty("--hdelay", hdelay);
      heart.style.setProperty("--hcolor", hcolor);
    }
    burst.appendChild(heart);
  }

  anchorEl.appendChild(burst);

  const removeBurst = () => {
    burst.remove?.();
  };
  burst.addEventListener?.("animationend", removeBurst, { once: true });
  const burstTid = setTimeout(removeBurst, 960);
  if (typeof burstTid?.unref === "function") burstTid.unref();
}

const BADGE_AXIS_COLORS = {
  stars: ["#facc15", "#f59e0b", "#fef08a", "#38bdf8", "#f472b6"],
  combo: ["#fb923c", "#f43f5e", "#facc15", "#f97316", "#38bdf8"],
  creatures: ["#34d399", "#38bdf8", "#a855f7", "#facc15", "#f472b6"]
};

/**
 * きらきらバッジタップ・獲得祝福演出（ひらがな称号吹き出し＋放射状キラキラパーティクル）
 */
export function spawnBadgeJoyBurst(anchorEl, badge, { muted = false, variant = "shelf" } = {}) {
  if (!anchorEl || !badge || typeof document === "undefined" || typeof anchorEl.appendChild !== "function") {
    return;
  }

  const isTier3 = Number(badge.tier) >= 3;
  const variantCls = variant === "result" ? " is-result" : variant === "home" ? " is-home" : "";

  if (variant !== "result") {
    const oldBubbles = [...(anchorEl.querySelectorAll?.(".badge-speech-bubble") || [])];
    for (const oldBubble of oldBubbles) {
      oldBubble?.remove?.();
    }

    const bubble = document.createElement("span");
    bubble.className = `badge-speech-bubble${isTier3 ? " is-rainbow" : ""}${variantCls}${muted ? " is-muted" : ""}`;
    bubble.setAttribute("aria-hidden", "true");
    const sayText = muted ? "✨ やったね！ ♪" : "✨ やったね！";
    bubble.innerHTML = `
      <span class="badge-bubble-title">🏅 ${badge.title}</span>
      <span class="badge-bubble-say">${sayText}</span>
    `;
    anchorEl.appendChild(bubble);

    const removeBubble = () => bubble.remove?.();
    bubble.addEventListener?.("animationend", removeBubble, { once: true });
    const bubbleTid = setTimeout(removeBubble, 1250);
    if (typeof bubbleTid?.unref === "function") bubbleTid.unref();
  }

  const existingBursts = [...(anchorEl.querySelectorAll?.(".badge-joy-burst") || [])];
  while (existingBursts.length >= MAX_JOY_BURSTS) {
    const oldest = existingBursts.shift();
    oldest?.remove?.();
  }

  const burst = document.createElement("span");
  burst.className = `badge-joy-burst${isTier3 ? " is-rainbow" : ""}${variantCls}`;
  burst.setAttribute("aria-hidden", "true");

  const palette = isTier3
    ? RAINBOW_PARTICLE_COLORS
    : (BADGE_AXIS_COLORS[badge.axis] || BADGE_AXIS_COLORS.stars);
  const count = isTier3 || variant === "result" ? 8 : 7;
  const baseDist = variant === "result" ? 48 : 38;

  for (let i = 0; i < count; i++) {
    const star = document.createElement("span");
    const sizeCls = i % 3 === 0 ? " is-lg" : i % 3 === 2 ? " is-sm" : "";
    star.className = `badge-star-particle${sizeCls}`;
    star.textContent = STAR_GLYPHS[i % STAR_GLYPHS.length];

    const angle = (Math.PI * 2 * i) / count + ((i % 2) * 0.16 - 0.08);
    const dist = baseDist + (i % 3) * 9;
    const sx = Math.round(Math.cos(angle) * dist);
    const sy = Math.round(Math.sin(angle) * dist - 6);
    const srot = `${(i % 2 === 0 ? 1 : -1) * (105 + i * 24)}deg`;
    const scolor = palette[i % palette.length];
    const sdelay = `${(i % 4) * 26}ms`;

    if (star.style?.setProperty) {
      star.style.setProperty("--sx", `${sx}px`);
      star.style.setProperty("--sy", `${sy}px`);
      star.style.setProperty("--srot", srot);
      star.style.setProperty("--scolor", scolor);
      star.style.setProperty("--sdelay", sdelay);
    }
    burst.appendChild(star);
  }

  anchorEl.appendChild(burst);

  const removeBurst = () => burst.remove?.();
  burst.addEventListener?.("animationend", removeBurst, { once: true });
  const burstTid = setTimeout(removeBurst, 980);
  if (typeof burstTid?.unref === "function") burstTid.unref();
}

/**
 * 無音時・音あり時共通のキャラクター／生き物タップ視覚リアクション
 * マスコット・図鑑カード・詳細モーダルで共通利用する。
 */

const SOUND_SYMBOLS = ["🎵", "✨", "💛"];
const MUTED_SYMBOLS = ["♪", "💛", "✨"];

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

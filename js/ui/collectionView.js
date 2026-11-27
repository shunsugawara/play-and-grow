/**
 * ルミーズ図鑑ビュー（18体のプロシージャルSVGコレクション）
 */
import { CREATURES, renderCreatureSVG } from "../core/creatures.js";

export class CollectionView {
  constructor({ storage, synth, onBack }) {
    this.storage = storage;
    this.synth = synth;
    this.onBack = onBack;

    this.gridEl = document.getElementById("collection-grid");
    this.countEl = document.getElementById("collection-count-badge");

    document.getElementById("btn-collection-back").addEventListener("click", () => {
      this.synth.playTap();
      this.onBack();
    });
  }

  render() {
    const profile = this.storage.getActiveProfile();
    const unlockedSet = new Set(profile.creatures);
    this.countEl.textContent = `✨ ${unlockedSet.size} / ${CREATURES.length}`;

    this.gridEl.innerHTML = "";
    CREATURES.forEach((creature, idx) => {
      const unlocked = unlockedSet.has(creature.id);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `creature-card ${unlocked ? "unlocked" : "locked"}`;
      btn.setAttribute("aria-label", unlocked ? `ルミ ${idx + 1}` : "みはっけん");
      btn.innerHTML = renderCreatureSVG(creature, unlocked);

      if (unlocked) {
        btn.addEventListener("click", () => {
          this.synth.playCreatureVoice(idx);
          btn.classList.remove("pop");
          void btn.offsetWidth;
          btn.classList.add("pop");
        });
      }

      this.gridEl.appendChild(btn);
    });
  }
}

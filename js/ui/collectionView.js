/**
 * ルミーズ図鑑ビュー（18体のプロシージャルSVGコレクション＋ミニ詳細＆相棒設定）
 */
import { CREATURES, getCreatureById, renderCreatureSVG } from "../core/creatures.js";
import { EGG_GOAL } from "../core/storage.js";
import { spawnTapReaction } from "./visualFeedback.js";

export class CollectionView {
  constructor({ storage, synth, onBack }) {
    this.storage = storage;
    this.synth = synth;
    this.onBack = onBack;

    this.gridEl = document.getElementById("collection-grid");
    this.countEl = document.getElementById("collection-count-badge");
    this.hintEl = document.getElementById("collection-hint-banner");

    this.modalOverlay = document.getElementById("overlay-creature");
    this.modalArtBtn = document.getElementById("creature-modal-art");
    this.modalNameEl = document.getElementById("creature-modal-name");
    this.modalDescEl = document.getElementById("creature-modal-desc");
    this.modalFavBtn = document.getElementById("btn-creature-favorite");
    this.modalCloseBtn = document.getElementById("btn-creature-close");

    this.selectedCreatureId = null;
    this.selectedIndex = 0;

    document.getElementById("btn-collection-back").addEventListener("click", () => {
      this.closeModal();
      this.synth.playTap();
      this.onBack();
    });

    this.modalCloseBtn.addEventListener("click", () => {
      this.synth.playTap();
      this.closeModal();
    });

    this.modalOverlay.addEventListener("click", (e) => {
      if (e.target === this.modalOverlay) this.closeModal();
    });

    this.modalArtBtn.addEventListener("click", () => {
      this.synth.unlock();
      this.synth.playCreatureVoice(this.selectedIndex);
      this.modalArtBtn.classList.remove("hop");
      void this.modalArtBtn.offsetWidth;
      this.modalArtBtn.classList.add("hop");
      spawnTapReaction(this.modalArtBtn, { muted: this.synth.isMuted() });
    });

    this.modalFavBtn.addEventListener("click", () => {
      if (!this.selectedCreatureId) return;
      this.synth.unlock();
      this.synth.playCreatureVoice(this.selectedIndex);
      this.storage.setFavoriteCreature(this.selectedCreatureId);
      this._syncModalFavBtn();
      spawnTapReaction(this.modalArtBtn, { muted: this.synth.isMuted() });
      this.render();
    });
  }

  _getActiveMascotId(profile) {
    if (profile.favoriteCreatureId && profile.creatures.includes(profile.favoriteCreatureId)) {
      return profile.favoriteCreatureId;
    }
    if (profile.creatures.length > 0) {
      return profile.creatures[profile.creatures.length - 1];
    }
    return null;
  }

  _syncModalFavBtn() {
    const profile = this.storage.getActiveProfile();
    const isFav = this._getActiveMascotId(profile) === this.selectedCreatureId;
    this.modalFavBtn.classList.toggle("is-active", isFav);
    this.modalFavBtn.textContent = isFav
      ? "💛 いまの ホームあいぼう！"
      : "💛 ホームの あいぼうにする";
    this.modalFavBtn.setAttribute("aria-pressed", String(isFav));
  }

  openModal(creatureId, idx) {
    const creature = getCreatureById(creatureId);
    this.selectedCreatureId = creature.id;
    this.selectedIndex = idx;

    this.modalArtBtn.innerHTML = renderCreatureSVG(creature, true);
    this.modalArtBtn.setAttribute("aria-label", `${creature.name}にタッチ`);
    this.modalNameEl.textContent = creature.name;
    this.modalDescEl.textContent = creature.desc;
    this._syncModalFavBtn();

    this.modalOverlay.hidden = false;
  }

  closeModal() {
    this.modalOverlay.hidden = true;
    this.selectedCreatureId = null;
  }

  render() {
    const profile = this.storage.getActiveProfile();
    const unlockedSet = new Set(profile.creatures);
    const activeMascotId = this._getActiveMascotId(profile);
    const remaining = Math.max(1, EGG_GOAL - (profile.eggProgress % EGG_GOAL));

    this.countEl.textContent = `✨ ${unlockedSet.size} / ${CREATURES.length}`;
    this.hintEl.textContent = unlockedSet.size > 0
      ? "タップで なまえと とくちょう・あいぼうが えらべるよ！"
      : `⭐ あと ${remaining}こ あつめると たまごから うまれるよ！`;

    this.gridEl.innerHTML = "";
    CREATURES.forEach((creature, idx) => {
      const unlocked = unlockedSet.has(creature.id);
      const isFav = unlocked && activeMascotId === creature.id;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `creature-card ${unlocked ? "unlocked" : "locked"} ${isFav ? "is-favorite" : ""}`;
      btn.setAttribute(
        "aria-label",
        unlocked ? `${creature.name}${isFav ? "（ホームのあいぼう）" : ""}` : `みはっけん ルミ ${idx + 1}`
      );
      btn.innerHTML = `
        ${isFav ? `<span class="creature-fav-badge">💛</span>` : ""}
        ${renderCreatureSVG(creature, unlocked)}
        <span class="creature-card-name">${unlocked ? creature.name : "？？？"}</span>
      `;

      if (unlocked) {
        btn.addEventListener("click", () => {
          this.synth.unlock();
          this.synth.playCreatureVoice(idx);
          btn.classList.remove("pop");
          void btn.offsetWidth;
          btn.classList.add("pop");
          spawnTapReaction(btn, { muted: this.synth.isMuted() });
          this.openModal(creature.id, idx);
        });
      } else {
        btn.addEventListener("click", () => {
          btn.classList.remove("wiggle");
          void btn.offsetWidth;
          btn.classList.add("wiggle");
          this.hintEl.textContent = `🥚 あと ★${remaining}こ あつめると だれかに あえるよ！`;
        });
      }

      this.gridEl.appendChild(btn);
    });
  }
}

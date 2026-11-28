/**
 * Web Audio API ゼロ依存シンセサイザー
 * 外部音声ファイルを使わず、ペンタトニック音階オシレーター＋ホワイトノイズで
 * 心地よいゲーム効果音・リズムパルス・生き物の鳴き声を合成する。
 */

const PENTA_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

export class SoundSynth {
  constructor(initialMuted = true) {
    this.ctx = null;
    this.muted = initialMuted;
    this.noiseBuffer = null;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  isMuted() {
    return this.muted;
  }

  unlock() {
    if (this.muted) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _tone(freq, { start = 0, duration = 0.16, type = "triangle", volume = 0.16, endFreq = null } = {}) {
    const ctx = this.unlock();
    if (!ctx) return;

    const now = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  _noiseBurst({ duration = 0.05, volume = 0.08, highpass = 1200 } = {}) {
    const ctx = this.unlock();
    if (!ctx) return;

    if (!this.noiseBuffer) {
      const len = Math.floor(ctx.sampleRate * 0.2);
      this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = highpass;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.01);
  }

  playTap() {
    this._tone(620, { duration: 0.07, type: "sine", volume: 0.12, endFreq: 780 });
  }

  playBeatTick(accent = false) {
    this._tone(accent ? 330 : 220, {
      duration: 0.06,
      type: "sine",
      volume: accent ? 0.09 : 0.055,
      endFreq: accent ? 180 : 140
    });
  }

  playStepCue(stepIndex) {
    const hz = PENTA_HZ[stepIndex % PENTA_HZ.length];
    this._tone(hz, { duration: 0.2, type: "triangle", volume: 0.16 });
  }

  playHop(stepIndex, isPerfect = false) {
    const hz = PENTA_HZ[stepIndex % PENTA_HZ.length];
    this._tone(hz * 0.85, { duration: 0.14, type: "triangle", volume: 0.18, endFreq: hz });
    if (isPerfect) {
      this._tone(hz * 1.5, { start: 0.05, duration: 0.22, type: "sine", volume: 0.13 });
    }
  }

  playRotate() {
    this._noiseBurst({ duration: 0.035, volume: 0.06, highpass: 1800 });
    this._tone(420, { duration: 0.08, type: "triangle", volume: 0.13, endFreq: 690 });
  }

  playSlide() {
    this._tone(340, { duration: 0.07, type: "sine", volume: 0.1, endFreq: 520 });
  }

  playBounce() {
    this._tone(740, { duration: 0.09, type: "sine", volume: 0.12, endFreq: 540 });
  }

  playCatch(combo = 1) {
    const hz = PENTA_HZ[Math.min(combo, PENTA_HZ.length - 1)];
    this._tone(hz * 0.75, { duration: 0.11, type: "triangle", volume: 0.18, endFreq: hz });
    this._tone(hz * 1.25, { start: 0.06, duration: 0.18, type: "sine", volume: 0.13 });
  }

  playGateClear(combo = 1) {
    const base = PENTA_HZ[Math.min(combo - 1, 4)];
    this._tone(base, { duration: 0.14, type: "triangle", volume: 0.17 });
    this._tone(base * 1.25, { start: 0.06, duration: 0.2, type: "triangle", volume: 0.15 });
  }

  playGentleMiss() {
    this._tone(270, { duration: 0.14, type: "sine", volume: 0.12, endFreq: 195 });
  }

  playTwistWhoosh() {
    this._noiseBurst({ duration: 0.14, volume: 0.05, highpass: 900 });
    this._tone(300, { duration: 0.26, type: "sine", volume: 0.12, endFreq: 600 });
  }

  playSlash(combo = 1, isPerfect = false) {
    // 書き順なぞり成功時の爽快な斬撃・魔法筆サウンド
    this._noiseBurst({ duration: 0.06, volume: 0.09, highpass: 2000 });
    const hz = PENTA_HZ[Math.min(combo, PENTA_HZ.length - 1)];
    this._tone(hz * 0.7, { duration: 0.13, type: "triangle", volume: 0.19, endFreq: hz * 1.1 });
    if (isPerfect) {
      this._tone(hz * 1.5, { start: 0.04, duration: 0.2, type: "sine", volume: 0.14 });
    }
  }

  playCharClear() {
    [2, 3, 5].forEach((idx, i) => {
      this._tone(PENTA_HZ[idx], {
        start: i * 0.06,
        duration: 0.24,
        type: "triangle",
        volume: 0.18
      });
    });
  }

  playFanfare() {
    [0, 2, 3, 5].forEach((idx, i) => {
      this._tone(PENTA_HZ[idx], {
        start: i * 0.1,
        duration: i === 3 ? 0.42 : 0.16,
        type: "triangle",
        volume: 0.18
      });
    });
  }

  playHatch() {
    this._noiseBurst({ duration: 0.07, volume: 0.09, highpass: 1400 });
    [0, 1, 2, 3, 5, 7].forEach((idx, i) => {
      this._tone(PENTA_HZ[idx], {
        start: 0.06 + i * 0.07,
        duration: i === 5 ? 0.48 : 0.14,
        type: "triangle",
        volume: 0.17
      });
    });
  }

  playCreatureVoice(seedIndex = 0) {
    const base = PENTA_HZ[seedIndex % 5];
    this._tone(base, { duration: 0.1, type: "sine", volume: 0.15, endFreq: base * 1.35 });
    this._tone(base * 1.2, { start: 0.09, duration: 0.13, type: "triangle", volume: 0.14, endFreq: base * 1.5 });
  }

  speakJapanese(text) {
    if (this.muted || !text) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ja-JP";
      utter.rate = 0.88;
      utter.pitch = 1.1;
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  }

  stopSpeech() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  }
}

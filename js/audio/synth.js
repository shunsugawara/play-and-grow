/**
 * Web Audio API ゼロ依存シンセサイザー
 * マスターバス（sfxGain → Master LPF → DynamicsCompressor → MasterGain）、
 * ボイス上限＆クールダウン制御、iOS Safari アンロック＆interrupted復帰、
 * 発話ダッキング＆cancel()直後無音化回避を備える。
 */

const PENTA_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

const MASTER_GAIN_LEVEL = 0.85;
const DUCK_GAIN_LEVEL = 0.28;
const MASTER_LPF_HZ = 3400;
const MAX_ACTIVE_VOICES = 8;
const PENDING_CUE_LIMIT = 6;
const PENDING_CUE_TTL_MS = 260;

export class SoundSynth {
  constructor(initialMuted = true) {
    this.ctx = null;
    this.muted = Boolean(initialMuted);
    this.noiseBuffer = null;
    this._silentBuffer = null;

    this._busCtx = null;
    this.sfxGain = null;
    this.masterFilter = null;
    this.compressor = null;
    this.masterGain = null;
    this.inputNode = null;

    this._iosUnlocked = false;
    this._resumingPromise = null;
    this._pendingUnlockCues = [];

    this._activeVoices = [];
    this._cooldowns = new Map();

    this._isDucking = false;
    this._speechSeq = 0;
    this._speechDelayTimer = null;
    this._speechDuckTimer = null;
  }

  _nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
      return performance.now();
    }
    return Date.now();
  }

  _ensureBus(ctx) {
    if (this._busCtx === ctx && this.inputNode) {
      return this.inputNode;
    }

    this._busCtx = ctx;
    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this._isDucking ? DUCK_GAIN_LEVEL : 1.0;

    this.masterFilter = typeof ctx.createBiquadFilter === "function"
      ? ctx.createBiquadFilter()
      : null;
    if (this.masterFilter) {
      this.masterFilter.type = "lowpass";
      this.masterFilter.frequency.value = MASTER_LPF_HZ;
      this.masterFilter.Q.value = 0.7;
    }

    this.compressor = typeof ctx.createDynamicsCompressor === "function"
      ? ctx.createDynamicsCompressor()
      : null;
    if (this.compressor) {
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 12;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.15;
    }

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : MASTER_GAIN_LEVEL;

    const chain = [this.sfxGain, this.masterFilter, this.compressor, this.masterGain, ctx.destination]
      .filter(Boolean);
    for (let i = 0; i < chain.length - 1; i++) {
      chain[i].connect(chain[i + 1]);
    }

    this.inputNode = this.sfxGain;
    return this.inputNode;
  }

  _bindContextEvents(ctx) {
    const onStateChange = () => {
      if (ctx.state === "interrupted" || ctx.state === "suspended") {
        this._iosUnlocked = false;
      } else if (ctx.state === "running") {
        this._iosUnlocked = true;
        this._flushPendingCues();
      }
    };
    try {
      if (typeof ctx.addEventListener === "function") {
        ctx.addEventListener("statechange", onStateChange);
      } else {
        ctx.onstatechange = onStateChange;
      }
    } catch (_) {}
  }

  _triggerSilentUnlockBuffer(ctx) {
    try {
      if (!this._silentBuffer || this._silentBuffer.sampleRate !== (ctx.sampleRate || 22050)) {
        this._silentBuffer = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      }
      const src = ctx.createBufferSource();
      src.buffer = this._silentBuffer;
      src.connect(ctx.destination);
      src.start(0);
      src.onended = () => {
        try { src.disconnect(); } catch (_) {}
      };
    } catch (_) {}
  }

  _flushPendingCues() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    if (this._pendingUnlockCues.length === 0) return;

    const nowMs = this._nowMs();
    const cues = this._pendingUnlockCues.splice(0, this._pendingUnlockCues.length);
    for (const cue of cues) {
      if (nowMs - cue.queuedAt <= PENDING_CUE_TTL_MS) {
        try {
          cue.fn(this.ctx);
        } catch (_) {}
      }
    }
  }

  _stopVoiceEntry(entry, fadeAt) {
    try {
      const g = entry.gainNode.gain;
      g.cancelScheduledValues?.(fadeAt);
      g.setValueAtTime(g.value, fadeAt);
      g.linearRampToValueAtTime(0, fadeAt + 0.008);
      if (entry.startTime <= fadeAt + 0.01) {
        entry.sourceNode.stop(fadeAt + 0.01);
      } else {
        entry.sourceNode.stop(fadeAt);
      }
    } catch (_) {}
  }

  _stopAllVoicesSoon(stopAt) {
    const entries = this._activeVoices.splice(0, this._activeVoices.length);
    for (const entry of entries) {
      this._stopVoiceEntry(entry, stopAt);
    }
  }

  _pruneVoices(now) {
    this._activeVoices = this._activeVoices.filter((v) => now < v.endTime);
  }

  _allocateVoice(ctx, startTime, endTime, sourceNode, gainNode, extraNodes = []) {
    const now = ctx.currentTime || 0;
    this._pruneVoices(now);

    while (this._activeVoices.length >= MAX_ACTIVE_VOICES) {
      const victim = this._activeVoices.shift();
      this._stopVoiceEntry(victim, now);
    }

    const entry = { startTime, endTime, sourceNode, gainNode };
    this._activeVoices.push(entry);

    sourceNode.onended = () => {
      const idx = this._activeVoices.indexOf(entry);
      if (idx >= 0) this._activeVoices.splice(idx, 1);
      try { sourceNode.disconnect(); } catch (_) {}
      try { gainNode.disconnect(); } catch (_) {}
      for (const n of extraNodes) {
        try { n.disconnect(); } catch (_) {}
      }
    };
  }

  _canTrigger(key, cooldownMs) {
    const now = this._nowMs();
    const prev = this._cooldowns.get(key) ?? -Infinity;
    if (now - prev < cooldownMs) return false;
    this._cooldowns.set(key, now);
    return true;
  }

  _runWithAudio(fn) {
    const ctx = this.unlock();
    if (!ctx || this.muted) return;

    if (ctx.state === "running" || !ctx.state) {
      fn(ctx);
      return;
    }

    // iOS Safari等で resume() 非同期完了前の初回タップはキューし、復帰直後に発音する
    this._pendingUnlockCues.push({ fn, queuedAt: this._nowMs() });
    if (this._pendingUnlockCues.length > PENDING_CUE_LIMIT) {
      this._pendingUnlockCues.shift();
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) {
      this._pendingUnlockCues = [];
      this.stopSpeech();
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime || 0;
      const g = this.masterGain.gain;
      try {
        g.cancelScheduledValues?.(now);
        g.setValueAtTime(g.value, now);
        if (this.muted) {
          g.linearRampToValueAtTime(0, now + 0.024);
          this._stopAllVoicesSoon(now + 0.028);
        } else {
          g.linearRampToValueAtTime(MASTER_GAIN_LEVEL, now + 0.018);
        }
      } catch (_) {
        g.value = this.muted ? 0 : MASTER_GAIN_LEVEL;
      }
    }
  }

  isMuted() {
    return this.muted;
  }

  unlock() {
    if (this.muted) return null;
    const AudioCtx = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this._bindContextEvents(this.ctx);
    }

    const ctx = this.ctx;
    this._ensureBus(ctx);

    if (this.masterGain && this.masterGain.gain.value < MASTER_GAIN_LEVEL * 0.9) {
      const now = ctx.currentTime || 0;
      try {
        this.masterGain.gain.cancelScheduledValues?.(now);
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(MASTER_GAIN_LEVEL, now + 0.015);
      } catch (_) {
        this.masterGain.gain.value = MASTER_GAIN_LEVEL;
      }
    }

    const needsResume = ctx.state === "suspended" || ctx.state === "interrupted";
    if (needsResume || !this._iosUnlocked) {
      this._triggerSilentUnlockBuffer(ctx);
    }

    if (needsResume && !this._resumingPromise && typeof ctx.resume === "function") {
      this._resumingPromise = Promise.resolve(ctx.resume())
        .then(() => {
          if (this.ctx === ctx && ctx.state === "running") {
            this._iosUnlocked = true;
            this._flushPendingCues();
          }
        })
        .catch(() => {})
        .finally(() => {
          this._resumingPromise = null;
        });
    } else if (ctx.state === "running") {
      this._iosUnlocked = true;
    }

    return ctx;
  }

  _tone(freq, { start = 0, duration = 0.16, type = "triangle", volume = 0.14, endFreq = null } = {}) {
    this._runWithAudio((ctx) => {
      const targetNode = this._ensureBus(ctx);
      const dur = Math.max(0.03, duration);
      const attack = Math.min(0.012, dur * 0.25);
      const release = Math.min(0.016, dur * 0.25);
      const now = (ctx.currentTime || 0) + Math.max(0, start);
      const stopTime = now + dur + 0.012;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, freq), now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), now + attack);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + Math.max(attack + 0.006, dur - release));
      gain.gain.linearRampToValueAtTime(0, now + dur);

      osc.connect(gain);
      gain.connect(targetNode);
      this._allocateVoice(ctx, now, stopTime, osc, gain);
      osc.start(now);
      osc.stop(stopTime);
    });
  }

  _noiseBurst({ duration = 0.05, volume = 0.07, highpass = 1200, start = 0 } = {}) {
    this._runWithAudio((ctx) => {
      const targetNode = this._ensureBus(ctx);
      const dur = Math.max(0.025, duration);
      const attack = Math.min(0.009, dur * 0.28);
      const now = (ctx.currentTime || 0) + Math.max(0, start);
      const stopTime = now + dur + 0.01;

      if (!this.noiseBuffer || this.noiseBuffer.sampleRate !== (ctx.sampleRate || 44100)) {
        const sr = ctx.sampleRate || 44100;
        const len = Math.floor(sr * 0.2);
        this.noiseBuffer = ctx.createBuffer(1, len, sr);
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
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(Math.max(0.001, volume), now + attack);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + Math.max(attack + 0.005, dur * 0.85));
      gain.gain.linearRampToValueAtTime(0, now + dur);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(targetNode);
      this._allocateVoice(ctx, now, stopTime, src, gain, [filter]);
      src.start(now);
      src.stop(stopTime);
    });
  }

  playTap() {
    if (!this._canTrigger("tap", 35)) return;
    this._tone(620, { duration: 0.07, type: "sine", volume: 0.11, endFreq: 780 });
  }

  playBeatTick(accent = false) {
    if (!this._canTrigger("beat", 40)) return;
    this._tone(accent ? 330 : 220, {
      duration: 0.06,
      type: "sine",
      volume: accent ? 0.085 : 0.05,
      endFreq: accent ? 180 : 140
    });
  }

  playStepCue(stepIndex) {
    if (!this._canTrigger("stepCue", 35)) return;
    const hz = PENTA_HZ[stepIndex % PENTA_HZ.length];
    this._tone(hz, { duration: 0.2, type: "triangle", volume: 0.135 });
  }

  playHop(stepIndex, isPerfect = false) {
    if (!this._canTrigger("hop", 45)) return;
    const hz = PENTA_HZ[stepIndex % PENTA_HZ.length];
    this._tone(hz * 0.85, { duration: 0.14, type: "triangle", volume: 0.15, endFreq: hz });
    if (isPerfect) {
      this._tone(hz * 1.5, { start: 0.05, duration: 0.2, type: "sine", volume: 0.11 });
    }
  }

  playRotate() {
    if (!this._canTrigger("rotate", 40)) return;
    this._noiseBurst({ duration: 0.035, volume: 0.05, highpass: 1600 });
    this._tone(420, { duration: 0.08, type: "triangle", volume: 0.12, endFreq: 690 });
  }

  playSlide() {
    if (!this._canTrigger("slide", 45)) return;
    this._tone(340, { duration: 0.07, type: "sine", volume: 0.095, endFreq: 520 });
  }

  playBounce() {
    if (!this._canTrigger("bounce", 55)) return;
    this._tone(740, { duration: 0.09, type: "sine", volume: 0.11, endFreq: 540 });
  }

  playCatch(combo = 1) {
    if (!this._canTrigger("catch", 50)) return;
    const hz = PENTA_HZ[Math.min(combo, PENTA_HZ.length - 1)];
    this._tone(hz * 0.75, { duration: 0.11, type: "triangle", volume: 0.15, endFreq: hz });
    this._tone(hz * 1.25, { start: 0.06, duration: 0.17, type: "sine", volume: 0.11 });
  }

  playGateClear(combo = 1) {
    if (!this._canTrigger("gateClear", 50)) return;
    const base = PENTA_HZ[Math.min(combo - 1, 4)];
    this._tone(base, { duration: 0.14, type: "triangle", volume: 0.14 });
    this._tone(base * 1.25, { start: 0.06, duration: 0.19, type: "triangle", volume: 0.12 });
  }

  playGentleMiss() {
    if (!this._canTrigger("miss", 80)) return;
    this._tone(270, { duration: 0.14, type: "sine", volume: 0.11, endFreq: 195 });
  }

  playTwistWhoosh() {
    if (!this._canTrigger("whoosh", 120)) return;
    this._noiseBurst({ duration: 0.13, volume: 0.045, highpass: 900 });
    this._tone(300, { duration: 0.25, type: "sine", volume: 0.11, endFreq: 600 });
  }

  playSlash(combo = 1, isPerfect = false) {
    if (!this._canTrigger("slash", 45)) return;
    // 書き順なぞり成功時の爽快な斬撃・魔法筆サウンド
    this._noiseBurst({ duration: 0.055, volume: 0.065, highpass: 1700 });
    const hz = PENTA_HZ[Math.min(combo, PENTA_HZ.length - 1)];
    this._tone(hz * 0.7, { duration: 0.13, type: "triangle", volume: 0.16, endFreq: hz * 1.1 });
    if (isPerfect) {
      this._tone(hz * 1.5, { start: 0.04, duration: 0.19, type: "sine", volume: 0.115 });
    }
  }

  playCharClear() {
    if (!this._canTrigger("charClear", 120)) return;
    [2, 3, 5].forEach((idx, i) => {
      this._tone(PENTA_HZ[idx], {
        start: i * 0.06,
        duration: 0.22,
        type: "triangle",
        volume: 0.14
      });
    });
  }

  playFanfare() {
    if (!this._canTrigger("fanfare", 220)) return;
    [0, 2, 3, 5].forEach((idx, i) => {
      this._tone(PENTA_HZ[idx], {
        start: i * 0.1,
        duration: i === 3 ? 0.4 : 0.15,
        type: "triangle",
        volume: 0.14
      });
    });
  }

  playHatch() {
    if (!this._canTrigger("hatch", 220)) return;
    this._noiseBurst({ duration: 0.065, volume: 0.065, highpass: 1300 });
    [0, 1, 2, 3, 5, 7].forEach((idx, i) => {
      this._tone(PENTA_HZ[idx], {
        start: 0.06 + i * 0.07,
        duration: i === 5 ? 0.42 : 0.13,
        type: i === 5 ? "sine" : "triangle",
        volume: 0.13
      });
    });
  }

  playCreatureVoice(seedIndex = 0) {
    if (!this._canTrigger("voice", 110)) return;
    const base = PENTA_HZ[seedIndex % 5];
    this._tone(base, { duration: 0.1, type: "sine", volume: 0.13, endFreq: base * 1.35 });
    this._tone(base * 1.2, { start: 0.09, duration: 0.13, type: "triangle", volume: 0.12, endFreq: base * 1.5 });
  }

  _setDucking(active) {
    this._isDucking = Boolean(active);
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime || 0;
    const target = this._isDucking ? DUCK_GAIN_LEVEL : 1.0;
    const rampSec = this._isDucking ? 0.04 : 0.14;
    try {
      const g = this.sfxGain.gain;
      g.cancelScheduledValues?.(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(target, now + rampSec);
    } catch (_) {
      this.sfxGain.gain.value = target;
    }
  }

  _clearSpeechTimers() {
    if (this._speechDelayTimer !== null) {
      clearTimeout(this._speechDelayTimer);
      this._speechDelayTimer = null;
    }
    if (this._speechDuckTimer !== null) {
      clearTimeout(this._speechDuckTimer);
      this._speechDuckTimer = null;
    }
  }

  speakJapanese(text, callbacks = null) {
    const onStart = callbacks && typeof callbacks.onStart === "function" ? callbacks.onStart : null;
    const onEnd = callbacks && typeof callbacks.onEnd === "function" ? callbacks.onEnd : null;
    if (this.muted || !text) {
      if (onEnd) {
        try { onEnd(); } catch (_) {}
      }
      return;
    }
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      if (onEnd) {
        try { onEnd(); } catch (_) {}
      }
      return;
    }
    const synthApi = window.speechSynthesis;
    try {
      this._clearSpeechTimers();
      this._speechSeq += 1;
      const seq = this._speechSeq;
      const wasSpeaking = Boolean(synthApi.speaking || synthApi.pending);

      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ja-JP";
      utter.rate = 0.88;
      utter.pitch = 1.1;

      let started = false;
      let ended = false;
      const notifyStart = () => {
        if (started || ended || this._speechSeq !== seq || this.muted) return;
        started = true;
        if (onStart) {
          try { onStart(); } catch (_) {}
        }
      };

      const finishDucking = () => {
        if (this._speechSeq !== seq) return;
        if (this._speechDuckTimer !== null) {
          clearTimeout(this._speechDuckTimer);
          this._speechDuckTimer = null;
        }
        this._setDucking(false);
        if (!ended) {
          ended = true;
          if (onEnd) {
            try { onEnd(); } catch (_) {}
          }
        }
      };
      utter.onstart = notifyStart;
      utter.onend = finishDucking;
      utter.onerror = finishDucking;

      this._setDucking(true);
      const maxSpeechMs = Math.min(8000, Math.max(1600, text.length * 260));
      this._speechDuckTimer = setTimeout(finishDucking, maxSpeechMs);
      if (typeof this._speechDuckTimer?.unref === "function") {
        this._speechDuckTimer.unref();
      }

      const doSpeak = () => {
        if (this.muted || this._speechSeq !== seq) {
          finishDucking();
          return;
        }
        try {
          synthApi.speak(utter);
        } catch (_) {
          finishDucking();
        }
      };

      synthApi.cancel();
      if (wasSpeaking) {
        // iOS Safari で発話中に cancel() 直後へ同期 speak() すると無音化する問題を回避
        this._speechDelayTimer = setTimeout(() => {
          this._speechDelayTimer = null;
          doSpeak();
        }, 65);
        if (typeof this._speechDelayTimer?.unref === "function") {
          this._speechDelayTimer.unref();
        }
      } else {
        doSpeak();
      }
    } catch (_) {
      this._setDucking(false);
    }
  }

  stopSpeech() {
    this._speechSeq += 1;
    this._clearSpeechTimers();
    this._setDucking(false);
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  }
}

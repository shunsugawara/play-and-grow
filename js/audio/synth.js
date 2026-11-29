/**
 * Web Audio API ゼロ依存シンセサイザー
 * マスターバス（sfxGain → voiceSumGain → Master LPF → DynamicsCompressor → MasterGain）、
 * プリスケーリング＆優先度付きボイス管理、コンボ半音上昇転調・和音アルペジオ、
 * iOS Safari アンロック＆interrupted復帰、発話ダッキング＆cancel()直後無音化回避を備える。
 */

const PENTA_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

const MASTER_GAIN_LEVEL = 0.82;
const VOICE_SUM_GAIN = 0.78;
const DUCK_GAIN_LEVEL = 0.28;
const MASTER_LPF_HZ = 3400;
const MAX_ACTIVE_VOICES = 8;
const MAX_SCHEDULED_VOICES = 32;
const IMMEDIATE_VOICE_WINDOW_SEC = 0.04;
const PENDING_CUE_LIMIT = 6;
const PENDING_CUE_TTL_MS = 260;
const RESUME_STALE_MS = 400;

export class SoundSynth {
  constructor(initialMuted = true) {
    this.ctx = null;
    this.muted = Boolean(initialMuted);
    this.noiseBuffer = null;
    this._silentBuffer = null;

    this._busCtx = null;
    this.sfxGain = null;
    this.voiceSumGain = null;
    this.masterFilter = null;
    this.compressor = null;
    this.masterGain = null;
    this.inputNode = null;

    this._iosUnlocked = false;
    this._resumingPromise = null;
    this._resumingStartedAt = 0;
    this._resumingTimer = null;
    this._resumingToken = 0;
    this._pendingUnlockCues = [];

    this._activeVoices = [];
    this._scheduledVoices = [];
    this._cooldowns = new Map();

    this._isDucking = false;
    this._speechSeq = 0;
    this._speechDelayTimer = null;
    this._speechDuckTimer = null;
    this._activeUtterance = null;
    this._jaVoice = null;
    this._voicesBound = false;
    this._onVoicesChanged = null;
    this._speechPrimed = false;
  }

  _nowMs() {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
      return performance.now();
    }
    return Date.now();
  }

  _semitoneHz(baseHz, semitones) {
    if (typeof baseHz !== "number" || !Number.isFinite(baseHz) || baseHz <= 0) {
      return 440;
    }
    const semi = typeof semitones === "number" && Number.isFinite(semitones) ? semitones : 0;
    const hz = baseHz * Math.pow(2, semi / 12);
    return Number.isFinite(hz) ? Math.max(40, Math.min(20000, hz)) : 440;
  }

  _comboOffsetSemitones(combo, max = 12) {
    const c = Number(combo);
    const safeCombo = Number.isFinite(c) ? c : 1;
    const safeMax = Number.isFinite(Number(max)) ? Number(max) : 12;
    return Math.min(Math.max(0, safeCombo - 1), safeMax);
  }

  _ensureBus(ctx) {
    if (this._busCtx === ctx && this.inputNode) {
      return this.inputNode;
    }

    this._busCtx = ctx;
    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this._isDucking ? DUCK_GAIN_LEVEL : 1.0;

    this.voiceSumGain = ctx.createGain();
    this.voiceSumGain.gain.value = VOICE_SUM_GAIN;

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
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 14;
      this.compressor.ratio.value = 8;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.14;
    }

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : MASTER_GAIN_LEVEL;

    const chain = [
      this.sfxGain,
      this.voiceSumGain,
      this.masterFilter,
      this.compressor,
      this.masterGain,
      ctx.destination
    ].filter(Boolean);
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

  _clearResumingTimer() {
    if (this._resumingTimer !== null) {
      clearTimeout(this._resumingTimer);
      this._resumingTimer = null;
    }
  }

  _stopVoiceEntry(entry, fadeAt, { disconnectImmediately = false } = {}) {
    if (!entry) return;
    const isRunning = Boolean(this.ctx && (!this.ctx.state || this.ctx.state === "running"));
    if (disconnectImmediately || !isRunning) {
      try {
        if (entry.sourceNode) {
          entry.sourceNode.onended = null;
          entry.sourceNode.stop?.(0);
          entry.sourceNode.disconnect?.();
        }
      } catch (_) {}
      try { entry.gainNode?.disconnect?.(); } catch (_) {}
      if (Array.isArray(entry.extraNodes)) {
        for (const n of entry.extraNodes) {
          try { n?.disconnect?.(); } catch (_) {}
        }
      }
      return;
    }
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

  _stopAllVoicesSoon(stopAt, options = {}) {
    const entries = [
      ...this._activeVoices.splice(0, this._activeVoices.length),
      ...this._scheduledVoices.splice(0, this._scheduledVoices.length)
    ];
    for (const entry of entries) {
      this._stopVoiceEntry(entry, stopAt, options);
    }
  }

  _pickVictimIndex(voices, refTime) {
    let bestIdx = 0;
    for (let i = 1; i < voices.length; i++) {
      const a = voices[i];
      const b = voices[bestIdx];
      if (
        a.priority < b.priority ||
        (a.priority === b.priority && (a.endTime - refTime) < (b.endTime - refTime))
      ) {
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  _pruneVoices(now) {
    this._activeVoices = this._activeVoices.filter((v) => now < v.endTime);

    const remainingScheduled = [];
    for (const v of this._scheduledVoices) {
      if (now >= v.endTime) continue;
      if (v.startTime <= now + IMMEDIATE_VOICE_WINDOW_SEC) {
        if (this._activeVoices.length >= MAX_ACTIVE_VOICES) {
          const victimIdx = this._pickVictimIndex(this._activeVoices, now);
          const victim = this._activeVoices[victimIdx];
          if (victim && victim.priority <= v.priority) {
            this._activeVoices.splice(victimIdx, 1);
            this._stopVoiceEntry(victim, now);
            this._activeVoices.push(v);
          } else {
            this._stopVoiceEntry(v, now);
          }
        } else {
          this._activeVoices.push(v);
        }
      } else {
        remainingScheduled.push(v);
      }
    }
    this._scheduledVoices = remainingScheduled;
  }

  _countOverlappingVoices(startTime, endTime) {
    let count = 0;
    for (const v of this._activeVoices) {
      if (v.startTime < endTime && v.endTime > startTime) count += 1;
    }
    for (const v of this._scheduledVoices) {
      if (v.startTime < endTime && v.endTime > startTime) count += 1;
    }
    return count;
  }

  _prescaleVolume(volume, startTime, endTime) {
    const overlapCount = this._countOverlappingVoices(startTime, endTime) + 1;
    return volume * Math.min(1, 1.15 / Math.sqrt(Math.max(1, overlapCount)));
  }

  _removeVoiceEntry(entry) {
    const activeIdx = this._activeVoices.indexOf(entry);
    if (activeIdx >= 0) this._activeVoices.splice(activeIdx, 1);
    const schedIdx = this._scheduledVoices.indexOf(entry);
    if (schedIdx >= 0) this._scheduledVoices.splice(schedIdx, 1);
  }

  _allocateVoice(ctx, startTime, endTime, sourceNode, gainNode, extraNodes = [], priority = 1) {
    const now = ctx.currentTime || 0;
    this._pruneVoices(now);

    const entry = { startTime, endTime, sourceNode, gainNode, extraNodes, priority };
    let admitted = true;

    if (startTime <= now + IMMEDIATE_VOICE_WINDOW_SEC) {
      while (this._activeVoices.length >= MAX_ACTIVE_VOICES) {
        const victimIdx = this._pickVictimIndex(this._activeVoices, now);
        const victim = this._activeVoices[victimIdx];
        if (victim.priority > priority) {
          admitted = false;
          this._stopVoiceEntry(entry, now);
          break;
        }
        this._activeVoices.splice(victimIdx, 1);
        this._stopVoiceEntry(victim, now);
      }
      if (admitted) {
        this._activeVoices.push(entry);
      }
    } else {
      const concurrent = [];
      for (const v of this._activeVoices) {
        if (v.startTime <= startTime && startTime < v.endTime) concurrent.push(v);
      }
      for (const v of this._scheduledVoices) {
        if (v.startTime <= startTime && startTime < v.endTime) concurrent.push(v);
      }

      if (concurrent.length >= MAX_ACTIVE_VOICES) {
        const victimIdx = this._pickVictimIndex(concurrent, startTime);
        const victim = concurrent[victimIdx];
        if (victim && victim.priority <= priority) {
          this._removeVoiceEntry(victim);
          this._stopVoiceEntry(victim, startTime);
        } else {
          admitted = false;
          this._stopVoiceEntry(entry, startTime);
        }
      }

      if (admitted) {
        while (this._scheduledVoices.length >= MAX_SCHEDULED_VOICES) {
          const victimIdx = this._pickVictimIndex(this._scheduledVoices, now);
          const [victim] = this._scheduledVoices.splice(victimIdx, 1);
          this._stopVoiceEntry(victim, Math.max(now, victim.startTime));
        }
        this._scheduledVoices.push(entry);
      }
    }

    sourceNode.onended = () => {
      this._removeVoiceEntry(entry);
      try { sourceNode.disconnect(); } catch (_) {}
      try { gainNode.disconnect(); } catch (_) {}
      for (const n of extraNodes) {
        try { n.disconnect(); } catch (_) {}
      }
    };

    return admitted;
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
      this._clearResumingTimer();
      this._resumingToken += 1;
      this._resumingPromise = null;
      this.stopSpeech();
    }
    const isRunning = Boolean(this.ctx && (!this.ctx.state || this.ctx.state === "running"));
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime || 0;
      const g = this.masterGain.gain;
      try {
        g.cancelScheduledValues?.(now);
        g.setValueAtTime(g.value, now);
        if (this.muted) {
          g.linearRampToValueAtTime(0, now + 0.024);
          this._stopAllVoicesSoon(now + 0.028, { disconnectImmediately: !isRunning });
        } else {
          g.linearRampToValueAtTime(MASTER_GAIN_LEVEL, now + 0.018);
        }
      } catch (_) {
        g.value = this.muted ? 0 : MASTER_GAIN_LEVEL;
        if (this.muted) {
          this._stopAllVoicesSoon(now, { disconnectImmediately: true });
        }
      }
    } else if (this.muted) {
      this._stopAllVoicesSoon(0, { disconnectImmediately: true });
    }
  }

  isMuted() {
    return this.muted;
  }

  unlock(options = null) {
    if (this.muted) return null;
    const AudioCtx = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch (_) {
        this.ctx = null;
        return null;
      }
      if (!this.ctx) return null;
      this._bindContextEvents(this.ctx);
    }

    const ctx = this.ctx;
    try {
      this._ensureBus(ctx);
    } catch (_) {
      return null;
    }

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

    const forceRetry = Boolean(options && options.userGesture);
    if (
      this._resumingPromise &&
      (forceRetry || this._nowMs() - this._resumingStartedAt >= RESUME_STALE_MS)
    ) {
      // iOS Safari 等で非ユーザージェスチャの ctx.resume() が宙ぶらりんになった場合の永久ロック防止
      this._resumingToken += 1;
      this._clearResumingTimer();
      this._resumingPromise = null;
    }

    if (needsResume && !this._resumingPromise && typeof ctx.resume === "function") {
      const token = ++this._resumingToken;
      this._resumingStartedAt = this._nowMs();
      this._clearResumingTimer();
      this._resumingTimer = setTimeout(() => {
        this._resumingTimer = null;
        if (this._resumingToken === token) {
          this._resumingPromise = null;
        }
      }, RESUME_STALE_MS);
      if (typeof this._resumingTimer?.unref === "function") {
        this._resumingTimer.unref();
      }

      let resumeResult;
      try {
        resumeResult = ctx.resume();
      } catch (err) {
        resumeResult = Promise.reject(err);
      }

      const finishResume = () => {
        if (this._resumingToken === token) {
          this._clearResumingTimer();
          this._resumingPromise = null;
        }
      };

      this._resumingPromise = Promise.resolve(resumeResult).then(
        () => {
          try {
            if (this._resumingToken !== token) return;
            if (this.ctx === ctx && ctx.state === "running") {
              this._iosUnlocked = true;
              this._flushPendingCues();
            }
          } finally {
            finishResume();
          }
        },
        () => {
          finishResume();
        }
      );
    } else if (ctx.state === "running") {
      this._iosUnlocked = true;
    }

    return ctx;
  }

  _tone(
    freq,
    {
      start = 0,
      duration = 0.16,
      type = "triangle",
      volume = 0.14,
      endFreq = null,
      priority = 1,
      hold = 0,
      detune = 0
    } = {}
  ) {
    if (typeof freq !== "number" || !Number.isFinite(freq) || freq <= 0) return;
    const safeFreq = Math.max(40, Math.min(20000, freq));
    const safeStart = typeof start === "number" && Number.isFinite(start) ? Math.max(0, start) : 0;
    const safeDuration = typeof duration === "number" && Number.isFinite(duration) ? Math.max(0.03, duration) : 0.16;
    const safeVolume = typeof volume === "number" && Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.14;
    const safeEndFreq = endFreq !== null && endFreq !== undefined
      ? (typeof endFreq === "number" && Number.isFinite(endFreq) && endFreq > 0
        ? Math.max(40, Math.min(20000, endFreq))
        : null)
      : null;
    const safePriority = typeof priority === "number" && Number.isFinite(priority) ? priority : 1;
    const safeHold = typeof hold === "number" && Number.isFinite(hold) ? Math.max(0, hold) : 0;
    const safeDetune = typeof detune === "number" && Number.isFinite(detune) ? detune : 0;

    this._runWithAudio((ctx) => {
      try {
        const targetNode = this._ensureBus(ctx);
        const dur = safeDuration;
        const baseNow = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
        const now = baseNow + safeStart;
        const stopTime = now + dur + 0.012;
        const scaledVol = this._prescaleVolume(safeVolume, now, stopTime);

        const attack = Math.min(0.012, dur * 0.25);
        const holdSec = Math.max(0, Math.min(safeHold, Math.max(0, dur - attack - 0.014)));
        const release = Math.min(0.016, Math.max(0.004, (dur - attack - holdSec) * 0.25));

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(safeFreq, now);
        if (safeDetune && osc.detune && typeof osc.detune.setValueAtTime === "function") {
          osc.detune.setValueAtTime(safeDetune, now);
        }
        if (safeEndFreq !== null) {
          osc.frequency.exponentialRampToValueAtTime(safeEndFreq, now + dur);
        }

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.001, scaledVol), now + attack);
        if (holdSec > 0) {
          gain.gain.setValueAtTime(Math.max(0.001, scaledVol), now + attack + holdSec);
        }
        gain.gain.exponentialRampToValueAtTime(0.0008, now + Math.max(attack + holdSec + 0.006, dur - release));
        gain.gain.linearRampToValueAtTime(0, now + dur);

        osc.connect(gain);
        gain.connect(targetNode);
        const admitted = this._allocateVoice(ctx, now, stopTime, osc, gain, [], safePriority);
        if (!admitted) {
          try { osc.disconnect(); } catch (_) {}
          try { gain.disconnect(); } catch (_) {}
          return;
        }
        osc.start(now);
        osc.stop(stopTime);
      } catch (_) {}
    });
  }

  _noiseBurst({ duration = 0.05, volume = 0.07, highpass = 1200, start = 0, priority = 1 } = {}) {
    const safeDuration = typeof duration === "number" && Number.isFinite(duration) ? Math.max(0.025, duration) : 0.05;
    const safeVolume = typeof volume === "number" && Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.07;
    const safeHighpass = typeof highpass === "number" && Number.isFinite(highpass) ? Math.max(20, Math.min(20000, highpass)) : 1200;
    const safeStart = typeof start === "number" && Number.isFinite(start) ? Math.max(0, start) : 0;
    const safePriority = typeof priority === "number" && Number.isFinite(priority) ? priority : 1;

    this._runWithAudio((ctx) => {
      try {
        const targetNode = this._ensureBus(ctx);
        const dur = safeDuration;
        const attack = Math.min(0.009, dur * 0.28);
        const baseNow = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
        const now = baseNow + safeStart;
        const stopTime = now + dur + 0.01;
        const scaledVol = this._prescaleVolume(safeVolume, now, stopTime);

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
        filter.frequency.value = safeHighpass;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(Math.max(0.001, scaledVol), now + attack);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + Math.max(attack + 0.005, dur * 0.85));
        gain.gain.linearRampToValueAtTime(0, now + dur);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(targetNode);
        const admitted = this._allocateVoice(ctx, now, stopTime, src, gain, [filter], safePriority);
        if (!admitted) {
          try { src.disconnect(); } catch (_) {}
          try { filter.disconnect(); } catch (_) {}
          try { gain.disconnect(); } catch (_) {}
          return;
        }
        src.start(now);
        src.stop(stopTime);
      } catch (_) {}
    });
  }

  playChordArpeggio(
    rootHz,
    intervals = [0, 4, 7, 12],
    {
      stepSec = 0.045,
      duration = 0.19,
      type = "triangle",
      volume = 0.12,
      priority = 1,
      start = 0,
      hold = 0
    } = {}
  ) {
    if (typeof rootHz !== "number" || !Number.isFinite(rootHz) || rootHz <= 0) return;
    if (!Array.isArray(intervals) || intervals.length === 0) return;
    const safeVolume = typeof volume === "number" && Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.12;
    const safeStepSec = typeof stepSec === "number" && Number.isFinite(stepSec) ? Math.max(0, stepSec) : 0.045;
    const safeStart = typeof start === "number" && Number.isFinite(start) ? Math.max(0, start) : 0;
    const normVolume = safeVolume / Math.sqrt(Math.max(1, intervals.length));
    intervals.forEach((semi, idx) => {
      if (typeof semi !== "number" || !Number.isFinite(semi)) return;
      const hz = this._semitoneHz(rootHz, semi);
      this._tone(hz, {
        start: safeStart + idx * safeStepSec,
        duration,
        type,
        volume: normVolume,
        priority,
        hold
      });
    });
  }

  playTap() {
    if (!this._canTrigger("tap", 35)) return;
    this._tone(620, { duration: 0.07, type: "sine", volume: 0.11, endFreq: 780, priority: 0 });
  }

  playBeatTick(accent = false) {
    if (!this._canTrigger("beat", 40)) return;
    this._tone(accent ? 330 : 220, {
      duration: 0.06,
      type: "sine",
      volume: accent ? 0.085 : 0.05,
      endFreq: accent ? 180 : 140,
      priority: 0
    });
  }

  playStepCue(stepIndex) {
    if (!this._canTrigger("stepCue", 35)) return;
    const raw = Number(stepIndex);
    const safeIdx = Number.isFinite(raw) ? Math.abs(Math.trunc(raw)) : 0;
    const hz = PENTA_HZ[safeIdx % PENTA_HZ.length];
    this._tone(hz, { duration: 0.2, type: "triangle", volume: 0.135, priority: 1 });
  }

  playHop(stepIndex, isPerfect = false, combo = 1) {
    if (!this._canTrigger("hop", 45)) return;
    const raw = Number(stepIndex);
    const safeIdx = Number.isFinite(raw) ? Math.abs(Math.trunc(raw)) : 0;
    const baseHz = PENTA_HZ[safeIdx % PENTA_HZ.length];
    const hz = this._semitoneHz(baseHz, this._comboOffsetSemitones(combo, 12));
    this._tone(hz * 0.85, { duration: 0.14, type: "triangle", volume: 0.15, endFreq: hz, priority: 1 });
    if (isPerfect) {
      this.playChordArpeggio(hz, [7, 12], {
        start: 0.045,
        stepSec: 0.042,
        duration: 0.19,
        type: "sine",
        volume: 0.14,
        priority: 1
      });
    }
  }

  playRotate() {
    if (!this._canTrigger("rotate", 40)) return;
    this._noiseBurst({ duration: 0.035, volume: 0.05, highpass: 1600, priority: 1 });
    this._tone(420, { duration: 0.08, type: "triangle", volume: 0.12, endFreq: 690, priority: 1 });
  }

  playSlide() {
    if (!this._canTrigger("slide", 45)) return;
    this._tone(340, { duration: 0.07, type: "sine", volume: 0.095, endFreq: 520, priority: 1 });
  }

  playBounce() {
    if (!this._canTrigger("bounce", 55)) return;
    this._tone(740, { duration: 0.09, type: "sine", volume: 0.11, endFreq: 540, priority: 1 });
  }

  playCatch(combo = 1) {
    if (!this._canTrigger("catch", 50)) return;
    const c = Number(combo) || 1;
    const rootHz = this._semitoneHz(523.25, this._comboOffsetSemitones(c, 12));
    const intervals = c >= 5 ? [0, 4, 7, 11, 12] : c >= 3 ? [0, 4, 7, 12] : [0, 4, 7];
    this.playChordArpeggio(rootHz, intervals, {
      stepSec: 0.038,
      duration: 0.18,
      type: "triangle",
      volume: 0.18,
      priority: 1
    });
  }

  playGateClear(combo = 1) {
    if (!this._canTrigger("gateClear", 50)) return;
    const c = Number(combo) || 1;
    const rootHz = this._semitoneHz(392.0, this._comboOffsetSemitones(c, 12));
    const intervals = c >= 4 ? [0, 4, 7, 12] : [0, 4, 7];
    this.playChordArpeggio(rootHz, intervals, {
      stepSec: 0.045,
      duration: 0.19,
      type: "triangle",
      volume: 0.18,
      priority: 1
    });
  }

  playGentleMiss() {
    if (!this._canTrigger("miss", 80)) return;
    this._tone(270, { duration: 0.14, type: "sine", volume: 0.11, endFreq: 195, priority: 1 });
  }

  playTwistWhoosh() {
    if (!this._canTrigger("whoosh", 120)) return;
    this._noiseBurst({ duration: 0.13, volume: 0.045, highpass: 900, priority: 1 });
    this._tone(300, { duration: 0.25, type: "sine", volume: 0.11, endFreq: 600, priority: 1 });
  }

  playSlash(combo = 1, isPerfect = false) {
    if (!this._canTrigger("slash", 45)) return;
    // 書き順なぞり成功時の爽快な斬撃・魔法筆サウンド
    const c = Number(combo) || 1;
    this._noiseBurst({ duration: 0.055, volume: 0.065, highpass: 1700, priority: 1 });
    const rootHz = this._semitoneHz(523.25, this._comboOffsetSemitones(c, 12));
    this._tone(rootHz * 0.72, { duration: 0.13, type: "triangle", volume: 0.16, endFreq: rootHz, priority: 1 });
    if (isPerfect || c >= 3) {
      this.playChordArpeggio(rootHz, [7, 12], {
        start: 0.035,
        stepSec: 0.04,
        duration: 0.18,
        type: "sine",
        volume: isPerfect ? 0.15 : 0.12,
        priority: 1
      });
    }
  }

  playBeamFire(combo = 1, isMerged = false) {
    if (!this._canTrigger("beamFire", 45)) return;
    // NumBeamレーザー発射専用の光線チャープ＋エネルギー発振サウンド（0.24s後の着弾音へ綺麗に繋がる短さ）
    const c = Number(combo) || 1;
    const rootHz = this._semitoneHz(440.0, this._comboOffsetSemitones(c, 10));
    this._noiseBurst({ duration: 0.045, volume: 0.055, highpass: 1500, priority: 1 });
    this._tone(rootHz * 0.75, { duration: 0.13, type: "triangle", volume: 0.14, endFreq: rootHz * 1.55, priority: 1 });
    this._tone(rootHz * 1.5, { start: 0.02, duration: 0.11, type: "sine", volume: 0.09, endFreq: rootHz * 2.1, priority: 1 });
    if (isMerged) {
      // 合体オーブの太径レーザー時は5度・オクターブのエネルギー倍音を加える
      this.playChordArpeggio(rootHz, [7, 12], {
        start: 0.03,
        stepSec: 0.03,
        duration: 0.14,
        type: "sine",
        volume: 0.13,
        priority: 1
      });
    }
  }

  playCharClear() {
    if (!this._canTrigger("charClear", 120)) return;
    this.playChordArpeggio(523.25, [0, 4, 7, 14], {
      stepSec: 0.05,
      duration: 0.24,
      type: "triangle",
      volume: 0.19,
      priority: 2,
      hold: 0.04
    });
  }

  playRoundClear() {
    if (!this._canTrigger("roundClear", 120)) return;
    // 最終タップのplayHopと干渉しないよう0.08s後からC5ルート持続＋上昇ペンタトニックを鳴らす
    this._tone(523.25, {
      start: 0.08,
      duration: 0.36,
      hold: 0.12,
      type: "sine",
      volume: 0.1,
      priority: 2
    });
    this.playChordArpeggio(523.25, [0, 4, 7, 9, 12], {
      start: 0.08,
      stepSec: 0.055,
      duration: 0.22,
      type: "triangle",
      volume: 0.18,
      priority: 2
    });
  }

  playFanfare() {
    if (!this._canTrigger("fanfare", 220)) return;
    // C4+G4の暖かい和音ベース＋C5メジャー7th上昇アルペジオ
    this._tone(261.63, { start: 0, duration: 0.56, hold: 0.22, type: "sine", volume: 0.11, priority: 2 });
    this._tone(392.0, { start: 0, duration: 0.56, hold: 0.22, type: "sine", volume: 0.09, priority: 2 });
    this.playChordArpeggio(523.25, [0, 4, 7, 11, 12], {
      start: 0.02,
      stepSec: 0.075,
      duration: 0.28,
      type: "triangle",
      volume: 0.2,
      priority: 2,
      hold: 0.04
    });
  }

  playEggTap(progress = 0, goal = 5) {
    if (!this._canTrigger("eggTap", 45)) return;
    const safeGoal = Math.max(1, Number(goal) || 5);
    const step = Math.max(0, Math.min(safeGoal, Number(progress) || 0));

    // 第1層: 硬質な殻の打撃アタック
    this._noiseBurst({ duration: 0.022, volume: 0.06, highpass: 1400, priority: 1 });

    // 第2層: 空洞共鳴（進捗に応じて370Hzから半音ずつ上昇するダブルノック）
    const base = this._semitoneHz(370, step);
    this._tone(base, {
      duration: 0.065,
      type: "triangle",
      volume: 0.14,
      endFreq: base * 0.72,
      priority: 1
    });
    this._tone(base * 1.12, {
      start: 0.075,
      duration: 0.055,
      type: "triangle",
      volume: 0.1,
      endFreq: base * 1.12 * 0.74,
      priority: 1
    });

    // 孵化直前演出: 殻の内側からの小さな応答「ピヨッ♪」と微細なヒビ音
    if (safeGoal - step <= 1) {
      this._noiseBurst({ start: 0.085, duration: 0.028, volume: 0.035, highpass: 2100, priority: 1 });
      this._tone(base * 2.2, {
        start: 0.09,
        duration: 0.09,
        type: "sine",
        volume: 0.09,
        endFreq: base * 2.8,
        priority: 1
      });
    }
  }

  playNewLumiFanfare() {
    if (!this._canTrigger("newLumiFanfare", 350)) return;
    // 第1段階 [0.00s〜0.10s]: 孵化クラックノイズ＋上行スウィープ
    this._noiseBurst({ start: 0, duration: 0.065, volume: 0.065, highpass: 1200, priority: 2 });
    this._tone(261.63, {
      start: 0.01,
      duration: 0.095,
      type: "triangle",
      volume: 0.14,
      endFreq: 523.25,
      priority: 2
    });

    // 第2段階 [0.10s〜0.62s]: 暖かい和音パッド＋王道ファンファーレ動機
    this._tone(261.63, { start: 0.1, duration: 0.32, hold: 0.14, type: "sine", volume: 0.09, priority: 2 });
    this._tone(392.0, { start: 0.34, duration: 0.3, hold: 0.12, type: "sine", volume: 0.09, priority: 2 });

    const motif = [
      { hz: 523.25, start: 0.1, dur: 0.075 },
      { hz: 523.25, start: 0.18, dur: 0.075 },
      { hz: 523.25, start: 0.26, dur: 0.075 },
      { hz: 783.99, start: 0.34, dur: 0.095 },
      { hz: 880.0, start: 0.44, dur: 0.08 },
      { hz: 783.99, start: 0.52, dur: 0.085 },
      { hz: 1046.5, start: 0.6, dur: 0.32, hold: 0.08 }
    ];
    for (const note of motif) {
      this._tone(note.hz, {
        start: note.start,
        duration: note.dur,
        hold: note.hold || 0,
        type: "triangle",
        volume: 0.15,
        priority: 2
      });
    }
    this._tone(659.25, { start: 0.6, duration: 0.28, hold: 0.06, type: "sine", volume: 0.08, priority: 2 });

    // 第3段階 [0.58s〜1.05s]: 高音 Cmaj9 シマーアルペジオ (C6, E6, G6, B6, D7)
    this.playChordArpeggio(1046.5, [0, 4, 7, 11, 14], {
      start: 0.58,
      stepSec: 0.055,
      duration: 0.24,
      type: "sine",
      volume: 0.16,
      priority: 2,
      hold: 0.04
    });
  }

  playHatch(options = {}) {
    const { isNew = false } = options || {};
    if (isNew) {
      this.playNewLumiFanfare();
      return;
    }
    if (!this._canTrigger("hatch", 220)) return;
    // 再会時はハートフルな和音アルペジオ
    this._noiseBurst({ duration: 0.055, volume: 0.055, highpass: 1300, priority: 2 });
    this._tone(261.63, { start: 0.04, duration: 0.44, hold: 0.18, type: "sine", volume: 0.1, priority: 2 });
    this.playChordArpeggio(523.25, [0, 4, 7, 12], {
      start: 0.05,
      stepSec: 0.065,
      duration: 0.28,
      type: "triangle",
      volume: 0.19,
      priority: 2,
      hold: 0.04
    });
    this._tone(1318.51, { start: 0.28, duration: 0.34, type: "sine", volume: 0.08, priority: 2 });
  }

  playCreatureVoice(seedIndex = 0) {
    if (!this._canTrigger("voice", 110)) return;
    const raw = Number(seedIndex);
    const safeIdx = Number.isFinite(raw) ? Math.abs(Math.trunc(raw)) : 0;
    const base = PENTA_HZ[safeIdx % 5];
    this._tone(base, { duration: 0.1, type: "sine", volume: 0.13, endFreq: base * 1.35, priority: 1 });
    this._tone(base * 1.2, { start: 0.09, duration: 0.13, type: "triangle", volume: 0.12, endFreq: base * 1.5, priority: 1 });
  }

  /**
   * おやすみスクリーン表示時の優しいオルゴール風・下降ペンタトニック子守唄チャイム（無音時は何もしない）
   */
  playRestChime() {
    if (this.muted) return;
    if (!this._canTrigger("restChime", 500)) return;
    const notes = [
      { hz: 783.99, start: 0, dur: 0.34, vol: 0.11 },     // G5
      { hz: 659.25, start: 0.2, dur: 0.36, vol: 0.11 },   // E5
      { hz: 587.33, start: 0.4, dur: 0.38, vol: 0.105 },  // D5
      { hz: 523.25, start: 0.62, dur: 0.48, vol: 0.115 }, // C5
      { hz: 392.0, start: 0.88, dur: 0.65, vol: 0.095 }   // G4
    ];
    for (const n of notes) {
      this._tone(n.hz, {
        start: n.start,
        duration: n.dur,
        hold: 0.08,
        type: "sine",
        volume: n.vol,
        priority: 2
      });
      this._tone(n.hz * 2, {
        start: n.start + 0.01,
        duration: n.dur * 0.6,
        type: "sine",
        volume: n.vol * 0.24,
        priority: 1
      });
    }
  }

  /**
   * 休憩画面でルミをなでて寝かしつける時の柔らかな1〜2音（無音時は何もしない）
   */
  playRestSleepTap(sleeping = false) {
    if (this.muted) return;
    if (!this._canTrigger("restSleepTap", 140)) return;
    if (sleeping) {
      this._tone(523.25, { start: 0, duration: 0.28, hold: 0.05, type: "sine", volume: 0.11, priority: 2 });
      this._tone(392.0, { start: 0.14, duration: 0.42, hold: 0.08, type: "sine", volume: 0.095, priority: 2 });
      return;
    }
    this._tone(659.25, { start: 0, duration: 0.22, type: "sine", volume: 0.095, endFreq: 587.33, priority: 1 });
  }

  /**
   * なでなで時の優しい触覚音（ペンタトニックの柔らかな上昇チャイム。無音時は何もしない）
   */
  playPet(bondLevel = 0) {
    if (this.muted) return;
    if (!this._canTrigger("pet", 95)) return;
    const lvl = Math.max(0, Math.min(3, Math.round(Number(bondLevel) || 0)));
    const base = PENTA_HZ[lvl % PENTA_HZ.length];
    this._tone(base, {
      start: 0,
      duration: 0.11,
      type: "sine",
      volume: 0.105,
      endFreq: base * 1.12,
      priority: 1
    });
    this._tone(base * 1.25, {
      start: 0.055,
      duration: 0.13,
      type: "triangle",
      volume: 0.085,
      endFreq: base * 1.5,
      priority: 1
    });
    if (lvl >= 2) {
      this._tone(base * 2, {
        start: 0.1,
        duration: 0.12,
        type: "sine",
        volume: 0.055,
        priority: 1
      });
    }
  }

  /**
   * なかよしレベルアップ時のキラッと和音アルペジオ（無音時は何もしない）
   */
  playBondLevelUp(bondLevel = 1) {
    if (this.muted) return;
    if (!this._canTrigger("bondLevelUp", 240)) return;
    const lvl = Math.max(1, Math.min(3, Math.round(Number(bondLevel) || 1)));
    const rootHz = lvl >= 3 ? 659.25 : lvl === 2 ? 587.33 : 523.25;
    const intervals = lvl >= 3 ? [0, 4, 7, 11, 12, 16] : [0, 4, 7, 12];
    this.playChordArpeggio(rootHz, intervals, {
      stepSec: 0.052,
      duration: 0.24,
      type: "triangle",
      volume: 0.18,
      priority: 2,
      hold: 0.03
    });
    this._tone(rootHz * 2, {
      start: 0.16,
      duration: 0.28,
      type: "sine",
      volume: 0.08,
      priority: 2
    });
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

  _bindSpeechVoices(synthApi) {
    if (!synthApi || this._voicesBound) return;
    this._voicesBound = true;
    this._onVoicesChanged = () => {
      this._selectJapaneseVoice(synthApi);
    };
    try {
      if (typeof synthApi.addEventListener === "function") {
        synthApi.addEventListener("voiceschanged", this._onVoicesChanged);
      } else if ("onvoiceschanged" in synthApi && !synthApi.onvoiceschanged) {
        synthApi.onvoiceschanged = this._onVoicesChanged;
      }
    } catch (_) {}
  }

  _selectJapaneseVoice(synthApi) {
    if (!synthApi || typeof synthApi.getVoices !== "function") {
      return this._jaVoice;
    }
    try {
      const voices = synthApi.getVoices();
      if (!Array.isArray(voices) || voices.length === 0) {
        return this._jaVoice;
      }
      const norm = (lang) => String(lang || "").trim().toLowerCase().replace(/_/g, "-");
      const exactJa = voices.filter((v) => norm(v?.lang) === "ja-jp");
      const prefixJa = voices.filter((v) => /^ja(-|$)/.test(norm(v?.lang)));
      const pool = exactJa.length > 0 ? exactJa : prefixJa;
      if (pool.length > 0) {
        this._jaVoice =
          pool.find((v) => v?.localService) ||
          pool.find((v) => v?.default) ||
          pool[0] ||
          null;
      }
    } catch (_) {}
    return this._jaVoice;
  }

  /**
   * 音ONボタン等の同期ユーザージェスチャ内で speechSynthesis セッションを事前準備する。
   */
  primeSpeech() {
    if (this.muted) return false;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
    const synthApi = window.speechSynthesis;
    if (!synthApi || typeof SpeechSynthesisUtterance !== "function") return false;
    try {
      this._bindSpeechVoices(synthApi);
      const voice = this._selectJapaneseVoice(synthApi);
      if (synthApi.paused && typeof synthApi.resume === "function") {
        synthApi.resume();
      }
      if (this._speechPrimed || synthApi.speaking || synthApi.pending) {
        this._speechPrimed = true;
        return true;
      }
      const utter = new SpeechSynthesisUtterance(" ");
      utter.lang = "ja-JP";
      utter.volume = 0;
      utter.rate = 2;
      if (voice) {
        utter.voice = voice;
      }
      this._activeUtterance = utter;
      const clearPrime = () => {
        if (this._activeUtterance === utter) {
          this._activeUtterance = null;
        }
      };
      utter.onend = clearPrime;
      utter.onerror = clearPrime;
      synthApi.speak(utter);
      this._speechPrimed = true;
      return true;
    } catch (_) {
      return false;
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
      this._bindSpeechVoices(synthApi);
      const selectedVoice = this._selectJapaneseVoice(synthApi);
      if (synthApi.paused && typeof synthApi.resume === "function") {
        synthApi.resume();
      }
      const wasSpeaking = Boolean(synthApi.speaking || synthApi.pending);

      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ja-JP";
      utter.rate = 0.88;
      utter.pitch = 1.1;
      if (selectedVoice) {
        utter.voice = selectedVoice;
      }
      // GC 回収による onstart / onend 消失を防ぐためインスタンス参照を保持
      this._activeUtterance = utter;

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
        if (this._activeUtterance === utter) {
          this._activeUtterance = null;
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
          if (synthApi.paused && typeof synthApi.resume === "function") {
            synthApi.resume();
          }
          this._activeUtterance = utter;
          synthApi.speak(utter);
          this._speechPrimed = true;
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
      this._activeUtterance = null;
      this._setDucking(false);
    }
  }

  stopSpeech() {
    this._speechSeq += 1;
    this._clearSpeechTimers();
    this._activeUtterance = null;
    this._setDucking(false);
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  }
}

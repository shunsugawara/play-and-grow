(function () {
  window.PlayGrow = window.PlayGrow || {};

  let audioCtx = null;
  let muted = false;
  let speechEnabled = true;

  function getContext() {
    if (muted) return null;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function unlock() {
    getContext();
  }

  function playTone(freq, startOffset, duration, type, volume) {
    const ctx = getContext();
    if (!ctx) return;

    const now = ctx.currentTime + (startOffset || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume || 0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playTap() {
    playTone(540, 0, 0.07, "triangle", 0.12);
  }

  function playNote(freq, duration) {
    playTone(freq || 440, 0, duration || 0.28, "triangle", 0.2);
  }

  function playCorrect() {
    // 明るいピンポーン
    playTone(659.25, 0, 0.13, "triangle", 0.18);      // ミ
    playTone(880.0, 0.11, 0.28, "triangle", 0.2);     // ラ
  }

  function playWrong() {
    // やさしい「ぽよん」（強い否定感を与えない）
    playTone(300, 0, 0.14, "sine", 0.14);
    playTone(240, 0.11, 0.18, "sine", 0.12);
  }

  function playFanfare() {
    const notes = [
      { f: 523.25, t: 0.0, d: 0.14 },  // ド
      { f: 659.25, t: 0.13, d: 0.14 }, // ミ
      { f: 783.99, t: 0.26, d: 0.14 }, // ソ
      { f: 1046.5, t: 0.4, d: 0.45 }   // 高いド
    ];
    notes.forEach((n) => playTone(n.f, n.t, n.d, "triangle", 0.2));
  }

  function speak(text) {
    if (muted || !speechEnabled) return;
    if (!("speechSynthesis" in window) || !text) return;

    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ja-JP";
      utter.rate = 0.94;
      utter.pitch = 1.12;
      window.speechSynthesis.speak(utter);
    } catch (_) {
      // 読み上げ非対応環境では無視
    }
  }

  function stopSpeech() {
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {}
    }
  }

  function setMuted(value) {
    muted = Boolean(value);
    if (muted) stopSpeech();
  }

  function isMuted() {
    return muted;
  }

  function setSpeechEnabled(value) {
    speechEnabled = Boolean(value);
    if (!speechEnabled) stopSpeech();
  }

  function isSpeechEnabled() {
    return speechEnabled;
  }

  window.PlayGrow.Sound = {
    unlock,
    playTap,
    playNote,
    playCorrect,
    playWrong,
    playFanfare,
    speak,
    stopSpeech,
    setMuted,
    isMuted,
    setSpeechEnabled,
    isSpeechEnabled
  };
})();

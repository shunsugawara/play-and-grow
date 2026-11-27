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

  function playSweep(startFreq, endFreq, duration, type, volume) {
    const ctx = getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type || "triangle";
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume || 0.18, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playTap() {
    playTone(540, 0, 0.07, "triangle", 0.12);
  }

  function playPop() {
    // ふうせん破裂・キャッチ時の気持ちいいポップ音
    playSweep(360, 920, 0.11, "sine", 0.2);
  }

  function playJump() {
    playSweep(320, 680, 0.16, "triangle", 0.16);
  }

  function playBeam() {
    // ひらめきビーム発射＆ヒット音
    playSweep(980, 320, 0.22, "sawtooth", 0.12);
    playTone(523.25, 0.18, 0.14, "triangle", 0.18);
    playTone(783.99, 0.25, 0.2, "triangle", 0.2);
  }

  function playNote(freq, duration) {
    playTone(freq || 440, 0, duration || 0.28, "triangle", 0.2);
  }

  function playCorrect() {
    playTone(659.25, 0, 0.13, "triangle", 0.18);
    playTone(880.0, 0.11, 0.28, "triangle", 0.2);
  }

  function playWrong() {
    playTone(300, 0, 0.14, "sine", 0.14);
    playTone(240, 0.11, 0.18, "sine", 0.12);
  }

  function playFanfare() {
    const notes = [
      { f: 523.25, t: 0.0, d: 0.14 },
      { f: 659.25, t: 0.13, d: 0.14 },
      { f: 783.99, t: 0.26, d: 0.14 },
      { f: 1046.5, t: 0.4, d: 0.45 }
    ];
    notes.forEach((n) => playTone(n.f, n.t, n.d, "triangle", 0.2));
  }

  function playGrandFanfare() {
    const notes = [
      { f: 523.25, t: 0.0, d: 0.12 },
      { f: 659.25, t: 0.12, d: 0.12 },
      { f: 783.99, t: 0.24, d: 0.12 },
      { f: 1046.5, t: 0.36, d: 0.18 },
      { f: 783.99, t: 0.54, d: 0.12 },
      { f: 1046.5, t: 0.68, d: 0.55 }
    ];
    notes.forEach((n) => playTone(n.f, n.t, n.d, "triangle", 0.22));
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
    } catch (_) {}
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
    playPop,
    playJump,
    playBeam,
    playNote,
    playCorrect,
    playWrong,
    playFanfare,
    playGrandFanfare,
    speak,
    stopSpeech,
    setMuted,
    isMuted,
    setSpeechEnabled,
    isSpeechEnabled
  };
})();

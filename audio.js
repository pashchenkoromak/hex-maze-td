// Web Audio Synth with DynamicsCompressor, voice limit & per-event throttling
const AUDIO = (() => {
  let ctx = null;
  let compressor = null;
  let muted = false;
  let activeVoices = 0;
  let trenchHeat = 0, lastTrenchMs = 0;
  const MAX_VOICES = 10;
  const lastPlayed = {};

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-18, ctx.currentTime);
      compressor.knee.setValueAtTime(12, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, ctx.currentTime);
      compressor.release.setValueAtTime(0.12, ctx.currentTime);
      compressor.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  function setMuted(val) { muted = !!val; }
  function isMuted() { return muted; }

  function playTone(freq, endFreq, dur, type, vol, filterCfg = null) {
    if (!ctx || muted || vol <= 0.001 || activeVoices >= MAX_VOICES) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    if (filterCfg) {
      const flt = ctx.createBiquadFilter();
      flt.type = filterCfg.type; flt.frequency.setValueAtTime(filterCfg.freq, now); flt.Q.setValueAtTime(filterCfg.q, now);
      osc.connect(flt); flt.connect(gain);
    } else osc.connect(gain);
    gain.connect(compressor);
    activeVoices++;
    osc.onended = () => { activeVoices = Math.max(0, activeVoices - 1); };
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  function play(event, baseVol = 0.14) {
    if (!ctx || muted || baseVol <= 0.001) return;
    const nowMs = performance.now();
    if (event === 'shoot' && nowMs - (lastPlayed.shoot || 0) < 50) return;
    if (event === 'kill' && nowMs - (lastPlayed.kill || 0) < 42) return;
    if (event === 'trench' && nowMs - (lastPlayed.trench || 0) < 70) return;
    lastPlayed[event] = nowMs;

    const jitter = 1 + (Math.random() * 0.24 - 0.12); // ±12%
    switch (event) {
      case 'shoot':  playTone(420 * jitter, 220 * jitter, 0.055, 'triangle', baseVol * 0.28); break;
      case 'trench': {
        const dtSec = Math.max(0, (nowMs - lastTrenchMs) / 1000);
        trenchHeat = Math.max(0, trenchHeat * Math.exp(-dtSec * 2.2));
        const h = Math.min(1, trenchHeat / 4);
        trenchHeat = Math.min(6, trenchHeat + 1);
        lastTrenchMs = nowMs;
        const tj = 1 + (Math.random() * 0.4 - 0.2); // ±20%
        playTone((220 + 180 * h) * tj, (75 + 95 * h) * tj, 0.15 - 0.08 * h, 'triangle', baseVol * (0.42 - 0.28 * h), {
          type: 'bandpass', freq: 360 + 480 * h, q: 1.4 + 1.2 * h,
        });
        break;
      }
      case 'kill':  playTone(250 * jitter, 95, 0.085, 'sine', baseVol * 0.45); break;
      case 'build': playTone(360, 680, 0.1, 'triangle', baseVol * 0.75); break;
      case 'sell':  playTone(480, 240, 0.11, 'triangle', baseVol * 0.7); break;
      case 'error': playTone(140, 85, 0.16, 'triangle', baseVol * 0.8); break;
      case 'wave':  playTone(300, 620, 0.18, 'sine', baseVol * 0.85); break;
      case 'leak':  playTone(165, 65, 0.2, 'triangle', baseVol * 0.9); break;
    }
  }

  return { unlock, play, setMuted, isMuted };
})();

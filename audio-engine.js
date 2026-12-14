/* =====================================================================
   LOVE AUDIO ENGINE — Soundtrack Romantis & SFX Organik (Pure Web Audio)
   Seluruh musik & efek suara disintesis lembut penuh cinta dengan reverb
   hangat, tanpa file eksternal & tanpa suara komedi.
   ===================================================================== */
(function (global) {
  "use strict";

  const AudioContextClass = global.AudioContext || global.webkitAudioContext;

  let ctx = null;
  let masterGain = null;
  let musicBus = null;
  let sfxBus = null;
  let reverbNode = null;
  let reverbWet = null;
  let noiseBuffer = null;

  let activeScene = null;
  let sceneTimerId = null;
  let sceneStep = 0;
  let chapterMoodIdx = 0;
  let isUnlocked = false;
  let isHidden = false;

  // Ambient breeze continuous nodes (untuk taman bunga & interaksi putar buket)
  let breezeSrc = null;
  let breezeFilter = null;
  let breezeGain = null;
  let lastSpinChimeTs = 0;
  let spinAccum = 0;
  let lastPanBreezeTs = 0;

  /* -------------------------------------------------------------------
     1. INISIALISASI AUDIO CONTEXT, STEREO REVERB & BUFFER NOISE HALUS
     ------------------------------------------------------------------- */
  function createWarmReverbImpulse(ac, durationSec, decay) {
    const rate = ac.sampleRate;
    const len = Math.floor(rate * durationSec);
    const impulse = ac.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        // Low-pass satu-kutub agar pantulan reverb terasa hangat & lembut seperti ruang konser kayu
        const white = (Math.random() * 2 - 1) * env;
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp;
      }
    }
    return impulse;
  }

  function createSoftNoiseBuffer(ac) {
    const len = ac.sampleRate * 3;
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    // Pink-ish warm noise (halus di telinga, tidak menusuk)
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.045) * 1.9));
    }
    return buf;
  }

  function ensureContext() {
    if (!AudioContextClass) return null;
    if (!ctx) {
      try {
        ctx = new AudioContextClass();

        masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
        masterGain.connect(ctx.destination);

        // Reverb hangat stereo untuk kesan sinematik & romantis
        reverbNode = ctx.createConvolver();
        reverbNode.buffer = createWarmReverbImpulse(ctx, 2.5, 2.6);
        reverbWet = ctx.createGain();
        reverbWet.gain.setValueAtTime(0.36, ctx.currentTime);
        reverbNode.connect(reverbWet);
        reverbWet.connect(masterGain);

        musicBus = ctx.createGain();
        musicBus.gain.setValueAtTime(0.82, ctx.currentTime);
        musicBus.connect(masterGain);
        musicBus.connect(reverbNode);

        sfxBus = ctx.createGain();
        sfxBus.gain.setValueAtTime(0.95, ctx.currentTime);
        sfxBus.connect(masterGain);
        sfxBus.connect(reverbNode);

        noiseBuffer = createSoftNoiseBuffer(ctx);
      } catch (e) {
        return null;
      }
    }
    return ctx;
  }

  function fadeMasterTo(target, sec) {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    try {
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
      masterGain.gain.exponentialRampToValueAtTime(Math.max(0.0001, target), now + Math.max(0.05, sec));
    } catch (e) { }
  }

  function targetMasterForScene(scene) {
    // Halaman 1 (sebelum tiup lilin) dibuat ekstra lembut agar mikrofon tetap fokus mendeteksi tiupan!
    if (scene === "candle") return 0.34;
    if (scene === "celebration") return 0.72;
    if (scene === "garden") return 0.62;
    if (scene === "bottle") return 0.56;
    if (scene === "reasons") return 0.58;
    if (scene === "letter") return 0.56;
    if (scene === "memories") return 0.58;
    if (scene === "chapter") return 0.58;
    return 0.55;
  }

  function tryResumeAudio() {
    const ac = ensureContext();
    if (!ac) return false;
    if (ac.state === "suspended") {
      ac.resume().then(function () {
        if (ac.state === "running" && !isHidden) {
          const wasUnlocked = isUnlocked;
          isUnlocked = true;
          fadeMasterTo(targetMasterForScene(activeScene), 0.75);
          if (!wasUnlocked && activeScene && SCENES[activeScene] && sceneStep === 0) {
            SCENES[activeScene].playStep(sceneStep++);
          }
        }
      }).catch(function () { });
    } else if (ac.state === "running" && !isHidden && !isUnlocked) {
      isUnlocked = true;
      fadeMasterTo(targetMasterForScene(activeScene), 0.75);
    }
    return ac.state === "running";
  }

  function whenAudioReady(fn) {
    const ac = ensureContext();
    if (!ac || isHidden) return;
    if (ac.state === "running") {
      if (!isUnlocked) {
        isUnlocked = true;
        fadeMasterTo(targetMasterForScene(activeScene), 0.45);
      }
      fn();
      return;
    }
    ac.resume().then(function () {
      if (ac.state === "running" && !isHidden) {
        const wasUnlocked = isUnlocked;
        isUnlocked = true;
        fadeMasterTo(targetMasterForScene(activeScene), 0.35);
        fn();
        if (!wasUnlocked && activeScene && SCENES[activeScene] && sceneStep === 0) {
          setTimeout(function () {
            if (activeScene && SCENES[activeScene] && sceneStep === 0 && ctx && ctx.state === "running" && !isHidden) {
              SCENES[activeScene].playStep(sceneStep++);
            }
          }, 320);
        }
      }
    }).catch(function () { });
  }

  /* -------------------------------------------------------------------
     2. INSTRUMEN AKUSTIK LEMBUT (FELT PIANO, HARPA, MUSIC BOX, PAD)
     ------------------------------------------------------------------- */
  function midiToFreq(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // Felt Piano hangat (sangat intim, layaknya piano akustik berlapis kain wol)
  function playFeltPiano(midi, vel, durSec, delaySec) {
    if (!ctx || ctx.state !== "running" || isHidden) return;
    const now = ctx.currentTime + (delaySec || 0);
    const freq = midiToFreq(midi);
    const dur = durSec || 2.4;
    const peak = (vel || 0.14) * 0.52;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.min(2800, freq * 4.2), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(360, freq * 1.45), now + dur * 0.85);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.022);
    env.gain.exponentialRampToValueAtTime(peak * 0.42, now + dur * 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const osc1 = ctx.createOscillator();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(freq * 1.0014, now);
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.24, now);

    // Harmonik oktaf tipis yang cepat memudar untuk sentuhan natural
    const osc3 = ctx.createOscillator();
    osc3.type = "sine";
    osc3.frequency.setValueAtTime(freq * 2, now);
    const osc3Gain = ctx.createGain();
    osc3Gain.gain.setValueAtTime(0.08, now);
    osc3Gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    osc1.connect(filter);
    osc2.connect(osc2Gain); osc2Gain.connect(filter);
    osc3.connect(osc3Gain); osc3Gain.connect(filter);
    filter.connect(env);
    env.connect(musicBus);

    osc1.start(now); osc2.start(now); osc3.start(now);
    osc1.stop(now + dur + 0.06);
    osc2.stop(now + dur + 0.06);
    osc3.stop(now + 0.5);
  }

  // Kotak Musik / Celesta Kristal (lembut, berkilau, sangat manis)
  function playMusicBox(midi, vel, durSec, delaySec, toSfx) {
    if (!ctx || ctx.state !== "running" || isHidden) return;
    const now = ctx.currentTime + (delaySec || 0);
    const freq = midiToFreq(midi);
    const dur = durSec || 2.1;
    const peak = (vel || 0.12) * 0.44;
    const dest = toSfx ? sfxBus : musicBus;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.008);
    env.gain.exponentialRampToValueAtTime(peak * 0.25, now + 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const osc1 = ctx.createOscillator();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(freq, now);

    // Kilau harmonik lonceng halus
    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(freq * 3, now);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.075, now);
    g2.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);

    osc1.connect(env);
    osc2.connect(g2); g2.connect(env);
    env.connect(dest);

    osc1.start(now); osc2.start(now);
    osc1.stop(now + dur + 0.05);
    osc2.stop(now + 0.3);
  }

  // Petikan Harpa Romantis (plucked harp)
  function playHarpPluck(midi, vel, durSec, delaySec, toSfx) {
    if (!ctx || ctx.state !== "running" || isHidden) return;
    const now = ctx.currentTime + (delaySec || 0);
    const freq = midiToFreq(midi);
    const dur = durSec || 1.9;
    const peak = (vel || 0.12) * 0.46;
    const dest = toSfx ? sfxBus : musicBus;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.min(3400, freq * 5.2), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(480, freq * 1.6), now + 0.7);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.01);
    env.gain.exponentialRampToValueAtTime(peak * 0.32, now + 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now);

    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(freq, now);
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.6, now);

    osc.connect(filter);
    sub.connect(subG); subG.connect(filter);
    filter.connect(env);
    env.connect(dest);

    osc.start(now); sub.start(now);
    osc.stop(now + dur + 0.06);
    sub.stop(now + dur + 0.06);
  }

  // Pad String Beludru Hangat (selimut harmoni cinta di latar belakang)
  function playWarmPadChord(midis, vel, durSec, delaySec) {
    if (!ctx || ctx.state !== "running" || isHidden) return;
    const now = ctx.currentTime + (delaySec || 0);
    const dur = durSec || 5.2;
    const peak = (vel || 0.065) * 0.34 / Math.max(1, Math.sqrt(midis.length));

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(540, now);
    filter.frequency.linearRampToValueAtTime(760, now + dur * 0.45);
    filter.frequency.linearRampToValueAtTime(420, now + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + Math.min(1.6, dur * 0.35));
    env.gain.setValueAtTime(peak, now + dur * 0.62);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    filter.connect(env);
    env.connect(musicBus);

    midis.forEach(function (m) {
      const f = midiToFreq(m);
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o1.type = "sine";
      o2.type = "triangle";
      o1.frequency.setValueAtTime(f, now);
      o2.frequency.setValueAtTime(f * 1.003, now);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.28, now);
      o1.connect(filter);
      o2.connect(g2); g2.connect(filter);
      o1.start(now); o2.start(now);
      o1.stop(now + dur + 0.1);
      o2.stop(now + dur + 0.1);
    });
  }

  // Angin Taman Halus (untuk halaman Taman Bunga & Botol)
  function startGardenBreeze(baseLevel) {
    if (!ctx || !noiseBuffer) return;
    stopGardenBreeze();
    try {
      breezeSrc = ctx.createBufferSource();
      breezeSrc.buffer = noiseBuffer;
      breezeSrc.loop = true;

      breezeFilter = ctx.createBiquadFilter();
      breezeFilter.type = "bandpass";
      breezeFilter.frequency.setValueAtTime(460, ctx.currentTime);
      breezeFilter.Q.setValueAtTime(0.9, ctx.currentTime);

      breezeGain = ctx.createGain();
      breezeGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      breezeGain.gain.linearRampToValueAtTime(baseLevel || 0.018, ctx.currentTime + 1.5);

      breezeSrc.connect(breezeFilter);
      breezeFilter.connect(breezeGain);
      breezeGain.connect(musicBus);
      breezeSrc.start(ctx.currentTime);
    } catch (e) { }
  }

  function stopGardenBreeze() {
    if (breezeGain && ctx) {
      try {
        breezeGain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
      } catch (e) { }
    }
    if (breezeSrc) {
      const old = breezeSrc;
      setTimeout(function () {
        try { old.stop(); } catch (e) { }
      }, 450);
      breezeSrc = null;
      breezeFilter = null;
      breezeGain = null;
    }
  }

  /* -------------------------------------------------------------------
     3. KOMPOSISI SOUNDTRACK ROMANTIS UNIK UNTUK SETIAP HALAMAN
     ------------------------------------------------------------------- */
  // Progresi lagu cinta tiap scene (setiap step diputar dengan ekspresi dinamis)
  const SCENES = {
    // 1. HALAMAN KUE 23 LILIN (Kotak Musik Cahaya Lilin — F Major, ekstra lembut & aman untuk mikrofon!)
    candle: {
      intervalMs: 740,
      breeze: 0,
      playStep: function (step) {
        // 4 bar × 4 ketuk (16 step) progresi Fmaj7 -> Dm9 -> Bbmaj7 -> C9sus4
        const chords = [
          [53, 60, 64, 69],
          [50, 57, 60, 64],
          [46, 53, 57, 62],
          [48, 55, 60, 62]
        ];
        const melody = [
          77, 0, 76, 72,
          74, 0, 69, 0,
          74, 72, 70, 69,
          67, 0, 72, 0
        ];
        const bar = Math.floor((step % 16) / 4);
        const beat = step % 4;
        if (beat === 0) {
          playWarmPadChord(chords[bar].slice(0, 3), 0.05, 3.2, 0);
        }
        // Arpeggio kotak musik super lembut
        const arpNote = chords[bar][beat % chords[bar].length] + 12;
        playMusicBox(arpNote, 0.08, 2.0, 0);
        const mel = melody[step % 16];
        if (mel) {
          playMusicBox(mel, 0.11, 2.4, 0.04);
        }
      }
    },

    // 2. HALAMAN TAMAN BUNGA & BUKET 3D ("Golden Hour Floral Waltz" — Eb Major)
    garden: {
      intervalMs: 620,
      breeze: 0.022,
      playStep: function (step) {
        // Waltz 3/4 hangat (24 step = 8 birama)
        const chords = [
          [51, 58, 63, 67], // Ebmaj7
          [50, 58, 62, 65], // Bb/D
          [48, 55, 60, 63], // Cm7
          [46, 53, 58, 62], // Bb
          [44, 51, 56, 60], // Abmaj7
          [51, 55, 58, 63], // Eb/G
          [41, 48, 53, 56], // Fm7
          [46, 53, 58, 62]  // Bb7sus
        ];
        const mel = [
          75, 0, 74,   75, 79, 0,
          77, 0, 75,   74, 0, 70,
          72, 0, 75,   74, 72, 70,
          68, 70, 72,  70, 0, 0
        ];
        const bar = Math.floor((step % 24) / 3);
        const beat = step % 3;
        const ch = chords[bar];

        if (beat === 0) {
          playWarmPadChord([ch[0], ch[1], ch[2]], 0.085, 2.5, 0);
          playFeltPiano(ch[0], 0.15, 2.2, 0);
        } else {
          playHarpPluck(ch[beat] + 12, 0.095, 1.8, 0.02);
        }

        const m = mel[step % 24];
        if (m) {
          playFeltPiano(m, 0.145, 2.4, 0.03);
          if (beat === 0 && step % 6 === 0) {
            playMusicBox(m + 12, 0.065, 2.0, 0.12);
          }
        }
      }
    },

    // 3. HALAMAN A LETTER FOR YOU ("Nocturne of Gratitude" — D Major, tenang & menyentuh)
    letter: {
      intervalMs: 780,
      breeze: 0.010,
      playStep: function (step) {
        const chords = [
          [50, 57, 61, 66], // Dmaj7
          [47, 54, 57, 62], // Bm7
          [43, 50, 54, 59], // Gmaj7
          [45, 52, 57, 61]  // A6
        ];
        const mel = [
          78, 0, 76, 73,
          74, 0, 69, 0,
          71, 74, 78, 76,
          73, 0, 76, 0,
          81, 0, 78, 76,
          74, 0, 71, 0,
          74, 73, 71, 69,
          69, 0, 0, 0
        ];
        const bar = Math.floor((step % 16) / 4);
        const beat = step % 4;
        const ch = chords[bar];

        if (beat === 0) {
          playWarmPadChord([ch[0], ch[1], ch[3]], 0.08, 3.6, 0);
          playFeltPiano(ch[0], 0.15, 3.0, 0);
        } else if (beat === 1 || beat === 2) {
          playFeltPiano(ch[beat], 0.10, 2.4, 0.02);
        } else {
          playHarpPluck(ch[3] + 12, 0.08, 2.0, 0.03);
        }

        const m = mel[step % 32];
        if (m) {
          playFeltPiano(m, 0.14, 2.9, 0.03);
        }
      }
    },

    // 4. HALAMAN OUR LITTLE MEMORIES ("Nostalgic Polaroid Serenade" — G Major, hangat & penuh senyum)
    memories: {
      intervalMs: 560,
      breeze: 0.010,
      playStep: function (step) {
        const chords = [
          [43, 50, 55, 59], // G
          [47, 54, 59, 62], // Bm
          [48, 55, 60, 64], // Cmaj7
          [50, 57, 62, 66]  // D
        ];
        const mel = [
          74, 76, 79, 0,
          78, 74, 71, 0,
          72, 74, 76, 79,
          78, 0, 74, 0,
          83, 81, 79, 0,
          78, 76, 74, 0,
          76, 79, 81, 78,
          79, 0, 0, 0
        ];
        const bar = Math.floor((step % 16) / 4);
        const beat = step % 4;
        const ch = chords[bar];

        if (beat === 0) {
          playWarmPadChord([ch[0] + 12, ch[2], ch[3]], 0.075, 2.6, 0);
          playHarpPluck(ch[0] + 12, 0.12, 2.0, 0);
        } else {
          playHarpPluck(ch[beat] + 12, 0.09, 1.7, 0);
        }

        const m = mel[step % 32];
        if (m) {
          playMusicBox(m, 0.11, 2.2, 0.02);
          if (beat === 0) playFeltPiano(m - 12, 0.10, 2.2, 0.02);
        }
      }
    },

    // 5A. HALAMAN LITTLE THINGS — SEBELUM BOTOL PECAH (Kilau Kaca Magis & Taman Hangat)
    bottle: {
      intervalMs: 880,
      breeze: 0.018,
      playStep: function (step) {
        const notes = [76, 81, 83, 88, 85, 81, 78, 83];
        if (step % 4 === 0) {
          playWarmPadChord([57, 64, 68], 0.075, 3.8, 0);
        }
        playMusicBox(notes[step % notes.length], 0.095, 2.8, 0);
        if (step % 2 === 1) {
          playHarpPluck(notes[(step + 2) % notes.length] - 12, 0.08, 2.2, 0.14);
        }
      }
    },

    // 5B. HALAMAN LITTLE THINGS — TAMAN HELIKOPTER VIEW ("Enchanted Courtyard" — A Major)
    reasons: {
      intervalMs: 600,
      breeze: 0.016,
      playStep: function (step) {
        const chords = [
          [45, 52, 57, 61], // A
          [49, 56, 61, 64], // C#m7
          [50, 57, 62, 66], // Dmaj7
          [52, 59, 64, 68]  // E6
        ];
        const mel = [
          76, 0, 73, 76,
          80, 0, 76, 0,
          78, 76, 73, 74,
          76, 0, 71, 0,
          81, 0, 76, 78,
          80, 76, 73, 0,
          74, 76, 78, 80,
          81, 0, 0, 0
        ];
        const bar = Math.floor((step % 16) / 4);
        const beat = step % 4;
        const ch = chords[bar];

        if (beat === 0) {
          playWarmPadChord([ch[0] + 12, ch[2], ch[3]], 0.075, 2.7, 0);
          playFeltPiano(ch[0] + 12, 0.13, 2.2, 0);
        } else {
          playHarpPluck(ch[beat] + 12, 0.095, 1.9, 0.02);
        }
        const m = mel[step % 32];
        if (m) {
          playFeltPiano(m, 0.13, 2.3, 0.03);
          if (step % 4 === 0) playMusicBox(m + 12, 0.055, 1.8, 0.1);
        }
      }
    },

    // 6. HALAMAN OUR NEXT CHAPTER ("Pages of Tomorrow" — C Major / Fmaj7, berkembang lembut per bab!)
    chapter: {
      intervalMs: 740,
      breeze: 0.012,
      playStep: function (step) {
        // Semakin maju bab (I -> V -> ∞), aransemen makin cerah & penuh harapan
        const chords = [
          [48, 55, 60, 64], // Cmaj7
          [45, 52, 57, 60], // Am7
          [41, 48, 53, 57], // Fmaj7
          [43, 50, 55, 59]  // G6
        ];
        const mel = [
          76, 0, 74, 72,
          74, 0, 72, 69,
          72, 74, 76, 79,
          74, 0, 0, 0,
          79, 0, 76, 74,
          76, 0, 72, 0,
          74, 76, 79, 81,
          79, 0, 76, 0
        ];
        const bar = Math.floor((step % 16) / 4);
        const beat = step % 4;
        const ch = chords[bar];

        if (beat === 0) {
          playWarmPadChord([ch[0] + 12, ch[1] + 12, ch[3]], 0.08 + chapterMoodIdx * 0.005, 3.4, 0);
          playFeltPiano(ch[0], 0.145, 2.8, 0);
        } else if (beat === 1 || beat === 3) {
          playHarpPluck(ch[beat] + 12, 0.095, 2.2, 0.02);
        } else {
          playFeltPiano(ch[2] + 12, 0.095, 2.3, 0.02);
        }

        const m = mel[step % 32];
        if (m) {
          playFeltPiano(m, 0.14, 2.8, 0.02);
          // Di bab akhir & halaman masa depan, tambah kilau bintang celesta lembut
          if (chapterMoodIdx >= 3 && beat === 0) {
            playMusicBox(m + 12, 0.065, 2.2, 0.14);
          }
        }
      }
    }
  };

  function stopSceneLoop() {
    if (sceneTimerId) {
      clearInterval(sceneTimerId);
      sceneTimerId = null;
    }
  }

  function startScene(sceneName) {
    if (activeScene === sceneName && sceneTimerId) {
      tryResumeAudio();
      return;
    }
    activeScene = sceneName;
    stopSceneLoop();
    ensureContext();
    tryResumeAudio();

    const cfg = SCENES[sceneName];
    if (!cfg) return;

    if (cfg.breeze > 0) startGardenBreeze(cfg.breeze);
    else stopGardenBreeze();

    if (ctx && ctx.state === "running" && !isHidden) {
      fadeMasterTo(targetMasterForScene(sceneName), 1.0);
    }

    sceneStep = 0;
    // Mainkan nada pembuka segera jika sudah aktif
    setTimeout(function () {
      if (activeScene === sceneName && ctx && ctx.state === "running" && !isHidden) {
        cfg.playStep(sceneStep++);
      }
    }, 120);

    sceneTimerId = setInterval(function () {
      if (!ctx || ctx.state !== "running" || isHidden) return;
      cfg.playStep(sceneStep++);
    }, cfg.intervalMs);
  }

  /* -------------------------------------------------------------------
     4. SELEBRASI ULANG TAHUN & KEMBANG API ROMANTIS (HALAMAN 1)
     ------------------------------------------------------------------- */
  function startCelebration() {
    activeScene = "celebration";
    stopSceneLoop();
    stopGardenBreeze();

    whenAudioReady(function () {
      if (!ctx) return;
      fadeMasterTo(targetMasterForScene("celebration"), 0.45);

      // Melodi "Happy Birthday" polifonik hangat (harpa + kotak musik + pad romantis)
      // Nada dalam MIDI (kunci F Major yang hangat & megah)
      const melody = [
        { m: 72, t: 0.00, d: 0.34, chord: [53, 60, 65] }, // C5 (F)
        { m: 72, t: 0.32, d: 0.24 },                      // C5
        { m: 74, t: 0.56, d: 0.52 },                      // D5
        { m: 72, t: 1.08, d: 0.52 },                      // C5
        { m: 77, t: 1.60, d: 0.56, chord: [58, 62, 65] }, // F5 (Bb)
        { m: 76, t: 2.16, d: 1.05, chord: [55, 60, 64] }, // E5 (C)

        { m: 72, t: 3.25, d: 0.34, chord: [55, 60, 64] }, // C5 (C)
        { m: 72, t: 3.57, d: 0.24 },                      // C5
        { m: 74, t: 3.81, d: 0.52 },                      // D5
        { m: 72, t: 4.33, d: 0.52 },                      // C5
        { m: 79, t: 4.85, d: 0.56, chord: [55, 62, 67] }, // G5 (C/G)
        { m: 77, t: 5.41, d: 1.35, chord: [53, 60, 65, 69] } // F5 (Fmaj7)
      ];

      melody.forEach(function (n) {
        if (n.chord) {
          playWarmPadChord(n.chord, 0.11, 2.2, n.t);
          n.chord.forEach(function (cm, ci) {
            playHarpPluck(cm, 0.12, 1.8, n.t + ci * 0.045);
          });
        }
        playMusicBox(n.m, 0.17, n.d + 0.85, n.t);
        playFeltPiano(n.m, 0.13, n.d + 0.75, n.t + 0.01);
      });
    });
  }

  function playFireworkLaunch() {
    if (!ctx || ctx.state !== "running" || !noiseBuffer || isHidden) return;
    const now = ctx.currentTime;
    try {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.setValueAtTime(3.2, now);
      bp.frequency.setValueAtTime(520 + Math.random() * 200, now);
      bp.frequency.exponentialRampToValueAtTime(2100 + Math.random() * 500, now + 0.42);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.055, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);

      src.connect(bp); bp.connect(g); g.connect(sfxBus);
      src.start(now); src.stop(now + 0.5);
    } catch (e) { }
  }

  function playFireworkBurst() {
    if (!ctx || ctx.state !== "running" || !noiseBuffer || isHidden) return;
    const now = ctx.currentTime;
    try {
      // 1. Dentuman mekar lembut (hangat, tidak mengejutkan)
      const thumpOsc = ctx.createOscillator();
      thumpOsc.type = "sine";
      thumpOsc.frequency.setValueAtTime(112, now);
      thumpOsc.frequency.exponentialRampToValueAtTime(38, now + 0.28);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, now);
      tg.gain.linearRampToValueAtTime(0.14, now + 0.012);
      tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      thumpOsc.connect(tg); tg.connect(sfxBus);
      thumpOsc.start(now); thumpOsc.stop(now + 0.36);

      // 2. Desis kelopak cahaya kembang api
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = "bandpass";
      hp.frequency.setValueAtTime(2600, now);
      hp.Q.setValueAtTime(0.7, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.085, now + 0.025);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
      src.connect(hp); hp.connect(ng); ng.connect(sfxBus);
      src.start(now); src.stop(now + 0.65);

      // 3. Kilauan bintang berkedip halus (efek magis penuh cinta)
      const sparkles = [84, 86, 89, 91, 93, 96];
      for (let i = 0; i < 4; i++) {
        const m = sparkles[Math.floor(Math.random() * sparkles.length)];
        playMusicBox(m, 0.055, 0.75, 0.05 + i * 0.065, true);
      }
    } catch (e) { }
  }

  /* -------------------------------------------------------------------
     5. SFX INTERAKTIF ROMANTIS DI SEMUA HALAMAN
     ------------------------------------------------------------------- */
  // Geser / putar buket bunga 3D di Taman Bunga -> desiran kelopak sutra + lonceng angin harpa
  function onBouquetSpin(deltaRad) {
    tryResumeAudio();
    if (!ctx || ctx.state !== "running" || isHidden) return;
    const speed = Math.abs(deltaRad || 0);
    if (speed < 0.0018) return;

    // Modulasi lembut angin kelopak mengikuti kecepatan putar buket
    if (breezeFilter && breezeGain) {
      const now = ctx.currentTime;
      const boost = Math.min(0.055, 0.022 + speed * 0.65);
      breezeFilter.frequency.setTargetAtTime(Math.min(1350, 460 + speed * 9000), now, 0.08);
      breezeGain.gain.setTargetAtTime(boost, now, 0.08);
      clearTimeout(onBouquetSpin._decay);
      onBouquetSpin._decay = setTimeout(function () {
        if (breezeFilter && breezeGain && ctx) {
          breezeFilter.frequency.setTargetAtTime(460, ctx.currentTime, 0.35);
          breezeGain.gain.setTargetAtTime(0.022, ctx.currentTime, 0.35);
        }
      }, 180);
    }

    // Lonceng angin kelopak lembut setiap akumulasi putaran tertentu
    spinAccum += speed;
    const nowMs = performance.now();
    if (spinAccum >= 0.24 && nowMs - lastSpinChimeTs > 170) {
      spinAccum = 0;
      lastSpinChimeTs = nowMs;
      const gardenScale = [75, 77, 79, 82, 84, 86, 87]; // Eb Major Pentatonic
      const note = gardenScale[Math.floor(Math.random() * gardenScale.length)];
      playHarpPluck(note, 0.075, 1.35, 0, true);
    }
  }

  // Klik salah satu dari 4 kartu buket untuk membuka halamannya
  function playCardOpen() {
    whenAudioReady(function () {
      playHarpPluck(72, 0.11, 1.2, 0, true);
      playHarpPluck(76, 0.11, 1.3, 0.06, true);
      playMusicBox(79, 0.12, 1.6, 0.12, true);
    });
  }

  // A Letter for You: ketuk segel lilin 23 & buka amplop kertas linen
  function playEnvelopeOpen() {
    whenAudioReady(function () {
      if (!ctx || isHidden) return;
      const now = ctx.currentTime;
      // Desiran halus kertas amplop terbuka
      if (noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(1600, now);
        bp.Q.setValueAtTime(1.4, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.075, now + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
        src.connect(bp); bp.connect(g); g.connect(sfxBus);
        src.start(now); src.stop(now + 0.4);
      }
      // Arpeggio harpa cinta mekar saat surat keluar dari amplop
      [62, 66, 69, 74, 78, 81].forEach(function (m, i) {
        playHarpPluck(m, 0.11, 1.9, i * 0.075, true);
      });
    });
  }

  // Our Little Memories: tombol love 🤍, buka foto, geser foto
  function playHeartChime() {
    whenAudioReady(function () {
      playMusicBox(79, 0.11, 1.2, 0, true);
      playMusicBox(83, 0.12, 1.5, 0.07, true);
    });
  }

  function playPhotoOpen() {
    whenAudioReady(function () {
      playHarpPluck(74, 0.09, 1.1, 0, true);
      playMusicBox(79, 0.08, 1.3, 0.05, true);
    });
  }

  function playPhotoStep() {
    whenAudioReady(function () {
      playHarpPluck(76, 0.07, 0.9, 0, true);
    });
  }

  // Little Things I Love About You: kaca ting, botol pecah, flip kartu, pan taman
  function playGlassTing() {
    whenAudioReady(function () {
      playMusicBox(88, 0.11, 1.1, 0, true);
      playMusicBox(95, 0.06, 0.9, 0.03, true);
    });
  }

  function playBottleShatter() {
    // Transisi mulus ke soundtrack taman tampak atas tetap dijadwalkan
    setTimeout(function () {
      startScene("reasons");
    }, 650);
    whenAudioReady(function () {
      if (!ctx || isHidden) return;
      const now = ctx.currentTime;
      // Percikan kaca kristal lembut
      if (noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.setValueAtTime(2600, now);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.16, now);
        ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);
        src.connect(hp); hp.connect(ng); ng.connect(sfxBus);
        src.start(now); src.stop(now + 0.3);
      }
      // Gemerincing kristal & 20 kartu beterbangan
      [81, 85, 88, 93, 97, 100].forEach(function (m, i) {
        playMusicBox(m, 0.11, 1.6, i * 0.036, true);
      });
    });
  }

  function playCardFlip(idx, opening) {
    whenAudioReady(function () {
      if (!ctx || isHidden) return;
      const now = ctx.currentTime;
      // Desiran kertas kartu berbalik
      if (noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(1500, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.05, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        src.connect(bp); bp.connect(g); g.connect(sfxBus);
        src.start(now); src.stop(now + 0.2);
      }
      const scale = [69, 71, 73, 76, 78, 81, 83];
      const m = scale[(idx || 0) % scale.length];
      if (opening) {
        playHarpPluck(m, 0.11, 1.4, 0.02, true);
        playMusicBox(m + 12, 0.06, 1.2, 0.09, true);
      } else {
        playHarpPluck(m - 2, 0.075, 1.0, 0.02, true);
      }
    });
  }

  function playAllDiscovered() {
    whenAudioReady(function () {
      [69, 73, 76, 81, 85, 88].forEach(function (m, i) {
        playHarpPluck(m, 0.12, 2.2, i * 0.07, true);
        playMusicBox(m + 12, 0.07, 2.0, i * 0.07 + 0.05, true);
      });
    });
  }

  function onGardenPan() {
    if (!ctx || ctx.state !== "running" || !breezeGain || isHidden) return;
    const nowMs = performance.now();
    if (nowMs - lastPanBreezeTs < 240) return;
    lastPanBreezeTs = nowMs;
    const now = ctx.currentTime;
    breezeGain.gain.setTargetAtTime(0.034, now, 0.12);
    clearTimeout(onGardenPan._decay);
    onGardenPan._decay = setTimeout(function () {
      if (breezeGain && ctx) breezeGain.gain.setTargetAtTime(0.016, ctx.currentTime, 0.45);
    }, 260);
  }

  // Our Next Chapter: buka sampul buku, balik halaman 3D, tanam bunga masa depan
  function playBookOpen() {
    whenAudioReady(function () {
      if (!ctx || isHidden) return;
      const now = ctx.currentTime;
      if (noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(980, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.085, now + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
        src.connect(bp); bp.connect(g); g.connect(sfxBus);
        src.start(now); src.stop(now + 0.48);
      }
      [60, 64, 67, 72, 76].forEach(function (m, i) {
        playHarpPluck(m, 0.11, 2.0, i * 0.075, true);
      });
    });
  }

  function playPageTurn(isForward, pageIdx) {
    whenAudioReady(function () {
      if (!ctx || isHidden) return;
      const now = ctx.currentTime;
      if (noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(isForward ? 1550 : 1280, now);
        bp.Q.setValueAtTime(1.1, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.07, now + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
        src.connect(bp); bp.connect(g); g.connect(sfxBus);
        src.start(now); src.stop(now + 0.26);
      }
      const notes = [69, 71, 72, 74, 76, 79];
      const m = notes[(pageIdx || 0) % notes.length];
      playHarpPluck(isForward ? m : m - 2, 0.095, 1.5, 0.04, true);
    });
  }

  function setChapterMood(idx) {
    chapterMoodIdx = Math.max(0, Math.min(5, idx || 0));
  }

  function playBloomPlant(count) {
    whenAudioReady(function () {
      const pent = [72, 74, 76, 79, 81, 84, 86, 88];
      const m = pent[(count || 0) % pent.length];
      playMusicBox(m, 0.11, 1.6, 0, true);
      playHarpPluck(m - 12, 0.085, 1.5, 0.04, true);
    });
  }

  /* -------------------------------------------------------------------
     6. UNLOCK OTOMATIS TANPA POPUP & PAUSE RAPI SAAT KELUAR TAB/HP
     ------------------------------------------------------------------- */
  function unlockHandler() {
    if (isUnlocked && ctx && ctx.state === "running") return;
    if (!ctx) ensureContext();
    tryResumeAudio();
  }

  ["pointerdown", "touchstart", "click", "keydown"].forEach(function (ev) {
    global.addEventListener(ev, unlockHandler, { passive: true, capture: true });
  });

  document.addEventListener("visibilitychange", function () {
    isHidden = !!document.hidden;
    if (!ctx) return;
    if (isHidden) {
      isUnlocked = false;
      fadeMasterTo(0.0001, 0.25);
      setTimeout(function () {
        if (isHidden && ctx && ctx.state === "running") {
          ctx.suspend().catch(function () { });
        }
      }, 280);
    } else {
      tryResumeAudio();
    }
  });

  global.addEventListener("pagehide", function () {
    isUnlocked = false;
    if (ctx && ctx.state === "running") {
      fadeMasterTo(0.0001, 0.15);
    }
  });

  global.addEventListener("pageshow", function () {
    isHidden = false;
    if (activeScene) {
      isUnlocked = false;
      tryResumeAudio();
    }
  });

  global.LoveAudio = {
    startScene: startScene,
    startCelebration: startCelebration,
    playFireworkLaunch: playFireworkLaunch,
    playFireworkBurst: playFireworkBurst,
    onBouquetSpin: onBouquetSpin,
    playCardOpen: playCardOpen,
    playEnvelopeOpen: playEnvelopeOpen,
    playHeartChime: playHeartChime,
    playPhotoOpen: playPhotoOpen,
    playPhotoStep: playPhotoStep,
    playGlassTing: playGlassTing,
    playBottleShatter: playBottleShatter,
    playCardFlip: playCardFlip,
    playAllDiscovered: playAllDiscovered,
    onGardenPan: onGardenPan,
    playBookOpen: playBookOpen,
    playPageTurn: playPageTurn,
    setChapterMood: setChapterMood,
    playBloomPlant: playBloomPlant,
    resume: tryResumeAudio
  };
})(window);

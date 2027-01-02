/**
 * 8-Bit Atari / NES Web Audio API Sound Engine (zero external audio files).
 * - Connects every oscillator/noise GainNode directly to ctx.destination.
 * - Uses Safari/WebKit-safe AudioParam scheduling (direct setValueAtTime -> exponentialRamp).
 * - Uses clearly audible arcade gain levels (0.25 – 0.40).
 */

interface ActiveFreezeSession {
  bus: GainNode;
  sources: AudioScheduledSourceNode[];
}

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let isMuted = false;
let unlockListenersAttached = false;
let activeFreezeSession: ActiveFreezeSession | null = null;
let activeDrawLoseSession: ActiveFreezeSession | null = null;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new Ctor();
  }
  return audioCtx;
}

/**
 * Generates and caches a 1.8s white-noise AudioBuffer for retro explosions,
 * sniper rifle cracks, 1.5s wheeled rook rolls, frost sweeps, and shield shatters.
 */
function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 1.8);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = i % 2 === 0 ? Math.random() * 2 - 1 : data[i - 1] ?? 0;
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Unlocks & resumes AudioContext on the user's first pointer/click/key gesture.
 */
export function unlockAudio(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

// Attach global one-time gesture unlockers in browser environments
if (typeof window !== 'undefined' && !unlockListenersAttached) {
  unlockListenersAttached = true;
  const handleFirstGesture = () => {
    unlockAudio();
    if (audioCtx?.state === 'running') {
      window.removeEventListener('pointerdown', handleFirstGesture, true);
      window.removeEventListener('click', handleFirstGesture, true);
      window.removeEventListener('keydown', handleFirstGesture, true);
    }
  };
  window.addEventListener('pointerdown', handleFirstGesture, true);
  window.addEventListener('click', handleFirstGesture, true);
  window.addEventListener('keydown', handleFirstGesture, true);
}

/**
 * Logs `[SFX]`, checks mute state, ensures AudioContext is running (awaiting
 * `ctx.resume()` if suspended), and then invokes `playFn(ctx)`.
 */
function runSfx(fnName: string, playFn: (ctx: AudioContext) => void): void {
  const ctx = ensureAudioContext();
  console.log('[SFX]', fnName, ctx?.state, isMuted);
  if (isMuted || !ctx) return;

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        if (!isMuted && ctx.state === 'running') {
          playFn(ctx);
        }
      })
      .catch(() => {});
    return;
  }

  playFn(ctx);
}

export function stopFreeze(): void {
  const session = activeFreezeSession;
  if (!session) return;
  activeFreezeSession = null;

  const ctx = audioCtx;
  if (ctx) {
    try {
      const now = ctx.currentTime;
      session.bus.gain.cancelScheduledValues(now);
      session.bus.gain.setValueAtTime(0.0001, now);
    } catch {
      // Ignore Web Audio state errors on closed contexts
    }
  }

  for (const src of session.sources) {
    try {
      src.stop();
      src.disconnect();
    } catch {
      // Already stopped
    }
  }
  try {
    session.bus.disconnect();
  } catch {
    // Ignore disconnect errors
  }
}

export function setSoundMuted(nextMuted: boolean): void {
  isMuted = nextMuted;
  if (nextMuted) {
    stopFreeze();
  }
}

export function isSoundMuted(): boolean {
  return isMuted;
}

/**
 * Safari/Chrome-safe oscillator helper:
 * Connects directly `osc -> gain -> ctx.destination` with immediate audible gain
 * and clean decay so AudioParam ramps never stick at 0.
 */
function playOsc(
  ctx: AudioContext,
  options: {
    type: OscillatorType;
    startFreq: number;
    endFreq?: number;
    duration: number;
    delay?: number;
    volume?: number;
    rampMode?: 'exp' | 'step' | 'linear';
  },
): void {
  const {
    type,
    startFreq,
    endFreq,
    duration,
    delay = 0,
    volume = 0.28,
    rampMode = 'exp',
  } = options;

  const safeDur = Math.max(0.03, duration);
  const start = ctx.currentTime + Math.max(0, delay);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, start);
  if (endFreq !== undefined) {
    if (rampMode === 'step') {
      osc.frequency.setValueAtTime(endFreq, start + safeDur * 0.45);
    } else if (rampMode === 'linear') {
      osc.frequency.linearRampToValueAtTime(endFreq, start + safeDur);
    } else {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + safeDur);
    }
  }

  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + safeDur);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + safeDur + 0.02);
}

/**
 * Safari/Chrome-safe noise burst helper connected directly to ctx.destination.
 */
function playNoiseBurst(
  ctx: AudioContext,
  options: {
    duration: number;
    delay?: number;
    volume?: number;
    filterType?: BiquadFilterType;
    filterFreq?: number;
    filterEndFreq?: number;
  },
): void {
  const {
    duration,
    delay = 0,
    volume = 0.3,
    filterType = 'bandpass',
    filterFreq = 1200,
    filterEndFreq,
  } = options;

  const safeDur = Math.max(0.03, duration);
  const start = ctx.currentTime + Math.max(0, delay);
  const source = ctx.createBufferSource();
  source.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, start);
  if (filterEndFreq !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, filterEndFreq),
      start + safeDur,
    );
  }

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + safeDur);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  source.start(start);
  source.stop(start + safeDur + 0.02);
}

/**
 * Simplest possible diagnostic tone (440 Hz square, gain 0.3, 0.3s, directly to ctx.destination).
 */
export function playTestSfx(): void {
  runSfx('playTestSfx', (ctx) => {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'square';
    osc.frequency.value = 440;
    gain.gain.value = 0.3;

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.3);
  });
}

/** Normal piece move: short, punchy retro tick/step with rapid pitch drop. */
export function playMove(): void {
  runSfx('playMove', (ctx) => {
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 360,
      endFreq: 155,
      duration: 0.08,
      volume: 0.32,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 240,
      endFreq: 120,
      duration: 0.055,
      volume: 0.25,
    });
  });
}

/** Standard capture: two-stage explosion/hit (white noise burst + low sawtooth drop). */
export function playCapture(): void {
  runSfx('playCapture', (ctx) => {
    playNoiseBurst(ctx, {
      duration: 0.13,
      volume: 0.32,
      filterType: 'lowpass',
      filterFreq: 1800,
      filterEndFreq: 280,
    });
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 200,
      endFreq: 52,
      duration: 0.16,
      delay: 0.02,
      volume: 0.3,
    });
  });
}

/** Subtle scope lock blip played as the Bishop locks crosshair onto target. */
export function playSniperLock(): void {
  runSfx('playSniperLock', (ctx) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: 1180,
      endFreq: 1560,
      duration: 0.055,
      volume: 0.25,
      rampMode: 'step',
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 1760,
      duration: 0.045,
      delay: 0.08,
      volume: 0.25,
    });
  });
}

/**
 * Bishop Sniper attack sound:
 * 1) Crisp mechanical bolt/scope click
 * 2) High-energy sharp sniper shot (white noise crack + steep pitch drop)
 */
export function playBishopSniper(): void {
  runSfx('playBishopSniper', (ctx) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: 2100,
      endFreq: 2700,
      duration: 0.032,
      delay: 0,
      volume: 0.26,
      rampMode: 'step',
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 1450,
      duration: 0.03,
      delay: 0.028,
      volume: 0.24,
    });

    playNoiseBurst(ctx, {
      duration: 0.19,
      delay: 0.045,
      volume: 0.38,
      filterType: 'highpass',
      filterFreq: 1100,
      filterEndFreq: 240,
    });
    playNoiseBurst(ctx, {
      duration: 0.2,
      delay: 0.048,
      volume: 0.32,
      filterType: 'lowpass',
      filterFreq: 750,
      filterEndFreq: 120,
    });
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 1480,
      endFreq: 85,
      duration: 0.18,
      delay: 0.045,
      volume: 0.32,
    });
  });
}

/** Classic two-note bright arcade Coin pickup (B5 -> E6). */
export function playCoin(): void {
  runSfx('playCoin', (ctx) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: 987.77, // B5
      duration: 0.08,
      delay: 0,
      volume: 0.28,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 1318.51, // E6
      duration: 0.22,
      delay: 0.07,
      volume: 0.3,
    });
  });
}

/** High-frequency crystalline energy/glass shatter for Shield Break. */
export function playShieldBreak(): void {
  runSfx('playShieldBreak', (ctx) => {
    playNoiseBurst(ctx, {
      duration: 0.18,
      volume: 0.34,
      filterType: 'highpass',
      filterFreq: 2600,
      filterEndFreq: 900,
    });
    const shardFreqs = [2217, 1661, 1245, 880, 587];
    shardFreqs.forEach((freq, i) => {
      playOsc(ctx, {
        type: 'square',
        startFreq: freq,
        endFreq: freq * 0.72,
        duration: 0.065,
        delay: i * 0.03,
        volume: 0.26,
      });
    });
  });
}

/** Fast, upbeat 8-bit power-up arpeggio when buying an upgrade from the Market. */
export function playBuy(): void {
  runSfx('playBuy', (ctx) => {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      playOsc(ctx, {
        type: 'square',
        startFreq: freq,
        duration: i === notes.length - 1 ? 0.16 : 0.065,
        delay: i * 0.055,
        volume: 0.28,
      });
    });
  });
}

/** Piercing arcade slash when Armor Piercing destroys a Shielded piece. */
export function playArmorPierce(): void {
  runSfx('playArmorPierce', (ctx) => {
    playNoiseBurst(ctx, {
      duration: 0.16,
      volume: 0.34,
      filterType: 'bandpass',
      filterFreq: 2200,
      filterEndFreq: 500,
    });
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 240,
      endFreq: 1120,
      duration: 0.1,
      delay: 0,
      volume: 0.3,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 1320,
      endFreq: 440,
      duration: 0.15,
      delay: 0.09,
      volume: 0.28,
    });
  });
}

export function playDoubleStep(): void {
  runSfx('playDoubleStep', (ctx) => {
    playOsc(ctx, { type: 'square', startFreq: 587.33, duration: 0.065, delay: 0, volume: 0.28 });
    playOsc(ctx, { type: 'square', startFreq: 880, duration: 0.065, delay: 0.06, volume: 0.28 });
    playOsc(ctx, { type: 'square', startFreq: 1174.66, duration: 0.14, delay: 0.12, volume: 0.3 });
  });
}

/** Sharp 3-note 8-bit arcade danger alarm when King is put in Check. */
export function playCheck(): void {
  runSfx('playCheck', (ctx) => {
    const alarm: Array<{ freq: number; delay: number; dur: number }> = [
      { freq: 880, delay: 0, dur: 0.085 },
      { freq: 698.46, delay: 0.095, dur: 0.085 },
      { freq: 987.77, delay: 0.19, dur: 0.15 },
    ];
    alarm.forEach(({ freq, delay, dur }) => {
      playOsc(ctx, {
        type: 'square',
        startFreq: freq,
        endFreq: freq * 0.96,
        duration: dur,
        delay,
        volume: 0.3,
      });
      playOsc(ctx, {
        type: 'sawtooth',
        startFreq: freq * 0.5,
        duration: dur,
        delay,
        volume: 0.25,
      });
    });
  });
}

/** Retro 8-bit "piuvvv / bzzzz!" diagonal laser beam SFX for Bishop Check. */
export function playBishopLaser(): void {
  runSfx('playBishopLaser', (ctx) => {
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 2450,
      endFreq: 380,
      duration: 0.26,
      delay: 0,
      volume: 0.32,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 1320,
      endFreq: 520,
      duration: 0.35,
      delay: 0.05,
      volume: 0.26,
    });
    playNoiseBurst(ctx, {
      duration: 0.22,
      delay: 0.11,
      volume: 0.28,
      filterType: 'bandpass',
      filterFreq: 2800,
      filterEndFreq: 1100,
    });
  });
}

/**
 * Classic punchy 8-bit "bızz-bızz" error buzzer (low sawtooth + square double pulse)
 * when the player clicks INSERT COIN or Market without enough Coins.
 */
export function playErrorBuzzer(): void {
  runSfx('playErrorBuzzer', (ctx) => {
    // Pulse 1: "bızz"
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 132,
      endFreq: 96,
      duration: 0.095,
      delay: 0,
      volume: 0.32,
      rampMode: 'linear',
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 92,
      endFreq: 74,
      duration: 0.09,
      delay: 0,
      volume: 0.22,
      rampMode: 'step',
    });

    // Pulse 2: deeper "bızz!"
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 112,
      endFreq: 78,
      duration: 0.13,
      delay: 0.115,
      volume: 0.34,
      rampMode: 'linear',
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 80,
      endFreq: 62,
      duration: 0.125,
      delay: 0.115,
      volume: 0.24,
      rampMode: 'step',
    });
  });
}

export function playReject(): void {
  runSfx('playReject', (ctx) => {
    playOsc(ctx, { type: 'square', startFreq: 165, duration: 0.09, delay: 0, volume: 0.3 });
    playOsc(ctx, { type: 'square', startFreq: 115, duration: 0.13, delay: 0.09, volume: 0.3 });
  });
}

/**
 * Epic 8-Bit Checkmate Audio:
 *  1) 0.00s–0.45s: Heavy stepped retro "BOOM!" explosion
 *  2) 0.36s–1.40s: Classic 8-bit chiptune victory fanfare
 */
export function playCheckmate(): void {
  runSfx('playCheckmate', (ctx) => {
    playNoiseBurst(ctx, {
      duration: 0.45,
      delay: 0,
      volume: 0.4,
      filterType: 'lowpass',
      filterFreq: 1650,
      filterEndFreq: 95,
    });
    playNoiseBurst(ctx, {
      duration: 0.28,
      delay: 0.05,
      volume: 0.32,
      filterType: 'bandpass',
      filterFreq: 880,
      filterEndFreq: 160,
    });
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 180,
      endFreq: 32,
      duration: 0.44,
      delay: 0,
      volume: 0.36,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 115,
      endFreq: 28,
      duration: 0.36,
      delay: 0.04,
      volume: 0.28,
    });

    const melody: Array<{ freq: number; delay: number; dur: number }> = [
      { freq: 523.25, delay: 0.36, dur: 0.1 },
      { freq: 659.25, delay: 0.46, dur: 0.1 },
      { freq: 783.99, delay: 0.56, dur: 0.1 },
      { freq: 1046.5, delay: 0.67, dur: 0.19 },
      { freq: 783.99, delay: 0.87, dur: 0.11 },
      { freq: 1046.5, delay: 0.99, dur: 0.44 },
    ];
    melody.forEach(({ freq, delay, dur }) => {
      playOsc(ctx, { type: 'square', startFreq: freq, duration: dur, delay, volume: 0.3 });
      playOsc(ctx, {
        type: 'triangle',
        startFreq: freq * 0.5,
        duration: dur,
        delay,
        volume: 0.28,
      });
    });
  });
}

/** Short, punchy, funny 8-bit cartoon footstep ("tık-tık") for King castling walk. */
export function playKingStep(): void {
  runSfx('playKingStep', (ctx) => {
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 260,
      endFreq: 105,
      duration: 0.085,
      delay: 0,
      volume: 0.35,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 560,
      endFreq: 300,
      duration: 0.05,
      delay: 0.02,
      volume: 0.25,
      rampMode: 'step',
    });
  });
}

/**
 * Retro 8-bit wheeled Rook rolling hum (1.5s synchronized with ease-in-out glide)
 * + crisp mechanical brake "klik!" right at 1.50s when the Rook stops.
 */
export function playRookRoll(): void {
  runSfx('playRookRoll', (ctx) => {
    const now = ctx.currentTime;
    const rollDur = 1.48;

    // 1) Primary rolling motor whir (triangle: accelerates 0–0.55s, cruises, decelerates 1.0–1.48s)
    const motorOsc = ctx.createOscillator();
    const motorGain = ctx.createGain();
    motorOsc.type = 'triangle';
    motorOsc.frequency.setValueAtTime(115, now);
    motorOsc.frequency.linearRampToValueAtTime(240, now + 0.55);
    motorOsc.frequency.setValueAtTime(235, now + 1.0);
    motorOsc.frequency.linearRampToValueAtTime(125, now + rollDur);
    motorGain.gain.setValueAtTime(0.28, now);
    motorGain.gain.setValueAtTime(0.28, now + 1.32);
    motorGain.gain.exponentialRampToValueAtTime(0.001, now + rollDur);
    motorOsc.connect(motorGain);
    motorGain.connect(ctx.destination);
    motorOsc.start(now);
    motorOsc.stop(now + rollDur + 0.02);

    // 2) Secondary 8-bit gear chug (square harmonic)
    const gearOsc = ctx.createOscillator();
    const gearGain = ctx.createGain();
    gearOsc.type = 'square';
    gearOsc.frequency.setValueAtTime(95, now);
    gearOsc.frequency.linearRampToValueAtTime(190, now + 0.55);
    gearOsc.frequency.setValueAtTime(185, now + 1.0);
    gearOsc.frequency.linearRampToValueAtTime(100, now + rollDur);
    gearGain.gain.setValueAtTime(0.16, now);
    gearGain.gain.setValueAtTime(0.16, now + 1.32);
    gearGain.gain.exponentialRampToValueAtTime(0.001, now + rollDur);
    gearOsc.connect(gearGain);
    gearGain.connect(ctx.destination);
    gearOsc.start(now);
    gearOsc.stop(now + rollDur + 0.02);

    // 3) Continuous 1.46s wheel-on-board friction rumble
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = getNoiseBuffer(ctx);
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'bandpass';
    rumbleFilter.frequency.setValueAtTime(550, now);
    rumbleFilter.frequency.linearRampToValueAtTime(1150, now + 0.6);
    rumbleFilter.frequency.linearRampToValueAtTime(600, now + rollDur);
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.22, now);
    rumbleGain.gain.setValueAtTime(0.2, now + 1.3);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, now + rollDur);
    rumbleSrc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(ctx.destination);
    rumbleSrc.start(now);
    rumbleSrc.stop(now + rollDur + 0.02);

    // 4) Crisp mechanical brake "klik!" right at 1.50s when Rook halts
    playOsc(ctx, {
      type: 'square',
      startFreq: 980,
      endFreq: 420,
      duration: 0.065,
      delay: 1.5,
      volume: 0.3,
      rampMode: 'step',
    });
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 320,
      endFreq: 135,
      duration: 0.08,
      delay: 1.51,
      volume: 0.3,
    });
  });
}

/** Noble rising golden 8-bit fanfare for Queen Promotion. */
export function playPromoQueen(): void {
  runSfx('playPromoQueen', (ctx) => {
    const notes: Array<{ freq: number; delay: number; dur: number }> = [
      { freq: 523.25, delay: 0.0, dur: 0.1 }, // C5
      { freq: 659.25, delay: 0.11, dur: 0.1 }, // E5
      { freq: 783.99, delay: 0.22, dur: 0.11 }, // G5
      { freq: 987.77, delay: 0.35, dur: 0.12 }, // B5
      { freq: 1046.5, delay: 0.5, dur: 0.35 }, // C6 royal hold
    ];
    notes.forEach(({ freq, delay, dur }) => {
      playOsc(ctx, { type: 'square', startFreq: freq, duration: dur, delay, volume: 0.28 });
      playOsc(ctx, {
        type: 'triangle',
        startFreq: freq * 0.5,
        duration: dur,
        delay,
        volume: 0.26,
      });
    });
    // Sparkle chime on transformation
    playOsc(ctx, { type: 'sine', startFreq: 1567.98, duration: 0.18, delay: 0.72, volume: 0.25 });
  });
}

/** Rhythmic stone brick-laying ("tık-tok-tık-tok") + final heavy battlement lock-in thud for Rook Promotion. */
export function playPromoRook(): void {
  runSfx('playPromoRook', (ctx) => {
    // 1) 0.00s–1.14s: Rhythmic alternating brick taps ("tık-tok-tık-tok") rising slightly as tower builds
    const brickHits: Array<{ delay: number; freq: number; endFreq: number; isTik: boolean }> = [
      { delay: 0.04, freq: 520, endFreq: 260, isTik: true },
      { delay: 0.16, freq: 360, endFreq: 185, isTik: false },
      { delay: 0.28, freq: 550, endFreq: 275, isTik: true },
      { delay: 0.4, freq: 385, endFreq: 195, isTik: false },
      { delay: 0.52, freq: 585, endFreq: 295, isTik: true },
      { delay: 0.64, freq: 410, endFreq: 210, isTik: false },
      { delay: 0.76, freq: 620, endFreq: 315, isTik: true },
      { delay: 0.88, freq: 440, endFreq: 225, isTik: false },
      { delay: 1.0, freq: 660, endFreq: 340, isTik: true },
      { delay: 1.1, freq: 490, endFreq: 245, isTik: false },
    ];

    brickHits.forEach(({ delay, freq, endFreq, isTik }) => {
      playOsc(ctx, {
        type: isTik ? 'square' : 'triangle',
        startFreq: freq,
        endFreq,
        duration: 0.055,
        delay,
        volume: isTik ? 0.25 : 0.3,
        rampMode: 'step',
      });
      playNoiseBurst(ctx, {
        duration: 0.032,
        delay,
        volume: 0.18,
        filterType: 'bandpass',
        filterFreq: isTik ? 1900 : 1250,
        filterEndFreq: 680,
      });
    });

    // 2) 1.20s: Heavy stone battlements locking into place (deep thud + stone dust burst)
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 175,
      endFreq: 46,
      duration: 0.18,
      delay: 1.2,
      volume: 0.38,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 130,
      endFreq: 55,
      duration: 0.14,
      delay: 1.2,
      volume: 0.26,
    });
    playNoiseBurst(ctx, {
      duration: 0.16,
      delay: 1.2,
      volume: 0.28,
      filterType: 'lowpass',
      filterFreq: 720,
      filterEndFreq: 180,
    });
  });
}

/** High-energy electric fork lightning zap + crackle for Knight Promotion. */
export function playPromoKnight(): void {
  runSfx('playPromoKnight', (ctx) => {
    // 3 rapid lightning zap strikes
    [0.05, 0.26, 0.48].forEach((d, idx) => {
      playNoiseBurst(ctx, {
        duration: 0.14,
        delay: d,
        volume: 0.3,
        filterType: 'highpass',
        filterFreq: 2400 + idx * 450,
        filterEndFreq: 750,
      });
      playOsc(ctx, {
        type: 'sawtooth',
        startFreq: 1650 + idx * 280,
        endFreq: 220,
        duration: 0.13,
        delay: d,
        volume: 0.28,
      });
    });
    // Transformation flash burst
    playOsc(ctx, { type: 'square', startFreq: 880, endFreq: 1318.5, duration: 0.18, delay: 0.72, volume: 0.28, rampMode: 'step' });
  });
}

/** Twin retro eye-laser blasts ("piuvvv-bzzzz!") + reveal chime for Bishop Promotion. */
export function playPromoBishop(): void {
  runSfx('playPromoBishop', (ctx) => {
    // Eye laser blast 1 & 2
    [0.04, 0.24].forEach((d, idx) => {
      playOsc(ctx, {
        type: 'sawtooth',
        startFreq: 2300 + idx * 300,
        endFreq: 420,
        duration: 0.22,
        delay: d,
        volume: 0.3,
      });
      playOsc(ctx, {
        type: 'square',
        startFreq: 1280 + idx * 180,
        endFreq: 560,
        duration: 0.25,
        delay: d + 0.03,
        volume: 0.24,
      });
    });
    playNoiseBurst(ctx, {
      duration: 0.26,
      delay: 0.14,
      volume: 0.24,
      filterType: 'bandpass',
      filterFreq: 2600,
      filterEndFreq: 1100,
    });
    // Reveal chime
    playOsc(ctx, { type: 'square', startFreq: 1046.5, duration: 0.18, delay: 0.72, volume: 0.28 });
  });
}

export function playGameOver(): void {
  runSfx('playGameOver', (ctx) => {
    const fanfare = [523.25, 659.25, 783.99, 1046.5];
    fanfare.forEach((freq, i) => {
      playOsc(ctx, {
        type: 'square',
        startFreq: freq,
        duration: i === fanfare.length - 1 ? 0.34 : 0.12,
        delay: i * 0.11,
        volume: 0.3,
      });
    });
  });
}

/** Celebratory rising 8-bit combo fanfare for En Passant (+2 COIN)! */
export function playEnPassant(): void {
  runSfx('playEnPassant', (ctx) => {
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    fanfare.forEach((freq, i) => {
      playOsc(ctx, {
        type: 'square',
        startFreq: freq,
        duration: i === fanfare.length - 1 ? 0.25 : 0.07,
        delay: i * 0.055,
        volume: 0.3,
      });
      playOsc(ctx, {
        type: 'triangle',
        startFreq: freq * 0.5,
        duration: i === fanfare.length - 1 ? 0.25 : 0.07,
        delay: i * 0.055,
        volume: 0.26,
      });
    });
  });
}

/** Celebratory 8-bit vault completion fanfare (+4 COIN & Mine Complete!). */
export function playMineComplete(): void {
  runSfx('playMineComplete', (ctx) => {
    const notes = [659.25, 783.99, 987.77, 1318.51, 1567.98];
    notes.forEach((freq, i) => {
      playOsc(ctx, {
        type: 'square',
        startFreq: freq,
        duration: i === notes.length - 1 ? 0.26 : 0.07,
        delay: i * 0.058,
        volume: 0.3,
      });
    });
  });
}

/** Dramatic smash + stolen gold loot chime when raiding an enemy Gold Mine. */
export function playMineRaid(): void {
  runSfx('playMineRaid', (ctx) => {
    playNoiseBurst(ctx, {
      duration: 0.14,
      volume: 0.34,
      filterType: 'lowpass',
      filterFreq: 1600,
      filterEndFreq: 260,
    });
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 215,
      endFreq: 65,
      duration: 0.15,
      volume: 0.32,
    });
    playOsc(ctx, { type: 'square', startFreq: 987.77, duration: 0.065, delay: 0.09, volume: 0.28 });
    playOsc(ctx, { type: 'square', startFreq: 1174.66, duration: 0.065, delay: 0.15, volume: 0.28 });
    playOsc(ctx, { type: 'square', startFreq: 1567.98, duration: 0.17, delay: 0.21, volume: 0.3 });
  });
}

/** Playful, cheeky 8-bit arcade taunt horn / fanfare for Knight "FORK!!!" */
export function playForkTaunt(): void {
  runSfx('playForkTaunt', (ctx) => {
    const riff: Array<{ freq: number; delay: number; dur: number }> = [
      { freq: 783.99, delay: 0, dur: 0.07 },
      { freq: 587.33, delay: 0.075, dur: 0.07 },
      { freq: 783.99, delay: 0.15, dur: 0.075 },
      { freq: 1046.5, delay: 0.23, dur: 0.095 },
      { freq: 987.77, delay: 0.33, dur: 0.075 },
      { freq: 1174.66, delay: 0.41, dur: 0.26 },
    ];
    riff.forEach(({ freq, delay, dur }) => {
      playOsc(ctx, { type: 'square', startFreq: freq, duration: dur, delay, volume: 0.3 });
      playOsc(ctx, {
        type: 'sawtooth',
        startFreq: freq * 0.5,
        duration: dur,
        delay,
        volume: 0.24,
      });
    });
  });
}

/**
 * 3-Stage 2.4s Synchronized Retro Ice Freeze + Teeth Chattering + Thaw SFX:
 *  1) 0.0s–0.6s: Rising crystalline 8-bit ice arpeggio + frost white-noise sweep
 *  2) 0.6s–1.8s: Rhythmic retro cartoon/atari teeth chattering (~75–88ms bursts, 1480–2160Hz)
 *  3) 1.8s–2.4s: Two slowing final clicks + soft descending 8-bit thaw sweep
 */
export function playFreeze(): void {
  stopFreeze();
  runSfx('playFreeze', (ctx) => {
    const baseTime = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1, baseTime);
    bus.connect(ctx.destination);

    const sources: AudioScheduledSourceNode[] = [];
    activeFreezeSession = { bus, sources };

    const scheduleOsc = (
      type: OscillatorType,
      startFreq: number,
      endFreq: number | undefined,
      delay: number,
      duration: number,
      volume: number,
    ) => {
      const safeDur = Math.max(0.025, duration);
      const start = baseTime + Math.max(0, delay);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, start);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + safeDur);
      }

      gain.gain.setValueAtTime(volume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + safeDur);

      osc.connect(gain);
      gain.connect(bus);
      osc.start(start);
      osc.stop(start + safeDur + 0.02);
      sources.push(osc);
    };

    const scheduleNoise = (
      delay: number,
      duration: number,
      volume: number,
      filterType: BiquadFilterType,
      startFreq: number,
      endFreq?: number,
    ) => {
      const safeDur = Math.max(0.025, duration);
      const start = baseTime + Math.max(0, delay);
      const src = ctx.createBufferSource();
      src.buffer = getNoiseBuffer(ctx);

      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(startFreq, start);
      if (endFreq !== undefined) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(80, endFreq), start + safeDur);
      }

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + safeDur);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      src.start(start);
      src.stop(start + safeDur + 0.02);
      sources.push(src);
    };

    // STAGE 1 (0.0s – 0.6s): Bottom-to-Top Crystalline Freeze
    scheduleNoise(0.0, 0.56, 0.25, 'highpass', 5400, 2200);
    const freezeArp = [1318.51, 1760.0, 2217.46, 2637.02];
    freezeArp.forEach((freq, i) => {
      const delay = i * 0.125;
      scheduleOsc('triangle', freq, freq * 1.04, delay, 0.13, 0.28);
      scheduleOsc('sine', freq * 1.5, freq * 1.48, delay + 0.015, 0.1, 0.2);
    });

    // STAGE 2 (0.6s – 1.8s): Retro Cartoon / Atari Teeth Chattering ("tık-tık-tık")
    let t = 0.6;
    let clickIdx = 0;
    while (t < 1.76) {
      const jitterFreq = 1480 + Math.random() * 680;
      const clickDur = 0.025 + Math.random() * 0.008;
      const accent = clickIdx % 2 === 0 ? 1.0 : 0.8;

      scheduleOsc('square', jitterFreq, jitterFreq * 0.62, t, clickDur, 0.28 * accent);
      scheduleOsc('triangle', jitterFreq * 1.18, jitterFreq * 0.75, t, clickDur, 0.24 * accent);
      scheduleNoise(t, 0.025, 0.22 * accent, 'bandpass', Math.min(3400, jitterFreq * 1.35));

      t += 0.078 + Math.random() * 0.012;
      clickIdx += 1;
    }

    // STAGE 3 (1.8s – 2.4s): Slowing Final Clicks + Soft 8-Bit Thaw Melt
    scheduleOsc('square', 1360, 920, 1.84, 0.03, 0.24);
    scheduleOsc('triangle', 1180, 780, 1.97, 0.032, 0.2);
    scheduleOsc('triangle', 1174.66, 440, 1.94, 0.42, 0.28);
    scheduleOsc('sine', 1567.98, 587.33, 1.98, 0.36, 0.22);
  });
}

/**
 * Metallic, bright 8-bit arcade coin-drop ("tık-çınnn / bling!") when clicking
 * INSERT COIN or spending coins on an Upgrade.
 */
export function playCoinInsert(): void {
  runSfx('playCoinInsert', (ctx) => {
    // 1) Crisp metallic slot entry click ("tık!")
    playNoiseBurst(ctx, {
      duration: 0.032,
      delay: 0,
      volume: 0.24,
      filterType: 'highpass',
      filterFreq: 3400,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 1975.53, // B6 metallic ping
      endFreq: 1318.51,
      duration: 0.045,
      delay: 0,
      volume: 0.24,
      rampMode: 'step',
    });

    // 2) Classic gleaming arcade coin-op double chime ("çınnn-bling!")
    playOsc(ctx, {
      type: 'square',
      startFreq: 987.77, // B5
      duration: 0.075,
      delay: 0.055,
      volume: 0.3,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 1318.51, // E6
      duration: 0.26,
      delay: 0.125,
      volume: 0.32,
    });
    // High metallic harmonic shimmer tail
    playOsc(ctx, {
      type: 'sine',
      startFreq: 2637.02, // E7 shimmer
      duration: 0.28,
      delay: 0.13,
      volume: 0.2,
    });
  });
}

/**
 * Crisp 8-bit metallic sword slash ("SHING-SLASH!") when an Armor-Piercing
 * piece slices through a Shielded target and topples it.
 */
export function playSwordSlash(): void {
  runSfx('playSwordSlash', (ctx) => {
    // 1) High metallic blade unsheathe gleam ("shing!")
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 1850,
      endFreq: 2950,
      duration: 0.08,
      delay: 0,
      volume: 0.28,
      rampMode: 'linear',
    });
    // 2) Rapid downward sword air-slice ("SLASH!")
    playNoiseBurst(ctx, {
      duration: 0.19,
      delay: 0.04,
      volume: 0.34,
      filterType: 'highpass',
      filterFreq: 3800,
      filterEndFreq: 680,
    });
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 1450,
      endFreq: 175,
      duration: 0.18,
      delay: 0.045,
      volume: 0.32,
    });
    // 3) Heavy impact cut + piece topple thud
    playOsc(ctx, {
      type: 'square',
      startFreq: 240,
      endFreq: 68,
      duration: 0.14,
      delay: 0.13,
      volume: 0.3,
    });
  });
}

/**
 * Triumphant 8-bit heroic brass fanfare when a player prevents checkmate
 * with an Armor-Piercing Sword ("HEROIC MOVE! / şah mat önlendi!").
 */
export function playHeroicFanfare(): void {
  runSfx('playHeroicFanfare', (ctx) => {
    const fanfare: Array<{ freq: number; delay: number; dur: number }> = [
      { freq: 392.0, delay: 0.0, dur: 0.09 }, // G4
      { freq: 523.25, delay: 0.095, dur: 0.09 }, // C5
      { freq: 659.25, delay: 0.19, dur: 0.09 }, // E5
      { freq: 783.99, delay: 0.29, dur: 0.19 }, // G5
      { freq: 659.25, delay: 0.5, dur: 0.1 }, // E5
      { freq: 1046.5, delay: 0.61, dur: 0.44 }, // C6 heroic hold!
    ];
    fanfare.forEach(({ freq, delay, dur }) => {
      playOsc(ctx, {
        type: 'square',
        startFreq: freq,
        duration: dur,
        delay,
        volume: 0.3,
      });
      playOsc(ctx, {
        type: 'triangle',
        startFreq: freq * 0.5,
        duration: dur,
        delay,
        volume: 0.28,
      });
    });
    // Bright heroic upper sparkle chord on final C6
    playOsc(ctx, {
      type: 'sine',
      startFreq: 1567.98, // G6
      duration: 0.36,
      delay: 0.63,
      volume: 0.2,
    });
  });
}

/** Short crisp 8-bit white-noise "puf" smoke cloud SFX for Pawn 2-square ninja teleport. */
export function playPawnSmoke(): void {
  runSfx('playPawnSmoke', (ctx) => {
    playNoiseBurst(ctx, {
      duration: 0.16,
      delay: 0,
      volume: 0.3,
      filterType: 'bandpass',
      filterFreq: 1650,
      filterEndFreq: 420,
    });
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 210,
      endFreq: 95,
      duration: 0.1,
      delay: 0.02,
      volume: 0.24,
    });
    // Subtle soft re-appear shimmer on destination
    playOsc(ctx, {
      type: 'sine',
      startFreq: 740,
      endFreq: 1120,
      duration: 0.08,
      delay: 0.24,
      volume: 0.18,
    });
  });
}

/** Razor-sharp ultra-short metallic "şink!" katana slash SFX for Pawn capture. */
export function playPawnKatana(): void {
  runSfx('playPawnKatana', (ctx) => {
    // High metallic glint ("şink!")
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 2650,
      endFreq: 3750,
      duration: 0.07,
      delay: 0,
      volume: 0.28,
      rampMode: 'linear',
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 1950,
      endFreq: 680,
      duration: 0.1,
      delay: 0.03,
      volume: 0.24,
    });
    playNoiseBurst(ctx, {
      duration: 0.12,
      delay: 0.025,
      volume: 0.28,
      filterType: 'highpass',
      filterFreq: 4200,
      filterEndFreq: 1100,
    });
  });
}

/** Retro 8-bit "boing!" jump arc + soft landing "thump" SFX for Knight leaping over pieces. */
export function playKnightJump(): void {
  runSfx('playKnightJump', (ctx) => {
    // Bouncy "boing!" launch
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 210,
      endFreq: 590,
      duration: 0.22,
      delay: 0,
      volume: 0.32,
      rampMode: 'linear',
    });
    playOsc(ctx, {
      type: 'sine',
      startFreq: 320,
      endFreq: 720,
      duration: 0.18,
      delay: 0.04,
      volume: 0.2,
    });
    // Landing "thump" right as Knight touches down (~540ms)
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 155,
      endFreq: 52,
      duration: 0.12,
      delay: 0.54,
      volume: 0.34,
    });
    playNoiseBurst(ctx, {
      duration: 0.08,
      delay: 0.54,
      volume: 0.22,
      filterType: 'lowpass',
      filterFreq: 520,
    });
  });
}

/**
 * Sneaky tiptoe footsteps + soft bush/leaf rustle ("hış-hış-tık-hış") for
 * non-capture Bishop movement (leaves Sniper & Check Laser untouched).
 */
export function playBishopSneak(): void {
  runSfx('playBishopSneak', (ctx) => {
    // 3 soft bush/leaf rustle waves
    [
      { delay: 0.0, freq: 2700, endFreq: 1450, dur: 0.12 },
      { delay: 0.16, freq: 2400, endFreq: 1300, dur: 0.11 },
      { delay: 0.33, freq: 2900, endFreq: 1550, dur: 0.13 },
    ].forEach(({ delay, freq, endFreq, dur }) => {
      playNoiseBurst(ctx, {
        duration: dur,
        delay,
        volume: 0.21,
        filterType: 'bandpass',
        filterFreq: freq,
        filterEndFreq: endFreq,
      });
    });

    // 3 very light, sneaky tiptoe step clicks
    [
      { delay: 0.05, freq: 315 },
      { delay: 0.22, freq: 365 },
      { delay: 0.38, freq: 295 },
    ].forEach(({ delay, freq }) => {
      playOsc(ctx, {
        type: 'triangle',
        startFreq: freq,
        endFreq: 165,
        duration: 0.05,
        delay,
        volume: 0.19,
      });
    });
  });
}

/**
 * 3-bite retro 8-bit eating SFX ("ham / nom / kıtır!") synchronized at 0.28s
 * intervals with the Knight's small silver dinner fork taking 3 bites (1/3 each).
 */
export function playKnightEat(): void {
  runSfx('playKnightEat', (ctx) => {
    const bites: Array<{ delay: number; hiFreq: number; loFreq: number; crunchFreq: number }> = [
      { delay: 0.0, hiFreq: 440, loFreq: 215, crunchFreq: 2300 }, // Bite 1: "ham!"
      { delay: 0.28, hiFreq: 510, loFreq: 245, crunchFreq: 2650 }, // Bite 2: "nom!"
      { delay: 0.56, hiFreq: 590, loFreq: 280, crunchFreq: 3050 }, // Bite 3: "kıtır!"
    ];

    bites.forEach(({ delay, hiFreq, loFreq, crunchFreq }) => {
      // Tiny light metallic fork touch ("tık")
      playOsc(ctx, {
        type: 'triangle',
        startFreq: 2150,
        endFreq: 1420,
        duration: 0.04,
        delay,
        volume: 0.2,
        rampMode: 'step',
      });
      // Cheerful retro chomp pitch dip ("ham / nom")
      playOsc(ctx, {
        type: 'square',
        startFreq: hiFreq,
        endFreq: loFreq,
        duration: 0.095,
        delay: delay + 0.045,
        volume: 0.25,
      });
      playOsc(ctx, {
        type: 'triangle',
        startFreq: hiFreq * 1.15,
        endFreq: loFreq * 0.9,
        duration: 0.09,
        delay: delay + 0.05,
        volume: 0.28,
      });
      // Crisp tiny crunch ("kıtır")
      playNoiseBurst(ctx, {
        duration: 0.045,
        delay: delay + 0.06,
        volume: 0.19,
        filterType: 'bandpass',
        filterFreq: crunchFreq,
        filterEndFreq: 950,
      });
    });

    // Final satisfied happy hop pop right after 3rd bite
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 330,
      endFreq: 680,
      duration: 0.11,
      delay: 0.74,
      volume: 0.26,
      rampMode: 'linear',
    });
  });
}

/** Light retro 3-step clip-clop footsteps for Knight gliding along an open L-path. */
export function playKnightWalk(): void {
  runSfx('playKnightWalk', (ctx) => {
    const steps = [
      { delay: 0.02, freq: 340 },
      { delay: 0.22, freq: 390 },
      { delay: 0.44, freq: 310 },
    ];
    steps.forEach(({ delay, freq }) => {
      playOsc(ctx, {
        type: 'triangle',
        startFreq: freq,
        endFreq: 135,
        duration: 0.07,
        delay,
        volume: 0.28,
      });
      playOsc(ctx, {
        type: 'square',
        startFreq: freq * 1.6,
        endFreq: freq * 0.9,
        duration: 0.04,
        delay: delay + 0.01,
        volume: 0.18,
        rampMode: 'step',
      });
    });
  });
}

/** Light stone friction slide/roll SFX for normal Rook movement. */
export function playRookSlide(): void {
  runSfx('playRookSlide', (ctx) => {
    playNoiseBurst(ctx, {
      duration: 0.46,
      delay: 0,
      volume: 0.22,
      filterType: 'bandpass',
      filterFreq: 560,
      filterEndFreq: 320,
    });
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 125,
      endFreq: 88,
      duration: 0.44,
      delay: 0,
      volume: 0.24,
      rampMode: 'linear',
    });
    // Crisp stop settle click
    playOsc(ctx, {
      type: 'square',
      startFreq: 210,
      endFreq: 95,
      duration: 0.06,
      delay: 0.44,
      volume: 0.22,
      rampMode: 'step',
    });
  });
}

/** Heavy accelerating ram + punchy crush impact SFX for Rook capture. */
export function playRookCrush(): void {
  runSfx('playRookCrush', (ctx) => {
    // Accelerating charge roll
    playNoiseBurst(ctx, {
      duration: 0.36,
      delay: 0,
      volume: 0.24,
      filterType: 'bandpass',
      filterFreq: 480,
      filterEndFreq: 980,
    });
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 95,
      endFreq: 155,
      duration: 0.34,
      delay: 0,
      volume: 0.22,
      rampMode: 'linear',
    });
    // Heavy crush impact at 0.36s
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 185,
      endFreq: 38,
      duration: 0.24,
      delay: 0.36,
      volume: 0.36,
    });
    playNoiseBurst(ctx, {
      duration: 0.22,
      delay: 0.36,
      volume: 0.34,
      filterType: 'lowpass',
      filterFreq: 920,
      filterEndFreq: 140,
    });
  });
}

/**
 * Classic retro 8-bit snake hiss ("tsssss!") via high-frequency bandpass/highpass
 * white noise synced with the Queen's crown snakes flicking their forked tongues.
 */
export function playQueenHiss(): void {
  runSfx('playQueenHiss', (ctx) => {
    // Primary sharp "tsssss" sibilant hiss
    playNoiseBurst(ctx, {
      duration: 0.28,
      delay: 0,
      volume: 0.3,
      filterType: 'bandpass',
      filterFreq: 5200,
      filterEndFreq: 3400,
    });
    // Crisp upper air hiss overtone
    playNoiseBurst(ctx, {
      duration: 0.22,
      delay: 0.03,
      volume: 0.22,
      filterType: 'highpass',
      filterFreq: 6200,
      filterEndFreq: 4200,
    });
    // Second short tongue-flick "tss!"
    playNoiseBurst(ctx, {
      duration: 0.14,
      delay: 0.22,
      volume: 0.24,
      filterType: 'bandpass',
      filterFreq: 5600,
      filterEndFreq: 3800,
    });
  });
}

/**
 * Light, graceful, rhythmic 8-bit footsteps ("tık-tık-tık") for normal Queen movement
 * while her Medusa identity remains completely hidden.
 */
export function playQueenStep(): void {
  runSfx('playQueenStep', (ctx) => {
    const steps: Array<{ delay: number; freq: number; endFreq: number }> = [
      { delay: 0.0, freq: 440, endFreq: 195 },
      { delay: 0.125, freq: 475, endFreq: 210 },
      { delay: 0.25, freq: 430, endFreq: 190 },
      { delay: 0.375, freq: 460, endFreq: 205 },
    ];
    steps.forEach(({ delay, freq, endFreq }) => {
      playOsc(ctx, {
        type: 'triangle',
        startFreq: freq,
        endFreq,
        duration: 0.055,
        delay,
        volume: 0.24,
      });
      playOsc(ctx, {
        type: 'square',
        startFreq: freq * 1.9,
        endFreq: freq * 1.1,
        duration: 0.028,
        delay: delay + 0.008,
        volume: 0.13,
        rampMode: 'step',
      });
    });
  });
}

/**
 * Soft, undulating grass/leaf slither rustle ("fışş-fışş-şşş") via frequency-modulated
 * bandpass white noise synced with the Medusa Queen's S-curve glide after petrifying a target.
 */
export function playSnakeSlither(): void {
  runSfx('playSnakeSlither', (ctx) => {
    const now = ctx.currentTime;
    const dur = 0.56;

    // Primary undulating grass-brush noise ("fışş-fışş-şşş")
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.4, now);
    filter.frequency.setValueAtTime(1550, now);
    filter.frequency.linearRampToValueAtTime(2700, now + 0.11);
    filter.frequency.linearRampToValueAtTime(1400, now + 0.23);
    filter.frequency.linearRampToValueAtTime(2550, now + 0.35);
    filter.frequency.linearRampToValueAtTime(1350, now + 0.46);
    filter.frequency.linearRampToValueAtTime(1050, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.02, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.06);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.18);
    gain.gain.linearRampToValueAtTime(0.27, now + 0.3);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.44);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);

    // Subtle high dry-leaf whisper overtone
    const leafSrc = ctx.createBufferSource();
    leafSrc.buffer = getNoiseBuffer(ctx);
    const leafFilter = ctx.createBiquadFilter();
    leafFilter.type = 'bandpass';
    leafFilter.Q.setValueAtTime(3.0, now);
    leafFilter.frequency.setValueAtTime(3400, now);
    leafFilter.frequency.linearRampToValueAtTime(4300, now + 0.15);
    leafFilter.frequency.linearRampToValueAtTime(3000, now + 0.32);
    leafFilter.frequency.linearRampToValueAtTime(2200, now + dur);

    const leafGain = ctx.createGain();
    leafGain.gain.setValueAtTime(0.01, now);
    leafGain.gain.linearRampToValueAtTime(0.13, now + 0.08);
    leafGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    leafSrc.connect(leafFilter);
    leafFilter.connect(leafGain);
    leafGain.connect(ctx.destination);
    leafSrc.start(now);
    leafSrc.stop(now + dur + 0.02);
  });
}

/**
 * Medusa stone petrification climb (0.0s–0.7s) + heavy statue fall & stone shatter (0.7s–1.1s),
 * triggered right after the 1.0s stare & hiss phase.
 */
export function playQueenMedusa(): void {
  runSfx('playQueenMedusa', (ctx) => {
    // 1) 0.00s–0.65s: Gradual bottom-to-top crystalline stone petrification
    [1318.5, 1174.7, 987.8, 880.0, 740.0, 622.25].forEach((freq, i) => {
      playOsc(ctx, {
        type: 'triangle',
        startFreq: freq,
        endFreq: freq * 0.9,
        duration: 0.11,
        delay: i * 0.1,
        volume: 0.23,
      });
    });
    playNoiseBurst(ctx, {
      duration: 0.62,
      delay: 0.02,
      volume: 0.16,
      filterType: 'bandpass',
      filterFreq: 1800,
      filterEndFreq: 680,
    });

    // 2) 0.78s–1.08s: Heavy stone statue falls & shatters into rubble
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 165,
      endFreq: 42,
      duration: 0.19,
      delay: 0.78,
      volume: 0.35,
    });
    playNoiseBurst(ctx, {
      duration: 0.26,
      delay: 0.8,
      volume: 0.34,
      filterType: 'bandpass',
      filterFreq: 1950,
      filterEndFreq: 420,
    });
    [0.86, 0.94, 1.02].forEach((d, idx) => {
      playOsc(ctx, {
        type: 'square',
        startFreq: 840 - idx * 140,
        endFreq: 300,
        duration: 0.045,
        delay: d,
        volume: 0.21,
        rampMode: 'step',
      });
    });
  });
}

/**
 * Short, punchy 8-bit landmine detonation ("tık-BOOM!") when an enemy piece
 * steps onto a hidden landmine.
 */
export function playMineExplosion(): void {
  runSfx('playMineExplosion', (ctx) => {
    // 0.00s: Tiny metal pressure-plate click
    playOsc(ctx, {
      type: 'square',
      startFreq: 1250,
      endFreq: 720,
      duration: 0.03,
      delay: 0,
      volume: 0.24,
      rampMode: 'step',
    });
    // 0.03s: Punchy 8-bit low boom + filtered smoke blast
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 175,
      endFreq: 36,
      duration: 0.28,
      delay: 0.03,
      volume: 0.36,
    });
    playNoiseBurst(ctx, {
      duration: 0.32,
      delay: 0.03,
      volume: 0.35,
      filterType: 'lowpass',
      filterFreq: 1450,
      filterEndFreq: 140,
    });
    playNoiseBurst(ctx, {
      duration: 0.2,
      delay: 0.08,
      volume: 0.22,
      filterType: 'bandpass',
      filterFreq: 950,
      filterEndFreq: 260,
    });
  });
}

/**
 * High, crystalline 8-bit freezing sound when locking an enemy piece in ice
 * for 1 turn via the Freeze Trap market item.
 */
export function playFreezeSound(): void {
  runSfx('playFreezeSound', (ctx) => {
    const crystals: Array<{ freq: number; delay: number; dur: number }> = [
      { freq: 1567.98, delay: 0.0, dur: 0.08 }, // G6
      { freq: 1975.53, delay: 0.06, dur: 0.09 }, // B6
      { freq: 2349.32, delay: 0.12, dur: 0.11 }, // D7
      { freq: 3135.96, delay: 0.19, dur: 0.18 }, // G7 frost shimmer
    ];
    crystals.forEach(({ freq, delay, dur }) => {
      playOsc(ctx, {
        type: 'triangle',
        startFreq: freq,
        endFreq: freq * 1.03,
        duration: dur,
        delay,
        volume: 0.24,
      });
      playOsc(ctx, {
        type: 'sine',
        startFreq: freq * 0.5,
        duration: dur,
        delay,
        volume: 0.18,
      });
    });
    // Crisp high frost crackle burst
    playNoiseBurst(ctx, {
      duration: 0.24,
      delay: 0.04,
      volume: 0.2,
      filterType: 'highpass',
      filterFreq: 4200,
      filterEndFreq: 6800,
    });
  });
}

/**
 * Classic retro 8-bit sonar "bip-bip!" sweep SFX when scanning an enemy piece
 * with the Spy / Radar market item.
 */
export function playRadarScan(): void {
  runSfx('playRadarScan', (ctx) => {
    // Ping 1 ("bip!")
    playOsc(ctx, {
      type: 'sine',
      startFreq: 1318.5,
      endFreq: 1396.9,
      duration: 0.09,
      delay: 0.0,
      volume: 0.3,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 1318.5,
      duration: 0.045,
      delay: 0.0,
      volume: 0.14,
      rampMode: 'step',
    });
    // Ping 2 ("bip!")
    playOsc(ctx, {
      type: 'sine',
      startFreq: 1567.98,
      endFreq: 1661.2,
      duration: 0.12,
      delay: 0.14,
      volume: 0.3,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 1567.98,
      duration: 0.05,
      delay: 0.14,
      volume: 0.14,
      rampMode: 'step',
    });
    // Soft sonar sweep echo tail
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 987.77,
      endFreq: 1479.98,
      duration: 0.16,
      delay: 0.28,
      volume: 0.16,
      rampMode: 'linear',
    });
  });
}

/**
 * Short retro 2-note descending "bı-bııııt / sad trombone" 8-bit fail SFX
 * when an enemy piece raids a bluff Decoy Gold Mine (+0 Coin).
 */
export function playDecoyFail(): void {
  runSfx('playDecoyFail', (ctx) => {
    // Light comedic puff of smoke as the fake mine vanishes
    playNoiseBurst(ctx, {
      duration: 0.14,
      delay: 0,
      volume: 0.16,
      filterType: 'bandpass',
      filterFreq: 1400,
      filterEndFreq: 520,
    });
    // Note 1: short "bı-" (D#4 -> slight droop)
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 311.13,
      endFreq: 295,
      duration: 0.13,
      delay: 0,
      volume: 0.28,
      rampMode: 'linear',
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 311.13,
      duration: 0.12,
      delay: 0,
      volume: 0.16,
    });
    // Note 2: descending "bııııt!" sad trombone slide (C#4 -> G3)
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: 277.18,
      endFreq: 196,
      duration: 0.36,
      delay: 0.14,
      volume: 0.3,
      rampMode: 'linear',
    });
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 138.59,
      endFreq: 98,
      duration: 0.36,
      delay: 0.14,
      volume: 0.24,
      rampMode: 'linear',
    });
  });
}

export function stopDrawLose(): void {
  const session = activeDrawLoseSession;
  if (!session) return;
  activeDrawLoseSession = null;

  const ctx = audioCtx;
  if (ctx) {
    try {
      const now = ctx.currentTime;
      session.bus.gain.cancelScheduledValues(now);
      session.bus.gain.setValueAtTime(0.0001, now);
    } catch {
      // Ignore Web Audio state errors
    }
  }

  for (const src of session.sources) {
    try {
      src.stop();
    } catch {
      // Already stopped
    }
  }
}

/**
 * Classic 8-bit arcade "Game Over / Lose" descending chromatic melody for Draw/Stalemate:
 * G4 -> F#4 -> F4 -> E4 (final note holds with retro vibrato + downward pitch-bend fade).
 * Respects mute state and can be cleanly stopped via `stopDrawLose()` on New Game / MENU.
 */
export function playDrawLose(): void {
  stopDrawLose();
  runSfx('playDrawLose', (ctx) => {
    const now = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1, now);
    bus.connect(ctx.destination);

    const sources: AudioScheduledSourceNode[] = [];
    const session: ActiveFreezeSession = { bus, sources };
    activeDrawLoseSession = session;

    // 4-note descending retro "vah-vah-vah-vaaaah" motif: G4 -> F#4 -> F4 -> E4
    const notes: ReadonlyArray<{
      freq: number;
      delay: number;
      duration: number;
      isFinal?: boolean;
    }> = [
      { freq: 392.0, delay: 0.0, duration: 0.22 }, // G4
      { freq: 369.99, delay: 0.25, duration: 0.22 }, // F#4
      { freq: 349.23, delay: 0.5, duration: 0.22 }, // F4
      { freq: 329.63, delay: 0.76, duration: 0.88, isFinal: true }, // E4 w/ vibrato + droop
    ];

    for (const n of notes) {
      const start = now + n.delay;
      const stop = start + n.duration;

      // Primary 8-bit square lead
      const lead = ctx.createOscillator();
      const leadGain = ctx.createGain();
      lead.type = 'square';
      lead.frequency.setValueAtTime(n.freq, start);

      // Warm sub-octave triangle backing
      const bass = ctx.createOscillator();
      const bassGain = ctx.createGain();
      bass.type = 'triangle';
      bass.frequency.setValueAtTime(n.freq * 0.5, start);

      if (n.isFinal) {
        // Gentle downward pitch-bend + retro vibrato LFO on the final sustained E4
        lead.frequency.linearRampToValueAtTime(n.freq * 0.91, stop);
        bass.frequency.linearRampToValueAtTime(n.freq * 0.455, stop);

        const lfo = ctx.createOscillator();
        const lfoDepth = ctx.createGain();
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(6.2, start);
        lfoDepth.gain.setValueAtTime(9.5, start);
        lfo.connect(lfoDepth);
        lfoDepth.connect(lead.frequency);
        lfo.start(start);
        lfo.stop(stop + 0.02);
        sources.push(lfo);

        leadGain.gain.setValueAtTime(0.24, start);
        leadGain.gain.exponentialRampToValueAtTime(0.0001, stop);
        bassGain.gain.setValueAtTime(0.2, start);
        bassGain.gain.exponentialRampToValueAtTime(0.0001, stop);
      } else {
        leadGain.gain.setValueAtTime(0.22, start);
        leadGain.gain.exponentialRampToValueAtTime(0.0001, stop);
        bassGain.gain.setValueAtTime(0.18, start);
        bassGain.gain.exponentialRampToValueAtTime(0.0001, stop);
      }

      lead.connect(leadGain);
      leadGain.connect(bus);
      bass.connect(bassGain);
      bassGain.connect(bus);

      lead.start(start);
      lead.stop(stop + 0.02);
      bass.start(start);
      bass.stop(stop + 0.02);
      sources.push(lead, bass);
    }

    // Clear session reference automatically once final note ends
    const lastOsc = sources[sources.length - 1];
    if (lastOsc) {
      lastOsc.onended = () => {
        if (activeDrawLoseSession === session) {
          activeDrawLoseSession = null;
        }
      };
    }
  });
}

/**
 * Bright, sportsmanlike 8-bit "Fair Play / Handshake" major arpeggio for Mutual Draw:
 * G4 -> C5 -> E5 -> G5 (with a warm C-major shimmer & gentle decay).
 * Respects mute state and is cleanly interruptible via `stopDrawLose()` on New Game / MENU.
 */
export function playMutualDraw(): void {
  stopDrawLose();
  runSfx('playMutualDraw', (ctx) => {
    const now = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1, now);
    bus.connect(ctx.destination);

    const sources: AudioScheduledSourceNode[] = [];
    const session: ActiveFreezeSession = { bus, sources };
    activeDrawLoseSession = session;

    // Uplifting major arpeggio: G4 -> C5 -> E5 -> G5
    const arp: ReadonlyArray<{ freq: number; delay: number; duration: number }> = [
      { freq: 392.0, delay: 0.0, duration: 0.14 }, // G4
      { freq: 523.25, delay: 0.11, duration: 0.14 }, // C5
      { freq: 659.25, delay: 0.22, duration: 0.15 }, // E5
      { freq: 783.99, delay: 0.34, duration: 0.56 }, // G5 warm resolve
    ];

    for (const note of arp) {
      const start = now + note.delay;
      const stop = start + note.duration;

      // Smooth warm triangle lead
      const tri = ctx.createOscillator();
      const triGain = ctx.createGain();
      tri.type = 'triangle';
      tri.frequency.setValueAtTime(note.freq, start);
      triGain.gain.setValueAtTime(0.28, start);
      triGain.gain.exponentialRampToValueAtTime(0.0001, stop);
      tri.connect(triGain);
      triGain.connect(bus);
      tri.start(start);
      tri.stop(stop + 0.02);
      sources.push(tri);

      // Gentle soft square shimmer for classic arcade sparkle
      const sq = ctx.createOscillator();
      const sqGain = ctx.createGain();
      sq.type = 'square';
      sq.frequency.setValueAtTime(note.freq, start);
      sqGain.gain.setValueAtTime(0.11, start);
      sqGain.gain.exponentialRampToValueAtTime(0.0001, stop);
      sq.connect(sqGain);
      sqGain.connect(bus);
      sq.start(start);
      sq.stop(stop + 0.02);
      sources.push(sq);
    }

    // Soft C5 + E5 warm chord sustain underneath the final G5
    const chordStart = now + 0.34;
    const chordStop = chordStart + 0.54;
    for (const chordFreq of [523.25, 659.25]) {
      const pad = ctx.createOscillator();
      const padGain = ctx.createGain();
      pad.type = 'triangle';
      pad.frequency.setValueAtTime(chordFreq, chordStart);
      padGain.gain.setValueAtTime(0.15, chordStart);
      padGain.gain.exponentialRampToValueAtTime(0.0001, chordStop);
      pad.connect(padGain);
      padGain.connect(bus);
      pad.start(chordStart);
      pad.stop(chordStop + 0.02);
      sources.push(pad);
    }

    const lastOsc = sources[sources.length - 1];
    if (lastOsc) {
      lastOsc.onended = () => {
        if (activeDrawLoseSession === session) {
          activeDrawLoseSession = null;
        }
      };
    }
  });
}

export function playDrawOffer(): void {
  runSfx('playDrawOffer', (ctx) => {
    // Crisp 2-note retro notification chime (E5 -> A5)
    playOsc(ctx, {
      type: 'triangle',
      startFreq: 659.25,
      duration: 0.08,
      delay: 0,
      volume: 0.28,
    });
    playOsc(ctx, {
      type: 'square',
      startFreq: 880,
      duration: 0.11,
      delay: 0.075,
      volume: 0.22,
    });
  });
}

export function playMenuClick(): void {
  runSfx('playMenuClick', (ctx) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: 784,
      endFreq: 988,
      duration: 0.055,
      delay: 0,
      volume: 0.24,
      rampMode: 'exp',
    });
  });
}

export function playMenuStart(): void {
  runSfx('playMenuStart', (ctx) => {
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 -> E5 -> G5 -> C6
    notes.forEach((freq, i) => {
      playOsc(ctx, {
        type: 'square',
        startFreq: freq,
        duration: i === notes.length - 1 ? 0.16 : 0.065,
        delay: i * 0.055,
        volume: 0.26,
      });
    });
  });
}

export const soundEngine = {
  unlock: unlockAudio,
  setMuted: setSoundMuted,
  isMuted: isSoundMuted,
  playTestSfx,
  playDrawOffer,
  playMutualDraw,
  playDrawLose,
  stopDrawLose,
  playMenuClick,
  playMenuStart,
  playMove,
  playCapture,
  playSniperLock,
  playBishopSniper,
  playCoin,
  playCoinInsert,
  playErrorBuzzer,
  playSwordSlash,
  playHeroicFanfare,
  playPawnSmoke,
  playPawnKatana,
  playBishopSneak,
  playKnightJump,
  playKnightWalk,
  playKnightEat,
  playRookSlide,
  playRookCrush,
  playQueenStep,
  playSnakeSlither,
  playQueenHiss,
  playQueenMedusa,
  playMineExplosion,
  playDecoyFail,
  playFreezeSound,
  playRadarScan,
  playEnPassant,
  playMineComplete,
  playMineRaid,
  playForkTaunt,
  playFreeze,
  stopFreeze,
  playShieldBreak,
  playBuy,
  playArmorPierce,
  playDoubleStep,
  playCheck,
  playBishopLaser,
  playCheckmate,
  playKingStep,
  playRookRoll,
  playPromoQueen,
  playPromoRook,
  playPromoKnight,
  playPromoBishop,
  playReject,
  playGameOver,
};

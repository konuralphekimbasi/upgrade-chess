/**
 * 8-Bit Atari / NES Web Audio API Sound Engine (zero external audio files).
 * Handles browser autoplay policy via unlockAudio() on first user gesture.
 */

interface ActiveFreezeSession {
  bus: GainNode;
  sources: AudioScheduledSourceNode[];
}

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let muted = false;
let activeFreezeSession: ActiveFreezeSession | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Generates and caches a 0.6s white-noise AudioBuffer for retro explosions,
 * sniper rifle cracks, and crystalline shield shatters.
 */
function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.6);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    // Quantized 8-bit style stepped noise
    data[i] = i % 2 === 0 ? Math.random() * 2 - 1 : data[i - 1] ?? 0;
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Must be called on the user's first pointer/click interaction to satisfy
 * browser autoplay policies cleanly.
 */
export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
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
      session.bus.gain.setValueAtTime(Math.max(0.0001, session.bus.gain.value), now);
      session.bus.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);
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
  muted = nextMuted;
  if (nextMuted) {
    stopFreeze();
  }
}

export function isSoundMuted(): boolean {
  return muted;
}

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
    volume = 0.08,
    rampMode = 'exp',
  } = options;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, start);
  if (endFreq !== undefined) {
    if (rampMode === 'step') {
      osc.frequency.setValueAtTime(endFreq, start + duration * 0.45);
    } else if (rampMode === 'linear') {
      osc.frequency.linearRampToValueAtTime(endFreq, start + duration);
    } else {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }
  }

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.006);
  gain.gain.setValueAtTime(volume * 0.85, start + Math.max(0.008, duration * 0.72));
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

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
    volume = 0.12,
    filterType = 'bandpass',
    filterFreq = 1200,
    filterEndFreq,
  } = options;
  const start = ctx.currentTime + delay;
  const source = ctx.createBufferSource();
  source.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, start);
  if (filterEndFreq !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, filterEndFreq),
      start + duration,
    );
  }

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  source.start(start);
  source.stop(start + duration + 0.02);
}

/** Normal piece move: short, punchy retro tick/step with rapid pitch drop. */
export function playMove(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  playOsc(ctx, {
    type: 'triangle',
    startFreq: 340,
    endFreq: 155,
    duration: 0.065,
    volume: 0.09,
  });
  playOsc(ctx, {
    type: 'square',
    startFreq: 220,
    endFreq: 120,
    duration: 0.04,
    volume: 0.035,
  });
}

/** Standard capture: two-stage explosion/hit (white noise burst + low sawtooth drop). */
export function playCapture(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  // Stage 1: gritty noise impact burst
  playNoiseBurst(ctx, {
    duration: 0.11,
    volume: 0.11,
    filterType: 'lowpass',
    filterFreq: 1800,
    filterEndFreq: 280,
  });
  // Stage 2: low-frequency sawtooth punch
  playOsc(ctx, {
    type: 'sawtooth',
    startFreq: 195,
    endFreq: 52,
    duration: 0.15,
    delay: 0.02,
    volume: 0.08,
  });
}

/** Subtle scope lock blip played as the Bishop locks crosshair onto target. */
export function playSniperLock(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  playOsc(ctx, {
    type: 'square',
    startFreq: 1180,
    endFreq: 1560,
    duration: 0.045,
    volume: 0.04,
    rampMode: 'step',
  });
  playOsc(ctx, {
    type: 'square',
    startFreq: 1760,
    duration: 0.035,
    delay: 0.08,
    volume: 0.035,
  });
}

/**
 * Bishop Sniper attack sound:
 * 1) Crisp mechanical bolt/scope click
 * 2) High-energy sharp sniper shot (white noise crack + steep pitch drop)
 */
export function playBishopSniper(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  // Mechanical trigger / bolt click
  playOsc(ctx, {
    type: 'square',
    startFreq: 2100,
    endFreq: 2700,
    duration: 0.022,
    delay: 0,
    volume: 0.06,
    rampMode: 'step',
  });
  playOsc(ctx, {
    type: 'square',
    startFreq: 1450,
    duration: 0.018,
    delay: 0.024,
    volume: 0.045,
  });

  // High-impact sniper crack (sharp high-pass noise burst)
  playNoiseBurst(ctx, {
    duration: 0.17,
    delay: 0.042,
    volume: 0.17,
    filterType: 'highpass',
    filterFreq: 1100,
    filterEndFreq: 240,
  });
  // Secondary low body boom
  playNoiseBurst(ctx, {
    duration: 0.19,
    delay: 0.045,
    volume: 0.12,
    filterType: 'lowpass',
    filterFreq: 750,
    filterEndFreq: 120,
  });
  // Razor-sharp descending laser/rifle pitch drop
  playOsc(ctx, {
    type: 'sawtooth',
    startFreq: 1480,
    endFreq: 85,
    duration: 0.16,
    delay: 0.042,
    volume: 0.095,
  });
}

/** Classic two-note bright arcade Coin pickup (B5 -> E6). */
export function playCoin(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  playOsc(ctx, {
    type: 'square',
    startFreq: 987.77, // B5
    duration: 0.07,
    delay: 0,
    volume: 0.065,
  });
  playOsc(ctx, {
    type: 'square',
    startFreq: 1318.51, // E6
    duration: 0.19,
    delay: 0.065,
    volume: 0.07,
  });
}

/** High-frequency crystalline energy/glass shatter for Shield Break. */
export function playShieldBreak(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  playNoiseBurst(ctx, {
    duration: 0.16,
    volume: 0.11,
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
      duration: 0.055,
      delay: i * 0.028,
      volume: 0.065,
    });
  });
}

/** Fast, upbeat 8-bit power-up arpeggio when buying an upgrade from the Market. */
export function playBuy(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 -> E5 -> G5 -> C6
  notes.forEach((freq, i) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: freq,
      duration: i === notes.length - 1 ? 0.13 : 0.055,
      delay: i * 0.05,
      volume: 0.065,
    });
  });
}

/** Piercing arcade slash when Armor Piercing destroys a Shielded piece. */
export function playArmorPierce(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  playNoiseBurst(ctx, {
    duration: 0.14,
    volume: 0.13,
    filterType: 'bandpass',
    filterFreq: 2200,
    filterEndFreq: 500,
  });
  playOsc(ctx, {
    type: 'sawtooth',
    startFreq: 240,
    endFreq: 1120,
    duration: 0.09,
    delay: 0,
    volume: 0.08,
  });
  playOsc(ctx, {
    type: 'square',
    startFreq: 1320,
    endFreq: 440,
    duration: 0.13,
    delay: 0.085,
    volume: 0.075,
  });
}

export function playDoubleStep(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  playOsc(ctx, { type: 'square', startFreq: 587.33, duration: 0.055, delay: 0, volume: 0.06 });
  playOsc(ctx, { type: 'square', startFreq: 880, duration: 0.055, delay: 0.055, volume: 0.06 });
  playOsc(ctx, { type: 'square', startFreq: 1174.66, duration: 0.11, delay: 0.11, volume: 0.065 });
}

/** Sharp 3-note 8-bit arcade danger alarm when King is put in Check. */
export function playCheck(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const alarm: Array<{ freq: number; delay: number; dur: number }> = [
    { freq: 880, delay: 0, dur: 0.075 }, // A5
    { freq: 698.46, delay: 0.085, dur: 0.075 }, // F5
    { freq: 987.77, delay: 0.17, dur: 0.12 }, // B5
  ];
  alarm.forEach(({ freq, delay, dur }) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: freq,
      endFreq: freq * 0.96,
      duration: dur,
      delay,
      volume: 0.075,
    });
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: freq * 0.5,
      duration: dur,
      delay,
      volume: 0.04,
    });
  });
}

/** Retro 8-bit "piuvvv / bzzzz!" diagonal laser beam SFX for Bishop Check. */
export function playBishopLaser(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  // High-velocity laser "piuvvv!" sawtooth sweep
  playOsc(ctx, {
    type: 'sawtooth',
    startFreq: 2450,
    endFreq: 380,
    duration: 0.24,
    delay: 0,
    volume: 0.085,
  });
  // Secondary neon energy buzz ("bzzzz!")
  playOsc(ctx, {
    type: 'square',
    startFreq: 1320,
    endFreq: 520,
    duration: 0.32,
    delay: 0.05,
    volume: 0.055,
  });
  // Crisp high-pass impact sizzle on King square
  playNoiseBurst(ctx, {
    duration: 0.22,
    delay: 0.11,
    volume: 0.08,
    filterType: 'bandpass',
    filterFreq: 2800,
    filterEndFreq: 1100,
  });
}

export function playReject(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  playOsc(ctx, { type: 'square', startFreq: 155, duration: 0.075, delay: 0, volume: 0.075 });
  playOsc(ctx, { type: 'square', startFreq: 110, duration: 0.11, delay: 0.08, volume: 0.075 });
}

/**
 * Epic 8-Bit Checkmate Audio:
 *  1) 0.00s–0.42s: Heavy stepped retro "BOOM!" explosion (low sawtooth + white noise)
 *  2) 0.35s–1.35s: Classic 8-bit chiptune victory fanfare (C5 -> E5 -> G5 -> C6 + grand finale)
 */
export function playCheckmate(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  // Stage 1: Heavy retro arcade BOOM!
  playNoiseBurst(ctx, {
    duration: 0.44,
    delay: 0,
    volume: 0.18,
    filterType: 'lowpass',
    filterFreq: 1650,
    filterEndFreq: 95,
  });
  playNoiseBurst(ctx, {
    duration: 0.28,
    delay: 0.05,
    volume: 0.12,
    filterType: 'bandpass',
    filterFreq: 880,
    filterEndFreq: 160,
  });
  playOsc(ctx, {
    type: 'sawtooth',
    startFreq: 175,
    endFreq: 32,
    duration: 0.42,
    delay: 0,
    volume: 0.12,
  });
  playOsc(ctx, {
    type: 'square',
    startFreq: 110,
    endFreq: 28,
    duration: 0.34,
    delay: 0.04,
    volume: 0.08,
  });

  // Stage 2: Chiptune Victory Fanfare (~0.35s after explosion)
  const melody: Array<{ freq: number; delay: number; dur: number }> = [
    { freq: 523.25, delay: 0.36, dur: 0.095 }, // C5
    { freq: 659.25, delay: 0.46, dur: 0.095 }, // E5
    { freq: 783.99, delay: 0.56, dur: 0.095 }, // G5
    { freq: 1046.5, delay: 0.67, dur: 0.18 }, // C6
    { freq: 783.99, delay: 0.87, dur: 0.1 }, // G5
    { freq: 1046.5, delay: 0.99, dur: 0.42 }, // C6 (grand finale!)
  ];

  melody.forEach(({ freq, delay, dur }) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: freq,
      duration: dur,
      delay,
      volume: 0.08,
    });
    playOsc(ctx, {
      type: 'triangle',
      startFreq: freq * 0.5,
      duration: dur,
      delay,
      volume: 0.075,
    });
  });
}

/** Short, punchy, funny 8-bit cartoon footstep ("tık-tık") for King castling walk. */
export function playKingStep(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  // Low funny footstep thump
  playOsc(ctx, {
    type: 'triangle',
    startFreq: 250,
    endFreq: 105,
    duration: 0.075,
    delay: 0,
    volume: 0.1,
  });
  // Crisp cartoon heel-toe "tık"
  playOsc(ctx, {
    type: 'square',
    startFreq: 540,
    endFreq: 290,
    duration: 0.042,
    delay: 0.02,
    volume: 0.045,
    rampMode: 'step',
  });
}

/**
 * Retro 8-bit wheeled Rook rolling sound:
 * - Mechanical wheel deploy + rising/hum rolling motor buzz (~380ms)
 * - Crisp mechanical "klik!" brake stop at the end
 */
export function playRookRoll(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  // Rising/rolling wheel motor whir (triangle + quiet square)
  playOsc(ctx, {
    type: 'triangle',
    startFreq: 135,
    endFreq: 260,
    duration: 0.36,
    delay: 0,
    volume: 0.085,
    rampMode: 'linear',
  });
  playOsc(ctx, {
    type: 'square',
    startFreq: 110,
    endFreq: 195,
    duration: 0.34,
    delay: 0.02,
    volume: 0.032,
    rampMode: 'linear',
  });
  // Friction rumble while rolling across the squares
  playNoiseBurst(ctx, {
    duration: 0.36,
    delay: 0.01,
    volume: 0.06,
    filterType: 'bandpass',
    filterFreq: 700,
    filterEndFreq: 1200,
  });

  // Crisp mechanical brake "klik!" when Rook stops at target square
  playOsc(ctx, {
    type: 'square',
    startFreq: 980,
    endFreq: 420,
    duration: 0.055,
    delay: 0.37,
    volume: 0.075,
    rampMode: 'step',
  });
  playOsc(ctx, {
    type: 'triangle',
    startFreq: 310,
    endFreq: 140,
    duration: 0.065,
    delay: 0.38,
    volume: 0.08,
  });
}

export function playGameOver(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const fanfare = [523.25, 659.25, 783.99, 1046.5];
  fanfare.forEach((freq, i) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: freq,
      duration: i === fanfare.length - 1 ? 0.32 : 0.11,
      delay: i * 0.11,
      volume: 0.075,
    });
  });
}

/** Celebratory rising 8-bit combo fanfare for En Passant (+2 COIN)! */
export function playEnPassant(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.51]; // C5 -> E5 -> G5 -> C6 -> E6
  fanfare.forEach((freq, i) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: freq,
      duration: i === fanfare.length - 1 ? 0.22 : 0.06,
      delay: i * 0.052,
      volume: 0.075,
    });
    playOsc(ctx, {
      type: 'triangle',
      startFreq: freq * 0.5,
      duration: i === fanfare.length - 1 ? 0.22 : 0.06,
      delay: i * 0.052,
      volume: 0.06,
    });
  });
}

/** Celebratory 8-bit vault completion fanfare (+4 COIN & Mine Complete!). */
export function playMineComplete(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const notes = [659.25, 783.99, 987.77, 1318.51, 1567.98]; // E5 -> G5 -> B5 -> E6 -> G6
  notes.forEach((freq, i) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: freq,
      duration: i === notes.length - 1 ? 0.24 : 0.06,
      delay: i * 0.055,
      volume: 0.075,
    });
  });
}

/** Dramatic smash + stolen gold loot chime when raiding an enemy Gold Mine. */
export function playMineRaid(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  playNoiseBurst(ctx, {
    duration: 0.12,
    volume: 0.12,
    filterType: 'lowpass',
    filterFreq: 1600,
    filterEndFreq: 260,
  });
  playOsc(ctx, {
    type: 'sawtooth',
    startFreq: 210,
    endFreq: 65,
    duration: 0.13,
    volume: 0.085,
  });
  // Rapid stolen coin jingle
  playOsc(ctx, { type: 'square', startFreq: 987.77, duration: 0.055, delay: 0.09, volume: 0.065 });
  playOsc(ctx, { type: 'square', startFreq: 1174.66, duration: 0.055, delay: 0.145, volume: 0.065 });
  playOsc(ctx, { type: 'square', startFreq: 1567.98, duration: 0.15, delay: 0.2, volume: 0.07 });
}

/** Playful, cheeky 8-bit arcade taunt horn / fanfare for Knight "FORK!!!" */
export function playForkTaunt(): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  // Classic mischievous arcade brass/taunt riff: high-low-high-HIGH!
  const riff: Array<{ freq: number; delay: number; dur: number }> = [
    { freq: 783.99, delay: 0, dur: 0.065 }, // G5
    { freq: 587.33, delay: 0.07, dur: 0.065 }, // D5
    { freq: 783.99, delay: 0.14, dur: 0.07 }, // G5
    { freq: 1046.5, delay: 0.22, dur: 0.09 }, // C6
    { freq: 987.77, delay: 0.32, dur: 0.07 }, // B5
    { freq: 1174.66, delay: 0.4, dur: 0.24 }, // D6!
  ];

  riff.forEach(({ freq, delay, dur }) => {
    playOsc(ctx, {
      type: 'square',
      startFreq: freq,
      duration: dur,
      delay,
      volume: 0.075,
    });
    playOsc(ctx, {
      type: 'sawtooth',
      startFreq: freq * 0.5,
      duration: dur,
      delay,
      volume: 0.045,
    });
  });
}

/**
 * 3-Stage 2.4s Synchronized Retro Ice Freeze + Teeth Chattering + Thaw SFX:
 *  1) 0.0s–0.6s: Rising crystalline 8-bit ice arpeggio + frost white-noise sweep
 *  2) 0.6s–1.8s: Rhythmic retro cartoon/atari teeth chattering (~78–88ms bursts, 1450–2180Hz)
 *  3) 1.8s–2.4s: Two slowing final clicks + soft descending 8-bit thaw sweep
 * Cancels any active previous freeze session cleanly to prevent overlap or buzz.
 */
export function playFreeze(): void {
  stopFreeze();
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const baseTime = ctx.currentTime;
  const bus = ctx.createGain();
  bus.gain.setValueAtTime(1, baseTime);
  bus.connect(ctx.destination);

  const sources: AudioScheduledSourceNode[] = [];
  const session: ActiveFreezeSession = { bus, sources };
  activeFreezeSession = session;

  const scheduleOsc = (
    type: OscillatorType,
    startFreq: number,
    endFreq: number | undefined,
    delay: number,
    duration: number,
    volume: number,
  ) => {
    const start = baseTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, start);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.004, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(bus);
    osc.start(start);
    osc.stop(start + duration + 0.015);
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
    const start = baseTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(startFreq, start);
    if (endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(80, endFreq), start + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + Math.min(0.005, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    src.start(start);
    src.stop(start + duration + 0.015);
    sources.push(src);
  };

  // -------------------------------------------------------------------------
  // STAGE 1 (0.0s – 0.6s): Bottom-to-Top Crystalline Freeze
  // -------------------------------------------------------------------------
  scheduleNoise(0.0, 0.56, 0.065, 'highpass', 5400, 2200);
  const freezeArp = [1318.51, 1760.0, 2217.46, 2637.02]; // E6 -> A6 -> C#7 -> E7
  freezeArp.forEach((freq, i) => {
    const delay = i * 0.125;
    scheduleOsc('triangle', freq, freq * 1.04, delay, 0.12, 0.06);
    scheduleOsc('sine', freq * 1.5, freq * 1.48, delay + 0.015, 0.095, 0.032);
  });

  // -------------------------------------------------------------------------
  // STAGE 2 (0.6s – 1.8s): Retro Cartoon / Atari Teeth Chattering ("tık-tık-tık")
  // -------------------------------------------------------------------------
  let t = 0.6;
  let clickIdx = 0;
  while (t < 1.76) {
    // Organic frequency jitter (1450–2180 Hz) so chatter feels alive, never robotic
    const jitterFreq = 1480 + Math.random() * 680;
    const clickDur = 0.017 + Math.random() * 0.007; // 17–24ms sharp teeth tap
    const accent = clickIdx % 2 === 0 ? 1.0 : 0.78;

    // Primary crisp percussive teeth click (square + triangle pair)
    scheduleOsc('square', jitterFreq, jitterFreq * 0.62, t, clickDur, 0.055 * accent);
    scheduleOsc('triangle', jitterFreq * 1.18, jitterFreq * 0.75, t, clickDur, 0.045 * accent);
    // Tiny crisp transient click snap
    scheduleNoise(t, 0.012, 0.038 * accent, 'bandpass', Math.min(3400, jitterFreq * 1.35));

    // Next teeth tap in 75–88ms
    t += 0.075 + Math.random() * 0.013;
    clickIdx += 1;
  }

  // -------------------------------------------------------------------------
  // STAGE 3 (1.8s – 2.4s): Slowing Final Clicks + Soft 8-Bit Thaw Melt
  // -------------------------------------------------------------------------
  scheduleOsc('square', 1360, 920, 1.84, 0.022, 0.038);
  scheduleOsc('triangle', 1180, 780, 1.97, 0.024, 0.028);

  // Soft descending thaw sweep as the ice melts away
  scheduleOsc('triangle', 1174.66, 440, 1.94, 0.42, 0.05);
  scheduleOsc('sine', 1567.98, 587.33, 1.98, 0.36, 0.03);
}

export const soundEngine = {
  unlock: unlockAudio,
  setMuted: setSoundMuted,
  isMuted: isSoundMuted,
  playMove,
  playCapture,
  playSniperLock,
  playBishopSniper,
  playCoin,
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
  playReject,
  playGameOver,
};

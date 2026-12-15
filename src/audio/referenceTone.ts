/**
 * Warm, click-free reference tone synthesizer for string tuning.
 * Fundamental triangle + 2nd/3rd sine harmonics -> lowpass -> ADSR gain.
 */

const ATTACK_S = 0.025;
const DECAY_S = 0.08;
const RELEASE_S = 0.12;
const PEAK_GAIN = 0.24;
const SUSTAIN_GAIN = 0.17;
const MIN_GAIN = 0.0001;
const STOP_MARGIN_MS = 30;

interface ActiveVoice {
  oscillators: OscillatorNode[];
  harmonicGains: GainNode[];
  filter: BiquadFilterNode;
  envelope: GainNode;
  stopTimer: ReturnType<typeof setTimeout> | null;
}

export class ReferenceToneGenerator {
  private context: AudioContext | null = null;
  private ownsContext = false;
  private voice: ActiveVoice | null = null;
  private playing = false;
  private disposed = false;

  private async ensureContext(sharedContext?: AudioContext): Promise<AudioContext> {
    if (sharedContext) {
      if (this.context !== sharedContext) {
        this.context = sharedContext;
        this.ownsContext = false;
      }
    } else if (!this.context || this.context.state === 'closed') {
      this.context = new AudioContext();
      this.ownsContext = true;
    }
    const ctx = this.context;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Resume may reject without a user gesture; tone will simply stay silent.
      }
    }
    return ctx;
  }

  async start(frequency: number, sharedContext?: AudioContext): Promise<void> {
    if (this.disposed) return;
    if (!Number.isFinite(frequency) || frequency <= 0) return;

    // Smoothly release any currently playing voice before starting the new one.
    if (this.voice) {
      this.releaseVoice();
    }

    const ctx = await this.ensureContext(sharedContext);
    if (this.disposed) return;

    const now = ctx.currentTime;

    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(MIN_GAIN, now);
    envelope.gain.exponentialRampToValueAtTime(PEAK_GAIN, now + ATTACK_S);
    envelope.gain.exponentialRampToValueAtTime(
      SUSTAIN_GAIN,
      now + ATTACK_S + DECAY_S,
    );
    envelope.connect(ctx.destination);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(
      Math.min(2600, Math.max(700, frequency * 6)),
      now,
    );
    filter.Q.setValueAtTime(0.7, now);
    filter.connect(envelope);

    const partials: Array<{ type: OscillatorType; gain: number; mult: number }> = [
      { type: 'triangle', gain: 0.72, mult: 1 },
      { type: 'sine', gain: 0.18, mult: 2 },
      { type: 'sine', gain: 0.06, mult: 3 },
    ];

    const oscillators: OscillatorNode[] = [];
    const harmonicGains: GainNode[] = [];

    for (const partial of partials) {
      const osc = ctx.createOscillator();
      osc.type = partial.type;
      osc.frequency.setValueAtTime(frequency * partial.mult, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(partial.gain, now);

      osc.connect(gain);
      gain.connect(filter);
      osc.start(now);

      oscillators.push(osc);
      harmonicGains.push(gain);
    }

    this.voice = { oscillators, harmonicGains, filter, envelope, stopTimer: null };
    this.playing = true;
  }

  private releaseVoice(): void {
    const voice = this.voice;
    this.voice = null;
    this.playing = false;
    if (!voice) return;

    const ctx = this.context;
    if (!ctx || ctx.state === 'closed') {
      this.disconnectVoice(voice);
      return;
    }

    const now = ctx.currentTime;
    const env = voice.envelope.gain;

    try {
      env.cancelScheduledValues(now);
      if (typeof env.cancelAndHoldAtTime === 'function') {
        env.cancelAndHoldAtTime(now);
      } else {
        env.setValueAtTime(Math.max(MIN_GAIN, env.value), now);
      }
      env.exponentialRampToValueAtTime(MIN_GAIN, now + RELEASE_S);
    } catch {
      // Fall back to immediate disconnect below.
      this.disconnectVoice(voice);
      return;
    }

    const stopAt = now + RELEASE_S;
    for (const osc of voice.oscillators) {
      try {
        osc.stop(stopAt);
      } catch {
        // Oscillator may already be stopped.
      }
    }

    voice.stopTimer = setTimeout(() => {
      voice.stopTimer = null;
      this.disconnectVoice(voice);
    }, Math.ceil(RELEASE_S * 1000) + STOP_MARGIN_MS);
  }

  private disconnectVoice(voice: ActiveVoice): void {
    for (const osc of voice.oscillators) {
      try {
        osc.stop();
      } catch {
        // Already stopped.
      }
      try {
        osc.disconnect();
      } catch {
        // Ignore disconnection errors.
      }
    }
    for (const gain of voice.harmonicGains) {
      try {
        gain.disconnect();
      } catch {
        // Ignore disconnection errors.
      }
    }
    try {
      voice.filter.disconnect();
    } catch {
      // Ignore disconnection errors.
    }
    try {
      voice.envelope.disconnect();
    } catch {
      // Ignore disconnection errors.
    }
  }

  stop(): void {
    if (!this.voice) {
      this.playing = false;
      return;
    }
    this.releaseVoice();
  }

  isPlaying(): boolean {
    return this.playing;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseVoice();
    if (this.ownsContext && this.context) {
      const ctx = this.context;
      setTimeout(() => {
        if (ctx.state !== 'closed') {
          void ctx.close().catch(() => undefined);
        }
      }, Math.ceil(RELEASE_S * 1000) + STOP_MARGIN_MS);
    }
    if (this.ownsContext) {
      this.context = null;
      this.ownsContext = false;
    }
  }
}

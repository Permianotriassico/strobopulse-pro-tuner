import type {
  AudioCaptureBackend,
  AudioDeviceOption,
  DebugToneConfig,
  MicrophoneErrorDetail,
  MobileEnvironmentInfo,
  PitchDetectionResult,
  PitchReading,
  TunerEngineDiagnostics,
  TunerSettings,
} from '../../shared/types';
import { EMPTY_PITCH_READING } from '../../shared/types';
import { detectPitchYin } from '../dsp/yin';
import { PitchStabilizer } from '../dsp/pitchStabilizer';
import {
  INSTRUMENT_PRESETS,
  resolveEffectiveWindowSize,
} from '../dsp/musicTheory';
import {
  buildRawAudioConstraints,
  classifyMicrophoneError,
  detectMobileEnvironment,
} from './mobileSupport';

export interface TunerEngineCallbacks {
  onReading: (reading: PitchReading) => void;
  onDiagnostics: (diagnostics: TunerEngineDiagnostics) => void;
  onError: (message: string) => void;
  onErrorDetail?: (detail: MicrophoneErrorDetail) => void;
  onDevicesUnlocked?: () => void;
}

const TAU = Math.PI * 2;
const HIGH_PASS_HZ = 25;
const FILTER_Q = 0.707;
const WORKLET_HOP = 512;

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function scheduleFrame(callback: () => void): number {
  if (typeof requestAnimationFrame === 'function') {
    return requestAnimationFrame(() => callback());
  }
  return setTimeout(callback, 16) as unknown as number;
}

function cancelFrame(id: number): void {
  if (typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(id);
  } else {
    clearTimeout(id);
  }
}

export async function enumerateAudioInputs(): Promise<AudioDeviceOption[]> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== 'function'
  ) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device.kind === 'audioinput')
      .map((device, index) => ({
        deviceId: device.deviceId || `input-${index}`,
        label: device.label && device.label.trim().length > 0
          ? device.label
          : `Input ${index + 1}`,
        groupId: device.groupId || '',
      }));
  } catch {
    return [];
  }
}

export class TunerEngine {
  private readonly callbacks: TunerEngineCallbacks;
  private audioContext: AudioContext | null = null;
  private ownsContext = false;
  private running = false;
  private settings: TunerSettings | null = null;
  private debugTone: DebugToneConfig | null = null;
  private visibilityListenerAttached = false;

  private readonly stabilizer = new PitchStabilizer();
  private backend: AudioCaptureBackend = 'idle';

  private debugRafId: number | null = null;
  private debugPhase = 0;
  private monitorOsc: OscillatorNode | null = null;
  private monitorGain: GainNode | null = null;

  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private highPassFilter: BiquadFilterNode | null = null;
  private lowPassFilter: BiquadFilterNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private analyserBuffer: Float32Array<ArrayBuffer> | null = null;
  private analyserRafId: number | null = null;
  private muteGain: GainNode | null = null;

  constructor(callbacks: TunerEngineCallbacks) {
    this.callbacks = callbacks;
  }

  getAudioContext(): AudioContext | null {
    return this.audioContext;
  }

  private getSettings(): TunerSettings {
    if (!this.settings) {
      throw new Error('TunerEngine has not been started');
    }
    return this.settings;
  }

  private effectiveWindowSize(): 4096 | 8192 {
    const settings = this.getSettings();
    return resolveEffectiveWindowSize(settings.mode, settings.windowSizeMode);
  }

  private emitDiagnostics(): void {
    const preset = this.settings ? INSTRUMENT_PRESETS[this.settings.mode] : null;
    this.callbacks.onDiagnostics({
      sampleRate: this.audioContext?.sampleRate ?? 48000,
      effectiveWindowSize: this.settings
        ? resolveEffectiveWindowSize(
            this.settings.mode,
            this.settings.windowSizeMode,
          )
        : 4096,
      highPassHz: HIGH_PASS_HZ,
      lowPassHz: preset ? preset.lowPassHz : 1400,
      backend: this.backend,
      wakeLockActive: false,
    });
  }

  private fail(error: unknown): Error {
    const err = error instanceof Error ? error : new Error(String(error));
    const alreadyReported = Boolean(
      (err as Error & { __tunerErrorDetailReported?: boolean })
        .__tunerErrorDetailReported,
    );
    if (!alreadyReported) {
      this.callbacks.onError(err.message);
    }
    return err;
  }

  private emitErrorDetail(
    error: unknown,
    env: MobileEnvironmentInfo = detectMobileEnvironment(),
  ): Error {
    const detail = classifyMicrophoneError(error, env);
    this.callbacks.onErrorDetail?.(detail);
    this.callbacks.onError(detail.message);
    const err = new Error(detail.message) as Error & {
      __tunerErrorDetailReported?: boolean;
    };
    err.__tunerErrorDetailReported = true;
    return err;
  }

  private getAudioContextCtor(): typeof AudioContext | undefined {
    return typeof AudioContext !== 'undefined'
      ? AudioContext
      : (globalThis as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
  }

  private primeAudioContextSync(): void {
    try {
      if (!this.audioContext || this.audioContext.state === 'closed') {
        const Ctor = this.getAudioContextCtor();
        if (!Ctor) return;
        this.audioContext = new Ctor();
        this.ownsContext = true;
      }
      if (this.audioContext.state === 'suspended') {
        void this.audioContext.resume().catch(() => {
          // Resume may require a user gesture; retried on visibilitychange.
        });
      }
    } catch {
      // Actual failures are surfaced by ensureAudioContext().
    }
  }

  private async ensureAudioContext(): Promise<void> {
    if (!this.audioContext || this.audioContext.state === 'closed') {
      const Ctor = this.getAudioContextCtor();
      if (!Ctor) {
        if (this.debugTone?.enabled) {
          this.audioContext = null;
          return;
        }
        throw new Error('Web Audio API is not available in this browser');
      }
      this.audioContext = new Ctor();
      this.ownsContext = true;
    }
    if (this.audioContext.state === 'suspended') {
      try {
        await this.audioContext.resume();
      } catch {
        // Resume can reject without a user gesture; audio stays suspended.
      }
    }
  }

  private readonly handleVisibilityChange = (): void => {
    if (!this.running) return;
    const ctx = this.audioContext;
    if (!ctx || ctx.state !== 'suspended') return;
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      return;
    }
    void ctx.resume().catch(() => {
      // Ignore resume failures on visibility restore.
    });
  };

  private addVisibilityListener(): void {
    if (this.visibilityListenerAttached) return;
    if (typeof document === 'undefined') return;
    if (typeof document.addEventListener !== 'function') return;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityListenerAttached = true;
  }

  private removeVisibilityListener(): void {
    if (!this.visibilityListenerAttached) return;
    this.visibilityListenerAttached = false;
    if (typeof document === 'undefined') return;
    if (typeof document.removeEventListener !== 'function') return;
    document.removeEventListener(
      'visibilitychange',
      this.handleVisibilityChange,
    );
  }

  async start(
    settings: TunerSettings,
    debugTone: DebugToneConfig,
  ): Promise<void> {
    // iOS Safari requires the AudioContext to be created/resumed synchronously
    // within the user gesture before any await.
    this.primeAudioContextSync();

    if (this.running) {
      await this.stop();
    }
    this.settings = settings;
    this.debugTone = debugTone;
    this.running = true;
    this.addVisibilityListener();

    try {
      await this.ensureAudioContext();
      if (!this.running) return;

      if (this.debugTone.enabled) {
        this.stabilizer.reset();
        this.debugPhase = 0;
        this.backend = 'debug-injector';
        this.startDebugLoop();
        this.syncMonitor();
        this.emitDiagnostics();
      } else {
        await this.startLivePipeline();
      }
    } catch (error) {
      this.running = false;
      this.removeVisibilityListener();
      this.stopLivePipeline();
      this.stopDebugLoop();
      this.stopMonitor();
      this.backend = 'idle';
      this.stabilizer.reset();
      this.emitDiagnostics();
      throw this.fail(error);
    }
  }

  async updateSettings(settings: TunerSettings): Promise<void> {
    const previous = this.settings;
    this.settings = settings;
    if (!this.running) {
      this.emitDiagnostics();
      return;
    }
    const debug = this.debugTone;

    if (
      !debug?.enabled &&
      previous &&
      previous.selectedDeviceId !== settings.selectedDeviceId
    ) {
      try {
        await this.startLivePipeline();
      } catch (error) {
        this.fail(error);
      }
      return;
    }

    this.applyFrameConfig();
    this.emitDiagnostics();
  }

  async updateDebugTone(debugTone: DebugToneConfig): Promise<void> {
    const previous = this.debugTone;
    this.debugTone = debugTone;
    if (!this.running) return;

    const wasEnabled = previous?.enabled ?? false;
    if (debugTone.enabled && !wasEnabled) {
      this.stopLivePipeline();
      this.backend = 'debug-injector';
      this.stabilizer.reset();
      this.debugPhase = 0;
      this.startDebugLoop();
      this.syncMonitor();
      this.emitDiagnostics();
      return;
    }

    if (!debugTone.enabled && wasEnabled) {
      this.stopDebugLoop();
      this.stopMonitor();
      this.backend = 'idle';
      this.stabilizer.reset();
      try {
        await this.startLivePipeline();
      } catch (error) {
        throw this.fail(error);
      }
      return;
    }

    if (debugTone.enabled) {
      this.syncMonitor();
    }
  }

  private applyFrameConfig(): void {
    const settings = this.getSettings();
    const preset = INSTRUMENT_PRESETS[settings.mode];
    const windowSize = this.effectiveWindowSize();

    if (this.lowPassFilter) {
      try {
        this.lowPassFilter.frequency.setValueAtTime(
          preset.lowPassHz,
          this.audioContext?.currentTime ?? 0,
        );
      } catch {
        // Ignore filter parameter errors after disconnect.
      }
    }
    if (this.workletNode) {
      this.workletNode.port.postMessage({
        type: 'config',
        windowSize,
        hopSize: WORKLET_HOP,
      });
    }
    if (this.analyserNode) {
      this.analyserNode.fftSize = windowSize;
    }
    this.analyserBuffer = null;
  }

  private analyzeBuffer(buffer: Float32Array, sampleRate: number): void {
    const settings = this.settings;
    if (!settings) return;
    const preset = INSTRUMENT_PRESETS[settings.mode];
    const detection: PitchDetectionResult = detectPitchYin(buffer, {
      sampleRate,
      threshold: settings.yinThreshold,
      minFrequency: preset.minHz,
      maxFrequency: preset.maxHz,
    });
    const { reading, justLocked } = this.stabilizer.process(
      detection,
      settings,
      nowMs(),
    );
    this.callbacks.onReading(reading);
    if (justLocked && settings.lockChimeEnabled) {
      this.playChime();
    }
  }

  private startDebugLoop(): void {
    if (this.debugRafId !== null) return;
    this.debugRafId = scheduleFrame(this.debugTick);
  }

  private stopDebugLoop(): void {
    if (this.debugRafId !== null) {
      cancelFrame(this.debugRafId);
      this.debugRafId = null;
    }
  }

  private debugTick = (): void => {
    if (!this.running || !this.debugTone?.enabled) {
      this.debugRafId = null;
      return;
    }
    this.debugRafId = scheduleFrame(this.debugTick);

    const settings = this.settings;
    const debug = this.debugTone;
    if (!settings || !debug) return;

    const sampleRate = this.audioContext?.sampleRate ?? 48000;
    const size = resolveEffectiveWindowSize(
      settings.mode,
      settings.windowSizeMode,
    );
    const frequency =
      debug.frequency * Math.pow(2, debug.detuneCents / 1200);
    const omega = (TAU * frequency) / sampleRate;
    const buffer = new Float32Array(size);
    let phase = this.debugPhase;

    for (let i = 0; i < size; i++) {
      if (debug.waveform === 'plucked') {
        buffer[i] =
          debug.gain *
          (0.55 * Math.sin(phase) +
            0.3 * Math.sin(2 * phase) +
            0.15 * Math.sin(3 * phase));
      } else {
        buffer[i] = debug.gain * Math.sin(phase);
      }
      phase += omega;
      if (phase >= TAU) phase -= TAU;
    }
    this.debugPhase = phase;

    this.syncMonitor();
    this.analyzeBuffer(buffer, sampleRate);
  };

  private syncMonitor(): void {
    const ctx = this.audioContext;
    const debug = this.debugTone;
    const shouldPlay =
      this.running &&
      !!debug &&
      debug.enabled &&
      debug.audible &&
      !!ctx &&
      ctx.state === 'running';

    if (!shouldPlay) {
      this.stopMonitor();
      return;
    }
    if (!ctx || !debug) return;

    const frequency =
      debug.frequency * Math.pow(2, debug.detuneCents / 1200);
    const oscType: OscillatorType =
      debug.waveform === 'plucked' ? 'triangle' : 'sine';

    if (!this.monitorOsc || !this.monitorGain) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = oscType;
      osc.frequency.setValueAtTime(frequency, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      this.monitorOsc = osc;
      this.monitorGain = gain;
    } else {
      try {
        if (this.monitorOsc.type !== oscType) this.monitorOsc.type = oscType;
        this.monitorOsc.frequency.setTargetAtTime(
          frequency,
          ctx.currentTime,
          0.01,
        );
      } catch {
        // Ignore parameter update failures.
      }
    }
  }

  private stopMonitor(): void {
    const osc = this.monitorOsc;
    const gain = this.monitorGain;
    this.monitorOsc = null;
    this.monitorGain = null;
    if (osc) {
      try {
        osc.stop();
      } catch {
        // Already stopped.
      }
      try {
        osc.disconnect();
      } catch {
        // Ignore.
      }
    }
    if (gain) {
      try {
        gain.disconnect();
      } catch {
        // Ignore.
      }
    }
  }

  private async startLivePipeline(): Promise<void> {
    const ctx = this.audioContext;
    if (!ctx) {
      throw new Error('Web Audio API is not available in this browser');
    }

    const env = detectMobileEnvironment();
    if (
      !env.isSecureContext ||
      env.protocol === 'file:' ||
      env.protocol === 'content:' ||
      !env.hasMediaDevices
    ) {
      throw this.emitErrorDetail(
        new Error('Microphone access is unavailable in this environment'),
        env,
      );
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      throw this.emitErrorDetail(
        new Error('Microphone access is not available in this browser'),
        env,
      );
    }

    this.stopLivePipeline();

    const settings = this.getSettings();
    const deviceId = settings.selectedDeviceId;
    const hasExplicitDevice = Boolean(deviceId && deviceId !== 'default');

    const isErrorNamed = (error: unknown, names: string[]): boolean => {
      if (!error || typeof error !== 'object') return false;
      const name = (error as { name?: unknown }).name;
      return typeof name === 'string' && names.includes(name);
    };

    let stream: MediaStream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia(
          buildRawAudioConstraints(deviceId),
        );
      } catch (firstError) {
        if (
          hasExplicitDevice &&
          isErrorNamed(firstError, ['OverconstrainedError', 'NotFoundError'])
        ) {
          try {
            stream = await navigator.mediaDevices.getUserMedia(
              buildRawAudioConstraints('default'),
            );
          } catch (secondError) {
            if (isErrorNamed(secondError, ['OverconstrainedError'])) {
              stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: false,
              });
            } else {
              throw secondError;
            }
          }
        } else {
          throw firstError;
        }
      }
    } catch (error) {
      throw this.emitErrorDetail(error, env);
    }

    this.callbacks.onDevicesUnlocked?.();

    if (!this.running) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this.stream = stream;

    try {
      const source = ctx.createMediaStreamSource(stream);

      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.setValueAtTime(HIGH_PASS_HZ, ctx.currentTime);
      highPass.Q.setValueAtTime(FILTER_Q, ctx.currentTime);

      const preset = INSTRUMENT_PRESETS[settings.mode];
      const lowPass = ctx.createBiquadFilter();
      lowPass.type = 'lowpass';
      lowPass.frequency.setValueAtTime(preset.lowPassHz, ctx.currentTime);
      lowPass.Q.setValueAtTime(FILTER_Q, ctx.currentTime);

      source.connect(highPass);
      highPass.connect(lowPass);
      this.sourceNode = source;
      this.highPassFilter = highPass;
      this.lowPassFilter = lowPass;

      const mute = ctx.createGain();
      mute.gain.setValueAtTime(0, ctx.currentTime);
      mute.connect(ctx.destination);
      this.muteGain = mute;

      const windowSize = resolveEffectiveWindowSize(
        settings.mode,
        settings.windowSizeMode,
      );

      let usingWorklet = false;
      if (
        ctx.audioWorklet &&
        typeof ctx.audioWorklet.addModule === 'function' &&
        typeof AudioWorkletNode !== 'undefined'
      ) {
        try {
          try {
            await ctx.audioWorklet.addModule(
              `${import.meta.env.BASE_URL}worklets/tuner-processor.js`,
            );
          } catch {
            const inlineWorklet = `
              class TunerProcessor extends AudioWorkletProcessor {
                constructor() {
                  super();
                  this.capacity = 8192;
                  this.ring = new Float32Array(this.capacity);
                  this.writeIndex = 0;
                  this.totalSamples = 0;
                  this.samplesSinceHop = 0;
                  this.windowSize = 4096;
                  this.hopSize = 512;
                  this.port.onmessage = (e) => {
                    const d = e.data;
                    if (!d || d.type !== 'config') return;
                    if (d.windowSize === 4096 || d.windowSize === 8192) this.windowSize = d.windowSize;
                    if (typeof d.hopSize === 'number' && d.hopSize >= 128) this.hopSize = Math.floor(d.hopSize);
                  };
                }
                process(inputs) {
                  const ch = inputs[0] && inputs[0][0];
                  if (!ch || ch.length === 0) return true;
                  for (let i = 0; i < ch.length; i++) {
                    this.ring[this.writeIndex] = ch[i];
                    this.writeIndex = (this.writeIndex + 1) % this.capacity;
                    this.totalSamples++;
                    this.samplesSinceHop++;
                    if (this.samplesSinceHop >= this.hopSize) {
                      this.samplesSinceHop = 0;
                      if (this.totalSamples >= this.windowSize) {
                        const out = new Float32Array(this.windowSize);
                        let start = (this.writeIndex - this.windowSize + this.capacity) % this.capacity;
                        const first = Math.min(this.windowSize, this.capacity - start);
                        out.set(this.ring.subarray(start, start + first), 0);
                        if (first < this.windowSize) out.set(this.ring.subarray(0, this.windowSize - first), first);
                        this.port.postMessage({ buffer: out }, [out.buffer]);
                      }
                    }
                  }
                  return true;
                }
              }
              registerProcessor('tuner-processor', TunerProcessor);
            `;
            const blobUrl = URL.createObjectURL(
              new Blob([inlineWorklet], { type: 'application/javascript' })
            );
            try {
              await ctx.audioWorklet.addModule(blobUrl);
            } finally {
              URL.revokeObjectURL(blobUrl);
            }
          }
          if (!this.running) return;
          const node = new AudioWorkletNode(ctx, 'tuner-processor', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [1],
          });
          node.port.onmessage = (event: MessageEvent) => {
            if (!this.running || this.backend !== 'audioworklet') return;
            const data = event.data as { buffer?: unknown } | null;
            if (data && data.buffer instanceof Float32Array) {
              this.analyzeBuffer(data.buffer, ctx.sampleRate);
            }
          };
          lowPass.connect(node);
          node.connect(mute);
          node.port.postMessage({
            type: 'config',
            windowSize,
            hopSize: WORKLET_HOP,
          });
          this.workletNode = node;
          this.backend = 'audioworklet';
          usingWorklet = true;
        } catch {
          usingWorklet = false;
        }
      }

      if (!usingWorklet) {
        if (!this.running) return;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = windowSize;
        analyser.smoothingTimeConstant = 0;
        lowPass.connect(analyser);
        analyser.connect(mute);
        this.analyserNode = analyser;
        this.backend = 'analyser-fallback';
        this.analyserBuffer = null;
        if (this.analyserRafId !== null) {
          cancelFrame(this.analyserRafId);
        }
        this.analyserRafId = scheduleFrame(this.pollAnalyser);
      }

      this.stabilizer.reset();
      this.emitDiagnostics();
    } catch (error) {
      this.stopLivePipeline();
      throw error;
    }
  }

  private pollAnalyser = (): void => {
    if (
      !this.running ||
      this.backend !== 'analyser-fallback' ||
      !this.analyserNode
    ) {
      this.analyserRafId = null;
      return;
    }
    this.analyserRafId = scheduleFrame(this.pollAnalyser);

    const size = this.effectiveWindowSize();
    if (!this.analyserBuffer || this.analyserBuffer.length !== size) {
      this.analyserBuffer = new Float32Array(size);
    }
    const buffer = this.analyserBuffer;
    try {
      this.analyserNode.getFloatTimeDomainData(buffer);
    } catch {
      return;
    }
    this.analyzeBuffer(buffer, this.audioContext?.sampleRate ?? 48000);
  };

  private stopLivePipeline(): void {
    if (this.analyserRafId !== null) {
      cancelFrame(this.analyserRafId);
      this.analyserRafId = null;
    }
    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
      } catch {
        // Ignore.
      }
      try {
        this.workletNode.port.close();
      } catch {
        // Ignore.
      }
      try {
        this.workletNode.disconnect();
      } catch {
        // Ignore.
      }
      this.workletNode = null;
    }
    if (this.analyserNode) {
      try {
        this.analyserNode.disconnect();
      } catch {
        // Ignore.
      }
      this.analyserNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore.
      }
      this.sourceNode = null;
    }
    if (this.highPassFilter) {
      try {
        this.highPassFilter.disconnect();
      } catch {
        // Ignore.
      }
      this.highPassFilter = null;
    }
    if (this.lowPassFilter) {
      try {
        this.lowPassFilter.disconnect();
      } catch {
        // Ignore.
      }
      this.lowPassFilter = null;
    }
    if (this.muteGain) {
      try {
        this.muteGain.disconnect();
      } catch {
        // Ignore.
      }
      this.muteGain = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore.
        }
      }
      this.stream = null;
    }
    this.analyserBuffer = null;
    if (this.backend === 'audioworklet' || this.backend === 'analyser-fallback') {
      this.backend = 'idle';
    }
  }

  private playChime(): void {
    const ctx = this.audioContext;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.08, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.015 + 0.18);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.22);
      osc.onended = () => {
        try {
          osc.disconnect();
        } catch {
          // Ignore.
        }
        try {
          gain.disconnect();
        } catch {
          // Ignore.
        }
      };
    } catch {
      // A failed chime must never break pitch tracking.
    }
  }

  async stop(): Promise<void> {
    this.removeVisibilityListener();
    this.stopDebugLoop();
    this.stopMonitor();
    this.stopLivePipeline();
    this.stabilizer.reset();
    this.backend = 'idle';
    this.running = false;
    this.debugPhase = 0;
    this.emitDiagnostics();
    this.callbacks.onReading({ ...EMPTY_PITCH_READING });
  }

  async dispose(): Promise<void> {
    await this.stop();
    if (this.audioContext) {
      const ctx = this.audioContext;
      this.audioContext = null;
      if (this.ownsContext && ctx.state !== 'closed') {
        try {
          await ctx.close();
        } catch {
          // Ignore close failures.
        }
      }
    }
    this.ownsContext = false;
    this.settings = null;
    this.debugTone = null;
  }
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AudioDeviceOption,
  DebugToneConfig,
  MicrophoneErrorDetail,
  MobileEnvironmentInfo,
  PitchReading,
  StringDefinition,
  TunerEngineDiagnostics,
  TunerSettings,
  TunerStatus,
  UseTunerReturn,
} from '../../shared/types';
import {
  DEFAULT_DEBUG_TONE,
  DEFAULT_TUNER_SETTINGS,
  EMPTY_PITCH_READING,
} from '../../shared/types';
import { detectMobileEnvironment } from '../audio/mobileSupport';
import { TunerEngine, enumerateAudioInputs } from '../audio/tunerEngine';
import { ReferenceToneGenerator } from '../audio/referenceTone';
import { WakeLockManager } from '../audio/wakeLock';
import {
  INSTRUMENT_PRESETS,
  getPresetStrings,
  midiToFrequency,
  resolveEffectiveWindowSize,
} from '../dsp/musicTheory';

const READING_THROTTLE_MS = 33;

function timeNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function useTuner(): UseTunerReturn {
  const [status, setStatus] = useState<TunerStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<MicrophoneErrorDetail | null>(
    null,
  );
  const [mobileEnv] = useState<MobileEnvironmentInfo>(() =>
    detectMobileEnvironment(),
  );
  const [settings, setSettings] = useState<TunerSettings>(DEFAULT_TUNER_SETTINGS);
  const [debugTone, setDebugTone] = useState<DebugToneConfig>(DEFAULT_DEBUG_TONE);
  const [reading, setReading] = useState<PitchReading>(EMPTY_PITCH_READING);
  const [diagnostics, setDiagnostics] = useState<TunerEngineDiagnostics>(() => {
    const preset = INSTRUMENT_PRESETS[DEFAULT_TUNER_SETTINGS.mode];
    return {
      sampleRate: 48000,
      effectiveWindowSize: resolveEffectiveWindowSize(
        DEFAULT_TUNER_SETTINGS.mode,
        DEFAULT_TUNER_SETTINGS.windowSizeMode,
      ),
      highPassHz: 25,
      lowPassHz: preset.lowPassHz,
      backend: 'idle',
      wakeLockActive: false,
    };
  });
  const [devices, setDevices] = useState<AudioDeviceOption[]>([]);
  const [activeReferenceStringId, setActiveReferenceStringId] = useState<
    string | null
  >(null);

  const readingRef = useRef<PitchReading>(EMPTY_PITCH_READING);
  const engineRef = useRef<TunerEngine | null>(null);
  const wakeLockRef = useRef<WakeLockManager | null>(null);
  const toneRef = useRef<ReferenceToneGenerator | null>(null);
  const settingsRef = useRef<TunerSettings>(DEFAULT_TUNER_SETTINGS);
  const debugToneRef = useRef<DebugToneConfig>(DEFAULT_DEBUG_TONE);
  const statusRef = useRef<TunerStatus>('idle');
  const activeStringRef = useRef<string | null>(null);
  const lastEmitMsRef = useRef(0);
  const lastReadingKeyRef = useRef('');

  const setStatusSafe = useCallback((next: TunerStatus): void => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const refreshDevices = useCallback(async (): Promise<void> => {
    try {
      const list = await enumerateAudioInputs();
      setDevices(list);
    } catch {
      // Device enumeration failures are non-fatal.
    }
  }, []);

  const stopReferenceTone = useCallback((): void => {
    const tone = toneRef.current;
    if (tone) tone.stop();
    activeStringRef.current = null;
    setActiveReferenceStringId(null);
  }, []);

  const start = useCallback(async (): Promise<void> => {
    const engine = engineRef.current;
    if (!engine) return;
    if (statusRef.current === 'starting' || statusRef.current === 'running') {
      return;
    }
    setError(null);
    setErrorDetail(null);
    setStatusSafe('starting');
    try {
      const wakeLock = wakeLockRef.current;
      if (wakeLock) {
        try {
          await wakeLock.acquire();
        } catch {
          // Wake lock failure should not block tuning.
        }
      }
      await engine.start(settingsRef.current, debugToneRef.current);
      setStatusSafe('running');
      void refreshDevices();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatusSafe('error');
    }
  }, [refreshDevices, setStatusSafe]);

  const stop = useCallback(async (): Promise<void> => {
    const engine = engineRef.current;
    setErrorDetail(null);
    stopReferenceTone();
    if (engine) {
      await engine.stop();
    }
    const wakeLock = wakeLockRef.current;
    if (wakeLock) {
      await wakeLock.release();
    }
    setStatusSafe('idle');
  }, [setStatusSafe, stopReferenceTone]);

  const updateSettings = useCallback((patch: Partial<TunerSettings>): void => {
    const previous = settingsRef.current;
    const next: TunerSettings = { ...previous, ...patch };
    settingsRef.current = next;
    setSettings(next);

    const engine = engineRef.current;
    if (engine) {
      void engine.updateSettings(next).catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      });
    }

    const activeId = activeStringRef.current;
    if (activeId && previous.a4Hz !== next.a4Hz) {
      const strings = getPresetStrings(next.mode, next.contrabassLowC);
      const def = strings.find((s) => s.id === activeId);
      const tone = toneRef.current;
      if (def && tone && tone.isPlaying()) {
        const ctx = engine?.getAudioContext() ?? undefined;
        const freq = midiToFrequency(def.midi, next.a4Hz);
        void tone.start(freq, ctx).catch((err) => {
          setError(err instanceof Error ? err.message : String(err));
        });
      } else if (!def && tone && tone.isPlaying()) {
        tone.stop();
        activeStringRef.current = null;
        setActiveReferenceStringId(null);
      }
    }
  }, []);

  const updateDebugTone = useCallback(
    (patch: Partial<DebugToneConfig>): void => {
      const next: DebugToneConfig = { ...debugToneRef.current, ...patch };
      debugToneRef.current = next;
      setDebugTone(next);
      if (next.enabled) {
        setErrorDetail(null);
      }

      const engine = engineRef.current;
      if (engine) {
        void engine.updateDebugTone(next).catch((err) => {
          setError(err instanceof Error ? err.message : String(err));
        });
      }

      if (next.enabled && statusRef.current === 'idle') {
        void start();
      }
    },
    [start],
  );

  const toggleReferenceTone = useCallback((stringDef: StringDefinition): void => {
    const tone = toneRef.current;
    if (!tone) return;

    if (activeStringRef.current === stringDef.id && tone.isPlaying()) {
      tone.stop();
      activeStringRef.current = null;
      setActiveReferenceStringId(null);
      return;
    }

    const ctx = engineRef.current?.getAudioContext() ?? undefined;
    const frequency = midiToFrequency(stringDef.midi, settingsRef.current.a4Hz);
    void tone
      .start(frequency, ctx)
      .then(() => {
        activeStringRef.current = stringDef.id;
        setActiveReferenceStringId(stringDef.id);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  useEffect(() => {
    const wakeLock = new WakeLockManager((active: boolean) => {
      setDiagnostics((prev) =>
        prev.wakeLockActive === active ? prev : { ...prev, wakeLockActive: active },
      );
    });
    wakeLockRef.current = wakeLock;

    const tone = new ReferenceToneGenerator();
    toneRef.current = tone;

    const engine = new TunerEngine({
      onReading: (nextReading: PitchReading) => {
        readingRef.current = nextReading;
        const now = timeNow();
        const key = `${nextReading.active}|${nextReading.fullNote ?? ''}|${nextReading.locked}`;
        if (
          key !== lastReadingKeyRef.current ||
          now - lastEmitMsRef.current >= READING_THROTTLE_MS
        ) {
          lastReadingKeyRef.current = key;
          lastEmitMsRef.current = now;
          setReading(nextReading);
        }
      },
      onDiagnostics: (diag: TunerEngineDiagnostics) => {
        setDiagnostics({
          ...diag,
          wakeLockActive: wakeLockRef.current?.isActive() ?? false,
        });
      },
      onError: (message: string) => {
        setError(message);
      },
      onErrorDetail: (detail: MicrophoneErrorDetail) => {
        setErrorDetail(detail);
        setError(detail.message);
      },
      onDevicesUnlocked: () => {
        void refreshDevices();
      },
    });
    engineRef.current = engine;

    const mediaDevices =
      typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    const onDeviceChange = (): void => {
      void refreshDevices();
    };
    if (mediaDevices && typeof mediaDevices.addEventListener === 'function') {
      mediaDevices.addEventListener('devicechange', onDeviceChange);
    }

    void refreshDevices();

    return () => {
      if (mediaDevices && typeof mediaDevices.removeEventListener === 'function') {
        mediaDevices.removeEventListener('devicechange', onDeviceChange);
      }
      wakeLock.dispose();
      tone.dispose();
      void engine.dispose();
      engineRef.current = null;
      wakeLockRef.current = null;
      toneRef.current = null;
      activeStringRef.current = null;
    };
  }, [refreshDevices]);

  return {
    status,
    error,
    errorDetail,
    mobileEnv,
    settings,
    debugTone,
    reading,
    readingRef,
    diagnostics,
    devices,
    activeReferenceStringId,
    start,
    stop,
    updateSettings,
    updateDebugTone,
    refreshDevices,
    toggleReferenceTone,
    stopReferenceTone,
  };
}

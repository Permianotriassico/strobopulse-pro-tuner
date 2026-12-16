export type InstrumentModeId =
  | 'chromatic'
  | 'guitar-standard'
  | 'guitar-drop-d'
  | 'guitar-eb'
  | 'bass-4'
  | 'bass-5'
  | 'bass-6'
  | 'contrabass';

export type InstrumentCategory = 'chromatic' | 'guitar' | 'bass' | 'contrabass';

export type WindowSize = 4096 | 8192;

export type WindowSizeMode = 'auto' | WindowSize;

export type DisplayMode = 'needle' | 'strobe' | 'both';

export type DebugWaveform = 'sine' | 'plucked';

export type AudioCaptureBackend =
  | 'idle'
  | 'audioworklet'
  | 'analyser-fallback'
  | 'debug-injector';

export type TunerStatus = 'idle' | 'starting' | 'running' | 'error';

export interface StringDefinition {
  /** Unique id within the preset, e.g. 's6-E2', 's5-B0', 'ext-C1' */
  id: string;
  /** String number label shown on button, e.g. '6', '5', '4', '3', '2', '1', or 'C' */
  stringNumber: string;
  /** Note name without octave, e.g. 'E', 'Eb', 'B' */
  noteName: string;
  /** Scientific pitch octave, e.g. 0, 1, 2, 3, 4 */
  octave: number;
  /** Full display label, e.g. 'E1', 'B0', 'Eb2' */
  label: string;
  /** MIDI note number (A4 = 69, E1 = 28, B0 = 23, A0 = 21, C1 = 24) */
  midi: number;
  /** True for optional contrabass Low C extension */
  isExtension?: boolean;
}

export interface InstrumentPreset {
  id: InstrumentModeId;
  name: string;
  shortName: string;
  category: InstrumentCategory;
  description: string;
  /** Whether auto window mode selects 8192 samples & bass low-pass cutoff */
  isLowFrequency: boolean;
  /** Recommended low-pass filter cutoff frequency in Hz */
  lowPassHz: number;
  /** Minimum detectable frequency bound in Hz */
  minHz: number;
  /** Maximum detectable frequency bound in Hz */
  maxHz: number;
  /** Prefer flat accidental notation (e.g. Eb guitar) */
  preferFlats?: boolean;
  /** Empty for chromatic mode */
  strings: StringDefinition[];
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  groupId: string;
}

export interface DebugToneConfig {
  enabled: boolean;
  /** Base target frequency in Hz (before detuneCents) */
  frequency: number;
  /** Cents offset applied to base frequency (-50..+50) */
  detuneCents: number;
  waveform: DebugWaveform;
  /** Linear signal amplitude injected into DSP (0.05..0.95) */
  gain: number;
  /** If true, also outputs softly to device speakers for monitoring */
  audible: boolean;
}

export interface TunerSettings {
  mode: InstrumentModeId;
  /** Enable Low C (C1, ~32.70 Hz) extension in contrabass mode */
  contrabassLowC: boolean;
  /** Reference A4 pitch in Hz (430..450, step 1) */
  a4Hz: number;
  /** Window size selection: auto (4096 std / 8192 bass) or manual override */
  windowSizeMode: WindowSizeMode;
  /** Noise gate threshold in dBFS (-72..-18) */
  noiseGateDb: number;
  /** YIN CMNDF absolute threshold (0.08..0.22, default 0.14) */
  yinThreshold: number;
  /** Visual meter display mode */
  displayMode: DisplayMode;
  /** Optional subtle lock confirmation chime (muted by default) */
  lockChimeEnabled: boolean;
  /** Selected audio input deviceId ('default' for system default) */
  selectedDeviceId: string;
}

export interface YinOptions {
  sampleRate: number;
  /** Absolute CMNDF threshold (default 0.14) */
  threshold?: number;
  /** Minimum detectable fundamental in Hz (default 25) */
  minFrequency?: number;
  /** Maximum detectable fundamental in Hz (default 4300) */
  maxFrequency?: number;
  /** Optional RMS floor to short-circuit silence */
  rmsThreshold?: number;
}

export interface PitchDetectionResult {
  /** Detected fundamental frequency in Hz, or null if below threshold / unpitched */
  frequency: number | null;
  /** Confidence score 0..1 (1 - cmndfMin) */
  confidence: number;
  /** Minimum CMNDF value at chosen lag (0..1, lower is cleaner) */
  cmndfMin: number;
  /** Root-mean-square amplitude of the analyzed buffer (0..1) */
  rms: number;
}

export interface PitchReading {
  /** True when signal exceeds noise gate and a stable pitch is tracked */
  active: boolean;
  /** Stabilized fundamental frequency in Hz */
  frequency: number | null;
  /** Unsmoothed frame frequency in Hz */
  rawFrequency: number | null;
  /** Note name without octave (e.g. 'E', 'F#', 'Eb') */
  noteName: string | null;
  /** Octave number (e.g. 0, 1, 2, 4) */
  octave: number | null;
  /** Combined note + octave label (e.g. 'E1', 'B0', 'A4') */
  fullNote: string | null;
  /** Nearest MIDI note number */
  midi: number | null;
  /** Deviation in cents relative to target note or string (-50..+50) */
  cents: number;
  /** Ideal frequency in Hz of the target note/string */
  targetFrequency: number | null;
  /** Matched string id when in an instrument preset mode */
  matchedStringId: string | null;
  /** Matched string label (e.g. 'E1') */
  matchedStringLabel: string | null;
  /** Detection confidence 0..1 */
  confidence: number;
  /** Current buffer RMS amplitude (0..1) */
  rms: number;
  /** Current buffer level in dBFS (-96..0) */
  dbFs: number;
  /** True if active and |cents| <= 3 */
  inTune: boolean;
  /** True if inTune has been sustained continuously for >= 600ms */
  locked: boolean;
  /** Progress towards pitch lock (0..1 over 600ms) */
  lockProgress: number;
  /** High-resolution timestamp in ms */
  timestamp: number;
}

export interface TunerEngineDiagnostics {
  sampleRate: number;
  effectiveWindowSize: WindowSize;
  highPassHz: number;
  lowPassHz: number;
  backend: AudioCaptureBackend;
  wakeLockActive: boolean;
}

export type MicrophoneErrorCode =
  | 'insecure-context'
  | 'in-app-webview'
  | 'permission-denied'
  | 'no-device'
  | 'device-busy'
  | 'overconstrained'
  | 'unsupported'
  | 'unknown';

export interface MicrophoneErrorDetail {
  code: MicrophoneErrorCode;
  title: string;
  message: string;
  hint: string;
}

export interface MobileEnvironmentInfo {
  isSecureContext: boolean;
  protocol: string;
  isIOS: boolean;
  isAndroid: boolean;
  isMobile: boolean;
  isSafari: boolean;
  isInAppWebView: boolean;
  inAppName: string | null;
  isStandalonePwa: boolean;
  hasMediaDevices: boolean;
  hasAudioWorklet: boolean;
  hasWakeLock: boolean;
}

export interface UseTunerReturn {
  status: TunerStatus;
  error: string | null;
  errorDetail: MicrophoneErrorDetail | null;
  mobileEnv: MobileEnvironmentInfo;
  settings: TunerSettings;
  debugTone: DebugToneConfig;
  reading: PitchReading;
  /** Mutable high-frequency ref updated every DSP frame for 60fps Canvas rendering */
  readingRef: { current: PitchReading };
  diagnostics: TunerEngineDiagnostics;
  devices: AudioDeviceOption[];
  activeReferenceStringId: string | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  updateSettings: (patch: Partial<TunerSettings>) => void;
  updateDebugTone: (patch: Partial<DebugToneConfig>) => void;
  refreshDevices: () => Promise<void>;
  toggleReferenceTone: (stringDef: StringDefinition) => void;
  stopReferenceTone: () => void;
}

export const DEFAULT_TUNER_SETTINGS: TunerSettings = {
  mode: 'chromatic',
  contrabassLowC: false,
  a4Hz: 440,
  windowSizeMode: 'auto',
  noiseGateDb: -50,
  yinThreshold: 0.14,
  displayMode: 'both',
  lockChimeEnabled: false,
  selectedDeviceId: 'default',
};

export const DEFAULT_DEBUG_TONE: DebugToneConfig = {
  enabled: false,
  frequency: 41.2,
  detuneCents: 0,
  waveform: 'plucked',
  gain: 0.65,
  audible: false,
};

export const EMPTY_PITCH_READING: PitchReading = {
  active: false,
  frequency: null,
  rawFrequency: null,
  noteName: null,
  octave: null,
  fullNote: null,
  midi: null,
  cents: 0,
  targetFrequency: null,
  matchedStringId: null,
  matchedStringLabel: null,
  confidence: 0,
  rms: 0,
  dbFs: -96,
  inTune: false,
  locked: false,
  lockProgress: 0,
  timestamp: 0,
};

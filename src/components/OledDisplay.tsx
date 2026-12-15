import { CheckCircle2, ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import type {
  DisplayMode,
  PitchReading,
  TunerEngineDiagnostics,
  TunerSettings,
  TunerStatus,
} from '@shared/types';
import { INSTRUMENT_PRESETS } from '@/dsp/musicTheory';
import { NeedleMeterCanvas } from './NeedleMeterCanvas';
import { StrobeBarCanvas } from './StrobeBarCanvas';
import { VuMeterBar } from './VuMeterBar';

interface OledDisplayProps {
  status: TunerStatus;
  reading: PitchReading;
  readingRef: { current: PitchReading };
  settings: TunerSettings;
  diagnostics: TunerEngineDiagnostics;
  debugEnabled: boolean;
  onDisplayModeChange: (mode: DisplayMode) => void;
}

const DISPLAY_MODES: { id: DisplayMode; label: string }[] = [
  { id: 'both', label: '双表盘' },
  { id: 'needle', label: '指针' },
  { id: 'strobe', label: '频闪' },
];

export function OledDisplay({
  status,
  reading,
  readingRef,
  settings,
  diagnostics,
  debugEnabled,
  onDisplayModeChange,
}: OledDisplayProps) {
  const preset = INSTRUMENT_PRESETS[settings.mode];
  const isRunning = status === 'running';
  const isActive = isRunning && reading.active && reading.fullNote !== null;

  const isFlat = isActive && reading.cents < -3;
  const isSharp = isActive && reading.cents > 3;
  const isInTune = isActive && reading.inTune;
  const isLocked = isActive && reading.locked;

  const noteColorClass = !isActive
    ? 'text-zinc-700'
    : isLocked
      ? 'text-emerald-400'
      : isInTune
        ? 'text-emerald-300'
        : isFlat
          ? 'text-amber-400'
          : 'text-rose-400';

  const centsFormatted = isActive
    ? `${reading.cents >= 0 ? '+' : ''}${reading.cents.toFixed(1)}¢`
    : '---.-¢';

  const freqFormatted =
    isActive && reading.frequency !== null
      ? `${reading.frequency.toFixed(2)} Hz`
      : '---.-- Hz';

  const backendLabel =
    diagnostics.backend === 'debug-injector'
      ? 'DEBUG DSP'
      : diagnostics.backend === 'audioworklet'
        ? 'WORKLET'
        : diagnostics.backend === 'analyser-fallback'
          ? 'FALLBACK'
          : 'STANDBY';

  return (
    <section
      className={`rounded-2xl p-3.5 sm:p-5 transition-all duration-200 ${
        isLocked ? 'oled-bezel-locked' : 'oled-bezel'
      }`}
      aria-label="调音器主显示屏"
    >
      {/* Top OLED telemetry bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
          <span className="rounded bg-white/[0.06] px-2 py-0.5 font-semibold text-zinc-200">
            {preset.shortName}
          </span>
          <span className="rounded bg-white/[0.04] px-1.5 py-0.5 text-zinc-400 tabular-nums-strict">
            A4 {settings.a4Hz}Hz
          </span>
          <span className="hidden sm:inline-block rounded bg-white/[0.04] px-1.5 py-0.5 text-zinc-500 tabular-nums-strict">
            {diagnostics.effectiveWindowSize}pt · LP {diagnostics.lowPassHz}Hz
          </span>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
              debugEnabled && isRunning
                ? 'bg-amber-500/15 text-amber-300'
                : isRunning
                  ? 'bg-emerald-500/12 text-emerald-400'
                  : 'bg-zinc-900 text-zinc-600'
            }`}
          >
            {backendLabel}
          </span>
        </div>

        {/* Visual display switcher */}
        <div
          className="inline-flex items-center rounded-lg bg-[#0d1117] p-0.5 border border-white/[0.07]"
          role="group"
          aria-label="表盘显示模式"
        >
          {DISPLAY_MODES.map((m) => {
            const selected = settings.displayMode === m.id;
            return (
              <button
                key={m.id}
                id={`display-mode-${m.id}`}
                type="button"
                onClick={() => onDisplayModeChange(m.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  selected
                    ? 'bg-zinc-700/80 text-zinc-100 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Needle Meter (60fps Canvas) */}
      {(settings.displayMode === 'needle' || settings.displayMode === 'both') && (
        <div className="mt-2">
          <NeedleMeterCanvas
            readingRef={readingRef}
            compact={settings.displayMode === 'both'}
          />
        </div>
      )}

      {/* Central Giant Note + Frequency + Cents Readout */}
      <div className="my-2 sm:my-3 flex flex-col items-center">
        <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4">
          {/* Flat indicator */}
          <div className="flex items-center justify-end gap-1 select-none">
            <div
              className={`flex items-center gap-0.5 font-mono text-xs sm:text-sm font-semibold transition-opacity duration-150 ${
                isFlat ? 'text-amber-400 opacity-100' : 'text-zinc-700 opacity-30'
              }`}
            >
              <ChevronLeft className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.5]" />
              <span className="hidden xs:inline tracking-wider">偏低</span>
              <span className="text-base font-bold">♭</span>
            </div>
          </div>

          {/* Oversized Note + Octave */}
          <div className="relative flex items-baseline justify-center min-w-[136px] sm:min-w-[170px] select-none">
            <span
              id="tuner-note-readout"
              className={`font-mono text-6xl sm:text-7xl font-extrabold tracking-tight leading-none tabular-nums-strict transition-colors duration-150 ${noteColorClass}`}
            >
              {isActive ? reading.noteName : '--'}
            </span>
            {isActive && reading.octave !== null && (
              <span
                className={`ml-0.5 font-mono text-2xl sm:text-3xl font-bold leading-none tabular-nums-strict ${
                  isLocked
                    ? 'text-emerald-400/90'
                    : isInTune
                      ? 'text-emerald-300/80'
                      : 'text-zinc-400'
                }`}
              >
                {reading.octave}
              </span>
            )}
          </div>

          {/* Sharp indicator */}
          <div className="flex items-center justify-start gap-1 select-none">
            <div
              className={`flex items-center gap-0.5 font-mono text-xs sm:text-sm font-semibold transition-opacity duration-150 ${
                isSharp ? 'text-rose-400 opacity-100' : 'text-zinc-700 opacity-30'
              }`}
            >
              <span className="text-base font-bold">♯</span>
              <span className="hidden xs:inline tracking-wider">偏高</span>
              <ChevronRight className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.5]" />
            </div>
          </div>
        </div>

        {/* Numeric Telemetry Row: Frequency, Cents, Lock Badge */}
        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 sm:gap-3 font-mono">
          <div
            id="tuner-freq-readout"
            className="rounded-lg bg-white/[0.04] border border-white/[0.06] px-3 py-1 text-sm sm:text-base font-semibold text-zinc-200 tabular-nums-strict"
          >
            {freqFormatted}
          </div>

          <div
            id="tuner-cents-readout"
            className={`rounded-lg border px-3 py-1 text-sm sm:text-base font-bold tabular-nums-strict transition-colors ${
              !isActive
                ? 'bg-white/[0.03] border-white/[0.06] text-zinc-600'
                : isInTune
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  : isFlat
                    ? 'bg-amber-500/12 border-amber-500/30 text-amber-300'
                    : 'bg-rose-500/12 border-rose-500/30 text-rose-300'
            }`}
          >
            {centsFormatted}
          </div>

          {/* Pitch Lock indicator (>= 0.6s within +/-3 cents) */}
          <div
            id="tuner-lock-badge"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-all duration-150 ${
              isLocked
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                : isInTune
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400/80'
                  : 'bg-white/[0.02] border-white/[0.05] text-zinc-600'
            }`}
          >
            {isLocked ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>已锁定</span>
              </>
            ) : isInTune ? (
              <>
                <Lock className="h-3.5 w-3.5" />
                <span className="tabular-nums-strict">
                  锁定 {Math.round(reading.lockProgress * 100)}%
                </span>
              </>
            ) : reading.matchedStringLabel && isActive ? (
              <span>目标弦 {reading.matchedStringLabel}</span>
            ) : isActive ? (
              <span className={isFlat ? 'text-amber-300' : 'text-rose-300'}>
                {isFlat ? '音偏低' : '音偏高'}
              </span>
            ) : (
              <span>{isRunning ? '等待信号' : '待机'}</span>
            )}
          </div>
        </div>
      </div>

      {/* Optical Strobe Bar (60fps Canvas) */}
      {(settings.displayMode === 'strobe' || settings.displayMode === 'both') && (
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-zinc-500 select-none">
            <span>◀ 偏低左移</span>
            <span className={isLocked ? 'text-emerald-400 font-semibold' : ''}>
              {isLocked ? 'STROBE LOCKED' : 'OPTICAL STROBE'}
            </span>
            <span>偏高右移 ▶</span>
          </div>
          <StrobeBarCanvas
            readingRef={readingRef}
            tall={settings.displayMode === 'strobe'}
          />
        </div>
      )}

      {/* Real-time Input VU Meter with Noise Gate Threshold Marker */}
      <div className="mt-3.5 border-t border-white/[0.06] pt-3">
        <VuMeterBar
          readingRef={readingRef}
          noiseGateDb={settings.noiseGateDb}
          currentDbFs={reading.dbFs}
          isRunning={isRunning}
        />
      </div>
    </section>
  );
}

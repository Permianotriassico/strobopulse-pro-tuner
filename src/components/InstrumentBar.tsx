import { Volume2, VolumeX } from 'lucide-react';
import type {
  InstrumentModeId,
  StringDefinition,
} from '@shared/types';
import {
  INSTRUMENT_PRESET_LIST,
  getPresetStrings,
  midiToFrequency,
} from '@/dsp/musicTheory';

interface InstrumentBarProps {
  mode: InstrumentModeId;
  contrabassLowC: boolean;
  a4Hz: number;
  matchedStringId: string | null;
  isLocked: boolean;
  activeReferenceStringId: string | null;
  onModeChange: (mode: InstrumentModeId) => void;
  onToggleContrabassLowC: (enabled: boolean) => void;
  onToggleReferenceTone: (stringDef: StringDefinition) => void;
  onStopReferenceTone: () => void;
}

export function InstrumentBar({
  mode,
  contrabassLowC,
  a4Hz,
  matchedStringId,
  isLocked,
  activeReferenceStringId,
  onModeChange,
  onToggleContrabassLowC,
  onToggleReferenceTone,
  onStopReferenceTone,
}: InstrumentBarProps) {
  const strings = getPresetStrings(mode, contrabassLowC);

  return (
    <section
      className="panel-well rounded-xl p-3 sm:p-3.5 border border-white/[0.05] space-y-3"
      aria-label="乐器调弦模式与参考音"
    >
      {/* Mode Preset Strip */}
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          调弦模式 / TUNING MODE
        </span>
        {mode === 'contrabass' && (
          <button
            id="toggle-contrabass-low-c"
            type="button"
            onClick={() => onToggleContrabassLowC(!contrabassLowC)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold border transition-colors cursor-pointer ${
              contrabassLowC
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-zinc-900 border-white/[0.08] text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                contrabassLowC ? 'bg-emerald-400' : 'bg-zinc-600'
              }`}
            />
            Low C 扩展 (C1)
          </button>
        )}
      </div>

      <div className="flex sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5">
        {INSTRUMENT_PRESET_LIST.map((preset) => {
          const selected = preset.id === mode;
          return (
            <button
              key={preset.id}
              id={`mode-${preset.id}`}
              type="button"
              onClick={() => onModeChange(preset.id)}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition-all cursor-pointer ${
                selected
                  ? 'hw-btn-active border-emerald-500/40 text-emerald-200'
                  : 'hw-btn border-white/[0.06] text-zinc-300 hover:text-white'
              }`}
            >
              <span>{preset.shortName}</span>
              {preset.isLowFrequency && (
                <span className="ml-1 font-mono text-[9px] uppercase text-zinc-500">
                  8K
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* String Selector & Reference Tone Generator Strip */}
      {strings.length > 0 ? (
        <div className="space-y-2 pt-1 border-t border-white/[0.05]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-zinc-400">
              点击任意弦号播放柔和参考音（三角波 + 泛音 ADSR）
            </span>
            {activeReferenceStringId && (
              <button
                id="stop-reference-tone"
                type="button"
                onClick={onStopReferenceTone}
                className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/25 cursor-pointer"
              >
                <VolumeX className="h-3 w-3" />
                停止参考音
              </button>
            )}
          </div>

          <div
            className="grid gap-1.5"
            style={{
              gridTemplateColumns: `repeat(${strings.length}, minmax(0, 1fr))`,
            }}
          >
            {strings.map((s) => {
              const isMatched = matchedStringId === s.id;
              const isPlaying = activeReferenceStringId === s.id;
              const hz = midiToFrequency(s.midi, a4Hz);

              return (
                <button
                  key={s.id}
                  id={`string-btn-${s.id}`}
                  type="button"
                  onClick={() => onToggleReferenceTone(s)}
                  className={`relative flex flex-col items-center justify-center rounded-lg px-1 py-2 border transition-all cursor-pointer ${
                    isPlaying
                      ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                      : isMatched && isLocked
                        ? 'hw-btn-active border-emerald-400/60 text-emerald-200'
                        : isMatched
                          ? 'bg-zinc-800/90 border-zinc-400/45 text-white'
                          : 'hw-btn border-white/[0.06] text-zinc-300 hover:text-white'
                  }`}
                  title={`点击播放/停止 ${s.label} (${hz.toFixed(2)} Hz) 参考音`}
                >
                  {/* Top hardware LED indicator */}
                  <span
                    className={`mb-1 h-1 w-5 rounded-full transition-colors ${
                      isPlaying
                        ? 'bg-amber-400'
                        : isMatched && isLocked
                          ? 'bg-emerald-400'
                          : isMatched
                            ? 'bg-zinc-300'
                            : 'bg-zinc-700/70'
                    }`}
                  />
                  <div className="flex items-center gap-0.5 font-mono text-sm sm:text-base font-bold leading-none">
                    <span>{s.label}</span>
                    {isPlaying && (
                      <Volume2 className="h-3 w-3 text-amber-400 shrink-0" />
                    )}
                  </div>
                  <span className="mt-1 font-mono text-[9px] sm:text-[10px] text-zinc-500 tabular-nums-strict">
                    {hz.toFixed(1)}Hz
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between pt-1 border-t border-white/[0.05] text-[11px] text-zinc-500 font-mono">
          <span>A0 (27.50 Hz) – C8 (4186 Hz) 全音域自动识别</span>
          <span>CHRO</span>
        </div>
      )}
    </section>
  );
}

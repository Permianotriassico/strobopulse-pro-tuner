import { useState } from 'react';
import { ChevronDown, ChevronUp, Cpu, Volume2, VolumeX } from 'lucide-react';
import type { DebugToneConfig } from '@shared/types';

interface DebugTonePanelProps {
  debugTone: DebugToneConfig;
  onUpdateDebugTone: (patch: Partial<DebugToneConfig>) => void;
}

const DEBUG_PRESETS: { label: string; note: string; hz: number }[] = [
  { label: 'A0', note: '低音钢琴', hz: 27.5 },
  { label: 'B0', note: '5弦贝斯', hz: 30.87 },
  { label: 'E1', note: '4弦贝斯', hz: 41.2 },
  { label: 'E2', note: '吉他6弦', hz: 82.41 },
  { label: 'A4', note: '标准音', hz: 440.0 },
];

const DETUNE_STEPS = [-25, -15, -2, 0, 2, 15, 25];

export function DebugTonePanel({
  debugTone,
  onUpdateDebugTone,
}: DebugTonePanelProps) {
  const [expanded, setExpanded] = useState(false);

  const injectedHz =
    debugTone.frequency * Math.pow(2, debugTone.detuneCents / 1200);

  return (
    <section
      className="panel-well rounded-xl border border-white/[0.06] overflow-hidden"
      aria-label="内置测试信号源"
    >
      {/* Collapsible Header */}
      <button
        id="debug-panel-toggle"
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
        aria-expanded={expanded}
      >
        <div className="flex items-center gap-2 font-mono text-xs">
          <Cpu
            className={`h-4 w-4 ${
              debugTone.enabled ? 'text-amber-400' : 'text-zinc-500'
            }`}
          />
          <span className="font-semibold text-zinc-300">
            内置测试信号源 (Debug Tone)
          </span>
          {debugTone.enabled && (
            <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 border border-amber-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 tabular-nums-strict">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
              注入中 {injectedHz.toFixed(2)} Hz
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-zinc-500" />
        ) : (
          <ChevronDown className="h-4 w-4 text-zinc-500" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-white/[0.06] p-3.5 space-y-3.5 bg-[#090b0f]">
          {/* Enable Switch + Waveform + Audible Monitor */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              id="debug-enable-btn"
              type="button"
              onClick={() =>
                onUpdateDebugTone({ enabled: !debugTone.enabled })
              }
              className={`rounded-lg px-3.5 py-1.5 font-mono text-xs font-semibold border cursor-pointer transition-colors ${
                debugTone.enabled
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'hw-btn border-white/[0.08] text-zinc-200 hover:border-amber-400/35'
              }`}
            >
              {debugTone.enabled ? '关闭测试信号注入' : '启用测试信号注入（免麦克风）'}
            </button>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg bg-[#0d1117] p-0.5 border border-white/[0.07]">
                <button
                  id="debug-wave-plucked"
                  type="button"
                  onClick={() => onUpdateDebugTone({ waveform: 'plucked' })}
                  className={`rounded-md px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
                    debugTone.waveform === 'plucked'
                      ? 'bg-zinc-700 text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  拨弦谐波
                </button>
                <button
                  id="debug-wave-sine"
                  type="button"
                  onClick={() => onUpdateDebugTone({ waveform: 'sine' })}
                  className={`rounded-md px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
                    debugTone.waveform === 'sine'
                      ? 'bg-zinc-700 text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  纯正弦
                </button>
              </div>

              <button
                id="debug-audible-btn"
                type="button"
                onClick={() =>
                  onUpdateDebugTone({ audible: !debugTone.audible })
                }
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-mono text-[11px] border cursor-pointer ${
                  debugTone.audible
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                    : 'bg-zinc-900 border-white/[0.07] text-zinc-500 hover:text-zinc-300'
                }`}
                title="是否同时从扬声器监听测试音"
              >
                {debugTone.audible ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
                <span>{debugTone.audible ? '监听开' : '静音注入'}</span>
              </button>
            </div>
          </div>

          {/* Standard Frequency Presets */}
          <div className="space-y-1.5">
            <span className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              标准测试音高（直连 YIN DSP 管线）
            </span>
            <div className="grid grid-cols-5 gap-1.5">
              {DEBUG_PRESETS.map((p) => {
                const selected = Math.abs(debugTone.frequency - p.hz) < 0.05;
                return (
                  <button
                    key={p.label}
                    id={`debug-preset-${p.label}`}
                    type="button"
                    onClick={() =>
                      onUpdateDebugTone({ frequency: p.hz, enabled: true })
                    }
                    className={`rounded-lg py-1.5 px-1 text-center font-mono border cursor-pointer transition-colors ${
                      selected
                        ? 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                        : 'hw-btn border-white/[0.06] text-zinc-300 hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-bold">{p.label}</div>
                    <div className="text-[9px] text-zinc-500 tabular-nums-strict">
                      {p.hz}Hz
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cents Detune Slider + Quick Detune Buttons */}
          <div className="space-y-2">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="text-zinc-400">
                音分偏移测试 / DETUNE OFFSET
              </span>
              <span className="font-semibold text-zinc-200 tabular-nums-strict">
                {debugTone.detuneCents >= 0 ? '+' : ''}
                {debugTone.detuneCents.toFixed(1)}¢ ({injectedHz.toFixed(2)} Hz)
              </span>
            </div>

            <input
              id="debug-detune-slider"
              type="range"
              min={-50}
              max={50}
              step={0.5}
              value={debugTone.detuneCents}
              onChange={(e) =>
                onUpdateDebugTone({ detuneCents: Number(e.target.value) })
              }
              className="studio-slider w-full"
              aria-label="测试音音分偏移"
            />

            <div className="flex flex-wrap gap-1.5">
              {DETUNE_STEPS.map((c) => (
                <button
                  key={c}
                  id={`debug-detune-${c}`}
                  type="button"
                  onClick={() => onUpdateDebugTone({ detuneCents: c })}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] border cursor-pointer ${
                    Math.abs(debugTone.detuneCents - c) < 0.01
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-zinc-900 border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {c > 0 ? `+${c}¢` : `${c}¢`}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

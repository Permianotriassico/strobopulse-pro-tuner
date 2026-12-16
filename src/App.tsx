import { Radio } from 'lucide-react';
import { useTuner } from '@/hooks/useTuner';
import { OledDisplay } from '@/components/OledDisplay';
import { InstrumentBar } from '@/components/InstrumentBar';
import { ControlDeck } from '@/components/ControlDeck';
import { DebugTonePanel } from '@/components/DebugTonePanel';

export function App() {
  const {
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
  } = useTuner();

  const isRunning = status === 'running';

  return (
    <div className="min-h-dvh w-full bg-[#090b0e] text-zinc-100 flex flex-col items-center justify-start sm:justify-center px-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6">
      <main className="hardware-chassis w-full max-w-[700px] rounded-[24px] sm:rounded-[28px] border border-white/[0.08] p-3.5 sm:p-6 space-y-3.5 sm:space-y-4">
        {/* Hardware Chassis Faceplate Header */}
        <header className="flex items-center justify-between gap-3 px-0.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0a0d12] border border-white/[0.09] shadow-inner">
              <Radio
                className={`h-4 w-4 transition-colors ${
                  reading.locked
                    ? 'text-emerald-400'
                    : isRunning
                      ? 'text-emerald-500/80'
                      : 'text-zinc-500'
                }`}
              />
            </div>
            <div className="min-w-0">
              <h1 className="font-mono text-sm sm:text-base font-bold tracking-[0.12em] uppercase text-zinc-100 truncate">
                STROBOPULSE PRO
              </h1>
              <p className="font-mono text-[10px] tracking-wider uppercase text-zinc-500 truncate">
                YIN DSP · ±0.5¢ STUDIO INSTRUMENT TUNER
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
            <span className="hidden xs:inline-block rounded-md bg-black/40 border border-white/[0.06] px-2 py-1 text-zinc-400 tabular-nums-strict">
              {(diagnostics.sampleRate / 1000).toFixed(1)} kHz
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-semibold uppercase ${
                isRunning
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                  : 'bg-black/40 border-white/[0.06] text-zinc-500'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isRunning ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-600'
                }`}
              />
              {isRunning ? 'LIVE' : 'IDLE'}
            </span>
          </div>
        </header>

        {/* Recessed OLED Dual-Meter Display + VU Meter */}
        <OledDisplay
          status={status}
          reading={reading}
          readingRef={readingRef}
          settings={settings}
          diagnostics={diagnostics}
          debugEnabled={debugTone.enabled}
          onDisplayModeChange={(displayMode) => updateSettings({ displayMode })}
        />

        {/* Instrument Modes + Reference Tone String Buttons */}
        <InstrumentBar
          mode={settings.mode}
          contrabassLowC={settings.contrabassLowC}
          a4Hz={settings.a4Hz}
          matchedStringId={reading.matchedStringId}
          isLocked={reading.locked}
          activeReferenceStringId={activeReferenceStringId}
          onModeChange={(mode) => updateSettings({ mode })}
          onToggleContrabassLowC={(contrabassLowC) =>
            updateSettings({ contrabassLowC })
          }
          onToggleReferenceTone={toggleReferenceTone}
          onStopReferenceTone={stopReferenceTone}
        />

        {/* Tactile Stompbox Control Deck */}
        <ControlDeck
          status={status}
          error={error}
          errorDetail={errorDetail}
          mobileEnv={mobileEnv}
          settings={settings}
          diagnostics={diagnostics}
          devices={devices}
          debugEnabled={debugTone.enabled}
          onStart={start}
          onStop={stop}
          onUpdateSettings={updateSettings}
          onRefreshDevices={refreshDevices}
          onEnableDebugFallback={() => updateDebugTone({ enabled: true })}
        />

        {/* Collapsible Built-in Debug Tone Injector */}
        <DebugTonePanel
          debugTone={debugTone}
          onUpdateDebugTone={updateDebugTone}
        />

        {/* Subtle Chassis Footer + Mobile PWA Install Tip */}
        <footer className="space-y-1.5 px-1 pt-0.5 font-mono text-[10px] text-zinc-600">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>HP 25Hz · LP {diagnostics.lowPassHz}Hz · YIN CMNDF + Parabolic</span>
            <span>
              {mobileEnv.isStandalonePwa
                ? 'PWA 独立应用模式'
                : 'PWA 离线就绪 · 低延迟环形缓冲'}
            </span>
          </div>
          {mobileEnv.isMobile && !mobileEnv.isStandalonePwa && (
            <p className="text-[10px] text-zinc-500 leading-relaxed">
              {mobileEnv.isIOS
                ? 'iOS 离线安装：在 Safari 点击底部「分享」→「添加到主屏幕」即可像原生 App 一样全屏离线使用。'
                : 'Android 离线安装：在 Chrome 点击右上角菜单 →「添加到主屏幕 / 安装应用」即可离线使用。'}
            </p>
          )}
        </footer>
      </main>
    </div>
  );
}

export default App;

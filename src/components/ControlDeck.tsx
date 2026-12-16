import {
  AlertTriangle,
  Bell,
  BellOff,
  Cpu,
  Mic,
  MicOff,
  Minus,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type {
  AudioDeviceOption,
  MicrophoneErrorDetail,
  MobileEnvironmentInfo,
  TunerEngineDiagnostics,
  TunerSettings,
  TunerStatus,
  WindowSizeMode,
} from '@shared/types';

interface ControlDeckProps {
  status: TunerStatus;
  error: string | null;
  errorDetail: MicrophoneErrorDetail | null;
  mobileEnv: MobileEnvironmentInfo;
  settings: TunerSettings;
  diagnostics: TunerEngineDiagnostics;
  devices: AudioDeviceOption[];
  debugEnabled: boolean;
  onStart: () => Promise<void>;
  onStop: () => Promise<void>;
  onUpdateSettings: (patch: Partial<TunerSettings>) => void;
  onRefreshDevices: () => Promise<void>;
  onEnableDebugFallback: () => void;
}

const A4_QUICK_PRESETS = [432, 440, 442];
const WINDOW_OPTIONS: { id: WindowSizeMode; label: string }[] = [
  { id: 'auto', label: '自动' },
  { id: 4096, label: '4096' },
  { id: 8192, label: '8192' },
];

export function ControlDeck({
  status,
  error,
  errorDetail,
  mobileEnv,
  settings,
  diagnostics,
  devices,
  debugEnabled,
  onStart,
  onStop,
  onUpdateSettings,
  onRefreshDevices,
  onEnableDebugFallback,
}: ControlDeckProps) {
  const isRunning = status === 'running';
  const isStarting = status === 'starting';

  const handleTogglePower = () => {
    if (isRunning || isStarting) {
      void onStop();
    } else {
      void onStart();
    }
  };

  const showProactiveEnvNotice =
    !errorDetail &&
    !debugEnabled &&
    (mobileEnv.isInAppWebView ||
      !mobileEnv.isSecureContext ||
      mobileEnv.protocol === 'file:' ||
      mobileEnv.protocol === 'content:');

  return (
    <section className="space-y-3" aria-label="调音器核心硬件控制区">
      {/* Proactive Mobile Environment Notice (WeChat/QQ WebView or local file://) */}
      {showProactiveEnvNotice && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 space-y-1.5"
        >
          <div className="flex items-center gap-2 font-semibold text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {mobileEnv.isInAppWebView
                ? `检测到 ${mobileEnv.inAppName ?? '应用内置浏览器'}，麦克风权限可能受限`
                : '当前为非 HTTPS 环境，手机浏览器会阻止麦克风权限'}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-amber-100/85">
            {mobileEnv.isInAppWebView
              ? '建议点击右上角菜单，选择「在 Safari / Chrome 浏览器中打开」以正常授权麦克风并支持添加到主屏幕。'
              : '请通过 HTTPS 网址在 Safari（苹果）或 Chrome（安卓）中打开以启用麦克风；也可以直接点击下方使用内置测试音体验。'}
          </p>
        </div>
      )}

      {/* Primary Power Footswitch + Status Badges */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <button
          id="tuner-power-btn"
          type="button"
          disabled={isStarting}
          onClick={handleTogglePower}
          className={`flex-1 min-h-[48px] flex items-center justify-center gap-2.5 rounded-xl px-5 py-3.5 text-sm sm:text-base font-semibold tracking-wide border cursor-pointer disabled:opacity-60 ${
            isRunning
              ? 'stomp-btn-live border-emerald-400/40 text-white'
              : 'stomp-btn border-white/[0.1] text-zinc-100 hover:border-white/20'
          }`}
        >
          {isRunning ? (
            <>
              <MicOff className="h-4 w-4 sm:h-5 sm:w-5" />
              <span>停止调音</span>
              {debugEnabled && (
                <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[10px]">
                  DEBUG
                </span>
              )}
            </>
          ) : (
            <>
              <Mic className="h-4 w-4 sm:h-5 sm:w-5 text-emerald-400" />
              <span>{isStarting ? '正在初始化音频...' : '开始调音'}</span>
            </>
          )}
        </button>

        {/* Quick Hardware Status Pills: Wake Lock & Lock Chime */}
        <div className="grid grid-cols-2 sm:flex items-center gap-2">
          <div
            className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 border font-mono text-xs select-none ${
              diagnostics.wakeLockActive
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'panel-well border-white/[0.06] text-zinc-500'
            }`}
            title="调音时自动请求 Screen Wake Lock 防止屏幕熄灭"
          >
            <Sun className="h-3.5 w-3.5 shrink-0" />
            <span>{diagnostics.wakeLockActive ? '屏幕常亮' : '常亮待机'}</span>
          </div>

          <button
            id="toggle-lock-chime"
            type="button"
            onClick={() =>
              onUpdateSettings({ lockChimeEnabled: !settings.lockChimeEnabled })
            }
            className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 border font-mono text-xs cursor-pointer transition-colors ${
              settings.lockChimeEnabled
                ? 'hw-btn-active border-emerald-500/40 text-emerald-200'
                : 'hw-btn border-white/[0.06] text-zinc-400 hover:text-zinc-200'
            }`}
            title="音准锁定超过 0.6 秒时播放轻柔提示音"
          >
            {settings.lockChimeEnabled ? (
              <Bell className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <BellOff className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{settings.lockChimeEnabled ? '提示音开' : '提示音静音'}</span>
          </button>
        </div>
      </div>

      {/* Structured Error Guidance Banner (Android / iOS / Permission / HTTPS) */}
      {(errorDetail || error) && (
        <div
          id="tuner-error-banner"
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-3 text-xs text-rose-100 space-y-2"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="font-semibold text-rose-200">
                {errorDetail?.title ?? '无法启动音频输入'}
              </div>
              <p className="text-rose-100/90 leading-relaxed">
                {errorDetail?.message ?? error}
              </p>
              {errorDetail?.hint && (
                <p className="text-[11px] text-rose-200/80 leading-relaxed border-t border-rose-400/20 pt-1.5">
                  解决建议：{errorDetail.hint}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => void onStart()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/20 border border-rose-400/35 px-3 py-1.5 font-mono text-[11px] font-semibold text-rose-100 hover:bg-rose-500/30 cursor-pointer"
            >
              <Mic className="h-3.5 w-3.5" />
              重新授权麦克风
            </button>
            <button
              type="button"
              onClick={onEnableDebugFallback}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 border border-amber-400/35 px-3 py-1.5 font-mono text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 cursor-pointer"
            >
              <Cpu className="h-3.5 w-3.5" />
              免麦克风启用测试信号
            </button>
          </div>
        </div>
      )}

      {/* Two-Column Studio Parameter Deck */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* A4 Reference Pitch Calibration */}
        <div className="panel-well rounded-xl p-3 border border-white/[0.05] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              基准音高 / A4 CALIBRATION
            </span>
            <div className="flex items-center gap-1">
              {A4_QUICK_PRESETS.map((hz) => (
                <button
                  key={hz}
                  id={`a4-preset-${hz}`}
                  type="button"
                  onClick={() => onUpdateSettings({ a4Hz: hz })}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold cursor-pointer transition-colors ${
                    settings.a4Hz === hz
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                      : 'bg-zinc-900 text-zinc-400 border border-white/[0.06] hover:text-zinc-200'
                  }`}
                >
                  {hz}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              id="a4-dec"
              type="button"
              onClick={() =>
                onUpdateSettings({ a4Hz: Math.max(430, settings.a4Hz - 1) })
              }
              disabled={settings.a4Hz <= 430}
              className="hw-btn flex h-9 w-10 items-center justify-center rounded-lg border border-white/[0.07] text-zinc-200 disabled:opacity-35 cursor-pointer"
              aria-label="降低 A4 基准频率 1 Hz"
            >
              <Minus className="h-4 w-4" />
            </button>

            <div className="flex-1 rounded-lg bg-[#07090c] border border-white/[0.06] py-1.5 text-center font-mono">
              <span
                id="a4-value-display"
                className="text-base font-bold text-zinc-100 tabular-nums-strict"
              >
                {settings.a4Hz}
              </span>
              <span className="ml-1 text-xs text-zinc-500">Hz</span>
            </div>

            <button
              id="a4-inc"
              type="button"
              onClick={() =>
                onUpdateSettings({ a4Hz: Math.min(450, settings.a4Hz + 1) })
              }
              disabled={settings.a4Hz >= 450}
              className="hw-btn flex h-9 w-10 items-center justify-center rounded-lg border border-white/[0.07] text-zinc-200 disabled:opacity-35 cursor-pointer"
              aria-label="提高 A4 基准频率 1 Hz"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Audio Input Source Selector (Mic / USB Audio Interface) */}
        <div className="panel-well rounded-xl p-3 border border-white/[0.05] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              音频输入源 / AUDIO INPUT
            </span>
            <button
              id="refresh-devices-btn"
              type="button"
              onClick={() => void onRefreshDevices()}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
              title="重新扫描麦克风与外接声卡"
            >
              <RefreshCw className="h-3 w-3" />
              刷新
            </button>
          </div>

          <select
            id="audio-device-select"
            value={settings.selectedDeviceId}
            onChange={(e) =>
              onUpdateSettings({ selectedDeviceId: e.target.value })
            }
            className="w-full h-9 rounded-lg bg-[#07090c] border border-white/[0.08] px-2.5 text-xs font-medium text-zinc-200 focus:outline-none focus:border-emerald-500/50"
            aria-label="选择音频输入设备"
          >
            <option value="default">系统默认输入（麦克风 / 声卡）</option>
            {devices.map((dev) => (
              <option key={dev.deviceId} value={dev.deviceId}>
                {dev.label}
              </option>
            ))}
          </select>

          <p className="font-mono text-[10px] text-zinc-500 truncate">
            RAW 直通：已关闭回声消除、降噪与自动增益 (AGC)
          </p>
        </div>
      </div>

      {/* DSP Fine Tuning Row: Noise Gate & Window Size */}
      <div className="panel-well rounded-xl p-3 border border-white/[0.05] grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-center">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between font-mono text-[11px]">
            <span className="inline-flex items-center gap-1.5 uppercase tracking-wider text-zinc-400">
              <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
              静音门限 / NOISE GATE
            </span>
            <span className="font-semibold text-amber-300 tabular-nums-strict">
              {settings.noiseGateDb} dBFS
            </span>
          </div>
          <input
            id="noise-gate-slider"
            type="range"
            min={-72}
            max={-18}
            step={1}
            value={settings.noiseGateDb}
            onChange={(e) =>
              onUpdateSettings({ noiseGateDb: Number(e.target.value) })
            }
            className="studio-slider w-full"
            aria-label="静音门限灵敏度"
          />
        </div>

        {/* DSP Window Size Selector */}
        <div className="flex items-center justify-between sm:justify-end gap-2">
          <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            采样窗口
          </span>
          <div
            className="inline-flex rounded-lg bg-[#07090c] p-0.5 border border-white/[0.07]"
            role="group"
            aria-label="YIN 采样窗口长度"
          >
            {WINDOW_OPTIONS.map((opt) => {
              const selected = settings.windowSizeMode === opt.id;
              return (
                <button
                  key={String(opt.id)}
                  id={`window-${opt.id}`}
                  type="button"
                  onClick={() => onUpdateSettings({ windowSizeMode: opt.id })}
                  className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium cursor-pointer transition-colors ${
                    selected
                      ? 'bg-zinc-700/80 text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

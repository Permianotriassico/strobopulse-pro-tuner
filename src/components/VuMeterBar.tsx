import { useEffect, useRef } from 'react';
import type { PitchReading } from '@shared/types';

interface VuMeterBarProps {
  readingRef: { current: PitchReading };
  noiseGateDb: number;
  currentDbFs: number;
  isRunning: boolean;
}

const MIN_DB = -72;
const MAX_DB = 0;

function dbToNorm(db: number): number {
  return Math.max(0, Math.min(1, (db - MIN_DB) / (MAX_DB - MIN_DB)));
}

export function VuMeterBar({
  readingRef,
  noiseGateDb,
  currentDbFs,
  isRunning,
}: VuMeterBarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const gateDbRef = useRef(noiseGateDb);
  gateDbRef.current = noiseGateDb;

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 400;
    const height = 16;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(160, Math.floor(rect.width));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;
    let lastTime = performance.now();
    let displayLevel = 0;
    let peakLevel = 0;
    let peakHoldTimer = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const db = readingRef.current.dbFs;
      const targetLevel = db <= -90 ? 0 : dbToNorm(db);

      // Fast attack, smooth ballistics decay
      const attackK = 1 - Math.exp(-32 * dt);
      const decayK = 1 - Math.exp(-9 * dt);
      displayLevel +=
        (targetLevel - displayLevel) *
        (targetLevel > displayLevel ? attackK : decayK);

      if (displayLevel >= peakLevel) {
        peakLevel = displayLevel;
        peakHoldTimer = 0.7;
      } else if (peakHoldTimer > 0) {
        peakHoldTimer -= dt;
      } else {
        peakLevel = Math.max(displayLevel, peakLevel - 0.35 * dt);
      }

      const gateNorm = dbToNorm(gateDbRef.current);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const segCount = Math.max(24, Math.min(48, Math.floor(width / 9)));
      const gap = 2;
      const segW = (width - gap * (segCount - 1)) / segCount;
      const barY = 3;
      const barH = 10;

      for (let i = 0; i < segCount; i++) {
        const segNorm = (i + 1) / segCount;
        const x = i * (segW + gap);
        const lit = segNorm <= displayLevel + 0.005;
        const isPeak =
          peakLevel > 0.03 &&
          Math.abs(segNorm - peakLevel) <= 1 / segCount &&
          !lit;

        let litColor = '#10b981'; // Emerald nominal
        if (segNorm > 0.88) {
          litColor = '#f43f5e'; // Red clip zone (> -9 dBFS)
        } else if (segNorm > 0.7) {
          litColor = '#f59e0b'; // Amber hot zone (-22 to -9 dBFS)
        } else if (segNorm < gateNorm) {
          litColor = '#475569'; // Below noise gate muted slate
        }

        ctx.fillStyle = lit
          ? litColor
          : isPeak
            ? 'rgba(226, 232, 240, 0.75)'
            : 'rgba(255, 255, 255, 0.055)';

        ctx.beginPath();
        ctx.roundRect(x, barY, Math.max(1.5, segW), barH, 1.5);
        ctx.fill();
      }

      // Noise Gate Threshold vertical marker line
      const gateX = Math.round(gateNorm * width) + 0.5;
      ctx.beginPath();
      ctx.moveTo(gateX, 0);
      ctx.lineTo(gateX, height);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Tiny top marker cap for noise gate
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(gateX, 4);
      ctx.lineTo(gateX - 3, 0);
      ctx.lineTo(gateX + 3, 0);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [readingRef]);

  const dbLabel =
    !isRunning || currentDbFs <= -90
      ? '-∞ dB'
      : `${currentDbFs.toFixed(1)} dB`;

  const gateOpen = isRunning && currentDbFs >= noiseGateDb;

  return (
    <div className="space-y-1.5" aria-label="实时输入电平条">
      <div className="flex items-center justify-between text-[11px] font-mono tracking-wide">
        <div className="flex items-center gap-2 text-zinc-400">
          <span className="uppercase text-zinc-500">IN VU</span>
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ${
              gateOpen
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-zinc-800/80 text-zinc-500'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                gateOpen ? 'bg-emerald-400' : 'bg-zinc-600'
              }`}
            />
            GATE {noiseGateDb} dB
          </span>
        </div>
        <span className="tabular-nums-strict text-zinc-300">{dbLabel}</span>
      </div>
      <div ref={containerRef} className="w-full">
        <canvas ref={canvasRef} className="block w-full" />
      </div>
      <div className="flex justify-between font-mono text-[9px] text-zinc-600 select-none">
        <span>-72</span>
        <span>-54</span>
        <span>-36</span>
        <span>-18</span>
        <span>-6</span>
        <span className="text-rose-500/70">0 dB</span>
      </div>
    </div>
  );
}

import { useEffect, useRef } from 'react';
import type { PitchReading } from '@shared/types';

interface StrobeBarCanvasProps {
  readingRef: { current: PitchReading };
  tall?: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getStrobePalette(cents: number, active: boolean, locked: boolean) {
  if (!active) {
    return {
      main: 'rgba(148, 163, 184, 0.14)',
      sub: 'rgba(148, 163, 184, 0.08)',
      glow: 'rgba(148, 163, 184, 0)',
    };
  }
  const abs = Math.abs(cents);
  if (locked || abs <= 3) {
    return {
      main: locked ? '#10b981' : 'rgba(16, 185, 129, 0.88)',
      sub: locked ? 'rgba(52, 211, 153, 0.72)' : 'rgba(16, 185, 129, 0.5)',
      glow: locked ? 'rgba(16, 185, 129, 0.25)' : 'rgba(16, 185, 129, 0.14)',
    };
  }
  if (cents < 0) {
    return {
      main: '#f59e0b',
      sub: 'rgba(251, 191, 36, 0.55)',
      glow: 'rgba(245, 158, 11, 0.16)',
    };
  }
  return {
    main: '#f43f5e',
    sub: 'rgba(251, 113, 133, 0.55)',
    glow: 'rgba(244, 63, 94, 0.16)',
  };
}

export function StrobeBarCanvas({
  readingRef,
  tall = false,
}: StrobeBarCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 520;
    let height = tall ? 88 : 54;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(220, Math.floor(rect.width));
      height = tall ? 88 : 54;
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
    let phase = 0; // Normalized strobe phase in cycles
    let smoothedVelocity = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const r = readingRef.current;
      // Deadzone < 0.15 cents stops optical motion completely for razor-sharp intonation lock
      const effectiveCents = r.active
        ? Math.abs(r.cents) < 0.15
          ? 0
          : clamp(r.cents, -50, 50)
        : 0;

      // Negative cents (flat) => scroll LEFT; Positive cents (sharp) => scroll RIGHT
      const targetVelocity =
        effectiveCents === 0
          ? 0
          : Math.sign(effectiveCents) *
            Math.pow(Math.abs(effectiveCents), 0.88) *
            0.22;

      const velK = 1 - Math.exp(-16 * dt);
      smoothedVelocity += (targetVelocity - smoothedVelocity) * velK;
      if (Math.abs(smoothedVelocity) < 0.0005 && targetVelocity === 0) {
        smoothedVelocity = 0;
      }

      phase = (phase + smoothedVelocity * dt) % 1;
      if (phase < 0) phase += 1;

      const palette = getStrobePalette(r.cents, r.active, r.locked);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Recessed optical strobe housing
      const padX = 2;
      const innerW = width - padX * 2;
      const topY = 8;
      const mainH = tall ? 38 : 22;
      const gapY = 4;
      const subY = topY + mainH + gapY;
      const subH = tall ? 20 : 12;

      // Background dark track
      ctx.fillStyle = '#040608';
      ctx.fillRect(padX, topY, innerW, mainH + gapY + subH);

      // Clip to strobe aperture
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(padX, topY, innerW, mainH + gapY + subH, 5);
      ctx.clip();

      // Subtle background luminescence when active
      if (r.active) {
        ctx.fillStyle = palette.glow;
        ctx.fillRect(padX, topY, innerW, mainH + gapY + subH);
      }

      // Band 1: Primary coarse strobe blocks
      const primaryPeriod = Math.max(46, Math.round(innerW / 8));
      const primaryBlockW = primaryPeriod * 0.48;
      const primaryOffset = phase * primaryPeriod;

      ctx.fillStyle = palette.main;
      for (
        let x = padX - primaryPeriod + primaryOffset;
        x < width + primaryPeriod;
        x += primaryPeriod
      ) {
        ctx.beginPath();
        ctx.roundRect(x, topY + 2, primaryBlockW, mainH - 4, 2.5);
        ctx.fill();
      }

      // Band 2: Fine harmonic sub-band (2x spatial density, Peterson-style)
      const subPeriod = primaryPeriod * 0.5;
      const subBlockW = subPeriod * 0.44;
      const subOffset = ((phase * 2) % 1) * subPeriod;

      ctx.fillStyle = palette.sub;
      for (
        let x = padX - subPeriod + subOffset;
        x < width + subPeriod;
        x += subPeriod
      ) {
        ctx.beginPath();
        ctx.roundRect(x, subY + 1, subBlockW, subH - 2, 2);
        ctx.fill();
      }

      // Horizontal separator line between bands
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillRect(padX, topY + mainH, innerW, gapY);

      // Edge optical vignette (glass tunnel depth)
      const leftGrad = ctx.createLinearGradient(padX, 0, padX + 44, 0);
      leftGrad.addColorStop(0, 'rgba(5, 7, 9, 0.94)');
      leftGrad.addColorStop(1, 'rgba(5, 7, 9, 0)');
      ctx.fillStyle = leftGrad;
      ctx.fillRect(padX, topY, 44, mainH + gapY + subH);

      const rightGrad = ctx.createLinearGradient(width - padX - 44, 0, width - padX, 0);
      rightGrad.addColorStop(0, 'rgba(5, 7, 9, 0)');
      rightGrad.addColorStop(1, 'rgba(5, 7, 9, 0.94)');
      ctx.fillStyle = rightGrad;
      ctx.fillRect(width - padX - 44, topY, 44, mainH + gapY + subH);

      ctx.restore();

      // Subtle bezel border around strobe window
      ctx.beginPath();
      ctx.roundRect(padX + 0.5, topY + 0.5, innerW - 1, mainH + gapY + subH - 1, 5);
      ctx.strokeStyle = r.locked
        ? 'rgba(16, 185, 129, 0.55)'
        : 'rgba(255, 255, 255, 0.09)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Center alignment index ticks above and below strobe band
      const cx = width / 2;
      ctx.fillStyle = r.locked ? '#10b981' : 'rgba(226, 232, 240, 0.7)';
      // Top triangle pointer
      ctx.beginPath();
      ctx.moveTo(cx, topY - 1);
      ctx.lineTo(cx - 4, topY - 6);
      ctx.lineTo(cx + 4, topY - 6);
      ctx.closePath();
      ctx.fill();
      // Bottom triangle pointer
      const bottomY = topY + mainH + gapY + subH;
      ctx.beginPath();
      ctx.moveTo(cx, bottomY + 1);
      ctx.lineTo(cx - 4, bottomY + 6);
      ctx.lineTo(cx + 4, bottomY + 6);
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
  }, [readingRef, tall]);

  return (
    <div
      ref={containerRef}
      className="relative w-full select-none overflow-hidden"
      aria-label="光学频闪带"
    >
      <canvas ref={canvasRef} className="block w-full" />
    </div>
  );
}

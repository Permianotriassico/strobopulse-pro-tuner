import { useEffect, useRef } from 'react';
import type { PitchReading } from '@shared/types';

interface NeedleMeterCanvasProps {
  readingRef: { current: PitchReading };
  compact?: boolean;
}

const MAX_CENTS = 50;
const HALF_ANGLE_RAD = (54 * Math.PI) / 180;
const TOP_ANGLE = -Math.PI / 2;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number
): string {
  const k = clamp(t, 0, 1);
  const r = Math.round(lerp(c1[0], c2[0], k));
  const g = Math.round(lerp(c1[1], c2[1], k));
  const b = Math.round(lerp(c1[2], c2[2], k));
  return `rgb(${r}, ${g}, ${b})`;
}

const COLOR_FLAT: [number, number, number] = [245, 158, 11]; // Amber #f59e0b
const COLOR_SHARP: [number, number, number] = [244, 63, 94]; // Coral #f43f5e
const COLOR_TUNE: [number, number, number] = [16, 185, 129]; // Emerald #10b981

function getPitchColor(cents: number, active: boolean): string {
  if (!active) return 'rgb(113, 124, 142)';
  const abs = Math.abs(cents);
  if (abs <= 3) return 'rgb(16, 185, 129)';
  const target = cents < 0 ? COLOR_FLAT : COLOR_SHARP;
  const blend = clamp((abs - 3) / 7, 0, 1);
  return lerpColor(COLOR_TUNE, target, blend);
}

export function NeedleMeterCanvas({
  readingRef,
  compact = false,
}: NeedleMeterCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 520;
    let height = compact ? 152 : 192;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(240, Math.floor(rect.width));
      height = compact ? 152 : Math.min(204, Math.max(168, Math.round(width * 0.34)));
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
    let displayCents = 0;
    let displayAlpha = 0.25;
    let displayLock = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const r = readingRef.current;
      const targetCents = r.active ? clamp(r.cents, -MAX_CENTS, MAX_CENTS) : 0;
      const targetAlpha = r.active ? 1 : 0.22;
      const targetLock = r.active ? r.lockProgress : 0;

      // Fast, critically damped exponential smoothing at 60fps
      const smoothK = 1 - Math.exp(-20 * dt);
      const alphaK = 1 - Math.exp(-10 * dt);
      displayCents += (targetCents - displayCents) * smoothK;
      displayAlpha += (targetAlpha - displayAlpha) * alphaK;
      displayLock += (targetLock - displayLock) * smoothK;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const topMargin = compact ? 38 : 42;
      const labelPad = compact ? 22 : 24;
      const maxRadiusByWidth =
        (width / 2 - 18) / Math.sin(HALF_ANGLE_RAD) - labelPad;
      const maxRadiusByHeight = (height - topMargin - 10) / 0.64;
      const radius = Math.max(88, Math.min(maxRadiusByWidth, maxRadiusByHeight));
      const cy = topMargin + radius;

      const startAngle = TOP_ANGLE - HALF_ANGLE_RAD;
      const endAngle = TOP_ANGLE + HALF_ANGLE_RAD;
      const centsToAngle = (c: number) =>
        TOP_ANGLE + (clamp(c, -MAX_CENTS, MAX_CENTS) / MAX_CENTS) * HALF_ANGLE_RAD;

      // 1. Subtle recessed base track arc
      ctx.beginPath();
      ctx.arc(cx, cy, radius, startAngle, endAngle);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.stroke();

      // 2. +/- 3 cents center target zone arc
      const inTuneStart = centsToAngle(-3);
      const inTuneEnd = centsToAngle(3);
      ctx.beginPath();
      ctx.arc(cx, cy, radius, inTuneStart, inTuneEnd);
      ctx.strokeStyle = r.locked
        ? 'rgba(16, 185, 129, 0.95)'
        : r.inTune
          ? 'rgba(16, 185, 129, 0.65)'
          : 'rgba(16, 185, 129, 0.25)';
      ctx.lineWidth = r.locked ? 8 : 6;
      ctx.lineCap = 'butt';
      ctx.stroke();

      // 3. Active deviation trace from 0 to current needle position
      const needleAngle = centsToAngle(displayCents);
      const pitchColor = getPitchColor(displayCents, r.active);
      if (r.active && Math.abs(displayCents) > 0.4) {
        ctx.beginPath();
        if (displayCents < 0) {
          ctx.arc(cx, cy, radius, needleAngle, TOP_ANGLE);
        } else {
          ctx.arc(cx, cy, radius, TOP_ANGLE, needleAngle);
        }
        ctx.strokeStyle = pitchColor;
        ctx.globalAlpha = 0.55 * displayAlpha;
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // 4. Calibrated scale ticks (-50 to +50 every 2.5 cents)
      const labelFont = compact ? '600 10px "JetBrains Mono", monospace' : '600 11px "JetBrains Mono", monospace';
      ctx.font = labelFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let c = -50; c <= 50; c += 2.5) {
        const angle = centsToAngle(c);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);

        const isZero = c === 0;
        const isMajor = c % 10 === 0 || Math.abs(c) === 25;
        const isMedium = c % 5 === 0;
        const isLockEdge = Math.abs(c) === 3;

        if (!isZero && !isMajor && !isMedium && !isLockEdge && c % 2.5 !== 0) {
          continue;
        }

        let innerOffset = 8;
        let outerOffset = 14;
        let tickWidth = 1;
        let tickColor = 'rgba(161, 172, 190, 0.24)';

        if (isZero) {
          innerOffset = 6;
          outerOffset = 22;
          tickWidth = 2.4;
          tickColor = r.inTune ? '#10b981' : 'rgba(228, 234, 244, 0.85)';
        } else if (isMajor) {
          innerOffset = 8;
          outerOffset = 19;
          tickWidth = 1.6;
          tickColor = 'rgba(203, 213, 225, 0.52)';
        } else if (isMedium) {
          innerOffset = 9;
          outerOffset = 16;
          tickWidth = 1.2;
          tickColor = 'rgba(161, 172, 190, 0.34)';
        }

        const r1 = radius - innerOffset;
        const r2 = radius + outerOffset - 10;

        ctx.beginPath();
        ctx.moveTo(cx + cos * r1, cy + sin * r1);
        ctx.lineTo(cx + cos * r2, cy + sin * r2);
        ctx.strokeStyle = tickColor;
        ctx.lineWidth = tickWidth;
        ctx.stroke();

        // Numeric labels at -50, -25, -10, 0, +10, +25, +50
        if (
          c === -50 ||
          c === -25 ||
          c === -10 ||
          c === 0 ||
          c === 10 ||
          c === 25 ||
          c === 50
        ) {
          const labelR = radius + (compact ? 21 : 24);
          const lx = cx + cos * labelR;
          const ly = cy + sin * labelR;
          const labelText = c > 0 ? `+${c}` : `${c}`;
          ctx.fillStyle = isZero
            ? r.locked
              ? '#10b981'
              : '#e2e8f0'
            : 'rgba(148, 163, 184, 0.65)';
          ctx.fillText(labelText, lx, ly);
        }
      }

      // 5. Center lock reticle diamond & progress halo at 0 cents
      const zeroX = cx;
      const zeroY = cy - radius - 10;
      if (displayLock > 0.02) {
        const haloR = 5 + displayLock * 4;
        ctx.beginPath();
        ctx.arc(zeroX, zeroY + 10, haloR, 0, Math.PI * 2);
        ctx.fillStyle = r.locked
          ? 'rgba(16, 185, 129, 0.28)'
          : 'rgba(16, 185, 129, 0.14)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.moveTo(zeroX, zeroY - 3);
      ctx.lineTo(zeroX + 4.5, zeroY + 2);
      ctx.lineTo(zeroX, zeroY + 7);
      ctx.lineTo(zeroX - 4.5, zeroY + 2);
      ctx.closePath();
      ctx.fillStyle = r.locked
        ? '#10b981'
        : r.inTune
          ? 'rgba(16, 185, 129, 0.78)'
          : 'rgba(148, 163, 184, 0.45)';
      ctx.fill();

      // 6. Precision Needle
      const needleLen = radius + 6;
      const tailLen = 14;
      const nCos = Math.cos(needleAngle);
      const nSin = Math.sin(needleAngle);
      const tipX = cx + nCos * needleLen;
      const tipY = cy + nSin * needleLen;
      const tailX = cx - nCos * tailLen;
      const tailY = cy - nSin * tailLen;

      // Subtle glow when active
      if (r.active) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(tipX, tipY);
        ctx.strokeStyle = pitchColor;
        ctx.globalAlpha = r.locked ? 0.45 : 0.28;
        ctx.lineWidth = r.locked ? 8 : 6;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
      }

      // Tapered precision needle shaft
      const perpX = -nSin;
      const perpY = nCos;
      const baseHalf = 2.6;
      const tipHalf = 0.8;

      ctx.beginPath();
      ctx.moveTo(cx + perpX * baseHalf, cy + perpY * baseHalf);
      ctx.lineTo(tipX + perpX * tipHalf, tipY + perpY * tipHalf);
      ctx.lineTo(tipX - perpX * tipHalf, tipY - perpY * tipHalf);
      ctx.lineTo(cx - perpX * baseHalf, cy - perpY * baseHalf);
      ctx.closePath();
      ctx.fillStyle = r.active ? pitchColor : 'rgba(148, 163, 184, 0.32)';
      ctx.fill();

      // Bright core tip highlight
      if (r.active) {
        ctx.beginPath();
        ctx.arc(tipX, tipY, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.88;
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // 7. Machined Pivot Hub (clipped naturally at bottom of canvas)
      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, Math.PI * 2);
      ctx.fillStyle = '#1e242e';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = r.active ? pitchColor : '#475569';
      ctx.fill();

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [readingRef, compact]);

  return (
    <div
      ref={containerRef}
      className="relative w-full select-none overflow-hidden"
      aria-label="高精度指针表盘"
    >
      <canvas ref={canvasRef} className="block w-full" />
    </div>
  );
}

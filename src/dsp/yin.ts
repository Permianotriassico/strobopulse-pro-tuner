import type { PitchDetectionResult, YinOptions } from '../../shared/types';

const DEFAULT_THRESHOLD = 0.14;
const DEFAULT_MIN_FREQUENCY = 25;
const DEFAULT_MAX_FREQUENCY = 4300;
const MIN_DB_FS = -96;

/**
 * Root-mean-square amplitude of a sample buffer.
 */
export function computeRms(buffer: Float32Array): number {
  if (buffer.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    const v = buffer[i];
    sum += v * v;
  }
  return Math.sqrt(sum / buffer.length);
}

/**
 * Convert linear RMS amplitude to dBFS, clamped to the -96 dBFS floor.
 */
export function rmsToDbFs(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return MIN_DB_FS;
  const db = 20 * Math.log10(rms);
  if (!Number.isFinite(db)) return MIN_DB_FS;
  return Math.max(MIN_DB_FS, Math.min(0, db));
}

/**
 * Convert dBFS to linear RMS amplitude.
 */
export function dbFsToRms(dbFs: number): number {
  if (!Number.isFinite(dbFs) || dbFs <= MIN_DB_FS) return 0;
  return Math.pow(10, dbFs / 20);
}

/**
 * Pure time-domain YIN pitch detector with CMNDF, anti-octave safeguard and
 * parabolic interpolation of the difference function.
 */
export function detectPitchYin(
  buffer: Float32Array,
  options: YinOptions,
): PitchDetectionResult {
  const sampleRate = options.sampleRate;
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  const maxFrequency = options.maxFrequency ?? DEFAULT_MAX_FREQUENCY;
  const minFrequency = options.minFrequency ?? DEFAULT_MIN_FREQUENCY;

  const rms = computeRms(buffer);

  if (options.rmsThreshold !== undefined && rms < options.rmsThreshold) {
    return { frequency: null, confidence: 0, cmndfMin: 1, rms };
  }

  const bufferLength = buffer.length;
  if (bufferLength < 8 || !(sampleRate > 0) || !(maxFrequency > 0) || !(minFrequency > 0)) {
    return { frequency: null, confidence: 0, cmndfMin: 1, rms };
  }

  const halfLen = Math.floor(bufferLength / 2);
  const minTau = Math.max(2, Math.floor(sampleRate / maxFrequency));
  const maxTau = Math.min(halfLen - 2, Math.ceil(sampleRate / minFrequency));
  const W = halfLen - 1;

  if (maxTau < minTau || W < 1) {
    return { frequency: null, confidence: 0, cmndfMin: 1, rms };
  }

  const d = new Float64Array(maxTau + 2);
  const cmndf = new Float64Array(maxTau + 2);

  // Difference function d[tau] for tau = 1..maxTau + 1.
  for (let tau = 1; tau <= maxTau + 1; tau++) {
    let sum = 0;
    for (let j = 0; j < W; j++) {
      const delta = buffer[j] - buffer[j + tau];
      sum += delta * delta;
    }
    d[tau] = sum;
  }

  // Cumulative mean normalized difference function.
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxTau + 1; tau++) {
    runningSum += d[tau];
    cmndf[tau] = runningSum > 0 ? (d[tau] * tau) / runningSum : 1;
  }

  // First dip below the absolute threshold, then walk to its local minimum.
  let tauEstimate = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmndf[tau] < threshold) {
      let t = tau;
      while (t + 1 <= maxTau && cmndf[t + 1] < cmndf[t]) {
        t++;
      }
      tauEstimate = t;
      break;
    }
  }

  if (tauEstimate === -1) {
    let globalMin = 1;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (cmndf[tau] < globalMin) globalMin = cmndf[tau];
    }
    return {
      frequency: null,
      confidence: Math.max(0, 1 - globalMin),
      cmndfMin: globalMin,
      rms,
    };
  }

  // Anti-octave-up safeguard: a strong 2nd/3rd harmonic can make YIN settle on
  // a shorter lag. Check multiple lags and promote when clearly cleaner.
  if (cmndf[tauEstimate] > 0.02) {
    const base = tauEstimate;
    const baseC = cmndf[base];
    for (const mult of [2, 3]) {
      const center = Math.round(base * mult);
      if (center > maxTau) continue;
      const radius = Math.max(2, Math.round(base * 0.03));
      const start = Math.max(minTau, center - radius);
      const end = Math.min(maxTau, center + radius);
      if (start > end) continue;
      let cand = start;
      let candC = cmndf[start];
      for (let tau = start + 1; tau <= end; tau++) {
        if (cmndf[tau] < candC) {
          candC = cmndf[tau];
          cand = tau;
        }
      }
      if (candC < baseC * 0.45 && candC < 0.06) {
        tauEstimate = cand;
        break;
      }
    }
  }

  const cmndfMin = cmndf[tauEstimate];

  // Refine to nearest local minimum of d within +/-1 sample.
  let tau = tauEstimate;
  let bestD = d[tau];
  for (let offset = -1; offset <= 1; offset += 2) {
    const cand = tauEstimate + offset;
    if (cand < minTau || cand > maxTau) continue;
    if (d[cand] < bestD) {
      bestD = d[cand];
      tau = cand;
    }
  }

  // Parabolic interpolation around (d[tau-1], d[tau], d[tau+1]).
  const dPrev = d[tau - 1];
  const dCurr = d[tau];
  const dNext = d[tau + 1];
  const denom = dPrev - 2 * dCurr + dNext;
  let shift = Math.abs(denom) > 1e-12 ? (0.5 * (dPrev - dNext)) / denom : 0;
  if (!Number.isFinite(shift)) shift = 0;
  if (shift < -0.5) shift = -0.5;
  if (shift > 0.5) shift = 0.5;

  const betterTau = tau + shift;
  const frequency = betterTau > 0 ? sampleRate / betterTau : null;

  return {
    frequency,
    confidence: Math.max(0, Math.min(1, 1 - cmndfMin)),
    cmndfMin,
    rms,
  };
}

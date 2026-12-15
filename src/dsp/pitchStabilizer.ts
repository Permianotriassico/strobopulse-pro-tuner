import type {
  PitchDetectionResult,
  PitchReading,
  TunerSettings,
} from '../../shared/types';
import { dbFsToRms, rmsToDbFs } from './yin';
import {
  frequencyToCents,
  matchPitchToMode,
} from './musicTheory';

const MEDIAN_WINDOW = 5;
const EMA_ALPHA_LARGE = 0.45;
const EMA_ALPHA_STEADY = 0.22;
const LARGE_SHIFT_CENTS = 15;
const NOTE_CHANGE_CENTS = 80;
const SILENCE_RESET_MS = 280;
const LOCK_THRESHOLD_CENTS = 3;
const LOCK_HYSTERESIS_CENTS = 3.3;
const LOCK_DURATION_MS = 600;
const OCTAVE_MAX_SUPPRESS_FRAMES = 4;
const DECAY_RMS_RATIO = 1.15;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function isOctaveMultiple(ratio: number): boolean {
  return (
    (ratio >= 1.9 && ratio <= 2.1) ||
    (ratio >= 0.47 && ratio <= 0.53) ||
    (ratio >= 2.88 && ratio <= 3.12)
  );
}

export class PitchStabilizer {
  private history: number[] = [];
  private emaFreq: number | null = null;
  private prevRms = 0;
  private gateOpen = false;
  private lastGateActiveMs: number | null = null;
  private octaveSuppressCount = 0;
  private locked = false;
  private inTuneSinceMs: number | null = null;

  reset(): void {
    this.history = [];
    this.emaFreq = null;
    this.prevRms = 0;
    this.gateOpen = false;
    this.lastGateActiveMs = null;
    this.octaveSuppressCount = 0;
    this.locked = false;
    this.inTuneSinceMs = null;
  }

  private resetPitchBuffers(): void {
    this.history = [];
    this.emaFreq = null;
    this.locked = false;
    this.inTuneSinceMs = null;
  }

  process(
    detection: PitchDetectionResult,
    settings: TunerSettings,
    timestampMs: number,
  ): { reading: PitchReading; justLocked: boolean } {
    const rms = detection.rms;
    const dbFs = rmsToDbFs(rms);
    const openThreshold = dbFsToRms(settings.noiseGateDb);
    const releaseThreshold = dbFsToRms(settings.noiseGateDb - 3);

    // Noise gate with 3 dB release hysteresis.
    if (!this.gateOpen) {
      if (rms >= openThreshold) this.gateOpen = true;
    } else if (rms < releaseThreshold) {
      this.gateOpen = false;
    }

    if (this.gateOpen) {
      this.lastGateActiveMs = timestampMs;
    } else if (
      this.lastGateActiveMs !== null &&
      timestampMs - this.lastGateActiveMs > SILENCE_RESET_MS
    ) {
      this.resetPitchBuffers();
      this.octaveSuppressCount = 0;
      this.lastGateActiveMs = null;
    }

    const hasPitch =
      this.gateOpen &&
      detection.frequency !== null &&
      Number.isFinite(detection.frequency) &&
      detection.frequency > 0;

    if (!hasPitch) {
      this.locked = false;
      this.inTuneSinceMs = null;
      this.prevRms = rms;
      const reading: PitchReading = {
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
        confidence: Math.max(0, Math.min(1, detection.confidence)),
        rms,
        dbFs,
        inTune: false,
        locked: false,
        lockProgress: 0,
        timestamp: timestampMs,
      };
      return { reading, justLocked: false };
    }

    let freq = detection.frequency as number;
    let held = false;

    // Decay anti-octave-jump guard.
    if (this.emaFreq !== null && this.emaFreq > 0) {
      const ratio = freq / this.emaFreq;
      const decayCondition = rms <= this.prevRms * DECAY_RMS_RATIO;
      if (decayCondition && isOctaveMultiple(ratio)) {
        this.octaveSuppressCount++;
        if (this.octaveSuppressCount <= OCTAVE_MAX_SUPPRESS_FRAMES) {
          freq = this.emaFreq;
          held = true;
        } else {
          // Persistent octave shift: accept the new pitch and restart tracking.
          this.octaveSuppressCount = 0;
          this.history = [freq];
          this.emaFreq = freq;
          this.locked = false;
          this.inTuneSinceMs = null;
        }
      } else {
        this.octaveSuppressCount = 0;
      }
    } else {
      this.octaveSuppressCount = 0;
    }

    if (!held) {
      // Reset median & EMA immediately on a genuine note change (> 80 cents).
      if (this.emaFreq !== null && this.emaFreq > 0) {
        const deltaCents = Math.abs(frequencyToCents(freq, this.emaFreq));
        const ratio = freq / this.emaFreq;
        if (deltaCents > NOTE_CHANGE_CENTS && !isOctaveMultiple(ratio)) {
          this.history = [];
          this.emaFreq = null;
          this.locked = false;
          this.inTuneSinceMs = null;
        }
      }

      // 5-frame median filter.
      this.history.push(freq);
      if (this.history.length > MEDIAN_WINDOW) {
        this.history.shift();
      }
      const med = median(this.history);

      // Adaptive EMA smoothing on the median output.
      if (this.emaFreq === null) {
        this.emaFreq = med;
      } else {
        const deltaCents = Math.abs(frequencyToCents(med, this.emaFreq));
        const alpha =
          deltaCents > LARGE_SHIFT_CENTS ? EMA_ALPHA_LARGE : EMA_ALPHA_STEADY;
        this.emaFreq = this.emaFreq + alpha * (med - this.emaFreq);
      }
    }

    const stabilizedFreq = this.emaFreq as number;
    const match = matchPitchToMode(
      stabilizedFreq,
      settings.mode,
      settings.a4Hz,
      settings.contrabassLowC,
    );

    // Pitch lock with +/-3 cent entry, +/-3.3 cent release hysteresis.
    const absCents = Math.abs(match.cents);
    const withinTolerance = this.locked
      ? absCents <= LOCK_HYSTERESIS_CENTS
      : absCents <= LOCK_THRESHOLD_CENTS;
    const inTune = withinTolerance;

    const wasLocked = this.locked;
    let lockProgress = 0;
    if (inTune) {
      if (this.inTuneSinceMs === null) {
        this.inTuneSinceMs = timestampMs;
      }
      lockProgress = Math.min(
        1,
        Math.max(0, (timestampMs - this.inTuneSinceMs) / LOCK_DURATION_MS),
      );
      this.locked = lockProgress >= 1;
    } else {
      this.locked = false;
      this.inTuneSinceMs = null;
    }
    const justLocked = !wasLocked && this.locked;

    this.prevRms = rms;

    const reading: PitchReading = {
      active: true,
      frequency: stabilizedFreq,
      rawFrequency: detection.frequency,
      noteName: match.noteName,
      octave: match.octave,
      fullNote: match.fullNote,
      midi: match.midi,
      cents: match.cents,
      targetFrequency: match.targetFrequency,
      matchedStringId: match.matchedStringId,
      matchedStringLabel: match.matchedStringLabel,
      confidence: Math.max(0, Math.min(1, detection.confidence)),
      rms,
      dbFs,
      inTune,
      locked: this.locked,
      lockProgress,
      timestamp: timestampMs,
    };

    return { reading, justLocked };
  }
}

import { describe, expect, it } from 'vitest';
import type {
  PitchDetectionResult,
  TunerSettings,
} from '../../../shared/types';
import { DEFAULT_TUNER_SETTINGS } from '../../../shared/types';
import {
  computeRms,
  dbFsToRms,
  detectPitchYin,
  rmsToDbFs,
} from '../yin';
import {
  CONTRABASS_LOW_C_STRING,
  INSTRUMENT_PRESET_LIST,
  INSTRUMENT_PRESETS,
  frequencyToCents,
  getPresetStrings,
  matchPitchToMode,
  midiToFrequency,
  midiToNoteParts,
  resolveEffectiveWindowSize,
} from '../musicTheory';
import { PitchStabilizer } from '../pitchStabilizer';

const SR_48K = 48000;
const SR_44K = 44100;

function generateSine(
  frequency: number,
  sampleRate: number,
  length: number,
  amplitude = 0.7,
): Float32Array {
  const out = new Float32Array(length);
  const omega = (2 * Math.PI * frequency) / sampleRate;
  for (let i = 0; i < length; i++) {
    out[i] = amplitude * Math.sin(omega * i);
  }
  return out;
}

function generatePlucked(
  frequency: number,
  sampleRate: number,
  length: number,
  amplitude = 0.8,
): Float32Array {
  const out = new Float32Array(length);
  const omega = (2 * Math.PI * frequency) / sampleRate;
  for (let i = 0; i < length; i++) {
    const p = omega * i;
    const raw =
      1.0 * Math.sin(p) + 0.85 * Math.sin(2 * p) + 0.55 * Math.sin(3 * p);
    out[i] = amplitude * 0.5 * raw;
  }
  return out;
}

/**
 * Extreme bass waveform where the 2nd harmonic exceeds the fundamental.
 */
function generateHeavyHarmonic(
  frequency: number,
  sampleRate: number,
  length: number,
): Float32Array {
  const out = new Float32Array(length);
  const omega = (2 * Math.PI * frequency) / sampleRate;
  for (let i = 0; i < length; i++) {
    const p = omega * i;
    const raw =
      0.7 * Math.sin(p) + 1.0 * Math.sin(2 * p) + 0.6 * Math.sin(3 * p);
    out[i] = 0.25 * raw;
  }
  return out;
}

function windowForFrequency(freq: number): 4096 | 8192 {
  return freq <= 60 ? 8192 : 4096;
}

function detect(
  buffer: Float32Array,
  sampleRate: number,
  threshold = 0.14,
): PitchDetectionResult {
  return detectPitchYin(buffer, {
    sampleRate,
    threshold,
    minFrequency: 25,
    maxFrequency: 4300,
  });
}

describe('YIN RMS and dBFS helpers', () => {
  it('computes RMS of a full-scale sine accurately', () => {
    const buf = generateSine(440, SR_48K, 4096, 1);
    expect(computeRms(buf)).toBeCloseTo(Math.SQRT1_2, 3);
  });

  it('converts dBFS to RMS and back', () => {
    expect(rmsToDbFs(1)).toBeCloseTo(0, 6);
    expect(rmsToDbFs(0.1)).toBeCloseTo(-20, 6);
    expect(dbFsToRms(-20)).toBeCloseTo(0.1, 6);
    expect(rmsToDbFs(0)).toBe(-96);
    expect(dbFsToRms(-96)).toBe(0);
  });
});

describe('YIN pure sine accuracy', () => {
  const cases: Array<{ name: string; freq: number; window: 4096 | 8192 }> = [
    { name: 'B0 30.87 Hz', freq: 30.87, window: 8192 },
    { name: 'E1 41.20 Hz', freq: 41.2, window: 8192 },
    { name: 'E2 82.41 Hz', freq: 82.41, window: 4096 },
    { name: 'A4 440.00 Hz', freq: 440, window: 4096 },
    { name: 'A0 27.50 Hz', freq: 27.5, window: 8192 },
  ];

  for (const sampleRate of [SR_48K, SR_44K]) {
    for (const c of cases) {
      it(`${c.name} @ ${sampleRate} Hz within 0.5 cents`, () => {
        const buf = generateSine(c.freq, sampleRate, c.window);
        const result = detect(buf, sampleRate);
        expect(result.frequency).not.toBeNull();
        const detected = result.frequency as number;
        const errorCents = Math.abs(frequencyToCents(detected, c.freq));
        expect(errorCents).toBeLessThanOrEqual(0.5);
      });
    }
  }
});

describe('YIN harmonic-rich plucked waveforms', () => {
  const cases: Array<{ name: string; freq: number; window: 4096 | 8192 }> = [
    { name: 'B0 30.87 Hz', freq: 30.87, window: 8192 },
    { name: 'E1 41.20 Hz', freq: 41.2, window: 8192 },
    { name: 'E2 82.41 Hz', freq: 82.41, window: 4096 },
    { name: 'A4 440.00 Hz', freq: 440, window: 4096 },
    { name: 'A0 27.50 Hz', freq: 27.5, window: 8192 },
  ];

  for (const sampleRate of [SR_48K, SR_44K]) {
    for (const c of cases) {
      it(`plucked ${c.name} @ ${sampleRate} Hz within 0.5 cents, no octave jump`, () => {
        const buf = generatePlucked(c.freq, sampleRate, c.window);
        const result = detect(buf, sampleRate);
        expect(result.frequency).not.toBeNull();
        const detected = result.frequency as number;
        expect(frequencyToCents(detected, c.freq)).toBeGreaterThanOrEqual(-0.5);
        expect(frequencyToCents(detected, c.freq)).toBeLessThanOrEqual(0.5);
      });

      it(`extreme 2nd-harmonic ${c.name} @ ${sampleRate} Hz within 0.5 cents, no octave jump`, () => {
        const buf = generateHeavyHarmonic(c.freq, sampleRate, c.window);
        const result = detect(buf, sampleRate);
        expect(result.frequency).not.toBeNull();
        const detected = result.frequency as number;
        expect(frequencyToCents(detected, c.freq)).toBeGreaterThanOrEqual(-0.5);
        expect(frequencyToCents(detected, c.freq)).toBeLessThanOrEqual(0.5);
      });
    }
  }
});

describe('YIN +15 cents detune accuracy', () => {
  const cases = [
    { name: 'B0', freq: 30.87 },
    { name: 'E1', freq: 41.2 },
    { name: 'E2', freq: 82.41 },
    { name: 'A4', freq: 440 },
  ];

  for (const c of cases) {
    const detuned = c.freq * Math.pow(2, 15 / 1200);
    const window = windowForFrequency(c.freq);

    it(`pure detuned ${c.name} measures 15 +/- 0.5 cents`, () => {
      const buf = generateSine(detuned, SR_48K, window);
      const result = detect(buf, SR_48K);
      expect(result.frequency).not.toBeNull();
      const measured = frequencyToCents(result.frequency as number, c.freq);
      expect(Math.abs(measured - 15)).toBeLessThanOrEqual(0.5);
    });

    it(`plucked detuned ${c.name} measures 15 +/- 0.5 cents`, () => {
      const buf = generatePlucked(detuned, SR_48K, window);
      const result = detect(buf, SR_48K);
      expect(result.frequency).not.toBeNull();
      const measured = frequencyToCents(result.frequency as number, c.freq);
      expect(Math.abs(measured - 15)).toBeLessThanOrEqual(0.5);
    });
  }
});

describe('YIN silence and noise gate', () => {
  it('returns null frequency for silent buffers', () => {
    const buf = new Float32Array(4096);
    const result = detectPitchYin(buf, {
      sampleRate: SR_48K,
      rmsThreshold: dbFsToRms(-60),
    });
    expect(result.frequency).toBeNull();
    expect(result.confidence).toBe(0);
    expect(result.cmndfMin).toBe(1);
    expect(result.rms).toBe(0);
  });

  it('short-circuits below rmsThreshold', () => {
    const buf = generateSine(440, SR_48K, 4096, 0.0005);
    const result = detectPitchYin(buf, {
      sampleRate: SR_48K,
      rmsThreshold: 0.01,
    });
    expect(result.frequency).toBeNull();
  });

  it('returns null for deterministic unpitched noise', () => {
    const buf = new Float32Array(4096);
    let seed = 123456789;
    for (let i = 0; i < buf.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      buf[i] = ((seed / 0xffffffff) * 2 - 1) * 0.5;
    }
    const result = detect(buf, SR_48K);
    expect(result.frequency).toBeNull();
    expect(result.cmndfMin).toBeGreaterThan(0.14);
  });
});

describe('musicTheory calibration and presets', () => {
  it('calibrates A4 to 432 / 440 / 442 Hz', () => {
    for (const a4 of [432, 440, 442]) {
      expect(midiToFrequency(69, a4)).toBeCloseTo(a4, 10);
      const match = matchPitchToMode(a4, 'chromatic', a4, false);
      expect(match.fullNote).toBe('A4');
      expect(match.midi).toBe(69);
      expect(Math.abs(match.cents)).toBeLessThan(1e-9);
      expect(match.targetFrequency).toBeCloseTo(a4, 10);
    }
    expect(midiToFrequency(81, 440)).toBeCloseTo(880, 6);
    expect(frequencyToCents(880, 440)).toBeCloseTo(1200, 6);
  });

  it('converts MIDI to note parts with sharp/flat spelling', () => {
    expect(midiToNoteParts(69)).toEqual({
      noteName: 'A',
      octave: 4,
      fullNote: 'A4',
    });
    expect(midiToNoteParts(23)).toEqual({
      noteName: 'B',
      octave: 0,
      fullNote: 'B0',
    });
    expect(midiToNoteParts(24)).toEqual({
      noteName: 'C',
      octave: 1,
      fullNote: 'C1',
    });
    expect(midiToNoteParts(63, true).fullNote).toBe('Eb4');
  });

  it('defines all 8 instrument presets with correct tunings', () => {
    expect(INSTRUMENT_PRESET_LIST).toHaveLength(8);
    const expectedMidis: Record<string, number[]> = {
      chromatic: [],
      'guitar-standard': [40, 45, 50, 55, 59, 64],
      'guitar-drop-d': [38, 45, 50, 55, 59, 64],
      'guitar-eb': [39, 44, 49, 54, 58, 63],
      'bass-4': [28, 33, 38, 43],
      'bass-5': [23, 28, 33, 38, 43],
      'bass-6': [23, 28, 33, 38, 43, 48],
      contrabass: [28, 33, 38, 43],
    };
    for (const preset of INSTRUMENT_PRESET_LIST) {
      expect(INSTRUMENT_PRESETS[preset.id]).toBe(preset);
      const strings = getPresetStrings(preset.id, false);
      expect(strings.map((s) => s.midi)).toEqual(expectedMidis[preset.id]);
      // ids unique within preset
      expect(new Set(strings.map((s) => s.id)).size).toBe(strings.length);
    }
    expect(INSTRUMENT_PRESETS['guitar-eb'].preferFlats).toBe(true);
    expect(INSTRUMENT_PRESETS.chromatic.maxHz).toBe(4250);
    expect(INSTRUMENT_PRESETS['bass-4'].lowPassHz).toBe(500);
    expect(INSTRUMENT_PRESETS['bass-6'].lowPassHz).toBe(550);
    expect(INSTRUMENT_PRESETS.contrabass.lowPassHz).toBe(480);
  });

  it('toggles Contrabass Low C extension', () => {
    expect(CONTRABASS_LOW_C_STRING).toMatchObject({
      id: 'ext-C1',
      stringNumber: 'C',
      noteName: 'C',
      octave: 1,
      label: 'C1',
      midi: 24,
      isExtension: true,
    });
    const withoutLowC = getPresetStrings('contrabass', false);
    expect(withoutLowC).toHaveLength(4);
    expect(withoutLowC.some((s) => s.isExtension)).toBe(false);

    const withLowC = getPresetStrings('contrabass', true);
    expect(withLowC).toHaveLength(5);
    expect(withLowC[0].id).toBe('ext-C1');

    const c1Freq = midiToFrequency(24, 440);
    const matched = matchPitchToMode(c1Freq, 'contrabass', 440, true);
    expect(matched.matchedStringId).toBe('ext-C1');
    expect(matched.fullNote).toBe('C1');

    const noExtension = matchPitchToMode(c1Freq, 'contrabass', 440, false);
    expect(noExtension.matchedStringId).toBeNull();
    expect(noExtension.fullNote).toBe('C1');
  });

  it('resolves auto window size: 8192 for bass/contrabass, 4096 otherwise', () => {
    expect(resolveEffectiveWindowSize('bass-4', 'auto')).toBe(8192);
    expect(resolveEffectiveWindowSize('bass-5', 'auto')).toBe(8192);
    expect(resolveEffectiveWindowSize('bass-6', 'auto')).toBe(8192);
    expect(resolveEffectiveWindowSize('contrabass', 'auto')).toBe(8192);
    expect(resolveEffectiveWindowSize('chromatic', 'auto')).toBe(4096);
    expect(resolveEffectiveWindowSize('guitar-standard', 'auto')).toBe(4096);
    expect(resolveEffectiveWindowSize('guitar-drop-d', 'auto')).toBe(4096);
    expect(resolveEffectiveWindowSize('guitar-eb', 'auto')).toBe(4096);
    expect(resolveEffectiveWindowSize('bass-4', 4096)).toBe(4096);
    expect(resolveEffectiveWindowSize('guitar-standard', 8192)).toBe(8192);
  });

  it('matches instrument strings with exact spelling and nearest-note fallback', () => {
    const e2 = matchPitchToMode(82.41, 'guitar-standard', 440, false);
    expect(e2.matchedStringId).toBe('s6-E2');
    expect(e2.matchedStringLabel).toBe('E2');
    expect(e2.fullNote).toBe('E2');

    const eb = matchPitchToMode(midiToFrequency(39), 'guitar-eb', 440, false);
    expect(eb.fullNote).toBe('Eb2');
    expect(eb.matchedStringLabel).toBe('Eb2');

    const b0 = matchPitchToMode(midiToFrequency(23), 'bass-5', 440, false);
    expect(b0.matchedStringId).toBe('s5-B0');
    expect(b0.fullNote).toBe('B0');

    // Far from all strings: chromatic note is still computed, no string matched.
    const between = matchPitchToMode(midiToFrequency(46), 'bass-4', 440, false);
    expect(between.fullNote).toBe('A#2');
    expect(between.matchedStringId).toBeNull();
  });
});

function makeSettings(patch: Partial<TunerSettings> = {}): TunerSettings {
  return { ...DEFAULT_TUNER_SETTINGS, ...patch };
}

function det(
  frequency: number | null,
  rms = 0.2,
  confidence = 0.95,
  cmndfMin = 0.05,
): PitchDetectionResult {
  return { frequency, confidence, cmndfMin, rms };
}

describe('PitchStabilizer', () => {
  it('rejects a single-frame outlier with the 5-frame median filter', () => {
    const stab = new PitchStabilizer();
    const settings = makeSettings();
    let t = 0;
    let reading = stab.process(det(440), settings, t).reading;

    for (let i = 0; i < 5; i++) {
      t += 16;
      reading = stab.process(det(440), settings, t).reading;
    }
    expect(reading.frequency).toBeCloseTo(440, 3);

    t += 16;
    const spike = 455; // ~58 cents, below note-change threshold
    const out = stab.process(det(spike), settings, t);
    expect(out.reading.rawFrequency).toBe(spike);
    expect(out.reading.frequency).toBeCloseTo(440, 3);
    expect(Math.abs(out.reading.frequency! - spike)).toBeGreaterThan(10);
  });

  it('suppresses a transient 2x octave jump during decay for up to 4 frames', () => {
    const stab = new PitchStabilizer();
    const settings = makeSettings();
    let t = 0;
    for (let i = 0; i < 5; i++) {
      stab.process(det(440, 0.2), settings, t);
      t += 16;
    }

    let rms = 0.2;
    for (let i = 0; i < 4; i++) {
      rms *= 0.85;
      const out = stab.process(det(880, rms), settings, t);
      t += 16;
      expect(out.reading.active).toBe(true);
      expect(out.reading.rawFrequency).toBe(880);
      expect(out.reading.frequency).toBeCloseTo(440, 3);
    }

    // Fifth consecutive frame: persistent shift accepted.
    rms *= 0.85;
    const accepted = stab.process(det(880, rms), settings, t);
    expect(accepted.reading.frequency).toBeCloseTo(880, 0);
  });

  it('locks only after >= 600 ms continuously within +/-3 cents, justLocked once', () => {
    const stab = new PitchStabilizer();
    const settings = makeSettings({ mode: 'chromatic', a4Hz: 440 });

    let t = 0;
    let justLockedCount = 0;
    const at500 = stab.process(det(440), settings, t);
    expect(at500.reading.inTune).toBe(true);
    expect(at500.reading.locked).toBe(false);
    expect(at500.reading.lockProgress).toBe(0);

    t = 500;
    const at1000 = stab.process(det(440), settings, t);
    expect(at1000.reading.locked).toBe(false);
    expect(at1000.reading.lockProgress).toBeCloseTo(500 / 600, 5);

    t = 600;
    const at1600 = stab.process(det(440), settings, t);
    expect(at1600.reading.locked).toBe(true);
    expect(at1600.reading.lockProgress).toBe(1);
    expect(at1600.justLocked).toBe(true);
    if (at1600.justLocked) justLockedCount++;

    t = 700;
    const at2300 = stab.process(det(440), settings, t);
    expect(at2300.reading.locked).toBe(true);
    expect(at2300.justLocked).toBe(false);

    // Out of tune (+10 cents) never locks.
    const stab2 = new PitchStabilizer();
    const sharp = 440 * Math.pow(2, 10 / 1200);
    let out2 = stab2.process(det(sharp), settings, 0);
    for (let ms = 100; ms <= 1200; ms += 100) {
      out2 = stab2.process(det(sharp), settings, ms);
    }
    expect(out2.reading.inTune).toBe(false);
    expect(out2.reading.locked).toBe(false);
    expect(out2.justLocked).toBe(false);
    expect(justLockedCount).toBe(1);
  });

  it('holds lock within +/-3.3 cents hysteresis and unlocks beyond it', () => {
    const stab = new PitchStabilizer();
    const settings = makeSettings();
    let t = 0;
    for (let ms = 0; ms <= 600; ms += 100) {
      t = ms;
      stab.process(det(440), settings, t);
    }
    const locked = stab.process(det(440), settings, 700);
    expect(locked.reading.locked).toBe(true);

    // ~3.1 cents: stays locked via hysteresis.
    const slight = 440 * Math.pow(2, 3.1 / 1200);
    let held = locked;
    for (let i = 0; i < 8; i++) {
      t += 16;
      held = stab.process(det(slight), settings, t);
    }
    expect(held.reading.locked).toBe(true);

    // ~8 cents: unlocks.
    const off = 440 * Math.pow(2, 8 / 1200);
    let unlocked = held;
    for (let i = 0; i < 8; i++) {
      t += 16;
      unlocked = stab.process(det(off), settings, t);
    }
    expect(unlocked.reading.locked).toBe(false);
    expect(unlocked.reading.inTune).toBe(false);
  });

  it('closes noise gate below threshold with hysteresis and resets after silence', () => {
    const stab = new PitchStabilizer();
    const settings = makeSettings({ noiseGateDb: -50 });
    let out = stab.process(det(440, 0.001), settings, 0);
    expect(out.reading.active).toBe(false);
    expect(out.reading.frequency).toBeNull();

    // Above gate opens.
    out = stab.process(det(440, 0.1), settings, 100);
    expect(out.reading.active).toBe(true);
    expect(out.reading.frequency).toBeCloseTo(440, 3);

    // Slightly below open threshold but above release (-53 dBFS) stays open.
    const releaseRms = dbFsToRms(-52);
    out = stab.process(det(440, releaseRms), settings, 116);
    expect(out.reading.active).toBe(true);

    // Below release closes gate.
    out = stab.process(det(440, dbFsToRms(-60)), settings, 132);
    expect(out.reading.active).toBe(false);

    // After > 280 ms silence, buffers reset.
    out = stab.process(det(440, dbFsToRms(-60)), settings, 500);
    expect(out.reading.active).toBe(false);
    const resumed = stab.process(det(440, 0.1), settings, 600);
    expect(resumed.reading.active).toBe(true);
    expect(resumed.reading.frequency).toBeCloseTo(440, 3);
    expect(resumed.reading.locked).toBe(false);
  });
});

import type {
  InstrumentModeId,
  InstrumentPreset,
  StringDefinition,
  WindowSize,
  WindowSizeMode,
} from '../../shared/types';

interface RawString {
  stringNumber: string;
  noteName: string;
  octave: number;
  midi: number;
}

function makeString(raw: RawString): StringDefinition {
  const label = `${raw.noteName}${raw.octave}`;
  return {
    id: `s${raw.stringNumber}-${label}`,
    stringNumber: raw.stringNumber,
    noteName: raw.noteName,
    octave: raw.octave,
    label,
    midi: raw.midi,
  };
}

export const CONTRABASS_LOW_C_STRING: StringDefinition = {
  id: 'ext-C1',
  stringNumber: 'C',
  noteName: 'C',
  octave: 1,
  label: 'C1',
  midi: 24,
  isExtension: true,
};

const GUITAR_STANDARD_STRINGS: StringDefinition[] = [
  { stringNumber: '6', noteName: 'E', octave: 2, midi: 40 },
  { stringNumber: '5', noteName: 'A', octave: 2, midi: 45 },
  { stringNumber: '4', noteName: 'D', octave: 3, midi: 50 },
  { stringNumber: '3', noteName: 'G', octave: 3, midi: 55 },
  { stringNumber: '2', noteName: 'B', octave: 3, midi: 59 },
  { stringNumber: '1', noteName: 'E', octave: 4, midi: 64 },
].map(makeString);

const GUITAR_DROP_D_STRINGS: StringDefinition[] = [
  { stringNumber: '6', noteName: 'D', octave: 2, midi: 38 },
  { stringNumber: '5', noteName: 'A', octave: 2, midi: 45 },
  { stringNumber: '4', noteName: 'D', octave: 3, midi: 50 },
  { stringNumber: '3', noteName: 'G', octave: 3, midi: 55 },
  { stringNumber: '2', noteName: 'B', octave: 3, midi: 59 },
  { stringNumber: '1', noteName: 'E', octave: 4, midi: 64 },
].map(makeString);

const GUITAR_EB_STRINGS: StringDefinition[] = [
  { stringNumber: '6', noteName: 'Eb', octave: 2, midi: 39 },
  { stringNumber: '5', noteName: 'Ab', octave: 2, midi: 44 },
  { stringNumber: '4', noteName: 'Db', octave: 3, midi: 49 },
  { stringNumber: '3', noteName: 'Gb', octave: 3, midi: 54 },
  { stringNumber: '2', noteName: 'Bb', octave: 3, midi: 58 },
  { stringNumber: '1', noteName: 'Eb', octave: 4, midi: 63 },
].map(makeString);

const BASS_4_STRINGS: StringDefinition[] = [
  { stringNumber: '4', noteName: 'E', octave: 1, midi: 28 },
  { stringNumber: '3', noteName: 'A', octave: 1, midi: 33 },
  { stringNumber: '2', noteName: 'D', octave: 2, midi: 38 },
  { stringNumber: '1', noteName: 'G', octave: 2, midi: 43 },
].map(makeString);

const BASS_5_STRINGS: StringDefinition[] = [
  { stringNumber: '5', noteName: 'B', octave: 0, midi: 23 },
  { stringNumber: '4', noteName: 'E', octave: 1, midi: 28 },
  { stringNumber: '3', noteName: 'A', octave: 1, midi: 33 },
  { stringNumber: '2', noteName: 'D', octave: 2, midi: 38 },
  { stringNumber: '1', noteName: 'G', octave: 2, midi: 43 },
].map(makeString);

const BASS_6_STRINGS: StringDefinition[] = [
  { stringNumber: '6', noteName: 'B', octave: 0, midi: 23 },
  { stringNumber: '5', noteName: 'E', octave: 1, midi: 28 },
  { stringNumber: '4', noteName: 'A', octave: 1, midi: 33 },
  { stringNumber: '3', noteName: 'D', octave: 2, midi: 38 },
  { stringNumber: '2', noteName: 'G', octave: 2, midi: 43 },
  { stringNumber: '1', noteName: 'C', octave: 3, midi: 48 },
].map(makeString);

const CONTRABASS_STRINGS: StringDefinition[] = [
  { stringNumber: '4', noteName: 'E', octave: 1, midi: 28 },
  { stringNumber: '3', noteName: 'A', octave: 1, midi: 33 },
  { stringNumber: '2', noteName: 'D', octave: 2, midi: 38 },
  { stringNumber: '1', noteName: 'G', octave: 2, midi: 43 },
].map(makeString);

export const INSTRUMENT_PRESETS: Record<InstrumentModeId, InstrumentPreset> = {
  chromatic: {
    id: 'chromatic',
    name: 'Chromatic',
    shortName: 'Chromatic',
    category: 'chromatic',
    description: 'Full chromatic range A0–C8 for any instrument or voice',
    isLowFrequency: false,
    lowPassHz: 1400,
    minHz: 25,
    maxHz: 4250,
    strings: [],
  },
  'guitar-standard': {
    id: 'guitar-standard',
    name: 'Guitar Standard',
    shortName: 'Guitar',
    category: 'guitar',
    description: 'Standard tuning E2 A2 D3 G3 B3 E4',
    isLowFrequency: false,
    lowPassHz: 1400,
    minHz: 60,
    maxHz: 1200,
    strings: GUITAR_STANDARD_STRINGS,
  },
  'guitar-drop-d': {
    id: 'guitar-drop-d',
    name: 'Guitar Drop D',
    shortName: 'Drop D',
    category: 'guitar',
    description: 'Drop D tuning D2 A2 D3 G3 B3 E4',
    isLowFrequency: false,
    lowPassHz: 1400,
    minHz: 55,
    maxHz: 1200,
    strings: GUITAR_DROP_D_STRINGS,
  },
  'guitar-eb': {
    id: 'guitar-eb',
    name: 'Guitar Eb',
    shortName: 'Eb',
    category: 'guitar',
    description: 'Half-step down tuning Eb2 Ab2 Db3 Gb3 Bb3 Eb4',
    isLowFrequency: false,
    lowPassHz: 1400,
    minHz: 55,
    maxHz: 1200,
    preferFlats: true,
    strings: GUITAR_EB_STRINGS,
  },
  'bass-4': {
    id: 'bass-4',
    name: '4-String Bass',
    shortName: 'Bass 4',
    category: 'bass',
    description: 'Standard 4-string bass E1 A1 D2 G2',
    isLowFrequency: true,
    lowPassHz: 500,
    minHz: 25,
    maxHz: 450,
    strings: BASS_4_STRINGS,
  },
  'bass-5': {
    id: 'bass-5',
    name: '5-String Bass',
    shortName: 'Bass 5',
    category: 'bass',
    description: 'Standard 5-string bass B0 E1 A1 D2 G2',
    isLowFrequency: true,
    lowPassHz: 500,
    minHz: 24,
    maxHz: 450,
    strings: BASS_5_STRINGS,
  },
  'bass-6': {
    id: 'bass-6',
    name: '6-String Bass',
    shortName: 'Bass 6',
    category: 'bass',
    description: '6-string bass B0 E1 A1 D2 G2 C3',
    isLowFrequency: true,
    lowPassHz: 550,
    minHz: 24,
    maxHz: 500,
    strings: BASS_6_STRINGS,
  },
  contrabass: {
    id: 'contrabass',
    name: 'Contrabass',
    shortName: 'Contrabass',
    category: 'contrabass',
    description: 'Orchestral double bass E1 A1 D2 G2 with optional Low C extension',
    isLowFrequency: true,
    lowPassHz: 480,
    minHz: 24,
    maxHz: 450,
    strings: CONTRABASS_STRINGS,
  },
};

export const INSTRUMENT_PRESET_LIST: InstrumentPreset[] = [
  INSTRUMENT_PRESETS.chromatic,
  INSTRUMENT_PRESETS['guitar-standard'],
  INSTRUMENT_PRESETS['guitar-drop-d'],
  INSTRUMENT_PRESETS['guitar-eb'],
  INSTRUMENT_PRESETS['bass-4'],
  INSTRUMENT_PRESETS['bass-5'],
  INSTRUMENT_PRESETS['bass-6'],
  INSTRUMENT_PRESETS.contrabass,
];

export function getPresetStrings(
  mode: InstrumentModeId,
  contrabassLowC: boolean,
): StringDefinition[] {
  const preset = INSTRUMENT_PRESETS[mode];
  const base = preset.strings;
  if (mode === 'contrabass' && contrabassLowC) {
    return [CONTRABASS_LOW_C_STRING, ...base];
  }
  return [...base];
}

export function resolveEffectiveWindowSize(
  mode: InstrumentModeId,
  windowSizeMode: WindowSizeMode,
): WindowSize {
  if (windowSizeMode === 'auto') {
    return INSTRUMENT_PRESETS[mode].isLowFrequency ? 8192 : 4096;
  }
  return windowSizeMode;
}

export function midiToFrequency(midi: number, a4Hz = 440): number {
  return a4Hz * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToMidiFloat(freq: number, a4Hz = 440): number {
  return 69 + 12 * Math.log2(freq / a4Hz);
}

export function frequencyToCents(freq: number, targetFreq: number): number {
  return 1200 * Math.log2(freq / targetFreq);
}

const SHARP_NOTE_NAMES = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
] as const;

const FLAT_NOTE_NAMES = [
  'C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B',
] as const;

export function midiToNoteParts(
  midi: number,
  preferFlats = false,
): { noteName: string; octave: number; fullNote: string } {
  const rounded = Math.round(midi);
  const semitone = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  const names = preferFlats ? FLAT_NOTE_NAMES : SHARP_NOTE_NAMES;
  const noteName = names[semitone];
  return {
    noteName,
    octave,
    fullNote: `${noteName}${octave}`,
  };
}

export interface PitchMatchResult {
  noteName: string;
  octave: number;
  fullNote: string;
  midi: number;
  cents: number;
  targetFrequency: number;
  matchedStringId: string | null;
  matchedStringLabel: string | null;
}

export function matchPitchToMode(
  freq: number,
  mode: InstrumentModeId,
  a4Hz: number,
  contrabassLowC: boolean,
): PitchMatchResult {
  const preset = INSTRUMENT_PRESETS[mode];
  const midiFloat = frequencyToMidiFloat(freq, a4Hz);
  const nearestMidi = Math.round(midiFloat);
  const parts = midiToNoteParts(nearestMidi, preset.preferFlats);
  let targetFrequency = midiToFrequency(nearestMidi, a4Hz);
  let cents = frequencyToCents(freq, targetFrequency);
  if (cents > 50) cents = 50;
  if (cents < -50) cents = -50;

  let noteName = parts.noteName;
  let octave = parts.octave;
  let fullNote = parts.fullNote;
  let midi = nearestMidi;
  let matchedStringId: string | null = null;
  let matchedStringLabel: string | null = null;

  const strings = getPresetStrings(mode, contrabassLowC);
  if (strings.length > 0) {
    let bestString: StringDefinition | null = null;
    let bestDistanceCents = Infinity;
    let bestStringTarget = 0;
    for (const s of strings) {
      const sFreq = midiToFrequency(s.midi, a4Hz);
      const distance = Math.abs(frequencyToCents(freq, sFreq));
      if (distance < bestDistanceCents) {
        bestDistanceCents = distance;
        bestString = s;
        bestStringTarget = sFreq;
      }
    }
    if (bestString && bestDistanceCents <= 250) {
      matchedStringId = bestString.id;
      matchedStringLabel = bestString.label;
      if (nearestMidi === bestString.midi) {
        noteName = bestString.noteName;
        octave = bestString.octave;
        fullNote = bestString.label;
        midi = bestString.midi;
        targetFrequency = bestStringTarget;
        cents = frequencyToCents(freq, targetFrequency);
        if (cents > 50) cents = 50;
        if (cents < -50) cents = -50;
      }
    }
  }

  return {
    noteName,
    octave,
    fullNote,
    midi,
    cents,
    targetFrequency,
    matchedStringId,
    matchedStringLabel,
  };
}

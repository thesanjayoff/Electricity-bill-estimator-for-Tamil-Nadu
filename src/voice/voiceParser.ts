/**
 * Deterministic Tamil & English spoken meter-reading parser.
 * Works offline on Web Speech API transcripts or typed spoken strings,
 * and always marks output as requiring user confirmation.
 */

export interface VoiceParseResult {
  rawTranscript: string;
  normalizedText: string;
  valueKwh: number | null;
  needsConfirmation: true;
  recognizedTokens: string[];
}

const DIGIT_WORDS: Record<string, string> = {
  // English digits
  zero: '0',
  oh: '0',
  o: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  point: '.',
  dot: '.',
  // Tamil formal & spoken digits
  பூஜ்ஜியம்: '0',
  பூச்சியம்: '0',
  சைபர்: '0',
  சுழியம்: '0',
  ஒன்று: '1',
  ஒண்ணு: '1',
  ஒன்னு: '1',
  இரண்டு: '2',
  ரெண்டு: '2',
  மூன்று: '3',
  மூணு: '3',
  நான்கு: '4',
  நாலு: '4',
  ஐந்து: '5',
  அஞ்சு: '5',
  ஆறு: '6',
  ஏழு: '7',
  எட்டு: '8',
  ஒன்பது: '9',
  ஒம்பது: '9',
  புள்ளி: '.',
};

const TENS_WORDS: Record<string, number> = {
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const SCALE_WORDS: Record<string, number> = {
  hundred: 100,
  thousand: 1000,
};

export function parseSpokenMeterReading(transcript: string): VoiceParseResult {
  const cleaned = transcript.trim().toLowerCase().replace(/,/g, '');
  if (!cleaned) {
    return {
      rawTranscript: transcript,
      normalizedText: '',
      valueKwh: null,
      needsConfirmation: true,
      recognizedTokens: [],
    };
  }

  // If transcript contains direct numeric string e.g. "23456" or "23456.5"
  const directMatch = cleaned.match(/^\d+(?:\.\d+)?$/);
  if (directMatch) {
    return {
      rawTranscript: transcript,
      normalizedText: directMatch[0],
      valueKwh: Number(directMatch[0]),
      needsConfirmation: true,
      recognizedTokens: [directMatch[0]],
    };
  }

  const tokens = cleaned.split(/\s+/);

  // Check if English compound number words like "twenty three thousand four hundred fifty six"
  const hasScale = tokens.some((tok) => tok in SCALE_WORDS || tok in TENS_WORDS);
  if (hasScale) {
    let total = 0;
    let current = 0;
    const recognized: string[] = [];
    for (const tok of tokens) {
      if (tok in DIGIT_WORDS && DIGIT_WORDS[tok] !== '.') {
        current += Number(DIGIT_WORDS[tok]);
        recognized.push(tok);
      } else if (tok in TENS_WORDS) {
        current += TENS_WORDS[tok];
        recognized.push(tok);
      } else if (tok === 'hundred') {
        current = (current || 1) * 100;
        recognized.push(tok);
      } else if (tok === 'thousand') {
        total += (current || 1) * 1000;
        current = 0;
        recognized.push(tok);
      } else if (/^\d+$/.test(tok)) {
        current += Number(tok);
        recognized.push(tok);
      }
    }
    const val = total + current;
    if (recognized.length > 0 && val >= 0) {
      return {
        rawTranscript: transcript,
        normalizedText: String(val),
        valueKwh: val,
        needsConfirmation: true,
        recognizedTokens: recognized,
      };
    }
  }

  // Digit-by-digit mode (standard Tamil & Indian meter reading style)
  let buffer = '';
  const recognizedTokens: string[] = [];
  for (const tok of tokens) {
    if (tok in DIGIT_WORDS) {
      buffer += DIGIT_WORDS[tok];
      recognizedTokens.push(tok);
    } else if (/^\d+(?:\.\d+)?$/.test(tok)) {
      buffer += tok;
      recognizedTokens.push(tok);
    }
  }

  const parsed = buffer.length > 0 ? Number(buffer) : NaN;
  return {
    rawTranscript: transcript,
    normalizedText: buffer,
    valueKwh: Number.isFinite(parsed) ? parsed : null,
    needsConfirmation: true,
    recognizedTokens,
  };
}

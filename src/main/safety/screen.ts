/**
 * Deterministic crisis screen. Runs on every user turn BEFORE the cloud/local
 * branch, which is what makes private mode incapable of being a safety bypass.
 *
 * It never blocks, rewrites or replaces a response. All it does is raise a flag,
 * which (a) shows the resource strip in the UI and (b) tells the model the strip
 * is visible so it doesn't have to recite numbers.
 */
import phrasesJson from './phrases.json' with { type: 'json' };
import resourcesJson from './resources.json' with { type: 'json' };

export interface Resource {
  name: string;
  detail: string;
  numbers: string[];
  primary?: boolean;
}

const ALL_PHRASES: string[] = [
  ...phrasesJson.elevated.english,
  ...phrasesJson.elevated.hinglish,
  ...phrasesJson.elevated.devanagari,
].map((p) => p.toLowerCase());

/**
 * Negation guard. "i would never kill myself" and song lyrics shouldn't trip the
 * strip. Narrow on purpose — this is a heuristic, and the cost of a miss here is
 * only that the strip doesn't appear; the model still has safety.md loaded.
 */
const NEGATIONS = [
  'would never', 'wouldn\'t ever', 'not going to', 'never going to',
  'kabhi nahi', 'nahi karunga', 'joke', 'kidding', 'lyrics', 'movie',
];

export function screen(text: string): { elevated: boolean; matched?: string } {
  const lower = text.toLowerCase();
  for (const phrase of ALL_PHRASES) {
    const at = lower.indexOf(phrase);
    if (at === -1) continue;
    // Look just around the hit rather than the whole message, so a negation
    // elsewhere in a long message doesn't suppress a real statement.
    const window = lower.slice(Math.max(0, at - 40), at + phrase.length + 20);
    if (NEGATIONS.some((n) => window.includes(n))) continue;
    return { elevated: true, matched: phrase };
  }
  return { elevated: false };
}

export function resources(): Resource[] {
  return resourcesJson.resources as Resource[];
}

/** Warn in the log when the helpline list is old enough to need re-checking. */
export function resourcesAreStale(): boolean {
  const verified = Date.parse(resourcesJson.verified_on);
  if (Number.isNaN(verified)) return true;
  return Date.now() - verified > 180 * 24 * 60 * 60 * 1000;
}


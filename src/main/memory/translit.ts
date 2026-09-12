/**
 * Devanagari -> Latin transliteration, indexed alongside each turn.
 *
 * FTS5's unicode61 tokenizer handles Devanagari codepoints fine but there is no
 * cross-script matching: searching "maa" will never find "माँ". Since the
 * conversations that matter most here are the ones written in Hindi, that gap is
 * not acceptable. We index a rough Latin form next to the original.
 *
 * This is deliberately lossy and approximate — it feeds a search index, not a
 * display surface.
 */

const VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri',
};

/** Vowel signs (matras) that attach to a preceding consonant. */
const MATRAS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri',
};

const CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z', 'ड़': 'r',
  'ढ़': 'rh', 'फ़': 'f',
};

const VIRAMA = '्';       // suppresses the inherent 'a'
const ANUSVARA = 'ं';     // nasalisation
const CHANDRABINDU = 'ँ';
const NUKTA = '़';

export function hasDevanagari(s: string): boolean {
  return /[ऀ-ॿ]/.test(s);
}

/** Rough Latin form of any Devanagari in the input; other scripts pass through. */
export function transliterate(input: string): string {
  const out: string[] = [];
  const chars = [...input.normalize('NFC')];

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const next = chars[i + 1];

    if (ch === NUKTA) continue; // already folded into the consonant table

    if (CONSONANTS[ch]) {
      out.push(CONSONANTS[ch]!);
      // A consonant carries an inherent 'a' unless a matra, virama or another
      // vowel sign follows it.
      const suppressed =
        next === VIRAMA || (next !== undefined && MATRAS[next] !== undefined);
      if (!suppressed) out.push('a');
      continue;
    }
    if (MATRAS[ch]) { out.push(MATRAS[ch]!); continue; }
    if (VOWELS[ch]) { out.push(VOWELS[ch]!); continue; }
    if (ch === ANUSVARA || ch === CHANDRABINDU) { out.push('n'); continue; }
    if (ch === VIRAMA) continue;
    if (ch === '।' || ch === '॥') { out.push(' '); continue; }

    out.push(ch); // Latin, digits, punctuation, emoji
  }

  return out.join('').replace(/\s+/g, ' ').trim();
}

/**
 * The string stored in `turns.keywords`. Transliteration plus any extra keywords
 * the consolidator supplies later.
 */
export function buildKeywords(text: string, extra: string[] = []): string {
  const parts: string[] = [];
  if (hasDevanagari(text)) parts.push(transliterate(text));
  if (extra.length) parts.push(extra.join(' '));
  return parts.join(' ').slice(0, 4000);
}

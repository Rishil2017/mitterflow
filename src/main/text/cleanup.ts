import { dominantScript, looksTechnical } from './unicode';

export interface CleanupOptions {
  technical: boolean;
  spokenPunctuation: boolean;
  style: 'none' | 'casual' | 'formal';
}

/**
 * Conservative, deterministic offline cleanup. It never adds content, never answers or
 * follows anything said in the dictation, and never translates. Every rule is narrow on
 * purpose: when in doubt the recognizer's words are kept.
 */
export function cleanupText(input: string, opts: CleanupOptions): string {
  let text = normalizeWhitespace(input);
  if (!text) return text;

  text = applyScratchThat(text);
  text = applyNumericSelfCorrection(text);
  text = removeFillers(text);
  if (!opts.technical) text = removeStutters(text);
  if (opts.spokenPunctuation && !opts.technical) text = applySpokenPunctuation(text);
  if (!opts.technical) text = formatOrdinalList(text);
  text = fixPunctuationSpacing(text, opts.technical);
  if (!opts.technical) text = capitalizeSentences(text);
  if (!opts.technical) text = ensureTerminalPunctuation(text);
  text = devanagariDanda(text);
  if (opts.style === 'formal') text = expandContractions(text);
  if (opts.style === 'casual') text = casualize(text);
  return text.trim();
}

export function normalizeWhitespace(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    // Whisper sometimes emits a detached vowel sign/anusvara ("रखे ं"); re-attach it to its letter.
    .replace(/([\p{L}\p{M}])\s+(\p{M})/gu, "$1$2")
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** "…, scratch that" / "delete that" removes the clause or sentence spoken just before it. */
export function applyScratchThat(text: string): string {
  const marker = /[,;]?\s*\b(?:scratch that|delete that|strike that)\b[.,!]?\s*/i;
  let guard = 0;
  let match: RegExpExecArray | null;
  while ((match = marker.exec(text)) && guard++ < 10) {
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    // Remove back to the previous sentence boundary (or the start).
    const boundary = Math.max(before.lastIndexOf('. '), before.lastIndexOf('! '), before.lastIndexOf('? '), before.lastIndexOf('\n'), before.lastIndexOf('। '));
    const kept = boundary >= 0 ? before.slice(0, boundary + 1) : '';
    text = (kept.trimEnd() + ' ' + after).trim();
  }
  return text;
}

const NUM = String.raw`\d+(?:[:.,]\d+)?(?:\s?(?:am|pm|a\.m\.|p\.m\.|%|percent))?`;
/** "at 3 no wait 4 pm" → "at 4 pm". Only applies when both sides are numbers/times. */
export function applyNumericSelfCorrection(text: string): string {
  const re = new RegExp(String.raw`(?<![\w.])(${NUM})\s*,?\s*(?:no wait|no,\s*wait|sorry|i mean|actually)\s*,?\s+(${NUM})(?![\w])`, 'gi');
  return text.replace(re, (_m, _first: string, second: string) => second);
}

const FILLERS_LATIN = ['um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'er', 'ah', 'hmm', 'mm'];
const FILLERS_INDIC = ['उम्म', 'अम्म', 'हम्म', 'उह'];

export function removeFillers(text: string): string {
  const latin = new RegExp(String.raw`(^|[\s,])(?:${FILLERS_LATIN.join('|')})(?=[\s,.!?]|$)[,]?`, 'giu');
  let out = text.replace(latin, '$1');
  const indic = new RegExp(String.raw`(^|[\s,])(?:${FILLERS_INDIC.join('|')})(?=[\s,।.!?]|$)[,]?`, 'gu');
  out = out.replace(indic, '$1');
  return out
    .replace(/\s+,/g, ',')
    .replace(/^[,\s]+/, '')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/ {2,}/g, ' ')
    .trim();
}

// Duplicated function words are nearly always disfluencies in English. Content-word repetition
// ("very very", Hindi "धीरे धीरे") is meaningful and kept.
const STUTTER_WORDS = new Set(['i', 'the', 'a', 'an', 'to', 'and', 'we', 'it', 'is', 'that', 'of', 'in', 'my', 'you', 'he', 'she', 'they', 'this', 'for', 'on', 'so', 'but', 'was', 'be', 'are']);

export function removeStutters(text: string): string {
  return text.replace(/\b([A-Za-z]+)(?:,?\s+\1\b)+/gi, (match, word: string) => (STUTTER_WORDS.has(word.toLowerCase()) ? word : match));
}

const SPOKEN_PUNCT: Array<[RegExp, string]> = [
  [/\s*\bnew paragraph\b\s*/gi, '\n\n'],
  [/\s*\bnew line\b\s*/gi, '\n'],
  [/\s*\bquestion mark\b/gi, '?'],
  [/\s*\bexclamation (?:mark|point)\b/gi, '!'],
  [/\s*\b(?:full stop|period)\b/gi, '.'],
  [/\s*\bsemicolon\b/gi, ';'],
  [/\s*\bcolon\b/gi, ':'],
  [/\s*\bcomma\b/gi, ','],
];

export function applySpokenPunctuation(text: string): string {
  let out = text;
  for (const [re, rep] of SPOKEN_PUNCT) out = out.replace(re, rep);
  return out.replace(/([,.!?;:])(?=[^\s\n,.!?;:])/g, '$1 ');
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/**
 * "We need three things first eggs second milk third bread" →
 * "We need three things:\n1. Eggs\n2. Milk\n3. Bread"
 * Only when at least three ordinals appear in order starting from "first".
 */
export function formatOrdinalList(text: string): string {
  if (text.includes('\n')) return text;
  const re = new RegExp(String.raw`(?:^|[\s,.;:])(?:(?:and|then)\s+)?(${ORDINALS.join('|')})(?:ly)?\b[,:]?\s+`, 'gi');
  const hits: Array<{ index: number; end: number; word: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    hits.push({ index: m.index, end: m.index + m[0].length, word: m[1].toLowerCase() });
  }
  // Keep the longest prefix of hits that is exactly first, second, third, …
  const ordered: typeof hits = [];
  for (const h of hits) {
    if (h.word === ORDINALS[ordered.length]) ordered.push(h);
  }
  if (ordered.length < 3) return text;
  const intro = text.slice(0, ordered[0].index).replace(/[\s,;:.]+$/, '').trim();
  const items: string[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const end = i + 1 < ordered.length ? ordered[i + 1].index : text.length;
    let item = text.slice(ordered[i].end, end).trim().replace(/^[,;:]\s*/, '').replace(/[,;]\s*(?:and)?\s*$/i, '').replace(/[.]$/, '').trim();
    if (!item) return text; // an empty item means this was not really a list
    item = item.charAt(0).toUpperCase() + item.slice(1);
    items.push(`${i + 1}. ${item}`);
  }
  return (intro ? intro + ':\n' : '') + items.join('\n');
}

export function fixPunctuationSpacing(text: string, technical: boolean): string {
  text = text.replace(/\b(\d+) (st|nd|rd|th)\b/g, '$1$2'); // "14 th" → "14th"
  if (technical) return text.replace(/ +([,!?;])(?=\s|$)/g, '$1');
  return text
    .replace(/ +([,.!?;:।])/g, '$1')
    .replace(/([,;!?])(?=[\p{L}])/gu, '$1 ')
    .replace(/ {2,}/g, ' ');
}

function capitalizeToken(sentenceStart: string): string {
  return sentenceStart.charAt(0).toUpperCase() + sentenceStart.slice(1);
}

/** Capitalize Latin-script sentence starts and the pronoun "i". Leaves technical tokens alone. */
export function capitalizeSentences(text: string): string {
  let out = text.replace(/(^|[.!?]\s+|\n\s*(?:\d+\.\s+)?)([a-z][^\s]*)/g, (m, lead: string, word: string) =>
    looksTechnical(word) ? m : lead + capitalizeToken(word),
  );
  out = out.replace(/(^|[\s"(])i(?=[\s,.!?']|$)/g, '$1I');
  return out;
}

/**
 * End an unpunctuated sentence: "." for Latin and Gujarati, "।" for Hindi (Devanagari). Some recognizers
 * (the Indic specialist models) emit no punctuation at all.
 */
export function ensureTerminalPunctuation(text: string): string {
  if (!text || /[.!?।:;…"')\]]$/.test(text) || text.includes('\n')) return text;
  const lastChar = [...text].pop() ?? '';
  if (/[\p{Script=Devanagari}]/u.test(lastChar) && text.split(/\s+/).length >= 3) return text + '।';
  if (/[\p{Script=Gujarati}]/u.test(lastChar) && text.split(/\s+/).length >= 3) return text + '.';
  if (dominantScript(text) !== 'latin') return text;
  const words = text.split(/\s+/).length;
  const last = text.split(/\s+/).pop() ?? '';
  const currency = /^[$€£₹]\d[\d,.]*$/.test(last.replace(/[,]$/, ''));
  if (words < 3 || (looksTechnical(last) && !currency)) return text;
  return text + '.';
}

/**
 * Whisper writes "." after Hindi sentences; Hindi convention is the danda "।".
 * Applies only when the sentence ends in a Devanagari word (so mixed Hindi-English sentences ending in Hindi are included).
 */
export function devanagariDanda(text: string): string {
  return text.replace(/([^.!?\n]+)\.(?=\s|$)/g, (m, sentence: string) => (/\p{Script=Devanagari}[\p{M}]*$/u.test(sentence) ? `${sentence}।` : m));
}

const CONTRACTIONS: Array<[RegExp, string]> = [
  [/\bcan't\b/gi, 'cannot'],
  [/\bwon't\b/gi, 'will not'],
  [/\b(\w+)n't\b/gi, '$1 not'],
  [/\bI'm\b/g, 'I am'],
  [/\b(\w+)'re\b/gi, '$1 are'],
  [/\b(\w+)'ve\b/gi, '$1 have'],
  [/\b(\w+)'ll\b/gi, '$1 will'],
  [/\b(it|that|there|what|who)'s\b/gi, '$1 is'],
];

export function expandContractions(text: string): string {
  let out = text;
  for (const [re, rep] of CONTRACTIONS) out = out.replace(re, rep);
  return out;
}

/** Casual: drop the trailing period of short single-sentence messages. Words are unchanged. */
export function casualize(text: string): string {
  if (text.includes('\n')) return text;
  const sentences = text.split(/(?<=[.!?])\s+/);
  if (sentences.length === 1 && text.split(/\s+/).length <= 15) return text.replace(/\.$/, '');
  return text;
}

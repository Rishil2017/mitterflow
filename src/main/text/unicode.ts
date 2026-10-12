/** Unicode-aware helpers shared by the text pipeline. */

/** Characters that belong inside a "word" for Latin, Devanagari and Gujarati (letters, marks, digits). */
export const WORD_CHAR = String.raw`[\p{L}\p{M}\p{N}_]`;

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Regex source that matches `phrase` only at word boundaries (works for non-Latin scripts too). */
export function boundedPattern(phrase: string): string {
  const body = phrase
    .trim()
    .split(/\s+/)
    .map(escapeRegExp)
    .join(String.raw`[\s\-]+`);
  return String.raw`(?<!${WORD_CHAR})${body}(?!${WORD_CHAR})`;
}

export function isLatinWord(word: string): boolean {
  return /^[\p{Script=Latin}'’\-]+$/u.test(word);
}

export function hasIndicScript(text: string): boolean {
  return /[\p{Script=Devanagari}\p{Script=Gujarati}]/u.test(text);
}

export function dominantScript(text: string): 'latin' | 'devanagari' | 'gujarati' | 'other' | 'none' {
  let latin = 0;
  let deva = 0;
  let guj = 0;
  let other = 0;
  for (const ch of text) {
    if (/\p{Script=Latin}/u.test(ch)) latin++;
    else if (/\p{Script=Devanagari}/u.test(ch)) deva++;
    else if (/\p{Script=Gujarati}/u.test(ch)) guj++;
    else if (/\p{L}/u.test(ch)) other++;
  }
  const max = Math.max(latin, deva, guj, other);
  if (max === 0) return 'none';
  if (max === latin) return 'latin';
  if (max === deva) return 'devanagari';
  if (max === guj) return 'gujarati';
  return 'other';
}

/** Token that should not be touched in technical mode: paths, identifiers, URLs, code-ish text. */
export function looksTechnical(token: string): boolean {
  return (
    /[\\/_=<>{}\[\]()#@$`|~]/.test(token) ||
    /^[a-z]+[A-Z][A-Za-z0-9]*$/.test(token) || // camelCase
    /^[A-Z0-9]{2,}$/.test(token) || // CONSTANTS / acronyms
    /\.[A-Za-z0-9]{1,6}$/.test(token) || // file.ext
    /^--?[A-Za-z]/.test(token) || // CLI flags
    /^\w+:\/\//.test(token)
  );
}

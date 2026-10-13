import type { DictionaryEntry, Snippet } from '../../shared/types';
import { boundedPattern } from './unicode';

/**
 * Replace dictionary phrases with their preferred spelling in a single pass.
 * - Whole-word/phrase matches only (Unicode aware, so Hindi/Gujarati words work).
 * - Longest phrase wins; replacements are never re-scanned (no A→B→C chains).
 * - Entries without a replacement are recognition hints only and are not rewritten.
 */
export function applyDictionary(text: string, entries: DictionaryEntry[]): { text: string; replacements: number } {
  const active = entries.filter((e) => e.phrase.trim() && e.replacement.trim() && e.phrase.trim() !== e.replacement.trim());
  if (!active.length || !text) return { text, replacements: 0 };
  active.sort((a, b) => b.phrase.length - a.phrase.length);
  let count = 0;
  // Build one alternation per case mode so a single left-to-right scan decides every match.
  const sensitive = active.filter((e) => e.caseSensitive);
  const insensitive = active.filter((e) => !e.caseSensitive);
  const run = (input: string, list: DictionaryEntry[], flags: string): string => {
    if (!list.length) return input;
    const re = new RegExp(list.map((e) => `(${boundedPattern(e.phrase)})`).join('|'), flags);
    return input.replace(re, (...args: unknown[]) => {
      const groups = args.slice(1, 1 + list.length) as Array<string | undefined>;
      const idx = groups.findIndex((g) => g !== undefined);
      if (idx < 0) return args[0] as string;
      count++;
      return list[idx].replacement;
    });
  };
  let out = run(text, sensitive, 'gu');
  out = run(out, insensitive, 'giu');
  return { text: out, replacements: count };
}

export type HintScript = 'any' | 'none' | 'latin' | 'devanagari' | 'gujarati';

function termScript(term: string): 'latin' | 'devanagari' | 'gujarati' {
  if (/\p{Script=Gujarati}/u.test(term)) return 'gujarati';
  if (/\p{Script=Devanagari}/u.test(term)) return 'devanagari';
  return 'latin';
}

/**
 * Vocabulary hint passed to the recognizer (Whisper "prompt"). Bounded so it never dominates.
 * Only terms written in the expected output script are included: Latin-script names in the hint
 * pull Hindi/Gujarati output toward Latin letters (measured), so they are left out for those languages.
 */
export function dictionaryPrompt(entries: DictionaryEntry[], maxChars = 600, script: HintScript = 'any'): string {
  const words: string[] = [];
  let len = 0;
  for (const e of entries) {
    const term = (e.replacement || e.phrase).trim();
    if (!term || words.includes(term)) continue;
    if (script === 'none') break;
    if (script !== 'any' && termScript(term) !== script) continue;
    if (len + term.length + 2 > maxChars) break;
    words.push(term);
    len += term.length + 2;
  }
  return words.join(', ');
}

export interface SnippetValidation {
  ok: boolean;
  error?: string;
}

export function normalizeTrigger(trigger: string): string {
  return trigger
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Triggers must be at least two words (or 6+ characters) so ordinary speech does not fire them. */
export function validateSnippet(trigger: string, expansion: string, existing: Snippet[], editingId?: string): SnippetValidation {
  const norm = normalizeTrigger(trigger);
  if (!norm) return { ok: false, error: 'Trigger is empty.' };
  if (norm.split(' ').length < 2 && norm.length < 6) return { ok: false, error: 'Use a trigger of at least two words or six characters so it does not fire by accident.' };
  if (!expansion.trim()) return { ok: false, error: 'Expansion is empty.' };
  if (expansion.length > 10_000) return { ok: false, error: 'Expansion is too long (10,000 characters max).' };
  const clash = existing.find((s) => s.id !== editingId && normalizeTrigger(s.trigger) === norm);
  if (clash) return { ok: false, error: `Another snippet already uses the trigger "${clash.trigger}".` };
  return { ok: true };
}

/**
 * Expand snippets: the spoken trigger (whole words, case/punctuation-insensitive) is replaced by the
 * exact expansion text. When the whole utterance is the trigger, the output is exactly the expansion.
 * Longest trigger wins when triggers overlap.
 */
export function applySnippets(text: string, snippets: Snippet[]): { text: string; expanded: number } {
  if (!snippets.length || !text) return { text, expanded: 0 };
  const sorted = [...snippets].sort((a, b) => normalizeTrigger(b.trigger).length - normalizeTrigger(a.trigger).length);
  const whole = normalizeTrigger(text);
  const exact = sorted.find((s) => normalizeTrigger(s.trigger) === whole);
  if (exact) return { text: exact.expansion, expanded: 1 };

  let expanded = 0;
  const patterns = sorted.map((s) => {
    const words = normalizeTrigger(s.trigger).split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return `(${String.raw`(?<![\p{L}\p{M}\p{N}_])`}${words.join(String.raw`[\s,.\-]+`)}${String.raw`(?![\p{L}\p{M}\p{N}_])`})`;
  });
  const re = new RegExp(patterns.join('|'), 'giu');
  const out = text.replace(re, (...args: unknown[]) => {
    const groups = args.slice(1, 1 + sorted.length) as Array<string | undefined>;
    const idx = groups.findIndex((g) => g !== undefined);
    if (idx < 0) return args[0] as string;
    expanded++;
    return sorted[idx].expansion;
  });
  return { text: out, expanded };
}

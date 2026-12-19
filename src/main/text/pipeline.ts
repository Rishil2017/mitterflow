import type { DictionaryEntry, Snippet } from '../../shared/types';
import type { Settings } from '../../shared/settings';
import { cleanupText } from './cleanup';
import { applyDictionary, applySnippets } from './dictionary';

export interface PipelineResult {
  text: string;
  cleanup: 'raw' | 'offline';
  dictionaryReplacements: number;
  snippetsExpanded: number;
}

/**
 * Deterministic post-processing. Raw mode returns the recognizer text untouched.
 * Clean mode: offline cleanup → dictionary spellings → snippet expansion (exact text).
 */
export function runOfflinePipeline(raw: string, settings: Settings, dictionary: DictionaryEntry[], snippets: Snippet[], language: string | null = null): PipelineResult {
  if (settings.output.mode === 'raw') {
    return { text: raw, cleanup: 'raw', dictionaryReplacements: 0, snippetsExpanded: 0 };
  }
  const cleaned = cleanupText(raw, {
    technical: settings.output.technicalMode,
    spokenPunctuation: settings.output.spokenPunctuation,
    style: settings.output.style,
    language: language ?? (settings.asr.language !== 'auto' ? settings.asr.language : null),
  });
  const dict = applyDictionary(cleaned, dictionary);
  const snip = applySnippets(dict.text, snippets);
  return { text: snip.text, cleanup: 'offline', dictionaryReplacements: dict.replacements, snippetsExpanded: snip.expanded };
}

const TERMINAL_BUNDLES = new Set([
  'com.apple.Terminal',
  'com.googlecode.iterm2',
  'dev.warp.Warp-Stable',
  'com.mitchellh.ghostty',
  'net.kovidgoyal.kitty',
  'org.alacritty',
  'com.github.wez.wezterm',
  'co.zeit.hyper',
  'com.raggesilver.BlackBox',
]);

export function isTerminalApp(bundleId: string | null | undefined): boolean {
  return !!bundleId && TERMINAL_BUNDLES.has(bundleId);
}

/**
 * Final safety pass before insertion: never end with a newline (which could submit a chat
 * message or run a command) and flatten line breaks for terminals.
 */
export function prepareForInsertion(text: string, opts: { terminal: boolean; flattenNewlinesInTerminals: boolean }): string {
  let out = text.replace(/[\r\n]+$/g, '');
  if (opts.terminal && opts.flattenNewlinesInTerminals) out = out.replace(/\s*[\r\n]+\s*/g, ' ');
  return out;
}

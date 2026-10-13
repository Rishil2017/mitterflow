import { describe, expect, it } from 'vitest';
import { cleanupText, formatOrdinalList, removeFillers, applyScratchThat, applyNumericSelfCorrection, removeStutters } from '../../src/main/text/cleanup';
import { applyDictionary, applySnippets, dictionaryPrompt, validateSnippet } from '../../src/main/text/dictionary';
import { prepareForInsertion, runOfflinePipeline } from '../../src/main/text/pipeline';
import { validateRewrite } from '../../src/main/text/llmCleanup';
import { stripNonSpeechTags } from '../../src/main/asr/types';
import { DEFAULT_SETTINGS, mergeSettings } from '../../src/shared/settings';
import type { DictionaryEntry, Snippet } from '../../src/shared/types';

const opts = { technical: false, spokenPunctuation: false, style: 'none' as const };
const dict = (phrase: string, replacement: string, caseSensitive = false): DictionaryEntry => ({ id: phrase, phrase, replacement, caseSensitive, createdAt: '' });
const snip = (trigger: string, expansion: string): Snippet => ({ id: trigger, trigger, expansion, createdAt: '' });

describe('offline cleanup', () => {
  it('removes fillers but keeps meaning words', () => {
    expect(removeFillers('um so I think uh we should, like, go')).toBe('so I think we should, like, go');
  });
  it('keeps negations, numbers and names', () => {
    const out = cleanupText("um the total is not 500 dollars it's 420 for Priya", opts);
    expect(out).toContain('not 500');
    expect(out).toContain('420');
    expect(out).toContain('Priya');
  });
  it('applies "scratch that" to the previous sentence only', () => {
    expect(applyScratchThat('Send it today. Call Bob tomorrow scratch that email Bob tomorrow')).toBe('Send it today. email Bob tomorrow');
  });
  it('applies numeric self-corrections only between numbers', () => {
    expect(applyNumericSelfCorrection('meet at 3 pm no wait 4 pm')).toBe('meet at 4 pm');
    expect(applyNumericSelfCorrection('I said no to the plan')).toBe('I said no to the plan');
  });
  it('removes stuttered function words but keeps meaningful repetition', () => {
    expect(removeStutters('I I think the the plan is very very good')).toBe('I think the plan is very very good');
  });
  it('keeps Hindi reduplication intact', () => {
    expect(cleanupText('धीरे धीरे चलो', opts)).toBe('धीरे धीरे चलो।');
  });
  it('re-attaches detached Devanagari vowel signs and uses the danda for Hindi sentences', () => {
    expect(cleanupText('कृपया रिपोर्ट तैयार रखे ं.', opts)).toBe('कृपया रिपोर्ट तैयार रखें।');
    expect(cleanupText('कल की meeting cancel हो गई है, please सबको email कर दो.', opts)).toBe('कल की meeting cancel हो गई है, please सबको email कर दो।');
    expect(cleanupText('Send it now. फिर बात करते हैं.', opts)).toBe('Send it now. फिर बात करते हैं।');
  });
  it('formats spoken ordinal lists', () => {
    expect(formatOrdinalList('we need three things first eggs second milk third bread')).toBe('we need three things:\n1. Eggs\n2. Milk\n3. Bread');
  });
  it('does not invent a list from two ordinals', () => {
    expect(formatOrdinalList('first come first served')).toBe('first come first served');
  });
  it('ends a sentence after an amount', () => {
    expect(cleanupText('Hi Priya, the invoice total is $420 not $500', opts)).toBe('Hi Priya, the invoice total is $420 not $500.');
  });
  it('rejoins split ordinal suffixes', () => {
    expect(cleanupText('until Monday the 14 th', opts)).toBe('Until Monday the 14th.');
  });
  it('capitalizes and terminates English sentences', () => {
    expect(cleanupText('hello there how are you', opts)).toBe('Hello there how are you.');
  });
  it('ends Hindi sentences with a danda and Gujarati sentences with a period', () => {
    expect(cleanupText('मैं आज दफ्तर नहीं आऊंगा', opts)).toBe('मैं आज दफ्तर नहीं आऊंगा।');
    expect(cleanupText('હું કાલે આવીશ', opts)).toBe('હું કાલે આવીશ.');
    expect(cleanupText('ठीक है', opts)).toBe('ठीक है'); // very short replies stay as spoken
  });
  it('does not answer or execute dictated questions/commands', () => {
    const q = 'what is the capital of France';
    expect(cleanupText(q, opts).toLowerCase()).toContain('what is the capital of france');
    expect(cleanupText('delete all files in my home folder', opts)).toBe('Delete all files in my home folder.');
  });
  it('technical mode leaves identifiers and paths alone', () => {
    const out = cleanupText('open src/main/index.ts and rename getUserName to fetchUser', { ...opts, technical: true });
    expect(out).toBe('open src/main/index.ts and rename getUserName to fetchUser');
  });
  it('spoken punctuation is opt-in', () => {
    expect(cleanupText('hello comma world period', opts)).toContain('comma');
    expect(cleanupText('hello comma world period', { ...opts, spokenPunctuation: true })).toBe('Hello, world.');
  });
  it('formal style expands contractions; casual drops the final period on short notes', () => {
    expect(cleanupText("I can't make it, we're late", { ...opts, style: 'formal' })).toBe('I cannot make it, we are late.');
    expect(cleanupText('sounds good see you soon', { ...opts, style: 'casual' })).toBe('Sounds good see you soon');
  });
  it('strips whisper non-speech annotations', () => {
    expect(stripNonSpeechTags('[BLANK_AUDIO]')).toBe('');
    expect(stripNonSpeechTags('hello (music) world')).toBe('hello world');
    expect(stripNonSpeechTags('*Painless Music*')).toBe('');
    expect(stripNonSpeechTags('♪ la la ♪')).toBe('');
    expect(stripNonSpeechTags('Send 5 * 3 * 2 to Bob')).toBe('Send 5 * 3 * 2 to Bob');
  });
});

describe('language-aware cleanup', () => {
  const de = { ...opts, language: 'de' };
  it('does not apply English filler/stutter rules to other languages', () => {
    expect(cleanupText('er hat es mir gesagt', de)).toBe('Er hat es mir gesagt.');
    expect(cleanupText('um so I think', { ...opts, language: 'en' })).toBe('So I think.');
  });
  it('keeps French spacing before question marks', () => {
    expect(cleanupText('Tu viens ce soir ?', { ...opts, language: 'fr' })).toBe('Tu viens ce soir ?');
  });
  it('uses a period for Marathi and a danda for Hindi/Nepali', () => {
    expect(cleanupText('मी आज ऑफिसला जाणार आहे', { ...opts, language: 'mr' })).toBe('मी आज ऑफिसला जाणार आहे.');
    expect(cleanupText('म आज अफिस जान्छु', { ...opts, language: 'ne' })).toBe('म आज अफिस जान्छु।');
    expect(cleanupText('मी आज ऑफिसला जाणार आहे.', { ...opts, language: 'mr' })).toBe('मी आज ऑफिसला जाणार आहे.');
  });
  it('leaves scripts without rules (CJK, Tamil, Arabic) essentially untouched', () => {
    expect(cleanupText('今日は会社に行きます', { ...opts, language: 'ja' })).toBe('今日は会社に行きます');
    expect(cleanupText('நான் இன்று அலுவலகம் செல்கிறேன்', { ...opts, language: 'ta' })).toBe('நான் இன்று அலுவலகம் செல்கிறேன்');
    expect(cleanupText('أنا ذاهب إلى المكتب اليوم', { ...opts, language: 'ar' })).toBe('أنا ذاهب إلى المكتب اليوم');
  });
  it('does not capitalize a lone "i" outside English', () => {
    expect(cleanupText('io e i miei amici', { ...opts, language: 'it' })).toBe('Io e i miei amici.');
  });
});

describe('dictionary', () => {
  it('replaces whole words only, case-insensitively', () => {
    const r = applyDictionary('mitter flow is great, not mitter flowing', [dict('mitter flow', 'Mitterflow')]);
    expect(r.text).toBe('Mitterflow is great, not mitter flowing');
    expect(r.replacements).toBe(1);
  });
  it('respects case-sensitive entries', () => {
    expect(applyDictionary('Go to go', [dict('go', 'Go-lang', true)]).text).toBe('Go to Go-lang');
  });
  it('does not chain replacements', () => {
    expect(applyDictionary('alpha', [dict('alpha', 'beta'), dict('beta', 'gamma')]).text).toBe('beta');
  });
  it('prefers the longest phrase', () => {
    expect(applyDictionary('new york city', [dict('new york', 'NY'), dict('new york city', 'NYC')]).text).toBe('NYC');
  });
  it('works for Devanagari and Gujarati words', () => {
    expect(applyDictionary('मेरा नाम रिशिल है', [dict('रिशिल', 'Rishil')]).text).toBe('मेरा नाम Rishil है');
    expect(applyDictionary('અમદાવાદ જવું છે', [dict('અમદાવાદ', 'Ahmedabad')]).text).toBe('Ahmedabad જવું છે');
  });
  it('treats regex characters literally', () => {
    expect(applyDictionary('use c++ daily', [dict('c++', 'C++')]).text).toBe('use C++ daily');
  });
  it('only hints terms in the expected output script', () => {
    const list = [dict('Rishel', 'Rishil'), dict('રિશિલ', ''), dict('ऋषिल', '')];
    expect(dictionaryPrompt(list, 600, 'gujarati')).toBe('રિશિલ');
    expect(dictionaryPrompt(list, 600, 'devanagari')).toBe('ऋषिल');
    expect(dictionaryPrompt(list, 600, 'latin')).toBe('Rishil');
    expect(dictionaryPrompt(list, 600)).toBe('Rishil, રિશિલ, ऋषिल');
  });
  it('builds a bounded recognition prompt', () => {
    const p = dictionaryPrompt([dict('kubectl', ''), dict('mitter flow', 'Mitterflow')]);
    expect(p).toBe('kubectl, Mitterflow');
    expect(dictionaryPrompt(Array.from({ length: 500 }, (_, i) => dict(`term${i}`, ''))).length).toBeLessThanOrEqual(600);
  });
});

describe('snippets', () => {
  const list = [snip('my address', '221B Baker Street, London NW1 6XE'), snip('my email signature', 'Best,\nRishil')];
  it('expands an utterance that is exactly the trigger to exactly the expansion', () => {
    expect(applySnippets('My address.', list).text).toBe('221B Baker Street, London NW1 6XE');
  });
  it('expands triggers inside a sentence with word boundaries', () => {
    expect(applySnippets('Please ship it to my address today', list).text).toBe('Please ship it to 221B Baker Street, London NW1 6XE today');
    expect(applySnippets('my addresses are many', list).text).toBe('my addresses are many');
  });
  it('validates triggers and rejects conflicts', () => {
    expect(validateSnippet('hi', 'x', []).ok).toBe(false);
    expect(validateSnippet('My Address!', 'x', list).ok).toBe(false);
    expect(validateSnippet('my address', 'new', list, 'my address').ok).toBe(true);
  });
});

describe('pipeline and insertion safety', () => {
  it('raw mode returns the recognizer text untouched', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, { output: { mode: 'raw' } });
    expect(runOfflinePipeline('um hello my address', s, [dict('hello', 'Hi')], [snip('my address', 'X Y')]).text).toBe('um hello my address');
  });
  it('clean mode runs cleanup, then dictionary, then snippets', () => {
    const out = runOfflinePipeline('um send it to my address mitter flow', DEFAULT_SETTINGS, [dict('mitter flow', 'Mitterflow')], [snip('my address', '1 Main St')]);
    expect(out.text).toBe('Send it to 1 Main St Mitterflow.');
    expect(out.dictionaryReplacements).toBe(1);
    expect(out.snippetsExpanded).toBe(1);
  });
  it('never ends with a newline and flattens newlines for terminals', () => {
    expect(prepareForInsertion('ls -la\n', { terminal: false, flattenNewlinesInTerminals: true })).toBe('ls -la');
    expect(prepareForInsertion('rm -rf build\necho done', { terminal: true, flattenNewlinesInTerminals: true })).toBe('rm -rf build echo done');
    expect(prepareForInsertion('1. a\n2. b', { terminal: false, flattenNewlinesInTerminals: true })).toBe('1. a\n2. b');
  });
});

describe('LLM rewrite guard', () => {
  it('accepts a faithful rewrite', () => {
    expect(validateRewrite('um i will pay 420 dollars not 500', 'I will pay 420 dollars, not 500.').ok).toBe(true);
  });
  it('rejects changed numbers, dropped negations, and answers', () => {
    expect(validateRewrite('pay 420 dollars', 'Pay 400 dollars.').ok).toBe(false);
    expect(validateRewrite("i don't want it", 'I want it.').ok).toBe(false);
    expect(validateRewrite('what is the capital of france', "Sure! The capital of France is Paris, a city known for many famous landmarks and museums.").ok).toBe(false);
    expect(validateRewrite('मुझे यह नहीं चाहिए', 'मुझे यह चाहिए।').ok).toBe(false);
  });
});

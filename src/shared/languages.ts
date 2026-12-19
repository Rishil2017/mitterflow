/**
 * Languages supported by OpenAI Whisper (large-v3 / large-v3-turbo), keyed by the ISO code whisper.cpp
 * accepts. `whisper` is the full name whisper.cpp reports back; `label` is shown in the UI.
 * Support by the model does not mean equal quality: only languages listed in MEASURED_LANGUAGES were
 * measured in Mitterflow's tests.
 */
export const WHISPER_LANGUAGES: ReadonlyArray<{ code: string; whisper: string; label: string }> = [
  { code: 'en', whisper: 'english', label: 'English' },
  { code: 'hi', whisper: 'hindi', label: 'Hindi (हिन्दी)' },
  { code: 'gu', whisper: 'gujarati', label: 'Gujarati (ગુજરાતી)' },
  { code: 'mr', whisper: 'marathi', label: 'Marathi (मराठी)' },
  { code: 'bn', whisper: 'bengali', label: 'Bengali (বাংলা)' },
  { code: 'ta', whisper: 'tamil', label: 'Tamil (தமிழ்)' },
  { code: 'te', whisper: 'telugu', label: 'Telugu (తెలుగు)' },
  { code: 'kn', whisper: 'kannada', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'ml', whisper: 'malayalam', label: 'Malayalam (മലയാളം)' },
  { code: 'pa', whisper: 'punjabi', label: 'Punjabi (ਪੰਜਾਬੀ)' },
  { code: 'ur', whisper: 'urdu', label: 'Urdu (اردو)' },
  { code: 'ne', whisper: 'nepali', label: 'Nepali (नेपाली)' },
  { code: 'as', whisper: 'assamese', label: 'Assamese (অসমীয়া)' },
  { code: 'sd', whisper: 'sindhi', label: 'Sindhi' },
  { code: 'si', whisper: 'sinhala', label: 'Sinhala (සිංහල)' },
  { code: 'sa', whisper: 'sanskrit', label: 'Sanskrit (संस्कृतम्)' },
  { code: 'zh', whisper: 'chinese', label: 'Chinese (中文)' },
  { code: 'yue', whisper: 'cantonese', label: 'Cantonese (粵語)' },
  { code: 'ja', whisper: 'japanese', label: 'Japanese (日本語)' },
  { code: 'ko', whisper: 'korean', label: 'Korean (한국어)' },
  { code: 'es', whisper: 'spanish', label: 'Spanish (Español)' },
  { code: 'fr', whisper: 'french', label: 'French (Français)' },
  { code: 'de', whisper: 'german', label: 'German (Deutsch)' },
  { code: 'it', whisper: 'italian', label: 'Italian (Italiano)' },
  { code: 'pt', whisper: 'portuguese', label: 'Portuguese (Português)' },
  { code: 'nl', whisper: 'dutch', label: 'Dutch (Nederlands)' },
  { code: 'ru', whisper: 'russian', label: 'Russian (Русский)' },
  { code: 'uk', whisper: 'ukrainian', label: 'Ukrainian (Українська)' },
  { code: 'pl', whisper: 'polish', label: 'Polish (Polski)' },
  { code: 'tr', whisper: 'turkish', label: 'Turkish (Türkçe)' },
  { code: 'ar', whisper: 'arabic', label: 'Arabic (العربية)' },
  { code: 'fa', whisper: 'persian', label: 'Persian (فارسی)' },
  { code: 'he', whisper: 'hebrew', label: 'Hebrew (עברית)' },
  { code: 'id', whisper: 'indonesian', label: 'Indonesian' },
  { code: 'ms', whisper: 'malay', label: 'Malay' },
  { code: 'vi', whisper: 'vietnamese', label: 'Vietnamese (Tiếng Việt)' },
  { code: 'th', whisper: 'thai', label: 'Thai (ไทย)' },
  { code: 'tl', whisper: 'tagalog', label: 'Tagalog / Filipino' },
  { code: 'sv', whisper: 'swedish', label: 'Swedish (Svenska)' },
  { code: 'no', whisper: 'norwegian', label: 'Norwegian (Norsk)' },
  { code: 'nn', whisper: 'nynorsk', label: 'Norwegian Nynorsk' },
  { code: 'da', whisper: 'danish', label: 'Danish (Dansk)' },
  { code: 'fi', whisper: 'finnish', label: 'Finnish (Suomi)' },
  { code: 'is', whisper: 'icelandic', label: 'Icelandic' },
  { code: 'el', whisper: 'greek', label: 'Greek (Ελληνικά)' },
  { code: 'cs', whisper: 'czech', label: 'Czech (Čeština)' },
  { code: 'sk', whisper: 'slovak', label: 'Slovak' },
  { code: 'sl', whisper: 'slovenian', label: 'Slovenian' },
  { code: 'hu', whisper: 'hungarian', label: 'Hungarian (Magyar)' },
  { code: 'ro', whisper: 'romanian', label: 'Romanian (Română)' },
  { code: 'bg', whisper: 'bulgarian', label: 'Bulgarian' },
  { code: 'hr', whisper: 'croatian', label: 'Croatian' },
  { code: 'sr', whisper: 'serbian', label: 'Serbian' },
  { code: 'bs', whisper: 'bosnian', label: 'Bosnian' },
  { code: 'mk', whisper: 'macedonian', label: 'Macedonian' },
  { code: 'sq', whisper: 'albanian', label: 'Albanian' },
  { code: 'lt', whisper: 'lithuanian', label: 'Lithuanian' },
  { code: 'lv', whisper: 'latvian', label: 'Latvian' },
  { code: 'et', whisper: 'estonian', label: 'Estonian' },
  { code: 'be', whisper: 'belarusian', label: 'Belarusian' },
  { code: 'ca', whisper: 'catalan', label: 'Catalan' },
  { code: 'gl', whisper: 'galician', label: 'Galician' },
  { code: 'eu', whisper: 'basque', label: 'Basque' },
  { code: 'cy', whisper: 'welsh', label: 'Welsh' },
  { code: 'br', whisper: 'breton', label: 'Breton' },
  { code: 'oc', whisper: 'occitan', label: 'Occitan' },
  { code: 'lb', whisper: 'luxembourgish', label: 'Luxembourgish' },
  { code: 'fo', whisper: 'faroese', label: 'Faroese' },
  { code: 'mt', whisper: 'maltese', label: 'Maltese' },
  { code: 'la', whisper: 'latin', label: 'Latin' },
  { code: 'hy', whisper: 'armenian', label: 'Armenian' },
  { code: 'ka', whisper: 'georgian', label: 'Georgian' },
  { code: 'az', whisper: 'azerbaijani', label: 'Azerbaijani' },
  { code: 'kk', whisper: 'kazakh', label: 'Kazakh' },
  { code: 'uz', whisper: 'uzbek', label: 'Uzbek' },
  { code: 'tk', whisper: 'turkmen', label: 'Turkmen' },
  { code: 'tg', whisper: 'tajik', label: 'Tajik' },
  { code: 'tt', whisper: 'tatar', label: 'Tatar' },
  { code: 'ba', whisper: 'bashkir', label: 'Bashkir' },
  { code: 'mn', whisper: 'mongolian', label: 'Mongolian' },
  { code: 'ps', whisper: 'pashto', label: 'Pashto' },
  { code: 'bo', whisper: 'tibetan', label: 'Tibetan' },
  { code: 'my', whisper: 'myanmar', label: 'Burmese (Myanmar)' },
  { code: 'km', whisper: 'khmer', label: 'Khmer' },
  { code: 'lo', whisper: 'lao', label: 'Lao' },
  { code: 'jw', whisper: 'javanese', label: 'Javanese' },
  { code: 'su', whisper: 'sundanese', label: 'Sundanese' },
  { code: 'sw', whisper: 'swahili', label: 'Swahili' },
  { code: 'am', whisper: 'amharic', label: 'Amharic' },
  { code: 'yo', whisper: 'yoruba', label: 'Yoruba' },
  { code: 'ha', whisper: 'hausa', label: 'Hausa' },
  { code: 'so', whisper: 'somali', label: 'Somali' },
  { code: 'sn', whisper: 'shona', label: 'Shona' },
  { code: 'ln', whisper: 'lingala', label: 'Lingala' },
  { code: 'mg', whisper: 'malagasy', label: 'Malagasy' },
  { code: 'af', whisper: 'afrikaans', label: 'Afrikaans' },
  { code: 'yi', whisper: 'yiddish', label: 'Yiddish' },
  { code: 'ht', whisper: 'haitian creole', label: 'Haitian Creole' },
  { code: 'mi', whisper: 'maori', label: 'Maori' },
  { code: 'haw', whisper: 'hawaiian', label: 'Hawaiian' },
];

export const LANGUAGE_CODES = WHISPER_LANGUAGES.map((l) => l.code);

/** Languages Mitterflow measured on real speech (see docs/TEST_REPORT.md). */
export const MEASURED_LANGUAGES = new Set(['en', 'hi', 'gu']);

export function codeFromWhisperName(name: string | null | undefined): string | null {
  if (!name) return null;
  const n = name.toLowerCase();
  const hit = WHISPER_LANGUAGES.find((l) => l.whisper === n || l.code === n);
  return hit ? hit.code : null;
}

export function languageLabel(code: string | null | undefined): string {
  if (!code) return 'unknown';
  return WHISPER_LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

import { z } from 'zod';
import { LANGUAGE_CODES } from './languages';

/** Physical modifier keys the native helper can watch (left/right distinguished). */
export const ModifierKeySchema = z.enum([
  'leftControl',
  'rightControl',
  'leftShift',
  'rightShift',
  'leftOption',
  'rightOption',
  'leftCommand',
  'rightCommand',
  'fn',
]);
export type ModifierKey = z.infer<typeof ModifierKeySchema>;

/** A hold-to-talk shortcut: a set of modifiers, optionally with one non-modifier key (macOS virtual key code). */
export const HoldShortcutSchema = z.object({
  modifiers: z.array(ModifierKeySchema).max(4),
  keyCode: z.number().int().min(0).max(255).nullable(),
});
export type HoldShortcut = z.infer<typeof HoldShortcutSchema>;

/** 'auto' or any language code Whisper supports (see languages.ts). */
export const LanguageSchema = z.string().refine((v) => v === 'auto' || LANGUAGE_CODES.includes(v), 'Unsupported language');
export type Language = z.infer<typeof LanguageSchema>;

export const SettingsSchema = z.object({
  onboardingComplete: z.boolean(),
  shortcuts: z.object({
    /** Native hold-to-talk. null disables it. */
    pushToTalk: HoldShortcutSchema.nullable(),
    /** Electron accelerator that starts/stops a recording. Empty string disables it. */
    toggle: z.string().max(64),
    /** Electron accelerator that pastes the last transcript into the focused app. Empty disables it. */
    pasteLast: z.string().max(64),
  }),
  audio: z.object({
    /** MediaDeviceInfo.deviceId, or null for the system default. */
    deviceId: z.string().max(512).nullable(),
    deviceLabel: z.string().max(512).nullable(),
    minDurationMs: z.number().int().min(100).max(5000),
    /** RMS (dBFS) below which a recording is treated as silence. */
    silenceThresholdDb: z.number().min(-90).max(-10),
    maxRecordingSec: z.number().int().min(10).max(1800),
  }),
  asr: z.object({
    provider: z.enum(['local', 'cloud']),
    localModelId: z.string().max(64),
    customModelPath: z.string().max(4096).nullable(),
    language: LanguageSchema,
    /**
     * Output script for Hindi / mixed Hindi-English speech, steered by a recognizer hint (not transliteration):
     * devanagari = no hint; mixed = Hindi in Devanagari with English words in Latin; roman = everything in Latin.
     */
    hindiScript: z.enum(['devanagari', 'mixed', 'roman']),
    /** Whisper "translate" task: output English regardless of spoken language. Off unless the user enables it. */
    translateToEnglish: z.boolean(),
    threads: z.number().int().min(1).max(32),
    /** Language-specialised models used automatically when that language is selected (null = main model). */
    languageModels: z.object({
      gu: z.string().max(64).nullable(),
      hi: z.string().max(64).nullable(),
      ta: z.string().max(64).nullable(),
      te: z.string().max(64).nullable(),
      kn: z.string().max(64).nullable(),
    }),
    cloud: z.object({
      preset: z.enum(['openai', 'groq', 'custom']),
      baseUrl: z.string().url().max(512),
      model: z.string().min(1).max(128),
      timeoutSec: z.number().int().min(5).max(300),
    }),
  }),
  output: z.object({
    mode: z.enum(['raw', 'clean']),
    style: z.enum(['none', 'casual', 'formal']),
    technicalMode: z.boolean(),
    spokenPunctuation: z.boolean(),
    llm: z.object({
      enabled: z.boolean(),
      provider: z.enum(['ollama', 'openai', 'groq', 'custom']),
      baseUrl: z.string().url().max(512),
      model: z.string().min(1).max(128),
      timeoutSec: z.number().int().min(3).max(120),
    }),
  }),
  insertion: z.object({
    /** paste: verified clipboard paste into the captured field. copy: only put text on the clipboard. */
    method: z.enum(['paste', 'copy']),
    restoreClipboard: z.boolean(),
    pasteTimeoutMs: z.number().int().min(300).max(5000),
    /** Replace line breaks with spaces when the target is a terminal, so nothing is executed. */
    flattenNewlinesInTerminals: z.boolean(),
  }),
  history: z.object({
    enabled: z.boolean(),
    /** 0 keeps entries until deleted. */
    retentionDays: z.number().int().min(0).max(3650),
    keepAudio: z.boolean(),
  }),
  ui: z.object({
    theme: z.enum(['system', 'light', 'dark']),
    showOverlay: z.boolean(),
    sounds: z.boolean(),
    openAtLogin: z.boolean(),
  }),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const CLOUD_ASR_PRESETS = {
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini-transcribe' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo' },
  custom: { baseUrl: 'https://api.openai.com/v1', model: 'whisper-1' },
} as const;

export const LLM_PRESETS = {
  ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'qwen2.5:3b' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.1-8b-instant' },
  custom: { baseUrl: 'http://127.0.0.1:8080/v1', model: 'local-model' },
} as const;

export const DEFAULT_SETTINGS: Settings = {
  onboardingComplete: false,
  shortcuts: {
    pushToTalk: { modifiers: ['rightOption'], keyCode: null },
    toggle: 'Control+Alt+Space',
    pasteLast: 'Control+Alt+V',
  },
  audio: {
    deviceId: null,
    deviceLabel: null,
    minDurationMs: 350,
    silenceThresholdDb: -55,
    maxRecordingSec: 300,
  },
  asr: {
    provider: 'local',
    localModelId: 'large-v3-turbo-q5_0',
    customModelPath: null,
    language: 'auto',
    hindiScript: 'devanagari',
    translateToEnglish: false,
    threads: 4,
    languageModels: {
      gu: 'gujarati-medium-iitm-q5_0',
      hi: 'hindi-medium-iitm-q5_0',
      ta: 'tamil-medium-iitm-q5_0',
      te: 'telugu-medium-iitm-q5_0',
      kn: 'kannada-medium-iitm-q5_0',
    },
    cloud: { preset: 'openai', ...CLOUD_ASR_PRESETS.openai, timeoutSec: 30 },
  },
  output: {
    mode: 'clean',
    style: 'none',
    technicalMode: false,
    spokenPunctuation: false,
    llm: { enabled: false, provider: 'ollama', ...LLM_PRESETS.ollama, timeoutSec: 20 },
  },
  insertion: {
    method: 'paste',
    restoreClipboard: true,
    pasteTimeoutMs: 1500,
    flattenNewlinesInTerminals: true,
  },
  history: { enabled: true, retentionDays: 30, keepAudio: false },
  ui: { theme: 'system', showOverlay: true, sounds: false, openAtLogin: false },
};

/** Deep partial used for settings updates coming from the renderer. */
export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends unknown[] ? T[K] : DeepPartial<T[K]>) : T[K] };

export function mergeSettings(base: Settings, patch: unknown): Settings {
  const merged = deepMerge(base as unknown as Record<string, unknown>, patch);
  return SettingsSchema.parse(merged);
}

function deepMerge(base: Record<string, unknown>, patch: unknown): Record<string, unknown> {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    if (!(key in base)) continue; // unknown keys are dropped, never stored
    const current = base[key];
    if (current && typeof current === 'object' && !Array.isArray(current) && value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = deepMerge(current as Record<string, unknown>, value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** Parse stored settings, falling back to defaults for anything missing or invalid. */
export function loadSettings(raw: unknown): Settings {
  const merged = deepMerge(DEFAULT_SETTINGS as unknown as Record<string, unknown>, raw);
  // Reset only the invalid fields to their defaults instead of discarding every stored setting.
  for (let attempt = 0; attempt < 20; attempt++) {
    const parsed = SettingsSchema.safeParse(merged);
    if (parsed.success) return parsed.data;
    for (const issue of parsed.error.issues) resetPath(merged, issue.path as (string | number)[]);
  }
  return DEFAULT_SETTINGS;
}

function resetPath(target: Record<string, unknown>, path: (string | number)[]): void {
  let node: unknown = target;
  let def: unknown = DEFAULT_SETTINGS;
  // Reset the nearest object-level field that exists in the defaults.
  const keys = path.filter((k): k is string => typeof k === 'string');
  for (let i = 0; i < keys.length - 1; i++) {
    node = (node as Record<string, unknown>)?.[keys[i]];
    def = (def as Record<string, unknown>)?.[keys[i]];
  }
  const last = keys[keys.length - 1];
  if (last !== undefined && node && typeof node === 'object' && def && typeof def === 'object') {
    (node as Record<string, unknown>)[last] = structuredClone((def as Record<string, unknown>)[last]);
  }
}

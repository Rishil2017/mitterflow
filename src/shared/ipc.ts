import { z } from 'zod';

export * from './channels';

const id = z.string().min(1).max(64);
const none = z.undefined().or(z.null()).or(z.object({}).strict());

export const InvokeSchemas = {
  'status.get': none,
  'settings.get': none,
  'settings.update': z.record(z.string(), z.unknown()),
  'session.toggle': none,
  'session.cancel': none,
  'session.testDictation': none,
  'session.copyLast': none,
  'history.list': z.object({ search: z.string().max(200).optional(), limit: z.number().int().min(1).max(500).optional(), offset: z.number().int().min(0).optional() }),
  'history.delete': z.object({ id }),
  'history.deleteAll': none,
  'history.copy': z.object({ id, which: z.enum(['final', 'raw']) }),
  'history.retry': z.object({ id }),
  'history.export': z.object({ format: z.enum(['json', 'csv']) }),
  'dictionary.list': none,
  'dictionary.upsert': z.object({ id: id.optional(), phrase: z.string().min(1).max(200), replacement: z.string().max(200), caseSensitive: z.boolean() }),
  'dictionary.delete': z.object({ id }),
  'dictionary.import': none,
  'dictionary.export': none,
  'snippets.list': none,
  'snippets.upsert': z.object({ id: id.optional(), trigger: z.string().min(1).max(100), expansion: z.string().min(1).max(10_000) }),
  'snippets.delete': z.object({ id }),
  'models.list': none,
  'models.download': z.object({ id }),
  'models.cancel': z.object({ id }),
  'models.delete': z.object({ id }),
  'models.verify': z.object({ id }),
  'models.chooseFile': none,
  'models.clearCustom': none,
  'credentials.status': none,
  'credentials.set': z.object({ name: z.enum(['asr-cloud', 'llm']), value: z.string().min(1).max(512) }),
  'credentials.clear': z.object({ name: z.enum(['asr-cloud', 'llm']) }),
  'permissions.request': z.object({ which: z.enum(['microphone', 'accessibility', 'inputMonitoring']) }),
  'permissions.recheck': none,
  'permissions.openSettings': z.object({ which: z.enum(['microphone', 'accessibility', 'inputMonitoring']) }),
  'audio.devices': none,
  'audio.micTest': z.object({ seconds: z.number().min(1).max(10) }),
  'app.openDataFolder': none,
  'app.openLink': z.object({ which: z.enum(['support', 'source']) }),
  'app.quit': none,
} as const;

export type InvokeMethod = keyof typeof InvokeSchemas;

export type AppEvent =
  | { type: 'status' }
  | { type: 'history-changed' }
  | { type: 'dictionary-changed' }
  | { type: 'snippets-changed' }
  | { type: 'settings-changed' }
  | { type: 'download'; progress: import('./types').DownloadProgress }
  | { type: 'mic-level'; level: number }
  | { type: 'result'; result: import('./types').DictationResult }
  | { type: 'navigate'; page: string };

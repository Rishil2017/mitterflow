import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, nativeTheme, Notification, powerMonitor, shell, systemPreferences } from 'electron';
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EVENT_CHANNEL, INVOKE_CHANNEL, InvokeSchemas, OVERLAY_ACTION_CHANNEL, type AppEvent, type InvokeMethod } from '../shared/ipc';
import { loadSettings, mergeSettings, type HoldShortcut, type Settings } from '../shared/settings';
import type { AppStatus, DictationResult, OverlayState, PermissionState } from '../shared/types';
import { CloudAsrProvider } from './asr/cloudProvider';
import type { AsrProvider } from './asr/types';
import { reapOrphanedServer, WhisperServerProvider } from './asr/whisperServer';
import { CaptureController, CaptureError } from './audio/captureController';
import { decodeWav, durationMs, peakWindowDb } from './audio/wav';
import { CredentialStore } from './credentials';
import { looksLikeGgmlModel, MODEL_CATALOG, ModelManager } from './models/modelManager';
import { MacHelperBridge } from './platform/macHelperBridge';
import { UnsupportedBridge, type NativeBridge } from './platform/nativeBridge';
import { binaryPath, dataDir } from './paths';
import { DictationController } from './session/dictationController';
import { Store } from './store/db';
import { validateSnippet } from './text/dictionary';
import { createTray, type TrayController } from './tray';
import { APP_ORIGIN, createCaptureWindow, createMainWindow, createOverlayWindow, handleAppProtocol, lockDownSessions, registerAppScheme, updateOverlay } from './windows';

app.setName('Mitterflow');
registerAppScheme();

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

// ---------------------------------------------------------------- logging (events only, never transcripts or keys)
let logFile = '';
function log(msg: string): void {
  const line = `${new Date().toISOString()} ${msg}\n`;
  if (!app.isPackaged) process.stdout.write(line);
  if (logFile) {
    try {
      appendFileSync(logFile, line);
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------- state
let store: Store;
let settings: Settings;
let credentials: CredentialStore;
let models: ModelManager;
let native: NativeBridge;
let capture: CaptureController;
let controller: DictationController;
let asr: AsrProvider | null = null;
let asrKey = '';
let mainWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let captureWindow: BrowserWindow | null = null;
let tray: TrayController | null = null;
let shortcutErrors: string[] = [];
let quitting = false;
let micTestActive = false;

function emitEvent(event: AppEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(EVENT_CHANNEL, event);
}

function notify(title: string, body: string): void {
  if (Notification.isSupported()) new Notification({ title, body, silent: true }).show();
}

// ---------------------------------------------------------------- recognition provider

/** Specialist languages whose models stop at pauses and need phrase segmentation (measured). */
const PHRASE_LANGUAGES = new Set(['gu', 'kn']);

function modelPathFromSettings(s: Settings): { path: string; label: string; specialist?: boolean } {
  if (s.asr.customModelPath) return { path: s.asr.customModelPath, label: `Custom model (${s.asr.customModelPath.split(/[\\/]/).pop()})` };
  // A language-specialised model is used when that language is selected and the model is installed.
  // The Hindi specialist writes everything in Devanagari, so it is only used when that script is wanted.
  const L = s.asr.language;
  const lang = L === 'gu' || L === 'ta' || L === 'te' || L === 'kn' || (L === 'hi' && s.asr.hindiScript === 'devanagari') ? L : null;
  const special = lang ? s.asr.languageModels[lang] : null;
  if (special && models.isInstalled(special)) {
    const e = MODEL_CATALOG.find((m) => m.id === special)!;
    return { path: models.pathFor(special)!, label: e.label, specialist: true };
  }
  const entry = MODEL_CATALOG.find((m) => m.id === s.asr.localModelId) ?? MODEL_CATALOG[0];
  return { path: models.pathFor(entry.id)!, label: entry.label };
}

function getAsr(): AsrProvider {
  const s = settings;
  const key =
    s.asr.provider === 'cloud'
      ? `cloud|${s.asr.cloud.baseUrl}|${s.asr.cloud.model}|${s.asr.cloud.timeoutSec}`
      : `local|${modelPathFromSettings(s).path}|${s.asr.threads}`;
  if (asr && key === asrKey) return asr;
  void asr?.dispose();
  asrKey = key;
  if (s.asr.provider === 'cloud') {
    const presetLabel = s.asr.cloud.preset === 'custom' ? new URL(s.asr.cloud.baseUrl).host : s.asr.cloud.preset === 'openai' ? 'OpenAI' : 'Groq';
    const cloud = new CloudAsrProvider({ presetLabel, baseUrl: s.asr.cloud.baseUrl, model: s.asr.cloud.model, timeoutSec: s.asr.cloud.timeoutSec, getApiKey: () => credentials.get('asr-cloud') });
    cloud.hasKey = () => credentials.has('asr-cloud');
    asr = cloud;
  } else {
    const m = modelPathFromSettings(s);
    asr = new WhisperServerProvider({ binaryPath: binaryPath('whisper-server'), modelPath: m.path, modelLabel: m.label, threads: s.asr.threads, log: (x) => log(`[asr] ${x}`), pidFile: join(dataDir(), 'whisper-server.pid'), phraseSegmentation: !!m.specialist && PHRASE_LANGUAGES.has(s.asr.language), noTemperatureFallback: !!m.specialist });
  }
  return asr;
}

// ---------------------------------------------------------------- shortcuts

function describeHold(h: HoldShortcut | null): string | null {
  if (!h) return null;
  const names: Record<string, string> = { leftControl: 'Left ⌃', rightControl: 'Right ⌃', leftShift: 'Left ⇧', rightShift: 'Right ⇧', leftOption: 'Left ⌥', rightOption: 'Right ⌥', leftCommand: 'Left ⌘', rightCommand: 'Right ⌘', fn: 'fn' };
  const parts = h.modifiers.map((m) => names[m] ?? m);
  if (h.keyCode !== null) parts.push(`key ${h.keyCode}`);
  return parts.join(' + ');
}

async function applyShortcuts(): Promise<void> {
  shortcutErrors = [];
  globalShortcut.unregisterAll();
  const { toggle, pasteLast, pushToTalk } = settings.shortcuts;
  if (toggle) {
    try {
      if (!globalShortcut.register(toggle, () => controller.toggle('toggle'))) shortcutErrors.push(`Toggle shortcut ${toggle} is already used by another app or the system.`);
    } catch {
      shortcutErrors.push(`Toggle shortcut "${toggle}" is not a valid accelerator.`);
    }
  }
  if (pasteLast) {
    try {
      if (pasteLast === toggle) shortcutErrors.push('Paste-last shortcut is the same as the toggle shortcut.');
      else if (!globalShortcut.register(pasteLast, () => void controller.pasteLast())) shortcutErrors.push(`Paste-last shortcut ${pasteLast} is already used by another app or the system.`);
    } catch {
      shortcutErrors.push(`Paste-last shortcut "${pasteLast}" is not a valid accelerator.`);
    }
  }
  if (controller.machine.phase !== 'idle') registerEscape(true);
  if (native.supported) {
    const ok = await native.setHoldShortcuts(pushToTalk ? [{ id: 'ptt', ...pushToTalk }] : []);
    if (pushToTalk && !ok) shortcutErrors.push('Hold-to-talk needs Input Monitoring permission (System Settings → Privacy & Security → Input Monitoring).');
  } else if (pushToTalk) {
    shortcutErrors.push('Hold-to-talk is not available on this platform yet; use the toggle shortcut.');
  }
  emitEvent({ type: 'status' });
}

let escapeRegistered = false;
function registerEscape(on: boolean): void {
  if (on && !escapeRegistered) {
    escapeRegistered = globalShortcut.register('Escape', () => void controller.cancel('Canceled with Escape.'));
  } else if (!on && escapeRegistered) {
    globalShortcut.unregister('Escape');
    escapeRegistered = false;
  }
}

// ---------------------------------------------------------------- status

let lastRearm = 0;
let lastPermLog = '';
async function permissionState(): Promise<PermissionState> {
  const p = native.supported ? await native.permissions() : null;
  // The app's own Accessibility trust is logged next to the helper's so a stale permission entry (both false)
  // can be told apart from a helper attribution problem (app true, helper false).
  const appTrusted = process.platform === 'darwin' ? systemPreferences.isTrustedAccessibilityClient(false) : null;
  const summary = p ? `accessibility=${p.accessibility} (app=${appTrusted}) inputMonitoring=${p.inputMonitoring} microphone=${systemPreferences.getMediaAccessStatus('microphone')}` : 'helper unavailable';
  if (summary !== lastPermLog) {
    lastPermLog = summary;
    log(`permissions: ${summary}`);
  }
  // Input Monitoring granted in System Settings after launch: arm the hold-to-talk tap (at most every 10 s).
  if (p?.inputMonitoring && settings.shortcuts.pushToTalk && !native.holdShortcutActive && Date.now() - lastRearm > 10_000) {
    lastRearm = Date.now();
    void applyShortcuts();
  }
  const mic = process.platform === 'darwin' || process.platform === 'win32' ? systemPreferences.getMediaAccessStatus('microphone') : 'unknown';
  return {
    platform: process.platform,
    microphone: mic as PermissionState['microphone'],
    accessibility: p ? p.accessibility : null,
    inputMonitoring: p ? p.inputMonitoring : null,
    secureInput: p ? p.secureInput : null,
    helperRunning: native.running,
    holdShortcutActive: native.holdShortcutActive,
  };
}

async function status(): Promise<AppStatus> {
  const provider = getAsr();
  const llm = settings.output.llm;
  return {
    phase: controller.machine.phase,
    sessionId: controller.machine.sessionId,
    asr: { mode: provider.isCloud ? 'cloud' : 'local', label: provider.label, readiness: provider.readiness() },
    cleanup: {
      label: settings.output.mode === 'raw' ? 'Raw (no cleanup)' : llm.enabled ? `Advanced · ${llm.provider === 'ollama' ? 'Ollama (local)' : llm.provider} · ${llm.model}` : 'Offline rules',
      usesNetwork: settings.output.mode === 'clean' && llm.enabled && llm.provider !== 'ollama',
    },
    permissions: await permissionState(),
    shortcuts: { pushToTalk: describeHold(settings.shortcuts.pushToTalk), toggle: settings.shortcuts.toggle || null, pasteLast: settings.shortcuts.pasteLast || null, errors: shortcutErrors },
    lastResult: controller.last,
    lastError: controller.error,
    demoMode: false,
  };
}

// ---------------------------------------------------------------- history & audio retention

function saveHistory(result: DictationResult, wav: Buffer | null): void {
  if (!settings.history.enabled) return;
  const outcome = result.insert.kind === 'inserted' ? 'inserted' : `${result.insert.kind}: ${'reason' in result.insert ? result.insert.reason : ''}`;
  const id = store.addHistory({
    createdAt: result.createdAt,
    rawText: result.rawText,
    finalText: result.finalText,
    language: result.language,
    provider: result.provider,
    model: result.model,
    cleanup: result.cleanup,
    targetApp: result.targetApp,
    insertOutcome: outcome,
    audioDurationMs: result.audioDurationMs,
    timings: result.timings,
    audioPath: null,
  });
  if (wav && settings.history.keepAudio) {
    const path = join(dataDir('audio'), `${id}.wav`);
    writeFileSync(path, wav, { mode: 0o600 });
    store.db.prepare('UPDATE history SET audio_path = ? WHERE id = ?').run(path, id);
  }
  emitEvent({ type: 'history-changed' });
}

function removeFiles(paths: string[]): void {
  for (const p of paths) {
    try {
      if (existsSync(p)) unlinkSync(p);
    } catch (err) {
      log(`could not delete ${p}: ${(err as Error).message}`);
    }
  }
}

function enforceRetention(): void {
  removeFiles(store.pruneHistory(settings.history.retentionDays));
  if (!settings.history.keepAudio) removeFiles(store.clearAudioPaths());
  // Remove audio files no history row references (e.g. after a crash).
  const referenced = store.allAudioPaths();
  const dir = dataDir('audio');
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (!referenced.has(p)) removeFiles([p]);
  }
}

// ---------------------------------------------------------------- IPC

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

type Handler = (payload: never) => unknown;
const handlers: Record<InvokeMethod, Handler> = {
  'status.get': () => status(),
  'settings.get': () => settings,
  'settings.update': async (patch: Record<string, unknown>) => {
    const next = mergeSettings(settings, patch);
    const prev = settings;
    settings = next;
    store.saveSettingsJson(settings);
    if (JSON.stringify(prev.shortcuts) !== JSON.stringify(next.shortcuts)) await applyShortcuts();
    nativeTheme.themeSource = settings.ui.theme;
    if (prev.ui.openAtLogin !== next.ui.openAtLogin && app.isPackaged) app.setLoginItemSettings({ openAtLogin: next.ui.openAtLogin });
    if (prev.history.retentionDays !== next.history.retentionDays || prev.history.keepAudio !== next.history.keepAudio) enforceRetention();
    if (prev.asr.provider !== next.asr.provider || prev.asr.localModelId !== next.asr.localModelId || prev.asr.customModelPath !== next.asr.customModelPath || prev.asr.threads !== next.asr.threads || prev.asr.language !== next.asr.language || prev.asr.hindiScript !== next.asr.hindiScript || JSON.stringify(prev.asr.languageModels) !== JSON.stringify(next.asr.languageModels)) {
      const p = getAsr();
      if (!p.isCloud && p.readiness().state !== 'not-configured') void p.warmUp().catch(() => undefined).finally(() => emitEvent({ type: 'status' }));
    }
    tray?.refresh();
    emitEvent({ type: 'settings-changed' });
    emitEvent({ type: 'status' });
    return settings;
  },
  'session.toggle': () => controller.toggle('ui'),
  'session.cancel': () => controller.cancel('Canceled.'),
  'session.testDictation': () => {
    if (controller.machine.phase === 'idle') return controller.start('test');
    if (controller.machine.phase === 'recording') return controller.stop();
    return null;
  },
  'session.copyLast': () => controller.copyLast(),
  'history.list': (q: { search?: string; limit?: number; offset?: number }) => store.listHistory(q),
  'history.delete': ({ id }: { id: string }) => {
    removeFiles(store.deleteHistory(id));
    emitEvent({ type: 'history-changed' });
  },
  'history.deleteAll': async () => {
    const r = await dialog.showMessageBox(mainWindow!, { type: 'warning', buttons: ['Delete all', 'Cancel'], defaultId: 1, cancelId: 1, message: 'Delete all dictation history?', detail: 'This removes every saved transcript and any saved audio. It cannot be undone.' });
    if (r.response !== 0) return false;
    removeFiles(store.deleteAllHistory());
    emitEvent({ type: 'history-changed' });
    return true;
  },
  'history.copy': ({ id, which }: { id: string; which: 'final' | 'raw' }) => {
    const h = store.getHistory(id);
    if (!h) return false;
    clipboard.writeText(which === 'raw' ? h.rawText : h.finalText);
    return true;
  },
  'history.retry': async ({ id }: { id: string }) => {
    const h = store.getHistory(id);
    if (!h?.audioPath || !existsSync(h.audioPath)) throw new Error('No saved audio for this entry. Turn on "Keep audio" in Settings to make retry possible for future dictations.');
    const wav = readFileSync(h.audioPath);
    const { samples } = decodeWav(wav);
    const result = await controller.reprocess(wav, durationMs(samples));
    saveHistory(result, null);
    return result;
  },
  'history.export': async ({ format }: { format: 'json' | 'csv' }) => {
    const { entries } = store.listHistory({ limit: 500 });
    let all = entries;
    for (let offset = 500; all.length < store.listHistory({ limit: 1 }).total; offset += 500) all = all.concat(store.listHistory({ limit: 500, offset }).entries);
    const r = await dialog.showSaveDialog(mainWindow!, { defaultPath: `mitterflow-history.${format}` });
    if (r.canceled || !r.filePath) return false;
    if (format === 'json') writeFileSync(r.filePath, JSON.stringify(all, null, 2));
    else {
      const cols = ['createdAt', 'finalText', 'rawText', 'language', 'provider', 'model', 'cleanup', 'targetApp', 'insertOutcome', 'audioDurationMs'] as const;
      const lines = [cols.join(','), ...all.map((e) => cols.map((c) => csvCell(e[c])).join(','))];
      writeFileSync(r.filePath, lines.join('\n'));
    }
    return true;
  },
  'dictionary.list': () => store.listDictionary(),
  'dictionary.upsert': (input: { id?: string; phrase: string; replacement: string; caseSensitive: boolean }) => {
    const r = store.upsertDictionary(input);
    emitEvent({ type: 'dictionary-changed' });
    return r;
  },
  'dictionary.delete': ({ id }: { id: string }) => {
    store.deleteDictionary(id);
    emitEvent({ type: 'dictionary-changed' });
  },
  'dictionary.import': async () => {
    const r = await dialog.showOpenDialog(mainWindow!, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    if (statSync(r.filePaths[0]).size > 2_000_000) throw new Error('File is too large (2 MB max).');
    const res = store.importDictionary(readFileSync(r.filePaths[0], 'utf8'));
    emitEvent({ type: 'dictionary-changed' });
    return res;
  },
  'dictionary.export': async () => {
    const r = await dialog.showSaveDialog(mainWindow!, { defaultPath: 'mitterflow-dictionary.json' });
    if (r.canceled || !r.filePath) return false;
    writeFileSync(r.filePath, store.exportDictionary());
    return true;
  },
  'snippets.list': () => store.listSnippets(),
  'snippets.upsert': (input: { id?: string; trigger: string; expansion: string }) => {
    const v = validateSnippet(input.trigger, input.expansion, store.listSnippets(), input.id);
    if (!v.ok) throw new Error(v.error);
    const r = store.upsertSnippet(input);
    emitEvent({ type: 'snippets-changed' });
    return r;
  },
  'snippets.delete': ({ id }: { id: string }) => {
    store.deleteSnippet(id);
    emitEvent({ type: 'snippets-changed' });
  },
  'models.list': () => ({ models: models.list(), dir: models.dir, customModelPath: settings.asr.customModelPath }),
  'models.download': ({ id }: { id: string }) => {
    void models.download(id).then(
      () => {
        emitEvent({ type: 'status' });
        if (settings.asr.localModelId === id && !settings.asr.customModelPath) {
          asrKey = '';
          void getAsr().warmUp().catch(() => undefined).finally(() => emitEvent({ type: 'status' }));
        }
      },
      () => emitEvent({ type: 'status' }),
    );
    return true;
  },
  'models.cancel': ({ id }: { id: string }) => models.cancel(id),
  'models.delete': async ({ id }: { id: string }) => {
    if (!settings.asr.customModelPath && settings.asr.localModelId === id) {
      await asr?.dispose();
      asr = null;
      asrKey = '';
    }
    models.delete(id);
    emitEvent({ type: 'status' });
  },
  'models.verify': ({ id }: { id: string }) => models.verify(id),
  'models.chooseFile': async () => {
    const r = await dialog.showOpenDialog(mainWindow!, { properties: ['openFile'], filters: [{ name: 'whisper.cpp model', extensions: ['bin'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    if (!looksLikeGgmlModel(r.filePaths[0])) throw new Error('That file is not a whisper.cpp (ggml) model.');
    await handlers['settings.update']({ asr: { customModelPath: r.filePaths[0] } } as never);
    return r.filePaths[0];
  },
  'models.clearCustom': () => handlers['settings.update']({ asr: { customModelPath: null } } as never),
  'credentials.status': () => ({ available: true, asrCloud: credentials.has('asr-cloud'), llm: credentials.has('llm') }),
  'credentials.set': ({ name, value }: { name: 'asr-cloud' | 'llm'; value: string }) => {
    credentials.set(name, value);
    emitEvent({ type: 'status' });
    return true;
  },
  'credentials.clear': ({ name }: { name: 'asr-cloud' | 'llm' }) => {
    credentials.clear(name);
    emitEvent({ type: 'status' });
    return true;
  },
  'permissions.request': async ({ which }: { which: 'microphone' | 'accessibility' | 'inputMonitoring' }) => {
    if (which === 'microphone' && process.platform === 'darwin') await systemPreferences.askForMediaAccess('microphone');
    if (which === 'accessibility') await native.requestAccessibility();
    if (which === 'inputMonitoring') {
      await native.requestInputMonitoring();
      await applyShortcuts();
    }
    return permissionState();
  },
  'permissions.recheck': async () => {
    // A fresh helper process gets a fresh answer from macOS (some grants are cached per process).
    await native.stop();
    await native.start();
    await applyShortcuts();
    return permissionState();
  },
  'permissions.openSettings': ({ which }: { which: 'microphone' | 'accessibility' | 'inputMonitoring' }) => {
    if (process.platform !== 'darwin') return false;
    const pane = { microphone: 'Privacy_Microphone', accessibility: 'Privacy_Accessibility', inputMonitoring: 'Privacy_ListenEvent' }[which];
    void shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`);
    return true;
  },
  'audio.devices': () => capture.listDevices(),
  'audio.micTest': async ({ seconds }: { seconds: number }) => {
    if (controller.machine.phase !== 'idle' || micTestActive) throw new Error('Microphone is busy.');
    micTestActive = true;
    const id = `mictest-${Date.now()}`;
    try {
      if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('microphone') !== 'granted' && !(await systemPreferences.askForMediaAccess('microphone'))) {
        throw new Error('Microphone access is off for Mitterflow. Turn it on in System Settings → Privacy & Security → Microphone.');
      }
      const info = await capture.start(id, settings.audio.deviceId);
      await new Promise((r) => setTimeout(r, seconds * 1000));
      const pcm = await capture.stop(id);
      const peak = peakWindowDb(pcm);
      return { deviceLabel: info.deviceLabel, usedFallbackDevice: info.usedFallbackDevice, peakDb: Number.isFinite(peak) ? peak : null, durationMs: durationMs(pcm), threshold: settings.audio.silenceThresholdDb };
    } finally {
      micTestActive = false;
    }
  },
  'app.openDataFolder': () => shell.openPath(app.getPath('userData')),
  'app.quit': () => app.quit(),
  // Only these fixed project links can be opened; the renderer never supplies a URL.
  'app.openLink': ({ which }: { which: 'support' | 'source' }) =>
    shell.openExternal(which === 'support' ? 'https://buymeacoffee.com/rishil' : 'https://github.com/Rishil2017/mitterflow'),
};

function registerIpc(): void {
  ipcMain.handle(INVOKE_CHANNEL, async (event, method: unknown, payload: unknown) => {
    // Only the main window, on our own origin, may call into main.
    if (!mainWindow || event.sender.id !== mainWindow.webContents.id || !event.senderFrame?.url.startsWith(`${APP_ORIGIN}/main/`)) {
      throw new Error('Unauthorized sender');
    }
    if (typeof method !== 'string' || !(method in InvokeSchemas)) throw new Error('Unknown method');
    const schema = InvokeSchemas[method as InvokeMethod];
    const parsed = schema.safeParse(payload ?? undefined);
    if (!parsed.success) throw new Error(`Invalid input for ${method}`);
    return (handlers[method as InvokeMethod] as (p: unknown) => unknown)(parsed.data);
  });
  ipcMain.on(OVERLAY_ACTION_CHANNEL, (event, action: unknown) => {
    if (!overlayWindow || event.sender.id !== overlayWindow.webContents.id) return;
    if (action === 'copy') {
      if (controller.copyLast()) controller.dismissOverlay();
    } else if (action === 'dismiss') controller.dismissOverlay();
    else if (action === 'cancel') void controller.cancel('Canceled.');
  });
}

// ---------------------------------------------------------------- lifecycle

/**
 * Mitterflow is a menu-bar app (no Dock icon while its window is closed). When the window is shown, the app
 * gets a Dock icon and is brought to the front; otherwise a re-opened window would appear behind other apps
 * and look as if Mitterflow had quit.
 */
function bringToFront(win: BrowserWindow): void {
  if (process.platform === 'darwin') app.focus({ steal: true });
  if (win.isMinimized()) win.restore();
  win.show();
  win.moveTop();
  win.focus();
}

function showMainWindow(page?: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
    const win = mainWindow;
    win.once('ready-to-show', () => bringToFront(win));
    win.on('close', (e) => {
      // Closing the window keeps Mitterflow running in the menu bar.
      if (!quitting) {
        e.preventDefault();
        win.hide();
      }
    });
  } else {
    bringToFront(mainWindow);
  }
  if (page) mainWindow.webContents.once('did-finish-load', () => emitEvent({ type: 'navigate', page }));
  if (page && !mainWindow.webContents.isLoading()) emitEvent({ type: 'navigate', page });
}

app.on('second-instance', () => {
  log('opened again while running: showing the window');
  if (app.isReady()) showMainWindow();
});

app.whenReady().then(async () => {
  logFile = join(dataDir('logs'), 'mitterflow.log');
  log(`Mitterflow ${app.getVersion()} starting (${process.platform}/${process.arch}, electron ${process.versions.electron})`);
  handleAppProtocol();
  lockDownSessions();

  if (reapOrphanedServer(join(dataDir(), 'whisper-server.pid'), binaryPath('whisper-server'))) log('stopped a whisper-server left over from a previous crash');
  store = new Store(join(dataDir(), 'mitterflow.sqlite'));
  settings = loadSettings(store.getSettingsJson());
  store.saveSettingsJson(settings);
  nativeTheme.themeSource = settings.ui.theme;
  credentials = new CredentialStore(join(dataDir(), 'credentials.json'));
  models = new ModelManager(dataDir('models'), (p) => emitEvent({ type: 'download', progress: p }));

  native = process.platform === 'darwin' ? new MacHelperBridge(binaryPath('mitterflow-helper'), (m) => log(`[helper] ${m}`)) : new UnsupportedBridge();
  captureWindow = createCaptureWindow();
  overlayWindow = createOverlayWindow();
  capture = new CaptureController(() => captureWindow);

  // Check microphone permission before opening the device so the user gets a clear message instead of a timeout.
  const capturePort = {
    start: async (sessionId: string, deviceId: string | null) => {
      if (process.platform === 'darwin') {
        const st = systemPreferences.getMediaAccessStatus('microphone');
        if (st === 'denied' || st === 'restricted') {
          throw new CaptureError('Microphone access is off for Mitterflow. Turn it on in System Settings → Privacy & Security → Microphone.', 'permission-denied');
        }
        if (st === 'not-determined' && !(await systemPreferences.askForMediaAccess('microphone'))) {
          throw new CaptureError('Microphone access was not granted.', 'permission-denied');
        }
      }
      return capture.start(sessionId, deviceId);
    },
    stop: (sessionId: string) => capture.stop(sessionId),
    cancel: (sessionId: string) => capture.cancel(sessionId),
  };

  controller = new DictationController({
    capture: capturePort,
    native,
    getAsr,
    getSettings: () => settings,
    getDictionary: () => store.listDictionary(),
    getSnippets: () => store.listSnippets(),
    getLlmKey: () => credentials.get('llm'),
    writeClipboard: (t) => clipboard.writeText(t),
    saveHistory,
    overlay: (state: OverlayState) => updateOverlay(overlayWindow, state, settings.ui.showOverlay || state.phase === 'error'),
    notify,
    log,
  });
  controller.on('status', () => {
    emitEvent({ type: 'status' });
    tray?.refresh();
  });
  controller.on('result', (r: DictationResult) => emitEvent({ type: 'result', result: r }));
  controller.machine.onChange((s) => registerEscape(s.phase !== 'idle'));

  capture.on('level', (sessionId: string, level: number) => {
    controller.setLevel(sessionId, level);
    if (sessionId.startsWith('mictest-')) emitEvent({ type: 'mic-level', level });
  });
  capture.on('device-lost', (sessionId: string) => controller.onDeviceLost(sessionId));
  capture.on('devices-changed', () => emitEvent({ type: 'status' }));

  native.on('hotkey', (msg: { id: string; state: 'down' | 'up' | 'chord'; reason?: string }) => {
    if (msg.id === 'ptt') controller.onHotkey(msg.state, msg.reason);
  });
  native.on('tap', () => emitEvent({ type: 'status' }));
  native.on('status', (running: boolean) => {
    // A helper crash loses the key-up event: end a push-to-talk recording rather than recording forever.
    if (!running && controller.machine.phase === 'recording' && controller.currentTrigger === 'push-to-talk') void controller.stop();
    emitEvent({ type: 'status' });
  });

  registerIpc();
  await native.start();
  await applyShortcuts();

  powerMonitor.on('suspend', () => void controller.cancel('Canceled because the computer went to sleep.'));
  powerMonitor.on('lock-screen', () => void controller.cancel('Canceled because the screen was locked.'));
  powerMonitor.on('resume', () => void applyShortcuts());

  tray = createTray({
    getStatus: () => ({ phase: controller.machine.phase, hasLast: !!controller.last, pushToTalk: describeHold(settings.shortcuts.pushToTalk), toggle: settings.shortcuts.toggle, asrLabel: getAsr().label }),
    toggle: () => controller.toggle('ui'),
    copyLast: () => controller.copyLast(),
    open: (page) => showMainWindow(page),
    quit: () => app.quit(),
  });

  enforceRetention();
  setInterval(enforceRetention, 6 * 3600 * 1000).unref();

  showMainWindow(settings.onboardingComplete ? undefined : 'onboarding');

  // Load the local model in the background so the first dictation is fast.
  const provider = getAsr();
  if (!provider.isCloud && provider.readiness().state !== 'not-configured') {
    provider
      .warmUp()
      .catch((err) => log(`model warm-up failed: ${(err as Error).message}`))
      .finally(() => emitEvent({ type: 'status' }));
  }
});

app.on('window-all-closed', () => {
  // Stay alive in the menu bar.
});

app.on('activate', () => {
  if (app.isReady()) showMainWindow();
});

app.on('before-quit', () => {
  quitting = true;
});

app.on('will-quit', (e) => {
  globalShortcut.unregisterAll();
  if (!controller) return;
  e.preventDefault();
  void (async () => {
    try {
      await controller.cancel('Quitting.', true);
      await asr?.dispose();
      await native.stop();
      store.close();
    } finally {
      app.exit(0);
    }
  })();
});


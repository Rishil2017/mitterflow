import { BrowserWindow, net, protocol, screen, session, shell } from 'electron';
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { OVERLAY_STATE_CHANNEL } from '../shared/channels';
import type { OverlayState } from '../shared/types';
import { preloadPath, rendererDir } from './paths';

export const APP_ORIGIN = 'app://mitterflow';

/** Must run before app 'ready'. A standard + secure scheme gives pages a real origin for CSP 'self', AudioWorklet and getUserMedia. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
}

export function handleAppProtocol(): void {
  const root = rendererDir();
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    if (url.host !== 'mitterflow') return new Response('Not found', { status: 404 });
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'main/index.html';
    const file = normalize(join(root, rel));
    if (!file.startsWith(root + sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

/** Deny every permission except microphone capture for our own capture page; block navigation and popups. */
export function lockDownSessions(): void {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const fromCapture = wc.getURL().startsWith(`${APP_ORIGIN}/capture/`);
    const audioOnly = permission === 'media' && (details as { mediaTypes?: string[] }).mediaTypes?.every((t) => t === 'audio');
    callback(fromCapture && !!audioOnly);
  });
  ses.setPermissionCheckHandler((wc, permission) => {
    return permission === 'media' && !!wc && wc.getURL().startsWith(`${APP_ORIGIN}/capture/`);
  });
}

function harden(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(APP_ORIGIN)) e.preventDefault();
  });
}

const secureWebPreferences = (preload: string): Electron.WebPreferences => ({
  preload,
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  spellcheck: false,
});

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 820,
    minHeight: 560,
    show: false,
    title: 'Mitterflow',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#00000000',
    webPreferences: secureWebPreferences(preloadPath('main')),
  });
  harden(win);
  void win.loadURL(`${APP_ORIGIN}/main/index.html`);
  return win;
}

export function createCaptureWindow(): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    width: 200,
    height: 100,
    skipTaskbar: true,
    focusable: false,
    webPreferences: { ...secureWebPreferences(preloadPath('capture')), backgroundThrottling: false },
  });
  harden(win);
  void win.loadURL(`${APP_ORIGIN}/capture/index.html`);
  return win;
}

const OVERLAY_W = 300;
const OVERLAY_H = 64;

export function createOverlayWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: OVERLAY_W,
    height: OVERLAY_H,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false, // never takes focus away from the target text field
    alwaysOnTop: true,
    ...(process.platform === 'darwin' ? { type: 'panel' as const } : { type: 'toolbar' as const }),
    webPreferences: secureWebPreferences(preloadPath('overlay')),
  });
  harden(win);
  win.setAlwaysOnTop(true, 'screen-saver');
  // skipTransformProcessType: otherwise Electron turns the whole app into a UI element and removes its Dock icon.
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  win.setIgnoreMouseEvents(true);
  void win.loadURL(`${APP_ORIGIN}/overlay/index.html`);
  return win;
}

/** Show/update the overlay without activating it (showInactive keeps the target app focused). */
export function updateOverlay(win: BrowserWindow | null, state: OverlayState, enabled: boolean): void {
  if (!win || win.isDestroyed()) return;
  win.webContents.send(OVERLAY_STATE_CHANNEL, state);
  const visible = enabled && state.phase !== 'hidden';
  if (!visible) {
    if (win.isVisible()) win.hide();
    return;
  }
  // Only error states with a Copy button accept clicks; otherwise clicks pass through.
  win.setIgnoreMouseEvents(!state.canCopy);
  if (!win.isVisible()) {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const { x, y, width, height } = display.workArea;
    win.setBounds({ x: Math.round(x + (width - OVERLAY_W) / 2), y: Math.round(y + height - OVERLAY_H - 28), width: OVERLAY_W, height: OVERLAY_H });
    win.showInactive();
  }
}

import { app } from 'electron';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/** Repository root in development (out/main/index.js → ../..). */
const devRoot = join(__dirname, '..', '..');

export function rendererDir(): string {
  return join(app.isPackaged ? app.getAppPath() : devRoot, 'out', 'renderer');
}

export function preloadPath(name: 'main' | 'overlay' | 'capture'): string {
  return join(app.isPackaged ? app.getAppPath() : devRoot, 'out', 'preload', `${name}.js`);
}

/** Native executables shipped next to the app (packaged) or built into resources/bin (development). */
export function binaryPath(name: 'mitterflow-helper' | 'whisper-server'): string {
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  const packaged = join(process.resourcesPath, 'bin', file);
  if (app.isPackaged) return packaged;
  return join(devRoot, 'resources', 'bin', file);
}

export function assetPath(name: string): string {
  return join(app.isPackaged ? process.resourcesPath : join(devRoot, 'resources'), 'assets', name);
}

export function dataDir(...parts: string[]): string {
  const dir = join(app.getPath('userData'), ...parts);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

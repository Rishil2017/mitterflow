import { contextBridge, ipcRenderer } from 'electron';
import { EVENT_CHANNEL, INVOKE_CHANNEL } from '../shared/channels';

// Narrow bridge for the main window: one validated invoke channel and one event channel.
// No Node APIs, no shell access, no arbitrary channels.
contextBridge.exposeInMainWorld('mitterflow', {
  invoke: (method: string, payload?: unknown) => ipcRenderer.invoke(INVOKE_CHANNEL, method, payload),
  onEvent: (cb: (event: unknown) => void) => {
    const listener = (_e: unknown, event: unknown) => cb(event);
    ipcRenderer.on(EVENT_CHANNEL, listener);
    return () => ipcRenderer.removeListener(EVENT_CHANNEL, listener);
  },
  platform: process.platform,
});

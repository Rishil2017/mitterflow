import { contextBridge, ipcRenderer } from 'electron';
import { OVERLAY_ACTION_CHANNEL, OVERLAY_STATE_CHANNEL } from '../shared/channels';

contextBridge.exposeInMainWorld('mitterflowOverlay', {
  onState: (cb: (state: unknown) => void) => {
    ipcRenderer.on(OVERLAY_STATE_CHANNEL, (_e, state) => cb(state));
  },
  action: (action: 'copy' | 'dismiss' | 'cancel') => ipcRenderer.send(OVERLAY_ACTION_CHANNEL, action),
});

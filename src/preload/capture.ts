import { contextBridge, ipcRenderer } from 'electron';
import { CAPTURE_CHUNK_CHANNEL, CAPTURE_COMMAND_CHANNEL, CAPTURE_MESSAGE_CHANNEL } from '../shared/channels';

contextBridge.exposeInMainWorld('mitterflowCapture', {
  onCommand: (cb: (cmd: unknown) => void) => {
    ipcRenderer.on(CAPTURE_COMMAND_CHANNEL, (_e, cmd) => cb(cmd));
  },
  send: (msg: unknown) => ipcRenderer.send(CAPTURE_MESSAGE_CHANNEL, msg),
  sendChunk: (sessionId: string, pcm: ArrayBuffer, rms: number) => ipcRenderer.send(CAPTURE_CHUNK_CHANNEL, sessionId, pcm, rms),
});

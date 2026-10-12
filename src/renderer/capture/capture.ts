// Hidden capture page. Owns the microphone only while a session is recording; every exit path
// stops the tracks and closes the AudioContext so the OS microphone indicator turns off.

interface CaptureBridge {
  onCommand(cb: (cmd: CaptureCommand) => void): void;
  send(msg: CaptureMessage): void;
  sendChunk(sessionId: string, pcm: ArrayBuffer, rms: number): void;
}

type CaptureCommand =
  | { type: 'start'; sessionId: string; deviceId: string | null }
  | { type: 'stop'; sessionId: string }
  | { type: 'cancel'; sessionId: string }
  | { type: 'list-devices' };

type CaptureMessage =
  | { type: 'started'; sessionId: string; deviceLabel: string; usedFallbackDevice: boolean; sampleRate: number }
  | { type: 'stopped'; sessionId: string }
  | { type: 'error'; sessionId: string | null; code: string; message: string }
  | { type: 'devices'; devices: Array<{ deviceId: string; label: string }> }
  | { type: 'devices-changed' };

const bridge = (window as unknown as { mitterflowCapture: CaptureBridge }).mitterflowCapture;

let current: {
  sessionId: string;
  stream: MediaStream;
  ctx: AudioContext;
  node: AudioWorkletNode;
  source: MediaStreamAudioSourceNode;
} | null = null;

// The AudioContext and worklet module stay loaded between sessions (suspended while idle) so starting a
// dictation only has to open the microphone. The microphone itself is never kept open between sessions.
let warmCtx: Promise<AudioContext> | null = null;
function audioContext(): Promise<AudioContext> {
  if (!warmCtx) {
    warmCtx = (async () => {
      const ctx = new AudioContext({ sampleRate: 16000, latencyHint: 'interactive' });
      await ctx.audioWorklet.addModule('/pcm-worklet.js');
      await ctx.suspend();
      return ctx;
    })().catch((err) => {
      warmCtx = null;
      throw err;
    });
  }
  return warmCtx;
}
void audioContext();

async function listDevices(): Promise<Array<{ deviceId: string; label: string }>> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'audioinput')
    .map((d) => ({ deviceId: d.deviceId, label: d.label || (d.deviceId === 'default' ? 'System default' : 'Microphone') }));
}

async function release(): Promise<void> {
  const c = current;
  current = null;
  if (!c) return;
  try {
    c.node.port.postMessage('stop');
    c.source.disconnect();
    c.node.disconnect();
  } catch {
    // already disconnected
  }
  for (const t of c.stream.getTracks()) t.stop();
  try {
    await c.ctx.suspend();
  } catch {
    // already closed
  }
}

/** The session the main process currently wants recorded; anything else that opens late is closed at once. */
let wanted: string | null = null;

async function start(sessionId: string, deviceId: string | null): Promise<void> {
  wanted = sessionId;
  await release();
  let usedFallbackDevice = false;
  const constraints = (id: string | null): MediaStreamConstraints => ({
    audio: {
      ...(id ? { deviceId: { exact: id } } : {}),
      channelCount: 1,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: true,
    },
  });
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(constraints(deviceId));
  } catch (err) {
    const name = (err as DOMException).name;
    if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) {
      // The chosen microphone is gone (unplugged): use the system default and tell the user.
      stream = await navigator.mediaDevices.getUserMedia(constraints(null));
      usedFallbackDevice = true;
    } else {
      throw err;
    }
  }
  if (wanted !== sessionId) {
    // Cancelled/stopped while the OS was still opening the microphone: release it immediately.
    for (const t of stream.getTracks()) t.stop();
    return;
  }
  const ctx = await audioContext();
  if (wanted !== sessionId) {
    for (const t of stream.getTracks()) t.stop();
    return;
  }
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'pcm-capture', { numberOfInputs: 1, numberOfOutputs: 0 });
  source.connect(node);
  current = { sessionId, stream, ctx, node, source };
  node.port.onmessage = (event: MessageEvent) => {
    const data = event.data as { type: string; pcm?: ArrayBuffer; rms?: number };
    if (data.type === 'pcm' && data.pcm && current?.sessionId === sessionId) bridge.sendChunk(sessionId, data.pcm, data.rms ?? 0);
  };
  const track = stream.getAudioTracks()[0];
  track.addEventListener('ended', () => {
    if (current?.sessionId === sessionId) {
      bridge.send({ type: 'error', sessionId, code: 'device-lost', message: 'The microphone was disconnected during recording.' });
      void release();
    }
  });
  if (ctx.state !== 'running') await ctx.resume();
  bridge.send({ type: 'started', sessionId, deviceLabel: track.label, usedFallbackDevice, sampleRate: ctx.sampleRate });
}

async function stop(sessionId: string): Promise<void> {
  if (wanted === sessionId) wanted = null;
  const c = current;
  if (!c || c.sessionId !== sessionId) {
    bridge.send({ type: 'stopped', sessionId });
    return;
  }
  // Ask the worklet to emit its partial block, then release the device.
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 300);
    const prev = c.node.port.onmessage;
    c.node.port.onmessage = (event: MessageEvent) => {
      prev?.call(c.node.port, event);
      if ((event.data as { type: string }).type === 'flushed') {
        clearTimeout(timer);
        resolve();
      }
    };
    c.node.port.postMessage('flush');
  });
  await release();
  bridge.send({ type: 'stopped', sessionId });
}

bridge.onCommand((cmd) => {
  void (async () => {
    try {
      if (cmd.type === 'start') await start(cmd.sessionId, cmd.deviceId);
      else if (cmd.type === 'stop') await stop(cmd.sessionId);
      else if (cmd.type === 'cancel') {
        if (wanted === cmd.sessionId) wanted = null;
        if (current?.sessionId === cmd.sessionId) await release();
        bridge.send({ type: 'stopped', sessionId: cmd.sessionId });
      } else if (cmd.type === 'list-devices') bridge.send({ type: 'devices', devices: await listDevices() });
    } catch (err) {
      const e = err as DOMException;
      await release();
      const sessionId = 'sessionId' in cmd ? cmd.sessionId : null;
      const code = e.name === 'NotAllowedError' ? 'permission-denied' : e.name === 'NotFoundError' ? 'no-device' : e.name === 'NotReadableError' ? 'device-busy' : 'capture-failed';
      bridge.send({ type: 'error', sessionId, code, message: e.message || String(err) });
    }
  })();
});

navigator.mediaDevices.addEventListener('devicechange', () => bridge.send({ type: 'devices-changed' }));
window.addEventListener('beforeunload', () => void release());

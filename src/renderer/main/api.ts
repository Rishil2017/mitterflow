import type { AppEvent, InvokeMethod } from '../../shared/ipc';

interface Bridge {
  invoke(method: InvokeMethod, payload?: unknown): Promise<unknown>;
  onEvent(cb: (event: AppEvent) => void): () => void;
  platform: string;
}

const bridge = (window as unknown as { mitterflow: Bridge }).mitterflow;

export const platform = bridge.platform;

/** Calls main; errors are re-thrown with the main-process message (Electron prefixes it). */
export async function call<T = unknown>(method: InvokeMethod, payload?: unknown): Promise<T> {
  try {
    return (await bridge.invoke(method, payload)) as T;
  } catch (err) {
    const msg = (err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    throw new Error(msg);
  }
}

export function onEvent(cb: (event: AppEvent) => void): () => void {
  return bridge.onEvent(cb);
}

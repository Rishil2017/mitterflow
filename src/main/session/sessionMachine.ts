import type { SessionPhase } from '../../shared/types';

/**
 * Explicit dictation state machine:
 *
 *   idle -> recording -> transcribing -> formatting -> inserting -> idle
 *
 * Every active state can be cancelled or fail back to idle. Formatting is skipped
 * when disabled. Each session has a unique id; any event that carries a different
 * id than the current session is rejected, so stale results can never advance a
 * newer session or trigger an insertion.
 */
export type SessionEvent =
  | { type: 'start'; sessionId: string }
  | { type: 'stop'; sessionId: string }
  | { type: 'transcribed'; sessionId: string; formatting: boolean }
  | { type: 'formatted'; sessionId: string }
  | { type: 'inserted'; sessionId: string }
  | { type: 'cancel'; sessionId: string; reason: string }
  | { type: 'fail'; sessionId: string; reason: string };

export interface MachineState {
  phase: SessionPhase;
  sessionId: string | null;
  /** Sessions that ended (cancelled/failed/completed); their late events are always ignored. */
  closed: ReadonlySet<string>;
}

export type TransitionResult =
  | { accepted: true; state: MachineState; ended?: { sessionId: string; how: 'completed' | 'cancelled' | 'failed'; reason?: string } }
  | { accepted: false; state: MachineState; why: string };

export const initialState: MachineState = { phase: 'idle', sessionId: null, closed: new Set() };

const MAX_CLOSED = 256;

function close(state: MachineState, sessionId: string): ReadonlySet<string> {
  const next = new Set(state.closed);
  next.add(sessionId);
  if (next.size > MAX_CLOSED) {
    const first = next.values().next().value;
    if (first !== undefined) next.delete(first);
  }
  return next;
}

export function transition(state: MachineState, event: SessionEvent): TransitionResult {
  const reject = (why: string): TransitionResult => ({ accepted: false, state, why });

  if (state.closed.has(event.sessionId)) return reject('session already ended');

  if (event.type === 'start') {
    if (state.phase !== 'idle') return reject(`busy (${state.phase})`);
    return { accepted: true, state: { ...state, phase: 'recording', sessionId: event.sessionId } };
  }

  if (event.sessionId !== state.sessionId) return reject('not the current session');

  const idle = (how: 'completed' | 'cancelled' | 'failed', reason?: string): TransitionResult => ({
    accepted: true,
    state: { phase: 'idle', sessionId: null, closed: close(state, event.sessionId) },
    ended: { sessionId: event.sessionId, how, reason },
  });

  switch (event.type) {
    case 'cancel':
      return state.phase === 'idle' ? reject('nothing to cancel') : idle('cancelled', event.reason);
    case 'fail':
      return state.phase === 'idle' ? reject('nothing to fail') : idle('failed', event.reason);
    case 'stop':
      return state.phase === 'recording'
        ? { accepted: true, state: { ...state, phase: 'transcribing' } }
        : reject(`cannot stop from ${state.phase}`);
    case 'transcribed':
      if (state.phase !== 'transcribing') return reject(`unexpected transcript in ${state.phase}`);
      return { accepted: true, state: { ...state, phase: event.formatting ? 'formatting' : 'inserting' } };
    case 'formatted':
      return state.phase === 'formatting'
        ? { accepted: true, state: { ...state, phase: 'inserting' } }
        : reject(`unexpected formatting result in ${state.phase}`);
    case 'inserted':
      return state.phase === 'inserting' ? idle('completed') : reject(`unexpected insertion in ${state.phase}`);
  }
}

/** Convenience wrapper that keeps the current state and exposes guards used by the controller. */
export class SessionMachine {
  private state: MachineState = initialState;
  private listeners = new Set<(s: MachineState) => void>();

  get phase(): SessionPhase {
    return this.state.phase;
  }

  get sessionId(): string | null {
    return this.state.sessionId;
  }

  /** True only while `sessionId` is the live session and in `phase`. */
  isCurrent(sessionId: string, phase?: SessionPhase): boolean {
    return this.state.sessionId === sessionId && (phase === undefined || this.state.phase === phase);
  }

  send(event: SessionEvent): TransitionResult {
    const result = transition(this.state, event);
    if (result.accepted) {
      this.state = result.state;
      for (const l of this.listeners) l(this.state);
    }
    return result;
  }

  onChange(listener: (s: MachineState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

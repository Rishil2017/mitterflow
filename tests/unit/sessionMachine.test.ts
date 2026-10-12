import { describe, expect, it } from 'vitest';
import { initialState, SessionMachine, transition } from '../../src/main/session/sessionMachine';

describe('session state machine', () => {
  it('runs the full happy path with formatting', () => {
    const m = new SessionMachine();
    expect(m.send({ type: 'start', sessionId: 'a' }).accepted).toBe(true);
    expect(m.phase).toBe('recording');
    m.send({ type: 'stop', sessionId: 'a' });
    expect(m.phase).toBe('transcribing');
    m.send({ type: 'transcribed', sessionId: 'a', formatting: true });
    expect(m.phase).toBe('formatting');
    m.send({ type: 'formatted', sessionId: 'a' });
    expect(m.phase).toBe('inserting');
    const r = m.send({ type: 'inserted', sessionId: 'a' });
    expect(r.accepted && r.ended?.how).toBe('completed');
    expect(m.phase).toBe('idle');
  });

  it('skips formatting when disabled', () => {
    const m = new SessionMachine();
    m.send({ type: 'start', sessionId: 'a' });
    m.send({ type: 'stop', sessionId: 'a' });
    m.send({ type: 'transcribed', sessionId: 'a', formatting: false });
    expect(m.phase).toBe('inserting');
  });

  it.each(['recording', 'transcribing', 'formatting', 'inserting'] as const)('can cancel from %s', (phase) => {
    const m = new SessionMachine();
    m.send({ type: 'start', sessionId: 'a' });
    if (phase !== 'recording') m.send({ type: 'stop', sessionId: 'a' });
    if (phase === 'formatting' || phase === 'inserting') m.send({ type: 'transcribed', sessionId: 'a', formatting: true });
    if (phase === 'inserting') m.send({ type: 'formatted', sessionId: 'a' });
    expect(m.phase).toBe(phase);
    const r = m.send({ type: 'cancel', sessionId: 'a', reason: 'esc' });
    expect(r.accepted && r.ended?.how).toBe('cancelled');
    expect(m.phase).toBe('idle');
  });

  it('rejects late events from a cancelled session (no insertion after cancel)', () => {
    const m = new SessionMachine();
    m.send({ type: 'start', sessionId: 'a' });
    m.send({ type: 'stop', sessionId: 'a' });
    m.send({ type: 'cancel', sessionId: 'a', reason: 'esc' });
    expect(m.send({ type: 'transcribed', sessionId: 'a', formatting: false }).accepted).toBe(false);
    expect(m.send({ type: 'inserted', sessionId: 'a' }).accepted).toBe(false);
    expect(m.isCurrent('a')).toBe(false);
  });

  it('a closed session id can never be restarted', () => {
    const m = new SessionMachine();
    m.send({ type: 'start', sessionId: 'a' });
    m.send({ type: 'cancel', sessionId: 'a', reason: 'x' });
    expect(m.send({ type: 'start', sessionId: 'a' }).accepted).toBe(false);
  });

  it('rejects a second start while busy (rapid repeated starts)', () => {
    const m = new SessionMachine();
    m.send({ type: 'start', sessionId: 'a' });
    for (let i = 0; i < 20; i++) expect(m.send({ type: 'start', sessionId: `b${i}` }).accepted).toBe(false);
    expect(m.sessionId).toBe('a');
  });

  it('events for an obsolete session do not affect the new session', () => {
    const m = new SessionMachine();
    m.send({ type: 'start', sessionId: 'old' });
    m.send({ type: 'cancel', sessionId: 'old', reason: 'x' });
    m.send({ type: 'start', sessionId: 'new' });
    expect(m.send({ type: 'stop', sessionId: 'old' }).accepted).toBe(false);
    expect(m.send({ type: 'fail', sessionId: 'old', reason: 'late' }).accepted).toBe(false);
    expect(m.phase).toBe('recording');
    expect(m.sessionId).toBe('new');
  });

  it('only allows inserted once per session (no double insertion)', () => {
    let s = initialState;
    for (const e of [
      { type: 'start', sessionId: 'a' },
      { type: 'stop', sessionId: 'a' },
      { type: 'transcribed', sessionId: 'a', formatting: false },
    ] as const) {
      const r = transition(s, e);
      s = r.state;
    }
    const first = transition(s, { type: 'inserted', sessionId: 'a' });
    expect(first.accepted).toBe(true);
    const second = transition(first.state, { type: 'inserted', sessionId: 'a' });
    expect(second.accepted).toBe(false);
  });

  it('fails back to idle from any active phase', () => {
    const m = new SessionMachine();
    m.send({ type: 'start', sessionId: 'a' });
    m.send({ type: 'stop', sessionId: 'a' });
    const r = m.send({ type: 'fail', sessionId: 'a', reason: 'model' });
    expect(r.accepted && r.ended?.how).toBe('failed');
    expect(m.phase).toBe('idle');
  });
});

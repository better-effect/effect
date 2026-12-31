import { describe, expect, it } from '@rstest/core';
import { cancellation } from '../src/internal/cancellation.ts';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { reasonOf, untilAborted } from './support/ops.ts';

describe('kernel/cancellation', () => {
  it('[KCC-01] a new handle has a signal that is not aborted @DL-191', () => {
    const { signal } = cancellation();

    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal.aborted).toBe(false);
  });

  it('[KCC-02] abort works detached from its handle, at once, and keeps the same reason @DL-191', () => {
    const reason = { why: 'stop' };
    const { signal, abort } = cancellation();

    abort(reason);

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe(reason);
  });

  it('[KCC-03] abort with no reason gives the AbortError of the platform @DL-191', () => {
    const { signal, abort } = cancellation();

    abort();

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBeInstanceOf(DOMException);
    expect(signal.reason).toHaveProperty('name', 'AbortError');
  });

  it('[KCC-04] a second abort keeps the first reason and fires no second event @DL-191', () => {
    const first = { why: 'first' };
    const { signal, abort } = cancellation();
    let events = 0;
    signal.addEventListener('abort', () => {
      events += 1;
    });

    abort(first);
    abort({ why: 'second' });

    expect(signal.reason).toBe(first);
    expect(events).toBe(1);
  });

  it('[KCC-05] an abort of one handle leaves the signal of another handle alone @DL-191', () => {
    const aborted = cancellation();
    const other = cancellation();

    aborted.abort('stop');

    expect(aborted.signal.aborted).toBe(true);
    expect(other.signal.aborted).toBe(false);
  });

  it('[KCC-06] an abort ends a run on the signal as aborted with that reason @DL-191', async () => {
    const reason = { why: 'stop' };
    const { signal, abort } = cancellation();
    const waiting = op('waiting')<never>(async (ctx) => untilAborted(ctx.signal));
    const pending = run(waiting, {}, { signal });

    abort(reason);

    expect(reasonOf(await pending)).toBe(reason);
  });
});

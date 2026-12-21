import { describe, expect, it } from '@rstest/core';
import {
  aheadOf,
  drop,
  emptyQueue,
  end,
  endedDetail,
  enqueue,
  mayStart,
  queuedDetail,
  slowLine,
  start,
  told,
} from '../src/queue-state.ts';
import type { HeavyKind, QueueState } from '../src/queue-state.ts';

const MINUTE = 60_000;

function added(
  state: QueueState,
  slot: string,
  label = `${slot}-cmd`,
  kind: HeavyKind = 'gate',
  now = 0,
): { readonly state: QueueState; readonly id: number } {
  const entered = enqueue(state, { kind, slot, issue: 7, label }, now);
  return { state: entered.state, id: entered.job.id };
}

describe('queue state: unit tests generated from this BDD description: Given a pure queue of heavy jobs, When jobs are enqueued, started, ended, dropped and asked about, Then jobs start in first in first out order, a slot runs one job at a time, a slot that enqueues again goes behind the others, a wider queue starts more jobs at once, a waiting job can be dropped and the slow line is said once', () => {
  it('[HVQ-01] the first job in line starts first and the second waits until the first ends (valid)', () => {
    const a = added(emptyQueue(), 'one');
    const b = added(a.state, 'two');
    expect(mayStart(b.state, a.id, 1)).toBe(true);
    expect(mayStart(b.state, b.id, 1)).toBe(false);
    const running = start(b.state, a.id);
    expect(mayStart(running, b.id, 1)).toBe(false);
    expect(mayStart(end(running, a.id), b.id, 1)).toBe(true);
  });

  it('[HVQ-02] a slot with a running job starts no second job, and a job of another slot may pass it (valid)', () => {
    const a = added(emptyQueue(), 'one', 'first');
    const running = start(a.state, a.id);
    const again = added(running, 'one', 'second');
    const other = added(again.state, 'two');
    expect(mayStart(other.state, again.id, 2)).toBe(false);
    expect(mayStart(other.state, other.id, 2)).toBe(true);
  });

  it('[HVQ-03] a slot that enqueues again goes behind the jobs that already wait, so it waits for at most the jobs ahead (valid)', () => {
    const a = added(emptyQueue(), 'one', 'a1');
    const b = added(a.state, 'two', 'b1');
    const c = added(b.state, 'three', 'c1');
    const running = start(c.state, a.id);
    const aAgain = added(end(running, a.id), 'one', 'a2');
    expect(aheadOf(aAgain.state, aAgain.id)).toBe(2);
    expect(mayStart(aAgain.state, b.id, 1)).toBe(true);
    expect(mayStart(aAgain.state, aAgain.id, 1)).toBe(false);
    const afterB = end(start(aAgain.state, b.id), b.id);
    expect(mayStart(afterB, c.id, 1)).toBe(true);
    expect(mayStart(afterB, aAgain.id, 1)).toBe(false);
  });

  it('[HVQ-04] a width of 2 lets two jobs of two slots run and holds the third (valid)', () => {
    const a = added(emptyQueue(), 'one');
    const b = added(a.state, 'two');
    const c = added(b.state, 'three');
    expect([a.id, b.id, c.id].map((id) => mayStart(c.state, id, 2))).toStrictEqual([
      true,
      true,
      false,
    ]);
    const running = start(c.state, a.id);
    expect([b.id, c.id].map((id) => mayStart(running, id, 2))).toStrictEqual([true, false]);
    expect([a.id, b.id, c.id].map((id) => mayStart(c.state, id, 1))).toStrictEqual([
      true,
      false,
      false,
    ]);
  });

  it('[HVQ-05] a dropped waiting job leaves the line, the next job moves up, and an unknown job changes nothing (valid, invalid)', () => {
    const a = added(emptyQueue(), 'one');
    const b = added(a.state, 'two');
    const dropped = drop(b.state, a.id);
    expect(dropped.waiting.map((job) => job.id)).toStrictEqual([b.id]);
    expect(mayStart(dropped, b.id, 1)).toBe(true);
    expect(mayStart(dropped, a.id, 1)).toBe(false);
    expect(drop(dropped, 999)).toStrictEqual(dropped);
    expect(start(dropped, 999)).toStrictEqual(dropped);
    expect(end(dropped, 999)).toStrictEqual(dropped);
    expect(aheadOf(dropped, 999)).toBe(0);
  });

  it('[HVQ-06] the slow line names the slot, the wait in whole minutes and the running jobs, only after the threshold and only once (valid, invalid)', () => {
    const a = added(emptyQueue(), 'one', 'preflight');
    const b = added(a.state, 'two', 'prepare-1.log', 'prepare', 0);
    const running = start(b.state, a.id);
    expect(slowLine(running, b.id, 9 * MINUTE, 10 * MINUTE)).toBeUndefined();
    const line = slowLine(running, b.id, 10 * MINUTE + 30_000, 10 * MINUTE);
    expect(line).toBe('two: prepare-1.log waits 10 min for the heavy queue; running: preflight');
    const said = told(running, b.id);
    expect(slowLine(said, b.id, 20 * MINUTE, 10 * MINUTE)).toBeUndefined();
    expect(slowLine(said, 999, 20 * MINUTE, 10 * MINUTE)).toBeUndefined();
    const alone = added(emptyQueue(), 'one', 'x');
    expect(slowLine(alone.state, alone.id, 11 * MINUTE, 10 * MINUTE)).toBe(
      'one: x waits 11 min for the heavy queue; running: another runner',
    );
  });

  it('[HVQ-06B] the event details carry the kind, label, issue, jobs ahead and the times (valid)', () => {
    const a = added(emptyQueue(), 'one', 'pnpm preflight');
    const b = added(a.state, 'two', 'lint', 'prepare');
    const job = b.state.waiting[1];
    expect(job === undefined ? undefined : queuedDetail(job, aheadOf(b.state, b.id))).toStrictEqual(
      {
        kind: 'prepare',
        label: 'lint',
        issue: 7,
        ahead: 1,
      },
    );
    expect(endedDetail(5, 6, 'failed', 'prepare')).toStrictEqual({
      waitMs: 5,
      runMs: 6,
      result: 'failed',
      kind: 'prepare',
    });
  });
});

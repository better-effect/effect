import { describe, expect, it } from '@rstest/core';
import {
  aheadOf,
  drop,
  emptyQueue,
  end,
  endedDetail,
  enqueue,
  hasWaiting,
  mayStart,
  queuedDetail,
  slowLine,
  start,
  told,
  waitingSinceOf,
} from '../src/queue-state.ts';
import type { HeavyGroup, HeavyKind, QueueState } from '../src/queue-state.ts';

const MINUTE = 60_000;

function added(
  state: QueueState,
  slot: string,
  label = `${slot}-cmd`,
  group: HeavyGroup = 'long',
  now = 0,
  kind: HeavyKind = 'gate',
): { readonly state: QueueState; readonly id: number } {
  const entered = enqueue(state, { kind, slot, issue: 7, label }, now, group);
  return { state: entered.state, id: entered.job.id };
}

describe('queue state: unit tests generated from this BDD description: Given a pure queue of heavy jobs, When jobs are enqueued, started, ended, dropped and asked about, Then jobs start in first in first out order, a slot runs one job at a time, a slot that enqueues again goes behind the others, a wider queue starts more jobs at once, a waiting job can be dropped and the slow line is said once, and jobs of the long group and jobs of the short group never count each other for the turn, the jobs ahead, the wait of a slot or the running list of the slow line', () => {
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
    const a = added(emptyQueue(), 'one', 'prepare-0.log', 'short', 0, 'prepare');
    const b = added(a.state, 'two', 'prepare-1.log', 'short', 0, 'prepare');
    const running = start(b.state, a.id);
    expect(slowLine(running, b.id, 9 * MINUTE, 10 * MINUTE)).toBeUndefined();
    const line = slowLine(running, b.id, 10 * MINUTE + 30_000, 10 * MINUTE);
    expect(line).toBe(
      'two: prepare-1.log waits 10 min for the heavy queue; running: prepare-0.log',
    );
    const said = told(running, b.id);
    expect(slowLine(said, b.id, 20 * MINUTE, 10 * MINUTE)).toBeUndefined();
    expect(slowLine(said, 999, 20 * MINUTE, 10 * MINUTE)).toBeUndefined();
    const alone = added(emptyQueue(), 'one', 'x');
    expect(slowLine(alone.state, alone.id, 11 * MINUTE, 10 * MINUTE)).toBe(
      'one: x waits 11 min for the heavy queue; running: another runner',
    );
  });

  it('[HVQ-06B] the event details carry the kind, label, issue, jobs ahead and the times (valid)', () => {
    const a = added(emptyQueue(), 'one', 'pnpm install', 'short', 0, 'prepare');
    const b = added(a.state, 'two', 'lint', 'short', 0, 'prepare');
    const job = b.state.waiting[1];
    expect(job === undefined ? undefined : queuedDetail(job, aheadOf(b.state, b.id))).toStrictEqual(
      {
        job: '0-2',
        group: 'short',
        kind: 'prepare',
        label: 'lint',
        issue: 7,
        ahead: 1,
      },
    );
    expect(job === undefined ? undefined : endedDetail(job, 5, 6, 'failed')).toStrictEqual({
      job: '0-2',
      group: 'short',
      label: 'lint',
      waitMs: 5,
      runMs: 6,
      result: 'failed',
      kind: 'prepare',
    });
  });
  it('[HVQ-30] a short job may start while a long job runs, and a long job may start while a short job runs (valid)', () => {
    const gate = added(emptyQueue(), 'one', 'preflight', 'long');
    const prepare = added(gate.state, 'two', 'install', 'short');
    const running = start(prepare.state, gate.id);
    expect(mayStart(running, prepare.id, 1)).toBe(true);
    const both = start(running, prepare.id);
    const next = added(both, 'three', 'lint', 'long');
    expect(mayStart(next.state, next.id, 1)).toBe(false);
    const other = added(emptyQueue(), 'one', 'install', 'short');
    const busy = start(other.state, other.id);
    const gated = added(busy, 'two', 'preflight', 'long');
    expect(mayStart(gated.state, gated.id, 1)).toBe(true);
  });

  it('[HVQ-31] two short jobs obey the width of the group: one after the other at width 1 (valid, invalid)', () => {
    const a = added(emptyQueue(), 'one', 'install-1', 'short');
    const b = added(a.state, 'two', 'install-2', 'short');
    expect(mayStart(b.state, a.id, 1)).toBe(true);
    expect(mayStart(b.state, b.id, 1)).toBe(false);
    const running = start(b.state, a.id);
    expect(mayStart(running, b.id, 1)).toBe(false);
    expect(mayStart(running, b.id, 2)).toBe(true);
    expect(mayStart(end(running, a.id), b.id, 1)).toBe(true);
  });

  it('[HVQ-32] the jobs ahead count only the jobs of the same group (valid)', () => {
    const gate = added(emptyQueue(), 'one', 'preflight', 'long');
    const second = added(gate.state, 'two', 'lint', 'long');
    const prepare = added(second.state, 'three', 'install', 'short');
    const running = start(prepare.state, gate.id);
    expect(aheadOf(running, prepare.id)).toBe(0);
    expect(aheadOf(running, second.id)).toBe(1);
    const third = added(running, 'four', 'install-2', 'short');
    expect(aheadOf(third.state, third.id)).toBe(1);
    const prepared = start(third.state, prepare.id);
    expect(aheadOf(prepared, third.id)).toBe(1);
    expect(aheadOf(prepared, second.id)).toBe(1);
    expect(aheadOf(prepared, 999)).toBe(0);
  });

  it('[HVQ-33] the wait of a slot is the queue time of its own waiting job, and a running job of the other group is no wait (valid, invalid)', () => {
    const gate = added(emptyQueue(), 'one', 'preflight', 'long', 10);
    const prepare = added(gate.state, 'two', 'install', 'short', 20);
    expect(waitingSinceOf(prepare.state, 'one')).toBe(10);
    expect(waitingSinceOf(prepare.state, 'two')).toBe(20);
    const running = start(prepare.state, gate.id);
    expect(waitingSinceOf(running, 'one')).toBeUndefined();
    expect(waitingSinceOf(running, 'two')).toBe(20);
    expect(waitingSinceOf(running, 'three')).toBeUndefined();
  });

  it('[HVQ-34] the slow line names only the running jobs of the same group (valid, exceptional)', () => {
    const gate = added(emptyQueue(), 'one', 'preflight', 'long');
    const prepare = added(gate.state, 'two', 'install', 'short');
    const waiting = added(prepare.state, 'three', 'install-2', 'short');
    const running = start(start(waiting.state, gate.id), prepare.id);
    expect(slowLine(running, waiting.id, 11 * MINUTE, 10 * MINUTE)).toBe(
      'three: install-2 waits 11 min for the heavy queue; running: install',
    );
    const gated = added(start(prepare.state, prepare.id), 'four', 'lint', 'long');
    expect(slowLine(gated.state, gated.id, 11 * MINUTE, 10 * MINUTE)).toBe(
      'four: lint waits 11 min for the heavy queue; running: another runner',
    );
  });

  it('[HVQ-48] a group has waiting jobs only while a job of that group is in line, and a running job or a job of the other group is no waiting job (valid, invalid, exceptional)', () => {
    expect(hasWaiting(emptyQueue(), 'long')).toBe(false);
    const a = added(emptyQueue(), 'one', 'first', 'short');
    expect(hasWaiting(a.state, 'short')).toBe(true);
    expect(hasWaiting(a.state, 'long')).toBe(false);
    const running = start(a.state, a.id);
    expect(hasWaiting(running, 'short')).toBe(false);
    expect(hasWaiting(drop(a.state, a.id), 'short')).toBe(false);
  });
  it('[HVQ-49] a job that follows an earlier job of its gate goes ahead of the jobs that came before it, so a rerun does not wait behind each new preflight; a plain job of the same slot, a following job of the other group, and a following job of a slot that runs wait (valid, invalid)', () => {
    const other = added(emptyQueue(), 'two');
    const third = added(other.state, 'three');
    const rerun = enqueue(
      third.state,
      { kind: 'gate', slot: 'one', issue: 7, label: 'rerun', follows: true },
      0,
      'long',
    );
    expect(mayStart(rerun.state, rerun.job.id, 1)).toBe(true);
    expect(mayStart(rerun.state, other.id, 1)).toBe(false);
    expect(aheadOf(rerun.state, rerun.job.id)).toBe(0);
    expect(aheadOf(rerun.state, other.id)).toBe(1);
    expect(aheadOf(rerun.state, third.id)).toBe(2);
    const plain = added(third.state, 'one', 'again');
    expect(mayStart(plain.state, plain.id, 1)).toBe(false);
    const short = enqueue(
      third.state,
      { kind: 'gate', slot: 'one', issue: 7, label: 'rerun', follows: true },
      0,
      'short',
    );
    expect(aheadOf(short.state, other.id)).toBe(0);
    const busy = start(rerun.state, other.id);
    expect(mayStart(busy, rerun.job.id, 1)).toBe(false);
    expect(aheadOf(busy, rerun.job.id)).toBe(1);
  });
  it('[HVQ-66] a background job queued first ranks after a normal job that came later, and after a following job (valid)', () => {
    const background = enqueue(
      emptyQueue(),
      { kind: 'prepare', slot: 'ahead', issue: 7, label: 'install', background: true },
      0,
      'short',
    );
    const normal = added(background.state, 'two', 'normal', 'short');
    expect(mayStart(normal.state, normal.id, 1)).toBe(true);
    expect(mayStart(normal.state, background.job.id, 1)).toBe(false);
    expect(aheadOf(normal.state, background.job.id)).toBe(1);
  });

  it('[HVQ-67] a background job starts when it is the only waiting job of its group, and a width of 2 starts it beside a normal job (valid)', () => {
    const background = enqueue(
      emptyQueue(),
      { kind: 'prepare', slot: 'ahead', issue: 7, label: 'install', background: true },
      0,
      'short',
    );
    expect(mayStart(background.state, background.job.id, 1)).toBe(true);
    const normal = added(background.state, 'two', 'normal', 'short');
    expect(mayStart(normal.state, background.job.id, 2)).toBe(true);
    expect(mayStart(normal.state, normal.id, 2)).toBe(true);
  });

  it('[HVQ-68] a following job still ranks first, ahead of both normal and background jobs (invalid)', () => {
    const background = enqueue(
      emptyQueue(),
      { kind: 'gate', slot: 'ahead', issue: 7, label: 'bg', background: true },
      0,
      'long',
    );
    const normal = added(background.state, 'two');
    const rerun = enqueue(
      normal.state,
      { kind: 'gate', slot: 'one', issue: 7, label: 'rerun', follows: true },
      0,
      'long',
    );
    expect(aheadOf(rerun.state, rerun.job.id)).toBe(0);
    expect(aheadOf(rerun.state, normal.id)).toBe(1);
    expect(aheadOf(rerun.state, background.job.id)).toBe(2);
  });
});

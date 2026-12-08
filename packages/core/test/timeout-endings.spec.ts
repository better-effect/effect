import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { TimeoutLimitError } from '../../kernel/src/named-error.ts';
import { all } from '../src/all.ts';
import { timeout } from '../src/timeout.ts';
import type { Clock } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  abortAware,
  defectOf,
  delayed,
  failing,
  flushAll,
  reasonOf,
  settledPlain,
  spy,
  suppressedOf,
  throwing,
  throwNow,
} from '../../kernel/test/support/ops.ts';
import { start } from './support/started.ts';

const LIMIT_MS = 1000;
const HALT = 'halt';
const LOST = 'lost-failure';
const BAD = 'bad';
const WON = 'won';
const ATTEMPT = 3;

function failsAfterAbort() {
  return op<{ errors: string }>('fails-after-abort')(async (ctx) => {
    await ctx.use(settle(abortAware()));
    return ctx.fail(BAD);
  });
}

function stopsWith(thrown: unknown) {
  return op('stops-with')<never>(async (ctx) => {
    await ctx.use(settle(abortAware()));
    return throwNow(thrown);
  });
}

describe('timeout/endings', () => {
  it('[B-Cause-coreconc01-03] [regression] errors lost inside the op reach the caller on a defect before the deadline', async () => {
    const boom = new Error('boom-before-deadline');
    const started = await start(timeout(all([failing(LOST), throwing(boom)]), LIMIT_MS));
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(boom);
    expect(suppressedOf(outcome)).toStrictEqual([LOST]);
  });

  it('[B-Cause-coreconc01-03] [regression] a pending abort stays an error of a typed failure before the deadline', async () => {
    const started = await start(timeout(failsAfterAbort(), LIMIT_MS));
    started.controller.abort(123);
    await flushAll();
    const outcome = await started.pending;
    expect(outcome).toStrictEqual({ kind: 'failure', error: BAD, errors: [123] });
  });

  it('[B-Effect-coreconc01-02] [regression] errors lost in an op that stops after the deadline stay beside the deadline', async () => {
    const cleanup = new Error('cleanup-failed');
    const original = new Error('original-failure');
    const started = await start(
      timeout(stopsWith(new SuppressedError(cleanup, original)), LIMIT_MS),
    );
    await started.clock.advance(LIMIT_MS);
    const outcome = await started.pending;
    expect(defectOf(outcome)).toBe(cleanup);
    expect(suppressedOf(outcome)).toStrictEqual([
      original,
      new TimeoutLimitError({ ms: LIMIT_MS }),
    ]);
  });

  it('[B-Effect-coreconc01-51] [regression] an op that ignores the caller abort keeps the value it ends with', async () => {
    const gate = deferred<string>();
    const ignoring = op('ignores-abort')(async () => gate.promise);
    const started = await start(timeout(ignoring, LIMIT_MS));
    started.controller.abort(HALT);
    await flushAll();
    gate.resolve(WON);
    const outcome = await started.pending;
    expect(outcome).toStrictEqual({ kind: 'ok', value: WON });
  });

  it('[B-Effect-coreconc01-45] [regression] a deadline that passes after the caller abort stays in the errors of the abort', async () => {
    const gate = deferred<string>();
    const ignoring = op('ignores-abort')(async () => gate.promise);
    const started = await start(timeout(ignoring, LIMIT_MS));
    started.controller.abort(HALT);
    await flushAll();
    await started.clock.advance(LIMIT_MS);
    gate.resolve(WON);
    const outcome = await started.pending;
    expect(reasonOf(outcome)).toBe(HALT);
    expect(suppressedOf(outcome)).toStrictEqual([new TimeoutLimitError({ ms: LIMIT_MS })]);
  });

  it('[B-Effect-coreconc01-51] [regression] an aborted caller starts no op and no deadline timer', async () => {
    const controller = abortController();
    controller.abort(HALT);
    const clock = manualClock();
    const sleeps = spy(async (...args: Parameters<Clock['sleep']>) => clock.sleep(...args));
    const starts = spy(async () => Promise.resolve(WON));
    const started = await start(timeout(op('never-starts')(starts.fn), LIMIT_MS), controller, {
      ...clock,
      sleep: sleeps.fn,
    });
    const outcome = await started.pending;
    expect(reasonOf(outcome)).toBe(HALT);
    expect(starts.calls).toHaveLength(0);
    expect(sleeps.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-51] [regression] a deadline set first wins over an op that waits as long as the limit', async () => {
    const started = await start(timeout(delayed(LIMIT_MS, WON), LIMIT_MS));
    await started.clock.advance(LIMIT_MS);
    const outcome = await started.pending;
    expect(outcome).toStrictEqual({
      kind: 'failure',
      error: new TimeoutLimitError({ ms: LIMIT_MS }),
    });
  });

  it('[B-Effect-coreconc01-51] [regression] the op reads the attempt number of the caller', async () => {
    const reader = op('reads-attempt')(async (ctx) => Promise.resolve(ctx.attempt));
    const outcome = await settledPlain(timeout(reader, LIMIT_MS), { attempt: ATTEMPT });
    expect(outcome).toStrictEqual({ kind: 'ok', value: ATTEMPT });
  });

  it('[B-Effect-coreconc01-46] [regression] an attempt number of 0 ends in a RangeError defect', async () => {
    const reader = op('reads-attempt')(async (ctx) => Promise.resolve(ctx.attempt));
    const outcome = await settledPlain(timeout(reader, LIMIT_MS), { attempt: 0 });
    expect(defectOf(outcome)).toBeInstanceOf(RangeError);
  });
});

import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { any, race } from '../src/race-any.ts';
import { run } from '../../kernel/src/run.ts';
import { shield } from '../src/shield.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { abortableSlot, recordRejection } from '../../kernel/test/support/native-concurrency.ts';
import {
  defectOf,
  early,
  failing,
  flushAll,
  onAbort,
  returning,
  settledPlain,
  suppressedOf,
  throwAfter,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import {
  failingRacer,
  markSettled,
  racer,
  recorder,
  recording,
  sorted,
} from './support/race-any-fixtures.ts';
import { start } from './support/started.ts';

describe('core/race-any', () => {
  it('[B-Effect-coreconc01-31] race decides by the first op to end and aborts the started losers', async () => {
    const rec = recorder();
    const ops = [
      racer('a500', 500, 500, rec),
      racer('a300', 300, 300, rec),
      racer('a200', 200, 200, rec),
      racer('a100', 100, 100, rec),
    ];
    const started = await start(race(ops));
    const watched = markSettled(rec, started.pending);
    await started.clock.advance(100);
    expect(await watched).toStrictEqual({ kind: 'ok', value: 100 });
    expect(sorted(rec.aborted)).toStrictEqual(['a200', 'a300', 'a500']);
    const settledAt = rec.timeline.indexOf('settled');
    for (const loser of ['a500', 'a300', 'a200']) {
      const endedAt = rec.timeline.indexOf(`ended ${loser}`);
      expect(endedAt).toBeGreaterThanOrEqual(0);
      expect(endedAt).toBeLessThan(settledAt);
    }
  });

  it('[B-Effect-coreconc01-27] race with two ops aborts only the slow one', async () => {
    const rec = recorder();
    const started = await start(
      race([racer('fast', 100, 'fast', rec), racer('slow', 500, 'slow', rec)]),
    );
    await started.clock.advance(100);
    expect(await started.pending).toStrictEqual({ kind: 'ok', value: 'fast' });
    expect(rec.aborted).toStrictEqual(['slow']);
  });

  it('[B-Effect-coreconc01-27] race inside shield still aborts its losers', async () => {
    const rec = recorder();
    const inner = race([
      racer('a500', 500, 500, rec),
      racer('a300', 300, 300, rec),
      racer('a200', 200, 200, rec),
      racer('a100', 100, 100, rec),
    ]);
    const started = await start(shield(inner));
    await started.clock.advance(100);
    expect(await started.pending).toStrictEqual({ kind: 'ok', value: 100 });
    expect(sorted(rec.aborted)).toStrictEqual(['a200', 'a300', 'a500']);
  });

  it('[B-Effect-coreconc01-29] race ends with the first typed failure, and ops not yet started never start', async () => {
    const rec = recorder();
    const ops: Op<number, string>[] = [
      racer('a500', 500, 500, rec),
      racer('a300', 300, 300, rec),
      racer('a200', 200, 200, rec),
      failing('boom'),
      racer('a100', 100, 100, rec),
    ];
    const started = await start(race(ops));
    expect(await started.pending).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(sorted(rec.aborted)).toStrictEqual(['a200', 'a300', 'a500']);
    expect(rec.bodies).not.toContain('a100');
    expect(rec.bodies).toHaveLength(3);
  });

  it('[B-Effect-coreconc01-29] race first value wins and race inside shield aborts the slow loser', async () => {
    const rec = recorder();
    const started = await start(
      shield(race([racer('fast', 100, 'fast', rec), racer('slow', 500, 'slow', rec)])),
    );
    await started.clock.advance(100);
    expect(await started.pending).toStrictEqual({ kind: 'ok', value: 'fast' });
    expect(rec.aborted).toStrictEqual(['slow']);
  });

  it('[B-Effect-coreconc01-29] race settles with a typed failure that arrives before the slow success', async () => {
    const rec = recorder();
    const started = await start(
      race([failingRacer('bad', 100, 'boom', rec), racer('slow', 500, 'slow', rec)]),
    );
    await started.clock.advance(100);
    expect(await started.pending).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(rec.aborted).toStrictEqual(['slow']);
  });

  it('[B-Effect-coreconc01-30] a racer that decides the race while the next racer is starting makes that racer stop at its next await', async () => {
    const gate = deferred<string>();
    const state = { afterSettleRan: false };
    const outcomes: Result<string, never>[] = [];
    const first: Op<string> = op('first')(async () => gate.promise);
    const second: Op<string> = op('second')(async (ctx) => {
      gate.resolve('winner');
      await ctx.sleep(1);
      state.afterSettleRan = true;
      return 'late';
    });
    const started = await start(race([first, recording(second, outcomes)]));
    expect(await started.pending).toStrictEqual({ kind: 'ok', value: 'winner' });
    expect(state.afterSettleRan).toBe(false);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.kind).toBe('aborted');
  });

  it('[B-Effect-coreconc01-31] a racer that is not yet started when the race is decided never has its body called', async () => {
    const stop = deferred<string>();
    const rec = recorder();
    const state = { ran: false };
    const first: Op<string> = op('first')(async (ctx) => {
      rec.bodies.push('first');
      try {
        return await stop.promise;
      } finally {
        rec.timeline.push(`ended ${String(ctx.signal.aborted)}`);
      }
    });
    const second: Op<string> = op('second')(async () => {
      state.ran = true;
      return Promise.resolve('second');
    });
    const iterable = (function* (): Generator<Op<string>> {
      yield first;
      stop.resolve('stop');
      yield second;
    })();
    const started = await start(race(iterable));
    const watched = markSettled(rec, started.pending);
    expect(await watched).toStrictEqual({ kind: 'ok', value: 'stop' });
    expect(state.ran).toBe(false);
    expect(rec.bodies).toStrictEqual(['first']);
    expect(rec.timeline.indexOf('settled')).toBeGreaterThan(
      rec.timeline.findIndex((entry) => entry.startsWith('ended')),
    );
  });

  it('[B-Effect-coreconc01-32] caller aborted while racers are being started aborts every started racer', async () => {
    const controller = abortController();
    const rec = recorder();
    const state = { body2: false };
    const first: Op<never> = op('first')<never>(async (ctx) => {
      rec.bodies.push('first');
      onAbort(ctx.signal, () => {
        rec.aborted.push('first');
      });
      controller.abort('stop');
      return untilAborted(ctx.signal);
    });
    const second: Op<string> = op('second')(async () => {
      state.body2 = true;
      return Promise.resolve('second');
    });
    const started = await start(race([first, second]), controller);
    const outcome = await started.pending;
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(rec.aborted).toStrictEqual(['first']);
    expect(state.body2).toBe(false);
  });

  it('[B-Effect-coreconc01-33] a loser blocked in an abort-aware wait is aborted before it takes an item that arrives in the same turn', async () => {
    const slot = abortableSlot<string>();
    const winnerGate = deferred<string>();
    const outcomes: Result<string, never>[] = [];
    const loser: Op<string> = op('loser')(async (ctx) => slot.take(ctx.signal));
    const winner: Op<string> = op('winner')(async () => winnerGate.promise);
    const started = await start(race([recording(loser, outcomes), winner]));
    winnerGate.resolve('winner-value');
    slot.offer('item-1');
    const outcome = await started.pending;
    expect(outcome).toStrictEqual({ kind: 'ok', value: 'winner-value' });
    expect(slot.size()).toBe(1);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.kind).toBe('aborted');
  });

  it('[B-Effect-coreconc01-28] endings that happen in the same turn follow the precedence defect over typed failure', async () => {
    const go = deferred<undefined>();
    const failingOne: Op<never, string> = op<{ errors: string }>('failingOne')(async (ctx) => {
      await go.promise;
      return ctx.fail('error');
    });
    const throwingOne: Op<never> = op('throwingOne')<never>(async () => {
      await go.promise;
      return throwNow('defect');
    });
    const started = await start(race([failingOne, throwingOne]));
    go.resolve(undefined);
    const outcome = await started.pending;
    expect(outcome).toStrictEqual({ kind: 'defect', defect: 'defect', errors: ['error'] });
  });

  it('[B-Effect-coreconc01-28] a defect that settles first wins over a slower typed failure and aborts it', async () => {
    const kaput = new Error('kaput');
    const rec = recorder();
    const started = await start(
      race([throwAfter(0, kaput), failingRacer('late', 50, 'late', rec)]),
    );
    await started.clock.advance(0);
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(kaput);
    expect(rec.aborted).toStrictEqual(['late']);
    expect('errors' in outcome).toBe(false);
    expect(suppressedOf(outcome)).toBeUndefined();
  });

  const emptyRows: ReadonlyArray<{
    readonly name: string;
    readonly make: () => Op<unknown, unknown>;
  }> = [
    { name: 'race []', make: () => race([]) },
    { name: 'any []', make: () => any([]) },
    { name: 'race new Set<AnyOp>()', make: () => race(new Set<Op<unknown, unknown>>()) },
    {
      name: 'any (function* () {})()',
      make: () => any((function* (): Generator<Op<unknown, unknown>> {})()),
    },
  ];
  for (const row of emptyRows) {
    it(`[B-Effect-coreconc01-31] race and any with empty input are a misuse defect: ${row.name}`, async () => {
      const outcome = await settledPlain(row.make());
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBeInstanceOf(RangeError);
    });
  }

  it("[B-Effect-coreconc01-32] caller abort mid-race aborts the losers with the caller's reason and removes its listener", async () => {
    const rec = recorder();
    const reasons: unknown[] = [];
    const watchReason = (label: string, ms: number): Op<string> =>
      op('watchReason')(async (ctx) => {
        try {
          await recordRejection(ctx.sleep(ms), (thrown) => {
            reasons.push(thrown);
          });
          return label;
        } finally {
          rec.timeline.push(`ended ${label}`);
        }
      });
    const controller = abortController();
    const clock = manualClock();
    const pending = early(
      run(
        race([watchReason('a', 500), watchReason('b', 800)]),
        {},
        { signal: controller.signal, clock },
      ),
    );
    const watched = markSettled(rec, pending);
    await flushAll();
    const stop = new Error('stop');
    controller.abort(stop);
    const outcome = await watched;
    expect(outcome.kind).toBe('aborted');
    expect(outcome.kind === 'aborted' ? outcome.reason : undefined).toBe(stop);
    expect(reasons).toHaveLength(2);
    expect(reasons[0]).toBe(stop);
    expect(reasons[1]).toBe(stop);
    expect(rec.timeline.indexOf('settled')).toBe(2);
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[B-Effect-coreconc01-30] race over a single op is that op', async () => {
    expect(await run(race([returning(7)]))).toStrictEqual({ kind: 'ok', value: 7 });
  });

  it('[B-Effect-coreconc01-31] an already aborted caller signal means no racer body is called', async () => {
    const rec = recorder();
    const controller = abortController();
    controller.abort('gone');
    const clock = manualClock();
    const pending = early(
      run(
        race([racer('a', 10, 1, rec), racer('b', 10, 2, rec)]),
        {},
        { signal: controller.signal, clock },
      ),
    );
    const outcome = await pending;
    expect(outcome.kind).toBe('aborted');
    expect(outcome.kind === 'aborted' ? outcome.reason : undefined).toBe('gone');
    expect(rec.bodies).toStrictEqual([]);
  });
});

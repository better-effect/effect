import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { any, race } from '../src/race-any.ts';
import { run } from '../../kernel/src/run.ts';
import { shield } from '../src/shield.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { abortableSlot, recordRejection } from '../../kernel/test/support/native-concurrency.ts';
import {
  delayed,
  early,
  failAfter,
  failing,
  flush,
  flushAll,
  onAbort,
  settledPlain,
  throwAfter,
  throwing,
} from '../../kernel/test/support/ops.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { markSettled, racer, recorder, recording, sorted } from './support/race-any-fixtures.ts';
import { start } from './support/started.ts';

describe('core/any', () => {
  it('[B-Effect-coreconc01-27] any lets a success win over an earlier failure and aborts and awaits the losers', async () => {
    const rec = recorder();
    const ops: Op<number, string>[] = [
      racer('a500', 500, 500, rec),
      racer('a300', 300, 300, rec),
      racer('a200', 200, 200, rec),
      failing('boom'),
      racer('a100', 100, 100, rec),
    ];
    const started = await start(any(ops));
    const watched = markSettled(rec, started.pending);
    await started.clock.advance(100);
    expect(await watched).toStrictEqual({ kind: 'ok', value: 100 });
    expect(sorted(rec.aborted)).toStrictEqual(['a200', 'a300', 'a500']);
    const settledAt = rec.timeline.indexOf('settled');
    for (const loser of ['a500', 'a300', 'a200']) {
      expect(rec.timeline.indexOf(`ended ${loser}`)).toBeLessThan(settledAt);
    }
  });

  it('[B-Effect-coreconc01-27] any with a fast and a slow success aborts only the slow one, also under shield', async () => {
    const rec = recorder();
    const started = await start(
      shield(any([racer('fast', 100, 'fast', rec), racer('slow', 500, 'slow', rec)])),
    );
    await started.clock.advance(100);
    expect(await started.pending).toStrictEqual({ kind: 'ok', value: 'fast' });
    expect(rec.aborted).toStrictEqual(['slow']);
  });

  it('[B-Effect-coreconc01-28] any with only typed failures fails with the last one and lists the earlier ones as errors', async () => {
    const started = await start(
      any([failAfter(10, 'e1'), failAfter(20, 'e2'), failAfter(30, 'e3')]),
    );
    await started.clock.advance(30);
    expect(await started.pending).toStrictEqual({
      kind: 'failure',
      error: 'e3',
      errors: ['e1', 'e2'],
    });
  });

  it('[B-Effect-coreconc01-28] any with a typed failure and a defect ends with the defect and suppresses the failure', async () => {
    const started = await start(any([failing('error'), throwAfter(10, 'defect')]));
    await started.clock.advance(10);
    expect(await started.pending).toStrictEqual({
      kind: 'defect',
      defect: 'defect',
      errors: ['error'],
    });
  });

  it('[B-Effect-coreconc01-28] a defect ends any at once and aborts the others', async () => {
    const bad = new Error('bad');
    const rec = recorder();
    const clock = manualClock();
    const pending = early(
      run(any([throwing(bad), racer('slow', 500, 'slow', rec)]), {}, { clock }),
    );
    const watched = markSettled(rec, pending);
    const outcome = await watched;
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, bad)).toBe(true);
    expect(rec.aborted).toStrictEqual(['slow']);
    expect(rec.timeline.indexOf('ended slow')).toBeLessThan(rec.timeline.indexOf('settled'));
  });

  it('[B-Effect-coreconc01-27] any ignores earlier typed failures until a success arrives', async () => {
    const clock = manualClock();
    const pending = early(run(any([failAfter(10, 'e1'), delayed(20, 'late')]), {}, { clock }));
    await clock.advance(20);
    const result = await pending;
    expect(result).toStrictEqual({ kind: 'ok', value: 'late' });
    expect(Object.keys(result)).toStrictEqual(['kind', 'value']);
  });

  it('[B-Effect-coreconc01-32] caller abort during any aborts every op and ends aborted with the reason', async () => {
    const reasons: unknown[] = [];
    const watchReason = (ms: number): Op<number> =>
      op('watchReason')(async (ctx) => {
        await recordRejection(ctx.sleep(ms), (thrown) => {
          reasons.push(thrown);
        });
        return ms;
      });
    const controller = abortController();
    const clock = manualClock();
    const pending = early(
      run(any([watchReason(500), watchReason(900)]), {}, { signal: controller.signal, clock }),
    );
    await flushAll();
    controller.abort('halt');
    const outcome = await pending;
    expect(outcome.kind).toBe('aborted');
    expect(outcome.kind === 'aborted' ? outcome.reason : undefined).toBe('halt');
    expect(reasons).toStrictEqual(['halt', 'halt']);
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[B-Effect-coreconc01-30] any also stops a racer that is still starting once another racer succeeded', async () => {
    const rec = recorder();
    const state = { afterRan: false };
    const first: Op<string> = op('first')(async () => {
      await Promise.resolve();
      return 'first';
    });
    const second: Op<string> = op('second')(async (ctx) => {
      rec.bodies.push('second');
      onAbort(ctx.signal, () => {
        rec.aborted.push('second');
      });
      try {
        await ctx.sleep(10);
        state.afterRan = true;
        return 'second';
      } finally {
        rec.timeline.push('ended second');
      }
    });
    const started = await start(any([first, second]));
    const watched = markSettled(rec, started.pending);
    expect(await watched).toStrictEqual({ kind: 'ok', value: 'first' });
    expect(state.afterRan).toBe(false);
    const ranButNotAborted = rec.bodies.includes('second') && !rec.aborted.includes('second');
    expect(ranButNotAborted).toBe(false);
    if (rec.bodies.includes('second')) {
      expect(rec.timeline.indexOf('ended second')).toBeLessThan(rec.timeline.indexOf('settled'));
    }
  });

  it('[B-Effect-coreconc01-33] any aborts a loser blocked in an abort-aware wait before it consumes an item', async () => {
    const slot = abortableSlot<string>();
    const outcomes: Result<string, never>[] = [];
    const loser: Op<string> = op('loser')(async (ctx) => slot.take(ctx.signal));
    const winner: Op<string> = op('winner')(async () => {
      await Promise.resolve();
      return 'winner';
    });
    const clock = manualClock();
    const pending = early(settledPlain(any([recording(loser, outcomes), winner]), { clock }));
    slot.offer('item-1');
    const outcome = await pending;
    await flush();
    expect(outcome).toStrictEqual({ kind: 'ok', value: 'winner' });
    expect(slot.size()).toBe(1);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.kind).toBe('aborted');
  });

  it('[B-Effect-coreconc01-29] first-to-settle and first-success differ only in how a typed failure is treated', async () => {
    const raceClock = manualClock();
    const racePending = early(
      settledPlain(race([failAfter(10, 'boom'), delayed(20, 2)]), { clock: raceClock }),
    );
    await raceClock.advance(20);
    const raced = await racePending;
    expect(raced).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(assertFailure(raced)).toBe('boom');

    const anyClock = manualClock();
    const anyPending = early(
      settledPlain(any([failAfter(10, 'boom'), delayed(20, 2)]), { clock: anyClock }),
    );
    await anyClock.advance(20);
    expect(await anyPending).toStrictEqual({ kind: 'ok', value: 2 });
  });
});

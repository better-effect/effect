/* rslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons are arbitrary values by design */
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { any, race } from '../src/race-any.ts';
import { run } from '../../kernel/src/run.ts';
import { shield } from '../src/shield.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { AnyOp, Op } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  defectOf,
  delayed,
  early,
  failAfter,
  failing,
  failureOf,
  flush,
  flushAll,
  returning,
  settledPlain,
  suppressedOf,
  throwAfter,
  throwNow,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { start } from './support/started.ts';

interface Recorder {
  readonly aborted: string[];
  readonly timeline: string[];
  readonly bodies: string[];
}

function recorder(): Recorder {
  return { aborted: [], timeline: [], bodies: [] };
}

function racer<A>(label: string, ms: number, value: A, rec: Recorder): Op<A> {
  return op('race-any-296')(async (ctx) => {
    rec.bodies.push(label);
    ctx.signal.addEventListener(
      'abort',
      () => {
        rec.aborted.push(label);
      },
      { once: true },
    );
    try {
      await ctx.sleep(ms);
      return value;
    } finally {
      rec.timeline.push(`ended ${label}`);
    }
  });
}

function failingRacer<E>(label: string, ms: number, error: E, rec: Recorder): Op<never, E> {
  return op<{ errors: E }>('race-any-316')(async (ctx) => {
    rec.bodies.push(label);
    ctx.signal.addEventListener(
      'abort',
      () => {
        rec.aborted.push(label);
      },
      { once: true },
    );
    try {
      await ctx.sleep(ms);
      return ctx.fail(error);
    } finally {
      rec.timeline.push(`ended ${label}`);
    }
  });
}

function markSettled<T>(rec: Recorder, pending: Promise<T>): Promise<T> {
  // oxlint-disable-next-line @better-effect/kernel-boundary -- the test reads the settled promise by hand
  const noted = pending.then(
    (value) => {
      rec.timeline.push('settled');
      return value;
    },
    (reason: unknown) => {
      rec.timeline.push('settled');
      // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario throws a raw value on purpose
      throw reason;
    },
  );
  // oxlint-disable-next-line @better-effect/kernel-boundary -- the test reads the settled promise by hand
  void noted.catch(() => undefined);
  return noted;
}

function slotQueue<T>() {
  const items: T[] = [];
  return {
    size: (): number => items.length,
    offer(item: T): void {
      items.push(item);
    },
    take(signal: AbortSignal): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const finish = (): void => {
          signal.removeEventListener('abort', finish);
          // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario yields to the event loop on purpose
          setImmediate(() => {
            if (signal.aborted) {
              reject(signal.reason);
              return;
            }
            const item = items.shift();
            if (item === undefined) {
              reject(new Error('slot is empty'));
              return;
            }
            resolve(item);
          });
        };
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        signal.addEventListener(
          'abort',
          () => {
            reject(signal.reason);
          },
          { once: true },
        );
        // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario yields to the event loop on purpose
        setImmediate(finish);
      });
    },
  };
}

function recording<A, E>(inner: Op<A, E>, outcomes: Result<A, E>[]): Op<Result<A, E>> {
  return op('race-any-397')(async (ctx) => {
    const outcome = await ctx.use(settle(inner));
    outcomes.push(outcome);
    return outcome;
  });
}

function sorted(values: readonly string[]): string[] {
  return values.toSorted();
}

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
    expect(await watched).toEqual({ kind: 'ok', value: 100 });
    expect(sorted(rec.aborted)).toEqual(['a200', 'a300', 'a500']);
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
    expect(await started.pending).toEqual({ kind: 'ok', value: 'fast' });
    expect(rec.aborted).toEqual(['slow']);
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
    expect(await started.pending).toEqual({ kind: 'ok', value: 100 });
    expect(sorted(rec.aborted)).toEqual(['a200', 'a300', 'a500']);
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
    expect(await started.pending).toEqual({ kind: 'failure', error: 'boom' });
    expect(sorted(rec.aborted)).toEqual(['a200', 'a300', 'a500']);
    expect(rec.bodies).not.toContain('a100');
    expect(rec.bodies).toHaveLength(3);
  });

  it('[B-Effect-coreconc01-29] race first value wins and race inside shield aborts the slow loser', async () => {
    const rec = recorder();
    const started = await start(
      shield(race([racer('fast', 100, 'fast', rec), racer('slow', 500, 'slow', rec)])),
    );
    await started.clock.advance(100);
    expect(await started.pending).toEqual({ kind: 'ok', value: 'fast' });
    expect(rec.aborted).toEqual(['slow']);
  });

  it('[B-Effect-coreconc01-29] race settles with a typed failure that arrives before the slow success', async () => {
    const rec = recorder();
    const started = await start(
      race([failingRacer('bad', 100, 'boom', rec), racer('slow', 500, 'slow', rec)]),
    );
    await started.clock.advance(100);
    expect(await started.pending).toEqual({ kind: 'failure', error: 'boom' });
    expect(rec.aborted).toEqual(['slow']);
  });

  it('[B-Effect-coreconc01-30] a racer that decides the race while the next racer is starting makes that racer stop at its next await', async () => {
    const gate = deferred<string>();
    const state = { afterSettleRan: false };
    const outcomes: Result<string, never>[] = [];
    const first: Op<string> = op('first')(() => gate.promise);
    const second: Op<string> = op('second')(async (ctx) => {
      gate.resolve('winner');
      await ctx.sleep(1);
      state.afterSettleRan = true;
      return 'late';
    });
    const started = await start(race([first, recording(second, outcomes)]));
    expect(await started.pending).toEqual({ kind: 'ok', value: 'winner' });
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
    const second: Op<string> = op('second')(() => {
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
    expect(await watched).toEqual({ kind: 'ok', value: 'stop' });
    expect(state.ran).toBe(false);
    expect(rec.bodies).toEqual(['first']);
    expect(rec.timeline.indexOf('settled')).toBeGreaterThan(
      rec.timeline.findIndex((entry) => entry.startsWith('ended')),
    );
  });

  it('[B-Effect-coreconc01-32] caller aborted while racers are being started aborts every started racer', async () => {
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    const rec = recorder();
    const state = { body2: false };
    const first: Op<never> = op('first')<never>(async (ctx) => {
      rec.bodies.push('first');
      ctx.signal.addEventListener(
        'abort',
        () => {
          rec.aborted.push('first');
        },
        { once: true },
      );
      controller.abort('stop');
      return untilAborted(ctx.signal);
    });
    const second: Op<string> = op('second')(() => {
      state.body2 = true;
      return Promise.resolve('second');
    });
    const started = await start(race([first, second]), controller);
    const outcome = await started.pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 'stop' });
    expect(rec.aborted).toEqual(['first']);
    expect(state.body2).toBe(false);
  });

  it('[B-Effect-coreconc01-33] a loser blocked in an abort-aware wait is aborted before it takes an item that arrives in the same turn', async () => {
    const slot = slotQueue<string>();
    const winnerGate = deferred<string>();
    const outcomes: Result<string, never>[] = [];
    const loser: Op<string> = op('loser')((ctx) => slot.take(ctx.signal));
    const winner: Op<string> = op('winner')(() => winnerGate.promise);
    const started = await start(race([recording(loser, outcomes), winner]));
    winnerGate.resolve('winner-value');
    slot.offer('item-1');
    const outcome = await started.pending;
    expect(outcome).toEqual({ kind: 'ok', value: 'winner-value' });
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
    expect(outcome).toEqual({ kind: 'defect', defect: 'defect', errors: ['error'] });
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
    expect(rec.aborted).toEqual(['late']);
    expect('errors' in outcome).toBe(false);
    expect(suppressedOf(outcome)).toBeUndefined();
  });

  const emptyRows: ReadonlyArray<{
    readonly name: string;
    readonly make: () => Op<unknown, unknown, never>;
  }> = [
    { name: 'race []', make: () => race([]) },
    { name: 'any []', make: () => any([]) },
    { name: 'race new Set<AnyOp>()', make: () => race(new Set<AnyOp>()) },
    {
      name: 'any (function* () {})()',
      make: () => any((function* (): Generator<AnyOp> {})()),
    },
  ];
  for (const row of emptyRows) {
    it(`[B-Effect-coreconc01-31] race and any with empty input are a misuse defect: ${row.name}`, async () => {
      const outcome = await settledPlain(row.make() as unknown as Op<unknown, unknown>);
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
          await ctx.sleep(ms);
          return label;
          // oxlint-disable-next-line @better-effect/kernel-boundary -- the test inspects the raw thrown value
        } catch (thrown) {
          reasons.push(thrown);
          // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario throws a raw value on purpose
          throw thrown;
        } finally {
          rec.timeline.push(`ended ${label}`);
        }
      });
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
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
    expect(await run(race([returning(7)]))).toEqual({ kind: 'ok', value: 7 });
  });

  it('[B-Effect-coreconc01-31] an already aborted caller signal means no racer body is called', async () => {
    const rec = recorder();
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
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
    expect(rec.bodies).toEqual([]);
  });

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
    expect(await watched).toEqual({ kind: 'ok', value: 100 });
    expect(sorted(rec.aborted)).toEqual(['a200', 'a300', 'a500']);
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
    expect(await started.pending).toEqual({ kind: 'ok', value: 'fast' });
    expect(rec.aborted).toEqual(['slow']);
  });

  it('[B-Effect-coreconc01-28] any with only typed failures fails with the last one and lists the earlier ones as errors', async () => {
    const started = await start(
      any([failAfter(10, 'e1'), failAfter(20, 'e2'), failAfter(30, 'e3')]),
    );
    await started.clock.advance(30);
    expect(await started.pending).toEqual({
      kind: 'failure',
      error: 'e3',
      errors: ['e1', 'e2'],
    });
  });

  it('[B-Effect-coreconc01-28] any with a typed failure and a defect ends with the defect and suppresses the failure', async () => {
    const started = await start(any([failing('error'), throwAfter(10, 'defect')]));
    await started.clock.advance(10);
    expect(await started.pending).toEqual({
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
    expect(rec.aborted).toEqual(['slow']);
    expect(rec.timeline.indexOf('ended slow')).toBeLessThan(rec.timeline.indexOf('settled'));
  });

  it('[B-Effect-coreconc01-27] any ignores earlier typed failures until a success arrives', async () => {
    const clock = manualClock();
    const pending = early(run(any([failAfter(10, 'e1'), delayed(20, 'late')]), {}, { clock }));
    await clock.advance(20);
    const result = await pending;
    expect(result).toEqual({ kind: 'ok', value: 'late' });
    expect(Object.keys(result)).toEqual(['kind', 'value']);
  });

  it('[B-Effect-coreconc01-32] caller abort during any aborts every op and ends aborted with the reason', async () => {
    const reasons: unknown[] = [];
    const watchReason = (ms: number): Op<number> =>
      op('watchReason')(async (ctx) => {
        try {
          await ctx.sleep(ms);
          return ms;
          // oxlint-disable-next-line @better-effect/kernel-boundary -- the test inspects the raw thrown value
        } catch (thrown) {
          reasons.push(thrown);
          // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario throws a raw value on purpose
          throw thrown;
        }
      });
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    const clock = manualClock();
    const pending = early(
      run(any([watchReason(500), watchReason(900)]), {}, { signal: controller.signal, clock }),
    );
    await flushAll();
    controller.abort('halt');
    const outcome = await pending;
    expect(outcome.kind).toBe('aborted');
    expect(outcome.kind === 'aborted' ? outcome.reason : undefined).toBe('halt');
    expect(reasons).toEqual(['halt', 'halt']);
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
      ctx.signal.addEventListener(
        'abort',
        () => {
          rec.aborted.push('second');
        },
        { once: true },
      );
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
    expect(await watched).toEqual({ kind: 'ok', value: 'first' });
    expect(state.afterRan).toBe(false);
    const ranButNotAborted = rec.bodies.includes('second') && !rec.aborted.includes('second');
    expect(ranButNotAborted).toBe(false);
    if (rec.bodies.includes('second')) {
      expect(rec.timeline.indexOf('ended second')).toBeLessThan(rec.timeline.indexOf('settled'));
    }
  });

  it('[B-Effect-coreconc01-33] any aborts a loser blocked in an abort-aware wait before it consumes an item', async () => {
    const slot = slotQueue<string>();
    const outcomes: Result<string, never>[] = [];
    const loser: Op<string> = op('loser')((ctx) => slot.take(ctx.signal));
    const winner: Op<string> = op('winner')(async () => {
      await Promise.resolve();
      return 'winner';
    });
    const clock = manualClock();
    const pending = early(settledPlain(any([recording(loser, outcomes), winner]), { clock }));
    slot.offer('item-1');
    const outcome = await pending;
    await flush();
    expect(outcome).toEqual({ kind: 'ok', value: 'winner' });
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
    expect(raced).toEqual({ kind: 'failure', error: 'boom' });
    expect(failureOf(raced)).toBe('boom');

    const anyClock = manualClock();
    const anyPending = early(
      settledPlain(any([failAfter(10, 'boom'), delayed(20, 2)]), { clock: anyClock }),
    );
    await anyClock.advance(20);
    expect(await anyPending).toEqual({ kind: 'ok', value: 2 });
  });
});

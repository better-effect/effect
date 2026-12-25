import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import type { Op } from '../../kernel/src/types.ts';
import type { RaceOptions } from '../src/index.ts';
import { START_SETTLE_TURNS, any, race } from '../src/race-any.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { typeOnly } from '../../kernel/test/support/expect-type.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  early,
  failing,
  flushAll,
  onAbort,
  reasonOf,
  returning,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { racer, recorder, sorted } from './support/race-any-fixtures.ts';
import type { Recorder } from './support/race-any-fixtures.ts';
import { start } from './support/started.ts';

const LAZY: RaceOptions = { startLazily: true };
// @ts-expect-error -- untyped code can pass an explicit undefined
const UNDEFINED_VALUE: RaceOptions = { startLazily: undefined };
// @ts-expect-error -- untyped code can pass a value that is not a boolean
const TEXT_VALUE: RaceOptions = { startLazily: 'yes' };
const COUNTED_TURNS = 200;
const WAIT_MS = 10;

function threeRacers(log: Recorder): Op<string>[] {
  return ['a', 'b', 'c'].map((label) => racer(label, WAIT_MS, label, log));
}

function heldRacer(
  label: string,
  log: Recorder,
  reasons: unknown[],
  onStarted: () => void,
): Op<never> {
  return op('held-racer')<never>(async (ctx) => {
    log.bodies.push(label);
    onAbort(ctx.signal, () => {
      log.aborted.push(label);
      reasons.push(ctx.signal.reason);
    });
    await Promise.resolve();
    onStarted();
    return untilAborted(ctx.signal);
  });
}

async function turnsBeforeEachStart(options: RaceOptions): Promise<readonly number[]> {
  const clock = manualClock();
  const turns = { now: 0, pulledAt: 0 };
  const gaps: number[] = [];
  const timed = op('timed-racer')(async (ctx) => {
    gaps.push(turns.now - turns.pulledAt);
    await ctx.sleep(WAIT_MS);
  });
  const source = (function* (): Generator<Op<void>> {
    for (const next of [timed, timed, timed]) {
      turns.pulledAt = turns.now;
      yield next;
    }
  })();
  const pending = early(run(race(source, options), {}, { clock }));
  while (turns.now < COUNTED_TURNS) {
    await Promise.resolve();
    turns.now += 1;
  }
  await clock.advance(WAIT_MS);
  await pending;
  return gaps;
}

describe('core/race start', () => {
  it('[race-start:1] race has started every racer in call order when run returns', async () => {
    const rec = recorder();
    const clock = manualClock();
    const pending = early(run(race(threeRacers(rec)), {}, { clock }));
    expect(rec.bodies).toStrictEqual(['a', 'b', 'c']);
    await clock.advance(WAIT_MS);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'a' });
  });

  it('[race-start:1] [regression] any has started every racer in call order when run returns', async () => {
    const rec = recorder();
    const clock = manualClock();
    const pending = early(run(any(threeRacers(rec)), {}, { clock }));
    expect(rec.bodies).toStrictEqual(['a', 'b', 'c']);
    await clock.advance(WAIT_MS);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'a' });
  });

  it('[B-Effect-coreconc01-29] race with startLazily never starts the op after the first typed failure', async () => {
    const rec = recorder();
    const ops: Op<number, string>[] = [
      racer('a500', 500, 500, rec),
      racer('a300', 300, 300, rec),
      racer('a200', 200, 200, rec),
      failing('boom'),
      racer('a100', 100, 100, rec),
    ];
    const started = await start(race(ops, LAZY));
    expect(await started.pending).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(rec.bodies).toStrictEqual(['a500', 'a300', 'a200']);
    expect(sorted(rec.aborted)).toStrictEqual(['a200', 'a300', 'a500']);
  });

  const eagerRows: readonly { readonly name: string; readonly options: RaceOptions }[] = [
    { name: 'omitted', options: {} },
    { name: 'undefined', options: UNDEFINED_VALUE },
    { name: 'false', options: { startLazily: false } },
    { name: 'a text', options: TEXT_VALUE },
  ];
  for (const row of eagerRows) {
    it(`[race-start:4] race starts every racer in one pass when startLazily is ${row.name}`, async () => {
      const rec = recorder();
      const clock = manualClock();
      const pending = early(run(race(threeRacers(rec), row.options), {}, { clock }));
      expect(rec.bodies).toStrictEqual(['a', 'b', 'c']);
      await clock.advance(WAIT_MS);
      expect(await pending).toStrictEqual({ kind: 'ok', value: 'a' });
    });
  }

  it('[race-start:5] race reads startLazily once when it is called and never again in a run', async () => {
    let reads = 0;
    const options: RaceOptions = {
      get startLazily(): boolean {
        reads += 1;
        return true;
      },
    };
    const target = race([returning(1), returning(2)], options);
    expect(reads).toBe(1);
    expect(await run(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(await run(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(reads).toBe(1);
  });

  it('[race-start:6] race with startLazily also waits before each later racer of a generator', async () => {
    const [eagerFirst = 0, eagerSecond = 0, eagerThird = 0] = await turnsBeforeEachStart({});
    const lazyGaps = await turnsBeforeEachStart(LAZY);
    const [lazyFirst = 0, lazySecond = 0, lazyThird = 0] = lazyGaps;
    expect(lazyGaps).toHaveLength(3);
    expect(lazyFirst).toBe(eagerFirst);
    expect(lazySecond - eagerSecond).toBeGreaterThanOrEqual(START_SETTLE_TURNS);
    expect(lazyThird - eagerThird).toBeGreaterThanOrEqual(START_SETTLE_TURNS);
  });

  it('[race-start:6] race with startLazily never starts a racer that a generator yields after the end of the race', async () => {
    const rec = recorder();
    const gate = deferred<string>();
    const first: Op<string> = op('first')(async () => {
      rec.bodies.push('first');
      return gate.promise;
    });
    const source = (function* (): Generator<Op<string>> {
      yield first;
      gate.resolve('won');
      yield racer('late', WAIT_MS, 'late', rec);
    })();
    const started = await start(race(source, LAZY));
    expect(await started.pending).toStrictEqual({ kind: 'ok', value: 'won' });
    expect(rec.bodies).toStrictEqual(['first']);
  });

  it('[B-Effect-coreconc01-32] a caller abort during the wait of startLazily starts no further racer and aborts the started ones', async () => {
    const rec = recorder();
    const reasons: unknown[] = [];
    const controller = abortController();
    const stop = new Error('stop');
    const target = race(
      [
        heldRacer('a', rec, reasons, () => undefined),
        heldRacer('b', rec, reasons, () => {
          controller.abort(stop);
        }),
        racer('c', WAIT_MS, 'c', rec),
      ],
      LAZY,
    );
    const outcome = await run(target, {}, { signal: controller.signal, clock: manualClock() });
    await flushAll();
    expect(reasonOf(outcome)).toBe(stop);
    expect(rec.bodies).toStrictEqual(['a', 'b']);
    expect(sorted(rec.aborted)).toStrictEqual(['a', 'b']);
    expect(reasons).toHaveLength(2);
    expect(reasons.every((reason) => reason === stop)).toBe(true);
  });

  it('[race-start:8] race with startLazily over one op is that op and starts it with no wait', async () => {
    const rec = recorder();
    const clock = manualClock();
    const pending = early(run(race([racer('only', WAIT_MS, 7, rec)], LAZY), {}, { clock }));
    expect(rec.bodies).toStrictEqual(['only']);
    await clock.advance(WAIT_MS);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 7 });
    expect(rec.aborted).toStrictEqual([]);
  });

  it('[race-start:9] [regression] any takes no options and startLazily of race takes only a boolean', () => {
    typeOnly(() => [
      // @ts-expect-error -- any takes no options
      any([returning(1)], { startLazily: true }),
      // @ts-expect-error -- startLazily is a boolean
      race([returning(1)], { startLazily: 'yes' }),
    ]);
    expect(any).toHaveLength(1);
  });
});

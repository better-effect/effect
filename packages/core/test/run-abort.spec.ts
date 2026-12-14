import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import type { Result } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { flush, flushAll, throwNow, untilAborted } from '../../kernel/test/support/ops.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';

const COOPERATIVE_TIMEOUT = 3000;
const TURNS = 10;

function failing(failure: unknown): Op<never, unknown, object> {
  return op<{ errors: unknown }>('run-311')(async (ctx) => {
    await Promise.resolve();
    return ctx.fail(failure);
  });
}

function throwing(thrown: unknown): Op<never, never, object> {
  return op('run-331')<never>(async () => {
    await Promise.resolve();
    return throwNow(thrown);
  });
}

function expectDefect(outcome: Result<unknown, unknown>, error: unknown): void {
  expect(outcome.kind).toBe('defect');
  expect(outcome.kind === 'defect' && Object.is(outcome.defect, error)).toBe(true);
}

describe('core/run', () => {
  const endings: readonly (readonly [string, () => Op<unknown, unknown, object>, string])[] = [
    ['with the value 1', () => op('run-595')(async () => Promise.resolve(1)), 'ok'],
    ['with fail("e")', () => failing('e'), 'failure'],
    ['by throwing new Error("d")', () => throwing(new Error('d')), 'defect'],
  ];

  for (const [label, make, kind] of endings) {
    it(`[new] the promise of run never rejects, whatever the ending: ${label}`, async () => {
      let outcome: unknown;
      const unhandled = await collectUnhandled(async () => {
        outcome = await run(make());
      });
      expect(outcome).toMatchObject({ kind });
      expect(unhandled).toStrictEqual([]);
    });
  }

  it('[new] the promise of run never rejects, whatever the ending: because the caller aborted with "a"', async () => {
    const controller = abortController();
    controller.abort('a');
    let outcome: unknown;
    const unhandled = await collectUnhandled(async () => {
      outcome = await run(
        op('run-629')(async () => Promise.resolve(1)),
        {},
        { signal: controller.signal },
      );
    });
    expect(outcome).toMatchObject({ kind: 'aborted' });
    expect(unhandled).toStrictEqual([]);
  });

  it('[B-Effect-coreconc02-13] an already aborted signal never starts the body', async () => {
    const reason = new Error('R');
    const controller = abortController();
    controller.abort(reason);
    let calls = 0;
    const target = op('target')(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const outcome = await run(target, {}, { signal: controller.signal });
    expect(outcome).toStrictEqual({ kind: 'aborted', reason });
    expect(outcome.kind === 'aborted' && Object.is(outcome.reason, reason)).toBe(true);
    expect(calls).toBe(0);
  });

  it('[B-Effect-coreconc02-13] an already aborted signal without an explicit reason gives the platform AbortError', async () => {
    const controller = abortController();
    controller.abort();
    const target = op('target')(async () => Promise.resolve(1));
    const outcome = await run(target, {}, { signal: controller.signal });
    expect(outcome.kind).toBe('aborted');
    const reason = outcome.kind === 'aborted' ? outcome.reason : undefined;
    expect(Object.is(reason, controller.signal.reason)).toBe(true);
    expect(reason).toBeInstanceOf(DOMException);
    expect(reason instanceof DOMException ? reason.name : undefined).toBe('AbortError');
  });

  it('[B-Effect-coreconc02-13] settle sees the same early abort as aborted', async () => {
    const reason = new Error('R');
    const controller = abortController();
    controller.abort(reason);
    let calls = 0;
    const target = op('target')(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const outcome = await run(settle(target), {}, { signal: controller.signal });
    expect(outcome).toStrictEqual({ kind: 'ok', value: { kind: 'aborted', reason } });
    expect(calls).toBe(0);
  });

  it(
    '[B-Effect-coreconc01-58] aborting while the body waits in an abort-aware step resolves aborted with the same reason object',
    async () => {
      const waiter = op('waiter')<never>(async ({ signal }) => untilAborted(signal));
      const waiting = op('waiting')(async (ctx) => ctx.use(waiter));
      const reason = new Error('stop');
      const controller = abortController();
      const running = run(waiting, {}, { signal: controller.signal });
      const settled = run(settle(waiting), {}, { signal: controller.signal });
      await flush();
      controller.abort(reason);
      const outcome = await running;
      expect(outcome).toStrictEqual({ kind: 'aborted', reason });
      expect(outcome.kind === 'aborted' && Object.is(outcome.reason, reason)).toBe(true);
      expect(await settled).toStrictEqual({
        kind: 'ok',
        value: { kind: 'aborted', reason },
      });
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[B-Effect-coreconc01-58] aborting while sleeping on the clock resolves aborted and leaves no timer',
    async () => {
      const clock = manualClock();
      const sleeper = op('sleeper')(async (ctx) => {
        await ctx.sleep(60_000);
        return 1;
      });
      const controller = abortController();
      const running = run(sleeper, {}, { signal: controller.signal, clock });
      await flush();
      expect(clock.pending()).toBe(1);
      controller.abort('stop');
      expect(await running).toStrictEqual({ kind: 'aborted', reason: 'stop' });
      expect(clock.pending()).toBe(0);
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[B-Effect-coreconc01-58] a body that ignores the abort keeps the run pending until the body settles',
    async () => {
      const gate = deferred<string>();
      const ignoring = op('ignoring')(async () => {
        await gate.promise;
        return 'late';
      });
      const controller = abortController();
      const running = run(ignoring, {}, { signal: controller.signal });
      const state = settledProbe(running);
      try {
        await flush();
        controller.abort('stop');
        await flushAll(TURNS);
        expect(state.isDone()).toBe(false);
      } finally {
        gate.resolve('open');
      }
      expect(await running).toStrictEqual({ kind: 'ok', value: 'late' });
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[B-Effect-coreconc01-58] a body that ignores the abort and then fails ends as a defect, the abort reason is kept as lost',
    async () => {
      const gate = deferred<string>();
      const late = new Error('late failure');
      const ignoring = op('ignoring')<string>(async () => gate.promise);
      const controller = abortController();
      const running = run(ignoring, {}, { signal: controller.signal });
      await flush();
      controller.abort('stop');
      gate.reject(late);
      const outcome = await running;
      expectDefect(outcome, late);
      expect(outcome.kind === 'defect' ? outcome.errors : undefined).toContain('stop');
    },
    COOPERATIVE_TIMEOUT,
  );
});

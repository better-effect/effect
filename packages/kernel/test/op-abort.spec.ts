import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { ok } from '../src/result.ts';
import type { Clock, RunContext } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';
import { early, flush, flushAll, settledPlain, throwNow, untilAborted } from './support/ops.ts';
import { settledProbe } from './support/unhandled.ts';
import { NONE, NotFound } from './support/op-fixtures.ts';

function abortable(): AbortController {
  return new AbortController();
}

describe('core/op', () => {
  it('[B-Effect-coreconc02-01] use checks the signal first', async () => {
    const reason = { why: 'R' };
    const controller = abortable();
    const gate = deferred<undefined>();
    let calls = 0;
    const sub = op('sub')(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const main = op('main')(async (ctx) => {
      await gate.promise;
      return ctx.use(sub);
    });
    const running = main(NONE, { signal: controller.signal });
    const outcome = settledPlain(main, { signal: controller.signal });
    controller.abort(reason);
    gate.resolve(undefined);
    await expect(running).rejects.toBe(reason);
    expect((await outcome).kind).toBe('aborted');
    expect(calls).toBe(0);
  });

  it('[S-core-08] sleep after abort rejects at once with the reason', async () => {
    const reason = { why: 'R' };
    const controller = abortable();
    const clock = manualClock();
    const gate = deferred<undefined>();
    const main = op('main')(async (ctx) => {
      await gate.promise;
      await ctx.sleep(1000);
      return 1;
    });
    const running = main(NONE, { signal: controller.signal, clock });
    controller.abort(reason);
    gate.resolve(undefined);
    await expect(running).rejects.toBe(reason);
    expect(clock.pending()).toBe(0);
  });

  it('[B-TestClock-coreconc05-06] cleanup can still wait on the clock after an abort', async () => {
    const log: string[] = [];
    const reason = 'halt';
    const controller = abortable();
    const clock = manualClock();
    const main = op('main')(async (ctx) => {
      try {
        await ctx.sleep(1_000_000);
        return 1;
      } finally {
        log.push('cleanup started');
        await ctx.sleep(1000, { signal: null });
        log.push('cleanup finished');
      }
    });
    const ctx: RunContext = { signal: controller.signal, clock };
    const running = settledPlain(main, ctx);
    const state = settledProbe(running);
    await flush();
    controller.abort(reason);
    await flush();
    expect(log).toStrictEqual(['cleanup started']);
    expect(state.isDone()).toBe(false);
    await clock.advance(1000);
    expect(log).toStrictEqual(['cleanup started', 'cleanup finished']);
    expect(await running).toStrictEqual({ kind: 'aborted', reason });
  });

  it('[B-TestClock-coreconc05-06] a plain sleep in cleanup rejects at once after the abort', async () => {
    const log: string[] = [];
    const reason = 'halt';
    const controller = abortable();
    const clock = manualClock();
    const main = op('main')(async (ctx) => {
      try {
        await ctx.sleep(1_000_000);
        return 1;
      } finally {
        log.push('cleanup started');
        await ctx.sleep(1000);
        log.push('cleanup finished');
      }
    });
    const running = settledPlain(main, { signal: controller.signal, clock });
    await flush();
    controller.abort(reason);
    expect(await running).toStrictEqual({ kind: 'aborted', reason });
    expect(log).toStrictEqual(['cleanup started']);
    expect(clock.pending()).toBe(0);
  });

  it('[B-Effect-coreconc02-10] a body that aborts itself and returns without waiting keeps its value', async () => {
    const controller = abortable();
    const main = op('main')(async () => {
      controller.abort();
      return Promise.resolve(42);
    });
    expect(await settledPlain(main, { signal: controller.signal })).toStrictEqual({
      kind: 'ok',
      value: 42,
    });
  });

  it('[B-Effect-coreconc02-10] an abort-aware step after the abort ends the run as aborted', async () => {
    const log: string[] = [];
    const controller = abortable();
    const clock = manualClock();
    const main = op('main')(async (ctx) => {
      controller.abort('stop');
      await ctx.sleep(10);
      log.push('after sleep');
      return 1;
    });
    const outcome = await settledPlain(main, {
      signal: controller.signal,
      clock,
    });
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(log).toStrictEqual([]);
  });

  async function withGate(
    body: (gate: ReturnType<typeof deferred<undefined>>) => Promise<void>,
  ): Promise<void> {
    const gate = deferred<undefined>();
    try {
      await body(gate);
    } finally {
      gate.resolve(undefined);
    }
  }

  const TURNS = 10;
  const turns = async (): Promise<void> => {
    await flushAll(TURNS);
  };

  it('[new] a body awaiting a promise that ignores the signal keeps the op pending after the abort', async () => {
    await withGate(async (gate) => {
      let finished = false;
      const main = op('main')(async () => {
        await gate.promise;
        finished = true;
        return 'released';
      });
      const controller = abortable();
      const running = main(NONE, { signal: controller.signal });
      const state = settledProbe(running);
      await flush();
      controller.abort('stop');
      await turns();
      expect(state.isDone()).toBe(false);
      expect(finished).toBe(false);
      gate.resolve(undefined);
      expect(await running).toStrictEqual(ok('released'));
    });
  }, 5000);

  it('[new] the same body released with a rejection ends as a defect with the abort reason kept', async () => {
    await withGate(async (gate) => {
      const lateFailure = new Error('late failure');
      const callController = abortable();
      const settleController = abortable();
      const rejecting = op('rejecting')(async () => {
        await gate.promise;
        return throwNow(lateFailure);
      });
      const calling = early(rejecting(NONE, { signal: callController.signal }));
      const settling = settledPlain(rejecting, {
        signal: settleController.signal,
      });
      await flush();
      callController.abort('stop');
      settleController.abort('stop');
      gate.reject(lateFailure);
      await expect(calling).rejects.toBe(lateFailure);
      expect(await settling).toStrictEqual({
        kind: 'defect',
        defect: lateFailure,
        errors: ['stop'],
      });
    });
  }, 5000);

  it('[new] settle of an ignoring body stays pending and then reports the body ending', async () => {
    await withGate(async (gate) => {
      const main = op('main')(async () => {
        await gate.promise;
        return 'released';
      });
      const controller = abortable();
      const settling = settledPlain(main, { signal: controller.signal });
      const state = settledProbe(settling);
      await flush();
      controller.abort('stop');
      await turns();
      expect(state.isDone()).toBe(false);
      gate.resolve(undefined);
      const outcome = await settling;
      expect(outcome).toStrictEqual({ kind: 'ok', value: 'released' });
      expect(outcome.kind).not.toBe('aborted');
    });
  }, 5000);

  it('[new] the op ends only after the cleanup of its body, even when that cleanup ignores the signal', async () => {
    await withGate(async (gate) => {
      const log: string[] = [];
      const main = op('main')(async (ctx) => {
        try {
          await untilAborted(ctx.signal);
        } finally {
          log.push('cleanup started');
          await gate.promise;
          log.push('cleanup done');
        }
      });
      const controller = abortable();
      const settling = settledPlain(main, { signal: controller.signal });
      const state = settledProbe(settling);
      await flush();
      controller.abort('halt');
      await turns();
      expect(log).toStrictEqual(['cleanup started']);
      expect(state.isDone()).toBe(false);
      gate.resolve(undefined);
      const outcome = await settling;
      expect(log).toStrictEqual(['cleanup started', 'cleanup done']);
      expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    });
  }, 5000);

  it('[new] after an ignored abort, the next abort-aware step still rejects with the reason', async () => {
    await withGate(async (gate) => {
      let subCalls = 0;
      const sub = op('sub')(async () => {
        subCalls += 1;
        return Promise.resolve(1);
      });
      const main = op('main')(async (ctx) => {
        await gate.promise;
        const attempt = ctx.use(sub);
        await expect(attempt).rejects.toBe('stop');
        return attempt;
      });
      const controller = abortable();
      const settling = settledPlain(main, { signal: controller.signal });
      await flush();
      controller.abort('stop');
      gate.resolve(undefined);
      expect(await settling).toStrictEqual({ kind: 'aborted', reason: 'stop' });
      expect(subCalls).toBe(0);
    });
  }, 5000);

  it('[new] a body that fails with a typed failure after the abort ends as that failure with the reason in errors', async () => {
    await withGate(async (gate) => {
      const notFound = new NotFound({ id: '1' });
      const main = op<{ errors: NotFound }>('main')(async (ctx) => {
        await gate.promise;
        return ctx.fail(notFound);
      });
      const controller = abortable();
      const settling = settledPlain(main, { signal: controller.signal });
      await flush();
      controller.abort('halt');
      await flush();
      gate.resolve(undefined);
      const outcome = await settling;
      expect(outcome).toStrictEqual({ kind: 'failure', error: notFound, errors: ['halt'] });
      expect(outcome.kind === 'failure' && outcome.error === notFound).toBe(true);
    });
  }, 5000);

  it("[new] sleep hands the clock an options object with the run's signal", async () => {
    const calls: { ms: number; options: unknown }[] = [];
    const clock: Clock = {
      now: () => 0,
      async sleep(ms, options) {
        calls.push({ ms, options });
        await Promise.resolve();
      },
    };
    const controller = abortable();
    const main = op('main')(async (ctx) => {
      await ctx.sleep(75);
      return 1;
    });
    expect(await main(NONE, { clock, signal: controller.signal })).toStrictEqual(ok(1));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.ms).toBe(75);
    const options = calls[0]?.options;
    expect(typeof options).toBe('object');
    expect(options !== null && typeof options === 'object' && 'signal' in options).toBe(true);
    expect(Reflect.get(Object(options), 'signal')).toBe(controller.signal);
  });

  it('[new] the op schedules no timer of its own on abort and leaves no listener behind', async () => {
    const timeouts = (): number =>
      process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
    const realSetTimeout = globalThis.setTimeout;
    let aborted = false;
    let timersAfterAbort = 0;
    globalThis.setTimeout = Object.assign((...args: Parameters<typeof setTimeout>) => {
      if (aborted) timersAfterAbort += 1;
      return realSetTimeout(...args);
    }, realSetTimeout);
    try {
      const before = timeouts();
      const controller = abortable();
      const main = op('main')(async (ctx) => untilAborted(ctx.signal));
      const settling = settledPlain(main, { signal: controller.signal });
      await flush();
      aborted = true;
      controller.abort('halt');
      expect(await settling).toStrictEqual({ kind: 'aborted', reason: 'halt' });
      expect(timersAfterAbort).toBe(0);
      expect(timeouts()).toBe(before);
      expect(abortListenerCount(controller.signal)).toBe(0);
    } finally {
      globalThis.setTimeout = realSetTimeout;
    }
  }, 5000);

  it('[new] an op whose body never touches its signal pays no abort bookkeeping', async () => {
    const controller = abortable();
    const main = op('main')(async () => Promise.resolve(5));
    expect(await main(NONE, { signal: controller.signal })).toStrictEqual(ok(5));
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[S-core-09] ten thousand sequential waits leave no abort listeners', async () => {
    const warnings: unknown[] = [];
    const onWarning = (warning: unknown): void => {
      warnings.push(warning);
    };
    process.on('warning', onWarning);
    try {
      const controller = abortable();
      const clock = manualClock();
      const trivial = op('trivial')(async () => Promise.resolve(0));
      const main = op('main')(async (ctx) => {
        for (let i = 0; i < 10_000; i += 1) {
          await ctx.sleep(0);
          await ctx.use(trivial);
        }
        return 'done';
      });
      const running = main(NONE, { signal: controller.signal, clock });
      const state = settledProbe(running);
      while (!state.isDone()) {
        await clock.advance(0);
      }
      expect(await running).toStrictEqual(ok('done'));
      expect(abortListenerCount(controller.signal)).toBe(0);
      await flush();
      expect(warnings).toStrictEqual([]);
    } finally {
      process.off('warning', onWarning);
    }
  }, 60_000);
});

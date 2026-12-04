import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { recover } from '../src/recover.ts';
import { run } from '../../kernel/src/run.ts';
import { shield } from '../src/shield.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { orElse } from '../src/transform.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import type { Deferred } from '../../kernel/test/support/deferred.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  defectOf,
  early,
  failing,
  flushAll,
  keysOf,
  reasonOf,
  returning,
  settledPlain,
  spy,
  suppressedOf,
  throwNow,
  throwing,
} from '../../kernel/test/support/ops.ts';

// ---------------------------------------------------------------- fixtures

class Rejected extends NamedError('Rejected')<{ why: string }> {}

/** Logs 'critical start', waits at the gate, logs 'critical end', returns 'done'. */
function critical(gate: Deferred<undefined>, log: string[]): Op<string> {
  return op('shield-196')(async () => {
    log.push('critical start');
    await gate.promise;
    log.push('critical end');
    return 'done';
  });
}

/** Waits at the gate, then fails with the given error. */
function failingAfterGate<E>(gate: Deferred<undefined>, error: E): Op<never, E> {
  return op<{ errors: E }>('shield-206')(async (ctx) => {
    await gate.promise;
    return ctx.fail(error);
  });
}

/** Watches whether a promise has settled yet, without changing how it settles. */
function watch<T>(pending: Promise<T>): { readonly isDone: () => boolean } {
  let done = false;
  void pending.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  return { isDone: () => done };
}

/** The outer body of the main scenario: shielded step, then an abort-aware step, logging the abort. */
function outerBody(gate: Deferred<undefined>, log: string[], afterShield: boolean): Op<string> {
  return op('shield-228')(async (ctx) => {
    try {
      const value = await ctx.use(shield(critical(gate, log)));
      await ctx.sleep(10);
      if (afterShield) {
        log.push('after shield');
      }
      return value;
    } catch (thrown) {
      log.push('aborted');
      throw thrown;
    }
  });
}

/** Starts the settle of an op under a controller and clock, and waits until it has started. */
async function startSettled<A, E>(target: Op<A, E>, controller: AbortController) {
  const clock = manualClock();
  const pending = early(settledPlain(target, { signal: controller.signal, clock }));
  await flushAll();
  return { pending, clock, watcher: watch(pending) };
}

describe('core/shield', () => {
  // ------------------------------------------------------------------ valid: transparent without abort

  const failureX = new Error('x-source');
  const transparentRows: ReadonlyArray<{
    readonly name: string;
    readonly source: () => Op<unknown, string>;
    readonly expected: Result<unknown, string>;
  }> = [
    {
      name: 'returns 7',
      source: () => returning(7),
      expected: { kind: 'ok', value: 7 },
    },
    {
      name: "fails with 'bad'",
      source: () => failing('bad'),
      expected: { kind: 'failure', error: 'bad' },
    },
    {
      name: 'throws the Error X',
      source: () => throwing(failureX),
      expected: { kind: 'defect', defect: failureX },
    },
  ];
  for (const row of transparentRows) {
    it(`[B-Effect-coreconc01-55] with no abort a shielded op behaves like the op itself: ${row.name}`, async () => {
      const shielded = await settledPlain(shield(row.source()));
      const plain = await settledPlain(row.source());
      expect(shielded).toEqual(row.expected);
      expect(shielded).toEqual(plain);
      if (row.expected.kind === 'defect') {
        expect(defectOf(shielded)).toBe(failureX);
      }
      expect(keysOf(shielded)).toEqual(keysOf(row.expected));
    });
  }

  it('[B-Effect-coreconc01-55] inside the shield the signal never aborts', async () => {
    const gate = deferred<undefined>();
    const seen: { before?: boolean; after?: boolean; signal?: AbortSignal } = {};
    const inner = op('inner')(async ({ signal }) => {
      seen.signal = signal;
      seen.before = signal.aborted;
      await gate.promise;
      seen.after = signal.aborted;
      return 1;
    });
    const controller = new AbortController();
    const { pending } = await startSettled(shield(inner), controller);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
    expect(seen.before).toBe(false);
    expect(seen.after).toBe(false);
    expect(seen.signal).toBeInstanceOf(AbortSignal);
    expect(seen.signal).not.toBe(controller.signal);
  });

  it('[B-Effect-coreconc01-55] deps and clock pass through the shield', async () => {
    const clock = manualClock(500);
    const reader = op<{ deps: { tag: string } }>('reader')((ctx) =>
      Promise.resolve([ctx.deps.tag, ctx.now()] as const),
    );
    const result = await run(shield(reader), { tag: 'T' }, { clock });
    expect(result).toEqual({ kind: 'ok', value: ['T', 500] });
  });

  // ------------------------------------------------------------------ abort while running

  it('[B-Effect-coreconc02-12] the shielded op runs to completion, the caller then ends aborted with the reason', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const controller = new AbortController();
    const { pending, watcher } = await startSettled(outerBody(gate, log, false), controller);
    expect(log).toEqual(['critical start']);
    log.push('abort requested');
    controller.abort(123);
    await flushAll();
    expect(watcher.isDone()).toBe(false);
    gate.resolve(undefined);
    const outcome = await pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
    expect(log).toEqual(['critical start', 'abort requested', 'critical end', 'aborted']);
  });

  it('[B-Effect-coreconc02-12] the step after the shield never runs', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const controller = new AbortController();
    const { pending } = await startSettled(outerBody(gate, log, true), controller);
    expect(log).toEqual(['critical start']);
    controller.abort(123);
    gate.resolve(undefined);
    const outcome = await pending;
    expect(reasonOf(outcome)).toBe(123);
    expect(log).toContain('critical end');
    expect(log).not.toContain('after shield');
  });

  it('[B-Effect-coreconc02-12] the shielded value is dropped', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const controller = new AbortController();
    const clock = manualClock();
    const pending = early(
      run(shield(critical(gate, log)), {}, { signal: controller.signal, clock }),
    );
    await flushAll();
    expect(log).toEqual(['critical start']);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await pending;
    expect(outcome.kind).toBe('aborted');
    expect(outcome.kind === 'aborted' ? outcome.reason : undefined).toBe(123);
    expect(log).toEqual(['critical start', 'critical end']);
  });

  it('[B-Effect-coreconc01-55] a typed failure of the shielded op is dropped as well', async () => {
    const gate = deferred<undefined>();
    const controller = new AbortController();
    const { pending } = await startSettled(shield(failingAfterGate(gate, 'bad')), controller);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
    expect(outcome.kind).not.toBe('failure');
  });

  it('[B-Effect-coreconc01-55] recovery placed outside the shield does not run', async () => {
    const gate = deferred<undefined>();
    const handler = spy((e: string) => `recovered ${typeof e}`);
    const controller = new AbortController();
    const outerOrElse = orElse(shield(failingAfterGate(gate, 'bad')), handler.fn);
    const first = await startSettled(outerOrElse, controller);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await first.pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
    expect(handler.calls).toEqual([]);

    const tagGate = deferred<undefined>();
    const tagHandler = spy((e: Rejected) => `recovered ${typeof e}`);
    const tagController = new AbortController();
    const shieldedTagged: Op<never, Rejected> = shield(
      failingAfterGate(tagGate, new Rejected({ why: 'no' })),
    );
    const tagged = recover(shieldedTagged, {
      Rejected: tagHandler.fn,
    });
    const second = await startSettled(tagged, tagController);
    tagController.abort(123);
    await flushAll();
    tagGate.resolve(undefined);
    expect(await second.pending).toEqual({ kind: 'aborted', reason: 123 });
    expect(tagHandler.calls).toEqual([]);
  });

  it('[B-Effect-coreconc01-55] recovery inside the shield still runs while the abort is pending', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const inner = orElse(failingAfterGate(gate, 'bad'), (e: string) => {
      log.push(`recovered ${e}`);
      return 'ok-value';
    });
    const controller = new AbortController();
    const { pending } = await startSettled(shield(inner), controller);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await pending;
    expect(log).toEqual(['recovered bad']);
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
  });

  it('[B-Effect-coreconc01-55] later steps inside the shield run, including awaiting the clock', async () => {
    const log: string[] = [];
    const inner = op('inner')(async (ctx) => {
      log.push('one');
      await ctx.sleep(50);
      log.push('two');
      return 'v';
    });
    const controller = new AbortController();
    const { pending, clock } = await startSettled(shield(inner), controller);
    expect(log).toEqual(['one']);
    controller.abort('halt');
    await clock.advance(50);
    const outcome = await pending;
    expect(log).toEqual(['one', 'two']);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-Effect-coreconc01-55] BP-06 no time bound in 1.0', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const controller = new AbortController();
    const { pending, clock, watcher } = await startSettled(shield(critical(gate, log)), controller);
    expect(log).toEqual(['critical start']);
    controller.abort(123);
    await clock.advance(10 * 60 * 1000);
    expect(watcher.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({ kind: 'aborted', reason: 123 });
  });

  // ------------------------------------------------------------------ exceptional

  it('[B-Effect-coreconc01-55] a defect inside the shield wins over the abort', async () => {
    const gate = deferred<undefined>();
    const boom = new Error('boom-in-shield');
    const inner = op('inner')<never>(async () => {
      await gate.promise;
      return throwNow(boom);
    });
    const controller = new AbortController();
    const { pending } = await startSettled(shield(inner), controller);
    controller.abort(123);
    await flushAll();
    gate.resolve(undefined);
    const outcome = await pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(boom);
    expect(suppressedOf(outcome)).toEqual([123]);
  });

  it('[B-Effect-coreconc01-55] a throwing cleanup inside the shield is a defect even without a pending abort', async () => {
    const cleanupError = new Error('cleanup-failed');
    const inner = op('inner')(async () => {
      try {
        return await Promise.resolve('v');
      } finally {
        throwNow(cleanupError);
      }
    });
    const outcome = await settledPlain(shield(inner));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
  });

  it('[B-Effect-coreconc01-55] the caller is already aborted on entry', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const controller = new AbortController();
    controller.abort('early');
    const outcome = await settledPlain(shield(critical(gate, log)), {
      signal: controller.signal,
    });
    expect(outcome).toEqual({ kind: 'aborted', reason: 'early' });
    expect(log).toEqual([]);
  });

  it('[B-Effect-coreconc02-12] abort after the shielded op finished is handled by the next abort-aware step, not by the shield', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const body = op('body')(async (ctx) => {
      const value = await ctx.use(shield(critical(gate, log)));
      log.push(`value ${value}`);
      await ctx.sleep(10);
      log.push('step done');
      return value;
    });
    const controller = new AbortController();
    const { pending } = await startSettled(body, controller);
    gate.resolve(undefined);
    await flushAll();
    expect(log).toEqual(['critical start', 'critical end', 'value done']);
    controller.abort(123);
    const outcome = await pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 123 });
    expect(log).not.toContain('step done');
  });

  it('[B-Effect-coreconc01-55] no listener is left on the caller signal afterwards', async () => {
    const warnings: string[] = [];
    const onWarning = (warning: Error): void => {
      warnings.push(warning.name);
    };
    process.on('warning', onWarning);
    try {
      const longLived = new AbortController();
      const before = abortListenerCount(longLived.signal);
      const gate = deferred<undefined>();
      gate.resolve(undefined);
      const first = await settledPlain(shield(critical(gate, [])), {
        signal: longLived.signal,
      });
      expect(first).toEqual({ kind: 'ok', value: 'done' });
      expect(abortListenerCount(longLived.signal)).toBe(before);

      const abortedRun = new AbortController();
      const gate2 = deferred<undefined>();
      const log: string[] = [];
      const { pending } = await startSettled(shield(critical(gate2, log)), abortedRun);
      abortedRun.abort(5);
      gate2.resolve(undefined);
      expect(await pending).toEqual({ kind: 'aborted', reason: 5 });
      expect(abortListenerCount(abortedRun.signal)).toBe(0);

      for (let i = 0; i < 1000; i += 1) {
        const outcome = await settledPlain(shield(returning(i)), {
          signal: longLived.signal,
        });
        expect(outcome).toEqual({ kind: 'ok', value: i });
      }
      expect(abortListenerCount(longLived.signal)).toBe(before);
      await flushAll();
      expect(warnings.filter((name) => name === 'MaxListenersExceededWarning')).toEqual([]);
    } finally {
      process.off('warning', onWarning);
    }
  });

  it('[B-Effect-coreconc02-12] shield is reusable and building it runs nothing', async () => {
    const log: string[] = [];
    const gates = [deferred<undefined>(), deferred<undefined>()];
    let next = 0;
    const source = op('source')(async () => {
      const gate = gates[next] ?? deferred<undefined>();
      next += 1;
      log.push('critical start');
      await gate.promise;
      log.push('critical end');
      return 'done';
    });
    const shielded = shield(source);
    expect(log).toEqual([]);

    const controller = new AbortController();
    const first = await startSettled(shielded, controller);
    controller.abort(9);
    gates[0]?.resolve(undefined);
    expect(await first.pending).toEqual({ kind: 'aborted', reason: 9 });
    expect(log).toEqual(['critical start', 'critical end']);

    const secondRun = early(settledPlain(shielded));
    gates[1]?.resolve(undefined);
    expect(await secondRun).toEqual({ kind: 'ok', value: 'done' });
    expect(log).toEqual(['critical start', 'critical end', 'critical start', 'critical end']);
  });
});

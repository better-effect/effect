import { describe, expect, it } from '@rstest/core';
import { all } from '../src/all.ts';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { err, ok } from '../../kernel/src/result.ts';
import type { Result } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import type { Op, RunContext } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { expectType, typeOnly } from '../../kernel/test/support/expect-type.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { flush, flushAll, throwNow, untilAborted } from '../../kernel/test/support/ops.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';

class NotFound extends NamedError('NotFound')<{
  message: string;
  id: string;
}> {}

const COOPERATIVE_TIMEOUT = 3000;
const TURNS = 10;

function failing(failure: unknown): Op<never, unknown, object> {
  return op<{ errors: unknown }>('run-311')(async (ctx) => {
    await Promise.resolve();
    return ctx.fail(failure);
  });
}

function lookup(failure: NotFound): Result<number, NotFound> {
  return err(failure);
}

function brokenResource(error: unknown): AsyncDisposable & { touch: () => void } {
  return {
    [Symbol.asyncDispose]: async (): Promise<void> => {
      const rejected = deferred<undefined>();
      rejected.reject(error);
      return rejected.promise;
    },
    touch: (): void => undefined,
  };
}

function throwing(thrown: unknown): Op<never, never, object> {
  return op('run-331')<never>(async () => {
    await Promise.resolve();
    return throwNow(thrown);
  });
}

function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value).toSorted() : [];
}

function expectDefect(outcome: Result<unknown, unknown>, error: unknown): void {
  expect(outcome.kind).toBe('defect');
  expect(outcome.kind === 'defect' && Object.is(outcome.defect, error)).toBe(true);
}

describe('core/run', () => {
  it('[B-Effect-coreconc01-06] run resolves the value as an ok outcome', async () => {
    const one = op('one')(async () => Promise.resolve(1));
    const outcome = await run(one, {});
    expect(outcome).toStrictEqual({ kind: 'ok', value: 1 });
    expect('error' in outcome).toBe(false);
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc01-06] run drives the op call and reshapes its result', async () => {
    const seen: unknown[] = [];
    const doubled = op<{ deps: { n: number } }>('doubled')(async ({ deps }) => {
      await Promise.resolve();
      return deps.n * 2;
    });
    const spy: Op<number, never, { n: number }> = async (deps, ctx) => {
      seen.push(ctx);
      return doubled(deps, ctx);
    };
    const ctx: RunContext = {};
    const viaRun = await run(spy, { n: 4 }, ctx);
    const direct = await spy({ n: 4 }, ctx);
    expect(viaRun).toStrictEqual({ kind: 'ok', value: 8 });
    expect(direct).toStrictEqual({ kind: 'ok', value: 8 });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(ctx);
    expect(seen[1]).toBe(ctx);
  });

  it('[B-Effect-coreconc01-06] run without deps when none are required', async () => {
    let seenDeps: object | undefined;
    const bare = op('bare')(async ({ deps }) => {
      seenDeps = deps;
      return Promise.resolve('x');
    });
    expect(await run(bare)).toStrictEqual({ kind: 'ok', value: 'x' });
    expect(seenDeps).toBeDefined();
    expect(Object.keys(seenDeps ?? { sentinel: true })).toStrictEqual([]);
  });

  it('[B-Effect-coreconc01-06] extra keys in deps are accepted', async () => {
    let extra: unknown;
    const reader = op<{ deps: { a: number } }>('reader')(async ({ deps }) => {
      extra = Reflect.get(deps, 'b');
      return Promise.resolve(deps.a);
    });
    const given = { a: 1, b: 'extra' };
    expect(await run(reader, given)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(extra).toBe('extra');
  });

  it('[B-Effect-coreconc01-06] a hand-written function is run like any op', async () => {
    const fn: Op<number, never, { v: number }> = async (deps) => Promise.resolve(ok(deps.v + 1));
    expect(await run(fn, { v: 1 })).toStrictEqual({ kind: 'ok', value: 2 });
  });

  it('[B-Effect-coreconc01-06] a typed failure resolves as a failure outcome with the very error object', async () => {
    const failure = new NotFound({ message: 'nope', id: '1' });
    const failed = op<{ errors: NotFound }>('failed')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(failure);
    });
    const outcome = await run(failed);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && Object.is(outcome.error, failure)).toBe(true);
    expect(keysOf(outcome)).toStrictEqual(['error', 'kind']);
  });

  const failureRows: readonly (readonly [string, unknown])[] = [
    ['"text"', 'text'],
    ['0', 0],
    ['undefined', undefined],
    ['{ code: 1 }', { code: 1 }],
  ];

  for (const [label, failure] of failureRows) {
    it(`[B-Effect-coreconc01-06] any value can be the failure: ${label}`, async () => {
      const outcome = await run(failing(failure));
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && Object.is(outcome.error, failure)).toBe(true);
    });
  }

  it('[B-Result-coreother04-04] a typed failure is never wrapped, there is no OpFailure', async () => {
    const failure = new NotFound({ message: 'no such user', id: '7' });
    const failed = op<{ errors: NotFound }>('failed')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(failure);
    });
    const outcome = await run(failed);
    expect(outcome).toStrictEqual({ kind: 'failure', error: failure });
    if (outcome.kind === 'failure') {
      expect(Object.is(outcome.error, failure)).toBe(true);
      expect(outcome.error.name).toBe('NotFound');
      expect(outcome.error.message).toBe('no such user');
    } else {
      expect.unreachable('expected a failure outcome');
    }
  });

  it('[B-Result-coreother04-04] a Result unwrapped by hand throws whatever the caller throws', async () => {
    const failure = new NotFound({ message: 'x', id: '1' });
    const looked = lookup(failure);
    const unwrapping = op('unwrapping')(async () => {
      await Promise.resolve();
      if (looked.kind === 'failure') return throwNow(looked.error);
      return 1;
    });
    expectDefect(await run(unwrapping), failure);
  });

  it('[B-Result-coreother04-04] settle at the edge reports the same four kinds as run', async () => {
    const failure = new NotFound({ message: 'absent', id: '3' });
    const failed = op<{ errors: NotFound }>('failed')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(failure);
    });
    const outcome = await run(settle(failed), {});
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: { kind: 'failure', error: failure },
    });
    const inner = outcome.kind === 'ok' ? outcome.value : undefined;
    expect(inner?.kind === 'failure' && Object.is(inner.error, failure)).toBe(true);
  });

  it('[B-Result-coreother04-04] a validation failure of another unit surfaces as the error of the failure outcome', async () => {
    class ParseProblem extends NamedError('ParseProblem')<{
      message: string;
      path: string;
    }> {}
    const problem = new ParseProblem({ message: 'bad field', path: 'a.b' });
    const outcome = await run(failing(problem));
    expect(outcome).toStrictEqual({ kind: 'failure', error: problem });
    expect(outcome.kind === 'failure' && Object.is(outcome.error, problem)).toBe(true);
  });

  it('[B-Effect-coreconc01-06] a thrown Error resolves as a defect with the same object and its original stack', async () => {
    const boom = new Error('boom');
    const stackAtCreation = boom.stack;
    const crashing = op('crashing')<never>(async () => {
      await Promise.resolve();
      return throwNow(boom);
    });
    const outcome = await run(crashing);
    expectDefect(outcome, boom);
    expect(
      outcome.kind === 'defect' && outcome.defect instanceof Error ? outcome.defect.stack : '',
    ).toBe(stackAtCreation);
    expect(keysOf(outcome)).toStrictEqual(['defect', 'kind']);
  });

  const thrownRows: readonly (readonly [string, () => unknown])[] = [
    ['the object { message: "boom" }', () => ({ message: 'boom' })],
    ['the string "late"', () => 'late'],
    ['undefined', () => undefined],
    ['null', () => null],
    ['0', () => 0],
    ['a frozen plain object', () => Object.freeze({ frozen: true })],
  ];

  for (const [label, make] of thrownRows) {
    it(`[B-Effect-coreconc01-06] a thrown value that is not an Error is kept as it is: ${label}`, async () => {
      const thrown = make();
      expectDefect(await run(throwing(thrown)), thrown);
    });
  }

  it('[B-Effect-coreconc01-06] a hand-written op that throws synchronously still resolves a defect', async () => {
    const boom = new Error('sync');
    const fn: Op<never, never, object> = () => throwNow(boom);
    const returned = run(fn);
    expect(returned).toBeInstanceOf(Promise);
    expectDefect(await returned, boom);
  });

  it('[B-Effect-coreconc01-06] a hand-written op that returns a rejected promise resolves a defect', async () => {
    const rejected = { code: 'rejected' };
    const fn: Op<never, never, object> = async () => {
      const refused = deferred<never>();
      refused.reject(rejected);
      return refused.promise;
    };
    expectDefect(await run(fn), rejected);
  });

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

  it('[B-Effect-coreconc01-58] the signal given to run is handed to the body unchanged', async () => {
    const echo = op('echo')(async ({ signal }) => Promise.resolve(signal));
    const controller = abortController();
    const outcome = await run(echo, {}, { signal: controller.signal });
    expect(outcome.kind).toBe('ok');
    expect(outcome.kind === 'ok' ? outcome.value : undefined).toBe(controller.signal);
  });

  it(
    '[B-Effect-coreconc01-58] finishing a run removes the listeners it added',
    async () => {
      const clock = manualClock();
      const brief = op('brief')(async (ctx) => {
        await ctx.sleep(10);
        return 'done';
      });
      const okController = abortController();
      const running = run(brief, {}, { signal: okController.signal, clock });
      await flush();
      await clock.advance(10);
      expect(await running).toStrictEqual({ kind: 'ok', value: 'done' });
      expect(abortListenerCount(okController.signal)).toBe(0);

      const failController = abortController();
      const failed = op<{ errors: string }>('failed')(async (ctx) => {
        await ctx.sleep(10);
        return ctx.fail('e');
      });
      const failedRun = run(failed, {}, { signal: failController.signal, clock });
      await flush();
      await clock.advance(10);
      expect((await failedRun).kind).toBe('failure');
      expect(abortListenerCount(failController.signal)).toBe(0);

      const defectController = abortController();
      const crashing = op('crashing')<never>(async (ctx) => {
        await ctx.sleep(10);
        return throwNow(new Error('d'));
      });
      const defectRun = run(crashing, {}, { signal: defectController.signal, clock });
      await flush();
      await clock.advance(10);
      expect((await defectRun).kind).toBe('defect');
      expect(abortListenerCount(defectController.signal)).toBe(0);

      const abortedController = abortController();
      const sleeper = op('sleeper')(async (ctx) => {
        await ctx.sleep(60_000);
        return 1;
      });
      const abortedRun = run(sleeper, {}, { signal: abortedController.signal, clock });
      await flush();
      abortedController.abort('a');
      expect((await abortedRun).kind).toBe('aborted');
      expect(abortListenerCount(abortedController.signal)).toBe(0);
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[B-scope-misc02-02] a cleanup that throws while the run is being aborted resolves a defect with that error',
    async () => {
      const cleanupError = new Error('cleanup-broke');
      const holding = op('holding')<never>(async ({ signal }) => {
        await using guard = brokenResource(cleanupError);
        guard.touch();
        return await untilAborted(signal);
      });
      const controller = abortController();
      const unhandled = await collectUnhandled(async () => {
        const running = run(holding, {}, { signal: controller.signal });
        await flush();
        controller.abort('halt');
        const outcome = await running;
        expectDefect(outcome, cleanupError);
        expect(outcome.kind === 'defect' ? outcome.errors : undefined).toContain('halt');
      });
      expect(unhandled).toStrictEqual([]);
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[new] defect beats failure beats abort, the others are kept in errors',
    async () => {
      const bug = new Error('bug');
      const clock = manualClock();
      const childA = op<{ errors: string }>('childA')(async (ctx) => {
        await ctx.sleep(10, { signal: null });
        return ctx.fail('f');
      });
      const childB = op('childB')<never>(async (ctx) => {
        await ctx.sleep(20, { signal: null });
        return throwNow(bug);
      });
      const childC = op('childC')<never>(async ({ signal }) => untilAborted(signal));

      async function runWith(
        children: readonly Op<unknown, unknown, object>[],
        abortAt: number | undefined,
      ) {
        const controller = abortController();
        const local = manualClock();
        const running = run(all(children), {}, { signal: controller.signal, clock: local });
        await flush();
        if (abortAt !== undefined) {
          await local.advance(abortAt);
          controller.abort('halt');
        }
        await local.advance(20);
        return running;
      }

      const full = await runWith([childA, childB, childC], 5);
      expectDefect(full, bug);
      const lost = full.kind === 'defect' ? (full.errors ?? []) : [];
      expect(lost).toHaveLength(2);
      expect(new Set(lost)).toStrictEqual(new Set(['f', 'halt']));

      const noThrow = await runWith([childA, childC], 5);
      expect(noThrow.kind).toBe('failure');
      expect(noThrow.kind === 'failure' ? noThrow.error : undefined).toBe('f');
      expect(noThrow.kind === 'failure' ? noThrow.errors : undefined).toStrictEqual(['halt']);

      const onlyAbort = await runWith([childC], 5);
      expect(onlyAbort).toStrictEqual({ kind: 'aborted', reason: 'halt' });
      expect('errors' in onlyAbort).toBe(false);
      expect(clock.pending()).toBe(0);
    },
    COOPERATIVE_TIMEOUT,
  );

  it('[new] the outcome is flat, there is no cause tree', async () => {
    const cleanupError = new Error('c');
    const failingWithCleanup = op<{ errors: string }>('failingWithCleanup')(async (ctx) => {
      await using guard = brokenResource(cleanupError);
      guard.touch();
      return ctx.fail('e');
    });
    const outcome = await run(failingWithCleanup);
    expect(keysOf(outcome)).toStrictEqual(['defect', 'errors', 'kind']);
    expectDefect(outcome, cleanupError);
    const lost = outcome.kind === 'defect' ? outcome.errors : undefined;
    expect(Array.isArray(lost)).toBe(true);
    expect(lost).toStrictEqual(['e']);
    expect('cause' in outcome).toBe(false);
  });

  it('[B-Result-coreother04-04] the run module exports run only', async () => {
    const runModule = await import('../../kernel/src/run.ts');
    expect(Object.keys(runModule)).toStrictEqual(['run']);
    expect('runOrThrow' in runModule).toBe(false);
    expect('OpFailure' in runModule).toBe(false);
    expect('TYPED_FAILURE_MESSAGE' in runModule).toBe(false);
  });

  it('[new] run without deps for an op that needs deps is a type error', () => {
    interface Db {
      readonly query: () => string;
    }
    const needsDb = op<{ deps: { db: Db }; errors: NotFound }>('needsDb')(async ({ deps }) =>
      Promise.resolve(deps.db.query()),
    );
    const db: Db = { query: () => 'select 1' };
    typeOnly(() => [
      // @ts-expect-error -- the deps argument is required
      run(needsDb),
      // @ts-expect-error -- "db" is missing
      run(needsDb, {}),
    ]);
    typeOnly(() => {
      expectType<Promise<Result<string, NotFound>>>()(run(needsDb, { db }));
    });
    expect(true).toBe(true);
  });

  it('[new] run without deps compiles when the empty object satisfies the deps type', () => {
    interface Logger {
      readonly log: () => void;
    }
    const noDeps = op('noDeps')(async () => Promise.resolve(1));
    const optional = op<{ deps: { log?: Logger } }>('optional')(async () => Promise.resolve(1));
    typeOnly(() => [run(noDeps), run(noDeps, {}), run(optional), run(optional, {})]);
    expect(true).toBe(true);
  });

  it('[new] a value that is not an op cannot be run', () => {
    typeOnly(() => [
      // @ts-expect-error -- a number is not an op
      run(42),
      // @ts-expect-error -- a string is not an op
      run('x'),
      // @ts-expect-error -- undefined is not an op
      run(undefined),
    ]);
    expect(true).toBe(true);
  });
});

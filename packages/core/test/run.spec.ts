/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- failures and defects may be any value */
import { describe, expect, it } from '@rstest/core';
import { all } from '../src/all.ts';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { err, ok } from '../../kernel/src/result.ts';
import type { Result } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import type { Op, RunContext } from '../../kernel/src/types.ts';
import { expectType, typeOnly } from '../../kernel/test/support/expect-type.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';

class NotFound extends NamedError('NotFound')<{
  message: string;
  id: string;
}> {}

/** Cooperative scenarios must never hang: a spec-level limit in ms. */
const COOPERATIVE_TIMEOUT = 3000;
const TURNS = 10;

/** An op that fails with the given value (typed as unknown so any failure shape can be used). */
function failing(failure: unknown): Op<never, unknown, object> {
  return op<{ errors: unknown }>('run-311')(async ({ fail }) => {
    await Promise.resolve();
    return fail(failure);
  });
}

function lookup(failure: NotFound): Result<number, NotFound> {
  return err(failure);
}

/** A resource whose disposal rejects with the given error; touch() marks it as used. */
function brokenResource(error: unknown): AsyncDisposable & { touch(): void } {
  return {
    [Symbol.asyncDispose]: (): Promise<void> => Promise.reject(error),
    touch: (): void => undefined,
  };
}

/** An op that throws the given value after one turn. */
function throwing(thrown: unknown): Op<never, never, object> {
  return op('run-331')<never>(async () => {
    await Promise.resolve();
    throw thrown;
  });
}

/** Rejects with the signal's reason once it aborts (an abort-aware wait). */
function untilAborted(signal: AbortSignal): Promise<never> {
  const waiting = deferred<never>();
  if (signal.aborted) {
    waiting.reject(signal.reason);
  } else {
    signal.addEventListener(
      'abort',
      () => {
        waiting.reject(signal.reason);
      },
      { once: true },
    );
  }
  return waiting.promise;
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

async function turns(count = TURNS): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await flush();
  }
}

/** Tracks whether a promise has settled, without handling its rejection away. */
function watch<T>(promise: Promise<T>): { readonly isSettled: () => boolean } {
  let settled = false;
  void promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  return { isSettled: () => settled };
}

/** Runs the body while recording every unhandled rejection of the process. */
async function watchUnhandled(body: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const record = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on('unhandledRejection', record);
  try {
    await body();
    await flush();
  } finally {
    process.off('unhandledRejection', record);
  }
  return seen;
}

function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value).sort() : [];
}

function expectDefect(outcome: Result<unknown, unknown>, error: unknown): void {
  expect(outcome.kind).toBe('defect');
  expect(outcome.kind === 'defect' && Object.is(outcome.defect, error)).toBe(true);
}

describe('core/run', () => {
  // ---------------------------------------------------------------- ok, failure, defect

  it('[B-Effect-coreconc01-06] run resolves the value as an ok outcome', async () => {
    const one = op('one')(async () => Promise.resolve(1));
    const outcome = await run(one, {});
    expect(outcome).toEqual({ kind: 'ok', value: 1 });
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
    expect(viaRun).toEqual({ kind: 'ok', value: 8 });
    expect(direct).toEqual({ kind: 'ok', value: 8 });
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
    expect(await run(bare)).toEqual({ kind: 'ok', value: 'x' });
    expect(seenDeps).toBeDefined();
    expect(Object.keys(seenDeps ?? { sentinel: true })).toEqual([]);
  });

  it('[B-Effect-coreconc01-06] extra keys in deps are accepted', async () => {
    let extra: unknown;
    const reader = op<{ deps: { a: number } }>('reader')(async ({ deps }) => {
      extra = Reflect.get(deps, 'b');
      return Promise.resolve(deps.a);
    });
    const given = { a: 1, b: 'extra' };
    expect(await run(reader, given)).toEqual({ kind: 'ok', value: 1 });
    expect(extra).toBe('extra');
  });

  it('[B-Effect-coreconc01-06] a hand-written function is run like any op', async () => {
    const fn: Op<number, never, { v: number }> = (deps) => Promise.resolve(ok(deps.v + 1));
    expect(await run(fn, { v: 1 })).toEqual({ kind: 'ok', value: 2 });
  });

  it('[B-Effect-coreconc01-06] a typed failure resolves as a failure outcome with the very error object', async () => {
    const failure = new NotFound({ message: 'nope', id: '1' });
    const failed = op<{ errors: NotFound }>('failed')(async ({ fail }) => {
      await Promise.resolve();
      return fail(failure);
    });
    const outcome = await run(failed);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && Object.is(outcome.error, failure)).toBe(true);
    expect(keysOf(outcome)).toEqual(['error', 'kind']);
  });

  const failureRows: readonly (readonly [string, unknown])[] = [
    ['"text"', 'text'],
    ['0', 0],
    ['undefined', undefined],
    ['{ code: 1 }', { code: 1 }],
  ];

  it.each(failureRows)(
    '[B-Effect-coreconc01-06] any value can be the failure: %s',
    async (_label, failure) => {
      const outcome = await run(failing(failure));
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && Object.is(outcome.error, failure)).toBe(true);
    },
  );

  it('[B-Result-coreother04-04] a typed failure is never wrapped, there is no OpFailure', async () => {
    const failure = new NotFound({ message: 'no such user', id: '7' });
    const failed = op<{ errors: NotFound }>('failed')(async ({ fail }) => {
      await Promise.resolve();
      return fail(failure);
    });
    const outcome = await run(failed);
    expect(outcome).toEqual({ kind: 'failure', error: failure });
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
    const r = lookup(failure);
    const unwrapping = op('unwrapping')(async () => {
      await Promise.resolve();
      if (r.kind === 'failure') throw r.error;
      return 1;
    });
    expectDefect(await run(unwrapping), failure);
  });

  it('[B-Result-coreother04-04] settle at the edge reports the same four kinds as run', async () => {
    const failure = new NotFound({ message: 'absent', id: '3' });
    const failed = op<{ errors: NotFound }>('failed')(async ({ fail }) => {
      await Promise.resolve();
      return fail(failure);
    });
    const outcome = await run(settle(failed), {});
    expect(outcome).toEqual({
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
    expect(outcome).toEqual({ kind: 'failure', error: problem });
    expect(outcome.kind === 'failure' && Object.is(outcome.error, problem)).toBe(true);
  });

  it('[B-Effect-coreconc01-06] a thrown Error resolves as a defect with the same object and its original stack', async () => {
    const boom = new Error('boom');
    const stackAtCreation = boom.stack;
    const crashing = op('crashing')<never>(async () => {
      await Promise.resolve();
      throw boom;
    });
    const outcome = await run(crashing);
    expectDefect(outcome, boom);
    expect(
      outcome.kind === 'defect' && outcome.defect instanceof Error ? outcome.defect.stack : '',
    ).toBe(stackAtCreation);
    expect(keysOf(outcome)).toEqual(['defect', 'kind']);
  });

  const thrownRows: readonly (readonly [string, () => unknown])[] = [
    ['the object { message: "boom" }', () => ({ message: 'boom' })],
    ['the string "late"', () => 'late'],
    ['undefined', () => undefined],
    ['null', () => null],
    ['0', () => 0],
    ['a frozen plain object', () => Object.freeze({ frozen: true })],
  ];

  it.each(thrownRows)(
    '[B-Effect-coreconc01-06] a thrown value that is not an Error is kept as it is: %s',
    async (_label, make) => {
      const thrown = make();
      expectDefect(await run(throwing(thrown)), thrown);
    },
  );

  it('[B-Effect-coreconc01-06] a hand-written op that throws synchronously still resolves a defect', async () => {
    const boom = new Error('sync');
    const fn: Op<never, never, object> = () => {
      throw boom;
    };
    let returned: Promise<unknown> | undefined;
    let threwSync = false;
    try {
      returned = run(fn);
    } catch {
      threwSync = true;
    }
    expect(threwSync).toBe(false);
    expect(returned).toBeInstanceOf(Promise);
    expectDefect(await run(fn), boom);
  });

  it('[B-Effect-coreconc01-06] a hand-written op that returns a rejected promise resolves a defect', async () => {
    const rejected = { code: 'rejected' };
    const fn: Op<never, never, object> = () => Promise.reject(rejected);
    expectDefect(await run(fn), rejected);
  });

  const endings: readonly (readonly [string, () => Op<unknown, unknown, object>, string])[] = [
    ['with the value 1', () => op('run-595')(async () => Promise.resolve(1)), 'ok'],
    ['with fail("e")', () => failing('e'), 'failure'],
    ['by throwing new Error("d")', () => throwing(new Error('d')), 'defect'],
  ];

  it.each(endings)(
    '[new] the promise of run never rejects, whatever the ending: %s',
    async (_label, make, kind) => {
      const seen: unknown[] = [];
      const rejections: unknown[] = [];
      const unhandled = await watchUnhandled(async () => {
        await run(make()).then(
          (value) => {
            seen.push(value);
          },
          (reason: unknown) => {
            rejections.push(reason);
          },
        );
      });
      expect(rejections).toEqual([]);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ kind });
      expect(unhandled).toEqual([]);
    },
  );

  it('[new] the promise of run never rejects, whatever the ending: because the caller aborted with "a"', async () => {
    const controller = new AbortController();
    controller.abort('a');
    const seen: unknown[] = [];
    const rejections: unknown[] = [];
    const unhandled = await watchUnhandled(async () => {
      await run(
        op('run-629')(async () => Promise.resolve(1)),
        {},
        { signal: controller.signal },
      ).then(
        (value) => {
          seen.push(value);
        },
        (reason: unknown) => {
          rejections.push(reason);
        },
      );
    });
    expect(rejections).toEqual([]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: 'aborted' });
    expect(unhandled).toEqual([]);
  });

  // ---------------------------------------------------------------- abort

  it('[B-Effect-coreconc02-13] an already aborted signal never starts the body', async () => {
    const reason = new Error('R');
    const controller = new AbortController();
    controller.abort(reason);
    let calls = 0;
    const target = op('target')(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const outcome = await run(target, {}, { signal: controller.signal });
    expect(outcome).toEqual({ kind: 'aborted', reason });
    expect(outcome.kind === 'aborted' && Object.is(outcome.reason, reason)).toBe(true);
    expect(calls).toBe(0);
  });

  it('[B-Effect-coreconc02-13] an already aborted signal without an explicit reason gives the platform AbortError', async () => {
    const controller = new AbortController();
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
    const controller = new AbortController();
    controller.abort(reason);
    let calls = 0;
    const target = op('target')(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const outcome = await run(settle(target), {}, { signal: controller.signal });
    expect(outcome).toEqual({ kind: 'ok', value: { kind: 'aborted', reason } });
    expect(calls).toBe(0);
  });

  it(
    '[B-Effect-coreconc01-58] aborting while the body waits in an abort-aware step resolves aborted with the same reason object',
    async () => {
      const waiter = op('waiter')<never>(async ({ signal }) => untilAborted(signal));
      const waiting = op('waiting')(async ({ use }) => use(waiter));
      const reason = new Error('stop');
      const controller = new AbortController();
      const running = run(waiting, {}, { signal: controller.signal });
      const settled = run(settle(waiting), {}, { signal: controller.signal });
      await flush();
      controller.abort(reason);
      const outcome = await running;
      expect(outcome).toEqual({ kind: 'aborted', reason });
      expect(outcome.kind === 'aborted' && Object.is(outcome.reason, reason)).toBe(true);
      expect(await settled).toEqual({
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
      const sleeper = op('sleeper')(async ({ sleep }) => {
        await sleep(60_000);
        return 1;
      });
      const controller = new AbortController();
      const running = run(sleeper, {}, { signal: controller.signal, clock });
      await flush();
      expect(clock.pending()).toBe(1);
      controller.abort('stop');
      expect(await running).toEqual({ kind: 'aborted', reason: 'stop' });
      expect(clock.pending()).toBe(0);
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[B-Effect-coreconc01-58] a body that ignores the abort keeps the run pending until the body settles',
    async () => {
      const gate = deferred<string>();
      const ignoring = op('ignoring')(async () => gate.promise.then(() => 'late'));
      const controller = new AbortController();
      const running = run(ignoring, {}, { signal: controller.signal });
      const state = watch(running);
      try {
        await flush();
        controller.abort('stop');
        await turns();
        expect(state.isSettled()).toBe(false);
      } finally {
        gate.resolve('open');
      }
      expect(await running).toEqual({ kind: 'ok', value: 'late' });
    },
    COOPERATIVE_TIMEOUT,
  );

  it(
    '[B-Effect-coreconc01-58] a body that ignores the abort and then fails ends as a defect, the abort reason is kept as lost',
    async () => {
      const gate = deferred<string>();
      const late = new Error('late failure');
      const ignoring = op('ignoring')<string>(async () => gate.promise);
      const controller = new AbortController();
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
    const controller = new AbortController();
    const outcome = await run(echo, {}, { signal: controller.signal });
    expect(outcome.kind).toBe('ok');
    expect(outcome.kind === 'ok' ? outcome.value : undefined).toBe(controller.signal);
  });

  it(
    '[B-Effect-coreconc01-58] finishing a run removes the listeners it added',
    async () => {
      const clock = manualClock();
      const brief = op('brief')(async ({ sleep }) => {
        await sleep(10);
        return 'done';
      });
      const okController = new AbortController();
      const running = run(brief, {}, { signal: okController.signal, clock });
      await flush();
      await clock.advance(10);
      expect(await running).toEqual({ kind: 'ok', value: 'done' });
      expect(abortListenerCount(okController.signal)).toBe(0);

      const failController = new AbortController();
      const failed = op<{ errors: string }>('failed')(async ({ sleep, fail }) => {
        await sleep(10);
        return fail('e');
      });
      const failedRun = run(failed, {}, { signal: failController.signal, clock });
      await flush();
      await clock.advance(10);
      expect((await failedRun).kind).toBe('failure');
      expect(abortListenerCount(failController.signal)).toBe(0);

      const defectController = new AbortController();
      const crashing = op('crashing')<never>(async ({ sleep }) => {
        await sleep(10);
        throw new Error('d');
      });
      const defectRun = run(crashing, {}, { signal: defectController.signal, clock });
      await flush();
      await clock.advance(10);
      expect((await defectRun).kind).toBe('defect');
      expect(abortListenerCount(defectController.signal)).toBe(0);

      const abortController = new AbortController();
      const sleeper = op('sleeper')(async ({ sleep }) => {
        await sleep(60_000);
        return 1;
      });
      const abortedRun = run(sleeper, {}, { signal: abortController.signal, clock });
      await flush();
      abortController.abort('a');
      expect((await abortedRun).kind).toBe('aborted');
      expect(abortListenerCount(abortController.signal)).toBe(0);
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
      const controller = new AbortController();
      const unhandled = await watchUnhandled(async () => {
        const running = run(holding, {}, { signal: controller.signal });
        await flush();
        controller.abort('halt');
        const outcome = await running;
        expectDefect(outcome, cleanupError);
        expect(outcome.kind === 'defect' ? outcome.errors : undefined).toContain('halt');
      });
      expect(unhandled).toEqual([]);
    },
    COOPERATIVE_TIMEOUT,
  );

  // ---------------------------------------------------------------- precedence and errors

  it(
    '[new] defect beats failure beats abort, the others are kept in errors',
    async () => {
      const bug = new Error('bug');
      const clock = manualClock();
      // A and B sleep without the run's signal so only their own endings decide; C waits on the signal.
      const childA = op<{ errors: string }>('childA')(async ({ sleep, fail }) => {
        await sleep(10, { signal: null });
        return fail('f');
      });
      const childB = op('childB')<never>(async ({ sleep }) => {
        await sleep(20, { signal: null });
        throw bug;
      });
      const childC = op('childC')<never>(async ({ signal }) => untilAborted(signal));

      async function runWith(
        children: readonly Op<unknown, unknown, object>[],
        abortAt: number | undefined,
      ) {
        const controller = new AbortController();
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
      expect(new Set(lost)).toEqual(new Set(['f', 'halt']));

      const noThrow = await runWith([childA, childC], 5);
      expect(noThrow.kind).toBe('failure');
      expect(noThrow.kind === 'failure' ? noThrow.error : undefined).toBe('f');
      expect(noThrow.kind === 'failure' ? noThrow.errors : undefined).toEqual(['halt']);

      const onlyAbort = await runWith([childC], 5);
      expect(onlyAbort).toEqual({ kind: 'aborted', reason: 'halt' });
      expect('errors' in onlyAbort).toBe(false);
      expect(clock.pending()).toBe(0);
    },
    COOPERATIVE_TIMEOUT,
  );

  it('[new] the outcome is flat, there is no cause tree', async () => {
    const cleanupError = new Error('c');
    const failingWithCleanup = op<{ errors: string }>('failingWithCleanup')(async ({ fail }) => {
      await using guard = brokenResource(cleanupError);
      guard.touch();
      return fail('e');
    });
    const outcome = await run(failingWithCleanup);
    expect(keysOf(outcome)).toEqual(['defect', 'errors', 'kind']);
    expectDefect(outcome, cleanupError);
    const lost = outcome.kind === 'defect' ? outcome.errors : undefined;
    expect(Array.isArray(lost)).toBe(true);
    expect(lost).toEqual(['e']);
    expect('cause' in outcome).toBe(false);
  });

  // ---------------------------------------------------------------- removed names

  it('[B-Result-coreother04-04] the run module exports run only', async () => {
    const runModule = await import('../../kernel/src/run.ts');
    expect(Object.keys(runModule)).toEqual(['run']);
    expect('runOrThrow' in runModule).toBe(false);
    expect('OpFailure' in runModule).toBe(false);
    expect('TYPED_FAILURE_MESSAGE' in runModule).toBe(false);
  });

  // ---------------------------------------------------------------- types

  it('[new] run without deps for an op that needs deps is a type error', () => {
    interface Db {
      readonly query: () => string;
    }
    const needsDb = op<{ deps: { db: Db }; errors: NotFound }>('needsDb')(async ({ deps }) =>
      Promise.resolve(deps.db.query()),
    );
    const db: Db = { query: () => 'select 1' };
    typeOnly(() => {
      // @ts-expect-error the deps argument is required
      void run(needsDb);
      // @ts-expect-error "db" is missing
      void run(needsDb, {});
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
    typeOnly(() => {
      void run(noDeps);
      void run(noDeps, {});
      void run(optional);
      void run(optional, {});
    });
    expect(true).toBe(true);
  });

  it('[new] a value that is not an op cannot be run', () => {
    typeOnly(() => {
      // @ts-expect-error a number is not an op
      void run(42);
      // @ts-expect-error a string is not an op
      void run('x');
      // @ts-expect-error undefined is not an op
      void run(undefined);
    });
    expect(true).toBe(true);
  });
});

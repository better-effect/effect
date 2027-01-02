import { describe, expect, it } from '@rstest/core';
import { all } from '../src/all.ts';
import { op } from '../../kernel/src/op.ts';
import type { Result } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { expectType, typeOnly } from '../../kernel/test/support/expect-type.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { flush, throwNow, untilAborted } from '../../kernel/test/support/ops.ts';
import { collectUnhandled } from '../../kernel/test/support/unhandled.ts';

class NotFound extends NamedError('NotFound')<{
  message: string;
  id: string;
}> {}

const COOPERATIVE_TIMEOUT = 3000;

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

function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value).toSorted() : [];
}

function expectDefect(outcome: Result<unknown, unknown>, error: unknown): void {
  expect(outcome.kind).toBe('defect');
  expect(outcome.kind === 'defect' && Object.is(outcome.defect, error)).toBe(true);
}

describe('core/run', () => {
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

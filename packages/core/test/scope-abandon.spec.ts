import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { ok } from '../../kernel/src/result.ts';
import { AbandonedWork, scope } from '../../kernel/src/scope.ts';
import type { ScopeOptions } from '../../kernel/src/scope.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { flushAll, throwNow, untilAborted } from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { watcher, stubborn, failingAs, sleeper, started, abandonedOf } from './support/scope.ts';

describe('core/scope', () => {
  it('[DL-17][DL-50] abandonAfter ends the scope with AbandonedWork naming the child that did not stop', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      async (s) => {
        s.spawn(stubborn('stuck', gate));
        s.spawn(watcher('tidy', log));
        return Promise.resolve(1);
      },
      { onExit: 'abort', abandonAfter: 100 },
    );
    const { pending, watcher: state } = await started(target, { clock });
    await clock.advance(99);
    expect(state.isDone()).toBe(false);
    await clock.advance(1);
    const abandoned = abandonedOf(await pending);
    expect(abandoned.names).toStrictEqual(['stuck']);
    expect(abandoned.ms).toBe(100);
    gate.resolve(undefined);
    await flushAll();
  });

  it('[DL-17][DL-50] a child without an op name is listed by its spawn index', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope(
      async (s) => {
        s.spawn(watcher('tidy', []));
        s.spawn(async () => gate.promise.then(() => ok(1)));
        return Promise.resolve(1);
      },
      { abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    expect(abandonedOf(await pending).names).toStrictEqual(['1']);
    gate.resolve(undefined);
  });

  it('[DL-17][DL-50] several stubborn children are all listed, in spawn order', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope(
      async (s) => {
        s.spawn(stubborn('a', gate));
        s.spawn(stubborn('b', gate));
        return Promise.resolve(1);
      },
      { abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    expect(abandonedOf(await pending).names).toStrictEqual(['a', 'b']);
    gate.resolve(undefined);
  });

  it('[DL-17] the abandonAfter clock starts when the children are aborted, not when they are spawned', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      async (s) => {
        s.spawn(sleeper('healthy', 500, log, 'healthy done'));
        return Promise.resolve(1);
      },
      { onExit: 'join', abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(500);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual(['healthy done']);
  });

  it('[DL-17] children that stop in time end the scope normally and the timer is cancelled', async () => {
    const clock = manualClock();
    const slowCleanup = op('slow-cleanup')<never>(async (ctx) => {
      const thrown = await rejectionOf(untilAborted(ctx.signal));
      await ctx.sleep(50, { signal: null });
      return throwNow(thrown);
    });
    const target = scope(
      async (s) => {
        s.spawn(slowCleanup);
        return Promise.resolve(1);
      },
      { onExit: 'abort', abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(50);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(clock.pending()).toBe(0);
  });

  it('[DL-17][DL-46] AbandonedWork wins over a failure which is kept in errors', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope<number, string>(
      async (s) => {
        s.spawn(stubborn('stuck', gate));
        s.spawn(failingAs('boom', 'boom'));
        return Promise.resolve(1);
      },
      { abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    const outcome = await pending;
    expect(abandonedOf(outcome).names).toStrictEqual(['stuck']);
    expect(outcome).toMatchObject({ errors: ['boom'] });
    gate.resolve(undefined);
  });

  it('[DL-17][DL-46] an abandoned scope after a caller abort keeps the abort reason in errors', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const controller = abortController();
    const target = scope(
      async (s) => {
        s.spawn(stubborn('stuck', gate));
        return Promise.resolve(1);
      },
      { onExit: 'join', abandonAfter: 100 },
    );
    const { pending } = await started(target, {
      clock,
      signal: controller.signal,
    });
    controller.abort('halt');
    await clock.advance(100);
    const outcome = await pending;
    expect(abandonedOf(outcome).names).toStrictEqual(['stuck']);
    expect(outcome).toMatchObject({ errors: ['halt'] });
    gate.resolve(undefined);
  });

  it('[DL-17] without abandonAfter the scope waits for a stubborn child as long as it takes', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope(async (s) => {
      s.spawn(stubborn('stuck', gate));
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target, { clock });
    await clock.advance(1_000_000);
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
  });

  const STUBBORN_WAIT_MS = 1_000_000_000;

  async function expectWaitsWithoutLimit(options: ScopeOptions): Promise<void> {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const seen: AbortSignal[] = [];
    const target = scope(async (s) => {
      s.spawn(
        op('stuck')(async ({ signal }) => {
          seen.push(signal);
          await gate.promise;
          return 'late';
        }),
      );
      return Promise.resolve(1);
    }, options);
    const { pending, watcher: state } = await started(target, { clock });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.aborted).toBe(true);
    expect(clock.pending()).toBe(0);
    await clock.advance(STUBBORN_WAIT_MS);
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
  }

  it('[SD-01] abandonAfter Infinity waits for a stubborn child as long as it takes', async () => {
    await expectWaitsWithoutLimit({ abandonAfter: Number.POSITIVE_INFINITY });
  });

  it('[SD-02] the scope defaults are named, and passing them equals leaving them out', async () => {
    const source: Record<string, unknown> = { ...(await import('../../kernel/src/scope.ts')) };
    expect(source['DEFAULT_ON_EXIT']).toBe('abort');
    expect(source['DEFAULT_ABANDON_AFTER']).toBe(Number.POSITIVE_INFINITY);
    const { DEFAULT_ON_EXIT: onExit, DEFAULT_ABANDON_AFTER: abandonAfter } = source;
    if (onExit === 'abort' && typeof abandonAfter === 'number') {
      await expectWaitsWithoutLimit({ onExit, abandonAfter });
    }
  });

  it('[DL-17] AbandonedWork is a defect class carrying its facts', () => {
    const abandoned = new AbandonedWork({ names: ['a', 'b'], ms: 250 });
    expect(abandoned).toBeInstanceOf(Error);
    expect(abandoned.name).toBe('AbandonedWork');
    expect(abandoned.names).toStrictEqual(['a', 'b']);
    expect(abandoned.ms).toBe(250);
    expect(abandoned.message).toContain('a');
    expect(abandoned.message).toContain('b');
    expect(abandoned.message).toContain('250');
  });
});

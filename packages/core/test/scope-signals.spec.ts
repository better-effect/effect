import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { scope } from '../../kernel/src/scope.ts';
import { shield } from '../src/shield.ts';
import type { Result } from '../../kernel/src/result.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  onAbort,
  returning,
  settledPlain,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { watcher, failingAs, sleeper, started } from '../../kernel/test/support/scope.ts';

describe('core/scope', () => {
  const signalTriggers: readonly (readonly [string, unknown])[] = [
    ["a child fails with 'f'", 'f'],
    ["the caller aborts with 'halt'", 'halt'],
    ["the body calls s.abort('stop')", 'stop'],
  ];
  for (const [trigger, reason] of signalTriggers) {
    it(`[DL-28] s.signal aborts exactly when its trigger happens: ${trigger}`, async () => {
      const controller = abortController();
      let before: boolean | undefined;
      let after: boolean | undefined;
      let seen: unknown;
      const target = scope<number, string>(async (s) => {
        before = s.signal.aborted;
        if (reason === 'f') {
          await s.spawn(failingAs('f', 'f')).done;
        } else if (reason === 'halt') {
          controller.abort('halt');
        } else {
          await s.abort('stop');
        }
        after = s.signal.aborted;
        seen = s.signal.reason;
        return 1;
      });
      await settledPlain(target, { signal: controller.signal });
      expect(before).toBe(false);
      expect(after).toBe(true);
      expect(seen).toBe(reason);
    });
  }

  it('[DL-28] caller abort while the scope waits aborts the children and ends aborted', async () => {
    const log: string[] = [];
    const controller = abortController();
    const target = scope(
      async (s) => {
        s.spawn(watcher('a', log));
        s.spawn(watcher('b', log));
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher: state } = await started(target, {
      signal: controller.signal,
    });
    expect(state.isDone()).toBe(false);
    controller.abort('halt');
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(log).toStrictEqual(['a:aborted', 'b:aborted']);
  });

  it("[DL-28] caller abort reaches the children with the caller's reason, once", async () => {
    const controller = abortController();
    let parentCalls = 0;
    let childCalls = 0;
    let childReason: unknown;
    onAbort(controller.signal, () => {
      parentCalls += 1;
    });
    const child = op('child')<never>(async (ctx) => {
      onAbort(ctx.signal, () => {
        childCalls += 1;
        childReason = ctx.signal.reason;
      });
      return untilAborted(ctx.signal);
    });
    const target = scope(
      async (s) => {
        s.spawn(child);
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending } = await started(target, { signal: controller.signal });
    controller.abort('halt');
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect([parentCalls, childCalls, childReason]).toStrictEqual([1, 1, 'halt']);
  });

  it('[DL-28] s.abort aborts every child and resolves after their asynchronous cleanup', async () => {
    const log: string[] = [];
    let snapshot: string[] = [];
    let size: number | undefined;
    let reason: unknown;
    const target = scope(async (s) => {
      for (const name of ['1', '2', '3']) {
        s.spawn(watcher(name, log, Promise.resolve()));
      }
      await s.abort('stop');
      snapshot = [...log];
      size = s.size;
      reason = s.signal.reason;
      return 5;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 5 });
    expect(snapshot.filter((entry) => entry.endsWith(':cleanup end'))).toHaveLength(3);
    expect(size).toBe(0);
    expect(reason).toBe('stop');
  });

  it('[DL-28] s.abort waits for a child whose cleanup waits on a gate that another child opens', async () => {
    const gate = deferred<undefined>();
    let cleanupDone = false;
    let seenWhenResolved: boolean | undefined;
    const slow = op('slow')<never>(async (ctx) => {
      const thrown = await rejectionOf(untilAborted(ctx.signal));
      await gate.promise;
      cleanupDone = true;
      return throwNow(thrown);
    });
    const opener = op('opener')<never>(async (ctx) => {
      const thrown = await rejectionOf(untilAborted(ctx.signal));
      gate.resolve(undefined);
      return throwNow(thrown);
    });
    const target = scope(async (s) => {
      s.spawn(slow);
      s.spawn(opener);
      await s.abort('stop');
      seenWhenResolved = cleanupDone;
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seenWhenResolved).toBe(true);
  });

  it('[DL-28] a caller signal that is already aborted means the body never runs', async () => {
    const controller = abortController();
    controller.abort('gone');
    let called = false;
    const target = scope(async () => {
      called = true;
      return Promise.resolve(1);
    });
    expect(await settledPlain(target, { signal: controller.signal })).toStrictEqual({
      kind: 'aborted',
      reason: 'gone',
    });
    expect(called).toBe(false);
  });

  it("[DL-28] listeners on the caller's signal are removed when the scope ends", async () => {
    const controller = abortController();
    const start = abortListenerCount(controller.signal);
    const plain = scope(async (s) => {
      s.spawn(returning(1));
      return Promise.resolve(1);
    });
    await settledPlain(plain, { signal: controller.signal });
    expect(abortListenerCount(controller.signal)).toBe(start);
    const aborting = scope(async (s) => {
      const task = s.spawn(watcher('w', []));
      task.abort('x');
      await task.done;
      return 1;
    });
    await settledPlain(aborting, { signal: controller.signal });
    expect(abortListenerCount(controller.signal)).toBe(start);
  });

  it('[DL-28] shield around a scope lets its children finish when the caller aborts, then ends aborted', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const controller = abortController();
    const target = shield(
      scope(
        async (s) => {
          s.spawn(sleeper('work', 100, log, 'work done'));
          return Promise.resolve(1);
        },
        { onExit: 'join' },
      ),
    );
    const { pending, watcher: state } = await started(target, {
      signal: controller.signal,
      clock,
    });
    await clock.advance(10);
    controller.abort('halt');
    await clock.advance(50);
    expect(state.isDone()).toBe(false);
    await clock.advance(50);
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(log).toStrictEqual(['work done']);
  });

  it('[DL-28] a shielded child keeps running when aborted, then its done is aborted', async () => {
    const log: string[] = [];
    const clock = manualClock();
    let outcome: Result<string, never> | undefined;
    const target = scope(async (s) => {
      const task = s.spawn(shield(sleeper('own', 50, log, 'own done')));
      await clock.advance(10);
      task.abort('halt');
      await clock.advance(50);
      outcome = await task.done;
      return 1;
    });
    await settledPlain(target, { clock });
    expect(log).toStrictEqual(['own done']);
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });
});

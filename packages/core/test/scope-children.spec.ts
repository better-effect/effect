import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { scope } from '../../kernel/src/scope.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op, Scope, Task } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  failing,
  returning,
  settledPlain,
  throwNow,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { thrownByChild, watcher, stubborn, failingAs, started } from './support/scope.ts';
import type { NoDeps } from './support/scope.ts';

describe('core/scope', () => {
  it('[DL-28] s.size counts running children and goes back to 0', async () => {
    const gateA = deferred<undefined>();
    const gateB = deferred<undefined>();
    const sizes: number[] = [];
    const target = scope(
      async (s) => {
        const a = s.spawn(stubborn('a', gateA));
        const b = s.spawn(stubborn('b', gateB));
        sizes.push(s.size);
        gateA.resolve(undefined);
        await a.done;
        sizes.push(s.size);
        gateB.resolve(undefined);
        await b.done;
        sizes.push(s.size);
        return 1;
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(sizes).toStrictEqual([2, 1, 0]);
  });

  const endings: ReadonlyArray<{
    readonly name: string;
    readonly child: () => Op<unknown, unknown>;
    readonly abort: boolean;
    readonly expected: Result<unknown, unknown>;
  }> = [
    {
      name: "returning 'v'",
      child: () => returning('v'),
      abort: false,
      expected: { kind: 'ok', value: 'v' },
    },
    {
      name: "failing with 'e'",
      child: () => failing('e'),
      abort: false,
      expected: { kind: 'failure', error: 'e' },
    },
    {
      name: 'throwing an Error',
      child: () => throwing(thrownByChild),
      abort: false,
      expected: { kind: 'defect', defect: thrownByChild },
    },
    {
      name: "being aborted by task.abort('r')",
      child: () => watcher('w', []),
      abort: true,
      expected: { kind: 'aborted', reason: 'r' },
    },
  ];
  for (const row of endings) {
    it(`[DL-28] a finished child is forgotten at once: ${row.name}`, async () => {
      let outcome: Result<unknown, unknown> | undefined;
      let size: number | undefined;
      const target = scope<number, unknown>(async (s) => {
        const task = s.spawn(row.child());
        if (row.abort) {
          task.abort('r');
        }
        outcome = await task.done;
        size = s.size;
        return 1;
      });
      await settledPlain(target);
      expect(outcome).toStrictEqual(row.expected);
      expect(size).toBe(0);
    });
  }

  it('[DL-28] any number of waiters can await done and it never rejects', async () => {
    const gate = deferred<undefined>();
    const slow = op('slow')(async () => {
      await gate.promise;
      return 42;
    });
    let waiters: readonly Result<number, never>[] = [];
    const first = scope(
      async (s) => {
        const task = s.spawn(slow);
        const one = task.done;
        const two = task.done;
        gate.resolve(undefined);
        waiters = await Promise.all([one, two]);
        return 1;
      },
      { onExit: 'join' },
    );
    await settledPlain(first);
    expect(waiters).toStrictEqual([
      { kind: 'ok', value: 42 },
      { kind: 'ok', value: 42 },
    ]);
    let failed: Result<never, string> | undefined;
    const second = scope<number, string>(async (s) => {
      failed = await s.spawn(failingAs('bad-child', 'bad')).done;
      return 1;
    });
    await settledPlain(second);
    expect(failed).toStrictEqual({ kind: 'failure', error: 'bad' });
  });

  it('[DL-28] spawn runs the child body synchronously up to its first await', async () => {
    const log: string[] = [];
    const gate = deferred<undefined>();
    const child = op('child')(async () => {
      log.push('first');
      await gate.promise;
      log.push('second');
      return 7;
    });
    let task: Task<number, never> | undefined;
    const target = scope(
      async (s) => {
        task = s.spawn(child);
        log.push('after spawn');
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending } = await started(target);
    expect(log).toStrictEqual(['first', 'after spawn']);
    gate.resolve(undefined);
    await pending;
    expect(log).toStrictEqual(['first', 'after spawn', 'second']);
    expect(await task?.done).toStrictEqual({ kind: 'ok', value: 7 });
  });

  it('[DL-28] spawning into a closed scope runs nothing and done resolves aborted', async () => {
    const log: string[] = [];
    let leaked: Scope<never, NoDeps> | undefined;
    const target = scope(async (s) => {
      leaked = s;
      return Promise.resolve(1);
    });
    await settledPlain(target);
    const task = leaked?.spawn(
      op('ran')(async () => {
        log.push('ran');
        return Promise.resolve(1);
      }),
    );
    const outcome = await task?.done;
    expect(log).toStrictEqual([]);
    expect(outcome?.kind).toBe('aborted');
    const reason = outcome?.kind === 'aborted' ? outcome.reason : undefined;
    expect(reason).toBeInstanceOf(DOMException);
    expect(reason instanceof DOMException ? reason.name : '').toBe('AbortError');
  });

  it('[DL-28] a child whose own signal is already aborted never starts its body', async () => {
    const log: string[] = [];
    const own = abortController();
    own.abort('pre');
    let outcome: Result<number, never> | undefined;
    const target = scope(async (s) => {
      outcome = await s.spawn(
        op('never-runs')(async () => {
          log.push('ran');
          return Promise.resolve(1);
        }),
        { signal: own.signal },
      ).done;
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual([]);
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'pre' });
  });

  it('[DL-28] a child that aborts the caller while it starts is still owned and waited for', async () => {
    const log: string[] = [];
    const gate = deferred<undefined>();
    const controller = abortController();
    const starter = op('starter')<never>(async (ctx) => {
      controller.abort('halt');
      const thrown = await rejectionOf(untilAborted(ctx.signal));
      await gate.promise;
      log.push('child cleanup');
      return throwNow(thrown);
    });
    const target = scope(async (s) => {
      s.spawn(starter);
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target, {
      signal: controller.signal,
    });
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(log).toStrictEqual(['child cleanup']);
  });

  it('[DL-28] spawning with a key held by a running child aborts that child first', async () => {
    const gate = deferred<undefined>();
    let first: AbortSignal | undefined;
    let firstAbortedWhenSecondStarts: boolean | undefined;
    const holder = op('holder')<never>(async (ctx) => {
      first = ctx.signal;
      return untilAborted(ctx.signal);
    });
    const taker = op('taker')(async () => {
      firstAbortedWhenSecondStarts = first?.aborted;
      await gate.promise;
      return 'taken';
    });
    let afterFirst: Result<never, never> | undefined;
    let size: number | undefined;
    const target = scope(
      async (s) => {
        const a = s.spawn(holder, { key: 'slot' });
        s.spawn(taker, { key: 'slot' });
        afterFirst = await a.done;
        size = s.size;
        gate.resolve(undefined);
        return 1;
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(firstAbortedWhenSecondStarts).toBe(true);
    expect(afterFirst?.kind).toBe('aborted');
    expect(size).toBe(1);
  });

  it('[DL-28] aborting a child through its spawn signal does not fail the scope', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const mine = abortController();
    let outcome: Result<never, never> | undefined;
    let scopeAborted: boolean | undefined;
    const target = scope(
      async (s) => {
        const a = s.spawn(watcher('a', log), { signal: mine.signal });
        s.spawn(stubborn('b', gate));
        mine.abort('mine');
        outcome = await a.done;
        scopeAborted = s.signal.aborted;
        gate.resolve(undefined);
        return 1;
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'mine' });
    expect(scopeAborted).toBe(false);
  });

  it('[DL-28] task.abort(reason) ends only that child', async () => {
    const log: string[] = [];
    let outcome: Result<never, never> | undefined;
    let sizeAfter: number | undefined;
    let scopeAborted: boolean | undefined;
    const target = scope(
      async (s) => {
        const a = s.spawn(watcher('a', log));
        s.spawn(watcher('b', log));
        a.abort('only-a');
        outcome = await a.done;
        sizeAfter = s.size;
        scopeAborted = s.signal.aborted;
        return 1;
      },
      { onExit: 'abort' },
    );
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'only-a' });
    expect(sizeAfter).toBe(1);
    expect(scopeAborted).toBe(false);
    expect(log).toStrictEqual(['a:aborted', 'b:aborted']);
  });

  it('[DL-28] aborting a child with asynchronous cleanup: cleanup runs once and ends before the parent resumes', async () => {
    const log: string[] = [];
    const child = op('child')<never>(async (ctx) => {
      log.push('acquired');
      const thrown = await rejectionOf(untilAborted(ctx.signal));
      log.push('cleanup start');
      await Promise.resolve();
      log.push('cleanup end');
      return throwNow(thrown);
    });
    let outcome: Result<never, never> | undefined;
    const target = scope(async (s) => {
      const task = s.spawn(child);
      task.abort('x');
      outcome = await task.done;
      log.push('parent resumed');
      return 1;
    });
    await settledPlain(target);
    expect(log).toStrictEqual(['acquired', 'cleanup start', 'cleanup end', 'parent resumed']);
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'x' });
  });
});

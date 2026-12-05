/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unsafe-class-instance-assignment -- {} is the empty deps default; the type check deliberately hands the scope an op with an undeclared error */
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { run } from '../../kernel/src/run.ts';
import { ok } from '../../kernel/src/result.ts';
import { AbandonedWork, scope } from '../../kernel/src/scope.ts';
import type { ScopeOptions } from '../../kernel/src/scope.ts';
import { shield } from '../src/shield.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op, RunContext, Scope, Task } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import type { Deferred } from '../../kernel/test/support/deferred.ts';
import { expectType, typeOnly } from '../../kernel/test/support/expect-type.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  early,
  failing,
  flushAll,
  returning,
  settledPlain,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';

// ---------------------------------------------------------------- fixtures

const thrownByChild = new Error('child-broke');

class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Unrelated extends NamedError('Unrelated')<{ why: string }> {}
interface Db {
  readonly query: (sql: string) => string;
}

/** Waits on its own signal, logs '<name>:aborted', optionally waits for `cleanup`, logs '<name>:cleanup end', rethrows. */
function watcher(name: string, log: string[], cleanup?: Promise<unknown>): Op<never> {
  return op(name)<never>(async (ctx) => {
    try {
      return await untilAborted(ctx.signal);
    } catch (thrown) {
      log.push(`${name}:aborted`);
      if (cleanup !== undefined) {
        await cleanup;
        log.push(`${name}:cleanup end`);
      }
      throw thrown;
    }
  });
}

/** Ignores its signal and ends ok after the gate. */
function stubborn(name: string, gate: Deferred<undefined>): Op<string> {
  return op(name)(async () => {
    await gate.promise;
    return 'late';
  });
}

/** Fails with `error` at once. */
function failingAs<E>(name: string, error: E): Op<never, E> {
  return op<{ errors: E }>(name)((ctx) => ctx.fail(error));
}

/** Records the abort reason it sees, then rethrows it. */
function reasonRecorder(name: string, reasons: unknown[]): Op<never> {
  return op(name)<never>(async (ctx) => {
    try {
      return await untilAborted(ctx.signal);
    } catch (thrown) {
      reasons.push(thrown);
      throw thrown;
    }
  });
}

/** Sleeps `ms` on the run's clock, then logs `entry`. */
function sleeper(name: string, ms: number, log: string[], entry: string): Op<string> {
  return op(name)(async (ctx) => {
    await ctx.sleep(ms);
    log.push(entry);
    return entry;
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

/** Starts the settle of an op and lets it get going. */
async function started<A, E>(target: Op<A, E>, ctx?: RunContext) {
  const pending = early(settledPlain(target, ctx));
  await flushAll();
  return { pending, watcher: watch(pending) };
}

function abandonedOf(outcome: Result<unknown, unknown>): AbandonedWork {
  if (outcome.kind !== 'defect' || !(outcome.defect instanceof AbandonedWork)) {
    throw new Error(`expected an AbandonedWork defect, got ${outcome.kind}`);
  }
  return outcome.defect;
}

// ---------------------------------------------------------------- specs

describe('core/scope', () => {
  // ------------------------------------------------------------------ ending the children

  it("[DL-28] onExit 'join' waits for every child and does not abort them", async () => {
    const gate = deferred<undefined>();
    let abortedAfter: boolean | undefined;
    const child = op('child')(async (ctx) => {
      await gate.promise;
      abortedAfter = ctx.signal.aborted;
      return 'child';
    });
    const target = scope(
      (s) => {
        s.spawn(child);
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher } = await started(target);
    expect(watcher.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
    expect(abortedAfter).toBe(false);
  });

  it("[DL-28] onExit 'abort' aborts children when the body returns and waits for their cleanup", async () => {
    const log: string[] = [];
    const cleanup = deferred<undefined>();
    const target = scope(
      (s) => {
        s.spawn(watcher('w', log, cleanup.promise));
        return Promise.resolve(1);
      },
      { onExit: 'abort' },
    );
    const { pending, watcher: state } = await started(target);
    expect(log).toEqual(['w:aborted']);
    expect(state.isDone()).toBe(false);
    cleanup.resolve(undefined);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
    expect(log).toEqual(['w:aborted', 'w:cleanup end']);
  });

  type Build = (body: (s: Scope<never, {}>) => Promise<number>) => Op<number>;
  const defaultForms: ReadonlyArray<readonly [string, Build]> = [
    ['scope(body)', (body) => scope(body)],
    ['scope(body, {})', (body) => scope(body, {})],
    ['scope(body, { abandonAfter: 1000 })', (body) => scope(body, { abandonAfter: 1000 })],
  ];
  for (const [form, build] of defaultForms) {
    it(`[DL-28] without onExit the default is abort (${form})`, async () => {
      const log: string[] = [];
      const target = build((s) => {
        s.spawn(watcher('w', log));
        return Promise.resolve(1);
      });
      expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
      expect(log).toEqual(['w:aborted']);
    });
  }

  it("[DL-28] a scope with no children ends at once with the body's value", async () => {
    const clock = manualClock();
    const target = scope(() => Promise.resolve('done'), { onExit: 'join' });
    expect(await settledPlain(target, { clock })).toEqual({
      kind: 'ok',
      value: 'done',
    });
    expect(clock.pending()).toBe(0);
  });

  it('[DL-28] four children sleeping 1000 ms are joined when the body returns', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      (s) => {
        for (let i = 0; i < 4; i += 1) {
          s.spawn(sleeper(`sleeper${String(i)}`, 1000, log, 'done'));
        }
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher: state } = await started(target, { clock });
    await clock.advance(500);
    expect(state.isDone()).toBe(false);
    expect(log).toEqual([]);
    await clock.advance(500);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
    expect(log).toEqual(['done', 'done', 'done', 'done']);
  });

  it('[DL-28] an inner scope is not delayed by a child of an outer scope', async () => {
    const log: string[] = [];
    let innerResult: Result<number, never> | undefined;
    let sizeAtInner: number | undefined;
    const outer = scope(
      async (s) => {
        s.spawn(watcher('outer-child', log));
        innerResult = await run(scope(() => Promise.resolve(1), { onExit: 'join' }));
        sizeAtInner = s.size;
        return 'outer';
      },
      { onExit: 'abort' },
    );
    expect(await settledPlain(outer)).toEqual({ kind: 'ok', value: 'outer' });
    expect(innerResult).toEqual({ kind: 'ok', value: 1 });
    expect(sizeAtInner).toBe(1);
  });

  it('[DL-28] a resource declared inside the body is disposed when the body returns, before children are ended', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      async (s) => {
        await using guard = {
          label: 'resource',
          [Symbol.asyncDispose]: (): Promise<void> => {
            log.push('resource disposed');
            return Promise.resolve();
          },
        };
        s.spawn(sleeper('late', 100, log, 'child done'));
        expect(guard.label).toBe('resource');
        return 1;
      },
      { onExit: 'join' },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    await pending;
    expect(log).toEqual(['resource disposed', 'child done']);
  });

  it('[DL-28] a resource acquired outside the scope is disposed after every child has ended', async () => {
    const log: string[] = [];
    const host = op('host')(async (ctx) => {
      await using guard = {
        label: 'resource',
        [Symbol.asyncDispose]: (): Promise<void> => {
          log.push('resource disposed');
          return Promise.resolve();
        },
      };
      const value = await ctx.use(
        scope(
          (s) => {
            s.spawn(watcher('child', log));
            return Promise.resolve(1);
          },
          { onExit: 'abort' },
        ),
      );
      expect(guard.label).toBe('resource');
      return value;
    });
    expect(await settledPlain(host)).toEqual({ kind: 'ok', value: 1 });
    expect(log).toEqual(['child:aborted', 'resource disposed']);
  });

  it("[DL-28] deps and clock of the scope's run reach every child", async () => {
    const clock = manualClock(500);
    const child = op<{ deps: { tag: string } }>('reader')((ctx) =>
      Promise.resolve([ctx.deps.tag, ctx.now()] as const),
    );
    const target = scope<Result<readonly [string, number], never>, never, { tag: string }>(
      (s) => s.spawn(child).done,
    );
    const outcome = await run(settle(target), { tag: 'T' }, { clock });
    expect(outcome).toEqual({
      kind: 'ok',
      value: { kind: 'ok', value: { kind: 'ok', value: ['T', 500] } },
    });
  });

  // ------------------------------------------------------------------ size and the handle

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
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(sizes).toEqual([2, 1, 0]);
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
      expect(outcome).toEqual(row.expected);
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
    expect(waiters).toEqual([
      { kind: 'ok', value: 42 },
      { kind: 'ok', value: 42 },
    ]);
    let failed: Result<never, string> | undefined;
    const second = scope<number, string>(async (s) => {
      failed = await s.spawn(failingAs('bad-child', 'bad')).done;
      return 1;
    });
    await settledPlain(second);
    expect(failed).toEqual({ kind: 'failure', error: 'bad' });
  });

  // ------------------------------------------------------------------ spawn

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
      (s) => {
        task = s.spawn(child);
        log.push('after spawn');
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending } = await started(target);
    expect(log).toEqual(['first', 'after spawn']);
    gate.resolve(undefined);
    await pending;
    expect(log).toEqual(['first', 'after spawn', 'second']);
    expect(await task?.done).toEqual({ kind: 'ok', value: 7 });
  });

  it('[DL-28] spawning into a closed scope runs nothing and done resolves aborted', async () => {
    const log: string[] = [];
    let leaked: Scope<never, {}> | undefined;
    const target = scope((s) => {
      leaked = s;
      return Promise.resolve(1);
    });
    await settledPlain(target);
    const task = leaked?.spawn(
      op('ran')(() => {
        log.push('ran');
        return Promise.resolve(1);
      }),
    );
    const outcome = await task?.done;
    expect(log).toEqual([]);
    expect(outcome?.kind).toBe('aborted');
    const reason = outcome?.kind === 'aborted' ? outcome.reason : undefined;
    expect(reason).toBeInstanceOf(DOMException);
    expect(reason instanceof DOMException ? reason.name : '').toBe('AbortError');
  });

  it('[DL-28] a child whose own signal is already aborted never starts its body', async () => {
    const log: string[] = [];
    const own = new AbortController();
    own.abort('pre');
    let outcome: Result<number, never> | undefined;
    const target = scope(async (s) => {
      outcome = await s.spawn(
        op('never-runs')(() => {
          log.push('ran');
          return Promise.resolve(1);
        }),
        { signal: own.signal },
      ).done;
      return 1;
    });
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(log).toEqual([]);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'pre' });
  });

  it('[DL-28] a child that aborts the caller while it starts is still owned and waited for', async () => {
    const log: string[] = [];
    const gate = deferred<undefined>();
    const controller = new AbortController();
    const starter = op('starter')<never>(async (ctx) => {
      controller.abort('halt');
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        await gate.promise;
        log.push('child cleanup');
        throw thrown;
      }
    });
    const target = scope((s) => {
      s.spawn(starter);
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target, {
      signal: controller.signal,
    });
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(log).toEqual(['child cleanup']);
  });

  it('[DL-28] spawning with a key held by a running child aborts that child first', async () => {
    const gate = deferred<undefined>();
    let first: AbortSignal | undefined;
    let firstAbortedWhenSecondStarts: boolean | undefined;
    const holder = op('holder')<never>((ctx) => {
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
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(firstAbortedWhenSecondStarts).toBe(true);
    expect(afterFirst?.kind).toBe('aborted');
    expect(size).toBe(1);
  });

  // ------------------------------------------------------------------ own aborts do not fail the scope

  it('[DL-28] aborting a child through its spawn signal does not fail the scope', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const mine = new AbortController();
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
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(outcome).toEqual({ kind: 'aborted', reason: 'mine' });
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
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(outcome).toEqual({ kind: 'aborted', reason: 'only-a' });
    expect(sizeAfter).toBe(1);
    expect(scopeAborted).toBe(false);
    expect(log).toEqual(['a:aborted', 'b:aborted']);
  });

  it('[DL-28] aborting a child with asynchronous cleanup: cleanup runs once and ends before the parent resumes', async () => {
    const log: string[] = [];
    const child = op('child')<never>(async (ctx) => {
      log.push('acquired');
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        log.push('cleanup start');
        await Promise.resolve();
        log.push('cleanup end');
        throw thrown;
      }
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
    expect(log).toEqual(['acquired', 'cleanup start', 'cleanup end', 'parent resumed']);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'x' });
  });

  // ------------------------------------------------------------------ fail-fast

  it('[DL-28] a child failure aborts the siblings and the scope ends with that failure', async () => {
    const reasons: unknown[] = [];
    const target = scope<number, string>(async (s) => {
      s.spawn(reasonRecorder('a', reasons));
      await s.spawn(failingAs('b', 'fail')).done;
      return 1;
    });
    const outcome = await settledPlain(target);
    expect(outcome).toEqual({ kind: 'failure', error: 'fail' });
    expect('errors' in outcome).toBe(false);
    expect(reasons).toEqual(['fail']);
  });

  it('[DL-46] a later failure of a sibling is listed in errors behind the first', async () => {
    const gate = deferred<undefined>();
    const later = op<{ errors: string }>('later')(async (ctx) => {
      await gate.promise;
      return ctx.fail('second');
    });
    const target = scope<number, string>((s) => {
      s.spawn(failingAs('first', 'first'));
      s.spawn(later);
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target);
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({
      kind: 'failure',
      error: 'first',
      errors: ['second'],
    });
  });

  it('[DL-28][DL-46] a child defect aborts the siblings and the scope ends with that defect', async () => {
    const failure = new Error('X');
    const log: string[] = [];
    const target = scope((s) => {
      s.spawn(throwing(failure));
      s.spawn(watcher('b', log));
      return Promise.resolve(1);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === failure).toBe(true);
    expect(log).toEqual(['b:aborted']);
  });

  it('[DL-46] a defect wins over a failure and the failure is listed in errors', async () => {
    const failure = new Error('X');
    const target = scope<number, string>((s) => {
      s.spawn(failingAs('f', 'f'));
      s.spawn(throwing(failure));
      return Promise.resolve(1);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === failure).toBe(true);
    expect(outcome).toMatchObject({ errors: ['f'] });
  });

  it('[DL-46] two children that throw end the scope with one AggregateError', async () => {
    const first = new Error('X1');
    const second = new Error('X2');
    const target = scope((s) => {
      s.spawn(throwing(first));
      s.spawn(throwing(second));
      return Promise.resolve(1);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    const defect = outcome.kind === 'defect' ? outcome.defect : undefined;
    expect(defect).toBeInstanceOf(AggregateError);
    const members = defect instanceof AggregateError ? (defect.errors as unknown[]) : [];
    expect(members).toHaveLength(2);
    expect(members[0]).toBe(first);
    expect(members[1]).toBe(second);
  });

  it('[DL-46] a body that throws is a defect and its children are aborted and awaited', async () => {
    const thrown = new Error('body-broke');
    const log: string[] = [];
    const reasons: unknown[] = [];
    const target = scope((s) => {
      s.spawn(watcher('child', log));
      s.spawn(reasonRecorder('recorder', reasons));
      return Promise.reject(thrown);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === thrown).toBe(true);
    expect(log).toEqual(['child:aborted']);
    expect(reasons).toEqual([thrown]);
  });

  it('[DL-46] a body defect wins over an earlier child failure which is kept in errors', async () => {
    const thrown = new Error('X');
    const target = scope<number, string>(async (s) => {
      await s.spawn(failingAs('early', 'early')).done;
      throw thrown;
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind === 'defect' && outcome.defect === thrown).toBe(true);
    expect(outcome).toMatchObject({ errors: ['early'] });
  });

  it('[DL-46] a failure that already ended the scope wins over a later caller abort', async () => {
    const log: string[] = [];
    const cleanup = deferred<undefined>();
    const controller = new AbortController();
    const target = scope<number, string>(
      (s) => {
        s.spawn(watcher('slow', log, cleanup.promise));
        s.spawn(failingAs('boom', 'boom'));
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher: state } = await started(target, {
      signal: controller.signal,
    });
    expect(log).toEqual(['slow:aborted']);
    controller.abort('halt');
    await flushAll();
    expect(state.isDone()).toBe(false);
    cleanup.resolve(undefined);
    expect(await pending).toEqual({
      kind: 'failure',
      error: 'boom',
      errors: ['halt'],
    });
  });

  const signalTriggers: ReadonlyArray<readonly [string, unknown]> = [
    ["a child fails with 'f'", 'f'],
    ["the caller aborts with 'halt'", 'halt'],
    ["the body calls s.abort('stop')", 'stop'],
  ];
  for (const [trigger, reason] of signalTriggers) {
    it(`[DL-28] s.signal aborts exactly when its trigger happens: ${trigger}`, async () => {
      const controller = new AbortController();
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

  // ------------------------------------------------------------------ caller abort

  it('[DL-28] caller abort while the scope waits aborts the children and ends aborted', async () => {
    const log: string[] = [];
    const controller = new AbortController();
    const target = scope(
      (s) => {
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
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(log).toEqual(['a:aborted', 'b:aborted']);
  });

  it("[DL-28] caller abort reaches the children with the caller's reason, once", async () => {
    const controller = new AbortController();
    let parentCalls = 0;
    let childCalls = 0;
    let childReason: unknown;
    controller.signal.addEventListener('abort', () => {
      parentCalls += 1;
    });
    const child = op('child')<never>((ctx) => {
      ctx.signal.addEventListener('abort', () => {
        childCalls += 1;
        childReason = ctx.signal.reason;
      });
      return untilAborted(ctx.signal);
    });
    const target = scope(
      (s) => {
        s.spawn(child);
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending } = await started(target, { signal: controller.signal });
    controller.abort('halt');
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect([parentCalls, childCalls, childReason]).toEqual([1, 1, 'halt']);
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
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 5 });
    expect(snapshot.filter((entry) => entry.endsWith(':cleanup end'))).toHaveLength(3);
    expect(size).toBe(0);
    expect(reason).toBe('stop');
  });

  it('[DL-28] s.abort waits for a child whose cleanup waits on a gate that another child opens', async () => {
    const gate = deferred<undefined>();
    let cleanupDone = false;
    let seenWhenResolved: boolean | undefined;
    const slow = op('slow')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        await gate.promise;
        cleanupDone = true;
        throw thrown;
      }
    });
    const opener = op('opener')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        gate.resolve(undefined);
        throw thrown;
      }
    });
    const target = scope(async (s) => {
      s.spawn(slow);
      s.spawn(opener);
      await s.abort('stop');
      seenWhenResolved = cleanupDone;
      return 1;
    });
    expect(await settledPlain(target)).toEqual({ kind: 'ok', value: 1 });
    expect(seenWhenResolved).toBe(true);
  });

  it('[DL-28] a caller signal that is already aborted means the body never runs', async () => {
    const controller = new AbortController();
    controller.abort('gone');
    let called = false;
    const target = scope(() => {
      called = true;
      return Promise.resolve(1);
    });
    expect(await settledPlain(target, { signal: controller.signal })).toEqual({
      kind: 'aborted',
      reason: 'gone',
    });
    expect(called).toBe(false);
  });

  it("[DL-28] listeners on the caller's signal are removed when the scope ends", async () => {
    const controller = new AbortController();
    const start = abortListenerCount(controller.signal);
    const plain = scope((s) => {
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

  // ------------------------------------------------------------------ shield

  it('[DL-28] shield around a scope lets its children finish when the caller aborts, then ends aborted', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const controller = new AbortController();
    const target = shield(
      scope(
        (s) => {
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
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(log).toEqual(['work done']);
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
    expect(log).toEqual(['own done']);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  // ------------------------------------------------------------------ abandonAfter

  it('[DL-17][DL-50] abandonAfter ends the scope with AbandonedWork naming the child that did not stop', async () => {
    const gate = deferred<undefined>();
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      (s) => {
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
    expect(abandoned.names).toEqual(['stuck']);
    expect(abandoned.ms).toBe(100);
    gate.resolve(undefined);
    await flushAll();
  });

  it('[DL-17][DL-50] a child without an op name is listed by its spawn index', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope(
      (s) => {
        s.spawn(watcher('tidy', []));
        s.spawn(() => gate.promise.then(() => ok(1)));
        return Promise.resolve(1);
      },
      { abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    expect(abandonedOf(await pending).names).toEqual(['1']);
    gate.resolve(undefined);
  });

  it('[DL-17][DL-50] several stubborn children are all listed, in spawn order', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope(
      (s) => {
        s.spawn(stubborn('a', gate));
        s.spawn(stubborn('b', gate));
        return Promise.resolve(1);
      },
      { abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    expect(abandonedOf(await pending).names).toEqual(['a', 'b']);
    gate.resolve(undefined);
  });

  it('[DL-17] the abandonAfter clock starts when the children are aborted, not when they are spawned', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      (s) => {
        s.spawn(sleeper('healthy', 500, log, 'healthy done'));
        return Promise.resolve(1);
      },
      { onExit: 'join', abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(500);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
    expect(log).toEqual(['healthy done']);
  });

  it('[DL-17] children that stop in time end the scope normally and the timer is cancelled', async () => {
    const clock = manualClock();
    const slowCleanup = op('slow-cleanup')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        await ctx.sleep(50, { signal: null });
        throw thrown;
      }
    });
    const target = scope(
      (s) => {
        s.spawn(slowCleanup);
        return Promise.resolve(1);
      },
      { onExit: 'abort', abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(50);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
    expect(clock.pending()).toBe(0);
  });

  it('[DL-17][DL-46] AbandonedWork wins over a failure which is kept in errors', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope<number, string>(
      (s) => {
        s.spawn(stubborn('stuck', gate));
        s.spawn(failingAs('boom', 'boom'));
        return Promise.resolve(1);
      },
      { abandonAfter: 100 },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    const outcome = await pending;
    expect(abandonedOf(outcome).names).toEqual(['stuck']);
    expect(outcome).toMatchObject({ errors: ['boom'] });
    gate.resolve(undefined);
  });

  it('[DL-17][DL-46] an abandoned scope after a caller abort keeps the abort reason in errors', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const controller = new AbortController();
    const target = scope(
      (s) => {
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
    expect(abandonedOf(outcome).names).toEqual(['stuck']);
    expect(outcome).toMatchObject({ errors: ['halt'] });
    gate.resolve(undefined);
  });

  it('[DL-17] without abandonAfter the scope waits for a stubborn child as long as it takes', async () => {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const target = scope((s) => {
      s.spawn(stubborn('stuck', gate));
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target, { clock });
    await clock.advance(1_000_000);
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
  });

  const STUBBORN_WAIT_MS = 1_000_000_000;

  async function waitsWithoutLimit(options: ScopeOptions): Promise<void> {
    const gate = deferred<undefined>();
    const clock = manualClock();
    const seen: AbortSignal[] = [];
    const target = scope((s) => {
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
    expect(await pending).toEqual({ kind: 'ok', value: 1 });
  }

  it('[SD-01] abandonAfter Infinity waits for a stubborn child as long as it takes', async () => {
    await waitsWithoutLimit({ abandonAfter: Number.POSITIVE_INFINITY });
  });

  it('[SD-02] the scope defaults are named, and passing them equals leaving them out', async () => {
    const source: Record<string, unknown> = { ...(await import('../../kernel/src/scope.ts')) };
    expect(source['DEFAULT_ON_EXIT']).toBe('abort');
    expect(source['DEFAULT_ABANDON_AFTER']).toBe(Number.POSITIVE_INFINITY);
    await waitsWithoutLimit({
      onExit: source['DEFAULT_ON_EXIT'] as 'abort',
      abandonAfter: source['DEFAULT_ABANDON_AFTER'] as number,
    });
  });

  it('[DL-17] AbandonedWork is a defect class carrying its facts', () => {
    const abandoned = new AbandonedWork({ names: ['a', 'b'], ms: 250 });
    expect(abandoned).toBeInstanceOf(Error);
    expect(abandoned.name).toBe('AbandonedWork');
    expect(abandoned.names).toEqual(['a', 'b']);
    expect(abandoned.ms).toBe(250);
    expect(abandoned.message).toContain('a');
    expect(abandoned.message).toContain('b');
    expect(abandoned.message).toContain('250');
  });

  // ------------------------------------------------------------------ invalid options

  for (const value of ['detach', '', true]) {
    it(`[DL-28] an unknown onExit is refused when the scope is built: ${String(value)}`, () => {
      let called = false;
      expect(() =>
        scope(
          () => {
            called = true;
            return Promise.resolve(1);
          },
          { onExit: value as 'abort' },
        ),
      ).toThrow(RangeError);
      expect(called).toBe(false);
    });
  }

  for (const value of [0, -1, Number.NaN, Number.NEGATIVE_INFINITY, '100']) {
    it(`[DL-17] an abandonAfter that is not a positive number of milliseconds, or Infinity, is refused when the scope is built: ${String(value)}`, () => {
      expect(() => scope(() => Promise.resolve(1), { abandonAfter: value as number })).toThrow(
        RangeError,
      );
    });
  }

  // ------------------------------------------------------------------ types

  it('[DL-28] the scope op carries the body value, the declared errors and the deps', async () => {
    typeOnly(() => {
      const explicit = scope<number, NotFound, { db: Db }>(() => Promise.resolve(1));
      expectType<Op<number, NotFound, { db: Db }>>()(explicit);
      scope<number, NotFound, { db: Db }>((s) => {
        const inside = op<{ errors: NotFound; deps: { db: Db } }>('inside')(() =>
          Promise.resolve('x'),
        );
        expectType<Task<string, NotFound>>()(s.spawn(inside));
        const other = op<{ errors: Unrelated }>('other')(() => Promise.resolve('x'));
        // @ts-expect-error the scope does not declare this error
        s.spawn(other);
        return Promise.resolve(1);
      });
    });
    const missing = new NotFound({ id: '1' });
    const child = op<{ errors: NotFound }>('child')((ctx) => ctx.fail(missing));
    const host = op<{ errors: NotFound }>('host')((ctx) =>
      ctx.use(
        scope<number, NotFound>(async (s) => {
          await s.spawn(child).done;
          return 1;
        }),
      ),
    );
    expect(await settledPlain(host)).toEqual({
      kind: 'failure',
      error: missing,
    });
  });
});

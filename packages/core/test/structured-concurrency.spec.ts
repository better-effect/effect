import { AsyncLocalStorage } from 'node:async_hooks';
import { describe, expect, it } from '@rstest/core';
import { cancellation } from '../../kernel/src/internal/cancellation.ts';
import { op } from '../../kernel/src/op.ts';
import { causeOf } from '../../kernel/src/result.ts';
import type { Result } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { scope } from '../../kernel/src/scope.ts';
import type { Op } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { collectGarbage } from '../../kernel/test/support/garbage.ts';
import { afterTask } from '../../kernel/test/support/host-timers.ts';
import { stopAbortEvent } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  defectOf,
  failing,
  flush,
  onAbort,
  settledPlain,
  suppressedOf,
  throwNow,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { reasonRecorder } from '../../kernel/test/support/scope.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import { all, allSettled } from '../src/all.ts';
import { any, race } from '../src/race-any.ts';

const WAIT_MS = 10;
const CALLER = 'caller';
const REGRESSION_ID = 56;
const EXTERNAL = 'external';

interface ParentFailure {
  readonly code: string;
}

interface Starter {
  readonly name: string;
  readonly startId: string;
  readonly contextId: string;
  readonly start: (children: readonly Op<string>[]) => Op<unknown>;
}

interface FailingGroup {
  readonly name: string;
  readonly id: string;
  readonly offset: number;
  readonly start: (children: readonly Op<never, ParentFailure>[]) => Op<unknown, ParentFailure>;
}

interface Getter {
  readonly name: string;
  readonly firstId: number;
  readonly read: () => unknown;
}

interface ReasonCase {
  readonly name: string;
  readonly offset: number;
  readonly make: () => unknown;
}

interface StopPath {
  readonly name: string;
  readonly firstId: number;
  readonly kind: 'ok' | 'failure' | 'aborted';
  readonly start: (child: Op<never>, value: unknown) => Promise<Result<unknown, unknown>>;
}

interface InterruptedStop {
  readonly name: string;
  readonly firstId: number;
  readonly kind: 'failure' | 'defect';
  readonly start: (children: readonly Op<never>[], value: unknown) => Op<unknown, unknown>;
}

function spawnAll<A, E>(children: readonly Op<A, E>[]): Op<string, E> {
  return scope<string, E>(
    async (group) => {
      for (const child of children) {
        group.spawn(child);
      }
      return Promise.resolve('body');
    },
    { onExit: 'join' },
  );
}

async function rethrowWithGetter(raise: () => never, get: () => unknown): Promise<never> {
  const marker = defectOf(await settledPlain(scope<never>(raise, { onExit: 'join' })));
  if (typeof marker === 'object' && marker !== null) {
    Reflect.defineProperty(marker, 'error', { configurable: true, get });
  }
  return throwNow(marker);
}

function trappedProxy(): object {
  return new Proxy({}, { getPrototypeOf: () => throwNow(new Error('trap')) });
}

async function markerOfAnotherRun(): Promise<unknown> {
  const caught: unknown[] = [];
  const other = op<{ errors: string }>('other')(async (ctx) => {
    const inner = scope<never>(() => ctx.fail('inner'), { onExit: 'join' });
    caught.push(defectOf(await settledPlain(inner)));
  });
  await run(other);
  return caught[0];
}

function rejectingChild(reasons: unknown[]): Op<never> {
  return op('child')<never>(async (ctx) => {
    onAbort(ctx.signal, () => {
      reasons.push(ctx.signal.reason);
    });
    return untilAborted(ctx.signal);
  });
}

function nestedFail(
  start: (children: readonly Op<never, unknown>[]) => Op<unknown, unknown>,
): StopPath['start'] {
  return async (child, value) =>
    run(
      op<{ errors: unknown }>('parent')(async (ctx) =>
        ctx.use(start([child, scope<never, unknown>(() => ctx.fail(value), { onExit: 'join' })])),
      ),
    );
}

function carries(outcome: Result<unknown, unknown>, value: unknown): boolean {
  return outcome.kind === 'ok' || Object.is(causeOf(outcome), value);
}

function interruptingChild(reasons: unknown[], interrupt: () => void): Op<never> {
  return op('child')<never>(async (ctx) => {
    onAbort(ctx.signal, () => {
      reasons.push(ctx.signal.reason);
      interrupt();
    });
    return untilAborted(ctx.signal);
  });
}

function nestedStop(
  start: (children: readonly Op<never, unknown>[]) => Op<unknown, unknown>,
): InterruptedStop['start'] {
  return (children, value) =>
    op<{ errors: unknown }>('parent')(async (ctx) =>
      ctx.use(
        start([...children, scope<never, unknown>(() => ctx.fail(value), { onExit: 'join' })]),
      ),
    );
}

function isStopReason(reason: unknown, value: unknown): boolean {
  return value === undefined
    ? reason instanceof DOMException && reason.name === 'AbortError'
    : Object.is(reason, value);
}

const STARTERS: readonly Starter[] = [
  {
    name: 'scope',
    startId: 'SCF-01',
    contextId: 'SCF-02',
    start: (children) => spawnAll(children),
  },
  { name: 'all', startId: 'SCF-17', contextId: 'SCF-21', start: (children) => all(children) },
  {
    name: 'allSettled',
    startId: 'SCF-18',
    contextId: 'SCF-22',
    start: (children) => allSettled(children),
  },
  { name: 'race', startId: 'SCF-19', contextId: 'SCF-23', start: (children) => race(children) },
  { name: 'any', startId: 'SCF-20', contextId: 'SCF-24', start: (children) => any(children) },
];

const GROUPS: readonly FailingGroup[] = [
  { name: 'scope', id: 'SCF-06', offset: 0, start: (children) => spawnAll(children) },
  { name: 'all', id: 'SCF-08', offset: 1, start: (children) => all(children) },
  { name: 'allSettled', id: 'SCF-25', offset: 2, start: (children) => allSettled(children) },
];

const GETTERS: readonly Getter[] = [
  { name: 'throws', firstId: 26, read: () => throwNow(new Error('getter')) },
  { name: 'gives a new value on each read', firstId: 29, read: () => ({ code: 'other' }) },
];

const REASONS: readonly ReasonCase[] = [
  { name: 'NaN', offset: 0, make: () => Number.NaN },
  { name: 'a proxy with a getPrototypeOf trap', offset: 1, make: () => trappedProxy() },
  { name: 'the caught marker of another run', offset: 2, make: async () => markerOfAnotherRun() },
  {
    name: 'a SuppressedError',
    offset: 3,
    make: () => new SuppressedError(new Error('cleanup'), new Error('body')),
  },
];

const STOP_PATHS: readonly StopPath[] = [
  {
    name: 'fail in the scope body',
    firstId: 32,
    kind: 'failure',
    start: async (child, value) =>
      run(
        op<{ errors: unknown }>('parent')<never>(async (ctx) =>
          ctx.use(
            scope<never, unknown>(
              async (group) => {
                group.spawn(child);
                await Promise.resolve();
                return ctx.fail(value);
              },
              { onExit: 'join' },
            ),
          ),
        ),
      ),
  },
  {
    name: 'use in the scope body',
    firstId: 36,
    kind: 'failure',
    start: async (child, value) =>
      run(
        op<{ errors: unknown }>('parent')<never>(async (ctx) =>
          ctx.use(
            scope<never, unknown>(
              async (group) => {
                group.spawn(child);
                return ctx.use(failing(value));
              },
              { onExit: 'join' },
            ),
          ),
        ),
      ),
  },
  {
    name: 'fail in a spawned scope',
    firstId: 40,
    kind: 'failure',
    start: nestedFail((children) => spawnAll(children)),
  },
  {
    name: 'fail in a scope that all runs',
    firstId: 44,
    kind: 'failure',
    start: nestedFail((children) => all(children)),
  },
  {
    name: 'fail in a scope that allSettled runs',
    firstId: 48,
    kind: 'failure',
    start: nestedFail((children) => allSettled(children)),
  },
  {
    name: 'a failing sibling in a scope',
    firstId: 52,
    kind: 'failure',
    start: async (child, value) => run(spawnAll<never, unknown>([child, failing(value)])),
  },
  {
    name: 'a failing sibling in all',
    firstId: 56,
    kind: 'failure',
    start: async (child, value) => run(all([child, failing(value)])),
  },
  {
    name: 'the abort method of the scope',
    firstId: 60,
    kind: 'ok',
    start: async (child, value) =>
      run(
        scope(
          async (group) => {
            group.spawn(child);
            await group.abort(value);
            return 'body';
          },
          { onExit: 'join' },
        ),
      ),
  },
  {
    name: 'the signal of the caller',
    firstId: 64,
    kind: 'aborted',
    start: async (child, value) => {
      const caller = cancellation();
      const pending = run(spawnAll([child]), {}, { signal: caller.signal });
      caller.abort(value);
      return pending;
    },
  },
];

const INTERRUPTED_STOPS: readonly InterruptedStop[] = [
  {
    name: 'a failure in all',
    firstId: 69,
    kind: 'failure',
    start: (children, value) => all([...children, failing(value)]),
  },
  {
    name: 'a defect in all',
    firstId: 72,
    kind: 'defect',
    start: (children, value) => all([...children, throwing(value)]),
  },
  {
    name: 'a failure of the enclosing op in all',
    firstId: 75,
    kind: 'failure',
    start: nestedStop((children) => all(children)),
  },
  {
    name: 'a defect in allSettled',
    firstId: 78,
    kind: 'defect',
    start: (children, value) => allSettled([...children, throwing(value)]),
  },
  {
    name: 'a failure of the enclosing op in allSettled',
    firstId: 81,
    kind: 'failure',
    start: nestedStop((children) => allSettled(children)),
  },
];

const STOP_VALUES: readonly (readonly [string, unknown])[] = [
  ['a string', 'failed'],
  ['undefined', undefined],
  ['NaN', Number.NaN],
];

describe('caller abort events', () => {
  for (const [name, start, stopped, forged, later] of [
    ['all', (children: readonly Op<string>[]) => all(children), 'SCF-84', 'SCF-85', 'SCF-90'],
    [
      'allSettled',
      (children: readonly Op<string>[]) => allSettled(children),
      'SCF-86',
      'SCF-87',
      'SCF-91',
    ],
    ['scope', spawnAll<string, never>, 'SCF-88', 'SCF-89', 'SCF-92'],
  ] as const) {
    for (const [id, mode] of [
      [stopped, 'stopped'],
      [forged, 'forged'],
      [later, 'forged then real'],
    ] as const) {
      it(`[${id}] ${name} follows the caller signal when the abort event is ${mode} @D-38`, async () => {
        const caller = cancellation();
        const gate = deferred<undefined>();
        const reasons: unknown[] = [];
        const child = op('child')(async (ctx) => {
          onAbort(ctx.signal, () => {
            reasons.push(ctx.signal.reason);
          });
          await gate.promise;
          return ctx.signal.aborted ? throwNow(ctx.signal.reason) : 'done';
        });
        if (mode === 'stopped') {
          stopAbortEvent(caller.signal);
        }
        const target: Op<unknown> = start([child]);
        const pending = run(target, {}, { signal: caller.signal });
        if (mode !== 'stopped') {
          caller.signal.dispatchEvent(new Event('abort'));
        }
        const before = [...reasons];
        if (mode !== 'forged') {
          caller.abort(EXTERNAL);
        }
        gate.resolve(undefined);
        const outcome = await pending;
        expect(before).toStrictEqual([]);
        expect(reasons).toStrictEqual(mode === 'forged' ? [] : [EXTERNAL]);
        expect(outcome.kind).toBe(mode === 'forged' ? 'ok' : 'aborted');
        if (outcome.kind === 'aborted') {
          expect(outcome.reason).toBe(EXTERNAL);
        }
      });
    }
  }
});

function droppedRun(target: Op<unknown>): WeakRef<AbortSignal> {
  const caller = cancellation();
  settledProbe(run(target, {}, { signal: caller.signal }));
  return new WeakRef(caller.signal);
}

describe('caller signal retention', () => {
  const hung = op('hung')(async () => deferred<string>().promise);
  for (const [id, name, start] of [
    ['SCF-93', 'scope', (child: Op<string>): Op<unknown> => spawnAll([child])],
    ['SCF-94', 'all', (child: Op<string>): Op<unknown> => all([child])],
    ['SCF-95', 'allSettled', (child: Op<string>): Op<unknown> => allSettled([child])],
  ] as const) {
    it(`[${id}] ${name} that never ends does not keep the signal of its caller in memory @D-38`, async () => {
      const caller = droppedRun(start(hung));
      await collectGarbage();
      expect(caller.deref() === undefined).toBe(true);
    });
  }
});

describe('core structured concurrency conformance', () => {
  for (const starter of STARTERS) {
    it(`[${starter.startId}] [regression] ${starter.name} runs every child up to its first await before run returns @D-38`, async () => {
      const log: string[] = [];
      const gate = deferred<undefined>();
      const child = (label: string): Op<string> =>
        op('child')(async () => {
          log.push(`${label} first`);
          await gate.promise;
          return label;
        });
      const pending = run(starter.start([child('a'), child('b')]));
      log.push('after run');
      expect(log).toStrictEqual(['a first', 'b first', 'after run']);
      gate.resolve(undefined);
      expect((await pending).kind).toBe('ok');
    });

    it(`[${starter.contextId}] [regression] a child of ${starter.name} and its sub-op read the async context of the caller, also after each wait @D-38`, async () => {
      const storage = new AsyncLocalStorage<string>();
      const clock = manualClock();
      const gate = deferred<undefined>();
      const seen: (string | undefined)[] = [];
      const note = op('note')(async () => {
        seen.push(storage.getStore());
        return Promise.resolve();
      });
      const child = op('child')(async (ctx) => {
        seen.push(storage.getStore());
        await ctx.use(note);
        await ctx.sleep(WAIT_MS);
        seen.push(storage.getStore());
        await gate.promise;
        seen.push(storage.getStore());
        return 'done';
      });
      const pending = storage.run(CALLER, async () => run(starter.start([child]), {}, { clock }));
      await storage.run('releaser', async () => {
        await clock.advance(WAIT_MS);
        gate.resolve(undefined);
      });
      expect((await pending).kind).toBe('ok');
      expect(seen).toStrictEqual([CALLER, CALLER, CALLER, CALLER]);
    });
  }

  it('[B-Effect-coreconc01-96] [regression] a waiter resumes in its own async context, or in none, and not in the one of the resolver', async () => {
    const storage = new AsyncLocalStorage<string>();
    const gate = deferred<undefined>();
    const waiter = op('waiter')(async (ctx) => {
      const seen: (string | undefined)[] = [];
      await gate.promise;
      seen.push(storage.getStore());
      await Promise.resolve();
      seen.push(storage.getStore());
      const fired = deferred<undefined>();
      afterTask(() => {
        seen.push(storage.getStore());
        fired.resolve(undefined);
      });
      await fired.promise;
      await ctx.sleep(1);
      seen.push(storage.getStore());
      return seen;
    });
    const resolver = op('resolver')(async () => {
      gate.resolve(undefined);
      await Promise.resolve();
      return storage.getStore();
    });
    const inside = storage.run(CALLER, async () => run(waiter));
    const outside = run(waiter);
    const resolved = await storage.run('resolver', async () => run(resolver));
    expect(resolved).toStrictEqual({ kind: 'ok', value: 'resolver' });
    expect(await inside).toStrictEqual({ kind: 'ok', value: [CALLER, CALLER, CALLER, CALLER] });
    expect(await outside).toStrictEqual({
      kind: 'ok',
      value: [undefined, undefined, undefined, undefined],
    });
  });

  it('[SCF-03] a child sees the failure that the scope body raised with fail as its signal.reason @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const reasons: unknown[] = [];
    const parent = op<{ errors: ParentFailure }>('parent')<never>(async (ctx) =>
      ctx.use(
        scope<never, ParentFailure>(
          async (group) => {
            group.spawn(reasonRecorder('child', reasons));
            await Promise.resolve();
            return ctx.fail(failure);
          },
          { onExit: 'join' },
        ),
      ),
    );
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(failure);
  });

  it('[SCF-04] a child sees the failure of an op that the scope body used as its signal.reason @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const reasons: unknown[] = [];
    const parent = op<{ errors: ParentFailure }>('parent')<never>(async (ctx) =>
      ctx.use(
        scope<never, ParentFailure>(
          async (group) => {
            group.spawn(reasonRecorder('child', reasons));
            return ctx.use(failing(failure));
          },
          { onExit: 'join' },
        ),
      ),
    );
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(failure);
  });

  it('[SCF-05] [regression] a child sees a thrown object with an error field as that object, not as its field @D-38', async () => {
    const thrown = { error: 'inner', opName: 'parent' };
    const reasons: unknown[] = [];
    const target = scope(
      async (group) => {
        group.spawn(reasonRecorder('child', reasons));
        await Promise.resolve();
        return throwNow(thrown);
      },
      { onExit: 'join' },
    );
    expect(await run(target)).toStrictEqual({ kind: 'defect', defect: thrown });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(thrown);
  });

  for (const group of GROUPS) {
    it(`[${group.id}] a child of ${group.name} sees the failure that another child raised with fail of the enclosing op as its signal.reason @D-38`, async () => {
      const failure: ParentFailure = { code: 'F' };
      const reasons: unknown[] = [];
      const parent = op<{ errors: ParentFailure }>('parent')(async (ctx) =>
        ctx.use(
          group.start([
            reasonRecorder('child', reasons),
            scope<never, ParentFailure>(() => ctx.fail(failure), { onExit: 'join' }),
          ]),
        ),
      );
      expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
      expect(reasons).toHaveLength(1);
      expect(reasons[0]).toBe(failure);
    });
  }

  it('[SCF-07] a child sees the failure of an op that a spawned scope used through the enclosing op as its signal.reason @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const broken = failing(failure);
    const reasons: unknown[] = [];
    const parent = op<{ errors: ParentFailure }>('parent')(async (ctx) =>
      ctx.use(
        spawnAll<never, ParentFailure>([
          reasonRecorder('child', reasons),
          scope<never, ParentFailure>(async () => ctx.use(broken), { onExit: 'join' }),
        ]),
      ),
    );
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(failure);
  });

  it('[SCF-09] [regression] a body that throws a proxy with a getPrototypeOf trap still aborts and awaits its children @D-38', async () => {
    const hostile = trappedProxy();
    const log: string[] = [];
    const reasons: unknown[] = [];
    const child = op('child')(async (ctx) => {
      const aborted = deferred<undefined>();
      onAbort(ctx.signal, () => {
        reasons.push(ctx.signal.reason);
        aborted.resolve(undefined);
      });
      await aborted.promise;
      const cleanup = deferred<undefined>();
      afterTask(() => {
        cleanup.resolve(undefined);
      });
      await cleanup.promise;
      log.push('aborted');
      return 'ended';
    });
    const target = scope(
      async (group) => {
        group.spawn(child);
        await Promise.resolve();
        return throwNow(hostile);
      },
      { onExit: 'join' },
    );
    expect((await run(target)).kind).toBe('defect');
    expect(log).toStrictEqual(['aborted']);
    expect(reasons.map((reason) => Object.is(reason, hostile))).toStrictEqual([true]);
  });

  it('[SCF-10] [regression] a body that throws the defect of its child again ends with the failure, not with two defects @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const parent = op<{ errors: ParentFailure }>('parent')<never>(async (ctx) =>
      ctx.use(
        scope<never, ParentFailure>(
          async (group) => {
            const inner = scope<never, ParentFailure>(() => ctx.fail(failure), { onExit: 'join' });
            return throwNow(defectOf(await group.spawn(inner).done));
          },
          { onExit: 'join' },
        ),
      ),
    );
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
  });

  it('[SCF-11] [regression] two children of all that reject with one failure of the enclosing op end with that failure @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const parent = op<{ errors: ParentFailure }>('parent')(async (ctx) => {
      const shared = ctx.use(failing(failure));
      const waiting = scope<never, ParentFailure>(async () => shared, { onExit: 'join' });
      return ctx.use(all([waiting, waiting]));
    });
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
  });

  it('[SCF-12] [regression] a child that throws the defect of its sibling again ends with the failure, not with two defects @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const parent = op<{ errors: ParentFailure }>('parent')(async (ctx) =>
      ctx.use(
        scope<string, ParentFailure>(
          async (group) => {
            const first = group.spawn(
              scope<never, ParentFailure>(() => ctx.fail(failure), { onExit: 'join' }),
            );
            group.spawn(
              scope<never, ParentFailure>(async () => throwNow(defectOf(await first.done)), {
                onExit: 'join',
              }),
            );
            return Promise.resolve('body');
          },
          { onExit: 'join' },
        ),
      ),
    );
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
  });

  it('[SCF-13] [regression] a body that throws undefined after a child failed with undefined ends with that defect @D-38', async () => {
    const target = scope<never, undefined>(
      async (group) => {
        await group.spawn(failing(undefined)).done;
        return throwNow(undefined);
      },
      { onExit: 'join' },
    );
    const outcome = await run(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBeUndefined();
  });

  it('[SCF-14] a child of all that throws its abort reason again after a failure of undefined adds no defect @D-38', async () => {
    const reasons: unknown[] = [];
    const target = all([failing(undefined), reasonRecorder('child', reasons)]);
    expect(await run(target)).toStrictEqual({ kind: 'failure', error: undefined });
    expect(reasons.map((reason) => isStopReason(reason, undefined))).toStrictEqual([true]);
  });

  it('[SCF-15] a child of all that throws undefined after a failure of undefined ends all with that defect @D-38', async () => {
    const late = op('late')<never>(async (ctx) => {
      await rejectionOf(untilAborted(ctx.signal));
      return throwNow(undefined);
    });
    const outcome = await run(all([failing(undefined), late]));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBeUndefined();
  });

  for (const getter of GETTERS) {
    for (const group of GROUPS) {
      it(`[SCF-${String(getter.firstId + group.offset)}] a child of ${group.name} sees the first failure when a body replaces it with a getter that ${getter.name} @D-38`, async () => {
        const failure: ParentFailure = { code: 'F' };
        const reasons: unknown[] = [];
        const log: string[] = [];
        const child = op('child')<never>(async (ctx) => {
          const reason = await rejectionOf(untilAborted(ctx.signal));
          reasons.push(reason);
          await flush();
          log.push('cleaned');
          return throwNow(reason);
        });
        const read = (): unknown => {
          log.push('read');
          return getter.read();
        };
        const parent = op<{ errors: ParentFailure }>('parent')(async (ctx) =>
          ctx.use(
            group.start([
              child,
              scope<never, ParentFailure>(
                async () => rethrowWithGetter(() => ctx.fail(failure), read),
                { onExit: 'join' },
              ),
            ]),
          ),
        );
        expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
        expect(log).toStrictEqual(['cleaned']);
        expect(reasons).toHaveLength(1);
        expect(reasons[0]).toBe(failure);
      });
    }
  }

  for (const path of STOP_PATHS) {
    for (const reason of REASONS) {
      const id = path.firstId + reason.offset;
      const tag = id === REGRESSION_ID ? '[regression] ' : '';
      it(`[SCF-${String(id)}] ${tag}a child that rejects with its abort reason adds no defect when ${path.name} aborts it with ${reason.name} @D-38`, async () => {
        const value = await reason.make();
        const reasons: unknown[] = [];
        const outcome = await path.start(rejectingChild(reasons), value);
        expect({
          kind: outcome.kind,
          carried: carries(outcome, value),
          seen: reasons.map((seen) => Object.is(seen, value)),
        }).toStrictEqual({ kind: path.kind, carried: true, seen: [true] });
      });
    }
  }

  for (const stop of INTERRUPTED_STOPS) {
    for (const [offset, [name, value]] of STOP_VALUES.entries()) {
      it(`[SCF-${String(stop.firstId + offset)}] ${stop.name} with ${name} stays the ending, and the reason of each child, when the first abort listener aborts the caller @D-38`, async () => {
        const caller = cancellation();
        const reasons: unknown[] = [];
        const first = interruptingChild(reasons, () => {
          caller.abort(EXTERNAL);
        });
        const target = stop.start([first, rejectingChild(reasons)], value);
        const outcome = await run(target, {}, { signal: caller.signal });
        expect({
          kind: outcome.kind,
          carried: carries(outcome, value),
          lost: suppressedOf(outcome),
          seen: reasons.map((reason) => isStopReason(reason, value)),
        }).toStrictEqual({ kind: stop.kind, carried: true, lost: [EXTERNAL], seen: [true, true] });
      });
    }
  }

  it('[SCF-68] a cleanup that fails after an abort with a trapped proxy ends with the error of the cleanup @D-38', async () => {
    const hostile = trappedProxy();
    const cleanup = new Error('cleanup');
    const caller = cancellation();
    const target = op('child')<never>(async (ctx) => {
      const aborted = deferred<undefined>();
      onAbort(ctx.signal, () => {
        aborted.resolve(undefined);
      });
      await aborted.promise;
      return throwNow(new SuppressedError(cleanup, ctx.signal.reason));
    });
    const pending = run(target, {}, { signal: caller.signal });
    caller.abort(hostile);
    const outcome = await pending;
    expect(defectOf(outcome)).toBe(cleanup);
    expect(suppressedOf(outcome)?.map((lost) => Object.is(lost, hostile))).toStrictEqual([true]);
  });
});

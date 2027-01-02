import { describe, expect, it } from '@rstest/core';
import { cancellation } from '../../kernel/src/internal/cancellation.ts';
import { op } from '../../kernel/src/op.ts';
import { causeOf } from '../../kernel/src/result.ts';
import type { Result } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { scope } from '../../kernel/src/scope.ts';
import type { Op } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  defectOf,
  failing,
  onAbort,
  settledPlain,
  suppressedOf,
  throwNow,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { all, allSettled } from '../src/all.ts';
import {
  EXTERNAL,
  isStopReason,
  spawnAll,
  trappedProxy,
} from './support/structured-concurrency.ts';

const REGRESSION_ID = 56;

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

describe('core structured concurrency conformance', () => {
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

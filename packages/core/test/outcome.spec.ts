import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { map, orElse } from '../src/transform.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { classifiedBy } from '../../kernel/test/support/classified-by.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  abortAware,
  defectOf,
  failing,
  keysOf,
  reasonOf,
  returning,
  settledPlain,
  suppressedOf,
  throwNow,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { settleThenAbort, settleAborted } from '../../kernel/test/support/outcome.ts';
import { stackOf } from './support/outcome.ts';

async function rejecting(reason: unknown): Promise<never> {
  const pending = deferred<never>();
  pending.reject(reason);
  return pending.promise;
}

function disposer(fn: () => Promise<void>): AsyncDisposable & { touch: () => void } {
  return { [Symbol.asyncDispose]: fn, touch: () => undefined };
}

function explosion(message: string): {
  readonly thrower: () => never;
  readonly captured: () => { error?: Error; stack?: string | undefined };
} {
  const state: { error?: Error; stack?: string | undefined } = {};
  return {
    thrower: (): never => {
      const created = new Error(message);
      state.error = created;
      state.stack = created.stack;
      return throwNow(created);
    },
    captured: () => state,
  };
}

describe('core/outcome', () => {
  it('[B-Cause-coreconc01-05] a defect thrown by an op body keeps its native stack', async () => {
    const body = explosion('body');
    const outcome = await settledPlain(op('outcome-1276')<number>(() => body.thrower()));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(body.captured().error);
    expect(stackOf(defectOf(outcome))).toBe(body.captured().stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
  });

  it('[B-Cause-coreconc01-05] a defect thrown by an airlock classifier', async () => {
    const exploded = explosion('mapper');
    const target = classifiedBy(exploded.thrower, async () => rejecting('r'));
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(exploded.captured().error);
    expect(stackOf(defectOf(outcome))).toBe(exploded.captured().stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
  });

  it('[B-Cause-coreconc01-05] a defect thrown by a map callback', async () => {
    const exploded = explosion('map');
    const outcome = await settledPlain(map(returning(1), exploded.thrower));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(exploded.captured().error);
    expect(stackOf(defectOf(outcome))).toBe(exploded.captured().stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
  });

  it('[B-Cause-coreconc01-05] a defect thrown by an orElse handler', async () => {
    const exploded = explosion('handler');
    const outcome = await settledPlain(orElse(failing('x'), exploded.thrower));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(exploded.captured().error);
    expect(stackOf(defectOf(outcome))).toBe(exploded.captured().stack);
    expect(stackOf(defectOf(outcome))).toContain('outcome.spec.ts');
    const defect = defectOf(outcome);
    expect(defect instanceof AggregateError).toBe(false);
    expect(Object.getPrototypeOf(defect)).toBe(Error.prototype);
  });

  it('[B-Effect-coreconc01-74] a body that succeeds but whose finally throws is a defect, never ok', async () => {
    const cleanupError = new Error('cleanup');
    const target = op('target')(async () => {
      try {
        await Promise.resolve();
        return 'value';
      } finally {
        throwNow(cleanupError);
      }
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc01-74] a reporting step that throws after the body succeeded is a defect', async () => {
    const reported = new Error('R');
    const report = async (outcome: Result<number, never>): Promise<never> =>
      rejecting(outcome.kind === 'ok' ? reported : undefined);
    const target = op('target')(async (ctx) => {
      const o = await ctx.use(settle(returning(1)));
      await report(o);
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(reported);
  });

  it('[B-Effect-coreconc01-74] twenty thousand nested settle-and-rethrow layers finish', async () => {
    const last = new Error('LAST');
    let current: Op<unknown> = throwing(last);
    for (let layer = 0; layer < 20_000; layer += 1) {
      const inner = current;
      current = op('outcome-1359')(async (ctx) => {
        const o = await ctx.use(settle(inner));
        if (o.kind === 'defect') return throwNow(o.defect);
        return undefined;
      });
    }
    const outcome = await settledPlain(current);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(last);
  }, 60_000);

  it('[B-Effect-coreconc01-73] a typed failure followed by a throwing cleanup is a defect with the failure errors', async () => {
    const cleanupError = new Error('C');
    const target = op<{ errors: string }>('target')(async (ctx) => {
      await using guard = disposer(async () => rejecting(cleanupError));
      guard.touch();
      return ctx.fail('e1');
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect(suppressedOf(outcome)).toStrictEqual(['e1']);
    expect(defectOf(outcome) instanceof SuppressedError).toBe(false);
  });

  it('[B-Effect-coreconc01-73] a throwing reporter in a finally block after a typed failure', async () => {
    const reported = new Error('R');
    const target = op<{ errors: string }>('target')(async (ctx) => {
      try {
        await ctx.use(failing('e1'));
      } finally {
        await rejecting(reported);
      }
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(reported);
    expect(suppressedOf(outcome)).toStrictEqual(['e1']);
  });

  it('[B-Effect-coreconc01-73] several throwing cleanups after a failure keep the first as the defect and the rest as errors in order', async () => {
    const c1 = new Error('C1');
    const c2 = new Error('C2');
    const target = op<{ errors: string }>('target')(async (ctx) => {
      await using first = disposer(async () => rejecting(c2));
      await using second = disposer(async () => rejecting(c1));
      first.touch();
      second.touch();
      return ctx.fail('e1');
    });
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(c1);
    expect(suppressedOf(outcome)).toStrictEqual(['e1', c2]);
  });

  it('[B-Effect-coreconc01-73] an abort followed by a throwing cleanup still runs the outer cleanup', async () => {
    const c = new Error('C');
    const log: string[] = [];
    const inner = op('inner')(async (ctx) => {
      try {
        await untilAborted(ctx.signal);
      } finally {
        throwNow(c);
      }
    });
    const outer = op('outer')(async (ctx) => {
      try {
        await ctx.use(inner);
      } finally {
        log.push('outer');
      }
    });
    const outcome = await settleAborted(outer, 'halt');
    expect(log).toStrictEqual(['outer']);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(c);
    expect(suppressedOf(outcome)).toStrictEqual(['halt']);
  });

  function abortCleanupThrows(thrown: unknown): Op<never> {
    return op('outcome-1440')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } finally {
        throwNow(thrown);
      }
    });
  }

  it('[B-Effect-coreconc02-09] abort cleanup that throws an Error without cause gets the reason as its cause', async () => {
    const r1 = new Error('R1');
    const outcome = await settleAborted(abortCleanupThrows(new Error('boom')), r1);
    expect(outcome.kind).toBe('defect');
    const defect = defectOf(outcome);
    expect(defect).toBeInstanceOf(Error);
    expect(defect instanceof Error ? defect.message : undefined).toBe('boom');
    expect(defect instanceof Error ? defect.cause : undefined).toBe(r1);
    expect(suppressedOf(outcome)).toStrictEqual([r1]);
  });

  const causeRows: [string, unknown, (defect: unknown) => boolean][] = [
    ["new Error('a')", new Error('a'), (d) => d instanceof Error && d.cause === 'halt'],
    [
      "new Error('b', { cause: 'own' })",
      new Error('b', { cause: 'own' }),
      (d) => d instanceof Error && d.cause === 'own',
    ],
    ["'plain string'", 'plain string', (d) => d === 'plain string'],
    ['{ code: 3 }', { code: 3 }, (d) => typeof d === 'object' && d !== null && !('cause' in d)],
  ];
  for (const [label, thrown, causeIsRight] of causeRows) {
    it(`[B-Effect-coreconc02-09] the cause is only set when it is free and the thrown value is an Error: ${label}`, async () => {
      const outcome = await settleAborted(abortCleanupThrows(thrown), 'halt');
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(thrown);
      expect(suppressedOf(outcome)).toStrictEqual(['halt']);
      expect(causeIsRight(defectOf(outcome))).toBe(true);
    });
  }

  it('[B-Effect-coreconc01-73] lost endings reach settle through the library side channel and never pollute the thrown value', async () => {
    const c = new Error('C');
    const keysBefore = Object.keys(c);
    const source = op<{ errors: string }>('source')(async (ctx) => {
      await using guard = disposer(async () => rejecting(c));
      guard.touch();
      return ctx.fail('e1');
    });
    const wrapped = map(
      map(source, (v) => v),
      (v) => v,
    );
    const outcome = await settledPlain(wrapped);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(c);
    expect(suppressedOf(outcome)).toStrictEqual(['e1']);
    expect(Object.keys(c)).toStrictEqual(keysBefore);
    expect(Object.getOwnPropertySymbols(c)).toStrictEqual([]);
    const x = new Error('X');
    const plain = await settledPlain(throwing(x));
    expect(plain.kind).toBe('defect');
    expect('errors' in plain).toBe(false);
  });

  it('[B-Effect-coreconc01-73] a lost-ending record is used only for the very ending it was written for', async () => {
    const d1 = new Error('D1');
    const d2 = new Error('D2');
    const inner = op<{ errors: string }>('inner')(async (ctx) => {
      await using guard = disposer(async () => rejecting(d1));
      guard.touch();
      return ctx.fail('e1');
    });
    const outer = op<{ errors: string }>('outer')(async (ctx) => {
      expect(await rejectionOf(ctx.use(inner))).toBe(d1);
      return throwNow(d2);
    });
    const outcome = await settledPlain(outer);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(d2);
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc02-11] a rejection counts as an abort only when it is the signal reason', async () => {
    const reason = new Error('R');
    const other = new Error('O');
    const catching = op('catching')(async (ctx) => {
      await rejectionOf(untilAborted(ctx.signal));
      return throwNow(other);
    });
    const defect = await settleAborted(catching, reason);
    expect(defect.kind).toBe('defect');
    expect(defectOf(defect)).toBe(other);

    const rethrowing = op('rethrowing')(async (ctx) => {
      await rejectionOf(untilAborted(ctx.signal));
      return throwNow(ctx.signal.reason);
    });
    const aborted = await settleAborted(rethrowing, reason);
    expect(aborted).toStrictEqual({ kind: 'aborted', reason });
    expect(reasonOf(aborted)).toBe(reason);

    const gate = deferred<undefined>();
    const ignoring = op('ignoring')(async () => {
      await gate.promise;
      return 'late';
    });
    const controller = abortController();
    const late = await settleThenAbort(ignoring, controller, () => {
      controller.abort(reason);
      gate.resolve(undefined);
    });
    expect(late).toStrictEqual({ kind: 'ok', value: 'late' });
  });

  it('[B-Effect-coreconc01-73] precedence: a defect wins over a failure and a failure wins over an abort', async () => {
    const c = new Error('C');
    const withDefect = op<{ errors: string }>('withDefect')(async (ctx) => {
      await using guard = disposer(async () => rejecting(c));
      guard.touch();
      return ctx.fail('e1');
    });
    const first = await settledPlain(withDefect);
    expect(first.kind).toBe('defect');
    expect(defectOf(first)).toBe(c);
    expect(suppressedOf(first)).toStrictEqual(['e1']);

    const withFailure = op<{ errors: string }>('withFailure')(async (ctx) => {
      await using guard = disposer(async () => Promise.resolve());
      guard.touch();
      await ctx.use(settle(abortAware()));
      return ctx.fail('e1');
    });
    const second = await settleAborted(withFailure, 'halt');
    expect(second.kind).toBe('failure');
    expect(assertFailure(second)).toBe('e1');
    expect(suppressedOf(second)).toStrictEqual(['halt']);
  });

  it('[B-Effect-coreconc01-73] errors is absent, not empty, when nothing was lost', async () => {
    const outcomes = [
      await settledPlain(returning(1)),
      await settledPlain(failing('e')),
      await settledPlain(throwing(new Error('X'))),
      await settleAborted(abortAware(), 'halt'),
    ];
    expect(outcomes.map((o) => o.kind)).toStrictEqual(['ok', 'failure', 'defect', 'aborted']);
    for (const outcome of outcomes) {
      expect('errors' in outcome).toBe(false);
      expect(keysOf(outcome)).not.toContain('errors');
    }
  });
});

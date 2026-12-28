import { op, panic, run } from '@better-effect/kernel';
import type { RunContext, RunHook } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { resolvedFieldsOf } from '../src/internal/index.ts';

type Fields = ReturnType<typeof resolvedFieldsOf>;

const attemptOfBody = op('attemptOfBody')(async (ctx) => Promise.resolve(ctx.attempt));

function reading(found: Fields[]): RunHook {
  return async (_name, deps, ctx, next) => {
    found.push(resolvedFieldsOf(next, ctx));
    return next(deps);
  };
}

describe('resolved fields of a hook invocation', () => {
  it('[RFO-01] the hook gets the original context and reads the attempt with no false abort', async () => {
    const found: Fields[] = [];
    let given: RunContext | undefined;
    const ctx: RunContext = {
      attempt: 3,
      runHook: async (_name, deps, held, next) => {
        given = held;
        found.push(resolvedFieldsOf(next, held));
        return next(deps);
      },
    };
    expect(await attemptOfBody({}, ctx)).toStrictEqual({ kind: 'ok', value: 3 });
    expect(given).toBe(ctx);
    expect(found[0]?.attempt).toBe(3);
    expect(found[0]?.aborted(undefined)).toBe(false);
  });

  it('[RFO-02] two calls that overlap keep their own attempts', async () => {
    const found: number[] = [];
    const runHook: RunHook = async (_name, deps, ctx, next) => {
      await Promise.resolve();
      const fields = resolvedFieldsOf(next, ctx);
      found.push(fields?.attempt ?? 0);
      return next(deps);
    };
    await Promise.all([
      run(attemptOfBody, {}, { attempt: 1, runHook }),
      run(attemptOfBody, {}, { attempt: 2, runHook }),
    ]);
    expect(found.toSorted((left, right) => left - right)).toStrictEqual([1, 2]);
  });

  it('[RFO-03] the observation of a default context is frozen and holds attempt 1', async () => {
    const found: Fields[] = [];
    await run(attemptOfBody, {}, { runHook: reading(found) });
    expect(found[0]?.attempt).toBe(1);
    expect(Object.isFrozen(found[0])).toBe(true);
  });

  it('[RFO-04] a continuation with no metadata and no frame gives undefined', () => {
    expect(resolvedFieldsOf(() => 0)).toBeUndefined();
    expect(resolvedFieldsOf(() => 0, {})).toBeUndefined();
  });

  it('[RFO-05] a forwarded continuation knows the pre-abort reason by identity', async () => {
    const found: Fields[] = [];
    const reason = new Error('halt');
    const runHook: RunHook = async (_name, deps, ctx, next) => {
      found.push(resolvedFieldsOf(new Proxy(next, {}), ctx));
      return next(deps);
    };
    await run(attemptOfBody, {}, { signal: AbortSignal.abort(reason), runHook });
    expect(found[0]?.aborted(reason)).toBe(true);
    expect(found[0]?.aborted(new Error('halt'))).toBe(false);
  });

  it('[RFO-06] an unreadable descriptor with no frame gives null', () => {
    const unreadable = new Proxy(() => 0, {
      getOwnPropertyDescriptor: () => panic(new Error('unreadable')),
    });
    expect(resolvedFieldsOf(unreadable)).toBeNull();
  });

  it('[RFO-07] a hook that throws synchronously leaves no active frame', async () => {
    const boom = new Error('boom');
    const inside: Fields[] = [];
    let held: RunContext | undefined;
    const runHook: RunHook = (_name, _deps, ctx) => {
      held = ctx;
      inside.push(resolvedFieldsOf(() => 0, ctx));
      return panic(boom);
    };
    expect(await run(attemptOfBody, {}, { runHook })).toStrictEqual({
      kind: 'defect',
      defect: boom,
    });
    expect(inside[0]?.attempt).toBe(1);
    expect(resolvedFieldsOf(() => 0, held)).toBeUndefined();
  });
});

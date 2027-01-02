import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { err, ok } from '../../kernel/src/result.ts';
import type { Result } from '../../kernel/src/result.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import type { Op, RunContext } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';

class NotFound extends NamedError('NotFound')<{
  message: string;
  id: string;
}> {}

function failing(failure: unknown): Op<never, unknown, object> {
  return op<{ errors: unknown }>('run-311')(async (ctx) => {
    await Promise.resolve();
    return ctx.fail(failure);
  });
}

function lookup(failure: NotFound): Result<number, NotFound> {
  return err(failure);
}

function throwing(thrown: unknown): Op<never, never, object> {
  return op('run-331')<never>(async () => {
    await Promise.resolve();
    return throwNow(thrown);
  });
}

function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value).toSorted() : [];
}

function expectDefect(outcome: Result<unknown, unknown>, error: unknown): void {
  expect(outcome.kind).toBe('defect');
  expect(outcome.kind === 'defect' && Object.is(outcome.defect, error)).toBe(true);
}

describe('core/run', () => {
  it('[B-Effect-coreconc01-06] run resolves the value as an ok outcome', async () => {
    const one = op('one')(async () => Promise.resolve(1));
    const outcome = await run(one, {});
    expect(outcome).toStrictEqual({ kind: 'ok', value: 1 });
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
    expect(viaRun).toStrictEqual({ kind: 'ok', value: 8 });
    expect(direct).toStrictEqual({ kind: 'ok', value: 8 });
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
    expect(await run(bare)).toStrictEqual({ kind: 'ok', value: 'x' });
    expect(seenDeps).toBeDefined();
    expect(Object.keys(seenDeps ?? { sentinel: true })).toStrictEqual([]);
  });

  it('[B-Effect-coreconc01-06] extra keys in deps are accepted', async () => {
    let extra: unknown;
    const reader = op<{ deps: { a: number } }>('reader')(async ({ deps }) => {
      extra = Reflect.get(deps, 'b');
      return Promise.resolve(deps.a);
    });
    const given = { a: 1, b: 'extra' };
    expect(await run(reader, given)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(extra).toBe('extra');
  });

  it('[B-Effect-coreconc01-06] a hand-written function is run like any op', async () => {
    const fn: Op<number, never, { v: number }> = async (deps) => Promise.resolve(ok(deps.v + 1));
    expect(await run(fn, { v: 1 })).toStrictEqual({ kind: 'ok', value: 2 });
  });

  it('[B-Effect-coreconc01-06] a typed failure resolves as a failure outcome with the very error object', async () => {
    const failure = new NotFound({ message: 'nope', id: '1' });
    const failed = op<{ errors: NotFound }>('failed')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(failure);
    });
    const outcome = await run(failed);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && Object.is(outcome.error, failure)).toBe(true);
    expect(keysOf(outcome)).toStrictEqual(['error', 'kind']);
  });

  const failureRows: readonly (readonly [string, unknown])[] = [
    ['"text"', 'text'],
    ['0', 0],
    ['undefined', undefined],
    ['{ code: 1 }', { code: 1 }],
  ];

  for (const [label, failure] of failureRows) {
    it(`[B-Effect-coreconc01-06] any value can be the failure: ${label}`, async () => {
      const outcome = await run(failing(failure));
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && Object.is(outcome.error, failure)).toBe(true);
    });
  }

  it('[B-Result-coreother04-04] a typed failure is never wrapped, there is no OpFailure', async () => {
    const failure = new NotFound({ message: 'no such user', id: '7' });
    const failed = op<{ errors: NotFound }>('failed')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(failure);
    });
    const outcome = await run(failed);
    expect(outcome).toStrictEqual({ kind: 'failure', error: failure });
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
    const looked = lookup(failure);
    const unwrapping = op('unwrapping')(async () => {
      await Promise.resolve();
      if (looked.kind === 'failure') return throwNow(looked.error);
      return 1;
    });
    expectDefect(await run(unwrapping), failure);
  });

  it('[B-Result-coreother04-04] settle at the edge reports the same four kinds as run', async () => {
    const failure = new NotFound({ message: 'absent', id: '3' });
    const failed = op<{ errors: NotFound }>('failed')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(failure);
    });
    const outcome = await run(settle(failed), {});
    expect(outcome).toStrictEqual({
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
    expect(outcome).toStrictEqual({ kind: 'failure', error: problem });
    expect(outcome.kind === 'failure' && Object.is(outcome.error, problem)).toBe(true);
  });

  it('[B-Effect-coreconc01-06] a thrown Error resolves as a defect with the same object and its original stack', async () => {
    const boom = new Error('boom');
    const stackAtCreation = boom.stack;
    const crashing = op('crashing')<never>(async () => {
      await Promise.resolve();
      return throwNow(boom);
    });
    const outcome = await run(crashing);
    expectDefect(outcome, boom);
    expect(
      outcome.kind === 'defect' && outcome.defect instanceof Error ? outcome.defect.stack : '',
    ).toBe(stackAtCreation);
    expect(keysOf(outcome)).toStrictEqual(['defect', 'kind']);
  });

  const thrownRows: readonly (readonly [string, () => unknown])[] = [
    ['the object { message: "boom" }', () => ({ message: 'boom' })],
    ['the string "late"', () => 'late'],
    ['undefined', () => undefined],
    ['null', () => null],
    ['0', () => 0],
    ['a frozen plain object', () => Object.freeze({ frozen: true })],
  ];

  for (const [label, make] of thrownRows) {
    it(`[B-Effect-coreconc01-06] a thrown value that is not an Error is kept as it is: ${label}`, async () => {
      const thrown = make();
      expectDefect(await run(throwing(thrown)), thrown);
    });
  }

  it('[B-Effect-coreconc01-06] a hand-written op that throws synchronously still resolves a defect', async () => {
    const boom = new Error('sync');
    const fn: Op<never, never, object> = () => throwNow(boom);
    const returned = run(fn);
    expect(returned).toBeInstanceOf(Promise);
    expectDefect(await returned, boom);
  });

  it('[B-Effect-coreconc01-06] a hand-written op that returns a rejected promise resolves a defect', async () => {
    const rejected = { code: 'rejected' };
    const fn: Op<never, never, object> = async () => {
      const refused = deferred<never>();
      refused.reject(rejected);
      return refused.promise;
    };
    expectDefect(await run(fn), rejected);
  });
});

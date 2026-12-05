/* eslint-disable @typescript-eslint/prefer-promise-reject-errors, @typescript-eslint/only-throw-error, @typescript-eslint/unbound-method -- rejections and throws carry arbitrary values on purpose; unused parameters pin call shapes */
import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import { spy } from './support/ops.ts';

class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}

const toQueryFailed = (thrown: unknown): QueryFailed => new QueryFailed({ cause: thrown });

describe('core/airlock', () => {
  it('[B-Effect-coreconc01-12] a resolved call ends ok with the value and classify is not called', async () => {
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    expect(await run(pg(() => Promise.resolve(5)))).toEqual({
      kind: 'ok',
      value: 5,
    });
    expect(classify.calls).toHaveLength(0);
  });

  it.each([
    { returned: 'the number 7', value: 7, make: (): unknown => 7 },
    {
      returned: 'the undefined value',
      value: undefined,
      make: (): unknown => undefined,
    },
    {
      returned: 'a hand-made object with only a then method resolving 8',
      value: 8,
      make: (): unknown => ({
        // oxlint-disable-next-line unicorn/no-thenable -- the scenario needs a hand-made thenable
        then(onFulfilled: (value: number) => void): void {
          onFulfilled(8);
        },
      }),
    },
  ])(
    '[B-Effect-coreconc01-12] the call may return a plain value or a thenable: $returned',
    async ({ value, make }) => {
      const classify = spy(toQueryFailed);
      const pg = airlock({ classify: classify.fn });
      expect(await run(pg(make))).toEqual({ kind: 'ok', value });
      expect(classify.calls).toHaveLength(0);
    },
  );

  it('[B-Effect-coreconc01-12] a rejection goes through classify and the op fails with exactly what classify returned', async () => {
    const c = new Error('connection reset');
    const q = new QueryFailed({ cause: c });
    const classify = spy((thrown: unknown) => (thrown === c ? q : toQueryFailed(thrown)));
    const pg = airlock({ classify: classify.fn });
    const outcome = await run(pg(() => Promise.reject(c)));
    expect(outcome).toEqual({ kind: 'failure', error: q });
    expect(outcome.kind === 'failure' && outcome.error === q).toBe(true);
    expect(Object.is(q.cause, c)).toBe(true);
    expect(classify.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-12] a synchronous throw inside the call is classified the same way', async () => {
    const c = new Error('sync');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(
      pg(() => {
        throw c;
      }),
    );
    const outcome = await running;
    expect(outcome.kind).toBe('failure');
    if (outcome.kind === 'failure') {
      expect(outcome.error).toBeInstanceOf(QueryFailed);
      expect(Object.is(outcome.error.cause, c)).toBe(true);
    }
  });

  it.each([
    { label: 'the string "text"', thrown: 'text' },
    { label: 'undefined', thrown: undefined },
    { label: 'null', thrown: null },
    { label: '0', thrown: 0 },
    {
      label: 'a NamedError error instance',
      thrown: new QueryFailed({ cause: 'x' }),
    },
    { label: 'a plain object { code: 1 }', thrown: { code: 1 } },
  ])(
    '[B-Effect-coreconc01-12] any rejection value is handed to classify unchanged: $label',
    async ({ thrown }) => {
      const pg = airlock<unknown>({ classify: (value) => value });
      const outcome = await run(pg(() => Promise.reject(thrown)));
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && Object.is(outcome.error, thrown)).toBe(true);
    },
  );

  it('[B-Effect-coreconc01-12] the call and classify are each called with exactly one argument and no this', async () => {
    const seen: { who: string; count: number; self: unknown }[] = [];
    function call(this: unknown, ...args: unknown[]): Promise<number> {
      seen.push({ who: 'call', count: args.length, self: this });
      return seen.filter((entry) => entry.who === 'call').length === 1
        ? Promise.resolve(1)
        : Promise.reject(new Error('second'));
    }
    function classify(this: unknown, ...args: unknown[]): QueryFailed {
      seen.push({ who: 'classify', count: args.length, self: this });
      return toQueryFailed(args[0]);
    }
    const pg = airlock({ classify });
    await run(pg(call));
    await run(pg(call));
    expect(seen.filter((entry) => entry.who === 'call')).toEqual([
      { who: 'call', count: 1, self: undefined },
      { who: 'call', count: 1, self: undefined },
    ]);
    expect(seen.filter((entry) => entry.who === 'classify')).toEqual([
      { who: 'classify', count: 1, self: undefined },
    ]);
  });

  it('[new] the failure of an airlocked call fails the enclosing op through use', async () => {
    const c = new Error('boom');
    const log: string[] = [];
    const pg = airlock({ classify: toQueryFailed });
    const main = op<{ errors: QueryFailed }>('main')(async ({ use }) => {
      await use(pg(() => Promise.reject(c)));
      log.push('after use');
      return 1;
    });
    const outcome = await run(main);
    expect(outcome.kind).toBe('failure');
    if (outcome.kind === 'failure') {
      expect(outcome.error).toBeInstanceOf(QueryFailed);
      expect(Object.is(outcome.error.cause, c)).toBe(true);
    }
    expect(log).toEqual([]);
  });

  it('[new] a classify that throws ends the op as a defect with the thrown value', async () => {
    const m = { code: 1 };
    const pg = airlock<QueryFailed>({
      classify: () => {
        throw m;
      },
    });
    const outcome = await run(pg(() => Promise.reject(new Error('c'))));
    expect(outcome).toEqual({ kind: 'defect', defect: m });
    expect(outcome.kind === 'defect' && outcome.defect === m).toBe(true);
  });

  it('[new] a classify that throws for a synchronous throw of the call is a defect too', async () => {
    const k = new Error('classifier broke');
    const pg = airlock<QueryFailed>({
      classify: () => {
        throw k;
      },
    });
    const outcome = await run(
      pg(() => {
        throw new Error('c');
      }),
    );
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && outcome.defect === k).toBe(true);
  });

  it('[new] building the op calls nothing', () => {
    const call = spy(() => Promise.resolve(1));
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    pg(call.fn);
    expect(call.calls).toHaveLength(0);
    expect(classify.calls).toHaveLength(0);
  });

  it('[new] running the same op twice calls the call twice', async () => {
    const call = spy(() => Promise.resolve(1));
    const target = airlock({ classify: toQueryFailed })(call.fn);
    const first = await run(target);
    const second = await run(target);
    expect(call.calls).toHaveLength(2);
    expect(first.kind).toBe('ok');
    expect(second.kind).toBe('ok');
  });
});

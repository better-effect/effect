import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import { deferred } from './support/deferred.ts';
import { spy, throwNow } from './support/ops.ts';
import { thenableOf } from './support/thenable.ts';

class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}

const toQueryFailed = (thrown: unknown): QueryFailed => new QueryFailed({ cause: thrown });

async function rejecting(reason: unknown): Promise<never> {
  const pending = deferred<never>();
  pending.reject(reason);
  return pending.promise;
}

const RETURNED_VALUES = [
  { returned: 'the number 7', value: 7, make: (): unknown => 7 },
  {
    returned: 'the undefined value',
    value: undefined,
    make: (): unknown => undefined,
  },
  {
    returned: 'a hand-made object with only a then method resolving 8',
    value: 8,
    make: (): unknown => thenableOf(8),
  },
];

const REJECTION_VALUES = [
  { label: 'the string "text"', thrown: 'text' },
  { label: 'undefined', thrown: undefined },
  { label: 'null', thrown: null },
  { label: '0', thrown: 0 },
  {
    label: 'a NamedError error instance',
    thrown: new QueryFailed({ cause: 'x' }),
  },
  { label: 'a plain object { code: 1 }', thrown: { code: 1 } },
];

describe('core/airlock', () => {
  it('[B-Effect-coreconc01-12] a resolved call ends ok with the value and classify is not called', async () => {
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    expect(await run(pg(async () => Promise.resolve(5)))).toStrictEqual({
      kind: 'ok',
      value: 5,
    });
    expect(classify.calls).toHaveLength(0);
  });

  for (const row of RETURNED_VALUES) {
    it(`[B-Effect-coreconc01-12] the call may return a plain value or a thenable: ${row.returned}`, async () => {
      const classify = spy(toQueryFailed);
      const pg = airlock({ classify: classify.fn });
      expect(await run(pg(row.make))).toStrictEqual({ kind: 'ok', value: row.value });
      expect(classify.calls).toHaveLength(0);
    });
  }

  it('[B-Effect-coreconc01-12] a rejection goes through classify and the op fails with exactly what classify returned', async () => {
    const reset = new Error('connection reset');
    const queryFailed = new QueryFailed({ cause: reset });
    const classify = spy((thrown: unknown) =>
      thrown === reset ? queryFailed : toQueryFailed(thrown),
    );
    const pg = airlock({ classify: classify.fn });
    const outcome = await run(pg(async () => Promise.reject(reset)));
    expect(outcome).toStrictEqual({ kind: 'failure', error: queryFailed });
    expect(outcome.kind === 'failure' && outcome.error === queryFailed).toBe(true);
    expect(Object.is(queryFailed.cause, reset)).toBe(true);
    expect(classify.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-12] a synchronous throw inside the call is classified the same way', async () => {
    const syncError = new Error('sync');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(pg(() => throwNow(syncError)));
    const outcome = await running;
    expect(outcome.kind).toBe('failure');
    if (outcome.kind === 'failure') {
      expect(outcome.error).toBeInstanceOf(QueryFailed);
      expect(Object.is(outcome.error.cause, syncError)).toBe(true);
    }
  });

  for (const row of REJECTION_VALUES) {
    it(`[B-Effect-coreconc01-12] any rejection value is handed to classify unchanged: ${row.label}`, async () => {
      const pg = airlock<unknown>({ classify: (value) => value });
      const outcome = await run(pg(async () => rejecting(row.thrown)));
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && Object.is(outcome.error, row.thrown)).toBe(true);
    });
  }

  it('[B-Effect-coreconc01-12] the call and classify are each called with exactly one argument and no this', async () => {
    const seen: { who: string; count: number; self: unknown }[] = [];
    async function call(this: unknown, ...args: unknown[]): Promise<number> {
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
    expect(seen.filter((entry) => entry.who === 'call')).toStrictEqual([
      { who: 'call', count: 1, self: undefined },
      { who: 'call', count: 1, self: undefined },
    ]);
    expect(seen.filter((entry) => entry.who === 'classify')).toStrictEqual([
      { who: 'classify', count: 1, self: undefined },
    ]);
  });

  it('[new] the failure of an airlocked call fails the enclosing op through use', async () => {
    const boom = new Error('boom');
    const log: string[] = [];
    const pg = airlock({ classify: toQueryFailed });
    const main = op<{ errors: QueryFailed }>('main')(async (ctx) => {
      await ctx.use(pg(async () => Promise.reject(boom)));
      log.push('after use');
      return 1;
    });
    const outcome = await run(main);
    expect(outcome.kind).toBe('failure');
    if (outcome.kind === 'failure') {
      expect(outcome.error).toBeInstanceOf(QueryFailed);
      expect(Object.is(outcome.error.cause, boom)).toBe(true);
    }
    expect(log).toStrictEqual([]);
  });

  it('[new] a classify that throws ends the op as a defect with the thrown value', async () => {
    const thrownObject = { code: 1 };
    const pg = airlock<QueryFailed>({
      classify: () => throwNow(thrownObject),
    });
    const outcome = await run(pg(async () => Promise.reject(new Error('c'))));
    expect(outcome).toStrictEqual({ kind: 'defect', defect: thrownObject });
    expect(outcome.kind === 'defect' && outcome.defect === thrownObject).toBe(true);
  });

  it('[new] a classify that throws for a synchronous throw of the call is a defect too', async () => {
    const classifierBroke = new Error('classifier broke');
    const pg = airlock<QueryFailed>({
      classify: () => throwNow(classifierBroke),
    });
    const outcome = await run(pg(() => throwNow(new Error('c'))));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && outcome.defect === classifierBroke).toBe(true);
  });

  it('[new] building the op calls nothing', () => {
    const call = spy(async () => Promise.resolve(1));
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    const built = pg(call.fn);
    expect(typeof built).toBe('function');
    expect(call.calls).toHaveLength(0);
    expect(classify.calls).toHaveLength(0);
  });

  it('[new] running the same op twice calls the call twice', async () => {
    const call = spy(async () => Promise.resolve(1));
    const target = airlock({ classify: toQueryFailed })(call.fn);
    const first = await run(target);
    const second = await run(target);
    expect(call.calls).toHaveLength(2);
    expect(first.kind).toBe('ok');
    expect(second.kind).toBe('ok');
  });
});

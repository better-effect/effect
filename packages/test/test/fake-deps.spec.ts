import { inspect } from 'node:util';
import { op, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { typeOnly } from '../../kernel/test/support/expect-type.ts';
import { defectOf, returning, throwNow } from '../../kernel/test/support/ops.ts';
import { Unimplemented, fakeDeps } from '../src/index.ts';
import { thrownBy } from './support/thrown-by.ts';

interface Service {
  readonly one: Op<number>;
  readonly two: () => Op<number>;
  readonly three: AsyncIterable<number>;
}

interface AppDeps {
  readonly svc: Service;
  readonly db: { readonly users: { readonly find: (id: string) => string } };
  readonly phone: { readonly call: () => string };
  readonly pkg: { readonly name: () => string; readonly length: () => number };
  readonly region: string;
  readonly now: () => number;
}

class Counter {
  readonly #count = 7;

  read(): number {
    return this.#count;
  }
}

interface ScriptedDeps {
  readonly counter: Counter;
  readonly now: () => number;
  readonly note: string | undefined;
  readonly db: { readonly find: () => string };
  readonly rates: { readonly base: number; readonly twice: () => number };
  readonly mailer: {
    readonly limits: { readonly max: number };
    readonly sender: string | undefined;
  };
}

const readOne = op<{ deps: { svc: Service } }>('readOne')(async (ctx) => ctx.use(ctx.deps.svc.one));

const readTwo = op<{ deps: { svc: Service } }>('readTwo')(async (ctx) =>
  ctx.use(ctx.deps.svc.two()),
);

const readThree = op<{ deps: { svc: Service } }>('readThree')(async ({ deps }) => {
  const items: number[] = [];
  for await (const item of deps.svc.three) items.push(item);
  return items;
});

function expectUnimplemented(thrown: unknown, path: string): void {
  expect(thrown).toBeInstanceOf(Unimplemented);
  const fields = thrown instanceof Unimplemented && [thrown.name, thrown.path, thrown.message];
  expect(fields).toStrictEqual([
    'Unimplemented',
    path,
    `${path} is not scripted. Fix: add ${path} to the object passed to fakeDeps`,
  ]);
}

describe('test/fake-deps', () => {
  it('[B-Layer-coreconc02-10] a scripted op runs, and a missing method or stream is a defect that names it', async () => {
    const one = returning(123);
    const deps = fakeDeps<{ svc: Service }>({ svc: { one } });
    expect(deps.svc.one).toBe(one);
    expect(await run(readOne, deps)).toStrictEqual({ kind: 'ok', value: 123 });
    expectUnimplemented(defectOf(await run(readTwo, deps)), 'svc.two');
    expectUnimplemented(defectOf(await run(readThree, deps)), 'svc.three');
    expect(() => deps.svc.three[Symbol.asyncIterator]()).not.toThrow();
  });

  it('[FKD-01] each scripted value is the one that the test gave', () => {
    const counter = new Counter();
    const now = (): number => 5;
    const find = (): string => 'ada';
    const rates = {
      base: 2,
      twice(): number {
        return this.base * 2;
      },
    };
    const limits = { max: 3 };
    const deps = fakeDeps<ScriptedDeps>({
      counter,
      now,
      note: undefined,
      db: { find },
      rates,
      mailer: { limits, sender: undefined },
    });
    expect(deps.mailer.limits).toBe(limits);
    expect(deps.mailer.sender).toBeUndefined();
    expect(deps.counter).toBe(counter);
    expect(deps.counter.read()).toBe(7);
    expect(deps.now).toBe(now);
    expect(deps.note).toBeUndefined();
    expect(deps.db.find).toBe(find);
    expect(deps.rates.twice()).toBe(4);
  });

  it('[FKD-02] an unscripted dep throws on the call and not on the read', async () => {
    const deps = fakeDeps<AppDeps>();
    expect(() => deps.now).not.toThrow();
    expectUnimplemented(await thrownBy(() => deps.now()), 'now');
    expectUnimplemented(defectOf(await run(readOne, deps)), 'svc.one');
  });

  it('[FKD-03] the path of a nested member is dotted', async () => {
    const bare = {};
    Object.setPrototypeOf(bare, null);
    const empty = { db: bare, phone: {}, pkg: {} };
    for (const deps of [fakeDeps<AppDeps>(), fakeDeps<AppDeps>(empty)]) {
      expectUnimplemented(await thrownBy(() => deps.db.users.find('1')), 'db.users.find');
      expectUnimplemented(await thrownBy(() => deps.phone.call()), 'phone.call');
      expectUnimplemented(await thrownBy(() => deps.pkg.name()), 'pkg.name');
      expectUnimplemented(await thrownBy(() => deps.pkg.length()), 'pkg.length');
    }
  });

  it('[FKD-04] a fake can be awaited, printed, compared and copied', async () => {
    const deps = fakeDeps<AppDeps>({ svc: {} });
    const values: readonly unknown[] = [deps, deps.svc, deps.db];
    for (const value of values) {
      expect(await Promise.resolve(value)).toBe(value);
      expect(() => [inspect(value), String(value), JSON.stringify(value)]).not.toThrow();
      const mismatch = await thrownBy(() => {
        expect(value).toStrictEqual({ other: 1 });
      });
      expect(mismatch).toBeInstanceOf(Error);
      expect(mismatch).not.toBeInstanceOf(Unimplemented);
    }
    expect(Reflect.get(deps.db, 'asymmetricMatch')).toBeUndefined();
    expect(Object.keys({ ...deps })).toStrictEqual(['svc']);
  });

  it('[FKD-05] a frozen script works, a getter is read once, and its error leaves fakeDeps', async () => {
    let reads = 0;
    const deps = fakeDeps<AppDeps>(
      Object.freeze({
        db: Object.freeze({}),
        get region(): string {
          reads += 1;
          return 'eu';
        },
      }),
    );
    expect([deps.region, deps.region, reads]).toStrictEqual(['eu', 'eu', 1]);
    expectUnimplemented(await thrownBy(() => deps.db.users.find('1')), 'db.users.find');
    const broken = new Error('the getter broke');
    const hostile = {
      get region(): string {
        return throwNow(broken);
      },
    };
    expect(await thrownBy(() => fakeDeps<AppDeps>(hostile))).toBe(broken);
  });

  it('[FKD-06] the types refuse a wrong script, and the call site can give the deps type', async () => {
    typeOnly(() => [
      // @ts-expect-error -- "cache" is no dep of AppDeps
      fakeDeps<AppDeps>({ cache: {} }),
      // @ts-expect-error -- "region" is a string
      fakeDeps<AppDeps>({ region: 1 }),
      // @ts-expect-error -- "now" returns a number
      fakeDeps<AppDeps>({ now: () => 'late' }),
    ]);
    const outcome = await run(readOne, fakeDeps({ svc: { one: returning(1) } }));
    expect(outcome).toStrictEqual({ kind: 'ok', value: 1 });
  });
});

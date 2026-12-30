import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/core';
import type { StandardSchema } from '@better-effect/schema';
import { ConfigError, config } from '../src/index.ts';
import type { ConfigRecord, SourceFunction } from '../src/index.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';

interface Recorder {
  readonly schema: StandardSchema;
  readonly seen: unknown[];
}

function recorder(): Recorder {
  const seen: unknown[] = [];
  const validate = (value: unknown): { readonly value: unknown } => {
    seen.push(value);
    return { value };
  };
  return { schema: { '~standard': { version: 1, vendor: 'fixture', validate } }, seen };
}

function objectOf(value: unknown): object {
  return typeof value === 'object' && value !== null
    ? value
    : panic(new Error(`expected an object, got ${typeof value}`));
}

function fieldOf(value: unknown, key: string): unknown {
  return Reflect.get(objectOf(value), key);
}

function withoutPrototype(fields: ConfigRecord): object {
  const target = { ...fields };
  Reflect.setPrototypeOf(target, null);
  return target;
}

async function copyOf(source: ConfigRecord): Promise<object> {
  const { schema, seen } = recorder();
  assertOk(await run(config(schema, source)));
  expect(seen).toHaveLength(1);
  return objectOf(seen[0]);
}

function listWith(place: 'own' | 'hidden' | 'inherited', get: () => unknown): readonly unknown[] {
  const list: unknown[] = [];
  list.length = 1;
  list.push('last');
  const holder: object = place === 'inherited' ? {} : list;
  Object.defineProperty(holder, '0', { enumerable: place !== 'hidden', get });
  if (holder !== list) Reflect.setPrototypeOf(list, holder);
  return list;
}

class Level {
  readonly value: number = 3;
}

describe('config/snapshot', () => {
  it('[B-Config-coreother01-25] [regression] __proto__ and constructor are plain data, only own enumerable text keys are read, and Object.prototype does not change', async () => {
    const entries: readonly (readonly [string, unknown])[] = [
      ['__proto__', { polluted: true }],
      ['constructor', 'text'],
      ['own', 1],
    ];
    const source = Object.fromEntries(entries);
    Reflect.setPrototypeOf(source, { inherited: 'no' });
    Object.defineProperty(source, 'hidden', { value: 'no', enumerable: false });
    Reflect.set(source, Symbol('tag'), 'no');
    const copy = await copyOf(source);
    expect(Reflect.getPrototypeOf(copy)).toBeNull();
    expect(Reflect.ownKeys(copy)).toStrictEqual(['__proto__', 'constructor', 'own']);
    expect(Object.values(copy)).toStrictEqual([withoutPrototype({ polluted: true }), 'text', 1]);
    expect(Reflect.has({}, 'polluted')).toBe(false);
  });

  it('[CNFG-06] [regression] a getter is read once for each run', async () => {
    let topReads = 0;
    let nestedReads = 0;
    const source = {
      get level(): number {
        topReads += 1;
        return topReads;
      },
      group: {
        get size(): number {
          nestedReads += 1;
          return nestedReads * 10;
        },
      },
    };
    const { schema, seen } = recorder();
    const target = config(schema, source);
    const first = await run(target);
    expect(first.kind).toBe('ok');
    expect([topReads, nestedReads]).toStrictEqual([1, 1]);
    const second = await run(target);
    expect(second.kind).toBe('ok');
    expect([topReads, nestedReads]).toStrictEqual([2, 2]);
    expect(seen).toStrictEqual([
      withoutPrototype({ level: 1, group: withoutPrototype({ size: 10 }) }),
      withoutPrototype({ level: 2, group: withoutPrototype({ size: 20 }) }),
    ]);
  });

  it('[CNFG-07] [regression] the validator gets copies without a prototype at each level and arrays stay arrays', async () => {
    const inner = { name: 'first' };
    const list = [inner, ['deep']];
    const group = { list };
    const copy = await copyOf({ group });
    const groupCopy = fieldOf(copy, 'group');
    const listCopy = fieldOf(groupCopy, 'list');
    const innerCopy = fieldOf(listCopy, '0');
    expect(copy).toStrictEqual(
      withoutPrototype({
        group: withoutPrototype({ list: [withoutPrototype({ name: 'first' }), ['deep']] }),
      }),
    );
    expect(
      [copy, groupCopy, innerCopy].map((value) => Reflect.getPrototypeOf(objectOf(value))),
    ).toStrictEqual([null, null, null]);
    expect([Array.isArray(listCopy), Array.isArray(fieldOf(listCopy, '1'))]).toStrictEqual([
      true,
      true,
    ]);
    expect([groupCopy === group, listCopy === list, innerCopy === inner]).toStrictEqual([
      false,
      false,
      false,
    ]);
  });

  it('[CNFG-15] [regression] a getter that throws gives one issue at its path with the thrown value as the cause', async () => {
    const thrown = new Error('vault is sealed');
    const source = {
      HOST: 'a.local',
      database: {
        get password(): string {
          return throwNow(thrown);
        },
      },
    };
    const { schema, seen } = recorder();
    const failure = assertFailure(await run(config(schema, source)));
    expect(failure).toBeInstanceOf(ConfigError);
    expect(failure.issues).toStrictEqual([
      { message: 'the config value cannot be read', path: ['database', 'password'] },
    ]);
    expect(failure.cause).toBe(thrown);
    expect(seen).toStrictEqual([]);
  });

  it('[CNFG-16] [regression] a source that refers to itself gives one issue at the path of the cycle, with no cause', async () => {
    const group: Record<string, unknown> = { HOST: 'a.local' };
    group['self'] = group;
    const root: Record<string, unknown> = {};
    root['root'] = root;
    const { schema, seen } = recorder();
    const nested = assertFailure(await run(config(schema, { group })));
    const direct = assertFailure(await run(config(schema, root)));
    const message = 'the config value refers to itself';
    expect(nested).toBeInstanceOf(ConfigError);
    expect(nested.issues).toStrictEqual([{ message, path: ['group', 'self'] }]);
    expect(direct.issues).toStrictEqual([{ message, path: ['root'] }]);
    expect([Object.hasOwn(nested, 'cause'), Object.hasOwn(direct, 'cause')]).toStrictEqual([
      false,
      false,
    ]);
    expect(seen).toStrictEqual([]);
  });

  it('[CNFG-17] [regression] a URL, a Date and a class instance below the root keep their reference', async () => {
    const url = new URL('https://a.local/');
    const date = new Date(0);
    const level = new Level();
    const copy = await copyOf({ url, group: { date }, list: [level] });
    expect(fieldOf(copy, 'url')).toBe(url);
    expect(fieldOf(fieldOf(copy, 'group'), 'date')).toBe(date);
    expect(fieldOf(fieldOf(copy, 'list'), '0')).toBe(level);
  });

  it('[CNFG-18] [regression] undefined values are left out of objects but stay in arrays, and empty text and null stay', async () => {
    const copy = await copyOf({
      gone: undefined,
      empty: '',
      none: null,
      group: { gone: undefined, kept: 0 },
      list: ['a', undefined, 'b'],
    });
    expect(copy).toStrictEqual(
      withoutPrototype({
        empty: '',
        none: null,
        group: withoutPrototype({ kept: 0 }),
        list: ['a', undefined, 'b'],
      }),
    );
  });

  it('[CNFG-19] [regression] a function source that gives a value that is no object fails with an issue at the root', async () => {
    const { schema, seen } = recorder();
    const given: readonly unknown[] = [undefined, null, 'text', 7];
    for (const value of given) {
      // @ts-expect-error -- a source in plain JavaScript can give any value
      const source: SourceFunction = () => value;
      const failure = assertFailure(await run(config(schema, source)));
      expect(failure).toBeInstanceOf(ConfigError);
      expect(failure.issues).toStrictEqual([
        { message: 'the config source must give an object', path: [] },
      ]);
    }
    expect(seen).toStrictEqual([]);
  });

  it('[CNFG-25] [regression] one object at two places is no cycle and is copied at each place', async () => {
    const shared = { HOST: 'a.local' };
    const copy = await copyOf({ first: shared, second: shared });
    expect(copy).toStrictEqual(
      withoutPrototype({
        first: withoutPrototype({ HOST: 'a.local' }),
        second: withoutPrototype({ HOST: 'a.local' }),
      }),
    );
  });

  it('[CNFG-30] arrays skip inherited and hidden indices without calling getters', async () => {
    const reads: string[] = [];
    const give = (): string => {
      reads.push('read');
      return 'no';
    };
    const fail = (): never => throwNow(new Error('must not be read'));
    const copy = await copyOf({
      hidden: [listWith('hidden', give), listWith('hidden', fail)],
      inherited: [listWith('inherited', give), listWith('inherited', fail)],
      direct: listWith('inherited', give),
    });
    const skipped = [undefined, 'last'];
    expect(copy).toStrictEqual(
      withoutPrototype({
        hidden: [skipped, skipped],
        inherited: [skipped, skipped],
        direct: skipped,
      }),
    );
    expect(reads).toStrictEqual([]);
  });

  it('[CNFG-31] [regression] an own getter in an array is read once, and one that throws gives an issue at its index', async () => {
    let reads = 0;
    const copy = await copyOf({
      list: listWith('own', () => {
        reads += 1;
        return reads;
      }),
    });
    expect(copy).toStrictEqual(withoutPrototype({ list: [1, 'last'] }));
    expect(reads).toBe(1);
    const thrown = new Error('vault is sealed');
    const { schema, seen } = recorder();
    const list = listWith('own', () => throwNow(thrown));
    const failure = assertFailure(await run(config(schema, { list })));
    expect(failure.issues).toStrictEqual([
      { message: 'the config value cannot be read', path: ['list', 0] },
    ]);
    expect(failure.cause).toBe(thrown);
    expect(seen).toStrictEqual([]);
  });

  it('[CNFG-32] an object key that an earlier getter deletes is left out, also when the prototype has that key', async () => {
    const source: Record<string, unknown> = {};
    Reflect.setPrototypeOf(source, { late: 'inherited' });
    Object.defineProperty(source, 'first', {
      enumerable: true,
      get: () => {
        Reflect.deleteProperty(source, 'late');
        return 1;
      },
    });
    source['late'] = 'own';
    const copy = await copyOf(source);
    expect(copy).toStrictEqual(withoutPrototype({ first: 1 }));
  });

  it('[CNFG-42] an own key of a nested array that is no index is copied as data, and an index is read once', async () => {
    for (const key of ['meta', '01', '__proto__', '4294967295', '0']) {
      const reads: string[] = [];
      const list: unknown[] = [];
      const get = (): object => {
        reads.push(key);
        return { field: 'a' };
      };
      Object.defineProperty(list, key, { enumerable: true, get });
      const copied = objectOf(fieldOf(await copyOf({ list }), 'list'));
      const child: unknown = Object.getOwnPropertyDescriptor(copied, key)?.value;
      expect(Object.keys(copied)).toStrictEqual([key]);
      expect(child).toStrictEqual(withoutPrototype({ field: 'a' }));
      expect(Reflect.getPrototypeOf(objectOf(child))).toBeNull();
      expect(Array.isArray(copied)).toBe(true);
      expect(Reflect.getPrototypeOf(copied)).toBe(Array.prototype);
      expect(fieldOf(copied, 'length')).toBe(list.length);
      expect(reads).toStrictEqual([key]);
    }
  });
});

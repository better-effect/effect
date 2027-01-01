import { unreachable } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { isFunction } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import type { MemoKey, Memoized } from '../src/index.ts';
import { always, call, loader, succeed, throwNow } from './support/ops.ts';
import type { Loader } from './support/ops.ts';

const HOUR_MS = 60 * 60 * 1000;

interface InvalidKey {
  readonly value: object | symbol;
  readonly message: string;
}

const INVALID_KEYS: readonly InvalidKey[] = [
  {
    value: {},
    message: 'memo: a key must be a string, number, bigint, boolean, null or undefined; got object',
  },
  {
    value: () => 0,
    message:
      'memo: a key must be a string, number, bigint, boolean, null or undefined; got function',
  },
  {
    value: Symbol('k'),
    message: 'memo: a key must be a string, number, bigint, boolean, null or undefined; got symbol',
  },
];

type AnyKeyCall = (key: unknown) => Op<number, never, object>;

const takesAnyKey = (value: unknown): value is AnyKeyCall => isFunction(value);

type KeyPath = (
  source: Loader<MemoKey, number, never>,
) => Memoized<[key: MemoKey], number, never, object>;

const KEY_PATHS: readonly KeyPath[] = [
  (source) => memo(source.factory, { key: (key: MemoKey) => key, capacity: 1 }),
  (source) => memo((key: MemoKey) => source.factory(key), { capacity: 1 }),
];

describe('cache/memo keys', () => {
  it('[memo-keys:1] one primitive argument is its own key', async () => {
    const source = loader<number, string, never>((id) => succeed(`v-${String(id)}`));
    const memoized = memo((id: number) => source.factory(id));
    const results = [await call(memoized(1)), await call(memoized(1)), await call(memoized(2))];
    expect(source.loads).toStrictEqual([1, 2]);
    expect(results).toStrictEqual([
      { kind: 'ok', value: 'v-1' },
      { kind: 'ok', value: 'v-1' },
      { kind: 'ok', value: 'v-2' },
    ]);
  });

  it('[memo-keys:2] a factory with no arguments keeps one entry under undefined', async () => {
    const keys: MemoKey[] = [];
    const source = loader<undefined, string, never>(always(succeed('item')));
    const memoized = memo(() => source.factory(undefined), {
      capacity: 1,
      ttl: (_result, key) => {
        keys.push(key);
        return HOUR_MS;
      },
    });
    const results = [await call(memoized()), await call(memoized()), await call(memoized())];
    expect(source.loads).toHaveLength(1);
    expect(results).toStrictEqual(Array.from({ length: 3 }, () => ({ kind: 'ok', value: 'item' })));
    expect(keys).toStrictEqual([undefined]);
  });

  it('[memo-keys:3] every primitive value is its own key, compared with SameValueZero', async () => {
    const values: readonly MemoKey[] = [0, '1', 1, 1n, true, null, undefined, Number.NaN];
    const source = loader<MemoKey, number, never>((_key, load) => succeed(load));
    const memoized = memo((key: MemoKey) => source.factory(key));
    for (const [index, value] of values.entries()) {
      const own = { kind: 'ok', value: index + 1 };
      expect(await call(memoized(value))).toStrictEqual(own);
      expect(await call(memoized(value))).toStrictEqual(own);
    }
    expect(await call(memoized(-0))).toStrictEqual({ kind: 'ok', value: 1 });
    for (const [index, value] of values.entries()) {
      expect(await call(memoized(value))).toStrictEqual({ kind: 'ok', value: index + 1 });
    }
    expect(source.loads).toStrictEqual(values);
  });

  it('[memo-keys:4] [regression] an explicit key wins over the arguments', async () => {
    const keys: MemoKey[] = [];
    const source = loader<string, string, never>((label) => succeed(label));
    const memoized = memo(
      (prefix: string, index: number) => source.factory(`${prefix}+${String(index)}`),
      {
        key: (prefix, index) => `${prefix}:${String(index)}`,
        ttl: (_result, key) => {
          keys.push(key);
          return HOUR_MS;
        },
      },
    );
    await call(memoized('x', 1));
    await call(memoized('x', 1));
    await call(memoized('x', 2));
    expect(source.loads).toStrictEqual(['x+1', 'x+2']);
    expect(keys).toStrictEqual(['x:1', 'x:2']);
  });

  it('[memo-keys:4b] the key callback given at the memo call still decides the key', async () => {
    const options = { key: (id: string): string => id };
    const source = loader<string, string, never>((id) => succeed(`v-${id}`));
    const memoized = memo(source.factory, options);
    options.key = () => 'same';
    const results = [await call(memoized('a')), await call(memoized('b'))];
    expect(source.loads).toStrictEqual(['a', 'b']);
    expect(results).toStrictEqual([
      { kind: 'ok', value: 'v-a' },
      { kind: 'ok', value: 'v-b' },
    ]);
  });

  it('[memo-keys:4c] a key callback that returns undefined is used as the key', async () => {
    const keys: MemoKey[] = [];
    const source = loader<string, string, never>((id) => succeed(`v-${id}`));
    const memoized = memo(source.factory, {
      key: () => undefined,
      ttl: (_result, key) => {
        keys.push(key);
        return HOUR_MS;
      },
    });
    const results = [await call(memoized('a')), await call(memoized('b'))];
    expect(source.loads).toStrictEqual(['a']);
    expect(results).toStrictEqual([
      { kind: 'ok', value: 'v-a' },
      { kind: 'ok', value: 'v-a' },
    ]);
    expect(keys).toStrictEqual([undefined]);
  });

  it('[memo-keys:6] a key that is not a primitive memo key is a TypeError defect and leaves the cache untouched', async () => {
    for (const build of KEY_PATHS) {
      for (const invalid of INVALID_KEYS) {
        const source = loader<MemoKey, number, never>((_key, load) => succeed(load));
        const memoized = build(source);
        const untyped: unknown = memoized;
        const anyKey = takesAnyKey(untyped) ? untyped : unreachable();
        const primed = { kind: 'ok', value: 1 };
        expect(await call(memoized('a'))).toStrictEqual(primed);

        const rejected = await call(anyKey(invalid.value));
        expect(rejected.kind).toBe('defect');
        const defect = rejected.kind === 'defect' ? rejected.defect : undefined;
        expect(defect).toBeInstanceOf(TypeError);
        expect(defect instanceof TypeError ? defect.message : undefined).toBe(invalid.message);
        expect(source.loads).toStrictEqual(['a']);

        expect(await call(memoized('a'))).toStrictEqual(primed);
        expect(source.loads).toStrictEqual(['a']);
      }
    }
  });

  it('[memo-keys:7] [regression] a key function that throws ends the run with that defect', async () => {
    const boom = new Error('key boom');
    const source = loader<string, string, never>((id) => succeed(`v-${id}`));
    const memoized = memo(source.factory, {
      key: (id: string) => (id === 'bad' ? throwNow(boom) : id),
    });
    const failed = await call(memoized('bad'));
    expect(failed.kind === 'defect' ? failed.defect : undefined).toBe(boom);
    expect(source.loads).toStrictEqual([]);
    expect(await call(memoized('good'))).toStrictEqual({ kind: 'ok', value: 'v-good' });
    expect(source.loads).toStrictEqual(['good']);
  });

  it('[memo-keys:8] the package entry has no default key constant', async () => {
    const entry = await import('../src/index.ts');
    expect('DEFAULT_MEMO_KEY' in entry).toBe(false);
    expect(typeof entry.memo).toBe('function');
  });
});

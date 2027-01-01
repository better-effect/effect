import { describe, expect, it } from '@rstest/core';
import { panic } from '../src/panic.ts';
import { unwrap } from '../src/result.ts';
import type { Ok, Result } from '../src/result.ts';
import { settleSync } from '../src/settle-sync.ts';
import { expectEqual } from './support/expect-type.ts';
import { thrownBy } from './support/thrown-by.ts';

function keysOf(value: unknown): readonly PropertyKey[] {
  return typeof value === 'object' && value !== null
    ? Reflect.ownKeys(value).map(String).toSorted()
    : [];
}

function valueOfOk(result: Result<unknown, never>): unknown {
  return result.kind === 'ok' ? result.value : undefined;
}

function defectOfResult(result: Result<unknown, never>): unknown {
  return result.kind === 'defect' ? result.defect : undefined;
}

const NOT_ERRORS: readonly (readonly [string, unknown])[] = [
  ['a string', 'plain text'],
  ['the number 0', 0],
  ['undefined', undefined],
  ['null', null],
  ['a plain object', { code: 'bad' }],
  ['a symbol', Symbol('boom')],
];

describe('kernel/settle-sync', () => {
  it('[new] a call that returns gives an ok result with exactly the keys kind and value', () => {
    const result = settleSync(() => 42);
    expect(result).toStrictEqual({ kind: 'ok', value: 42 });
    expect(keysOf(result)).toStrictEqual(['kind', 'value']);
  });

  it('[new] a call that returns undefined gives ok with a value key holding undefined', () => {
    const result = settleSync(() => undefined);
    expect(result.kind).toBe('ok');
    expect(keysOf(result)).toStrictEqual(['kind', 'value']);
    expect(valueOfOk(result)).toBeUndefined();
  });

  it('[new] the ok value is the object the call returned', () => {
    const payload = { id: 7 };
    const result = settleSync(() => payload);
    expect(result.kind).toBe('ok');
    expect(Object.is(valueOfOk(result), payload)).toBe(true);
  });

  it('[new] a thrown Error is a defect holding that same Error, with exactly the keys kind and defect', () => {
    const boom = new Error('boom');
    const result = settleSync(() => panic(boom));
    expect(result.kind).toBe('defect');
    expect(Object.is(defectOfResult(result), boom)).toBe(true);
    expect(keysOf(result)).toStrictEqual(['defect', 'kind']);
  });

  for (const [label, thrown] of NOT_ERRORS) {
    it(`[new] a thrown value that is not an Error stays as it is in a defect: ${label}`, () => {
      const result = settleSync(() => panic(thrown));
      expect(result.kind).toBe('defect');
      expect(keysOf(result)).toStrictEqual(['defect', 'kind']);
      expect(Object.is(defectOfResult(result), thrown)).toBe(true);
    });
  }

  it('[new] a thrown abort-shaped DOMException is a defect, never aborted', () => {
    const stop = new DOMException('stop', 'AbortError');
    const result = settleSync(() => panic(stop));
    expect(result.kind).toBe('defect');
    expect(Object.is(defectOfResult(result), stop)).toBe(true);
  });

  it('[new] the call runs exactly once, at once, with no arguments', () => {
    const seen: (readonly unknown[])[] = [];
    const call = (...args: readonly unknown[]): number => {
      seen.push(args);
      return 1;
    };
    settleSync(call);
    expect(seen).toStrictEqual([[]]);
  });

  it('[new] work done before a throw stays done', () => {
    const log: string[] = [];
    const result = settleSync(() => {
      log.push('first');
      return panic(new Error('stop'));
    });
    expect(log).toStrictEqual(['first']);
    expect(result.kind).toBe('defect');
  });

  it('[new] a returned promise is the ok value and is not awaited, and a rejection does not become a defect', async () => {
    const later = async (): Promise<string> => await Promise.resolve('later');
    const kept = settleSync(later);
    expect(kept.kind).toBe('ok');
    const keptValue = valueOfOk(kept);
    expect(keptValue).toBeInstanceOf(Promise);
    expect(await keptValue).toBe('later');

    const failing = async (): Promise<never> => await Promise.reject(new Error('late'));
    const result = settleSync(failing);
    expect(result.kind).toBe('ok');
    const rejected = valueOfOk(result);
    expect(rejected).toBeInstanceOf(Promise);
    await expect(rejected).rejects.toThrow('late');
  });

  it('[new] settleSync inside settleSync gives the inner defect as the ok value of the outer result', () => {
    const boom = new Error('inner');
    const outer = settleSync(() => settleSync(() => panic(boom)));
    expect(outer.kind).toBe('ok');
    const inner = valueOfOk(outer);
    expect(inner).toStrictEqual({ kind: 'defect', defect: boom });
  });

  it('[new] unwrap gives the value of an ok result and throws the same object for a defect', async () => {
    const result = settleSync(() => 5);
    expect(result.kind === 'ok' ? unwrap(result) : undefined).toBe(5);

    const boom = new Error('strict');
    const thrown = await thrownBy(() => unwrap(settleSync(() => panic(boom))));
    expect(Object.is(thrown, boom)).toBe(true);
  });

  it('[ACL-08] the return type is ok of the call type or a defect, never a failure or an abort', () => {
    expectEqual<
      ReturnType<typeof settleSync<string>>,
      Ok<string> | { readonly kind: 'defect'; readonly defect: unknown }
    >();
    const typed: Result<number, never> = settleSync(() => 1);
    expect(typed.kind).toBe('ok');
    const settled = settleSync(() => 1);
    // @ts-expect-error -- a settleSync result is never a failure, so the comparison is refused
    expect(settled.kind === 'failure').toBe(false);
    // @ts-expect-error -- a settleSync result is never aborted, so the comparison is refused
    expect(settled.kind === 'aborted').toBe(false);
  });
});

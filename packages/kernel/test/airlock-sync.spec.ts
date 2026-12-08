import { describe, expect, it } from '@rstest/core';
import { airlockSync } from '../src/airlock-sync.ts';
import type { SyncResult } from '../src/airlock-sync.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';

function valueOfOk(result: SyncResult<unknown, unknown>): unknown {
  return result.kind === 'ok' ? result.value : undefined;
}

function errorOfFailure(result: SyncResult<unknown, unknown>): unknown {
  return result.kind === 'failure' ? result.error : undefined;
}

function defectOfResult(result: SyncResult<unknown, unknown>): unknown {
  return result.kind === 'defect' ? result.defect : undefined;
}

function lostErrorsOf(result: SyncResult<unknown, unknown>): readonly unknown[] {
  return result.kind === 'defect' ? (result.errors ?? []) : [];
}

function notMapped(): undefined {
  return undefined;
}

function recordingMapper(): {
  readonly seen: readonly unknown[];
  readonly toFailure: (thrown: unknown) => string;
} {
  const seen: unknown[] = [];
  const toFailure = (thrown: unknown): string => {
    seen.push(thrown);
    return 'mapped';
  };
  return { seen, toFailure };
}

const FALSY_ANSWERS: readonly (readonly [string, unknown])[] = [
  ['the number 0', 0],
  ['the empty string', ''],
  ['null', null],
  ['false', false],
];

const UNMAPPED_THROWS: readonly (readonly [string, unknown])[] = [
  ['an Error', new Error('boom')],
  ['a string', 'plain text'],
  ['the number 0', 0],
  ['undefined', undefined],
  ['null', null],
  ['a plain object', { code: 'bad' }],
];

describe('kernel/airlock-sync', () => {
  it('[new] a call that returns gives ok with exactly kind and value, holding the very object the call returned', () => {
    const payload = { id: 7 };
    const result = airlockSync(() => payload, notMapped);
    expect(result).toStrictEqual({ kind: 'ok', value: payload });
    expect(valueOfOk(result)).toBe(payload);
  });

  it('[new] a call that returns undefined gives ok with a value key holding undefined', () => {
    const result = airlockSync(() => undefined, notMapped);
    expect(result).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[new] a returning call runs once with no arguments and the mapper is not called', () => {
    const calls: (readonly unknown[])[] = [];
    const mapper = recordingMapper();
    const result = airlockSync((...args: readonly unknown[]) => {
      calls.push(args);
      return 1;
    }, mapper.toFailure);
    expect(result).toStrictEqual({ kind: 'ok', value: 1 });
    expect(calls).toStrictEqual([[]]);
    expect(mapper.seen).toStrictEqual([]);
  });

  it('[new] a throw the mapper maps is a failure holding the very value the mapper returned', () => {
    const mapped = { reason: 'bad json' };
    const result = airlockSync(
      (): unknown => JSON.parse('{'),
      (thrown) => (thrown instanceof SyntaxError ? mapped : undefined),
    );
    expect(result).toStrictEqual({ kind: 'failure', error: mapped });
    expect(errorOfFailure(result)).toBe(mapped);
  });

  it('[new] the mapper is called once, with the very value the call threw', () => {
    const boom = new Error('boom');
    const mapper = recordingMapper();
    const result = airlockSync(() => {
      throw boom;
    }, mapper.toFailure);
    expect(result).toStrictEqual({ kind: 'failure', error: 'mapped' });
    expect(mapper.seen).toHaveLength(1);
    expect(mapper.seen[0]).toBe(boom);
  });

  for (const [label, answer] of FALSY_ANSWERS) {
    it(`[new] only undefined means not mapped, so a falsy mapper answer is a failure: ${label}`, () => {
      const result = airlockSync(
        () => {
          throw new Error('boom');
        },
        () => answer,
      );
      expect(result).toStrictEqual({ kind: 'failure', error: answer });
    });
  }

  for (const [label, thrown] of UNMAPPED_THROWS) {
    it(`[new] a throw the mapper does not map is a defect holding the thrown value itself: ${label}`, () => {
      const result = airlockSync(() => {
        throw thrown;
      }, notMapped);
      expect(result).toStrictEqual({ kind: 'defect', defect: thrown });
      expect(Object.is(defectOfResult(result), thrown)).toBe(true);
    });
  }

  it('[new] an unmapped abort-shaped DOMException is a defect, never aborted', () => {
    const stop = new DOMException('stop', 'AbortError');
    const result = airlockSync(() => {
      throw stop;
    }, notMapped);
    expect(result.kind).toBe('defect');
    expect(defectOfResult(result)).toBe(stop);
  });

  it('[new] a mapper that throws gives a defect of its own error that lists the thrown value, and nothing escapes', () => {
    const original = new Error('from the call');
    const broken = new Error('from the mapper');
    const result = airlockSync(
      () => {
        throw original;
      },
      () => {
        throw broken;
      },
    );
    expect(result).toStrictEqual({ kind: 'defect', defect: broken, errors: [original] });
    expect(defectOfResult(result)).toBe(broken);
    expect(lostErrorsOf(result)[0]).toBe(original);
  });

  it('[new] a returned promise is the ok value, and its rejection does not pass through the door', async () => {
    const late = new Error('late');
    const pending = Promise.withResolvers<never>();
    const mapper = recordingMapper();
    const result = airlockSync((): unknown => pending.promise, mapper.toFailure);
    expect(result.kind).toBe('ok');
    expect(valueOfOk(result)).toBe(pending.promise);
    pending.reject(late);
    await expect(pending.promise).rejects.toBe(late);
    expect(mapper.seen).toStrictEqual([]);
  });

  it('[new] [regression] the result type has no aborted kind and takes its error type from the mapper', () => {
    expectEqual<SyncResult<number, string>['kind'], 'ok' | 'failure' | 'defect'>();
    expectEqual<Extract<SyncResult<number, string>, { readonly kind: 'aborted' }>, never>();
    typeOnly((toFailure: (thrown: unknown) => RangeError | undefined) => {
      const result = airlockSync(() => 1, toFailure);
      expectEqual<typeof result, SyncResult<number, RangeError>>();
      return result;
    });
  });
});

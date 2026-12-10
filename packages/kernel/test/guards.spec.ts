import { describe, expect, it } from '@rstest/core';
import { panic } from '../src/panic.ts';
import {
  errorCode,
  errorMessage,
  isArray,
  isBoolean,
  isFunction,
  isNonNegativeFinite,
  isNonNegativeInteger,
  isNonNegativeSafeInteger,
  isNumber,
  isPositiveSafeInteger,
  isRecord,
  isRecordOrArray,
  isString,
  outcomeMessage,
  propertyOf,
} from '../src/guards.ts';
import { err, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import type { UnknownFunction, UnknownRecord } from '../src/guards.ts';
import { expectEqual } from './support/expect-type.ts';

const PRIMITIVES: readonly unknown[] = Object.freeze([
  undefined,
  null,
  0,
  1,
  Number.NaN,
  '',
  'text',
  true,
  false,
  1n,
  Symbol('s'),
]);

class Plain {
  readonly field = 1;
}

function misjudged(
  guard: (value: unknown) => boolean,
  values: readonly unknown[],
  expected: boolean,
): readonly unknown[] {
  return values.filter((value) => guard(value) !== expected);
}

describe('isRecord', () => {
  it('[KG-01] plain objects, class instances, null-prototype and frozen objects are records', () => {
    expect(
      misjudged(
        isRecord,
        [{}, { a: 1 }, new Plain(), Object.create(null), Object.freeze({ b: 2 })],
        true,
      ),
    ).toStrictEqual([]);
    expect(misjudged(isRecord, [new Map(), new Date(0), new Error('e')], true)).toStrictEqual([]);
  });

  it('[KG-02] null, arrays, functions and primitives are not records', () => {
    expect(misjudged(isRecord, PRIMITIVES, false)).toStrictEqual([]);
    expect(
      misjudged(
        isRecord,
        [[], [1, 2], Object.freeze([]), () => 1, function named() {}, Plain],
        false,
      ),
    ).toStrictEqual([]);
  });

  it('[KG-03] isRecord narrows unknown to a read-only record of unknown values', () => {
    const value: unknown = { a: 1 };
    if (!isRecord(value)) return panic(new Error('expected a record'));
    expectEqual<typeof value, UnknownRecord>();
    expect(value['a']).toBe(1);
  });
});

describe('isRecordOrArray', () => {
  it('[KG-24] plain objects, class instances, null-prototype objects and arrays pass', () => {
    expect(
      misjudged(
        isRecordOrArray,
        [{}, { a: 1 }, new Plain(), Object.create(null), Object.freeze({ b: 2 }), new Map()],
        true,
      ),
    ).toStrictEqual([]);
    expect(misjudged(isRecordOrArray, [[], [1, 2], Object.freeze([])], true)).toStrictEqual([]);
  });

  it('[KG-25] null, functions and primitives do not pass', () => {
    expect(misjudged(isRecordOrArray, PRIMITIVES, false)).toStrictEqual([]);
    expect(misjudged(isRecordOrArray, [() => 1, function named() {}, Plain], false)).toStrictEqual(
      [],
    );
  });

  it('[KG-26] isRecordOrArray narrows unknown to a read-only record of unknown values', () => {
    const value: unknown = { a: 1 };
    if (!isRecordOrArray(value)) return panic(new Error('expected an object'));
    expectEqual<typeof value, UnknownRecord>();
    expect(value['a']).toBe(1);
  });
});

describe('isArray', () => {
  it('[KG-04] empty, frozen and filled arrays are arrays', () => {
    expect(
      misjudged(
        isArray,
        [[], [1], Array.of(1, 2), Object.freeze(['a']), Array.from({ length: 2 })],
        true,
      ),
    ).toStrictEqual([]);
  });

  it('[KG-05] array-likes, typed arrays, strings and records are not arrays', () => {
    expect(misjudged(isArray, PRIMITIVES, false)).toStrictEqual([]);
    expect(
      misjudged(
        isArray,
        [{ length: 0 }, { 0: 'a', length: 1 }, new Uint8Array(2), new Set([1])],
        false,
      ),
    ).toStrictEqual([]);
  });

  it('[KG-06] isArray narrows unknown to a read-only list of unknown items, not to any[]', () => {
    const value: unknown = [1, 'two'];
    if (!isArray(value)) return panic(new Error('expected an array'));
    expectEqual<typeof value, readonly unknown[]>();
    expect(value).toHaveLength(2);
  });
});

describe('isFunction', () => {
  it('[KG-07] arrows, declarations, generators, classes and bound functions are functions', () => {
    const bound = function named(this: unknown) {
      return this;
    }.bind(null);
    expect(
      misjudged(
        isFunction,
        [
          () => 1,
          function named() {},
          function* generator() {
            yield 1;
          },
          Plain,
          bound,
          Math.max,
        ],
        true,
      ),
    ).toStrictEqual([]);
  });

  it('[KG-08] objects, arrays and primitives are not functions, and the guard narrows to a callable type', () => {
    expect(misjudged(isFunction, PRIMITIVES, false)).toStrictEqual([]);
    expect(misjudged(isFunction, [{}, [], { call: () => 1 }, new Plain()], false)).toStrictEqual(
      [],
    );
    const value: unknown = () => 3;
    if (!isFunction(value)) return panic(new Error('expected a function'));
    expectEqual<typeof value, UnknownFunction>();
  });
});

describe('numeric guards', () => {
  it('[KG-09] isNonNegativeInteger accepts 0 and positive integers, even past the safe range', () => {
    expect(
      misjudged(isNonNegativeInteger, [0, -0, 1, 42, Number.MAX_SAFE_INTEGER, 2 ** 60, 1e21], true),
    ).toStrictEqual([]);
  });

  it('[KG-10] isNonNegativeInteger refuses negatives, fractions, NaN, infinities and non-numbers', () => {
    expect(
      misjudged(isNonNegativeInteger, [-1, 0.5, -0.5, Number.NaN, Infinity, -Infinity], false),
    ).toStrictEqual([]);
    expect(
      misjudged(isNonNegativeInteger, ['1', 1n, null, undefined, [1], { valueOf: () => 1 }], false),
    ).toStrictEqual([]);
  });

  it('[KG-11] isNonNegativeSafeInteger accepts 0 up to the largest safe integer and nothing past it', () => {
    expect(
      misjudged(isNonNegativeSafeInteger, [0, -0, 1, Number.MAX_SAFE_INTEGER], true),
    ).toStrictEqual([]);
    expect(
      misjudged(isNonNegativeSafeInteger, [Number.MAX_SAFE_INTEGER + 1, 2 ** 60, -1, 0.5], false),
    ).toStrictEqual([]);
    expect(
      misjudged(isNonNegativeSafeInteger, [Number.NaN, Infinity, '3', 3n, undefined], false),
    ).toStrictEqual([]);
  });

  it('[KG-12] isPositiveSafeInteger accepts 1 up to the largest safe integer and refuses 0', () => {
    expect(misjudged(isPositiveSafeInteger, [1, 2, Number.MAX_SAFE_INTEGER], true)).toStrictEqual(
      [],
    );
    expect(
      misjudged(isPositiveSafeInteger, [0, -0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1], false),
    ).toStrictEqual([]);
    expect(
      misjudged(isPositiveSafeInteger, [Number.NaN, Infinity, '1', 1n, null], false),
    ).toStrictEqual([]);
  });

  it('[KG-13] isNonNegativeFinite accepts 0, fractions and large finite numbers', () => {
    expect(
      misjudged(
        isNonNegativeFinite,
        [0, -0, 0.5, 1, 1e300, Number.MAX_VALUE, Number.MIN_VALUE],
        true,
      ),
    ).toStrictEqual([]);
  });

  it('[KG-14] isNonNegativeFinite refuses negatives, NaN, infinities and non-numbers', () => {
    expect(
      misjudged(isNonNegativeFinite, [-0.1, -1, Number.NaN, Infinity, -Infinity], false),
    ).toStrictEqual([]);
    expect(misjudged(isNonNegativeFinite, ['1', 1n, null, undefined, {}], false)).toStrictEqual([]);
  });

  it('[KG-15] each numeric guard narrows unknown to number', () => {
    const value: unknown = 5;
    if (isNonNegativeInteger(value)) expectEqual<typeof value, number>();
    if (isNonNegativeSafeInteger(value)) expectEqual<typeof value, number>();
    if (isPositiveSafeInteger(value)) expectEqual<typeof value, number>();
    if (isNonNegativeFinite(value)) expectEqual<typeof value, number>();
    expect(isNonNegativeInteger(value)).toBe(true);
  });
});

describe('propertyOf', () => {
  it('[KG-16] reads own, inherited and symbol-keyed properties of objects and arrays', () => {
    const key = Symbol('k');
    expect(propertyOf({ name: 'Boom' }, 'name', isString)).toBe('Boom');
    expect(propertyOf(new Error('e'), 'message', isString)).toBe('e');
    expect(propertyOf(new Plain(), 'field', isNumber)).toBe(1);
    expect(propertyOf({ [key]: 7 }, key, isNumber)).toBe(7);
    expect(propertyOf(['a', 'b'], 'length', isNumber)).toBe(2);
    expect(propertyOf({ run: isString }, 'run', isFunction)).toBe(isString);
  });

  it('[KG-17] a missing key, a primitive, a function, null or undefined gives undefined', () => {
    expect(propertyOf({}, 'missing', isString)).toBeUndefined();
    expect(propertyOf('text', 'length', isNumber)).toBeUndefined();
    expect(propertyOf(5, 'toFixed', isFunction)).toBeUndefined();
    expect(propertyOf(() => 1, 'name', isString)).toBeUndefined();
    expect(propertyOf(null, 'name', isString)).toBeUndefined();
    expect(propertyOf(undefined, 'name', isString)).toBeUndefined();
  });

  it('[KG-18] a getter that throws makes propertyOf throw the same error', () => {
    const boom = new Error('getter failed');
    const value = Object.defineProperty({}, 'bad', {
      get(): never {
        return panic(boom);
      },
    });
    expect(() => propertyOf(value, 'bad', isString)).toThrow(boom);
  });

  it('[KG-31] a property that fails the guard gives undefined', () => {
    expect(propertyOf({ name: 5 }, 'name', isString)).toBeUndefined();
    expect(propertyOf({ count: '5' }, 'count', isNumber)).toBeUndefined();
    expect(propertyOf(['a', 'b'], 'length', isString)).toBeUndefined();
    expect(propertyOf({ on: 'yes' }, 'on', isFunction)).toBeUndefined();
    expect(propertyOf({ flag: 1 }, 'flag', isBoolean)).toBeUndefined();
  });

  it('[KG-32] the result type is the guarded type or undefined', () => {
    const text = propertyOf({ name: 'Boom' }, 'name', isString);
    const run = propertyOf({ run: isString }, 'run', isFunction);
    const flag = propertyOf({ flag: true }, 'flag', isBoolean);
    expectEqual<typeof text, string | undefined>();
    expectEqual<typeof run, UnknownFunction | undefined>();
    expectEqual<typeof flag, boolean | undefined>();
    expect(text).toBe('Boom');
    expect(run).toBe(isString);
    expect(flag).toBe(true);
  });

  it('[KG-33] the guard is called once with the property value, and not called for a non-object', () => {
    const seen: unknown[] = [];
    const record = (candidate: unknown): candidate is number => {
      seen.push(candidate);
      return typeof candidate === 'number';
    };
    expect(propertyOf({ count: 3 }, 'count', record)).toBe(3);
    expect(seen).toStrictEqual([3]);
    expect(propertyOf({}, 'missing', record)).toBeUndefined();
    expect(seen).toStrictEqual([3, undefined]);

    const untouched: unknown[] = [];
    const never = (candidate: unknown): candidate is string => {
      untouched.push(candidate);
      return true;
    };
    expect(propertyOf(null, 'name', never)).toBeUndefined();
    expect(propertyOf(undefined, 'name', never)).toBeUndefined();
    expect(propertyOf('text', 'length', never)).toBeUndefined();
    expect(propertyOf(5, 'toFixed', never)).toBeUndefined();
    expect(propertyOf(() => 1, 'name', never)).toBeUndefined();
    expect(untouched).toStrictEqual([]);
  });

  it('[KG-34] a guard that throws makes propertyOf throw the same error', () => {
    const boom = new Error('guard failed');
    const throwing = (candidate: unknown): candidate is string => Object.is(candidate, panic(boom));
    expect(() => propertyOf({ name: 'x' }, 'name', throwing)).toThrow(boom);
  });
});

describe('string, number and boolean guards', () => {
  it('[KG-35] isString accepts empty and plain text and refuses everything else', () => {
    expect(misjudged(isString, ['', 'text', 'a b'], true)).toStrictEqual([]);
    expect(
      misjudged(
        isString,
        [
          ...PRIMITIVES.filter((value) => typeof value !== 'string'),
          Object('x'),
          [],
          ['x'],
          {},
          () => 'x',
        ],
        false,
      ),
    ).toStrictEqual([]);
  });

  it('[KG-36] isNumber accepts every number value and refuses everything else', () => {
    expect(
      misjudged(isNumber, [0, -0, 1, -1, 1.5, Number.NaN, Infinity, -Infinity], true),
    ).toStrictEqual([]);
    expect(
      misjudged(
        isNumber,
        [
          ...PRIMITIVES.filter((value) => typeof value !== 'number'),
          '1',
          '',
          1n,
          Object(1),
          [],
          [1],
          {},
        ],
        false,
      ),
    ).toStrictEqual([]);
  });

  it('[KG-37] isBoolean accepts true and false and refuses everything else', () => {
    expect(misjudged(isBoolean, [true, false], true)).toStrictEqual([]);
    expect(
      misjudged(
        isBoolean,
        [
          ...PRIMITIVES.filter((value) => typeof value !== 'boolean'),
          0,
          1,
          'true',
          'false',
          Object(true),
          [],
          {},
        ],
        false,
      ),
    ).toStrictEqual([]);
  });

  it('[KG-38] each guard narrows unknown to its own primitive type', () => {
    const text: unknown = 'a';
    const count: unknown = 1;
    const flag: unknown = true;
    if (isString(text)) expectEqual<typeof text, string>();
    if (isNumber(count)) expectEqual<typeof count, number>();
    if (isBoolean(flag)) expectEqual<typeof flag, boolean>();
    expect([isString(text), isNumber(count), isBoolean(flag)]).toStrictEqual([true, true, true]);
  });
});

describe('errorMessage', () => {
  it('[KG-19] an Error or Error subclass gives its message, also when it is empty', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage(new RangeError('out of range'))).toBe('out of range');
    expect(errorMessage(new Error(''))).toBe('');
  });

  it('[KG-20] any other value gives its string form', () => {
    expect(errorMessage('plain text')).toBe('plain text');
    expect(errorMessage(42)).toBe('42');
    expect(errorMessage(null)).toBe('null');
    expect(errorMessage(undefined)).toBe('undefined');
    expect(errorMessage(Symbol('s'))).toBe('Symbol(s)');
    expect(errorMessage({ message: 'not an error' })).toBe('[object Object]');
  });

  it('[KG-21] a value with no string form makes errorMessage throw a TypeError', () => {
    expect(() => errorMessage(Object.create(null))).toThrow(TypeError);
  });
});

describe('errorCode', () => {
  it('[KG-22] an Error with a string code gives that code', () => {
    expect(errorCode(Object.assign(new Error('missing'), { code: 'ENOENT' }))).toBe('ENOENT');
    expect(errorCode(Object.assign(new TypeError('bad'), { code: 'ERR_X' }))).toBe('ERR_X');
  });

  it('[KG-23] a code that is not a string, an Error with no code, or a non-Error value gives undefined', () => {
    expect(errorCode(Object.assign(new Error('n'), { code: 42 }))).toBeUndefined();
    expect(errorCode(new Error('none'))).toBeUndefined();
    expect(errorCode({ code: 'ENOENT' })).toBeUndefined();
    expect(errorCode('ENOENT')).toBeUndefined();
    expect(errorCode(null)).toBeUndefined();
  });
});

type Outcome = Result<number, { readonly message: string }>;

describe('outcomeMessage', () => {
  it('[KG-27] an ok outcome gives the empty string', () => {
    const outcome: Outcome = ok(1);
    expect(outcomeMessage(outcome)).toBe('');
  });

  it('[KG-28] a failure gives the message of its error', () => {
    const outcome: Outcome = err({ message: 'no such file' });
    expect(outcomeMessage(outcome)).toBe('no such file');
  });

  it('[KG-29] a defect or an abort gives the message of an Error, or the string form of another value', () => {
    const outcomes: readonly Outcome[] = [
      { kind: 'defect', defect: new TypeError('broken') },
      { kind: 'defect', defect: 'plain text' },
      { kind: 'aborted', reason: new Error('stopped') },
      { kind: 'aborted', reason: 42 },
    ];
    expect(outcomes.map(outcomeMessage)).toStrictEqual(['broken', 'plain text', 'stopped', '42']);
  });

  it('[KG-30] a defect with no string form makes outcomeMessage throw a TypeError', () => {
    const outcome: Outcome = { kind: 'defect', defect: Object.create(null) };
    expect(() => outcomeMessage(outcome)).toThrow(TypeError);
  });
});

import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { ParseError, formatIssues, jsonSchema } from '../src/index.ts';
import type { Issue } from '../src/index.ts';
import { validator, withConverter } from './support/validators.ts';

const DRAFT_2020_12 = 'https://json-schema.org/draft/2020-12/schema';
const DRAFT_07 = 'http://json-schema.org/draft-07/schema#';
const MAX_SHOWN = 80;
const UNREADABLE = '<unreadable>';

function callJSONSchema(...args: readonly unknown[]): void {
  Reflect.apply(jsonSchema, undefined, args);
}

function gotLine(path: readonly PropertyKey[], input: unknown): string {
  const issues: readonly Issue[] = [{ message: 'm', path }];
  return formatIssues(issues, { includeInput: true, input });
}

describe('schema/sync-doors', () => {
  it('[regression] [D-33] an unsupported target is a TypeError with the exact message, before the converter runs', () => {
    const person = withConverter(() => ({ type: 'object' }));
    expect(() => {
      callJSONSchema(person, { target: 'draft-04' });
    }).toThrow(new TypeError("jsonSchema: unsupported target 'draft-04'"));
    expect(person.calls).toHaveLength(0);
  });

  it('[regression] [D-33] a validator without the JSON Schema interface is a TypeError that names its vendor, strict or not', () => {
    const plain = validator<string>((value) => ({ value: String(value) }));
    const message = "jsonSchema: the 'fixture' validator does not implement Standard JSON Schema";
    for (const options of [undefined, { strict: true }]) {
      expect(() => {
        callJSONSchema(plain, options);
      }).toThrow(new TypeError(message));
    }
  });

  it('[regression] [D-33] a converter that throws gives only the $schema for both targets, and runs once per call', () => {
    const broken = withConverter(() => unreachable('cannot express'));
    expect(jsonSchema(broken)).toStrictEqual({ $schema: DRAFT_2020_12 });
    expect(broken.calls).toHaveLength(1);
    expect(jsonSchema(broken, { target: 'draft-07' })).toStrictEqual({ $schema: DRAFT_07 });
    expect(broken.calls).toHaveLength(2);
  });

  it('[regression] [D-33] strict mode lets the error of the converter reach the caller', () => {
    const broken = withConverter(() => unreachable('cannot express refine'));
    expect(() => jsonSchema(broken, { strict: true })).toThrow(
      /^unreachable: cannot express refine$/,
    );
    expect(broken.calls).toHaveLength(1);
  });

  it('[regression] [D-33] a converter that returns is called once with the target that was asked for', () => {
    const person = withConverter(() => ({ type: 'string' }));
    expect(jsonSchema(person, { target: 'draft-07' })).toStrictEqual({
      type: 'string',
      $schema: DRAFT_07,
    });
    expect(person.calls).toStrictEqual([{ target: 'draft-07' }]);
  });

  it('[regression] [D-32] a getter that throws prints <unreadable>, also on a deeper path', () => {
    const shallow = {
      get bad(): string {
        return unreachable('getter exploded');
      },
    };
    expect(gotLine(['bad'], shallow)).toBe(`bad: m, got ${UNREADABLE}`);
    const deep = {
      outer: {
        get inner(): string {
          return unreachable('deep getter exploded');
        },
      },
    };
    expect(gotLine(['outer', 'inner'], deep)).toBe(`outer.inner: m, got ${UNREADABLE}`);
  });

  it('[regression] [D-32] a toJSON that throws, a bigint inside an object and a cycle print <unreadable>', () => {
    const exploding = {
      value: {
        toJSON(): string {
          return unreachable('toJSON exploded');
        },
      },
    };
    const withBigint = { value: { big: 10n } };
    const loop: { self?: unknown } = {};
    loop.self = loop;
    for (const input of [exploding, withBigint, { value: loop }]) {
      expect(gotLine(['value'], input)).toBe(`value: m, got ${UNREADABLE}`);
    }
  });

  it('[D-32] a toJSON that gives no JSON text prints <unreadable>', () => {
    for (const result of [undefined, () => 1, Symbol('none')]) {
      const input = { value: { toJSON: () => result } };
      expect(gotLine(['value'], input)).toBe(`value: m, got ${UNREADABLE}`);
    }
  });

  it('[regression] [D-32] a nested member with no JSON text is left out of the printed object', () => {
    const input = { value: { inner: { toJSON: () => undefined } } };
    expect(gotLine(['value'], input)).toBe('value: m, got {}');
  });

  it('[SYN-01] a revoked proxy on the issue path prints <unreadable> @D-32', () => {
    const revocable = Proxy.revocable({}, {});
    revocable.revoke();
    const nested = (): string => gotLine(['a', 'b'], { a: revocable.proxy });
    const root = (): string => gotLine(['a'], revocable.proxy);
    expect(nested).not.toThrow();
    expect(root).not.toThrow();
    expect(nested()).toBe(`a.b: m, got ${UNREADABLE}`);
    expect(root()).toBe(`a: m, got ${UNREADABLE}`);
  });

  it('[SYN-02] a proxy whose property lookup throws prints <unreadable> @D-32', () => {
    const refusing = new Proxy(
      { b: 1 },
      { getOwnPropertyDescriptor: () => unreachable('lookup refused') },
    );
    const print = (): string => gotLine(['a', 'b'], { a: refusing });
    expect(print).not.toThrow();
    expect(print()).toBe(`a.b: m, got ${UNREADABLE}`);
  });

  it('[regression] [SYN-03] a proxy that reports no such property is printed with no value, and the value is not read @D-32', () => {
    let reads = 0;
    const hiding = new Proxy(
      { b: 1 },
      {
        getOwnPropertyDescriptor: () => undefined,
        get: () => {
          reads++;
          return unreachable('the value was read');
        },
      },
    );
    expect(gotLine(['a', 'b'], { a: hiding })).toBe('a.b: m');
    expect(reads).toBe(0);
  });

  it('[regression] [D-32] values print as plain text, strings in single quotes', () => {
    const input = {
      count: 12,
      nothing: null,
      missing: undefined,
      flag: true,
      big: 10n,
      tag: Symbol('tag'),
      text: 'plain',
      object: { a: 1 },
      list: [1, 2],
    };
    const expected: readonly (readonly [string, string])[] = [
      ['count', '12'],
      ['nothing', 'null'],
      ['missing', 'undefined'],
      ['flag', 'true'],
      ['big', '10'],
      ['tag', 'Symbol(tag)'],
      ['text', "'plain'"],
      ['object', '{"a":1}'],
      ['list', '[1,2]'],
    ];
    for (const [key, text] of expected) {
      expect(gotLine([key], input)).toBe(`${key}: m, got ${text}`);
    }
  });

  it('[regression] [D-32] a string or an object longer than 80 characters is cut at 80 with an ellipsis, and exactly 80 is not', () => {
    const long = 'a'.repeat(MAX_SHOWN + 20);
    const exact = 'b'.repeat(MAX_SHOWN);
    const wide = { text: 'c'.repeat(MAX_SHOWN + 20) };
    expect(gotLine(['long'], { long })).toBe(`long: m, got '${'a'.repeat(MAX_SHOWN)}…'`);
    expect(gotLine(['exact'], { exact })).toBe(`exact: m, got '${exact}'`);
    expect(gotLine(['wide'], { wide })).toBe(
      `wide: m, got ${JSON.stringify(wide).slice(0, MAX_SHOWN)}…`,
    );
  });

  it('[regression] [D-32] an issue whose path leads nowhere is printed alone, one line per issue', () => {
    const issues: readonly Issue[] = [
      { message: 'first', path: ['missing', 'deep'] },
      { message: 'second', path: ['present'] },
    ];
    expect(formatIssues(issues, { includeInput: true, input: { present: 1 } })).toBe(
      'missing.deep: first\npresent: second, got 1',
    );
  });

  it('[regression] [D-32] ParseError keeps its tag, wire form and Error base, and the class stays open', () => {
    const failure = new ParseError({
      issues: [{ message: 'bad', path: ['x'] }],
      message: 'x: bad',
    });
    expect(failure).toBeInstanceOf(Error);
    expect(failure.name).toBe('ParseError');
    // eslint-disable-next-line unicorn/prefer-structured-clone -- the spec reads the JSON wire form that toJSON writes, and structuredClone skips toJSON
    expect(JSON.parse(JSON.stringify(failure))).toStrictEqual({
      name: 'ParseError',
      issues: [{ message: 'bad', path: ['x'] }],
      message: 'x: bad',
    });
    expect(Object.isFrozen(ParseError)).toBe(false);
    expect(Object.isExtensible(ParseError)).toBe(true);
  });
});

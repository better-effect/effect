import { Buffer } from 'node:buffer';
import { describe, expect, it, rs } from '@rstest/core';
import { run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { decode, decodeJSON, ParseError } from '../src/index.ts';
import { expectType } from './support/expect-type.ts';
import { defectOf, throwNow } from '../../kernel/test/support/ops.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';
import { thenableOf } from '../../kernel/test/support/thenable.ts';
import { countingValidator, validator } from './support/validators.ts';
import { Event } from './airlocks/zod-fixtures.ts';

const INVALID_JSON_MESSAGE = 'the text is not valid JSON';

const Anything = validator<unknown>((value) => ({ value }));

const Successor = validator<unknown, number>((input) => ({
  value: typeof input === 'object' && input !== null ? Number(Reflect.get(input, 'a')) + 1 : 0,
}));

describe('schema/decodeJSON', () => {
  it("[DJ-01] valid JSON text ends ok with the schema's decoded output @DL-455", async () => {
    const decoded = decodeJSON(Successor)('{"a":1}');
    expectType<Op<number, ParseError>>()(decoded);
    expect(assertOk(await run(decoded))).toBe(2);
  });

  it('[DJ-02] text that is not JSON fails with one invalid-JSON issue and the schema is not called @DL-455', async () => {
    const counting = countingValidator<unknown>((value) => ({ value }));
    for (const text of ['{', '', '{"a":1']) {
      const failure = assertFailure(await run(decodeJSON(counting.schema)(text)));
      expect(failure).toBeInstanceOf(ParseError);
      expect(failure.issues).toStrictEqual([{ message: INVALID_JSON_MESSAGE, path: [] }]);
      expect(failure.message).toBe(INVALID_JSON_MESSAGE);
    }
    expect(counting.seen).toStrictEqual([]);
  });

  it('[DJ-03] a text that is not a string fails like invalid JSON and is not parsed @DL-455', async () => {
    const counting = countingValidator<unknown>((value) => ({ value }));
    const wrongTexts: readonly unknown[] = [null, 1, Buffer.from('1')];
    for (const text of wrongTexts) {
      // @ts-expect-error -- not a string, on purpose
      const failure = assertFailure(await run(decodeJSON(counting.schema)(text)));
      expect(failure).toBeInstanceOf(ParseError);
      expect(failure.issues).toStrictEqual([{ message: INVALID_JSON_MESSAGE, path: [] }]);
    }
    expect(counting.seen).toStrictEqual([]);
  });

  it('[DJ-04] JSON of the wrong shape fails with the issues and paths that decode reports @DL-455', async () => {
    const text = '{"at":"1970-01-01T00:00:00.000Z","tags":[1]}';
    const value: unknown = { at: '1970-01-01T00:00:00.000Z', tags: [1] };
    const expected = assertFailure(await run(decode(Event)(value)));
    const failure = assertFailure(await run(decodeJSON(Event)(text)));
    expect(failure).toBeInstanceOf(ParseError);
    expect(failure.issues).toStrictEqual(expected.issues);
    expect(failure.issues.map((issue) => issue.path)).toStrictEqual([['tags', 0]]);
  });

  it('[DJ-05] a validator that throws is a defect holding the thrown value @DL-455', async () => {
    const exploded = new Error('validator exploded');
    const broken = validator<unknown, string>(() => throwNow(exploded));
    const outcome = await run(decodeJSON(broken)('1'));
    expect(defectOf(outcome)).toBe(exploded);
  });

  it('[DJ-06] a thenable output is the ok value and is not awaited @DL-455', async () => {
    const thenable = thenableOf(1);
    const then = rs.spyOn(thenable, 'then');
    const schema = validator<unknown, PromiseLike<number>>(() => ({ value: thenable }));
    const outcome = await run(decodeJSON(schema)('1'));
    expect(assertOk(outcome) === thenable).toBe(true);
    expect(then).not.toHaveBeenCalled();
  });

  it('[DJ-07] a non-validator is refused at call time with a TypeError that names decodeJSON @DL-455', () => {
    // @ts-expect-error -- null is not a validator, on purpose
    expect(() => decodeJSON(null)).toThrow(
      new TypeError(
        "decodeJSON needs a Standard Schema validator (a '~standard.validate' function)",
      ),
    );
  });

  it('[DJ-08] the op is named decodeJSON @DL-455', () => {
    expect(decodeJSON(Anything)('1').name).toBe('decodeJSON');
  });

  it('[DJ-09] [regression] decode gets the raw string and does not parse it @DL-455', async () => {
    const counting = countingValidator<unknown>((value) => ({ value }));
    const outcome = await run(decode(counting.schema)('{"a":1}'));
    expect(assertOk(outcome)).toBe('{"a":1}');
    expect(counting.seen).toStrictEqual(['{"a":1}']);
  });
});

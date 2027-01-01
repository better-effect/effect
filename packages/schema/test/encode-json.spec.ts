import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { codec, encode, encodeJSON, ParseError } from '../src/index.ts';
import { expectType } from './support/expect-type.ts';
import { defectOf, throwNow } from '../../kernel/test/support/ops.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';
import { validator } from './support/validators.ts';
import { CODEC_FAULT, Event, FaultyCodec } from './airlocks/zod-fixtures.ts';

const UNSERIALIZABLE_MESSAGE =
  'the encoded value cannot be written as JSON because it has a cycle or a BigInt';
const NO_JSON_FORM_MESSAGE =
  'the encoded value has no JSON form because it is undefined, a function or a symbol';
const NO_ENCODE_MESSAGE =
  'encode needs a validator that can run backwards: wrap the schema in codec(schema, encodeFn)';

const Anything = validator<unknown>((value) => ({ value }));

function encodingTo(encoded: unknown) {
  return encodeJSON(codec(Anything, () => encoded))(null);
}

describe('schema/encodeJSON', () => {
  it('[EJ-01] a zod codec value becomes the JSON text of its encoded form @DL-455', async () => {
    const written = encodeJSON(Event)({ at: new Date(0), tags: ['a'] });
    expectType<Op<string, ParseError>>()(written);
    expect(assertOk(await run(written))).toBe('{"at":"1970-01-01T00:00:00.000Z","tags":["a"]}');
  });

  it('[EJ-02] a value the encoder reports as invalid fails with the ParseError of encode @DL-455', async () => {
    const wrong: unknown = { at: 'not a date', tags: ['a'] };
    // @ts-expect-error -- a value of the wrong shape, on purpose
    const expected = assertFailure(await run(encode(Event)(wrong)));
    // @ts-expect-error -- a value of the wrong shape, on purpose
    const failure = assertFailure(await run(encodeJSON(Event)(wrong)));
    expect(failure).toBeInstanceOf(ParseError);
    expect(failure.issues).toStrictEqual(expected.issues);
    expect(failure.message).toBe(expected.message);
  });

  it('[EJ-03] a codec function that throws is a defect, not a ParseError @DL-455', async () => {
    const outcome = await run(encodeJSON(FaultyCodec)(1));
    expect(defectOf(outcome)).toBe(CODEC_FAULT);
  });

  it('[EJ-04] a cycle and a BigInt fail with the unserializable issue @DL-455', async () => {
    const cycle: Record<string, unknown> = {};
    cycle['self'] = cycle;
    for (const encoded of [cycle, { count: BigInt(1) }]) {
      const failure = assertFailure(await run(encodingTo(encoded)));
      expect(failure).toBeInstanceOf(ParseError);
      expect(failure.issues).toStrictEqual([{ message: UNSERIALIZABLE_MESSAGE, path: [] }]);
    }
  });

  it('[EJ-05] an encoded value with no JSON form fails and does not succeed with undefined @DL-455', async () => {
    for (const encoded of [undefined, () => 1, Symbol('encoded')]) {
      const failure = assertFailure(await run(encodingTo(encoded)));
      expect(failure).toBeInstanceOf(ParseError);
      expect(failure.issues).toStrictEqual([{ message: NO_JSON_FORM_MESSAGE, path: [] }]);
    }
  });

  it('[EJ-06] a toJSON that throws a RangeError is a defect holding that value @DL-455', async () => {
    const fault = new RangeError('too deep');
    const outcome = await run(encodingTo({ toJSON: () => throwNow(fault) }));
    expect(defectOf(outcome)).toBe(fault);
  });

  it('[EJ-07] a non-validator is refused at call time with a TypeError that names encodeJSON @DL-455', () => {
    // @ts-expect-error -- null is not a validator, on purpose
    expect(() => encodeJSON(null)).toThrow(
      new TypeError(
        "encodeJSON needs a Standard Schema validator (a '~standard.validate' function)",
      ),
    );
  });

  it('[EJ-08] a validator that cannot run backwards is refused with the TypeError of encode @DL-455', () => {
    expect(() => encodeJSON(Anything)).toThrow(new TypeError(NO_ENCODE_MESSAGE));
  });

  it('[EJ-09] the op is named encodeJSON @DL-455', () => {
    expect(encodingTo('text').name).toBe('encodeJSON');
  });

  it('[EJ-10] a toJSON that throws a TypeError fails with the unserializable issue @DL-455', async () => {
    const fault = new TypeError('cannot be written');
    const failure = assertFailure(await run(encodingTo({ toJSON: () => throwNow(fault) })));
    expect(failure).toBeInstanceOf(ParseError);
    expect(failure.issues).toStrictEqual([{ message: UNSERIALIZABLE_MESSAGE, path: [] }]);
  });

  it('[EJ-11] [regression] encode still returns the encoded object and not text @DL-455', async () => {
    const outcome = await run(encode(Event)({ at: new Date(0), tags: ['a'] }));
    expect(assertOk(outcome)).toStrictEqual({ at: '1970-01-01T00:00:00.000Z', tags: ['a'] });
  });
});

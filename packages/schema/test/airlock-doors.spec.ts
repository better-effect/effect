import { getEventListeners } from 'node:events';
import { describe, expect, it } from '@rstest/core';
import { run, scope } from '@better-effect/core';
import { codec, decode, encode } from '../src/index.ts';
import { defectOf } from '../../kernel/test/support/ops.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { validator } from './support/validators.ts';

const NO_ENCODE_MESSAGE =
  'encode needs a validator that can run backwards: wrap the schema in codec(schema, encodeFn)';
const NOT_ZOD_MESSAGE = 'encode: a schema with vendor zod must be a zod/mini or zod schema';

const Plain = validator<string>((value) => ({ value: String(value) }));
const Paired = codec(Plain, (value) => value.toUpperCase());

const REFUSALS: readonly (readonly [string, () => unknown])[] = [
  // @ts-expect-error -- null is not a validator, on purpose
  ['decode', () => decode(null)],
  // @ts-expect-error -- null is not a validator, on purpose
  ['encode', () => encode(null)],
  // @ts-expect-error -- null is not a validator, on purpose
  ['codec', () => codec(null, (value: never) => value)],
];

function notStandardMessage(caller: string): string {
  return `${caller} needs a Standard Schema validator (a '~standard.validate' function)`;
}

describe('schema/airlock-doors', () => {
  it.each(REFUSALS)(
    '[D-32] [regression] %s refuses a non-validator with a TypeError that names the caller',
    (caller, call) => {
      expect(call).toThrow(new TypeError(notStandardMessage(caller)));
    },
  );

  it('[D-32] [regression] encode refuses a validator that cannot run backwards and says to wrap it in a codec', () => {
    expect(() => encode(Plain)).toThrow(new TypeError(NO_ENCODE_MESSAGE));
  });

  it('[D-32] [regression] a schema that claims vendor zod without being one ends in a defect holding a TypeError', async () => {
    const impostor = { '~standard': { ...Plain['~standard'], vendor: 'zod' } };
    const outcome = await run(encode(impostor)('anything'));
    expect(defectOf(outcome)).toStrictEqual(new TypeError(NOT_ZOD_MESSAGE));
  });

  it('[D-32] [regression] a codec shows only its standard key and its encode function stays on that one object', () => {
    expect(Object.keys(Paired)).toStrictEqual(['~standard']);
    expect(() => encode({ ...Paired })).toThrow(new TypeError(NO_ENCODE_MESSAGE));
    expect(() => encode(Object.create(Paired))).toThrow(new TypeError(NO_ENCODE_MESSAGE));
  });

  it('[D-32] [regression] the ops of decode and encode are named decode and encode', () => {
    expect(decode(Plain)('a').name).toBe('decode');
    expect(encode(Paired)('a').name).toBe('encode');
  });

  it('[D-32] [regression] finished decode and encode runs leave no abort listener on the caller signal', async () => {
    const counts = await run(
      scope(
        async ({ signal }) => {
          const before = getEventListeners(signal, 'abort').length;
          const decoded = assertOk(await run(decode(Plain)('a'), {}, { signal }));
          const encoded = assertOk(await run(encode(Paired)('a'), {}, { signal }));
          return { before, after: getEventListeners(signal, 'abort').length, decoded, encoded };
        },
        { onExit: 'join' },
      ),
    );
    const { before, after, decoded, encoded } = assertOk(counts);
    expect([decoded, encoded]).toStrictEqual(['a', 'A']);
    expect(after).toBe(before);
  });
});

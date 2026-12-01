/*
# Feature: schema/encode (packages/schema, src/encode.ts)

`encode(schema)(value)` is the way back of `decode`: from the program's value to the wire form (D-32 follow-up; the user decided the shape, schema.d.ts has no entry yet). Rules:
- Curried like decode: `encode(schema)(value)` returns an op; its typed failure is `ParseError`; it needs no deps.
- When the validator has its own encode (for `zod/mini` the two-way schemas made with `z.codec`, run through `z.encode`), the op uses it.
- For a validator that has no encode, the caller wraps it: `codec(schema, encodeFn)` pairs the validator with a function from the value to the wire form. `decode(codec(...))` still decodes with the wrapped validator.
- A throw from the validator's encode or from `encodeFn` is a defect (as in decode); the op races the run's abort signal (as in decode).
- `encode(schema)` throws a `TypeError` at once for something that is not a Standard Schema validator.
- Open (not a scenario, see DECISIONS-PENDING): what `encode` does with a validator that has no encode and is not wrapped in `codec`.

Background:
  Given the `zod/mini` codec `When = z.codec(z.iso.datetime(), z.date(), { decode, encode })` between an ISO string and a Date, and `Event = z.object({ at: When, tags: z.array(z.string()) })`

@D-32
Scenario: a zod codec encodes the program's value into the wire form
  Given the value `{ at: new Date(0), tags: ['a'] }`
  When `run(encode(Event)(value))` runs
  Then the outcome is ok with `{ at: '1970-01-01T00:00:00.000Z', tags: ['a'] }`

@D-32
Scenario: a value the codec cannot encode ends in a ParseError failure with flattened issues
  Given the value `{ at: 'not a date', tags: ['a'] }`
  When it is encoded
  Then the outcome kind is failure and its error is a ParseError
  And the issues contain one with path ['at']

@D-32
Scenario: a codec-wrapped validator without encode uses the supplied function
  Given a hand-written Standard Schema validator for `Money` that has no encode: it reads the wire form `{ cents: '5' }` (text) and yields `{ cents: 5 }` (number)
  And `codec(Money, (m) => ({ cents: String(m.cents) }))`
  When the value `{ cents: 5 }` is encoded
  Then the outcome is ok with `{ cents: '5' }`

@D-32
Scenario: the supplied function may answer asynchronously
  Given a `codec` whose function returns a promise of the wire form
  When a value is encoded
  Then the outcome is ok with the awaited wire form

@D-32
Scenario: a codec-wrapped validator still decodes with the wrapped validator
  Given the same `codec(Money, fn)`
  When `decode(thatCodec)({ cents: '5' })` runs
  Then the outcome is ok with `{ cents: 5 }` and `fn` was not called

@D-32
Scenario: a function that throws is a defect, not a ParseError
  Given a `codec` whose function throws `new Error('encoder exploded')`
  When a value is encoded
  Then the outcome kind is defect and the defect is that same Error object

@D-32
Scenario: a zod codec whose own encode throws is a defect
  Given a `z.codec` whose `encode` throws `new Error('bad codec')`
  When a value is encoded
  Then the outcome kind is defect and the defect is that same Error object

@D-32
Scenario: an already aborted signal means nothing is encoded
  Given a `codec` with a counting function and a run whose signal was aborted with reason R
  When the op runs
  Then the outcome kind is aborted with reason R and the function was never called

@D-32
Scenario: aborting while an async function is pending ends the run aborted at once
  Given a `codec` whose function returns a promise that stays pending
  When the op runs and the signal then aborts with reason R
  Then the outcome is aborted with reason R without waiting, and a later answer is ignored

@D-32
Scenario: building the op runs nothing and an encoder is reusable
  Given a counting `codec` and `encoder = encode(thatCodec)`
  When `encoder(v1)` and `encoder(v2)` are only built
  Then the function was called 0 times
  When both run
  Then it was called twice, once per value

@D-32
Scenario: something that is not a Standard Schema validator is refused when encode is called
  Given `{ parse: (x) => x }`, `null`, and an object whose `~standard` has no `validate`
  When each is passed to `encode`
  Then each call throws a TypeError at once, and each is a type error (type test)

@D-32
Scenario: the types of encode follow the schema
  Given `Event` above
  Then `encode(Event)` has the type `(value: { at: Date; tags: string[] }) => Op<{ at: string; tags: string[] }, ParseError, {}>` (type test)
  And passing a value of the wire form (an ISO string for `at`) is a type error
  And `codec(Money, fn)` is a Standard Schema validator of the same input and output types as `Money` (type test)

Unit tests are generated from this BDD description.
*/
/* rslint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
/* eslint-disable no-restricted-syntax -- project convention: zod/mini is imported as `z` */
/* oxlint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import * as z from 'zod/mini';
import { codec, decode, encode, ParseError } from '../src/index.ts';
import type { StandardSchema } from '../src/index.ts';
import { expectMutual, expectType, typeOnly } from './support/expect-type.ts';
import { defectOf, failureOf, reasonOf, valueOf } from './support/outcomes.ts';
import { deferred, flushAll, validator } from './support/validators.ts';

const When = z.codec(z.iso.datetime(), z.date(), {
  decode: (text) => new Date(text),
  encode: (date) => date.toISOString(),
});
const Event = z.object({ at: When, tags: z.array(z.string()) });

type MoneyWire = { readonly cents: string };
type MoneyValue = { readonly cents: number };

/** A validator without encode: reads the wire form (text) and yields the value (number). */
const Money = validator<MoneyWire, MoneyValue>((input) => {
  const text: unknown =
    typeof input === 'object' && input !== null ? Reflect.get(input, 'cents') : undefined;
  return typeof text === 'string'
    ? { value: { cents: Number(text) } }
    : { issues: [{ message: 'cents must be text', path: ['cents'] }] };
});

function toWire(money: MoneyValue): MoneyWire {
  return { cents: String(money.cents) };
}

describe('schema/encode', () => {
  it("[D-32] a zod codec encodes the program's value into the wire form", async () => {
    const outcome = await run(encode(Event)({ at: new Date(0), tags: ['a'] }));
    expect(valueOf(outcome)).toEqual({ at: '1970-01-01T00:00:00.000Z', tags: ['a'] });
  });

  it('[D-32] a value the codec cannot encode ends in a ParseError failure with flattened issues', async () => {
    const wrong: unknown = { at: 'not a date', tags: ['a'] };
    const outcome = await run(encode(Event)(wrong as never));
    const failure = failureOf(outcome);
    expect(failure).toBeInstanceOf(ParseError);
    expect(failure.issues.map((issue) => issue.path)).toContainEqual(['at']);
  });

  it('[D-32] a codec-wrapped validator without encode uses the supplied function', async () => {
    const outcome = await run(encode(codec(Money, toWire))({ cents: 5 }));
    expect(valueOf(outcome)).toEqual({ cents: '5' });
  });

  it('[D-32] the supplied function may answer asynchronously', async () => {
    const outcome = await run(
      encode(codec(Money, (money) => Promise.resolve(toWire(money))))({ cents: 7 }),
    );
    expect(valueOf(outcome)).toEqual({ cents: '7' });
  });

  it('[D-32] a codec-wrapped validator still decodes with the wrapped validator', async () => {
    let calls = 0;
    const wrapped = codec(Money, (money) => {
      calls += 1;
      return toWire(money);
    });
    const outcome = await run(decode(wrapped)({ cents: '5' }));
    expect(valueOf(outcome)).toEqual({ cents: 5 });
    expect(calls).toBe(0);
  });

  it('[D-32] a function that throws is a defect, not a ParseError', async () => {
    const exploded = new Error('encoder exploded');
    const broken = codec(Money, () => {
      throw exploded;
    });
    const outcome = await run(encode(broken)({ cents: 1 }));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(exploded);
  });

  it('[D-32] a zod codec whose own encode throws is a defect', async () => {
    const bad = new Error('bad codec');
    const faulty = z.codec(z.string(), z.number(), {
      decode: (text) => Number(text),
      encode: () => {
        throw bad;
      },
    });
    const outcome = await run(encode(faulty)(1));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(bad);
  });

  it('[D-32] an already aborted signal means nothing is encoded', async () => {
    let calls = 0;
    const counting = codec(Money, (money) => {
      calls += 1;
      return toWire(money);
    });
    const stop = new Error('stop');
    const controller = new AbortController();
    controller.abort(stop);
    const outcome = await run(encode(counting)({ cents: 1 }), {}, { signal: controller.signal });
    expect(reasonOf(outcome)).toBe(stop);
    expect(calls).toBe(0);
  });

  it('[D-32] aborting while an async function is pending ends the run aborted at once', async () => {
    const pendingAnswer = deferred<MoneyWire>();
    const slow = codec(Money, () => pendingAnswer.promise);
    const stop = new Error('stop');
    const controller = new AbortController();
    const running = run(encode(slow)({ cents: 1 }), {}, { signal: controller.signal });
    let settled = false;
    void running.then(() => {
      settled = true;
    });
    await flushAll();
    expect(settled).toBe(false);
    controller.abort(stop);
    await flushAll();
    expect(settled).toBe(true);
    pendingAnswer.resolve({ cents: 'late' });
    await flushAll();
    expect(reasonOf(await running)).toBe(stop);
  });

  it('[D-32] building the op runs nothing and an encoder is reusable', async () => {
    let calls = 0;
    const counting = codec(Money, (money) => {
      calls += 1;
      return toWire(money);
    });
    const encoder = encode(counting);
    const first = encoder({ cents: 1 });
    const second = encoder({ cents: 2 });
    expect(calls).toBe(0);
    expect(valueOf(await run(first))).toEqual({ cents: '1' });
    expect(valueOf(await run(second))).toEqual({ cents: '2' });
    expect(calls).toBe(2);
  });

  it('[D-32] something that is not a Standard Schema validator is refused when encode is called', () => {
    const notValidators: readonly unknown[] = [
      { parse: (value: unknown) => value },
      null,
      { '~standard': { version: 1, vendor: 'fixture' } },
    ];
    for (const candidate of notValidators) {
      expect(() => encode(candidate as never)).toThrow(TypeError);
    }
    typeOnly(() => {
      // @ts-expect-error -- not a Standard Schema validator
      encode({ parse: (value: unknown) => value });
    });
  });

  it('[D-32] the types of encode follow the schema', () => {
    const encoder = encode(Event);
    expectMutual<
      typeof encoder,
      (value: { at: Date; tags: string[] }) => Op<{ at: string; tags: string[] }, ParseError>
    >();
    expectType<StandardSchema<MoneyWire, MoneyValue>>()(codec(Money, toWire));
    typeOnly(() => {
      // @ts-expect-error -- the wire form (an ISO string for `at`) is not the value type
      encoder({ at: '1970-01-01T00:00:00.000Z', tags: [] });
    });
    expect(typeof encoder).toBe('function');
  });
});

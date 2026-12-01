/*
# Feature: schema/decode (packages/schema, src/decode.ts)

`decode(schema)` takes any Standard Schema validator (examples and tests use `zod/mini`) and returns a function from untrusted input to an op (D-32, schema.d.ts §3). Rules:
- Curried: `decode(schema)(input)`. There is no second argument and no option; abort-early, unknown-key policy and similar choices live in the schema.
- `decode(schema)` checks that `schema` is a Standard Schema validator and throws a `TypeError` at once if it is not. Everything else happens when the op runs, never when it is built.
- Running the op calls the validator's `validate` exactly once, awaits it when it returns a promise, and ends: ok with the validator's output; failure `ParseError` when the validator reports issues; defect when the validator throws or rejects (a broken validator is not bad input).
- The op races the run's abort signal: an already aborted signal means `validate` is not called, and an abort while an async `validate` is pending ends the run aborted at once and ignores the late answer.
- The op needs no deps and runs under any parent.

Background:
  Given the `zod/mini` schema `User = z.object({ name: z.string(), age: z.number() })` with custom messages

@D-32
Scenario: valid input ends ok with the validator's output
  Given the input `{ name: 'Ada', age: 36 }`
  When `run(decode(User)(input))` runs
  Then the outcome is ok and its value equals `{ name: 'Ada', age: 36 }`

@D-32
Scenario: the output of a transforming schema is what the op yields
  Given a schema that parses a numeric string into a number (`z.pipe(z.string(), z.transform(Number))`)
  When the input '42' is decoded
  Then the outcome is ok with the number 42, not the string

@D-32
Scenario: a validator that answers asynchronously is awaited
  Given a hand-written Standard Schema validator whose `validate` returns a promise of a value
  When its input is decoded
  Then the outcome is ok with that value, exactly like a synchronous validator

@D-32
Scenario: invalid input ends in a ParseError failure that lists every issue in the validator's order
  Given the input `{ name: 1, age: 'x' }`
  When it is decoded
  Then the outcome kind is failure and its error is a ParseError with name 'ParseError'
  And the error lists two issues, the first with path ['name'] and the second with path ['age']

@D-32
Scenario: the failure is a typed failure that a parent op can recover from by name
  Given `recover(decode(User)(input), { ParseError: () => fallbackUser })` and an invalid input
  When it runs
  Then the outcome is ok with `fallbackUser`
  And handling a tag that decode cannot fail with (for example 'NotFound') is a type error (type test)

@D-32
Scenario: building the op runs nothing, each run validates once, and a decoder is reusable
  Given a validator that counts its `validate` calls and `const decoder = decode(counting)`
  When `decoder('a')` and `decoder('b')` are only built
  Then the count is 0
  When the first op runs twice and the second op runs once
  Then the count is 3 and each run saw its own input

@D-32
Scenario: the validator is looked up when the op runs, not when the decoder is made
  Given `decoder = decode(schema)` and the schema's `validate` is replaced by another function before the op runs
  When the op runs
  Then the replacement is the one that was called

@D-32
Scenario: a validator that throws is a defect, not a ParseError
  Given a validator whose `validate` throws `new Error('validator exploded')` synchronously
  When its input is decoded
  Then the outcome kind is defect and the defect is that same Error object
  And no ParseError is produced

@D-32
Scenario: a validator that rejects is a defect
  Given a validator whose `validate` returns a promise rejected with the string 'boom'
  When its input is decoded
  Then the outcome kind is defect and the defect is 'boom'

@D-32
Scenario: an already aborted signal means the validator is never called
  Given a counting validator and a run whose signal was aborted with reason R before it started
  When the op runs
  Then the outcome kind is aborted with reason R and the count is 0

@D-32
Scenario: aborting while an async validator is pending ends the run aborted at once
  Given a validator whose promise stays pending until the test settles it
  When the op runs, then the signal aborts with reason R, and no timers or other events happen
  Then the outcome is aborted with reason R without waiting for the validator
  When the validator then settles with a value
  Then nothing changes: the late answer is ignored

@D-32
Scenario: a late failure of an abandoned validator does not leak
  Given the same pending validator, the run aborted, and then the validator's promise rejects
  When the event loop turns
  Then the process sees no unhandled rejection and the outcome stays aborted

@D-32
Scenario: abort-early is the schema's business: whatever issues the schema reports are all reported
  Given a schema built with `abort: true` on its first check, and an equivalent schema without it, both for the input 'A' with two failing checks
  When each is decoded
  Then the first outcome carries one issue and the second carries two
  And `decode(User)(input, { abortEarly: true })` is a type error (type test)

@D-32
Scenario: something that is not a Standard Schema validator is refused when decode is called
  Given the values `{ parse: (x) => x }`, `null`, a string, and an object whose `~standard` has no `validate` function
  When each is passed to `decode`
  Then each call throws a TypeError right away, before any input is given
  And passing them is also a type error (type test)

@D-32
Scenario: the op needs no deps and a parent that forgets ParseError does not compile
  Given `decode(User)(input)` of type `Op<{ name: string; age: number }, ParseError, {}>` (type test)
  When it is used inside `op<{ errors: NotFound }>('parent')` with `use`
  Then it is a type error that the parent does not declare ParseError
  And with `op<{ errors: ParseError | NotFound }>` it compiles and `use` yields the typed value

@D-32
Scenario: the input is read, never changed
  Given an input object frozen with `Object.freeze` (deeply) and a schema that accepts it
  When it is decoded
  Then the outcome is ok and the input is unchanged

Unit tests are generated from this BDD description.
*/
/* rslint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
/* eslint-disable no-restricted-syntax -- project convention: zod/mini is imported as `z` */
/* oxlint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
import { describe, expect, it } from '@rstest/core';
import { op, recover, run, NamedError } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import * as z from 'zod/mini';
import { decode, ParseError } from '../src/index.ts';
import type { Decoder } from '../src/index.ts';
import { expectMutual, expectType, typeOnly } from './support/expect-type.ts';
import { defectOf, failureOf, reasonOf, valueOf } from './support/outcomes.ts';
import {
  countingValidator,
  deferred,
  flushAll,
  rejectWith,
  validator,
} from './support/validators.ts';

class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}

const User = z.object({
  name: z.string('name must be text'),
  age: z.number('age must be a number'),
});
type UserValue = { name: string; age: number };

describe('schema/decode', () => {
  it('[D-32] valid input ends ok with the validator output', async () => {
    const outcome = await run(decode(User)({ name: 'Ada', age: 36 }));
    expect(valueOf(outcome)).toEqual({ name: 'Ada', age: 36 });
  });

  it('[D-32] the output of a transforming schema is what the op yields', async () => {
    const numeric = z.pipe(z.string(), z.transform(Number));
    const outcome = await run(decode(numeric)('42'));
    expect(valueOf(outcome)).toBe(42);
  });

  it('[D-32] a validator that answers asynchronously is awaited', async () => {
    const slow = validator<unknown, number>(() => Promise.resolve({ value: 7 }));
    expect(valueOf(await run(decode(slow)('x')))).toBe(7);
  });

  it("[D-32] invalid input ends in a ParseError failure that lists every issue in the validator's order", async () => {
    const outcome = await run(decode(User)({ name: 1, age: 'x' }));
    const failure = failureOf(outcome);
    expect(failure).toBeInstanceOf(ParseError);
    expect(failure.name).toBe('ParseError');
    expect(failure.issues.map((issue) => issue.path)).toEqual([['name'], ['age']]);
  });

  it('[D-32] the failure is a typed failure that a parent op can recover from by name', async () => {
    const fallback: UserValue = { name: 'anon', age: 0 };
    const recovered = recover(decode(User)({ name: 1 }), { ParseError: () => fallback });
    expect(valueOf(await run(recovered))).toEqual(fallback);
    typeOnly(() => {
      // @ts-expect-error -- decode cannot fail with NotFound, so handling it is a type error
      recover(decode(User)({}), { NotFound: () => null });
    });
  });

  it('[D-32] building the op runs nothing, each run validates once, and a decoder is reusable', async () => {
    const counting = countingValidator<unknown>((value) => ({ value }));
    const decoder = decode(counting.schema);
    const first = decoder('a');
    const second = decoder('b');
    expect(counting.seen).toEqual([]);
    await run(first);
    await run(first);
    await run(second);
    expect(counting.seen).toEqual(['a', 'a', 'b']);
  });

  it('[D-32] the validator is looked up when the op runs, not when the decoder is made', async () => {
    const standard = {
      version: 1 as const,
      vendor: 'fixture',
      validate: () => ({ value: 'original' }),
    };
    const decoder = decode({ '~standard': standard });
    const pending = decoder('in');
    standard.validate = () => ({ value: 'replacement' });
    expect(valueOf(await run(pending))).toBe('replacement');
  });

  it('[D-32] a validator that throws is a defect, not a ParseError', async () => {
    const exploded = new Error('validator exploded');
    const broken = validator<unknown, string>(() => {
      throw exploded;
    });
    const outcome = await run(decode(broken)('x'));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(exploded);
  });

  it('[D-32] a validator that rejects is a defect', async () => {
    const broken = validator<unknown, string>(() => rejectWith('boom'));
    const outcome = await run(decode(broken)('x'));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe('boom');
  });

  it('[D-32] an already aborted signal means the validator is never called', async () => {
    const counting = countingValidator<unknown>((value) => ({ value }));
    const stop = new Error('stop');
    const controller = new AbortController();
    controller.abort(stop);
    const outcome = await run(decode(counting.schema)('a'), {}, { signal: controller.signal });
    expect(reasonOf(outcome)).toBe(stop);
    expect(counting.seen).toEqual([]);
  });

  it('[D-32] aborting while an async validator is pending ends the run aborted at once', async () => {
    const pendingAnswer = deferred<{ readonly value: string }>();
    const slow = validator<unknown, string>(() => pendingAnswer.promise);
    const stop = new Error('stop');
    const controller = new AbortController();
    const running = run(decode(slow)('x'), {}, { signal: controller.signal });
    let settled = false;
    void running.then(() => {
      settled = true;
    });
    await flushAll();
    expect(settled).toBe(false);
    controller.abort(stop);
    await flushAll();
    expect(settled).toBe(true);
    expect(reasonOf(await running)).toBe(stop);
    pendingAnswer.resolve({ value: 'late' });
    await flushAll();
    expect(reasonOf(await running)).toBe(stop);
  });

  it('[D-32] a late failure of an abandoned validator does not leak', async () => {
    const pendingAnswer = deferred<{ readonly value: string }>();
    const slow = validator<unknown, string>(() => pendingAnswer.promise);
    const stop = new Error('stop');
    const controller = new AbortController();
    const unhandled: unknown[] = [];
    const recordUnhandledRejection = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', recordUnhandledRejection);
    try {
      const running = run(decode(slow)('x'), {}, { signal: controller.signal });
      await flushAll();
      controller.abort(stop);
      await flushAll();
      pendingAnswer.reject(new Error('late failure'));
      await flushAll();
      expect(unhandled).toEqual([]);
      expect(reasonOf(await running)).toBe(stop);
    } finally {
      process.off('unhandledRejection', recordUnhandledRejection);
    }
  });

  it("[D-32] abort-early is the schema's business: whatever issues the schema reports are all reported", async () => {
    const early = z
      .string()
      .check(z.minLength(5, { error: 'short', abort: true }), z.regex(/^[a-z]+$/, 'lower'));
    const all = z.string().check(z.minLength(5, 'short'), z.regex(/^[a-z]+$/, 'lower'));
    expect(failureOf(await run(decode(early)('A'))).issues).toHaveLength(1);
    expect(failureOf(await run(decode(all)('A'))).issues).toHaveLength(2);
    typeOnly(() => {
      // @ts-expect-error -- no per-call options: abort-early lives in the schema
      decode(User)({ name: 'Ada', age: 1 }, { abortEarly: true });
    });
  });

  it('[D-32] something that is not a Standard Schema validator is refused when decode is called', () => {
    const notValidators: readonly unknown[] = [
      { parse: (value: unknown) => value },
      null,
      'text',
      { '~standard': { version: 1, vendor: 'fixture' } },
    ];
    for (const candidate of notValidators) {
      expect(() => decode(candidate as never)).toThrow(TypeError);
    }
    typeOnly(() => {
      // @ts-expect-error -- not a Standard Schema validator
      decode({ parse: (value: unknown) => value });
    });
  });

  it('[D-32] the op needs no deps and a parent that forgets ParseError does not compile', async () => {
    const decoded = decode(User)({ name: 'Ada', age: 36 });
    expectType<Op<UserValue, ParseError>>()(decoded);
    expectMutual<typeof decode<typeof User>, (schema: typeof User) => Decoder<UserValue>>();
    const declared = (schema: typeof User) =>
      op<{ errors: ParseError | NotFound }>('declared')(async (ctx) => {
        const user = await ctx.use(decode(schema)({ name: 'Ada', age: 36 }));
        return user.name;
      });
    typeOnly(() => {
      const forgot = (schema: typeof User) =>
        op<{ errors: NotFound }>('forgot')((ctx) =>
          // @ts-expect-error -- the parent does not declare ParseError
          ctx.use(decode(schema)({})),
        );
      return forgot;
    });
    expect(valueOf(await run(declared(User)))).toBe('Ada');
  });

  it('[D-32] the input is read, never changed', async () => {
    const input = Object.freeze({ name: 'Ada', age: 36 });
    const before = JSON.stringify(input);
    const outcome = await run(decode(User)(input));
    expect(outcome.kind).toBe('ok');
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(input)).toBe(true);
  });
});

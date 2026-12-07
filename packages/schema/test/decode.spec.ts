/* rslint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */

/* oxlint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
import { describe, expect, it } from '@rstest/core';
import { op, recover, run, NamedError } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import * as z from 'zod/mini';
import { decode, ParseError } from '../src/index.ts';
import type { Decoder } from '../src/index.ts';
import { expectMutual, expectType, typeOnly } from './support/expect-type.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  defectOf,
  failureOf,
  flushAll,
  reasonOf,
  throwNow,
  valueOf,
} from '../../kernel/test/support/ops.ts';
import { countingValidator, validator } from './support/validators.ts';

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
      return recover(decode(User)({}), { NotFound: () => null });
    });
  });

  it('[D-32] building the op runs nothing, each run validates once, and a decoder is reusable', async () => {
    const counting = countingValidator<unknown>((value) => ({ value }));
    const decoder = decode(counting.schema);
    const first = decoder('a');
    const second = decoder('b');
    expect(counting.seen).toEqual([]);
    expect(valueOf(await run(first))).toBe('a');
    expect(valueOf(await run(first))).toBe('a');
    expect(valueOf(await run(second))).toBe('b');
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
    const broken = validator<unknown, string>(async () => {
      await flushAll(1);
      return throwNow('boom');
    });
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
      return decode(User)({ name: 'Ada', age: 1 }, { abortEarly: true });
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

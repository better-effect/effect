/* rslint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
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
// oxlint-disable-next-line @better-effect/suggest-extract -- the repeated call is the scenario itself
const Event = z.object({ at: When, tags: z.array(z.string()) });

type MoneyWire = { readonly cents: string };
type MoneyValue = { readonly cents: number };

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
      // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario throws a raw value on purpose
      throw exploded;
    });
    const outcome = await run(encode(broken)({ cents: 1 }));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(exploded);
  });

  it('[D-32] a zod codec whose own encode throws is a defect', async () => {
    const bad = new Error('bad codec');
    // oxlint-disable-next-line @better-effect/suggest-extract -- the repeated call is the scenario itself
    const faulty = z.codec(z.string(), z.number(), {
      decode: (text) => Number(text),
      encode: () => {
        // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario throws a raw value on purpose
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
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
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
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    const running = run(encode(slow)({ cents: 1 }), {}, { signal: controller.signal });
    let settled = false;
    // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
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
      /* eslint-disable @better-effect/no-floating-op -- the op is built only to check its type and is never run */
      // @ts-expect-error -- the wire form (an ISO string for `at`) is not the value type
      encoder({ at: '1970-01-01T00:00:00.000Z', tags: [] });
      /* eslint-enable @better-effect/no-floating-op */
    });
    expect(typeof encoder).toBe('function');
  });
});

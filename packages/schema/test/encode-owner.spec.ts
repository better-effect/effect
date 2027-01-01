import { run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { codec, encode } from '../src/index.ts';
import type { StandardSchema } from '../src/index.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { unreachable } from '../../kernel/src/unreachable.ts';
import { validator } from './support/validators.ts';

interface MoneyWire {
  readonly cents: string;
}
interface MoneyValue {
  readonly cents: number;
}

const Money = validator<MoneyWire, MoneyValue>((input) => {
  const cents: unknown =
    typeof input === 'object' && input !== null ? Reflect.get(input, 'cents') : undefined;
  return typeof cents === 'string'
    ? { value: { cents: Number(cents) } }
    : { issues: [{ message: 'cents must be text', path: ['cents'] }] };
});

function toWire(money: MoneyValue): MoneyWire {
  return { cents: String(money.cents) };
}

function isStandardSchema(value: unknown): value is StandardSchema {
  if (typeof value !== 'object' || value === null) return false;
  const standard: unknown = Reflect.get(value, '~standard');
  if (typeof standard !== 'object' || standard === null) return false;
  if (Reflect.get(standard, 'version') !== 1) return false;
  if (typeof Reflect.get(standard, 'vendor') !== 'string') return false;
  if (typeof Reflect.get(standard, 'validate') !== 'function') return false;
  return true;
}

function standardSchema(value: unknown): StandardSchema {
  if (!isStandardSchema(value)) return unreachable('expected schema');
  return value;
}

const Paired = codec(Money, toWire);
const ENCODER_KEY = Symbol.for('@better-effect/schema/encoder');

describe('schema/encode-owner', () => {
  it('[MW-05] [regression] the codec encodes its validator value', async () => {
    const outcome = await run(encode(Paired)({ cents: 5 }));
    expect(assertOk(outcome)).toStrictEqual({ cents: '5' });
  });

  it('[MW-05] [regression] a spread copy has no encoder', () => {
    const copy: StandardSchema = { ...Paired };
    expect(() => encode(copy)).toThrow(TypeError);
  });

  it('[MW-05] [regression] an object child has no encoder of its own', () => {
    const child = standardSchema(Object.create(Paired));
    expect(() => encode(child)).toThrow(TypeError);
  });

  it('[MW-05] a descriptor copy does not use another codec encoder', () => {
    const copy = standardSchema(
      Object.defineProperties(
        { '~standard': Paired['~standard'] },
        Object.getOwnPropertyDescriptors(Paired),
      ),
    );
    expect(() => encode(copy)).toThrow(TypeError);
  });

  it('[MW-05] a proxy does not use its target codec encoder', () => {
    expect(() => encode(standardSchema(new Proxy(Paired, {})))).toThrow(TypeError);
  });

  it('[MW-05] a throwing descriptor trap has no encoder', () => {
    const proxy = new Proxy(Paired, {
      getOwnPropertyDescriptor: () => unreachable(),
    });
    expect(() => encode(standardSchema(proxy))).toThrow(TypeError);
  });

  it('[MW-05] [regression] a proxy that exposes only its standard protocol has no encoder', () => {
    const proxy = new Proxy(Paired, {
      get: (target, key, receiver) =>
        key === '~standard' ? Reflect.get(target, key, receiver) : undefined,
    });
    expect(() => encode(standardSchema(proxy))).toThrow(TypeError);
  });

  it('[MW-05] [regression] the codec encoder property is hidden and fixed', () => {
    const descriptor = Object.getOwnPropertyDescriptor(Paired, ENCODER_KEY);
    expect(descriptor).toMatchObject({
      configurable: false,
      enumerable: false,
      writable: false,
    });
    expect(Object.keys(Paired)).toStrictEqual(['~standard']);
    expect(JSON.stringify(Paired)).toBe('{"~standard":{"version":1,"vendor":"fixture"}}');
  });
});

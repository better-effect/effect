/* rslint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import * as z from 'zod/mini';
import { decode, jsonSchema } from '../src/index.ts';
import type { Decoder } from '../src/index.ts';
import type { JSONSchemaDocument } from '../src/types.ts';
import { expectMutual, typeOnly } from './support/expect-type.ts';
import { valueOf } from './support/outcomes.ts';
import { withConverter } from './support/validators.ts';

const DRAFT_2020_12 = 'https://json-schema.org/draft/2020-12/schema';
const DRAFT_07 = 'http://json-schema.org/draft-07/schema#';

const personShape = { type: 'object', properties: { name: { type: 'string' } } };

function calls0(person: { readonly calls: readonly Record<string, unknown>[] }): unknown {
  return Reflect.get(person.calls[0] ?? {}, 'target');
}

function thrownBy(call: () => unknown): unknown {
  try {
    call();
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test inspects the raw thrown value
  } catch (thrown) {
    return thrown;
  }
  return undefined;
}

describe('schema/json-schema', () => {
  it('[D-33] the default target is 2020-12 and the document says so', () => {
    const person = withConverter(() => ({ ...personShape }));
    const document = jsonSchema(person);
    expect(calls0(person)).toBe('draft-2020-12');
    expect(document).toEqual({ ...personShape, $schema: DRAFT_2020_12 });
  });

  it('[D-33] draft-07 is selected by target', () => {
    const person = withConverter(() => ({ ...personShape }));
    const document = jsonSchema(person, { target: 'draft-07' });
    expect(calls0(person)).toBe('draft-07');
    expect(document.$schema).toBe(DRAFT_07);
  });

  it('[D-33] a $schema written by the converter is kept', () => {
    const person = withConverter(() => ({ $schema: 'https://example.test/own', type: 'string' }));
    expect(jsonSchema(person).$schema).toBe('https://example.test/own');
  });

  it('[D-33] the converter is read once and the call is synchronous', () => {
    const person = withConverter(() => ({ ...personShape }));
    const document = jsonSchema(person);
    expect(person.calls).toHaveLength(1);
    expect(document).not.toBeInstanceOf(Promise);
    expect(Reflect.get(document, 'then')).toBeUndefined();
  });

  it('[D-33] the result is a fresh JSON-safe copy and nothing is modified', () => {
    const returned: Record<string, unknown> = {
      type: 'object',
      nested: { deep: { type: 'string' } },
      callback: () => 1,
      missing: undefined,
      tag: Symbol('tag'),
      big: 10n,
    };
    const person = withConverter(() => returned);
    const first = jsonSchema(person);
    expect(() => JSON.stringify(first)).not.toThrow();
    for (const dropped of ['callback', 'missing', 'tag', 'big']) {
      expect(Object.hasOwn(first, dropped)).toBe(false);
    }
    expect(Reflect.get(first, 'nested')).toEqual({ deep: { type: 'string' } });
    expect(Reflect.get(first, 'nested')).not.toBe(Reflect.get(returned, 'nested'));
    expect(typeof Reflect.get(returned, 'callback')).toBe('function');
    expect(Object.hasOwn(returned, '$schema')).toBe(false);
    expect(jsonSchema(person)).not.toBe(first);
  });

  it('[D-33] a converter object with a cycle does not hang or throw', () => {
    const cyclic: Record<string, unknown> = { type: 'object' };
    Reflect.set(cyclic, 'self', cyclic);
    const document = jsonSchema(withConverter(() => cyclic));
    expect(Reflect.get(document, 'type')).toBe('object');
    expect(Reflect.get(document, 'self')).toBeUndefined();
  });

  it('[D-33] a check the converter cannot express is left out by default', () => {
    const person = withConverter(() => {
      // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario throws a raw value on purpose
      throw new Error('cannot express refine');
    });
    expect(jsonSchema(person)).toEqual({ $schema: DRAFT_2020_12 });
  });

  it("[D-33] strict mode rethrows the converter's own error", () => {
    const boom = new Error('cannot express refine');
    const person = withConverter(() => {
      // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario throws a raw value on purpose
      throw boom;
    });
    expect(thrownBy(() => jsonSchema(person, { strict: true }))).toBe(boom);
    expect(jsonSchema(person, { strict: false })).toEqual({ $schema: DRAFT_2020_12 });
  });

  it('[D-33] a validator without the JSON Schema interface is a TypeError naming its vendor', () => {
    // oxlint-disable-next-line @better-effect/suggest-extract -- the repeated call is the scenario itself
    const plain = z.string();
    for (const options of [undefined, { strict: true }]) {
      const thrown = thrownBy(() => jsonSchema(plain as never, options));
      expect(thrown).toBeInstanceOf(TypeError);
      expect(String(Reflect.get(thrown as object, 'message'))).toContain('zod');
    }
    typeOnly(() => {
      // @ts-expect-error -- zod/mini does not implement the Standard JSON Schema interface
      jsonSchema(plain);
    });
  });

  it('[D-33] an unsupported target at run time is a TypeError', () => {
    const person = withConverter(() => ({ ...personShape }));
    expect(thrownBy(() => jsonSchema(person, { target: 'draft-04' as never }))).toBeInstanceOf(
      TypeError,
    );
    expect(person.calls).toHaveLength(0);
  });

  it('[D-33] only the two dialects are accepted by the types', () => {
    const person = withConverter(() => ({ ...personShape }));
    typeOnly(() => {
      jsonSchema(person, { target: 'draft-2020-12' });
      jsonSchema(person, { target: 'draft-07' });
      // @ts-expect-error -- draft-04 is not promised
      jsonSchema(person, { target: 'draft-04' });
      // @ts-expect-error -- OpenAPI 3.0 is not a target here
      jsonSchema(person, { target: 'openapi-3.0' });
    });
    const document = jsonSchema(person);
    expectMutual<typeof document, JSONSchemaDocument>();
    expectMutual<typeof document.$schema, string>();
    expect(typeof document.$schema).toBe('string');
  });

  it('[D-33] the same object works with decode', async () => {
    const person = withConverter(() => ({ ...personShape }));
    const decoder = decode(person);
    expectMutual<typeof decoder, Decoder<unknown>>();
    expect(valueOf(await run(decoder('x')))).toBe('x');
    expect(Reflect.get(jsonSchema(person), 'type')).toBe('object');
  });
});

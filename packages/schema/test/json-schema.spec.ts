/*
# Feature: schema/json-schema (packages/schema, src/json-schema.ts)

`jsonSchema(schema, { target, strict })` reads the JSON Schema that a validator provides through the Standard JSON Schema interface (`schema['~standard'].jsonSchema.input({ target })`). It is a thin reader with no converter of our own (D-33, schema.d.ts §4, where it is called `toJsonSchema`; D-33 names it `jsonSchema`). Rules:
- Targets: 'draft-2020-12' (default) and 'draft-07'. The result carries `$schema` with the dialect's URI when the converter left it out.
- Checks the converter cannot express are left out by default (the converter gives up, the result accepts every value); with `strict: true` the converter's error is thrown unchanged. `strict` defaults to false.
- A validator without the JSON Schema interface is a `TypeError` naming its vendor, in both modes. An unsupported `target` at run time is a `TypeError`.
- The result is a fresh JSON-safe copy; neither the schema nor the converter's object is modified. The call is synchronous and reads the converter once.
- Note: `zod/mini` 4.6.7 does not implement the interface (only classic `zod` does), so these scenarios use hand-written Standard JSON Schema validators; a real-validator conformance test is open (see DECISIONS-PENDING).

Background:
  Given a hand-written validator `person` that implements both `validate` and `jsonSchema.input`, and whose converter records the options it receives

@D-33
Scenario: the default target is 2020-12 and the document says so
  Given a converter returning `{ type: 'object', properties: { name: { type: 'string' } } }`
  When `jsonSchema(person)` runs
  Then the converter received `target: 'draft-2020-12'`
  And the result equals that object plus `$schema: 'https://json-schema.org/draft/2020-12/schema'`

@D-33
Scenario: draft-07 is selected by target
  When `jsonSchema(person, { target: 'draft-07' })` runs
  Then the converter received `target: 'draft-07'` and the result's `$schema` is 'http://json-schema.org/draft-07/schema#'

@D-33
Scenario: a $schema written by the converter is kept
  Given a converter returning `{ $schema: 'https://example.test/own', type: 'string' }`
  When `jsonSchema(person)` runs
  Then the result's `$schema` is 'https://example.test/own'

@D-33
Scenario: the converter is read once and the call is synchronous
  When `jsonSchema(person)` runs
  Then the converter was called exactly once and the return value is a plain object, not a promise

@D-33
Scenario: the result is a fresh JSON-safe copy and nothing is modified
  Given a converter returning an object with nested objects, a function, `undefined`, a symbol value and a bigint value
  When `jsonSchema(person)` runs
  Then the result has no function, undefined, symbol or bigint values, nested objects are copies, and `JSON.stringify` of the result succeeds
  And the object the converter returned is unchanged, and calling again gives a different object

@D-33
Scenario: a converter object with a cycle does not hang or throw
  Given a converter returning an object that contains itself
  When `jsonSchema(person)` runs
  Then the call returns and the cyclic reference is dropped

@D-33
Scenario: a check the converter cannot express is left out by default
  Given a converter that throws `new Error('cannot express refine')`
  When `jsonSchema(person)` runs
  Then the result is `{ $schema: 'https://json-schema.org/draft/2020-12/schema' }` (accepts every value) and nothing is thrown

@D-33
Scenario: strict mode rethrows the converter's own error
  Given the same converter
  When `jsonSchema(person, { strict: true })` runs
  Then it throws that same Error object
  And `{ strict: false }` behaves like the default

@D-33
Scenario: a validator without the JSON Schema interface is a TypeError naming its vendor
  Given a real `zod/mini` schema (no `jsonSchema` in its `~standard`)
  When `jsonSchema(schema)` and `jsonSchema(schema, { strict: true })` run
  Then both throw a TypeError whose message contains 'zod'
  And passing it is a type error (type test)

@D-33
Scenario: an unsupported target at run time is a TypeError
  When `jsonSchema(person, { target: 'draft-04' })` runs, forced past the type checker
  Then it throws a TypeError and the converter is not called

@D-33
Scenario: only the two dialects are accepted by the types
  Then `target: 'draft-2020-12'` and `'draft-07'` compile, and `'draft-04'` and `'openapi-3.0'` are type errors (type test)
  And the result's `$schema` has type string

@D-33
Scenario: the same object works with decode
  Given `person` is also a Standard Schema validator
  When `decode(person)(input)` and `jsonSchema(person)` run
  Then both succeed with the same object (type test: `decode(person)` is a decoder of the validator's output type)

Unit tests are generated from this BDD description.
*/
/* rslint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
/* eslint-disable no-restricted-syntax -- project convention: zod/mini is imported as `z` */
/* oxlint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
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

/** The target the converter saw on its first call. */
function calls0(person: { readonly calls: readonly Record<string, unknown>[] }): unknown {
  return Reflect.get(person.calls[0] ?? {}, 'target');
}

/** What a call throws, or undefined when it returns. */
function thrownBy(call: () => unknown): unknown {
  try {
    call();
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
      throw new Error('cannot express refine');
    });
    expect(jsonSchema(person)).toEqual({ $schema: DRAFT_2020_12 });
  });

  it("[D-33] strict mode rethrows the converter's own error", () => {
    const boom = new Error('cannot express refine');
    const person = withConverter(() => {
      throw boom;
    });
    expect(thrownBy(() => jsonSchema(person, { strict: true }))).toBe(boom);
    expect(jsonSchema(person, { strict: false })).toEqual({ $schema: DRAFT_2020_12 });
  });

  it('[D-33] a validator without the JSON Schema interface is a TypeError naming its vendor', () => {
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

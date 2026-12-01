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

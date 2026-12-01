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

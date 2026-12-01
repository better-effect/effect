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

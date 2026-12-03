# Feature: schema/conformance (packages/schema, decode and encode against real validators)

@schema @conformance @QS-59 @DL-132 @Q-B-schema01-01

As a maintainer
I want decode and encode checked against the real validators we recommend, with code generation disallowed
So that a validator update or a change of ours that breaks a promised behaviour fails CI by name.

Background:
  Given two families, `zod` (`import { z } from 'zod'`) and `zod-mini` (`import { z } from 'zod/mini'`), each written in that family's own API
  And a child process: a fresh Node with `--conditions=@better-effect/source`, with or without `--disallow-code-generation-from-strings`, and with an optional `--setup <file>` that it imports first
  And the child reports whether code generation was `allowed` or `blocked`, whether zod's `jitless` setting was on, and one summary per case
  And a summary holds `id`, `kind` (`ok`, `failure`, `defect` or `aborted`) and, only where a case names them, `value`, `errorName`, `issuePaths` and boolean `checks` computed inside the child
  And one table of expected summaries that every family meets, in which every named check is true
  And each case below runs for both families under `--disallow-code-generation-from-strings`

@D-32
Scenario: [K01] a matching object decodes to its value
  Given the object schema `{ name: string, age: number }`
  When the input `{ name: 'Ada', age: 36 }` is decoded
  Then the summary is `ok` with value `{ name: 'Ada', age: 36 }` and the check `namedDecode` (the op function is named `decode`)

@D-32
Scenario: [K02] a transforming schema yields its output
  Given a string schema piped into `Number`
  When the input '42' is decoded
  Then the summary is `ok` with value 42

@DL-132
Scenario: [K03] a wrong object is a ParseError with the paths of its issues
  Given the object schema of K01
  When the input `{ name: 1, age: 'x' }` is decoded
  Then the summary is `failure` with errorName `ParseError` and issuePaths `[['name'], ['age']]`

@DL-132
Scenario: [K04] rejected input stays out of the error
  Given the object schema `{ password: string of at least 8 characters }`
  When the input `{ password: 'hunter2' }` is decoded
  Then the summary is `failure` with errorName `ParseError` and issuePaths `[['password']]`
  And the check `inputAbsent` says that `hunter2` is in neither the message, the issue messages nor the JSON form of the error

@DL-132
Scenario: [K05] a throwing refinement is a defect
  Given a string schema with a refinement that throws one error
  When it decodes a string
  Then the summary is `defect` with the check `sameThrown` (the defect is that very error)

@D-32
Scenario: [K06] an asynchronous refinement is awaited
  Given a string schema with an asynchronous refinement that resolves true
  When the input 'a' is decoded
  Then the summary is `ok` with value 'a'

@B-SchemaParser-schema04-01 @B-SchemaParser-schema05-01
Scenario: [K07] building runs nothing and every run validates again
  Given the object schema of K01 with a synchronous refinement that counts its calls
  When one decode op is built and then run twice
  Then the summary is `ok` with the checks `coldBeforeRun` (no call before the first run), `validatedTwice` (two calls) and `distinctResults` (the two values are different objects)

@B-SchemaParser-schema05-02
Scenario: [K08] values that look like something else pass through untouched
  Given the `unknown` schema
  When each of `{ kind: 'ok', value: 1 }`, a function, an array holding both and a thenable, `-0`, `0n`, `null` and `undefined` is decoded, through `run` and through `run(settle(…))`
  Then the summary is `ok` with the checks `sameReferences` and `settledReferences` (the object, the function and the array come back as themselves), `functionNotCalled`, `nestedThenNotCalled` and `primitivesKept` (by `Object.is`, both ways of reading)

@B-SchemaParser-schema05-04
Scenario: [K09] the failure is named ParseError through settle and through run
  Given the input of K03
  When it is decoded through `run(settle(…))` and through `run`
  Then the summary is `failure` with errorName `ParseError`, issuePaths `[['name'], ['age']]` and the check `settleAgrees` (both ways report the same name and paths)

@B-SchemaParser-schema04-03
Scenario: [K10] a set of objects decodes to a new set without the unknown keys
  Given the schema of a set of objects `{ value: string }`
  When a `Set` holding `{ value: 'a', extra: true }` is decoded
  Then the summary is `ok` with value `[{ value: 'a' }]` (the members of the set in order) and the check `newSet` (the output is a set other than the input)

@B-SchemaParser-schema04-03
Scenario: [K11] a set with a wrong member is a ParseError
  Given the schema of K10
  When a `Set` holding `{ value: 1 }` is decoded
  Then the summary is `failure` with errorName `ParseError`

@B-SchemaParser-schema04-02
Scenario: [K12] a missing optional key stays absent and a present one stays
  Given the object schema `{ value: optional string }`
  When `{}` and `{ value: 'x' }` are decoded
  Then the summary is `ok` with value `{}` and the checks `keyAbsent` (the first output has no own key `value`) and `keyKept` (the second one holds 'x')

@DL-132
Scenario: [K13] an already aborted run never calls the validator
  Given the counting schema of K07
  When a decode op runs under a signal that is already aborted
  Then the summary is `aborted` with the check `validateNotCalled`

@PC-049
Scenario: [K14] encoding through a codec is a stable round trip
  Given a codec between an ISO date-time string and a `Date`
  When `new Date(0)` is encoded
  Then the summary is `ok` with value '1970-01-01T00:00:00.000Z' and the check `roundTrip` (decoding that value gives the time 0)

@D-32
Scenario: [K15] a value that cannot be encoded is a ParseError
  Given the object schema `{ at: the codec of K14 }`
  When `{ at: 'nope' }` is encoded
  Then the summary is `failure` with errorName `ParseError`

@DL-132
Scenario: [K16] a throwing encode function is a defect
  Given a codec whose encode function throws one error
  When a value is encoded
  Then the summary is `defect` with the check `sameThrown`

@DL-132
Scenario: [K17] an abort during validation ends the run before the validator answers
  Given a string schema with an asynchronous refinement that signals that it started and then waits to be released
  When the run's signal is aborted with a sentinel after the start signal and before the release
  Then the summary is `aborted` with the checks `exitBeforeRelease` (the run resolved `aborted` while the refinement was still held) and `reasonKept` (the reason is the sentinel)

@B-SchemaParser-schema05-02
Scenario: [K18] a thenable output is not awaited
  Given the `unknown` schema and an input that is a thenable recording the calls of its `then`
  When it is decoded through `run` and through `run(settle(…))`
  Then the summary is `ok` with the checks `runKeepsThenable` and `settledKeepsThenable` (the value is that very thenable) and `thenNotCalled`

@B-SchemaParser-schema04-05 @Q-B-schema01-01
Scenario: forbidding code generation changes no result
  Given each family
  When the child runs once without the flag and once with it, both without a setup
  Then `new Function('return 1')` is reported `allowed` and `blocked` respectively
  And `jitless` is false in both runs
  And the two lists of summaries are equal

@QS-59
Scenario: a validator that generates code cannot pass the suite
  Given the family `codegen-fixture`, a hand-written validator whose `validate` calls `new Function` and otherwise accepts the input
  When the child runs K01 for it with the flag
  Then the summary is `defect` with errorName `EvalError`
  And it is not the expected summary of K01

@Q-B-schema01-01
Scenario: the setup the README documents runs the whole table without code generation
  Given the one fenced `ts` block under `### zod` (and under `### zod/mini`) in the `## Validators` section of `packages/schema/README.md`, with that family's import and `z.config({ jitless: true })`
  When the block is written unchanged to `setup.ts` in a unique temporary folder under `packages/schema/out-tsc/` and the child runs that family with the flag and `--setup <file>`
  Then the child reports `jitless` true
  And the whole table K01 to K18 equals the expected summaries
  And the temporary folder is removed

@Q-B-schema01-01
Scenario: the README lists the families and the real entry
  Given `packages/schema/README.md`
  Then its `## Validators` section has one table row per family (first cell `zod`, and first cell `zod/mini`) with the version that `packages/schema/package.json` pins for `zod` and the mode `z.config({ jitless: true })`
  And the line "Status: skeleton — no public API yet" and the "(empty)" entry are gone
  And the entry row names `decode`, `encode`, `codec`, `jsonSchema`, `ParseError` and `formatIssues`

@DL-132
Scenario: an abort that lands after the validator's result was chosen does not change it
  Given a hand-written validator whose successful `value` getter aborts the run's signal with a sentinel and then returns 'ordinary'
  When the decode op runs under that signal, through `run` and through `run(settle(…))`
  Then the first ends `ok` with 'ordinary'
  And the second ends `ok` with an `ok` result holding 'ordinary'

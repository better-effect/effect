# Feature: Result assertions (packages/test, src/expect.ts)

Two runner-neutral helpers over the `Result` that `run` resolves (DL-27, DV-32, CF-19, DL-62: the one `Result` type, one way per task; `outcomeOf` is gone because `run` itself never rejects):
- `expectOk(outcome)` returns the value of an ok outcome or throws.
- `expectFailure(outcome, tag)` returns the typed failure narrowed to that tag or throws.
Assertion errors are plain Error objects named "AssertionError" with `cause` set to the offending failure, defect or abort reason (D-s2-19, D-53), so any test runner reports them. No runner is imported.
Message format (core-A4, moved here from `OpFailure`): `${name}: ${message}`; the tag alone when the message is empty or equals the tag. A defect outcome uses the defect's own message; an aborted outcome names the reason.
Ledger B-expectOk-misc02-01 says `expectOk(result)`: ledger pre-propagation; the phase 3 input is the Result.

Background:
  Given tagged failures NotFound (with `id`, message "no such id x") and Busy (empty message)

@B-expectOk-misc02-01 @DL-27 @CF-19 @D-s2-19
Scenario: expectOk returns the value of an ok outcome
  When `expectOk({ kind: 'ok', value: 42 })` and `expectOk` of an ok outcome holding an object are called
  Then the first returns 42 and the second returns the very same object, and the type is narrowed to the value type (type test)

@new @DL-27 @CF-19 @D-s2-19
Scenario: expectOk on a typed failure throws with the core-A4 message
  When `expectOk` is called on a failure outcome holding `new NotFound({ id: 'x' })`
  Then it throws an Error with name "AssertionError", message "NotFound: no such id x", and `cause` is that failure object

@new @CF-19
Scenario: the message is the tag alone when the message is empty or equals the tag
  When `expectOk` is called on failure outcomes holding `new Busy()` (empty message) and a tagged failure whose message is "Busy"
  Then both messages are exactly "Busy"

@new @pr55 @DL-27
Scenario: expectOk keeps the failure message for rejects.toThrow matchers
  Given a failure outcome holding `NotFound` with message "no such id x"
  When a test does `await expect(run(op, deps).then(expectOk)).rejects.toThrow(/no such id x/)`
  Then the assertion passes (router endpoint.test parity)

@new @DL-27
Scenario: expectOk on a defect carries the defect message and the defect as cause
  When `expectOk` is called on a defect outcome holding `new Error('kaboom')`
  Then it throws AssertionError whose message contains "kaboom" and whose `cause` is that same Error
  And a defect holding the string "plain" gives a message containing "plain" and `cause` "plain"

@new @DL-27
Scenario: expectOk on an aborted outcome names the reason
  When `expectOk` is called on an aborted outcome with reason `new Error('stop')`
  Then it throws AssertionError whose message says aborted and contains "stop", and `cause` is that reason

@B-expectOk-misc02-01 @pr55 @D-s2-19
Scenario: expectFailure returns the narrowed failure
  When `expectFailure(outcome, 'NotFound')` is called on a failure outcome holding `new NotFound({ id: 'x' })`
  Then it returns that very failure, and `.id` is accessible with the NotFound type (type test)

@pr55 @new @DL-27
Scenario: aws-secrets style check of a failing write
  Given `write` is an op failing `SecretWriteFailed`
  When `expectFailure(await run(write, deps), 'SecretWriteFailed')` is called
  Then it returns the failure (replaces `Effect.flip`)

@new @D-s2-19
Scenario: expectFailure on an ok outcome
  When `expectFailure({ kind: 'ok', value: 1 }, 'NotFound')` is called
  Then it throws AssertionError whose message names the actual kind "ok" and the value 1

@new @D-s2-19
Scenario: expectFailure on a defect or an aborted outcome
  When it is called on a defect outcome holding 'kaboom' and on an aborted outcome with reason R
  Then each throws AssertionError whose message names the actual kind ("defect" and "aborted") and whose `cause` is the defect or the reason

@new @D-s2-19
Scenario: expectFailure with another tag
  When `expectFailure` is called with `'NotFound'` on a failure holding `new Busy()`
  Then it throws AssertionError whose message names both "Busy" and "NotFound", and `cause` is the Busy failure

@new @D-s2-19
Scenario: expectFailure on an untagged failure
  When `expectFailure` is called with 'X' on a failure outcome holding the string "plain string"
  Then it throws AssertionError and the message names that the failure has no tag

@new @D-s2-19
Scenario: unknown tags do not compile
  Then `expectFailure(outcome, 'Unknown')` where 'Unknown' is not a tag in the error type of the outcome is a compile error (type test)

@new @CF-19
Scenario: only a Result is accepted
  Then a plain `{ kind: 'ok', value: 1 }` literal is accepted as a Result, passing a Promise of a result or an op to `expectOk` or `expectFailure` does not compile (type test), and the old `outcomeOf` export does not exist

@new @DV-32 @D-s2-19
Scenario: works in any runner
  Given a module that imports only `@better-effect/test` and no test runner
  When `expectOk` throws
  Then the thrown value is an instance of Error with `name` "AssertionError" (a plain subclass, not a runner class), and `JSON.stringify` of its message works

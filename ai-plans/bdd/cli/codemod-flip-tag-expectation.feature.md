# Feature: full codemod rewrites a `_tag` key in an expectation on a flipped failure (T-1363)

Source: router upgrade run 4 (T-852), `test/aws-secrets.test.ts:32`: `expect(error).toMatchObject({ _tag: 'OperatorCallFailed', message: ... })` after `Effect.flip`. Spec: `packages/cli/test/codemod-flip-tag-expectation.spec.ts` (real lint plugin, every migrate rule).

Cause: `migrate-run` renamed the `_tag` member reads of a flipped failure (T-1173) but not the `_tag` key of an object given to an expectation matcher, so the check rule `no-underscore-tag` still flagged it. The fix extends the flipped-failure provenance of `migrate-run` to those keys.

```gherkin
Scenario: the router aws-secrets test is migrated and the expectation reads `name`
  Given the test file of the router with `Effect.flip` and `expect(error).toMatchObject({ _tag: 'OperatorCallFailed', message })`
  When the codemod runs to a fixed point
  Then there is no error and the text holds `name: 'OperatorCallFailed'` and no `_tag`

Scenario: a second run changes nothing (idempotent)
  Given the file the first run wrote
  When the codemod runs again
  Then the text is the same

Scenario: a `_tag` of plain data in the same file stays (exceptional)
  Given the same test with `expect(payload).toMatchObject({ _tag: 'Data' })` on a value that is not a failure
  When the codemod runs
  Then that `_tag` key stays as written
```

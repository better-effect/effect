# Feature: migrated airlocks never retry (T-1179, D-H7-01)

Specs: `packages/lint/test/rules/migrate-promise-interop.spec.ts`, `packages/lint/test/kit/airlock-text.spec.ts`, `packages/lint/test/catalogue.spec.ts`, `packages/lint/test/mapping.spec.ts`, `packages/cli/test/codemod.spec.ts`, `packages/cli/test/upgrade.spec.ts`. Unit tests are generated from this description.

```gherkin
@rule:migrate-promise-interop @fix:auto @DL-54 @DV-14 @SP-09 @SP-12 @D-H7-01
Scenario: an inline airlock carries retry false and no transient list
  Given Effect.tryPromise, Effect.try, Effect.promise or Effect.callback in a file
  When the migration runs with --fix
  Then the generated airlock options end with `retry: false`
  And there is no `transient` key
```

```gherkin
@kit:airlock-text @DL-54
Scenario: a generated transient list carries retry false beside it
  Given the generator is asked for a transient list
  Then `transient: []` is followed by `retry: false`

Scenario: the retry key is never written as undefined
  Given any option combination
  Then the text never contains `retry: undefined`
```

```gherkin
@cli:upgrade @Semantics.airlockTransient
Scenario: airlockTransient=enable leaves the retry line out
  Given `--semantics airlockTransient=enable`
  Then the option is read next to timeout=... and the generator writes no `retry` key
  And the default `preserve` writes `retry: false`

Scenario: a bad airlockTransient value
  Given `--semantics airlockTransient=always`
  Then the run stops with a usage error
```

```gherkin
@catalogue @mapping
Scenario: the texts and the mapping say retry false
  Then the autoAirlock fix and every promise lifter mapping entry name `retry: false`
```

```gherkin
@cli:codemod
Scenario: end to end
  Given a file with Effect.tryPromise
  Then the codemod output holds `airlock({ classify: ..., retry: false })(...)`
```

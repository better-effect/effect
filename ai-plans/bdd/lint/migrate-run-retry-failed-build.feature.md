# Feature: migrate-run builds with retryFailedBuild false (T-1181, SP-14, DL-56, DV-34)

Specs: `packages/lint/test/rules/migrate-run.spec.ts`, `packages/lint/test/kit/wire-options.spec.ts`. Unit tests are generated from this description.

```gherkin
@rule:migrate-run @fix:auto @SP-14 @DL-56 @DV-34
Scenario: the built deps carry retryFailedBuild false
  Given a factory map const and `run(p, flaky)`
  When the rule runs with --fix
  Then the wrapper builds `wire(flaky, { retryFailedBuild: false }).deps`
```

```gherkin
@rule:migrate-run @fix:auto @SP-14
Scenario: run options still follow the empty deps
  Given `run(p, flaky, { signal })`
  Then `{ signal }` is the third argument and the wire call keeps its option
```

```gherkin
@rule:migrate-run @SP-14
Scenario: an already migrated run is left alone (idempotent)
  Given the output of the first scenario
  When the rule runs again
  Then it reports nothing
```

```gherkin
@kit:wire-options @SP-14
Scenario: one shared text of the option
  Given the kit helper
  Then WIRE_OPTIONS is `{ retryFailedBuild: false }` and wireCall(map) is `wire(map, { retryFailedBuild: false })`
  And an empty map text still yields a call, never a throw
```

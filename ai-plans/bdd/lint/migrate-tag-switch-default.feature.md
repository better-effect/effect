# Feature: the codemod closes a migrated tag switch with an exhaustive default (T-1598)

Source: feedback-worker run 3 (T-1517), `src/errors.ts:26`, gap R1. After PR #222 the codemod rewrites `switch (error._tag)` over `type AppError = A | B | C` to `switch (error.name)`, but the check still reports `no-nonexhaustive-switch`. The codemod runs only the `migrate-*` rules, and the frozen outputs of `migrate-tagged-error` carry no default, so the default is a separate, later step of the same codemod run. Specs: `packages/cli/test/codemod-tag-switch-default.spec.ts` (real lint plugin, every codemod rule).

A failure union is closed by `default: return x satisfies never;` (D-29): a new failure then stops the build instead of falling through. The codemod adds it only when that is certain to compile: the switch was rewritten by the codemod, every member class of the union has a `case`, and there is no default yet.

```gherkin
@cli:codemod @T-1598 @T-1517:R1 @D-29 @DL-58
Scenario: a switch over every class of a union alias gets the exhaustive default
  Given `AppError = A | B | C`, three `Data.TaggedError` classes, and `toErrorResponse(error: AppError)` with `switch (error._tag)` and a `case` for A, B and C that each return, no default
  When the codemod runs to a fixed point
  Then the text holds `switch (error.name)` and, after the last case, `default:` followed by `return error satisfies never;`
  And no `_tag` is left and the text holds exactly one `default:`
```

```gherkin
@cli:codemod @T-1598
Scenario: an inline union and a case with several labels count the same
  Given `(e: A | B)` with `case 'A': case 'B': return 1;` as the only clause group
  When the codemod runs
  Then the switch gets the default
```

```gherkin
@cli:codemod @T-1598
Scenario: a second run changes nothing (idempotent)
  Given the files the first scenario wrote
  When the codemod runs again
  Then every file text is the same and still holds one `default:`
```

```gherkin
@cli:codemod @T-1598
Scenario: a switch that misses a member of the union gets no default (exceptional)
  Given `AppError = A | B | C` and a switch with cases for A and B only
  When the codemod runs
  Then the switch reads `switch (error.name)` and has no `default:` (a `satisfies never` there would not compile); the check keeps reporting it for the user
```

```gherkin
@cli:codemod @T-1598
Scenario: a switch that already has a default keeps it (exceptional)
  Given the same union and a switch with all three cases and `default: return fallback(error);`
  When the codemod runs
  Then the default is the one written by the user and no second one is added
```

```gherkin
@cli:codemod @T-1598
Scenario: a switch the codemod did not rewrite is not touched (exceptional)
  Given a hand-written `switch (e.name)` over the same failures with no default, in a file where another switch is rewritten
  When the codemod runs
  Then only the rewritten switch gets the default
```

```gherkin
@cli:codemod @T-1598
Scenario: a switch over plain data classes is not a failure switch (invalid)
  Given `Shape = Circle | Square` with plain `_tag` fields and a `switch (s._tag)` with both cases
  When the codemod runs
  Then the text is unchanged
```

Unit tests are generated from this BDD description.

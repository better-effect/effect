# Feature: DL-85 drop our `no-empty-catch`, borrow core `no-empty` (packages/lint)

Task T-1527 (session 4, RED). Decision DL-85: general lint is borrowed, not reinvented. An empty `catch` block is a general JavaScript concern, so the plugin stops shipping its own rule. The core rule `no-empty` (ESLint and oxlint both ship it; option `allowEmptyCatch: false`) is configured instead, and carries our fix note. The old rule name stays registered as a deprecated alias, so a config that still names `@better-effect/no-empty-catch` keeps loading and tells the user what to do.

Representation (follows the existing borrowed rows `no-floating-promises`, `no-misused-promises`, `no-namespace`):
- catalogue: the enforce row `no-empty-catch` is gone; a borrowed row `no-empty` is added (kind borrowed, status built, severity error, needs syntax, fix none, engine L1, letter R) with `renamedFrom: 'no-empty-catch'` and one message `found` (what + how = our fix note).
- presets.ts: `borrowed.recommended` gets the entry `no-empty` (level error, options `[{ allowEmptyCatch: false }]`, a note). It is a core rule, so the id has no `@typescript-eslint/` prefix.
- rules: `rules['no-empty-catch']` stays, but is the alias (`meta.deprecated: true`, `meta.replacedBy: ['no-empty']`). It is in no generated preset.

Background:
  Given the plugin `@better-effect/eslint-plugin-yagni-effect` (prefix `@better-effect/` until PT-01)

Scenario: the enforce row is gone and a borrowed row takes its place
  Given the catalogue
  Then there is no row with id `no-empty-catch`
  And a row `no-empty` exists with kind borrowed, status built, severity error, needs syntax, fix none, engine L1
  And its `renamedFrom` is `no-empty-catch`

Scenario: the fix note is ours, not the core rule's text
  Given the row `no-empty`
  Then its single message `found` has a non-empty what that mentions the `catch` block
  And its how names `recover` keyed by error `name`, and says to rethrow as the other way out
  And the what does not end with a full stop (catalogue convention)

Scenario: the third-party rule is configured in the recommended borrowed list
  Given `borrowed.recommended`
  Then it holds the id `no-empty` at level error with options `[{ allowEmptyCatch: false }]`
  And its note is non-empty and mentions `recover`
  And `borrowed.repo` and `borrowed.typed` do not hold it

Scenario: no generated preset names the old rule or the borrowed one
  Given the presets recommended, strict, migrate-from-effect, typed and internal
  Then none has the key `@better-effect/no-empty-catch` and none has `@better-effect/no-empty`
  (a borrowed row is config-only and never gets a plugin key; an alias is not a preset member)
  And the shipped oxlint preset files `presets/oxlint/recommended.json` and `presets/oxlint/migrate-from-effect.json` do not name `@better-effect/no-empty-catch`

Scenario: the old rule name is a deprecated alias that is still registered
  Given `rules['no-empty-catch']`
  Then it exists, and `meta.deprecated` is true and `meta.replacedBy` is `['no-empty']`
  And `meta.docs.description` says it was removed in favour of the core rule `no-empty`

Scenario: a config that still names the alias gets one warning per file
  Given a file with no `catch` at all
  Then the alias reports exactly one `removed` message
  Given a file with two empty `catch` blocks
  Then the alias reports exactly one `removed` message (it does not judge the blocks; the core rule does)
  And the message text names `no-empty-catch` as removed and `no-empty` as the replacement, and `allowEmptyCatch`
  (the report sits on the first statement of the file, or on the program when the file is empty; the harness pins only the message id)

Scenario: exceptional: an empty file is warned too
  Given an empty source text
  Then the alias still reports one `removed` message

Scenario: the alias takes no options
  Given a config `['@better-effect/no-empty-catch', 'warn', { allowMarker: 'x' }]`
  Then the rule schema rejects the options object (the old `allowMarker` option is gone)

Notes for GREEN and the user (not scenarios):
- Core `no-empty` treats a `catch {}` that holds a comment as non-empty, so the old marker `// intentional: why` is no longer needed; any comment inside the block is enough. This is a behaviour change from the old rule (where a bare comment still counted as empty). Recorded as a pending question for the user, safest default: accept the core behaviour.
- The old `rethrow` suggestion disappears with the rule. Core `no-empty` offers none; the fix note says to rethrow or to convert with `recover`.

# Feature: DL-85 drop our `no-empty-catch`, borrow core `no-empty` (packages/lint)

Task T-1527 (session 4, RED). Decision DL-85: general lint is borrowed, not reinvented. An empty `catch` block is a general JavaScript concern, so the plugin stops shipping its own rule. The core rule `no-empty` (ESLint and oxlint both ship it; option `allowEmptyCatch: false`) is configured instead, and carries our fix note. The old rule id `no-empty-catch` no longer exists (owner decision Q23: no stand-ins before v1).

Representation (follows the existing borrowed rows `no-floating-promises`, `no-misused-promises`, `no-namespace`):
- catalogue: the enforce row `no-empty-catch` is gone; a borrowed row `no-empty` is added (kind borrowed, status built, severity error, needs syntax, fix none, engine L1, letter R) with `renamedFrom: 'no-empty-catch'` and one message `found` (what + how = our fix note).
- presets.ts: `borrowed.recommended` gets the entry `no-empty` (level error, options `[{ allowEmptyCatch: false }]`, a note). It is a core rule, so the id has no `@typescript-eslint/` prefix. Core borrowed entries that need no extra plugin are written into the generated flat configs (recommended, strict, migrate-from-effect, internal) and the oxlint JSON presets next to the plugin rows, with their options (review fix, DL-85: "configure core `no-empty`"). `presets` itself holds plugin rows only.
- the old id is not registered; no stand-in. It is in no generated preset.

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
  (a borrowed row is config-only and never gets a plugin key; the old id is not registered at all)

Scenario: the core rule is active in the generated configs
  Given the flat configs recommended, strict, migrate-from-effect and the repo config internal, and the oxlint JSON presets recommended and migrate-from-effect
  Then each holds the key `no-empty` with `['error', { allowEmptyCatch: false }]`, and the typed flat config does not
  And the shipped oxlint preset files `presets/oxlint/recommended.json` and `presets/oxlint/migrate-from-effect.json` do not name `@better-effect/no-empty-catch`

@Q23 @DL-85
Scenario: [Q23-01] the old rule id is not registered
  Given the rules of the plugin
  Then there is no rule named `no-empty-catch`

@Q23
Scenario: [Q23-02] no source file keeps the removal table or its builder
  Given every TypeScript file under `src` of the package
  Then none of them holds the names `RULE_REMOVALS`, `RuleRemoval`, `removedRule` or `REMOVED_RULE_MESSAGE_ID`
  And the file `src/kit/removed-rule.ts` does not exist

@Q23
Scenario: [Q23-03] exceptional: a config that names the old id finds no rule
  Given a flat config that registers the plugin under `@better-effect` and turns `@better-effect/no-empty-catch` on at error
  When ESLint lints the source `export const a = 1;` with it
  Then ESLint fails because it cannot find a rule named `no-empty-catch` in the plugin

Notes for GREEN and the user (not scenarios):
- Core `no-empty` treats a `catch {}` that holds a comment as non-empty, so the old marker `// intentional: why` is no longer needed; any comment inside the block is enough. This is a behaviour change from the old rule (where a bare comment still counted as empty). Recorded as a pending question for the user, safest default: accept the core behaviour.
- The old `rethrow` suggestion disappears with the rule. Core `no-empty` offers none; the fix note says to rethrow or to convert with `recover`.

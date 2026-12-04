Feature: Generated presets and borrowed rule lists (packages/lint, src/presets.ts)
  As a user of the lint package (ESLint, rslint, oxlint) and of the CLI codemod
  I want presets that are generated from the catalogue rows and a plugin object that carries them
  So that the rule set I turn on never drifts from the catalogue and general lint is borrowed, not reinvented

  Task T-819 (phase 3 re-plan, tooling). Presets: `migrate-from-effect` (every migrate rule plus no-effect-import, all at error),
  `recommended` (built enforcer rows with their severity; explicit-return-type excluded), `strict` (warnings raised to errors),
  `typed` (rows with needs types; empty today). Borrowed `repo` list: no-restricted-syntax, typescript-eslint type-import rules,
  no-restricted-imports. Oxlint JSON presets live in presets/oxlint/.

  Scenario: every preset member is a registered rule or a borrowed rule id; no backlog row is present
  Scenario: migrate-from-effect contains every migrate rule and no-effect-import at error
  Scenario: recommended contains no migrate rule and no explicit-return-type
  Scenario: strict raises every warn to error
  Scenario: typed contains only needs:types rows (empty today)
  Scenario: borrowed.repo contains the wildcard and type-import rules with their agent notes (catalogue kind borrowed)
  Scenario: oxlint JSON presets parse and reference only rule ids that oxlint or the plugin provides (oxlint's own ids are read from its JSON rule list)
  Scenario: exceptional: oxlint's rule list does not depend on who runs it
    Given the environments of an AI agent shell (AI_AGENT=1), a person's shell (no agent or Actions variables) and GitHub Actions (GITHUB_ACTIONS=true)
    When oxlint's rule list is read in each
    Then the three lists are equal and hold the core rule no-empty
  Scenario: exceptional: a rule-list command that could not start, was stopped or exited non-zero is never trusted
    Given a run of the rule-list command that could not start, one stopped by SIGTERM, and one that printed a valid list but exited with status 2
    Then reading each fails with "could not start", "was stopped by signal SIGTERM" or "exited with status 2" and the command
  Scenario: an empty or unreadable oxlint rule list fails with a message naming the command (invalid)
    Given a clean run whose output is missing, blank, not JSON, an empty array, or an array without a rule object
    Then reading it fails with "printed nothing", "did not print JSON" or "listed no rules" and the command
  Scenario: exceptional: a catalogue row naming an unknown preset fails buildPresets with a message naming the row

  Added scenarios (same feature, our words):
  Scenario: the plugin object carries meta, rules, flat configs and the borrowed lists
    Given the exported plugin
    Then meta has a name and a version, rules equal the registered rules (no aliases, owner decision Q23)
    And configs has the four presets, each a non-empty array of flat-config objects for the non-typed presets, registering the plugin under its prefix
    And recommended, strict and migrate-from-effect each have a second entry limited to .ts files for the borrowed TypeScript rules (DL-166)
  Scenario: presets are generated from the rows given to buildPresets
    Given a catalogue of two built rows and one backlog row
    Then only the built rows appear, with the severity of their row

  Scenario: a letter-S row (presets: strict) is in strict only, never in recommended or migrate-from-effect
  Scenario: a letter-I row (presets: internal) is in internal only; internal also holds every strict row
  Scenario: a borrowed row produces no @better-effect/<id> key in any preset
  Scenario: a flagged row (no presets) is in no preset
  Scenario: plugin.configs has no internal key, while the named export repoConfigs.internal holds the internal flat config, which sets @better-effect/no-magic-option-values to error
  Scenario: borrowed.typed holds @typescript-eslint/no-floating-promises (ignoreVoid false, ignoreIIFE false) and @typescript-eslint/no-misused-promises
  Scenario: borrowed.recommended holds @typescript-eslint/no-namespace
  Scenario: every borrowed rule of every list has a non-empty agent note

  T-990 (integration, RED step): the 43 backlog rules are registered, so the members are pinned LITERALLY (a count alone hides a swap):
  Scenario: recommended holds exactly the 50 listed rules, with the listed 19 at warn and the rest at error (T-1139: plus unwrap-at-edges and no-underscore-tag at error and no-unused-deps at warn; T-1503: plus no-renamed-api at error; #326: plus no-retry-if at error)
  Scenario: strict holds recommended plus no-dynamic-span-name, no-leaky-failure-body, no-tag-on-data, no-unbounded-capacity, no-unlisted-secret, suggest-extract (56), all at error
  Scenario: migrate-from-effect holds recommended plus race-semantics (T-1139), no-effect-import and the 16 migrate-* rules (68), all at error
  Scenario: typed holds exactly the five needs-types rows
  Scenario: internal holds strict plus core-mcwa-only, no-top-level-await and no-runtime-sniffing (59), all at error
  Scenario: oxlint recommended.json and migrate-from-effect.json hold their preset minus the needs-types rows (47 and 65 plugin rows) plus the core borrowed entries (no-empty in both; no-eval and no-new-func in recommended only) and typescript/consistent-type-imports in both (DL-166) (51 and 67) with the preset levels, and nothing else
  Scenario: the dropped explicit-concurrency is not registered, has no row and is in no preset
  Scenario: the dropped no-effect-construct (owner decision Q22) is not registered, has no row and is in no preset

  Scenario: the backlog row no-conflicting-dep-names is not registered and in no preset
  Scenario: explicit-return-type stays registered and in no preset (PT-15)
  Scenario: every built plugin row is registered and every registered rule has a built row (no unregistered drift)

  T-1139 (H7 presets, RED step): the flagged rows are promoted and `no-unused-deps` is registered. The members stay pinned LITERALLY:
  Scenario: race-semantics is in migrate-from-effect only, never in recommended, strict or internal
  Scenario: no-unused-deps is registered, built, and in recommended, strict and migrate-from-effect
  Scenario: every built plugin row is in a preset, except explicit-return-type (PT-15) and the flagged no-generic-error (until #611)
  Scenario: exceptional: no-conflicting-dep-names is letter R in the catalogue but stays backlog, so it is registered nowhere and in no preset

  Plan 2026-11-30 (T-991, REPLAN-lint-backlog §2.1, §4.1, §5): the new cases use synthetic rows only, so they stay valid when rows are built.

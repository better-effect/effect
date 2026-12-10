Feature: Lint rules renamed by DL-95 answer only to their new ids (owner decision Q23), and the severities are pinned
  As a user with a lint config that names the old rule ids
  I want each renamed rule to answer to its new id, and the old id to be no rule at all
  So that before v1 a rename is just a rename, and the repository itself speaks only the new ids

  Background:
    Given the five DL-95 renames, old id to new id:
      | old id                      | new id                    |
      | unique-tag                  | no-duplicate-error-name   |
      | no-nonexhaustive-tag-switch | no-nonexhaustive-switch   |
      | no-tag-class-mismatch       | no-name-class-mismatch    |
      | airlock-transient-safe      | no-unsafe-transient       |
      | consistent-dep-names        | no-conflicting-dep-names  |
    And no old id has an alias since owner decision Q23, including the sixth pair, `no-throw-failure` to `no-throw-in-op` (DL-122)
    And the first four are built plugin rules; the fifth is a backlog row whose finding comes from `better-effect check`

  @DL-95 @Q-LT-23 @Q-LT-31 @Q-LT-25
  Scenario: [RN-01] each new id is the catalogue row and remembers the old id
    When the catalogue is read
    Then a row has the new id and its `renamedFrom` is the old id
    And no row has the old id as its own id
    And the five built new ids are registered rules, and the five old ids are not registered rules

  @DL-95
  Scenario: [RN-02] presets name only the new ids, at the severity the rule had before
    When the presets are generated
    Then no preset holds an old id
    And `no-duplicate-error-name`, `no-name-class-mismatch` and `no-unsafe-transient` are errors in recommended, strict and migrate-from-effect
    And `no-nonexhaustive-switch` is a warning in recommended and an error in strict and migrate-from-effect
    And the internal preset holds the four new ids at error

  @DL-95 @Q23
  Scenario: [RN-03] no old id is a rule of the plugin
    When the plugin object is read
    Then none of the five old ids of the Background is in `plugin.rules`, nor `no-throw-failure`, nor `no-empty-catch`

  @Q23
  Scenario: [RN-04] no source file keeps the alias kit
    Given every TypeScript file under `src` of the package
    Then none of them holds the names `aliasRule`, `RENAMED_RULE_MESSAGE_ID` or `RULE_ALIASES`
    And the files `src/kit/alias-rule.ts` and `src/kit/rule-aliases.ts` do not exist

  @Q23
  Scenario: [RN-05] exceptional: a config that names an old built id finds no rule
    Given a flat config that registers the plugin under `@better-effect` and turns one of the four old built ids on at error
    When ESLint lints the source `export const a = 1;` with it, without a file name
    Then ESLint fails because it cannot find a rule of that name in the plugin, for each of the four old built ids

  @DL-95
  Scenario: [RN-06] the repository configs name only the new ids
    When `eslint.config.ts`, `rslint.config.ts` and `.oxlintrc.json` are read as text
    Then none of the six old ids appears in any of the three files

  @DL-95 @Q-LT-25
  Scenario: [RN-07] dependency-name conflicts are an error, underscore tags are an error, unused deps are a warning
    When the catalogue and the presets are read
    Then the row `no-conflicting-dep-names` has severity error
    And `no-underscore-tag` is an error in recommended and strict
    And `no-unused-deps` is a warning in recommended and an error in strict, migrate-from-effect and internal

  @DL-95 @Q-LT-22
  Scenario: [RN-08] the agent batch size default is ten
    When `CHECK_DEFAULTS` is read
    Then `agentBatchSize` is 10

Feature: Lint rules renamed by DL-95 keep a deprecated alias, and the severities are pinned
  As a user with a lint config that names the old rule ids
  I want each renamed rule to answer to its new id, and the old id to keep working while it warns
  So that a rename never silently turns a rule off, and the repository itself speaks only the new ids

  Background:
    Given the five DL-95 renames, old id to new id:
      | old id                      | new id                    |
      | unique-tag                  | no-duplicate-error-name   |
      | no-nonexhaustive-tag-switch | no-nonexhaustive-switch   |
      | no-tag-class-mismatch       | no-name-class-mismatch    |
      | airlock-transient-safe      | no-unsafe-transient       |
      | consistent-dep-names        | no-conflicting-dep-names  |
    And the sixth pair, `no-throw-failure` to `no-throw-in-op` (DL-122), has no alias since owner decision Q23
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

  @DL-95 @DL-66 @Q23
  Scenario: [RN-03] every old built DL-95 id is kept as a deprecated alias in the plugin
    When the plugin object is read
    Then `RULE_ALIASES` maps exactly the four old built DL-95 ids to their new ids
    And each of those old ids is in `plugin.rules`, its meta says `deprecated: true` and `replacedBy` is the one full new id `@better-effect/<new id>`
    And no new id is marked deprecated
    And `consistent-dep-names` is not an alias, because it was never a registered rule
    And `no-throw-failure` is not in `plugin.rules`

  @DL-95 @DL-66
  Scenario: [RN-04] an alias warns once per file that its id is renamed
    Given a source file with nothing wrong in it
    When it is linted with the old id enabled
    Then there is exactly one report, with message id `renamedRule`
    And its text names the old id, the new id and says to rename the config entry
    And linting the same file with the new id enabled gives no report

  @DL-95 @DL-66
  Scenario: [RN-05] an alias still finds what the new rule finds
    Given a source file in which two failure classes carry the same name
    When it is linted with the old id `unique-tag` enabled
    Then the reports are one `renamedRule` and one `duplicateTag`
    And linting the same file with the new id `no-duplicate-error-name` gives only the `duplicateTag` report
    And an alias with several findings still gives one `renamedRule` per file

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

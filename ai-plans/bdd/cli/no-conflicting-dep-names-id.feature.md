Feature: the dep-name check reports under its renamed finding id
  As a developer who reads `better-effect check` output or a config that names the check
  I want the whole-program dep-name check to use the id `@better-effect/no-conflicting-dep-names`
  So that the check and the lint row it belongs to carry one name (DL-95 Q-LT-25)

  @DL-95 @Q-LT-25
  Scenario: [DN-01] the finding id constant is the new id
    When `DEP_NAMES_RULE` is read from the dep-name step
    Then it is `@better-effect/no-conflicting-dep-names`
    And the old id `@better-effect/consistent-dep-names` appears in no finding of the step

  @DL-95 @Q-LT-25
  Scenario: [DN-02] a conflict still gives one finding under the new id
    Given two ops in one package declare the dep `db` with different types
    When the step runs
    Then there is one finding and its `rule` is `@better-effect/no-conflicting-dep-names`

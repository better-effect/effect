Feature: tools/scripts/module-state-cli, no module-level mutable state in cli (QG-04.2, owner decision Q24)

  The report of the rule `local/no-module-state` reads this repository. For the package cli it must list
  nothing, and no source of cli may silence the rule instead.
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  Scenario: [MSC-01] the report lists nothing below packages/cli/src (valid)
    Given this repository
    When the module state report reads it
    Then no finding names a file below `packages/cli/src`

  Scenario: [MSC-02] [regression] no cli source silences the rule (invalid)
    Given every file below `packages/cli/src`, the entry `index.ts` among them
    Then none of them holds the text `local/no-module-state`

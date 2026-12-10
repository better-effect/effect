@lint @EA-03 @Q18
Feature: the op-body and callee rules share their logic
  As a maintainer of the lint package
  I want each piece of logic of these rules written once
  So that a fix has one place to go
  jscpd scans the package sources with the settings of the repository file `.jscpd.json`, through the
  support helper of the kit slice, which leaves out the baseline fields and throws when a run proves
  nothing. Its error paths have their own cases in `no-clones-kit.spec.ts`.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [RL-01] the 24 clone pairs of this slice are gone
    Given the sources of this repository
    When the scan runs and its clones are filtered to the 22 file pairs of this slice
    Then none is left

  Scenario: [RL-02] [regression] the settings of the scan are not loosened
    Given the repository file `.jscpd.json`
    When its settings are read
    Then it ignores exactly the six kinds of paths it ignores today
    And it still reports clones of 50 tokens and 5 lines, or smaller ones

Unit tests are generated from this BDD description.

@lint @EA-03 @Q18
Feature: the migrate rules share their node and text readers
  As a maintainer of the lint package
  I want each reader of nodes and source text written once
  So that a fix has one place to go
  jscpd scans the package sources with the settings of the repository file `.jscpd.json`, from a temporary
  copy without the baseline fields `baselineFromRef` and `failOnNewClones` (#907), so the scan depends on no
  git ref. Its report names files relative to `packages/`. A run that proves no scan is an error, never an
  empty list of clones.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [MR-01] the 9 clone pairs of the node and text readers are gone
    Given the sources of this repository
    When the scan runs and its clones are filtered to the 9 file pairs of the node and text readers
    Then none is left

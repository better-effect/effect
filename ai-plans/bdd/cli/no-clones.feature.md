@cli @EA-03 @Q18
Feature: packages/cli/src has no duplicated block
  As a maintainer of the CLI
  I want every piece of its logic written once
  So that a fix has one place to go

  jscpd scans only the `.ts` files below `cli/src`, with the settings of the repository file `.jscpd.json`. Its report is read as JSON, and it names files relative to `packages/`.
  The scan depends on no git ref: it runs with a temporary copy of the settings without the baseline fields `baselineFromRef` and `failOnNewClones` (#907).
  A run that does not start, exits with a failure, writes no report or a malformed one, or analyses no file is an error that shows the exit status and the output of jscpd. It is never an empty list of clones.
  The number of analysed sources must be a whole number of at least one: zero means no file was analysed, and any other value makes the report malformed.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [CL-01] no clone pair lies inside packages/cli/src
    Given the sources of this repository
    When jscpd scans the CLI sources as described above
    Then the report lists no clone pair

  Scenario: [CL-02] [regression] the scan depends on no git ref
    Given a folder outside any git repository that holds a copy of `.jscpd.json` with a baseline ref and two equal source files below `packages/cli/src`
    When the same scan runs on that folder
    Then it succeeds and reports exactly one clone pair, between those two files

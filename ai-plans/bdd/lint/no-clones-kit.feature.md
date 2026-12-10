@lint @EA-03 @Q18
Feature: the kit of packages/lint/src shares its logic with the rules
  As a maintainer of the lint package
  I want each helper of the kit written once
  So that a fix has one place to go
  jscpd scans the package sources with the settings of the repository file `.jscpd.json`, from a temporary
  copy without the baseline fields `baselineFromRef` and `failOnNewClones` (#907), so the scan depends on no
  git ref. Its report is read as JSON and names files relative to `packages/`. A run that does not start,
  fails, writes no report or a malformed one, or analyses no file is an error that shows the exit status
  and the output. It is never an empty list of clones. The number of analysed sources must be a whole
  number of at least one.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [KC-01] the 8 clone pairs of the kit slice are gone
    Given the sources of this repository
    When the scan runs and its clones are filtered to the 8 file pairs of the kit slice
    Then none is left

  Scenario: [KC-02] [regression] the scan depends on no git ref
    Given a folder outside any git repository whose settings name a baseline ref, with two equal source files below `packages/lint/src`
    When the scan runs on that folder
    Then it reports exactly one clone pair, between those two files

  Scenario: [KC-03] [regression] a tree with no source file is an error
    Given a folder that holds the settings and no source file
    When the scan runs on it
    Then it throws, naming the exit status 1 of jscpd

  Scenario: [KC-04] [regression] a tree without .jscpd.json is an error that names the file
    Given an empty folder
    When the scan runs on it
    Then it throws an error that names `.jscpd.json`

  Scenario: [KC-05] [regression] a jscpd that cannot start is an error that says it did not start
    Given a jscpd program path that does not exist
    When the scan runs with it
    Then it throws an error that says jscpd did not start

  Scenario: [KC-06] [regression] a failed run or a malformed report is an error, never an empty list
    Given stand-ins for jscpd that exit with 3, exit with 0 without a report, write text that is not JSON,
    write a count of sources that is not a whole number, leave out the list of duplicates, name a side
    of a clone without a file name, or count no source
    When the scan runs with each of them
    Then each run throws an error that says what went wrong

  Scenario: [KC-07] [regression] pairsAmong matches a pair of file names in either order
    Given clone pairs between several files, one of them a file with itself
    When they are filtered by wanted pairs
    Then a wanted pair matches in either order of its two names
    And a pair that shares only one file with a wanted pair does not match
    And no wanted pair matches nothing

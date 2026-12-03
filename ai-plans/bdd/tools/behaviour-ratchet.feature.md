Feature: pending behaviour rows never increase (behaviour-coverage --base)
  As a maintainer of the workspace
  I want a pull request to be refused when it leaves a package with more untested behaviour rows than before
  So that coverage can only stay or improve while the rows are still being tested

  With "--base <ref>" the tool does its normal report and then compares the working tree with the merge base of
  <ref> and HEAD. On both sides a spec row is pending when no test title covers it and the allow-list does not name
  it. A title covers a row when "[B-<id>]" stands in the decoded text of the first argument of an "it" or "test"
  call whose other modifiers are only "only", "each", "concurrent" or "sequential", inside no "describe" that has
  another modifier. Conditions are never evaluated. The base is read from git at the same tree paths, without a
  checkout. Only the packages of the base are compared. The enforced list plays no part in the comparison.

  "The tree" below is a temporary git repository with the rows folder, the allow-list, the enforced list, the ledger
  and the package test folders at the default paths. "The run" is the tool with "--base main" on a branch off main.
  The trees are built and run with every inherited git variable and the caller's git configuration switched off.

  @RT-01
  Scenario: [RT-01] a tree with pending rows and no change passes and names the merge base (valid)
    Given a tree whose package core has one covered and one pending row, and a branch with no change
    When the run happens
    Then it exits 0 and prints "ratchet: compared with main at <the first 12 characters of the merge base>"
    And with "--json" it exits 0 and the whole output is one JSON object with no "errors"

  @RT-02
  Scenario: [RT-02] a mention is not coverage once the test title is gone (invalid)
    Given a tree whose row core-demo is covered by one test title
    When the branch removes that test and keeps the id in a comment and in the header block of the spec file,
      or the base title spelled the opening bracket as a unicode escape so that the file holds no literal bracketed id,
      or the base title stood in a spec file with a non-ASCII name under git's default path quoting
    Then the run exits 1 and prints "core: pending spec rows rose from 0 to 1 since main", asks for a test titled
      with the id and names B-core-demo
    And with "--json" the whole output is one JSON object whose "errors" is a list of messages, one of which holds
      that failure and names B-core-demo

  @RT-03
  Scenario: [RT-03] a new spec row without a test is refused (invalid)
    Given a tree with rows for core on the base
    When the branch adds a spec row without a test, or turns an open row without a test into a spec row
    Then the run exits 1 and names that row

  @RT-04
  Scenario: [RT-04] the count is per package, so swapping one covered row for another passes (valid)
    Given a tree whose core has one covered and one pending row
    When the branch covers the pending row and removes the test of the covered one
    Then the run exits 0

  @RT-05
  Scenario: [RT-05] covering a pending row passes and the report shows it (valid)
    Given a tree whose core has one covered and one pending row
    When the branch adds a test titled with the pending row
    Then the run exits 0 and prints "core: 2/2 spec rows covered"

  @RT-06
  Scenario: [RT-06] the first rows file of a package sets its own start (valid)
    Given a tree with rows for core only
    When the branch adds a rows file for another package, with pending rows
    Then the run exits 0

  @RT-07
  Scenario: [RT-07] a rows file of the base cannot disappear (invalid)
    Given a tree with rows for core on the base
    When the branch removes that rows file, or renames it
    Then the run exits 1 and prints "core: rows file of the base is missing"

  @RT-08
  Scenario: [RT-08] dropping an allow-list entry without a test is refused (invalid)
    Given a tree whose base allow-lists a row of core that has no test
    When the branch removes the entry and adds no test
    Then the run exits 1 and names that row

  @RT-09
  Scenario: [RT-09] coverage that landed on main after the branch forked is not blamed on the branch (valid)
    Given a tree where main gained a test for a pending row after the branch forked, and the branch changes nothing
    When the run happens
    Then it exits 0 and prints the merge base, not the tip of main

  @RT-10
  Scenario: [RT-10] a base that cannot be compared stops the run (exceptional)
    Given a tree and a ref that does not exist, or a ref that shares no history with HEAD
    When the run happens with that ref
    Then it exits 2 and the message names the ref and says to fetch it
    And for the ref that does not exist git's own message follows

  @RT-11
  Scenario: [RT-11] a folder that is no git repository stops the run (exceptional)
    Given the files of a tree in a folder that is no git repository
    When the tool runs with "--base main"
    Then it exits 2 and the message names main and says to fetch it

  @RT-12
  Scenario: [RT-12] a malformed rows line on the base is reported with its base location (exceptional)
    Given a tree whose base rows file of core holds a second line that is not JSON, and a branch that repairs it
    When the run happens
    Then it exits 2 and the message holds "<the first 12 characters of the merge base>:ai-plans/rows/core.jsonl:2"

  @RT-13
  Scenario: [RT-13] the repository gate compares with origin/main and is never cached (valid)
    Given the repository
    When tools/project.json and nx.json are read
    Then the behaviour-coverage target runs the script with "--base origin/main"
    And nx.json keeps that target uncached

  @RT-14
  Scenario: [RT-14] the base is read at the same tree paths in any layout (invalid)
    Given a tree with another layout: an absolute rows path inside the repository with a "libs" packages root and its
      own allow-list, or packages directly at the repository root with "--packages-root .", or nested rows, allow-list
      and packages folders, or the rows folder reached through an alias of the repository root
    When the branch removes the only test title of a row and the tool runs with "--base main" and those options
    Then it exits 1 and names that row

  @RT-15
  Scenario: [RT-15] a ratchet path outside the repository has no base version (exceptional)
    Given a tree and a valid rows folder, allow-list and packages root outside it
    When the tool runs with "--base main" and one of "--rows", "--allow" or "--packages-root" pointing there
    Then it exits 2 and prints "--base: <option> <value> is outside the repository; it has no base version"

  @RT-16
  Scenario: [RT-16] only a title that is registered without a condition covers a row (invalid)
    Given a tree whose rows are covered on the base by plain "it" titles
    When the branch keeps each id only in one of these: an "it.skip" title, an "it.todo" title, a "test.skip.each"
      title, an "it" inside "describe.skip", an "it.skipIf(true)" title, an "it.runIf(false)" title, an
      "it.runIf(true)" title, an "it" inside "describe.skipIf(true)", an "it.fails" title, a table cell, a
      "describe" title, a plain string, a comment
    Then the run exits 1, prints "core: pending spec rows rose from 0 to 13 since main" and names all thirteen rows

  @RT-16
  Scenario: [RT-16] every unconditional way to register a title keeps the coverage (valid)
    Given a tree whose rows are covered on the base by plain "it" titles
    When the branch rewrites them as a "test" title, an "it.only" title, an "it.each(table)" title, a
      "test.concurrent" title, a template literal title with a substitution, and an "it" inside a "describe" and
      inside a "describe.each(table)"
    Then the run exits 0

  @RT-17
  Scenario: [RT-17] a symbolic link inside the repository is not a ratchet path (exceptional)
    Given a tree and a rows path that goes through a symbolic link: the base links it to the core rows and the branch
      retargets it to a folder without them, or the link exists only in the working tree, or only in the base because
      the branch put a real folder in its place, or only in the base for a folder above the rows folder
    When the tool runs with "--base main" and that rows path
    Then it exits 2 and prints "--base: --rows <value> goes through the symbolic link <component> (in the working tree
      or at the base); ratchet paths must be real paths inside the repository"

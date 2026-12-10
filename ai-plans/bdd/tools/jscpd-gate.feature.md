Feature: jscpd duplicate-code gate on packages/<name>/src (DL-71, DL-95, Q-LT-30, G8 EA-03; .jscpd.json, tools/project.json)
  As a maintainer who gates on `pnpm nx run tools:jscpd`
  I want every new copied block in package sources to fail the gate
  So that duplication is refactored before it merges, while the clones already on origin/main do not block unrelated work

  A clone is at least 50 tokens and 5 lines. Tests, specs, declaration and generated files are not scanned. There is
  no overall-percentage threshold: jscpd builds a throwaway baseline from the origin/main tree with the same config
  and fails when the working tree has a clone the baseline lacks (no stored baseline file). A scan that analyses no
  file fails too, so a wrong path or pattern cannot pass silently.

  Scenario: [JG-01] the config pins the DL-95 flags and the package-source scope (valid)
    Given .jscpd.json
    When it is read as JSON
    Then minTokens is 50, minLines is 5, the format is typescript, path is packages and the pattern keeps only TypeScript files under each package src folder
    And tests, specs, declaration files and generated files are ignored
    And baselineFromRef is "origin/main", failOnNewClones is 0 and failOnEmpty is true
    And there is no threshold, stored baseline, update-baseline, exit-code or allow-list key
  Scenario: [JG-02] tools:jscpd runs the pinned binary with that config and is never served from the Nx cache (valid)
    Given tools/project.json and pnpm-workspace.yaml
    When the jscpd target and the catalog are read
    Then the target runs `jscpd --config .jscpd.json` with cache false, because the baseline ref moves without any file input changing
    And when that run fails, the target prints a hint that a new clone can be an edit inside a clone origin/main already has, to be removed, and names the clean-up issues
    And the catalog pins jscpd to the exact version 5.4.3
  Scenario: [JG-03] clones that origin/main already has pass and are still listed (valid)
    Given a package whose src repeats one 12-line block in two files, committed and pointed to by origin/main
    When jscpd runs with the repo config on the unchanged tree
    Then it exits 0, names both files and marks no clone as new
  Scenario: [JG-04] [regression] a block repeated only in test folders and spec files passes (valid)
    Given origin/main with one small package source, and a working tree that adds the block once in src and again in two test files and one spec file
    When jscpd runs with the repo config
    Then it exits 0 and reports 0 clones after analysing the src file
  Scenario: [JG-05] a new block repeated in package sources fails and names both files (invalid)
    Given origin/main with one small package source, and a working tree that adds the same 12-line block in two src files
    When jscpd runs with the repo config
    Then it exits non-zero, marks the clone as new, names both files and says the clone is not in the baseline
  Scenario: [JG-06] a third copy of a block that origin/main already repeats fails (invalid)
    Given the clone of JG-03 on origin/main, and a working tree that adds a third src file with the same block
    When jscpd runs with the repo config
    Then it exits non-zero and marks a clone with the third file as new
  Scenario: [JG-07] a missing origin/main ref fails and names it (exceptional)
    Given a git checkout with a package source but no origin/main ref, as in a shallow CI clone
    When jscpd runs with the repo config
    Then it exits non-zero and says the ref origin/main was not found
  Scenario: [JG-08] [regression] a missing scan path fails instead of passing silently (exceptional)
    Given the repo config in a git checkout with an origin/main ref and no packages folder
    When jscpd runs with the repo config
    Then it exits non-zero and names the missing path
  Scenario: [JG-09] a scan that analyses no file fails instead of passing silently (exceptional)
    Given origin/main and a working tree whose only package source is shorter than one clone
    When jscpd runs with the repo config
    Then it exits non-zero and says no file was analysed

  Scenario: [JG-10] an edit inside a clone that origin/main already has fails as new, and the gate says to remove the clone (invalid)
    Given the clone of JG-03 on origin/main, and a working tree that adds one comment line inside the block of the second file
    When the tools:jscpd command runs in the fixture
    Then it exits non-zero, reports the clone as new and prints the hint
    And the same command on the unchanged fixture exits zero and prints no hint

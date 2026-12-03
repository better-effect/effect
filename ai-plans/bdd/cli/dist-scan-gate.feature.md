@cli @DL-37
Feature: the dist scan gate of one package (packages/cli/scripts/dist-scan-gate.ts)
  As a maintainer who publishes the packages
  I want one command that scans the built files of a package
  So that a build with top-level await or a left "using" declaration fails the gates

  A temporary root holds "packages/demo" with a package.json and hand-written files below "dist". The runner
  is started as a child process from that root, as "node <repo>/packages/cli/scripts/dist-scan-gate.ts"
  followed by its arguments. A clean package has a manifest with "sideEffects": false.
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  Scenario: [DG-01] a clean build passes (valid)
    Given a built clean package "demo"
    When the runner runs for "demo"
    Then it exits 0, prints "dist scan demo: 0 findings" on stdout and nothing on stderr

  Scenario: [DG-02] a top-level await in a sub-folder is a finding (invalid)
    Given "dist/nested/x.js" with a top-level await on line 3
    When the runner runs for "demo"
    Then it exits 1
    And a line of stderr starts with "packages/demo/dist/nested/x.js:3: be/no-top-level-await:"

  Scenario: [DG-03] a "using" declaration is a finding (invalid)
    Given "dist/index.js" with a "using" declaration on line 2
    When the runner runs for "demo"
    Then it exits 1
    And a line of stderr starts with "packages/demo/dist/index.js:2:" and mentions "using"

  Scenario: [DG-04] findings in two files are each printed and counted (invalid)
    Given a top-level await in "dist/first.js" and one in "dist/second.js"
    When the runner runs for "demo"
    Then it exits 1 and stderr holds one line for each file
    And stdout is "dist scan demo: 2 findings"

  Scenario: [DG-05] a package without a dist folder fails (invalid)
    Given a clean package "demo" that was not built
    When the runner runs for "demo"
    Then it exits 1 and stderr has a line that starts with "packages/demo/dist:1: be/no-dist:"

  Scenario: [DG-06] a package that declares side effects fails (invalid)
    Given a built package "demo" whose manifest says "sideEffects": true
    When the runner runs for "demo"
    Then it exits 1 and stderr has a line that starts with "packages/demo/package.json:1: be/side-effects:"

  Scenario: [DG-07] a wrong number of arguments is a usage error (invalid)
    Given a built clean package "demo"
    When the runner runs without an argument, and with the two arguments "demo" "demo"
    Then each run exits 2 and stderr holds "usage: dist-scan-gate.ts <project>"

  Scenario: [DG-08] an unknown project is named (invalid)
    Given a temporary root without "packages/ghost/package.json"
    When the runner runs for "ghost"
    Then it exits 2 and stderr holds "ghost: no packages/ghost/package.json"

  Scenario: [DG-09] a scan that cannot finish says why, without a stack trace (exceptional)
    Given a built package "demo" with the symbolic link "dist/link.js"
    When the runner runs for "demo"
    Then it exits 2 and stderr holds "dist scan: dist/link.js is a symbolic link"
    And stderr has no line of a stack trace

  Scenario: [DG-10] findings go to stderr and the summary to stdout (invalid)
    Given a top-level await on line 1 of "dist/index.js"
    When the runner runs for "demo" from the temporary root
    Then it exits 1
    And stderr is exactly one line, which starts with "packages/demo/dist/index.js:1: be/no-top-level-await:"
    And stdout is exactly "dist scan demo: 1 findings"

Feature: check command (is the migration done?)
  As a developer or an agent who migrated a project away from Effect
  I want one command that finds every leftover reference
  So that "done" is a zero-finding run with exit code 0, and everything else says what to fix

  Background:
    Given a project in a temp directory with real files
    And the check reads source through the ESLint migrate-from-effect preset (CK-01, CK-05), package.json (CK-02), the lockfile (CK-03), tool configs (CK-04) and airlocks (CK-06)
    And CK-06 writes a probe file next to each airlock, runs tsc through the Exec port and removes the probe again

  Scenario: a clean migrated project exits 0
    Given a project whose sources import only better-effect, define every op with a name (SP-15, DL-50: a named function body) and whose package.json lists no Effect package
    When check runs
    Then findings and warnings are empty, clean is true and the exit code is 0
    And the progress says 0 files with Effect

  Scenario: a leftover Effect import is a CK-01 finding naming the file
    Given src/late.ts imports `effect/Schedule`
    When check runs
    Then one finding names src/late.ts, its rule is the no-effect-import rule and the exit code is 1
    And the progress counts 1 file with Effect

  Scenario: effect in devDependencies is a CK-02 error
    Given package.json lists effect under devDependencies
    When check runs
    Then a CK-02 finding names package.json and the exit code is 1

  Scenario: effect kept for leftover imports is not also a CK-02 finding (T-884)
    Given package.json lists effect and src/late.ts still imports it
    When check runs
    Then the only finding is the CK-01 residue naming src/late.ts and there is no CK-02 finding
    And the same holds for a test file that imports `effect/testing` and for `@effect/platform` listed while a source imports it

  Scenario: effect listed while no source imports it stays a CK-02 error (T-884)
    Given package.json lists effect and no source file imports any Effect package
    When check runs
    Then a CK-02 finding names package.json

  Scenario: a transitive Effect package in the lockfile is a warning
    Given a pnpm lockfile where some-lib depends on @effect/platform
    When check runs without strict
    Then there is a CK-03 warning that names the chain, there is no finding and the exit code is 0

  Scenario: strict turns the lockfile warning into an error with the parent chain
    Given the same lockfile
    When check runs with strict
    Then the CK-03 entry is a finding whose message holds "some-lib@1.0.0 > @effect/platform@0.1.0" and the exit code is 1

  @ST-46 @C-05
  Scenario: a pnpm lockfile whose Effect package is only in its second document is CK-03
    Given a clean project whose pnpm-lock.yaml has two documents: the one pnpm writes for its own install of pnpm 12.6.0, then the lockfile where some-lib depends on @effect/platform
    When check runs without strict
    Then there is exactly one warning with rule CK-03, file pnpm-lock.yaml and the message "Effect package in the dependency tree: some-lib@1.0.0 > @effect/platform@0.1.0. Remove or replace the package that pulls it in.", there is no finding and the exit code is 0
    When check runs with strict on the same project
    Then that same entry is the one CK-03 finding, there are no warnings and the exit code is 1

  Scenario: bundler externals that mention effect are a CK-04 finding
    Given rslib.config.ts lists effect in its externals
    When check runs
    Then a CK-04 finding names rslib.config.ts and the exit code is 1

  Scenario: an airlock whose union misses a member of classify is a CK-06 finding
    Given airlocks/http.ts and a tsc that reports a type error in the probe airlocks/http.be-probe.ts
    When check runs
    Then a CK-06 finding names airlocks/http.ts and the probe file is gone afterwards

  Scenario: an airlock that tsc accepts is clean
    Given airlocks/http.ts and a tsc that prints nothing
    When check runs
    Then there is no CK-06 finding and tsc ran once through Exec

  Scenario: findings are printed one per line in the catalogue format
    Given a finding with a file, a line, a rule and a message
    When it is formatted
    Then the text is "<file>:<line>: <rule>: <message>", and without a line "<file>: <rule>: <message>"

  Scenario: --format=json prints the findings as one JSON array
    Given a project with one leftover import
    When the command runs with --format=json
    Then the exit code is 1 and the only output line parses to an array with that finding
    And that line equals the JSON of the findings of the run

  Scenario: arguments are read
    When the arguments are --strict and --format=json
    Then both options are true
    And no arguments give both false

  @Q40 @Q23
  Scenario: --json is a usage error that names --format=json
    When the command runs with --json
    Then the exit code is 2, the output contains "--json is now --format=json" and no check ran

  Scenario: [regression] no output option prints the text output
    Given a clean source, src/late.ts that imports `effect/Schedule`, a clean package.json and a pnpm lockfile where some-lib depends on @effect/platform
    When the command runs with no arguments
    Then the exit code is 1 and the output is exactly three lines
    And the first is the finding of src/late.ts in the format "<file>:<line>: <rule>: <message>"
    And the second is "warning: pnpm-lock.yaml: CK-03: Effect package in the dependency tree: some-lib@1.0.0 > @effect/platform@0.1.0. Remove or replace the package that pulls it in."
    And the third is "1 of <files> files still use Effect; 1 findings, 1 warnings", where <files> is the number of files the check read

  @Q40
  Scenario: --format=text prints the same lines as no output option
    Given the same project
    When the command runs with --format=text and with no arguments
    Then both runs give the same exit code and the same lines

  Scenario: a bad flag is a usage error with exit 2
    When the command runs with --bogus
    Then the exit code is 2 and the output names the flag and no check ran

  Scenario: an internal exception is exit 7, not a finding
    Given a file system port whose every call fails with "boom"
    When the command runs
    Then the exit code is 7 and the output contains "boom"

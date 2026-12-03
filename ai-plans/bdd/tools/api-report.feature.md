@tools @D-Q93
Feature: api-report: each published package has a committed API report that matches its declarations (Q93.1, DL-173)
  "node tools/scripts/api-report.ts <project> [--write]" reads the declaration entry that the package publishes
  (publishConfig.exports "." types, else exports "." types) and lets API Extractor write a fresh report into a
  temporary folder of the package. Another package of the scope is read from its published declarations, as an
  external import. API Extractor's own comparison and its bookkeeping messages are not used: the committed report
  etc/<package>.api.md is compared with the fresh one as exact text, after turning CRLF line ends of the committed
  text into LF. A missing report is "missing", a different one "changed" with a line diff, an equal one
  "unchanged". Any error or warning that is not written into the report, or a declaration API Extractor stops on,
  is "failed". Write mode copies the fresh report over a missing or different committed one ("written"). The
  command exits 0 for unchanged and written, 1 for changed, missing and failed, and 2 for a root it cannot check.
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  "The fixture" below is a temporary root with packages/demo/package.json, named "@better-effect/demo", whose
  publishConfig.exports "." has types "./dist/index.d.ts", and a hand-written packages/demo/dist/index.d.ts.
  "The command" runs the script in that root.

  Scenario: [AR-01] an up-to-date report passes (valid)
    Given the declaration "export declare function one(): number;" and a report written in write mode
    When the report is checked
    Then the status is "unchanged" and the command exits 0

  Scenario: [AR-02] a new export without a new report fails with the diff (invalid)
    Given an up-to-date report, then "export declare const added: string;" added to the declarations
    When the report is checked
    Then the status is "changed" and the diff holds the line "+export const added: string;"
    And the command exits 1 and prints "packages/demo/etc/demo.api.md is out of date for @better-effect/demo: run
      pnpm nx run demo:api-report-write and commit the report", then the diff
    And the committed report is unchanged

  Scenario: [AR-03] a missing report fails, naming the package (invalid)
    Given the fixture with no etc folder
    When the report is checked
    Then the status is "missing" and no etc folder is created
    And the command exits 1 and prints "@better-effect/demo has no API report at packages/demo/etc/demo.api.md:
      run pnpm nx run demo:api-report-write and commit it"

  Scenario: [AR-04] write mode creates a report that is stable and machine-free (valid)
    Given the fixture
    When write mode runs twice
    Then the first run gives "written" and the second "unchanged"
    And the report starts with the API report heading of "@better-effect/demo", holds "export function one(): number;",
      uses LF line ends only and does not name the fixture root
    And for a stale report, write mode gives "written", the command with "--write" exits 0, the report holds the new
      export and a following check gives "unchanged"
    And with no etc folder, write mode gives "written" and the command with "--write" exits 0

  Scenario: [AR-05] what cannot be checked stops with exit 2 (exceptional)
    Given a root without dist/index.d.ts, or whose publishConfig.exports "." has no types, or the project name
      "nope" that no folder has, or no project name
    When the command runs
    Then it exits 2 and names "packages/demo/dist/index.d.ts" with "run the build first", or
      "packages/demo/package.json" with "types", or "nope" with "packages/nope/package.json", or prints
      "usage: node tools/scripts/api-report.ts <project> [--write]"

  Scenario: [AR-06] a forgotten export is written into the report and does not fail (valid)
    Given an unexported interface that an exported function returns, and an empty export statement
    When write mode and then check run
    Then check gives "unchanged" and the report holds "// Warning: (ae-forgotten-export) The symbol "Hidden" needs to
      be exported by the entry point index.d.ts"

  Scenario: [AR-06] a declaration API Extractor stops on fails (invalid)
    Given the declaration "export declare const broken: Missing;"
    When the report is checked
    Then the status is "failed" and the command exits 1 and prints a line that starts "api-extractor stopped on
      packages/demo/dist/index.d.ts: " and names "Missing"

  Scenario: [AR-06] the bookkeeping messages do not fail and other warnings do (valid and invalid)
    When each of "console-api-report-not-copied", "console-api-report-created" and "console-api-report-copied" at
      level warning, and "console-api-report-folder-missing" at level error, is judged
    Then none fails the check
    But "ae-unresolved-link" at level warning fails it

  Scenario: [AR-07] another package is an external import read from its published declarations (valid)
    Given a second package "base" whose workspace types entry is its source and whose dist declarations differ,
      linked under the node_modules of "demo" as pnpm links it, and a demo declaration that imports its type
    When write mode runs for "demo"
    Then no message names TS5097, ae-wrong-input-file-type or ae-forgotten-export
    And the report holds "import type { Base } from '@better-effect/base';" and "export function base(): Base;"

  Scenario: [AR-08] a dependency's non-declaration type file does not fail the check (valid)
    Given a dependency of "demo" under node_modules whose types entry is a .cts file, used by a demo declaration
    When write mode and then check run
    Then check gives "unchanged"
    And "ae-wrong-input-file-type" for a file outside node_modules fails the check, and for a file under
      node_modules it does not

  Scenario: [AR-09] every published package of the repository takes part in the report gate (valid)
    Given the repository
    When its reported packages and report problems are read
    Then the packages are exactly the folders under packages whose package.json is not private, sorted
    And there is no problem

  Scenario: [AR-10] a package that leaves the report gate is a problem (invalid)
    Given a temporary git repository with both target defaults in nx.json, a private package, and a published
      package "demo" with both targets and a tracked report, which has no problem
    When one thing is broken: no "api-report" target, no "api-report-write" target, a write command without
      "--write", a report that git does not track, a write default without "cache": false, a write target that sets
      "cache": true, or an "api-report" default without "^build"
    Then there is exactly one problem, which starts with "@better-effect/demo:" and names the target or the path

  Scenario: [AR-11] a package without targets or with a broken project file is reported (exceptional)
    Given a published package without project.json
    Then there is one problem for each of the two missing targets
    And a project.json that is not JSON throws a usage error that names "packages/demo/project.json"

  Scenario: [AR-12] a changed space inside a literal type is a change (invalid, then valid)
    Given a report written for "export declare const phrase: 'two spaces';", then the literal written with two spaces
    When the report is checked
    Then the status is "changed", the command exits 1 and the diff holds both the removed and the added line
    And after write mode, which gives "written", a following check gives "unchanged"

  Scenario: [AR-13] a CRLF checkout of an unchanged report is not drift (valid, then invalid)
    Given an up-to-date report rewritten with CRLF line ends
    When it is checked and written
    Then check gives "unchanged", the command exits 0, write mode gives "unchanged" and the file keeps CRLF
    And with a new export, check gives "changed" and the added and removed lines of the diff are exactly
      "+// @public (undocumented)" and "+export const added: string;", also under an external diff program and a
      git configuration that turns on external diffs and CRLF conversion
    And a changed space inside a literal type is still a change

  Scenario: [AR-13] the diff stays readable when git treats reports as binary (invalid)
    Given a stale report and a git attributes file that marks "*.api.md" with "-diff"
    When the command runs with that attributes file
    Then it exits 1 and prints the removed and the added declaration lines

  Scenario: [AR-13] a git failure during the diff fails the check and shows git's error (exceptional)
    Given a stale report and a git program that exits with status 128 and writes an error
    When the report is checked
    Then the status is "failed", and the command exits 1 and prints git's error

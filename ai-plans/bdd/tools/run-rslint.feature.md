@tools @lint
Feature: A failing rslint run says why
  The lint targets start rslint through a report script. A run that does not succeed
  ends with one line on stderr that names the exit status, and the signal when there is one.
  A passing run prints only what rslint prints.

  Scenario: [RR-01] a passing launcher gets the arguments unchanged and nothing is reported (valid)
    Given a fake launcher that writes its arguments to a file and exits 0
    When main runs it with the arguments "--quiet", "a b" and "--x=1"
    Then the result is 0
    And the file holds exactly those three arguments
    And console.error is not called

  Scenario: [RR-02] a non-zero status is passed on and reported on one line (invalid)
    Given a fake launcher that exits 3
    When main runs it with the arguments "p" and "a", a line break and "b"
    Then the result is 3
    And exactly one line without a line break is reported
    And it starts with "run-rslint:", holds "\"rslint p a b\"" and "exited with status 3", and holds no "128 +"

  Scenario: [RR-03] only the statuses the launcher encodes for a signal get a hint (invalid)
    Given fake launchers that exit 129, 137, 143, 128 and 134
    When main runs each of them
    Then each result is the status of its launcher
    And the lines for 129, 137 and 143 end with "(128 + <SIGNAL>: rslint or its engine was probably ended by that signal)" for SIGHUP, SIGKILL and SIGTERM
    And the lines for 128 and 134 hold no "128 +"

  Scenario: [RR-04] a launcher that is itself ended by a signal is reported with that signal (exceptional)
    Given a fake launcher that sends SIGKILL to its own process
    When main runs it with the argument "p"
    Then the result is 137
    And the one line ends with "was ended by SIGKILL (exit status 137)"

  Scenario: [RR-05] a launcher module that does not exist is reported as not started (exceptional)
    Given the absolute path of a missing launcher file
    When main runs it with the argument "p"
    Then the result is 1
    And the one line starts with "run-rslint: \"rslint p\" could not be started ("

  Scenario: [RR-06] a missing Node executable is reported as not started (exceptional)
    Given the launcher of RR-01 and the path of a missing Node executable
    When main runs the launcher with that executable and the argument "p"
    Then the result is 1
    And the one line starts with "run-rslint: \"rslint p\" could not be started (" and holds "ENOENT"
    And the launcher never wrote its argument file

  Scenario: [RR-07] a launcher that fails while loading is a non-zero status (exceptional)
    Given a fake launcher that throws while it loads
    When main runs it with the argument "p"
    Then the result is 1
    And the one line ends with "exited with status 1"

  Scenario: [RR-08] the command on a folder with violations shows the diagnostics and the report line (invalid)
    Given the installed rslint and the folder "tools/lint-fixtures/violations"
    When "node tools/scripts/run-rslint.ts --quiet tools/lint-fixtures/violations" runs at the repository root
    Then the status is 1
    And stdout holds "Lint failed"
    And stderr holds "run-rslint: \"rslint --quiet tools/lint-fixtures/violations\" exited with status 1"

  Scenario: [RR-09] every lint target of the workspace runs rslint through the report script (valid)
    Given the "lint" target of tools/project.json and of the project.json of every folder in packages, at least 10 targets
    When the commands of each target are read
    Then each target holds exactly one command that contains "rslint"
    And for a package it is "node tools/scripts/run-rslint.ts --quiet {projectRoot}"
    And for tools it is "node tools/scripts/run-rslint.ts --quiet tools/scripts tools/lint-local tools/lint-fixtures/test tools/lint-fixtures/clean tools/rstest.config.ts"

  Scenario: [RR-10] a change to the report script invalidates cached lint results (valid)
    Given the "namedInputs.lintConfig" list of nx.json
    When it is read
    Then it holds "{workspaceRoot}/tools/scripts/run-rslint.ts" and "{workspaceRoot}/tools/scripts/rslint-report.ts"

  Scenario: [RR-11] the process document says what to do with the report line (valid)
    Given the text of docs/process.md from "Known load flakes" to the next section heading
    When it is read
    Then it names "run-rslint:", "137" and "143"

  Scenario: [RR-12] a spawn that throws at once is reported as not started (exceptional)
    Given the launcher of RR-01 and an empty string as the Node executable
    When main runs the launcher with that executable and the argument "p"
    Then the result is 1
    And the one line starts with "run-rslint: \"rslint p\" could not be started (" and holds "cannot be empty"
    And the launcher never wrote its argument file

  Scenario: [RR-13] the command behaves the same when its path goes through a link (invalid)
    Given a symbolic link in a fresh temporary folder that points to tools/scripts
    When the command of RR-08 runs with the script path through that link
    Then the status is 1, stdout holds "Lint failed" and stderr holds the report line of RR-08

  Scenario: [RR-14] [regression] importing the report module runs nothing (valid)
    Given a Node process in eval mode whose first positional argument is a missing path
    When it imports tools/scripts/rslint-report.ts and prints the type of "main"
    Then it exits 0 and prints "function"
    And stderr holds neither "run-rslint:" nor "ENOENT"

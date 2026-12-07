Feature: the upgrade writes no absolute local path into the files it produces
  As a developer who commits be-migration/ to a shared repository
  I want report.json, report.md and upgrade.json to hold only project-relative paths
  So that the commit does not leak my user name or machine layout, and the same run gives the same text on every machine

  Background:
    Given a project in a directory whose name holds a personal marker ("jane-doe-home")
    And the stages see the real absolute path, because they need it to read and write files

  @T-1418
  Scenario: a project at the git root records "." as its root
    Given the project directory holds the .git entry
    When upgrade runs
    Then report.json project.root is "."

  @T-1418
  Scenario: a project nested in a git repository records its path from the git root
    Given the git root is two levels above the project ("repo", project "lambda/router")
    When upgrade runs
    Then report.json project.root is "lambda/router", with "/" separators

  @T-1418
  Scenario: a project outside any git repository records "."
    Given no directory above the project holds a .git entry
    When upgrade runs
    Then report.json project.root is "."

  @T-1418
  Scenario: no written file holds the absolute project path or the marker
    Given a check finding, a stage failure note and a tool message that quote absolute paths of the project, of its parent and of the home directory, and a formatter that fails naming a report file
    When upgrade runs
    Then no file under the report directory contains the absolute project path, the absolute parent path, the real temp directory path or the marker
    And the quoted messages are still there, with the project path made relative

  @T-1418
  Scenario: the --deps-from directory is written relative to the project
    Given --deps-from names an absolute directory below the project, and a second run names the same directory as a relative path
    When upgrade runs in each
    Then no written file holds the absolute directory, and the config hash is the same in both

  @T-1418
  Scenario: the before worktree path of the harness is not written
    Given the harness is on and its result quotes the before and the after worktree paths
    When upgrade runs
    Then report.json and upgrade.json hold neither path, and not the random worktree name

  @T-1418
  Scenario: the same project in two different directories gives the same files
    Given the same project content under two differently named parent directories
    When upgrade runs in each
    Then report.json, report.md and upgrade.json are identical byte for byte, config hash included

  @T-1418
  Scenario: a second run writes the same text
    Given a finished upgrade of a project and a fixed clock
    When upgrade runs again
    Then report.json, report.md and upgrade.json are byte-identical to the first run

  @T-1418
  Scenario: a failing stage keeps its message with the path made relative
    Given a stage that throws an error naming "<project>/airlocks/x.ts"
    When upgrade runs
    Then the exit code is 7 and upgrade.json notes the message with "airlocks/x.ts" and without the project path

  @T-1418
  Scenario: the stages still get the absolute project root
    When upgrade runs
    Then the codemod stage gets the absolute project directory as cwd

  @T-1418
  Scenario: a sibling directory that only starts like the project name is not taken for the project
    Given a message that names "<project>-other/file.ts"
    When upgrade runs
    Then the message is written as "../proj-other/file.ts", relative to the project

  @T-1418
  Scenario: a report written to a custom report directory is relative too
    Given --report-dir out/rep
    When upgrade runs
    Then out/rep/report.json project.root is "." and holds no absolute path

  @T-1418
  Scenario: the site rows and the mapping hash do not change
    Given a codemod that rewrote one site
    When upgrade runs
    Then report.json lists that site with its file, line and outcome, and the same tool.mappingsHash as before

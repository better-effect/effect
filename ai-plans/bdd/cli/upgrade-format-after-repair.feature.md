Feature: upgrade leaves every file it wrote in the project's own format (T-1392)
  As a developer whose project gates on its formatter check
  I want every file that better-effect upgrade writes or changes to come out formatted by my formatter
  So that the project's format check passes on the upgrade output with no hand formatting

  Background:
    Given the formatter is found the way the codemod finds it: the project's oxfmt in node_modules/.bin, else its prettier only with a prettier config, else none
    And the report files are report.json, report.md and upgrade.json in the report directory

  Scenario: the real oxfmt leaves nothing for the format check after an upgrade that repaired and generated
    Given a project whose tree passes its own oxfmt check
    And a codemod that rewrites src/index.ts to import ./migrated/log.ts, the real generate stage and a repair that appends one long line to src/index.ts
    When upgrade runs
    Then the exit code is 0
    And src/migrated/log.ts was generated
    And the project's oxfmt check passes on the whole tree

  Scenario: a second upgrade changes nothing and still passes the format check
    Given the project of the scenario above after one upgrade
    When upgrade runs again
    Then no source file changed
    And the project's oxfmt check passes on the whole tree

  Scenario: the formatter gets the union of the changed files once, before check, and then the report files
    Given a project with an oxfmt and an untouched file src/keep.ts
    And a codemod that changed src/index.ts, a generate that wrote src/migrated/log.ts and a repair that changed src/repaired.ts
    When upgrade runs
    Then the first formatter run gets exactly src/index.ts, src/migrated/log.ts and src/repaired.ts
    And it runs after repair and before check
    And the later formatter runs get exactly report.json, report.md and upgrade.json of the report directory
    And src/keep.ts is never given to the formatter

  Scenario: a custom report directory is formatted where the reports are
    Given --report-dir out/rep and a project with an oxfmt
    When upgrade runs
    Then the report files given to the formatter are under out/rep

  Scenario: a prettier without a prettier config is not used
    Given a project with only a prettier in node_modules/.bin and no prettier config
    When upgrade runs
    Then no formatter process starts

  Scenario: a project without a formatter keeps the text the stages wrote
    Given a project with no formatter
    When upgrade runs
    Then no formatter process starts, the exit code is 0 and report.json is the plain JSON text

  Scenario: a failing formatter keeps the text and is noted, not fatal
    Given a project whose oxfmt exits 2 with "boom" on stderr
    When upgrade runs
    Then the exit code is still 0
    And upgrade.json notes name the formatter and "boom"
    And report.json is still the plain JSON text

  Scenario: when no stage changed a source file only the report files are formatted
    Given a project with an oxfmt and a codemod, generate and repair that change nothing
    When upgrade runs
    Then every formatter run gets only report files

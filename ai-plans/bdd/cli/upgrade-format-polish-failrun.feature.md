Feature: upgrade formats the files of polish rounds and the record of a failed run (T-1396)
  As a developer whose project gates on its formatter check
  I want the files a polish round edits and the upgrade.json of a failed run to come out formatted by my formatter
  So that the project's format check passes on every upgrade outcome with no hand formatting

  Background:
    Given the formatter is found the way the codemod finds it (T-1392): the project's oxfmt in node_modules/.bin, else its prettier only with a prettier config, else none
    And a round of the polish loop is kept when it is committed; the last round is discarded when the loop stops for no progress or a fence violation

  Scenario: the files of the kept polish rounds are formatted after the loop and before the check that follows it
    Given a project with an oxfmt and an untouched file src/keep.ts
    And a codemod that changed src/index.ts and a polish round that changed src/polished.ts and brought the findings to zero
    When upgrade runs with the polish loop
    Then the exit code is 0
    And the formatter run after the loop gets exactly src/polished.ts
    And it runs after the round's check and before the check that follows the loop
    And src/keep.ts is never given to the formatter

  Scenario: the files of a discarded polish round are not formatted
    Given a project with an oxfmt
    And a first polish round that changed src/a.ts and lowered the findings, and a second round that changed src/b.ts without progress
    When upgrade runs with the polish loop and at most 2 rounds
    Then the exit code is 1, as without a formatter
    And the formatter run after the loop gets exactly src/a.ts
    And src/b.ts is never given to the formatter

  Scenario: a failing formatter after the polish loop is noted, not fatal
    Given a project whose oxfmt exits 2 with "boom" on stderr and a polish round that changed src/polished.ts
    When upgrade runs with the polish loop
    Then the exit code is still 0
    And upgrade.json notes name the formatter and "boom"

  Scenario: a failed run formats the files the stages wrote and then its upgrade.json
    Given a project with an oxfmt and an untouched file src/keep.ts
    And a codemod that changed src/index.ts, a generate that wrote src/migrated/log.ts and an install that fails
    When upgrade runs
    Then the exit code is 7
    And one formatter run gets exactly src/index.ts and src/migrated/log.ts
    And the last formatter run gets exactly upgrade.json of the report directory, after it was written
    And src/keep.ts is never given to the formatter

  Scenario: a failed run with a failing formatter keeps its exit code and notes the formatter
    Given a project whose oxfmt exits 2 with "boom" on stderr and an install that fails after the codemod changed src/index.ts
    When upgrade runs
    Then the exit code is still 7
    And upgrade.json notes name the install failure, the formatter and "boom"

  Scenario: a failed run in a project without a formatter keeps the plain record
    Given a project with no formatter and an install that fails
    When upgrade runs
    Then no formatter process starts, the exit code is 7 and upgrade.json is the plain JSON text

  Scenario: the real oxfmt leaves nothing for the format check after a polish round
    Given a project whose tree passes its own oxfmt check
    And a codemod that migrates src/index.ts and a polish round that writes src/polished.ts with one line far wider than the print width
    When upgrade runs with the polish loop
    Then the exit code is 0
    And the project's oxfmt check passes on the whole tree

  Scenario: a second upgrade after a polish run changes nothing
    Given the project of the scenario above after one upgrade
    When upgrade runs again with the polish loop
    Then no source file changed
    And the project's oxfmt check passes on the whole tree

  Scenario: the real oxfmt leaves nothing for the format check after a failed run
    Given a project whose tree passes its own oxfmt check
    And a codemod that migrates src/index.ts to import ./migrated/log.ts, the real generate stage and an install that fails
    When upgrade runs
    Then the exit code is 7
    And src/migrated/log.ts was generated
    And the project's oxfmt check passes on the whole tree

  Scenario: a second failed run changes nothing
    Given the project of the scenario above after one failed upgrade
    When upgrade runs again and the install fails again
    Then the exit code is 7
    And no source file changed
    And the project's oxfmt check passes on the whole tree

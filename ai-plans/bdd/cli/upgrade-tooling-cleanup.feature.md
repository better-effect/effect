Feature: upgrade removes the scripts and tsconfig plugin of an Effect tooling package it removes (T-1590)
  As a developer whose project used the Effect language service
  I want upgrade to drop the scripts that call its binary and its tsconfig plugin entry along with the dependency
  So that the install step does not fail and no stale editor plugin stays behind

  Background:
    Given a package.json with the devDependency @effect/language-service
    And the plan removes that dependency

  Scenario: a script that is only the binary is removed
    Given the script prepare is "effect-language-service patch"
    When the plan is applied
    Then the scripts map has no prepare entry and the other scripts are untouched
    And the outcome lists the removed script prepare

  Scenario: a script that runs the binary through a package runner is removed
    Given the script setup is "pnpm exec effect-language-service patch"
    When the plan is applied
    Then the script setup is removed

  Scenario: the binary segment of an && chain is stripped
    Given the script prepare is "husky && effect-language-service patch"
    When the plan is applied
    Then the script prepare is "husky"
    And the outcome lists the changed script with its old and new command

  Scenario: a script that mixes the binary with other operators is left and reported
    Given the script prepare is "effect-language-service patch || true"
    When the plan is applied
    Then the script is unchanged
    And the outcome has a note for the script that asks for a manual look

  Scenario: an empty scripts map is dropped
    Given prepare is the only script
    When the plan is applied
    Then package.json has no scripts key

  Scenario: the tsconfig plugin entry is removed and comments stay
    Given a tsconfig.json with comments and plugins [{ "name": "@effect/language-service" }, { "name": "other" }]
    When the plan is applied
    Then the plugins array holds only other, the comments are still in the text and the rest of the file is byte-identical
    And the outcome lists the removed tsconfig plugin

  Scenario: a plugins array that only held the entry is removed whole
    Given a tsconfig.json whose plugins array only holds the language service
    When the plan is applied
    Then the file has no plugins key and still parses

  Scenario: nothing changes without the tooling package
    Given a package.json with no Effect tooling package
    When the plan is applied
    Then scripts and tsconfig stay byte-identical and the outcome has no tooling entries

  Scenario: the install step does not see the removed script
    Given the script prepare is "effect-language-service patch"
    When the plan is applied with install enabled
    Then package.json is written before the install command runs and has no prepare script

  Scenario: the report names every removal
    Given an outcome with a removed script, a changed script, a removed tsconfig plugin and a left script
    When the report is built
    Then report.json and report.md list each of the four

## Edge cases (T-1593, review findings on PR #217)

```
Feature: upgrade tooling cleanup keeps tsconfig and scripts intact in the edge cases (T-1593)
  As a developer whose tsconfig.json has trailing commas and comments
  I want upgrade to remove the language service plugin without touching anything else
  So that the file still parses and every neighbouring comment survives

  Scenario: a lone plugins entry with a trailing comma is removed with the whole property and the file still parses
    Given a tsconfig.json whose plugins array holds only the language service, with trailing commas
    When the plan is applied
    Then the plugins key is gone, the file is exactly the input without the plugins lines and still parses without errors

  Scenario: the last plugins entry with a trailing comma leaves the neighbour with its comma
    Given plugins [other, language service,] on separate lines
    When the plan is applied
    Then only the language service line is gone and the rest is byte-identical

  Scenario: the last plugins entry without a trailing comma takes the comma of its neighbour
    Given plugins [other, language service] on separate lines, and the same on one line
    When the plan is applied
    Then the neighbour stays without a comma and the rest is byte-identical

  Scenario: comments of neighbouring entries stay byte-identical
    Given the language service entry is last and the entry before it has a comment after its comma
    And the language service entry is first and the entry after it has a comment line above and a comment after it
    When the plan is applied
    Then every comment that belongs to another entry is still in the text at the same place

  Scenario: quotes make a script too risky to edit
    Given the script prepare is: echo "x&&y" && effect-language-service patch
    And the script setup is: echo 'a' && effect-language-service patch
    When the plan is applied
    Then both scripts are unchanged and each has a note that asks for a manual look

  Scenario: package.json counts as changed only when a script was edited or removed
    Given a dependency outcome with only a left script
    Then upgrade does not hand package.json to the formatter
    Given a dependency outcome with a removed script
    Then upgrade hands package.json to the formatter
    Given a dependency outcome with only a removed tsconfig plugin
    Then upgrade hands tsconfig.json but not package.json to the formatter

  Scenario: report.json on disk lists the tooling changes
    Given an upgrade whose dependency outcome has a removed script, a changed script, a removed plugin and a left script
    When upgrade finishes
    Then be-migration/report.json holds the four entries under dependencies.tooling with kind, file, name and before
```

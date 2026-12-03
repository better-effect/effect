@tools @PC-050 @PC-053
Feature: the committed API map is the generated one
  As a maintainer
  I want a check that fails when docs/api-map differs from what the generator writes
  So that no page of the map goes stale without a gate saying so

  Background:
    Given the fixture is a temporary root with one spec file "export {};" for every entry of the spec map,
      except core.d.ts, which declares an exported function "run"
    And it holds a package "@better-effect/core" whose src/index.ts is an exported function "run"
    And "generate" is the command with "--root <fixture>" and "check" is the command with "--check --root <fixture>",
      each run from the fixture root
    And a file is untouched when it keeps its bytes and its modification time, which is dated long ago
      before the command runs, so that a rewrite with the same text shows too

  Scenario: [MC-01] a generated map passes the check (valid)
    Given a generated fixture
    When check runs
    Then it returns 0 and prints only "api-map: <n> files in docs/api-map are current", where n is the number of pages
    And every file is untouched

  Scenario: [MC-02] a new export makes pages stale (invalid)
    Given a generated fixture whose package gets a second export "export const extra = 1;"
    When check runs
    Then it returns 1 and every file is untouched
    And the error lines are exactly "api-map: docs/api-map/README.md is stale; run pnpm nx run tools:api-map"
      and the same line for core.md

  Scenario: [MC-03] an export that moves inside its file leaves the map current (valid)
    Given a generated fixture whose export moves two lines down in the same file
    When check runs
    Then it returns 0 and every file is untouched
    And core.md links main as "[index.ts](../../packages/core/src/index.ts)" and the spec still as "core.d.ts#L1"

  Scenario: [MC-04] a missing page and a page that is not generated any more are named (invalid)
    Given a generated fixture with core.md deleted, an extra docs/api-map/old.md and a tracking.json holding "{}"
    When check runs
    Then it returns 1 and every file is untouched
    And the error lines are exactly "api-map: docs/api-map/core.md is missing; run pnpm nx run tools:api-map"
      and "api-map: docs/api-map/old.md is not generated any more; delete it"

  Scenario Outline: [MC-05] a wrong argument list writes nothing (invalid)
    Given the fixture and the arguments <arguments>, run from the fixture root
    When the command runs
    Then it returns 2 and every file of the fixture is untouched
    And the one error line is "api-map: <problem>; usage: api-map.ts [--check] [--root <dir>]"

    Examples:
      | arguments            | problem                  |
      | --root <root> --chek | unknown argument --chek  |
      | --root               | --root needs a directory |
      | --root --check       | --root needs a directory |

  Scenario: [MC-06] [regression] check on a root without specs fails and creates nothing (exceptional)
    Given an empty root
    When check runs
    Then it returns 2 with "docs/architecture/specs/api-sources not found"
    And nothing is created

  Scenario: [MC-07] the pages committed in the repository are the generated ones (valid)
    Given the repository
    When the pages generated from it, with its migration sources, are compared with docs/api-map
    Then there is no message

  Scenario: [MC-08] a committed page that cannot be read stops the check (exceptional)
    Given a generated fixture whose docs/api-map/core.md is replaced by a directory of that name
    When check runs
    Then it returns 2 and standard output is empty
    And standard error is one line that starts with "api-map: docs/api-map/core.md cannot be read:"
    And every other file of docs/api-map is untouched

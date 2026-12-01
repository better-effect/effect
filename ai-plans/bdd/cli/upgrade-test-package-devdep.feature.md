Feature: a better-effect package that only tests import is a devDependency (T-1560)
  As a developer who runs the upgrade on a project whose package.json already lists better-effect packages
  I want a package that only test code imports to sit in devDependencies
  So that the shipped runtime dependency list holds only what the shipped code needs

  Background:
    Given a project in a temp directory with a package.json
    And the better-effect imports found in the migrated files, each marked production or test-only

  Scenario: a test-only package that is already a dependency moves to devDependencies
    Given @better-effect/test declared in dependencies and imported only by test files
    When the plan is made
    Then it is removed from dependencies and added to devDependencies with the same spec, and no other entry changes

  Scenario: a package that production code imports stays where it is
    Given @better-effect/core declared in dependencies, imported by a test file and a production file
    When the plan is made
    Then the plan has no change for it

  Scenario: the router shape, five packages in dependencies and one used only by tests
    Given core, wire, cache, schedule and test declared in dependencies as tarball specs, test imported only from test/fixtures.ts
    When the plan is made and applied
    Then dependencies holds core, wire, cache and schedule, devDependencies holds test, and the outcome lists exactly one removed and one added change

  Scenario: a package already in devDependencies stays there
    Given @better-effect/test declared in devDependencies and imported only by tests
    When the plan is made
    Then the plan has no change for it

  Scenario: planning again after the move changes nothing
    Given the manifest written by the previous scenario
    When the plan is made again
    Then it has no changes

  Scenario: test setup and config files count as test files
    Given imports in vitest.setup.ts, rstest.config.ts, jest.config.cjs, test-setup.ts, src/__mocks__/clock.ts and packages/a/tests/x.ts
    When the imports are collected
    Then each is reported as test-only

  Scenario: lookalike names are production files
    Given imports in src/latest/clock.ts, src/contest.ts, src/testing.ts and src/attestation.ts
    When the imports are collected
    Then each is reported as production

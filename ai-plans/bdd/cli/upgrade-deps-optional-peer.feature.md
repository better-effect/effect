Feature: upgrade adds zod when the migrated code imports it (T-1595)
  As a developer whose migrated code imports zod/mini
  I want the deps stage to add zod to package.json
  So that tests, bundle and tsc of the migrated project resolve it

  Background:
    Given a project in a temp directory with a package.json
    And the better-effect schema package declares zod ^4.1.0 as an optional peer

  Scenario: an import of zod/mini adds zod as a dependency
    Given migrated production code that imports zod/mini and @better-effect/core
    When the plan is made
    Then zod is added to dependencies at a concrete version that satisfies ^4.1.0

  Scenario: the bare package and other subpaths count too
    Given migrated code that imports zod and zod/v4
    When the plan is made
    Then zod is added once

  Scenario: a project that already has zod keeps its entry
    Given zod declared in dependencies, devDependencies or peerDependencies
    When the plan is made
    Then no change touches zod

  Scenario: only test files import zod
    Given zod/mini imported only by test files
    When the plan is made
    Then zod is added to devDependencies

  Scenario: no import of zod adds nothing
    Given migrated code that imports @better-effect/core and no zod specifier, and names such as zodiac and @acme/zod
    When the plan is made
    Then zod is not added

  Scenario: the import scan finds zod specifiers in the migrated files
    Given files with static, dynamic and type-only imports of zod/mini
    When the imports are collected
    Then zod/mini is reported, production unless only test files use it, and lookalike names are not

  Scenario: the applied outcome lists the added zod, which the report prints under Added
    Given a plan that adds zod and install disabled
    When it is applied
    Then package.json has zod, and the outcome changes list zod as added with its version

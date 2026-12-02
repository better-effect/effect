@cli @ST-46 @C-05
Feature: lockfile walk finds every installed Effect package
  As the owner of a migrated project, or of this repository
  I want the lockfile walk to see every installed Effect package under its real name
  So that no Effect package gets in without a message

  Background:
    Given pnpm 11 and later write a lockfile with several YAML documents, each opened by a `---` line, with its own packages and snapshots
    And yarn berry quotes a block header with several descriptors as one key, while yarn classic quotes each descriptor on its own
    And a project can install a package through an npm alias, so the name it is installed under differs from its real name
    And a chain reads `a@1 > b@2` from a direct dependency down to the package, and the chains come back sorted and without duplicates

  @LW-01
  Scenario: an Effect package that only the second pnpm document holds is reported with its chain
    Given document 1: importer `.` with `packageManagerDependencies` pnpm 12.6.0, package `pnpm@12.6.0` and its empty snapshot
    And document 2: importer `.` that depends on `foo` 1.0.0, packages `foo@1.0.0` and `effect@3.10.0`, and a snapshot where `foo@1.0.0` depends on `effect` 3.10.0
    When the walk reads the two documents as `pnpm-lock.yaml`
    Then it returns exactly `foo@1.0.0 > effect@3.10.0`

  @LW-02
  Scenario: the chains of both pnpm documents are joined, sorted and without duplicates
    Given document 1 with `@effect/platform@0.70.0` as a direct dependency of importer `.`
    And document 2 with `effect@3.10.0` and `@effect/platform@0.70.0` as direct dependencies of importer `.`
    And each document has its own packages
    When the walk reads them as `pnpm-lock.yaml`
    Then it returns exactly `@effect/platform@0.70.0` and `effect@3.10.0`
    Given document 1 with only `effect@3.10.0` as a direct dependency of importer `.`, and the same document 2
    When the walk reads them as `pnpm-lock.yaml`
    Then it returns the same two chains in the same order, although the walk meets `effect` first

  @LW-03
  Scenario: aliases in an npm v3 lockfile are reported under the real package name
    Given the root depends on `local` as `npm:effect@3.10.0` and on `foo` `^1.0.0`
    And `node_modules/local` has the name `effect`, version 3.10.0
    And `node_modules/foo` 1.0.0 depends on `plat` as `npm:@effect/platform@^0.70.0`
    And `node_modules/foo/node_modules/plat` has the name `@effect/platform`, version 0.70.0
    When the walk reads it as `package-lock.json`
    Then it returns exactly `effect@3.10.0` and `foo@1.0.0 > @effect/platform@0.70.0`

  @LW-04
  Scenario: aliases in an npm v1 lockfile are reported under the real package name
    Given a dependency `local` with version `npm:effect@3.10.0`
    And a dependency `foo` 1.0.0 whose nested dependency `plat` has version `npm:@effect/platform@0.70.0`
    When the walk reads it as `package-lock.json`
    Then it returns exactly `effect@3.10.0` and `foo@1.0.0 > @effect/platform@0.70.0`

  @LW-05
  Scenario: aliases in a yarn classic lockfile are reported under the real package name
    Given a block `foo@^1.0.0` with version 1.0.0 that depends on `local` with the range `npm:effect@^3.10.0`
    And a block `"local@npm:effect@^3.10.0"` with version 3.10.0
    And a block with the two descriptors `"plat@npm:@effect/platform@^0.70.0", "plat@npm:@effect/platform@^0.70.1"` with version 0.70.1
    When the walk reads it as `yarn.lock`
    Then it returns exactly `@effect/platform@0.70.1` and `foo@1.0.0 > effect@3.10.0`

  @LW-06
  Scenario: aliases and quoted descriptor groups in a yarn berry lockfile are read
    Given a `__metadata` block with version 8 and cacheKey 10
    And an alias block `"local@npm:effect@3.10.0"` with version 3.10.0
    And a plain block `"effect@npm:3.8.0"` with version 3.8.0
    And a block `"foo@npm:^1.0.0"` with version 1.0.0 that depends on `effect` with the range `npm:^3.10.0`
    And a group quoted as one key, `"effect@npm:^3.9.0, effect@npm:^3.10.0"`, with version 3.10.0, which `foo` asks for by its second descriptor
    When the walk reads it as `yarn.lock`
    Then it returns exactly `effect@3.10.0`, `effect@3.8.0` and `foo@1.0.0 > effect@3.10.0`

  @LW-07
  Scenario Outline: an alias named like Effect that points to another package is not reported
    Given a <lockfile> in which the alias `effect` installs `lodash` 4.17.21
    When the walk reads it as `<file>`
    Then it returns no chain, because the real name decides

    Examples:
      | lockfile              | file              |
      | npm v3 lockfile       | package-lock.json |
      | npm v1 lockfile       | package-lock.json |
      | yarn classic lockfile | yarn.lock         |

  @LW-08
  Scenario: [regression] inputs without a second document, an alias or a quoted group are read as before
    Given the single pnpm document 2 of LW-01, with no leading `---` line
    Then the walk returns exactly `foo@1.0.0 > effect@3.10.0`
    Given an npm v3 lockfile without aliases where the root depends on `foo`, `node_modules/foo` 1.0.0 depends on `effect`, and `node_modules/effect` is 3.10.0
    Then the walk returns exactly `foo@1.0.0 > effect@3.10.0`
    Given a `package-lock.json` whose text is `{`
    Then the walk throws a `SyntaxError`
    Given a `package-lock.json` whose text is `[]`
    Then the walk returns no chain

Feature: each published package loads with only its declared dependencies
  As a user of a published package
  I want its manifest to declare every package its built files import
  So that it loads in a project outside our workspace

  A package is publishable when it is a folder under `packages` whose `package.json` is not marked "private": true.
  A declared-only copy of a package is a new temporary folder outside the workspace holding that package's `package.json` and `src` folder, whose `node_modules` holds a link to each name in its `dependencies` and `peerDependencies` (taken from the package's own `node_modules`) and nothing else.
  A copy "loads" when a child Node process imports the file that the `@better-effect/source` condition of the root export names, with that condition set.
  The copy runs from the sources, so no build and no network are needed. A copy that does not load reports the line of the error output that names the package it cannot find.

  @tools @PC-113
  Scenario: [DD-01] every publishable package loads from a declared-only copy (valid)
    Given every publishable package, found at run time, among them `@better-effect/lint`, `@better-effect/cli` and `@better-effect/wire`
    When a declared-only copy of each one is loaded
    Then every package that was found loads, and a package added later is checked without a change of the test

  @tools @PC-113
  Scenario: [DD-02] the lint package declares its plugin helper (valid)
    Given the manifest of `@better-effect/lint`
    Then its `dependencies` hold `@oxlint/plugins` at `catalog:`

  @tools @PC-113
  Scenario: [DD-03] the cli package declares its lint engine (valid)
    Given the manifest of `@better-effect/cli`
    Then its `dependencies` hold `eslint` and `typescript-eslint` at `catalog:`

  @tools @PC-113 @Q86
  Scenario: [DD-04] [regression] a copy without one declared link does not load (invalid, exceptional)
    Given a declared-only copy of `@better-effect/wire` with the link to its declared `@better-effect/core` left out
    When it is loaded
    Then it does not load, and the reported error says that the package `@better-effect/core` cannot be found

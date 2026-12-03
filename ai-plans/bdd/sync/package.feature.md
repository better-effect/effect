@sync @G2-5.1 @PC-113 @ST-46
Feature: sync/package
  As a maintainer of the sync primitives
  I want the package to exist with the shared package shape
  So that #453 and later issues add code without touching config

  The package generator writes the package. These scenarios pin only what a later hand edit could
  break. They say nothing about how many names the entry exports, which grows with the first
  primitive, nothing about a peer dependency, and nothing about the version, whose value belongs to
  the release process.

  Scenario: the manifest names the package, with no runtime dependency and the shared export map
    Then the file packages/sync/package.json exists
    And its name is "@better-effect/sync", its version is a string, its type is "module" and sideEffects is false
    And it has no "dependencies"
    And exports is { ".": { "@better-effect/source": "./src/index.ts", "types": "./dist/index.d.ts", "import": "./dist/index.js", "default": "./dist/index.js" }, "./package.json": "./package.json" }
    And publishConfig.exports is the same map without "@better-effect/source"

  Scenario: the public entry resolves by package name and loads
    Then the file packages/sync/src/index.ts exists
    When a child Node process in packages/sync, with the "@better-effect/source" condition, resolves and imports "@better-effect/sync"
    Then the name resolves to the file URL of packages/sync/src/index.ts, never to the built entry
    And it exits 0 and the import gives an "object"

  Scenario: a subpath that is not exported does not resolve
    Then the directory packages/sync exists
    When a child Node process in packages/sync resolves "@better-effect/sync/src/index.ts"
    Then it exits 0 and prints "ERR_PACKAGE_PATH_NOT_EXPORTED"

  Scenario: the size gate and the API map know the package
    Then tools/scripts/size-budgets.json has the entry "sync": { "entry": "packages/sync/dist/index.js" }
    And docs/api-map/README.md has a row that starts with "| [sync](sync.md) | `@better-effect/sync` `.` | compared |"

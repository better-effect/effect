@tools @generator
Feature: Package skeleton generator
  The generator writes the standard files of a new workspace package so every package
  has the same exports map, Nx targets, tsconfig layout, build and test config.

  Scenario: [NP-01] a core-kind package is rendered with the standard file set
    When renderPackage runs for name "core", kind "core"
    Then it returns exactly: package.json, project.json, tsconfig.json, tsconfig.lib.json, tsconfig.spec.json, rslib.config.ts, rstest.config.ts, src/index.ts, README.md under "packages/core/"

  Scenario: [NP-02] library manifests are ESM, side-effect free and scoped
    Then package.json has name "@better-effect/core", type "module", sideEffects false, files ["dist","README.md"], engines.node ">=24"
    And exports["."] has keys in order "@better-effect/source", "types", "import", "default" pointing to ./src/index.ts, ./dist/index.d.ts, ./dist/index.js, ./dist/index.js
    And publishConfig.exports["."] has no "@better-effect/source" key

  Scenario: [NP-03] Nx project carries tags and explicit targets
    Then project.json has name "core", tags ["scope:lib","type:core"] and targets build, test, lint, size,
    api-report, api-report-write, dist-scan
    And the size target runs "node tools/scripts/size-check.ts core"
    And the api-report target runs "node tools/scripts/api-report.ts core" and the api-report-write target
    "node tools/scripts/api-report.ts core --write", both with the executor "nx:run-commands"
    And the dist-scan target is the executor "nx:run-commands" with the one option
    "command": "node packages/cli/scripts/dist-scan-gate.ts core"

  Scenario: [NP-04] peers become peerDependencies and devDependencies
    When renderPackage runs for name "wire", kind "package", peers ["core"]
    Then package.json has peerDependencies { "@better-effect/core": "workspace:^" } and devDependencies { "@better-effect/core": "workspace:*" }
    And project.json tags are ["scope:lib","type:package"]

  Scenario: [NP-05] the plugin kind is unscoped, Node-typed and has no size target
    When renderPackage runs for name "@better-effect/lint", kind "plugin"
    Then package.json name is "@better-effect/lint"
    And project.json tags are ["scope:tooling","type:plugin"] and there is no size target
    And its targets are build, test, lint, api-report, api-report-write, dist-scan
    And its api-report targets run "node tools/scripts/api-report.ts @better-effect/lint", the write one
    with "--write"
    And its dist-scan target is the executor "nx:run-commands" with the one option
    "command": "node packages/cli/scripts/dist-scan-gate.ts @better-effect/lint", the folder it renders
    And tsconfig.lib.json compilerOptions.types is ["node"]

  Scenario: [NP-06] the entry point is an empty named-export module
    Then src/index.ts contains "export {};" and no "export *"

  Scenario: [NP-07] spec tsconfig avoids the cross-project rewrite error
    Then tsconfig.spec.json has rewriteRelativeImportExtensions false and isolatedDeclarations false and references ./tsconfig.lib.json

  Scenario: [NP-08] running the CLI writes files and registers the root reference
    Given a temporary workspace with tsconfig.json { "references": [{ "path": "./tools" }] }
    When main runs with "--name schedule --kind package --peer core" after "core" exists
    Then packages/schedule/package.json exists
    And the root tsconfig.json references are ["./packages/schedule", "./tools"] sorted and unique

  Scenario: [NP-09] an existing package directory is never overwritten
    Given packages/core already exists
    When main runs with "--name core --kind core"
    Then it exits 1 and prints "already exists" and no file changed

  Scenario: [NP-10] invalid arguments are usage errors
    When main runs with "--name Core", or "--kind app", or without "--name"
    Then it exits 2

  Scenario: [NP-11] an unknown peer is a usage error
    When main runs with "--peer nope" and packages/nope does not exist
    Then it exits 2 and prints "unknown peer"

  Scenario: [NP-12] dry run writes nothing
    When main runs with "--dry-run"
    Then it prints every path it would write and the workspace is unchanged

  Scenario: [NP-13] a new package carries no size cap (T-1601)
    When renderPackage runs for kinds "core", "package" and "plugin"
    Then no rendered file mentions "limitBytes" or a size budget number
    And the size target of a library only runs the report command

  Scenario: [NP-14] the build targets ES2022 (PC-113)
    When renderPackage runs for kinds "core", "package" and "plugin"
    Then each rslib.config.ts contains "syntax: 'es2022'"
    And none contains "es2023"

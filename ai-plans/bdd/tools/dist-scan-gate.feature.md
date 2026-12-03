@tools @DL-37
Feature: every published package builds to ES2022 and runs the dist scan as a gate (owner decision Q8)
  The cases read files of this repository as text, JSON or a syntax tree; [DG-14] also loads files in Node. This is repository tooling with no upstream
  behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  Scenario: [DG-11] every published package has the dist-scan target (valid)
    Given every folder under "packages" whose package.json is not private, at least nine
    When its project.json is read
    Then its target "dist-scan" is exactly the executor "nx:run-commands" with the one option
    "command": "node packages/cli/scripts/dist-scan-gate.ts <folder>"

  Scenario: [DG-12] the target runs after the build and is never cached (valid)
    Given nx.json
    When "targetDefaults" is read
    Then "dist-scan" has "dependsOn": ["build"] and "cache": false

  Scenario: [DG-13] pnpm check and the local preflight run the target (valid)
    Given "scripts.check" in package.json and the "nx run-many -t typecheck" line of docs/process.md
    When the "-t" list of each is read
    Then both name "dist-scan"

  Scenario: [DG-14] every build and the size measure target ES2022 (valid)
    Given the rslib.config.ts of every folder under "packages", and "tools/scripts/size-check.ts"
    When Node loads each config, and size-check is imported and its syntax tree is read
    Then every entry of the "lib" list that each config supplies has the "syntax" "es2022", whatever set it
    And size-check exports "SIZE_BUILD_TARGET" with the value "es2022"
    And its one esbuild "build" call takes an object literal of plain names, with no spread, so nothing overrides
    its one "target", which is "SIZE_BUILD_TARGET"

  Scenario: [DG-15] [regression] the runner is never shipped (valid)
    Given packages/cli/package.json and packages/cli/rslib.config.ts
    When the published files and the build entry are read
    Then "files" is exactly ["dist", "README.md"]
    And the build entry is the one pattern for every ".ts" file at any depth below "./src"

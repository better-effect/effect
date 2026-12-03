@tools @PC-056 @EA-14
Feature: conformance PC-056: importing a built entry changes no global
  As a maintainer
  I want every built entry that a package publishes imported the way a user imports it
  So that a change that only the build introduces fails CI by name

  Background:
    Given "the gate" is main(args, root) of tools/scripts/check-built-globals.ts
    And a "fixture root" is a temporary folder with packages whose dist files the spec writes itself
    And a file "leaks" when it sets globalThis.leakedByBuild, and is "clean" when it only exports a constant
    And "the finding line" of a file is "packages/<package>/<file>: added globalThis.leakedByBuild"
    And "the closing line" is "built-globals: importing a built entry must change no global (G8 PC-056)"

  Scenario: [BG-01] clean built entries pass (valid)
    Given two packages "alpha" and "beta" with clean built entries
    When the gate runs
    Then it returns 0 and standard output is "built-globals: entries checked: 2, no global changed"
    And standard error is empty

  Scenario: [BG-02] a change made only by the built file is reported (invalid)
    Given "alpha" whose dist/index.js leaks and replaces Array.prototype.at while its src/index.ts is clean
    And a clean "beta"
    When the gate runs
    Then it returns 1, standard output is empty and standard error is, line for line,
      the finding line of dist/index.js of "alpha", "packages/alpha/dist/index.js: changed Array.prototype.at"
      and the closing line

  Scenario: [BG-03] the published map decides what is probed (valid and invalid)
    Given "alpha" whose "exports" lists ".", "./extra" and "./local" and whose "publishConfig.exports" lists "." and "./extra"
    And dist/extra.js and dist/local.js leak
    When the gate runs
    Then it returns 1 and the only finding is that of dist/extra.js

  Scenario: [BG-04] a package without a published map is read from "exports" without the source condition (invalid)
    Given a private "alpha" whose exports "." has the source condition on a clean src/index.ts and "import" on a leaking dist/index.js
    When the gate runs
    Then it returns 1 with the finding line of dist/index.js

  Scenario: [BG-05] the probe runs without the source condition and without inherited Node options (invalid)
    Given "alpha" whose built entry imports "#variant", which is a clean file under the source condition and a leaking file by default
    When the gate runs
    Then it returns 1 with the finding line of dist/index.js
    And the gate script, run as a process in that root with NODE_OPTIONS naming the source condition, exits 1 with the same line

  Scenario: [BG-06] data exports are not entries (valid)
    Given a published map with ".", "./presets/*.json" and "./package.json" and a clean built entry
    When the gate runs
    Then it returns 0 with "entries checked: 1"

  Scenario: [BG-07] a missing build is reported for every file before anything is probed (exceptional)
    Given "alpha" and "beta" without their built files and "gamma" with a leaking built file
    When the gate runs
    Then it returns 2 and standard error holds "packages/alpha/dist/index.js not found; run the build first" and the same line for "beta"
    And nothing about "leakedByBuild" is printed and standard output is empty

  Scenario: [BG-08] an entry that cannot be imported is an error (exceptional)
    Given a built entry whose top level throws "fixture refuses to load"
    When the gate runs
    Then it returns 2 and standard error holds "cannot probe" and "fixture refuses to load"

  Scenario Outline: [BG-09] a published map the probe cannot follow is refused (exceptional)
    Given "alpha" publishes <map>
    When the gate runs
    Then it returns 2 with <message>

    Examples:
      | map | message |
      | {"./features/*": "./dist/features/*.js"} | alpha: export "./features/*" is a pattern |
      | {".": {"types": "./dist/index.d.ts"}} | alpha: export "." has no JavaScript target |
      | {".": {"@better-effect/source": "./src/index.ts"}} | alpha: export "." has no JavaScript target |
      | {".": ["./dist/index.js"]} | alpha: export "." has no JavaScript target |
      | {".": "dist/index.js"} | alpha: export "." has no JavaScript target |
      | {".": {"module-sync": "./dist/sync.js", "default": "./dist/index.js"}} | alpha: export "." has the unsupported condition "module-sync" |
      | {".": {"browser": "./dist/web.js", "default": "./dist/index.js"}} | alpha: export "." has the unsupported condition "browser" |
      | {".": {"node": {"import": "./dist/index.js"}}} | alpha: export "." condition "node" does not name a file |
      | {"import": "./dist/index.js"} | alpha: export "import" is not a subpath |
      | {".": "./dist/index.js#main"} | alpha: export "." target "./dist/index.js#main" is not a plain relative path |
      | {".": "./dist/a%2Fb.js"} | alpha: export "." target "./dist/a%2Fb.js" is not a plain relative path |
      | {".": {"default": "./dist/../src/index.js"}} | alpha: export "." target "./dist/../src/index.js" is not a plain relative path |
      | {".": "./node_modules/host/index.js"} | alpha: export "." target "./node_modules/host/index.js" is not a plain relative path |

  Scenario: [BG-10] nothing to probe is an error (exceptional)
    Given a root with an empty "packages" folder
    When the gate runs
    Then it returns 2 with "no published entry under packages"
    And for a root without that folder it returns 2 and standard error names "packages"

  Scenario: [BG-11] the gate takes no arguments (invalid)
    Given a leaking built entry
    When the gate runs with "--all"
    Then it returns 2 with "usage: check-built-globals.ts (no arguments)" and probes nothing

  Scenario: [BG-12] the repository runs the gate (valid)
    Given the repository
    Then the target "built-globals" of tools/project.json runs "node tools/scripts/check-built-globals.ts" with cache off
    And it depends on the "build" target of "packages/*"
    And scripts.check of package.json and the preflight command of docs/process.md hold "built-globals" in their "-t" lists

  Scenario Outline: [BG-13] the published target is the one Node picks, in manifest order (invalid)
    Given "alpha" publishes "." as <target>, and dist/first.js and dist/later.js leak
    When the gate runs
    Then it returns 1 and the only finding is that of dist/first.js

    Examples:
      | target |
      | {"default": "./dist/first.js", "import": "./dist/later.js"} |
      | {"node": "./dist/first.js", "import": "./dist/later.js"} |
      | {"require": "./dist/later.js", "development": {"default": "./dist/later.js"}, "types": "./dist/index.d.ts", "default": "./dist/first.js"} |

  Scenario Outline: [BG-14] a target that Node would not read as a plain file is refused before anything is probed (exceptional)
    Given "alpha" publishes <map> and the files <files>
    When the gate runs
    Then it returns 2, standard output is empty and standard error is the one line
      "alpha: export "<subpath>" target "<target>" is not a plain relative path"

    Examples:
      | map | files | subpath and target |
      | "." on "./dist/index.js?variant=published.js" | a leaking dist/index.js and a clean file of that literal name | ".", that target |
      | "." on a clean "./dist/clean.js", "./variant" on "./dist/index.js?variant=published.json" | a clean dist/clean.js and a leaking dist/index.js | "./variant", that target |
      | "." on a clean "./dist/index.js", "./module" on "./dist/NODE_MODULES/module.js" | both files, clean | "./module", that target |
      | "." on a clean "./dist/index.js", "./module" on "./dist/Node_Modules/module.js" | both files, clean | "./module", that target |
      | "." on a clean "./dist/index.js", "./module" on "./dist/node_modules/module.js" | both files, clean | "./module", that target |

  Scenario: [BG-15] the published maps of this repository are accepted (valid)
    Given a fixture root that publishes the export maps of every package of this repository, with a clean file for each JavaScript target
    When the gate runs
    Then it returns 0 and counts every export that is neither "./package.json" nor a ".json" file

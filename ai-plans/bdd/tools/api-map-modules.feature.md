@tools @EA-04
Feature: the API-map generator lives in modules with one reason to change each
  The generator "tools/scripts/api-map.ts" is split so that each module has one reason to change, in two
  steps: first shared types and constants, the set of specs, the reading of the workspace and the loading of
  data move out; then the building of reports and the Markdown output move out. What the command writes,
  prints and returns stays as it was.
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  The eight modules and their runtime exports are:
    | module               | runtime exports                                                                  |
    | api-map-model.ts     | ADOPT_ISSUES, CATALOGUE_SOURCE, GUIDE_PATH, ISSUES_URL, MAPPING_SOURCE,          |
    |                      | NO_MIGRATION, OUT_DIR, SPECS_DIR, byName, isRecord                               |
    | api-map-specs.ts     | SPEC_MAP, checkPartNames, checkParts, discoverEntries                            |
    | api-map-workspace.ts | listExports, readPackages, resolveMainEntry                                      |
    | api-map-data.ts      | loadMigration, parseTracking                                                     |
    | api-map-report.ts    | buildReport, countRows, counts, exportListsOf, unlistedIntroduces                |
    | api-map-markdown.ts  | byKey, cell, link, noPackage, outcomeCounts, target, upgradeTable                |
    | api-map-page.ts      | refsOf, renderPackage                                                            |
    | api-map-index.ts     | renderIndex, renderUpgrade                                                       |

  AMM-01 to AMM-03 already pass before the split. They guard behaviour that moving code could break, so their
  names carry [regression] (owner decision Q86).

  Scenario: [AMM-01] [regression] the generated files keep their bytes (valid)
    Given a fixture workspace that reaches every part of a package page, of the README and of upgrade.md:
    a spec "alpha" of "@better-effect/core" with a function, a type, a constant, a class, an interface, an enum
    and a namespace; a spec "alpha-types" that is a part of "alpha"; a spec "beta" without a package; a spec
    "gamma" of a package that is missing; a recipe draft "adapter-x"; a core entry that passes one type on from
    another file; a package without a spec; a tracking file with issues, a decision with offset and line, a note
    that holds "|", an unknown name and an unknown key; two mapping rows, one adopt rule and one conversion bundle
    When the files are generated with that spec map and the loaded migration data
    Then they equal the files recorded from the generator before the split

  Scenario: [AMM-02] [regression] the command writes the map of a workspace (valid)
    Given a workspace with an empty spec file for every entry of the spec map
    When "node tools/scripts/api-map.ts --root" runs on it
    Then it exits 0 and docs/api-map holds exactly README.md and one "<key>.md" page for every entry of the spec map
    And it prints "api-map: wrote <n> files to docs/api-map", where <n> is the count of those files

  Scenario: [AMM-03] [regression] a tracking file that is not JSON stops the command (invalid)
    Given such a workspace whose docs/api-map/tracking.json is not JSON
    When the command runs on it
    Then it exits 2, prints "invalid tracking.json: not valid JSON" and writes no page

  Scenario: [AMM-04] each module exports its own names and the entry passes the public ones on (valid)
    Given the eight modules of the table
    When they and the entry are loaded
    Then the runtime exports of each module are exactly the names of the table
    And SPEC_MAP, discoverEntries, listExports, resolveMainEntry, parseTracking, loadMigration, buildReport,
    refsOf, renderPackage and renderUpgrade of the entry are the very same values as those of the module that
    owns them

  Scenario: [AMM-05] each file of the generator stays small (valid)
    Given every file "tools/scripts/api-map*.ts", the entry among them
    Then none has more than 400 lines

  Scenario: [AMM-06] no module depends on the entry (invalid)
    Given every file "tools/scripts/api-map*.ts" except the entry "tools/scripts/api-map.ts"
    Then this set holds the eight modules of the table
    And no relative specifier of an import, a type import, a re-export or a dynamic import in any of them
    resolves to the file "tools/scripts/api-map.ts", however the path is spelled
    And a specifier resolves as TypeScript resolves it with the options of tools/tsconfig.lib.json, so "./api-map.js" counts

  Scenario: [AMM-07] [regression] the dependency scan of AMM-06 sees every literal import (valid)
    Given a module that names six files: by an import, a type import, a re-export, a dynamic import, a dynamic
    import whose literal stands in parentheses and one whose literal also carries a type cast
    And it imports one more module through a variable
    When its relative specifiers are resolved
    Then exactly the six files are listed

  Scenario: [AMM-08] the dependency scan of AMM-06 sees a literal behind type syntax that is erased (invalid)
    Given a module that names three files by a dynamic import: a literal in an angle-bracket type assertion, one
    with a non-null mark and one in parentheses that carry a non-null mark
    When its relative specifiers are resolved
    Then exactly the three files are listed

  Scenario: [AMM-09] the dependency scan of AMM-06 sees a namespace re-export (invalid)
    Given a module that names two files by a namespace re-export, a value one and a type one
    When its relative specifiers are resolved
    Then exactly the two files are listed

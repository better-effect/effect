Feature: Package export maps follow the publishing policy (PC-113, DL-37, C-06)
  The check reads packages/<name>/package.json of every published workspace package; a package
  marked "private": true is listed as skipped. Both export maps are read: exports and
  publishConfig.exports.

  Every entry is either a conditions object or a string that ends in ".json" and is a package path.
  A conditions object needs a "types" condition. The allowed conditions, always in this order, are
  <dev> = "@better-effect/source, development, types, import, default" in exports, and
  <pub> = "development, types, import, default" in publishConfig.exports.
  A "development" value is an object with exactly "types", "import" and "default", in this order,
  each a package path.

  A package path is a string that starts with "./". After that prefix it holds no encoded "/" or "\"
  (%2f or %5c in any case), its percent escapes decode without an error, and none of the segments of
  the decoded text, split on "/" and on "\", is empty, ".", ".." or "node_modules" in any case.
  Node 26.4.0 refuses such targets: an invalid package target or module specifier, a URIError for a
  stray "%", and a deprecation warning for an empty segment in the middle.

  A finding has the package name, the field, the problem and the fix, and prints as one line:
  "<package> <field>: <problem> | fix: <fix>". Targets in the scenarios are the literal strings.

  The base manifest of package "demo" has a valid "." entry ("@better-effect/source", "types",
  "import", "default" in exports; "types", "import", "default" in publishConfig.exports) and
  "./package.json": "./package.json" in both maps. A scenario adds its entry at "./extra", in both
  maps unless it says otherwise, so one defect gives one finding per map: first exports["./extra"],
  then publishConfig.exports["./extra"].

  Scenario: [PKC-01] a manifest that follows the policy has no finding (PC-113)
    Given "./extra" has a valid "development" branch before "types", "import" and "default"
    And both maps hold "./presets/*.json": "./presets/*.json"
    When the manifest is checked
    Then there is no finding

  Scenario Outline: [PKC-02] an entry without a types condition is reported in both maps (DL-37)
    Given "./extra" is <entry>
    When the manifest is checked
    Then there are two findings, "has no "types" condition" with the fix "add a "types" condition before "import" and "default""
    And the first one prints as "demo exports["./extra"]: has no "types" condition | fix: add a "types" condition before "import" and "default""
    Examples:
      | entry                                                              |
      | an object with "import" and "default", both "./dist/extra.js"      |
      | the string "./dist/extra.js"                                       |
      | a list holding "./dist/extra.js"                                   |

  Scenario Outline: [PKC-03] each defect of a conditions entry gives exactly its findings (PC-113)
    Given "./extra" with <entry>
    When the manifest is checked
    Then the findings are exactly <findings>
    # "out of order": "lists its conditions out of order" with the fix "order them as <dev>" or "<pub>".
    # "not allowed X": "uses the condition "X", which is not allowed here" with the fix
    #   "remove "X"; allowed here, in this order: <dev>" or "<pub>".
    # "bad target .key": field <map>["./extra"].key, "is not a package path" with the fix
    #   "point "key" at a file in the package, as a "./..." string".
    # "bad entry": field <map>["./extra"], "is not a package path" with the fix
    #   "point the entry at a file in the package, as a "./..." string".
    Examples:
      | entry                                                                              | findings               |
      | conditions import, types, default                                                  | out of order, per map  |
      | conditions types, default, import                                                  | out of order, per map  |
      | conditions types, import, default, development (a valid branch)                    | out of order, per map  |
      | exports conditions types, @better-effect/source, import, default; the other valid  | out of order, exports  |
      | conditions types, import, default, require                                         | not allowed require    |
      | conditions types, import, default, node                                            | not allowed node       |
      | conditions @better-effect/source, types, import, default                           | not allowed source, publishConfig.exports only |
      | "types": null                                                                      | bad target .types      |
      | "import": a list holding "./dist/extra.js"                                         | bad target .import     |
      | "types": "dist/extra.d.ts" (no "./")                                               | bad target .types      |
      | "import": "./dist/../../shared/extra.js"                                           | bad target .import     |
      | "default": "./"                                                                    | bad target .default    |
      | "default": "./node_modules/x/index.js"                                             | bad target .default    |
      | "import": "./dist\..\dist\extra.js"                                                | bad target .import     |
      | "import": "./dist/%2e%2e/dist/extra.js"                                            | bad target .import     |
      | "default": "./%6eode_modules/x/index.js"                                           | bad target .default    |
      | "import": "./dist%2fextra.js"                                                      | bad target .import     |
      | "import": "./dist/100%.js"                                                         | bad target .import     |
      | the string "presets/extra.json"                                                    | bad entry              |
      | the string "./../shared/extra.json"                                                | bad entry              |
      | the string "./presets\..\extra.json"                                               | bad entry              |
      | the string "./presets/%2E%2E/extra.json"                                           | bad entry              |

  Scenario Outline: [PKC-04] a development branch without its own three files is reported (Q33)
    Given "./extra" has "development": <branch> before valid "types", "import" and "default"
    When the manifest is checked
    Then there is one finding per map, field <map>["./extra"].development
    And its problem is "must map "types", "import" and "default" to package paths, in this order"
    And its fix is "give the development branch its own "types", "import" and "default" files, "types" first"
    Examples:
      | branch                                                          |
      | the string "./dist/extra.development.js"                        |
      | only "import" and "default"                                     |
      | the keys in the order "import", "types", "default"              |
      | "types": null                                                   |
      | "import": a list holding "./dist/extra.development.js"          |
      | "types": "dist/extra.development.d.ts" (no "./")                |
      | "import": "./../extra.development.js"                           |
      | "import": "./dist\..\extra.development.js"                      |
      | "import": "./dist/%2e%2e/extra.development.js"                  |

  Scenario Outline: [PKC-05] a manifest without both export maps is reported once (PC-050)
    Given the manifest is <manifest>
    When it is checked
    Then nothing is thrown and there is one finding: field <field>, <problem>
    # For field exports the fix is "add an exports map whose entries put "types" first".
    # For field publishConfig.exports it is
    #   "add publishConfig.exports with the entries of exports, without "@better-effect/source"".
    Examples:
      | manifest                                     | field                  | problem                       |
      | null                                         | exports                | is missing or is not an object |
      | an empty list                                | exports                | is missing or is not an object |
      | an object with only a name                   | exports                | is missing or is not an object |
      | exports set to the string "./dist/index.js"  | exports                | is missing or is not an object |
      | the base exports and no publishConfig        | publishConfig.exports  | is missing                    |

  Scenario: [PKC-06] the folder scan reads published packages and skips private ones (PC-113)
    Given a packages folder with "a" (@demo/a, "./extra" with only "import" and "default"), "b" (@demo/b, private, the same entry), "c" (@demo/c, the base manifest) and "notes" without a manifest
    When the folder is checked
    Then checked is "@demo/a", "@demo/c" and skipped is "@demo/b"
    And the findings are the two PKC-02 findings of "@demo/a"

  Scenario: [PKC-07] a manifest that cannot be parsed fails the run (EA-14)
    Given a packages folder whose "bad/package.json" holds half an object
    When the folder is checked
    Then a SyntaxError is thrown

  Scenario: [PKC-08] the export maps of this repository follow the policy (DL-37)
    Given the packages folder of this repository
    When it is checked
    Then checked and skipped together are as many as the folders whose listing names a package.json, counted without opening or following that entry
    And checked contains "@better-effect/core"
    And there is no finding

  Scenario: [PKC-09] a manifest that parses but is not an object is a finding (EA-14)
    Given a packages folder with "c" (@demo/c, the base manifest), "nul" holding null and "arr" holding an empty list
    When the folder is checked
    Then checked is "@demo/c" and nothing is skipped
    And the findings are, for "arr" and then "nul": field "package.json", "is not a JSON object" with the fix "replace the file with a manifest object that has "name" and "exports""

  Scenario: [PKC-10] [regression] a manifest entry that cannot be read fails the run (EA-14)
    Given a packages folder with "c" (@demo/c, the base manifest) and "dangling", whose package.json is a symbolic link to a file that does not exist
    When the folder is checked
    Then an error is thrown that names the dangling package.json

Feature: API map per package (T-1602, tools/scripts/api-map.ts)
  As a maintainer
  I want each spec .d.ts compared with the real export list of the package on main, with issues and Drive decisions
  So that every export is tracked as built, missing or extra

  These unit tests are generated from this BDD description; the tests run on small fixtures in a temp dir.

  Scenario: [AM-01] exports are read from the TypeScript program, with kinds
    Given a module with a function, const, class, interface and type
    Then each export is listed with its kind and its 1-based declaration line

  Scenario: [AM-02] barrel re-exports and type-only exports are resolved (edge)
    Given an index that re-exports by name from other files, some with `export type`
    Then the names and the kinds of the original declarations are listed, and no `*` is needed

  Scenario: [AM-03] a spec export is built, missing or extra
    Given a spec and a package entry that share some names
    Then shared names are built, spec-only names missing, main-only names extra, sorted missing, extra, built

  Scenario: [AM-04] a kind difference is noted
    Given the spec has a type and main has a const of the same name
    Then the row is built and its notes say "kind differs: spec type, main const"

  Scenario: [AM-05] tracking fills Issues, Decisions and Notes
    Given tracking.json with an issue, a decision with offset and line, and a note
    Then the row links the issue and the Drive document with its offset and line text

  Scenario: [AM-06] empty tracking is fine (valid)
    Given tracking.json is "{}" or an empty file or absent
    Then the map is generated with empty Issues and Decisions

  Scenario: [AM-07] a tracking key without an export is listed (renames are noticed)
    Given tracking names an export or a package key that does not exist
    Then the README lists it under "tracking entries without an export"

  Scenario: [AM-08] malformed tracking is rejected (invalid)
    Given tracking.json is not JSON, not an object, or maps a package to a non-object
    Then parsing throws "invalid tracking.json"

  Scenario: [AM-09] a spec without a package, or a subpath missing from package.json "exports", is "no package yet" (valid)
    Then every export of that spec is missing and the state says why

  Scenario: [AM-10] a missing specs folder or an unmapped spec file is an error (exceptional)
    Then generate throws, and main exits 2; an adapter-* file is accepted as a recipe draft

  Scenario: [AM-12] a package page has one table per kind (valid, edge)
    Given exports of several kinds, or none at all
    Then the page has a count per kind and a table per non-empty kind (functions, classes, constants, enums, namespaces, interfaces, types), each sorted missing, extra, built; no empty tables

  Scenario: [AM-13] the upgrade from Effect is part of the map (valid, edge)
    Given mapping rows of Effect APIs, with targets, introduced names, outcomes and guide anchors
    Then each export table has a "From Effect" column naming the Effect APIs whose rewrite introduces the export
    And the page of the package has a section "Upgrade from Effect" with one row per API that targets it
    And upgrade.md lists every API, one table per target, with counts by outcome
    And a name the upgrade introduces that no page lists is reported in the README; with no mapping data nothing is added

  Scenario: [AM-14] the mapping table and the adopt preset are read from the lint package (valid, invalid)
    Given a workspace with packages/lint mapping and catalogue modules, or without them, or with a module that exports no array
    Then the rows and the built adopt rules are loaded, absent files give no data, and a module without the array is an error

  Scenario: [AM-15] the From Effect column is read from the conversion bundles (valid, edge, exceptional)
    Given Effect modules with the replacement text of each export, and a better-effect package that exports run and ok
    Then an export is linked to the Effect exports whose replacement text starts with it, with a link to the page of the module at the export's anchor
    And Effect exports that only use it are counted as "used in N more"
    And the section "From Effect" lists them in full, a name the package does not export is never linked, and no bundle means no column from the bundles

  Scenario: [AM-11] the output is deterministic and main writes the files
    When it runs twice Then the files are identical, and main writes README.md and one file per spec

  @Q83 @DL-166
  Scenario: [AM-16] SPEC_MAP maps core-types to the core root as part of core, and no entry uses ./types (valid)
    Given the spec map of the tool
    Then no entry has the subpath "./types"
    And the core-types entry is the spec core-types.d.ts of @better-effect/core at the subpath "." with partOf "core"

  @Q83 @DL-166
  Scenario: [AM-16] a part lists built and missing names and no extras (valid)
    Given a spec entry with partOf, and exports on main that its spec does not list
    When the report is built
    Then its rows are only the built and the missing names of the spec, sorted missing first, then built

  @Q83 @DL-166
  Scenario: [AM-16] the page of a part names the whole spec and has no upgrade section (edge)
    Given the report of a part of alpha at the root of @x/alpha, and mapping rows that target @x/alpha
    When its page is rendered
    Then the Main line reads "Main: `@x/alpha` `.` (part of [alpha](alpha.md), which counts the names this spec does not list)."
    And the page says nothing about an upgrade from Effect

  @Q83 @DL-166
  Scenario: [AM-16] the README marks the part and leaves it out of the total (valid)
    Given the fixture workspace with an alpha entry that names no subpath, which means ".",
      and one more spec, a part of alpha at the subpath "." that lists run and gone
    When the map is generated with and without the part
    Then the State cell of the part's row is "part of alpha"
    And the total row equals the total row of the map without the part
    And the list of terms explains "part of"

  @Q83 @DL-166
  Scenario: [AM-16] on the repository, core-types is compared with the core root and nothing promises ./types (valid)
    Given the repository and the spec map of the tool
    When the map is generated
    Then core-types.md says that its Main entry is @better-effect/core "." and a part of core.md, with built names and 0 extra
    And no generated file contains "./types"
    And core-types.md does not contain "subpath planned"

  @Q83 @DL-166
  Scenario: [AM-16] the repository tracking has no core-types section and no #469 link (valid)
    Given docs/api-map/tracking.json of the repository
    When it is parsed
    Then it has no core-types section
    And no entry of any section lists the issue 469

  @Q83 @DL-166
  Scenario: [AM-17] a part of itself is an error (invalid)
    Given an entry alpha-part whose partOf is alpha-part
    When the map is generated
    Then it throws: spec "alpha-part" is part of itself; set partOf to the key of the spec that covers the whole entry

  @Q83 @DL-166
  Scenario: [AM-17] a part whose own key two entries share is an error (invalid)
    Given the whole alpha, an independent entry keyed beta with no package, and a part of alpha that is also keyed beta
      and lists only names of alpha
    When the map is generated
    Then it throws: spec "beta" is part of "alpha", but 2 spec entries share the key "beta"; give every entry its own key

  @Q83 @DL-166
  Scenario: [AM-17] a part of a key that two entries share is an error (invalid)
    Given two entries keyed alpha for the root of @x/alpha, the first listing every name of the part and the second none,
      and a part of alpha
    When the map is generated
    Then it throws: spec "alpha-part" is part of "alpha", a key that 2 spec entries share; give every entry its own key

  @Q83 @DL-166
  Scenario Outline: [AM-17] a part of <what> is not a part of the same package entry (invalid)
    Given the fixture workspace and a part alpha-part that is <how>
    When the map is generated
    Then it throws: spec "alpha-part" is part of "<partOf>", which is not a spec entry of the same package entry

    Examples:
      | what                                      | how                                          | partOf |
      | an unknown spec                           | part of nope, which no entry has as key      | nope   |
      | a spec of another package                 | an entry of @x/other and part of alpha       | alpha  |
      | a spec of another subpath                 | an entry at "./extra" and part of alpha      | alpha  |
      | a package entry while it names no package | an entry without a package and part of alpha | alpha  |

  @Q83 @DL-166
  Scenario: [AM-17] a part of a part is an error that names the whole spec (invalid)
    Given alpha-part is a part of alpha, and alpha-sub is a part of alpha-part
    When the map is generated
    Then it throws: spec "alpha-sub" is part of "alpha-part", which is itself part of "alpha"; set partOf to "alpha"

  @Q83 @DL-166
  Scenario: [AM-17] of two broken parts the one with the earlier key is named (invalid)
    Given two entries that are each a part of themselves, keyed zeta and delta, with a spec file each,
      and zeta given before delta
    When the map is generated
    Then it throws: spec "delta" is part of itself; set partOf to the key of the spec that covers the whole entry

  @Q83 @DL-166
  Scenario: [AM-17] a part that lists a name the whole spec does not list is an error (exceptional)
    Given a part of alpha whose spec lists run and onlyHere, and alpha.d.ts does not list onlyHere
    When the map is generated
    Then it throws: spec "alpha-part" lists onlyHere, which spec "alpha" does not list; add it to alpha.d.ts or remove partOf

  @Q83 @DL-166
  Scenario: [AM-17] main prints the relation error, exits 2 and writes nothing (exceptional)
    Given a workspace with no packages in which every spec of the default map is empty,
      except that core-types.d.ts declares onlyTypes
    When main runs there
    Then it returns 2
    And the only error printed is: spec "core-types" lists onlyTypes, which spec "core" does not list; add it to core.d.ts or remove partOf
    And the folder docs/api-map does not exist

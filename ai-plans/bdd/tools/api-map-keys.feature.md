Feature: every spec entry of the API map has its own key
  As a maintainer
  I want the API map generator to refuse two spec entries with one key
  So that no page of the map is dropped without a word

  Each page of the map is named after the key of its spec entry. A key can come from the spec map of the tool or from an `adapter-` recipe draft found in the specs folder.
  A "root" below is a temporary folder that holds the specs folder `docs/architecture/specs/api-sources`, and every spec file in it holds `export {};`.
  "Generate" means the generator is called with the root and the map of the scenario.

  @PC-050 @EA-14
  Scenario: [AK-01] two entries of the map share a key (invalid)
    Given a root with the spec files `alpha.d.ts` and `alpha-v2.d.ts`
    And a map with an entry keyed `alpha` for `alpha.d.ts`, then an entry keyed `alpha` for `alpha-v2.d.ts`
    When the map is generated
    Then it throws an error whose message is exactly: spec key "alpha" is shared by 2 spec entries (alpha-v2.d.ts, alpha.d.ts); give every entry its own key

  @PC-050 @EA-14 @DL-05
  Scenario: [AK-02] a draft found in the specs folder takes a key of the map (invalid)
    Given a root with the spec files `adapter-x-v1.d.ts` and `adapter-x.d.ts`
    And a map with one entry keyed `adapter-x` for `adapter-x-v1.d.ts`, so that `adapter-x.d.ts` is found as a draft keyed `adapter-x`
    When the map is generated
    Then it throws an error whose message is exactly: spec key "adapter-x" is shared by 2 spec entries (adapter-x-v1.d.ts, adapter-x.d.ts); give every entry its own key

  @PC-050 @EA-14
  Scenario: [AK-03] of several shared keys, the first in key order is reported (invalid)
    Given a root with the spec files `a1.d.ts`, `a2.d.ts`, `a3.d.ts`, `b1.d.ts` and `b2.d.ts`
    And a map with these entries in this order: `beta` for `b1.d.ts`, `alpha` for `a1.d.ts`, `beta` for `b2.d.ts`, `alpha` for `a2.d.ts`, `alpha` for `a3.d.ts`
    When the map is generated
    Then it throws an error whose message is exactly: spec key "alpha" is shared by 3 spec entries (a1.d.ts, a2.d.ts, a3.d.ts); give every entry its own key

  @Q86
  Scenario: [AK-04] [regression] the command writes the map of the tool with two more drafts (valid)
    Given a root with a spec file for every entry of the spec map of the tool, and the drafts `adapter-one.d.ts` and `adapter-two.d.ts`
    When the command runs in the root with `--root` set to the root
    Then it returns 0 and prints exactly one line: api-map: wrote <n> files to docs/api-map, where <n> is the number of entries of the spec map plus 3
    And the folder `docs/api-map` holds `README.md`, one page for each entry of the spec map, `adapter-one.md` and `adapter-two.md`

  @Q86
  Scenario: [AK-05] [regression] the spec map of the tool shares no key (valid)
    Given a root with a spec file for every entry of the spec map of the tool
    When the map of the tool is generated
    Then it does not throw
    And the generated file names are exactly `README.md` and `<key>.md` for every entry of the spec map

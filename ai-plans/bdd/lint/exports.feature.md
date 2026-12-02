Feature: public entry of @better-effect/lint
  As the be CLI (and any tool that reads the migration table)
  I want the package entry to export the mapping table and its helpers
  So that a migration report can name the real group, outcome and confidence of every rewritten row and hash the table

  Scenario: the entry exports the mapping table
    When the package entry is loaded
    Then MAPPING is exported as a non-empty array of entries that equals the table of the mapping module

  Scenario: every exported entry carries what a report row needs
    Given the exported MAPPING
    Then each entry has a key, a group, an outcome and a confidence
    And `Effect.runPromise` is among the keys

  Scenario: the entry exports a stable hash of the table
    When the entry is loaded twice
    Then MAPPING_HASH is a lowercase hex string of at least 8 characters and is identical both times

  Scenario: the entry keeps its existing exports
    When the package entry is loaded
    Then plugin, presets and configs are still exported

  Scenario: the entry exports the named defaults of check
    When the package entry is loaded
    Then CHECK_DEFAULTS.agentBatchSize is 10, duplicateMinTokens is 50 and duplicateMinLines is 5

  Scenario: no wildcard re-exports
    When the source of the entry is read
    Then it contains no `export *`

  Scenario: the public types add no runtime export
    When the package entry is loaded
    Then its runtime export names are exactly the ones listed in the spec, and RULE_ALIASES is not one of them

  Scenario: RuleName is the union of the registered rule names
    Given the rule names listed in the spec as a record keyed by RuleName
    Then the registered rules of the plugin have exactly those names, with no alias (owner decision Q23)

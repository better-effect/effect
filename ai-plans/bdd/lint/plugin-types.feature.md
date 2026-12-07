Feature: public types of @better-effect/lint
  As an author of a lint config, a CI check or a documentation generator
  I want the package entry to export the plugin's type vocabulary
  So that rule names, severities, options and rule metadata are checked by the compiler and no runtime export is added

  Scenario: [names] RuleName is the union of the registered rule names
    Given the plugin registers a fixed set of rules
    Then every registered rule name is a RuleName
    And a name that is not registered is not a RuleName

  Scenario: [names] QualifiedRuleName prefixes a rule name with the plugin namespace
    When a config key is written as `@better-effect/` followed by a RuleName
    Then it is a QualifiedRuleName
    And the bare name, or a prefix of another plugin, is rejected

  Scenario: [vocab] Severity and RuleNeeds are closed literal unions
    Then Severity accepts error, warn and off and nothing else
    And RuleNeeds accepts syntax, syntax-subset and types and nothing else

  Scenario: [meta] RuleMeta describes one catalogue row
    Given a row with id, tier 1 or 2, a severity other than off, needs, fix, cites and a non-empty fixMessage
    Then it is a RuleMeta, with `only` optional and limited to migrate-from-effect
    And a row with tier 3, severity off, an unknown id, a missing fixMessage or any other `only` is rejected

  Scenario: [options] RuleOptions maps a rule name to its option object
    Then RuleOptions has an entry per configurable rule, each key being a RuleName
    And reading the options of a name that is not a rule is a compile error
    And an option object with an unknown field or a wrong value type is rejected

  Scenario: [module] RuleModule is the structural shape a host loads
    Given an object with meta (type, docs description and url, schema, messages) and a create function
    Then it is a RuleModule
    And an object without docs.url, or whose meta.type is not problem or suggestion, is rejected

  Scenario: [plugin] BetterEffectLintPlugin is the shape of the default export
    Then its meta carries the literal plugin name and a version string
    And its rules hold a RuleModule for every RuleName
    And its configs hold flat-config arrays per preset name
    And a plugin object missing a rule, or naming another plugin, is rejected

  Scenario: [surface] the change is type-only
    When the package entry is loaded
    Then the set of runtime exports is exactly the one that existed before
    And the registered rule names equal the RuleName union

Unit tests are generated from this BDD description.

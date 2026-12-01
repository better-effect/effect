/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters, @typescript-eslint/no-unused-vars -- compile-time fixture: the Equal/assertType helpers exist only to be checked by the type checker */
/*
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
*/
// Type-level scenarios of the public types of @better-effect/lint. Nothing here runs: the file is part of the
// package typecheck (tsconfig.spec.json), and every `@ts-expect-error` is a guarantee that the line stays an error.
import type {
  BetterEffectLintPlugin,
  QualifiedRuleName,
  RuleMeta,
  RuleModule,
  RuleName,
  RuleNeeds,
  RuleOptions,
  Severity,
} from '../src/index.ts';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
function assertType<_T extends true>(): void {}

// @scenario names
export const registered: readonly RuleName[] = ['no-floating-op', 'name-your-ops', 'migrate-gen'];
// @ts-expect-error not a registered rule
export const unregistered: RuleName = 'no-such-rule';

// @scenario qualified
export const qualified: QualifiedRuleName = '@better-effect/no-floating-op';
// @ts-expect-error the bare name is not qualified
export const bare: QualifiedRuleName = 'no-floating-op';
// @ts-expect-error another plugin namespace
export const foreign: QualifiedRuleName = '@other/no-floating-op';
// @ts-expect-error right namespace, unknown rule
export const unknownQualified: QualifiedRuleName = '@better-effect/no-such-rule';

// @scenario vocab
export const severities: readonly Severity[] = ['error', 'warn', 'off'];
// @ts-expect-error not a severity
export const badSeverity: Severity = 'fatal';
export const needs: readonly RuleNeeds[] = ['syntax', 'syntax-subset', 'types'];
// @ts-expect-error not a needs value
export const badNeeds: RuleNeeds = 'runtime';

// @scenario meta
export const meta: RuleMeta = {
  id: 'no-floating-op',
  tier: 1,
  severity: 'error',
  needs: 'types',
  fix: 'none',
  cites: ['S-core-03', 'D-37'],
  fixMessage: 'Await the op or pass it to run.',
};
export const metaOnly: RuleMeta = { ...meta, id: 'race-semantics', only: 'migrate-from-effect' };
// @ts-expect-error tier is 1 or 2
export const badTier: RuleMeta = { ...meta, tier: 3 };
// @ts-expect-error a rule in the catalogue is never off
export const offRule: RuleMeta = { ...meta, severity: 'off' };
// @ts-expect-error unknown rule id
export const badId: RuleMeta = { ...meta, id: 'no-such-rule' };
// @ts-expect-error fixMessage is required
export const noFixMessage: RuleMeta = {
  id: 'no-floating-op',
  tier: 1,
  severity: 'error',
  needs: 'types',
  fix: 'none',
  cites: [],
};
// @ts-expect-error only names the one preset
export const badOnly: RuleMeta = { ...meta, only: 'strict' };

// @scenario options
assertType<Equal<keyof RuleOptions extends RuleName ? true : false, true>>();
export const clockOptions: RuleOptions['no-ambient-clock'] = {
  sources: ['Date.now', 'Math.random'],
};
export const scopeOptions: RuleOptions['no-duplicate-error-name'] = { scope: 'workspace' };
// @ts-expect-error not a rule with options
export type NoSuchOptions = RuleOptions['no-such-rule'];
// @ts-expect-error unknown field
export const extraField: RuleOptions['no-suspicious-duration'] = { maxMs: 5 };
// @ts-expect-error wrong value type
export const wrongType: RuleOptions['no-suspicious-duration'] = { minMs: '50' };

// @scenario module
export const mod: RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: 'a rule', url: 'https://example.test/rule' },
    schema: [],
    messages: { found: 'found' },
  },
  create: () => ({}),
};
// @ts-expect-error docs.url is required
export const noUrl: RuleModule = { ...mod, meta: { ...mod.meta, docs: { description: 'a rule' } } };
// @ts-expect-error meta.type is problem or suggestion
export const badType: RuleModule = { ...mod, meta: { ...mod.meta, type: 'layout' } };

// @scenario plugin
assertType<Equal<BetterEffectLintPlugin['meta']['name'], '@better-effect/lint'>>();
assertType<Equal<BetterEffectLintPlugin['meta']['version'], string>>();
assertType<Equal<keyof BetterEffectLintPlugin['rules'], RuleName>>();
assertType<Equal<BetterEffectLintPlugin['rules']['no-floating-op'], RuleModule>>();
assertType<
  'recommended' | 'strict' | 'migrate-from-effect' extends keyof BetterEffectLintPlugin['configs']
    ? true
    : false
>();
export function usePlugin(plugin: BetterEffectLintPlugin): RuleModule {
  return plugin.rules['no-floating-op'];
}
// @ts-expect-error a plugin that names another plugin
export const wrongName: BetterEffectLintPlugin['meta'] = { name: '@other/lint', version: '1' };
// @ts-expect-error a rules map missing a rule
export const missingRule: BetterEffectLintPlugin['rules'] = { 'no-floating-op': mod };

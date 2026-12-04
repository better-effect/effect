/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters, @typescript-eslint/no-unused-vars -- compile-time fixture: the Equal/assertType helpers exist only to be checked by the type checker */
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
export const platformNamesOptions: RuleOptions['no-duplicate-error-name'] = {
  platformNames: 'all',
};
export const bothOptions: RuleOptions['no-duplicate-error-name'] = {
  scope: 'package',
  platformNames: 'errors',
};
// @ts-expect-error not a platform name list
export const wrongList: RuleOptions['no-duplicate-error-name'] = { platformNames: 'some' };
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

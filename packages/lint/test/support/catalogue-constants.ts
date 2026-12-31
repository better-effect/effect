import { presetMembers, rowOf } from '../../src/catalogue.ts';
import type { PresetName } from '../../src/catalogue/row-types.ts';
import { rules } from '../../src/rules/index.ts';

export const KINDS: readonly string[] = ['migrate', 'enforce', 'borrowed'];

export const SEVERITIES: readonly string[] = ['error', 'warn'];

export const NEEDS: readonly string[] = ['syntax', 'syntax-subset', 'types'];

export const FIXES: readonly string[] = ['fix', 'suggestion', 'none'];

export const ENGINES: readonly string[] = ['L1', 'L2', 'L1+L3', 'L3'];

export const STATUSES: readonly string[] = ['built', 'backlog'];

export const PRESETS: readonly string[] = [
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
  'migrate-from-effect',
  'adopt',
];

export const TYPE_CHECKED_TIERS: readonly string[] = [
  'recommended-type-checked',
  'strict-type-checked',
];

export const HOSTS: readonly string[] = ['eslint', 'oxlint'];

export const IMPERATIVE_VERBS: readonly string[] = [
  'add',
  'avoid',
  'await',
  'call',
  'change',
  'check',
  'compare',
  'convert',
  'create',
  'declare',
  'delete',
  'drop',
  'extract',
  'fix',
  'give',
  'handle',
  'import',
  'justify',
  'keep',
  'let',
  'list',
  'make',
  'move',
  'name',
  'pass',
  'put',
  'read',
  'remove',
  'rename',
  'replace',
  'rethrow',
  'return',
  'rewrite',
  'run',
  'spawn',
  'state',
  'switch',
  'take',
  'throw',
  'update',
  'use',
  'wrap',
  'write',
];

export const PLAN_IDS: readonly string[] = [
  'no-floating-op',
  'forward-signal',
  'no-nonexhaustive-switch',
  'no-duplicate-error-name',
  'no-fail-without-return',
  'no-throw-in-op',
  'no-nested-run',
  'no-instanceof-failure',
  'no-name-class-mismatch',
  'no-tag-on-data',
  'no-ignored-outcome',
  'no-signal-swallow',
  'no-promise-all-in-op',
  'no-ambient-clock',
  'no-undisposed-handle',
  'no-suspicious-duration',
  'no-escaping-lease-value',
  'no-unannotated-factory',
  'no-result-in-factory',
  'no-handle-in-op-body',
  'no-retry-if',
  'no-unfiltered-retry',
  'no-unbounded-repeat',
  'no-unbounded-capacity',
  'no-use-in-stream-callback',
  'no-throwing-parse',
  'no-leaked-secret',
  'no-unlisted-secret',
  'no-dynamic-span-name',
  'no-unmapped-failure',
  'no-leaky-failure-body',
  'no-ambient-deps',
  'no-orphan-promise',
  'bound-hard-deadlines',
  'no-manual-release',
  'no-floating-spawn',
  'no-detached-work',
  'check-signal-in-loops',
  'no-empty',
  'no-catch-all-in-op',
  'no-shared-op-state',
  'name-your-ops',
  'no-generator-ops',
  'no-pipe-chains',
  'max-wrapper-depth',
  'suggest-extract',
  'no-platform-duplicate',
  'no-unsafe-transient',
  'no-raw-library-call',
  'no-effect-import',
  'explicit-scope-exit',
  'no-instant-network-retry',
  'core-mcwa-only',
  'no-top-level-await',
];

export const ROUTER_IDS: readonly string[] = [
  'explicit-return-type',
  'no-duration-string',
  'no-effect-data-shape',
];

export const H7_IDS: readonly string[] = [
  'race-semantics',
  'unwrap-at-edges',
  'no-underscore-tag',
  'no-conflicting-dep-names',
  'no-unused-deps',
];

export const FAILURE_NAME_IDS: readonly string[] = [
  'no-nonexhaustive-switch',
  'no-duplicate-error-name',
  'no-instanceof-failure',
  'no-name-class-mismatch',
  'no-tag-on-data',
  'no-unfiltered-retry',
  'no-empty',
  'no-catch-all-in-op',
];

export const DOC_ROWS: Readonly<Record<string, string>> = {
  'no-manual-cause': '#2705 and #2727',
  'no-retry-if': 'lint-and-tooling-plan §3.1 #21',
  'no-throw-in-op': 'lint-and-tooling-plan §3.1 #6',
  'no-nonexhaustive-switch': 'lint-and-tooling-plan §3.1 #3',
  'no-duplicate-error-name': 'lint-and-tooling-plan §3.1 #4',
  'no-instanceof-failure': 'lint-and-tooling-plan §3.1 #8',
  'no-name-class-mismatch': 'lint-and-tooling-plan §3.1 #9',
  'no-tag-on-data': 'lint-and-tooling-plan §3.1 #10',
  'no-unfiltered-retry': 'lint-and-tooling-plan §3.1 #22',
  'consistent-type-imports': 'lint-and-tooling-plan §4.1',
  'consistent-type-assertions': 'D1 DL-219 and #1748',
  'no-empty': 'lint-and-tooling-plan §4.1',
  'no-ambient-deps': 'lint-and-tooling-plan §3.2 #32',
  'no-catch-all-in-op': 'lint-and-tooling-plan §3.2 #40',
  'no-generic-error': 'lint-and-tooling-plan §3.2 #39',
  'no-comments': 'D1 DL-216 and DL-217',
  'no-wildcard-module-syntax': 'D1 DL-264',
  'see-link-resolves': 'D1 DL-217',
  'no-untyped-failure': 'D1 DL-452',
  'no-race-with-sleep': 'D1 DL-465 and #2900',
  'name-your-ops': 'lint-and-tooling-plan §3.2 #42',
  'suggest-extract': 'lint-and-tooling-plan §3.2 #46',
  'no-raw-library-call': 'lint-and-tooling-plan §3.2e #64',
  'no-unsafe-transient': 'lint-and-tooling-plan §3.2 #48',
  'unwrap-at-edges': 'lint-and-tooling-plan §3.2c #57',
  'no-underscore-tag': 'lint-and-tooling-plan §3.2c #58',
  'no-unused-deps': 'lint-and-tooling-plan §3.2c #59',
  'no-runtime-sniffing': 'G8-platform-conventions PC-011',
  'kernel-boundary': 'D1 DL-191',
  'no-raw-throw': '#2593',
  'no-settled-as-catch': '#2703',
  'no-unwrap-as-throw': '#2701',
  'airlock-at-edges': 'D1 DL-196',
  'airlock-needs-library-call': 'D1 DL-196 and #2698',
  'no-foreign-fail': 'D1 DL-333',
  'no-magic-option-values': 'lint-and-tooling-plan §3.2 #65',
  'no-weakmap-side-table': 'D1 DL-226',
  'transient-flag': 'D1 DL-169',
  'no-mixed-breakers': 'lint-and-tooling-plan §3.2d #62',
  'no-mixed-rate-limiters': 'lint-and-tooling-plan §3.2d #63',
  'no-hand-rolled-cache': 'D1 DL-34',
  'fallible-returns-result': 'D1 DL-557 and #3528',
  'no-io-outside-op': 'D1 DL-484 and #3123',
  'no-generic-airlock': '#2700',
  'no-unchecked-path': 'D1 DL-247 and #1402',
  'no-ok-flag-union': 'D1 DL-62 and #2702',
  'no-zod-classic-in-mini': 'lint-and-tooling-plan §3.2e #66',
  'prefer-zod-mini': 'D1 DL-104 and DL-150',
};

export function textsOf(id: string): readonly string[] {
  return Object.values(rowOf(id)?.messages ?? {}).flatMap((m) => [m.what, m.fix]);
}

export function fixOf(id: string, messageId: string): string {
  return rowOf(id)?.messages[messageId]?.fix ?? '';
}

export function whatOf(id: string, messageId: string): string {
  return rowOf(id)?.messages[messageId]?.what ?? '';
}

export const REPO_ONLY_IDS: readonly string[] = [
  'core-mcwa-only',
  'no-top-level-await',
  'no-runtime-sniffing',
  'kernel-boundary',
  'no-raw-throw',
  'no-settled-as-catch',
  'no-unwrap-as-throw',
  'no-magic-option-values',
  'no-weakmap-side-table',
  'airlock-needs-library-call',
  'no-io-outside-op',
  'no-generic-airlock',
  'no-unchecked-path',
  'no-ok-flag-union',
];

export type MessageTable = Readonly<
  Record<string, Readonly<Record<string, readonly [string, string]>>>
>;

export const registeredNames: readonly string[] = Object.keys(rules);

export const PRESET_NAMES: readonly string[] = [
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
  'migrate-from-effect',
  'adopt',
];

const PRESET_NAME_SET: ReadonlySet<string> = new Set(PRESET_NAMES);

function isCataloguePreset(value: string): value is PresetName {
  return PRESET_NAME_SET.has(value);
}

export function membersOf(preset: string): readonly string[] {
  if (!isCataloguePreset(preset)) return [];
  return presetMembers(preset);
}

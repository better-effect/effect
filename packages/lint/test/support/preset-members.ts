import { PLUGIN_PREFIX } from '../../src/presets.ts';
import type { PresetRules } from '../../src/presets.ts';

export const RECOMMENDED_IDS: readonly string[] = [
  'no-unsafe-transient',
  'explicit-scope-exit',
  'fallible-returns-result',
  'forward-signal',
  'check-signal-in-loops',
  'max-wrapper-depth',
  'name-your-ops',
  'no-ambient-clock',
  'no-ambient-deps',
  'no-catch-all-in-op',
  'no-detached-work',
  'no-duration-string',
  'no-effect-data-shape',
  'no-escaping-lease-value',
  'no-fail-without-return',
  'no-floating-op',
  'no-floating-spawn',
  'no-foreign-fail',
  'no-generator-ops',
  'no-generic-error',
  'no-hand-rolled-cache',
  'no-handle-in-op-body',
  'no-ignored-outcome',
  'no-instanceof-failure',
  'no-instant-network-retry',
  'no-leaked-secret',
  'no-manual-release',
  'no-mixed-breakers',
  'no-mixed-rate-limiters',
  'no-nested-run',
  'no-nonexhaustive-switch',
  'no-orphan-promise',
  'no-pipe-chains',
  'no-platform-duplicate',
  'no-promise-all-in-op',
  'no-raw-library-call',
  'no-renamed-api',
  'no-result-in-factory',
  'no-retry-if',
  'no-shared-op-state',
  'no-signal-swallow',
  'no-suspicious-duration',
  'no-name-class-mismatch',
  'no-throw-in-op',
  'no-throwing-parse',
  'no-traced-single-op',
  'no-unannotated-factory',
  'no-unbounded-repeat',
  'no-underscore-tag',
  'no-wildcard-module-syntax',
  'no-unfiltered-retry',
  'no-undeclared-use',
  'no-unmapped-failure',
  'no-error-reporting-fields',
  'no-unused-deps',
  'no-use-in-stream-callback',
  'bound-hard-deadlines',
  'no-undisposed-handle',
  'no-duplicate-error-name',
  'unwrap-at-edges',
  'transient-flag',
  'no-zod-classic-in-mini',
  'prefer-zod-mini',
];

export const RECOMMENDED_NOT_MIGRATE: readonly string[] = ['prefer-zod-mini'];

export const RECOMMENDED_WARN: readonly string[] = [
  'check-signal-in-loops',
  'fallible-returns-result',
  'no-ambient-clock',
  'no-ambient-deps',
  'no-error-reporting-fields',
  'no-escaping-lease-value',
  'no-handle-in-op-body',
  'no-ignored-outcome',
  'no-instant-network-retry',
  'no-manual-release',
  'no-promise-all-in-op',
  'no-raw-library-call',
  'no-shared-op-state',
  'no-signal-swallow',
  'no-suspicious-duration',
  'no-throwing-parse',
  'no-traced-single-op',
  'no-unbounded-repeat',
  'no-unfiltered-retry',
  'no-unused-deps',
  'no-use-in-stream-callback',
  'prefer-zod-mini',
];

export const STRICT_EXTRA: readonly string[] = [
  'airlock-at-edges',
  'explicit-return-type',
  'no-dynamic-span-name',
  'no-leaky-failure-body',
  'no-manual-cause',
  'no-race-with-sleep',
  'no-tag-on-data',
  'no-unbounded-capacity',
  'no-unlisted-secret',
  'no-untyped-failure',
  'suggest-extract',
];

export const MIGRATE_EXTRA: readonly string[] = [
  'migrate-cache',
  'migrate-combinators',
  'migrate-concurrency',
  'migrate-error-handling',
  'migrate-gen',
  'migrate-imports',
  'migrate-logging',
  'migrate-option',
  'migrate-pipe',
  'migrate-promise-interop',
  'migrate-rational',
  'migrate-resources',
  'migrate-run',
  'migrate-schedule',
  'migrate-schema',
  'migrate-services',
  'migrate-tagged-error',
  'migrate-time',
  'no-effect-import',
  'no-wire-deps',
  'race-semantics',
];

export const INTERNAL_EXTRA: readonly string[] = [
  'core-mcwa-only',
  'no-top-level-await',
  'no-runtime-sniffing',
  'kernel-boundary',
  'no-raw-throw',
  'no-settled-as-catch',
  'no-unwrap-as-throw',
  'no-magic-option-values',
  'no-weakmap-side-table',
  'no-io-outside-op',
  'no-ok-flag-union',
  'no-repo-paths',
  'no-generic-airlock',
  'no-unchecked-path',
  'airlock-needs-library-call',
];

export const TYPES_ROWS: readonly string[] = [
  'no-leaky-failure-body',
  'no-orphan-promise',
  'no-retry-if',
  'no-tag-on-data',
  'no-undeclared-use',
  'no-unmapped-failure',
  'no-untyped-failure',
];

export const RECOMMENDED_TYPES_ROWS: readonly string[] = [
  'no-orphan-promise',
  'no-retry-if',
  'no-undeclared-use',
  'no-unmapped-failure',
];

export const BACKLOG_IDS: readonly string[] = [];

export function sorted(ids: readonly string[]): string[] {
  return [...ids].toSorted();
}

export function plainIDs(rulesOfPreset: PresetRules): string[] {
  return sorted(Object.keys(rulesOfPreset).map((id) => id.slice(`${PLUGIN_PREFIX}/`.length)));
}

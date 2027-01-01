import type { RuleFix, RuleNeeds } from './catalogue/row-types.ts';

/**
 * The name of a rule that the plugin ships, without the plugin prefix.
 * @see https://better-effect.dev/api/lint/RuleName
 */
export type RuleName =
  | 'airlock-needs-library-call'
  | 'no-unsafe-transient'
  | 'core-mcwa-only'
  | 'explicit-return-type'
  | 'explicit-scope-exit'
  | 'fallible-returns-result'
  | 'forward-signal'
  | 'check-signal-in-loops'
  | 'max-wrapper-depth'
  | 'migrate-cache'
  | 'migrate-combinators'
  | 'migrate-concurrency'
  | 'migrate-error-handling'
  | 'migrate-gen'
  | 'migrate-imports'
  | 'migrate-logging'
  | 'migrate-option'
  | 'migrate-pipe'
  | 'migrate-promise-interop'
  | 'migrate-resources'
  | 'migrate-run'
  | 'migrate-schedule'
  | 'migrate-schema'
  | 'migrate-services'
  | 'migrate-tagged-error'
  | 'migrate-time'
  | 'name-your-ops'
  | 'no-ambient-clock'
  | 'no-ambient-deps'
  | 'no-catch-all-in-op'
  | 'no-comments'
  | 'no-wildcard-module-syntax'
  | 'no-detached-work'
  | 'no-duration-string'
  | 'no-dynamic-span-name'
  | 'no-traced-single-op'
  | 'no-effect-data-shape'
  | 'no-effect-import'
  | 'no-escaping-lease-value'
  | 'no-fail-without-return'
  | 'no-floating-op'
  | 'no-foreign-fail'
  | 'no-floating-spawn'
  | 'no-generator-ops'
  | 'no-generic-airlock'
  | 'no-generic-error'
  | 'no-hand-rolled-cache'
  | 'no-handle-in-op-body'
  | 'no-ignored-outcome'
  | 'no-instanceof-failure'
  | 'no-instant-network-retry'
  | 'no-leaked-secret'
  | 'no-leaky-failure-body'
  | 'no-magic-option-values'
  | 'no-manual-cause'
  | 'no-manual-release'
  | 'no-mixed-breakers'
  | 'no-mixed-rate-limiters'
  | 'no-nested-run'
  | 'no-nonexhaustive-switch'
  | 'no-ok-flag-union'
  | 'no-orphan-promise'
  | 'no-pipe-chains'
  | 'no-platform-duplicate'
  | 'no-promise-all-in-op'
  | 'no-raw-library-call'
  | 'no-raw-throw'
  | 'no-unchecked-path'
  | 'no-renamed-api'
  | 'no-result-in-factory'
  | 'no-retry-if'
  | 'no-runtime-sniffing'
  | 'no-settled-as-catch'
  | 'airlock-at-edges'
  | 'no-shared-op-state'
  | 'no-signal-swallow'
  | 'no-suspicious-duration'
  | 'no-name-class-mismatch'
  | 'no-tag-on-data'
  | 'no-throw-in-op'
  | 'no-throwing-parse'
  | 'no-top-level-await'
  | 'kernel-boundary'
  | 'no-io-outside-op'
  | 'no-repo-paths'
  | 'no-weakmap-side-table'
  | 'no-zod-classic-in-mini'
  | 'no-unannotated-factory'
  | 'no-unbounded-capacity'
  | 'no-unbounded-repeat'
  | 'no-underscore-tag'
  | 'no-unfiltered-retry'
  | 'no-unlisted-secret'
  | 'no-undeclared-use'
  | 'no-unmapped-failure'
  | 'no-error-reporting-fields'
  | 'no-untyped-failure'
  | 'no-unused-deps'
  | 'no-unwrap-as-throw'
  | 'no-use-in-stream-callback'
  | 'no-wire-deps'
  | 'prefer-zod-mini'
  | 'race-semantics'
  | 'no-race-with-sleep'
  | 'bound-hard-deadlines'
  | 'no-undisposed-handle'
  | 'see-link-resolves'
  | 'suggest-extract'
  | 'no-duplicate-error-name'
  | 'unwrap-at-edges'
  | 'transient-flag';

/**
 * The name of a rule with the plugin prefix, as a lint config writes it.
 * @see https://better-effect.dev/api/lint/QualifiedRuleName
 */
export type QualifiedRuleName = `@better-effect/${RuleName}`;

/**
 * The level at which a config reports a rule.
 * @see https://better-effect.dev/api/lint/Severity
 */
export type Severity = 'error' | 'warn' | 'off';

/**
 * The facts about one rule: its tier, severity, needs and fix.
 * @see https://better-effect.dev/api/lint/RuleMeta
 */
export interface RuleMeta {
  readonly id: RuleName;
  readonly tier: 1 | 2;
  readonly severity: Exclude<Severity, 'off'>;
  readonly needs: RuleNeeds;
  readonly fix: RuleFix;
  readonly cites: readonly string[];
  readonly fixMessage: string;
  readonly only?: 'migrate-from-effect';
}

/**
 * The options of each rule that takes options: `flagConcurrency` (default: `false`) for `no-unbounded-capacity`, and `anywhere` (default: `false`) for `unwrap-at-edges`.
 * @see https://better-effect.dev/api/lint/RuleOptions
 */
export interface RuleOptions {
  'airlock-at-edges': {
    readonly airlockDirs?: readonly string[];
    readonly allowDirs?: readonly string[];
    readonly airlockModules?: readonly string[];
  };
  'fallible-returns-result': {
    readonly airlockDirs?: readonly string[];
    readonly airlockModules?: readonly string[];
  };
  'no-generic-airlock': {
    readonly airlockDirs?: readonly string[];
    readonly airlockModules?: readonly string[];
  };
  'no-suspicious-duration': {
    readonly minimum?: number;
  };
  'no-ambient-clock': {
    readonly sources?: readonly (
      | 'Date.now'
      | 'new Date'
      | 'setTimeout'
      | 'setInterval'
      | 'Math.random'
      | 'crypto.randomUUID'
      | 'crypto.getRandomValues'
    )[];
  };
  'no-handle-in-op-body': {
    readonly names?: readonly string[];
  };
  'no-unbounded-capacity': {
    readonly flagConcurrency?: boolean;
  };
  'no-leaked-secret': {
    readonly allowRevealIn?: readonly string[];
    readonly sinks?: readonly string[];
  };
  'no-leaky-failure-body': {
    readonly sensitiveFields?: readonly string[];
  };
  'explicit-scope-exit': {
    readonly fixWith?: 'abort' | 'join';
  };
  'no-instant-network-retry': {
    readonly networkCallees?: readonly string[];
  };
  'no-error-reporting-fields': {
    readonly fieldNames?: readonly string[];
  };
  'no-duplicate-error-name': {
    readonly scope?: 'package' | 'workspace';
    readonly platformNames?: 'errors' | 'all';
    readonly namedErrorModules?: readonly string[];
  };
  'unwrap-at-edges': {
    readonly edgeDirs?: readonly string[];
    readonly anywhere?: boolean;
    readonly airlockDirs?: readonly string[];
    readonly allowDirs?: readonly string[];
    readonly unwrapModules?: readonly string[];
  };
  'no-unused-deps': {
    readonly allow?: readonly string[];
  };
}

/**
 * A lint rule in the form that a lint host loads.
 * @see https://better-effect.dev/api/lint/RuleModule
 */
export interface RuleModule {
  readonly meta: {
    readonly type: 'problem' | 'suggestion';
    readonly docs: { readonly description: string; readonly url: string };
    readonly fixable?: 'code';
    readonly hasSuggestions?: boolean;
    readonly schema: readonly object[];
    readonly messages: Readonly<Record<string, string>>;
  };
  readonly create: (context: unknown) => Readonly<Record<string, (node: never) => void>>;
}

export interface BetterEffectConfigEntry {
  readonly name?: string;
  readonly files?: readonly string[];
  readonly plugins?: Readonly<Record<string, BetterEffectLintPlugin>>;
  readonly rules?: Readonly<Record<string, Severity | readonly [Severity, ...unknown[]]>>;
}

/**
 * The shape of the lint plugin, with its rules and preset configs.
 * @see https://better-effect.dev/api/lint/BetterEffectLintPlugin
 */
export interface BetterEffectLintPlugin {
  readonly meta: {
    readonly name: '@better-effect/lint';
    readonly version: string;
  };
  readonly rules: Readonly<Record<RuleName, RuleModule>>;
  readonly configs: {
    readonly recommended: readonly BetterEffectConfigEntry[];
    readonly 'recommended-type-checked': readonly BetterEffectConfigEntry[];
    readonly strict: readonly BetterEffectConfigEntry[];
    readonly 'strict-type-checked': readonly BetterEffectConfigEntry[];
    readonly 'migrate-from-effect': readonly BetterEffectConfigEntry[];
    readonly adopt: readonly BetterEffectConfigEntry[];
  };
}

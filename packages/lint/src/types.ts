// Public type vocabulary of @better-effect/lint (contract: docs/architecture/specs/api-sources/lint.d.ts).
// Type-only: nothing in this file exists at runtime.
import type { RuleFix, RuleNeeds } from './catalogue.ts';
import type { RuleLevel } from './presets.ts';

export type { RuleNeeds };

/** Every rule name registered by the plugin, without the plugin namespace; kept equal to the keys of `rules`. */
export type RuleName =
  | 'no-unsafe-transient'
  | 'core-mcwa-only'
  | 'explicit-return-type'
  | 'explicit-scope-exit'
  | 'forward-signal'
  | 'loop-checks-signal'
  | 'max-wrapper-depth'
  | 'migrate-cache'
  | 'migrate-combinators'
  | 'migrate-concurrency'
  | 'migrate-error-handling'
  | 'migrate-gen'
  | 'migrate-imports'
  | 'migrate-logging'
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
  | 'no-detached-work'
  | 'no-duration-string'
  | 'no-dynamic-span-name'
  | 'no-effect-data-shape'
  | 'no-effect-import'
  | 'no-escaping-lease-value'
  | 'no-fail-without-return'
  | 'no-floating-op'
  | 'no-floating-spawn'
  | 'no-generator-ops'
  | 'no-generic-error'
  | 'no-handle-in-op-body'
  | 'no-ignored-outcome'
  | 'no-instanceof-failure'
  | 'no-instant-network-retry'
  | 'no-leaked-secret'
  | 'no-leaky-failure-body'
  | 'no-manual-release'
  | 'no-nested-run'
  | 'no-nonexhaustive-switch'
  | 'no-orphan-promise'
  | 'no-pipe-chains'
  | 'no-platform-duplicate'
  | 'no-promise-all-in-op'
  | 'no-raw-throwing-call'
  | 'no-renamed-api'
  | 'no-result-in-factory'
  | 'no-retry-if'
  | 'no-runtime-sniffing'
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
  | 'no-unannotated-factory'
  | 'no-unbounded-capacity'
  | 'no-unbounded-repeat'
  | 'no-underscore-tag'
  | 'no-unfiltered-retry'
  | 'no-unlisted-secret'
  | 'no-unmapped-failure'
  | 'no-unused-deps'
  | 'no-use-in-stream-callback'
  | 'race-semantics'
  | 'require-abandon-after'
  | 'require-using'
  | 'suggest-extract'
  | 'no-duplicate-error-name'
  | 'unwrap-at-edges';

/** Namespaced rule id as written in a flat config: `@better-effect/<name>`. */
export type QualifiedRuleName = `@better-effect/${RuleName}`;

/** Level of a rule in a config. */
export type Severity = RuleLevel;

/** One row of the rule catalogue as the docs "Tooling" page reads it. */
export interface RuleMeta {
  readonly id: RuleName;
  /** 1 = recommended set, 2 = proposed addition. */
  readonly tier: 1 | 2;
  /** Level used when the rule is enabled by a preset that includes it. */
  readonly severity: Exclude<Severity, 'off'>;
  readonly needs: RuleNeeds;
  readonly fix: RuleFix;
  /** Spec rules and decisions that justify the rule. */
  readonly cites: readonly string[];
  /** What to type to fix a finding, written for an agent; required and non-empty for every rule. */
  readonly fixMessage: string;
  /** Set when the rule is held only by the migrate-from-effect preset. */
  readonly only?: 'migrate-from-effect';
}

/**
 * Per-rule options; rules not listed take no options. Only rules the plugin registers appear: the contract's
 * entries for `no-dropped-signal`, `no-undisposed-handle` and `no-conflicting-dep-names` wait for those rules.
 */
export interface RuleOptions {
  'airlock-at-edges': {
    /** Border folders, as directory paths from the project root; `*` stands for one segment. */
    readonly borderDirs?: readonly string[];
    /** Further directories (such as the kernel package) whose files may call `airlock`. Default none. */
    readonly allowDirs?: readonly string[];
    /** Project modules that export core's `airlock`, for relative imports of it. */
    readonly airlockModules?: readonly string[];
  };
  'no-suspicious-duration': {
    /** Smallest literal (ms) accepted without a separator-style hint. Default 50; 0 is always accepted. */
    readonly minMs?: number;
  };
  'no-ambient-clock': {
    /** Which ambient sources to flag inside an op body. Default all four. */
    readonly sources?: readonly ('Date.now' | 'new Date' | 'setTimeout' | 'Math.random')[];
  };
  'no-handle-in-op-body': {
    /** Names that must not be created inside an op body. */
    readonly names?: readonly string[];
  };
  'no-unbounded-capacity': {
    /** Also flag `concurrency: 'unbounded'` and `Infinity`. Default false. */
    readonly flagConcurrency?: boolean;
  };
  'no-leaked-secret': {
    /** Globs of files where `reveal(...)` is allowed. Default none. */
    readonly allowRevealIn?: readonly string[];
    /** Extra sink names where a revealed value must never appear. */
    readonly sinks?: readonly string[];
  };
  'no-leaky-failure-body': {
    /** Failure field names that must not be sent by the numeric-status shorthand. */
    readonly sensitiveFields?: readonly string[];
  };
  'explicit-scope-exit': {
    /** Value the fix writes when a `scope` call states no `onExit`. Default "abort". */
    readonly fixWith?: 'abort' | 'join';
  };
  'no-instant-network-retry': {
    /** Extra callee names treated as network calls. */
    readonly networkCallees?: readonly string[];
  };
  'no-duplicate-error-name': {
    /** Treat a tag as unique per package (default) or per whole workspace. */
    readonly scope?: 'package' | 'workspace';
  };
  'unwrap-at-edges': {
    readonly edgeDirs?: readonly string[];
    readonly anywhere?: boolean;
    readonly borderDirs?: readonly string[];
    readonly allowDirs?: readonly string[];
    readonly unwrapModules?: readonly string[];
  };
  'no-unused-deps': {
    /** Dep names that may be declared without being read. Default none. */
    readonly allow?: readonly string[];
  };
}

/** A rule as a host loads it: structural, so any ESLint-compatible host accepts it. */
export interface RuleModule {
  readonly meta: {
    readonly type: 'problem' | 'suggestion';
    readonly docs: { readonly description: string; readonly url: string };
    readonly fixable?: 'code';
    readonly hasSuggestions?: boolean;
    readonly schema: readonly object[];
    readonly messages: { readonly [messageId: string]: string };
  };
  readonly create: (context: unknown) => {
    readonly [selector: string]: (node: never) => void;
  };
}

/** One entry of a flat config array, reduced to what the presets use. */
export interface BetterEffectConfigEntry {
  readonly name?: string;
  readonly files?: readonly string[];
  readonly plugins?: { readonly [namespace: string]: BetterEffectLintPlugin };
  readonly rules?: {
    readonly [qualified: string]: Severity | readonly [Severity, ...unknown[]];
  };
}

/** The shape of the default export of `@better-effect/lint`. */
export interface BetterEffectLintPlugin {
  readonly meta: {
    readonly name: '@better-effect/lint';
    readonly version: string;
  };
  readonly rules: { readonly [K in RuleName]: RuleModule };
  readonly configs: {
    readonly recommended: readonly BetterEffectConfigEntry[];
    readonly all: readonly BetterEffectConfigEntry[];
    readonly strict: readonly BetterEffectConfigEntry[];
    readonly 'migrate-from-effect': readonly BetterEffectConfigEntry[];
  };
}

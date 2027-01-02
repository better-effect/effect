// @better-effect/lint: type surface of the optional lint plugin (ESLint flat config host).
// Erasable syntax only. No dependency on eslint or typescript-eslint types: the plugin object is
// described structurally, so the file type-checks on its own. The real package re-exports
// the same names from its entry point.
// Spec: phase2/api/lint.md. Decisions: D-37 (rule set), D-21 (milliseconds only), CC-10 (tooling is optional).
// Propagation pass, 29 Nov 2026 evening: + `explicit-scope-exit` (error, DL-28) and `no-instant-network-retry`
// (warning, DL-33); 33 rule ids. The full rule plan after DL-12 is phase3/lint-and-tooling-plan.md.
// Pass 4, 30 Nov 2026: + `name-your-ops` (error, DL-50), `unwrap-at-edges` (error, DL-62), `no-conflicting-dep-names`
// (error, whole program, DL-47), `no-underscore-tag` (error, DL-58), `no-unused-deps` (warning, G8 EA-07),
// `no-unsafe-transient` (error, DL-54) and `race-semantics` (warning, `migrate-from-effect` preset only, DL-59);
// 40 rule ids. Every rule carries a fix message (DL-49). `explicit-concurrency` was a proposal and is dropped (DL-59).
// The names are the ones of the lint plan; whether rule ids follow the voice names or `no-…` is open (Q-P3-04).

/** Every rule id, without the plugin namespace. In a config they appear as `@better-effect/<id>`. */
export type RuleName =
  | "no-floating-op"
  | "forward-signal"
  | "no-nonexhaustive-switch"
  | "no-duplicate-error-name"
  | "no-suspicious-duration"
  | "no-fail-without-return"
  | "no-throw-in-op"
  | "no-nested-run"
  | "no-instanceof-failure"
  | "no-name-class-mismatch"
  | "no-tag-on-data"
  | "no-ignored-outcome"
  | "no-swallowed-abort"
  | "no-promise-all-of-ops"
  | "no-ambient-clock"
  | "no-undisposed-handle"
  | "explicit-scope-exit"
  | "no-escaping-lease-value"
  | "no-unannotated-factory"
  | "no-result-in-factory"
  | "no-handle-in-op-body"
  | "no-retry-if"
  | "no-unfiltered-retry"
  | "no-unbounded-repeat"
  | "no-instant-network-retry"
  | "no-unbounded-capacity"
  | "no-use-in-stream-callback"
  | "no-throwing-parse"
  | "no-leaked-secret"
  | "no-unlisted-secret"
  | "no-dynamic-span-name"
  | "no-race-with-sleep"
  | "no-unmapped-failure"
  | "no-leaky-failure-body"
  | "name-your-ops"
  | "unwrap-at-edges"
  | "no-conflicting-dep-names"
  | "no-underscore-tag"
  | "no-unused-deps"
  | "no-unsafe-transient"
  | "race-semantics";

/** Namespaced id as written in a flat config: `@better-effect/no-floating-op`. */
export type QualifiedRuleName = `@better-effect/${RuleName}`;

export type Severity = "error" | "warn" | "off";

/** How the rule needs the program. `syntax` rules run on any host; `syntax-subset` rules run without types at reduced precision (names resolved by import only); `types` rules need the TypeScript program. */
export type RuleNeeds = "syntax" | "syntax-subset" | "types";

/** What a fix does. `fix` is applied by `--fix`; `suggestion` is offered in the editor only; `none` has no fix. */
export type FixKind = "fix" | "suggestion" | "none";

/** One row of the rule catalogue (also published as `rules-catalogue.json` for the docs "Tooling" page). */
export interface RuleMeta {
  readonly id: RuleName;
  /** 1 = recommended set of D-37, 2 = proposed addition (⚑ Q-API-lint-02). */
  readonly tier: 1 | 2;
  /**
   * Level of the rule in `configs.recommended` and `configs["recommended-type-checked"]`. It is an
   * error in `strict`, `strict-type-checked` and `migrate-from-effect`, and a warning in `adopt`.
   */
  readonly severity: Exclude<Severity, "off">;
  readonly needs: RuleNeeds;
  readonly fix: FixKind;
  /** Spec rules and decisions that justify the rule, e.g. ["S-core-03", "D-37"]. */
  readonly cites: readonly string[];
  /**
   * What to do about a finding, written for an agent: one or more sentences that say what to type.
   * Required and non-empty for every rule (DL-49). It is printed after "Fix:" in every message of the
   * rule; the repository's own check `be/fix-message-missing` fails CI for a rule without one.
   */
  readonly fixMessage: string;
  /**
   * Presets other than tier that hold the rule. `"migrate-from-effect"`: on only in code that came
   * from Effect (the preset `configs["migrate-from-effect"]`), in no other preset.
   */
  readonly only?: "migrate-from-effect";
}

/**
 * Named defaults of the pre-flight command `better-effect check` that concern lint output (DL-49, CC-15).
 * `agentBatchSize`: how many findings `better-effect check --agent` prints per batch (10), before
 * the line that says how many are left. The polish loop fixes a batch, commits and takes the next.
 * The command itself is specified in codemod.md (the `@better-effect/cli` engine); the constant lives
 * here because the catalogue and the sort order of findings do.
 */
export declare const CHECK_DEFAULTS: {
  readonly agentBatchSize: 10;
};

/** Per-rule options. Rules not listed take no options. */
export interface RuleOptions {
  "forward-signal": {
    /** Extra callee names that accept a `signal` option, besides the built-in list (fetch, node:fs/promises, execFile, timers/promises). */
    readonly signalAware?: readonly string[];
    /** Also flag `run(op, deps)` without a context at the program edge (BP-10 of core). Default true. */
    readonly flagEdgeRun?: boolean;
  };
  "no-suspicious-duration": {
    /** Smallest literal (ms) that is accepted without a separator-style hint. Default 50; 0 is always accepted. */
    readonly minimum?: number;
  };
  "no-ambient-clock": {
    /** Which ambient sources to flag inside an op body. Default all. */
    readonly sources?: readonly ("Date.now" | "new Date" | "setTimeout" | "setInterval" | "Math.random" | "crypto.randomUUID" | "crypto.getRandomValues")[];
  };
  "no-undisposed-handle": {
    /** Extra factories whose result must be bound with `using` or `await using`. Name -> which keyword. */
    readonly handles?: { readonly [factory: string]: "using" | "await using" };
  };
  "no-handle-in-op-body": {
    /** Names that must not be created inside an op body. Default memo, batch, lazy, keyed, wire. */
    readonly names?: readonly string[];
  };
  "no-unbounded-capacity": {
    /** Also flag `concurrency: 'unbounded'` and `Infinity`. Default false. */
    readonly flagConcurrency?: boolean;
  };
  "no-leaked-secret": {
    /** Globs of files where `reveal(...)` is allowed (the boundary modules). Default none. */
    readonly allowRevealIn?: readonly string[];
    /** Extra sink names (logger methods) where a revealed value must never appear. */
    readonly sinks?: readonly string[];
  };
  "no-leaky-failure-body": {
    /** Failure field names that must not be sent by the numeric-status shorthand. Default cause, stack, sql, query, token, secret, password. */
    readonly sensitiveFields?: readonly string[];
  };
  "explicit-scope-exit": {
    /** Value the `--fix` writes when a `scope` call states no `onExit`. Default "abort", the library default (DL-28), so the fix never changes behaviour. */
    readonly fixWith?: "abort" | "join";
  };
  "no-instant-network-retry": {
    /** Extra callee names treated as network calls, besides the built-in list (fetch, an `airlock` whose callback calls fetch, node:http, node:https, node:net, node:dgram, undici). */
    readonly networkCallees?: readonly string[];
  };
  "no-duplicate-error-name": {
    /** Treat a tag as unique per package (default) or per whole workspace. */
    readonly scope?: "package" | "workspace";
  };
  "unwrap-at-edges": {
    /** Globs of files that are edges even though they hold op bodies (default none): the airlock modules of inbound recipes. */
    readonly edgeFiles?: readonly string[];
  };
  "no-conflicting-dep-names": {
    /** Compare dep names per package (default) or over the whole workspace. */
    readonly scope?: "package" | "workspace";
  };
  "no-unused-deps": {
    /** Dep names that may be declared without being read (default none), for example a dep kept for a subclass. */
    readonly allow?: readonly string[];
  };
}

/** A rule as the host loads it: structural, so any ESLint-compatible host (ESLint 9/10, oxlint JS plugins) accepts it. */
export interface RuleModule {
  readonly meta: {
    readonly type: "problem" | "suggestion";
    readonly docs: { readonly description: string; readonly url: string };
    readonly fixable?: "code";
    readonly hasSuggestions?: boolean;
    readonly schema: readonly object[];
    readonly messages: { readonly [messageId: string]: string };
  };
  readonly create: (context: unknown) => { readonly [selector: string]: (node: never) => void };
}

/** One entry of a flat config array, reduced to what the plugin's presets use. */
export interface FlatConfigEntry {
  readonly name?: string;
  readonly files?: readonly string[];
  readonly plugins?: { readonly [namespace: string]: BetterEffectLintPlugin };
  readonly rules?: { readonly [qualified: string]: Severity | readonly [Severity, ...unknown[]] };
}

/** The default export of `@better-effect/lint`. */
export interface BetterEffectLintPlugin {
  readonly meta: { readonly name: "@better-effect/lint"; readonly version: string };
  readonly rules: { readonly [K in RuleName]: RuleModule };
  readonly configs: {
    /** Tier 1 rules (D-37) at their default severity. */
    readonly recommended: readonly FlatConfigEntry[];
    /** `recommended` plus the rules that need type information. */
    readonly "recommended-type-checked": readonly FlatConfigEntry[];
    /** Tier 1 and tier 2 rules, with every warning raised to error (for CI). */
    readonly strict: readonly FlatConfigEntry[];
    /** `strict` plus the rules that need type information. */
    readonly "strict-type-checked": readonly FlatConfigEntry[];
    /**
     * For code that came from Effect: the one preset with the rules marked `only: "migrate-from-effect"`
     * (today `race-semantics`). "Done" for a migration is zero findings under this preset (DL-56).
     */
    readonly "migrate-from-effect": readonly FlatConfigEntry[];
    /** The rules of `strict`, each a warning, for code that adopts the plugin step by step. */
    readonly adopt: readonly FlatConfigEntry[];
  };
}

declare const plugin: BetterEffectLintPlugin;
export default plugin;

/** The catalogue, in documentation order. */
export declare const catalogue: readonly RuleMeta[];

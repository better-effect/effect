export type PresetName =
  | 'recommended'
  | 'recommended-type-checked'
  | 'strict'
  | 'strict-type-checked'
  | 'migrate-from-effect'
  | 'adopt';

export type RuleKind = 'migrate' | 'enforce' | 'borrowed';

/**
 * What a rule reads to do its check: syntax only, a syntax subset, or types.
 * @see https://better-effect.dev/api/lint/RuleNeeds
 */
export type RuleNeeds = 'syntax' | 'syntax-subset' | 'types';

export type RuleFix = 'fix' | 'suggestion' | 'none';

export type RuleEngine = 'L1' | 'L2' | 'L1+L3' | 'L3' | 'l1' | 'l2' | 'l1+l3' | 'l3';

export interface CatalogueMessage {
  readonly what: string;
  readonly fix: string;
}

export type LintHost = 'eslint' | 'oxlint';

/**
 * A TypeScript compiler flag that decides if a rule applies.
 * @see https://better-effect.dev/api/lint/CompilerFlag
 */
export type CompilerFlag = 'isolatedDeclarations' | 'strictNullChecks';

/**
 * The value that a rule needs for one compiler flag.
 * @see https://better-effect.dev/api/lint/CompilerFlagNeed
 */
export interface CompilerFlagNeed {
  readonly flag: CompilerFlag;
  readonly value: boolean;
}

/**
 * One rule in the catalogue, with its presets, hosts, severity and messages.
 * @see https://better-effect.dev/api/lint/CatalogueRow
 */
export interface CatalogueRow {
  readonly id: string;
  readonly kind: RuleKind;
  readonly goal: string;
  readonly severity: 'error' | 'warn';
  readonly needs: RuleNeeds;
  readonly fix: RuleFix;
  readonly engine: RuleEngine;
  readonly presets: readonly PresetName[];
  readonly host: readonly LintHost[];
  readonly requires?: readonly CompilerFlagNeed[];
  readonly messages: Readonly<Record<string, CatalogueMessage>>;
  readonly status: 'built' | 'backlog';
  readonly renamedFrom?: string;
  readonly docRow: string;
}

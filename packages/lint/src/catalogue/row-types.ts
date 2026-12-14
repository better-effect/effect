export type PresetName =
  | 'recommended'
  | 'recommended-type-checked'
  | 'strict'
  | 'strict-type-checked'
  | 'migrate-from-effect'
  | 'adopt';

export type RuleKind = 'migrate' | 'enforce' | 'borrowed';

export type RuleNeeds = 'syntax' | 'syntax-subset' | 'types';

export type RuleFix = 'fix' | 'suggestion' | 'none';

export type RuleEngine = 'L1' | 'L2' | 'L1+L3' | 'L3';

export interface CatalogueMessage {
  readonly what: string;
  readonly fix: string;
}

export type LintHost = 'eslint' | 'oxlint';

export type CompilerFlag = 'isolatedDeclarations' | 'strictNullChecks';

export interface CompilerFlagNeed {
  readonly flag: CompilerFlag;
  readonly value: boolean;
}

export type InternalGate = 'root' | 'changed';

export type InternalLevel = 'error' | 'warn' | 'off';

export interface InternalSetting {
  readonly gate: InternalGate;
  readonly level: InternalLevel;
  readonly options?: readonly unknown[];
  readonly files?: readonly string[];
  readonly hosts?: readonly LintHost[];
  readonly reason?: string;
}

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
  readonly internal: readonly InternalSetting[];
  readonly requires?: readonly CompilerFlagNeed[];
  readonly messages: Readonly<Record<string, CatalogueMessage>>;
  readonly status: 'built' | 'backlog';
  readonly renamedFrom?: string;
  readonly docRow: string;
}

export type PresetSource =
  | 'typescript-eslint/strict-type-checked'
  | 'typescript-eslint/eslint-recommended';

export interface BorrowedRow {
  readonly id: string;
  readonly host: readonly LintHost[];
  readonly internal: readonly InternalSetting[];
  readonly ids?: Readonly<Partial<Record<LintHost, string>>>;
  readonly enabledBy?: PresetSource;
}

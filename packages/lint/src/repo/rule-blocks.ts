import type { RuleEntry } from '../presets.ts';

export type LintHost = 'eslint' | 'rslint' | 'oxlint';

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
  readonly hosts?: readonly string[];
  readonly reason?: string;
}

export interface RuleRow {
  readonly id: string;
  readonly host: readonly string[];
  readonly internal: readonly InternalSetting[];
  readonly requires?: readonly CompilerFlagNeed[];
  readonly ids?: Readonly<Partial<Record<LintHost, string>>>;
}

export interface HostBlock {
  readonly files?: readonly string[];
  readonly rules: Readonly<Record<string, RuleEntry>>;
}

export function buildHostBlocks(
  host: LintHost,
  rows: readonly RuleRow[],
  borrowedRows: readonly RuleRow[],
  gate: InternalGate,
): readonly HostBlock[] {
  throw notImplemented(host, rows, borrowedRows, gate);
}

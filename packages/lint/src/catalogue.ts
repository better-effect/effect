import { ALL_ROWS } from './catalogue/generated.ts';
import type { Scope } from './catalogue/scopes.ts';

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
  readonly files?: Scope;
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

export interface Finding {
  readonly severity: 'error' | 'warn';
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly col: number;
  readonly what: string;
  readonly fix: string;
  readonly autofix: boolean;
}

export const CATALOGUE: readonly CatalogueRow[] = ALL_ROWS;

export const AUTOFIX_SUFFIX = ' | autofix: better-effect check --fix';

export function rowOf(id: string): CatalogueRow | undefined {
  return CATALOGUE.find((row) => row.id === id);
}

export function messagesOf(id: string): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const [messageId, message] of Object.entries(rowOf(id)?.messages ?? {})) {
    texts[messageId] = `${message.what}. Fix: ${message.fix}`;
  }
  return texts;
}

export function presetMembers(preset: PresetName): readonly string[] {
  return CATALOGUE.filter(
    (row) => row.status === 'built' && row.kind !== 'borrowed' && row.presets.includes(preset),
  ).map((row) => row.id);
}

export function formatFinding(finding: Finding): string {
  const head = `${finding.severity} ${finding.rule} ${finding.file}:${String(finding.line)}:${String(finding.col)}`;
  return `${head} ${finding.what} | fix: ${finding.fix}${finding.autofix ? AUTOFIX_SUFFIX : ''}`;
}

export const FIX_MESSAGE_MISSING = 'better-effect/fix-message-missing';

export interface FixMessagePlugin {
  readonly rules: Readonly<
    Record<string, { readonly meta?: { readonly messages?: Readonly<Record<string, unknown>> } }>
  >;
}

export interface FixMessageFinding {
  readonly id: typeof FIX_MESSAGE_MISSING;
  readonly rule: string;
  readonly messageID: string;
  readonly message: string;
}

function hasFixPart(text: unknown): boolean {
  if (typeof text !== 'string') return false;
  const at = text.indexOf('Fix:');
  return at >= 0 && /[\p{L}\p{N}]/u.test(text.slice(at + 4));
}

export function checkFixMessages(plugin: FixMessagePlugin): readonly FixMessageFinding[] {
  const found: FixMessageFinding[] = [];
  for (const [rule, definition] of Object.entries(plugin.rules)) {
    for (const [messageID, text] of Object.entries(definition.meta?.messages ?? {})) {
      if (hasFixPart(text)) continue;
      found.push({
        id: FIX_MESSAGE_MISSING,
        rule,
        messageID,
        message: typeof text === 'string' ? text : String(text),
      });
    }
  }
  return found;
}

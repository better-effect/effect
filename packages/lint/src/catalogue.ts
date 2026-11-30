/** Name of a generated preset (flat-config array). */
export type PresetName = 'recommended' | 'strict' | 'migrate-from-effect' | 'typed';

/** Where a rule comes from: our migration rules, our enforcers, or a configured third-party rule. */
export type RuleKind = 'migrate' | 'enforce' | 'borrowed';

/** What a rule needs to run: syntax only, syntax with reduced precision, or a type program. */
export type RuleNeeds = 'syntax' | 'syntax-subset' | 'types';

/** Which fix the rule offers: applied by `--fix`, editor suggestion, or none. */
export type RuleFix = 'fix' | 'suggestion' | 'none';

/** Which engine hosts the rule: Rslint plugin (L1), ESLint with types (L2), or L1 plus a whole-program pass (L3). */
export type RuleEngine = 'L1' | 'L2' | 'L1+L3';

/** One agent-facing message: what is wrong and how to fix it (one sentence each). */
export interface CatalogueMessage {
  readonly what: string;
  readonly fix: string;
}

/** One catalogue row: the single source of a rule's metadata, messages and preset membership. */
export interface CatalogueRow {
  readonly id: string;
  readonly kind: RuleKind;
  readonly goal: string;
  readonly severity: 'error' | 'warn';
  readonly needs: RuleNeeds;
  readonly fix: RuleFix;
  readonly engine: RuleEngine;
  readonly presets: readonly PresetName[];
  readonly messages: Readonly<Record<string, CatalogueMessage>>;
  readonly status: 'built' | 'backlog';
  readonly renamedFrom?: string;
  readonly docRow: string;
}

/** One finding of `be check`, as the one-line formatter receives it. */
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

/** Every rule row (built and backlog). */
export const CATALOGUE: readonly CatalogueRow[] = [];

/** The row of a rule id, or undefined when the catalogue has none. */
export function rowOf(id: string): CatalogueRow | undefined {
  throw new Error(`not implemented: rowOf(${id})`);
}

/** Message texts of a rule keyed by message id, each `<what>. Fix: <fix>`; throws for an id without a row. */
export function messagesOf(id: string): Record<string, string> {
  throw new Error(`not implemented: messagesOf(${id})`);
}

/** Ids of the built rows that belong to a preset, in catalogue order. */
export function presetMembers(preset: PresetName): readonly string[] {
  throw new Error(`not implemented: presetMembers(${preset})`);
}

/** One-line agent-readable finding: `<severity> <rule> <file>:<line>:<col> <what> | fix: <fix>[ | autofix: be check --fix]`. */
export function formatFinding(finding: Finding): string {
  throw new Error(`not implemented: formatFinding(${finding.rule})`);
}

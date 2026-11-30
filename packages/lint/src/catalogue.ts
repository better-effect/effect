import { ALL_ROWS } from './catalogue/rows.ts';

/** Name of a generated preset (flat-config array); `internal` is repository-only and not in the plugin configs. */
export type PresetName = 'recommended' | 'strict' | 'migrate-from-effect' | 'typed' | 'internal';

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

/** One finding of `better-effect check`, as the one-line formatter receives it. */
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
export const CATALOGUE: readonly CatalogueRow[] = ALL_ROWS;

/** Suffix of a finding whose fix `better-effect check --fix` can apply. */
export const AUTOFIX_SUFFIX = ' | autofix: better-effect check --fix';

/** The row of a rule id, or undefined when the catalogue has none. */
export function rowOf(id: string): CatalogueRow | undefined {
  return CATALOGUE.find((row) => row.id === id);
}

/** Message texts of a rule keyed by message id, each `<what>. Fix: <fix>`; throws for an id without a row. */
export function messagesOf(id: string): Record<string, string> {
  const row = rowOf(id);
  if (row === undefined) throw new Error(`catalogue has no row for rule "${id}"`);
  const texts: Record<string, string> = {};
  for (const [messageId, message] of Object.entries(row.messages)) {
    texts[messageId] = `${message.what}. Fix: ${message.fix}`;
  }
  return texts;
}

/** Ids of the built plugin rows (not borrowed ones) that belong to a preset, in catalogue order. */
export function presetMembers(preset: PresetName): readonly string[] {
  return CATALOGUE.filter(
    (row) => row.status === 'built' && row.kind !== 'borrowed' && row.presets.includes(preset),
  ).map((row) => row.id);
}

/** One-line agent-readable finding: `<severity> <rule> <file>:<line>:<col> <what> | fix: <fix>[ | autofix: better-effect check --fix]`. */
export function formatFinding(finding: Finding): string {
  const head = `${finding.severity} ${finding.rule} ${finding.file}:${String(finding.line)}:${String(finding.col)}`;
  return `${head} ${finding.what} | fix: ${finding.fix}${finding.autofix ? AUTOFIX_SUFFIX : ''}`;
}

/** Id of the finding reported for a rule message without a usable "Fix:" part (D-H7-07: no short prefix). */
export const FIX_MESSAGE_MISSING = 'better-effect/fix-message-missing';

/** What `checkFixMessages` accepts: anything with rules that may carry `meta.messages`. */
export interface FixMessagePlugin {
  readonly rules: Readonly<
    Record<string, { readonly meta?: { readonly messages?: Readonly<Record<string, unknown>> } }>
  >;
}

/** One rule message that has no usable "Fix:" part. */
export interface FixMessageFinding {
  readonly id: typeof FIX_MESSAGE_MISSING;
  readonly rule: string;
  readonly messageId: string;
  readonly message: string;
}

/** True when the text has a "Fix:" marker followed by something that contains a letter or digit. */
function hasFixPart(text: unknown): boolean {
  if (typeof text !== 'string') return false;
  const at = text.indexOf('Fix:');
  return at >= 0 && /[\p{L}\p{N}]/u.test(text.slice(at + 4));
}

/** Reports every message of every rule whose text has no non-empty "Fix:" part. */
export function checkFixMessages(plugin: FixMessagePlugin): readonly FixMessageFinding[] {
  const found: FixMessageFinding[] = [];
  for (const [rule, definition] of Object.entries(plugin.rules)) {
    for (const [messageId, text] of Object.entries(definition.meta?.messages ?? {})) {
      if (hasFixPart(text)) continue;
      found.push({
        id: FIX_MESSAGE_MISSING,
        rule,
        messageId,
        message: typeof text === 'string' ? text : String(text),
      });
    }
  }
  return found;
}

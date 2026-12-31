import { ALL_ROWS } from './catalogue/generated.ts';
import type { CatalogueRow, PresetName } from './catalogue/row-types.ts';
import { borrowed } from './presets/borrowed.ts';
import type { BorrowedRule } from './presets/borrowed.ts';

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

/**
 * Finds the catalogue row of a rule by its id.
 * @see https://better-effect.dev/api/lint/rowOf
 */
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

const BORROWED_RULES: readonly BorrowedRule[] = Object.freeze([
  ...borrowed.recommended,
  ...borrowed.typed,
  ...borrowed.unicorn,
]);

const BORROWED_NOTES: ReadonlyMap<string, string> = new Map(
  BORROWED_RULES.map((rule) => [rule.id, rule.note]),
);

export function formatFinding(finding: Finding): string {
  const { severity, rule, file, line, col } = finding;
  const head = `${severity} ${rule} ${file}:${String(line)}:${String(col)}`;
  const message = BORROWED_NOTES.get(rule) ?? `${finding.what} | fix: ${finding.fix}`;
  return `${head} ${message}${finding.autofix ? AUTOFIX_SUFFIX : ''}`;
}

/**
 * The id of the finding for a rule message that does not say how to fix the problem.
 * @see https://better-effect.dev/api/lint/FIX_MESSAGE_MISSING
 */
export const FIX_MESSAGE_MISSING = 'better-effect/fix-message-missing';

/**
 * The part of a lint plugin that `checkFixMessages` reads.
 * @see https://better-effect.dev/api/lint/FixMessagePlugin
 */
export interface FixMessagePlugin {
  readonly rules: Readonly<
    Record<string, { readonly meta?: { readonly messages?: Readonly<Record<string, unknown>> } }>
  >;
}

/**
 * One rule message that has no fix part.
 * @see https://better-effect.dev/api/lint/FixMessageFinding
 */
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

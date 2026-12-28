import { NamedError, panic } from '@better-effect/kernel';
import { compatMarker } from './table.ts';
import type { CompatPiece } from './table.ts';

export class CompatGenerateError extends NamedError('CompatGenerateError')<{
  readonly message: string;
}> {}

export interface CompatGenerateInput {
  readonly rows: readonly CompatPiece[];
  readonly handWrittenIds: readonly string[];
  readonly markerIds: readonly string[];
}

export interface CompatOutput {
  readonly generated: string;
  readonly guideBlock: string;
}

export interface CompatPieceTexts {
  readonly ruleName: string;
  readonly row: string;
  readonly marker: string;
  readonly docSection: string;
}

const renderText = (value: string): string =>
  `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n')}'`;

const messageParts = (row: CompatPiece): readonly [what: string, fix: string] => {
  const at = row.message.indexOf('; ');
  if (at < 0) {
    return panic(
      new CompatGenerateError({
        message: `the message of the compat piece \`${row.id}\` has no \`; \` between its two parts`,
      }),
    );
  }
  const what = row.message.slice(0, at).replace(/\.$/u, '');
  const fix = row.message
    .slice(at + 2)
    .replace(/\bit\b/gu, `\`${row.written}\``)
    .replace(/\.$/u, '');
  return [what, fix];
};

export function renderPiece(
  row: Pick<CompatPiece, 'id' | 'ruleId' | 'message' | 'written' | 'decisions'>,
): CompatPieceTexts {
  const [what, fix] = messageParts(row);
  const decisions = row.decisions.join(', ');
  const ruleName = `  | ${renderText(row.ruleId)}`;
  const marker = `  ${renderText(row.ruleId)}: ${renderText(compatMarker(row.id) ?? '')},`;
  const rowText = `  Object.freeze({ ...SHARED, id: ${renderText(row.ruleId)}, messages: Object.freeze({ compat: Object.freeze({ what: ${renderText(what)}, fix: ${renderText(fix)} }) }) }),`;
  const docSection = `### rule-${row.ruleId}\n${what} (${decisions}). Severity: warn. Fix: ${fix}.\n`;
  return { ruleName, row: rowText, marker, docSection };
}

export function renderShared(): string {
  return [
    'const SHARED = Object.freeze({',
    "  kind: 'enforce',",
    "  goal: 'A kept Effect behaviour is reported until it is removed (DL-236)',",
    "  severity: 'warn',",
    "  needs: 'syntax',",
    "  fix: 'none',",
    "  engine: 'L1',",
    "  presets: Object.freeze(['migrate-from-effect']),",
    "  host: Object.freeze(['oxlint']),",
    "  status: 'built',",
    "  docRow: 'compat table (DL-236)',",
    '} as const);',
  ].join('\n');
}

export function generateCompat(input: CompatGenerateInput): CompatOutput {
  const rows = input.rows;
  const handWrittenIds = input.handWrittenIds;
  const markerIds = input.markerIds;
  const snapshots = rows.map((row) => ({
    id: row.id,
    ruleId: row.ruleId,
    message: row.message,
    written: row.written,
    decisions: row.decisions,
  }));
  const ids = new Set(snapshots.map(({ id }) => id));
  for (const id of markerIds) {
    if (!ids.has(id)) {
      return panic(
        new CompatGenerateError({
          message: `the marker id \`${id}\` names no row of the compat table`,
        }),
      );
    }
  }
  const texts = snapshots.map(({ id, ruleId, message, written, decisions }) => {
    if (handWrittenIds.includes(ruleId)) {
      return panic(
        new CompatGenerateError({
          message: `the rule id \`${ruleId}\` of the compat piece \`${id}\` is the id of a hand-written rule`,
        }),
      );
    }
    return renderPiece({ id, ruleId, message, written, decisions });
  });
  const generated = [
    "import type { CatalogueRow } from '../catalogue/row-types.ts';",
    '',
    '/**',
    ' * The name of a rule that reports a kept Effect behaviour.',
    ' * @see https://better-effect.dev/api/lint/CompatRuleName',
    ' */',
    'export type CompatRuleName =',
    ...texts.map(({ ruleName }) => ruleName),
    ';',
    '',
    renderShared(),
    '',
    'export const COMPAT_ROWS: readonly CatalogueRow[] = Object.freeze([',
    ...texts.map(({ row }) => row),
    ']);',
    '',
    'export const COMPAT_RULE_MARKERS: Readonly<Record<CompatRuleName, string>> = Object.freeze({',
    ...texts.map(({ marker }) => marker),
    '});',
    '',
  ].join('\n');
  return {
    generated,
    guideBlock: `${texts.map(({ docSection }) => docSection).join('')}`,
  };
}

export function markerIDsIn(source: string): readonly string[] {
  const found: { readonly at: number; readonly id: string }[] = [];
  const pattern = /compatMarker\(\s*(['"])([a-z0-9-]+)\1\s*\)|\(compat:\s*([a-z0-9-]+)\)/gu;
  for (const match of source.matchAll(pattern)) {
    const id = match[2] ?? match[3];
    if (id !== undefined && match.index !== undefined) found.push({ at: match.index, id });
  }
  return found.toSorted((left, right) => left.at - right.at).map(({ id }) => id);
}

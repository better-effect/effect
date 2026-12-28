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

type PieceFields = Pick<CompatPiece, 'id' | 'ruleId' | 'written' | 'message' | 'decisions'>;

const fail = (message: string): never => panic(new CompatGenerateError({ message }));

const fieldsOf = (row: CompatPiece): PieceFields => ({
  id: row.id,
  ruleId: row.ruleId,
  written: row.written,
  message: row.message,
  decisions: row.decisions,
});

const messageParts = (fields: PieceFields): { readonly what: string; readonly fix: string } => {
  const at = fields.message.indexOf('; ');
  if (at < 0) {
    return fail(
      `the message of the compat piece \`${fields.id}\` has no \`; \` between its two parts`,
    );
  }
  const fix = fields.message
    .slice(at + 2)
    .replace(/\.$/u, '')
    .replace(/\bit\b/u, () => `\`${fields.written}\``);
  return { what: fields.message.slice(0, at), fix };
};

const textsOf = (fields: PieceFields): CompatPieceTexts => {
  const { what, fix } = messageParts(fields);
  const { id, ruleId } = fields;
  const messages = `Object.freeze({ compat: Object.freeze({ what: ${JSON.stringify(what)}, fix: ${JSON.stringify(fix)} }) })`;
  const decisions = [...fields.decisions].join(', ');
  return Object.freeze({
    ruleName: `| '${ruleId}'`,
    row: `  Object.freeze({ ...SHARED, id: '${ruleId}', messages: ${messages} }),`,
    marker: `  '${ruleId}': '${compatMarker(id) ?? ''}',`,
    docSection: `### rule-${ruleId}\n\n${what} (${decisions}). Severity: warn. Fix: ${fix}.`,
  });
};

export const renderPiece: (row: CompatPiece) => CompatPieceTexts = (row) => textsOf(fieldsOf(row));

export const renderShared: () => string = () =>
  [
    "const SHARED: Readonly<Omit<CatalogueRow, 'id' | 'messages'>> = Object.freeze({",
    "  kind: 'enforce',",
    "  goal: 'A kept Effect behaviour is reported until it is removed (DL-236)',",
    "  severity: 'warn',",
    "  needs: 'syntax',",
    "  fix: 'none',",
    "  engine: 'L1',",
    "  presets: Object.freeze<CatalogueRow['presets']>(['migrate-from-effect']),",
    "  host: Object.freeze<CatalogueRow['host']>(['oxlint']),",
    "  status: 'built',",
    "  docRow: 'compat table (DL-236)',",
    '});',
  ].join('\n');

const moduleText = (ruleIds: readonly string[], texts: readonly CompatPieceTexts[]): string =>
  [
    "import type { CatalogueRow } from '../catalogue/row-types.ts';",
    '',
    '/**',
    ' * The name of a rule that reports a kept Effect behaviour.',
    ' * @see https://better-effect.dev/api/lint/CompatRuleName',
    ' */',
    'export type CompatRuleName =',
    `${texts.map((entry) => `  ${entry.ruleName}`).join('\n')};`,
    '',
    renderShared(),
    '',
    'export const COMPAT_ROWS: readonly CatalogueRow[] = Object.freeze([',
    ...texts.map((entry) => entry.row),
    ']);',
    '',
    `export const COMPAT_RULE_MARKERS: Readonly<Record<CompatRuleName, string>> = Object.freeze({`,
    ...ruleIds.map((_, index) => texts[index]?.marker ?? ''),
    '});',
    '',
  ].join('\n');

export const generateCompat: (input: CompatGenerateInput) => CompatOutput = (input) => {
  const rows = [...input.rows].map(fieldsOf);
  const handWritten = new Set(input.handWrittenIds);
  const markerIds = [...input.markerIds];
  const pieceIds = new Set(rows.map((row) => row.id));
  const unknown = markerIds.find((id) => !pieceIds.has(id));
  if (unknown !== undefined) {
    return fail(`the marker id \`${unknown}\` names no row of the compat table`);
  }
  const clash = rows.find((row) => handWritten.has(row.ruleId));
  if (clash !== undefined) {
    return fail(
      `the rule id \`${clash.ruleId}\` of the compat piece \`${clash.id}\` is the id of a hand-written rule`,
    );
  }
  const texts = rows.map(textsOf);
  const ruleIds = rows.map((row) => row.ruleId);
  return Object.freeze({
    generated: moduleText(ruleIds, texts),
    guideBlock: `${texts.map((entry) => entry.docSection).join('\n\n')}\n`,
  });
};

export const markerIDsIn: (source: string) => readonly string[] = (source) => {
  const code = source.replaceAll(
    /\/\/.*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g,
    (token) => (token.startsWith('//') || token.startsWith('/*') ? ' ' : token),
  );
  const found = code.matchAll(
    /compatMarker\(\s*(['"])([a-z0-9-]+)\1\s*\)|\(compat: ([a-z0-9-]+)\)/g,
  );
  return Object.freeze([...found].map((match) => match[2] ?? match[3] ?? ''));
};

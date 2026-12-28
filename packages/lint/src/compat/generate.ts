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

const NAME_DOC = [
  '/**',
  ' * The name of a rule that reports a kept Effect behaviour.',
  ' * @see https://better-effect.dev/api/lint/CompatRuleName',
  ' */',
].join('\n');

const SHARED_FIELDS = [
  "  kind: 'enforce',",
  "  goal: 'A kept Effect behaviour is reported until it is removed (DL-236)',",
  "  severity: 'warn',",
  "  needs: 'syntax',",
  "  fix: 'none',",
  "  engine: 'L1',",
  "  presets: Object.freeze(['migrate-from-effect'] as const),",
  "  host: Object.freeze(['oxlint'] as const),",
  "  status: 'built',",
  "  docRow: 'compat table (DL-236)',",
];

function quote(value: string): string {
  return JSON.stringify(value);
}

function splitMessage(row: Pick<CompatPiece, 'id' | 'message' | 'written'>): {
  readonly what: string;
  readonly fix: string;
} {
  const { id, message, written } = row;
  const separator = message.indexOf('; ');
  if (separator < 0) {
    return panic(
      new CompatGenerateError({
        message: `the message of the compat piece \`${id}\` has no \`; \` between its two parts`,
      }),
    );
  }
  const what = message.slice(0, separator);
  const fix = message
    .slice(separator + 2)
    .replace(/\.$/u, '')
    .replace(/\bit\b/u, `\`${written}\``);
  return { what, fix };
}

export const renderPiece = (row: CompatPiece): CompatPieceTexts => {
  const { id, ruleId, written, message, decisions } = row;
  const { what, fix } = splitMessage({ id, message, written });
  const marker = compatMarker(id) ?? '';
  return {
    ruleName: quote(ruleId),
    row: `  Object.freeze({ ...SHARED, id: ${quote(ruleId)}, messages: Object.freeze({ compat: Object.freeze({ what: ${quote(what)}, fix: ${quote(fix)} }) }) }),`,
    marker: `  ${quote(ruleId)}: ${quote(marker)},`,
    docSection: `### rule-${ruleId}\n${what} (${decisions.join(', ')}). Severity: warn. Fix: ${fix}.`,
  };
};

export function renderShared(): string {
  return [
    "const SHARED: Omit<CatalogueRow, 'id' | 'messages'> = Object.freeze({",
    ...SHARED_FIELDS,
    '});',
  ].join('\n');
}

function snapshotRow(row: CompatPiece): CompatPiece {
  const { id, ruleId, written, message, docPage, emitter, reportText, decisions } = row;
  return { id, ruleId, written, message, docPage, emitter, reportText, decisions };
}

export function generateCompat(input: CompatGenerateInput): CompatOutput {
  const { rows: givenRows, handWrittenIds, markerIds } = input;
  const rows = givenRows.map(snapshotRow);
  const byID = new Map(rows.map((row) => [row.id, row]));
  for (const id of markerIds) {
    if (!byID.has(id)) {
      return panic(
        new CompatGenerateError({
          message: `the marker id \`${id}\` names no row of the compat table`,
        }),
      );
    }
  }

  const pieces = rows.map((row) => {
    const { id, ruleId, message } = row;
    if (handWrittenIds.includes(ruleId)) {
      return panic(
        new CompatGenerateError({
          message: `the rule id \`${ruleId}\` of the compat piece \`${id}\` is the id of a hand-written rule`,
        }),
      );
    }
    // Validate before rendering so a failing message never leaves a partial output.
    splitMessage(row);
    return { row, texts: renderPiece(row), message };
  });

  const generated = [
    "import type { CatalogueRow } from '../catalogue/row-types.ts';",
    '',
    NAME_DOC,
    `export type CompatRuleName = ${rows.map((row) => quote(row.ruleId)).join(' | ')};`,
    '',
    renderShared(),
    '',
    'export const COMPAT_ROWS: readonly CatalogueRow[] = Object.freeze([',
    ...pieces.map(({ texts }) => texts.row),
    ']);',
    '',
    'export const COMPAT_RULE_MARKERS: Readonly<Record<CompatRuleName, string>> = Object.freeze({',
    ...pieces.map(({ texts }) => texts.marker),
    '});',
    '',
  ].join('\n');

  return {
    generated,
    guideBlock: pieces.map(({ texts }) => texts.docSection).join('\n\n'),
  };
}

function withoutComments(source: string): string {
  const output = [...source];
  let quoteCharacter = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index] ?? '';
    const next = source[index + 1] ?? '';
    if (lineComment) {
      if (character === '\n') lineComment = false;
      else output[index] = ' ';
      continue;
    }
    if (blockComment) {
      if (character === '*' && next === '/') {
        output[index] = ' ';
        output[index + 1] = ' ';
        index += 1;
        blockComment = false;
      } else if (character !== '\n') {
        output[index] = ' ';
      }
      continue;
    }
    if (quoteCharacter !== '') {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quoteCharacter) quoteCharacter = '';
      continue;
    }
    if (character === '/' && next === '/') {
      output[index] = ' ';
      output[index + 1] = ' ';
      index += 1;
      lineComment = true;
    } else if (character === '/' && next === '*') {
      output[index] = ' ';
      output[index + 1] = ' ';
      index += 1;
      blockComment = true;
    } else if (character === "'" || character === '"' || character === '`') {
      quoteCharacter = character;
    }
  }
  return output.join('');
}

export function markerIDsIn(source: string): readonly string[] {
  const text = withoutComments(source);
  const found: string[] = [];
  const marker = /compatMarker\s*\(\s*(['"])([a-z0-9-]+)\1\s*\)|\(compat:\s*([a-z0-9-]+)\)/gu;
  for (const match of text.matchAll(marker)) {
    const id = match[2] ?? match[3];
    if (id !== undefined) found.push(id);
  }
  return found;
}

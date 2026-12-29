import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { CATALOGUE } from '@better-effect/lint/internal';
import type { CatalogueRow } from '@better-effect/lint';
import { ToolIoError } from '@better-effect/tools-io';
import type { ToolIoError as ToolIoFailure } from '@better-effect/tools-io';

const AUDIT = 'qg-10-audit';
const RULES = 'catalogue-rules';
const INVALID_CODE = 'CATALOGUE_TABLES_INVALID';
const CATALOGUE_SOURCE = 'packages/lint/src/catalogue';

type Answer<A> = SyncResult<A, ToolIoFailure>;

interface AuditRow {
  readonly guarantee: string;
  readonly compiler: string;
  readonly lint: string;
  readonly test: string;
}

interface AuditCandidate {
  readonly text: string;
  readonly line: number;
}

function invalid(file: string, message: string, line?: number): Answer<never> {
  const where = line === undefined ? file : `${file}: line ${line}`;
  return err(new ToolIoError({ message: `${where}: ${message}`, code: INVALID_CODE }));
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function cells(line: string): string[] | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return undefined;
  return trimmed
    .slice(1, -1)
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.trim());
}

function decodeCell(cell: string): string {
  return cell
    .replaceAll('\\|', '|')
    .split('`')
    .map((part, index) => {
      if (index % 2 === 1) return part;
      return part.replaceAll('\\<', '<').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
    })
    .join('`');
}

function matrixSection(
  lines: readonly string[],
  file: string,
): Answer<{ readonly lines: readonly string[]; readonly heading: number }> {
  const heading = lines.findIndex((line) => /^### CC-18(?:\s|$)/u.test(line));
  if (heading === -1) return invalid(file, 'missing CC-18 section', 1);
  const next = lines.findIndex((line, index) => index > heading && /^#{1,3}(?:\s|$)/u.test(line));
  const end = next === -1 ? lines.length : next;
  return ok({ lines: lines.slice(heading + 1, end), heading });
}

function validDivider(cellsOfDivider: readonly string[] | undefined): boolean {
  return cellsOfDivider?.length === 4 && cellsOfDivider.every((cell) => /^:?-+:?$/u.test(cell));
}

function auditHeader(section: readonly string[], file: string, heading: number): Answer<number> {
  const at = section.findIndex((line) => {
    const parsed = cells(line);
    return parsed?.[0] === 'Guarantee' && parsed[1] === 'Compiler';
  });
  if (at === -1) return invalid(file, 'missing CC-18 audit table header', heading + 1);
  const header = cells(section[at] ?? '');
  const divider = cells(section[at + 1] ?? '');
  if (header?.join('|') !== 'Guarantee|Compiler|Lint|Test' || !validDivider(divider)) {
    return invalid(file, 'malformed CC-18 audit table header', heading + at + 2);
  }
  return ok(at);
}

function tableAndLaterPipeLines(
  section: readonly string[],
  heading: number,
  headerAt: number,
): AuditCandidate[] {
  const first = headerAt + 2;
  const blank = section.findIndex((text, index) => index >= first && text.trim() === '');
  const end = blank === -1 ? section.length : blank;
  return section.flatMap((text, index) => {
    const isRow = index >= first && (index < end || text.trim().startsWith('|'));
    return isRow ? [{ text, line: heading + index + 2 }] : [];
  });
}

function rowGoal(row: CatalogueRow): readonly string[] {
  return /\(([^()]*)\)$/u.exec(row.goal)?.[1]?.split(/,\s*/u) ?? [];
}

function resolveReference(reference: string, file: string, line: number): Answer<CatalogueRow> {
  const matches = CATALOGUE.filter(
    (row) => row.status === 'built' && (row.id === reference || row.renamedFrom === reference),
  );
  if (matches.length === 0) return invalid(file, `unknown lint id ${reference}`, line);
  if (matches.length > 1) return invalid(file, `ambiguous lint id ${reference}`, line);
  const row = matches[0];
  if (row === undefined) return invalid(file, `unknown lint id ${reference}`, line);
  return ok(row);
}

function lintRows(text: string, number: number, file: string, line: number): Answer<string> {
  const references = Array.from(text.matchAll(/`([^`]+)`/gu), (entry) => entry[1] ?? '');
  if (references.length === 0) return invalid(file, 'unreadable lint cell', line);
  const selected = new Set<string>();
  for (const reference of references) {
    const row = resolveReference(reference, file, line);
    if (row.kind !== 'ok') return row;
    selected.add(row.value.id);
  }
  const goal = `G${number}`;
  for (const row of CATALOGUE) {
    if (row.status === 'built' && rowGoal(row).includes(goal)) selected.add(row.id);
  }
  return ok(
    CATALOGUE.filter((row) => row.status === 'built' && selected.has(row.id))
      .toSorted((left, right) => compareText(left.id, right.id))
      .map((row) => `\`${row.id}\` (${row.severity})`)
      .join(', '),
  );
}

function parseAuditRow(candidate: AuditCandidate, file: string): Answer<AuditRow> {
  const parsed = cells(candidate.text);
  if (parsed?.length !== 4) return invalid(file, 'malformed QG-10 evidence row', candidate.line);
  const values = parsed.map(decodeCell);
  const guarantee = values[0] ?? '';
  const match = /^QG-10\.([1-7])(?:\s|$)/u.exec(guarantee);
  if (match === null) return invalid(file, `unexpected guarantee ${guarantee}`, candidate.line);
  if (values.slice(1).some((value) => value.trim() === '')) {
    return invalid(file, `empty evidence cell in ${guarantee}`, candidate.line);
  }
  const lint = lintRows(values[2] ?? '', Number(match[1]), file, candidate.line);
  if (lint.kind !== 'ok') return lint;
  return ok({ guarantee, compiler: values[1] ?? '', lint: lint.value, test: values[3] ?? '' });
}

function parseAudit(matrix: string, file: string): Answer<readonly AuditRow[]> {
  const located = matrixSection(matrix.split(/\r?\n/u), file);
  if (located.kind !== 'ok') return located;
  const headerAt = auditHeader(located.value.lines, file, located.value.heading);
  if (headerAt.kind !== 'ok') return headerAt;
  const { lines, heading } = located.value;
  const sourceRows = tableAndLaterPipeLines(lines, heading, headerAt.value);
  const rows: AuditRow[] = [];
  const seen = new Set<string>();
  for (const candidate of sourceRows) {
    const row = parseAuditRow(candidate, file);
    if (row.kind !== 'ok') return row;
    const number = /^QG-10\.([1-7])/u.exec(row.value.guarantee)?.[1];
    const key = number === undefined ? row.value.guarantee : `QG-10.${number}`;
    if (seen.has(key)) return invalid(file, `duplicate evidence row ${key}`, candidate.line);
    rows.push(row.value);
    seen.add(key);
  }
  return finishAudit(rows, seen, file, located.value.heading + headerAt.value + 2);
}

function finishAudit(
  rows: readonly AuditRow[],
  seen: ReadonlySet<string>,
  file: string,
  line: number,
): Answer<readonly AuditRow[]> {
  if (rows.length !== 7) return invalid(file, 'expected exactly seven QG-10 evidence rows', line);
  const ordered = rows.toSorted((left, right) => compareText(left.guarantee, right.guarantee));
  const expected = Array.from({ length: 7 }, (_, index) => `QG-10.${index + 1}`);
  if (expected.some((number) => !seen.has(number)))
    return invalid(file, 'missing QG-10 evidence row', line);
  return ok(ordered);
}

function escaped(text: string): string {
  return text
    .split('`')
    .map((part, index) => {
      const pipes = part.replaceAll('|', '\\|');
      return index % 2 === 1 ? pipes : pipes.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    })
    .join('`');
}

function renderTable(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const contents = [header, ...rows].map((row) => row.map(escaped));
  const widths = header.map((_, column) =>
    Math.max(3, ...contents.map((row) => row[column]?.length ?? 0)),
  );
  const format = (row: readonly string[]) =>
    `| ${row.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join(' | ')} |`;
  const divider = widths.map((width) => '-'.repeat(width));
  return [format(contents[0] ?? []), format(divider), ...contents.slice(1).map(format)].join('\n');
}

function validateMessage(row: CatalogueRow, key: string, what: string, fix: string): Answer<void> {
  for (const [field, value] of [
    ['what', what],
    ['fix', fix],
  ] as const) {
    if (value.trim() === '')
      return invalid(CATALOGUE_SOURCE, `rule ${row.id} message ${key} has empty ${field}`);
    if (/[\r\n]/u.test(value))
      return invalid(
        CATALOGUE_SOURCE,
        `rule ${row.id} message ${key} has a line break in ${field}`,
      );
  }
  return ok(undefined);
}

function messageRows(): Answer<readonly (readonly string[])[]> {
  const result: (readonly string[])[] = [];
  for (const row of CATALOGUE) {
    if (row.status !== 'built') continue;
    const messages = Object.entries(row.messages).toSorted(([left], [right]) =>
      compareText(left, right),
    );
    if (messages.length === 0) return invalid(CATALOGUE_SOURCE, `rule ${row.id} has no messages`);
    for (const [key, message] of messages) {
      const valid = validateMessage(row, key, message.what, message.fix);
      if (valid.kind !== 'ok') return valid;
      result.push([`\`${row.id}\``, `\`${key}\``, row.severity, message.what, message.fix]);
    }
  }
  return ok(result.toSorted(compareMessageRows));
}

function compareMessageRows(left: readonly string[], right: readonly string[]): number {
  const rule = compareText((left[0] ?? '').slice(1, -1), (right[0] ?? '').slice(1, -1));
  if (rule !== 0) return rule;
  return compareText((left[1] ?? '').slice(1, -1), (right[1] ?? '').slice(1, -1));
}

function renderBlocks(matrix: string, file: string): Answer<Readonly<Record<string, string>>> {
  const audit = parseAudit(matrix, file);
  if (audit.kind !== 'ok') return audit;
  const messages = messageRows();
  if (messages.kind !== 'ok') return messages;
  const auditRows = audit.value.map((row) => [row.guarantee, row.compiler, row.lint, row.test]);
  return ok({
    [AUDIT]: `\n\n${renderTable(['Guarantee', 'Compiler', 'Lint', 'Test'], auditRows)}\n\n`,
    [RULES]: `\n\n${renderTable(['Rule', 'Message', 'Severity', 'What', 'Fix'], messages.value)}\n\n`,
  });
}

export { AUDIT, invalid, renderBlocks, RULES };
export type { Answer };

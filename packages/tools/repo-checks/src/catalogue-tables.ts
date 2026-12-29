import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { argv, stderr } from 'node:process';
import { err, NamedError, ok, op, panic, runMain } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { CATALOGUE } from '@better-effect/lint/internal';
import type { CatalogueRow } from '@better-effect/lint';
import { movePath, readText, removePath, ToolIoError, writeFile } from '@better-effect/tools-io';
import type { ToolIoError as ToolIoFailure } from '@better-effect/tools-io';
import { REPOSITORY_ROOT } from './index.ts';

const AUDIT = 'qg-10-audit';
const RULES = 'catalogue-rules';
const COMMAND = 'pnpm nx run tools-repo-checks:catalogue-tables';
const INVALID_CODE = 'CATALOGUE_TABLES_INVALID';

type Answer<A> = SyncResult<A, ToolIoFailure>;

interface LocatedBlock {
  readonly contentStart: number;
  readonly contentEnd: number;
}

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

interface PreparedWrite {
  readonly guide: string;
  readonly matrix: string;
  readonly updated: string;
  readonly stale: readonly string[];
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

function occurrences(text: string, token: string): number[] {
  const found: number[] = [];
  let from = 0;
  while (from < text.length) {
    const at = text.indexOf(token, from);
    if (at === -1) return found;
    found.push(at);
    from = at + token.length;
  }
  return found;
}

function markerNoise(text: string, name: string): boolean {
  return text.split(/\r?\n/u).some((line) => {
    if (!line.includes(`generated:${name}`)) return false;
    return !new RegExp(`^<!-- (?:/)?generated:${name} -->$`, 'u').test(line);
  });
}

function markerLine(text: string, at: number, token: string): boolean {
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = text.indexOf('\n', at);
  const before = text.slice(lineStart, at);
  const after =
    lineEnd === -1 ? text.slice(at + token.length) : text.slice(at + token.length, lineEnd);
  return before === '' && after.trim() === '';
}

function locateBlock(text: string, file: string, name: string): Answer<LocatedBlock> {
  const startToken = `<!-- generated:${name} -->`;
  const endToken = `<!-- /generated:${name} -->`;
  const starts = occurrences(text, startToken);
  const ends = occurrences(text, endToken);
  if (starts.length !== 1 || ends.length !== 1 || markerNoise(text, name)) {
    return invalid(file, `marker error for ${name}: expected one exact start and end marker`);
  }
  const start = starts[0];
  const end = ends[0];
  if (start === undefined || end === undefined) {
    return invalid(file, `marker error for ${name}: marker position is missing`);
  }
  if (
    end < start + startToken.length ||
    !markerLine(text, start, startToken) ||
    !markerLine(text, end, endToken)
  ) {
    return invalid(
      file,
      `marker error for ${name}: markers are reversed, nested or not on their own lines`,
    );
  }
  return ok({ contentStart: start + startToken.length, contentEnd: end });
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
  const next = lines.findIndex(
    (line, index) => index > heading && /^### CC-19(?:\s|$)/u.test(line),
  );
  const end = next === -1 ? lines.length : next;
  return ok({ lines: lines.slice(heading + 1, end), heading });
}

function validDivider(cellsOfDivider: readonly string[] | undefined): boolean {
  return cellsOfDivider?.length === 4 && cellsOfDivider.every((cell) => /^:?-+:?$/u.test(cell));
}

function auditHeader(section: readonly string[], file: string, heading: number): Answer<number> {
  const at = section.findIndex((line) => line.trim().startsWith('| Guarantee | Compiler |'));
  if (at === -1) return invalid(file, 'missing CC-18 audit table header', heading + 1);
  const header = cells(section[at] ?? '');
  const divider = cells(section[at + 1] ?? '');
  if (header?.join('|') !== 'Guarantee|Compiler|Lint|Test' || !validDivider(divider)) {
    return invalid(file, 'malformed CC-18 audit table header', heading + at + 2);
  }
  return ok(at);
}

function candidates(section: readonly string[], heading: number): AuditCandidate[] {
  return section.flatMap((text, index) =>
    /^\s*\|\s*QG-10\./u.test(text) ? [{ text, line: heading + index + 2 }] : [],
  );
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
  const sourceRows = candidates(located.value.lines, located.value.heading);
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

function validateMessage(
  row: CatalogueRow,
  key: string,
  what: string,
  fix: string,
  file: string,
): Answer<void> {
  for (const [field, value] of [
    ['what', what],
    ['fix', fix],
  ] as const) {
    if (value.trim() === '')
      return invalid(file, `catalogue rule ${row.id} message ${key} has empty ${field}`);
    if (/[\r\n]/u.test(value))
      return invalid(file, `catalogue rule ${row.id} message ${key} has a line break in ${field}`);
  }
  return ok(undefined);
}

function messageRows(file: string): Answer<readonly (readonly string[])[]> {
  const result: (readonly string[])[] = [];
  for (const row of CATALOGUE) {
    if (row.status !== 'built') continue;
    const messages = Object.entries(row.messages).toSorted(([left], [right]) =>
      compareText(left, right),
    );
    if (messages.length === 0) return invalid(file, `catalogue rule ${row.id} has no messages`);
    for (const [key, message] of messages) {
      const valid = validateMessage(row, key, message.what, message.fix, file);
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
  const messages = messageRows(file);
  if (messages.kind !== 'ok') return messages;
  const auditRows = audit.value.map((row) => [row.guarantee, row.compiler, row.lint, row.test]);
  return ok({
    [AUDIT]: `\n\n${renderTable(['Guarantee', 'Compiler', 'Lint', 'Test'], auditRows)}\n\n`,
    [RULES]: `\n\n${renderTable(['Rule', 'Message', 'Severity', 'What', 'Fix'], messages.value)}\n\n`,
  });
}

function readBoth(
  guideFile: string,
  matrixFile: string,
): Answer<{ readonly guide: string; readonly matrix: string }> {
  const guide = readText(guideFile);
  if (guide.kind !== 'ok') return guide;
  const matrix = readText(matrixFile);
  if (matrix.kind !== 'ok') return matrix;
  return ok({ guide: guide.value, matrix: matrix.value });
}

function locatedBlocks(
  guide: string,
  file: string,
): Answer<readonly { readonly name: string; readonly range: LocatedBlock }[]> {
  const audit = locateBlock(guide, file, AUDIT);
  if (audit.kind !== 'ok') return audit;
  const rules = locateBlock(guide, file, RULES);
  if (rules.kind !== 'ok') return rules;
  if (audit.value.contentEnd > rules.value.contentStart)
    return invalid(file, `marker error: ${AUDIT} must precede ${RULES}`);
  return ok([
    { name: AUDIT, range: audit.value },
    { name: RULES, range: rules.value },
  ]);
}

function applyOutputs(
  guide: string,
  blocks: readonly { readonly name: string; readonly range: LocatedBlock }[],
  outputs: Readonly<Record<string, string>>,
): string {
  let updated = guide;
  for (const { name, range } of blocks.toReversed()) {
    const output = outputs[name] ?? '';
    updated = `${updated.slice(0, range.contentStart)}${output}${updated.slice(range.contentEnd)}`;
  }
  return updated;
}

function prepareWrite(guideFile: string, matrixFile: string): Answer<PreparedWrite> {
  const inputs = readBoth(guideFile, matrixFile);
  if (inputs.kind !== 'ok') return inputs;
  const blocks = locatedBlocks(inputs.value.guide, guideFile);
  if (blocks.kind !== 'ok') return blocks;
  const rendered = renderBlocks(inputs.value.matrix, matrixFile);
  if (rendered.kind !== 'ok') return rendered;
  const lineEnding = inputs.value.guide.includes('\r\n') ? '\r\n' : '\n';
  const outputs = Object.fromEntries(
    Object.entries(rendered.value).map(([name, text]) => [name, text.replaceAll('\n', lineEnding)]),
  );
  const stale = blocks.value
    .filter(
      ({ name, range }) =>
        inputs.value.guide.slice(range.contentStart, range.contentEnd) !== outputs[name],
    )
    .map(({ name }) => name);
  return ok({
    guide: inputs.value.guide,
    matrix: inputs.value.matrix,
    updated: applyOutputs(inputs.value.guide, blocks.value, outputs),
    stale,
  });
}

function staleError(names: readonly string[]): Answer<never> {
  return err(
    new ToolIoError({
      code: 'STALE_TABLES',
      message: `generated blocks ${names.join(', ')} differ; run ${COMMAND}`,
    }),
  );
}

function cleanupFailure(temp: string, failure: ToolIoFailure): Answer<never> {
  const removed = removePath(temp);
  if (removed.kind !== 'failure') return err(failure);
  return err(
    new ToolIoError({
      message: `${failure.message}; cleanup failed for ${temp}: ${removed.error.message}`,
      code: failure.code,
      cause: [failure.cause, removed.error.cause],
    }),
  );
}

function changedInput(temp: string, file: string): Answer<never> {
  const removed = removePath(temp);
  const detail = removed.kind === 'failure' ? `; could not remove ${temp}` : '';
  return invalid(file, `inputs changed during catalogue table generation${detail}`);
}

function publish(guideFile: string, matrixFile: string, prepared: PreparedWrite): Answer<void> {
  const temporary = `${guideFile}.${process.pid}.${randomUUID()}.tmp`;
  const staged = writeFile(temporary, prepared.updated);
  if (staged.kind !== 'ok') return staged;
  const currentGuide = readText(guideFile);
  if (currentGuide.kind === 'defect') return currentGuide;
  if (currentGuide.kind === 'failure') return cleanupFailure(temporary, currentGuide.error);
  const currentMatrix = readText(matrixFile);
  if (currentMatrix.kind === 'defect') return currentMatrix;
  if (currentMatrix.kind === 'failure') return cleanupFailure(temporary, currentMatrix.error);
  if (currentGuide.value !== prepared.guide || currentMatrix.value !== prepared.matrix) {
    return changedInput(temporary, guideFile);
  }
  const moved = movePath(temporary, guideFile);
  if (moved.kind === 'defect') return moved;
  if (moved.kind === 'failure') return cleanupFailure(temporary, moved.error);
  return ok(undefined);
}

function syncCatalogueTables(
  guideFile: string,
  matrixFile: string,
  mode: 'check' | 'write',
): Answer<void> {
  const prepared = prepareWrite(guideFile, matrixFile);
  if (prepared.kind !== 'ok') return prepared;
  if (prepared.value.stale.length === 0) return ok(undefined);
  if (mode === 'check') return staleError(prepared.value.stale);
  return publish(guideFile, matrixFile, prepared.value);
}

class CatalogueTablesExit extends NamedError('CatalogueTablesExit')<{ readonly code: number }> {}

const isMain =
  argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(argv[1])).href;
if (isMain) {
  runMain(
    op<{ errors: CatalogueTablesExit }>('catalogue-tables-entry')(async (context) => {
      const guide = path.join(REPOSITORY_ROOT, 'docs/agent-guide/agent-guide.md');
      const matrix = path.join(REPOSITORY_ROOT, 'docs/architecture/arc42/G3.md');
      const outcome = await Promise.resolve(syncCatalogueTables(guide, matrix, 'write'));
      if (outcome.kind === 'defect') return panic(outcome.defect);
      if (outcome.kind === 'failure') {
        stderr.write(`${outcome.error.message}\n`);
        return context.fail(new CatalogueTablesExit({ code: 1 }));
      }
      return 0;
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}

export { syncCatalogueTables };

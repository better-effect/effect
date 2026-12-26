import { causeOf, ok } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { pathExists } from '@better-effect/tools-io';
import path from 'node:path';
import { fail } from './errors.ts';
import type { Step } from './errors.ts';
import { readGroupVersion, readText } from './manifests.ts';

export interface RecordPlace {
  readonly root: string;
  readonly groups: readonly string[];
  readonly template: string;
  readonly records: string;
}

export interface RecordCheck {
  readonly version: string;
  readonly file: string | undefined;
  readonly problems: readonly string[];
}

export const RECORD_RESULTS: readonly string[] = Object.freeze([
  'pass',
  'fail',
  'blocked',
  'not run',
]);

const MINOR_VERSION: Readonly<RegExp> = Object.freeze(/^0\.\d+\.0$/u);
const HEADER_FIELD: Readonly<RegExp> = Object.freeze(/^- ([^:]+):[ \t]*(.*)$/u);
const SEPARATOR_CELL: Readonly<RegExp> = Object.freeze(/^\s*:?-+:?\s*$/u);
const RESULT_COLUMN = 'Result';
const VERSION_FIELD = 'Version';
const LEADING_CELL = 1;
const NAME_CELLS = 2;

interface HeaderField {
  readonly name: string;
  readonly value: string;
}

interface TableRow {
  readonly name: string;
  readonly cells: readonly string[];
}

interface RecordShape {
  readonly fields: readonly HeaderField[];
  readonly columns: readonly string[];
  readonly rows: readonly TableRow[];
}

function linesOf(text: string): readonly string[] {
  return text.split(/\r?\n/u);
}

function splitRow(line: string): readonly string[] {
  const cells: string[] = [];
  let current = '';
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] ?? '';
    if (char === '\\' && line[index + 1] === '|') {
      current += '\\|';
      index += 1;
      continue;
    }
    if (char === '|') {
      cells.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  cells.push(current);
  return cells;
}

function isTableLine(line: string): boolean {
  return line.trimStart().startsWith('|');
}

function bodyCells(cells: readonly string[]): readonly string[] {
  const body = cells.slice(LEADING_CELL);
  return body.at(-1) === '' ? body.slice(0, -1) : body;
}

function isSeparator(cells: readonly string[]): boolean {
  const body = bodyCells(cells);
  return body.length > 0 && body.every((cell) => SEPARATOR_CELL.test(cell));
}

function rowName(cells: readonly string[]): string {
  const body = bodyCells(cells);
  const target = (body[0] ?? '').trim();
  const check = (body[1] ?? '').trim();
  return `${target} / ${check}`;
}

function fieldOf(line: string): HeaderField | undefined {
  const match = HEADER_FIELD.exec(line);
  if (match === null) return undefined;
  const name = (match[1] ?? '').trim();
  if (name === '') return undefined;
  return { name, value: (match[2] ?? '').trim() };
}

function headerFields(lines: readonly string[]): readonly HeaderField[] {
  const fields: HeaderField[] = [];
  for (const line of lines) {
    if (isTableLine(line)) break;
    const field = fieldOf(line);
    if (field === undefined) continue;
    fields.push(field);
  }
  return fields;
}

function parseTable(lines: readonly string[]): {
  readonly columns: readonly string[];
  readonly rows: readonly TableRow[];
} {
  const rows: TableRow[] = [];
  let columns: readonly string[] = [];
  let sawHeader = false;
  for (const line of lines) {
    if (!isTableLine(line)) continue;
    const cells = splitRow(line);
    if (isSeparator(cells)) continue;
    if (!sawHeader) {
      columns = bodyCells(cells).map((cell) => cell.trim());
      sawHeader = true;
      continue;
    }
    rows.push({ name: rowName(cells), cells });
  }
  return { columns, rows };
}

function shapeOf(text: string): RecordShape {
  const lines = linesOf(text);
  const table = parseTable(lines);
  return { fields: headerFields(lines), columns: table.columns, rows: table.rows };
}

function valuesOf(fields: readonly HeaderField[]): ReadonlyMap<string, string> {
  const values = new Map<string, string>();
  for (const field of fields) values.set(field.name, field.value);
  return values;
}

function fieldProblems(
  template: readonly HeaderField[],
  record: readonly HeaderField[],
  file: string,
  version: string,
): readonly string[] {
  const values = valuesOf(record);
  const problems: string[] = [];
  for (const field of template) {
    const value = values.get(field.name) ?? '';
    if (value === '') {
      problems.push(`${file}: ${field.name} is empty`);
      continue;
    }
    if (field.name === VERSION_FIELD && value !== version) {
      problems.push(`${file}: ${field.name} is ${value}, expected ${version}`);
    }
  }
  return problems;
}

function rowsByName(rows: readonly TableRow[]): ReadonlyMap<string, TableRow> {
  const found = new Map<string, TableRow>();
  for (const row of rows) {
    if (!found.has(row.name)) found.set(row.name, row);
  }
  return found;
}

function cellText(cells: readonly string[], column: number): string {
  return (cells[column + LEADING_CELL] ?? '').trim();
}

function cellProblems(
  columns: readonly string[],
  row: TableRow,
  resultAt: number,
  file: string,
): readonly string[] {
  const problems: string[] = [];
  for (let index = NAME_CELLS; index < columns.length; index += 1) {
    const column = columns[index] ?? '';
    const value = cellText(row.cells, index);
    if (value === '') {
      problems.push(`${file}: ${row.name} has an empty ${column}`);
      continue;
    }
    if (index === resultAt && !RECORD_RESULTS.includes(value)) {
      problems.push(`${file}: ${row.name} has result ${value}`);
    }
  }
  return problems;
}

function rowProblems(
  template: RecordShape,
  recordRows: ReadonlyMap<string, TableRow>,
  file: string,
): readonly string[] {
  const problems: string[] = [];
  const resultAt = template.columns.indexOf(RESULT_COLUMN);
  for (const row of template.rows) {
    const found = recordRows.get(row.name);
    if (found === undefined) {
      problems.push(`${file}: ${row.name} is missing`);
      continue;
    }
    problems.push(...cellProblems(template.columns, found, resultAt, file));
  }
  return problems;
}

function problemsOf(
  template: RecordShape,
  recordText: string,
  file: string,
  version: string,
): readonly string[] {
  const record = shapeOf(recordText);
  return [
    ...fieldProblems(template.fields, record.fields, file, version),
    ...rowProblems(template, rowsByName(record.rows), file),
  ];
}

function recordFile(records: string, version: string): string {
  return path.posix.join(records, `${version}.md`);
}

function missingRecord(version: string, file: string, template: string): RecordCheck {
  return {
    version,
    file,
    problems: [`${file} is missing; copy ${template} to it and fill every cell`],
  };
}

function checkMinor(place: RecordPlace, version: string): Step<RecordCheck> {
  const text = readText(place.root, place.template);
  if (text.kind !== 'ok') return text;
  const template = shapeOf(text.value);
  if (template.rows.length === 0) return fail(`${place.template} has no table row`);
  const file = recordFile(place.records, version);
  const there = pathExists(path.join(place.root, file));
  if (there.kind !== 'ok') return fail(errorMessage(causeOf(there)));
  if (!there.value) return ok(missingRecord(version, file, place.template));
  const record = readText(place.root, file);
  if (record.kind !== 'ok') return record;
  return ok({ version, file, problems: problemsOf(template, record.value, file, version) });
}

export function checkReleaseRecord(place: RecordPlace): Step<RecordCheck> {
  const found = readGroupVersion({ root: place.root, groups: place.groups, sites: [] });
  if (found.kind !== 'ok') return found;
  const version = found.value;
  if (!MINOR_VERSION.test(version)) return ok({ version, file: undefined, problems: [] });
  return checkMinor(place, version);
}

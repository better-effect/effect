import { err, ok } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { RowParseError } from './errors.ts';
import { isRecord } from '@better-effect/kernel/guards';
export { isRecord } from '@better-effect/kernel/guards';

export type RowKind = 'spec' | 'open' | 'na';

export interface LedgerRow {
  readonly id: string;
  readonly kind: RowKind;
}

export interface PackageRow extends LedgerRow {
  readonly target: string | undefined;
}

export interface PackageCoverage {
  readonly name: string;
  readonly spec: number;
  readonly covered: number;
  readonly uncovered: readonly string[];
  readonly open: number;
  readonly na: number;
}

export interface CoverageInput {
  readonly rowsByPackage: ReadonlyMap<string, readonly LedgerRow[]>;
  readonly specIDs: ReadonlySet<string>;
}

export const LEDGER_ID_PATTERN: Readonly<RegExp> = Object.freeze(/^B-[A-Za-z0-9-]+$/);
export const TARGET_SEPARATOR = ' + ';

const TARGET_NAME = Object.freeze(
  String.raw`(?:[a-z][a-z0-9-]*#)?[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?`,
);
const TARGET_PATTERN: Readonly<RegExp> = Object.freeze(
  new RegExp(String.raw`^${TARGET_NAME}(?: \+ ${TARGET_NAME})*$`),
);

function isRowKind(value: unknown): value is RowKind {
  return value === 'spec' || value === 'open' || value === 'na';
}

function badRow(location: string, problem: string): Result<never, RowParseError> {
  return err(new RowParseError({ message: `${location}: ${problem}`, location }));
}

function parseRow(raw: string, location: string): Result<LedgerRow, RowParseError> {
  const parsed = parseJson(raw);
  if (parsed.kind !== 'ok') return badRow(location, 'invalid JSON');
  const { value } = parsed;
  const id = isRecord(value) ? value['id'] : undefined;
  const kind = isRecord(value) ? value['kind'] : undefined;
  if (typeof id !== 'string' || !LEDGER_ID_PATTERN.test(id) || !isRowKind(kind)) {
    return badRow(location, 'row needs a valid "id" and "kind"');
  }
  return ok({ id, kind });
}

function targetOf(raw: string): string | undefined {
  const parsed = parseJson(raw);
  const value = parsed.kind === 'ok' ? parsed.value : undefined;
  const target = isRecord(value) ? value['target'] : undefined;
  return typeof target === 'string' && TARGET_PATTERN.test(target) ? target : undefined;
}

function parsePackageRow(raw: string, location: string): Result<PackageRow, RowParseError> {
  const row = parseRow(raw, location);
  if (row.kind !== 'ok') return row;
  const { id, kind } = row.value;
  if (kind !== 'spec') return ok({ id, kind, target: undefined });
  const target = targetOf(raw);
  if (target === undefined) return badRow(location, `spec row ${id} needs a valid "target"`);
  return ok({ id, kind, target });
}

function parseLines<Row>(
  text: string,
  file: string,
  parse: (raw: string, location: string) => Result<Row, RowParseError>,
): Result<readonly Row[], RowParseError> {
  const rows: Row[] = [];
  for (const [index, raw] of text.split('\n').entries()) {
    if (raw.trim() === '') continue;
    const row = parse(raw, `${file}:${String(index + 1)}`);
    if (row.kind !== 'ok') return row;
    rows.push(row.value);
  }
  return ok(rows);
}

export function parseRows(text: string, file: string): Result<readonly LedgerRow[], RowParseError> {
  return parseLines(text, file, parseRow);
}

export function parsePackageRows(
  text: string,
  file: string,
): Result<readonly PackageRow[], RowParseError> {
  return parseLines(text, file, parsePackageRow);
}

export function scanSpecIDs(text: string): readonly string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\[(B-[A-Za-z0-9-]+)\]/g)) {
    const id = match[1];
    if (id !== undefined) {
      found.add(id);
    }
  }
  return [...found];
}

interface Tally {
  spec: number;
  covered: number;
  open: number;
  na: number;
}

function tallyRow(row: LedgerRow, input: CoverageInput, tally: Tally, uncovered: string[]): void {
  if (row.kind === 'open') {
    tally.open++;
    return;
  }
  if (row.kind === 'na') {
    tally.na++;
    return;
  }
  tally.spec++;
  if (input.specIDs.has(row.id)) {
    tally.covered++;
  } else {
    uncovered.push(row.id);
  }
}

function coverageOf(
  name: string,
  rows: readonly LedgerRow[],
  input: CoverageInput,
): PackageCoverage {
  const tally = { spec: 0, covered: 0, open: 0, na: 0 };
  const uncovered: string[] = [];
  for (const row of rows) {
    tallyRow(row, input, tally, uncovered);
  }
  return {
    name,
    spec: tally.spec,
    covered: tally.covered,
    uncovered,
    open: tally.open,
    na: tally.na,
  };
}

export function computeCoverage(input: CoverageInput): readonly PackageCoverage[] {
  const result: PackageCoverage[] = [];
  for (const [name, rows] of input.rowsByPackage) {
    result.push(coverageOf(name, rows, input));
  }
  return result.toSorted((a, b) => a.name.localeCompare(b.name));
}

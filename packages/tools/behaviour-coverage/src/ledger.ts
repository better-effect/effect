import { err, ok } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { parseJsonText } from './airlocks/behaviour-coverage-io.ts';
import { RowParseError } from './errors.ts';

export type RowKind = 'spec' | 'open' | 'na';

export interface LedgerRow {
  readonly id: string;
  readonly kind: RowKind;
}

export interface PackageCoverage {
  readonly name: string;
  readonly enforced: boolean;
  readonly spec: number;
  readonly covered: number;
  readonly allowed: number;
  readonly uncovered: readonly string[];
  readonly open: number;
  readonly na: number;
}

export interface CoverageInput {
  readonly rowsByPackage: ReadonlyMap<string, readonly LedgerRow[]>;
  readonly specIds: ReadonlySet<string>;
  readonly allowed: ReadonlySet<string>;
  readonly enforced: ReadonlySet<string>;
}

export const LEDGER_ID_PATTERN: Readonly<RegExp> = Object.freeze(/^B-[A-Za-z0-9-]+$/);
export const OUT_OF_SCOPE_PREFIX = 'out-of-scope-';

function isRowKind(value: unknown): value is RowKind {
  return value === 'spec' || value === 'open' || value === 'na';
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function badRow(location: string, problem: string): Result<never, RowParseError> {
  return err(new RowParseError({ message: `${location}: ${problem}`, location }));
}

async function parseRow(raw: string, location: string): Promise<Result<LedgerRow, RowParseError>> {
  const parsed = await parseJsonText(raw);
  if (parsed.kind !== 'ok') return badRow(location, 'invalid JSON');
  const { value } = parsed;
  const id = isRecord(value) ? value['id'] : undefined;
  const kind = isRecord(value) ? value['kind'] : undefined;
  if (typeof id !== 'string' || !LEDGER_ID_PATTERN.test(id) || !isRowKind(kind)) {
    return badRow(location, 'row needs a valid "id" and "kind"');
  }
  return ok({ id, kind });
}

export async function parseRows(
  text: string,
  file: string,
): Promise<Result<readonly LedgerRow[], RowParseError>> {
  const rows: LedgerRow[] = [];
  for (const [index, raw] of text.split('\n').entries()) {
    if (raw.trim() === '') continue;
    const row = await parseRow(raw, `${file}:${String(index + 1)}`);
    if (row.kind !== 'ok') return row;
    rows.push(row.value);
  }
  return ok(rows);
}

export function scanSpecIds(text: string): readonly string[] {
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
  allowed: number;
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
  if (input.specIds.has(row.id)) {
    tally.covered++;
  } else if (input.allowed.has(row.id)) {
    tally.allowed++;
  } else {
    uncovered.push(row.id);
  }
}

function coverageOf(
  name: string,
  rows: readonly LedgerRow[],
  input: CoverageInput,
): PackageCoverage {
  const tally = { spec: 0, covered: 0, allowed: 0, open: 0, na: 0 };
  const uncovered: string[] = [];
  for (const row of rows) {
    tallyRow(row, input, tally, uncovered);
  }
  return {
    name,
    enforced: input.enforced.has(name),
    spec: tally.spec,
    covered: tally.covered,
    allowed: tally.allowed,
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

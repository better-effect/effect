import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import type { Err, Result, SyncResult } from '@better-effect/kernel';
import { isArray } from '@better-effect/kernel/guards';
import {
  listEntries,
  mapIoError,
  pathExists,
  readJsonFile,
  readText,
} from '@better-effect/tools-io';
import type { ToolIoError } from '@better-effect/tools-io';
import { BehaviourCoverageError } from './errors.ts';
import type { RowParseError } from './errors.ts';
import { isRecord, OUT_OF_SCOPE_PREFIX, parseRows, scanSpecIds } from './ledger.ts';
import type { LedgerRow } from './ledger.ts';
import { testTitles } from './titles.ts';

export type Failure = BehaviourCoverageError | RowParseError;

export type Step<A> = Result<A, Failure>;

export const ROWS_SUFFIX = '.jsonl';
export const SPEC_SUFFIX = '.spec.ts';
export const TEST_FOLDER = 'test';

export interface Options {
  readonly rows: string;
  readonly ledger: string;
  readonly allow: string;
  readonly enforced: string;
  readonly packagesRoot: string;
  readonly base: string | undefined;
  readonly json: boolean;
}

export interface Paths {
  readonly cwd: string;
  readonly resolve: (target: string) => string;
  readonly display: (target: string) => string;
}

export function failed(message: string): Err<BehaviourCoverageError> {
  return err(new BehaviourCoverageError({ message }));
}

export function fromIo<A>(result: SyncResult<A, ToolIoError>): Step<A> {
  return mapIoError(result, (error) => new BehaviourCoverageError({ message: error.message }));
}

export function listFrom(
  data: unknown,
  source: string,
  key: string,
  pick: (entry: unknown) => string | undefined,
): Step<readonly string[]> {
  const list = isRecord(data) ? data[key] : undefined;
  if (!isArray(list)) return failed(`${source}: expected a "${key}" array`);
  const entries: string[] = [];
  for (const entry of list) {
    const picked = pick(entry);
    if (picked === undefined) return failed(`${source}: invalid entry in "${key}"`);
    entries.push(picked);
  }
  return ok(entries);
}

export function readList(
  file: string,
  key: string,
  pick: (entry: unknown) => string | undefined,
): Step<readonly string[]> {
  const there = pathExists(file);
  if (there.kind !== 'ok' || !there.value) return ok([]);
  const data = fromIo(readJsonFile(file));
  return data.kind === 'ok' ? listFrom(data.value, file, key, pick) : data;
}

export function allowedId(entry: unknown): string | undefined {
  return isRecord(entry) && typeof entry['id'] === 'string' ? entry['id'] : undefined;
}

function findSpecFiles(dir: string, out: string[]): Step<undefined> {
  const entries = fromIo(listEntries(dir));
  if (entries.kind !== 'ok') return entries;
  for (const entry of entries.value) {
    const full = path.join(dir, entry.name);
    if (entry.kind === 'directory') {
      const nested = findSpecFiles(full, out);
      if (nested.kind !== 'ok') return nested;
    } else if (entry.kind === 'file' && entry.name.endsWith(SPEC_SUFFIX)) {
      out.push(full);
    }
  }
  return ok(undefined);
}

export function discoverSpecFiles(packagesRoot: string): Step<readonly string[]> {
  const entries = fromIo(listEntries(packagesRoot));
  if (entries.kind !== 'ok') return entries;
  const files: string[] = [];
  for (const entry of entries.value) {
    if (entry.kind !== 'directory') continue;
    const found = findSpecFiles(path.join(packagesRoot, entry.name, TEST_FOLDER), files);
    if (found.kind !== 'ok') return found;
  }
  return ok(files.toSorted());
}

export function collectSpecIds(
  options: Options,
  paths: Paths,
  ledgerIds: ReadonlySet<string>,
  errors: string[],
): Step<ReadonlySet<string>> {
  const files = discoverSpecFiles(paths.resolve(options.packagesRoot));
  if (files.kind !== 'ok') return files;
  const specIds = new Set<string>();
  for (const file of files.value) {
    const text = fromIo(readText(file));
    if (text.kind !== 'ok') return text;
    for (const id of scanSpecIds(text.value)) {
      specIds.add(id);
      if (!ledgerIds.has(id)) {
        errors.push(`unknown ledger id ${id} in ${path.relative(paths.cwd, file)}`);
      }
    }
  }
  return ok(specIds);
}

export function isRowsFile(name: string): boolean {
  return name.endsWith(ROWS_SUFFIX) && !name.startsWith(OUT_OF_SCOPE_PREFIX);
}

export function packageOfRows(name: string): string {
  return name.slice(0, -ROWS_SUFFIX.length);
}

export function loadRowsByPackage(
  options: Options,
  paths: Paths,
): Step<ReadonlyMap<string, readonly LedgerRow[]>> {
  const rowsByPackage = new Map<string, readonly LedgerRow[]>();
  const rowsDir = paths.resolve(options.rows);
  const rowsThere = pathExists(rowsDir);
  if (rowsThere.kind !== 'ok' || !rowsThere.value) {
    console.warn(`warning: rows not found at ${options.rows}; coverage skipped`);
    return ok(rowsByPackage);
  }
  const entries = fromIo(listEntries(rowsDir));
  if (entries.kind !== 'ok') return entries;
  const names = entries.value.map((entry) => entry.name);
  for (const name of names.toSorted().filter((candidate) => isRowsFile(candidate))) {
    const file = path.join(rowsDir, name);
    const text = fromIo(readText(file));
    if (text.kind !== 'ok') return text;
    const rows = parseRows(text.value, path.relative(paths.cwd, file));
    if (rows.kind !== 'ok') return rows;
    rowsByPackage.set(packageOfRows(name), rows.value);
  }
  return ok(rowsByPackage);
}

export function scanTitleIds(text: string, file: string): readonly string[] {
  return testTitles(text, file).flatMap((title) => scanSpecIds(title));
}

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { airlockSync, err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { WorkerReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';
import {
  linksOf,
  LINK_WINDOW,
  linksQueryFor,
  MIGRATION_QUERY,
  runFactsOf,
  RUNS_QUERY,
  slotRunsOfRows,
  storeVersionOf,
  UNKNOWN_STORE_VERSION,
  withStoreVersion,
} from '../runs-parse.ts';
import type { RunFacts } from '../runs-parse.ts';

export const SQLITE_OUTPUT_LIMIT = 67_108_864;

export function runsOfFile(file: string): SyncResult<RunFacts, WorkerReportError> {
  return airlockSync(() => runFactsOf(JSON.parse(readFileSync(file, 'utf8'))), failureOf);
}

function query(file: string, text: string): SyncResult<unknown, WorkerReportError> {
  return airlockSync((): unknown => {
    const output = execFileSync('sqlite3', ['-readonly', '-json', file, text], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: SQLITE_OUTPUT_LIMIT,
    });
    return output.trim() === '' ? [] : JSON.parse(output);
  }, failureOf);
}

export function runsOfDatabase(
  file: string,
  now: number,
  window: number = LINK_WINDOW,
): SyncResult<RunFacts, WorkerReportError> {
  if (!existsSync(file)) return err(new WorkerReportError({ message: `no T3 data at ${file}` }));
  const rows = query(file, RUNS_QUERY);
  if (rows.kind === 'failure') {
    const version = query(file, MIGRATION_QUERY);
    const named = version.kind === 'ok' ? storeVersionOf(version.value) : UNKNOWN_STORE_VERSION;
    return err(
      new WorkerReportError({
        message: withStoreVersion(rows.error.message, named),
        cause: rows.error,
      }),
    );
  }
  if (rows.kind !== 'ok') return rows;
  const links = query(file, linksQueryFor(now, window));
  return ok({
    runs: slotRunsOfRows(rows.value),
    links: links.kind === 'ok' ? linksOf(links.value) : undefined,
  });
}

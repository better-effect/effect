import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { OtelReportError } from '../errors.ts';

export const SQLITE_OUTPUT_LIMIT = 268_435_456;
export const GROK_UPDATES = 'updates.jsonl';

function failureOf(thrown: unknown): OtelReportError {
  return new OtelReportError({ message: errorMessage(thrown), cause: thrown });
}

function query(file: string, sql: string): unknown {
  const output = execFileSync('sqlite3', ['-readonly', '-json', file, sql], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: SQLITE_OUTPUT_LIMIT,
  });
  return output.trim() === '' ? [] : JSON.parse(output);
}

export function queryRows(file: string, sql: string): SyncResult<unknown, OtelReportError> {
  if (!existsSync(file)) return { kind: 'ok', value: [] };
  return airlockSync(() => query(file, sql), failureOf);
}

export interface GrokSessionFile {
  readonly session: string;
  readonly file: string;
}

function sessionsIn(root: string, since: number): readonly GrokSessionFile[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((folder) =>
      readdirSync(join(root, folder.name), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => ({
          session: entry.name,
          file: join(root, folder.name, entry.name, GROK_UPDATES),
        })),
    )
    .filter((found) => existsSync(found.file) && statSync(found.file).mtimeMs >= since);
}

export function grokSessionFiles(
  root: string,
  since: number,
): SyncResult<readonly GrokSessionFile[], OtelReportError> {
  if (!existsSync(root)) return { kind: 'ok', value: [] };
  return airlockSync(() => sessionsIn(root, since), failureOf);
}

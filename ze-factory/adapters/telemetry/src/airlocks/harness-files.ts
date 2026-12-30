import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { NestedFile } from '@better-effect/zf-harness-contract/otel';
import type { OtelReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';

export const SQLITE_OUTPUT_LIMIT = 268_435_456;

export function queryRows(file: string, sql: string): SyncResult<unknown, OtelReportError> {
  if (!existsSync(file)) return { kind: 'ok', value: [] };
  return airlockSync((): unknown => {
    const output = execFileSync('sqlite3', ['-readonly', '-json', file, sql], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: SQLITE_OUTPUT_LIMIT,
    });
    return output.trim() === '' ? [] : JSON.parse(output);
  }, failureOf);
}

export function realPath(target: string): SyncResult<string, OtelReportError> {
  return airlockSync(() => realpathSync(target), failureOf);
}

export function nestedFiles(
  root: string,
  name: string,
  since: number,
): SyncResult<readonly NestedFile[], OtelReportError> {
  if (!existsSync(root)) return { kind: 'ok', value: [] };
  return airlockSync(
    () =>
      readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .flatMap((folder) =>
          readdirSync(join(root, folder.name), { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => ({
              session: entry.name,
              file: join(root, folder.name, entry.name, name),
            })),
        )
        .filter(
          (found) =>
            (statSync(found.file, { throwIfNoEntry: false })?.mtimeMs ??
              Number.NEGATIVE_INFINITY) >= since,
        ),
    failureOf,
  );
}

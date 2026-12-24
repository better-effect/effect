import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readSync } from 'node:fs';
import { airlockSync, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { HEAD_SIZE } from '@better-effect/zf-harness-contract/otel';
import type { Env, HarnessTelemetry, SessionFiles } from '@better-effect/zf-harness-contract/otel';
import type { WorkerReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';

const FILES: SessionFiles = Object.freeze({
  exists: existsSync,
  list: (folder: string) => readdirSync(folder),
  head: (file: string) => {
    const descriptor = openSync(file, 'r');
    try {
      const buffer = Buffer.alloc(HEAD_SIZE);
      return buffer.toString('utf8', 0, readSync(descriptor, buffer, 0, HEAD_SIZE, 0));
    } finally {
      closeSync(descriptor);
    }
  },
  queryDirectory: (database: string, sql: string) => {
    const found = execFileSync('sqlite3', ['-readonly', database, sql], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return found === '' ? undefined : found;
  },
});

export function sessionDirectory(
  entries: readonly HarnessTelemetry[],
  home: string,
  harness: string,
  session: string,
  now: number,
  env: Env = {},
): SyncResult<string | undefined, WorkerReportError> {
  const entry = entries.find((each) => each.harness === harness);
  const lookup = (root?: string): SyncResult<string | undefined, WorkerReportError> =>
    airlockSync(() => entry?.sessionDirectory(FILES, home, session, now, root), failureOf);
  let missed: SyncResult<string | undefined, WorkerReportError> = ok(undefined);
  for (const root of entry?.sessionRoots?.(env, home) ?? [undefined]) {
    const found = lookup(root);
    if (found.kind === 'ok' && found.value !== undefined) return found;
    if (missed.kind === 'ok') missed = found;
  }
  return missed;
}

import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readSync } from 'node:fs';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { HEAD_SIZE } from '@better-effect/zf-harness-contract/otel';
import type { HarnessTelemetry, SessionFiles } from '@better-effect/zf-harness-contract/otel';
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
  profileHome?: string,
): SyncResult<string | undefined, WorkerReportError> {
  const entry = entries.find((each) => each.harness === harness);
  const lookup = (folder?: string): SyncResult<string | undefined, WorkerReportError> =>
    airlockSync(() => entry?.sessionDirectory(FILES, home, session, now, folder), failureOf);
  if (profileHome === undefined || !FILES.exists(profileHome)) return lookup();
  const inProfile = lookup(profileHome);
  if (inProfile.kind === 'ok' && inProfile.value !== undefined) return inProfile;
  const inHome = lookup();
  return inHome.kind === 'ok' && inHome.value === undefined ? inProfile : inHome;
}

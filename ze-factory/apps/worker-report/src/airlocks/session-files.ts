import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readSync } from 'node:fs';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { HEAD_SIZE } from '@better-effect/zf-harness-contract/otel';
import type { HarnessTelemetry, SessionFiles } from '@better-effect/zf-harness-contract/otel';
import type { WorkerReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';

export function sessionDirectory(
  entries: readonly HarnessTelemetry[],
  home: string,
  harness: string,
  session: string,
  now: number,
  profileHome?: string,
): SyncResult<string | undefined, WorkerReportError> {
  const entry = entries.find((each) => each.harness === harness);
  return airlockSync((): string | undefined => {
    const files: SessionFiles = {
      exists: existsSync,
      list: (folder) => readdirSync(folder),
      head: (file) => {
        const descriptor = openSync(file, 'r');
        try {
          const buffer = Buffer.alloc(HEAD_SIZE);
          return buffer.toString('utf8', 0, readSync(descriptor, buffer, 0, HEAD_SIZE, 0));
        } finally {
          closeSync(descriptor);
        }
      },
      queryDirectory: (database, sql) => {
        const found = execFileSync('sqlite3', ['-readonly', database, sql], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        return found === '' ? undefined : found;
      },
    };
    const inProfile =
      profileHome !== undefined && files.exists(profileHome)
        ? entry?.sessionDirectory(files, home, session, now, profileHome)
        : undefined;
    return inProfile ?? entry?.sessionDirectory(files, home, session, now);
  }, failureOf);
}

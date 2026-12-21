import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { WorkerReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';
import { dayFolders, directoryIn, HEAD_SIZE, SESSION_NAME } from '../session-lookup.ts';

export function sessionDirectory(
  home: string,
  harness: string,
  session: string,
  now: number,
): SyncResult<string | undefined, WorkerReportError> {
  return airlockSync((): string | undefined => {
    const headDirectory = (file: string | undefined): string | undefined => {
      if (file === undefined) return undefined;
      const descriptor = openSync(file, 'r');
      try {
        const buffer = Buffer.alloc(HEAD_SIZE);
        return directoryIn(
          buffer.toString('utf8', 0, readSync(descriptor, buffer, 0, HEAD_SIZE, 0)),
        );
      } finally {
        closeSync(descriptor);
      }
    };
    if (harness === 'opencode') {
      const file = join(home, '.local', 'share', 'opencode', 'opencode.db');
      if (!existsSync(file) || !SESSION_NAME.test(session)) return undefined;
      const found = execFileSync(
        'sqlite3',
        ['-readonly', file, `select directory from session_v2 where id = '${session}'`],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      ).trim();
      return found === '' ? undefined : found;
    }
    if (harness === 'grok') {
      const root = join(home, '.grok', 'sessions');
      if (!existsSync(root)) return undefined;
      const folder = readdirSync(root).find((name) => existsSync(join(root, name, session)));
      return folder === undefined ? undefined : decodeURIComponent(folder);
    }
    if (harness === 'claude') {
      const projects = join(home, '.claude', 'projects');
      if (!existsSync(projects)) return undefined;
      return headDirectory(
        readdirSync(projects)
          .map((folder) => join(projects, folder, `${session}.jsonl`))
          .find((file) => existsSync(file)),
      );
    }
    return headDirectory(
      dayFolders(home, now)
        .filter((folder) => existsSync(folder))
        .flatMap((folder) => readdirSync(folder).map((name) => join(folder, name)))
        .find((file) => file.endsWith(`${session}.jsonl`)),
    );
  }, failureOf);
}

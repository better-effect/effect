import { execFileSync } from 'node:child_process';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { failureOf } from '../failure-of.ts';
import type { OtelReportError } from '../errors.ts';

export function gitCommonDirectory(folder: string): SyncResult<string, OtelReportError> {
  return airlockSync(
    () =>
      execFileSync(
        'git',
        ['-C', folder, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      ).trim(),
    failureOf,
  );
}

import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import { cwd } from 'node:process';
import { airlockSync, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { OtelReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';

export function defaultProcessRoot(): SyncResult<string, OtelReportError> {
  const folder = cwd();
  const common = airlockSync(
    () =>
      execFileSync(
        'git',
        ['-C', folder, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          env: { PATH: process.env['PATH'], HOME: process.env['HOME'], GIT_OPTIONAL_LOCKS: '0' },
        },
      ).trim(),
    failureOf,
  );
  return ok(common.kind === 'ok' && common.value !== '' ? dirname(common.value) : folder);
}

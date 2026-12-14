import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import { cwd } from 'node:process';
import { airlockSync } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { OtelReportError } from '../errors.ts';

function failureOf(thrown: unknown): OtelReportError {
  return new OtelReportError({ message: errorMessage(thrown), cause: thrown });
}

export function defaultProcessRoot(): string {
  const folder = cwd();
  const common = airlockSync(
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
  return common.kind === 'ok' && common.value !== '' ? dirname(common.value) : folder;
}

import { spawnSync } from 'node:child_process';
import { execPath } from 'node:process';
import { airlock, airlockSync, err, ok, run } from '@better-effect/core';
import type { Result, SyncResult } from '@better-effect/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { oxfmtBin } from '@better-effect/tools-pr-size/pr-size';
import { errorMessage } from '@better-effect/kernel/guards';
import { SweepError, sweepFailureOf } from '../sweep-error.ts';

export const FORMATTER_OUTPUT_LIMIT = 67_108_864;

const sweeping = airlock({
  classify: (thrown) => new SweepError({ message: errorMessage(thrown) }),
  retryOnError: false,
});

export function eslintFor(
  root: string,
  config: readonly Linter.Config[],
  rule?: string,
): SyncResult<ESLint, SweepError> {
  return airlockSync(
    () =>
      new ESLint({
        cwd: root,
        overrideConfigFile: true,
        overrideConfig: [...config],
        ...(rule === undefined ? {} : { fix: true, ruleFilter: ({ ruleId }) => ruleId === rule }),
      }),
    sweepFailureOf,
  );
}

export async function calculatedConfig(
  reader: ESLint,
  file: string,
): Promise<Result<unknown, SweepError>> {
  return run(sweeping(async (): Promise<unknown> => await reader.calculateConfigForFile(file)));
}

export async function lintedOutput(
  fixer: ESLint,
  text: string,
  filePath: string,
): Promise<Result<string | undefined, SweepError>> {
  return run(sweeping(async () => (await fixer.lintText(text, { filePath }))[0]?.output));
}

export function formatText(
  root: string,
  file: string,
  text: string,
): SyncResult<string, SweepError> {
  const formatted = airlockSync(
    () =>
      spawnSync(execPath, [oxfmtBin(), `--stdin-filepath=${file}`], {
        cwd: root,
        input: text,
        encoding: 'utf8',
        maxBuffer: FORMATTER_OUTPUT_LIMIT,
      }),
    sweepFailureOf,
  );
  if (formatted.kind !== 'ok') return formatted;
  return formatted.value.status === 0
    ? ok(formatted.value.stdout)
    : err(new SweepError({ message: `the formatter cannot run on ${file}` }));
}

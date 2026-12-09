import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { airlock, err, ok, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { Extractor } from '@microsoft/api-extractor';
import type { ExtractorConfig, ExtractorMessage, ExtractorResult } from '@microsoft/api-extractor';
import { ApiReportUsageError } from '../api-report-error.ts';
import { errorMessage } from '@better-effect/kernel/guards';

const GIT_DIFFERS = 1;
const GIT_LIST_LIMIT = 268_435_456;
const GIT_DIFF_ARGUMENTS: readonly string[] = [
  '-c',
  'core.autocrlf=false',
  'diff',
  '--no-index',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--text',
  '--',
];
const NEWLINE = /\r?\n/;

function firstLine(thrown: unknown): string {
  const text = errorMessage(thrown);
  return text.split(NEWLINE)[0] ?? '';
}

const extraction: Airlock<ApiReportUsageError> = airlock({
  classify: (thrown) => new ApiReportUsageError({ message: firstLine(thrown) }),
  retryOnError: false,
});

export async function readJsonFile(
  file: string,
  display: string,
): Promise<Result<unknown, ApiReportUsageError>> {
  const reader: Airlock<ApiReportUsageError> = airlock({
    classify: () => new ApiReportUsageError({ message: `${display} is not valid JSON` }),
    retryOnError: false,
  });
  return await run(reader((): unknown => JSON.parse(readFileSync(file, 'utf8'))));
}

export async function invokeExtractor(
  config: () => ExtractorConfig,
  onMessage: (message: ExtractorMessage) => void,
): Promise<Result<ExtractorResult, ApiReportUsageError>> {
  return await run(
    extraction(() =>
      Extractor.invoke(config(), {
        localBuild: false,
        messageCallback: (message) => {
          message.handled = true;
          onMessage(message);
        },
      }),
    ),
  );
}

function gitFailure(command: string, detail: string): Result<never, ApiReportUsageError> {
  return err(new ApiReportUsageError({ message: `git ${command}: ${detail}` }));
}

export function gitDiff(
  committed: string,
  fresh: string,
): Result<readonly string[], ApiReportUsageError> {
  const result = spawnSync('git', [...GIT_DIFF_ARGUMENTS, committed, fresh], { encoding: 'utf8' });
  if (result.status !== GIT_DIFFERS) {
    return gitFailure('diff failed', result.error?.message ?? result.stderr.trim());
  }
  return ok(result.stdout.split('\n').filter((line) => line !== ''));
}

export function trackedFiles(root: string): Result<ReadonlySet<string>, ApiReportUsageError> {
  const result = spawnSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: GIT_LIST_LIMIT,
  });
  if (result.status !== 0) {
    const detail = result.error?.message ?? result.stderr.trim();
    return gitFailure(`ls-files failed in ${root}`, detail);
  }
  return ok(new Set(result.stdout.split('\0')));
}

import path from 'node:path';
import { cwd } from 'node:process';
import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { gitRunSync, gitSync } from '@better-effect/tools-io/git';
import { readJsonFile as readJson } from '@better-effect/tools-io/script-io';
import { ApiReportUsageError } from './api-report-error.ts';
import { isRecord } from '@better-effect/kernel/guards';
export { isRecord } from '@better-effect/kernel/guards';

export const API_REPORT_FOLDER = 'etc';
export const API_REPORT_TEMP_FOLDER = 'out-tsc/api-report';
export const API_REPORT_SUFFIX = '.api.md';
export const CHECK_TARGET = 'api-report';
export const WRITE_TARGET = 'api-report-write';
export const SCRIPT_PATH = 'tools/scripts/api-report.ts';
export const SOURCE_CONDITION = '--conditions=@better-effect/source';
export const WRITE_FLAG = '--write';
export const MANIFEST_FILE = 'package.json';
export const MODULES_FOLDER = 'node_modules';

const GIT_DIFFERS = 1;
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

export type JsonRecord = Readonly<Record<string, unknown>>;

export function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

export function posix(...segments: readonly string[]): string {
  return segments.join('/');
}

export function unscopedName(packageName: string): string {
  return packageName.replace(/^@[^/]+\//, '');
}

export function reportPathOf(folder: string, packageName: string): string {
  const file = `${unscopedName(packageName)}${API_REPORT_SUFFIX}`;
  return posix('packages', folder, API_REPORT_FOLDER, file);
}

export function projectRootOf(root: string, folder: string): string {
  return path.join(root, 'packages', folder);
}

const usage = (message: string): Result<never, ApiReportUsageError> =>
  err(new ApiReportUsageError({ message }));

export async function readJsonFile(
  file: string,
  display: string,
): Promise<Result<unknown, ApiReportUsageError>> {
  const read = await readJson(file, display);
  return read.kind === 'failure' ? usage(read.error.message) : read;
}

export function gitDiff(
  committed: string,
  fresh: string,
): Result<readonly string[], ApiReportUsageError> {
  const ran = gitRunSync(cwd(), [...GIT_DIFF_ARGUMENTS, committed, fresh]);
  if (ran.kind === 'failure') return usage(`git diff failed: ${ran.error.message}`);
  if (ran.kind !== 'ok') return ran;
  if (ran.value.status !== GIT_DIFFERS) return usage(`git diff failed: ${ran.value.stderr}`);
  return ok(
    ran.value.stdout
      .toString('utf8')
      .split('\n')
      .filter((line) => line !== ''),
  );
}

export function trackedFiles(root: string): Result<ReadonlySet<string>, ApiReportUsageError> {
  const listed = gitSync(root, ['ls-files', '-z']);
  if (listed.kind === 'failure') {
    return usage(`git ls-files failed in ${root}: ${listed.error.message}`);
  }
  return listed.kind === 'ok' ? ok(new Set(listed.value.split('\0'))) : listed;
}

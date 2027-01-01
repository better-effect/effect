import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { cwd } from 'node:process';
import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { gitRunSync } from '@better-effect/tools-io/git';
import { readJsonFile as readJson } from '@better-effect/tools-io/script-io';
import { ApiReportUsageError } from './api-report-error.ts';
import { isRecord } from '@better-effect/kernel/guards';

export const API_REPORT_FOLDER = 'etc';
export const API_REPORT_TEMP_FOLDER = 'out-tsc/api-report';
export const API_REPORT_SUFFIX = '.api.md';
export const WRITE_TARGET = 'api-report-write';
export const SCRIPT_PATH = 'tools/scripts/api-report.ts';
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

export type JSONRecord = Readonly<Record<string, unknown>>;

export interface RootlessReport {
  readonly packageName: string;
  readonly reportPath: string;
  readonly status: 'unchanged' | 'written' | 'failed';
  readonly diff: readonly string[];
  readonly messages: readonly string[];
}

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

export async function readJSONFile(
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

export function hasRootExport(manifest: unknown): boolean {
  const published = field(field(manifest, 'publishConfig'), 'exports');
  return (
    field(field(manifest, 'exports'), '.') !== undefined || field(published, '.') !== undefined
  );
}

export async function rootlessCliReport(
  root: string,
  project: string,
  mode: 'check' | 'write',
): Promise<Result<RootlessReport, ApiReportUsageError> | undefined> {
  if (project !== 'cli') return undefined;
  const manifestPath = posix('packages', project, MANIFEST_FILE);
  const manifestFile = path.join(root, manifestPath);
  if (!existsSync(manifestFile)) return undefined;
  const manifest = await readJSONFile(manifestFile, manifestPath);
  if (manifest.kind !== 'ok') return manifest;
  if (hasRootExport(manifest.value)) return undefined;
  const packageName = field(manifest.value, 'name');
  if (packageName !== '@better-effect/cli') return undefined;
  const reportPath = reportPathOf(project, packageName);
  const committedFile = path.join(root, reportPath);
  const present = existsSync(committedFile);
  const report = (
    status: RootlessReport['status'],
    messages: readonly string[] = [],
  ): RootlessReport => ({ packageName, reportPath, status, diff: [], messages });
  if (mode === 'write') {
    rmSync(committedFile, { force: true });
    return ok(report(present ? 'written' : 'unchanged'));
  }
  if (!present) return ok(report('unchanged'));
  return ok(
    report('failed', [
      `${reportPath} is stale for ${packageName}: run pnpm nx run ${project}:${WRITE_TARGET} to remove it`,
    ]),
  );
}

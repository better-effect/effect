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

export interface Subject {
  readonly root: string;
  readonly project: string;
  readonly packageName: string;
  readonly entry: string;
  readonly reportPath: string;
  readonly subpath?: string;
}

const CODE_KEY = /^\.\/[a-z][a-z0-9-]*$/u;
const TYPES_PATH = /^\.\/dist\/[a-z][a-z0-9-]*\.d\.ts$/u;
const METADATA_KEY = './package.json';
const REPORT_OPEN = '\n```ts\n';
const REPORT_CLOSE = '\n```\n';
const NEEDS_TYPES =
  ' needs a name and a "types" entry in publishConfig.exports["."] or exports["."]';

function typesOf(exportsField: unknown): string | undefined {
  const types = field(field(exportsField, '.'), 'types');
  return typeof types === 'string' ? types : undefined;
}

function publishedMap(manifest: unknown): JSONRecord | undefined {
  const exportsMap = field(field(manifest, 'publishConfig'), 'exports');
  return isRecord(exportsMap) ? exportsMap : undefined;
}

function codeKeysOf(exportsMap: JSONRecord): readonly string[] {
  return Object.keys(exportsMap)
    .filter((key) => key !== METADATA_KEY)
    .toSorted((left, right) => Number(left > right) - Number(left < right));
}

function declarationEntry(project: string, types: string): string {
  return posix('packages', project, types.replace(/^\.\//u, ''));
}

function entryOnDisk(
  root: string,
  project: string,
  types: string,
): Result<string, ApiReportUsageError> {
  const entry = declarationEntry(project, types);
  if (existsSync(path.join(root, entry))) return ok(entry);
  return usage(`${entry} does not exist: run the build first`);
}

function subjectOf(
  root: string,
  project: string,
  packageName: string,
  entry: string,
  subpath?: string,
): Subject {
  const reportPath = reportPathOf(project, packageName);
  if (subpath === undefined) return { root, project, packageName, entry, reportPath };
  return { root, project, packageName, entry, reportPath, subpath };
}

function kitEntryOf(
  root: string,
  project: string,
  packageName: string,
  manifestPath: string,
  key: string,
  target: unknown,
): Result<Subject, ApiReportUsageError> {
  const types = field(target, 'types');
  const typesPath = typeof types === 'string' ? types : undefined;
  if (!CODE_KEY.test(key) || typesPath === undefined || !TYPES_PATH.test(typesPath)) {
    return usage(`${manifestPath} has an invalid published entry ${key}`);
  }
  const located = entryOnDisk(root, project, typesPath);
  if (located.kind !== 'ok') return located;
  return ok(subjectOf(root, project, packageName, located.value, key));
}

function kitSubjects(
  root: string,
  project: string,
  packageName: string,
  manifest: unknown,
  manifestPath: string,
): Result<readonly Subject[], ApiReportUsageError> {
  const exportsMap = publishedMap(manifest);
  const keys = exportsMap === undefined ? [] : codeKeysOf(exportsMap);
  if (exportsMap === undefined || keys.length === 0) {
    return usage(`${manifestPath} needs published code subpaths`);
  }
  const subjects: Subject[] = [];
  for (const key of keys) {
    const subject = kitEntryOf(root, project, packageName, manifestPath, key, exportsMap[key]);
    if (subject.kind !== 'ok') return subject;
    subjects.push(subject.value);
  }
  return ok(subjects);
}

export async function subjectsOf(
  root: string,
  project: string,
): Promise<Result<readonly Subject[], ApiReportUsageError>> {
  const manifestPath = posix('packages', project, MANIFEST_FILE);
  const manifestFile = path.join(root, manifestPath);
  if (!existsSync(manifestFile)) {
    return usage(`unknown project ${project}: ${manifestPath} does not exist`);
  }
  const manifest = await readJSONFile(manifestFile, manifestPath);
  if (manifest.kind !== 'ok') return manifest;
  const packageName = field(manifest.value, 'name');
  if (typeof packageName !== 'string') return usage(`${manifestPath}${NEEDS_TYPES}`);
  const kit =
    project === 'kit' && packageName === '@better-effect/kit' && !hasRootExport(manifest.value);
  if (kit) return kitSubjects(root, project, packageName, manifest.value, manifestPath);
  const published = typesOf(field(field(manifest.value, 'publishConfig'), 'exports'));
  const types = published ?? typesOf(field(manifest.value, 'exports'));
  if (types === undefined) return usage(`${manifestPath}${NEEDS_TYPES}`);
  const located = entryOnDisk(root, project, types);
  if (located.kind !== 'ok') return located;
  return ok([subjectOf(root, project, packageName, located.value)]);
}

export function reportPart(
  text: string,
): { readonly header: string; readonly block: string } | undefined {
  const openAt = text.indexOf(REPORT_OPEN);
  const closeAt = text.lastIndexOf(REPORT_CLOSE);
  if (openAt < 0 || closeAt < openAt || closeAt + REPORT_CLOSE.length !== text.length) {
    return undefined;
  }
  return {
    header: text.slice(0, openAt + REPORT_OPEN.length),
    block: text.slice(openAt + REPORT_OPEN.length, closeAt),
  };
}

export function kitReportText(header: string, lines: readonly string[]): string {
  return `${header}${lines.join('\n')}${REPORT_CLOSE}`;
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

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { gitSync } from '@better-effect/tools-io/git';
import { isRecord } from '@better-effect/kernel/guards';
import { ApiReportUsageError } from './api-report-error.ts';
import {
  MANIFEST_FILE,
  SCRIPT_PATH,
  WRITE_FLAG,
  WRITE_TARGET,
  field,
  posix,
  projectRootOf,
  readJSONFile,
  reportPathOf,
} from './api-report-settings.ts';
import type { JSONRecord } from './api-report-settings.ts';

const CHECK_TARGET = 'api-report';
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const REQUIRED_DEPENDS_ON: readonly string[] = ['build', '^build'];
const NX_FILE = 'nx.json';
const PROJECT_FILE = 'project.json';

type Checked<A> = Promise<Result<A, ApiReportUsageError>>;

function trackedFiles(root: string): Result<ReadonlySet<string>, ApiReportUsageError> {
  const listed = gitSync(root, ['ls-files', '-z']);
  if (listed.kind === 'failure') {
    const message = `git ls-files failed in ${root}: ${listed.error.message}`;
    return err(new ApiReportUsageError({ message }));
  }
  return listed.kind === 'ok' ? ok(new Set(listed.value.split('\0'))) : listed;
}

function isReportable(folder: string, manifest: unknown): boolean {
  const exports = field(manifest, 'exports');
  const publishedExports = field(field(manifest, 'publishConfig'), 'exports');
  const hasRootEntry =
    field(exports, '.') !== undefined || field(publishedExports, '.') !== undefined;
  if (hasRootEntry) return true;
  if (field(manifest, 'private') === true) return false;
  return field(manifest, 'name') !== '@better-effect/cli' && folder !== 'cli';
}

async function manifestOf(root: string, folder: string): Checked<unknown> {
  return await readJSONFile(
    path.join(projectRootOf(root, folder), MANIFEST_FILE),
    posix('packages', folder, MANIFEST_FILE),
  );
}

export async function reportedPackages(root: string): Checked<readonly string[]> {
  const packages = path.join(root, 'packages');
  if (!existsSync(packages)) {
    return ok([]);
  }
  const candidates = readdirSync(packages).filter((folder) =>
    existsSync(path.join(packages, folder, MANIFEST_FILE)),
  );
  const reportable: string[] = [];
  for (const folder of candidates) {
    const manifest = await manifestOf(root, folder);
    if (manifest.kind !== 'ok') return manifest;
    if (isReportable(folder, manifest.value)) {
      reportable.push(folder);
    }
  }
  return ok(reportable.toSorted());
}

async function targetDefaults(root: string): Checked<JSONRecord> {
  const file = path.join(root, NX_FILE);
  if (!existsSync(file)) {
    return ok({});
  }
  const parsed = await readJSONFile(file, NX_FILE);
  if (parsed.kind !== 'ok') return parsed;
  const defaults = field(parsed.value, 'targetDefaults');
  return ok(isRecord(defaults) ? defaults : {});
}

async function projectTargets(root: string, folder: string): Checked<JSONRecord | undefined> {
  const relative = posix('packages', folder, PROJECT_FILE);
  const file = path.join(root, relative);
  if (!existsSync(file)) {
    return ok(undefined);
  }
  const parsed = await readJSONFile(file, relative);
  if (parsed.kind !== 'ok') return parsed;
  const targets = field(parsed.value, 'targets');
  return ok(isRecord(targets) ? targets : {});
}

function effective(target: JSONRecord, defaults: JSONRecord, key: string): unknown {
  return field(target, key) ?? field(defaults, key);
}

function targetProblems(
  folder: string,
  name: string,
  target: unknown,
  defaults: JSONRecord,
): readonly string[] {
  const where = `packages/${folder}/${PROJECT_FILE}`;
  const flag = name === WRITE_TARGET ? ` ${WRITE_FLAG}` : '';
  const expected = `node ${SOURCE_CONDITION} ${SCRIPT_PATH} ${folder}${flag}`;
  if (!isRecord(target)) {
    return [`${where} has no "${name}" target: add it with the command "${expected}"`];
  }
  const problems: string[] = [];
  if (field(field(target, 'options'), 'command') !== expected) {
    problems.push(`target "${name}" of ${where} must run "${expected}"`);
  }
  const dependsOn = effective(target, defaults, 'dependsOn');
  const depends: readonly unknown[] = Array.isArray(dependsOn) ? dependsOn : [];
  if (!REQUIRED_DEPENDS_ON.every((dependency) => depends.includes(dependency))) {
    problems.push(
      `target "${name}" must depend on ${REQUIRED_DEPENDS_ON.join(' and ')}: set dependsOn in ${where} or in the "${name}" default of ${NX_FILE}`,
    );
  }
  if (name === WRITE_TARGET && effective(target, defaults, 'cache') !== false) {
    problems.push(
      `target "${name}" must set "cache": false, in ${where} or in the "${name}" default of ${NX_FILE}`,
    );
  }
  return problems;
}

async function folderProblems(
  root: string,
  folder: string,
  tracked: ReadonlySet<string>,
  defaults: JSONRecord,
): Checked<readonly string[]> {
  const manifest = await manifestOf(root, folder);
  if (manifest.kind !== 'ok') return manifest;
  const name = field(manifest.value, 'name');
  const packageName = typeof name === 'string' ? name : folder;
  const targets = await projectTargets(root, folder);
  if (targets.kind !== 'ok') return targets;
  const problems = [CHECK_TARGET, WRITE_TARGET].flatMap((target) => {
    const own = defaults[target];
    return targetProblems(folder, target, field(targets.value, target), isRecord(own) ? own : {});
  });
  const report = reportPathOf(folder, packageName);
  if (!tracked.has(report)) {
    problems.push(
      `${report} is not in git: run pnpm nx run ${folder}:${WRITE_TARGET} and add the report`,
    );
  }
  return ok(problems.map((problem) => `${packageName}: ${problem}`));
}

export async function reportProblems(root: string): Checked<readonly string[]> {
  const tracked = trackedFiles(root);
  if (tracked.kind !== 'ok') return tracked;
  const defaults = await targetDefaults(root);
  if (defaults.kind !== 'ok') return defaults;
  const folders = await reportedPackages(root);
  if (folders.kind !== 'ok') return folders;
  const problems: string[] = [];
  for (const folder of folders.value) {
    const found = await folderProblems(root, folder, tracked.value, defaults.value);
    if (found.kind !== 'ok') return found;
    problems.push(...found.value);
  }
  return ok(problems);
}

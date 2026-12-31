import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ok, settleSync } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { compareText } from './lint-api-signals-sites.ts';
import { isRecord } from '@better-effect/kernel/guards';
import { failed, METADATA_EXPORT, SOURCE_CONDITION } from './lint-api-model.ts';
import type { ApiCheckError, JSON as Manifest } from './lint-api-model.ts';
import type { ApiEntry, ApiRepository } from './lint-api-types.ts';
import { relativeFile } from './lint-api-symbols.ts';

type EntryScope = 'published' | 'all';

export const INTERNAL_SUBPATH = './internal';

function noCodeExports(scope: EntryScope, folder: string): string {
  const published = scope === 'published' ? 'published ' : '';
  return `no ${published}package under ${folder}/ has a code export: the API check has nothing to check`;
}

function packageFolders({ root, packages: folderOfPackages }: ApiRepository): readonly string[] {
  const packages = path.join(root, folderOfPackages);
  if (!existsSync(packages)) return [];
  return readdirSync(packages)
    .toSorted(compareText)
    .map((folder) => path.join(packages, folder))
    .filter((folder) => existsSync(path.join(folder, 'package.json')));
}

function shippedMap(manifest: Manifest): Manifest {
  const publish = manifest['publishConfig'];
  const map = (isRecord(publish) ? publish['exports'] : undefined) ?? manifest['exports'];
  return isRecord(map) ? map : {};
}

function sourceOf(manifest: Manifest, subpath: string): string | undefined {
  const workspace = manifest['exports'];
  const target = isRecord(workspace) ? workspace[subpath] : undefined;
  const source = isRecord(target) ? target[SOURCE_CONDITION] : undefined;
  return typeof source === 'string' ? source : undefined;
}

export function subjectOf(root: string, folder: string, subpath: string): string {
  return `${relativeFile(root, folder)}/package.json: export "${subpath}"`;
}

function toEntry(
  root: string,
  folder: string,
  manifest: Manifest,
  subpath: string,
): Result<ApiEntry, ApiCheckError> {
  const subject = subjectOf(root, folder, subpath);
  const source = sourceOf(manifest, subpath);
  if (source === undefined) {
    return failed(
      `${subject} has no ${SOURCE_CONDITION} condition: add one that points at its source file`,
    );
  }
  const file = path.resolve(folder, source);
  if (!existsSync(file)) {
    return failed(`${subject} points at ${relativeFile(root, file)}, which does not exist`);
  }
  const name = manifest['name'];
  return ok({
    packageName: typeof name === 'string' ? name : path.basename(folder),
    subpath,
    file,
  });
}

function codeEntries(
  root: string,
  folder: string,
  scope: EntryScope,
): Result<readonly ApiEntry[], ApiCheckError> {
  const read = settleSync((): unknown =>
    JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8')),
  );
  if (read.kind !== 'ok') return read;
  const manifest = read.value;
  if (!isRecord(manifest) || (scope === 'published' && manifest['private'] === true)) return ok([]);
  const entries: ApiEntry[] = [];
  const subpaths = Object.entries(shippedMap(manifest))
    .filter(([subpath]) => subpath !== INTERNAL_SUBPATH)
    .filter(([, target]) => !(typeof target === 'string' && METADATA_EXPORT.test(target)))
    .map(([subpath]) => subpath);
  for (const subpath of subpaths) {
    const entry = toEntry(root, folder, manifest, subpath);
    if (entry.kind !== 'ok') return entry;
    entries.push(entry.value);
  }
  return ok(entries);
}

function collectEntries(
  repository: ApiRepository,
  scope: EntryScope,
): Result<readonly ApiEntry[], ApiCheckError> {
  const entries: ApiEntry[] = [];
  for (const folder of packageFolders(repository)) {
    const found = codeEntries(repository.root, folder, scope);
    if (found.kind !== 'ok') return found;
    entries.push(...found.value);
  }
  if (entries.length === 0) {
    return failed(noCodeExports(scope, repository.packages));
  }
  return ok(entries);
}

export function publicEntries(
  repository: ApiRepository,
): Result<readonly ApiEntry[], ApiCheckError> {
  return collectEntries(repository, 'published');
}

export function checkedEntries(
  repository: ApiRepository,
): Result<readonly ApiEntry[], ApiCheckError> {
  return collectEntries(repository, 'all');
}

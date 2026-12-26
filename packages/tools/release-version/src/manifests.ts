import { ok } from '@better-effect/kernel';
import {
  listEntries,
  parseJson,
  pathExists,
  readText as readFileText,
  writeFile,
} from '@better-effect/tools-io';
import path from 'node:path';
import { GROUP_PREFIX, MANIFEST, MANIFEST_VERSION } from './constants.ts';
import type { ReleaseTree } from './constants.ts';
import { fail } from './errors.ts';
import type { Step } from './errors.ts';
import { isRecord } from '@better-effect/kernel/guards';

export type JSONRecord = Readonly<Record<string, unknown>>;

export interface Member {
  readonly file: string;
  readonly name: string;
  readonly version: string;
}

export function readText(root: string, file: string): Step<string> {
  const full = path.join(root, file);
  const there = pathExists(full);
  return there.kind === 'ok' && there.value ? readFileText(full) : fail(`${file} is missing`);
}

export function readJSON(root: string, file: string): Step<JSONRecord> {
  const text = readText(root, file);
  if (text.kind !== 'ok') return text;
  const value = parseJson(text.value, `${file} is not valid JSON`);
  if (value.kind !== 'ok') return value;
  return isRecord(value.value) ? ok(value.value) : fail(`${file} does not hold a JSON object`);
}

function childFolders(root: string, folder: string): Step<readonly string[]> {
  const entries = listEntries(path.join(root, folder));
  if (entries.kind !== 'ok') return entries;
  return ok(
    entries.value
      .filter((entry) => entry.kind === 'directory')
      .map((entry) => `${folder}/${entry.name}`),
  );
}

export function packageFolders(tree: ReleaseTree): Step<readonly string[]> {
  const folders: string[] = [];
  for (const group of tree.groups) {
    const found = childFolders(tree.root, group);
    if (found.kind !== 'ok') return found;
    folders.push(...found.value);
  }
  return ok(folders.toSorted((a, b) => a.localeCompare(b, 'en')));
}

export function members(tree: ReleaseTree): Step<readonly Member[]> {
  const { root } = tree;
  const folders = packageFolders(tree);
  if (folders.kind !== 'ok') return folders;
  const found: Member[] = [];
  for (const folder of folders.value) {
    const file = `${folder}/${MANIFEST}`;
    const there = pathExists(path.join(root, file));
    if (there.kind !== 'ok' || !there.value) continue;
    const manifest = readJSON(root, file);
    if (manifest.kind !== 'ok') return manifest;
    const { name, version, private: isPrivate } = manifest.value;
    if (isPrivate === true || typeof name !== 'string' || !name.startsWith(GROUP_PREFIX)) continue;
    if (typeof version !== 'string') return fail(`${file} has no version`);
    found.push({ file, name, version });
  }
  return ok(found);
}

export function readGroupVersion(tree: ReleaseTree): Step<string> {
  const group = members(tree);
  if (group.kind !== 'ok') return group;
  const [first] = group.value;
  if (first === undefined) {
    return fail(`no public ${GROUP_PREFIX}* package under ${tree.groups.join(', ')}`);
  }
  if (group.value.some((member) => member.version !== first.version)) {
    const list = group.value.map((member) => `${member.name}@${member.version}`).join(', ');
    return fail(`the packages of the fixed group hold different versions: ${list}`);
  }
  return ok(first.version);
}

export function writeManifestVersion(root: string, file: string, version: string): Step<void> {
  const text = readText(root, file);
  if (text.kind !== 'ok') return text;
  const written = writeFile(
    path.join(root, file),
    text.value.replace(MANIFEST_VERSION, `$1${version}$2`),
  );
  if (written.kind !== 'ok') return written;
  const manifest = readJSON(root, file);
  if (manifest.kind !== 'ok') return manifest;
  return manifest.value['version'] === version
    ? ok(undefined)
    : fail(`${file}: the first "version" in the file is not the package version`);
}

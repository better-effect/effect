import { ok } from '@better-effect/kernel';
import path from 'node:path';
import { listDirectory, pathExists, readFileText, writeFileBytes } from './airlocks/file-system.ts';
import { parseJson } from './airlocks/json.ts';
import { GROUP_PREFIX, MANIFEST, MANIFEST_VERSION, PACKAGES_DIR, TOOLS_DIR } from './constants.ts';
import { fail } from './errors.ts';
import type { Step } from './errors.ts';

export type Json = Readonly<Record<string, unknown>>;

export interface Member {
  readonly file: string;
  readonly name: string;
  readonly version: string;
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readText(root: string, file: string): Step<string> {
  const full = path.join(root, file);
  return pathExists(full) ? readFileText(full) : fail(`${file} is missing`);
}

export function readJson(root: string, file: string): Step<Json> {
  const text = readText(root, file);
  if (text.kind !== 'ok') return text;
  const value = parseJson(text.value, file);
  if (value.kind !== 'ok') return value;
  return isRecord(value.value) ? ok(value.value) : fail(`${file} does not hold a JSON object`);
}

function childFolders(root: string, folder: string): Step<readonly string[]> {
  const full = path.join(root, folder);
  if (!pathExists(full)) return ok([]);
  const entries = listDirectory(full);
  if (entries.kind !== 'ok') return entries;
  return ok(
    entries.value.filter((entry) => entry.isDirectory()).map((entry) => `${folder}/${entry.name}`),
  );
}

export function packageFolders(root: string): Step<readonly string[]> {
  const direct = childFolders(root, PACKAGES_DIR);
  if (direct.kind !== 'ok') return direct;
  const nested = childFolders(root, TOOLS_DIR);
  if (nested.kind !== 'ok') return nested;
  return ok([...direct.value, ...nested.value].toSorted((a, b) => a.localeCompare(b, 'en')));
}

export function members(root: string): Step<readonly Member[]> {
  const folders = packageFolders(root);
  if (folders.kind !== 'ok') return folders;
  const found: Member[] = [];
  for (const folder of folders.value) {
    const file = `${folder}/${MANIFEST}`;
    if (!pathExists(path.join(root, file))) continue;
    const manifest = readJson(root, file);
    if (manifest.kind !== 'ok') return manifest;
    const { name, version, private: isPrivate } = manifest.value;
    if (isPrivate === true || typeof name !== 'string' || !name.startsWith(GROUP_PREFIX)) continue;
    if (typeof version !== 'string') return fail(`${file} has no version`);
    found.push({ file, name, version });
  }
  return ok(found);
}

export function readGroupVersion(root: string): Step<string> {
  const group = members(root);
  if (group.kind !== 'ok') return group;
  const [first] = group.value;
  if (first === undefined) return fail(`no public ${GROUP_PREFIX}* package under packages/`);
  if (group.value.some((member) => member.version !== first.version)) {
    const list = group.value.map((member) => `${member.name}@${member.version}`).join(', ');
    return fail(`the packages of the fixed group hold different versions: ${list}`);
  }
  return ok(first.version);
}

export function writeManifestVersion(root: string, file: string, version: string): Step<void> {
  const text = readText(root, file);
  if (text.kind !== 'ok') return text;
  const written = writeFileBytes(
    path.join(root, file),
    text.value.replace(MANIFEST_VERSION, `$1${version}$2`),
  );
  if (written.kind !== 'ok') return written;
  const manifest = readJson(root, file);
  if (manifest.kind !== 'ok') return manifest;
  return manifest.value['version'] === version
    ? ok(undefined)
    : fail(`${file}: the first "version" in the file is not the package version`);
}

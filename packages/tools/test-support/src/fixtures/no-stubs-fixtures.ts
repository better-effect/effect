import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isRecord as isJson } from '@better-effect/kernel/guards';
import { removeTemporaryFolders, temporaryFolder } from './temporary-folders.ts';

const TREE_GROUP = 'no-stubs';

export function cleanRoots(): void {
  removeTemporaryFolders(TREE_GROUP);
}

export function makeTree(files: Readonly<Record<string, string>>): string {
  const root = temporaryFolder(TREE_GROUP);
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(root, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return root;
}

export type JSONValue = Readonly<Record<string, unknown>>;

export function jsonAt(value: unknown, field: string): JSONValue {
  if (!isJson(value)) assert.fail(`${field} is no object`);
  return value;
}

export function readRepo(root: string, file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

export function readRepoJSON(root: string, file: string): JSONValue {
  const parsed: unknown = JSON.parse(readRepo(root, file));
  return jsonAt(parsed, file);
}

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
export const DECLARATION_PATH = 'tools/scripts/not-implemented.d.ts';
export const DECLARATION = path.join(REPO_ROOT, DECLARATION_PATH);

export const DECLARED = 'declare function notImplemented(...unused: readonly unknown[]): Error;';

const roots: string[] = [];

export function cleanRoots(): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
}

export function makeTree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'no-stubs-'));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(root, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return root;
}

export type Json = Readonly<Record<string, unknown>>;

const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function jsonAt(value: unknown, field: string): Json {
  if (!isJson(value)) assert.fail(`${field} is no object`);
  return value;
}

export function readRepo(file: string): string {
  return readFileSync(path.join(REPO_ROOT, file), 'utf8');
}

export function readRepoJson(file: string): Json {
  const parsed: unknown = JSON.parse(readRepo(file));
  return jsonAt(parsed, file);
}

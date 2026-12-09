import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { panic } from '../../src/panic.ts';

export type JsonObject = Readonly<Record<string, unknown>>;

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readText(path: string): string {
  return readFileSync(path, 'utf8');
}

export function parseJsonObject(text: string): JsonObject {
  const parsed: unknown = JSON.parse(text);
  if (!isJsonObject(parsed)) return panic(new TypeError('expected a JSON object'));
  return parsed;
}

export function readJson(path: string): JsonObject {
  return parseJsonObject(readText(path));
}

export function pathExists(path: string): boolean {
  return existsSync(path);
}

export function typescriptFilesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return typescriptFilesUnder(join(dir, entry.name));
    return entry.name.endsWith('.ts') ? [join(dir, entry.name)] : [];
  });
}

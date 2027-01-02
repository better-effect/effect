import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { toJSON } from './templates.ts';

export const ROOT_CONFIG_FILE = 'tsconfig.json';

function referencePath(reference: unknown): string | undefined {
  if (typeof reference !== 'object' || reference === null) {
    return undefined;
  }
  const value: unknown = Object.fromEntries(Object.entries(reference))['path'];
  return typeof value === 'string' ? value : undefined;
}

export async function addRootReference(
  tsconfigText: string,
  packageFolder: string,
): Promise<Result<string, ScriptIoError>> {
  const parsed = await parseJson(tsconfigText, ROOT_CONFIG_FILE);
  if (parsed.kind !== 'ok') return parsed;
  if (typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) {
    return err(new ScriptIoError({ message: 'root tsconfig.json must be a JSON object' }));
  }
  const root: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(parsed.value));
  const existing: unknown = root['references'];
  const paths = new Set<string>();
  const listed: readonly unknown[] = Array.isArray(existing) ? existing : [];
  for (const reference of listed) {
    const value = referencePath(reference);
    if (value !== undefined) paths.add(value);
  }
  paths.add(`./${packageFolder}`);
  const references = [...paths].toSorted().map((entry) => ({ path: entry }));
  return ok(toJSON({ ...root, references }));
}

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { readText } from '@better-effect/tools-io/script-io';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import type { RenderedFile } from './package-options.ts';
import { addRootReference, ROOT_CONFIG_FILE } from './root-reference.ts';

export function writePackage(cwd: string, files: readonly RenderedFile[]): void {
  for (const file of files) {
    const full = path.join(cwd, file.path);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, file.content);
  }
}

export async function updateRootConfig(
  cwd: string,
  packageFolder: string,
): Promise<Result<void, ScriptIoError>> {
  const rootConfig = path.join(cwd, ROOT_CONFIG_FILE);
  const text = await readText(rootConfig, ROOT_CONFIG_FILE);
  if (text.kind !== 'ok') return text;
  const updated = await addRootReference(text.value, packageFolder);
  if (updated.kind !== 'ok') return updated;
  writeFileSync(rootConfig, updated.value);
  return ok(undefined);
}

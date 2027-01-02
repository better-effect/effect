import { posix } from 'node:path';
import { notImplemented, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isRecord } from '../kit/ast.ts';
import type { BorderConfigError } from '../kit/border-config-error.ts';
import { parseJsonText, readProjectFile } from './project-files.ts';

const MANIFEST = 'package.json';

function nameIn(manifest: string): SyncResult<string | undefined, never> {
  const read = readProjectFile(manifest);
  if (read.kind !== 'ok' || read.value === undefined) return ok(undefined);
  const parsed = parseJsonText(read.value, manifest);
  const name = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['name'] : undefined;
  return ok(typeof name === 'string' ? name : undefined);
}

function hasManifest(folder: string): SyncResult<boolean, never> {
  const read = readProjectFile(posix.join(folder, MANIFEST));
  return ok(read.kind === 'ok' && read.value !== undefined);
}

export const nearestPackageName: (
  file: string,
) => SyncResult<string | undefined, BorderConfigError> = notImplemented;

export function packageNameOf(file: string): SyncResult<string | undefined, never> {
  let folder = posix.dirname(file.replaceAll('\\', '/'));
  for (;;) {
    const found = hasManifest(folder);
    if (found.kind === 'ok' && found.value) return nameIn(posix.join(folder, MANIFEST));
    const parent = posix.dirname(folder);
    if (parent === folder) return ok(undefined);
    folder = parent;
  }
}

import { posix } from 'node:path';
import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isRecord } from '../kit/ast.ts';
import type { BorderConfigError } from '../kit/border-config-error.ts';
import { parseJsonText, readProjectFile } from './project-files.ts';

const MANIFEST = 'package.json';

type Hit = { readonly name: string | undefined } | undefined;
type NameRead = SyncResult<string | undefined, BorderConfigError>;

function hitIn(text: string, manifest: string): SyncResult<Hit, BorderConfigError> {
  const parsed = parseJsonText(text, manifest);
  if (parsed.kind !== 'ok') return parsed;
  const name = isRecord(parsed.value) ? parsed.value['name'] : undefined;
  return ok({ name: typeof name === 'string' ? name : undefined });
}

function presentName(manifest: string): SyncResult<Hit, never> {
  const read = readProjectFile(manifest);
  if (read.kind !== 'ok' || read.value === undefined) return ok(undefined);
  const hit = hitIn(read.value, manifest);
  return hit.kind === 'ok' ? hit : ok({ name: undefined });
}

function manifestName(manifest: string): SyncResult<Hit, BorderConfigError> {
  const read = readProjectFile(manifest);
  if (read.kind !== 'ok') return read;
  return read.value === undefined ? ok(undefined) : hitIn(read.value, manifest);
}

function fromAncestors<Failure>(
  file: string,
  look: (manifest: string) => SyncResult<Hit, Failure>,
): SyncResult<string | undefined, Failure> {
  let folder = posix.dirname(file.replaceAll('\\', '/'));
  for (;;) {
    const found = look(posix.join(folder, MANIFEST));
    if (found.kind !== 'ok') return found;
    if (found.value !== undefined) return ok(found.value.name);
    const parent = posix.dirname(folder);
    if (parent === folder) return ok(undefined);
    folder = parent;
  }
}

export function nearestPackageName(file: string): NameRead {
  return fromAncestors(file, manifestName);
}

export function packageNameOf(file: string): SyncResult<string | undefined, never> {
  return fromAncestors(file, presentName);
}

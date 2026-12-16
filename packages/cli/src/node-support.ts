import type { Stats } from 'node:fs';
import { mkdir, open, rm } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';
import { causeOf, panic } from '@better-effect/core';
import { errorCode } from '@better-effect/kernel/guards';
import { attempt } from './airlocks/attempt.ts';
import { incompleteFileError } from './atomic-write.ts';
import type { EntryKind } from './dist-scan.ts';

const MISSING_PATH_CODES: readonly string[] = Object.freeze(['ENOENT', 'ENOTDIR']);

export function isMissingPath(thrown: unknown): boolean {
  const code = errorCode(thrown);
  return code !== undefined && MISSING_PATH_CODES.includes(code);
}

export function isNotDirectory(thrown: unknown): boolean {
  return errorCode(thrown) === 'ENOTDIR';
}

export async function makeParent(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
}

export function kindOf(stats: Stats): EntryKind {
  if (stats.isFile()) return 'file';
  return stats.isDirectory() ? 'directory' : 'other';
}

export interface ExclusiveWriteSteps {
  readonly writeContent: (handle: FileHandle, content: string) => Promise<void>;
  readonly remove: (path: string) => Promise<void>;
}

export const EXCLUSIVE_WRITE_STEPS: ExclusiveWriteSteps = Object.freeze<ExclusiveWriteSteps>({
  writeContent: async (handle, content) => handle.writeFile(content, 'utf8'),
  remove: async (path) => rm(path, { force: true }),
});

export async function writeExclusive(
  path: string,
  content: string,
  steps: Partial<ExclusiveWriteSteps> = {},
): Promise<void> {
  const { writeContent, remove } = { ...EXCLUSIVE_WRITE_STEPS, ...steps };
  const handle = await open(path, 'wx');
  const written = await attempt(async () => {
    await writeContent(handle, content);
    await handle.close();
  });
  if (written.kind === 'ok') return;
  await attempt(async () => handle.close());
  const removed = await attempt(async () => remove(path));
  return panic(
    removed.kind === 'ok'
      ? causeOf(written)
      : incompleteFileError(path, causeOf(written), causeOf(removed)),
  );
}

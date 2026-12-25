import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { pathExists } from './airlocks/entry-io.ts';
import { RepoRootNotFoundError } from './errors.ts';

export const GIT_ENTRY = '.git';

function search(folder: string, start: string): Result<string, RepoRootNotFoundError> {
  const found = pathExists(path.join(folder, GIT_ENTRY));
  if (found.kind !== 'ok') return found;
  if (found.value) return ok(folder);
  const parent = path.dirname(folder);
  if (parent === folder) {
    return err(
      new RepoRootNotFoundError({
        cwd: start,
        message: `no ${GIT_ENTRY} entry in ${start} or any folder above it`,
      }),
    );
  }
  return search(parent, start);
}

export function findRepoRoot(cwd: string): Result<string, RepoRootNotFoundError> {
  const start = path.resolve(cwd);
  return search(start, start);
}

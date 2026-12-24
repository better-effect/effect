import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { RepoRootNotFoundError } from './errors.ts';

export const GIT_ENTRY = '.git';

export const findRepoRoot: (cwd: string) => Result<string, RepoRootNotFoundError> = notImplemented;

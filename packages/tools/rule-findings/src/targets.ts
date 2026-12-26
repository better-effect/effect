import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { RuleFindingsError } from './errors.ts';
import type { HostName, ProjectFile } from './model.ts';

export const lintPathsOf: (
  host: HostName,
  projects: readonly ProjectFile[],
) => SyncResult<readonly string[], RuleFindingsError> = notImplemented;

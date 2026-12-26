import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { ToolIoError } from '@better-effect/tools-io';

export const dropIncompleteBuildInfo: (
  args: readonly string[],
  cwd: string,
) => SyncResult<readonly string[], ToolIoError> = notImplemented;

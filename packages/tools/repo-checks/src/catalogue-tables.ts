import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { ToolIoError } from '@better-effect/tools-io';

export const syncCatalogueTables: (
  guideFile: string,
  matrixFile: string,
  mode: 'check' | 'write',
) => SyncResult<void, ToolIoError> = notImplemented;

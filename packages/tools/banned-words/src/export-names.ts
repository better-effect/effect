import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { Exception, ExportNameHit, Report } from './model.ts';
import type { ExceptionsError } from './errors.ts';

export const parseExceptions: (text: string) => SyncResult<readonly Exception[], ExceptionsError> =
  notImplemented;

export const exportNameHits: (
  reports: readonly Report[],
  exceptions: readonly Exception[],
) => readonly ExportNameHit[] = notImplemented;

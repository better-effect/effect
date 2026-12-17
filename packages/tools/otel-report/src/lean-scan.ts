import { notImplemented } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import type { OtelReportError } from './errors.ts';
import type { LeanScan, ScanFile, ScanJob } from './lean-model.ts';

export const scanFile: (job: ScanJob) => SyncResult<ScanFile, OtelReportError> = notImplemented;

export const leanScan: (directory: string, since: number, now: number) => Op<LeanScan> =
  notImplemented;

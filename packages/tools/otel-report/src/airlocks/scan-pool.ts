import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { OtelReportError } from '../errors.ts';
import type { ScanFile, ScanJob } from '../lean-model.ts';

export interface ScanRun {
  readonly answers: readonly SyncResult<ScanFile, OtelReportError>[];
  readonly threads: number;
}

export const scanInThreads: (jobs: readonly ScanJob[]) => Promise<ScanRun> = notImplemented;

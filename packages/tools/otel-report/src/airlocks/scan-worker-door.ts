import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { OtelReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';

export function startScanWorker(): SyncResult<Worker, OtelReportError> {
  return airlockSync(() => new Worker(join(import.meta.dirname, 'scan-worker.ts')), failureOf);
}

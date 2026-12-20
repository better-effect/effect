import { Worker } from 'node:worker_threads';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { OtelReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';

export function startScanWorker(script: string): SyncResult<Worker, OtelReportError> {
  return airlockSync(() => new Worker(script), failureOf);
}

import type { MessagePort } from 'node:worker_threads';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import type { OtelReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';
import { answerMessage, jobOfMessage } from '../lean-wire.ts';
import { scanFile } from './scan-file.ts';

export function serveScan(
  entries: readonly HarnessTelemetry[],
  port: MessagePort | null,
): SyncResult<void, OtelReportError> {
  return airlockSync(() => {
    if (port === null) return;
    port.on('message', (message: unknown) => {
      const job = jobOfMessage(message);
      if (job === undefined) {
        port.close();
        return;
      }
      port.postMessage(answerMessage(job.index, scanFile(entries, job.value)));
    });
  }, failureOf);
}

import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { HarnessTelemetry, UsageEvent } from '@better-effect/zf-harness-contract/otel';
import type { OtelReportError } from '../errors.ts';
import type { PromptLine, ScanFile, ScanJob } from '../lean-model.ts';
import { logMarks, logReader, traceReader } from '../scan-lines.ts';
import { traceUsageMarks } from '../usage.ts';
import { readMarkedLines } from './otel-files.ts';

export function scanFile(
  entries: readonly HarnessTelemetry[],
  job: ScanJob,
): SyncResult<ScanFile, OtelReportError> {
  const prompts: PromptLine[] = [];
  const usage: UsageEvent[] = [];
  const read =
    job.kind === 'logs'
      ? readMarkedLines(job.file, logMarks(entries), logReader(entries, job.since, prompts, usage))
      : readMarkedLines(job.file, traceUsageMarks(entries), traceReader(entries, job.since, usage));
  return read.kind === 'ok' ? ok({ prompts, usage }) : read;
}

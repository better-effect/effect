import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { OtelReportError } from '../errors.ts';
import type { PromptLine, ScanFile, ScanJob } from '../lean-model.ts';
import { LOG_MARKS, logReader, traceReader } from '../scan-lines.ts';
import type { UsageEvent } from '../model.ts';
import { TRACE_USAGE_MARKS } from '../usage.ts';
import { readMarkedLines } from './otel-files.ts';

export function scanFile(job: ScanJob): SyncResult<ScanFile, OtelReportError> {
  const prompts: PromptLine[] = [];
  const usage: UsageEvent[] = [];
  const read =
    job.kind === 'logs'
      ? readMarkedLines(job.file, LOG_MARKS, logReader(job.since, prompts, usage))
      : readMarkedLines(job.file, TRACE_USAGE_MARKS, traceReader(job.since, usage));
  return read.kind === 'ok' ? ok({ prompts, usage }) : read;
}

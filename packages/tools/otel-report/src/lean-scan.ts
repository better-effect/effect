import { op } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import { logFilesSince, traceFilesSince } from './airlocks/otel-files.ts';
import { scanInThreads } from './airlocks/scan-pool.ts';
import type { ScanRun } from './airlocks/scan-pool.ts';
import type { OtelReportError } from './errors.ts';
import { baseEvent } from './events.ts';
import type { LeanScan, PromptLine, ScanJob, ScanKind } from './lean-model.ts';
import type { SessionEvent } from './model.ts';
import { DEFAULT_LIMITS, sessionFolder } from './sessions.ts';
import { mergedUsage } from './usage.ts';
import type { UsageEvent } from './usage.ts';

function jobsOf(
  kind: ScanKind,
  files: SyncResult<readonly string[], OtelReportError>,
  since: number,
): readonly ScanJob[] {
  return files.kind === 'ok' ? files.value.map((file) => ({ kind, file, since })) : [];
}

function promptEvent(prompt: PromptLine): SessionEvent {
  return {
    ...baseEvent(prompt.harness, prompt.sessionID, prompt.time),
    kind: 'prompt',
    text: prompt.text,
  };
}

function leanOf(run: ScanRun, jobs: readonly ScanJob[], now: number): LeanScan {
  const logUsage: UsageEvent[] = [];
  const traceUsage: UsageEvent[] = [];
  const prompts: PromptLine[] = [];
  let logsRead = jobs.some((job) => job.kind === 'logs');
  for (const [index, job] of jobs.entries()) {
    const answer = run.answers[index];
    if (answer?.kind !== 'ok') {
      logsRead &&= job.kind !== 'logs';
      continue;
    }
    if (job.kind === 'traces') traceUsage.push(...answer.value.usage);
    else if (logsRead) {
      logUsage.push(...answer.value.usage);
      prompts.push(...answer.value.prompts);
    }
  }
  const folder = sessionFolder();
  if (logsRead) {
    for (const event of prompts
      .map((prompt) => promptEvent(prompt))
      .toSorted((first, second) => first.time - second.time)) {
      folder.add(event);
    }
  }
  const traces = traceUsage.toSorted((first, second) => first.time - second.time);
  return { sessions: folder.sessions(now, DEFAULT_LIMITS), usage: mergedUsage(logUsage, traces) };
}

export const leanScan = (directory: string, since: number, now: number): Op<LeanScan> =>
  op('lean-scan')(async (ctx) => {
    const jobs = [
      ...jobsOf('logs', logFilesSince(directory, since), since),
      ...jobsOf('traces', traceFilesSince(directory, since), since),
    ];
    const run = await ctx.use(op('scan-in-threads')(async () => await scanInThreads(jobs)));
    return leanOf(run, jobs, now);
  });

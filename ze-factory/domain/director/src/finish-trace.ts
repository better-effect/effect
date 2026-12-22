import type { OffPath, Usage, RunOutcome, StepSpan } from '@better-effect/zf-model';
import { traceText } from '@better-effect/zf-process-rules';
import type { TraceRecord } from '@better-effect/zf-process-rules';

export const SUMMARY_MAX = 500;
const CUT_MARK = '[cut]';

function summaryLine(summary: string): string {
  const one = summary.replaceAll(/\s+/gu, ' ').trim();
  return `summary: ${one.length > SUMMARY_MAX ? `${one.slice(0, SUMMARY_MAX - CUT_MARK.length)}${CUT_MARK}` : one}`;
}

export interface TraceInput {
  readonly agentId: string;
  readonly model: string;
  readonly runId: string;
  readonly outcome: RunOutcome;
  readonly offPath: readonly OffPath[];
  readonly usage: Usage;
  readonly record: TraceRecord;
  readonly steps: readonly StepSpan[];
  readonly read: readonly string[];
  readonly selfCheck: string;
  readonly cause: string | undefined;
  readonly summary: string | undefined;
  readonly kept: readonly string[];
  readonly route: string | undefined;
  readonly retry: string | undefined;
  readonly stop: string | undefined;
  readonly processFolder: string;
}

export function traceBody(i: TraceInput): string {
  return traceText({
    worker: i.agentId,
    model: i.model,
    run: i.runId,
    outcome: i.outcome,
    offPath: i.offPath.length,
    usage: i.usage,
    record: i.record,
    steps: i.steps,
    read: i.read.map((file) => {
      const prefix = `${i.processFolder}/`;
      return file.startsWith(prefix) ? file.slice(prefix.length) : file;
    }),
    extra: [
      ...i.offPath.map((entry) => `${entry.kind} in ${entry.file}: ${entry.missing}`),
      `self-check: ${i.selfCheck}`,
      ...(i.cause === undefined ? [] : [`cause: ${i.cause}`]),
      ...(i.summary === undefined || i.summary.trim() === '' ? [] : [summaryLine(i.summary)]),
      ...i.kept,
      ...(i.route === undefined ? [] : [`route: ${i.route}`]),
      ...(i.retry === undefined ? [] : [i.retry]),
      ...(i.stop === undefined ? [] : [i.stop]),
    ],
  });
}

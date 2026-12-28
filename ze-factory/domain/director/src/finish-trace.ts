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

export const TRACE_MAX = 60_000;

interface Kept {
  readonly read: number;
  readonly off: number;
}

function folderless(i: TraceInput, file: string): string {
  const prefix = `${i.processFolder}/`;
  return file.startsWith(prefix) ? file.slice(prefix.length) : file;
}

function bodyOf(i: TraceInput, kept: Kept): string {
  const cut = i.read.length - kept.read + (i.offPath.length - kept.off);
  return traceText({
    worker: i.agentId,
    model: i.model,
    run: i.runId,
    outcome: i.outcome,
    offPath: i.offPath.length,
    usage: i.usage,
    record: i.record,
    steps: i.steps,
    read: i.read.slice(0, kept.read).map((file) => folderless(i, file)),
    extra: [
      ...i.offPath
        .slice(0, kept.off)
        .map((entry) => `${entry.kind} in ${entry.file}: ${entry.missing}`),
      `self-check: ${i.selfCheck}`,
      ...(i.cause === undefined ? [] : [`cause: ${i.cause}`]),
      ...(i.summary === undefined || i.summary.trim() === '' ? [] : [summaryLine(i.summary)]),
      ...i.kept,
      ...(i.route === undefined ? [] : [`route: ${i.route}`]),
      ...(i.retry === undefined ? [] : [i.retry]),
      ...(i.stop === undefined ? [] : [i.stop]),
      ...(cut === 0 ? [] : [`[cut ${String(cut)} entries]`]),
    ],
  });
}

function halved(kept: Kept): Kept {
  return { read: Math.floor(kept.read / 2), off: Math.floor(kept.off / 2) };
}

export function traceBody(i: TraceInput): string {
  let kept: Kept = { read: i.read.length, off: i.offPath.length };
  let body = bodyOf(i, kept);
  while (body.length > TRACE_MAX && (kept.read > 0 || kept.off > 0)) {
    kept = halved(kept);
    body = bodyOf(i, kept);
  }
  if (body.length <= TRACE_MAX) return body;
  return `${body.slice(0, TRACE_MAX - CUT_MARK.length)}${CUT_MARK}`;
}

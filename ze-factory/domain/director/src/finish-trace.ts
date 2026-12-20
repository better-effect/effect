import type { OffPath, Usage } from '@better-effect/zf-model/internal/documents.ts';
import { traceText } from '@better-effect/zf-process-rules/internal/markers.ts';
import type { RunOutcome } from '@better-effect/zf-model/internal/model.ts';

export interface TraceInput {
  readonly agentId: string;
  readonly model: string;
  readonly runId: string;
  readonly outcome: RunOutcome;
  readonly offPath: readonly OffPath[];
  readonly usage: Usage;
  readonly read: readonly string[];
  readonly selfCheck: string;
  readonly cause: string | undefined;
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
    tokens: i.usage.tokens,
    cost: i.usage.cost,
    read: i.read.map((file) => {
      const prefix = `${i.processFolder}/`;
      return file.startsWith(prefix) ? file.slice(prefix.length) : file;
    }),
    extra: [
      ...i.offPath.map((entry) => `${entry.kind} in ${entry.file}: ${entry.missing}`),
      `self-check: ${i.selfCheck}`,
      ...(i.cause === undefined ? [] : [`cause: ${i.cause}`]),
      ...i.kept,
      ...(i.route === undefined ? [] : [`route: ${i.route}`]),
      ...(i.retry === undefined ? [] : [i.retry]),
      ...(i.stop === undefined ? [] : [i.stop]),
    ],
  });
}

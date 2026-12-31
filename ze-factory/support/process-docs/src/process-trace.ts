import { causeOf } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { readProcessDocs } from './files.ts';
import { LAYOUT_USAGE, layoutArgs } from './layout-args.ts';
import { placesOf } from './model.ts';
import { EXIT_PASS, EXIT_USAGE } from './process-docs.ts';
import type { Outcome } from './process-docs.ts';
import { readSessionLogs } from './trace-files.ts';
import { traceReport } from './trace.ts';
import type { SessionTrace } from './trace.ts';

export const TRACE_USAGE = `usage: process-trace ${LAYOUT_USAGE} <folder with one log file for each session>`;
export const TRACE_PREFIX = 'process-trace:';

const sessionLines = (trace: SessionTrace): readonly string[] => [
  `${TRACE_PREFIX} ${trace.session}: read=${String(trace.path.length)} off-path=${String(trace.offPath.length)} loops=${String(trace.loops.length)} lines=${String(trace.loadedLines)}`,
  ...trace.offPath.map((file) => `  off-path: ${file}`),
  ...trace.loops.map((file) => `  loop: ${file}`),
];

export function runTrace(args: readonly string[], root: string): Outcome {
  const parsed = layoutArgs(args);
  const [folder, ...rest] = parsed?.rest ?? [];
  if (parsed === undefined || folder === undefined || rest.length > 0) {
    return { code: EXIT_USAGE, lines: [TRACE_USAGE] };
  }
  const { layout } = parsed;
  const docs = readProcessDocs(root, layout);
  if (docs.kind !== 'ok') {
    return { code: EXIT_USAGE, lines: [`${TRACE_PREFIX} ${errorMessage(causeOf(docs))}`] };
  }
  const reads = readSessionLogs(folder, layout);
  if (reads.kind !== 'ok') {
    return { code: EXIT_USAGE, lines: [`${TRACE_PREFIX} ${errorMessage(causeOf(reads))}`] };
  }
  const report = traceReport(docs.value, reads.value, placesOf(layout));
  return {
    code: EXIT_PASS,
    lines: [
      ...report.sessions.flatMap((trace) => sessionLines(trace)),
      `${TRACE_PREFIX} never read: ${String(report.neverRead.length)} of ${String(report.liveCount)}`,
      ...report.neverRead.map((file) => `  ${file}`),
    ],
  };
}

export function mainTrace(args: readonly string[], root: string): number {
  const outcome = runTrace(args, root);
  const print = outcome.code === EXIT_PASS ? console.log : console.error;
  print(outcome.lines.join('\n'));
  return outcome.code;
}

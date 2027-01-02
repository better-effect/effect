import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { logFilesSince, readLines, traceFilesSince } from './airlocks/otel-files.ts';

export function scanLines(files: readonly string[], onLine: (line: string) => void): Op<void> {
  return op('scan-lines')(async ({ signal }) => {
    for (const file of files) {
      if (signal.aborted) return;
      await yieldNow();
      readLines(file, onLine);
    }
  });
}

export function scanWindow(
  directory: string,
  since: number,
  onLog: (line: string) => void,
  onTrace: (line: string) => void,
): Op<void> {
  return op('scan-window')(async (ctx) => {
    const logs = logFilesSince(directory, since);
    const traces = traceFilesSince(directory, since);
    await ctx.use(scanLines(logs.kind === 'ok' ? logs.value : [], onLog));
    await ctx.use(scanLines(traces.kind === 'ok' ? traces.value : [], onTrace));
  });
}

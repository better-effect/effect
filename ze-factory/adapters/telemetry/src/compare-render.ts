import { fileCounts, hasDeviation } from './compare.ts';
import type { ReadComparison, SessionTelemetry } from './model.ts';

export const SHOWN_COUNTS = 15;

export function comparisonLines(
  comparison: ReadComparison | undefined,
  entryFile: string,
): readonly string[] {
  if (comparison === undefined) return [];
  if (comparison.entry === undefined) {
    return ['  compare: no entry (the session read no task file of this process)'];
  }
  const head = `  compare: entry ${comparison.entry}, reached step ${String(comparison.reachedSteps)} of ${String(comparison.steps)}${comparison.agentsRead ? '' : `, ${entryFile} not read`}`;
  if (!hasDeviation(comparison)) return [head, '    follows the path'];
  return [
    head,
    ...comparison.skipped.map((file) => `    skipped: ${file}`),
    ...comparison.twoBranches.map(
      (found) => `    two branches of ${found.route}: ${found.branches.join(', ')}`,
    ),
    ...comparison.offPath.map((file) => `    off the path: ${file}`),
    ...comparison.outOfOrder.map(
      (found) => `    out of order: ${found.file} before ${found.before}`,
    ),
  ];
}

export function comparisonSummary(sessions: readonly SessionTelemetry[]): readonly string[] {
  const entered = sessions.filter((session) => session.compare?.entry !== undefined);
  const deviating = entered.filter(
    (session) => session.compare !== undefined && hasDeviation(session.compare),
  );
  const counts = fileCounts(sessions);
  return [
    `compare: ${String(entered.length)} sessions with an entry task, ${String(deviating.length)} with a deviation`,
    ...counts
      .slice(0, SHOWN_COUNTS)
      .map(
        (count) =>
          `  skipped ${String(count.skipped)}  off-path ${String(count.offPath)}  ${count.file}`,
      ),
    ...(counts.length > SHOWN_COUNTS
      ? [`  and ${String(counts.length - SHOWN_COUNTS)} more files`]
      : []),
  ];
}

import type { PickTrace, Progress } from '@better-effect/tools-pick';

export interface PickRefusals {
  readonly trace: PickTrace;
  readonly counts: ReadonlyMap<string, number>;
  readonly byIssue: ReadonlyMap<number, string>;
  readonly progress: ReadonlyMap<number, Progress>;
}

export function pickRefusals(): PickRefusals {
  const counts = new Map<string, number>();
  const byIssue = new Map<number, string>();
  const progress = new Map<number, Progress>();
  return {
    counts,
    byIssue,
    progress,
    trace: {
      skip: (issue, reason) => {
        byIssue.set(issue, reason);
        counts.set(reason, (counts.get(reason) ?? 0) + 1);
      },
      conflict: () => undefined,
      progress: (issue, known) => {
        progress.set(issue, known);
      },
    },
  };
}

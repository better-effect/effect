import type { PickTrace } from '@better-effect/tools-pick';

export interface PickRefusals {
  readonly trace: PickTrace;
  readonly counts: ReadonlyMap<string, number>;
  readonly byIssue: ReadonlyMap<number, string>;
}

export function pickRefusals(): PickRefusals {
  const counts = new Map<string, number>();
  const byIssue = new Map<number, string>();
  return {
    counts,
    byIssue,
    trace: {
      skip: (issue, reason) => {
        byIssue.set(issue, reason);
        counts.set(reason, (counts.get(reason) ?? 0) + 1);
      },
      conflict: () => undefined,
    },
  };
}

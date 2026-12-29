import { err, ok } from '@better-effect/kernel';
import { PickError } from '@better-effect/tools-pick';
import type { Blocker, BoardIssue, BoardPull } from '@better-effect/zf-model';
import type { BoardSource } from '@better-effect/zf-ports';
import type { IntakeLimits } from '@better-effect/zf-process-rules';
import type { IntakePorts } from '../job-intake.ts';

export const INTAKE_LIMITS: IntakeLimits = Object.freeze({ limit: 20, perPlanner: 2, perPass: 5 });

export const INTAKE_LIMITS_TEXT =
  '- `intake`: At most 20 pickable issues in plan. At least 2 for each active planner. The room of one pass is 5 new ones in one pass of the triage, or 2 for each active planner when that is more, and never more than the first limit leaves. A pass of the sweep takes at most 5.';

export interface BoardKit {
  issues: readonly BoardIssue[];
  pulls: readonly BoardPull[];
  readonly blockers: Map<number, readonly Blocker[]>;
  failure: string | undefined;
  claimRefs: readonly string[];
  reads: number;
}

export function boardKit(issues: readonly BoardIssue[] = []): BoardKit {
  return {
    issues,
    pulls: [],
    blockers: new Map<number, readonly Blocker[]>(),
    failure: undefined,
    claimRefs: [],
    reads: 0,
  };
}

export function boardIssue(
  number: number,
  labels: readonly string[],
  over: Partial<BoardIssue> = {},
): BoardIssue {
  return {
    number,
    title: `Issue ${String(number)}`,
    labels,
    createdAt: '2026-12-01T00:00:00Z',
    body: '',
    blockedBy: 0,
    blocking: 0,
    ...over,
  };
}

export function boardPull(number: number, issue: number): BoardPull {
  return {
    number,
    trusted: true,
    sameRepository: true,
    draft: false,
    branch: `issue-${String(issue)}`,
    headSha: 'a'.repeat(40),
    body: `Closes #${String(issue)}`,
  };
}

export function kitBoard(kit: BoardKit): BoardSource['board'] {
  return () => async () => {
    kit.reads += 1;
    if (kit.failure !== undefined)
      return Promise.resolve(err(new PickError({ message: kit.failure })));
    return Promise.resolve(
      ok({
        board: { issues: kit.issues, pulls: kit.pulls, claimRefs: new Set(kit.claimRefs), now: 0 },
        details: {
          comments: () => async () => Promise.resolve(ok([])),
          checksDone: () => async () => Promise.resolve(ok(true)),
          blockers: (issue: number) => async () =>
            Promise.resolve(ok(kit.blockers.get(issue) ?? [])),
        },
      }),
    );
  };
}

export function kitPorts(
  kit: BoardKit,
  limits: IntakeLimits | undefined = INTAKE_LIMITS,
): IntakePorts {
  return { board: kitBoard(kit), limits };
}

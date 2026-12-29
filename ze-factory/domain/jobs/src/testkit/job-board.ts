import { err, ok } from '@better-effect/kernel';
import { PickError } from '@better-effect/tools-pick';
import type { Blocker, BoardIssue, BoardPull } from '@better-effect/zf-model';
import type { BoardKit } from '@better-effect/zf-job-contract/testkit';
import type { BoardSource } from '@better-effect/zf-ports';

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

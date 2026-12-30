import { panic } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { Board, BoardPull, IssueSnapshot, PullSnapshot } from '@better-effect/zf-model';
import type { TrackerPort } from '@better-effect/zf-ports';
import { SAMPLE_SHA } from '@better-effect/zf-testkit';
import { rebuildStageViews } from '../../src/stage-rebuild.ts';
import { candidateRig, redIssue } from '../../src/testkit/candidate-rig.ts';
import type { CandidateRig, CandidateSeed } from '../../src/testkit/candidate-rig.ts';
import type { CandidatePorts } from '../../src/candidate-ports.ts';

export function pullSnapshot(number: number, issue: number): PullSnapshot {
  return {
    number,
    title: `pull ${String(number)}`,
    url: `https://github.com/octo/repo/pull/${String(number)}`,
    body: `Closes #${String(issue)}\nBody.`,
    draft: false,
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(issue)}`,
    headSha: SAMPLE_SHA,
    headRepository: 'octo/repo',
    trusted: true,
    checks: [],
    reviews: [],
    reviewComments: [],
  };
}

export function boardPull(
  number: number,
  issue: number,
  patch: Partial<BoardPull> = {},
): BoardPull {
  return {
    number,
    draft: false,
    branch: `issue-${String(issue)}`,
    headSha: SAMPLE_SHA,
    body: `Closes #${String(issue)}\nBody.`,
    labels: [],
    updatedAt: 'p1',
    trusted: true,
    sameRepository: true,
    ...patch,
  };
}

export function boardOf(issues: readonly IssueSnapshot[], pulls: readonly BoardPull[]): Board {
  return {
    issues: issues.map((issue) => ({
      number: issue.number,
      title: issue.title,
      labels: issue.labels,
      createdAt: issue.createdAt,
      body: issue.body,
      blockedBy: 0,
      blocking: 0,
      updatedAt: 'i1',
    })),
    pulls,
    claimRefs: new Set(),
    now: 0,
  };
}

export function rebuildRig(
  issues: readonly IssueSnapshot[],
  pulls: readonly PullSnapshot[],
  pullLabels: Readonly<Record<number, readonly string[]>>,
  seed: CandidateSeed = {},
): CandidateRig {
  return candidateRig({ issues, pulls, pullLabels, ...seed });
}

export async function rebuild(r: CandidateRig, board: Board): Promise<void> {
  const result = await rebuildStageViews(r.ports, board)({});
  if (result.kind !== 'ok') panic(new Error(`rebuildStageViews did not return: ${result.kind}`));
}

export function portsWith(r: CandidateRig, patch: Partial<TrackerPort>): CandidatePorts {
  return { ...r.ports, tracker: { ...r.tracker, ...patch } };
}

export const OUTAGE = new TrackerError({
  message: 'down',
  class: 'outage',
  status: 502,
  write: true,
});

export function methods(r: CandidateRig): readonly string[] {
  return r.tracker.calls.map((call) => call.method);
}

export function seven(): {
  readonly issues: readonly IssueSnapshot[];
  readonly pulls: readonly PullSnapshot[];
  readonly board: Board;
} {
  const issues = [11, 12, 13, 14, 15, 16, 17].map((n) => redIssue(n));
  const pulls = issues.map((issue) => pullSnapshot(issue.number + 50, issue.number));
  const board = boardOf(
    issues,
    pulls.map((pull) => boardPull(pull.number, pull.number - 50)),
  );
  return { issues, pulls, board };
}

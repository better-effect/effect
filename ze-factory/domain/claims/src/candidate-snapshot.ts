import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Board, Comment, Details } from '@better-effect/tools-pick';
import { byAge, tried } from './claim-io.ts';
import type { ClaimPorts } from './claim-io.ts';
import { checkStateOf } from '@better-effect/zf-model';
import type {
  ItemSnapshot,
  PullSnapshot,
  TrackerComment,
  TrackerError,
  TrackerReview,
} from '@better-effect/zf-model';
import type { EligibilityComment, EligibilitySnapshot } from '@better-effect/zf-eligibility';

export type SnapshotRead =
  | { readonly kind: 'ok'; readonly snapshot: ItemSnapshot }
  | { readonly kind: 'failed'; readonly read: string; readonly error: TrackerError };

const REF_PREFIX = 'refs/heads/';
const CONFLICT_STATE = 'dirty';

function failedRead(read: string, error: TrackerError): SnapshotRead {
  return { kind: 'failed', read, error };
}

export function readSnapshot(
  ports: ClaimPorts,
  input: { readonly issue: number; readonly pull: number | undefined },
): Op<SnapshotRead> {
  return op('candidate-read-snapshot')(async (ctx) => {
    const issue = await ctx.use(tried(ports, () => ports.tracker.issue(input.issue)));
    if (!issue.ok) return failedRead('issue', issue.error);
    const comments = await ctx.use(tried(ports, () => ports.tracker.comments(input.issue)));
    if (!comments.ok) return failedRead('comments', comments.error);
    let pull: PullSnapshot | undefined;
    let pullComments: readonly TrackerComment[] = [];
    if (input.pull !== undefined) {
      const pullNumber = input.pull;
      const read = await ctx.use(tried(ports, () => ports.tracker.pull(pullNumber)));
      if (!read.ok) return failedRead('pull', read.error);
      const more = await ctx.use(tried(ports, () => ports.tracker.pullComments(pullNumber)));
      if (!more.ok) return failedRead('pull-comments', more.error);
      pull = read.value;
      pullComments = more.value;
    }
    const blockers = await ctx.use(tried(ports, () => ports.tracker.dependencies(input.issue)));
    if (!blockers.ok) return failedRead('dependencies', blockers.error);
    const refs = await ctx.use(tried(ports, () => ports.tracker.claimRefs()));
    if (!refs.ok) return failedRead('claim-refs', refs.error);
    return {
      kind: 'ok',
      snapshot: {
        issue: issue.value,
        issueComments: comments.value,
        pull,
        pullComments,
        blockers: blockers.value,
        claimRefs: refs.value,
        readAt: ports.clock.now(),
      },
    };
  });
}

function plain(comment: TrackerComment): EligibilityComment {
  return { id: comment.id, createdAt: comment.createdAt, body: comment.body };
}

export function eligibilityView(s: ItemSnapshot): EligibilitySnapshot {
  return {
    labels: s.issue.labels,
    body: s.issue.body,
    headSha: s.pull?.headSha,
    issueComments: s.issueComments.filter((comment) => comment.trusted).map(plain),
    pullComments: s.pullComments.filter((comment) => comment.trusted).map(plain),
    reviews: (s.pull?.reviews ?? [])
      .filter((review) => review.trusted)
      .map((review) => ({
        id: review.id,
        createdAt: review.submittedAt,
        body: review.body,
      })),
    ...(s.pull?.workModel === undefined ? {} : { workModel: s.pull.workModel }),
  };
}

interface BoardRow {
  readonly id: number;
  readonly createdAt: string;
  readonly body: string;
  readonly trusted: boolean;
  readonly updatedAt?: string;
}

function commentRow(comment: TrackerComment): BoardRow {
  return {
    id: comment.id,
    createdAt: comment.createdAt,
    body: comment.body,
    trusted: comment.trusted,
    updatedAt: comment.updatedAt,
  };
}

function reviewRow(review: TrackerReview): BoardRow {
  return {
    id: review.id,
    createdAt: review.submittedAt,
    body: review.body,
    trusted: review.trusted,
  };
}

function commentsOf(s: ItemSnapshot): readonly Comment[] {
  const all = [
    ...s.issueComments.map(commentRow),
    ...s.pullComments.map(commentRow),
    ...(s.pull?.reviews ?? []).map(reviewRow),
  ];
  return all.toSorted(byAge).map((each) => ({
    createdAt: each.createdAt,
    body: each.body,
    trusted: each.trusted,
    ...(each.updatedAt === undefined ? {} : { updatedAt: each.updatedAt }),
  }));
}

function checksAreDone(pull: PullSnapshot, sha: string): boolean {
  return (
    sha === pull.headSha &&
    pull.checks.length > 0 &&
    pull.checks.every((check) => checkStateOf(check) !== 'pending')
  );
}

export function snapshotDetails(s: ItemSnapshot): Details {
  const pull = s.pull;
  return {
    comments: () => op('snapshot-comments')(async () => Promise.resolve(commentsOf(s))),
    checksDone: (sha) =>
      op('snapshot-checks-done')(async () =>
        Promise.resolve(pull !== undefined && checksAreDone(pull, sha)),
      ),
    blockers: () => op('snapshot-blockers')(async () => Promise.resolve(s.blockers)),
    conflicted: () =>
      op('snapshot-conflicted')(async () =>
        Promise.resolve(pull?.mergeState.toLowerCase() === CONFLICT_STATE),
      ),
  };
}

export function snapshotBoard(
  s: ItemSnapshot,
  blocking: number,
  at: { readonly now: number; readonly repository: string },
): Board {
  const pull = s.pull;
  return {
    issues: [
      {
        number: s.issue.number,
        title: s.issue.title,
        labels: s.issue.labels,
        createdAt: s.issue.createdAt,
        body: s.issue.body,
        blockedBy: s.blockers.filter((blocker) => blocker.open).length,
        blocking,
      },
    ],
    pulls:
      pull === undefined
        ? []
        : [
            {
              number: pull.number,
              draft: pull.draft,
              branch: pull.branch,
              headSha: pull.headSha,
              body: pull.body,
              trusted: pull.trusted,
              sameRepository: pull.headRepository.toLowerCase() === at.repository.toLowerCase(),
            },
          ],
    claimRefs: new Set(
      s.claimRefs.map((ref) => (ref.startsWith(REF_PREFIX) ? ref.slice(REF_PREFIX.length) : ref)),
    ),
    now: at.now,
  };
}

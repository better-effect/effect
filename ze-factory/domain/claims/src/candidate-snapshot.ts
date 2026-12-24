import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Board, Comment, Details } from '@better-effect/tools-pick';
import { all } from '@better-effect/core';
import { byAge, tried } from './claim-io.ts';
import type { ClaimPorts, Got } from './claim-io.ts';
import { checkStateOf } from '@better-effect/zf-model';
import type {
  ItemSnapshot,
  PullSnapshot,
  TrackerComment,
  TrackerError,
  TrackerReview,
} from '@better-effect/zf-model';
import type { EligibilityComment, EligibilitySnapshot } from '@better-effect/zf-eligibility';
import { sharedOf } from '@better-effect/zf-ports';

export type SnapshotRead =
  | { readonly kind: 'ok'; readonly snapshot: ItemSnapshot }
  | { readonly kind: 'failed'; readonly read: string; readonly error: TrackerError };

const REF_PREFIX = 'refs/heads/';
const CONFLICT_STATE = 'dirty';

function failedRead(read: string, error: TrackerError): SnapshotRead {
  return { kind: 'failed', read, error };
}

export type RefsReader = (ports: ClaimPorts) => Op<Got<readonly string[]>>;

type PullRead =
  | {
      readonly kind: 'ok';
      readonly pull: PullSnapshot | undefined;
      readonly comments: readonly TrackerComment[];
    }
  | { readonly kind: 'failed'; readonly read: string; readonly error: TrackerError };

function pullOf(ports: ClaimPorts, number: number | undefined): Op<PullRead> {
  return op('candidate-read-pull')(async (ctx) => {
    if (number === undefined) return { kind: 'ok', pull: undefined, comments: [] };
    const both = await ctx.use(
      all({
        pull: tried(ports, () => sharedOf(ports.tracker).pull(number)),
        comments: tried(ports, () => sharedOf(ports.tracker).pullComments(number)),
      }),
    );
    if (!both.pull.ok) return { kind: 'failed', read: 'pull', error: both.pull.error };
    if (!both.comments.ok) {
      return { kind: 'failed', read: 'pull-comments', error: both.comments.error };
    }
    return { kind: 'ok', pull: both.pull.value, comments: both.comments.value };
  });
}

function directRefs(ports: ClaimPorts): Op<Got<readonly string[]>> {
  return tried(ports, () => ports.tracker.claimRefs());
}

export function readSnapshot(
  ports: ClaimPorts,
  input: { readonly issue: number; readonly pull: number | undefined },
  refsOf: RefsReader = directRefs,
): Op<SnapshotRead> {
  return op('candidate-read-snapshot')(async (ctx) => {
    const read = await ctx.use(
      all({
        issue: tried(ports, () => sharedOf(ports.tracker).issue(input.issue)),
        comments: tried(ports, () => sharedOf(ports.tracker).comments(input.issue)),
        pull: pullOf(ports, input.pull),
        blockers: tried(ports, () => sharedOf(ports.tracker).dependencies(input.issue)),
        refs: refsOf(ports),
      }),
    );
    if (!read.issue.ok) return failedRead('issue', read.issue.error);
    if (!read.comments.ok) return failedRead('comments', read.comments.error);
    if (read.pull.kind === 'failed') return failedRead(read.pull.read, read.pull.error);
    if (!read.blockers.ok) return failedRead('dependencies', read.blockers.error);
    if (!read.refs.ok) return failedRead('claim-refs', read.refs.error);
    return {
      kind: 'ok',
      snapshot: {
        issue: read.issue.value,
        issueComments: read.comments.value,
        pull: read.pull.pull,
        pullComments: read.pull.comments,
        blockers: read.blockers.value,
        claimRefs: read.refs.value,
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
  const rows = [
    ...s.issueComments.map(commentRow),
    ...s.pullComments.map(commentRow),
    ...(s.pull?.reviews ?? []).map(reviewRow),
  ];
  return rows.toSorted(byAge).map((each) => ({
    createdAt: each.createdAt,
    body: each.body,
    trusted: each.trusted,
    ...(each.updatedAt === undefined ? {} : { updatedAt: each.updatedAt }),
  }));
}

function checksAreDone(pull: PullSnapshot): boolean {
  return pull.checks.every((check) => checkStateOf(check) !== 'pending');
}

const NOT_DONE: Details['checksDone'] = () =>
  op('snapshot-no-checks')(async () => Promise.resolve(false));

export function hasNoChecks(s: ItemSnapshot): boolean {
  return s.pull?.checks.length === 0;
}

export function snapshotDetails(
  s: ItemSnapshot,
  isGraceOver: Details['checksDone'] = NOT_DONE,
): Details {
  const pull = s.pull;
  return {
    comments: () => op('snapshot-comments')(async () => Promise.resolve(commentsOf(s))),
    checksDone: (sha) =>
      op('snapshot-checks-done')(async (ctx) => {
        if (pull === undefined || sha !== pull.headSha) return false;
        return hasNoChecks(s) ? ctx.use(isGraceOver(sha)) : checksAreDone(pull);
      }),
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

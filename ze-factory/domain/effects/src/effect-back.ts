import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isString } from '@better-effect/kernel/guards';
import { recordOfJSON } from '@better-effect/tools-io';
import { isoOf, RUN_ID_TIME_PATTERN } from '@better-effect/zf-model';
import { STAGE_PREFIX } from '@better-effect/zf-process-rules';
import type { PullCheck, TrackerError, TrackerReview } from '@better-effect/zf-model';
import type { WriteJob } from './effect-types.ts';
import {
  backWithPull,
  isIssueA,
  isIssueB,
  isPullA,
  isPullB,
  isThread,
  nothing,
  targetOf,
} from './effect-kinds.ts';
import type { Back, IssueA, IssueB, PullA, PullB } from './effect-kinds.ts';
import { reconcileError, recoveredFinding } from './filing-origin.ts';
import { bodySigOf } from './effect-normalize.ts';
import { pushBack } from './effect-push.ts';
import { threadBack } from './effect-thread.ts';
import type { Receipt } from '@better-effect/zf-state';
import { VERDICT_CHECK } from '@better-effect/zf-work-order';

function isOwnPick(job: WriteJob, body: string): boolean {
  return body.startsWith('PICK ') && body.includes(` run=${job.i.run.runId} `);
}

function signedAs(job: WriteJob, body: string): boolean {
  return job.signed?.includes(bodySigOf(body)) ?? false;
}

function claimTimeOf(job: WriteJob): number {
  return claimMsOf(job.i.run.runId, job.claimAt);
}

export function claimMsOf(runID: string, claimAt: string | undefined): number {
  if (claimAt !== undefined) return Date.parse(claimAt);
  const m = RUN_ID_TIME_PATTERN.exec(runID);
  if (m === null) return 0;
  const [year = 0, month = 1, day = 0, hour = 0, minute = 0, second = 0] = m.slice(1).map(Number);
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

export function claimIsoOf(runID: string, claimAt: string | undefined): string {
  return isoOf(claimMsOf(runID, claimAt));
}

interface ReviewFile {
  readonly body: string;
  readonly commitId: string | undefined;
}

function reviewFileOf(text: string): ReviewFile | undefined {
  const parsed = recordOfJSON(text);
  if (parsed === undefined) return undefined;
  const { body, commit_id: commit } = parsed;
  return isString(body) ? { body, commitId: isString(commit) ? commit : undefined } : undefined;
}

function isOwnReview(job: WriteJob, file: ReviewFile, review: TrackerReview): boolean {
  return (
    review.author === job.d.login &&
    review.body === file.body &&
    (file.commitId === undefined || review.commitId === file.commitId) &&
    Date.parse(review.submittedAt) > claimTimeOf(job)
  );
}

function foundReview(job: WriteJob, reviews: readonly TrackerReview[]): boolean {
  const file = reviewFileOf(job.body);
  return file !== undefined && reviews.some((review) => isOwnReview(job, file, review));
}

function sameAs(job: WriteJob, pick: boolean): (body: string) => boolean {
  return (body) => (pick ? isOwnPick(job, body) : body === job.body || signedAs(job, body));
}

export function foundComment(
  job: WriteJob,
  n: number,
  same: (body: string) => boolean,
): Op<Receipt | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('back-comment')(async (ctx) => {
    const list = await ctx.use(job.d.tracker.comments(n));
    const since = job.i.run.claimCommentId ?? 0;
    const taken = [...job.refs.urls.values()];
    const found = list.findLast(
      (comment) =>
        comment.author === job.d.login &&
        same(comment.body) &&
        comment.id > since &&
        !taken.includes(comment.url),
    );
    return found === undefined ? undefined : { comment: found.id, url: found.url };
  });
}

function backIssue(
  job: WriteJob,
  n: number,
  test: (labels: readonly string[], body: string, state: string) => boolean,
): Back {
  return op<{ errors: TrackerError }>('back-issue')(async (ctx) => {
    const issue = await ctx.use(job.d.tracker.issue(n));
    return test(issue.labels, issue.body, issue.state) ? {} : undefined;
  });
}

function backPull(
  job: WriteJob,
  pr: number,
  test: (p: {
    readonly draft: boolean;
    readonly body: string;
    readonly mergeState: string;
    readonly headSha: string;
    readonly checks: readonly Pick<PullCheck, 'name' | 'status' | 'source'>[];
    readonly reviews: readonly TrackerReview[];
  }) => boolean,
): Back {
  return op<{ errors: TrackerError }>('back-pull')(async (ctx) => {
    const pull = await ctx.use(job.d.tracker.pull(pr));
    return test(pull) ? { pull: pr } : undefined;
  });
}

function backIssueA(job: WriteJob, e: IssueA): Back {
  const own = job.i.order.issue.number;
  switch (e.kind) {
    case 'comment':
      return foundComment(
        job,
        e.on === 'pr' ? (job.pull ?? 0) : targetOf(e.issue, job),
        sameAs(job, e.marker === 'pick'),
      );
    case 'swap-state-label':
      return backIssue(job, own, (labels) => {
        const stages = labels.filter((label) => label.startsWith(STAGE_PREFIX));
        return stages.length === 1 && stages[0] === `${STAGE_PREFIX}${e.to}`;
      });
    case 'add-label':
      return backIssue(job, targetOf(e.issue, job), (labels) => labels.includes(e.label));
    case 'remove-label':
      return backIssue(job, targetOf(e.issue, job), (labels) => !labels.includes(e.label));
    case 'edit-issue-body':
      return backIssue(job, own, (_labels, body) => body === job.body);
    default:
      return e satisfies never;
  }
}

function backIssueB(job: WriteJob, e: IssueB): Back {
  const { tracker } = job.d;
  const n = job.i.order.issue.number;
  switch (e.kind) {
    case 'close-issue':
      return backIssue(job, targetOf(e.issue, job), (_labels, _body, state) => state === 'closed');
    case 'file-issue':
      return op<{ errors: TrackerError }>('back-file-issue')(async (ctx) => {
        const since = claimIsoOf(job.i.run.runId, job.claimAt);
        const made = await ctx.use(tracker.issuesCreatedBy(job.d.login, since));
        const found = made.find(
          (issue) =>
            issue.title === e.title && (issue.body === job.body || signedAs(job, issue.body)),
        );
        const recovered = recoveredFinding(job.body, n, made);
        if (recovered === 'ambiguous')
          return ctx.fail(
            reconcileError(
              'Multiple issues carry this finding ID. Reconcile the targets before retrying.',
            ),
          );
        const number = recovered ?? found?.number;
        return number === undefined ? undefined : { issue: number, key: e.id };
      });
    case 'add-dependency':
    case 'remove-dependency':
      return op<{ errors: TrackerError }>('back-dependency')(async (ctx) => {
        const blockers = await ctx.use(tracker.dependencies(n));
        const has = blockers.some((blocker) => blocker.number === targetOf(e.blocker, job));
        return has === (e.kind === 'add-dependency') ? {} : undefined;
      });
    default:
      return e satisfies never;
  }
}

function backPullA(job: WriteJob, e: PullA): Back {
  switch (e.kind) {
    case 'open-pr':
      return op<{ errors: TrackerError }>('back-open-pr')(async (ctx) => {
        const found = await ctx.use(
          job.d.tracker.openPullOf(`issue-${String(job.i.order.issue.number)}`),
        );
        return found === undefined ? undefined : { pull: found };
      });
    case 'mark-pr-ready':
      return backWithPull(job, (pr) => backPull(job, pr, (pull) => !pull.draft));
    case 'convert-pr-to-draft':
      return backWithPull(job, (pr) => backPull(job, pr, (pull) => pull.draft));
    case 'edit-pr-body':
      return backWithPull(job, (pr) => backPull(job, pr, (pull) => pull.body === job.body));
    case 'review':
      return backWithPull(job, (pr) => backPull(job, pr, (pull) => foundReview(job, pull.reviews)));
    case 'verdict-status':
      return backWithPull(job, (pr) =>
        backPull(
          job,
          pr,
          (pull) =>
            pull.headSha === job.prHead &&
            pull.checks.some(
              (check) =>
                check.name === VERDICT_CHECK &&
                check.source === 'status' &&
                check.status === e.state,
            ),
        ),
      );
    default:
      return e satisfies never;
  }
}

function backPullB(job: WriteJob, e: PullB): Back {
  const { tracker } = job.d;
  switch (e.kind) {
    case 'dismiss-review':
      return backWithPull(job, (pr) =>
        backPull(job, pr, (pull) =>
          pull.reviews.some((review) => review.id === e.review && review.state === 'DISMISSED'),
        ),
      );
    case 'update-branch':
      return backWithPull(job, (pr) => backPull(job, pr, (pull) => pull.mergeState !== 'BEHIND'));
    case 'queue-pr':
    case 'enqueue-pr':
      return backWithPull(job, (pr) =>
        op<{ errors: TrackerError }>('back-queue')(async (ctx) => {
          const queue = await ctx.use(tracker.queueState(pr));
          return queue.entry === null ? undefined : { pull: pr };
        }),
      );
    case 'rerun-verdict':
    case 'rerun-failed-jobs':
      return nothing();
    default:
      return e satisfies never;
  }
}

export function readBack(job: WriteJob): Back {
  const { effect } = job;
  if (effect.kind === 'push') return pushBack(job);
  if (isIssueA(effect)) return backIssueA(job, effect);
  if (isIssueB(effect)) return backIssueB(job, effect);
  if (isPullA(effect)) return backPullA(job, effect);
  if (isThread(effect)) return threadBack(job, effect);
  return isPullB(effect) ? backPullB(job, effect) : nothing();
}

import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { EffectOf, WriteJob } from './effect-types.ts';
import {
  isIssueA,
  isIssueB,
  isPullA,
  isPullB,
  isThread,
  nothingOut,
  targetOf,
  unknownEffect,
} from './effect-kinds.ts';
import type { IssueA, IssueB, Out, PullA, PullB } from './effect-kinds.ts';
import { checkOtherClaims, filingLabels } from './filing-origin.ts';
import { labelsOfNewIssue } from './effect-event.ts';
import { closeWrite } from './effect-close.ts';
import { pushWrite } from './effect-push.ts';
import { threadWrite } from './effect-thread.ts';
import { afterSent, TrackerError } from '@better-effect/zf-model';
import { STAGE_PREFIX } from '@better-effect/zf-process-rules';

function noPull(): TrackerError {
  return new TrackerError({
    message: 'the item has no pull request',
    class: 'invalid-transition',
    status: undefined,
    write: true,
  });
}

function unit(call: Op<void, TrackerError>): Out {
  return op<{ errors: TrackerError }>('write-unit')(async (ctx) => {
    await ctx.use(call);
    return {};
  });
}

function addDependency(job: WriteJob, blocker: number): Out {
  return op<{ errors: TrackerError }>('write-add-dependency')(async (ctx) => {
    const n = job.i.order.issue.number;
    const added = await ctx.use(job.d.tracker.addDependency(n, blocker));
    if (added === 'cycle') {
      return ctx.fail(
        new TrackerError({
          message: `#${String(blocker)} cannot block #${String(n)}: it would make a circular dependency`,
          class: 'invalid-transition',
          status: undefined,
          write: true,
        }),
      );
    }
    return {};
  });
}

function withPull(job: WriteJob, make: (pr: number) => Out): Out {
  const { pull } = job;
  return pull === undefined
    ? op<{ errors: TrackerError }>('no-pull')(async (ctx) => Promise.resolve(ctx.fail(noPull())))
    : make(pull);
}

export function swapLanded(labels: readonly string[], e: EffectOf<'swap-state-label'>): boolean {
  return labels.includes(`${STAGE_PREFIX}${e.to}`) && !labels.includes(`${STAGE_PREFIX}${e.from}`);
}

const LEFT_STAGE = 'no stage label was written';

export function isLeftStage(error: unknown): boolean {
  return error instanceof TrackerError && error.message.startsWith(LEFT_STAGE);
}

function leftStage(to: string): TrackerError {
  return new TrackerError({
    message: `${LEFT_STAGE}: the item left ${to}`,
    class: 'stale',
    status: undefined,
    write: false,
  });
}

function stageSwap(job: WriteJob, e: EffectOf<'swap-state-label'>): Out {
  const n = job.i.order.issue.number;
  const from = `${STAGE_PREFIX}${e.from}`;
  const to = `${STAGE_PREFIX}${e.to}`;
  return op<{ errors: TrackerError }>('write-swap')(async (ctx) => {
    const { tracker } = job.d;
    const before = await ctx.use(tracker.issue(n));
    const swaps = job.swept !== true && before.labels.includes(from);
    if (!swaps && !before.labels.includes(to)) return ctx.fail(leftStage(to));
    if (swaps) await ctx.use(tracker.swapLabel(n, from, to));
    let wrote = swaps;
    const then = <A>(work: Op<A, TrackerError>) => (wrote ? afterSent(work) : work);
    const issue = swaps ? await ctx.use(then(tracker.issue(n))) : before;
    if (!issue.labels.includes(to)) return ctx.fail(leftStage(to));
    for (const label of issue.labels) {
      if (label.startsWith(STAGE_PREFIX) && label !== to) {
        await ctx.use(then(tracker.removeLabel(n, label)));
        wrote = true;
      }
    }
    return {};
  });
}

function postComment(job: WriteJob, e: EffectOf<'comment'>): Out {
  const n = e.on === 'pr' ? job.pull : targetOf(e.issue, job);
  return n === undefined
    ? withPull(job, () => nothingOut())
    : op<{ errors: TrackerError }>('write-comment')(async (ctx) => {
        const posted = await ctx.use(job.d.tracker.postComment(n, job.body));
        return { comment: posted.id, url: posted.url };
      });
}

function issueA(job: WriteJob, e: IssueA): Out {
  const { tracker } = job.d;
  const n = job.i.order.issue.number;
  switch (e.kind) {
    case 'comment':
      return postComment(job, e);
    case 'swap-state-label':
      return stageSwap(job, e);
    case 'add-label':
      return unit(tracker.addLabel(targetOf(e.issue, job), e.label));
    case 'remove-label':
      return unit(tracker.removeLabel(targetOf(e.issue, job), e.label));
    case 'edit-issue-body':
      return unit(tracker.editIssueBody(n, job.body));
    default:
      return e satisfies never;
  }
}

function fileIssue(job: WriteJob, e: EffectOf<'file-issue'>): Out {
  return op<{ errors: TrackerError }>('write-file-issue')(async (ctx) => {
    const { classifyFrom, clock } = job.d;
    const { issue, state } = job.i.order;
    await ctx.use(checkOtherClaims(job.d.tracker, job.body, issue.number));
    const labels =
      classifyFrom !== undefined && clock.now() >= classifyFrom
        ? filingLabels(e, state, job.body, issue.number)
        : labelsOfNewIssue(e);
    const input = { title: e.title, body: job.body, labels };
    const made = await ctx.use(
      job.d.tracker.fileIssue(e.parent === undefined ? input : { ...input, linkFollows: true }),
    );
    return { issue: made.number, key: e.id };
  });
}

function issueB(job: WriteJob, e: IssueB): Out {
  const { tracker } = job.d;
  const n = job.i.order.issue.number;
  switch (e.kind) {
    case 'close-issue':
      return closeWrite(job, e);
    case 'file-issue':
      return fileIssue(job, e);
    case 'add-dependency':
      return addDependency(job, targetOf(e.blocker, job));
    case 'remove-dependency':
      return unit(tracker.removeDependency(n, targetOf(e.blocker, job)));
    default:
      return e satisfies never;
  }
}

function openPr(job: WriteJob, e: EffectOf<'open-pr'>): Out {
  return op<{ errors: TrackerError }>('write-open-pr')(async (ctx) => {
    const number = await ctx.use(
      job.d.tracker.openPull({
        branch: `issue-${String(job.i.order.issue.number)}`,
        title: job.i.order.issue.title,
        body: job.body,
        draft: e.draft,
      }),
    );
    return { pull: number };
  });
}

function draftWrite(job: WriteJob, pr: number): Out {
  return op<{ errors: TrackerError }>('write-convert-to-draft')(async (ctx) => {
    const { tracker } = job.d;
    const pull = await ctx.use(tracker.pull(pr));
    if (!pull.draft) await ctx.use(tracker.convertToDraft(pr));
    return {};
  });
}

function readyWrite(job: WriteJob, pr: number): Out {
  return op<{ errors: TrackerError }>('write-mark-ready')(async (ctx) => {
    const { tracker } = job.d;
    const pull = await ctx.use(tracker.pull(pr));
    if (pull.draft) await ctx.use(tracker.markReady(pr));
    return {};
  });
}

function updateWrite(job: WriteJob, pr: number): Out {
  return op<{ errors: TrackerError }>('write-update-branch')(async (ctx) => {
    const { tracker } = job.d;
    const pull = await ctx.use(tracker.pull(pr));
    if (pull.mergeState.toUpperCase() === 'BEHIND') await ctx.use(tracker.updateBranch(pr));
    return {};
  });
}

function pullA(job: WriteJob, e: PullA): Out {
  const { tracker } = job.d;
  switch (e.kind) {
    case 'open-pr':
      return openPr(job, e);
    case 'mark-pr-ready':
      return withPull(job, (pr) => readyWrite(job, pr));
    case 'convert-pr-to-draft':
      return withPull(job, (pr) => draftWrite(job, pr));
    case 'edit-pr-body':
      return withPull(job, (pr) => unit(tracker.editPullBody(pr, job.body)));
    case 'review':
      return withPull(job, (pr) => unit(tracker.postReview(pr, job.body)));
    case 'verdict-status':
      return unit(tracker.setVerdictStatus(job.prHead ?? '', e.state, e.description));
    default:
      return e satisfies never;
  }
}

function pullB(job: WriteJob, e: PullB): Out {
  const { tracker } = job.d;
  switch (e.kind) {
    case 'rerun-verdict':
      return withPull(job, (pr) => unit(tracker.rerunVerdict(pr, job.rerunHead ?? '')));
    case 'rerun-failed-jobs':
      return unit(tracker.rerunFailedJobs(e.run));
    case 'dismiss-review':
      return withPull(job, (pr) => unit(tracker.dismissReview(pr, e.review, e.message)));
    case 'update-branch':
      return withPull(job, (pr) => updateWrite(job, pr));
    case 'queue-pr':
      return withPull(job, (pr) => unit(tracker.queuePull(pr, job.prHead)));
    case 'enqueue-pr':
      return withPull(job, (pr) => unit(tracker.enqueuePull(pr, job.prHead)));
    default:
      return e satisfies never;
  }
}

export function writeEffect(job: WriteJob): Out {
  const { effect } = job;
  if (effect.kind === 'push') return pushWrite(job);
  if (isIssueA(effect)) return issueA(job, effect);
  if (isIssueB(effect)) return issueB(job, effect);
  if (isPullA(effect)) return pullA(job, effect);
  if (isThread(effect)) return threadWrite(job, effect);
  return isPullB(effect) ? pullB(job, effect) : unknownEffect(effect.kind);
}

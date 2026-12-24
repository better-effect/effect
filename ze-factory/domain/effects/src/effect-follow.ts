import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { copyStageLogged } from '@better-effect/zf-process-rules';
import type { Receipt } from '@better-effect/zf-state';
import type { TrackerError } from '@better-effect/zf-model';
import { attempt, withBudget } from '@better-effect/zf-model';
import { detailOf } from './effect-detail.ts';
import type { WriteJob } from './effect-types.ts';

function pullOf(job: WriteJob, receipt: Receipt): number | undefined {
  if (job.effect.kind === 'swap-state-label') return job.pull;
  if (job.effect.kind === 'open-pr') return receipt.pull ?? job.pull;
  return undefined;
}

function linked(job: WriteJob, parent: number, child: number): Op<void> {
  return op('effect-sub-issue')(async (ctx) => {
    const { d, i } = job;
    const link = (): Op<void, TrackerError> =>
      op<{ errors: TrackerError }>('add-sub-issue')(async (task) => {
        const issue = await task.use(d.tracker.issue(child));
        await task.use(d.tracker.addSubIssue(parent, issue.restId));
      });
    const tried = await ctx.use(attempt(withBudget(link, { budgets: d.budgets, wait: d.wait })));
    if (tried.kind === 'ok') return;
    d.log.event({
      slot: i.slot,
      runId: i.run.runId,
      event: 'sub-issue-link-failed',
      detail: { issue: child, parent, cause: tried.error.class, detail: detailOf(tried.error) },
    });
  });
}

export function followOn(job: WriteJob, receipt: Receipt): Op<void> {
  return op('effect-follow-on')(async (ctx) => {
    const { effect } = job;
    if (effect.kind === 'file-issue') {
      if (effect.parent === undefined || receipt.issue === undefined) return;
      await ctx.use(linked(job, effect.parent, receipt.issue));
      return;
    }
    const pull = pullOf(job, receipt);
    if (pull === undefined) return;
    await ctx.use(
      copyStageLogged(
        { tracker: job.d.tracker, log: job.d.log },
        {
          issue: job.i.order.issue.number,
          pull,
          source: job.effect.kind === 'open-pr' ? 'open-pr' : 'swap',
          slot: job.i.slot,
          runId: job.i.run.runId,
        },
      ),
    );
  });
}

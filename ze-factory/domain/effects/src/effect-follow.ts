import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { copyStageLogged } from '@better-effect/zf-process-rules';
import type { Receipt } from '@better-effect/zf-state';
import { linkChild } from './effect-link.ts';
import type { WriteJob } from './effect-types.ts';

function pullOf(job: WriteJob, receipt: Receipt): number | undefined {
  if (job.effect.kind === 'swap-state-label') return job.pull;
  if (job.effect.kind === 'open-pr') return receipt.pull ?? job.pull;
  return undefined;
}

export function followOn(job: WriteJob, receipt: Receipt): Op<void> {
  return op('effect-follow-on')(async (ctx) => {
    const { effect } = job;
    if (effect.kind === 'file-issue') {
      await ctx.use(linkChild(job.d, job.i, { index: job.index, receipt }));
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

import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { publishProof } from '@better-effect/zf-gates';
import { runFilesOf } from '@better-effect/zf-state';
import { planRunProof } from '@better-effect/zf-work-order';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

export function planProofPublished(a: ActInput, held: Held, plan: string): Op<void> {
  return op('finish-plan-proof')(async (ctx) => {
    const { git, mainClone, files, log } = a.d;
    const { issue, runId, runDir } = held.run;
    const { slot } = held.slot;
    const proof = await ctx.use(planRunProof(runFilesOf(files), runDir, runId));
    if (proof === undefined) {
      const detail = { issue, why: 'no patch of the run applied and ran' };
      log.event({ slot, runId, event: 'plan-proof-not-published', detail });
      return;
    }
    const done = await ctx.use(publishProof({ git, mainClone, issue, runId, plan, proof }));
    log.event(
      done.kind === 'published'
        ? {
            slot,
            runId,
            event: 'plan-proof-published',
            detail: { issue, branch: done.branch, sha: done.sha },
          }
        : { slot, runId, event: 'plan-proof-not-published', detail: { issue, why: done.why } },
    );
  });
}

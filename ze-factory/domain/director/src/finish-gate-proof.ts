import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readOwner } from '@better-effect/zf-effects';
import { pathMatcherOf, privateWordsOf, publishProof } from '@better-effect/zf-gates';
import type { ProofPublished } from '@better-effect/zf-gates';
import type { StateError } from '@better-effect/zf-model';
import { runFilesOf } from '@better-effect/zf-state';
import { planRunProof } from '@better-effect/zf-work-order';
import { heldOf } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import type { FinishDeps } from './finish-types.ts';

export const PROOF_SHAS = 'logs/plan-proof-shas';

export function holdsClaim(d: FinishDeps, held: Held): Op<boolean> {
  return op('plan-proof-claim')(async (ctx) => {
    const owner = await ctx.use(settle(readOwner(d.tracker, held.run)));
    const now = heldOf(d, held.slot.slot)?.run;
    return (
      owner.kind === 'ok' &&
      owner.value.kind === 'own' &&
      now?.runId === held.run.runId &&
      Date.parse(now.leaseUntil) > d.clock.now()
    );
  });
}

function published(a: ActInput, held: Held, plan: string): Op<ProofPublished, StateError> {
  return op<{ errors: StateError }>('finish-plan-proof-publish')(async (ctx) => {
    const { git, mainClone, files, commands } = a.d;
    const { issue, runId, runDir } = held.run;
    const runs = runFilesOf(files);
    const shas = `${runDir}/${PROOF_SHAS}`;
    const proof = await ctx.use(planRunProof(runs, runDir, runId));
    if (proof === undefined) {
      return { kind: 'not-published', why: 'no patch of the run applied and ran' };
    }
    const known = (await ctx.use(runs.readText(shas))) ?? '';
    return ctx.use(
      publishProof({
        git,
        mainClone,
        issue,
        runId,
        plan,
        proof,
        hidden: privateWordsOf(runId, [mainClone, runDir]),
        isTest: pathMatcherOf(commands.frozenPaths),
        made: known.split('\n').filter((sha) => sha !== ''),
        remember: (sha) =>
          op('plan-proof-remember')(async (inner) => {
            const written = await inner.use(settle(runs.appendText(shas, `${sha}\n`)));
            return written.kind === 'ok';
          }),
        holdsClaim: () => holdsClaim(a.d, held),
      }),
    );
  });
}

export function planProofPublished(a: ActInput, held: Held, plan: string): Op<void> {
  return op('finish-plan-proof')(async (ctx) => {
    const { issue, runId } = held.run;
    const { slot } = held.slot;
    const ended = await ctx.use(settle(published(a, held, plan)));
    const done: ProofPublished =
      ended.kind === 'ok'
        ? ended.value
        : { kind: 'not-published', why: `the publish ended with ${ended.kind}` };
    a.d.log.event(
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

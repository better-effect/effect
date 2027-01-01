import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, CORE_LABELS, holdPolicyOf } from '@better-effect/zf-model';
import type { HoldScope, StateError } from '@better-effect/zf-model';
import { readLedger } from '@better-effect/zf-effects';
import { sessionPushCheck } from '@better-effect/zf-gates';
import { parkSlot } from '@better-effect/zf-state';
import { endingOf } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import { GO } from './finish-stage.ts';
import type { ActInput, Stage } from './finish-stage.ts';

function runnerPushed(actInput: ActInput, held: Held, sha: string): Op<boolean, StateError> {
  return op<{ errors: StateError }>('finish-runner-pushed')(async (ctx) => {
    const ledger = await ctx.use(readLedger(actInput.d.files, held.run.runDir));
    const own = ledger.some((entry) => entry.kind === 'push' && entry.receipt.head === sha);
    if (own) {
      actInput.d.log.event({
        slot: held.slot.slot,
        runId: held.run.runId,
        event: 'own-push-found',
        detail: { sha },
      });
    }
    return own;
  });
}

export const sessionPush: Stage = (actInput, held) =>
  op<{ errors: StateError }>('finish-session-push')(async (ctx) => {
    const worktree = held.run.worktree?.path;
    const base = actInput.order.worktree?.baseSha;
    if (actInput.r.from !== 'result' || worktree === undefined || base === undefined) return GO;
    const sha = await ctx.use(
      sessionPushCheck(actInput.d.git, {
        issue: held.run.issue,
        branch: held.run.targetBranch,
        worktree,
        baseSha: base,
        directorHead: held.run.head,
      }),
    );
    if (sha === undefined || (await ctx.use(runnerPushed(actInput, held, sha)))) return GO;
    const scope: HoldScope = `slot:${held.slot.slot}`;
    await ctx.use(
      parkSlot(actInput.d.state, {
        slot: held.slot.slot,
        cause: 'session-pushed',
        evidence: sha,
        now: actInput.d.clock.now(),
        policy: holdPolicyOf(actInput.d.breakers, scope, 'session-pushed'),
      }),
    );
    actInput.d.log.warn(
      `agent-director: ${held.slot.slot}: the session pushed ${sha}. The slot rests.`,
    );
    await ctx.use(
      attempt(
        actInput.d.core.label(held.slot.slot, { [CORE_LABELS.summary]: 'parked: session-pushed' }),
      ),
    );
    return {
      kind: 'ending',
      ending: endingOf({
        outcome: 'failed',
        releaseReason: 'stopped',
        cause: 'session-pushed',
        keepWorktree: true,
      }),
    };
  });

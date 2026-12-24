import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ReleaseLimited } from '@better-effect/zf-effects';
import { SELF_CHECK_CAUSE } from '@better-effect/zf-model';
import type { ResultFile, StateError } from '@better-effect/zf-model';
import { endingOf, roundOrFail } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import { notCleanLines } from './finish-clean.ts';
import { releaseClaim } from './finish-release.ts';
import type { SelfCheck } from './finish-release.ts';
import { limitWait } from './finish-owner-wait.ts';
import { RELEASE_OF } from './finish-state.ts';
import type { CloseInput, Ending, FinishResult } from './finish-types.ts';

const AFTER_PUSH_CAUSE = 'release-not-clean-after-push';

export type Released =
  | { readonly kind: 'ok' }
  | { readonly kind: 'again'; readonly ending: Ending }
  | { readonly kind: 'out'; readonly value: FinishResult };

function openRelease(c: CloseInput, outcome: 'unknown' | ReleaseLimited): Released {
  const waiting =
    outcome === 'unknown' ? undefined : limitWait(c, { cause: 'rate-limited', ...outcome });
  return (
    waiting ?? {
      kind: 'again',
      ending: endingOf({
        outcome: 'failed',
        cause: 'release-unknown',
        noWrite: true,
        keepWorktree: true,
      }),
    }
  );
}

export function releaseStep(c: CloseInput, held: Held, check: SelfCheck): Op<Released, StateError> {
  return op<{ errors: StateError }>('finish-release')(async (ctx) => {
    const { d, ending } = c;
    const reason = ending.releaseReason;
    if (
      RELEASE_OF[ending.outcome] === 'none' ||
      reason === undefined ||
      ending.noWrite ||
      held.run.finish.released
    ) {
      return { kind: 'ok' };
    }
    const outcome = await ctx.use(releaseClaim(d, c.slot, held.run, reason, ending.toPlan));
    if (outcome === 'released' || outcome === 'already') return { kind: 'ok' };
    if (outcome === 'lost')
      return { kind: 'again', ending: endingOf({ outcome: 'ownership-lost' }) };
    return outcome === 'not-clean' ? ctx.use(notClean(c, held, check)) : openRelease(c, outcome);
  });
}

function pushDone(held: Held, result: ResultFile | undefined): boolean {
  const at = result?.effects.findIndex((effect) => effect.kind === 'push') ?? -1;
  return at >= 0 && at < held.run.effectsDone;
}

function newCommitsAfterPush(c: CloseInput, held: Held, check: SelfCheck): boolean {
  return (
    check.kind === 'not-clean' && (check.unclean?.unpushed ?? 0) > 0 && pushDone(held, c.result)
  );
}

function notClean(c: CloseInput, held: Held, check: SelfCheck): Op<Released, StateError> {
  return op<{ errors: StateError }>('finish-not-clean')(async (ctx) => {
    if (check.kind === 'could-not-run') {
      return {
        kind: 'again',
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: SELF_CHECK_CAUSE,
          keepWorktree: true,
        }),
      };
    }
    if (newCommitsAfterPush(c, held, check)) {
      return {
        kind: 'again',
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: AFTER_PUSH_CAUSE,
          keepWorktree: true,
        }),
      };
    }
    const step = await ctx.use(
      roundOrFail(c.d, c.slot, held.run, {
        cause: 'release-not-clean',
        lines: notCleanLines(check, held.run.worktree?.detached === true),
        files: [],
        effectsDone: held.run.effectsDone,
      }),
    );
    if (step.kind === 'out') return { kind: 'out', value: step.value };
    return {
      kind: 'again',
      ending: endingOf({
        outcome: 'failed',
        releaseReason: 'stopped',
        cause: 'release-not-clean',
        keepWorktree: true,
      }),
    };
  });
}

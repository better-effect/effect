import { op } from '@better-effect/kernel';
import { SELF_CHECK_CAUSE } from '@better-effect/zf-model';
import type { ResultEffect, StateError } from '@better-effect/zf-model';
import { disputeHandoff, planGapHandoff } from '@better-effect/zf-effects';
import { endingOf, roundOrFail } from './finish-common.ts';
import { needsClean, selfCheck } from './finish-release.ts';
import type { SelfCheck } from './finish-release.ts';
import { RELEASE_REASON_OF } from './finish-state.ts';
import { GO } from './finish-stage.ts';
import type { Stage } from './finish-stage.ts';

const COMMIT_AND_PUSH =
  'The worktree is not clean: commit your work, and keep the effect `push` in the result. Do not run `git push`: the runner pushes. Then write the result again.';

export function dirtyHandoff(effects: readonly ResultEffect[]): boolean {
  const pushes = effects.some((effect) => effect.kind === 'push');
  return planGapHandoff(effects) || (disputeHandoff(effects) && !pushes);
}

export function notCleanLines(check: SelfCheck, detached: boolean): readonly string[] {
  if (!detached) return [COMMIT_AND_PUSH];
  const paths = check.kind === 'not-clean' ? (check.unclean?.paths ?? []) : [];
  const named = paths.length > 0 ? `: ${paths.join(', ')}` : '';
  return [
    `The review worktree has no branch, so nothing can be pushed from it. Remove these changes, then write the result again${named}.`,
  ];
}

function blocks(check: SelfCheck, pushWaits: boolean): boolean {
  if (check.kind !== 'not-clean') return false;
  const { unclean } = check;
  if (unclean === undefined) return true;
  return unclean.files > 0 || unclean.broken || (unclean.unpushed > 0 && !pushWaits);
}

export const cleanBefore: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-clean-before')(async (ctx) => {
    const { result, r } = a;
    const reason = result.releaseReason ?? RELEASE_REASON_OF[result.outcome];
    if (
      r.from !== 'result' ||
      held.run.finish.released ||
      held.run.worktree === null ||
      !needsClean(reason) ||
      dirtyHandoff(result.effects)
    ) {
      return GO;
    }
    const check = await ctx.use(selfCheck(a.d, held.run));
    if (check.kind === 'could-not-run') {
      return {
        kind: 'ending',
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: SELF_CHECK_CAUSE,
          keepWorktree: true,
        }),
      };
    }
    const pushAt = result.effects.findIndex((effect) => effect.kind === 'push');
    if (!blocks(check, pushAt >= held.run.effectsDone)) return GO;
    return ctx.use(
      roundOrFail(a.d, held.slot.slot, held.run, {
        cause: 'release-not-clean',
        lines: notCleanLines(check, held.run.worktree.detached),
        files: [],
        effectsDone: held.run.effectsDone,
      }),
    );
  });

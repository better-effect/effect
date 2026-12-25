import { op } from '@better-effect/kernel';
import { PR_CAP_CAUSE } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { endingOf } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { GO } from './finish-stage.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import { retry } from './proposal-common.ts';
import { reviewProblem } from './proposal.ts';

export function capReached(a: ActInput, held: Held): boolean {
  const { caps, counters } = a.d.state.get();
  const opensAt = a.result.effects.findIndex((effect) => effect.kind === 'open-pr');
  const waiting = opensAt >= 0 && opensAt >= held.run.effectsDone;
  return waiting && caps.maxPrs !== null && counters.prsOpened >= caps.maxPrs;
}

export function capEnding(): Step {
  return {
    kind: 'ending',
    ending: endingOf({
      outcome: 'stopped',
      releaseReason: 'stopped',
      cause: PR_CAP_CAUSE,
      keepWorktree: true,
    }),
  };
}

export const resultRules: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-result-rules')(async (ctx) => {
    if (a.r.from !== 'result' || capReached(a, held)) return GO;
    const problem = reviewProblem(a.order, a.result);
    return problem === undefined ? GO : ctx.use(retry(a, held, problem));
  });

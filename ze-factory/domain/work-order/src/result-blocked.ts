import { WAIT_LABEL } from '@better-effect/tools-pick/model';
import { ENVIRONMENT_PREFIX } from '@better-effect/zf-model';
import type { ResultFile } from '@better-effect/zf-model';
import type { ResultProblem } from './result.ts';

export function blockedProblems(result: ResultFile): readonly ResultProblem[] {
  if (result.outcome !== 'blocked') return [];
  if (result.cause?.startsWith(ENVIRONMENT_PREFIX) === true) return [];
  const recorded = result.effects.some(
    (effect) =>
      effect.kind === 'add-dependency' ||
      (effect.kind === 'add-label' && effect.label === WAIT_LABEL) ||
      (effect.kind === 'comment' && effect.marker === 'question'),
  );
  return recorded
    ? []
    : [
        {
          path: '/effects',
          message:
            'blocked needs its record: add-dependency with the blocking issue, a question comment, or a needs-a-person comment and then add-label wait:owner. When the machine or its network is the cause, no record is needed: start `cause` with `environment:`. When the plan is wrong or too small, do not block: report a plan gap, with the comment `plan-gap` and the swap to `plan`',
        },
      ];
}

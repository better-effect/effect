import { ENVIRONMENT_PREFIX } from '@better-effect/zf-model';
import type { ResultFile } from '@better-effect/zf-model';
import type { ResultProblem } from './result.ts';
import { WAIT_LABEL } from './route.ts';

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
            'blocked needs its record: add-dependency with the blocking issue, add-label wait:owner, or a question comment',
        },
      ];
}

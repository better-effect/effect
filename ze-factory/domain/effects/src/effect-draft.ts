import type { ResultEffect } from '@better-effect/zf-model';

const WHY =
  'convert-pr-to-draft cannot go with a hand-off to code review: code review needs a PR that is ready for review';

function handsOffToReview(effect: ResultEffect): boolean {
  return effect.kind === 'comment'
    ? effect.marker === 'implementation-ready'
    : effect.kind === 'swap-state-label' && effect.to === 'code-review';
}

export function draftHandOffProblem(
  state: string,
  all: readonly ResultEffect[],
  index: number,
): string | undefined {
  const readyAgain = all.slice(index + 1).some((effect) => effect.kind === 'mark-pr-ready');
  return state === 'green' && !readyAgain && all.some(handsOffToReview) ? WHY : undefined;
}

import type { ResultEffect } from '@better-effect/zf-model';
import { STAGE_PREFIX, WAIT_LABEL } from '@better-effect/zf-process-rules';
import type { CheckFacts } from './effect-checks.ts';

export const DECIDED_BY_MODELS = 'decided-by:models';

export function labelsAfter(
  labels: readonly string[],
  effects: readonly ResultEffect[],
): readonly string[] {
  const current = new Set(labels);
  for (const effect of effects) {
    if (effect.kind === 'add-label') current.add(effect.label);
    if (effect.kind === 'remove-label') current.delete(effect.label);
  }
  return [...current];
}

function removeProblem(
  label: string,
  f: CheckFacts,
  before: readonly ResultEffect[],
): string | undefined {
  if (label !== WAIT_LABEL) return `a result removes only the label ${WAIT_LABEL}`;
  if (!f.labels.includes(label)) return `the issue does not hold ${WAIT_LABEL}`;
  return before.some((effect) => effect.kind === 'comment' && effect.marker === 'settled')
    ? undefined
    : `remove-label of ${WAIT_LABEL} follows a settled comment of the same result`;
}

function decidedByProblem(f: CheckFacts, before: readonly ResultEffect[]): string | undefined {
  const agreed = before.some(
    (effect) => effect.kind === 'comment' && effect.marker === 'decided-by-models',
  );
  return f.state === 'decide' && agreed
    ? undefined
    : `${DECIDED_BY_MODELS} follows a decided-by-models comment of the same result in decide`;
}

export function checkLabel(
  kind: 'add-label' | 'remove-label',
  label: string,
  f: CheckFacts,
  before: readonly ResultEffect[] = [],
): string | undefined {
  if (label.startsWith(STAGE_PREFIX)) return 'a stage label moves only by swap-state-label';
  if (kind === 'remove-label') return removeProblem(label, f, before);
  if (label === WAIT_LABEL) return undefined;
  if (label === DECIDED_BY_MODELS) return decidedByProblem(f, before);
  return label === `picked-by:${f.vendor}` && f.state === 'decide'
    ? undefined
    : `${label} is not a label a result may add`;
}

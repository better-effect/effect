import type { ResultEffect } from '@better-effect/zf-model';

const PLAN_GAP_ROWS: readonly string[] = Object.freeze([
  'red-to-plan',
  'green-plan-gap',
  'lint-plan-gap',
]);
const PLAN_GAP_MARKERS: readonly string[] = Object.freeze(['plan-gap', 'lint-plan-gap']);

export function planGapHandoff(effects: readonly ResultEffect[]): boolean {
  const toPlan = effects.filter(
    (effect) => effect.kind === 'swap-state-label' && effect.to === 'plan',
  );
  if (toPlan.length === 0) return false;
  const byRow = toPlan.some(
    (effect) => effect.kind === 'swap-state-label' && PLAN_GAP_ROWS.includes(effect.row),
  );
  const byMarker = effects.some(
    (effect) => effect.kind === 'comment' && PLAN_GAP_MARKERS.includes(effect.marker),
  );
  return byRow || byMarker;
}

export function disputeHandoff(effects: readonly ResultEffect[]): boolean {
  return effects.some(
    (effect) => effect.kind === 'swap-state-label' && effect.row === 'green-dispute',
  );
}

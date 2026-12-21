import type { ResultEffect } from '@better-effect/zf-model';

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

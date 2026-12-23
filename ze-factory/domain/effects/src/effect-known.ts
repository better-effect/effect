import type { EffectKind, ResultEffect } from '@better-effect/zf-model';
import type { Gathered } from './effect-gather.ts';
import { labelsAfter } from './effect-labels.ts';

const KEEPS_FACTS: readonly EffectKind[] = Object.freeze([
  'reply-thread',
  'resolve-thread',
  'reopen-thread',
]);

function relabelled(g: Gathered, effect: ResultEffect): Gathered {
  const labels = labelsAfter(g.facts.labels, [effect]);
  return {
    ...g,
    snapshot: { ...g.snapshot, issue: { ...g.snapshot.issue, labels } },
    facts: { ...g.facts, labels },
  };
}

export function knownAfter(
  g: Gathered | undefined,
  effect: ResultEffect,
  wasDone: boolean,
): Gathered | undefined {
  if (g === undefined) return undefined;
  if (effect.kind === 'push') return undefined;
  if (wasDone || KEEPS_FACTS.includes(effect.kind)) return g;
  const own = effect.kind === 'add-label' || effect.kind === 'remove-label';
  return own && effect.issue === undefined ? relabelled(g, effect) : undefined;
}

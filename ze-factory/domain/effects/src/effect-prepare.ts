import type { ResultEffect } from '@better-effect/zf-model';
import { verdictFrom } from './effect-check.ts';
import type { PlannedVerdict } from './effect-check.ts';
import { withAskerWorker } from './effect-asker.ts';
import type { Gathered } from './effect-gather.ts';
import {
  bodySigOf,
  normalizeEffectBody,
  normalizeStatus,
  replacedLines,
} from './effect-normalize.ts';

export interface Prepared {
  readonly effect: ResultEffect;
  readonly body: string;
  readonly bodySig: string | undefined;
  readonly notes: readonly string[];
}

export function prepare(
  effect: ResultEffect,
  before: readonly ResultEffect[],
  g: Gathered,
  body: string,
  headLater: boolean,
  planned: PlannedVerdict | undefined,
): Prepared {
  const pushBefore = before.some((earlier) => earlier.kind === 'push');
  const found = normalizeEffectBody(effect, body, g.facts, { pushBefore, headLater });
  const status = normalizeStatus(effect, g.facts, verdictFrom(g, planned)?.round);
  const filed = withAskerWorker(effect, found.body, g.facts.agentId);
  const kept = found.replaced.length === 0 && filed === found.body;
  return {
    effect: status.effect,
    body: filed,
    bodySig: kept ? undefined : bodySigOf(filed),
    notes: replacedLines([...found.replaced, ...status.replaced]),
  };
}

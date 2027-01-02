import { EVENT_LABEL, isEventTitle } from '@better-effect/zf-process-rules';
import type { EffectOf } from './effect-types.ts';

const DECISION_LABELS: readonly string[] = Object.freeze(['kind:decision', 'stage:decide']);

export function labelsToCheck(e: EffectOf<'file-issue'>): readonly string[] {
  return isEventTitle(e.title) ? e.labels.filter((label) => label !== EVENT_LABEL) : e.labels;
}

export function eventIssueProblem(e: EffectOf<'file-issue'>): string | undefined {
  return isEventTitle(e.title) && e.labels.some((label) => DECISION_LABELS.includes(label))
    ? 'an event issue is no decision issue: it takes no kind:decision and no stage:decide'
    : undefined;
}

export function labelsOfNewIssue(e: EffectOf<'file-issue'>): readonly string[] {
  return isEventTitle(e.title) && !e.labels.includes(EVENT_LABEL)
    ? [...e.labels, EVENT_LABEL]
    : e.labels;
}

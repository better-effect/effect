import { AUTHOR_MARKERS, newest } from './markers.ts';
import type { Marker } from './markers.ts';

export const REVIEW_CATEGORIES: ReadonlyMap<string, readonly string[]> = new Map([
  ['plan-review', Object.freeze(['facts', 'criteria', 'standards', 'design'])],
  ['code-review', Object.freeze(['mechanics', 'tests', 'bugs', 'standards'])],
]);

export function stageOf(state: string, category: string): string {
  return `${state}:${category}`;
}

export function isCategoryStage(token: string): boolean {
  const [state = '', category = '', ...rest] = token.split(':');
  return rest.length === 0 && REVIEW_CATEGORIES.get(state)?.includes(category) === true;
}

function readyOf(state: string, markers: readonly Marker[]): Marker | undefined {
  const author = AUTHOR_MARKERS.get(state);
  return author === undefined ? undefined : newest(markers, author[0]);
}

function verdictsOf(state: string, stage: string, markers: readonly Marker[]): readonly Marker[] {
  return markers.filter((marker) => {
    const named = marker.fields.get('stage');
    return marker.word === 'VERDICT' && (named === stage || named === state);
  });
}

export function openCategories(state: string, markers: readonly Marker[]): readonly string[] {
  const stages = (REVIEW_CATEGORIES.get(state) ?? []).map((category) => stageOf(state, category));
  const readyAt = readyOf(state, markers)?.createdAt ?? '';
  const latest = stages.map((stage) => newest(verdictsOf(state, stage, markers), 'VERDICT'));
  const allApproved = latest.every((verdict) => verdict?.approved === true);
  const noneThisRound = latest.every((verdict) => (verdict?.createdAt ?? '') <= readyAt);
  if (allApproved && noneThisRound) return stages;
  return stages.filter((_, index) => {
    const verdict = latest[index];
    if (verdict === undefined) return true;
    return verdict.createdAt <= readyAt && !verdict.approved;
  });
}

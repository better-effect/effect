import type { Marker } from './pick-markers.ts';
import { stageOfVerdict } from './verdicts.ts';

const REVIEW_CATEGORIES: ReadonlyMap<string, readonly string[]> = new Map([
  ['plan-review', Object.freeze(['facts', 'criteria', 'standards', 'design'])],
  ['code-review', Object.freeze(['mechanics', 'tests', 'bugs', 'standards'])],
]);
const ROUND_WORDS: ReadonlyMap<string, readonly string[]> = new Map([
  ['plan-review', Object.freeze(['PLAN READY'])],
  ['code-review', Object.freeze(['GREEN READY', 'MERGE WITHDRAWN'])],
]);
const SEPARATOR = ':';

export interface CategoryRead {
  readonly open: readonly string[];
  readonly approved: boolean;
}

export function categoryStages(state: string): readonly string[] {
  return (REVIEW_CATEGORIES.get(state) ?? []).map((name) => `${state}${SEPARATOR}${name}`);
}

export function stateOfStage(stage: string): string {
  return stage.split(SEPARATOR, 1)[0] ?? stage;
}

export function isCategoryStage(stage: string): boolean {
  return stage.includes(SEPARATOR);
}

export function isKnownCategory(stage: string): boolean {
  return categoryStages(stateOfStage(stage)).includes(stage);
}

function verdictsFor(stage: string, sorted: readonly Marker[]): readonly Marker[] {
  return sorted.filter((marker) => {
    if (marker.word !== 'VERDICT' || marker.fields.get('independence') === 'waived') return false;
    const named = stageOfVerdict(marker, sorted);
    return named === stage || named === stateOfStage(stage);
  });
}

function approvedBefore(verdicts: readonly Marker[], round: Marker): boolean {
  return verdicts.findLast((verdict) => verdict.createdAt < round.createdAt)?.approved === true;
}

export function readCategories(state: string, markers: readonly Marker[]): CategoryRead {
  const sorted = markers.toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
  const words = ROUND_WORDS.get(state) ?? [];
  const rounds = sorted.filter((marker) => words.includes(marker.word));
  const all = categoryStages(state).map((stage) => ({
    stage,
    verdicts: verdictsFor(stage, sorted),
  }));
  const restart = rounds.findLast((round) =>
    all.every((each) => approvedBefore(each.verdicts, round)),
  );
  const newest = all.map(({ stage, verdicts }) => {
    const last = verdicts.at(-1);
    const isKept = restart === undefined || (last?.createdAt ?? '') > restart.createdAt;
    return { stage, verdict: isKept ? last : undefined };
  });
  const roundStart = rounds.at(-1)?.createdAt ?? '';
  return {
    open: newest
      .filter(
        ({ verdict }) =>
          verdict === undefined || (!verdict.approved && verdict.createdAt < roundStart),
      )
      .map(({ stage }) => stage),
    approved: newest.every(({ verdict }) => verdict?.approved === true),
  };
}

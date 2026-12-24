export interface CategoryMarker {
  readonly word: string;
  readonly createdAt: string;
  readonly stage: string | undefined;
  readonly approved: boolean;
}

export const REVIEW_CATEGORIES: ReadonlyMap<string, readonly string[]> = new Map([
  ['plan-review', Object.freeze(['facts', 'criteria', 'standards', 'design'])],
  ['code-review', Object.freeze(['mechanics', 'tests', 'bugs', 'standards'])],
]);

export function stageOf(state: string, category: string): string {
  return `${state}:${category}`;
}

export function validStage(token: string): boolean {
  const [state, category, extra] = token.split(':');
  if (state === undefined || extra !== undefined) return false;
  if (category === undefined) return true;
  return REVIEW_CATEGORIES.get(state)?.includes(category) ?? false;
}

function readyWord(state: string): string {
  return state === 'plan-review' ? 'PLAN READY' : 'GREEN READY';
}

function newestBoundary(state: string, markers: readonly CategoryMarker[]): string | undefined {
  let latest: string | undefined;
  for (const marker of markers) {
    if (
      marker.word !== readyWord(state) &&
      !(state === 'code-review' && marker.word === 'MERGE WITHDRAWN')
    )
      continue;
    if (latest === undefined || marker.createdAt > latest) latest = marker.createdAt;
  }
  return latest;
}

function verdictsBefore(
  state: string,
  categories: readonly string[],
  boundary: string,
  markers: readonly CategoryMarker[],
): readonly CategoryMarker[] {
  return markers.filter(
    (marker) =>
      marker.word === 'VERDICT' &&
      marker.stage !== undefined &&
      (marker.stage === state ||
        categories.some((category) => marker.stage === stageOf(state, category))) &&
      marker.createdAt < boundary,
  );
}

function fullyApprovedBefore(
  state: string,
  categories: readonly string[],
  boundary: string,
  markers: readonly CategoryMarker[],
): boolean {
  const verdicts = verdictsBefore(state, categories, boundary, markers);
  return categories.every((category) => {
    const applicable = verdicts.filter(
      (marker) => marker.stage === state || marker.stage === stageOf(state, category),
    );
    const newest = applicable.at(-1);
    return newest?.approved === true;
  });
}

export function openCategories(
  state: string,
  markers: readonly CategoryMarker[],
): readonly string[] {
  const categories = REVIEW_CATEGORIES.get(state);
  if (categories === undefined) return [];
  const boundaries = markers.filter(
    (marker) =>
      marker.word === readyWord(state) ||
      (state === 'code-review' && marker.word === 'MERGE WITHDRAWN'),
  );
  const reset = boundaries
    .filter((boundary) => fullyApprovedBefore(state, categories, boundary.createdAt, markers))
    .at(-1)?.createdAt;
  const currentBoundary = newestBoundary(state, markers);
  return categories.filter((category) => {
    const applicable = markers.filter(
      (marker) =>
        marker.word === 'VERDICT' &&
        (marker.stage === state || marker.stage === stageOf(state, category)) &&
        (reset === undefined || marker.createdAt > reset),
    );
    const latest = applicable.at(-1);
    if (latest === undefined) return true;
    return (
      !latest.approved && (currentBoundary === undefined || latest.createdAt < currentBoundary)
    );
  });
}

export function everyApproved(state: string, markers: readonly CategoryMarker[]): boolean {
  const categories = REVIEW_CATEGORIES.get(state);
  if (categories === undefined) return false;
  return categories.every((category) => {
    const verdicts = markers.filter(
      (marker) =>
        marker.word === 'VERDICT' &&
        (marker.stage === state || marker.stage === stageOf(state, category)),
    );
    return verdicts.at(-1)?.approved === true;
  });
}

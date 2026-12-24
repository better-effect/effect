import type { ReleaseReason, ResultEffect, ResultFile, WorkState } from '@better-effect/zf-model';
import { ALWAYS_MARKERS } from '@better-effect/zf-process-rules';
import type { RowRule, TransitionTable } from '@better-effect/zf-process-rules';
import type { ResultProblem } from '@better-effect/zf-work-order';
import { planGapHandoff } from './plan-gap-handoff.ts';

type Outcome = Pick<ResultFile, 'outcome' | 'releaseReason'>;
type CommentEffect = Extract<ResultEffect, { kind: 'comment' }>;

const DEFAULT_REASON: Readonly<Partial<Record<ResultFile['outcome'], ReleaseReason>>> =
  Object.freeze({
    completed: 'done',
    'handed-off': 'handoff',
    blocked: 'blocked',
    failed: 'stopped',
    stopped: 'stopped',
  });

function problem(path: string, message: string): ResultProblem {
  return { path, message };
}

function reasonOf(r: Outcome): ReleaseReason | undefined {
  return r.releaseReason ?? DEFAULT_REASON[r.outcome];
}

function isAlways(marker: string): boolean {
  return ALWAYS_MARKERS.some((always) => always === marker);
}

function rowsOfMarker(
  marker: string,
  state: WorkState,
  t: TransitionTable,
  required: boolean,
): readonly RowRule[] {
  return [...t.rules.values()].filter(
    (row) =>
      row.from.some((stage) => stage === state) &&
      (row.events.kind === 'all' ||
        row.events.kind === 'one-of' ||
        (!required && row.events.kind === 'optional')) &&
      row.events.markers.some((key) => key === marker),
  );
}

function comments(
  effects: readonly ResultEffect[],
): readonly { readonly index: number; readonly effect: CommentEffect }[] {
  return effects.flatMap((effect, index) => (effect.kind === 'comment' ? [{ index, effect }] : []));
}

function kindProblems(effects: readonly ResultEffect[], r: Outcome): readonly ResultProblem[] {
  const swap = effects.findIndex((effect) => effect.kind === 'swap-state-label');
  const close = effects.findIndex((effect) => effect.kind === 'close-issue');
  const found: ResultProblem[] = [];
  if (swap >= 0 && r.outcome !== 'handed-off') {
    found.push(
      problem(`/effects/${String(swap)}`, 'a swap hands the item on: the outcome is handed-off'),
    );
  }
  if (close >= 0 && (r.outcome !== 'completed' || reasonOf(r) !== 'done')) {
    found.push(
      problem(
        `/effects/${String(close)}`,
        'a close finishes the item: the outcome is completed and the release reason is done',
      ),
    );
  }
  return found;
}

const NO_PUSH_OUTCOMES: readonly ResultFile['outcome'][] = Object.freeze([
  'blocked',
  'paused',
  'failed',
]);

function holdProblems(
  effects: readonly ResultEffect[],
  r: Outcome,
  done: number,
): readonly ResultProblem[] {
  const push = effects.findIndex((effect, index) => effect.kind === 'push' && index >= done);
  return push >= 0 && NO_PUSH_OUTCOMES.includes(r.outcome)
    ? [
        problem(
          `/effects/${String(push)}`,
          `a ${r.outcome} result has no push: remove it; the worktree is kept`,
        ),
      ]
    : [];
}

function gapProblems(effects: readonly ResultEffect[]): readonly ResultProblem[] {
  const push = effects.findIndex((effect) => effect.kind === 'push');
  return planGapHandoff(effects) && push >= 0
    ? [problem(`/effects/${String(push)}`, 'a plan gap hands unfinished work back: add no push')]
    : [];
}

function movesOf(
  effects: readonly ResultEffect[],
  state: WorkState,
  t: TransitionTable,
): readonly ResultProblem[] {
  const moved = effects.some(
    (effect) => effect.kind === 'swap-state-label' || effect.kind === 'close-issue',
  );
  if (moved) return [];
  return comments(effects).flatMap(({ index, effect }) => {
    const rows = rowsOfMarker(effect.marker, state, t, true);
    const stays = rows.some((row) => row.to.includes('same'));
    if (isAlways(effect.marker) || rows.length === 0 || stays) return [];
    return [
      problem(
        `/effects/${String(index)}`,
        `${effect.marker} moves the item by the row ${rows.map((row) => row.key).join(', ')}: add the swap of that row`,
      ),
    ];
  });
}

function handsOnProblems(
  effects: readonly ResultEffect[],
  r: Outcome,
  state: WorkState,
  t: TransitionTable,
): readonly ResultProblem[] {
  if (r.outcome !== 'handed-off' || reasonOf(r) !== 'handoff') return [];
  const done = effects.some(
    (effect) =>
      effect.kind === 'swap-state-label' ||
      effect.kind === 'close-issue' ||
      (effect.kind === 'comment' &&
        !isAlways(effect.marker) &&
        rowsOfMarker(effect.marker, state, t, false).length > 0),
  );
  return done
    ? []
    : [
        problem(
          '/outcome',
          'handed-off needs the swap, the close or the event marker that hands the item on',
        ),
      ];
}

function labelProblems(
  row: RowRule,
  index: number,
  effects: readonly ResultEffect[],
): readonly ResultProblem[] {
  return row.labels
    .filter((label) => !label.includes('<'))
    .filter(
      (label) => !effects.some((effect) => effect.kind === 'add-label' && effect.label === label),
    )
    .map((label) => problem(`/effects/${String(index)}`, `${row.key} needs add-label ${label}`));
}

function stayProblems(
  effects: readonly ResultEffect[],
  r: Outcome,
  state: WorkState,
  t: TransitionTable,
): readonly ResultProblem[] {
  const swapped = effects.some((effect) => effect.kind === 'swap-state-label');
  return comments(effects).flatMap(({ index, effect }) => {
    const rows = rowsOfMarker(effect.marker, state, t, true);
    if (rows.length === 0 || !rows.every((row) => row.to.every((target) => target === 'same'))) {
      return [];
    }
    return rows.flatMap((row) => [
      ...labelProblems(row, index, effects),
      ...(!swapped && row.reason !== undefined && reasonOf(r) !== row.reason
        ? [problem('/releaseReason', `${row.key} releases with ${row.reason}`)]
        : []),
    ]);
  });
}

const OWNER_WAIT = 'wait:owner';
const ASKING: readonly string[] = Object.freeze([
  'question',
  'needs-a-person',
  'models-disagree',
  'ready-for-owner-merge',
]);
const WAIT_WHY =
  'add-label wait:owner needs a comment before it that asks the person, with the marker question, needs-a-person, models-disagree or ready-for-owner-merge. With no such comment nobody knows what to answer. When the question is open already, name it and its issue in a needs-a-person comment and do not ask it again. When inputs/next-question.json holds an error, ask for your own issue again with the outcome needs-input: the runner then reads the number again. When the number still cannot be read, end as blocked with the cause and add no label';

function waitProblems(effects: readonly ResultEffect[], done: number): readonly ResultProblem[] {
  return effects.flatMap((effect, index) => {
    const waits =
      index >= done &&
      effect.kind === 'add-label' &&
      effect.label === OWNER_WAIT &&
      effect.issue === undefined;
    const asked = comments(effects.slice(0, index)).some(
      (each) => each.effect.issue === undefined && ASKING.includes(each.effect.marker),
    );
    return waits && !asked ? [problem(`/effects/${String(index)}`, WAIT_WHY)] : [];
  });
}

export function outcomeProblems(
  effects: readonly ResultEffect[],
  t: TransitionTable,
  r: Outcome,
  state: WorkState,
  done = 0,
): readonly ResultProblem[] {
  return [
    ...kindProblems(effects, r),
    ...holdProblems(effects, r, done),
    ...gapProblems(effects),
    ...movesOf(effects, state, t),
    ...handsOnProblems(effects, r, state, t),
    ...stayProblems(effects, r, state, t),
    ...waitProblems(effects, done),
  ];
}

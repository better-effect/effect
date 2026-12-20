import type { ResultEffect, ResultFile } from '@better-effect/zf-model/internal/documents.ts';
import type { MarkerKey } from '@better-effect/zf-process-rules/internal/marker-keys.ts';
import type { ReleaseReason, WorkState } from '@better-effect/zf-model/internal/model.ts';
import type { ResultProblem } from '@better-effect/zf-work-order/internal/result.ts';
import { swapEvidenceProblem } from '@better-effect/zf-process-rules/internal/swap-evidence.ts';
import type { EvidenceFacts } from '@better-effect/zf-process-rules/internal/swap-evidence.ts';
import { notWorkerRows } from '@better-effect/zf-process-rules/internal/transition-rows.ts';
import type {
  RowRule,
  Stage,
  TransitionTable,
} from '@better-effect/zf-process-rules/internal/transition-rows.ts';

export {
  allowedEffectsOf,
  eventMarkersOf,
  notWorkerRows,
  rowRules,
  tableOf,
} from '@better-effect/zf-process-rules/internal/transition-rows.ts';
export type {
  Events,
  RowRule,
  Stage,
  Target,
  TransitionTable,
} from '@better-effect/zf-process-rules/internal/transition-rows.ts';
export {
  checkMirror,
  factKeysOf,
  parseTable,
  parseTransitions,
  problemText,
  readTable,
  stagesOf,
  TRANSITION_CHECK,
} from '@better-effect/zf-process-rules/internal/transition-docs.ts';
export type {
  DocRow,
  MirrorProblem,
  TransitionsParsed,
} from '@better-effect/zf-process-rules/internal/transition-docs.ts';

export interface SwapFacts {
  readonly label: Stage | undefined;
  readonly newestStageMarker: MarkerKey | undefined;
  readonly claimStageBeforeFrozenLine: Stage | undefined;
  readonly postedMarkers: readonly MarkerKey[];
  readonly evidence: EvidenceFacts;
}
export type RowCheck =
  | { readonly kind: 'ok'; readonly row: RowRule; readonly to: Stage | 'closed' }
  | { readonly kind: 'refused'; readonly why: string; readonly invalidTransition: boolean };
export interface ReleasePlan {
  readonly at: number;
  readonly reason: ReleaseReason | undefined;
  readonly row: RowRule | undefined;
}
type SwapEffect = Extract<ResultEffect, { kind: 'swap-state-label' }>;
type CloseEffect = Extract<ResultEffect, { kind: 'close-issue' }>;
type Outcome = Pick<ResultFile, 'outcome' | 'releaseReason'>;

const STAGES: readonly string[] = Object.freeze([
  'plan',
  'plan-review',
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
  'decide',
  'approval',
]);
const REVIEW_ORDER: readonly Stage[] = Object.freeze(['plan-review', 'red-review', 'code-review']);
function isStage(text: string): text is Stage {
  return STAGES.includes(text);
}

function refused(why: string, invalidTransition = false): RowCheck {
  return { kind: 'refused', why, invalidTransition };
}

function eventsProblem(row: RowRule, posted: readonly MarkerKey[]): string | undefined {
  const events = row.events;
  if (events.kind === 'none' || events.kind === 'optional') return undefined;
  if (events.kind === 'all') {
    const missing = events.markers.filter((marker) => !posted.includes(marker));
    return missing.length === 0
      ? undefined
      : `${row.key} needs the event ${missing.join(', ')} first`;
  }
  return events.markers.some((marker) => posted.includes(marker))
    ? undefined
    : `${row.key} needs one of the events ${events.markers.join(', ')} first`;
}

function evidenceProblem(row: RowRule, f: SwapFacts): string | undefined {
  if (row.evidence === undefined) return undefined;
  return f.newestStageMarker !== undefined && row.evidence.includes(f.newestStageMarker)
    ? undefined
    : `${row.key} is a repair row: its evidence ${row.evidence.join(', ')} is not the newest stage marker`;
}

function targetOk(row: RowRule, state: WorkState, to: string, f: SwapFacts): string | undefined {
  if (row.to.some((target) => target === to)) return undefined;
  if (row.to.includes('before-frozen-line')) {
    return f.claimStageBeforeFrozenLine === to
      ? undefined
      : `${row.key} returns to ${f.claimStageBeforeFrozenLine ?? 'no stage: no claim before FROZEN LINE MISSING'}, not ${to}`;
  }
  const rank = REVIEW_ORDER.findIndex((stage) => stage === to);
  if (
    row.to.includes('earlier-review') &&
    rank >= 0 &&
    rank < REVIEW_ORDER.findIndex((stage) => stage === state)
  ) {
    return undefined;
  }
  return `${row.key} does not lead to ${to}`;
}

function rowFor(key: string, t: TransitionTable): RowRule | string {
  if (notWorkerRows().includes(key))
    return `${key} is a row of the sweep or of a person, not of a worker`;
  return t.rules.get(key) ?? `${key} is no row of the transition table`;
}

function fromProblem(
  row: RowRule,
  state: WorkState,
  from: string,
  f: SwapFacts,
): RowCheck | undefined {
  if (!row.from.some((stage) => stage === state) || !row.from.some((stage) => stage === from)) {
    return refused(`${row.key} does not start in ${state}`, true);
  }
  return f.label === from
    ? undefined
    : refused(`the stage label is ${f.label ?? 'missing'}, not ${from}`, true);
}

export function checkSwap(
  e: SwapEffect,
  state: WorkState,
  t: TransitionTable,
  f: SwapFacts,
): RowCheck {
  if (e.from === e.to) return refused('a swap changes the stage label: from and to are the same');
  const row = rowFor(e.row, t);
  if (typeof row === 'string') return refused(row);
  const start = fromProblem(row, state, e.from, f);
  if (start !== undefined) return start;
  const reason =
    targetOk(row, state, e.to, f) ??
    eventsProblem(row, f.postedMarkers) ??
    swapEvidenceProblem(row, {
      state,
      to: e.to,
      evidence: f.evidence,
      posted: f.postedMarkers,
      newestKey: f.newestStageMarker,
    });
  const to = e.to;
  if (reason !== undefined || !isStage(to)) return refused(reason ?? `${to} is no stage`);
  return { kind: 'ok', row, to };
}

function closeReason(row: RowRule, state: WorkState, f: SwapFacts): string | undefined {
  if (!row.from.some((stage) => stage === state)) return `${row.key} does not start in ${state}`;
  return eventsProblem(row, f.postedMarkers) ?? evidenceProblem(row, f);
}

export function checkClose(
  e: CloseEffect,
  state: WorkState,
  t: TransitionTable,
  f: SwapFacts,
): RowCheck {
  const target = e.reason === 'completed' ? 'closed-completed' : 'closed-not-planned';
  let first: RowCheck | undefined;
  for (const row of t.rules.values()) {
    if (!row.to.includes(target)) continue;
    const reason = closeReason(row, state, f);
    if (reason === undefined && f.label === state) return { kind: 'ok', row, to: 'closed' };
    first ??= refused(
      reason ?? `the stage label is ${f.label ?? 'missing'}, not ${state}`,
      reason === undefined,
    );
  }
  return first ?? refused(`no row closes an issue ${e.reason}`);
}

export function releasePlan(
  effects: readonly ResultEffect[],
  t: TransitionTable,
  r: Pick<ResultFile, 'outcome' | 'releaseReason'>,
): ReleasePlan {
  const at = effects.findIndex((effect) => effect.kind === 'swap-state-label');
  const swap = effects[at];
  const row = swap?.kind === 'swap-state-label' ? t.rules.get(swap.row) : undefined;
  return {
    at: row?.release === 'before-swap' ? at : effects.length,
    reason: r.releaseReason ?? row?.reason,
    row,
  };
}

function countProblems(effects: readonly ResultEffect[]): readonly ResultProblem[] {
  return (['push', 'swap-state-label', 'close-issue'] as const).flatMap((kind) =>
    effects.filter((effect) => effect.kind === kind).length > 1
      ? [{ path: '/effects', message: `at most one ${kind} effect in a result` }]
      : [],
  );
}

const SHA_MARKERS: readonly string[] = Object.freeze([
  'tests-ready',
  'implementation-ready',
  'dispute-accepted',
]);

function shaOrderProblems(effects: readonly ResultEffect[]): readonly ResultProblem[] {
  const push = effects.findIndex((effect) => effect.kind === 'push');
  return effects.flatMap((effect, index) =>
    push >= 0 && index < push && effect.kind === 'comment' && SHA_MARKERS.includes(effect.marker)
      ? [
          {
            path: `/effects/${String(index)}`,
            message: 'a marker with a sha= comes after the push',
          },
        ]
      : [],
  );
}

function statusProblems(effects: readonly ResultEffect[]): readonly ResultProblem[] {
  return effects.flatMap((effect, index) =>
    effect.kind === 'verdict-status' &&
    effect.state === 'success' &&
    effects[index + 1]?.kind !== 'rerun-verdict'
      ? [
          {
            path: `/effects/${String(index)}`,
            message: 'a success status is followed by rerun-verdict',
          },
        ]
      : [],
  );
}

function orderProblems(
  effects: readonly ResultEffect[],
  plan: ReleasePlan,
): readonly ResultProblem[] {
  const late =
    plan.row?.release === 'before-swap' && plan.at !== effects.length - 1
      ? [
          {
            path: `/effects/${String(plan.at)}`,
            message: 'no effect follows a swap that comes after the release',
          },
        ]
      : [];
  return [...late, ...shaOrderProblems(effects), ...statusProblems(effects)];
}

export function checkSequence(
  effects: readonly ResultEffect[],
  t: TransitionTable,
  r: Outcome,
): readonly ResultProblem[] {
  const plan = releasePlan(effects, t, r);
  const problems = [...countProblems(effects), ...orderProblems(effects, plan)];
  if (
    plan.row?.reason !== undefined &&
    r.releaseReason !== undefined &&
    r.releaseReason !== plan.row.reason
  ) {
    problems.push({
      path: '/releaseReason',
      message: `${plan.row.key} releases with ${plan.row.reason}, not ${r.releaseReason}`,
    });
  }
  return problems;
}

import type {
  ItemSnapshot,
  OrderEntry,
  PullSnapshot,
  QueueState,
  ResultEffect,
  ReleaseReason,
  RunOutcome,
  WorkState,
} from '@better-effect/zf-model';
import { pickFieldsOf, sameWorkerID } from '@better-effect/tools-pick';
import { WORK_STATE_NAMES, sameSha } from '@better-effect/zf-model';
import { codeReturnOf } from './code-return.ts';
import { checksOfState, checkStateOf } from './snapshot.ts';
import {
  approvedShaOf,
  frozenLineOf,
  frozenOf,
  newestDecisionOf,
  newestMarkerOf,
  mergedByPullOf,
  pullEndOf,
  verdictFieldsOf,
  verdictStageOf,
  conditionOf,
  L,
  PICK,
  REQUIRED_INPUTS,
  ROUTE_LINES,
} from '@better-effect/zf-process-rules';
import type { Marker, RequiredInput, RouteFile, RouteLine } from '@better-effect/zf-process-rules';

export { conditionOf, REQUIRED_INPUTS, ROUTE_LINES };
export type { RequiredInput, RouteFile, RouteLine };

export interface NoModelResult {
  readonly outcome: RunOutcome;
  readonly releaseReason: ReleaseReason;
  readonly effects: readonly ResultEffect[];
  readonly routeLine: string;
}
export type Release = 'waiting' | 'blocked' | 'done' | 'stopped';
export interface NoModelRoute extends NoModelResult {
  readonly step: string;
  readonly summary: string;
}
export type RouteResult =
  | { readonly kind: 'entry'; readonly entry: OrderEntry; readonly step: string }
  | { readonly kind: 'no-model'; readonly result: NoModelRoute };
export interface RouteInput {
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
  readonly vendor: string;
  readonly topWorker?: string | undefined;
  readonly now: number;
  readonly mergedOpenGraceMs: number | undefined;
}

export interface RouteContext {
  readonly slot: { readonly vendor: string; readonly agentId?: string };
  readonly topModels?: readonly string[] | undefined;
  readonly now: () => number;
  readonly mergedOpenGraceMs?: number | undefined;
}
export interface RouteFacts {
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
}

export function routeInputOf(context: RouteContext, facts: RouteFacts): RouteInput {
  return {
    ...facts,
    vendor: context.slot.vendor,
    topWorker: context.topModels === undefined ? undefined : context.slot.agentId,
    now: context.now(),
    mergedOpenGraceMs: context.mergedOpenGraceMs,
  };
}

export const WAIT_LABEL = 'wait:owner';
export const STAGE_PREFIX = 'stage:';
export const VERDICT_CHECK = 'review/verdict';
export const RUNNING_EXCLUDED: readonly string[] = Object.freeze(['Verdict', 'CI', VERDICT_CHECK]);
export const FAILED_EXCLUDED: readonly string[] = Object.freeze(['Verdict', 'CI', VERDICT_CHECK]);

function entryOf(
  kind: 'responsibility' | 'route',
  path: string,
  line: RouteLine,
  note?: string,
): RouteResult {
  const step = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/u, '');
  const text = note ?? `${line.file}: ${line.condition}`;
  return { kind: 'entry', entry: { kind, path, line: text }, step };
}

export function syntheticResult(
  release: Release,
  line: RouteLine,
  addLabel: string | undefined,
  note?: string,
): NoModelRoute {
  const text = note ?? `${line.file}: ${line.condition}`;
  const base = { routeLine: text, step: line.file, summary: `no model turn: ${text}` };
  const effects = addLabel === undefined ? [] : [{ kind: 'add-label' as const, label: addLabel }];
  switch (release) {
    case 'waiting':
      return { ...base, outcome: 'handed-off', releaseReason: 'waiting', effects };
    case 'blocked':
      return { ...base, outcome: 'blocked', releaseReason: 'blocked', effects };
    case 'done':
      return { ...base, outcome: 'completed', releaseReason: 'done', effects };
    case 'stopped':
      return { ...base, outcome: 'failed', releaseReason: 'stopped', effects };
    default:
      return release satisfies never;
  }
}

function noModel(release: Release, line: RouteLine, addLabel?: string, note?: string): RouteResult {
  return { kind: 'no-model', result: syntheticResult(release, line, addLabel, note) };
}

function stagesOf(snapshot: ItemSnapshot): readonly string[] {
  return snapshot.issue.labels.filter((label) => label.startsWith(STAGE_PREFIX));
}

function stateOfLabel(label: string): WorkState | undefined {
  const name = label.slice(STAGE_PREFIX.length);
  return WORK_STATE_NAMES.find((state) => state === name);
}

function ownInputProblem(state: WorkState, markers: readonly Marker[]): string | undefined {
  const own = REQUIRED_INPUTS.find(
    (input) => input.states.length === 1 && input.states[0] === state,
  );
  if (own === undefined) return undefined;
  const present =
    state === 'red'
      ? markers.some(
          (marker, at) =>
            verdictFieldsOf(marker)?.approved === true &&
            verdictStageOf(marker, markers.slice(0, at)) === 'plan-review',
        )
      : markers.some((marker) => own.markers.includes(marker.key));
  return present ? undefined : `missing input of ${state}: ${own.what}`;
}

function frozenProblem(snapshot: ItemSnapshot, markers: readonly Marker[]): string | undefined {
  const frozen = frozenOf(markers);
  if (frozen.kind === 'none') return undefined;
  if (frozen.kind === 'no-authority') {
    return `frozen commit: no approving test verdict reviewed RED READY sha=${frozen.sha}`;
  }
  const named = frozenLineOf(snapshot.pull?.body ?? '');
  const agrees = named !== undefined && sameSha(frozen.sha, named);
  return agrees
    ? undefined
    : `frozen line: the PR body names ${named ?? 'none'}, the frozen commit is ${frozen.sha} (${frozen.verdictUrl})`;
}

export function missingInputOf(
  state: WorkState,
  snapshot: ItemSnapshot,
  markers: readonly Marker[],
): string | undefined {
  const own = ownInputProblem(state, markers);
  if (own !== undefined) return own;
  if (state !== 'green' && state !== 'code-review' && state !== 'merge') return undefined;
  return frozenProblem(snapshot, markers);
}

function ownPickStands(input: RouteInput): boolean {
  const { issue, issueComments } = input.snapshot;
  const { topWorker } = input;
  if (topWorker === undefined) return issue.labels.includes(`picked-by:${input.vendor}`);
  return issueComments.some((comment) => {
    const run = comment.trusted ? pickFieldsOf(comment.body)?.get('run') : undefined;
    return run !== undefined && sameWorkerID(run.replace(/@[^@]*$/u, ''), topWorker);
  });
}

function decideRoute(input: RouteInput): RouteResult {
  const decision = newestDecisionOf(input.snapshot.issueComments);
  if (decision === 'QUESTION' || decision === 'MODELS DISAGREE') {
    return noModel('blocked', PICK.open, WAIT_LABEL);
  }
  if (decision === 'DECIDED BY MODELS') return noModel('blocked', PICK.agreed);
  if (ownPickStands(input)) {
    return noModel('stopped', input.topWorker === undefined ? PICK.own : PICK.ownWorker);
  }
  return entryOf('responsibility', 'responsibilities/decide/pick-an-option.md', L.decide);
}

function planReviewRoute(markers: readonly Marker[], newest: Marker | undefined): RouteResult {
  if (newest?.key === 'verified') {
    return entryOf(
      'responsibility',
      'responsibilities/plan-review/confirm-a-verification.md',
      L.verified,
    );
  }
  const approved =
    newest !== undefined &&
    verdictFieldsOf(newest)?.approved === true &&
    verdictStageOf(newest, markers.slice(0, markers.indexOf(newest))) === 'plan-review';
  return approved
    ? entryOf(
        'responsibility',
        'responsibilities/plan-review/write-the-plan-verdict.md',
        L.planApproved,
      )
    : entryOf('route', 'routes/in-plan-review-by-conclusion.md', L.byConclusion);
}

function approvedHeadOf(input: RouteInput): boolean {
  const { pull } = input.snapshot;
  const verdict = codeVerdictOf(input.markers);
  const fields = verdict === undefined ? undefined : verdictFieldsOf(verdict);
  const status = (pull?.checks ?? []).find((check) => check.name === VERDICT_CHECK);
  return (
    fields?.approved === true &&
    pull !== undefined &&
    sameSha(fields.sha, pull.headSha) &&
    status !== undefined &&
    checkStateOf(status) === 'success'
  );
}

function codeReviewRoute(input: RouteInput): RouteResult {
  const { pull } = input.snapshot;
  if (pull?.mergeState.toLowerCase() === 'dirty') {
    return entryOf(
      'responsibility',
      'responsibilities/code-review/return-a-pr-with-a-conflict.md',
      L.conflict,
    );
  }
  const failed = checksOfState(pull, 'failure').filter((name) => !FAILED_EXCLUDED.includes(name));
  if (failed.length > 0) {
    return entryOf(
      'responsibility',
      'responsibilities/code-review/return-a-pr-with-a-failed-check.md',
      L.failed,
    );
  }
  const back = codeReturnOf(input);
  if (back !== undefined) return { kind: 'no-model', result: back };
  const running = checksOfState(pull, 'pending').filter((name) => !RUNNING_EXCLUDED.includes(name));
  if (running.length > 0) return noModel('waiting', L.running);
  return approvedHeadOf(input)
    ? entryOf('responsibility', 'responsibilities/code-review/approve-code.md', L.approved)
    : entryOf('responsibility', 'responsibilities/code-review/review-code.md', L.review);
}

function mergedOf(input: RouteInput): boolean {
  if (input.queue?.state === 'MERGED' || input.snapshot.pull?.state === 'merged') return true;
  return mergedByPullOf(input.snapshot, input.markers);
}

function queuedOf(queue: QueueState | undefined): boolean {
  return queue !== undefined && queue.entry !== null;
}

function codeVerdictOf(markers: readonly Marker[]): Marker | undefined {
  return markers.findLast(
    (marker, at) =>
      verdictFieldsOf(marker) !== undefined &&
      verdictStageOf(marker, markers.slice(0, at)) === 'code-review',
  );
}

function ejectedOf(queue: QueueState | undefined, markers: readonly Marker[]): boolean {
  if (queue?.entry !== null) return false;
  const newest = queue.events.toSorted((a, b) => a.at.localeCompare(b.at)).at(-1);
  if (newest?.kind !== 'removed') return false;
  const approvedAt = Date.parse(codeVerdictOf(markers)?.createdAt ?? '');
  return !(Date.parse(newest.at) < approvedAt);
}

function notReadyOf(pull: PullSnapshot | undefined): boolean {
  if (pull === undefined) return false;
  const failed = checksOfState(pull, 'failure').filter((name) => !FAILED_EXCLUDED.includes(name));
  return failed.length > 0 || pull.mergeable === 'false' || pull.mergeState === 'dirty';
}

function mergedRoute(input: RouteInput): RouteResult | undefined {
  const { snapshot } = input;
  const ended = pullEndOf(snapshot, input.markers, 'merge', input.now, input.mergedOpenGraceMs);
  if (ended === 'merged-open') {
    return noModel('blocked', L.mergedOpen, WAIT_LABEL);
  }
  return mergedOf(input)
    ? noModel(snapshot.issue.state === 'closed' ? 'done' : 'waiting', L.queued)
    : undefined;
}

function mergeRoute(input: RouteInput): RouteResult {
  const { snapshot, queue } = input;
  const ended = mergedRoute(input);
  if (ended !== undefined) return ended;
  const approved = approvedShaOf(input.markers);
  if (approved === undefined) return entryOf('route', 'routes/in-merge.md', L.queue);
  const head = snapshot.pull?.headSha;
  if (head !== undefined && !sameSha(approved, head)) {
    return entryOf(
      'responsibility',
      'responsibilities/merge/withdraw-a-merge-after-a-new-commit.md',
      L.withdraw,
    );
  }
  if (queuedOf(queue)) return noModel('waiting', L.queued);
  if (ejectedOf(queue, input.markers))
    return entryOf('route', 'routes/in-merge-after-an-ejection.md', L.ejected);
  if (notReadyOf(snapshot.pull)) {
    return entryOf(
      'responsibility',
      'responsibilities/merge/withdraw-a-merge-that-is-not-ready.md',
      L.notReady,
    );
  }
  return entryOf('responsibility', 'responsibilities/merge/queue-a-merge.md', L.queue);
}

const PLAN_ROUTE = 'routes/in-plan.md';
const RED_ROUTE = 'routes/in-red.md';
const GREEN_ROUTE = 'routes/in-green.md';
const RED_REVIEW_FILE = 'responsibilities/red-review/review-tests.md';

function inconsistent(cause: string): RouteResult {
  return entryOf(
    'responsibility',
    'responsibilities/any-stage/stop-an-inconsistent-item.md',
    L.missing,
    cause,
  );
}

function byState(state: WorkState, input: RouteInput, newest: Marker | undefined): RouteResult {
  switch (state) {
    case 'plan':
      return input.snapshot.issue.state === 'closed'
        ? noModel('done', L.closed)
        : entryOf('route', PLAN_ROUTE, L.plan);
    case 'plan-review':
      return planReviewRoute(input.markers, newest);
    case 'red':
      return entryOf('route', RED_ROUTE, L.red);
    case 'red-review':
      return entryOf('responsibility', RED_REVIEW_FILE, L.redReview);
    case 'green':
      return entryOf('route', GREEN_ROUTE, L.green);
    case 'code-review':
      return codeReviewRoute(input);
    case 'merge':
      return mergeRoute(input);
    case 'decide':
      return decideRoute(input);
    default:
      return state satisfies never;
  }
}

function stageProblemOf(stages: readonly string[]): RouteResult | undefined {
  if (stages.length >= 2) return inconsistent(`two stage labels: ${stages.join(', ')}`);
  const [only] = stages;
  if (only === undefined) return noModel('stopped', L.noState);
  return stateOfLabel(only) === undefined ? noModel('stopped', L.otherwise) : undefined;
}

function beforeState(
  input: RouteInput,
  stages: readonly string[],
  state: WorkState | undefined,
): RouteResult | undefined {
  if (stages.length < 2 && state === 'decide') return decideRoute(input);
  const newest = newestMarkerOf(input.markers, state ?? 'plan');
  if (newest?.key === 'question') return noModel('blocked', L.asked, WAIT_LABEL);
  return stageProblemOf(stages);
}

export function routeOf(input: RouteInput): RouteResult {
  const { snapshot } = input;
  if (snapshot.issue.labels.includes(WAIT_LABEL)) return noModel('waiting', L.waits);
  const stages = stagesOf(snapshot);
  const [only] = stages;
  const state = only === undefined ? undefined : stateOfLabel(only);
  const early = beforeState(input, stages, state);
  if (early !== undefined) return early;
  if (state === undefined) return noModel('stopped', L.otherwise);
  const own = ownInputProblem(state, input.markers);
  if (own !== undefined)
    return noModel('blocked', L.missingInput, WAIT_LABEL, `NEEDS-HUMAN ${own}`);
  const cause = missingInputOf(state, snapshot, input.markers);
  if (cause !== undefined) return inconsistent(cause);
  const ended = pullEndOf(snapshot, input.markers, state, input.now, input.mergedOpenGraceMs);
  if (ended === 'closed-unmerged') {
    return noModel('blocked', L.pullClosed, WAIT_LABEL);
  }
  return byState(state, input, newestMarkerOf(input.markers, state));
}

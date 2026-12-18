import { RUN_FILES } from './constants.ts';
import type {
  EffectKind,
  ItemSnapshot,
  NewestMarker,
  OrderEntry,
  OrderFacts,
  OrderInput,
  QueueState,
  WorkOrder,
} from './documents.ts';
import type { StateError } from './errors.ts';
import type { TransitionRowView } from './inputs.ts';
import type { Independence, TransitionRow, WorkState, WorktreeRecord } from './model.ts';
import type { Exec, GitPort, TrackerPort } from './ports.ts';
import { FAILED_EXCLUDED, RUNNING_EXCLUDED, STAGE_PREFIX } from './route.ts';
import { frozenOf, newestMarkerOf, roundOf } from './route-facts.ts';
import type { Marker, MarkerText, ProcessLayout } from './route-facts.ts';
import type { RunFiles } from './run-files.ts';
import type { SerialLock } from './serial-lock.ts';
import { checksOfState } from './snapshot.ts';
import type { StopSignal } from './prepare.ts';
import type { Claimed } from './steps.ts';
import { ORDER_RULES } from './work-order-text.ts';
import type { BaseStand } from './base-stand.ts';
import type { Op } from '@better-effect/kernel';

export interface PrepareContext {
  readonly tracker: TrackerPort;
  readonly git: GitPort;
  readonly exec: Exec;
  readonly files: RunFiles;
  readonly layout: ProcessLayout;
  readonly repository: string;
  readonly mainClone: string;
  readonly worktreesFolder: string;
  readonly nxCacheFolder: string;
  readonly base: BaseStand;
  readonly markerTexts: readonly MarkerText[];
  readonly rows: readonly TransitionRowView[];
  readonly slot: { readonly agentId: string; readonly model: string; readonly vendor: string };
  readonly lock: SerialLock;
  readonly signal: StopSignal;
  readonly now: () => number;
  readonly record: (patch: { readonly worktree: WorktreeRecord }) => Op<void, StateError>;
}
export interface OrderParts {
  readonly context: PrepareContext;
  readonly claimed: Claimed;
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
  readonly entry: OrderEntry;
  readonly worktree: { readonly record: WorktreeRecord; readonly baseSha: string } | undefined;
  readonly inputs: readonly OrderInput[];
}

export const BASE_EFFECTS: readonly EffectKind[] = Object.freeze([
  'comment',
  'file-issue',
  'add-dependency',
  'add-label',
]);
function stateEffects(): Readonly<Record<WorkState, readonly EffectKind[]>> {
  return {
    plan: [
      'swap-state-label',
      'edit-issue-body',
      'remove-label',
      'remove-dependency',
      'close-issue',
    ],
    'plan-review': ['swap-state-label', 'remove-label', 'close-issue'],
    red: ['push', 'swap-state-label', 'open-pr', 'edit-pr-body'],
    'red-review': ['swap-state-label', 'edit-pr-body'],
    green: [
      'push',
      'swap-state-label',
      'edit-pr-body',
      'mark-pr-ready',
      'update-branch',
      'rerun-failed-jobs',
    ],
    'code-review': [
      'swap-state-label',
      'review',
      'verdict-status',
      'dismiss-review',
      'rerun-failed-jobs',
      'update-branch',
    ],
    merge: [
      'swap-state-label',
      'queue-pr',
      'enqueue-pr',
      'update-branch',
      'rerun-verdict',
      'rerun-failed-jobs',
    ],
    decide: ['remove-label', 'close-issue'],
  };
}

export const STATE_EFFECTS: Readonly<Record<WorkState, readonly EffectKind[]>> =
  Object.freeze(stateEffects());
const REVIEW_STATES: readonly WorkState[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);

export function allowedEffectsOf(
  state: WorkState,
  rows: readonly TransitionRow[],
): readonly EffectKind[] {
  const own = rows.filter((row) => row.from.includes(state));
  const swaps = own.some((row) => row.to !== state && row.to !== 'closed');
  const closes = own.some((row) => row.to === 'closed');
  const kept = STATE_EFFECTS[state].filter(
    (kind) =>
      (kind !== 'swap-state-label' || swaps) &&
      (state === 'decide' || kind !== 'close-issue' || closes),
  );
  return [...new Set([...kept, ...BASE_EFFECTS])];
}

function newestOf(markers: readonly Marker[], state: WorkState): NewestMarker | null {
  const found = newestMarkerOf(markers, state);
  if (found === undefined) return null;
  return state === 'decide'
    ? { key: found.key, firstLine: '', url: '', createdAt: found.createdAt, on: found.on }
    : {
        key: found.key,
        firstLine: found.firstLine,
        url: found.url,
        createdAt: found.createdAt,
        on: found.on,
      };
}

function factsOf(parts: OrderParts): OrderFacts {
  const { snapshot, claimed, markers } = parts;
  const frozen = frozenOf(markers);
  const independence: Independence | null = REVIEW_STATES.includes(claimed.state)
    ? claimed.independence
    : null;
  return {
    stageLabel: snapshot.issue.labels.find((label) => label.startsWith(STAGE_PREFIX)) ?? '',
    newestMarker: newestOf(markers, claimed.state),
    mergeState:
      snapshot.pull === undefined || snapshot.pull.mergeState === ''
        ? null
        : snapshot.pull.mergeState,
    failedChecks: checksOfState(snapshot.pull, 'failure').filter(
      (name) => !FAILED_EXCLUDED.includes(name),
    ),
    runningChecks: checksOfState(snapshot.pull, 'pending').filter(
      (name) => !RUNNING_EXCLUDED.includes(name),
    ).length,
    frozenSha: frozen.kind === 'frozen' ? frozen.sha : null,
    independence,
    blockers: snapshot.blockers
      .filter((blocker) => blocker.open)
      .map((blocker) => ({
        number: blocker.number,
        decision: blocker.labels.includes('kind:decision'),
      })),
    continues: claimed.continues ?? null,
  };
}

export function orderOf(parts: OrderParts): WorkOrder {
  const { context, claimed, snapshot, markers, worktree } = parts;
  const { pull } = snapshot;
  return {
    version: 1,
    runId: claimed.runId,
    agentId: context.slot.agentId,
    model: context.slot.model,
    vendor: context.slot.vendor,
    repository: context.repository,
    mainClone: context.mainClone,
    mainSha: context.base.mainSha,
    issue: { number: snapshot.issue.number, title: snapshot.issue.title, url: snapshot.issue.url },
    state: claimed.state,
    round: roundOf(claimed.state, markers),
    pull:
      pull === undefined
        ? null
        : { number: pull.number, branch: pull.branch, headSha: pull.headSha, draft: pull.draft },
    worktree:
      worktree === undefined
        ? null
        : {
            path: worktree.record.path,
            branch: worktree.record.branch,
            detached: worktree.record.detached,
            baseSha: worktree.baseSha,
          },
    runDir: claimed.runDir,
    resultFile: `${claimed.runDir}/${RUN_FILES.result}`,
    resultSchema: `${claimed.runDir}/${RUN_FILES.schema}`,
    entry: { ...parts.entry, path: `${context.layout.folder}/${parts.entry.path}` },
    facts: factsOf(parts),
    inputs: parts.inputs,
    allowedEffects: allowedEffectsOf(claimed.state, context.rows),
    limits: { inputRounds: 5, gateRounds: 3 },
    rules: ORDER_RULES,
  };
}

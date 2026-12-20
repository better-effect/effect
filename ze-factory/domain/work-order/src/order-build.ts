import { RUN_FILES } from '@better-effect/zf-model/internal/constants.ts';
import type {
  ItemSnapshot,
  NewestMarker,
  OrderEntry,
  OrderFacts,
  OrderInput,
  QueueState,
  WorkOrder,
} from '@better-effect/zf-model/internal/documents.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { TransitionRowView } from './inputs.ts';
import type {
  Independence,
  WorkState,
  WorktreeRecord,
} from '@better-effect/zf-model/internal/model.ts';
import type { Exec } from '@better-effect/zf-ports/internal/exec.ts';
import type { GitPort } from '@better-effect/zf-ports/internal/git.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';
import { FAILED_EXCLUDED, RUNNING_EXCLUDED, STAGE_PREFIX } from './route.ts';
import {
  frozenOf,
  newestMarkerOf,
  roundOf,
} from '@better-effect/zf-process-rules/internal/route-facts.ts';
import type {
  Marker,
  MarkerText,
  ProcessLayout,
} from '@better-effect/zf-process-rules/internal/route-facts.ts';
import type { RunFiles } from '@better-effect/zf-state/internal/run-files.ts';
import type { SerialLock } from '@better-effect/zf-model/internal/serial-lock.ts';
import { checksOfState } from './snapshot.ts';
import { allowedEffectsOf } from '@better-effect/zf-process-rules/internal/transition-rows.ts';
import type { StopSignal } from '@better-effect/zf-worktrees/internal/prepare.ts';
import type { Claimed } from '@better-effect/zf-claims/internal/claim-types.ts';
import { orderRulesOf } from './work-order-text.ts';
import type { BaseStand } from '@better-effect/zf-worktrees/internal/base-stand.ts';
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
  readonly questionQueue: number;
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

const REVIEW_STATES: readonly WorkState[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);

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
    allowedEffects: allowedEffectsOf(claimed.state),
    limits: { inputRounds: 5, gateRounds: 3 },
    rules: orderRulesOf(worktree === undefined),
  };
}

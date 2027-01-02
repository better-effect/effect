import { STAGES, workflowOf } from '@better-effect/tools-pick';
import { STAGE_PREFIX } from '@better-effect/tools-pick/model';
import { MAX_GATE_ROUNDS, MAX_INPUT_ROUNDS, RUN_FILES } from '@better-effect/zf-model';
import type {
  ItemSnapshot,
  NewestMarker,
  OrderEntry,
  OrderFacts,
  OrderInput,
  OrderPointer,
  QueueState,
  WorkOrder,
  StateError,
  Independence,
  WorkState,
  WorktreeRecord,
  SerialLock,
  OpMeter,
} from '@better-effect/zf-model';
import type { TransitionRowView } from './inputs.ts';
import type {
  Exec,
  GitPort,
  IssueTrackerPort,
  Log,
  MergeQueuePort,
  PullRequestPort,
} from '@better-effect/zf-ports';
import { failedChecksOf } from './failed-checks.ts';
import { markerRowsOf } from './marker-lines.ts';
import { RUNNING_EXCLUDED } from './route.ts';
import {
  frozenOf,
  newestMarkerOf,
  roundOf,
  allowedEffectsOf,
} from '@better-effect/zf-process-rules';
import type {
  CodeLookup,
  Marker,
  MarkerText,
  ProcessLayout,
  StatePack,
} from '@better-effect/zf-process-rules';
import type { RunFiles } from '@better-effect/zf-state';
import { checksOfState } from './snapshot.ts';
import type {
  AdoptAsk,
  AheadTaken,
  StopSignal,
  BaseStand,
  StandingOf,
} from '@better-effect/zf-worktrees';
import type { Claimed } from '@better-effect/zf-claims';
import type { OrderTuning } from './order-tuning.ts';
import { orderTreeOf } from './tree-facts.ts';
import type { MadeTree } from './tree-facts.ts';
import { orderKindOf, orderRulesOf } from './order-rules.ts';
import { sessionCheckRuleFor } from './session-check-rule.ts';
import { decideRulesOf } from './decide-quorum-rule.ts';
import { commitAllowRulesOf } from './commit-allow-rule.ts';
import { attributesRulesOf, plannedAttributesOf, plansAttributes } from './planned-attributes.ts';
import { plannedFilesOf } from './planned-files.ts';
import type { Op } from '@better-effect/kernel';

export interface PrepareContext extends OrderTuning {
  readonly tracker: IssueTrackerPort & PullRequestPort & MergeQueuePort;
  readonly git: GitPort;
  readonly exec: Exec;
  readonly files: RunFiles;
  readonly layout: ProcessLayout;
  readonly repository: string;
  readonly mainClone: string;
  readonly worktreesFolder: string;
  readonly nxCacheFolder: string;
  readonly builtFiles: readonly string[];
  readonly questionQueue: number;
  readonly hostRules: readonly string[];
  readonly base: BaseStand;
  readonly markerTexts: readonly MarkerText[];
  readonly markerRows?: ReadonlyMap<string, string>;
  readonly rows: readonly TransitionRowView[];
  readonly slot: { readonly agentId: string; readonly model: string; readonly vendor: string };
  readonly lock: SerialLock;
  readonly instance: string;
  readonly standing: StandingOf;
  readonly log?: Log;
  readonly signal: StopSignal;
  readonly meter?: OpMeter | undefined;
  readonly now: () => number;
  readonly leaseUntil?: () => string | undefined;
  readonly mergedOpenGraceMs?: number;
  readonly privateDir?: string | undefined;
  readonly record: (patch: { readonly worktree: WorktreeRecord }) => Op<void, StateError>;
  readonly adopt?: (ask: AdoptAsk) => Op<AheadTaken, StateError>;
}
export interface OrderParts {
  readonly context: PrepareContext;
  readonly claimed: Claimed;
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
  readonly entry: OrderEntry;
  readonly worktree: MadeTree | undefined;
  readonly inputs: readonly OrderInput[];
  readonly originMain?: string | undefined;
  readonly pack?: StatePack | undefined;
  readonly pointers?: readonly OrderPointer[];
  readonly codes?: CodeLookup;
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
    failedChecks: failedChecksOf(snapshot.pull),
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

type Supplied = Pick<WorkOrder, 'originMain' | 'markerRows' | 'pack' | 'pointers'>;

function suppliedOf(parts: OrderParts): Supplied {
  const { originMain, context, claimed, pack, pointers = [], codes = () => undefined } = parts;
  const { markerRows } = context;
  return {
    ...(originMain === undefined ? {} : { originMain }),
    ...(markerRows === undefined ? {} : { markerRows: markerRowsOf(claimed, markerRows, codes) }),
    ...(pack === undefined ? {} : { pack: pack.sources }),
    ...(pointers.length === 0 ? {} : { pointers }),
  };
}

export function orderOf(parts: OrderParts): WorkOrder {
  const { context, claimed, snapshot, markers, worktree } = parts;
  const { pull } = snapshot;
  const name = workflowOf(snapshot.issue);
  const expedited = snapshot.issue.labels.includes('priority:hotfix');
  const allowedEffects = allowedEffectsOf(claimed.state);
  const kind = orderKindOf({ worktree: worktree ?? null, allowedEffects });
  const code = STAGES[claimed.state]?.code === true;
  const edits = code && kind === 'write';
  const planned = edits && plansAttributes(snapshot.issue.body);
  return {
    workflow: { name, expedited },
    version: 1,
    runId: claimed.runId,
    agentId: context.slot.agentId,
    model: context.slot.model,
    vendor: context.slot.vendor,
    repository: context.repository,
    mainClone: context.mainClone,
    mainSha: context.base.mainSha,
    ...suppliedOf(parts),
    ...plannedAttributesOf(planned),
    ...plannedFilesOf({ edits, state: claimed.state, body: snapshot.issue.body, markers }),
    issue: { number: snapshot.issue.number, title: snapshot.issue.title, url: snapshot.issue.url },
    state: claimed.state,
    round: roundOf(claimed.state, markers),
    pull:
      pull === undefined
        ? null
        : { number: pull.number, branch: pull.branch, headSha: pull.headSha, draft: pull.draft },
    worktree: orderTreeOf(worktree),
    runDir: claimed.runDir,
    resultFile: `${claimed.runDir}/${RUN_FILES.result}`,
    resultSchema: `${claimed.runDir}/${RUN_FILES.schema}`,
    entry: { ...parts.entry, path: `${context.layout.folder}/${parts.entry.path}` },
    facts: factsOf(parts),
    inputs: parts.inputs,
    allowedEffects,
    limits: context.limits ?? { inputRounds: MAX_INPUT_ROUNDS, gateRounds: MAX_GATE_ROUNDS },
    rules: [
      ...decideRulesOf(claimed.state, context.slot.agentId, context.topModels),
      ...commitAllowRulesOf(context.commitAllow, snapshot.issue.number, edits),
      ...attributesRulesOf(planned),
      ...orderRulesOf(
        worktree?.record.path ?? null,
        context.hostRules,
        kind,
        code,
        sessionCheckRuleFor(context, worktree),
      ),
    ],
  };
}

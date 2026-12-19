import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HerdrError, StateError } from './errors.ts';
import type { DirectorState, SlotRecord } from './model.ts';
import type { Agent, Workspace } from './ports.ts';
import { paneEnv } from './session-env.ts';
import type { SessionDeps } from './session-kit.ts';
import { isLabelOf, workspaceLabel } from './slots.ts';
import type { SlotChange, SlotPlan } from './slots.ts';
import { tried, valueOp } from './try-op.ts';

export const RECOVER_WHY = 'another life of the Herdr server; the recover decides';

export type Reason = 'person-go' | 'environment-unknown' | 'answer-changed';
export type Planned = Exclude<SlotChange, { readonly kind: 'gone' }>;
export type Action =
  | { readonly kind: 'reuse'; readonly plan: SlotPlan; readonly why: string | undefined }
  | {
      readonly kind: 'restart';
      readonly plan: SlotPlan;
      readonly paneId: string;
      readonly workspaceId: string;
      readonly reason: Reason;
    }
  | { readonly kind: 'start'; readonly plan: SlotPlan; readonly paneId: string };
export interface Made {
  readonly workspaceId: string;
  readonly slot: string;
  readonly previous: SlotRecord | undefined;
}
export interface View {
  readonly workspaces: readonly Workspace[];
  readonly agents: readonly Agent[];
  readonly serverId: string | undefined;
  readonly made: Made[];
  readonly warnings: string[];
}
interface Spot {
  readonly workspaceId: string;
  readonly paneId: string;
}

const FRESH_RUNS = Object.freeze({
  phase: 'free',
  run: null,
  nextPickAt: null,
  runsDone: 0,
  failedInRow: 0,
  stuckInRow: 0,
} as const);

function keptRuns(
  previous: SlotRecord | undefined,
): Pick<SlotRecord, 'phase' | 'run' | 'nextPickAt' | 'runsDone' | 'failedInRow' | 'stuckInRow'> {
  return previous === undefined
    ? FRESH_RUNS
    : {
        phase: previous.phase,
        run: previous.run,
        nextPickAt: previous.nextPickAt,
        runsDone: previous.runsDone,
        failedInRow: previous.failedInRow,
        stuckInRow: previous.stuckInRow,
      };
}

export function recordFor(
  plan: SlotPlan,
  place: Spot,
  previous: SlotRecord | undefined,
): SlotRecord {
  return {
    slot: plan.slot,
    agentId: plan.agentId,
    role: plan.role,
    harness: plan.harness,
    model: plan.model,
    vendor: plan.vendor,
    herdr: place,
    session: {
      state: 'not-started',
      sessionRef: null,
      clearedAt: null,
      startedIn: null,
      lastTryAt: null,
    },
    ...keptRuns(previous),
  };
}

export function upserted(state: DirectorState, record: SlotRecord): DirectorState {
  const known = state.slots.some((each) => each.slot === record.slot);
  return {
    ...state,
    slots: known
      ? state.slots.map((each) => (each.slot === record.slot ? record : each))
      : [...state.slots, record],
  };
}

export function removed(state: DirectorState, slot: string): DirectorState {
  return { ...state, slots: state.slots.filter((each) => each.slot !== slot) };
}

function sameAction(
  plan: SlotPlan,
  record: SlotRecord,
  agent: Agent,
  serverID: string | undefined,
): Action {
  const restart = (reason: Reason): Action => ({
    kind: 'restart',
    plan,
    reason,
    paneId: agent.paneId,
    workspaceId: record.herdr?.workspaceId ?? '',
  });
  if (agent.kind !== plan.harness) return restart('environment-unknown');
  if (record.session.state === 'needs-person' && record.run === null) return restart('person-go');
  if (serverID !== undefined && record.session.startedIn === serverID) {
    return { kind: 'reuse', plan, why: undefined };
  }
  return record.run === null
    ? restart('environment-unknown')
    : { kind: 'reuse', plan, why: RECOVER_WHY };
}

function agentAction(change: Planned, agent: Agent, serverID: string | undefined): Action {
  const { plan } = change;
  if (change.kind === 'new') return { kind: 'start', plan, paneId: agent.paneId };
  if (change.kind === 'same') return sameAction(plan, change.record, agent, serverID);
  return change.record.run === null
    ? {
        kind: 'restart',
        plan,
        reason: 'answer-changed',
        paneId: agent.paneId,
        workspaceId: change.record.herdr?.workspaceId ?? '',
      }
    : { kind: 'reuse', plan, why: undefined };
}

function spaceOf(
  workspaces: readonly Workspace[],
  plan: SlotPlan,
  record: SlotRecord | undefined,
): Workspace | undefined {
  const known = record?.herdr?.workspaceId;
  return (
    workspaces.find((space) => space.workspaceId === known) ??
    workspaces.find((space) => isLabelOf(space.label, plan.slot))
  );
}

function paneOf(space: Workspace, record: SlotRecord | undefined): string | undefined {
  return record?.herdr?.workspaceId === space.workspaceId ? record.herdr.paneId : space.rootPaneId;
}

export function rollback(deps: SessionDeps, made: readonly Made[]): Op<void, StateError> {
  return op<{ errors: StateError }>('ensure-rollback')(async (ctx) => {
    for (const each of made) {
      const closed = await ctx.use(tried(deps.herdr.closeWorkspace(each.workspaceId)));
      if (!closed.ok) {
        deps.log.event({
          slot: each.slot,
          event: 'close-failed',
          detail: { code: closed.error.code },
        });
      }
      const { previous } = each;
      await ctx.use(
        deps.book.update((state) =>
          previous === undefined ? removed(state, each.slot) : upserted(state, previous),
        ),
      );
    }
  });
}

function create(
  deps: SessionDeps,
  view: View,
  change: Planned,
): Op<Action, HerdrError | StateError> {
  return op<{ errors: HerdrError | StateError }>('ensure-create')(async (ctx) => {
    const { plan } = change;
    const previous = change.kind === 'new' ? undefined : change.record;
    const made = await ctx.use(
      tried(
        deps.herdr.createWorkspace({
          cwd: deps.paths.mainClone,
          label: workspaceLabel(plan.slot, plan.model),
          env: paneEnv({
            home: deps.paths.home,
            nxCache: deps.paths.nxCache,
            slot: plan.slot,
            model: plan.model,
            harness: deps.harnessOf(plan.harness),
          }),
        }),
      ),
    );
    if (!made.ok) {
      await ctx.use(rollback(deps, view.made));
      return ctx.fail(made.error);
    }
    view.made.push({ workspaceId: made.value.workspaceId, slot: plan.slot, previous });
    await ctx.use(
      deps.book.update((state) => upserted(state, recordFor(plan, made.value, previous))),
    );
    return { kind: 'start', plan, paneId: made.value.paneId };
  });
}

function placeSlot(
  deps: SessionDeps,
  view: View,
  change: Planned,
): Op<Action, HerdrError | StateError> {
  return op<{ errors: HerdrError | StateError }>('ensure-place')(async (ctx) => {
    const { plan } = change;
    const record = change.kind === 'new' ? undefined : change.record;
    const space = spaceOf(view.workspaces, plan, record);
    const pane = space === undefined ? undefined : paneOf(space, record);
    if (space !== undefined && pane !== undefined) {
      const spot = { workspaceId: space.workspaceId, paneId: pane };
      await ctx.use(deps.book.update((state) => upserted(state, recordFor(plan, spot, record))));
      return { kind: 'start', plan, paneId: pane };
    }
    if (space !== undefined) {
      const closed = await ctx.use(tried(deps.herdr.closeWorkspace(space.workspaceId)));
      if (!closed.ok) {
        view.warnings.push(`${plan.slot}: the old workspace did not close (${closed.error.code})`);
      }
    }
    return ctx.use(create(deps, view, change));
  });
}

export function decide(
  deps: SessionDeps,
  view: View,
  change: Planned,
): Op<Action, HerdrError | StateError> {
  const agent = view.agents.find((each) => each.name === change.plan.slot);
  if (agent !== undefined && change.kind !== 'new') {
    return valueOp(agentAction(change, agent, view.serverId));
  }
  if (change.kind !== 'new' && change.record.run !== null) {
    return valueOp<Action>({ kind: 'reuse', plan: change.plan, why: RECOVER_WHY });
  }
  return placeSlot(deps, view, change);
}

import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  CoreError,
  StateError,
  DirectorState,
  SlotRecord,
  TerminalPlace,
} from '@better-effect/zf-model';
import type { Agent, HostTerminal } from '@better-effect/zf-session-host-contract';
import { repairPlacement } from './session-kit.ts';
import { lostReasonOf, reopenTerminal } from './session-reopen.ts';
import type { SessionDeps } from './session-kit.ts';
import { whereLabel } from './slots.ts';
import type { SlotChange, SlotPlan } from './slots.ts';
import { holdsOf, patchSlot } from '@better-effect/zf-state';
import { isCodeHarness, slotParked, tried, valueOp } from '@better-effect/zf-model';

export const RECOVER_WHY = 'another life of the session; the recover decides';

export type Reason = 'person-go' | 'environment-unknown' | 'answer-changed';
export type Planned = Exclude<SlotChange, { readonly kind: 'gone' }>;
export type Action =
  | { readonly kind: 'reuse'; readonly plan: SlotPlan; readonly why: string | undefined }
  | { readonly kind: 'restart'; readonly plan: SlotPlan; readonly reason: Reason }
  | { readonly kind: 'start'; readonly plan: SlotPlan }
  | { readonly kind: 'blocked'; readonly plan: SlotPlan; readonly why: string };
export interface Made {
  readonly name: string;
  readonly slot: string;
  readonly previous: SlotRecord | undefined;
}
export interface View {
  readonly rows: readonly HostTerminal[];
  readonly coreId: string | undefined;
  readonly made: Made[];
  readonly warnings: string[];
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
  place: TerminalPlace | null,
  previous: SlotRecord | undefined,
): SlotRecord {
  return {
    slot: plan.slot,
    agentId: plan.agentId,
    role: plan.role,
    harness: plan.harness,
    model: plan.model,
    vendor: plan.vendor,
    terminal: place,
    session: {
      state: 'not-started',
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

function personGo(record: SlotRecord, parked: boolean): boolean {
  return record.session.state === 'needs-person' && record.run === null && !parked;
}

function sameAction(
  plan: SlotPlan,
  record: SlotRecord,
  row: HostTerminal,
  agent: Agent,
  coreID: string | undefined,
  parked: boolean,
): Action {
  const restart = (reason: Reason): Action => ({ kind: 'restart', plan, reason });
  if (agent.kind !== plan.harness) return restart('environment-unknown');
  if (personGo(record, parked)) return restart('person-go');
  if (
    coreID !== undefined &&
    record.session.startedIn === coreID &&
    record.terminal?.address === row.address &&
    record.session.state !== 'not-started'
  ) {
    return { kind: 'reuse', plan, why: undefined };
  }
  return record.run === null
    ? restart('environment-unknown')
    : { kind: 'reuse', plan, why: RECOVER_WHY };
}

function agentAction(
  change: Exclude<Planned, { readonly kind: 'new' }>,
  row: HostTerminal,
  agent: Agent,
  coreID: string | undefined,
  parked: boolean,
): Action {
  const { plan } = change;
  if (change.kind === 'same') return sameAction(plan, change.record, row, agent, coreID, parked);
  return change.record.run === null
    ? { kind: 'restart', plan, reason: 'answer-changed' }
    : { kind: 'reuse', plan, why: undefined };
}

export function rollback(deps: SessionDeps, made: readonly Made[]): Op<void, StateError> {
  return op<{ errors: StateError }>('ensure-rollback')(async (ctx) => {
    for (const each of made) {
      deps.log.event({
        slot: each.slot,
        event: 'terminal-left',
        detail: { terminal: each.name },
      });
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
): Op<Action, CoreError | StateError> {
  return op<{ errors: CoreError | StateError }>('ensure-create')(async (ctx) => {
    const { plan } = change;
    const previous = change.kind === 'new' ? undefined : change.record;
    const made = await ctx.use(
      tried(
        deps.core.open({
          name: plan.slot,
          cwd: deps.paths.mainClone,
          shell: deps.shellPath,
          where: whereLabel(plan.slot, plan.model),
          placement: deps.placement,
        }),
      ),
    );
    if (!made.ok) {
      await ctx.use(rollback(deps, view.made));
      return ctx.fail(made.error);
    }
    view.made.push({ name: made.value.name, slot: plan.slot, previous });
    await ctx.use(
      deps.book.update((state) => upserted(state, recordFor(plan, made.value, previous))),
    );
    return { kind: 'start', plan };
  });
}

function placeSlot(
  deps: SessionDeps,
  view: View,
  change: Planned,
  row: HostTerminal | undefined,
): Op<Action, CoreError | StateError> {
  return op<{ errors: CoreError | StateError }>('ensure-place')(async (ctx) => {
    const { plan } = change;
    const record = change.kind === 'new' ? undefined : change.record;
    if (row === undefined) return ctx.use(create(deps, view, change));
    const place = { name: row.name, address: row.address };
    await ctx.use(deps.book.update((state) => upserted(state, recordFor(plan, place, record))));
    return { kind: 'start', plan };
  });
}

function addressed(
  deps: SessionDeps,
  record: SlotRecord,
  row: HostTerminal,
  action: Action,
): Op<Action, StateError> {
  return op<{ errors: StateError }>('ensure-address')(async (ctx) => {
    if (record.terminal?.address === row.address && record.terminal.name === row.name) {
      return action;
    }
    deps.log.event({
      slot: record.slot,
      event: 'terminal-moved',
      detail: { from: record.terminal?.address ?? '', to: row.address },
    });
    await ctx.use(
      patchSlot(deps.book, record.slot, (held) => ({
        ...held,
        terminal: { name: row.name, address: row.address },
      })),
    );
    return action;
  });
}

export function blockedWhy(slot: string): string {
  return `a terminal named ${slot} is not the director's; a person renames or ends it`;
}

function wasCode(record: SlotRecord): boolean {
  return isCodeHarness(record.harness);
}

function placed(
  deps: SessionDeps,
  view: View,
  change: Planned,
  row: HostTerminal | undefined,
): Op<Action, CoreError | StateError> {
  const { plan } = change;
  if (row?.agent !== undefined && change.kind !== 'new') {
    return addressed(
      deps,
      change.record,
      row,
      agentAction(
        change,
        row,
        row.agent,
        view.coreId,
        slotParked(holdsOf(deps.book.get()), plan.slot),
      ),
    );
  }
  if (change.kind !== 'new' && change.record.run !== null && !wasCode(change.record)) {
    return valueOp<Action>({ kind: 'reuse', plan, why: RECOVER_WHY });
  }
  return placeSlot(deps, view, change, row);
}

function lostPlace(
  deps: SessionDeps,
  change: Exclude<Planned, { readonly kind: 'new' }>,
  reason: string,
): Op<Action, StateError> {
  return op<{ errors: StateError }>('ensure-lost')(async (ctx) => {
    await ctx.use(reopenTerminal(deps, change.record, reason));
    return { kind: 'reuse', plan: change.plan, why: RECOVER_WHY };
  });
}

export function decide(
  deps: SessionDeps,
  view: View,
  change: Planned,
): Op<Action, CoreError | StateError> {
  const { plan } = change;
  const row = view.rows.find((each) => each.name === plan.slot && each.ended === undefined);
  if (row === undefined && change.kind !== 'new' && change.record.terminal !== null) {
    const lost = lostReasonOf(view.rows, plan.slot);
    if (lost !== undefined && change.record.run !== null) return lostPlace(deps, change, lost);
    if (lost !== undefined) {
      deps.log.event({
        slot: plan.slot,
        event: 'session-lost',
        detail: { reason: lost, reopened: true, from: change.record.terminal.address },
      });
    }
  }
  if (row !== undefined && !row.ours) {
    return valueOp<Action>({ kind: 'blocked', plan, why: blockedWhy(plan.slot) });
  }
  if (row !== undefined) {
    return op<{ errors: CoreError | StateError }>('ensure-decide')(async (ctx) => {
      await ctx.use(repairPlacement(deps, plan.slot, row.placement));
      return ctx.use(placed(deps, view, change, row));
    });
  }
  return placed(deps, view, change, row);
}

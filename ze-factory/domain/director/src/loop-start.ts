import { STATE_VERSION, failureExpired, isoOf, startIDOf } from '@better-effect/zf-model';
import type {
  Caps,
  Cooldown,
  Counters,
  DirectorState,
  Flags,
  HoldRecord,
  SlotRecord,
  StartPlan,
} from '@better-effect/zf-model';
import { oneSessionEvidence } from './vendor-faults.ts';

export interface StartInput {
  readonly plan: StartPlan;
  readonly previous: DirectorState | undefined;
  readonly now: number;
  readonly startSha: string;
  readonly failureWindowMs: number;
  readonly machine: string;
  readonly prefix: string;
}

export function capsOf(flags: Flags): Caps {
  return {
    only: flags.only ?? null,
    maxItems: flags.maxItems ?? null,
    maxItemsPerSlot: flags.maxItemsPerSlot ?? null,
    maxMinutes: flags.maxMinutes ?? null,
    maxPrs: flags.maxPrs ?? null,
  };
}

export function sameStart(
  plan: StartPlan,
  previous: DirectorState | undefined,
): DirectorState | undefined {
  return previous?.repository === plan.repository && previous.mainClone === plan.mainClone
    ? previous
    : undefined;
}

function keptCooldown(
  cooldown: Cooldown,
  window: { readonly now: number; readonly ms: number },
): Cooldown {
  const { issue, until, why, failedAt, stage } = cooldown;
  if (failedAt === undefined || failureExpired(cooldown, window)) {
    return { issue, until, why, failures: 0 };
  }
  const stamped = Date.parse(failedAt) > window.now ? isoOf(window.now) : failedAt;
  return {
    issue,
    until,
    why,
    failures: cooldown.failures,
    failedAt: stamped,
    ...(stage === undefined ? {} : { stage }),
  };
}

const DROPPED_AT_START: readonly string[] = Object.freeze(['self-update', 'base-move']);

function droppedAtStart(record: HoldRecord, byPerson: boolean): boolean {
  if (record.cause === 'provider-limited' && oneSessionEvidence(record.evidence)) return true;
  if (record.scope === 'runner') {
    return DROPPED_AT_START.includes(record.cause) || (byPerson && record.cause === 'failed-runs');
  }
  return byPerson && record.cause === 'model-failures';
}

function keptHolds(
  previous: readonly HoldRecord[] | undefined,
  now: number,
  byPerson: boolean,
): readonly HoldRecord[] {
  return (previous ?? [])
    .filter((record) => !droppedAtStart(record, byPerson))
    .map((record) => ({
      ...record,
      probing: false,
      nextProbeAt: record.scope === 'runner' ? isoOf(now) : record.nextProbeAt,
    }));
}

function keptCounters(previous: Counters | undefined, byPerson: boolean): Counters {
  const failedAt = byPerson ? [] : (previous?.failedAt ?? []);
  const base: Counters = { runs: 0, prsOpened: 0, failedAt };
  return {
    ...base,
    ...(previous?.gateFaultsInRow === undefined
      ? {}
      : { gateFaultsInRow: previous.gateFaultsInRow }),
    ...(previous?.gateFaultIssue === undefined ? {} : { gateFaultIssue: previous.gateFaultIssue }),
    ...(previous?.environmentEnds === undefined
      ? {}
      : { environmentEnds: previous.environmentEnds }),
  };
}

function keptRun(run: SlotRecord['run']): SlotRecord['run'] {
  const branch = run?.worktree?.branch ?? '';
  if (run === null || (run.targetBranch ?? '') !== '' || branch === '') return run;
  return { ...run, targetBranch: branch };
}

function keptSlots(slots: readonly SlotRecord[] | undefined): readonly SlotRecord[] {
  return (slots ?? []).map((slot) => ({
    ...slot,
    run: keptRun(slot.run),
    failedInRow: 0,
    stuckInRow: 0,
    runsDone: slot.run === null ? 0 : 1,
  }));
}

type Carried = Pick<DirectorState, 'counters' | 'cooldowns' | 'hold' | 'sweepLog' | 'slots'> &
  Pick<Partial<DirectorState>, 'holds'>;

function keptCooldowns(kept: DirectorState | undefined, input: StartInput): readonly Cooldown[] {
  return (kept?.cooldowns ?? []).map((cooldown) =>
    keptCooldown(cooldown, { now: input.now, ms: input.failureWindowMs }),
  );
}

function carriedOf(kept: DirectorState | undefined, input: StartInput): Carried {
  const byPerson = input.plan.restart !== true;
  const holds = keptHolds(kept?.holds, input.now, byPerson);
  return {
    counters: keptCounters(kept?.counters, byPerson),
    cooldowns: keptCooldowns(kept, input),
    hold: kept?.hold ?? null,
    sweepLog: { issue: kept?.sweepLog.issue ?? 0, startCommentId: null, endCommentId: null },
    slots: keptSlots(kept?.slots),
    ...(holds.length === 0 ? {} : { holds }),
  };
}

export function startStateOf(input: StartInput): DirectorState {
  const { plan, now, startSha, machine, prefix } = input;
  return {
    version: STATE_VERSION,
    repository: plan.repository,
    mainClone: plan.mainClone,
    baseRef: plan.flags.baseRef,
    login: plan.login,
    machine,
    prefix,
    startId: startIDOf(plan.login, machine, now),
    startedAt: isoOf(now).replace(/\.\d{3}Z$/u, 'Z'),
    startSha,
    coreId: null,
    caps: capsOf(plan.flags),
    ...carriedOf(sameStart(plan, input.previous), input),
  };
}

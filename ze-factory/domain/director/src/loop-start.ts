import { STATE_VERSION, isoOf, startIDOf } from '@better-effect/zf-model';
import type { Caps, DirectorState, Flags, StartPlan } from '@better-effect/zf-model';

export interface StartInput {
  readonly plan: StartPlan;
  readonly previous: DirectorState | undefined;
  readonly now: number;
  readonly startSha: string;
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

function sameStart(
  plan: StartPlan,
  previous: DirectorState | undefined,
): DirectorState | undefined {
  return previous?.repository === plan.repository && previous.mainClone === plan.mainClone
    ? previous
    : undefined;
}

export function startStateOf(input: StartInput): DirectorState {
  const { plan, now, startSha, machine, prefix } = input;
  const kept = sameStart(plan, input.previous);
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
    counters: { runs: 0, prsOpened: 0, failedAt: [] },
    cooldowns: (kept?.cooldowns ?? []).map(({ issue, until, why }) => ({
      issue,
      until,
      why,
      failures: 0,
    })),
    hold: kept?.hold ?? null,
    sweepLog: kept?.sweepLog ?? { issue: 0, startCommentId: null, endCommentId: null },
    slots: (kept?.slots ?? []).map((slot) => ({ ...slot, failedInRow: 0, stuckInRow: 0 })),
  };
}

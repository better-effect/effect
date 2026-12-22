import { STATE_VERSION, failureExpired, isoOf, startIDOf } from '@better-effect/zf-model';
import type { Caps, Cooldown, DirectorState, Flags, StartPlan } from '@better-effect/zf-model';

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
    cooldowns: (kept?.cooldowns ?? []).map((cooldown) =>
      keptCooldown(cooldown, { now, ms: input.failureWindowMs }),
    ),
    hold: kept?.hold ?? null,
    sweepLog: { issue: kept?.sweepLog.issue ?? 0, startCommentId: null, endCommentId: null },
    slots: (kept?.slots ?? []).map((slot) => ({
      ...slot,
      failedInRow: 0,
      stuckInRow: 0,
      runsDone: slot.run === null ? 0 : 1,
    })),
  };
}

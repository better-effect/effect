import { op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type {
  CheckFailed,
  StateError,
  DirectorState,
  HarnessID,
  HoldPolicy,
  SessionRecord,
  SessionTimes,
  SlotParkCause,
  SlotRecord,
} from '@better-effect/zf-model';
import { CORE_LABELS, boundedEvidence, isoOf, tried } from '@better-effect/zf-model';
import { isNotFound } from '@better-effect/zf-session-host-contract';
import type { Dialog, HarnessPlace, HarnessPlugin } from '@better-effect/zf-harness-contract';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import type { Log } from '@better-effect/zf-ports';
import type { ShellKind } from './session-env.ts';
import type { SlotOwner, SlotPlan } from './slots.ts';
import type { StateCell } from '@better-effect/zf-state';
import { holdsOf, parkSlot, patchSlot } from '@better-effect/zf-state';

export interface SessionPaths {
  readonly mainClone: string;
  readonly home: string;
  readonly nxCache: string;
}
export interface SessionDeps {
  readonly core: SessionHost;
  readonly shellPath: string;
  readonly harnessOf: (id: HarnessID) => HarnessPlugin | undefined;
  readonly harnesses: readonly HarnessPlugin[];
  readonly vendorOf: (model: string) => string | undefined;
  readonly book: StateCell;
  readonly clock: Clock;
  readonly log: Log;
  readonly paths: SessionPaths;
  readonly shell: ShellKind;
  readonly notices: Set<string>;
  readonly placement: string | undefined;
  readonly placeOf: (slot: string) => Op<HarnessPlace | undefined, StateError>;
  readonly writeText: (path: string, text: string) => Op<void, StateError>;
  readonly readText: (path: string) => Op<string | undefined, StateError>;
  readonly times: SessionTimes;
  readonly parkPolicy: HoldPolicy;
  readonly checkNames: (input: {
    readonly plans: readonly SlotPlan[];
    readonly self: SlotOwner;
  }) => Op<{ readonly log: number }, CheckFailed | StateError>;
}

export const START_MS = 120_000;
export const ENV_WAIT_MS = 10_000;
export const PROOF_MS = 10_000;
export const EXIT_WAIT_MS = 20_000;
export const POLL_MS = 1_000;
export const SHELL_WAIT_MS = 15_000;
export const DIALOG_PROBE_MS = 10_000;
export const HARNESS_APPEAR_MS = 5_000;
export const RETRY_START_MS = 300_000;
export const WHY_MAX = 200;

export function dialogsOf(deps: SessionDeps, harness: HarnessID): readonly Dialog[] {
  return deps.harnessOf(harness)?.session.dialogs ?? [];
}

export function holdKey(slot: string): string {
  return `hold:${slot}`;
}

export function unregisteredWhy(harness: HarnessID): string {
  return `harness ${harness} is not registered`;
}

export function recordOf(deps: SessionDeps, slot: string): SlotRecord | undefined {
  return deps.book.get().slots.find((record) => record.slot === slot);
}

export function nowIso(deps: SessionDeps): string {
  return isoOf(deps.clock.now()).replace(/\.\d{3}Z$/u, 'Z');
}

export function patchSession(
  deps: SessionDeps,
  slot: string,
  change: Partial<SessionRecord>,
): Op<DirectorState, StateError> {
  return patchSlot(deps.book, slot, (record) => ({
    ...record,
    session: { ...record.session, ...change },
  }));
}

export function parkOf(
  deps: SessionDeps,
  slot: string,
  cause: SlotParkCause,
  evidence: string,
): Op<void, StateError> {
  return op<{ errors: StateError }>('session-park')(async (ctx) => {
    const scope = `slot:${slot}`;
    const held = holdsOf(deps.book.get()).some(
      (record) => record.scope === scope && record.cause === cause,
    );
    if (held) {
      await ctx.use(patchSession(deps, slot, { state: 'needs-person' }));
      return;
    }
    const bounded = boundedEvidence(evidence);
    await ctx.use(
      parkSlot(deps.book, {
        slot,
        cause,
        evidence: bounded,
        now: deps.clock.now(),
        policy: deps.parkPolicy,
      }),
    );
    const record = holdsOf(deps.book.get()).find(
      (each) => each.scope === scope && each.cause === cause,
    );
    deps.log.event({
      slot,
      event: 'slot-parked',
      detail: {
        scope,
        cause,
        attempt: record?.attempt ?? 1,
        nextProbeAt: record?.nextProbeAt ?? '',
        evidence: bounded,
      },
    });
  });
}

export function setSummary(deps: SessionDeps, slot: string, value: string): Op<void> {
  return op('session-summary')(async (ctx) => {
    const set = await ctx.use(tried(deps.core.label(slot, { [CORE_LABELS.summary]: value })));
    if (!set.ok) {
      deps.log.event({ event: 'summary-failed', detail: { code: set.error.code, value } });
    }
  });
}

export interface CoreSight {
  readonly id: string | undefined;
  readonly unread: boolean;
}

export function repairPlacement(
  deps: SessionDeps,
  slot: string,
  shown: string | undefined,
): Op<void> {
  return op('session-space')(async (ctx) => {
    const { placement } = deps;
    if (placement === undefined || shown === placement) return;
    const set = await ctx.use(tried(deps.core.place(slot, placement)));
    deps.log.event({
      slot,
      event: set.ok ? 'space-label-set' : 'space-label-failed',
      detail: set.ok ? { space: placement } : { code: set.error.code, space: placement },
    });
  });
}

export function liveCore(deps: SessionDeps, cached: string | undefined): Op<CoreSight> {
  return op('live-core')(async (ctx): Promise<CoreSight> => {
    const found = await ctx.use(tried(deps.core.instanceID()));
    return found.ok ? { id: found.value, unread: false } : { id: cached, unread: true };
  });
}

export function startedHere(record: SlotRecord, core: string | undefined): boolean {
  return core !== undefined && record.session.startedIn === core;
}

export function endHarness(
  deps: SessionDeps,
  input: { readonly target: string; readonly harness: HarnessID },
): Op<boolean> {
  return op('end-harness')(async (ctx) => {
    const groups = deps.harnessOf(input.harness)?.session.exitKeys ?? [];
    for (const [at, group] of groups.entries()) {
      const sent = await ctx.use(tried(deps.core.keys(input.target, group)));
      if (!sent.ok) return isNotFound(sent.error.code);
      if (at < groups.length - 1) await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
    }
    const until = deps.clock.now() + EXIT_WAIT_MS;
    while (deps.clock.now() < until) {
      const found = await ctx.use(tried(deps.core.agent(input.target)));
      if (!found.ok) return false;
      if (found.value === undefined) return true;
      await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
    }
    return false;
  });
}

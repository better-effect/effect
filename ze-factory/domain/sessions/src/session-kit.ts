import { op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type { CheckFailed, StateError } from '@better-effect/zf-model/internal/errors.ts';
import { CORE_LABELS } from '@better-effect/zf-model/internal/constants.ts';
import { isNotFound } from '@better-effect/zf-session-host-contract/internal/host-vocabulary.ts';
import { isoOf } from '@better-effect/zf-model/internal/model.ts';
import type {
  DirectorState,
  HarnessID,
  SessionRecord,
  SlotRecord,
} from '@better-effect/zf-model/internal/model.ts';
import type { Dialog } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { CorePort } from '@better-effect/zf-session-host-contract/internal/session-host.ts';
import type { Log } from '@better-effect/zf-ports/internal/log.ts';
import type { ShellKind } from './session-env.ts';
import type { SlotOwner, SlotPlan } from './slots.ts';
import type { StateCell } from '@better-effect/zf-state/internal/state-cell.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

export interface SessionPaths {
  readonly mainClone: string;
  readonly home: string;
  readonly nxCache: string;
}
export interface SessionDeps {
  readonly core: CorePort;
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
  readonly space: string | undefined;
  readonly writeText: (path: string, text: string) => Op<void, StateError>;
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
export const DIALOG_SETTLE_MS = 3_000;
export const DIALOG_PROBE_MS = 10_000;
export const HARNESS_APPEAR_MS = 5_000;
export const MAX_START_DIALOGS = 3;
export const RETRY_START_MS = 300_000;
export const WHY_MAX = 200;

export function dialogsOf(deps: SessionDeps, harness: HarnessID): readonly Dialog[] {
  return deps.harnessOf(harness)?.session.dialogs ?? [];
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

export function repairSpace(deps: SessionDeps, slot: string, shown: string | undefined): Op<void> {
  return op('session-space')(async (ctx) => {
    if (deps.space === undefined || shown === deps.space) return;
    const set = await ctx.use(tried(deps.core.label(slot, { [CORE_LABELS.space]: deps.space })));
    deps.log.event({
      slot,
      event: set.ok ? 'space-label-set' : 'space-label-failed',
      detail: set.ok ? { space: deps.space } : { code: set.error.code, space: deps.space },
    });
  });
}

export function liveCore(deps: SessionDeps, cached: string | undefined): Op<CoreSight> {
  return op('live-core')(async (ctx): Promise<CoreSight> => {
    const found = await ctx.use(tried(deps.core.coreID()));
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

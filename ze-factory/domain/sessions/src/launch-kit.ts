import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Dialog } from '@better-effect/zf-harness-contract';
import type { DenyStep } from './deny-prompts.ts';
import type {
  StateError,
  DirectorState,
  RunRecord,
  SlotRecord,
  FollowUp,
} from '@better-effect/zf-model';
import { RUN_FILES } from '@better-effect/zf-model';
import { editableTreeOf } from './editable-tree.ts';
import { followUpLine, orderLine } from './launch-lines.ts';
import type { Line } from './launch-lines.ts';
import type { SessionDeps } from './session-kit.ts';
import { setSummary } from './session-kit.ts';
import { patchSlot } from '@better-effect/zf-state';
import type { LaunchCause, OrderOverride, SendOutcome } from './launch-types.ts';

export const PROOF_POLL_MS = 3_000;
export const PROOF_WINDOW_MS = 30_000;
export const NOT_READY_MS = 300_000;

export function notReadyMsOf(deps: SessionDeps): number {
  return deps.times.notReadySeconds * 1000;
}
export function submitWaitMsOf(deps: SessionDeps): number {
  return deps.times.submitWaitSeconds * 1000;
}
export const MAX_ORDER_SENDS = 2;
export const MAX_FOLLOW_SENDS = 2;
export const MAX_ORDER_REFUNDS = 3;
export const READ_LINES = 60;

export type LaunchFacts = Readonly<Record<string, string>>;

export interface LaunchMemory {
  readonly firstTry: Map<string, number>;
  readonly blockedSince: Map<string, number>;
  readonly followSends: Map<string, number>;
  readonly starts: Map<string, number>;
  readonly startWhy: Map<string, string>;
  readonly refunds: Map<string, number>;
  readonly denials: Map<string, DenialMemory>;
  readonly turnAtSend: Map<string, number>;
  readonly launchKeys: Map<string, string>;
  readonly launchFacts: Map<string, LaunchFacts>;
  readonly warmOutcomes: Map<string, SendOutcome>;
  readonly boxBefore: Map<string, string>;
  readonly unproven: Map<string, number>;
}
export interface DenialMemory {
  readonly seenAt: number;
  readonly waited: boolean;
  readonly step: DenyStep;
  readonly name: string;
  readonly what: string;
}
export interface LaunchDeps extends SessionDeps {
  readonly exists: (path: string) => Op<boolean>;
  readonly memory: LaunchMemory;
  readonly silenceMs: number;
  readonly denyGraceMs?: number;
  readonly dialogs?: readonly Dialog[];
}

export function launchMemory(): LaunchMemory {
  return {
    firstTry: new Map<string, number>(),
    blockedSince: new Map<string, number>(),
    followSends: new Map<string, number>(),
    starts: new Map<string, number>(),
    startWhy: new Map<string, string>(),
    refunds: new Map<string, number>(),
    turnAtSend: new Map<string, number>(),
    denials: new Map<string, DenialMemory>(),
    launchKeys: new Map<string, string>(),
    launchFacts: new Map<string, LaunchFacts>(),
    warmOutcomes: new Map<string, SendOutcome>(),
    boxBefore: new Map<string, string>(),
    unproven: new Map<string, number>(),
  };
}

export function patchRun(
  deps: SessionDeps,
  slot: string,
  change: (run: RunRecord) => RunRecord,
): Op<DirectorState, StateError> {
  return patchSlot(deps.book, slot, (record) =>
    record.run === null ? record : { ...record, run: change(record.run) },
  );
}

export function patchRecord(
  deps: SessionDeps,
  slot: string,
  change: (record: SlotRecord) => SlotRecord,
): Op<DirectorState, StateError> {
  return patchSlot(deps.book, slot, change);
}

export function summaryOf(record: SlotRecord, text: string): string {
  return record.run === null ? text : `#${String(record.run.issue)} ${record.run.state} ${text}`;
}

export function mark(deps: SessionDeps, record: SlotRecord, text: string): Op<void> {
  return op('launch-mark')(async (ctx) => {
    if (record.terminal !== null) {
      await ctx.use(setSummary(deps, record.slot, summaryOf(record, text)));
    }
  });
}

export type Mode =
  | { readonly kind: 'order'; readonly explicit?: OrderOverride }
  | { readonly kind: 'follow'; readonly followUp: FollowUp };
export interface Target {
  readonly slot: string;
  readonly coreId: string | undefined;
  readonly mode: Mode;
  readonly key: string;
  readonly proof: string;
}

export function waiting(why: string): SendOutcome {
  return { kind: 'waiting', why };
}

export function failed(cause: LaunchCause, reason?: string): SendOutcome {
  return reason === undefined ? { kind: 'failed', cause } : { kind: 'failed', cause, reason };
}

export function runFile(run: RunRecord, name: string): string {
  return `${run.runDir}/${name}`;
}

export function lineOf(record: SlotRecord, run: RunRecord, mode: Mode): Line {
  if (mode.kind === 'order' && mode.explicit !== undefined) return mode.explicit.line;
  return mode.kind === 'order'
    ? orderLine({
        agentId: record.agentId,
        model: record.model,
        runId: run.runId,
        workOrder: runFile(run, RUN_FILES.orderText),
        editsTree: editableTreeOf(run) !== undefined,
      })
    : followUpLine(mode.followUp);
}

export function keyOf(run: RunRecord, mode: Mode, proof: string): string {
  return mode.kind === 'order' ? run.runId : `${run.runId}|${proof}`;
}

export function soft(
  deps: SessionDeps,
  memory: LaunchMemory,
  key: string,
  why: string,
): SendOutcome {
  const first = memory.firstTry.get(key) ?? deps.clock.now();
  memory.firstTry.set(key, first);
  return deps.clock.now() - first >= notReadyMsOf(deps)
    ? failed('session-not-ready')
    : waiting(why);
}

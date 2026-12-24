import { orderDigest } from './proposal.ts';
import { all } from '@better-effect/core';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { withOrder } from '@better-effect/zf-model';
import type { StateError, SlotRecord, FollowUp, RunRecord } from '@better-effect/zf-model';
import { timed } from './finish-common.ts';
import { followOf, keepFollow } from './loop-follow.ts';
import { settleFinishWait } from './finish-retry.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { madeOf, noteBase, standHealed } from './loop-base.ts';
import { dropBeat, noteFinished, pushLedger, startBeatFor } from './loop-memory.ts';
import { patchSlot } from '@better-effect/zf-state';
import { stuckCountAfter } from './watch.ts';
import type { StuckReason } from './watch.ts';
import type { Claimed } from '@better-effect/zf-claims';
import type { SendOutcome } from '@better-effect/zf-sessions';
import { ownershipNow, ownershipOf } from './loop-owner.ts';
import type { FinishRequest, FinishResult, OrderOutcome } from './steps.ts';
import { activateAdopted, dropAdopted } from './adopted-finish.ts';
import { openMergeOf } from '@better-effect/zf-worktrees';

const MAX_CAUSE = 120;

type Step = Op<void, StateError>;

const ORDER_DETAIL_LIMIT = 2000;

export interface Ending {
  readonly from: FinishRequest['from'];
  readonly outcome?: FinishRequest['outcome'];
  readonly cause?: string;
  readonly reason?: string;
  readonly made?: FinishRequest['made'];
  readonly stuck?: StuckReason;
}

export function recordOf(context: LoopContext, slot: string): SlotRecord | undefined {
  return context.cell.get().slots.find((candidate) => candidate.slot === slot);
}

export function endUsed(context: LoopContext, memory: LoopMemory, slot: string): Step {
  return op<{ errors: StateError }>('slot-end-used')(async (task) => {
    if (memory.signal.kind === 'now') return;
    if (recordOf(context, slot)?.session.state !== 'used') return;
    await task.use(
      context.steps.endSession({
        slot,
        transcript: memory.endTranscript.get(slot),
        next: memory.pending.get(slot),
        deadline: undefined,
        coreId: memory.coreID,
      }),
    );
  });
}

function countStuck(
  context: LoopContext,
  slot: string,
  stuck: StuckReason | undefined,
): Op<unknown, StateError> {
  return patchSlot(context.cell, slot, (record) => ({
    ...record,
    stuckInRow: stuckCountAfter(record.stuckInRow, stuck),
  }));
}

export function startBeatOf(context: LoopContext, memory: LoopMemory, claimed: Claimed): void {
  startBeatFor(memory, (next, onEnd) => context.steps.startBeat({ claimed: next, onEnd }), claimed);
}

export function finishSlot(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  ending: Ending,
): Step {
  return op<{ errors: StateError }>('slot-finish')(async (task) => {
    const stopping = memory.signal.kind;
    const request: FinishRequest = {
      slot,
      stopping,
      keepWorktree: stopping === 'now',
      from: ending.from,
      ...(ending.outcome === undefined ? {} : { outcome: ending.outcome }),
      ...(ending.cause === undefined ? {} : { cause: ending.cause }),
      ...(ending.reason === undefined ? {} : { reason: ending.reason }),
      ...(ending.made === undefined ? {} : { made: ending.made }),
    };
    const result = await task.use(context.steps.finishRun(request));
    await task.use(routeFinish(context, memory, slot, result, ending.stuck));
  });
}

function afterSend(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  outcome: SendOutcome,
): Step {
  return op<{ errors: StateError }>('slot-after-send')(async (task) => {
    switch (outcome.kind) {
      case 'started':
      case 'waiting':
        return;
      case 'blocked':
        if (outcome.dialog.kind === 'failed') {
          await task.use(
            finishSlot(context, memory, slot, {
              from: 'release',
              outcome: 'failed',
              cause: outcome.dialog.cause,
            }),
          );
        }
        return;
      case 'failed':
        await task.use(
          finishSlot(context, memory, slot, {
            from: 'release',
            outcome: 'failed',
            cause: outcome.cause,
            ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
          }),
        );
        return;
      default:
        return outcome satisfies never;
    }
  });
}

export function sendFollow(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  followUp: FollowUp,
): Step {
  return op<{ errors: StateError }>('slot-follow-up')(async (task) => {
    const outcome = await task.use(
      context.steps.sendFollowUp({
        slot,
        ownership: await task.use(
          ownershipNow(memory, slot, memory.follows.get(slot) !== followUp),
        ),
        coreId: memory.coreID,
        followUp,
      }),
    );
    keepFollow(context.deps.log, memory, { slot, followUp, outcome });
    await task.use(afterSend(context, memory, slot, outcome));
  });
}

export function sendFirst(context: LoopContext, memory: LoopMemory, slot: string): Step {
  return op<{ errors: StateError }>('slot-send-order')(async (task) => {
    const outcome = await task.use(
      context.steps.sendOrder({
        slot,
        ownership: ownershipOf(memory, slot),
        coreId: memory.coreID,
      }),
    );
    await task.use(afterSend(context, memory, slot, outcome));
  });
}

function needsInput(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  result: Extract<FinishResult, { kind: 'needs-input' }>,
): Step {
  return op<{ errors: StateError }>('slot-needs-input')(async (task) => {
    const answered = await task.use(
      context.steps.answerRequests({
        slot,
        requests: result.requests,
        pickPosted: result.pickPosted,
      }),
    );
    if (answered.kind === 'failed') {
      await task.use(
        finishSlot(context, memory, slot, {
          from: 'release',
          outcome: 'failed',
          cause: answered.cause,
        }),
      );
      return;
    }
    const follow = followOf(context, slot, answered);
    if (follow !== undefined) await task.use(sendFollow(context, memory, slot, follow));
  });
}

function staleOf(result: FinishResult): readonly string[] {
  if (result.kind !== 'follow-up' || result.followUp.kind === 'nudge') return [];
  const { file, round } = result.followUp;
  return [file.slice(file.lastIndexOf('/') + 1), `result-${String(round - 1)}.json`];
}

function sessionInstead(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  result: FinishResult,
): Op<boolean, StateError> {
  return op<{ errors: StateError }>('slot-session-instead')(async (task) => {
    const run = recordOf(context, slot)?.run;
    if (run?.promptSentAt !== null) return false;
    const { files, log } = context.deps;
    const tree = run.worktree?.path;
    const merge = tree === undefined ? undefined : await task.use(openMergeOf(context.git, tree));
    const dropped = await task.use(
      dropAdopted(
        { files: files.runs, log },
        {
          slot,
          runId: run.runId,
          runDir: run.runDir,
          issue: run.issue,
          state: run.state,
          released: run.finish.released,
          merging: merge !== undefined,
          stale: staleOf(result),
        },
      ),
    );
    if (dropped.kind === 'not-adopted') return false;
    if (dropped.kind === 'end') {
      await task.use(
        finishSlot(context, memory, slot, {
          from: 'release',
          outcome: 'failed',
          cause: dropped.cause,
        }),
      );
      return true;
    }
    await task.use(
      patchSlot(context.cell, slot, (record) => ({
        ...record,
        phase: 'ordered',
        run: record.run === null ? null : { ...record.run, gateRounds: 0, intakeRounds: 0 },
      })),
    );
    if (memory.signal.kind === 'none') await task.use(sendFirst(context, memory, slot));
    return true;
  });
}

export function routeFinish(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  result: FinishResult,
  stuck: StuckReason | undefined,
): Step {
  return op<{ errors: StateError }>('slot-route-finish')(async (task) => {
    settleFinishWait(context.deps.log, memory, slot, { result, now: context.deps.clock.now() });
    switch (result.kind) {
      case 'finished':
        noteFinished(memory, slot, result);
        await task.use(countStuck(context, slot, stuck));
        await task.use(endUsed(context, memory, slot));
        return;
      case 'follow-up':
        if (await task.use(sessionInstead(context, memory, slot, result))) return;
        await task.use(sendFollow(context, memory, slot, result.followUp));
        return;
      case 'needs-input':
        if (await task.use(sessionInstead(context, memory, slot, result))) return;
        await task.use(needsInput(context, memory, slot, result));
        return;
      case 'continued':
        pushLedger(memory, result.summary);
        startBeatOf(context, memory, result.claimed);
        await task.use(prepareClaimed(context, memory, result.claimed));
        return;
      case 'wait':
        return;
      case 'busy':
        context.deps.log.event({ slot, event: 'finish-busy' });
        return;
      case 'no-run':
        dropBeat(memory, slot);
        return;
      default:
        return result satisfies never;
    }
  });
}

function ordering(run: RunRecord, stageSince: string | null, round: number | null): RunRecord {
  return timed(run, withOrder(run.timing, stageSince, round));
}

function ordered(
  context: LoopContext,
  memory: LoopMemory,
  claimed: Claimed,
  result: Extract<OrderOutcome, { kind: 'ordered' }>,
): Step {
  return op<{ errors: StateError }>('slot-ordered')(async (task) => {
    const { files, log } = context.deps;
    const adopted = await task.use(activateAdopted({ files: files.runs, log }, claimed));
    await task.use(
      patchSlot(context.cell, claimed.slot, (record) => ({
        ...record,
        phase: adopted ? 'finishing' : 'ordered',
        run:
          record.run === null
            ? null
            : {
                ...ordering(record.run, result.stageSince, result.order.round),
                entry: result.order.entry.path,
                ...(result.order.workflow ? { orderDigest: orderDigest(result.order) } : {}),
                step: result.step,
                targetBranch: result.targetBranch,
              },
      })),
    );
    const beat = memory.beats.get(claimed.slot);
    if (beat !== undefined) await task.use(settle(beat.beatNow()));
    if (adopted) {
      if (memory.signal.kind !== 'now') {
        await task.use(finishSlot(context, memory, claimed.slot, { from: 'result' }));
      }
      return;
    }
    if (memory.signal.kind === 'none') await task.use(sendFirst(context, memory, claimed.slot));
  });
}

function afterPrepare(
  context: LoopContext,
  memory: LoopMemory,
  claimed: Claimed,
  outcome: OrderOutcome,
): Step {
  return op<{ errors: StateError }>('slot-after-prepare')(async (task) => {
    const slot = claimed.slot;
    switch (outcome.kind) {
      case 'ordered':
        await task.use(ordered(context, memory, claimed, outcome));
        return;
      case 'no-model': {
        await task.use(
          patchSlot(context.cell, slot, (record) =>
            record.run === null
              ? record
              : { ...record, run: ordering(record.run, outcome.stageSince, null) },
          ),
        );
        const made = madeOf(outcome.result);
        await task.use(
          finishSlot(
            context,
            memory,
            slot,
            made === undefined
              ? { from: 'release', outcome: 'failed', cause: 'route-invalid' }
              : { from: 'made', made },
          ),
        );
        return;
      }
      case 'failed':
        context.deps.log.event({
          slot,
          event: 'order-failed',
          detail: { cause: outcome.cause, detail: outcome.detail.slice(0, ORDER_DETAIL_LIMIT) },
        });
        await task.use(
          finishSlot(context, memory, slot, {
            from: 'release',
            outcome: 'failed',
            cause: outcome.cause,
          }),
        );
        return;
      case 'stopped':
        if (memory.ended.get(slot)?.kind === 'ownership-lost') {
          await task.use(
            finishSlot(context, memory, slot, { from: 'release', outcome: 'ownership-lost' }),
          );
        }
        return;
      default:
        return outcome satisfies never;
    }
  });
}

const PREPARE_PARALLEL = 2;

function clearEarly(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
): Op<'cleared' | 'kept', StateError> {
  return op<{ errors: StateError }>('slot-clear-early')(async (task) => {
    if (memory.signal.kind !== 'none') return 'kept';
    return task.use(
      context.steps.clearIfUsed({
        slot,
        next: memory.pending.get(slot),
        coreId: memory.coreID,
      }),
    );
  });
}

function clearThenWarm(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
): Op<'warmed' | 'skipped', StateError> {
  return op<{ errors: StateError }>('slot-clear-then-warm')(async (task) => {
    await task.use(clearEarly(context, memory, slot));
    if (memory.signal.kind !== 'none') return 'skipped';
    const warmed = await task.use(context.steps.warmStart({ slot, coreId: memory.coreID }));
    return warmed === 'started' ? 'warmed' : 'skipped';
  });
}

export function prepareClaimed(context: LoopContext, memory: LoopMemory, claimed: Claimed): Step {
  return op<{ errors: StateError }>('slot-prepare')(async (task) => {
    const slot = claimed.slot;
    const base = await task.use(standHealed(context, memory));
    if (base.kind === 'defect' || base.kind === 'aborted') return panic(causeOf(base));
    if (base.kind === 'failure') {
      await task.use(
        finishSlot(context, memory, slot, {
          from: 'release',
          outcome: 'failed',
          cause: `base-unavailable: ${base.error.message}`.slice(0, MAX_CAUSE),
        }),
      );
      return;
    }
    await task.use(noteBase(context, memory, base.value));
    const { prepared } = await task.use(
      all(
        {
          prepared: context.steps.prepareOrder({ claimed, base: base.value, signal: task.signal }),
          warmed: settle(clearThenWarm(context, memory, slot)),
        },
        { concurrency: PREPARE_PARALLEL },
      ),
    );
    await task.use(afterPrepare(context, memory, claimed, prepared));
  });
}

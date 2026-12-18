import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op, Task } from '@better-effect/kernel';
import type { StateError } from './errors.ts';
import type { BaseRead, LoopContext, LoopMemory } from './loop-context.ts';
import type { NoModelRoute } from './route.ts';
import type { BaseStand } from './base-stand.ts';
import type { MadeResult } from './finish-types.ts';
import { dropBeat, noteFinished, startBeatFor } from './loop-memory.ts';
import { patchSlot } from './state-cell.ts';
import type { SlotRecord } from './model.ts';
import { stuckCountAfter } from './watch.ts';
import type { StuckReason } from './watch.ts';
import type {
  Answered,
  Claimed,
  FinishRequest,
  FinishResult,
  FollowUp,
  OrderOutcome,
  Ownership,
  SendOutcome,
} from './steps.ts';

const MAX_CAUSE = 120;

type Step = Op<void, StateError>;

export interface Ending {
  readonly from: FinishRequest['from'];
  readonly outcome?: FinishRequest['outcome'];
  readonly cause?: string;
  readonly made?: FinishRequest['made'];
  readonly stuck?: StuckReason;
}

export function recordOf(context: LoopContext, slot: string): SlotRecord | undefined {
  return context.cell.get().slots.find((candidate) => candidate.slot === slot);
}

export function ownershipOf(memory: LoopMemory, slot: string): Ownership {
  const seen = memory.beats.get(slot)?.ownership();
  if (seen === 'verified') return 'own';
  return seen === 'lost' ? 'lost' : 'unknown';
}

export function clearUsed(context: LoopContext, memory: LoopMemory, slot: string): Step {
  return op<{ errors: StateError }>('slot-clear')(async (task) => {
    if (memory.signal.kind === 'now') return;
    if (recordOf(context, slot)?.session.state !== 'used') return;
    await task.use(
      context.steps.clearSession({
        slot,
        proofText: memory.clearProof.get(slot),
        next: memory.pending.get(slot),
        deadline: undefined,
        serverId: memory.serverID,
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

function followOf(context: LoopContext, slot: string, answered: Answered): FollowUp | undefined {
  const run = recordOf(context, slot)?.run;
  if (answered.kind !== 'follow-up' || run === null || run === undefined) return undefined;
  return {
    kind: answered.cause.kind === 'inputs' ? 'inputs' : 'gate',
    runId: run.runId,
    round: answered.k,
    file: answered.path,
  };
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
        ownership: ownershipOf(memory, slot),
        serverId: memory.serverID,
        followUp,
      }),
    );
    await task.use(afterSend(context, memory, slot, outcome));
  });
}

export function sendFirst(context: LoopContext, memory: LoopMemory, slot: string): Step {
  return op<{ errors: StateError }>('slot-send-order')(async (task) => {
    const outcome = await task.use(
      context.steps.sendOrder({
        slot,
        ownership: ownershipOf(memory, slot),
        serverId: memory.serverID,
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

export function routeFinish(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  result: FinishResult,
  stuck: StuckReason | undefined,
): Step {
  return op<{ errors: StateError }>('slot-route-finish')(async (task) => {
    switch (result.kind) {
      case 'finished':
        noteFinished(memory, slot, result);
        await task.use(countStuck(context, slot, stuck));
        await task.use(clearUsed(context, memory, slot));
        return;
      case 'follow-up':
        await task.use(sendFollow(context, memory, slot, result.followUp));
        return;
      case 'needs-input':
        await task.use(needsInput(context, memory, slot, result));
        return;
      case 'continued':
        memory.ledger.push(result.summary);
        startBeatOf(context, memory, result.claimed);
        await task.use(prepareClaimed(context, memory, result.claimed));
        return;
      case 'wait': {
        const key = `${slot}:${result.why}`;
        if (!memory.releaseSaid.has(key)) {
          memory.releaseSaid.add(key);
          context.deps.log.event({ slot, event: 'finish-wait', detail: { why: result.why } });
        }
        return;
      }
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

async function readStand(task: Task<BaseRead, never>): Promise<BaseRead> {
  const outer = await task.done;
  return outer.kind === 'ok' ? outer.value : panic(causeOf(outer));
}

function noteBase(context: LoopContext, memory: LoopMemory, stand: BaseStand): Op<void> {
  return op('slot-note-base')(async (task) => {
    const dirty = stand.dirty.join('\n');
    if (dirty !== '' && dirty !== memory.dirtySaid) {
      memory.dirtySaid = dirty;
      context.deps.log.event({ event: 'main-clone-dirty', detail: { files: stand.dirty.length } });
      await task.use(
        settle(
          context.herdr.notify(
            'contribute',
            'the main clone has changes; the runs use the last base',
          ),
        ),
      );
    }
    if (stand.newerSelf && !memory.newerSaid) {
      memory.newerSaid = true;
      context.deps.log.say(
        'contribute: the main branch holds a newer agent-director. Stop this run and start it again.',
      );
    }
  });
}

export async function standOnce(context: LoopContext, memory: LoopMemory): Promise<BaseRead> {
  const held = memory.base;
  if (held !== undefined && held.tick === memory.tick) return held.stand;
  const task = memory.spawn(
    settle(context.steps.standOnBase({ startSha: context.cell.get().startSha })),
  );
  const stand = readStand(task);
  memory.base = { tick: memory.tick, stand };
  return stand;
}

function madeOf(result: NoModelRoute): MadeResult | undefined {
  const { outcome } = result;
  if (outcome !== 'completed' && outcome !== 'handed-off' && outcome !== 'blocked') {
    return undefined;
  }
  return {
    outcome,
    releaseReason: result.releaseReason,
    effects: result.effects,
    routeLine: result.routeLine,
    read: [],
  };
}

function ordered(
  context: LoopContext,
  memory: LoopMemory,
  claimed: Claimed,
  result: Extract<OrderOutcome, { kind: 'ordered' }>,
): Step {
  return op<{ errors: StateError }>('slot-ordered')(async (task) => {
    await task.use(
      patchSlot(context.cell, claimed.slot, (record) => ({
        ...record,
        phase: 'ordered',
        run:
          record.run === null
            ? null
            : { ...record.run, entry: result.order.entry.path, step: result.step },
      })),
    );
    const beat = memory.beats.get(claimed.slot);
    if (beat !== undefined) await task.use(settle(beat.beatNow()));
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

export function prepareClaimed(context: LoopContext, memory: LoopMemory, claimed: Claimed): Step {
  return op<{ errors: StateError }>('slot-prepare')(async (task) => {
    const slot = claimed.slot;
    const base = await standOnce(context, memory);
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
    const outcome = await task.use(
      context.steps.prepareOrder({ claimed, base: base.value, signal: task.signal }),
    );
    await task.use(afterPrepare(context, memory, claimed, outcome));
  });
}

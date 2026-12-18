import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultFile } from './documents.ts';
import type { StateError } from './errors.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { MAX_INPUT_ROUNDS, MAX_NUDGES } from './model.ts';
import type { SlotRecord } from './model.ts';
import { patchSlot } from './state-cell.ts';
import type {
  Claimed,
  FinishCause,
  FinishOutcome,
  FollowUp,
  Ownership,
  SendOutcome,
  WatchVerdict,
} from './steps.ts';

export const NUDGE_LINES: readonly string[] = Object.freeze([
  'The turn ended and no result file was found.',
  'Write the result file as the work order says, then end the turn.',
]);

type Step = Op<void, StateError>;

function ownershipOf(memory: LoopMemory, slot: string): Ownership {
  const seen = memory.beats.get(slot)?.ownership();
  if (seen === 'verified') return 'own';
  return seen === 'lost' ? 'lost' : 'unknown';
}

function failedWith(cause: string): FinishCause {
  return { kind: 'failed', cause };
}

function finish(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  cause: FinishCause,
  from: 'result' | 'release',
): Step {
  return op<{ errors: StateError }>('slot-finish')(async (task) => {
    const stopping = memory.signal.kind;
    const outcome = await task.use(
      context.steps.finishRun({ slot, cause, from, keepWorktree: stopping === 'now', stopping }),
    );
    await task.use(afterFinish(context, memory, slot, outcome));
  });
}

function clearIfUsed(context: LoopContext, memory: LoopMemory, slot: string): Step {
  return op<{ errors: StateError }>('slot-clear')(async (task) => {
    const record = context.cell.get().slots.find((candidate) => candidate.slot === slot);
    if (record?.session.state !== 'used') return;
    await task.use(
      context.steps.clearSession({
        slot,
        proofText: undefined,
        next: memory.pending.get(slot),
        deadline: undefined,
        serverId: memory.serverID,
      }),
    );
  });
}

export function startBeatFor(context: LoopContext, memory: LoopMemory, claimed: Claimed): void {
  memory.beats.get(claimed.slot)?.stop();
  memory.ended.delete(claimed.slot);
  memory.beats.set(
    claimed.slot,
    context.steps.startBeat({
      claimed,
      onEnd: (end) => {
        memory.ended.set(claimed.slot, end);
        memory.tasks.get(claimed.slot)?.abort(end.why);
      },
    }),
  );
}

function afterFinish(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  outcome: FinishOutcome,
): Step {
  return op<{ errors: StateError }>('slot-after-finish')(async (task) => {
    switch (outcome.kind) {
      case 'freed':
      case 'retry-later':
        if (outcome.summary !== undefined) memory.ledger.push(outcome.summary);
        memory.beats.get(slot)?.stop();
        memory.beats.delete(slot);
        memory.ended.delete(slot);
        await task.use(clearIfUsed(context, memory, slot));
        return;
      case 'follow-up':
        await task.use(followUp(context, memory, slot, outcome.followUp));
        return;
      case 'needs-input':
        await task.use(serveInputs(context, memory, slot, outcome.result));
        return;
      case 'continue':
        memory.ledger.push(outcome.summary);
        startBeatFor(context, memory, outcome.claimed);
        await task.use(claimedFlow(context, memory, outcome.claimed));
        return;
      default:
        return outcome satisfies never;
    }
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
            finish(context, memory, slot, failedWith(outcome.dialog.cause), 'release'),
          );
        }
        return;
      case 'failed':
        await task.use(finish(context, memory, slot, failedWith(outcome.cause), 'release'));
        return;
      default:
        return outcome satisfies never;
    }
  });
}

function sendOrder(context: LoopContext, memory: LoopMemory, slot: string): Step {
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

function followUp(context: LoopContext, memory: LoopMemory, slot: string, next: FollowUp): Step {
  return op<{ errors: StateError }>('slot-follow-up')(async (task) => {
    const outcome = await task.use(
      context.steps.sendFollowUp({
        slot,
        ownership: ownershipOf(memory, slot),
        serverId: memory.serverID,
        followUp: next,
      }),
    );
    await task.use(afterSend(context, memory, slot, outcome));
  });
}

function serveInputs(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  result: ResultFile,
): Step {
  return op<{ errors: StateError }>('slot-serve-inputs')(async (task) => {
    const record = context.cell.get().slots.find((candidate) => candidate.slot === slot);
    if ((record?.run?.rounds ?? 0) > MAX_INPUT_ROUNDS) {
      await task.use(finish(context, memory, slot, failedWith('too-many-input-rounds'), 'result'));
      return;
    }
    const next = await task.use(context.steps.serveRequests({ slot, result }));
    await task.use(followUp(context, memory, slot, next));
  });
}

export function claimedFlow(context: LoopContext, memory: LoopMemory, claimed: Claimed): Step {
  return op<{ errors: StateError }>('slot-claimed-flow')(async (task) => {
    const signal = task.signal;
    const ordered = await task.use(context.steps.prepareOrder({ claimed, signal }));
    switch (ordered.kind) {
      case 'ordered':
        await task.use(sendOrder(context, memory, claimed.slot));
        return;
      case 'no-model':
        await task.use(
          finish(
            context,
            memory,
            claimed.slot,
            { kind: 'no-model', result: ordered.result },
            'release',
          ),
        );
        return;
      case 'failed':
        await task.use(finish(context, memory, claimed.slot, failedWith(ordered.cause), 'release'));
        return;
      default:
        return ordered satisfies never;
    }
  });
}

function nudge(context: LoopContext, memory: LoopMemory, record: SlotRecord): Step {
  return op<{ errors: StateError }>('slot-nudge')(async (task) => {
    if ((record.run?.nudges ?? 0) >= MAX_NUDGES) {
      await task.use(finish(context, memory, record.slot, failedWith('no-result'), 'release'));
      return;
    }
    const next = await task.use(
      context.steps.followUpOf({ slot: record.slot, kind: 'nudge', lines: NUDGE_LINES, files: [] }),
    );
    await task.use(followUp(context, memory, record.slot, next));
  });
}

function onVerdict(
  context: LoopContext,
  memory: LoopMemory,
  record: SlotRecord,
  verdict: WatchVerdict,
): Step {
  return op<{ errors: StateError }>('slot-verdict')(async (task) => {
    const slot = record.slot;
    switch (verdict.kind) {
      case 'working':
        return;
      case 'blocked': {
        const dialog = await task.use(context.steps.answerDialog({ slot }));
        if (dialog.kind === 'failed') {
          await task.use(finish(context, memory, slot, failedWith(dialog.cause), 'release'));
        }
        return;
      }
      case 'turn-ended':
        await task.use(finish(context, memory, slot, { kind: 'turn-ended' }, 'result'));
        return;
      case 'no-result':
        await task.use(nudge(context, memory, record));
        return;
      case 'stuck':
        await task.use(context.steps.stopStuck({ slot, cause: verdict.cause }));
        await task.use(finish(context, memory, slot, failedWith(verdict.cause), 'release'));
        return;
      case 'session-lost':
      case 'provider-errors':
        await task.use(finish(context, memory, slot, failedWith(verdict.kind), 'release'));
        return;
      default:
        return verdict satisfies never;
    }
  });
}

function watchRun(context: LoopContext, memory: LoopMemory, record: SlotRecord): Step {
  return op<{ errors: StateError }>('slot-watch')(async (task) => {
    const run = record.run;
    if (run === null) return;
    const facts = await task.use(
      context.steps.readWatchFacts({ slot: record.slot, tick: memory.tick }),
    );
    const seen = context.steps.observe({ run, facts, limits: context.knowledge.limits });
    if (seen.run !== run) {
      await task.use(
        patchSlot(context.cell, record.slot, (stored) => ({ ...stored, run: seen.run })),
      );
    }
    await task.use(onVerdict(context, memory, record, seen.verdict));
  });
}

function startAgain(context: LoopContext, memory: LoopMemory, slot: string): Step {
  return op<{ errors: StateError }>('slot-retry-start')(async (task) => {
    await task.use(context.steps.retryStart({ slot, serverId: memory.serverID }));
  });
}

export function slotTask(record: SlotRecord, memory: LoopMemory, context: LoopContext): Step {
  return op<{ errors: StateError }>('slot-task')(async (task) => {
    const slot = record.slot;
    if (memory.ended.get(slot)?.kind === 'ownership-lost') {
      await task.use(finish(context, memory, slot, { kind: 'ownership-lost' }, 'release'));
      return;
    }
    switch (record.phase) {
      case 'free':
        if (record.session.state === 'not-started') {
          await task.use(startAgain(context, memory, slot));
        }
        return;
      case 'claimed':
        await task.use(finish(context, memory, slot, failedWith('claim-not-ordered'), 'release'));
        return;
      case 'ordered':
      case 'launched':
        await task.use(sendOrder(context, memory, slot));
        return;
      case 'running':
        await task.use(watchRun(context, memory, record));
        return;
      case 'finishing':
        await task.use(finish(context, memory, slot, { kind: 'resume' }, 'release'));
        return;
      default:
        return record.phase satisfies never;
    }
  });
}

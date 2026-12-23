import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op, Task } from '@better-effect/kernel';
import type { BaseStand } from '@better-effect/zf-worktrees';
import type { MadeResult } from './finish-types.ts';
import type { BaseRead, LoopContext, LoopMemory } from './loop-context.ts';
import type { NoModelRoute } from '@better-effect/zf-work-order';
import { healBase, REPEAT_MS } from './loop-heal.ts';
import { followsBase, noteSelfUpdate } from './self-update.ts';

async function readStand(task: Task<BaseRead, never>): Promise<BaseRead> {
  const outer = await task.done;
  return outer.kind === 'ok' ? outer.value : panic(causeOf(outer));
}

export function noteBase(context: LoopContext, memory: LoopMemory, stand: BaseStand): Op<void> {
  return op('slot-note-base')(async () => {
    const dirty = stand.dirty.join('\n');
    if (dirty !== '' && dirty !== memory.dirtySaid) {
      memory.dirtySaid = dirty;
      context.deps.log.event({ event: 'main-clone-dirty', detail: { files: stand.dirty.length } });
      context.deps.log.warn('contribute: the main clone has changes; the runs use the last base');
    }
    noteSelfUpdate(context, memory, stand);
    const now = context.deps.clock.now();
    const said = memory.newerSaidAt;
    if (
      stand.newerSelf &&
      !followsBase(context.plan) &&
      (said === undefined || now - said >= REPEAT_MS)
    ) {
      memory.newerSaidAt = now;
      context.deps.log.say(
        'contribute: the main branch holds a newer agent-director. Stop this run and start it again.',
      );
    }
    return Promise.resolve();
  });
}

export async function standOnce(context: LoopContext, memory: LoopMemory): Promise<BaseRead> {
  const held = memory.base;
  if (held?.tick === memory.tick) return held.stand;
  const task = memory.spawn(
    settle(context.steps.standOnBase({ startSha: context.cell.get().startSha })),
  );
  const stand = readStand(task);
  memory.base = { tick: memory.tick, stand };
  return stand;
}

export function madeOf(result: NoModelRoute): MadeResult | undefined {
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

export function standHealed(context: LoopContext, memory: LoopMemory): Op<BaseRead> {
  return op('slot-stand-healed')(async (task) => {
    const first = await standOnce(context, memory);
    if (first.kind !== 'ok') return first;
    const changed = await task.use(healBase(context, memory, first.value));
    if (!changed) return first;
    memory.base = undefined;
    const fresh = await standOnce(context, memory);
    return fresh.kind === 'ok' ? fresh : first;
  });
}

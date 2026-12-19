import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op, Task } from '@better-effect/kernel';
import type { BaseStand } from './base-stand.ts';
import type { MadeResult } from './finish-types.ts';
import type { BaseRead, LoopContext, LoopMemory } from './loop-context.ts';
import type { NoModelRoute } from './route.ts';

async function readStand(task: Task<BaseRead, never>): Promise<BaseRead> {
  const outer = await task.done;
  return outer.kind === 'ok' ? outer.value : panic(causeOf(outer));
}

export function noteBase(context: LoopContext, memory: LoopMemory, stand: BaseStand): Op<void> {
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

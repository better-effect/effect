import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitPort } from '@better-effect/zf-ports';
import type { BaseStand } from '@better-effect/zf-worktrees';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export type HealContext = Pick<LoopContext, 'deps' | 'steps' | 'plan'>;

export function cleanAtStartOf(git: GitPort, mainClone: string): Op<boolean> {
  return op('loop-clean-at-start')(async (task) => {
    const status = await task.use(settle(git.status(mainClone)));
    return status.kind === 'ok' && status.value.length === 0;
  });
}

export const REPEAT_MS = 86_400_000;

function failedBefore(context: HealContext, memory: LoopMemory, dirty: string): boolean {
  if (memory.healFailedFor !== dirty) return false;
  const at = memory.healFailedAt;
  return at !== undefined && context.deps.clock.now() - at < REPEAT_MS;
}

function mayHeal(context: HealContext, memory: LoopMemory, dirty: string): boolean {
  return (
    context.plan.config.healMainClone &&
    dirty !== '' &&
    memory.cleanAtStart &&
    memory.healTick !== memory.tick &&
    !failedBefore(context, memory, dirty)
  );
}

export function healBase(context: HealContext, memory: LoopMemory, stand: BaseStand): Op<boolean> {
  return op('slot-heal-base')(async (task) => {
    const dirty = stand.dirty.join('\n');
    if (!mayHeal(context, memory, dirty)) return false;
    memory.healTick = memory.tick;
    const { log, clock } = context.deps;
    const outcome = await task.use(context.steps.healMainClone({ now: clock.now() }));
    switch (outcome.kind) {
      case 'healed':
        memory.dirtySaid = '';
        log.event({
          event: 'main-clone-healed',
          detail: { files: outcome.files, folder: outcome.folder },
        });
        log.say(
          `contribute: the main clone had ${String(outcome.files)} stray changes. They are saved in ${outcome.folder} and the clone is restored. Apply the saved patches with: git apply --index ${outcome.folder}/staged.patch and git apply ${outcome.folder}/working.patch`,
        );
        return true;
      case 'failed':
        memory.healFailedFor = dirty;
        memory.healFailedAt = clock.now();
        log.event({
          event: 'main-clone-heal-failed',
          detail: { reason: outcome.reason, folder: outcome.folder ?? null },
        });
        log.warn(
          `contribute: the main clone has stray changes and the heal failed (${outcome.reason})${outcome.folder === undefined ? '' : `; the saved copy is in ${outcome.folder}`}`,
        );
        return false;
      case 'clean':
        return true;
      default:
        return outcome satisfies never;
    }
  });
}

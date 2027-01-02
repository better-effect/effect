import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RunRecord, SlotRecord, StateError } from '@better-effect/zf-model';
import { editsCode } from '@better-effect/zf-sessions';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import { reviewTreePathOf, slotRoomPathOf, worktreesRootOf } from '@better-effect/zf-worktrees';
import { slotOf } from '@better-effect/zf-state';
import type { WiringContext } from './loop-context.ts';
import { factsOf, gitDirOf, placeOfFacts, replyOrVerdict } from './wiring-place.ts';

interface Planned {
  readonly record: SlotRecord;
  readonly run: RunRecord;
}

interface Roots {
  readonly worktree: string | undefined;
  readonly gitDir: string | undefined;
  readonly room: string | undefined;
}

function plannedOf(c: WiringContext, slot: string): Planned | undefined {
  const record = slotOf(c.cell.get(), slot);
  const run = record?.run;
  if (record === undefined || run === null || run === undefined) return undefined;
  return record.role === 'worker' && !editsCode(run) ? { record, run } : undefined;
}

function plannedRoomOf(c: WiringContext, slot: string, run: RunRecord): string {
  const { mainClone, config } = c.plan;
  const { warmStart, worktreesFolder } = config;
  const tree =
    warmStart.reviewTrees === true
      ? reviewTreePathOf(worktreesRootOf(mainClone, worktreesFolder), run)
      : undefined;
  return tree ?? slotRoomPathOf(mainClone, worktreesFolder, slot);
}

function rootsOf(c: WiringContext, slot: string, run: RunRecord): Op<Roots, StateError> {
  return op<{ errors: StateError }>('wiring-planned-roots')(async (ctx): Promise<Roots> => {
    const worktree = run.worktree?.path;
    if (worktree !== undefined) {
      return { worktree, gitDir: await ctx.use(gitDirOf(c, worktree)), room: undefined };
    }
    return { worktree, gitDir: undefined, room: plannedRoomOf(c, slot, run) };
  });
}

export function plannedPlaceFor(
  c: WiringContext,
): (slot: string) => Op<HarnessPlace | undefined, StateError> {
  return (slot) =>
    op<{ errors: StateError }>('wiring-planned-place')(async (ctx) => {
      const planned = plannedOf(c, slot);
      if (planned === undefined) return undefined;
      const { record, run } = planned;
      const { worktree, gitDir, room } = await ctx.use(rootsOf(c, slot, run));
      const facts = factsOf(c, run, { worktree, gitDir, guardDir: undefined });
      const verdict = placeOfFacts(facts, room, false);
      if (verdict.kind === 'ok') {
        return replyOrVerdict(c, { slot, record, run, place: verdict.place, planned: true });
      }
      c.deps.log.event({
        slot,
        event: 'place-refused',
        detail: { reason: verdict.why, planned: true },
      });
      return undefined;
    });
}

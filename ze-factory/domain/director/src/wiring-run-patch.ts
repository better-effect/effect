import { map } from '@better-effect/core';
import type { Op } from '@better-effect/kernel';
import { withWait } from '@better-effect/zf-model';
import type { StateError, WorktreeRecord } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import { timed } from './finish-common.ts';
import type { WiringContext } from './loop-context.ts';

interface RunPatch {
  readonly worktree?: WorktreeRecord;
  readonly rounds?: number;
  readonly progressMarks?: readonly string[];
  readonly inputRepeated?: boolean;
}

export function patchOf(c: WiringContext, slot: string): (patch: RunPatch) => Op<void, StateError> {
  return (patch) =>
    map(
      patchSlot(c.cell, slot, (record) => ({
        ...record,
        run:
          record.run === null
            ? null
            : {
                ...record.run,
                ...(patch.worktree === undefined ? {} : { worktree: patch.worktree }),
                ...(patch.rounds === undefined ? {} : { rounds: patch.rounds }),
                ...(patch.progressMarks === undefined
                  ? {}
                  : {
                      progressMarks: patch.progressMarks,
                      inputRepeated: patch.inputRepeated === true,
                    }),
              },
      })),
      () => undefined,
    );
}

export function waitNoted(
  c: WiringContext,
  slot: string,
): (waitMs: number, runMs: number) => Op<void, StateError> {
  return (waitMs, runMs) => {
    const to = c.deps.clock.now() - runMs;
    const wait = { from: to - waitMs, to };
    return map(
      patchSlot(c.cell, slot, (record) =>
        record.run === null
          ? record
          : { ...record, run: timed(record.run, withWait(record.run.timing, wait)) },
      ),
      () => undefined,
    );
  };
}

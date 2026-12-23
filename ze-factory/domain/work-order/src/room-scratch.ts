import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError, WorkState } from '@better-effect/zf-model';
import { acquireRoom, isCarriedHow, roomPathOf, slotRoomPathOf } from '@better-effect/zf-worktrees';
import type { RoomAcquired, RoomHow, RoomPrepare } from '@better-effect/zf-worktrees';
import { MEASURE_BASE } from './measure-kit.ts';
import type { Scratched } from './request-kinds.ts';
import { headOfScratch, listScratch, scratchFailure } from './scratch-request.ts';
import type { ListedScratch, ScratchContext, ScratchTarget } from './scratch-request.ts';

function howOf(how: RoomHow): 'made' | 'moved' | 'reused' {
  if (how === 'made' || how === 'moved') return how;
  return 'reused';
}

function logRoom(
  context: ScratchContext,
  target: ScratchTarget & { readonly slot: string },
  got: Exclude<RoomAcquired, { kind: 'stopped' }>,
): void {
  for (const kept of got.kept) {
    context.log?.event({
      slot: target.slot,
      runId: target.runId,
      event: 'room-kept',
      detail: { path: kept.path, reason: kept.reason },
    });
  }
  if (got.kind !== 'ready') return;
  context.log?.event({
    slot: target.slot,
    runId: target.runId,
    event: 'room-ready',
    detail: {
      path: got.path,
      how: howOf(got.how),
      reused: isCarriedHow(got.how),
      prepared: got.prepared,
    },
  });
}

export function wantsPrepare(context: ScratchContext, state: WorkState): boolean {
  return context.roomPrepareStages?.includes(state) !== false;
}

function prepareOf(context: ScratchContext, target: ScratchTarget): RoomPrepare | undefined {
  if (!wantsPrepare(context, target.state)) return undefined;
  return {
    exec: context.exec,
    input: {
      mainClone: context.mainClone,
      nxCacheFolder: context.nxCacheFolder,
      runDir: target.runDir,
      signal: context.signal,
      times: context.prepare,
    },
  };
}

function scratchOfRoom(
  got: Extract<RoomAcquired, { kind: 'ready' }>,
  head: { readonly sha?: string },
): ListedScratch {
  return { path: got.path, base: MEASURE_BASE, conflicts: [], prepared: got.prepared, ...head };
}

export function roomScratchOf(
  context: ScratchContext,
  target: ScratchTarget & { readonly slot: string },
): Op<Scratched, StateError> {
  return op<{ errors: StateError }>('room-scratch')(async (ctx) => {
    const got = await ctx.use(
      acquireRoom(context.git, context.lock, {
        runID: target.runId,
        instance: context.instance,
        path: slotRoomPathOf(context.mainClone, context.worktreesFolder, target.slot),
        fallback: roomPathOf(context.mainClone, context.worktreesFolder, target.runId),
        built: context.builtFiles,
        files: context.files,
        prepare: prepareOf(context, target),
      }),
    );
    if (got.kind === 'stopped') return { info: undefined, failed: [], stopped: true };
    logRoom(context, target, got);
    if (got.kind === 'failed') return scratchFailure(got.detail);
    if (got.kind === 'prepare-failed') return scratchFailure(`${got.cause}; see ${got.log}`);
    const info = scratchOfRoom(got, await ctx.use(headOfScratch(context, got.path)));
    await ctx.use(listScratch(context.files, target.runDir, info));
    return { info, failed: [], stopped: false };
  });
}

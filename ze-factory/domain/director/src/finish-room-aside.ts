import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RunRecord, SerialLock, SlotRole } from '@better-effect/zf-model';
import type { GitPort, Log } from '@better-effect/zf-ports';
import {
  asideNameOf,
  roomPathOf,
  scratchRootOf,
  setRoomAside,
  slotRoomPathOf,
} from '@better-effect/zf-worktrees';
import type { WorktreeEnd } from './finish-worktree.ts';

export interface AsideDeps {
  readonly git: GitPort;
  readonly gitLock?: SerialLock;
  readonly mainClone: string;
  readonly worktreesFolder: string;
  readonly log: Log;
}
export interface AsideRun {
  readonly slot: string;
  readonly role: SlotRole;
  readonly run: RunRecord;
}

function roomsOf(d: AsideDeps, input: AsideRun): readonly string[] {
  const own = roomPathOf(d.mainClone, d.worktreesFolder, input.run.runId);
  return [slotRoomPathOf(d.mainClone, d.worktreesFolder, input.slot), own];
}

function asideOne(d: AsideDeps, input: AsideRun, path: string): Op<WorktreeEnd | undefined> {
  const { run } = input;
  const to = `${scratchRootOf(d.mainClone, d.worktreesFolder, run.runId)}/${asideNameOf(run.state, run.issue)}`;
  return op('finish-room-aside-one')(async (ctx) => {
    const aside = await ctx.use(setRoomAside(d.git, d.gitLock, { path, runID: run.runId, to }));
    if (aside.kind === 'moved') {
      d.log.event({
        slot: input.slot,
        runId: run.runId,
        event: 'room-set-aside',
        detail: { path, to, at: 'run-end' },
      });
      return { path, kind: 'kept', why: `it holds changes, so it was set aside at ${to}` };
    }
    if (aside.kind !== 'kept') return undefined;
    d.log.event({ slot: input.slot, event: 'room-kept', detail: { path, reason: aside.reason } });
    return { path, kind: 'kept', why: aside.reason };
  });
}

export function setRoomsAside(d: AsideDeps, input: AsideRun): Op<readonly WorktreeEnd[]> {
  return op('finish-rooms-aside')(async (ctx) => {
    if (input.role !== 'worker' || input.run.worktree !== null) return [];
    const ends: WorktreeEnd[] = [];
    for (const path of roomsOf(d, input)) {
      const end = await ctx.use(asideOne(d, input, path));
      if (end !== undefined) ends.push(end);
    }
    return ends;
  });
}

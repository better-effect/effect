import { op, settle } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { CORE_LABELS, TEAM_STOP_READ_EVERY_MS, isoOf } from '@better-effect/zf-model';
import type {
  StateError,
  DirectorState,
  SlotRecord,
  TrackerComment,
} from '@better-effect/zf-model';
import type { IssueTrackerPort, StopFilePort } from '@better-effect/zf-ports';
import { resolvePending } from '@better-effect/zf-claims';
import { finishStopped } from './stop-release.ts';
import {
  STATUS_EVERY_MS,
  drainStatusLine,
  holdFor,
  holdsWork,
  slotTripped,
  stoppingLine,
  teamStopLine,
} from './stop-policy.ts';
import type { StopMemory, StopPorts } from './stop-ports.ts';
import { patchSlot } from '@better-effect/zf-state';
import type { StateCell } from '@better-effect/zf-state';
import type { RunControls, StopSignal } from './steps.ts';

export { createStopMemory } from './stop-ports.ts';
export type { StopMemory, StopPorts } from './stop-ports.ts';
export { endAll, stopNow } from './stop-now.ts';
export { leaseLeftLine, releaseJobLeases } from './stop-jobs.ts';
export type { LeaseLeft } from './stop-jobs.ts';
export {
  FATAL_CLASSES,
  NO_STOP,
  capsReached,
  drainStatusLine,
  endLineInputOf,
  exitCodeOf,
  holdFor,
  holdsWork,
  liftHold,
  liveClaimLine,
  mayLiftHold,
  onceDone,
  runTable,
  slotTripped,
  stopKind,
  stoppingLine,
  drainingLine,
  teamStopLine,
} from './stop-policy.ts';

export function requestStop(files: StopFilePort, word: 'drain' | 'now'): Op<void, StateError> {
  return files.write(`${word} flag\n`);
}

function byAge(
  a: { readonly createdAt: string; readonly id: number },
  b: { readonly createdAt: string; readonly id: number },
): number {
  const age = a.createdAt.localeCompare(b.createdAt);
  return age === 0 ? a.id - b.id : age;
}

const FULL_READ_EVERY_MS = 3_600_000;

function newestUpdate(
  comments: readonly { readonly updatedAt: string }[],
  old: string | undefined,
) {
  let newest = old;
  for (const comment of comments) {
    if (newest === undefined || comment.updatedAt > newest) newest = comment.updatedAt;
  }
  return newest;
}

function fullDue(memory: StopMemory, now: number): boolean {
  const { teamReadSince, teamFullAt } = memory;
  return (
    teamReadSince === undefined ||
    teamFullAt === undefined ||
    now - teamFullAt >= FULL_READ_EVERY_MS
  );
}

interface TeamPorts {
  readonly tracker: IssueTrackerPort;
  readonly state: StateCell;
  readonly clock: Clock;
  readonly memory: StopMemory;
  readonly markerHeads: readonly string[];
}

function fetchTeam(
  ports: TeamPorts,
  whole: boolean,
): Op<{ readonly body: string; readonly comments: readonly TrackerComment[] } | undefined> {
  return op('stop-fetch-team')(async (ctx) => {
    const { issue } = ports.state.get().sweepLog;
    const read = await ctx.use(settle(ports.tracker.issue(issue)));
    if (read.kind !== 'ok') return undefined;
    const since = whole ? undefined : ports.memory.teamReadSince;
    const listed = await ctx.use(settle(ports.tracker.comments(issue, since)));
    return listed.kind === 'ok' ? { body: read.value.body, comments: listed.value } : undefined;
  });
}

export function readTeamStop(
  ports: TeamPorts,
  input: { readonly now: number; readonly full?: boolean },
): Op<string | undefined> {
  return op('stop-read-team-stop')(async (ctx) => {
    const { memory } = ports;
    const last = memory.lastTeamReadAt;
    const forced = input.full === true;
    if (!forced && last !== undefined && input.now - last < TEAM_STOP_READ_EVERY_MS) {
      return memory.teamStop;
    }
    const whole = forced || fullDue(memory, input.now);
    const fetched = await ctx.use(fetchTeam(ports, whole));
    if (fetched === undefined) return memory.teamStop;
    memory.lastTeamReadAt = input.now;
    memory.teamReadSince = newestUpdate(fetched.comments, whole ? undefined : memory.teamReadSince);
    const found = teamStopLine(
      [{ body: fetched.body, trusted: true }, ...fetched.comments.toSorted(byAge)],
      ports.state.get().prefix,
      ports.markerHeads,
    );
    if (whole) memory.teamFullAt = input.now;
    memory.teamStop = whole ? found : (found ?? memory.teamStop);
    return memory.teamStop;
  });
}

function runningCount(state: DirectorState): number {
  return state.slots.filter(holdsWork).length;
}

export function applyStop(
  ports: StopPorts,
  input: { readonly signal: StopSignal },
): Op<void, StateError> {
  return op<{ errors: StateError }>('stop-apply')(async (ctx) => {
    const { signal } = input;
    const now = ports.clock.now();
    await ctx.use(ports.stopFile.remove());
    const by = signal.by;
    if (by !== undefined) {
      await ctx.use(
        ports.state.update((state) =>
          state.hold === null ? { ...state, hold: holdFor(by, now) } : state,
        ),
      );
    }
    if (ports.memory.announced) return;
    ports.memory.announced = true;
    ports.memory.lastStatusAt = now;
    ports.log.line('contribute', stoppingLine(runningCount(ports.state.get()), signal.why));
  });
}

function tellTripped(ports: StopPorts, slot: SlotRecord): Op<string> {
  return op('stop-tell-tripped')(async (ctx) => {
    const line = `${slot.slot}: 3 failed runs in a row. A person looks at it.`;
    await ctx.use(settle(ports.core.label(slot.slot, { [CORE_LABELS.summary]: 'needs you' })));
    return line;
  });
}

export function checkBreakers(
  ports: StopPorts,
  input: { readonly now: number },
): Op<readonly string[], StateError> {
  return op<{ errors: StateError }>('stop-check-breakers')(async (ctx) => {
    const lines: string[] = [];
    const tripped = ports.state
      .get()
      .slots.filter((slot) => slotTripped(slot) && !ports.memory.tripped.has(slot.slot));
    for (const slot of tripped) {
      ports.memory.tripped.add(slot.slot);
      ports.log.event({ slot: slot.slot, event: 'slot-breaker', detail: { at: isoOf(input.now) } });
      await ctx.use(
        patchSlot(ports.state, slot.slot, (current) => ({
          ...current,
          session: { ...current.session, state: 'needs-person' },
        })),
      );
      lines.push(await ctx.use(tellTripped(ports, slot)));
    }
    return lines;
  });
}

function resolved(ports: StopPorts, slot: SlotRecord): Op<SlotRecord | undefined, StateError> {
  return op<{ errors: StateError }>('stop-resolve-pending')(async (ctx) => {
    if (slot.run?.claimCommentId === null) await ctx.use(resolvePending(ports, slot));
    return ports.state.get().slots.find((each) => each.slot === slot.slot);
  });
}

function endClaimed(ports: StopPorts, runs: RunControls, slot: SlotRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('stop-end-claimed')(async (ctx) => {
    const current = await ctx.use(resolved(ports, slot));
    const comment = current?.run?.claimCommentId;
    if (comment === null || comment === undefined) return;
    if (current?.phase !== 'claimed' && current?.phase !== 'ordered') return;
    runs.abortOf(slot.slot)?.abort('stop');
    await ctx.use(finishStopped(ports, slot.slot, 'drain'));
  });
}

function statusLine(ports: StopPorts): void {
  const now = ports.clock.now();
  const last = ports.memory.lastStatusAt;
  if (last === undefined) {
    ports.memory.lastStatusAt = now;
    return;
  }
  if (now - last < STATUS_EVERY_MS) return;
  ports.memory.lastStatusAt = now;
  ports.log.line('contribute', drainStatusLine(ports.state.get(), now));
}

export function drain(
  ports: StopPorts,
  input: { readonly runs: RunControls },
): Op<'running' | 'empty', StateError> {
  return op<{ errors: StateError }>('stop-drain')(async (ctx) => {
    for (const slot of ports.state.get().slots) {
      if (slot.role === 'worker' && slot.run !== null) {
        await ctx.use(endClaimed(ports, input.runs, slot));
      }
    }
    if (runningCount(ports.state.get()) === 0) return 'empty';
    statusLine(ports);
    return 'running';
  });
}

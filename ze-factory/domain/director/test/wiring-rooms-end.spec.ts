import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { slotRoomPathOf, roomPathOf } from '@better-effect/zf-worktrees';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import type { EndReport } from '../src/steps.ts';
import { RETIRE_BUDGET_MS } from '../src/stop-policy.ts';
import { stepsOf } from '../src/wiring.ts';
import { instanceOf } from '../src/wiring-leftovers.ts';
import { endAllRetiringRooms } from '../src/wiring-rooms-end.ts';
import { testDeps, testHeavy } from './support/context.ts';

const MAIN = 'a'.repeat(40);
const REPORT: EndReport = { exit: 0, endPosted: true, lines: ['stopped'] };
const ended = (): Op<EndReport> => op('ended')(async () => Promise.resolve(REPORT));

const ENDED_RUN = 'older-run';

function contextOf(git: GitSeed = {}, slot = sampleSlot()) {
  const base = testDeps({
    git: { remote: { 'origin/main': MAIN }, ...git },
    state: sampleState({ slots: [slot] }),
    plan: { config: sampleConfig() },
  });
  const memory = newMemory();
  memory.heldRuns.add(ENDED_RUN);
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory,
    commonDir: `${SAMPLE_MAIN_CLONE}/.git`,
  };
  const room = slotRoomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, SAMPLE_SLOT);
  return { c, base, room };
}

async function valueOf<A, E>(operation: Op<A, E>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

async function keep(
  input: ReturnType<typeof contextOf>,
  path: string,
  instance: string,
  runID = ENDED_RUN,
): Promise<void> {
  await valueOf(input.base.git.addWorktree({ kind: 'detached', path, commitish: 'origin/main' }));
  await valueOf(input.base.git.markWorktree(path, runID, instance));
}

describe('wiring rooms at the end: unit tests generated from this BDD description: Given a director whose workers kept the room of their slot between orders, When the run of the director ends by drain, stop or cap, Then the end report is returned as it is, every idle slot room of this runner is removed with the plain remove and logged as retired, a room with a change is kept and logged with its reason, a room whose owner cannot be read is kept, logged and counted, a room of another runner and a room of a single run are never touched, and a git error while the rooms are listed does not change the end report and is logged as a failed retire with its reason, and one event tells the start with the number of rooms and the time limit and one event tells the end with the counts and the time (ADRE-01 to ADRE-09), and a room that a restarted runner of the same home marked and the room of an order that is not released are kept', () => {
  it('[ADRE-01] an idle slot room of this runner is removed with the plain remove and logged as retired, and the report is the same (valid)', async () => {
    const t = contextOf();
    await keep(t, t.room, instanceOf(t.c));
    const report = await valueOf(endAllRetiringRooms(t.c, ended()));
    expect(report).toStrictEqual(REPORT);
    expect(t.base.git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([
      { method: 'removeWorktree', args: [t.room, false] },
    ]);
    expect(t.base.log.events.find((event) => event.event === 'room-retired')?.detail).toStrictEqual(
      { path: t.room },
    );
  });

  it('[ADRE-02] a slot room with a change is kept and logged with its reason (invalid)', async () => {
    const t = contextOf();
    const room = t.room;
    const dirty = contextOf({ statuses: { [room]: [' M AGENTS.md'] } });
    await keep(dirty, room, instanceOf(dirty.c));
    await valueOf(endAllRetiringRooms(dirty.c, ended()));
    expect(dirty.base.git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual(
      [],
    );
    expect(
      dirty.base.log.events.find((event) => event.event === 'room-kept')?.detail,
    ).toStrictEqual({ path: room, reason: `the room ${room} holds 1 changed paths` });
  });

  it('[ADRE-03] a slot room of another runner and the room of a single run are never touched (invalid)', async () => {
    const t = contextOf();
    await keep(t, t.room, 'other-instance');
    const own = roomPathOf(t.c.plan.mainClone, t.c.plan.config.worktreesFolder, 'run-1');
    await keep(t, own, instanceOf(t.c));
    await valueOf(endAllRetiringRooms(t.c, ended()));
    expect(t.base.git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([]);
    expect(t.base.log.events.filter((event) => event.event.startsWith('room-'))).toStrictEqual([]);
  });

  it('[ADRE-05] the start and the end of the step are logged with the counts, and a clock past the limit leaves the room for the next start (valid, exceptional)', async () => {
    const t = contextOf();
    await keep(t, t.room, instanceOf(t.c));
    await valueOf(endAllRetiringRooms(t.c, ended()));
    const stepOf = (input: typeof t) =>
      input.base.log.events.filter((event) => event.event.startsWith('rooms-retire-'));
    expect(stepOf(t)).toMatchObject([
      { event: 'rooms-retire-started', detail: { rooms: 1, limitMs: RETIRE_BUDGET_MS } },
      { event: 'rooms-retire-ended', detail: { ok: true, removed: 1, kept: 0, left: 0 } },
    ]);
    const late = contextOf();
    await keep(late, late.room, instanceOf(late.c));
    let now = 0;
    const clock = {
      ...late.c.deps.clock,
      now: () => {
        now += RETIRE_BUDGET_MS;
        return now;
      },
    };
    const slow: WiringContext = { ...late.c, deps: { ...late.c.deps, clock } };
    expect(await valueOf(endAllRetiringRooms(slow, ended()))).toStrictEqual(REPORT);
    expect(stepOf(late).at(-1)).toMatchObject({ detail: { removed: 0, kept: 0, left: 1 } });
    expect(late.base.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
  });

  it('[ADRE-06] a room whose instance cannot be read is logged as kept with the reason and counted (exceptional)', async () => {
    const t = contextOf();
    await keep(t, t.room, instanceOf(t.c));
    t.base.git.failNext('readWorktreeInstance', 'fatal: no config');
    expect(await valueOf(endAllRetiringRooms(t.c, ended()))).toStrictEqual(REPORT);
    const reason = `the instance of the room ${t.room} cannot be read: fatal: no config`;
    expect(t.base.log.events.filter((event) => event.event.startsWith('room'))).toMatchObject([
      { event: 'rooms-retire-started', detail: { rooms: 1 } },
      { event: 'room-kept', detail: { path: t.room, reason } },
      { event: 'rooms-retire-ended', detail: { ok: true, removed: 0, kept: 1, left: 0 } },
    ]);
  });

  it('[ADRE-07] a room that a restarted runner of the same home marked after the store lock was released is kept (exceptional)', async () => {
    const t = contextOf();
    await keep(t, t.room, instanceOf(t.c));
    const remarking = op('ended-and-restarted')(async () => {
      await valueOf(t.base.git.markWorktree(t.room, 'newer-run', instanceOf(t.c)));
      return REPORT;
    });
    expect(await valueOf(endAllRetiringRooms(t.c, remarking))).toStrictEqual(REPORT);
    expect(t.base.git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([]);
    expect(t.base.log.events.find((event) => event.event === 'room-kept')?.detail).toStrictEqual({
      path: t.room,
      reason: `the mark of the room ${t.room} is "newer-run", not an ended run of this director`,
    });
  });

  it('[ADRE-08] the room of an order that is still in the state is kept, because a restarted runner continues it under the same run ID (invalid)', async () => {
    const live = sampleRun();
    const t = contextOf({}, sampleSlot({ run: live }));
    t.c.memory.heldRuns.add(live.runId);
    await keep(t, t.room, instanceOf(t.c), live.runId);
    await valueOf(endAllRetiringRooms(t.c, ended()));
    expect(t.base.git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([]);
    expect(t.base.log.events.some((event) => event.event === 'room-kept')).toBe(true);
  });

  it('[ADRE-09] the prepare step of an order puts its run into the runs that this director held (valid)', () => {
    const t = contextOf();
    const claimed = sampleClaimed({ runId: 'claimed-run' });
    stepsOf(t.c).prepareOrder({
      claimed,
      base: { mainSha: 'abc', dirty: [], newerSelf: false },
      signal: { aborted: false },
    });
    expect([...t.c.memory.heldRuns]).toStrictEqual([ENDED_RUN, 'claimed-run']);
  });

  it('[ADRE-04] a git error while the worktrees are listed is logged as a failed retire with its reason, and the end report is the same (exceptional)', async () => {
    const t = contextOf();
    await keep(t, t.room, instanceOf(t.c));
    t.base.git.failNext('worktrees', 'fatal: no list', 'git worktree list: fatal: no list');
    expect(await valueOf(endAllRetiringRooms(t.c, ended()))).toStrictEqual(REPORT);
    expect(t.base.git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([]);
    const steps = t.base.log.events.filter((event) => event.event.startsWith('rooms-retire-'));
    expect(steps).toMatchObject([
      {
        event: 'rooms-retire-ended',
        detail: {
          ok: false,
          reason: 'git worktree list: fatal: no list',
          removed: 0,
          kept: 0,
          left: 0,
        },
      },
    ]);
  });
});

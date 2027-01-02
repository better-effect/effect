import { once } from 'node:events';
import { describe, expect, it } from '@rstest/core';
import { op, run, scope, settle } from '@better-effect/kernel';
import type { BeatHandle } from '@better-effect/zf-claims';
import { DEFAULT_ROOM_POOL, HOME_FILES, isoOf } from '@better-effect/zf-model';
import type { DirectorState, SlotRecord } from '@better-effect/zf-model';
import {
  sampleKnowledge,
  sampleConfig,
  sampleRun,
  sampleSlot,
  sampleState,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import { watchResume } from '../src/loop-resume.ts';
import { newMemory } from '../src/loop-context.ts';
import type { LoopMemory } from '../src/loop-context.ts';
import { parseResume } from '../src/resume-file.ts';
import type { Steps } from '../src/steps.ts';
import { stopKind } from '../src/stop-policy.ts';
import { LEASE_FLOOR_MS, RESUME_DEADLINE_MS } from '../src/stop-resume.ts';
import type { TestDeps } from './support/context.ts';
import { build, drive, WATCH_MEMORY } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const HOME = '/home/octo/.better-effect/agent-director';
const MINUTE = 60_000;
const FRESH = LEASE_FLOOR_MS + 10 * MINUTE;
const LATE = LEASE_FLOOR_MS - MINUTE;

function slotOf(name: string, issue: number, leaseMs: number): SlotRecord {
  return sampleSlot({
    slot: name,
    agentId: `octo/mbp/${name}`,
    phase: 'running',
    run: sampleRun({
      issue,
      runId: `octo/mbp/${name}@20261218T100000Z`,
      claimCommentId: issue * 10,
      claimRef: `claim/red-${String(issue)}`,
      leaseUntil: isoOf(SAMPLE_TIME + leaseMs),
    }),
  });
}

interface Seen {
  readonly calls: string[];
  readonly beaten: string[];
}

function forbidden(seen: Seen): Partial<Steps> {
  return {
    finishRun: (input) => {
      seen.calls.push(`finish ${input.slot}`);
      return done({ kind: 'no-run' });
    },
    endSession: () => {
      seen.calls.push('endSession');
      return done('skipped');
    },
    applyStop: () => {
      seen.calls.push('applyStop');
      return done(undefined);
    },
    stopNow: () => {
      seen.calls.push('stopNow');
      return done({ exit: undefined, live: [] });
    },
    endAll: () => {
      seen.calls.push('endAll');
      return done({ exit: 0, lines: [] });
    },
  };
}

function beatOf(seen: Seen, slot: string, beatNow: BeatHandle['beatNow']): BeatHandle {
  return {
    beatNow: () => {
      seen.beaten.push(slot);
      return beatNow();
    },
    hold: (work) => work,
    ownership: () => 'verified',
    stop: () => {
      seen.calls.push(`beat-stopped ${slot}`);
    },
  };
}

interface World {
  readonly parts: TestDeps;
  readonly driven: Driven;
  readonly seen: Seen;
}

function worldOf(
  state: DirectorState,
  over: Partial<Steps> = {},
  beatNow: BeatHandle['beatNow'] = () =>
    done({ kind: 'beaten', leaseUntil: '2026-12-18T11:00:00Z' }),
): World {
  const seen: Seen = { calls: [], beaten: [] };
  const parts = build(
    {
      ...forbidden(seen),
      stopKind,
      startBeat: (input) => beatOf(seen, input.claimed.slot, beatNow),
      watchSlot: () => done({ kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 }),
      ...over,
    },
    state,
  );
  return { parts, driven: drive(parts), seen };
}

async function flushed(parts: TestDeps): Promise<void> {
  for (let count = 0; count < 12; count += 1) await parts.clock.advance(0);
}

const eventsOf = (parts: TestDeps, name: string) =>
  parts.log.events.filter((event) => event.event === name);

function hanging(seen: Seen, name: string): ReturnType<Steps['readTeamStop']> {
  return op('hangs')(async (task) => {
    await once(task.signal, 'abort');
    seen.calls.push(`aborted ${name}`);
    return undefined;
  });
}

function lateWorld(word: string): World {
  const world: World = worldOf(sampleState({ slots: [slotOf('w-1', 7, LATE)] }), {}, () =>
    op('late-word')(async (task) => {
      const { files } = world.parts;
      if (world.parts.signals.counts().sigint > 1) {
        await task.use(settle(files.stop.write(word)));
      }
      return { kind: 'beaten' as const, leaseUntil: '2026-12-18T11:00:00Z' };
    }),
  );
  return world;
}

async function resumed(parts: TestDeps, driven: Driven): Promise<void> {
  await driven.tick();
  parts.signals.send('SIGINT');
  parts.signals.send('SIGINT');
  await flushed(parts);
  await flushed(parts);
}

describe('loop resume stop', () => {
  it('[RSM-89] the guard keeps a resume consumed by the reader while its own read is pending', async () => {
    const parts = build({ stopKind });
    let reads = 0;
    let ticks = 0;
    const removed = Promise.withResolvers<undefined>();
    const stop = {
      ...parts.files.stop,
      read: () =>
        op('guard-read')(async () => {
          reads += 1;
          if (reads === 1) return 'resume';
          await removed.promise;
          await flushed(parts);
          return undefined;
        }),
      remove: () =>
        op('reader-remove')(async () => {
          removed.resolve(undefined);
          await Promise.resolve();
        }),
    };
    const context = {
      ...parts,
      knowledge: sampleKnowledge(),
      deps: { ...parts.deps, files: { ...parts.files, stop } },
    };
    const result = await run(
      scope(async (tasks) => {
        const watch = watchResume(context, newMemory(), tasks);
        const tick = op('unexpected-tick')(async () => {
          ticks += 1;
          return Promise.resolve(undefined);
        });
        const ended = await tasks.spawn(watch.guard(tick)).done;
        watch.close();
        return ended;
      }),
    );
    expect(ticks).toBe(0);
    expect(result).toMatchObject({
      kind: 'ok',
      value: { kind: 'ok', value: { kind: 'ok', value: { exit: 76, reason: 'resume' } } },
    });
  });

  it('[RSM-13] two signals end with 76 and name each claim; only the claim near its lease end gets a beat, and nothing is released (valid)', async () => {
    const state = sampleState({ slots: [slotOf('w-1', 7, FRESH), slotOf('w-2', 8, LATE)] });
    const { parts, driven, seen } = worldOf(state);
    await driven.tick();
    const before = parts.files.written.length;
    seen.beaten.length = 0;
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await flushed(parts);
    expect(driven.end()).toMatchObject({ exit: 76, reason: 'resume' });
    expect(driven.end()?.lines.join('\n')).toContain('the run of #7 goes on');
    expect(driven.end()?.lines.join('\n')).toContain('the run of #8 goes on');
    expect(seen.beaten).toStrictEqual(['w-2']);
    expect(new Set(seen.calls)).toStrictEqual(new Set(['beat-stopped w-1', 'beat-stopped w-2']));
    expect(parts.files.written.length - before).toBe(1);
    expect(parts.files.written.at(-1)?.slots.map((slot) => slot.phase)).toStrictEqual([
      'running',
      'running',
    ]);
    expect(eventsOf(parts, 'stop-asked')).toHaveLength(1);
    expect(eventsOf(parts, 'resume-stopped')[0]?.detail).toMatchObject({ runs: 2, cut: false });
    const text = await run(parts.files.runs.read(HOME, HOME_FILES.resume));
    const saved = text.kind === 'ok' ? parseResume(text.value ?? '') : undefined;
    expect(saved?.startId).toBe(parts.cell.get().startId);
  });

  it('[RSM-14] the word resume wakes a tick that hangs on a read, and the hanging read is aborted (valid)', async () => {
    const seen: Seen = { calls: [], beaten: [] };
    let hang = false;
    const { parts, driven } = worldOf(sampleState({ slots: [slotOf('w-1', 7, FRESH)] }), {
      readTeamStop: () => (hang ? hanging(seen, 'team') : done(undefined)),
    });
    await driven.tick();
    hang = true;
    await driven.tick();
    await driven.tick();
    expect(driven.end()).toBeUndefined();
    const askedAt = parts.clock.now();
    await run(parts.files.stop.write('resume flag\n'));
    parts.signals.wake();
    await flushed(parts);
    expect(driven.end()).toMatchObject({ exit: 76, reason: 'resume' });
    expect(parts.clock.now()).toBe(askedAt);
    expect(seen.calls).toStrictEqual(['aborted team']);
    expect(await run(parts.files.stop.read())).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[RSM-15] a beat that never answers is cut: the stop ends within 10 seconds and still names the claim with its lease end (exceptional)', async () => {
    const lost = sampleState({ slots: [slotOf('w-1', 7, LATE)] });
    let stuck = false;
    const { parts, driven } = worldOf(lost, {}, () =>
      stuck
        ? op('stuck-beat')(async () => Promise.race<never>([]))
        : done({ kind: 'beaten', leaseUntil: '2026-12-18T10:14:00Z' }),
    );
    await driven.tick();
    stuck = true;
    parts.signals.send('SIGTERM');
    parts.signals.send('SIGTERM');
    await flushed(parts);
    expect(driven.end()).toBeUndefined();
    await parts.clock.advance(RESUME_DEADLINE_MS);
    await flushed(parts);
    expect(driven.end()?.exit).toBe(76);
    expect(driven.end()?.lines.join('\n')).toContain('stays live until');
    expect(eventsOf(parts, 'resume-stop-cut')).toHaveLength(1);
  });

  it('[RSM-75] the word now that comes during a resume stop runs the stop now and leaves no resume file (valid)', async () => {
    const { parts, driven, seen } = lateWorld('now flag\n');
    await resumed(parts, driven);
    expect(driven.end()).toMatchObject({ exit: 0, reason: 'now' });
    expect(seen.calls).toContain('stopNow');
    expect(eventsOf(parts, 'resume-stopped')).toHaveLength(1);
    expect(seen.calls).toContain('applyStop');
    expect(seen.calls).toContain('endAll');
    const text = await run(parts.files.runs.read(HOME, HOME_FILES.resume));
    expect(text.kind === 'ok' ? text.value : 'failed').toBeUndefined();
  });

  it('[RSM-76] the word drain that comes during a resume stop goes to the next start, which drains (valid)', async () => {
    const { parts, driven, seen } = lateWorld('drain flag\n');
    await resumed(parts, driven);
    expect(driven.end()).toMatchObject({ exit: 76, reason: 'resume' });
    expect(driven.end()?.lines.at(-1)).toContain('The next start drains');
    expect(seen.calls).not.toContain('stopNow');
    const left = await run(parts.files.stop.read());
    expect(left.kind === 'ok' ? left.value : 'failed').toBeUndefined();
    const text = await run(parts.files.runs.read(HOME, HOME_FILES.resume));
    const saved = text.kind === 'ok' ? (text.value ?? '') : '';
    expect(parseResume(saved)?.stop).toBe('drain');
    const next = worldOf(parts.cell.get());
    await run(next.parts.files.runs.write(HOME, HOME_FILES.resume, saved));
    await next.driven.tick();
    expect(eventsOf(next.parts, 'drain-carried')).toHaveLength(1);
    expect(eventsOf(next.parts, 'stop-asked')[0]?.detail).toMatchObject({ kind: 'drain' });
  });

  it('[RSM-84] a slot whose result came during its task gets no new task when the resume stop aborts that task (invalid)', async () => {
    let watched = 0;
    const hung = {
      stopKind,
      watchSlot: () =>
        op('hangs')(async (task) => {
          watched += 1;
          await once(task.signal, 'abort');
          return { kind: 'keep' as const, memory: WATCH_MEMORY, lastActivityAt: 0 };
        }),
    };
    const parts = build(hung, sampleState({ slots: [slotOf('w-1', 7, FRESH)] }));
    const memories: LoopMemory[] = [];
    const steps: typeof parts.deps.steps = (wiring) => {
      memories.push(wiring.memory);
      return parts.steps;
    };
    const driven = drive({ ...parts, deps: { ...parts.deps, steps } });
    await driven.tick();
    const before = watched;
    expect(memories).toHaveLength(1);
    for (const memory of memories) memory.slotWakes.add('w-1');
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await flushed(parts);
    expect(driven.end()?.exit).toBe(76);
    expect(watched).toBe(before);
  });

  it('[RSM-85] a resume stop writes one stop-ended with its kind and its live claims, and a late now writes one of the kind now (valid)', async () => {
    const plain = worldOf(sampleState({ slots: [slotOf('w-1', 7, FRESH)] }));
    await resumed(plain.parts, plain.driven);
    expect(eventsOf(plain.parts, 'stop-ended').map(({ detail }) => detail)).toMatchObject([
      { kind: 'resume', reason: 'resume', exit: 76, live: 1, ms: 0 },
    ]);
    const late = lateWorld('now flag\n');
    await resumed(late.parts, late.driven);
    expect(eventsOf(late.parts, 'stop-ended').map(({ detail }) => detail)).toMatchObject([
      { kind: 'now', reason: 'now', exit: 0 },
    ]);
  });

  it('[RSM-77] a second word resume during the stop changes nothing and is removed (invalid)', async () => {
    const { parts, driven, seen } = lateWorld('resume flag\n');
    await resumed(parts, driven);
    expect(driven.end()).toMatchObject({ exit: 76, reason: 'resume' });
    expect(seen.calls).not.toContain('stopNow');
    const left = await run(parts.files.stop.read());
    expect(left.kind === 'ok' ? left.value : 'failed').toBeUndefined();
    const text = await run(parts.files.runs.read(HOME, HOME_FILES.resume));
    expect(parseResume(text.kind === 'ok' ? (text.value ?? '') : '')?.stop).toBeUndefined();
  });

  it('[RSM-16] the word now still runs the stop now, and two signals after it do not turn it into a resume (invalid)', async () => {
    const { parts, driven, seen } = worldOf(sampleState({ slots: [slotOf('w-1', 7, FRESH)] }), {
      stopNow: () => {
        seen.calls.push('stopNow');
        parts.signals.send('SIGINT');
        parts.signals.send('SIGINT');
        return done({ exit: undefined, live: [] });
      },
    });
    await driven.tick();
    await run(parts.files.stop.write('now flag\n'));
    expect(await driven.until(() => driven.end() !== undefined, 4)).toBe(true);
    expect(driven.end()).toMatchObject({ exit: 0, reason: 'now' });
    expect(seen.calls.filter((call) => call === 'stopNow' || call === 'endAll')).toStrictEqual([
      'stopNow',
      'endAll',
    ]);
    expect(eventsOf(parts, 'stop-asked')[0]?.detail).toMatchObject({ kind: 'now' });
  });

  it('[RSM-17] a state that cannot be written does not hold the stop (exceptional)', async () => {
    const { parts, driven } = worldOf(sampleState({ slots: [slotOf('w-1', 7, FRESH)] }));
    await driven.tick();
    parts.files.failNextWrite();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await flushed(parts);
    expect(driven.end()?.exit).toBe(76);
    expect(eventsOf(parts, 'resume-state-not-written')).toHaveLength(1);
  });

  it('[RSM-18] a tracker pause and the resume hold: the pause is saved, and a hold of a person signal is lifted while a team hold stays (valid)', async () => {
    const hold = { at: isoOf(SAMPLE_TIME), by: 'sigint' as const };
    const { parts, driven } = worldOf(sampleState({ slots: [slotOf('w-1', 7, FRESH)] }));
    Object.assign(parts.tracker, { pausedUntil: () => ({ core: SAMPLE_TIME + MINUTE }) });
    await driven.tick();
    await run(parts.cell.update((state) => ({ ...state, hold })));
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await flushed(parts);
    expect(driven.end()?.exit).toBe(76);
    expect(parts.files.written.at(-1)?.hold).toBeNull();
    const text = await run(parts.files.runs.read(HOME, HOME_FILES.resume));
    const saved = text.kind === 'ok' ? parseResume(text.value ?? '') : undefined;
    expect(saved?.pausedUntil).toStrictEqual({ core: SAMPLE_TIME + MINUTE });
  });

  it('[RSM-88] a resume stop aborts the pool pass and tells the room that it makes to stop, and the room stays for the next start (valid)', async () => {
    const seen: Seen = { calls: [], beaten: [] };
    const memories: LoopMemory[] = [];
    const parts = build(
      {
        stopKind,
        roomPool: () =>
          op('pool-hangs')(async (task) => {
            await task.use(hanging(seen, 'pool'));
            return { action: 'none' as const, dropped: 0 };
          }),
      },
      sampleState(),
      undefined,
      { config: sampleConfig({ roomPool: DEFAULT_ROOM_POOL }) },
    );
    const steps: typeof parts.deps.steps = (wiring) => {
      memories.push(wiring.memory);
      return parts.steps;
    };
    const driven = drive({ ...parts, deps: { ...parts.deps, steps } });
    expect(await driven.until(() => memories.some(({ pool }) => pool.task !== undefined))).toBe(
      true,
    );
    const flag = { aborted: false };
    const mark = 'octo/mbp/pool@20261224T100000Z';
    const path = '/clone/.worktrees/scratch/pool/room-20261224T100000Z';
    for (const { pool } of memories) {
      pool.entries.set(mark, { mark, since: 0, flag, path, status: 'busy', note: undefined });
    }
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await flushed(parts);
    expect(driven.end()).toMatchObject({ exit: 76, reason: 'resume' });
    expect(seen.calls).toStrictEqual(['aborted pool']);
    expect(flag.aborted).toBe(true);
    expect(memories[0]?.pool.entries.has(mark)).toBe(true);
    expect(parts.git.calls.map((call) => call.method)).not.toContain('removeWorktree');
  });
});

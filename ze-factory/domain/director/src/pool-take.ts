import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { MAIN_REF, takePoolRoom } from '@better-effect/zf-worktrees';
import type { PoolNote, PoolTaken, TakeRoom, TakeRoomAsk } from '@better-effect/zf-worktrees';
import { say } from './ahead-pass.ts';
import { dropRoom, makeRoomForAsk } from './pool-pass.ts';
import type { PoolPorts, PoolTakePorts } from './pool-pass.ts';
import { isRead, noteAsk } from './pool-state.ts';
import type { PoolEntry, PoolMemory } from './pool-state.ts';

interface Picked {
  readonly entry: PoolEntry;
  readonly note: PoolNote;
}

function pick(
  memory: PoolMemory,
  main: string | undefined,
  keepsSeed: boolean,
): Picked | undefined {
  const usable = [...memory.entries.values()].flatMap((entry) =>
    entry.status === 'ready' && entry.note !== undefined && entry.forAsk !== true
      ? [{ entry, note: entry.note }]
      : [],
  );
  const unread = usable.filter(({ entry }) => !isRead(entry));
  if (keepsSeed && (usable.length < 2 || unread.length === 0)) return undefined;
  const newest = (unread.length > 0 ? unread : usable).toSorted(
    (left, right) => right.entry.since - left.entry.since,
  );
  const best = newest.find(({ note }) => note.sha === main) ?? newest[0];
  if (best !== undefined) best.entry.status = 'busy';
  return best;
}

function settledTake(
  ports: PoolTakePorts,
  memory: PoolMemory,
  input: {
    readonly picked: Picked;
    readonly taken: PoolTaken;
    readonly ask: TakeRoomAsk;
    readonly started: number;
  },
): Op<PoolNote | undefined, StateError> {
  const { picked, taken, ask, started } = input;
  const { entry, note } = picked;
  return op<{ errors: StateError }>('pool-settled-take')(async (ctx) => {
    if (taken.kind === 'taken') {
      memory.entries.delete(entry.mark);
      const now = ports.now();
      say(ports, 'pool-taken', {
        run: ask.runId,
        path: ask.add.path,
        sha: note.sha,
        ageMs: now - entry.since,
        ...(entry.forAsk === true ? { forAsk: 1 } : {}),
        ms: now - started,
        rooms: memory.entries.size,
      });
      return note;
    }
    say(ports, 'pool-take-refused', { run: ask.runId, path: entry.path, why: taken.why });
    if (taken.kind === 'returned') {
      entry.status = 'ready';
      return undefined;
    }
    entry.path = taken.path;
    await ctx.use(dropRoom(ports, memory, { entry, why: 'a claim refused it' }));
    return undefined;
  });
}

function clonedFor(
  makes: PoolPorts | undefined,
  memory: PoolMemory,
  main: string | undefined,
): Op<Picked | undefined, StateError> {
  return op<{ errors: StateError }>('pool-cloned-for-ask')(async (ctx) => {
    if (makes === undefined || main === undefined) return undefined;
    const entry = await ctx.use(makeRoomForAsk(makes, memory, main));
    if (entry?.note === undefined) return undefined;
    entry.status = 'busy';
    return { entry, note: entry.note };
  });
}

export function takeRoomFor(ports: PoolTakePorts, memory: PoolMemory, makes?: PoolPorts): TakeRoom {
  const { git, lock, files, instance, built } = ports;
  return (ask) =>
    op<{ errors: StateError }>('pool-take-room')(async (ctx) => {
      noteAsk(memory, ports.now());
      const read = await ctx.use(attemptGit(git.revParse(MAIN_REF)));
      const main = read.ok ? read.value : undefined;
      const picked =
        pick(memory, main, makes !== undefined) ?? (await ctx.use(clonedFor(makes, memory, main)));
      if (picked === undefined) {
        say(ports, 'pool-empty', { run: ask.runId, rooms: memory.entries.size });
        return undefined;
      }
      const { entry, note } = picked;
      const { path, mark } = entry;
      const started = ports.now();
      try {
        const taken = await ctx.use(
          takePoolRoom({ git, lock, files }, { ...ask, path, mark, note, instance, built }),
        );
        return await ctx.use(settledTake(ports, memory, { picked, taken, ask, started }));
      } finally {
        if (entry.status === 'busy') entry.status = 'broken';
        entry.forAsk = false;
      }
    });
}

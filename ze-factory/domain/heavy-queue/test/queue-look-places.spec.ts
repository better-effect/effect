import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run, scope } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import type { HeavyLanes } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import type { QueuePlace } from '../src/queue-places.ts';
import { heavyQueue } from '../src/queue.ts';
import type { HeavyRequest } from '../src/queue-state.ts';

const KEEP_MS = 60_000;
const POLL_MS = 500;
const JOB_MS = 5000;
const BETWEEN_LOOKS_MS = 50;
const NEVER = (): boolean => false;
const ALL = (): boolean => true;

function asked(slot: string, more: Partial<HeavyRequest> = {}): HeavyRequest {
  return { kind: 'request', slot, issue: 7, label: 'spec', follows: true, ...more };
}

function rigOf(
  clock: FakeClock,
  input: {
    readonly shortLanes?: HeavyLanes;
    readonly shortWidth?: number;
    readonly prepareLanes?: HeavyLanes;
    readonly prepareWidth?: number;
  } = {},
) {
  const log = fakeLog();
  const queue = heavyQueue(
    {
      clock,
      log,
      lanes: memoryLanes(1),
      shortLanes: input.shortLanes ?? memoryLanes(1),
      prepareLanes: input.prepareLanes ?? memoryLanes(1),
      pid: 1,
      home: '/h',
    },
    {
      width: 1,
      shortWidth: input.shortWidth ?? 1,
      prepareWidth: input.prepareWidth ?? 1,
      slowWaitMs: 1e9,
      pollMs: POLL_MS,
      beatMs: 1e9,
      keepPlacesMs: KEEP_MS,
      sharedLook: true,
      upkeepLane: 'prepare',
    },
  );
  const jobOf = (request: HeavyRequest) =>
    queue.run(
      request,
      NEVER,
      op('work')(async (ctx) => {
        await clock.sleep(JOB_MS, { signal: ctx.signal });
      }),
    );
  const ask = async (request: HeavyRequest): Promise<unknown> => run(jobOf(request));
  const pass = async (ms: number): Promise<void> => {
    for (let gone = 0; gone < ms; gone += POLL_MS) await clock.advance(POLL_MS);
  };
  const started = (): readonly (string | undefined)[] =>
    log.events.filter(({ event }) => event === 'heavy-started').map(({ slot }) => slot);
  return { queue, jobOf, ask, pass, started };
}

async function stopWith(
  clock: FakeClock,
  requests: readonly HeavyRequest[],
  isLost: (kind: HeavyRequest['kind']) => boolean = ALL,
): Promise<{
  readonly places: readonly QueuePlace[];
  readonly started: readonly (string | undefined)[];
}> {
  const { queue, jobOf, pass, started } = rigOf(clock);
  const saved: QueuePlace[] = [];
  await run(
    scope<undefined, never, object>(async (tasks) => {
      const jobs = requests.map((request) => tasks.spawn(jobOf(request)));
      await pass(3 * POLL_MS);
      saved.push(...(queue.places?.(isLost) ?? []));
      for (const job of jobs) job.abort('stop resume');
      await Promise.all(jobs.map(async (job) => job.done));
      await pass(2 * JOB_MS);
      return undefined;
    }),
  );
  expect(queue.places?.(ALL)).toStrictEqual([]);
  return { places: saved, started: started() };
}

describe('kept places with the shared look: unit tests generated from this BDD description: Given a queue with sharedLook and keepPlacesMs, When a stop reads the places and aborts the jobs, Then each running and waiting job is saved in its order and no job starts after the stop (HQL-20); When the next queue gets the places, Then the one look starts the restored jobs first, an upkeep job in its prepare lane too (HQL-21), a place that is too old gives the order of the arrivals (HQL-22), and a restored job that came last still asks first for the one lane that another runner gives back (HQL-23); When prepare jobs run at the stop, Then the one with the mark endsWithRunner keeps its place (HQL-24) and the one with no mark, which goes on detached, has none (HQL-25); When one prepare lane comes free, Then the job that is owed it asks first, also behind an upkeep job that came first (HQL-26)', () => {
  it('[HQL-20] a stop saves the running job and each job that shares the look, and aborting the job with the timer starts no other one (exceptional)', async () => {
    const clock = fakeClock({ now: 0 });
    const { places, started } = await stopWith(
      clock,
      ['a', 'b', 'c'].map((slot) => asked(slot)),
    );
    expect(places.map(({ slot, leftAt }) => [slot, leftAt])).toStrictEqual([
      ['a', 3 * POLL_MS],
      ['b', 3 * POLL_MS],
      ['c', 3 * POLL_MS],
    ]);
    expect(started).toStrictEqual(['a']);
  });

  it('[HQL-21] the look of the next queue starts the restored jobs in their old order before a new one, and restored upkeep before new upkeep (valid)', async () => {
    const clock = fakeClock({ now: 0 });
    const upkeep = (slot: string): HeavyRequest => asked(slot, { kind: 'upkeep' });
    const { places } = await stopWith(clock, [
      asked('a'),
      asked('b'),
      upkeep('up-a'),
      upkeep('up-b'),
    ]);
    const { queue, ask, pass, started } = rigOf(clock);
    expect(queue.restore?.(places)).toBe(4);
    const jobs = [ask(asked('busy')), ask(upkeep('up-busy'))];
    await pass(POLL_MS);
    jobs.push(
      ...[
        asked('new'),
        upkeep('up-new'),
        upkeep('up-b'),
        asked('b'),
        upkeep('up-a'),
        asked('a'),
      ].map(ask),
    );
    await pass(6 * JOB_MS);
    await Promise.all(jobs);
    const isUpkeep = (slot: string | undefined): boolean => slot?.startsWith('up-') === true;
    expect(started().filter((slot) => !isUpkeep(slot))).toStrictEqual(['busy', 'a', 'b', 'new']);
    expect(started().filter(isUpkeep)).toStrictEqual(['up-busy', 'up-a', 'up-b', 'up-new']);
  });

  it('[HQL-22] places that are too old are not restored, and the look starts each job in the order of the arrivals (invalid)', async () => {
    const clock = fakeClock({ now: 0 });
    const { places } = await stopWith(clock, [asked('a'), asked('b')]);
    await clock.advance(KEEP_MS);
    const { queue, ask, pass, started } = rigOf(clock);
    expect(queue.restore?.(places)).toBe(0);
    const jobs = [ask(asked('busy'))];
    await pass(POLL_MS);
    jobs.push(ask(asked('new')), ask(asked('b')), ask(asked('a')));
    await pass(5 * JOB_MS);
    await Promise.all(jobs);
    expect(started()).toStrictEqual(['busy', 'new', 'b', 'a']);
  });

  it('[HQL-23] when another runner gives back one of two lanes, the restored job gets it and not the job that came first (exceptional)', async () => {
    const clock = fakeClock({ now: 0 });
    const { places } = await stopWith(clock, [asked('a')]);
    const shortLanes = memoryLanes(2);
    const holder = {
      pid: 2,
      home: '/o',
      kind: 'gate',
      slot: 'o',
      issue: 1,
      label: 'o',
      since: 0,
    } as const;
    const foreign = [await run(shortLanes.take(holder)), await run(shortLanes.take(holder))];
    const { queue, ask, pass, started } = rigOf(clock, { shortLanes, shortWidth: 2 });
    queue.restore?.(places);
    const jobs = [ask(asked('new')), ask(asked('a'))];
    await pass(2 * POLL_MS);
    await clock.advance(BETWEEN_LOOKS_MS);
    expect(started()).toStrictEqual([]);
    const [first, second] = foreign.map((each) => (each.kind === 'ok' ? each.value : undefined));
    if (first !== undefined) await run(first.release());
    await pass(2 * POLL_MS);
    expect(started()).toStrictEqual(['a']);
    if (second !== undefined) await run(second.release());
    await pass(2 * JOB_MS);
    await Promise.all(jobs);
    expect(started()).toStrictEqual(['a', 'new']);
  });

  it('[HQL-24] a running prepare step that ends with the runner keeps its place before the waiting ones, and the next look starts them before new upkeep in the prepare lane (valid)', async () => {
    const clock = fakeClock({ now: 0 });
    const step = (slot: string): HeavyRequest =>
      asked(slot, { kind: 'prepare', endsWithRunner: true });
    const upkeep = asked('up', { kind: 'upkeep', follows: false });
    const { places, started: before } = await stopWith(
      clock,
      [step('a'), step('b'), upkeep],
      (kind) => kind !== 'prepare',
    );
    expect(before).toStrictEqual(['a']);
    expect(places.map(({ slot, kind }) => [slot, kind])).toStrictEqual([
      ['a', 'prepare'],
      ['b', 'prepare'],
      ['up', 'upkeep'],
    ]);
    const { queue, ask, pass, started } = rigOf(clock);
    expect(queue.restore?.(places)).toBe(3);
    const jobs = [ask(step('busy'))];
    await pass(POLL_MS);
    const newer = asked('new', { kind: 'upkeep', follows: false });
    jobs.push(...[newer, upkeep, step('b'), step('a')].map(ask));
    await pass(6 * JOB_MS);
    await Promise.all(jobs);
    expect(started()).toStrictEqual(['busy', 'a', 'b', 'up', 'new']);
  });

  it('[HQL-25] a running prepare step with no mark goes on detached and has no place, and a running upkeep job in the prepare lane has one (invalid)', async () => {
    const isLost = (kind: HeavyRequest['kind']): boolean => kind !== 'prepare';
    const slotsAfter = async (first: HeavyRequest): Promise<readonly string[]> => {
      const { places, started } = await stopWith(
        fakeClock({ now: 0 }),
        [first, asked('b', { kind: 'prepare' })],
        isLost,
      );
      expect(started).toStrictEqual(['a']);
      return places.map(({ slot }) => slot);
    };
    expect(await slotsAfter(asked('a', { kind: 'prepare' }))).toStrictEqual(['b']);
    expect(await slotsAfter(asked('a', { kind: 'upkeep' }))).toStrictEqual(['a', 'b']);
  });

  it('[HQL-26] the one prepare lane that another runner gives back goes to the prepare step that is owed it and not to the upkeep job that came first (exceptional)', async () => {
    const clock = fakeClock({ now: 0 });
    const prepareLanes = memoryLanes(2);
    const holder = {
      pid: 2,
      home: '/o',
      kind: 'prepare',
      slot: 'o',
      issue: 1,
      label: 'o',
      since: 0,
    } as const;
    const foreign = [await run(prepareLanes.take(holder)), await run(prepareLanes.take(holder))];
    const { ask, pass, started } = rigOf(clock, { prepareLanes, prepareWidth: 2 });
    const jobs = [
      ask(asked('up', { kind: 'upkeep', follows: false })),
      ask(asked('step', { kind: 'prepare', endsWithRunner: true })),
    ];
    await pass(2 * POLL_MS);
    await clock.advance(BETWEEN_LOOKS_MS);
    expect(started()).toStrictEqual([]);
    const [first, second] = foreign.map((each) => (each.kind === 'ok' ? each.value : undefined));
    if (first !== undefined) await run(first.release());
    await pass(2 * POLL_MS);
    expect(started()).toStrictEqual(['step']);
    if (second !== undefined) await run(second.release());
    await pass(2 * JOB_MS);
    await Promise.all(jobs);
    expect(started()).toStrictEqual(['step', 'up']);
  });
});

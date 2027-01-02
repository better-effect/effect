import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { HeavyQueue, HeavyRequest } from '@better-effect/zf-heavy-queue';
import { DEFAULT_HEAVY_QUEUE, HOME_FILES, TICK_MS } from '@better-effect/zf-model';
import type { DirectorState } from '@better-effect/zf-model';
import type { HeavyJobs, HeavyKind } from '@better-effect/zf-ports';
import { sampleConfig, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { parseResume } from '../src/resume-file.ts';
import { stopKind } from '../src/stop-policy.ts';
import type { TestDeps } from './support/context.ts';
import { build, drive, WATCH_MEMORY } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { fakeHeavyJobs } from './support/heavy-jobs.ts';

const HOME = '/home/octo/.better-effect/agent-director';
const SLOTS = ['w-1', 'w-2', 'w-3'] as const;
const JOB_MS = 2 * TICK_MS;

function stateOf(): DirectorState {
  return sampleState({
    slots: SLOTS.map((slot, at) =>
      sampleSlot({
        slot,
        agentId: `octo/mbp/${slot}`,
        phase: 'running',
        run: sampleRun({ issue: at + 1, runId: `octo/mbp/${slot}@20261218T100000Z` }),
      }),
    ),
  });
}

function askOf(slot: string, issue: number, kind: HeavyKind): HeavyRequest {
  return { kind, slot, issue, label: 'spec', follows: true };
}

interface World {
  readonly parts: TestDeps;
  readonly driven: Driven;
  readonly queue: () => HeavyQueue;
}

function worldOf(input: {
  readonly state: DirectorState;
  readonly keep: number | undefined;
  readonly kind?: HeavyKind;
  readonly jobs?: HeavyJobs;
  readonly sharedLook?: boolean;
  readonly upkeepLane?: 'prepare';
}): World {
  const { state, keep, kind, jobs, sharedLook = false, upkeepLane } = input;
  const queues: HeavyQueue[] = [];
  const queue = (): HeavyQueue => {
    const [found] = queues;
    return found ?? panic(new TypeError('the loop made no queue yet'));
  };
  const plain = sampleConfig({ detachedJobs: { enabled: jobs !== undefined } });
  const heavyQueue = {
    ...DEFAULT_HEAVY_QUEUE,
    sharedLook,
    ...(upkeepLane === undefined ? {} : { upkeepLane, prepareWidth: 1 }),
    ...(keep === undefined ? {} : { keepPlacesMinutes: keep }),
  };
  const never = op('never-ends')(async (task) => {
    await parts.clock.sleep(Infinity, { signal: task.signal });
  });
  const parts = build(
    {
      stopKind,
      watchSlot: ({ slot }) =>
        op('asks-a-spec')(async (task) => {
          const at = SLOTS.findIndex((each) => each === slot);
          if (kind !== undefined) {
            await task.use(queue().run(askOf(slot, at + 1, kind), () => false, never));
          }
          return { kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 };
        }),
    },
    state,
    undefined,
    { config: { ...plain, heavyQueue } },
  );
  const steps: typeof parts.deps.steps = (wiring) => {
    queues.push(wiring.heavy);
    return parts.steps;
  };
  const deps = { ...parts.deps, steps, ...(jobs === undefined ? {} : { jobs }) };
  return { parts, driven: drive({ ...parts, deps }), queue };
}

async function flushed({ clock }: TestDeps): Promise<void> {
  for (let count = 0; count < 24; count += 1) await clock.advance(0);
}

async function stopped(input: {
  readonly keep: number | undefined;
  readonly kind?: HeavyKind;
  readonly jobs?: HeavyJobs;
  readonly sharedLook?: boolean;
  readonly upkeepLane?: 'prepare';
}): Promise<{ readonly world: World; readonly text: string }> {
  const world = worldOf({ state: stateOf(), kind: 'request', ...input });
  const { parts, driven } = world;
  await driven.tick();
  await driven.tick();
  parts.signals.send('SIGINT');
  parts.signals.send('SIGINT');
  await flushed(parts);
  expect(driven.end()?.exit).toBe(76);
  const read = await run(parts.files.runs.read(HOME, HOME_FILES.resume));
  return { world, text: read.kind === 'ok' ? (read.value ?? '') : '' };
}

async function orderAfter(
  keep: number | undefined,
  sharedLook = false,
): Promise<{
  readonly started: readonly (string | undefined)[];
  readonly resumed: unknown;
}> {
  const { world, text } = await stopped({ keep, sharedLook });
  const next = worldOf({ state: world.parts.cell.get(), keep, sharedLook });
  await run(next.parts.files.runs.write(HOME, HOME_FILES.resume, text));
  await next.driven.tick();
  const work = op('spec-runs')(async () => {
    await next.parts.clock.sleep(JOB_MS);
  });
  const ask = async (slot: string, issue: number): Promise<unknown> =>
    run(next.queue().run(askOf(slot, issue, 'request'), () => false, work));
  const jobs = [ask('busy', 8)];
  await flushed(next.parts);
  jobs.push(ask('new', 9), ask('w-3', 3), ask('w-2', 2), ask('w-1', 1));
  for (let count = 0; count < 16; count += 1) await next.driven.tick();
  await Promise.all(jobs);
  const { events } = next.parts.log;
  return {
    started: events.filter(({ event }) => event === 'heavy-started').map(({ slot }) => slot),
    resumed: events.find(({ event }) => event === 'resume-started')?.detail,
  };
}

describe('the queue over a resume stop: unit tests generated from this BDD description: Given a runner with one job that runs and two that wait, When a resume stop aborts them, Then the resume file holds the running job and then the waiting ones (RSM-100), and no running gate that goes on detached (RSM-101); When the next start gets the same requests after a new one, Then they start first and in their old order (RSM-102), and with no key the order of the arrivals stays (RSM-103); When sharedLook is on, Then both hold too (RSM-104); When an upkeep job runs in the prepare lane at the stop, Then it keeps its place and a detached prepare has none (RSM-105)', () => {
  it('[RSM-100] the places are read before the jobs are aborted: the running job first, then the waiting ones (valid)', async () => {
    const { world, text } = await stopped({ keep: 30 });
    const saved = parseResume(text)?.queue ?? [];
    expect(saved.map(({ slot, issue, kind }) => [slot, issue, kind])).toStrictEqual([
      ['w-1', 1, 'request'],
      ['w-2', 2, 'request'],
      ['w-3', 3, 'request'],
    ]);
    expect(saved.every(({ leftAt }) => leftAt === world.parts.clock.now())).toBe(true);
  });

  it('[RSM-101] a gate that runs detached keeps no place, and a request that runs keeps one (invalid)', async () => {
    const slotsOf = async (kind: HeavyKind): Promise<readonly string[]> => {
      const { text } = await stopped({ keep: 30, kind, jobs: fakeHeavyJobs() });
      return (parseResume(text)?.queue ?? []).map(({ slot }) => slot);
    };
    expect(await slotsOf('gate')).toStrictEqual(['w-2', 'w-3']);
    expect(await slotsOf('request')).toStrictEqual(['w-1', 'w-2', 'w-3']);
  });

  it('[RSM-102] the next start gives the requests their old places before a request that came first (valid)', async () => {
    const { started, resumed } = await orderAfter(30);
    expect(started).toStrictEqual(['busy', 'w-1', 'w-2', 'w-3', 'new']);
    expect(resumed).toMatchObject({ queued: 3, kept: 3 });
  });

  it('[RSM-103] with no key the next start keeps the order of the arrivals (exceptional)', async () => {
    const { started, resumed } = await orderAfter(undefined);
    expect(started).toStrictEqual(['busy', 'new', 'w-3', 'w-2', 'w-1']);
    expect(resumed).toMatchObject({ queued: 3, kept: 0 });
  });

  it('[RSM-104] with sharedLook the stop saves the same places and the next start gives them back, and with no key it keeps the order of the arrivals (valid, invalid)', async () => {
    const { text } = await stopped({ keep: 30, sharedLook: true });
    expect((parseResume(text)?.queue ?? []).map(({ slot }) => slot)).toStrictEqual([...SLOTS]);
    const kept = await orderAfter(30, true);
    expect(kept.started).toStrictEqual(['busy', 'w-1', 'w-2', 'w-3', 'new']);
    expect(kept.resumed).toMatchObject({ queued: 3, kept: 3 });
    const plain = await orderAfter(undefined, true);
    expect(plain.started).toStrictEqual(['busy', 'new', 'w-3', 'w-2', 'w-1']);
  });

  it('[RSM-105] with detached jobs an upkeep job that runs on the plain exec keeps its place, also in the prepare lane, and a prepare that goes on detached has none (valid, invalid)', async () => {
    const slotsOf = async (kind: HeavyKind): Promise<readonly string[]> => {
      const { text } = await stopped({
        keep: 30,
        kind,
        jobs: fakeHeavyJobs(),
        sharedLook: true,
        upkeepLane: 'prepare',
      });
      return (parseResume(text)?.queue ?? []).map(({ slot }) => slot);
    };
    expect(await slotsOf('upkeep')).toStrictEqual(['w-1', 'w-2', 'w-3']);
    expect(await slotsOf('prepare')).toStrictEqual(['w-2', 'w-3']);
  });
});

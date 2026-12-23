import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_TUNING } from '@better-effect/zf-model';
import { fakeFiles, fakeLog, sampleState } from '@better-effect/zf-testkit';
import { stateCell, holdsOf } from '@better-effect/zf-state';
import { GB } from '../src/housekeeping.ts';
import { housekeepingStepOf } from '../src/housekeeping-steps.ts';
import type { HousekeepingMemory, HousekeepingPorts } from '../src/housekeeping-steps.ts';
import { NO_CLEANUP } from '../src/worktree-cleanup.ts';
import { diskHoldOf } from '../src/wiring-housekeeping.ts';
import { done } from './support/quiet-steps.ts';

const MINUTE = 60_000;

interface Probe {
  readonly ports: HousekeepingPorts;
  readonly log: ReturnType<typeof fakeLog>;
  readonly held: string[];
  readonly full: string[];
}

function probeOf(free: number | undefined, over: Partial<HousekeepingPorts> = {}): Probe {
  const log = fakeLog();
  const held: string[] = [];
  const full: string[] = [];
  const ports: HousekeepingPorts = {
    log,
    now: () => 0,
    runFolders: () => {
      full.push('run-folders');
      return done(0);
    },
    cleanup: () => {
      full.push('cleanup');
      return done(NO_CLEANUP);
    },
    branches: () => {
      full.push('branches');
      return done({ all: 1, merged: 1 });
    },
    freeBytes: () => done(free),
    minFreeGb: 20,
    daily: () => done(undefined),
    holdDiskLow: (evidence) => {
      held.push(evidence);
      return done(undefined);
    },
    ...over,
  };
  return { ports, log, held, full };
}

describe('disk guard: unit tests generated from this BDD description: Given a housekeeping pass that reads the free bytes of the main clone, When the free space is under disk.minFreeGb, over it, or unknown, Then the runner hold disk-low starts with the free and needed gigabytes as evidence and the run folder and prune steps run at once, a space over the limit or an unknown space changes nothing, a hold that exists is not started twice, and a hold that cannot be written is logged while the other steps still run', () => {
  it('[ADHK-20] free space under the limit starts the hold with the numbers and runs the clean steps in a light pass (valid)', async () => {
    const probe = probeOf(5 * GB + 7);
    const step = housekeepingStepOf(probe.ports, { fullAt: 0 });
    const result = await run(step({ now: 10 * MINUTE }));
    expect(probe.held).toStrictEqual(['5 GB free, need 20']);
    expect(probe.full).toStrictEqual(['cleanup', 'run-folders', 'branches']);
    expect(result.kind === 'ok' ? [result.value.diskLow, result.value.full] : []).toStrictEqual([
      true,
      true,
    ]);
  });

  it('[ADHK-21] free space over the limit starts no hold and the light pass runs only the bounded worktree cleanup (valid)', async () => {
    const probe = probeOf(21 * GB);
    const step = housekeepingStepOf(probe.ports, { fullAt: 0 });
    const result = await run(step({ now: 10 * MINUTE }));
    expect(probe.held).toStrictEqual([]);
    expect(probe.full).toStrictEqual(['cleanup']);
    expect(result.kind === 'ok' ? result.value.diskLow : undefined).toBe(false);
  });

  it('[ADHK-22] an unknown free space changes nothing (invalid)', async () => {
    const probe = probeOf(undefined);
    const step = housekeepingStepOf(probe.ports, { fullAt: 0 });
    const result = await run(step({ now: 10 * MINUTE }));
    expect(probe.held).toStrictEqual([]);
    expect(probe.full).toStrictEqual(['cleanup']);
    expect(result.kind === 'ok' ? result.value.freeGb : 'x').toBeUndefined();
  });

  it('[ADHK-23] a hold that exists is not started a second time and the evidence stays (exceptional)', async () => {
    const files = fakeFiles();
    const cell = stateCell(files.state, sampleState());
    const log = fakeLog();
    const input = {
      cell,
      breakers: DEFAULT_TUNING.breakers,
      now: () => 1_000_000,
      log,
    };
    await run(diskHoldOf(input, '5 GB free, need 20'));
    await run(diskHoldOf({ ...input, now: () => 2_000_000 }, '4 GB free, need 20'));
    const holds = holdsOf(cell.get());
    expect(holds.map((record) => [record.scope, record.cause, record.attempt])).toStrictEqual([
      ['runner', 'disk-low', 1],
    ]);
    expect(holds[0]?.evidence).toBe('5 GB free, need 20');
    expect(log.events).toHaveLength(1);
    expect(files.written).toHaveLength(1);
  });

  it('[ADHK-24] a hold that cannot be written is logged as a failed step and the clean steps still run (exceptional)', async () => {
    const probe = probeOf(3 * GB, {
      holdDiskLow: () => async () =>
        Promise.resolve({ kind: 'defect' as const, defect: new Error('state unwritable') }),
    });
    const step = housekeepingStepOf(probe.ports, { fullAt: 0 });
    const result = await run(step({ now: 10 * MINUTE }));
    expect(result.kind === 'ok' ? result.value.failed : undefined).toStrictEqual(['disk-hold']);
    expect(probe.full).toStrictEqual(['cleanup', 'run-folders', 'branches']);
  });

  it('[ADHK-25] a light pass that found the disk low does not move the time of the next hourly pass (valid)', async () => {
    const probe = probeOf(3 * GB);
    const memory: HousekeepingMemory = { fullAt: 0 };
    const step = housekeepingStepOf(probe.ports, memory);
    await run(step({ now: 10 * MINUTE }));
    expect(memory.fullAt).toBe(0);
    await run(step({ now: 60 * MINUTE }));
    expect(memory.fullAt).toBe(60 * MINUTE);
  });
});

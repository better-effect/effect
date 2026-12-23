import { describe, expect, it } from '@rstest/core';
import { fakeClock, panic, run } from '@better-effect/kernel';
import { DEFAULT_TUNING, serialLock } from '@better-effect/zf-model';
import type { HoldRecord } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import {
  fakeFiles,
  fakeLog,
  fakeTracker,
  sampleKnowledge,
  sampleState,
} from '@better-effect/zf-testkit';
import { GB } from '../src/housekeeping.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import type { ProbeResult } from '../src/steps.ts';
import { probeHoldOf } from '../src/wiring-holds.ts';
import { diskHoldOf, runnerHoldOf } from '../src/wiring-housekeeping.ts';
import { testDeps, testHeavy } from './support/context.ts';

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);

function contextOf(over: { readonly free?: number | undefined; readonly login?: string }): {
  readonly c: WiringContext;
  readonly input: {
    readonly cell: WiringContext['cell'];
    readonly log: ReturnType<typeof fakeLog>;
  };
} {
  const state = sampleState();
  const base = testDeps({ state });
  const log = fakeLog();
  const files = fakeFiles({ state, freeBytes: Object.hasOwn(over, 'free') ? over.free : 50 * GB });
  const tracker = fakeTracker(
    { repository: state.repository, login: over.login ?? state.login },
    fakeClock({ now: NOW, sleep: 'virtual' }),
  );
  const c: WiringContext = {
    plan: base.plan,
    deps: { ...base.deps, files, log },
    core: base.core,
    tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  return { c, input: { cell: base.cell, log } };
}

async function holdFor(
  parts: ReturnType<typeof contextOf>,
  cause: 'disk-low' | 'credentials',
): Promise<HoldRecord> {
  const hold = { ...parts.input, breakers: DEFAULT_TUNING.breakers, now: () => NOW };
  await run(
    cause === 'disk-low'
      ? diskHoldOf(hold, '1 GB free, need 20')
      : runnerHoldOf(hold, 'credentials', 'login changed'),
  );
  const [record] = holdsOf(parts.c.cell.get()).filter((each) => each.cause === cause);
  if (record === undefined) return panic(new Error('the hold did not start'));
  return record;
}

async function probed(c: WiringContext, record: HoldRecord): Promise<ProbeResult> {
  const result = await run(probeHoldOf(c)({ record, now: NOW }));
  if (result.kind !== 'ok') return panic(new Error(`the probe ended ${result.kind}`));
  return result.value;
}

describe('hold lift by the wiring probe: unit tests generated from this BDD description: Given the disk-low and the credentials holds that the housekeeping and the daily checks start, When the wiring probe of the loop runs for each of them, Then the free space of the main clone at the limit or above lifts disk-low, less space or an unreadable space keeps it (ADWH-01), a token whose login is the login of the state lifts credentials and a changed login keeps it (ADWH-02), and a hold that is started twice stays one record while a cause with no probe only waits (ADWH-03)', () => {
  it('[ADWH-01] the disk-low hold passes at 20 GB and above and fails below it or when the space is unknown (valid, invalid, exceptional)', async () => {
    const plenty = contextOf({ free: 50 * GB });
    expect(await probed(plenty.c, await holdFor(plenty, 'disk-low'))).toStrictEqual({
      kind: 'passed',
    });
    const edge = contextOf({ free: 20 * GB });
    expect((await probed(edge.c, await holdFor(edge, 'disk-low'))).kind).toBe('passed');
    const low = contextOf({ free: 20 * GB - 1 });
    expect((await probed(low.c, await holdFor(low, 'disk-low'))).kind).toBe('failed');
    const unknown = contextOf({ free: undefined });
    expect((await probed(unknown.c, await holdFor(unknown, 'disk-low'))).kind).toBe('failed');
  });

  it('[ADWH-02] the credentials hold passes when the login of the token is the login of the state and fails when it differs (valid, invalid)', async () => {
    const same = contextOf({});
    expect(await probed(same.c, await holdFor(same, 'credentials'))).toStrictEqual({
      kind: 'passed',
    });
    const changed = contextOf({ login: 'someone-else' });
    const result = await probed(changed.c, await holdFor(changed, 'credentials'));
    expect(result).toStrictEqual({ kind: 'failed', evidence: 'the login of the token changed' });
  });

  it('[ADWH-03] a hold started twice stays one record and a probe of an unknown cause waits and does not lift (exceptional)', async () => {
    const parts = contextOf({});
    await holdFor(parts, 'disk-low');
    await holdFor(parts, 'disk-low');
    expect(holdsOf(parts.c.cell.get()).filter((each) => each.cause === 'disk-low')).toHaveLength(1);
    const [record] = holdsOf(parts.c.cell.get());
    if (record === undefined) return panic(new Error('no record'));
    const unknown = { ...record, cause: 'start-screen' as const };
    expect((await probed(parts.c, unknown)).kind).toBe('later');
  });
});

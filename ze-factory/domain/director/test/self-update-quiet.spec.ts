import { describe, expect, it } from '@rstest/core';
import { sampleConfig, samplePlan, sampleState } from '@better-effect/zf-testkit';
import type { BaseStand } from '@better-effect/zf-worktrees';
import type { DirectorConfig } from '@better-effect/zf-model';
import { selfUpdateSignal } from '../src/self-update.ts';
import { stopKind } from '../src/stop-policy.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import { drive, TEXTS } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';

const TICKS_A_MINUTE = 4;
const CODE = 'ze-factory/domain/director/src/loop.ts';
const DOCS = 'agent-director/docs/state.md';
const shaOf = (at: number): string => String(at).repeat(40);

type Base = Partial<DirectorConfig['base']>;
const QUIET: Base = { selfUpdateQuietMinutes: 25, selfUpdateMaxWaitMinutes: 60 };

interface World {
  at: number;
  readonly parts: TestDeps;
  readonly driven: Driven;
}

function worldOf(base: Base, changed: string = CODE): World {
  const config = sampleConfig();
  const plan = samplePlan({ config: { ...config, base: { ...config.base, ...base } } });
  const ref = { at: 1 };
  const standOf = (): BaseStand => ({
    mainSha: shaOf(0),
    dirty: [],
    newerSelf: true,
    behind: true,
    pendingSelf: true,
    changed: [CODE],
    newer: { sha: shaOf(ref.at), paths: [CODE] },
  });
  const parts: TestDeps = testDeps({
    steps: {
      ...quietSteps(),
      stopKind,
      standOnBase: () => done(standOf()),
      checkNewCode: () => done({ sha: shaOf(ref.at), problems: [] }),
      selfUpdateDue: () => done(selfUpdateSignal(plan, parts.cell.get())),
    },
    texts: TEXTS,
    git: { changed: [changed] },
    plan,
    state: sampleState(),
  });
  return Object.assign(ref, { parts, driven: drive(parts) });
}

async function endedAfter(world: World, merges: readonly number[]): Promise<number> {
  for (let minute = 0; minute < 120; minute += 1) {
    if (merges.includes(minute)) world.at += 1;
    if (await world.driven.until(() => world.driven.end() !== undefined, TICKS_A_MINUTE)) {
      return minute;
    }
  }
  return Number.POSITIVE_INFINITY;
}

const later = (world: World): number =>
  world.parts.log.events.filter((each) => each.event === 'self-update-waits-on').length;

describe('the quiet time of a self update: unit tests generated from this BDD description: Given a main branch with newer runner code, When base.selfUpdateQuietMinutes is set, Then the restart waits until no watched path changed for that time and at most base.selfUpdateMaxWaitMinutes after the first change; When the key is absent, Then the restart comes after base.selfUpdateWaitMinutes as before', () => {
  it('[ADSQ-01] one change restarts after the quiet time (valid)', async () => {
    const minute = await endedAfter(worldOf(QUIET), []);
    expect(minute).toBeGreaterThanOrEqual(24);
    expect(minute).toBeLessThanOrEqual(26);
  });

  it('[ADSQ-02] a second change in the quiet time moves the restart on, and one restart takes both (valid)', async () => {
    const world = worldOf(QUIET);
    const minute = await endedAfter(world, [20]);
    expect(minute).toBeGreaterThanOrEqual(44);
    expect(minute).toBeLessThanOrEqual(48);
    expect(world.driven.end()).toMatchObject({ exit: 76, moveTo: shaOf(2) });
    expect(later(world)).toBe(1);
  });

  it('[ADSQ-03] changes that never end restart the runner at the longest wait (exceptional)', async () => {
    const minute = await endedAfter(worldOf(QUIET), [10, 20, 30, 40, 50, 59]);
    expect(minute).toBeGreaterThanOrEqual(59);
    expect(minute).toBeLessThanOrEqual(61);
  });

  it('[ADSQ-04] a commit that changes only a page of the docs does not move the restart (invalid)', async () => {
    const world = worldOf(QUIET, DOCS);
    expect(await endedAfter(world, [20])).toBeLessThanOrEqual(26);
    expect(later(world)).toBe(0);
  });

  it('[ADSQ-05] with no key the restart comes after the wait of 10 minutes, also with a second change (valid)', async () => {
    const world = worldOf({});
    expect(await endedAfter(world, [5])).toBeLessThanOrEqual(11);
    expect(later(world)).toBe(0);
  });
});

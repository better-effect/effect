import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { TICK_MS } from '@better-effect/zf-model';
import type { StartPlan } from '@better-effect/zf-model';
import type { BaseStand, HealOutcome } from '@better-effect/zf-worktrees';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import {
  sampleConfig,
  sampleFlags,
  sampleKnowledge,
  sampleOrder,
  SAMPLE_MAIN_CLONE,
  SAMPLE_TIME,
  realTables,
} from '@better-effect/zf-testkit';
import { cleanAtStartOf, healBase } from '../src/loop-heal.ts';
import { noteBase } from '../src/loop-base.ts';
import { newMemory } from '../src/loop-context.ts';
import type { LoopContext, LoopMemory } from '../src/loop-context.ts';
import { runDirector } from '../src/loop.ts';
import type { DirectorEnd } from '../src/loop-context.ts';
import type { Steps } from '../src/steps.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import { done, quietSteps } from './support/quiet-steps.ts';

const FOLDER = '/home/octo/.agent-director/main-clone-strays/20261221T100509000Z';
const DIRTY: BaseStand = { mainSha: 'a', dirty: ['?? x.txt', ' M y.txt'], newerSelf: false };
const CLEAN: BaseStand = { mainSha: 'b', dirty: [], newerSelf: false };
const OTHER: BaseStand = { mainSha: 'a', dirty: ['?? z.txt'], newerSelf: false };
const HEALED: HealOutcome = { kind: 'healed', files: 2, folder: FOLDER };
const CONFIG = sampleConfig();
const HEALING = { config: sampleConfig({ healMainClone: true }) };
const TEXTS: Readonly<Record<string, string>> = Object.freeze({
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]: '- `lease`: A claim lease is 30 minutes.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: realTables()[0] ?? '',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: realTables()[1] ?? '',
});
const TICKS = 40;
const FLUSHES = 6;

function healsOf(parts: TestDeps): number {
  return parts.steps.calls.filter((call) => call === 'healMainClone').length;
}

function rigOf(outcome: HealOutcome, clean = true): { parts: TestDeps; memory: LoopMemory } {
  const parts = testDeps({
    steps: { ...quietSteps(), healMainClone: () => done(outcome) },
    plan: HEALING,
  });
  const memory = newMemory();
  memory.cleanAtStart = clean;
  return { parts, memory };
}

async function heal(parts: TestDeps, memory: LoopMemory, stand: BaseStand): Promise<boolean> {
  const result = await run(
    healBase({ deps: parts.deps, steps: parts.steps, plan: parts.plan }, memory, stand),
    {},
    { clock: parts.clock },
  );
  return result.kind === 'ok' ? result.value : unreachable(`the heal ended with ${result.kind}`);
}

async function valueOf<A>(parts: TestDeps, work: Op<A>): Promise<A> {
  const result = await run(work, {}, { clock: parts.clock });
  return result.kind === 'ok' ? result.value : unreachable(`the op ended with ${result.kind}`);
}

describe('loop heal: unit tests generated from this BDD description: Given a loop that was clean at start and a base stand that lists changed paths of the main clone, When a slot prepares its run, Then the heal step runs once for the tick, a healed clone logs main-clone-healed and one line that names the strays folder and makes the slot read the base again, a failed heal logs main-clone-heal-failed with the reason and is not tried again for the same changes, a clone that was not clean at start, a clean stand and a second slot of the same tick cause no heal, and the loop was clean at start only when its first status read is empty (ADLH-01)', () => {
  it('[ADLH-01] a healed clone logs the event and one line with the strays folder and asks for a new base read (valid)', async () => {
    const { parts, memory } = rigOf(HEALED);
    memory.dirtySaid = 'old';
    expect(await heal(parts, memory, DIRTY)).toBe(true);
    expect(parts.log.events).toStrictEqual([
      { event: 'main-clone-healed', detail: { files: 2, folder: FOLDER } },
    ]);
    expect(parts.log.said).toHaveLength(1);
    expect(parts.log.said[0]).toContain(FOLDER);
    expect(parts.log.said[0]).toContain(`git apply --index ${FOLDER}/staged.patch`);
    expect(parts.log.said[0]).toContain(`git apply ${FOLDER}/working.patch`);
    expect(memory.dirtySaid).toBe('');
    expect(healsOf(parts)).toBe(1);
  });

  it('[ADLH-02] the heal step gets the time of the clock (valid)', async () => {
    let seen = 0;
    const parts = testDeps({
      steps: {
        ...quietSteps(),
        healMainClone: (input) => {
          seen = input.now;
          return done(HEALED);
        },
      },
      plan: HEALING,
    });
    const memory = newMemory();
    memory.cleanAtStart = true;
    await heal(parts, memory, DIRTY);
    expect(seen).toBe(SAMPLE_TIME);
  });

  it('[ADLH-03] a failed heal logs the reason and the folder, warns once and keeps the stand (invalid)', async () => {
    const { parts, memory } = rigOf({
      kind: 'failed',
      reason: 'restore-failed: locked',
      folder: FOLDER,
    });
    expect(await heal(parts, memory, DIRTY)).toBe(false);
    expect(parts.log.events).toStrictEqual([
      {
        event: 'main-clone-heal-failed',
        detail: { reason: 'restore-failed: locked', folder: FOLDER },
      },
    ]);
    expect(parts.log.warnings).toStrictEqual([
      `contribute: the main clone has stray changes and the heal failed (restore-failed: locked); the saved copy is in ${FOLDER}`,
    ]);
  });

  it('[ADLH-04] a failed heal with no folder logs a null folder and the warning names no folder (invalid)', async () => {
    const { parts, memory } = rigOf({
      kind: 'failed',
      reason: 'unsafe-path: ../x',
      folder: undefined,
    });
    expect(await heal(parts, memory, DIRTY)).toBe(false);
    expect(parts.log.events[0]?.detail).toStrictEqual({
      reason: 'unsafe-path: ../x',
      folder: null,
    });
    expect(parts.log.warnings).toStrictEqual([
      'contribute: the main clone has stray changes and the heal failed (unsafe-path: ../x)',
    ]);
  });

  it('[ADLH-05] a clean stand causes no heal call (valid)', async () => {
    const { parts, memory } = rigOf(HEALED);
    expect(await heal(parts, memory, CLEAN)).toBe(false);
    expect(healsOf(parts)).toBe(0);
    expect(parts.log.events).toStrictEqual([]);
  });

  it('[ADLH-06] a loop that was not clean at start never heals: the changes may be the work of a person (invalid)', async () => {
    const { parts, memory } = rigOf(HEALED, false);
    expect(await heal(parts, memory, DIRTY)).toBe(false);
    expect(healsOf(parts)).toBe(0);
    expect(parts.log.events).toStrictEqual([]);
  });

  it('[ADLH-07] the heal runs at most once in a tick, and again in the next tick (valid)', async () => {
    const { parts, memory } = rigOf(HEALED);
    memory.tick = 4;
    await heal(parts, memory, DIRTY);
    await heal(parts, memory, DIRTY);
    expect(healsOf(parts)).toBe(1);
    memory.tick = 5;
    await heal(parts, memory, DIRTY);
    expect(healsOf(parts)).toBe(2);
  });

  it('[ADLH-08] the same changes are not healed again after a failure, but other changes are (exceptional)', async () => {
    const { parts, memory } = rigOf({ kind: 'failed', reason: 'empty-patch', folder: FOLDER });
    memory.tick = 1;
    await heal(parts, memory, DIRTY);
    memory.tick = 2;
    await heal(parts, memory, DIRTY);
    expect(healsOf(parts)).toBe(1);
    memory.tick = 3;
    await heal(parts, memory, OTHER);
    expect(healsOf(parts)).toBe(2);
  });

  it('[ADLH-15] the same changes are healed again after 24 hours of a failure, and not before (valid, exceptional)', async () => {
    const { parts, memory } = rigOf({ kind: 'failed', reason: 'empty-patch', folder: FOLDER });
    memory.tick = 1;
    await heal(parts, memory, DIRTY);
    await parts.clock.advance(86_400_000 - 1000);
    memory.tick = 2;
    await heal(parts, memory, DIRTY);
    expect(healsOf(parts)).toBe(1);
    await parts.clock.advance(1000);
    memory.tick = 3;
    await heal(parts, memory, DIRTY);
    expect(healsOf(parts)).toBe(2);
    expect(parts.log.warnings).toHaveLength(2);
  });

  it('[ADLH-16] the newer-agent-director line is said once, and again after 24 hours, for a run that does not follow the base (valid)', async () => {
    const parts = testDeps({ plan: { flags: sampleFlags({ pinnedBase: true }) } });
    const memory = newMemory();
    const context: LoopContext = {
      deps: { ...parts.deps, steps: () => quietSteps() },
      plan: parts.plan,
      core: parts.core,
      tracker: parts.tracker,
      git: parts.git,
      cell: parts.cell,
      knowledge: sampleKnowledge(),
      steps: quietSteps(),
    };
    const newer: BaseStand = { ...CLEAN, newerSelf: true };
    await valueOf(parts, noteBase(context, memory, newer));
    await parts.clock.advance(3_600_000);
    await valueOf(parts, noteBase(context, memory, newer));
    expect(parts.log.said).toHaveLength(1);
    await parts.clock.advance(86_400_000);
    await valueOf(parts, noteBase(context, memory, newer));
    expect(parts.log.said).toHaveLength(2);
    expect(parts.log.said[1]).toContain('newer agent-director');
  });

  it('[ADLH-17] a clean stand says no newer line, and a following run says none either, because it self-updates (invalid)', async () => {
    const parts = testDeps();
    const memory = newMemory();
    const context: LoopContext = {
      deps: { ...parts.deps, steps: () => quietSteps() },
      plan: parts.plan,
      core: parts.core,
      tracker: parts.tracker,
      git: parts.git,
      cell: parts.cell,
      knowledge: sampleKnowledge(),
      steps: quietSteps(),
    };
    await valueOf(parts, noteBase(context, memory, { ...CLEAN, newerSelf: true }));
    expect(parts.log.said).toStrictEqual([]);
    const pinned = testDeps({ plan: { flags: sampleFlags({ pinnedBase: true }) } });
    await valueOf(
      pinned,
      noteBase(
        { ...context, plan: pinned.plan, deps: { ...pinned.deps, steps: () => quietSteps() } },
        newMemory(),
        CLEAN,
      ),
    );
    expect(pinned.log.said).toStrictEqual([]);
  });

  it('[ADLH-09] a status that turned clean before the heal asks for a new base read and logs nothing (valid)', async () => {
    const { parts, memory } = rigOf({ kind: 'clean' });
    expect(await heal(parts, memory, DIRTY)).toBe(true);
    expect(parts.log.events).toStrictEqual([]);
    expect(parts.log.said).toStrictEqual([]);
  });

  it('[ADLH-13] with healMainClone off a clean-at-start loop never heals the dirty stand (invalid)', async () => {
    const parts = testDeps({
      steps: { ...quietSteps(), healMainClone: () => done(HEALED) },
    });
    const memory = newMemory();
    memory.cleanAtStart = true;
    expect(parts.plan.config.healMainClone).toBe(false);
    expect(await heal(parts, memory, DIRTY)).toBe(false);
    expect(healsOf(parts)).toBe(0);
    expect(parts.log.events).toStrictEqual([]);
  });

  it('[ADLH-10] the loop is clean at start only when the first status read is empty: dirty and failed reads are not (valid, invalid, exceptional)', async () => {
    const clean = testDeps();
    expect(await valueOf(clean, cleanAtStartOf(clean.git, '/main'))).toBe(true);
    const dirty = testDeps({ git: { status: ['?? a.txt'] } });
    expect(await valueOf(dirty, cleanAtStartOf(dirty.git, '/main'))).toBe(false);
    const broken = testDeps();
    broken.git.failNext('status', 'no repo');
    expect(await valueOf(broken, cleanAtStartOf(broken.git, '/main'))).toBe(false);
  });
});

interface Driven {
  readonly end: () => DirectorEnd | undefined;
  readonly settled: Promise<void>;
  readonly until: (condition: () => boolean) => Promise<boolean>;
}

function drive(parts: TestDeps): Driven {
  let end: DirectorEnd | undefined;
  const settled = (async (): Promise<void> => {
    const result: Result<DirectorEnd, unknown> = await run(
      runDirector(parts.plan, parts.deps),
      {},
      { clock: parts.clock },
    );
    if (result.kind === 'ok') end = result.value;
  })();
  const tick = async (): Promise<void> => {
    for (let count = 0; count < FLUSHES; count += 1) await parts.clock.advance(0);
    await parts.clock.advance(TICK_MS);
    for (let count = 0; count < FLUSHES; count += 1) await parts.clock.advance(0);
  };
  return {
    end: () => end,
    settled,
    until: async (condition) => {
      for (let count = 0; count < TICKS && !condition(); count += 1) await tick();
      return condition();
    },
  };
}

function loopRig(
  git: { readonly status?: readonly string[] },
  plan: Partial<StartPlan> = HEALING,
): {
  parts: TestDeps;
  bases: BaseStand[];
  reads: () => number;
} {
  const bases: BaseStand[] = [];
  let reads = 0;
  let given = false;
  const steps: Partial<Steps> = {
    ...quietSteps(),
    claimForFreeSlots: () => {
      const claimed = given ? [] : [sampleClaimed()];
      given = true;
      return done({ claimed, idle: [], resumed: [], boardFailure: undefined, fatal: undefined });
    },
    standOnBase: () => {
      reads += 1;
      return done(reads === 1 ? DIRTY : CLEAN);
    },
    healMainClone: () => done(HEALED),
    prepareOrder: (input) => {
      bases.push(input.base);
      return done({
        kind: 'ordered',
        targetBranch: 'issue-12',
        order: sampleOrder(),
        step: 'read',
        note: undefined,
        stageSince: null,
      });
    },
  };
  return { parts: testDeps({ steps, texts: TEXTS, git, plan }), bases, reads: () => reads };
}

describe('loop heal in a run: unit tests generated from this BDD description: Given a running loop whose main clone was clean at start and whose first base read lists changed paths, When a slot is claimed, Then the clone is healed once, the base is read again and the order is prepared on the clean base with no main-clone-dirty event, and when the clone was dirty at start no heal runs and main-clone-dirty is logged as before (ADLH-11)', () => {
  it('[ADLH-11] a dirty first read is healed and the order is prepared on the fresh clean base (valid)', async () => {
    const { parts, bases, reads } = loopRig({});
    const driven = drive(parts);
    expect(await driven.until(() => bases.length > 0)).toBe(true);
    expect(bases).toStrictEqual([CLEAN]);
    expect(reads()).toBe(2);
    expect(healsOf(parts)).toBe(1);
    expect(parts.log.events.map((event) => event.event)).toContain('main-clone-healed');
    expect(parts.log.events.map((event) => event.event)).not.toContain('main-clone-dirty');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[ADLH-12] a clone that was dirty at start is not healed, and main-clone-dirty is logged as before (invalid)', async () => {
    const { parts, bases } = loopRig({ status: ['?? person-work.txt'] });
    const driven = drive(parts);
    expect(await driven.until(() => bases.length > 0)).toBe(true);
    expect(bases).toStrictEqual([DIRTY]);
    expect(healsOf(parts)).toBe(0);
    expect(parts.log.events).toContainEqual({ event: 'main-clone-dirty', detail: { files: 2 } });
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });
});

describe('loop heal off in a run: unit tests generated from this BDD description: Given a running loop whose main clone was clean at start and whose first base read lists changed paths, When healMainClone is off in the config, Then no heal runs and main-clone-dirty is logged (ADLH-14)', () => {
  it('[ADLH-14] a dirty first read with the heal off logs main-clone-dirty and heals nothing (invalid)', async () => {
    const { parts, bases } = loopRig({}, {});
    const driven = drive(parts);
    expect(await driven.until(() => bases.length > 0)).toBe(true);
    expect(bases).toStrictEqual([DIRTY]);
    expect(healsOf(parts)).toBe(0);
    expect(parts.log.events).toContainEqual({ event: 'main-clone-dirty', detail: { files: 2 } });
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });
});

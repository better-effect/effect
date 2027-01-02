import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { HOME_FILES } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import {
  sampleConfig,
  samplePlan,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { BaseStand } from '@better-effect/zf-worktrees';
import { selfUpdateSignal } from '../src/self-update.ts';
import type { CodeCheck } from '../src/self-update-check.ts';
import type { Steps } from '../src/steps.ts';
import { stopKind } from '../src/stop-policy.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import { drive, TEXTS, WATCH_MEMORY } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';

const HOME = '/home/octo/.better-effect/agent-director';
const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const LATER = 'c'.repeat(40);
const TICKS_A_MINUTE = 4;
const WAIT_TICKS = 10 * TICKS_A_MINUTE;
const CLOSING: readonly string[] = ['drain', 'stopNow', 'endAll', 'finishRun', 'endSession'];

function pending(path: string, dirty: readonly string[] = []): BaseStand {
  return { mainSha: OLD, dirty, newerSelf: true, behind: true, pendingSelf: true, changed: [path] };
}

const QUIET: BaseStand = { mainSha: OLD, dirty: [], newerSelf: false, behind: false };

interface World {
  stand: BaseStand;
  check: CodeCheck;
  readonly parts: TestDeps;
  readonly driven: Driven;
}

function worldOf(
  stand: BaseStand,
  check: CodeCheck,
  over: Partial<Steps> = {},
  leaseUntil = '2026-12-19T10:00:00Z',
): World {
  const plan = samplePlan({ config: sampleConfig() });
  const ref = { stand, check };
  const slots = ['w-1', 'w-2'].map((slot, index) =>
    sampleSlot({
      slot,
      agentId: `octo/mbp/${slot}`,
      phase: 'running',
      run: sampleRun({
        issue: 7 + index,
        runId: `octo/mbp/${slot}@20261218T100000Z`,
        claimCommentId: 70 + index,
        leaseUntil,
      }),
    }),
  );
  const parts: TestDeps = testDeps({
    steps: {
      ...quietSteps(),
      stopKind,
      watchSlot: () => done({ kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 }),
      standOnBase: () => done(ref.stand),
      checkNewCode: () => done(ref.check),
      selfUpdateDue: () => done(selfUpdateSignal(plan, parts.cell.get())),
      ...over,
    },
    texts: TEXTS,
    plan,
    state: sampleState({ slots }),
  });
  return Object.assign(ref, { parts, driven: drive(parts) });
}

const eventsOf = (parts: TestDeps, name: string) =>
  parts.log.events.filter((event) => event.event === name);

function checksOf(parts: TestDeps): number {
  return parts.steps.calls.filter((call) => call === 'checkNewCode').length;
}

async function ended(world: World): Promise<void> {
  world.parts.signals.send('SIGINT');
  world.parts.signals.send('SIGINT');
  await world.driven.until(() => world.driven.end() !== undefined);
}

const GOOD: CodeCheck = { sha: NEW, problems: [] };

describe('self update as a resume: unit tests generated from this BDD description: Given a runner with live runs, the setting base.selfUpdateStop on resume and a main branch with newer agent-director files, When the wait of base.selfUpdateWaitMinutes is over and the dry start of the new code passes, Then the runner ends with 76 and the reason self-update, names the commit for the clone and keeps every run and claim; When more changes come in the wait, Then one restart takes them all; When the dry start fails, Then nothing stops and the reason is said once for each commit; When the clone has changed files, the change is taken back or a person stops the runner, Then no self update starts', () => {
  it('[ADSU-25] a self update with two live runs ends with 76, names the checked commit, writes the resume file and keeps both runs, with no drain, no stop now and no finish (valid)', async () => {
    const world = worldOf(pending('ze-factory/a.ts'), GOOD);
    const { driven, parts } = world;
    expect(await driven.until(() => driven.end() !== undefined, WAIT_TICKS + 10)).toBe(true);
    expect(driven.end()).toMatchObject({ exit: 76, reason: 'self-update', moveTo: NEW });
    const { slots, startId } = parts.cell.get();
    expect(slots.map((slot) => [slot.phase, slot.run?.issue])).toStrictEqual([
      ['running', 7],
      ['running', 8],
    ]);
    expect(slots.every((slot) => slot.run?.finish.released === false)).toBe(true);
    for (const call of CLOSING) expect(parts.steps.calls).not.toContain(call);
    const text = await run(parts.files.runs.read(HOME, HOME_FILES.resume));
    expect(text.kind === 'ok' && text.value).toContain(startId);
    expect(eventsOf(parts, 'self-update-resume')).toHaveLength(1);
    expect(eventsOf(parts, 'stop-ended')[0]?.detail).toMatchObject({ kind: 'resume', live: 2 });
  });

  it('[ADSU-26] two watched changes within 5 minutes give one check and one restart, on the commit of the second change (valid)', async () => {
    const world = worldOf(pending('ze-factory/a.ts'), GOOD);
    const { driven, parts } = world;
    await driven.until(() => false, 5 * TICKS_A_MINUTE);
    world.stand = pending('ze-factory/b.ts');
    world.check = { sha: LATER, problems: [] };
    expect(checksOf(parts)).toBe(0);
    expect(driven.end()).toBeUndefined();
    expect(await driven.until(() => driven.end() !== undefined, WAIT_TICKS)).toBe(true);
    expect(checksOf(parts)).toBe(1);
    expect(driven.end()?.moveTo).toBe(LATER);
    expect(eventsOf(parts, 'self-update-waits')).toHaveLength(1);
    expect(eventsOf(parts, 'stop-asked')).toHaveLength(1);
  });

  it('[ADSU-27] a failed dry start starts no hold and no stop, says why once for one commit and again for the next, and a later good commit restarts (invalid)', async () => {
    const world = worldOf(pending('ze-factory/a.ts'), { sha: NEW, problems: ['bad order'] });
    const { driven, parts } = world;
    await driven.until(() => checksOf(parts) >= 2, 3 * WAIT_TICKS);
    await driven.tick();
    expect(driven.end()).toBeUndefined();
    expect(holdsOf(parts.cell.get())).toStrictEqual([]);
    expect(eventsOf(parts, 'stop-asked')).toStrictEqual([]);
    expect(eventsOf(parts, 'self-update-refused').map((event) => event.detail)).toStrictEqual([
      { sha: NEW, problems: ['bad order'] },
    ]);
    world.check = { sha: LATER, problems: ['worse'] };
    await driven.until(() => eventsOf(parts, 'self-update-refused').length > 1, 3 * WAIT_TICKS);
    expect(eventsOf(parts, 'self-update-refused')).toHaveLength(2);
    world.check = GOOD;
    await driven.until(() => driven.end() !== undefined, 3 * WAIT_TICKS);
    expect(driven.end()).toMatchObject({ exit: 76, moveTo: NEW });
  });

  it('[ADSU-49] the stop beats a claim that has less than 20 minutes left, because the install and the start of the new code can take more than 15 (valid)', async () => {
    const beaten = { kind: 'beaten', leaseUntil: '2026-12-18T11:00:00Z' } as const;
    const handle: ReturnType<Steps['startBeat']> = {
      beatNow: () => done(beaten),
      ownership: () => 'verified',
      hold: (work) => work,
      stop: () => undefined,
    };
    const world = worldOf(
      pending('ze-factory/a.ts'),
      GOOD,
      { startBeat: () => handle },
      '2026-12-18T10:28:30Z',
    );
    const { driven, parts } = world;
    expect(await driven.until(() => driven.end() !== undefined, WAIT_TICKS + 10)).toBe(true);
    expect(eventsOf(parts, 'resume-stopped')[0]?.detail).toMatchObject({ beaten: 2, runs: 2 });
  });

  it('[ADSU-28] a clone with changed files is never checked and never restarted (exceptional)', async () => {
    const world = worldOf(pending('ze-factory/a.ts', ['M x.ts']), GOOD);
    await world.driven.until(() => false, 3 * WAIT_TICKS);
    expect(checksOf(world.parts)).toBe(0);
    expect(world.driven.end()).toBeUndefined();
    await ended(world);
    expect(world.driven.end()).toMatchObject({ exit: 76, reason: 'resume' });
    expect(world.driven.end()?.moveTo).toBeUndefined();
  });

  it('[ADSU-29] a change that main takes back in the wait starts no check (invalid)', async () => {
    const world = worldOf(pending('ze-factory/a.ts'), GOOD);
    await world.driven.tick();
    world.stand = QUIET;
    await world.driven.until(() => false, 2 * WAIT_TICKS);
    expect(checksOf(world.parts)).toBe(0);
    expect(world.driven.end()).toBeUndefined();
    await ended(world);
  });

  it('[ADSU-30] a drain of a person is not turned into a restart, not even when the self update is due (exceptional)', async () => {
    const world = worldOf(pending('ze-factory/a.ts'), GOOD, {
      drain: () => done('running'),
      selfUpdateDue: () =>
        done({ kind: 'resume', by: undefined, reason: 'self-update', why: 'newer' }),
      standOnBase: () => done(QUIET),
      stopKind: (input) =>
        input.signals.sigint > 1
          ? stopKind(input)
          : { kind: 'drain', by: 'stop-flag', reason: 'drain', why: 'a person' },
    });
    await world.driven.until(() => false, 10);
    expect(world.driven.end()).toBeUndefined();
    expect(eventsOf(world.parts, 'stop-asked').map((event) => event.detail)).toMatchObject([
      { kind: 'drain', by: 'stop-flag' },
    ]);
    await ended(world);
  });
});

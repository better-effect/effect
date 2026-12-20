import { describe, expect, it } from '@rstest/core';
import { sampleFlags, sampleIssue, SAMPLE_SWEEP_LOG } from './support/agent-director/fixtures.ts';
import { comment } from './support/agent-director/claim-rig.ts';
import { e2eWorld } from './support/agent-director/e2e-world.ts';
import type { World } from './support/agent-director/e2e-world.ts';
import { op } from '@better-effect/kernel';
import { finishBench, prepareFiles, runFinish } from './support/agent-director/finish-bench.ts';
import type { FinishSeed } from './support/agent-director/finish-bench.ts';
import {
  SAMPLE_ISSUE,
  SAMPLE_TIME,
  sampleSlot,
  sampleState,
} from './support/agent-director/fixtures.ts';
import { capsReached } from '../agent-director/src/stop-policy.ts';
import type { MadeResult } from '../agent-director/src/finish.ts';
import type { WorkState } from '../agent-director/src/model.ts';
import type { TrackerComment } from '../agent-director/src/documents.ts';
import type { GitError } from '../agent-director/src/errors.ts';
import type { GitPort } from '../agent-director/src/ports.ts';

const SWEEP = sampleIssue({
  number: SAMPLE_SWEEP_LOG,
  labels: ['kind:sweep-log'],
  title: 'sweep log',
});
const issue = (number: number, labels: readonly string[] = ['stage:plan']) =>
  sampleIssue({
    number,
    labels: [...labels],
    title: `item ${String(number)}`,
    createdAt: '2026-12-17T10:00:00Z',
  });
const word = (body: string): string => body.split(/[\s:]/u)[0] ?? '';
const words = (world: World, number: number): readonly string[] => world.comments(number).map(word);
const count = (world: World, number: number, key: string): number =>
  words(world, number).filter((item) => item === key).length;

function slowBranch(world: World, ms: number): void {
  const original = world.git.localBranch;
  const slow: GitPort['localBranch'] = (branch) =>
    op<{ errors: GitError }>('slow-local-branch')(async (ctx) => {
      await world.clock.sleep(ms);
      return ctx.use(original(branch));
    });
  Object.assign(world.git, { localBranch: slow });
}

function decided(numbers: readonly number[]): Record<number, readonly TrackerComment[]> {
  const out: Record<number, readonly TrackerComment[]> = {};
  for (const n of numbers) {
    out[n] = [comment(400 + n, '2026-12-18T09:00:00Z', 'DECIDED BY MODELS: option A')];
  }
  return out;
}

function decideIssue(number: number) {
  return sampleIssue({
    number,
    labels: ['stage:decide'],
    title: `decide ${String(number)}`,
    createdAt: '2026-12-17T10:00:00Z',
    body: 'Asker-vendor: openai\n',
  });
}

describe('agent-director final review routes: unit tests generated from this BDD description: Given a board whose items have no model route, a model that completes without moving the stage, and item caps, When the director runs on the e2e doubles, Then a no-model route ends as a clean outcome, an unmoved stage is not claimed again within the cooldown, and a cap stops only new claims', () => {
  it('[FRR-01] a decide item whose route needs no model ends without work-order-missing and the slot stays healthy', async () => {
    const world = e2eWorld({
      issues: [SWEEP, decideIssue(200)],
      workers: 1,
      seed: { comments: decided([200]) },
    });
    world.start();
    await world.until(() => words(world, 200).includes('TRACE'), 40);
    const body = world.comments(200).join('\n');
    expect(body).not.toContain('work-order-missing');
    expect(body).not.toContain('outcome=failed');
    expect(world.files.written.at(-1)?.slots[0]?.failedInRow).toBe(0);
    expect(world.files.written.at(-1)?.counters.failedAt).toStrictEqual([]);
  });

  it('[FRR-02] six decide items on four slots never trip the start breaker in two hours', async () => {
    const few = [200, 201, 202, 203, 204, 205];
    const world = e2eWorld({
      issues: [SWEEP, ...few.map(decideIssue)],
      workers: 4,
      seed: { comments: decided(few) },
    });
    world.start();
    await world.until(() => world.end() !== undefined, 480);
    expect(world.end()).toBeUndefined();
    expect(world.files.written.at(-1)?.counters.failedAt).toStrictEqual([]);
    world.signals.send('SIGINT');
    await world.until(() => world.end() !== undefined, 40);
    expect(world.end()).toMatchObject({ exit: 0, reason: 'drain' });
  });

  it('[FRR-03] a no-model item is claimed once in thirty minutes, not at every tick', async () => {
    const world = e2eWorld({
      issues: [SWEEP, decideIssue(200)],
      workers: 1,
      seed: { comments: decided([200]) },
    });
    world.start();
    await world.until(() => false, 100);
    expect(count(world, 200, 'CLAIM')).toBe(1);
    expect(count(world, 200, 'RELEASED')).toBe(1);
  });

  it('[FRR-04] a model that completes without moving the stage is claimed at most once in thirty minutes', async () => {
    const world = e2eWorld({ issues: [SWEEP, issue(7)], workers: 2, script: () => 'complete' });
    world.start();
    await world.until(() => false, 100);
    expect(count(world, 7, 'CLAIM')).toBe(1);
    expect(count(world, 7, 'RELEASED')).toBe(1);
  });

  it('[FRR-05] after the cooldown the unmoved item is claimed again', async () => {
    const world = e2eWorld({ issues: [SWEEP, issue(7)], workers: 1, script: () => 'complete' });
    world.start();
    await world.until(() => false, 160);
    expect(count(world, 7, 'CLAIM')).toBe(2);
  });

  it('[FRR-06] --max-items 2 with a prepare slower than a tick lets both claimed items finish', async () => {
    const world = e2eWorld({
      issues: [SWEEP, issue(7), issue(8), issue(9)],
      workers: 2,
      plan: { flags: sampleFlags({ once: false, maxItems: 2 }) },
    });
    slowBranch(world, 40_000);
    world.start();
    await world.until(() => world.end() !== undefined, 200);
    expect(world.end()).toMatchObject({ exit: 0, reason: 'cap' });
    expect(words(world, 7)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
    expect(words(world, 8)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
    expect(words(world, 9)).toStrictEqual([]);
  });

  it('[FRR-07] --max-items-per-slot 1 on two slots lets each slot finish its item and claims no third', async () => {
    const world = e2eWorld({
      issues: [SWEEP, issue(7), issue(8), issue(9)],
      workers: 2,
      plan: { flags: sampleFlags({ once: false, maxItemsPerSlot: 1 }) },
    });
    slowBranch(world, 40_000);
    world.start();
    await world.until(() => world.end() !== undefined, 200);
    expect(world.end()).toMatchObject({ exit: 0 });
    expect(words(world, 7)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
    expect(words(world, 8)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
    expect(words(world, 9)).toStrictEqual([]);
  });

  const madeCases: readonly (readonly [string, WorkState, MadeResult])[] = [
    [
      'a question route (wait:owner)',
      'plan',
      {
        outcome: 'blocked',
        releaseReason: 'blocked',
        effects: [{ kind: 'add-label', label: 'wait:owner' }],
        routeLine: 'a question waits for the owner',
        read: [],
      },
    ],
    [
      'a queued pull request',
      'code-review',
      {
        outcome: 'handed-off',
        releaseReason: 'handoff',
        effects: [],
        routeLine: 'the pull request is queued',
        read: [],
      },
    ],
    [
      'a running check',
      'code-review',
      {
        outcome: 'completed',
        releaseReason: 'done',
        effects: [],
        routeLine: 'a check is running',
        read: [],
      },
    ],
    [
      'a decide route',
      'decide',
      {
        outcome: 'blocked',
        releaseReason: 'blocked',
        effects: [{ kind: 'add-label', label: 'wait:owner' }],
        routeLine: 'decide waits',
        read: [],
      },
    ],
  ];

  for (const [at, [name, state, made]] of madeCases.entries()) {
    it(`[FRR-${String(8 + at).padStart(2, '0')}] ${name} ends as a clean no-model outcome when no work order was written`, async () => {
      const seed: FinishSeed = { state, labels: [`stage:${state}`], noOrder: true };
      const bench = finishBench(seed);
      await prepareFiles(bench, seed);
      const end = await runFinish(bench, { from: 'made', made });
      expect(end).toMatchObject({ kind: 'finished' });
      const bodies = bench.tracker.commentsOf(SAMPLE_ISSUE).map((item) => item.body);
      expect(bodies.join('\n')).not.toContain('work-order-missing');
      expect(bodies.join('\n')).toContain(made.routeLine);
      expect(bench.cell.get().slots[0]?.failedInRow).toBe(0);
      for (const effect of made.effects) {
        if (effect.kind === 'add-label') {
          expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain(effect.label);
        }
      }
    });
  }

  it('[FRR-12] a model result with no work order still ends failed with work-order-missing', async () => {
    const seed: FinishSeed = { state: 'plan', noOrder: true };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    const end = await runFinish(bench, { from: 'result' });
    expect(end).toMatchObject({ kind: 'finished' });
    const bodies = bench.tracker.commentsOf(SAMPLE_ISSUE).map((item) => item.body);
    expect(bodies.join('\n')).toContain('work-order-missing');
  });

  it('[FRR-13] the item cap gives no drain while a worker slot still prepares, and gives it when all are past launch', () => {
    const caps = { only: null, maxItems: 1, maxItemsPerSlot: null, maxMinutes: null, maxPrs: null };
    const at = (phase: 'claimed' | 'ordered' | 'launched' | 'running' | 'free') =>
      capsReached({
        state: sampleState({
          caps,
          counters: { runs: 1, prsOpened: 0, failedAt: [] },
          slots: [sampleSlot({ phase })],
        }),
        now: SAMPLE_TIME,
        fatal: undefined,
      });
    expect(at('claimed')).toBeUndefined();
    expect(at('ordered')).toBeUndefined();
    expect(at('launched')).toBeUndefined();
    expect(at('running')).toMatchObject({ kind: 'drain', reason: 'cap' });
    expect(at('free')).toMatchObject({ kind: 'drain', reason: 'cap' });
  });
});

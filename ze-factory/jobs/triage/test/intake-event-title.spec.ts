import { describe, expect, it } from '@rstest/core';
import { fakeClock, ok } from '@better-effect/kernel';
import { tickJobs } from '@better-effect/zf-jobs';
import { boardIssue, jobNode, jobSlot, jobWorld, value } from '@better-effect/zf-jobs/testkit';
import type { IntakeConfig } from '@better-effect/zf-model';
import type { HeldItem } from '@better-effect/zf-ports';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeLog,
  fakeTracker,
  sampleIssue,
} from '@better-effect/zf-testkit';
import { takeIntake } from '../src/intake-take.ts';
import type { TakePorts } from '../src/intake-take.ts';
import { triageRig } from './support/triage-kit.ts';

const LABELS = Object.freeze(['priority:P2']);
const OLD = 'Update docs';
const EVENT = 'event: CI completes';
const PASS_MS = 60_000;
const TICK = 15_000;
const TICKS_OF_A_PASS = 40;

type Batch = 'none' | 'hit' | 'miss';

async function takeOf(batch: Batch, skipsEvents: boolean) {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const issue = sampleIssue({ number: 5, labels: LABELS, title: EVENT, body: '' });
  const tracker = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', issues: [issue] },
    clock,
  );
  const held: readonly HeldItem[] = batch === 'hit' ? [{ issue, comments: [], blockers: [] }] : [];
  const heldItems: NonNullable<TakePorts['tracker']['heldItems']> = () => async () =>
    Promise.resolve(ok(new Map(held.map((item) => [item.issue.number, item]))));
  const ports: TakePorts = { tracker: { ...tracker, heldItems }, log: fakeLog() };
  const pool = [boardIssue(5, LABELS, { title: OLD })];
  const input = { pool, room: 1, batch: batch === 'none' ? 0 : 10, skipsEvents };
  const { taken, skipped } = await value(takeIntake(ports, input));
  return { taken, skipped, labels: tracker.labelsOf(5) };
}

function worldOf(intake: Partial<IntakeConfig>) {
  const issue = sampleIssue({ number: 5, labels: LABELS, title: EVENT, body: '' });
  const world = jobWorld({ issues: [issue] });
  const keys = { runnerTakes: true, skipIdlePass: true, ...intake };
  const rig = triageRig(jobNode(world, jobSlot('triage')), {
    director: { intake: keys },
    passMs: PASS_MS,
  });
  return async (title: string): Promise<readonly string[]> => {
    rig.sim.board.issues = [boardIssue(5, LABELS, { title })];
    for (let tick = 0; tick < TICKS_OF_A_PASS; tick += 1) {
      await value(tickJobs(rig.ports, { memory: rig.memory, retiring: new Set() }));
      await world.clock.advance(TICK);
    }
    return world.tracker.labelsOf(5);
  };
}

describe('an issue that became an event after the board read: unit tests generated from this BDD description: Given a board with the old title and a tracker with an event title, When the triage takes issues into plan, Then the event does not come into plan and gets its label in the next pass', () => {
  it('[KSE-01] [regression] a single read, a batch that holds the issue and a batch that misses it each skip it as changed (invalid)', async () => {
    for (const batch of ['none', 'hit', 'miss'] as const) {
      expect(await takeOf(batch, true)).toStrictEqual({
        taken: [],
        skipped: [{ number: 5, why: 'changed' }],
        labels: LABELS,
      });
    }
    expect((await takeOf('none', false)).taken).toStrictEqual([{ number: 5 }]);
  });

  it('[KSE-02] [regression] with setsKinds on the pass leaves it out of plan, and the pass with the new title adds kind:tracking (valid)', async () => {
    const pass = worldOf({ setsKinds: true, clearsEvents: false });
    expect(await pass(OLD)).toStrictEqual(LABELS);
    expect(await pass(EVENT)).toStrictEqual([...LABELS, 'kind:tracking']);
    expect(await worldOf({})(OLD)).toStrictEqual([...LABELS, 'stage:plan']);
  });
});

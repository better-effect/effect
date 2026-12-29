import { describe, expect, it } from '@rstest/core';
import { fakeClock, op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { BoardIssue } from '@better-effect/zf-model';
import type { HeldItem, TrackerBudget } from '@better-effect/zf-ports';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeLog,
  fakeTracker,
  sampleIssue,
} from '@better-effect/zf-testkit';
import type { TrackerSeed } from '@better-effect/zf-testkit';
import { takeIntake } from '../src/intake-take.ts';
import type { TakePorts } from '../src/intake-take.ts';
import { boardIssue, value } from '@better-effect/zf-jobs/testkit';

const ROOM = Number.MAX_SAFE_INTEGER;
const LABELS = Object.freeze(['priority:P2']);
const BUDGET: TrackerBudget = Object.freeze({ limit: 5000, remaining: 900, resetAt: 0, low: true });

interface Seed {
  readonly count?: number;
  readonly level?: TrackerBudget['level'];
  readonly breaks?: boolean;
  readonly blockers?: TrackerSeed['blockers'];
}

function batchRig({ count = 25, level = 'slow', breaks = false, blockers = {} }: Seed = {}) {
  const numbers = Array.from({ length: count }, (_, at) => at + 1);
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: numbers.map((number) => sampleIssue({ number, labels: LABELS, body: '' })),
      blockers,
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
  const batches: (readonly number[])[] = [];
  const log = fakeLog();
  const heldItems: NonNullable<TakePorts['tracker']['heldItems']> = (wanted) =>
    op<{ errors: TrackerError }>('test-held-items')(async (ctx) => {
      batches.push(wanted);
      if (breaks) {
        const lost = { message: 'cut', class: 'outage', status: undefined, write: false } as const;
        return ctx.fail(new TrackerError(lost));
      }
      const items = new Map<number, HeldItem>();
      for (const n of wanted) {
        const issue = tracker.issueOf(n);
        const list = blockers[n] ?? [];
        if (issue !== undefined) items.set(n, { issue, comments: [], blockers: list });
      }
      return Promise.resolve(items);
    });
  const ports: TakePorts = {
    tracker: { ...tracker, heldItems, budget: () => ({ ...BUDGET, level }) },
    log,
  };
  const pool: readonly BoardIssue[] = numbers.map((n) => boardIssue(n, LABELS));
  const callsOf = (method: string): number =>
    tracker.calls.filter((call) => call.method === method).length;
  return { tracker, log, ports, pool, batches, callsOf };
}

describe('intake take in batches: unit tests generated from this BDD description: Given a pool of candidates and intake.batch above 0, When the runner takes them into plan, Then one query reads each batch and the walk makes no low-value read (JIB-01), an open blocker in the batch still skips its issue (JIB-02), a batch that fails goes back to a read for each part (JIB-03), a budget that stops the claims gets no batch (JIB-04), one failed issue does not stop the walk and two in a row do (JIB-05), and 0 reads each issue alone as before (JIB-06)', () => {
  it('[JIB-01] 25 candidates cost 3 queries and 25 read backs, and all of them are in plan (valid)', async () => {
    const r = batchRig();
    const result = await value(takeIntake(r.ports, { pool: r.pool, room: ROOM, batch: 10 }));
    expect(result.taken).toHaveLength(25);
    expect(r.batches.map((batch) => batch.length)).toStrictEqual([10, 10, 5]);
    expect(['issue', 'comments', 'dependencies'].map((name) => r.callsOf(name))).toStrictEqual([
      25, 0, 0,
    ]);
    expect(r.tracker.labelsOf(25)).toContain('stage:plan');
  });

  it('[JIB-02] an open blocker that the batch shows skips its issue only (invalid)', async () => {
    const r = batchRig({ count: 3, blockers: { 2: [{ number: 9, open: true, labels: [] }] } });
    const result = await value(takeIntake(r.ports, { pool: r.pool, room: ROOM, batch: 10 }));
    expect(result.taken).toStrictEqual([{ number: 1 }, { number: 3 }]);
    expect(result.skipped).toStrictEqual([{ number: 2, why: 'open-dependency' }]);
  });

  it('[JIB-03] a batch that fails reads each part alone (exceptional)', async () => {
    const r = batchRig({ count: 2, breaks: true });
    const result = await value(takeIntake(r.ports, { pool: r.pool, room: ROOM, batch: 10 }));
    expect(result.taken).toHaveLength(2);
    expect(r.callsOf('comments')).toBe(2);
  });

  it('[JIB-04] with a budget that stops the claims no batch is sent (invalid)', async () => {
    for (const level of ['no-claims', 'first-only'] as const) {
      const r = batchRig({ count: 2, level });
      await value(takeIntake(r.ports, { pool: r.pool, room: ROOM, batch: 10 }));
      expect(r.batches).toStrictEqual([]);
    }
  });

  it('[JIB-05] one failed write goes on with the next issue, and two in a row end the walk (exceptional)', async () => {
    const one = batchRig({ count: 4 });
    one.tracker.failNext('addLabel', 'outage');
    const went = await value(takeIntake(one.ports, { pool: one.pool, room: ROOM, batch: 10 }));
    expect(went.taken).toStrictEqual([{ number: 2 }, { number: 3 }, { number: 4 }]);
    const two = batchRig({ count: 4 });
    two.tracker.failNext('addLabel', 'outage');
    two.tracker.failNext('addLabel', 'outage');
    const ended = await value(takeIntake(two.ports, { pool: two.pool, room: ROOM, batch: 10 }));
    expect(ended.taken).toStrictEqual([]);
    expect(two.callsOf('addLabel')).toBe(2);
  });

  it('[JIB-06] a batch of 0 sends no query and one failure ends the walk (valid)', async () => {
    const r = batchRig({ count: 3 });
    r.tracker.failNext('addLabel', 'outage');
    const result = await value(takeIntake(r.ports, { pool: r.pool, room: ROOM, batch: 0 }));
    expect([result.taken, r.batches, r.callsOf('addLabel')]).toStrictEqual([[], [], 1]);
  });
});

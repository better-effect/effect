import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_ORDER_SPEED, serialLock } from '@better-effect/zf-model';
import {
  fakeGit,
  fakeTracker,
  sampleIssue,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import { comment, HEAD, MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fillKit } from '../src/kit-fill.ts';
import type { FillAsk, FillContext } from '../src/kit-fill.ts';
import { fromKit, newKit, savedMsOf } from '../src/order-kit.ts';
import type { OrderKit } from '../src/order-kit.ts';

const ISSUE = 12;
const MOVED = 'e'.repeat(40);
const MAX_AGE = 60_000;
const ASK: FillAsk = {
  slot: 'ready',
  runId: 'ready',
  runDir: '/runs/ready',
  issue: ISSUE,
  state: 'plan-review',
  pull: undefined,
  snapshot: { claimRefs: [] },
};

function read(text: string, calls: string[]): Op<string> {
  return op('counted-read')(async () => {
    calls.push(text);
    return Promise.resolve(text);
  });
}

async function historyOf(kit: OrderKit | undefined, print: string | undefined, calls: string[]) {
  return run(
    fromKit(kit, {
      part: 'history',
      print,
      good: (text) => text !== 'bad',
      make: read(calls.length === 0 ? 'first' : 'later', calls),
    }),
  );
}

function bed(main = HEAD) {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [
        sampleIssue({ number: ISSUE, labels: ['stage:plan-review'], body: 'see #13' }),
        sampleIssue({ number: 13 }),
      ],
      comments: { [ISSUE]: [comment(1, 'PLAN READY round=1 planner=a', 1)] },
    },
    clock,
  );
  const git = fakeGit({ head: HEAD, remote: { 'origin/main': main } });
  const exec = scriptedExec();
  const files = memoryFolder();
  const controller = stopper();
  const context: FillContext = {
    tracker,
    git,
    exec,
    files,
    lock: serialLock(),
    instance: 'inst-a',
    repository: SAMPLE_REPOSITORY,
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    questionQueue: 730,
    markerTexts: MARKER_TEXTS,
    rows: [],
    signal: controller.signal,
    now: () => clock.now(),
    roomPrepareStages: [],
    orderSpeed: DEFAULT_ORDER_SPEED,
  };
  return { context, tracker, exec, files, controller, now: () => clock.now() };
}

function count(b: ReturnType<typeof bed>, method: string): number {
  return b.tracker.calls.filter((call) => call.method === method).length;
}

describe('order kit: unit tests generated from this BDD description: Given a kit that holds the parts of an order that were read ahead, When a part is asked with its fingerprint, Then a part with the same fingerprint that is not too old is reused with no read, a part with another fingerprint, a part that is too old or a part that failed is read again, no kit reads as before, the saved time counts what ran in parallel once, and filling a kit reads only, runs the base check once in the main clone as a job of the heavy queue whose wait is not counted, leaves no file and stops on an abort', () => {
  it('[ORK-01] the same fingerprint is read once, and another fingerprint reads that part again (valid)', async () => {
    const kit = newKit(() => 1000, MAX_AGE);
    const calls: string[] = [];
    expect(valueOf(await historyOf(kit, 'a', calls))).toBe('first');
    expect(valueOf(await historyOf(kit, 'a', calls))).toBe('first');
    expect(calls).toHaveLength(1);
    expect(valueOf(await historyOf(kit, 'b', calls))).toBe('later');
    expect(calls).toHaveLength(2);
    expect(kit.uses.map((use) => use.kept)).toStrictEqual([false, true, false]);
  });

  it('[ORK-02] a part that is as old as the limit is read again (invalid)', async () => {
    const time = { now: 0 };
    const kit = newKit(() => time.now, MAX_AGE);
    const calls: string[] = [];
    await historyOf(kit, 'a', calls);
    time.now = MAX_AGE - 1;
    await historyOf(kit, 'a', calls);
    expect(calls).toHaveLength(1);
    time.now = MAX_AGE;
    await historyOf(kit, 'a', calls);
    expect(calls).toHaveLength(2);
  });

  it('[ORK-03] a failed value is given back and never kept, and no kit or no fingerprint always reads (exceptional)', async () => {
    const kit = newKit(() => 0, MAX_AGE);
    const bad = fromKit(kit, {
      part: 'history',
      print: 'a',
      good: (text) => text !== 'bad',
      make: read('bad', []),
    });
    expect(valueOf(await run(bad))).toBe('bad');
    expect(kit.cells.history).toBeUndefined();
    const calls: string[] = [];
    await historyOf(undefined, 'a', calls);
    await historyOf(kit, undefined, calls);
    await historyOf(kit, undefined, calls);
    expect(calls).toHaveLength(3);
  });

  it('[ORK-04] the saved time is the longest kept read less the longest new read, plus the kept base check (valid)', () => {
    expect(savedMsOf([])).toBe(0);
    expect(
      savedMsOf([
        { part: 'linked', kept: true, ms: 1400 },
        { part: 'diff', kept: true, ms: 2000 },
        { part: 'history', kept: false, ms: 800 },
        { part: 'baseCheck', kept: true, ms: 9000 },
      ]),
    ).toBe(10_200);
    expect(savedMsOf([{ part: 'diff', kept: false, ms: 2000 }])).toBe(0);
  });

  it('[ORK-05] a second fill with the same facts reads no linked issue, no history and runs no base check again, and nothing is written to the tracker (valid)', async () => {
    const b = bed();
    const first = newKit(b.now, MAX_AGE);
    expect(valueOf(await run(fillKit(b.context, ASK, first)))).toStrictEqual({ kind: 'filled' });
    expect(count(b, 'bodyHistory')).toBe(1);
    expect(b.exec.calls).toHaveLength(1);
    expect(b.exec.calls[0]?.cwd).toBe('/main');
    expect([...b.files.texts.keys()]).toStrictEqual([]);
    const again = newKit(b.now, MAX_AGE, first.cells);
    await run(fillKit(b.context, ASK, again));
    expect(again.uses.every((use) => use.kept)).toBe(true);
    expect(count(b, 'bodyHistory')).toBe(1);
    expect(b.exec.calls).toHaveLength(1);
    expect(count(b, 'newestQuestion')).toBe(0);
    const writes = b.tracker.calls.filter((call) => /post|label|Ref|edit/iu.test(call.method));
    expect(writes).toStrictEqual([]);
  });

  it('[ORK-06] a new head of main makes the diff and the base check stale and keeps the linked issues and the history (invalid)', async () => {
    const b = bed();
    const first = newKit(b.now, MAX_AGE);
    await run(fillKit(b.context, ASK, first));
    const later = bed(MOVED);
    const again = newKit(later.now, MAX_AGE, first.cells);
    await run(fillKit(later.context, ASK, again));
    const made = again.uses.filter((use) => !use.kept).map((use) => use.part);
    expect(made.toSorted((left, right) => left.localeCompare(right))).toStrictEqual([
      'baseCheck',
      'diff',
    ]);
  });

  it('[ORK-08] the base check of a fill asks for the heavy queue, and the wait there is not part of its time (valid, exceptional)', async () => {
    const b = bed();
    const kit = newKit(b.now, MAX_AGE);
    await run(fillKit(b.context, ASK, kit));
    expect(b.exec.calls[0]?.heavy).toBe(true);
    const time = { now: 0 };
    const slow = newKit(() => time.now, MAX_AGE);
    slow.waited.ms = 500;
    const waits = (waitMs: number, tookMs: number): Op<string> =>
      op('waited-read')(async () => {
        slow.waited.ms += waitMs;
        time.now += tookMs;
        return Promise.resolve('text');
      });
    const good = (): boolean => true;
    await run(fromKit(slow, { part: 'history', print: 'a', good, make: waits(9000, 10_000) }));
    await run(fromKit(slow, { part: 'planChanges', print: 'a', good, make: waits(50, 20) }));
    expect(slow.uses.map((use) => use.ms)).toStrictEqual([1000, 0]);
  });

  it('[ORK-07] an unreadable issue ends as failed with the reason, and an abort ends as stopped with no base check (exceptional)', async () => {
    const broken = bed();
    broken.tracker.failNext('issue', 'outage');
    const failed = valueOf(await run(fillKit(broken.context, ASK, newKit(broken.now, MAX_AGE))));
    expect(failed).toStrictEqual({ kind: 'failed', why: 'issue: outage' });
    const stopped = bed();
    stopped.controller.abort();
    const ended = valueOf(await run(fillKit(stopped.context, ASK, newKit(stopped.now, MAX_AGE))));
    expect(ended).toStrictEqual({ kind: 'stopped' });
    expect(stopped.exec.calls).toHaveLength(0);
  });
});

import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type {
  ResultEffect,
  ReviewThread,
  ThreadComment,
  TrackerError,
} from '@better-effect/zf-model';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL, samplePull } from '@better-effect/zf-testkit';
import { gather } from '../src/effect-gather.ts';
import type { Gathered } from '../src/effect-gather.ts';
import {
  CARRY_LIMIT_MS,
  MOVE_AGE_MS,
  carriedAfter,
  knownAfter,
  knownBefore,
  youngOf,
} from '../src/effect-known.ts';
import { BUDGETS, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

const PR = 7;
const OPEN = 'PRRT_open';
const BODY = 'bodies/reply.md';
const FIRST: ThreadComment = {
  author: 'bot',
  body: 'rename it',
  createdAt: '2026-12-18T09:00:00Z',
};
const HELD: ReviewThread = {
  id: OPEN,
  isResolved: false,
  path: 'src/a.ts',
  first: FIRST,
  recent: [FIRST],
};
const reply: ResultEffect = { kind: 'reply-thread', pr: PR, thread: OPEN, bodyFile: BODY };
const resolve: ResultEffect = { kind: 'resolve-thread', pr: PR, thread: OPEN };
const addWait: ResultEffect = { kind: 'add-label', label: 'wait:owner' };
const settled: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'settled',
  bodyFile: 'bodies/settled.md',
};
const removeWait: ResultEffect = { kind: 'remove-label', label: 'wait:owner' };
const BODIES = {
  [BODY]: 'Fixed in abc1234. Thanks.',
  'bodies/settled.md': 'SETTLED by DL-27: answer-plan-findings.\nThe rule settles it.',
};

function threadBench(effects: readonly ResultEffect[]): Bench {
  return seedBench({
    state: 'green',
    pulls: [samplePull(PR)],
    reviewThreads: { [PR]: [HELD] },
    effects,
  });
}

function calls(bench: Bench, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

async function gathered(bench: Bench): Promise<Gathered | undefined> {
  const outcome = await run(gather(bench.deps, bench.input));
  return outcome.kind === 'ok' ? outcome.value : undefined;
}

function slow<A>(
  active: { now: number; peak: number },
  inner: Op<A, TrackerError>,
): Op<A, TrackerError> {
  return op<{ errors: TrackerError }>('slow-read')(async (ctx) => {
    active.now += 1;
    active.peak = Math.max(active.peak, active.now);
    await ctx.sleep(5);
    active.now -= 1;
    return ctx.use(inner);
  });
}

const HAND_OFF: readonly ResultEffect[] = Object.freeze([
  { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: 'bodies/ready.md' },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
]);
const READY = {
  'bodies/ready.md': `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`,
};

async function personMoves(bench: Bench): Promise<void> {
  await run(bench.tracker.addLabel(SAMPLE_ISSUE, 'stage:decide'));
  await run(bench.tracker.removeLabel(SAMPLE_ISSUE, 'stage:plan'));
}

describe('gather reuse: unit tests generated from this BDD description: Given a result with several effects, When no effect has written a fact since the last read, Then the snapshot of that read is reused and the tracker issue is read once (GRU-01); When a comment of the run lands, Then the held snapshot carries it and the next effect reads nothing again (GRU-02); When a label of the own issue is added, Then the held snapshot carries the label and no read follows (GRU-03); When the ownership gate runs for each effect, Then the claim refs are checked once per result (GRU-04); When the snapshot is gathered, Then the independent reads run at the same time (GRU-05); When one read fails, Then the gather fails and no partial snapshot is returned (GRU-06); When the push or a write of another issue lands, Then no snapshot is kept (GRU-07); When a swap releases the claim before it is written, Then the item is read again for the precheck and that snapshot is used for the swap (GRU-08); When a person moves the stage label after the first gather, Then the swap is refused before the release and the label stays (GRU-09); When the release takes longer than 15 seconds and a person moves the label in that time, Then the swap is refused too (GRU-10); When the effect is no move of the item, Then the carried item is used (GRU-11); When the key carryFacts is on and a new issue, a body or the draft state is written, Then the held snapshot carries it and no read follows (GRU-12, GRU-13), and with the key off, a snapshot over the limit, no write or no PR it is read again (GRU-14), and a stage label that a person moves after a carried write still stops the swap (GRU-15); When the remote head cannot be read and the run has no pushed head, Then the gather fails and nothing is written (GRU-4976-1), and a run with a pushed head goes on (GRU-4976-2)', () => {
  it('[GRU-01] a reply and a resolve of one result read the issue once (valid)', async () => {
    const bench = threadBench([reply, resolve]);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(calls(bench, 'dependencies')).toBe(1);
  });

  it('[GRU-02] a marker comment that lands is carried, so the next effect does not read the issue again (valid)', async () => {
    const bench = seedBench({
      state: 'plan',
      labels: ['stage:plan', 'wait:owner'],
      effects: [settled, removeWait],
    });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(calls(bench, 'dependencies')).toBe(1);
  });

  it('[GRU-03] add-label on the own issue patches the held labels and needs no new read (valid)', async () => {
    const g = await gathered(threadBench([]));
    expect(g).toBeDefined();
    if (g === undefined) return;
    const next = knownAfter(g, addWait, false);
    expect(next?.facts.labels).toContain('wait:owner');
    expect(next?.snapshot.issue.labels).toContain('wait:owner');
    expect(g.facts.labels).not.toContain('wait:owner');
    const gone = knownAfter(next, removeWait, false);
    expect(gone?.facts.labels).not.toContain('wait:owner');
  });

  it('[GRU-04] the claim refs are read by the gather and by one gate only for two effects (valid)', async () => {
    const bench = threadBench([reply, resolve]);
    await runBench(bench, BODIES);
    expect(calls(bench, 'claimRefs')).toBe(2);
  });

  it('[GRU-05] the independent reads of one gather run at the same time (valid)', async () => {
    const bench = threadBench([]);
    const active = { now: 0, peak: 0 };
    const { tracker } = bench.deps;
    const deps = {
      ...bench.deps,
      tracker: {
        ...tracker,
        issue: (n: number) => slow(active, tracker.issue(n)),
        comments: (n: number) => slow(active, tracker.comments(n)),
        dependencies: (n: number) => slow(active, tracker.dependencies(n)),
        claimRefs: () => slow(active, tracker.claimRefs()),
      },
    };
    const outcome = await run(gather(deps, bench.input));
    expect(outcome.kind).toBe('ok');
    expect(active.peak).toBeGreaterThanOrEqual(4);
  });

  it('[GRU-06] one failed read fails the whole gather and returns no snapshot (exceptional)', async () => {
    const bench = threadBench([]);
    bench.tracker.failNext('claimRefs', 'unrecognized');
    expect(await gathered(bench)).toBeUndefined();
  });

  it('[GRU-07] push, another issue and a done push keep no snapshot, a done label effect keeps it (invalid)', async () => {
    const bench = threadBench([]);
    const g = await gathered(bench);
    expect(g).toBeDefined();
    if (g === undefined) return;
    expect(knownAfter(g, { kind: 'push' }, false)).toBeUndefined();
    expect(knownAfter(g, { kind: 'push' }, true)).toBeUndefined();
    expect(knownAfter(g, { kind: 'add-label', label: 'x', issue: 99 }, false)).toBeUndefined();
    expect(knownAfter(g, settled, false)).toBeUndefined();
    expect(knownAfter(g, settled, true)).toBe(g);
    expect(knownAfter(undefined, reply, false)).toBeUndefined();
    expect(knownAfter(g, reply, false)).toBe(g);
  });

  it('[GRU-08] a swap that releases before it is written reads the item once more and reuses the snapshot of its precheck (valid)', async () => {
    const bench = seedBench({
      state: 'plan',
      effects: [
        { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: 'bodies/ready.md' },
        { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
      ],
    });
    const ready = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
    const end = await runBench(bench, { 'bodies/ready.md': ready });
    expect(end).toMatchObject({ kind: 'done', released: true });
    expect(bench.releases).toStrictEqual(['handoff']);
    expect(calls(bench, 'dependencies')).toBe(2);
  });

  it('[GRU-09] a stage label that a person moves after the first gather stops the swap before the release (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: HAND_OFF });
    bench.tracker.before('postComment', async () => personMoves(bench));
    const end = await runBench(bench, READY);
    expect(end).toMatchObject({ kind: 'failed', index: 1, cause: 'invalid-transition' });
    expect(bench.releases).toStrictEqual([]);
    expect(calls(bench, 'swapLabel')).toBe(0);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:decide']);
  });

  it('[GRU-10] a stage label that a person moves during a long release stops the swap (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: HAND_OFF });
    const release: Bench['deps']['release'] = (reason) => async (context) => {
      await bench.clock.advance(MOVE_AGE_MS + 1);
      await personMoves(bench);
      return bench.deps.release(reason)(context);
    };
    const end = await runBench({ ...bench, deps: { ...bench.deps, release } }, READY);
    expect(end).toMatchObject({ kind: 'failed', index: 1, cause: 'invalid-transition' });
    expect(calls(bench, 'swapLabel')).toBe(0);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:decide']);
  });

  it('[GRU-11] a swap and a close-issue drop the carried item, another effect keeps it, and an item over 15 seconds is not young (valid, invalid)', async () => {
    const g = await gathered(threadBench([]));
    expect(g).toBeDefined();
    if (g === undefined) return;
    const close: ResultEffect = { kind: 'close-issue', reason: 'completed', comment: 'x' };
    for (const effect of [...HAND_OFF.slice(1), close]) {
      expect(knownBefore(g, effect)).toBeUndefined();
    }
    expect(knownBefore(g, reply)).toBe(g);
    const { readAt } = g.snapshot;
    expect(youngOf(g, readAt + MOVE_AGE_MS)).toBe(g);
    expect(youngOf(g, readAt + MOVE_AGE_MS + 1)).toBeUndefined();
    expect(youngOf(undefined, readAt)).toBeUndefined();
  });

  const NEW_BODY = `${samplePull(PR).body}\nOne more line.`;
  const landedAt = (at: number, body = NEW_BODY) => ({ body, receipt: {}, author: 'octo', at });
  const editPull: ResultEffect = { kind: 'edit-pr-body', bodyFile: 'bodies/pr.md' };

  it('[GRU-12] with carryFacts a new body of the PR needs no second read, and with the key off the item is read again (valid, invalid)', async () => {
    const readsWith = async (carryFacts: boolean): Promise<number> => {
      const bench = seedBench({
        state: 'plan',
        labels: ['stage:plan', 'wait:owner'],
        pulls: [samplePull(PR)],
        run: { pull: PR },
        effects: [editPull, settled],
      });
      const end = await runBench(
        { ...bench, deps: { ...bench.deps, carryFacts } },
        { ...BODIES, 'bodies/pr.md': NEW_BODY },
      );
      expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
      return calls(bench, 'dependencies');
    };
    expect(await readsWith(true)).toBe(1);
    expect(await readsWith(false)).toBe(2);
  });

  it('[GRU-13] the carried snapshot holds the new body of the PR or the issue and the new draft state, and a new issue changes nothing (valid)', async () => {
    const g = await gathered(threadBench([]));
    expect(g).toBeDefined();
    if (g === undefined) return;
    const landed = landedAt(g.snapshot.readAt);
    const pulled = carriedAfter(g, editPull, false, landed);
    expect(pulled?.facts.prBody).toBe(NEW_BODY);
    expect(pulled?.snapshot.pull?.body).toBe(NEW_BODY);
    const issue = carriedAfter(g, { kind: 'edit-issue-body', bodyFile: 'x' }, false, landed);
    expect(issue?.snapshot.issue.body).toBe(NEW_BODY);
    expect(carriedAfter(g, { kind: 'convert-pr-to-draft' }, false, landed)?.facts.prDraft).toBe(
      true,
    );
    expect(carriedAfter(g, { kind: 'mark-pr-ready' }, false, landed)?.facts.prDraft).toBe(false);
    const filed: ResultEffect = {
      kind: 'file-issue',
      id: 'a',
      title: 'A task',
      bodyFile: 'x',
      labels: [],
    };
    expect(carriedAfter(g, filed, false, landed)).toBe(g);
  });

  it('[GRU-14] no write, a snapshot over the limit, an item with no PR and a push carry nothing (invalid, exceptional)', async () => {
    const g = await gathered(threadBench([]));
    expect(g).toBeDefined();
    if (g === undefined) return;
    const { readAt } = g.snapshot;
    expect(carriedAfter(g, editPull, false, undefined)).toBeUndefined();
    expect(carriedAfter(g, editPull, false, landedAt(readAt + CARRY_LIMIT_MS + 1))).toBeUndefined();
    const bare = { ...g, snapshot: { ...g.snapshot, pull: undefined } };
    expect(carriedAfter(bare, editPull, false, landedAt(readAt))).toBeUndefined();
    expect(carriedAfter(undefined, editPull, false, landedAt(readAt))).toBeUndefined();
    expect(carriedAfter(g, { kind: 'push' }, false, landedAt(readAt))).toBeUndefined();
  });

  it('[GRU-15] with carryFacts a stage label that a person moves during the write of a new body still stops the swap before the release (exceptional)', async () => {
    const [ready, swap] = HAND_OFF;
    expect(ready).toBeDefined();
    expect(swap).toBeDefined();
    if (ready === undefined || swap === undefined) return;
    const bench = seedBench({
      state: 'plan',
      pulls: [samplePull(PR)],
      run: { pull: PR },
      effects: [ready, editPull, swap],
    });
    bench.tracker.before('editPullBody', async () => personMoves(bench));
    const end = await runBench(
      { ...bench, deps: { ...bench.deps, carryFacts: true } },
      { ...READY, 'bodies/pr.md': NEW_BODY },
    );
    expect(end).toMatchObject({ kind: 'failed', index: 2, cause: 'invalid-transition' });
    expect(bench.releases).toStrictEqual([]);
    expect(calls(bench, 'editPullBody')).toBe(1);
    expect(calls(bench, 'swapLabel')).toBe(0);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:decide']);
  });

  it('[GRU-4976-1] a remote head that cannot be read is retried, then the result is kept for a later finish and nothing is written (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: HAND_OFF, run: { head: 'none' } });
    for (let left = 0; left < BUDGETS.outage; left += 1) {
      bench.git.failNext('remoteHead', '', 'git ls-remote: timed out');
    }
    const end = await runBench(bench, READY);
    expect(end).toMatchObject({ kind: 'kept', index: 0, cause: 'snapshot-unreadable' });
    expect(calls(bench, 'postComment')).toBe(0);
    expect(calls(bench, 'swapLabel')).toBe(0);
    expect(bench.releases).toStrictEqual([]);
  });

  it('[GRU-4976-2] a remote head that cannot be read does not stop a run that knows the head of its own push (valid)', async () => {
    const bench = seedBench({ state: 'plan', run: { head: 'a'.repeat(40) } });
    bench.git.failNext('remoteHead', '', 'git ls-remote: timed out');
    expect((await gathered(bench))?.facts.pushedHead).toBe('a'.repeat(40));
  });
});

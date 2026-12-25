import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import type { OwnerProof, OwnerStanding } from '@better-effect/zf-ports';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { CARRY_LIMIT_MS, knownAfter } from '../src/effect-known.ts';
import type { Landed } from '../src/effect-known.ts';
import { gather } from '../src/effect-gather.ts';
import { LEASE_MARGIN_MS, PROOF_AGE_MS, ownerProven } from '../src/owner-proof.ts';
import { claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { ok, panic, run } from '@better-effect/kernel';

const LONG_LEASE = SAMPLE_TIME + 30 * 60_000;
const OTHER = 'octo/other/w9@20261218T095930Z';
const TAKEN = Object.freeze({
  ...claimComment(950, OTHER),
  createdAt: '2026-12-18T10:00:30Z',
  updatedAt: '2026-12-18T10:00:30Z',
});
const NOTE: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'settled',
  bodyFile: 'bodies/note.md',
};
const BODIES = {
  'bodies/note.md': 'SETTLED by DL-27: answer-plan-findings.\nThe rule settles it.',
  'review.json': '{}',
  'bodies/ready.md': `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`,
};
const HAND_OFF: readonly ResultEffect[] = Object.freeze([
  { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: 'bodies/ready.md' },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
]);

const ALWAYS_FRESH: readonly (readonly [string, ResultEffect])[] = Object.freeze(
  (
    [
      { kind: 'push' },
      { kind: 'swap-state-label', from: 'plan', to: 'red', row: 'a-row-with-no-release' },
      { kind: 'close-issue', reason: 'completed', comment: 'Verified: done' },
      { kind: 'queue-pr' },
      { kind: 'enqueue-pr' },
      { kind: 'update-branch' },
      { kind: 'verdict-status', state: 'success', description: 'fine' },
      { kind: 'review', file: 'review.json' },
      { kind: 'mark-pr-ready' },
      { kind: 'convert-pr-to-draft' },
      { kind: 'dismiss-review', review: 11, message: 'old commit' },
    ] satisfies readonly ResultEffect[]
  ).map((effect) => [effect.kind, effect] as const),
);

async function begun(effect: ResultEffect): Promise<Bench> {
  const bench = withProof(seedBench({ state: 'plan', effects: [effect] }), {
    at: SAMPLE_TIME,
    leaseEnd: LONG_LEASE,
  });
  const intent = { index: 0, phase: 'intent', kind: effect.kind, at: 't', receipt: {} };
  const ledger = `${JSON.stringify(intent)}\n`;
  await run(bench.files.runs.write(bench.runDir, 'effects.jsonl', ledger));
  bench.tracker.before('comments', () => undefined);
  bench.tracker.before('comments', () => {
    bench.tracker.addComment(SAMPLE_ISSUE, TAKEN);
  });
  return bench;
}

function proven(
  proof: OwnerProof | undefined,
  over: {
    readonly released?: boolean;
    readonly remaining?: number;
    readonly now?: number;
    readonly standing?: OwnerStanding;
  } = {},
): boolean {
  return ownerProven(
    {
      clock: { now: () => over.now ?? SAMPLE_TIME },
      proof: () => proof,
      standing: () => over.standing ?? 'sound',
      tracker: {
        budget: () => ({
          limit: 5000,
          remaining: over.remaining ?? 4000,
          resetAt: 0,
          low: false,
        }),
      },
    },
    {
      finish: {
        released: over.released ?? false,
        worktreeRemoved: false,
        tracePosted: false,
        cleared: false,
      },
    },
  );
}

function withProof(bench: Bench, proof: OwnerProof): Bench {
  return { ...bench, deps: { ...bench.deps, proof: () => proof, standing: () => 'sound' } };
}

function calls(bench: Bench, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

describe('owner proof: unit tests generated from this BDD description: Given a beat that verified the claim, When the proof is young and the lease has a margin, Then an effect needs no owner read (OPF-01, OPF-03); When the proof is old, the margin is small, the claim is released or the budget of the tracker is used up, Then the owner is read (OPF-02); When an effect moves the item or its PR, Then the owner is read each time (OPF-04), and other effects make no read (OPF-12); When another run took the claim, Then no effect is written (OPF-05, OPF-06); When the tracker is down, Then the run waits for the owner as before (OPF-07); When a comment of the run lands, Then the held item carries it (OPF-08), but not after 60 seconds or without a receipt (OPF-09); When the beat withdraws its proof between two effects, Then the proof of an old gate is not enough and the owner is read again (OPF-10); When the run has no beat, Then each effect reads the owner (OPF-11)', () => {
  it('[OPF-01] a young proof with a margin is enough, up to both limits (valid)', () => {
    expect(proven({ at: SAMPLE_TIME, leaseEnd: LONG_LEASE })).toBe(true);
    expect(proven({ at: SAMPLE_TIME - PROOF_AGE_MS, leaseEnd: LONG_LEASE })).toBe(true);
    expect(proven({ at: SAMPLE_TIME, leaseEnd: SAMPLE_TIME + LEASE_MARGIN_MS })).toBe(true);
  });

  it('[OPF-02] no proof, an old proof, a small margin, a release and an empty budget need a read (invalid)', () => {
    const good = { at: SAMPLE_TIME, leaseEnd: LONG_LEASE };
    expect(proven(undefined)).toBe(false);
    expect(proven({ ...good, at: SAMPLE_TIME - PROOF_AGE_MS - 1 })).toBe(false);
    expect(proven({ ...good, at: SAMPLE_TIME + 1 })).toBe(false);
    expect(proven({ ...good, leaseEnd: SAMPLE_TIME + LEASE_MARGIN_MS - 1 })).toBe(false);
    expect(proven({ ...good, leaseEnd: Number.NaN })).toBe(false);
    expect(proven(good, { released: true })).toBe(false);
    expect(proven(good, { remaining: 0 })).toBe(false);
    expect(proven(good, { standing: 'broken' })).toBe(false);
    expect(proven(good, { standing: 'lost' })).toBe(false);
  });

  it('[OPF-03] a comment with a proof reads the comments once, in the gather (valid)', async () => {
    const bench = withProof(seedBench({ state: 'plan', effects: [NOTE] }), {
      at: SAMPLE_TIME,
      leaseEnd: LONG_LEASE,
    });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    const plain = seedBench({ state: 'plan', effects: [NOTE] });
    expect(await runBench(plain, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(calls(bench, 'comments')).toBe(1);
    expect(calls(plain, 'comments')).toBe(3);
  });

  it.each(ALWAYS_FRESH)(
    '[OPF-04] %s reads the owner also with a good proof, so a takeover after the gather stops it (exceptional)',
    async (_kind, effect) => {
      const bench = await begun(effect);
      expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'ownership-lost', index: 0 });
      expect(calls(bench, 'comments')).toBe(2);
      expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toStrictEqual([]);
    },
  );

  it('[OPF-12] an add-label with a good proof makes no owner read of its own (valid)', async () => {
    const bench = await begun({ kind: 'add-label', label: 'wait:owner' });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(calls(bench, 'comments')).toBe(1);
  });

  it('[OPF-05] a claim that another run took ends the run with no write, although the proof is good (invalid)', async () => {
    const bench = withProof(
      seedBench({
        state: 'plan',
        effects: [NOTE],
        comments: [{ ...claimComment(901, OTHER), createdAt: '2026-12-18T09:59:30Z' }],
      }),
      { at: SAMPLE_TIME, leaseEnd: LONG_LEASE },
    );
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'ownership-lost', index: 0 });
    expect(calls(bench, 'postComment')).toBe(0);
  });

  it('[OPF-06] a takeover during a release that succeeds is seen by the fresh gate before the swap (exceptional)', async () => {
    const bench = withProof(seedBench({ state: 'plan', effects: HAND_OFF }), {
      at: SAMPLE_TIME,
      leaseEnd: LONG_LEASE,
    });
    const deps = {
      ...bench.deps,
      release: () => async () => {
        bench.tracker.addComment(SAMPLE_ISSUE, TAKEN);
        return Promise.resolve(ok('released' as const));
      },
    };
    const end = await runBench({ ...bench, deps }, BODIES);
    expect(end).toMatchObject({ kind: 'ownership-lost', index: 1 });
    expect(calls(bench, 'swapLabel')).toBe(0);
  });

  it('[OPF-07] a tracker that is down gives an unknown owner and no write (exceptional)', async () => {
    const bench = withProof(seedBench({ state: 'plan', effects: [NOTE] }), {
      at: SAMPLE_TIME,
      leaseEnd: LONG_LEASE,
    });
    for (let count = 0; count < 12; count += 1) bench.tracker.failNext('comments', 'outage');
    const end = await runBench(bench, BODIES);
    expect(end.kind).toBe('failed-no-write');
    expect(calls(bench, 'postComment')).toBe(0);
  });

  it('[OPF-08] a posted marker is in the held item for the next comment, and the swap reads the item again (valid)', async () => {
    const bench = withProof(seedBench({ state: 'plan', effects: [NOTE, ...HAND_OFF] }), {
      at: SAMPLE_TIME,
      leaseEnd: LONG_LEASE,
    });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 3 });
    expect(calls(bench, 'dependencies')).toBe(2);
  });

  it('[OPF-09] an old item, a missing receipt and a comment on another issue keep nothing (invalid)', async () => {
    const bench = seedBench({ state: 'plan' });
    const read = await run(gather(bench.deps, bench.input));
    if (read.kind !== 'ok') return panic(new Error('the gather failed'));
    const g = read.value;
    const landed: Landed = {
      body: BODIES['bodies/ready.md'],
      receipt: { comment: 950, url: 'https://github.com/x/y/issues/1#issuecomment-950' },
      author: 'octo',
      at: SAMPLE_TIME,
    };
    const next = knownAfter(g, NOTE, false, landed);
    expect(next?.facts.markers.map((marker) => marker.key)).toContain('plan-ready');
    expect(next?.snapshot.issueComments.at(-1)?.id).toBe(950);
    expect(knownAfter(next, NOTE, false, landed)?.snapshot.issueComments).toHaveLength(
      next?.snapshot.issueComments.length ?? -1,
    );
    const late = { ...landed, at: SAMPLE_TIME + CARRY_LIMIT_MS + 1 };
    expect(knownAfter(g, NOTE, false, late)).toBeUndefined();
    expect(knownAfter(g, NOTE, false, { ...landed, receipt: {} })).toBeUndefined();
    expect(knownAfter(g, { ...NOTE, issue: SAMPLE_ISSUE + 1 }, false, landed)).toBeUndefined();
    expect(knownAfter(g, { ...NOTE, on: 'pr' }, false, landed)).toBeUndefined();
  });

  it('[OPF-10] a beat that loses its standing in the middle of the chain stops the use of an older gate proof (exceptional)', async () => {
    for (const standing of ['broken', 'lost'] as const) {
      const bench = seedBench({ state: 'plan', effects: [NOTE, NOTE, NOTE] });
      let beat: OwnerStanding = 'sound';
      bench.tracker.before('postComment', () => undefined);
      bench.tracker.before('postComment', () => {
        beat = standing;
        bench.tracker.addComment(SAMPLE_ISSUE, TAKEN);
      });
      const deps = { ...bench.deps, proof: () => undefined, standing: () => beat };
      const end = await runBench({ ...bench, deps }, BODIES);
      expect(end).toMatchObject({ kind: 'ownership-lost', index: 2 });
      expect(calls(bench, 'postComment')).toBe(2);
    }
  });

  it('[OPF-11] a run with no beat reads the owner before each effect (invalid)', async () => {
    const bench = seedBench({ state: 'plan', effects: [NOTE, NOTE] });
    bench.tracker.before('postComment', () => {
      bench.tracker.addComment(SAMPLE_ISSUE, TAKEN);
    });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'ownership-lost', index: 1 });
  });
});

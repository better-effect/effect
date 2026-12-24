import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { GATE_AGE_MS } from '../src/effect-recheck.ts';
import { claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { SAMPLE_ISSUE, SAMPLE_TIME, samplePull } from '@better-effect/zf-testkit';

const ISSUE = SAMPLE_ISSUE;
const OTHER_RUN = 'someone/else/slot@20261218T095500Z';
const note: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'none',
  bodyFile: 'bodies/0.md',
};

function postsOf(bench: ReturnType<typeof seedBench>): number {
  return bench.tracker.calls.filter((call) => call.method === 'postComment').length;
}

function ambiguous(bench: ReturnType<typeof seedBench>, then: () => void): void {
  bench.tracker.before('postComment', then);
  bench.tracker.failNext('postComment', 'ambiguous-write', { applied: false });
}

const WAIT: ResultEffect = { kind: 'add-label', label: 'wait:owner' };

function methodsOf(bench: Bench, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

function taken(bench: Bench): void {
  bench.tracker.addComment(ISSUE, {
    ...claimComment(950, OTHER_RUN),
    createdAt: '2026-12-18T10:00:30Z',
    updatedAt: '2026-12-18T10:00:30Z',
  });
}

function withSoundBeat(bench: Bench): Bench {
  const proof = { at: SAMPLE_TIME, leaseEnd: SAMPLE_TIME + 30 * 60_000 };
  return { ...bench, deps: { ...bench.deps, proof: () => proof, standing: () => 'sound' } };
}

function waiting(bench: Bench, then: () => void): Bench {
  const wait: Bench['deps']['wait'] = () => {
    then();
    return 0;
  };
  return { ...bench, deps: { ...bench.deps, wait } };
}

describe('retry with the owner read: unit tests generated from this BDD description: Given a write whose answer was lost and that the read-back does not find, When the effect would send it again, Then the owner is read first: a lost owner ends the run as ownership-lost with no second write (AMR-01), a verified owner sends the write again (AMR-02), and an owner read that is used up ends the effect without a second write (AMR-03); Given a write that failed and waits for its next attempt, When another run takes the claim in that wait, Then the owner is read before the next attempt and nothing is written (AMR-04), also for an effect with a good proof of an always-fresh kind (AMR-05), and an owner that cannot be read ends the effect with no write (AMR-06); When a slow gather makes the gate old, Then the first attempt reads the owner too (AMR-07); When a good proof stands, Then a retry of another kind makes no read (AMR-08)', () => {
  it('[AMR-01] an ambiguous write that is not found and an owner that is lost ends ownership-lost with no second write (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: [note] });
    ambiguous(bench, () => {
      bench.tracker.addComment(ISSUE, {
        ...claimComment(950, OTHER_RUN),
        author: 'someone',
        createdAt: '2026-12-18T10:00:30Z',
        updatedAt: '2026-12-18T10:00:30Z',
      });
    });
    const end = await runBench(bench, { 'bodies/0.md': 'a note' });
    expect(end).toMatchObject({ kind: 'ownership-lost', index: 0 });
    expect(postsOf(bench)).toBe(1);
  });

  it('[AMR-02] an ambiguous write that is not found and an owner that is verified is sent again (valid)', async () => {
    const bench = seedBench({ state: 'plan', effects: [note] });
    ambiguous(bench, () => undefined);
    const end = await runBench(bench, { 'bodies/0.md': 'a note' });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(postsOf(bench)).toBe(2);
  });

  it('[AMR-03] an owner read that is used up ends the effect with no second write (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: [note] });
    ambiguous(bench, () => {
      for (let n = 0; n < 4; n += 1) bench.tracker.failNext('comments', 'outage');
    });
    const end = await runBench(bench, { 'bodies/0.md': 'a note' });
    expect(end).toMatchObject({ kind: 'kept', cause: 'outage' });
    expect(postsOf(bench)).toBe(1);
  });

  it('[AMR-04] a takeover in the wait after a rate limit stops the next attempt (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: [WAIT] });
    bench.tracker.failNext('addLabel', 'rate-limited');
    const slow = waiting(bench, () => {
      taken(bench);
    });
    expect(await runBench(slow)).toMatchObject({ kind: 'ownership-lost', index: 0 });
    expect(methodsOf(bench, 'addLabel')).toBe(1);
  });

  it('[AMR-05] an always-fresh effect reads the owner before each new attempt, also with a good proof (exceptional)', async () => {
    const seed = {
      state: 'green' as const,
      pulls: [samplePull(7)],
      effects: [{ kind: 'convert-pr-to-draft' as const }],
    };
    const bench = seedBench(seed);
    bench.tracker.failNext('convertToDraft', 'outage');
    const slow = waiting(withSoundBeat(bench), () => {
      taken(bench);
    });
    expect(await runBench(slow)).toMatchObject({ kind: 'ownership-lost', index: 0 });
    expect(methodsOf(bench, 'convertToDraft')).toBe(1);
  });

  it('[AMR-06] an owner that cannot be read before the next attempt ends failed-no-write (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: [WAIT] });
    bench.tracker.failNext('addLabel', 'outage');
    let waits = 0;
    const slow = waiting(bench, () => {
      waits += 1;
      if (waits > 1) return;
      for (let n = 0; n < 4; n += 1) bench.tracker.failNext('comments', 'outage');
    });
    expect(await runBench(slow)).toMatchObject({ kind: 'failed-no-write', index: 0 });
    expect(methodsOf(bench, 'addLabel')).toBe(1);
  });

  it('[AMR-07] a takeover while the read of the item takes more than 10 seconds stops the first attempt (exceptional)', async () => {
    const bench = seedBench({ state: 'plan', effects: [note, WAIT] });
    bench.tracker.before('dependencies', () => undefined);
    bench.tracker.before('dependencies', async () => {
      await bench.clock.advance(GATE_AGE_MS + 1);
      taken(bench);
    });
    const other: ResultEffect = { ...note, issue: ISSUE + 1 };
    const seeded = { ...bench.input, result: { ...bench.input.result, effects: [other, WAIT] } };
    const end = await runBench({ ...bench, input: seeded }, { 'bodies/0.md': 'a note' });
    expect(end).toMatchObject({ kind: 'ownership-lost', index: 1 });
    expect(methodsOf(bench, 'addLabel')).toBe(0);
  });

  it('[AMR-08] a retry with a good proof makes no owner read (valid)', async () => {
    const bench = seedBench({ state: 'plan', effects: [WAIT] });
    bench.tracker.failNext('addLabel', 'outage');
    expect(await runBench(withSoundBeat(bench))).toMatchObject({ kind: 'done' });
    expect(methodsOf(bench, 'addLabel')).toBe(2);
    expect(methodsOf(bench, 'comments')).toBe(1);
  });
});

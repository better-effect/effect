import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { startBeat } from '@better-effect/zf-claims';
import type { BeatHandle } from '@better-effect/zf-claims';
import { isoOf } from '@better-effect/zf-model';
import type { ResultEffect } from '@better-effect/zf-model';
import { DEFAULT_RETRY } from '@better-effect/zf-process-rules';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_TIME,
  fakeSessionHost,
} from '@better-effect/zf-testkit';
import { CLAIM_ID, claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

const MIN = 60_000;
const LEASE_MS = 30 * MIN;
const OTHER = 'octo/other/w9@20261218T095930Z';
const NOTE: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'none',
  bodyFile: 'bodies/note.md',
};
const BODIES = { 'bodies/note.md': 'a note' };

interface Rig {
  readonly bench: Bench;
  readonly beat: BeatHandle;
}

function rigOf(leaseMs: number): Rig {
  const bench = seedBench({
    state: 'plan',
    effects: [NOTE, NOTE],
    run: { leaseUntil: isoOf(SAMPLE_TIME + leaseMs) },
  });
  const { deps, input, tracker } = bench;
  const beat = startBeat({
    slot: input.slot,
    runId: input.run.runId,
    issue: input.run.issue,
    state: 'plan',
    ref: input.run.claimRef,
    claimCommentId: CLAIM_ID,
    fields: { worker: SAMPLE_AGENT, model: SAMPLE_MODEL },
    progress: () => ({ step: 'write', head: 'none' }),
    tracker,
    git: bench.git,
    core: fakeSessionHost(),
    clock: bench.clock,
    log: bench.log,
    cell: bench.cell,
    leaseMs: LEASE_MS,
    retry: DEFAULT_RETRY,
    breakerMs: 5 * MIN,
    onEnd: () => undefined,
  });
  const proof = { proof: () => beat.proof?.(), standing: () => beat.standing?.() };
  return { bench: { ...bench, deps: { ...deps, ...proof } }, beat };
}

function taken(bench: Bench): void {
  bench.tracker.addComment(SAMPLE_ISSUE, {
    ...claimComment(950, OTHER),
    createdAt: isoOf(bench.clock.now()),
    updatedAt: isoOf(bench.clock.now()),
  });
}

function posts(bench: Bench): number {
  return bench.tracker.calls.filter((call) => call.method === 'postComment').length;
}

function reads(bench: Bench): number {
  return bench.tracker.calls.filter((call) => call.method === 'comments').length;
}

describe('the owner over a lapsed lease: unit tests generated from this BDD description: Given a real beat beside a chain of effects, When the lease holds and the beat is clean, Then the chain reads the owner once (OLP-01); When a late beat renewed a lapsed lease and another run then takes the claim, Then the next effect is not written, although the lease end in the state is new (OLP-02); When the beat read in time and its edit landed after the lease end, Then the same holds (OLP-03); When a beat fails in the middle of the chain and another run takes the claim, Then the proof of the earlier gate does not carry the next effect (OLP-04); When a clean beat follows the late one, Then the chain needs no read for each effect again (OLP-05)', () => {
  it('[OLP-01] a clean beat carries two effects with no gate (valid)', async () => {
    const { bench, beat } = rigOf(LEASE_MS);
    await run(beat.beatNow());
    const before = reads(bench);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(reads(bench) - before).toBe(1);
    beat.stop();
  });

  it('[OLP-02] a late beat over a lapsed lease lets no gate store a proof, so a takeover between two effects is seen (exceptional)', async () => {
    const { bench, beat } = rigOf(2 * MIN);
    await bench.clock.advance(3 * MIN);
    expect(await run(beat.beatNow())).toMatchObject({ kind: 'ok', value: { kind: 'beaten' } });
    bench.tracker.before('postComment', () => {
      taken(bench);
    });
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'ownership-lost', index: 1 });
    expect(posts(bench)).toBe(1);
    beat.stop();
  });

  it('[OLP-03] a beat that reads one second before the lease end and edits 20 seconds after it gives no proof, so a takeover is seen (exceptional)', async () => {
    const { bench, beat } = rigOf(2 * MIN);
    await bench.clock.advance(2 * MIN - 1000);
    bench.tracker.before('editComment', async () => bench.clock.advance(21_000));
    expect(await run(beat.beatNow())).toMatchObject({ kind: 'ok', value: { kind: 'beaten' } });
    expect(beat.proof?.()).toBeUndefined();
    bench.tracker.before('postComment', () => {
      taken(bench);
    });
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'ownership-lost', index: 1 });
    expect(posts(bench)).toBe(1);
    beat.stop();
  });

  it('[OLP-04] a beat that fails between two effects withdraws the proof of the first gate (exceptional)', async () => {
    const { bench, beat } = rigOf(LEASE_MS);
    bench.tracker.before('postComment', async () => {
      bench.tracker.failNext('comments', 'outage');
      await run(beat.beatNow());
      taken(bench);
    });
    const end = await runBench(bench, BODIES);
    expect(beat.ownership()).toBe('unknown');
    expect(end).toMatchObject({ kind: 'ownership-lost', index: 1 });
    expect(posts(bench)).toBe(1);
    beat.stop();
  });

  it('[OLP-05] a clean beat after the late one gives a proof again (valid)', async () => {
    const { bench, beat } = rigOf(2 * MIN);
    await bench.clock.advance(3 * MIN);
    await run(beat.beatNow());
    await bench.clock.advance(MIN);
    await run(beat.beatNow());
    expect(beat.standing?.()).toBe('sound');
    const before = reads(bench);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(reads(bench) - before).toBe(1);
    beat.stop();
  });
});

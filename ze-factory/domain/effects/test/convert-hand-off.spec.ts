import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { draftHandOffProblem } from '../src/effect-draft.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import { SAMPLE_AGENT, SAMPLE_MODEL, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { openPull, PULL } from './review-kit.ts';

const READY = `GREEN READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`;
const CONVERT: ResultEffect = { kind: 'convert-pr-to-draft' };
const MARKER: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'implementation-ready',
  bodyFile: 'bodies/ready.md',
};
const SWAP: ResultEffect = {
  kind: 'swap-state-label',
  from: 'green',
  to: 'code-review',
  row: 'green-handoff',
};
const WHY =
  'convert-pr-to-draft cannot go with a hand-off to code review: code review needs a PR that is ready for review';
const WRITES = ['convertToDraft', 'postComment', 'markReady', 'swapLabel', 'labelPull'];

function seedOf(effects: readonly ResultEffect[]): ReturnType<typeof seedBench> {
  return seedBench({
    state: 'green',
    labels: ['stage:green'],
    effects,
    pulls: [{ ...openPull(), draft: false }],
    run: { pull: PULL },
  });
}

function writesOf(bench: ReturnType<typeof seedBench>): readonly string[] {
  return bench.tracker.calls.map((call) => call.method).filter((m) => WRITES.includes(m));
}

describe('draft hand-off rule: unit tests generated from this BDD description: Given a green result, When it converts the PR to draft and also hands the item to code review, Then the runner refuses before any write; and a hand-off back to plan or a conversion in red stays allowed', () => {
  it('[EFDH-01] a conversion after a GREEN READY marker is refused with no write (invalid)', async () => {
    const bench = seedOf([MARKER, CONVERT]);
    const end = await runBench(bench, { 'bodies/ready.md': READY });
    expect(end).toStrictEqual({ kind: 'refused', index: 1, why: WHY });
    expect(writesOf(bench)).toStrictEqual([]);
    expect(bench.tracker.pullOf(PULL)?.draft).toBe(false);
  });

  it('[EFDH-02] a conversion before a GREEN READY marker is refused with no write (invalid)', async () => {
    const bench = seedOf([CONVERT, MARKER]);
    const end = await runBench(bench, { 'bodies/ready.md': READY });
    expect(end).toStrictEqual({ kind: 'refused', index: 0, why: WHY });
    expect(writesOf(bench)).toStrictEqual([]);
    expect(bench.tracker.pullOf(PULL)?.draft).toBe(false);
  });

  it('[EFDH-03] a marker, a swap to code-review and a conversion is refused before the first write (invalid)', async () => {
    const bench = seedOf([MARKER, SWAP, CONVERT]);
    const end = await runBench(bench, { 'bodies/ready.md': READY });
    expect(end).toStrictEqual({ kind: 'refused', index: 2, why: WHY });
    expect(writesOf(bench)).toStrictEqual([]);
  });

  it('[EFDH-04] a swap to code-review before its marker is refused by the row, so the conversion never runs (invalid)', async () => {
    const bench = seedOf([SWAP, CONVERT]);
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'refused', index: 0 });
    expect(writesOf(bench)).toStrictEqual([]);
  });

  it('[EFDH-05] a mark-pr-ready after a conversion makes the PR ready again for the marker (valid)', async () => {
    const bench = seedOf([CONVERT, { kind: 'mark-pr-ready' }, MARKER]);
    const end = await runBench(bench, { 'bodies/ready.md': READY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 3 });
    expect(bench.tracker.pullOf(PULL)?.draft).toBe(false);
  });

  it('[EFDH-10] a mark-pr-ready of a draft PR makes it ready for the marker that follows (valid)', async () => {
    const bench = seedBench({
      state: 'green',
      labels: ['stage:green'],
      effects: [{ kind: 'mark-pr-ready' }, MARKER],
      pulls: [{ ...openPull(), draft: true }],
      run: { pull: PULL },
    });
    const end = await runBench(bench, { 'bodies/ready.md': READY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(bench.tracker.pullOf(PULL)?.draft).toBe(false);
  });

  it('[EFDH-06] a conversion that goes with a swap from green to plan is allowed (valid)', () => {
    const back: ResultEffect = {
      kind: 'swap-state-label',
      from: 'green',
      to: 'plan',
      row: 'green-plan-gap',
    };
    expect(draftHandOffProblem('green', [CONVERT, back], 0)).toBeUndefined();
  });

  it('[EFDH-07] a conversion alone in green or red is allowed (valid)', () => {
    expect(draftHandOffProblem('green', [CONVERT], 0)).toBeUndefined();
    expect(draftHandOffProblem('red', [CONVERT], 0)).toBeUndefined();
  });

  it('[EFDH-08] a conversion that goes with a hand-off in red is allowed, as the red hand-off PR is a draft (valid)', () => {
    const handOff: ResultEffect = {
      kind: 'swap-state-label',
      from: 'red',
      to: 'red-review',
      row: 'red-handoff',
    };
    expect(draftHandOffProblem('red', [CONVERT, handOff], 0)).toBeUndefined();
  });

  it('[EFDH-09] only a green hand-off to code review is refused (exceptional)', () => {
    expect(draftHandOffProblem('green', [MARKER, CONVERT], 1)).toBe(WHY);
    expect(draftHandOffProblem('green', [SWAP, CONVERT], 1)).toBe(WHY);
    expect(draftHandOffProblem('green', [], 0)).toBeUndefined();
    const ready: ResultEffect = { kind: 'mark-pr-ready' };
    expect(draftHandOffProblem('green', [CONVERT, ready, MARKER], 0)).toBeUndefined();
    expect(draftHandOffProblem('green', [MARKER, ready, CONVERT], 2)).toBe(WHY);
  });
});

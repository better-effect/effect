import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
import { SAMPLE_AGENT, SAMPLE_MODEL, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { classProblem } from '../src/effect-finding-class.ts';
import { again, openPull, review, reviewSeed, verdict, writes } from './review-kit.ts';

function earlier(round: number): TrackerComment {
  const at = `2026-12-18T0${String(round)}:00:00Z`;
  return {
    ...claimComment(600 + round),
    createdAt: at,
    updatedAt: at,
    body: `VERDICT: CHANGES_REQUESTED\nROUND: ${String(round)}\nstage=code-review round=${String(round)} reviewer=x model=m sha=${SAMPLE_SHA}`,
  };
}

function verdictOf(round: number, finding: string): string {
  return `VERDICT: CHANGES_REQUESTED\nROUND: ${String(round)}\nstage=code-review round=${String(round)} reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}\n\n${finding}`;
}

function benchOf(round: number, effects: readonly ResultEffect[]): Bench {
  const comments = Array.from({ length: round - 1 }, (_each, at) => earlier(at + 1));
  return seedBench(reviewSeed(effects, { pulls: [openPull()], comments }));
}

function bodies(round: number, finding: string, inline: string): Readonly<Record<string, string>> {
  return {
    'bodies/verdict.md': verdictOf(round, finding),
    'review.json': JSON.stringify({
      commit_id: SAMPLE_SHA,
      event: 'COMMENT',
      body: '',
      comments: [{ path: 'a.ts', line: 1, side: 'RIGHT', body: inline }],
    }),
  };
}

const BOTH: readonly ResultEffect[] = [review, verdict];

describe('the class of a finding from round 3: unit tests generated from this BDD description: Given a verdict that requests changes, When it is round 3 or later and no finding has a class tag, Then the runner refuses it before any write and names the five classes (RVC-01), a tag in the verdict or in the review file of the same result lets it pass (RVC-02), a verdict before round 3 needs no class (RVC-03), and a bare [fix] is no class, but an open [decision] is (RVC-04)', () => {
  it('[RVC-01] round 3 with no class is refused with no write, and the same result with a class is posted (invalid, valid)', async () => {
    const bench = benchOf(3, BOTH);
    const end = await runBench(bench, bodies(3, '[fix] a.ts:1 wrong', 'a nit'));
    expect(end).toMatchObject({ kind: 'refused', index: 1 });
    expect(end.kind === 'refused' ? end.why : '').toContain('[fix:latest-change]');
    expect(writes(bench)).toStrictEqual([]);
    const repaired = benchOf(3, BOTH);
    const done = await runBench(repaired, bodies(3, '[fix:bug] a.ts:1 wrong', 'a nit'));
    expect(done).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect((await again(repaired, BOTH))?.kind).toBe('done');
  });

  it('[RVC-02] [regression] a class in a line comment of the review file is enough, because code findings stand on their lines (valid)', async () => {
    const bench = benchOf(4, BOTH);
    const end = await runBench(bench, bodies(4, 'see the lines', '[fix:unfixed] still wrong'));
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
  });

  it('[RVC-03] [regression] round 2 needs no class (valid)', async () => {
    const bench = benchOf(2, BOTH);
    const end = await runBench(bench, bodies(2, 'a.ts:1 wrong', 'a nit'));
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
  });

  it('[RVC-04] each of the five classes and a decision pass, and a bare fix, a follow-up and an unknown class do not (valid, invalid)', () => {
    for (const name of ['unfixed', 'latest-change', 'bug', 'security', 'owner-decision']) {
      expect(classProblem(3, ['text', `x [fix:${name}] y`])).toBeUndefined();
    }
    expect(classProblem(3, ['[decision] #12: which name'])).toBeUndefined();
    for (const tag of ['[fix]', '[follow-up #7]', '[fix:style]', 'fix:bug']) {
      expect(classProblem(3, [tag])).toContain('no finding has a class');
    }
    expect(classProblem(2, [])).toBeUndefined();
    expect(classProblem(7, [])).toContain('round 7');
  });
});

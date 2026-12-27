import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_REPOSITORY,
  SAMPLE_SHA,
} from '@better-effect/zf-testkit';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { FOLLOW_UP_WHY, PLAIN_FIX_WHY, verdictFormProblem } from '../src/verdict-form.ts';
import { openPull, PULL, reviewSeed, swap, verdict, writes } from './review-kit.ts';

const FIELDS = `stage=code-review round=3 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`;
const FOLLOW_UP: ResultEffect = {
  kind: 'file-issue',
  id: 'f1',
  title: 'A follow-up',
  bodyFile: 'bodies/follow-up.md',
  labels: [],
};
const DECISION: ResultEffect = { ...FOLLOW_UP, labels: ['kind:decision', 'stage:decide'] };
const APPROVED: ResultEffect = {
  kind: 'comment',
  on: 'pr',
  marker: 'verdict-approved',
  bodyFile: 'bodies/verdict.md',
};

function bodyOf(round: number, ...lines: readonly string[]): string {
  return ['VERDICT: CHANGES_REQUESTED', `ROUND: ${String(round)}`, FIELDS, '', ...lines].join('\n');
}

function formOf(round: number, ...lines: readonly string[]): string | undefined {
  return verdictFormProblem(verdict, bodyOf(round, ...lines), [verdict]);
}

function earlierRound(round: number): TrackerComment {
  return {
    id: 100 + round,
    url: `https://github.com/${SAMPLE_REPOSITORY}/pull/${String(PULL)}#issuecomment-${String(100 + round)}`,
    author: 'octo',
    createdAt: `2026-12-18T08:0${String(round)}:00Z`,
    updatedAt: `2026-12-18T08:0${String(round)}:00Z`,
    body: `VERDICT: CHANGES_REQUESTED\nROUND: ${String(round)}\nstage=code-review round=${String(round)} reviewer=r model=m sha=${SAMPLE_SHA}`,
    trusted: true,
  };
}

function benchOf(effects: readonly ResultEffect[], verdictForm?: boolean): Bench {
  const bench = seedBench(
    reviewSeed(effects, { pulls: [openPull()], comments: [earlierRound(1), earlierRound(2)] }),
  );
  return verdictForm === undefined ? bench : { ...bench, deps: { ...bench.deps, verdictForm } };
}

const BODIES = {
  'bodies/verdict.md': bodyOf(3, '1. [fix] src/a.ts:3 reads the value twice.'),
  'bodies/follow-up.md': 'The follow-up body.',
};

describe('the form of a verdict', () => {
  it('[VFM-01] a plain [fix] in a change request of round 3 or more is refused, in each place where a finding starts (invalid)', () => {
    const lines = [
      '[fix] a',
      '- [fix] a',
      '2. **[fix]** a',
      '### [fix] a',
      '- `[fix]` a',
      '[FIX] a',
    ];
    for (const line of lines) {
      expect(formOf(3, line)).toBe(PLAIN_FIX_WHY);
      expect(formOf(5, line)).toBe(PLAIN_FIX_WHY);
    }
  });

  it('[VFM-02] rounds 1 and 2, a class tag, a note and a decision pass (valid)', () => {
    expect(formOf(1, '[fix] a')).toBeUndefined();
    expect(formOf(2, '[fix] a')).toBeUndefined();
    expect(
      formOf(3, '[fix:bug] a', '- [fix:unfixed] b', '[note] c', '[decision] d'),
    ).toBeUndefined();
  });

  it('[VFM-03] a [fix] in a quote, in a code block or inside a sentence is no finding, and a body with no round is not judged (exceptional)', () => {
    expect(
      formOf(3, '> [fix] old', '```', '[fix] sample', '```', 'the [fix] of round 2'),
    ).toBeUndefined();
    expect(verdictFormProblem(verdict, 'VERDICT: CHANGES_REQUESTED', [verdict])).toBeUndefined();
    expect(verdictFormProblem(verdict, '', [verdict])).toBeUndefined();
  });

  it('[VFM-04] an approving verdict with a plain [fix] is not judged by this rule (valid)', () => {
    expect(verdictFormProblem(APPROVED, bodyOf(3, '[fix] a'), [APPROVED])).toBeUndefined();
  });

  it('[VFM-05] a follow-up issue beside a change request is refused in both orders, a decision issue is not (invalid, valid)', () => {
    expect(verdictFormProblem(FOLLOW_UP, 'b', [FOLLOW_UP, verdict])).toBe(FOLLOW_UP_WHY);
    expect(verdictFormProblem(FOLLOW_UP, 'b', [verdict, FOLLOW_UP])).toBe(FOLLOW_UP_WHY);
    expect(verdictFormProblem(DECISION, 'b', [DECISION, verdict])).toBeUndefined();
    expect(verdictFormProblem(FOLLOW_UP, 'b', [FOLLOW_UP, APPROVED])).toBeUndefined();
  });

  it('[VFM-06] with the key on, both refusals come before the first write (invalid)', async () => {
    const plain = benchOf([verdict, swap], true);
    expect(await runBench(plain, BODIES)).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: PLAIN_FIX_WHY,
    });
    expect(writes(plain)).toStrictEqual([]);
    const filed = benchOf([FOLLOW_UP, verdict, swap], true);
    expect(await runBench(filed, BODIES)).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: FOLLOW_UP_WHY,
    });
    expect(filed.tracker.calls.map((call) => call.method)).not.toContain('fileIssue');
  });

  it('[VFM-07] with the key off or absent the same result is written (valid)', async () => {
    for (const key of [undefined, false]) {
      expect(await runBench(benchOf([FOLLOW_UP, verdict, swap], key), BODIES)).toMatchObject({
        kind: 'done',
        effectsDone: 3,
      });
    }
  });
});

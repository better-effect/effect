import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
import { allowedMarkersOf } from '@better-effect/zf-process-rules';
import { SAMPLE_ISSUE, SAMPLE_REPOSITORY, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench, BenchSeed } from '../src/testkit/effects-bench.ts';
import { allowedEffectsOf, checkSequence, tableOf } from '../src/transitions.ts';

const PLAN_READY = 'PLAN READY round=1 planner=octo/mbp/planner-1 model=m1';
const VERIFIED = `VERIFIED sha=${SAMPLE_SHA} files=3 command="pnpm test" findings=0`;
const APPROVED =
  'VERDICT: APPROVED\nROUND: 1\nstage=plan-review round=1 reviewer=octo/mbp/r-1 model=m2 sha=-';
const CHANGES = APPROVED.replace('APPROVED', 'CHANGES_REQUESTED');
const CODE_APPROVED = APPROVED.replace('plan-review', 'code-review');
const NOT_NEEDED = '## Conclusion\n\n**Not needed**: a merged PR meets each criterion.';

function urlOf(id: number): string {
  return `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(SAMPLE_ISSUE)}#issuecomment-${String(id)}`;
}

function comments(bodies: readonly string[]): readonly TrackerComment[] {
  return bodies.map((body, index) => ({
    id: index + 1,
    url: urlOf(index + 1),
    author: 'octo',
    createdAt: `2026-12-18T08:0${String(index)}:00Z`,
    updatedAt: `2026-12-18T08:0${String(index)}:00Z`,
    body,
    trusted: true,
  }));
}

function close(reason: 'completed' | 'not planned', comment: string): ResultEffect {
  return { kind: 'close-issue', reason, comment };
}

const DROP = close('not planned', `Not needed: ${urlOf(2)}`);
const DONE = close('completed', `Verified: ${urlOf(2)}`);

function benchOf(
  bodies: readonly string[],
  effect: ResultEffect,
  body = NOT_NEEDED,
  seed: BenchSeed = {},
): Bench {
  return seedBench({
    state: 'plan',
    effects: [effect],
    comments: comments(bodies),
    issue: { body },
    result: { outcome: 'completed', releaseReason: 'done' },
    ...seed,
  });
}

function stateOf(bench: Bench): string | undefined {
  return bench.tracker.issueOf(SAMPLE_ISSUE)?.state;
}

async function refusedWhy(bench: Bench): Promise<string> {
  const end = await runBench(bench);
  expect(stateOf(bench)).toBe('open');
  return end.kind === 'refused' ? end.why : end.kind;
}

describe('close of an approved plan whose label is still plan', () => {
  it('[CFP-01] an approved "Not needed" plan is closed as not planned with the link of the earlier verdict (valid)', async () => {
    const bench = benchOf([PLAN_READY, APPROVED], DROP);
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(stateOf(bench)).toBe('closed');
    const texts = bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
    expect(texts).toContain(`Not needed: ${urlOf(2)}`);
  });

  it('[CFP-02] an approved VERIFIED marker is closed as completed (valid)', async () => {
    const bench = benchOf([VERIFIED, APPROVED], DONE, 'the request');
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(stateOf(bench)).toBe('closed');
  });

  it('[CFP-03] a plan with work to do, a change request, a code verdict and a newer plan are refused (invalid)', async () => {
    const cases: readonly Bench[] = [
      benchOf([PLAN_READY, APPROVED], DROP, 'How: change one file.'),
      benchOf([PLAN_READY, CHANGES], DROP),
      benchOf([PLAN_READY, CODE_APPROVED], DROP),
      benchOf([PLAN_READY, APPROVED, PLAN_READY], DROP),
      benchOf([], DROP),
    ];
    for (const bench of cases) expect(await refusedWhy(bench)).toContain('closes from plan only');
  });

  it('[CFP-04] the reason must go with the conclusion (invalid)', async () => {
    expect(await refusedWhy(benchOf([VERIFIED, APPROVED], DROP, 'x'))).toContain(
      'not-needed-approve closes from plan only',
    );
    expect(await refusedWhy(benchOf([PLAN_READY, APPROVED], DONE))).toContain(
      'verify-confirm closes from plan only',
    );
  });

  it('[CFP-05] a comment that does not link the verdict is refused with the exact text (invalid)', async () => {
    const wrong = close('not planned', 'Not needed: {{url:0}}');
    expect(await refusedWhy(benchOf([PLAN_READY, APPROVED], wrong))).toBe(
      `the comment must be "Not needed: ${urlOf(2)}"`,
    );
  });

  it('[CFP-06] in plan review a close still needs the verdict in the same result (exceptional)', async () => {
    const bench = benchOf([PLAN_READY, APPROVED], DROP, NOT_NEEDED, { state: 'plan-review' });
    expect(await refusedWhy(bench)).toContain('needs the event verdict-approved first');
  });

  it('[CFP-07] a plan run may close and may not post a verdict, and the sequence of a close alone is right (valid)', () => {
    expect(allowedEffectsOf('plan')).toContain('close-issue');
    expect(allowedMarkersOf('plan')).not.toContain('verdict-approved');
    const outcome = { outcome: 'completed', releaseReason: 'done' } as const;
    expect(checkSequence([DROP], tableOf(), outcome, 'plan')).toStrictEqual([]);
  });
});

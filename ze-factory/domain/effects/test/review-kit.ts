import { run } from '@better-effect/kernel';
import type { PullSnapshot, ResultEffect } from '@better-effect/zf-model';
import type { EffectDeps, EffectEnd } from '../src/effect-types.ts';
import { runEffects } from '../src/effects.ts';
import type { Bench, BenchSeed } from '../src/testkit/effects-bench.ts';
import { releasePlan } from '../src/transitions.ts';
import { tableOf } from '@better-effect/zf-process-rules';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL, SAMPLE_SHA } from '@better-effect/zf-testkit';

export const PULL = 7;
export const VERDICT_BODY = `VERDICT: CHANGES_REQUESTED\nROUND: 1\nstage=code-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`;
export const REVIEW_BODY = JSON.stringify({
  commit_id: SAMPLE_SHA,
  event: 'COMMENT',
  body: 'notes',
});
export const BODIES = { 'bodies/verdict.md': VERDICT_BODY, 'review.json': REVIEW_BODY };
export const GOOD_STATUS = `CHANGES REQUESTED round 1 by ${SAMPLE_MODEL}`;

export const review: ResultEffect = { kind: 'review', file: 'review.json' };
export const verdict: ResultEffect = {
  kind: 'comment',
  on: 'pr',
  marker: 'verdict-changes-requested',
  bodyFile: 'bodies/verdict.md',
};
export const swap: ResultEffect = {
  kind: 'swap-state-label',
  from: 'code-review',
  to: 'green',
  row: 'code-changes',
};

export function status(description: string): ResultEffect {
  return { kind: 'verdict-status', state: 'failure', description };
}

export function openPull(): PullSnapshot {
  return {
    number: PULL,
    title: 't',
    url: `https://github.com/b/e/pull/${String(PULL)}`,
    body: `Closes #${String(SAMPLE_ISSUE)}`,
    draft: false,
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(SAMPLE_ISSUE)}`,
    headSha: SAMPLE_SHA,
    headRepository: 'octo/repo',
    trusted: true,
    checks: [],
    reviews: [],
    reviewComments: [],
  };
}

export function reviewSeed(effects: readonly ResultEffect[], patch: BenchSeed = {}): BenchSeed {
  return {
    state: 'code-review',
    labels: ['stage:code-review'],
    pulls: [openPull()],
    effects,
    run: { pull: PULL },
    ...patch,
  };
}

export function writes(bench: Bench): readonly string[] {
  return bench.tracker.calls
    .map((call) => call.method)
    .filter(
      (name) =>
        ![
          'issue',
          'comments',
          'pull',
          'pullComments',
          'pullLabels',
          'openPullOf',
          'queueState',
          'dependencies',
          'claimRefs',
          'search',
          'login',
          'unresolvedThreads',
          'reviewDecision',
        ].includes(name),
    );
}

export function noWhenVerdictPosted(): EffectDeps['eligibility'] {
  return (snapshot) => ({
    answer: snapshot.pullComments.some((comment) => comment.body.startsWith('VERDICT:'))
      ? 'no'
      : 'yes',
    independence: null,
  });
}

export async function again(
  bench: Bench,
  effects: readonly ResultEffect[],
  deps: EffectDeps = bench.deps,
): Promise<EffectEnd | undefined> {
  const result = { ...bench.input.result, effects };
  const input = { ...bench.input, result, plan: releasePlan(effects, tableOf(), result) };
  const ended = await run(runEffects(deps, input));
  return ended.kind === 'ok' ? ended.value : undefined;
}

import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { ResultEffect, TrackerError } from '@better-effect/zf-model';
import type { ExecRule } from '@better-effect/zf-testkit';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_SHA,
  samplePull,
} from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BRANCH = 'issue-3562';
const MAIN = 'm'.repeat(40);
const OLD = 'a'.repeat(40);
const RED_HANDOFF: readonly ResultEffect[] = [
  { kind: 'push' },
  { kind: 'comment', on: 'issue', marker: 'tests-ready', bodyFile: 'bodies/ready.md' },
  { kind: 'swap-state-label', from: 'red', to: 'red-review', row: 'red-handoff' },
];
const BODIES: Readonly<Record<string, string>> = {
  'bodies/ready.md': `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`,
};
const RULES: readonly ExecRule[] = [
  { match: ['git', 'rev-list'] },
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: ['build-lint', 'affected', 'repository', 'no-stubs']
        .map((step) => `${step}  1.0s  ok`)
        .join('\n'),
    },
  },
  { match: ['pnpm', 'nx'] },
];

function seedOf(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'red',
    effects: RED_HANDOFF,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: RULES,
    pulls: [samplePull(7, { draft: true })],
    git: {
      remote: { 'origin/main': MAIN, [BRANCH]: OLD },
      own: [SAMPLE_SHA],
      head: SAMPLE_SHA,
      ranges: { [`${WORKTREE} HEAD..origin/${BRANCH}`]: 0 },
    },
    ...patch,
  };
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, BODIES);
  const { git } = bench.deps;
  return {
    ...bench,
    deps: {
      ...bench.deps,
      git: {
        ...git,
        revParse: (ref, cwd) =>
          ref === `origin/${BRANCH}` ? git.remoteHead(BRANCH) : git.revParse(ref, cwd),
      },
    },
  };
}

function dyingAfterReady(bench: FinishBench): FinishBench {
  let armed = true;
  const { tracker } = bench.deps;
  return {
    ...bench,
    deps: {
      ...bench.deps,
      tracker: {
        ...tracker,
        postComment: (n, body) =>
          op<{ errors: TrackerError }>('dying-post')(async (ctx) => {
            const posted = await ctx.use(tracker.postComment(n, body));
            if (armed && body.startsWith('RED READY')) {
              armed = false;
              panic(new Error('the runner died'));
            }
            return posted;
          }),
      },
    },
  };
}

async function ended(bench: FinishBench, tries: number) {
  let end = await runFinish(bench);
  for (let again = 0; again < tries && end.kind !== 'finished' && end.kind !== 'no-run'; again += 1)
    end = await runFinish(bench);
  return end;
}

function bodies(bench: FinishBench): readonly string[] {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
}

function firstWords(bench: FinishBench): readonly string[] {
  return bodies(bench).map((body) => body.split(' ')[0] ?? '');
}

function commits(bench: FinishBench): number {
  return bench.git.calls.filter(
    (call) => call.method === 'commitStaged' || call.method === 'mergedCommit',
  ).length;
}

function endOf(bench: FinishBench) {
  return {
    comments: firstWords(bench),
    labels: bench.tracker.labelsOf(SAMPLE_ISSUE),
    pushes: bench.git.shaPushes,
    commits: commits(bench),
    run: bench.cell.get().slots[0]?.run,
  };
}

const ONE_HANDOFF = Object.freeze({
  comments: ['CLAIM', 'RED', 'RELEASED', 'TRACE'],
  labels: ['stage:red-review'],
  pushes: [{ sha: SAMPLE_SHA, branch: BRANCH }],
  commits: 0,
  run: null,
});

describe('finish after a crash of a RED hand-off: unit tests generated from this BDD description: Given a RED run whose result holds the push, the RED READY and the move to red review, When the runner dies right after the RED READY stands on the issue and starts again, Then one RED READY, one RELEASED and one TRACE stand, the label is red review, the branch got one push and no commit is made, and one more finish changes nothing (FRC-01); When the runner dies before any one call to the tracker, Then the end is the same (FRC-02)', () => {
  it('[FRC-01] [regression] a crash right after the RED READY: the next finish hands off once, and one more finish changes nothing (exceptional)', async () => {
    const bench = dyingAfterReady(await started(seedOf()));
    await runFinish(bench);
    expect(firstWords(bench)).toStrictEqual(['CLAIM', 'RED']);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:red']);
    const end = await ended(bench, 3);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(endOf(bench)).toStrictEqual(ONE_HANDOFF);
    const before = bodies(bench);
    expect(await runFinish(bench)).toStrictEqual({ kind: 'no-run' });
    expect(bodies(bench)).toStrictEqual(before);
    expect(endOf(bench)).toStrictEqual(ONE_HANDOFF);
  });

  it('[FRC-02] [regression] after a crash before any one call to the tracker, a second finish ends the RED hand-off the same way (exceptional)', async () => {
    const probe = await started(seedOf());
    await runFinish(probe);
    expect(endOf(probe)).toStrictEqual(ONE_HANDOFF);
    const total = probe.tracker.calls.length + probe.git.calls.length;
    let fired = 0;
    for (let k = 1; k <= total; k += 1) {
      let seen = 0;
      const crash = (): void => {
        seen += 1;
        if (seen === k) {
          fired += 1;
          panic('crash');
        }
      };
      const bench = await started(seedOf({ crash }));
      for (let n = 0; n < total; n += 1) {
        for (const method of [
          'postComment',
          'deleteRef',
          'swapLabel',
          'createRef',
          'removeLabel',
          'issue',
          'comments',
          'claimRefs',
          'openPullOf',
          'pull',
          'dependencies',
        ] as const)
          bench.tracker.before(method, crash);
      }
      const end = await ended(bench, 3);
      expect(end.kind === 'finished' || end.kind === 'no-run', `crash at ${String(k)}`).toBe(true);
      expect(endOf(bench), `crash at ${String(k)}`).toStrictEqual(ONE_HANDOFF);
    }
    expect(fired).toBeGreaterThan(20);
  });
});

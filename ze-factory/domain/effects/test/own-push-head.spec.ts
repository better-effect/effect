import { ok, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { GitError, ResultEffect, TrackerError } from '@better-effect/zf-model';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_REPOSITORY,
  SAMPLE_SHA,
} from '@better-effect/zf-testkit';
import { appendLedger } from '../src/ledger-safe.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench, BenchSeed } from '../src/testkit/effects-bench.ts';
import { openPull, PULL } from './review-kit.ts';

const START = SAMPLE_SHA;
const PUSHED = 'c'.repeat(40);
const DRIFTED = 'd'.repeat(40);
const THIRD = 'e'.repeat(40);
const BRANCH = `issue-${String(SAMPLE_ISSUE)}`;
const MARKER = `GREEN READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${PUSHED}`;
const BODIES = { 'bodies/ready.md': MARKER };
const PUSH: ResultEffect = { kind: 'push' };
const READY: ResultEffect = {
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

interface Heads {
  readonly before?: string;
  readonly after?: string;
  readonly local?: string;
  readonly drifted?: string;
}

function greenBench(heads: Heads, seed: BenchSeed = {}): Bench {
  const bench = seedBench({
    state: 'green',
    labels: ['stage:green'],
    effects: [PUSH, READY, SWAP],
    pulls: [{ ...openPull(), headRepository: SAMPLE_REPOSITORY }],
    git: { head: PUSHED, own: [PUSHED], remote: { [BRANCH]: START, main: START } },
    ...seed,
    run: { pull: PULL, ...seed.run },
  });
  let shown = heads.before ?? START;
  let local = heads.local ?? PUSHED;
  const { git, tracker } = bench;
  const deps: Bench['deps'] = {
    ...bench.deps,
    git: {
      ...git,
      head: () => async () => Promise.resolve(ok(local)),
      pushSha: (request) =>
        op<{ errors: GitError }>('push-then-move')(async (ctx) => {
          await ctx.use(git.pushSha(request));
          shown = heads.after ?? shown;
          local = heads.drifted ?? local;
        }),
    },
    tracker: {
      ...tracker,
      pull: (n) =>
        op<{ errors: TrackerError }>('pull-as-shown')(async (ctx) => ({
          ...(await ctx.use(tracker.pull(n))),
          headSha: shown,
        })),
    },
  };
  const pull = { number: PULL, branch: BRANCH, headSha: START, draft: false };
  return { ...bench, deps, input: { ...bench.input, order: { ...bench.input.order, pull } } };
}

async function recorded(bench: Bench, phase: 'intent' | 'done'): Promise<void> {
  const entry = { index: 0, phase, kind: 'push', at: 't', receipt: { head: PUSHED } };
  await run(appendLedger(bench.files.runs, bench.runDir, entry));
}

function readyMarkers(bench: Bench): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('GREEN READY'));
}

describe('the head of the PR just after the own push of the run', () => {
  it('[OPH-01] a PR that still shows the start head does not stop the hand-off (valid)', async () => {
    const bench = greenBench({});
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 3 });
    expect(readyMarkers(bench)).toStrictEqual([MARKER]);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:code-review']);
  });

  it('[OPH-02] [regression] a PR that shows a third commit ends the run (invalid)', async () => {
    const bench = greenBench({ after: THIRD });
    expect(await runBench(bench, BODIES)).toMatchObject({
      kind: 'failed',
      index: 1,
      cause: 'item-changed',
    });
    expect(readyMarkers(bench)).toStrictEqual([]);
  });

  it('[OPH-03] [regression] a PR that shows the pushed commit at once is handed off (valid)', async () => {
    const bench = greenBench({ after: PUSHED });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 3 });
    expect(readyMarkers(bench)).toStrictEqual([MARKER]);
  });

  it('[OPH-04] [regression] a run that pushed nothing ends when the PR shows another head (invalid)', async () => {
    const bench = greenBench({ before: THIRD }, { effects: [READY, SWAP] });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'failed', cause: 'item-changed' });
    expect(readyMarkers(bench)).toStrictEqual([]);
  });

  it('[OPH-05] the marker names the pushed commit when the worktree moves after the push (exceptional)', async () => {
    const bench = greenBench({ drifted: DRIFTED });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 3 });
    expect(bench.git.shaPushes).toStrictEqual([{ sha: PUSHED, branch: BRANCH }]);
    expect(readyMarkers(bench)).toStrictEqual([MARKER]);
  });

  it('[OPH-06] a push found again after a crash names the pushed commit, not the worktree head (exceptional)', async () => {
    const git = { head: PUSHED, own: [PUSHED], remote: { [BRANCH]: PUSHED, main: START } };
    const bench = greenBench({ local: DRIFTED }, { git });
    await recorded(bench, 'intent');
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 3 });
    expect(bench.git.shaPushes).toStrictEqual([]);
    expect(readyMarkers(bench)).toStrictEqual([MARKER]);
  });

  it('[OPH-07] [regression] a skipped push with another worktree head does not replace the head of the PR (invalid)', async () => {
    const bench = greenBench({ local: DRIFTED }, { push: { kind: 'nothing-to-push' } });
    expect(await runBench(bench, BODIES)).toMatchObject({
      kind: 'failed',
      index: 1,
      cause: 'item-changed',
    });
    expect(bench.git.shaPushes).toStrictEqual([]);
    expect(readyMarkers(bench)).toStrictEqual([]);
  });

  it('[OPH-08] a restart after a recorded push goes on while the PR shows the start head (exceptional)', async () => {
    const bench = greenBench({}, { push: 'none', run: { head: PUSHED, effectsDone: 1 } });
    await recorded(bench, 'intent');
    await recorded(bench, 'done');
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 3 });
    expect(readyMarkers(bench)).toStrictEqual([MARKER]);
  });
});

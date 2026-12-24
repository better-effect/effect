import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
import type { ExecRule } from '@better-effect/zf-testkit';
import { run } from '@better-effect/kernel';
import { allowedEffectsOf } from '@better-effect/zf-effects';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MAIN_CLONE,
  SAMPLE_RUN_DIR,
  SAMPLE_SHA,
  sampleOrder,
} from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const ISSUE = SAMPLE_ISSUE;
const SELF = ['node', '--conditions=@better-effect/source'];
const DIRTY = 'worker-report: not clean (/work/wt)\n  files not committed: 2\n    a.ts\n    b.ts';
const UNPUSHED = 'worker-report: not clean (/work/wt)\n  commits not pushed: 2';
const DIRTY_RULE = { match: SELF, output: { code: 1, stdout: DIRTY } };
const READS = new Set([
  'issue',
  'comments',
  'pull',
  'pullComments',
  'openPullOf',
  'queueState',
  'dependencies',
  'claimRefs',
  'search',
  'login',
]);
const MAIN = 'm'.repeat(40);
const READY_SHA = 'a'.repeat(40);
const GATE_RULES: readonly ExecRule[] = [
  { match: ['git', 'rev-list'] },
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: [
        'build-lint  1.0s  ok',
        'affected  1.0s  ok',
        'repository  1.0s  ok',
        'no-stubs  1.0s  ok',
      ].join('\n'),
    },
  },
  { match: ['pnpm', 'nx'] },
];
const DETACHED_TREE = {
  path: WORKTREE,
  name: 'wt',
  branch: null,
  detached: true,
  scratch: false,
  madeByThisRun: true,
};
const backToPlan: ResultEffect = {
  kind: 'swap-state-label',
  from: 'red',
  to: 'plan',
  row: 'red-to-plan',
};
const lintGap: readonly ResultEffect[] = [
  { kind: 'comment', on: 'issue', marker: 'lint-plan-gap', bodyFile: 'bodies/gap.md' },
  { kind: 'swap-state-label', from: 'green', to: 'plan', row: 'lint-plan-gap' },
];
const GAP_BODIES = {
  'bodies/gap.md': 'PLAN GAP (lint): the change needs a file that the plan does not list.',
};
const approveTests: ResultEffect = {
  kind: 'swap-state-label',
  from: 'red-review',
  to: 'green',
  row: 'tests-approve',
};

function commentOf(id: number, body: string): TrackerComment {
  const at = `2026-12-18T10:0${String(id - 10)}:00Z`;
  return {
    id,
    url: `u${String(id)}`,
    author: 'octo',
    createdAt: at,
    updatedAt: at,
    body,
    trusted: true,
  };
}

const VERDICTS: readonly TrackerComment[] = [
  commentOf(11, `RED READY round=1 worker=octo/mbp/author-1 model=m1 sha=${READY_SHA}`),
  commentOf(
    12,
    `VERDICT: APPROVED\nROUND: 1\nstage=red-review round=1 reviewer=${SAMPLE_AGENT} model=m2 author-model=m1 independence=cross-vendor sha=${READY_SHA}`,
  ),
];

function pushSeed(rule: ExecRule): FinishSeed {
  return {
    state: 'green',
    effects: GREEN_HANDOFF,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [...GATE_RULES, rule],
    git: {
      remote: { 'origin/main': MAIN, 'issue-3562': SAMPLE_SHA },
      ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
    },
  };
}

function authorSeed(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'red',
    effects: [backToPlan],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [DIRTY_RULE],
    ...patch,
  };
}

function handoffSeed(): FinishSeed {
  return {
    state: 'red',
    effects: [
      { kind: 'swap-state-label', from: 'red', to: 'red-review', row: 'red-handoff-swap-repair' },
    ],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [DIRTY_RULE],
    comments: VERDICTS,
  };
}

function lintSeed(rule: ExecRule, effects: readonly ResultEffect[] = lintGap): FinishSeed {
  return {
    state: 'green',
    effects,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [rule],
  };
}

function reviewerSeed(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'red-review',
    effects: [approveTests],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [DIRTY_RULE],
    comments: VERDICTS,
    run: { worktree: DETACHED_TREE },
    ...patch,
  };
}

async function finished(
  seed: FinishSeed,
  bodies: Readonly<Record<string, string>> = GREEN_READY_BODIES,
) {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, bodies);
  const end = await runFinish(bench);
  return { bench, end };
}

function writesOf(bench: FinishBench): readonly string[] {
  return bench.tracker.calls.map((call) => call.method).filter((name) => !READS.has(name));
}

function selfCalls(bench: FinishBench): readonly (readonly string[])[] {
  return bench.exec.calls
    .filter((call) => call.command === 'node' && call.args.includes('--self'))
    .map((call) => call.args);
}

describe('finish clean before the first effect: unit tests generated from this BDD description. Given a result whose release needs a clean worktree and a run with a worktree that is not clean, When the finish starts the effects, Then it refuses before the first effect with a follow-up, nothing is written to the tracker and the label stays, for a row that releases after the swap (FCB-01) and for a reviewer verdict row (FCB-02). Given a detached review worktree, Then the follow-up says that nothing can be pushed and names the files to remove (FCB-03), the self-check counts tracked changes only, and a clean tree goes on (FCB-04, FCB-05). Given a result with a push effect that still waits, Then local commits that are not pushed do not refuse it, but files that are not committed do (FCB-06, FCB-07). Given a move back to plan by a plan-gap row (red-to-plan, green-plan-gap, lint-plan-gap), Then a tree that is not clean, with files not committed or commits not pushed, is released with the marker comment of this result or without it, the worktree stays, and a push in that result is refused (FCB-08, FCB-11, FCB-12, FCB-13), while a clean tree moves back to plan as well (FCB-09), and the follow-up for a tree that is not clean never tells the model to run a push (FCB-15)', () => {
  it('[FCB-01] an author row that releases after the swap is refused before any effect when the tree is not clean: the follow-up asks to commit and push, and nothing is written (invalid)', async () => {
    const { bench, end } = await finished(handoffSeed());
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps).toStrictEqual([
      {
        lines: [
          'The worktree is not clean: commit your work, and keep the effect `push` in the result. Do not run `git push`: the runner pushes. Then write the result again.',
        ],
        kind: 'refused',
        effectsDone: 0,
      },
    ]);
    expect(writesOf(bench)).toStrictEqual([]);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:red']);
  });

  it('[FCB-02] a reviewer verdict row is refused before any effect when a tracked file changed, and nothing is written (invalid)', async () => {
    const { bench, end } = await finished(reviewerSeed());
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps).toHaveLength(1);
    expect(bench.followUps[0]?.lines[0]).toContain('nothing can be pushed');
    expect(writesOf(bench)).toStrictEqual([]);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:red-review']);
  });

  it('[FCB-03] a detached review worktree gets a follow-up that says nothing can be pushed and names the files to remove (invalid)', async () => {
    const { bench } = await finished(reviewerSeed());
    expect(bench.followUps[0]?.lines).toStrictEqual([
      'The review worktree has no branch, so nothing can be pushed from it. Remove these changes, then write the result again: a.ts, b.ts.',
    ]);
  });

  it('[FCB-04] the self-check of a review stage counts tracked changes only, and the one of an author stage counts all files (valid)', async () => {
    const reviewer = await finished(reviewerSeed());
    const author = await finished(authorSeed());
    expect(selfCalls(reviewer.bench)[0]).toContain('--tracked-only');
    expect(selfCalls(author.bench).every((args) => !args.includes('--tracked-only'))).toBe(true);
  });

  it('[FCB-05] a reviewer verdict with a clean tracked tree goes on: the label moves and the claim is released (valid)', async () => {
    const { bench, end } = await finished(reviewerSeed({ rules: [] }));
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:green']);
  });

  it('[FCB-06] local commits that are not pushed do not refuse a result whose push effect still waits: the push runs (valid)', async () => {
    const seed = pushSeed({ match: SELF, output: { code: 1, stdout: UNPUSHED } });
    const { bench } = await finished(seed);
    expect(bench.git.shaPushes).toHaveLength(1);
  });

  it('[FCB-07] files that are not committed refuse a result with a waiting push effect before the push (invalid)', async () => {
    const { bench, end } = await finished(pushSeed(DIRTY_RULE));
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines).toStrictEqual([
      'The worktree is not clean: commit your work, and keep the effect `push` in the result. Do not run `git push`: the runner pushes. Then write the result again.',
    ]);
    expect(bench.git.shaPushes).toHaveLength(0);
  });

  it('[FCB-08] a red item moved back to plan by the row red-to-plan with no plan-gap comment in this result is released with a tree that is not clean, and its worktree stays (valid)', async () => {
    const { bench, end } = await finished(
      authorSeed({ git: { statuses: { [WORKTREE]: ['?? a.ts'] } } }),
    );
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bench.followUps).toStrictEqual([]);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan']);
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
  });

  it('[FCB-09] a clean tree moves back to plan with no plan-gap marker and the claim is released (valid)', async () => {
    const { bench, end } = await finished(authorSeed({ rules: [] }));
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan']);
  });

  it('[SPB-01] a run with no base sha skips the session push check and goes on (valid)', async () => {
    const seed = authorSeed({ rules: [] });
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    const order = sampleOrder({
      state: bench.state,
      allowedEffects: allowedEffectsOf(bench.state),
      worktree: null,
    });
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'work-order.json', JSON.stringify(order)));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan']);
  });

  it('[FCB-10] every self-check call names the main clone, after the self flag, for a review stage and an author stage (valid)', async () => {
    const reviewer = await finished(reviewerSeed());
    const author = await finished(authorSeed());
    for (const bench of [reviewer.bench, author.bench]) {
      const calls = selfCalls(bench);
      expect(calls.length).toBeGreaterThan(0);
      for (const args of calls) {
        const at = args.indexOf('--main-clone');
        expect(at).toBeGreaterThan(args.indexOf('--self'));
        expect(args[at + 1]).toBe(SAMPLE_MAIN_CLONE);
      }
    }
  });

  it('[FCB-11] a lint plan gap with commits that are not pushed is released, keeps its worktree and pushes nothing (valid)', async () => {
    const seed = {
      ...lintSeed({ match: SELF, output: { code: 1, stdout: UNPUSHED } }),
      git: {
        ranges: { [`${WORKTREE} origin/main..HEAD`]: 2 },
        remote: { 'issue-3562': 'c'.repeat(40) },
      },
    };
    const { bench, end } = await finished(seed, GAP_BODIES);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bench.followUps).toStrictEqual([]);
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(bench.tracker.labelsOf(ISSUE)).toContain('stage:plan');
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
  });

  it('[FCB-12] a lint plan gap with files that are not committed is released as well, and the files stay in the kept worktree (valid)', async () => {
    const seed = {
      ...lintSeed(DIRTY_RULE),
      git: { statuses: { [WORKTREE]: ['?? a.ts', '?? b.ts'] } },
    };
    const { bench, end } = await finished(seed, GAP_BODIES);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bench.followUps).toStrictEqual([]);
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
  });

  it('[FCB-13] a plan-gap row with a push in the list is refused at the intake with the message that names the push, and nothing is written (invalid)', async () => {
    const seed = lintSeed(DIRTY_RULE, [{ kind: 'push' }, ...lintGap]);
    const { bench, end } = await finished(seed, GAP_BODIES);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines.join('\n')).toContain('add no push');
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(writesOf(bench)).toStrictEqual([]);
  });

  it('[FCB-31] a missed label swap of red whose head did not move is accepted with no push and no follow-up (valid)', async () => {
    const seed = { ...handoffSeed(), rules: [], comments: VERDICTS.slice(0, 1) };
    const { bench, end } = await finished(seed);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bench.followUps).toStrictEqual([]);
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(bench.tracker.labelsOf(ISSUE)).toContain('stage:red-review');
  });

  it('[FCB-32] a head that is only the clean merge of main passes the self-check with no push, and a commit on top does not (valid, invalid)', async () => {
    const [head, pushed] = ['b'.repeat(40), 'c'.repeat(40)];
    for (const [parents, kind] of [
      [[pushed, MAIN], 'finished'],
      [[pushed], 'follow-up'],
    ] as const) {
      const { end } = await finished({
        ...handoffSeed(),
        rules: [{ match: SELF, output: { code: 1, stdout: UNPUSHED } }],
        comments: VERDICTS.slice(0, 1),
        git: {
          head,
          parents: { [head]: parents },
          ranges: {
            [`${WORKTREE} origin/issue-3562..${pushed}`]: 0,
            [`${WORKTREE} origin/main..${MAIN}`]: 0,
          },
        },
      });
      expect(end.kind).toBe(kind);
    }
  });

  it('[FCB-14] a hand-off that is no plan gap keeps the rule: a green hand-off forward with files not committed is refused (exceptional)', async () => {
    const { bench, end } = await finished(pushSeed(DIRTY_RULE), GREEN_READY_BODIES);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(writesOf(bench)).toStrictEqual([]);
  });

  it('[FCB-15] the follow-up of a tree that is not clean never tells the model to push: it says the runner pushes and names the effect (exceptional)', async () => {
    const { bench } = await finished(handoffSeed());
    const text = bench.followUps.flatMap((followUp) => followUp.lines).join('\n');
    expect(text).not.toMatch(/push first|and push|then push/u);
    expect(text).toContain('keep the effect `push` in the result');
    expect(text).toContain('Do not run `git push`: the runner pushes.');
  });
});

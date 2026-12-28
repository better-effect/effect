import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { MAX_INPUT_ROUNDS } from '@better-effect/zf-model';
import type { ResultEffect, RunRecord } from '@better-effect/zf-model';
import type { ExecRule } from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { nextChangeProblem } from '../src/proposal.ts';
import { DIRTY_TEXT } from '../src/proposal-edit.ts';

const BASE = 'a'.repeat(40);
const FIRST = 'b'.repeat(40);
const SECOND = 'c'.repeat(40);
const VERIFIED = { base: BASE, head: FIRST, digest: 'd', verified: true, commits: 1 };
const DIRTY = [' M src/a.ts'];
const PASSING: readonly ExecRule[] = [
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
const GAP: readonly ResultEffect[] = [
  { kind: 'comment', on: 'issue', marker: 'plan-gap', bodyFile: 'bodies/gap.md' },
  { kind: 'swap-state-label', from: 'green', to: 'plan', row: 'green-plan-gap' },
];
const BODIES = {
  ...GREEN_READY_BODIES,
  'bodies/gap.md': 'PLAN GAP: the change needs src/b.ts, which the plan does not list.',
};

interface Script {
  readonly result: object;
  readonly status?: readonly string[];
  readonly proposal?: RunRecord['proposal'];
  readonly effects?: readonly ResultEffect[];
}

function commits(bench: FinishBench): number {
  return bench.git.calls.filter((call) => call.method === 'commitStaged').length;
}

async function finished(script: Script) {
  const seed: FinishSeed = {
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    effects: script.effects ?? [],
    ...(script.effects === undefined ? { noReleaseReason: true } : {}),
    run: { proposal: script.proposal ?? VERIFIED },
    result: {},
    rules: PASSING,
    git: { head: FIRST, status: script.status ?? DIRTY },
  };
  const base = finishBench(seed);
  const result = { ...base.input.result, ...script.result };
  await prepareFiles(base, { ...seed, resultText: JSON.stringify(result) }, BODIES);
  const { git } = base.deps;
  const bench: FinishBench = {
    ...base,
    deps: {
      ...base.deps,
      git: {
        ...git,
        status: (cwd) =>
          commits(base) > 0 ? async () => Promise.resolve(ok([])) : git.status(cwd),
        head: () => async () => Promise.resolve(ok(commits(base) > 0 ? SECOND : FIRST)),
        countCommits: (cwd, range) =>
          range.includes('..origin/issue-')
            ? async () => Promise.resolve(ok(0))
            : git.countCommits(cwd, range),
      },
    },
  };
  return { bench, end: await runFinish(bench) };
}

function proposalOf(bench: FinishBench) {
  return bench.cell.get().slots[0]?.run?.proposal;
}

function saidBy(bench: FinishBench): string {
  return bench.followUps.flatMap((each) => each.lines).join(' ');
}

function applied(bench: FinishBench): readonly string[] {
  return bench.tracker.commentsOf(3562).map((comment) => comment.body.split(':')[0] ?? '');
}

describe('the next change of a run: unit tests generated from this BDD description: Given a run whose first commit is verified, When the session sends one more change on that head, Then the director commits it, runs the gates and names the new head (NCH-01), also with the whole hand-off in the same result (NCH-02); When the base is not the verified head, Then nothing is committed and the follow-up says how to send one more commit (NCH-03); When the run made the most commits, Then the change is refused (NCH-04); a receipt that is not verified or has no count refuses nothing (NCH-05). Given a plan gap after a local commit, When the result holds no push, Then the item goes to plan and nothing is pushed, with a clean tree (NCH-06) and with files that are not committed (NCH-07). Given a blocked result with files that are not committed, Then the follow-up asks for the change, and that change is taken (NCH-08)', () => {
  it('[NCH-01] a second change on the verified head is committed, gated and named in the follow-up (valid)', async () => {
    const { bench, end } = await finished({
      result: { outcome: 'needs-input', change: { base: FIRST, message: 'Repair the helper' } },
    });
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(commits(bench)).toBe(1);
    expect(proposalOf(bench)).toMatchObject({
      base: FIRST,
      head: SECOND,
      verified: true,
      commits: 2,
    });
    expect(saidBy(bench)).toContain(`the required checks passed at ${SECOND}`);
    expect(saidBy(bench)).toContain(`send the next \`change\` with \`base\` ${SECOND}`);
  });

  it('[NCH-02] a second change with the whole hand-off is committed and pushed in one round (valid)', async () => {
    const { bench, end } = await finished({
      effects: GREEN_HANDOFF,
      result: {
        outcome: 'handed-off',
        releaseReason: 'handoff',
        verification: 'the report',
        change: { base: FIRST, message: 'Repair the helper' },
      },
    });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(bench.git.shaPushes).toStrictEqual([{ sha: SECOND, branch: 'issue-3562' }]);
  });

  it('[NCH-03] a change with the base of the first commit is refused and nothing is committed (invalid)', async () => {
    const { bench } = await finished({
      result: { outcome: 'needs-input', change: { base: BASE, message: 'Repair the helper' } },
    });
    expect(commits(bench)).toBe(0);
    expect(saidBy(bench)).toContain(`The director already verified ${FIRST}.`);
    expect(saidBy(bench)).toContain('send `change` with this head as `base`');
  });

  it('[NCH-04] a change after the most commits of one run is refused (exceptional)', async () => {
    const { bench } = await finished({
      proposal: { ...VERIFIED, commits: MAX_INPUT_ROUNDS },
      result: { outcome: 'needs-input', change: { base: FIRST, message: 'Repair the helper' } },
    });
    expect(commits(bench)).toBe(0);
    expect(saidBy(bench)).toContain(`at most ${String(MAX_INPUT_ROUNDS)} commits`);
  });

  it('[NCH-05] no receipt, a receipt that is not verified and an old receipt with no count refuse nothing (valid, exceptional)', () => {
    const old = { base: BASE, head: FIRST, digest: 'd', verified: true };
    expect(nextChangeProblem(undefined, { base: BASE }, 1)).toBeUndefined();
    expect(nextChangeProblem({ ...VERIFIED, verified: false }, { base: BASE }, 1)).toBeUndefined();
    expect(nextChangeProblem(old, { base: FIRST }, 2)).toBeUndefined();
    expect(nextChangeProblem(old, { base: FIRST }, 1)).toContain('at most 1 commits');
  });

  it('[NCH-06] a plan gap after a verified local commit moves the item to plan with no push (valid)', async () => {
    const { bench, end } = await finished({
      status: [],
      effects: GAP,
      result: { outcome: 'handed-off', releaseReason: 'handoff', verification: 'the file' },
    });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(bench.followUps).toHaveLength(0);
    expect(applied(bench)).toContain('PLAN GAP');
    expect(bench.git.shaPushes).toHaveLength(0);
  });

  it('[NCH-07] a plan gap with files that are not committed, after a commit that failed its gate, moves the item to plan (exceptional)', async () => {
    const { bench, end } = await finished({
      proposal: { ...VERIFIED, verified: false },
      effects: GAP,
      result: { outcome: 'handed-off', releaseReason: 'handoff', verification: 'the file' },
    });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(saidBy(bench)).not.toContain(DIRTY_TEXT);
    expect(commits(bench)).toBe(0);
  });

  it('[NCH-08] a blocked result with files that are not committed is asked for the change (invalid)', async () => {
    const { bench, end } = await finished({
      result: { outcome: 'blocked', releaseReason: 'blocked', cause: 'environment: no tool' },
      effects: [],
    });
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(saidBy(bench)).toContain(DIRTY_TEXT);
  });
});

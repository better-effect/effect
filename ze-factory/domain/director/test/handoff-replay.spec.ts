import { createHash } from 'node:crypto';
import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { stateProblems } from '@better-effect/zf-model';
import type { ResultFile, RunRecord } from '@better-effect/zf-model';
import { SAMPLE_RUN_DIR, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';

type Change = NonNullable<ResultFile['change']>;
type Proposal = NonNullable<RunRecord['proposal']>;

const HEAD = 'b'.repeat(40);
const NEXT = 'c'.repeat(40);
const PATCH = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-old\n+new\n';
const CHANGE: Change = { base: HEAD, message: 'Repair the helper' };
const OTHER: Change = { base: HEAD, message: 'Add the next case' };
const OLDER: Change = { ...CHANGE, base: 'a'.repeat(40) };
const ALONE = { base: HEAD, head: HEAD, digest: 'd', verified: true, commits: 1 };
const HANDED = { ...ALONE, handoff: digestOf(CHANGE) };
const REPORTED = { ...ALONE, head: NEXT, handoff: digestOf(OLDER) };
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
const FAILING: readonly ExecRule[] = [
  { match: ['node', 'clean-room'], output: { code: 2, stderr: 'clean-room: 3 shared lines' } },
  ...PASSING,
];
const RESUMED = [
  { name: 'resumed-worktree.md', path: '/run/inputs/resumed-worktree.md', what: 'w' },
];

interface Script {
  readonly change: Change;
  readonly proposal?: Proposal;
  readonly effectsDone?: number;
  readonly status?: readonly string[];
  readonly rules?: readonly ExecRule[];
  readonly head?: string;
}

function digestOf(change: Change): string {
  const { base, message, patch = null, remove = [] } = change;
  return createHash('sha256')
    .update(JSON.stringify([base, message, patch, remove]))
    .digest('hex');
}

async function finished(script: Script) {
  const { change, proposal, effectsDone = 0, status = [], rules = PASSING, head = HEAD } = script;
  const seed: FinishSeed = {
    state: 'green',
    orderPatch: {
      workflow: { name: 'Features', expedited: false },
      ...(proposal === undefined ? { inputs: RESUMED } : {}),
    },
    effects: GREEN_HANDOFF,
    run: { effectsDone, ...(proposal === undefined ? {} : { proposal }) },
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules,
    git: { head, status },
  };
  const bench = finishBench(seed);
  const resultText = JSON.stringify({ ...bench.input.result, change, verification: 'the report' });
  await prepareFiles(bench, { ...seed, resultText }, GREEN_READY_BODIES);
  await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'result-accepted.json', resultText));
  const { git } = bench.deps;
  const count = (method: string) => bench.git.calls.filter((call) => call.method === method).length;
  const proposalOf = () => bench.cell.get().slots[0]?.run?.proposal;
  const atPush: (Proposal | undefined)[] = [];
  const deps = {
    ...bench.deps,
    git: {
      ...git,
      status: (cwd: string) =>
        count('commitStaged') > 0 ? async () => Promise.resolve(ok([])) : git.status(cwd),
      head: () => async () => Promise.resolve(ok(count('commitStaged') > 0 ? NEXT : head)),
      countCommits: (cwd: string, range: string) =>
        range.includes('..origin/issue-')
          ? async () => Promise.resolve(ok(0))
          : git.countCommits(cwd, range),
      pushSha: (push: Parameters<typeof git.pushSha>[0]) => {
        atPush.push(proposalOf());
        return git.pushSha(push);
      },
    },
  };
  const end = await runFinish({ ...bench, deps });
  const pushed = bench.git.shaPushes.map((push) => push.sha);
  const said = bench.followUps.flatMap((each) => each.lines).join(' ');
  return { end, pushed, said, count, atPush, proposal: proposalOf() };
}

const HANDED_OFF = { kind: 'finished', summary: { outcome: 'handed-off' } };

describe('a hand-off with a change on a verified head', () => {
  it('[HRE-01] files edited after a change was verified alone are committed, and only the new commit is pushed (valid)', async () => {
    const seen = await finished({ change: OTHER, proposal: ALONE, status: [' M src/a.ts'] });
    expect(seen.end).toMatchObject(HANDED_OFF);
    expect(seen.count('stagePaths')).toBe(1);
    expect(seen.count('commitStaged')).toBe(1);
    expect(seen.pushed).toStrictEqual([NEXT]);
  });

  it('[HRE-02] a patch after a change was verified alone is applied, and only the new commit is pushed (valid)', async () => {
    const seen = await finished({ change: { ...OTHER, patch: PATCH }, proposal: ALONE });
    expect(seen.end).toMatchObject(HANDED_OFF);
    expect(seen.count('applyPatch')).toBe(1);
    expect(seen.pushed).toStrictEqual([NEXT]);
  });

  it('[HRE-03] a removal after a change was verified alone is done, and only the new commit is pushed (valid)', async () => {
    const change = { ...OTHER, remove: ['src/a.ts'] };
    const seen = await finished({ change, proposal: ALONE, status: ['D  src/a.ts'] });
    expect(seen.end).toMatchObject(HANDED_OFF);
    expect(seen.count('removePaths')).toBe(1);
    expect(seen.pushed).toStrictEqual([NEXT]);
  });

  it('[HRE-04] when a gate fails on the new commit, nothing is pushed (exceptional)', async () => {
    const change = { ...OTHER, patch: PATCH };
    const seen = await finished({ change, proposal: ALONE, rules: FAILING });
    expect(seen.end).toMatchObject({ kind: 'follow-up' });
    expect(seen.pushed).toStrictEqual([]);
    expect(seen.proposal).toMatchObject({ base: HEAD, head: NEXT, verified: false });
  });

  it('[HRE-05] a hand-off that passes the gates with no new commit records its change before the push (valid)', async () => {
    const seen = await finished({ change: CHANGE });
    expect(seen.end).toMatchObject(HANDED_OFF);
    expect(seen.pushed).toStrictEqual([HEAD]);
    expect(seen.atPush).toMatchObject([{ base: HEAD, head: HEAD, handoff: digestOf(CHANGE) }]);
  });

  it('[HRE-06] [regression] the recorded hand-off read again before and after its push commits nothing again (valid)', async () => {
    for (const effectsDone of [0, 1]) {
      const seen = await finished({ change: CHANGE, proposal: HANDED, effectsDone });
      expect(seen.end).toMatchObject(HANDED_OFF);
      expect(seen.count('commitStaged')).toBe(0);
      expect(seen.pushed).toStrictEqual(effectsDone === 0 ? [HEAD] : []);
    }
  });

  it('[HRE-07] another change than the recorded one is a new change and is committed (valid)', async () => {
    const seen = await finished({ change: OTHER, proposal: HANDED, status: [' M src/a.ts'] });
    expect(seen.count('commitStaged')).toBe(1);
    expect(seen.pushed).toStrictEqual([NEXT]);
  });

  it('[HRE-08] after the push another change is refused at the intake, with and without a recorded hand-off (invalid)', async () => {
    for (const proposal of [ALONE, HANDED]) {
      const seen = await finished({ change: OTHER, proposal, effectsDone: 1 });
      expect(seen.end).toMatchObject({ kind: 'follow-up' });
      expect(seen.said).toContain('before publishing effects');
      expect(seen.count('commitStaged')).toBe(0);
    }
  });

  it('[HRE-09] a stored run with a recorded hand-off is a valid state (valid)', () => {
    const slot = { ...sampleSlot({ phase: 'ordered' }), run: { ...sampleRun(), proposal: HANDED } };
    expect(stateProblems({ ...sampleState(), slots: [slot] })).toStrictEqual([]);
  });

  it('[HRE-10] a hand-off with an older base that took resumed work is settled by its own record before and after its push (valid)', async () => {
    const first = await finished({ change: OLDER });
    const [proposal] = first.atPush;
    expect(proposal).toMatchObject({ base: HEAD, head: HEAD, handoff: digestOf(OLDER) });
    for (const effectsDone of [0, 1]) {
      const recorded = proposal === undefined ? {} : { proposal };
      const seen = await finished({ change: OLDER, effectsDone, ...recorded });
      expect(seen.end).toMatchObject(HANDED_OFF);
      expect(seen.count('commitStaged')).toBe(0);
      expect(seen.pushed).toStrictEqual(effectsDone === 0 ? [HEAD] : []);
    }
  });

  it('[HRE-11] the same hand-off is settled when the director added a commit after it took the resumed work (valid)', async () => {
    for (const effectsDone of [0, 1]) {
      const seen = await finished({ change: OLDER, proposal: REPORTED, effectsDone, head: NEXT });
      expect(seen.end).toMatchObject(HANDED_OFF);
      expect(seen.count('commitStaged')).toBe(0);
      expect(seen.pushed).toStrictEqual(effectsDone === 0 ? [NEXT] : []);
    }
  });
});

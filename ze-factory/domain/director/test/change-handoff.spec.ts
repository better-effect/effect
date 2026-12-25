import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { settledBaseOf } from '../src/change-handoff.ts';

const BASE = 'b'.repeat(40);
const COMMITTED = 'c'.repeat(40);
const FOREIGN = 'e'.repeat(40);
const CHANGE = { base: BASE, message: 'Edit the parser' };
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

function seedOf(patch: Partial<FinishSeed> = {}): FinishSeed {
  return {
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    effects: GREEN_HANDOFF,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: PASSING,
    git: { head: BASE, status: [' M src/a.ts'] },
    ...patch,
  };
}

async function started(seed: FinishSeed, patch: object = {}): Promise<FinishBench> {
  const bench = finishBench(seed);
  const result = { ...bench.input.result, change: CHANGE, verification: 'the report', ...patch };
  await prepareFiles(bench, { ...seed, resultText: JSON.stringify(result) }, GREEN_READY_BODIES);
  return bench;
}

function commits(bench: FinishBench): number {
  return bench.git.calls.filter((call) => call.method === 'commitStaged').length;
}

function committing(bench: FinishBench): FinishBench {
  const { git } = bench.deps;
  return {
    ...bench,
    deps: {
      ...bench.deps,
      git: {
        ...git,
        status: (cwd: string) =>
          commits(bench) > 0 ? async () => Promise.resolve(ok([])) : git.status(cwd),
        head: () => async () => Promise.resolve(ok(commits(bench) > 0 ? COMMITTED : BASE)),
        countCommits: (cwd: string, range: string) =>
          range.includes('..origin/issue-')
            ? async () => Promise.resolve(ok(0))
            : git.countCommits(cwd, range),
      },
    },
  };
}

function proposalOf(bench: FinishBench) {
  return bench.cell.get().slots[0]?.run?.proposal;
}

function applied(bench: FinishBench): readonly string[] {
  return bench.tracker.commentsOf(3562).map((comment) => comment.body.split(' ')[0] ?? '');
}

describe('a change and its hand-off in one result: unit tests generated from this BDD description: Given a green result that holds a change and the whole hand-off, When the gates pass on the new commit, Then the commit is pushed and the effects run in order with no second round (CHO-01); When a gate fails, Then no effect is done, the gate follow-up names the new head, and the repaired result hands off (CHO-02, CHO-03); When the result names no evidence or holds an effect of another kind, Then it is refused before any commit (CHO-04, CHO-05); When the head moves after the commit, Then the run ends and nothing is pushed (CHO-06); When the runner starts again after the commit was verified or after the push, Then the same result goes on and commits nothing again (CHO-07, CHO-08)', () => {
  it('[CHO-01] passing gates push the new commit and do the effects of the same result, with no follow-up (valid)', async () => {
    const bench = committing(await started(seedOf()));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(commits(bench)).toBe(1);
    expect(bench.git.shaPushes).toStrictEqual([{ sha: COMMITTED, branch: 'issue-3562' }]);
    expect(applied(bench)).toContain('VERIFIED');
    expect(bench.followUps).toHaveLength(0);
  });

  it('[CHO-02] a failed gate does no effect and comes back as a gate follow-up with the new head (exceptional)', async () => {
    const bench = committing(await started(seedOf({ rules: FAILING })));
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]).toMatchObject({ kind: 'gate', effectsDone: 0 });
    expect(bench.followUps[0]?.lines.join(' ')).toContain(COMMITTED);
    expect(proposalOf(bench)).toMatchObject({ head: COMMITTED, verified: false });
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(applied(bench)).not.toContain('VERIFIED');
  });

  it('[CHO-03] a result with the head of a failed proposal as its base is committed on top of it and hands off (valid)', async () => {
    const proposal = { base: 'a'.repeat(40), head: BASE, digest: 'd', verified: false };
    const bench = committing(await started(seedOf({ run: { proposal, gateRounds: 1 } })));
    expect(await runFinish(bench)).toMatchObject({ summary: { outcome: 'handed-off' } });
    expect(bench.git.shaPushes).toStrictEqual([{ sha: COMMITTED, branch: 'issue-3562' }]);
  });

  it('[CHO-04] a hand-off with no verification is refused before the commit (invalid)', async () => {
    const bench = committing(await started(seedOf(), { verification: ' ' }));
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines.join(' ')).toContain('verification');
    expect(commits(bench)).toBe(0);
  });

  it('[CHO-05] an effect that is no part of a hand-off is refused at the intake with no commit and no gate (invalid)', async () => {
    const effects = [{ kind: 'add-label', label: 'wait:owner' }, ...GREEN_HANDOFF];
    const bench = committing(await started(seedOf(), { effects }));
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines.join(' ')).toContain('add-label is no effect of a hand-off');
    expect(commits(bench)).toBe(0);
    expect(bench.git.shaPushes).toHaveLength(0);
  });

  it('[CHO-06] a head that is not the commit of the director when the gates end stops the run with no push (exceptional)', async () => {
    const bench = await started(seedOf());
    const moved = committing(bench);
    const { deps } = moved;
    const swapped = {
      ...moved,
      deps: {
        ...deps,
        git: {
          ...deps.git,
          head: () => async () => {
            const recorded = proposalOf(bench)?.head === COMMITTED;
            if (recorded) return Promise.resolve(ok(FOREIGN));
            return Promise.resolve(ok(commits(bench) > 0 ? COMMITTED : BASE));
          },
        },
      },
    };
    expect(await runFinish(swapped)).toMatchObject({ summary: { outcome: 'failed' } });
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(bench.tracker.commentsOf(3562).at(-1)?.body).toContain(
      'worktree-changed-outside-director',
    );
  });

  it('[CHO-07] the same result after a restart with a verified commit is pushed, and after the push only the later effects run; nothing is committed again (exceptional)', async () => {
    const proposal = { base: BASE, head: COMMITTED, digest: 'd', verified: true };
    for (const effectsDone of [0, 1]) {
      const seed = seedOf({
        run: { proposal, effectsDone },
        git: { head: COMMITTED, status: [] },
      });
      const bench = await started(seed);
      const text = await run(bench.files.runs.read(SAMPLE_RUN_DIR, 'result.json'));
      await run(
        bench.files.runs.write(
          SAMPLE_RUN_DIR,
          'result-accepted.json',
          text.kind === 'ok' ? (text.value ?? '') : '',
        ),
      );
      const { git } = bench.deps;
      const countCommits: typeof git.countCommits = (cwd, range) =>
        range.includes('..origin/issue-')
          ? async () => Promise.resolve(ok(0))
          : git.countCommits(cwd, range);
      const quiet = { ...bench, deps: { ...bench.deps, git: { ...git, countCommits } } };
      expect(await runFinish(quiet)).toMatchObject({ summary: { outcome: 'handed-off' } });
      expect(commits(bench)).toBe(0);
      expect(bench.git.shaPushes).toHaveLength(1 - effectsDone);
      expect(applied(bench)).toContain('VERIFIED');
    }
  });

  it('[CHO-08] only a verified proposal settles a base (valid, invalid)', () => {
    const proposal = { base: BASE, head: COMMITTED, digest: 'd', verified: true };
    expect(settledBaseOf({ proposal })).toBe(BASE);
    expect(settledBaseOf({ proposal: { ...proposal, verified: false } })).toBeUndefined();
    expect(settledBaseOf({})).toBeUndefined();
  });
});

import { describe, it, expect } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError, MAX_GATE_ROUNDS, MAX_INPUT_ROUNDS } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { MERGE_MARK, markersText } from '@better-effect/zf-worktrees';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import {
  DIRTY_TEXT,
  MAX_EDIT_PATHS,
  MERGE_PATHS_FILE,
  NO_CHANGE_TEXT,
  REPAIRED_TEXT,
  removeProblem,
  digestOfEdit,
  editProblem,
} from '../src/proposal-edit.ts';

const base = 'b'.repeat(40);
const after = 'c'.repeat(40);
const change = { base, message: 'Edit the parser' };
const RULES = [
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: ['build-lint', 'affected', 'repository', 'no-stubs']
        .map((s) => `${s}  1.0s  ok`)
        .join('\n'),
    },
  },
  { match: ['pnpm', 'nx'] },
];

function seedOf(patch: Partial<FinishSeed> = {}): FinishSeed {
  return {
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    git: { head: base, status: [' M src/a.ts'] },
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input', change },
    rules: RULES,
    ...patch,
  };
}

const RESULT_BASE = finishBench(seedOf()).input.result;
const BLOCKED = {
  ...RESULT_BASE,
  change: undefined,
  outcome: 'blocked',
  releaseReason: 'blocked',
  cause: 'environment: the tool cannot start',
};

async function started(seed: FinishSeed, result?: unknown): Promise<FinishBench> {
  const b = finishBench(seed);
  await prepareFiles(b, {
    ...seed,
    resultText: JSON.stringify(result ?? { ...b.input.result, change }),
  });
  return b;
}

function committing(b: FinishBench, head = after): FinishBench {
  const moved = () => b.git.calls.some((c) => c.method === 'commitStaged');
  return {
    ...b,
    deps: {
      ...b.deps,
      git: {
        ...b.deps.git,
        status: (cwd: string) =>
          moved() ? async () => Promise.resolve(ok([])) : b.deps.git.status(cwd),
        head: () => async () => Promise.resolve(ok(moved() ? head : base)),
        countCommits: (cwd: string, range: string) =>
          range.includes('..origin/issue-')
            ? async () => Promise.resolve(ok(0))
            : b.deps.git.countCommits(cwd, range),
      },
    },
  };
}

function limited(b: FinishBench, gateRounds: number): FinishBench {
  return {
    ...b,
    deps: { ...b.deps, rounds: { inputRounds: MAX_INPUT_ROUNDS, gateRounds } },
  };
}

function traceOf(b: FinishBench): string {
  return (
    b.tracker
      .commentsOf(SAMPLE_ISSUE)
      .map((comment) => comment.body)
      .find((body) => body.startsWith('TRACE')) ?? ''
  );
}

function argsOf(b: FinishBench, method: string): readonly unknown[] {
  return b.git.calls.find((c) => c.method === method)?.args ?? [];
}

function proposalOf(b: FinishBench) {
  return b.cell.get().slots[0]?.run?.proposal;
}

function digestOfProposal(b: FinishBench): string {
  return proposalOf(b)?.digest ?? '';
}

function called(b: FinishBench, method: string): boolean {
  return b.git.calls.some((c) => c.method === method);
}

function said(b: FinishBench): string {
  return b.followUps.map((each) => each.lines.join(' ')).join(' | ');
}

describe('proposal of an edited worktree: unit tests generated from this BDD description: Given a result of a code stage with a change that has a base and a message and no patch, When the director checks the proposal, Then the changed files of the dirty worktree are staged by path, committed with the message, the new head is confirmed and recorded and the gates follow (PRE-01), no changed file, more than 100 files, an unsafe path, a path that is no plain file or a control character in a path is refused with a follow-up that names the paths and no git write runs (PRE-02, PRE-03, PRE-04, PRE-05), a base that is not the head is stale and a verified proposal or the round limit stops a second commit (PRE-06, PRE-07), a failed read of the paths, a failed stage, a failed commit or a head that did not move ends the run with its own cause and leaves the worktree as it is (PRE-08), a replay of a committed change with a clean worktree goes on (PRE-09), a result with no change and a dirty worktree gets a follow-up that tells the model to send change or to restore the files, while a clean worktree, a result with requests and a result of a patch change keep their rules (PRE-10, PRE-11, PRE-12), a tree that holds only the files that the prepare repaired (the root lockfile and tsconfig files) is no dirty tree for a result with no change or with a patch, and it is committed with the change of the model when one comes, also when the change names only ordinary source files (PRE-21, PRE-22, PRE-23, PRE-24), a patch change stages the repaired files by path before its commit and no other path (PRE-26, PRE-27), a result that pushes with no change over repaired files gets a follow-up that tells the model to send a change, while a result with no push does not (PRE-25), and the path rules and the digest are pure (PRE-13, PRE-14), and the configured limit of gate rounds sets the round limit of the proposal: a run under it goes on, a run at it ends with patch-round-limit, and the default of 3 applies when no value is configured (PRE-17, PRE-18, PRE-19), and a change over a merge that the director left in progress concludes the merge commit when no conflict marker is left, with the files of the model and without a count of the files of main, while a file with markers gets a follow-up and no commit and no push (PRE-29, PRE-30, PRE-31)', () => {
  it('[PRE-01] a dirty worktree with a change and no patch is staged by path, committed with the message and recorded with the new head (valid)', async () => {
    const b = committing(
      await started(
        seedOf({ git: { head: base, status: [' M src/a.ts', '?? src/b.ts', ' D src/c.ts'] } }),
      ),
    );
    const end = await runFinish(b);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(called(b, 'applyPatch')).toBe(false);
    expect(argsOf(b, 'stagePaths')[1]).toStrictEqual(['src/a.ts', 'src/b.ts', 'src/c.ts']);
    expect(argsOf(b, 'commitStaged')[1]).toBe(change.message);
    expect(said(b)).toContain(after);
    const proposal = proposalOf(b);
    expect(proposal).toMatchObject({ base, head: after, verified: true });
    expect(digestOfProposal(b)).toMatch(/^[0-9a-f]{64}$/u);
    expect(b.git.shaPushes).toHaveLength(0);
  });

  it('[PRE-02] a change over a clean worktree is refused with the text that no file changed, and nothing is staged (invalid)', async () => {
    const b = committing(await started(seedOf({ git: { head: base, status: [] } })));
    await runFinish(b);
    expect(said(b)).toContain(NO_CHANGE_TEXT);
    expect(called(b, 'stagePaths')).toBe(false);
    expect(called(b, 'commitStaged')).toBe(false);
  });

  it('[PRE-15] a change over a clean worktree that holds the work of an earlier run is taken as that work: the head is recorded as the proposal with no commit and no refusal, also when the base is an older commit; a dirty worktree with an old base stays stale (valid, invalid)', async () => {
    const resumed = {
      workflow: { name: 'Features', expedited: false },
      inputs: [{ name: 'resumed-worktree.md', path: '/run/inputs/resumed-worktree.md', what: 'w' }],
    };
    const clean = seedOf({ git: { head: base, status: [] }, orderPatch: resumed });
    const same = await started(clean);
    await runFinish(same);
    expect(said(same)).not.toContain(NO_CHANGE_TEXT);
    expect(called(same, 'commitStaged')).toBe(false);
    expect(proposalOf(same)?.head).toBe(base);
    const old = { ...change, base: 'a'.repeat(40) };
    const older = await started(clean, { ...RESULT_BASE, change: old });
    await runFinish(older);
    expect(said(older)).not.toContain('Stale change');
    expect(proposalOf(older)?.head).toBe(base);
    const dirty = await started(seedOf({ orderPatch: resumed }), { ...RESULT_BASE, change: old });
    await runFinish(dirty);
    expect(said(dirty)).toContain('Stale change');
    expect(proposalOf(dirty)).toBeUndefined();
  });

  it('[PRE-16] a change with a remove list has the director remove the files before it reads the changed paths; an absolute path, a dot segment and a guarded folder are refused by name with no removal; a removal that git refuses gets a follow-up with its text (valid, invalid, exceptional)', async () => {
    const gone = { ...change, remove: ['src/old.ts', 'test/old.spec.ts'] };
    const b = committing(await started(seedOf(), { ...RESULT_BASE, change: gone }));
    await runFinish(b);
    expect(argsOf(b, 'removePaths')[1]).toStrictEqual(['src/old.ts', 'test/old.spec.ts']);
    const order = b.git.calls.map((c) => c.method);
    expect(order.indexOf('removePaths')).toBeLessThan(order.indexOf('changedPaths'));
    expect(called(b, 'commitStaged')).toBe(true);
    for (const bad of ['/etc/passwd', '../up.ts', '.git/config', 'a/node_modules/x.js']) {
      const refused = committing(
        await started(seedOf(), { ...RESULT_BASE, change: { ...change, remove: [bad] } }),
      );
      await runFinish(refused);
      expect(said(refused)).toContain('The director removes no file with these paths');
      expect(called(refused, 'removePaths')).toBe(false);
      expect(called(refused, 'commitStaged')).toBe(false);
    }
    const failing = await started(seedOf(), { ...RESULT_BASE, change: gone });
    failing.git.failNext('removePaths', 'git rm failed', 'has local modifications');
    await runFinish(failing);
    expect(said(failing)).toContain('The director cannot remove');
    expect(called(failing, 'commitStaged')).toBe(false);
    expect(removeProblem(['src/a.ts'])).toBeUndefined();
  });

  it('[PRE-03] more than 100 changed files are refused with their count (invalid)', async () => {
    const lines = Array.from({ length: MAX_EDIT_PATHS + 1 }, (_, i) => ` M src/f${String(i)}.ts`);
    const b = committing(await started(seedOf({ git: { head: base, status: lines } })));
    await runFinish(b);
    expect(said(b)).toContain('You changed 101 files');
    expect(called(b, 'stagePaths')).toBe(false);
    const edge = Array.from({ length: MAX_EDIT_PATHS }, (_, i) => ` M src/f${String(i)}.ts`);
    const fits = committing(await started(seedOf({ git: { head: base, status: edge } })));
    await runFinish(fits);
    expect(called(fits, 'stagePaths')).toBe(true);
  });

  it('[PRE-04] a path under .husky, .git, node_modules, .env or with a dot segment is refused by name and nothing is staged (invalid)', async () => {
    for (const bad of [
      '.husky/pre-commit',
      '.github/workflows/x.yml',
      'node_modules/x/index.js',
      '.env.local',
      'src/../x.ts',
      'src/./x.ts',
      'src//x.ts',
    ]) {
      const b = committing(
        await started(seedOf({ git: { head: base, status: [' M src/a.ts', `?? ${bad}`] } })),
      );
      await runFinish(b);
      expect(said(b)).toContain(
        `The director commits no file with these paths: ${JSON.stringify(bad)}`,
      );
      expect(called(b, 'stagePaths')).toBe(false);
      expect(called(b, 'commitStaged')).toBe(false);
    }
  });

  it('[PRE-05] a link, a nested repository, a submodule or a changed mode is refused by name, and so is a control character in a path (invalid, exceptional)', async () => {
    const odd = await started(
      seedOf({
        git: {
          head: base,
          changedPaths: {
            [WORKTREE]: [
              { path: 'src/a.ts', regular: true },
              { path: 'link', regular: false },
              { path: 'nested/', regular: false },
            ],
          },
        },
      }),
    );
    await runFinish(committing(odd));
    expect(said(odd)).toContain('These entries are a link');
    expect(said(odd)).toContain('"link", "nested/"');
    expect(called(odd, 'stagePaths')).toBe(false);
    const control = committing(
      await started(seedOf({ git: { head: base, status: [' M src/a\tb.ts'] } })),
    );
    await runFinish(control);
    expect(said(control)).toContain('The director commits no file with these paths');
    expect(called(control, 'stagePaths')).toBe(false);
  });

  it('[PRE-06] a base that is not the head is stale with the new wording and nothing is staged (invalid)', async () => {
    const stale = { ...change, base: 'a'.repeat(40) };
    const b = committing(await started(seedOf(), { ...RESULT_BASE, change: stale }));
    await runFinish(b);
    expect(said(b)).toContain(`Stale change. Read the updated files and use base ${base}`);
    expect(called(b, 'stagePaths')).toBe(false);
    const bad = committing(
      await started(seedOf(), {
        ...RESULT_BASE,
        change: { ...change, message: 'one\ntwo' },
      }),
    );
    await runFinish(bad);
    expect(said(bad)).toContain('Invalid base or commit subject.');
    expect(called(bad, 'stagePaths')).toBe(false);
  });

  it('[PRE-07] a verified proposal gets a follow-up and the round limit ends the run before any stage (invalid, exceptional)', async () => {
    const verified = await started(
      seedOf({ run: { proposal: { base, head: base, digest: 'd', verified: true } } }),
    );
    await runFinish(committing(verified));
    expect(said(verified)).toContain('The director already verified');
    expect(called(verified, 'stagePaths')).toBe(false);
    const limit = await started(seedOf({ run: { gateRounds: MAX_GATE_ROUNDS } }));
    expect(await runFinish(committing(limit))).toMatchObject({ kind: 'finished' });
    expect(traceOf(limit)).toContain('cause: patch-round-limit');
    expect(called(limit, 'stagePaths')).toBe(false);
  });

  it('[PRE-20] a change that arrives while the director stops ends the run as stopped by a person, with no stage and no failed run for the item (exceptional)', async () => {
    const b = committing(await started(seedOf({ stoppedFlag: true })));
    expect(await runFinish(b)).toMatchObject({ kind: 'finished' });
    expect(traceOf(b)).toContain('cause: stopped-by-a-person');
    expect(traceOf(b)).not.toContain('director-stopping');
    expect(called(b, 'stagePaths')).toBe(false);
  });

  it('[PRE-28] a change that arrives during a drain is staged and committed like any other change, and only a stop now or a stopped slot refuses it (valid, invalid)', async () => {
    const draining = await started(seedOf());
    draining.flags.stopping = true;
    const drained = committing(draining);
    expect(await runFinish(drained)).toMatchObject({ kind: 'follow-up' });
    expect(called(drained, 'stagePaths')).toBe(true);
    expect(traceOf(drained)).not.toContain('cause: stopped-by-a-person');
    const now = await started(seedOf());
    now.flags.stopped = true;
    now.flags.stopping = true;
    const cut = committing(now);
    expect(await runFinish(cut)).toMatchObject({ kind: 'finished' });
    expect(called(cut, 'stagePaths')).toBe(false);
    expect(traceOf(cut)).toContain('cause: stopped-by-a-person');
  });

  it('[PRE-17] with a configured limit of 6 a run that did 3 rounds goes on to the stage of the change (valid)', async () => {
    const b = limited(committing(await started(seedOf({ run: { gateRounds: 3 } }))), 6);
    await runFinish(b);
    expect(traceOf(b)).not.toContain('patch-round-limit');
    expect(called(b, 'stagePaths')).toBe(true);
  });

  it('[PRE-18] with a configured limit of 6 the run that did 5 rounds goes on and the run that did 6 ends with patch-round-limit (invalid)', async () => {
    const last = limited(committing(await started(seedOf({ run: { gateRounds: 5 } }))), 6);
    await runFinish(last);
    expect(traceOf(last)).not.toContain('patch-round-limit');
    expect(called(last, 'stagePaths')).toBe(true);
    const over = limited(committing(await started(seedOf({ run: { gateRounds: 6 } }))), 6);
    expect(await runFinish(over)).toMatchObject({ kind: 'finished' });
    expect(traceOf(over)).toContain('cause: patch-round-limit');
    expect(called(over, 'stagePaths')).toBe(false);
  });

  it('[PRE-19] with no configured value the default of 3 applies: the third round ends the run and the second goes on (exceptional)', async () => {
    const second = committing(await started(seedOf({ run: { gateRounds: MAX_GATE_ROUNDS - 1 } })));
    await runFinish(second);
    expect(traceOf(second)).not.toContain('patch-round-limit');
    expect(called(second, 'stagePaths')).toBe(true);
    const third = committing(await started(seedOf({ run: { gateRounds: MAX_GATE_ROUNDS } })));
    await runFinish(third);
    expect(traceOf(third)).toContain('cause: patch-round-limit');
    expect(called(third, 'stagePaths')).toBe(false);
  });

  it('[PRE-08] a failed read, stage or commit and a head that did not move end the run with their own cause (exceptional)', async () => {
    const methods = ['changedPaths', 'stagePaths', 'commitStaged'] as const;
    for (const method of methods) {
      const b = committing(await started(seedOf()));
      b.git.failNext(method, 'boom');
      expect(await runFinish(b)).toMatchObject({
        kind: 'finished',
        summary: { outcome: 'failed' },
      });
      expect(traceOf(b)).toContain('cause: director-commit-failed');
      expect(called(b, 'restorePaths')).toBe(false);
    }
    const still = await started(seedOf());
    await runFinish(still);
    expect(traceOf(still)).toContain('cause: director-commit-unconfirmed');
  });

  it('[PRE-09] a replay of a committed change with a clean worktree goes on and commits nothing again (valid, exceptional)', async () => {
    const seed = seedOf({
      git: { head: after, status: [] },
      run: { proposal: { base, head: after, digest: 'd', verified: false } },
    });
    const b = await started(seed);
    const before = called(b, 'commitStaged');
    await runFinish(b);
    expect(before).toBe(false);
    expect(called(b, 'commitStaged')).toBe(false);
    expect(said(b)).not.toContain('Stale change');
    const moved = await started(seedOf({ git: { head: after, status: [] } }));
    await runFinish(moved);
    expect(traceOf(moved)).toContain('cause: worktree-changed-outside-director');
    expect(called(moved, 'commitStaged')).toBe(false);
  });

  it('[PRE-10] a result with no change over a dirty worktree gets the follow-up that tells to send change or to restore the files, also with a push effect (invalid)', async () => {
    const plain = await started(seedOf(), BLOCKED);
    expect(await runFinish(plain)).toMatchObject({ kind: 'follow-up' });
    expect(said(plain)).toContain(DIRTY_TEXT);
    const pushSeed = seedOf({
      effects: GREEN_HANDOFF,
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
      noReleaseReason: false,
    });
    const pushing = finishBench(pushSeed);
    await prepareFiles(
      pushing,
      {
        ...pushSeed,
        resultText: JSON.stringify({ ...pushing.input.result, verification: 'checked' }),
      },
      GREEN_READY_BODIES,
    );
    await runFinish(pushing);
    expect(said(pushing)).toContain(DIRTY_TEXT);
    expect(called(pushing, 'commitStaged')).toBe(false);
  });

  it('[PRE-11] a result with no change over a clean worktree, or with requests over a dirty one, has no follow-up of this kind (valid)', async () => {
    const clean = await started(seedOf({ git: { head: base, status: [] } }), BLOCKED);
    expect(await runFinish(clean)).toMatchObject({ kind: 'finished' });
    expect(said(clean)).toBe('');
    const asking = await started(seedOf(), {
      ...RESULT_BASE,
      change: undefined,
      requests: [{ kind: 'issue', number: 7 }],
    });
    await runFinish(asking);
    expect(said(asking)).not.toContain(DIRTY_TEXT);
  });

  it('[PRE-12] a change with a patch over a dirty worktree still ends the run as before (invalid)', async () => {
    const patch = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-old\n+new\n';
    const b = await started(seedOf(), {
      ...RESULT_BASE,
      change: { ...change, patch },
    });
    expect(await runFinish(b)).toMatchObject({ kind: 'finished' });
    expect(traceOf(b)).toContain('cause: patch-requires-clean-worktree');
    expect(called(b, 'applyPatch')).toBe(false);
    expect(called(b, 'stagePaths')).toBe(false);
  });

  it('[PRE-21] a result with no change over a tree that holds only the repaired lockfile gets no dirty-tree follow-up, and the same tree with one more changed file does (valid, invalid)', async () => {
    const only = await started(
      seedOf({ git: { head: base, status: [' M pnpm-lock.yaml'] } }),
      BLOCKED,
    );
    expect(await runFinish(only)).toMatchObject({ kind: 'finished' });
    expect(said(only)).not.toContain(DIRTY_TEXT);
    const more = await started(
      seedOf({ git: { head: base, status: [' M pnpm-lock.yaml', ' M src/a.ts'] } }),
      BLOCKED,
    );
    expect(await runFinish(more)).toMatchObject({ kind: 'follow-up' });
    expect(said(more)).toContain(DIRTY_TEXT);
  });

  it('[PRE-22] a change over a tree with the repaired lockfile and a changed file commits both in one commit with no refusal for a dirty tree (valid)', async () => {
    const b = committing(
      await started(
        seedOf({ git: { head: base, status: [' M pnpm-lock.yaml', ' M packages/x/src/a.ts'] } }),
      ),
    );
    await runFinish(b);
    expect(argsOf(b, 'stagePaths')[1]).toStrictEqual(['pnpm-lock.yaml', 'packages/x/src/a.ts']);
    expect(b.git.calls.filter((c) => c.method === 'commitStaged')).toHaveLength(1);
    expect(said(b)).not.toContain(DIRTY_TEXT);
    expect(traceOf(b)).not.toContain('patch-requires-clean-worktree');
  });

  it('[PRE-23] a change with a patch over a tree that holds only the repaired lockfile is no stop for a dirty tree (exceptional)', async () => {
    const patch = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-old\n+new\n';
    const b = committing(
      await started(seedOf({ git: { head: base, status: [' M pnpm-lock.yaml'] } }), {
        ...RESULT_BASE,
        change: { ...change, patch },
      }),
    );
    await runFinish(b);
    expect(traceOf(b)).not.toContain('patch-requires-clean-worktree');
    expect(called(b, 'applyPatch')).toBe(true);
  });

  it('[PRE-24] a change over a tree with a repaired lockfile, a repaired tsconfig file and a source file stages the three paths in one stage and commits once (valid)', async () => {
    const paths = ['pnpm-lock.yaml', 'packages/x/tsconfig.lib.json', 'packages/x/src/a.ts'];
    const b = committing(
      await started(seedOf({ git: { head: base, status: paths.map((each) => ` M ${each}`) } })),
    );
    await runFinish(b);
    expect(argsOf(b, 'stagePaths')[1]).toStrictEqual(paths);
    expect(b.git.calls.find((c) => c.method === 'stagePaths')?.args[1]).toStrictEqual(paths);
    expect(b.git.calls.filter((c) => c.method === 'commitStaged')).toHaveLength(1);
    expect(said(b)).not.toContain(DIRTY_TEXT);
  });

  it('[PRE-25] a result that pushes with no change over repaired files gets the follow-up to send a change and commits nothing, while the same result with no push and a push over a clean tree do not (invalid, valid, exceptional)', async () => {
    const repaired = [' M pnpm-lock.yaml', ' M packages/x/tsconfig.json'];
    const pushing = async (status: readonly string[]): Promise<FinishBench> => {
      const pushSeed = seedOf({
        effects: GREEN_HANDOFF,
        result: { outcome: 'handed-off', releaseReason: 'handoff' },
        noReleaseReason: false,
        git: { head: base, status },
      });
      const b = finishBench(pushSeed);
      await prepareFiles(
        b,
        { ...pushSeed, resultText: JSON.stringify({ ...b.input.result, verification: 'checked' }) },
        GREEN_READY_BODIES,
      );
      return b;
    };
    const over = await pushing(repaired);
    expect(await runFinish(over)).toMatchObject({ kind: 'follow-up' });
    expect(said(over)).toContain(REPAIRED_TEXT);
    expect(said(over)).not.toContain(DIRTY_TEXT);
    expect(called(over, 'stagePaths')).toBe(false);
    expect(called(over, 'commitStaged')).toBe(false);
    const quiet = await started(seedOf({ git: { head: base, status: repaired } }), BLOCKED);
    await runFinish(quiet);
    expect(said(quiet)).not.toContain(REPAIRED_TEXT);
    const clean = await pushing([]);
    await runFinish(clean);
    expect(said(clean)).not.toContain(REPAIRED_TEXT);
  });

  it('[PRE-26] a patch change over repaired files stages exactly those paths after the patch and before the commit (valid)', async () => {
    const patch = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-old\n+new\n';
    const b = committing(
      await started(
        seedOf({
          git: { head: base, status: [' M pnpm-lock.yaml', 'M  packages/x/tsconfig.lib.json'] },
        }),
        { ...RESULT_BASE, change: { ...change, patch } },
      ),
    );
    await runFinish(b);
    const order = b.git.calls.map((c) => c.method);
    expect(argsOf(b, 'stagePaths')[1]).toStrictEqual([
      'pnpm-lock.yaml',
      'packages/x/tsconfig.lib.json',
    ]);
    expect(order.indexOf('applyPatch')).toBeLessThan(order.indexOf('stagePaths'));
    expect(order.indexOf('stagePaths')).toBeLessThan(order.indexOf('commitStaged'));
  });

  it('[PRE-27] a patch change stages no path of a tree that holds another changed file or a lockfile of a folder, and a failed stage of the repaired files ends the run (invalid, exceptional)', async () => {
    const patch = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-old\n+new\n';
    for (const status of [
      [' M pnpm-lock.yaml', ' M src/other.ts'],
      [' M packages/x/pnpm-lock.yaml'],
      [' M pnpm-lock.yaml', '?? tsconfig.json'],
    ]) {
      const b = committing(
        await started(seedOf({ git: { head: base, status } }), {
          ...RESULT_BASE,
          change: { ...change, patch },
        }),
      );
      await runFinish(b);
      expect(traceOf(b)).toContain('cause: patch-requires-clean-worktree');
      expect(called(b, 'stagePaths')).toBe(false);
      expect(called(b, 'commitStaged')).toBe(false);
    }
    const failing = committing(
      await started(seedOf({ git: { head: base, status: [' M pnpm-lock.yaml'] } }), {
        ...RESULT_BASE,
        change: { ...change, patch },
      }),
    );
    const refusing = {
      ...failing,
      deps: {
        ...failing.deps,
        git: {
          ...failing.deps.git,
          stagePaths: (): Op<undefined, GitError> => async () =>
            Promise.resolve(err(new GitError({ message: 'boom', args: [], stderr: '' }))),
        },
      },
    };
    await runFinish(refusing);
    expect(traceOf(refusing)).toContain('cause: director-commit-failed');
    expect(called(refusing, 'commitStaged')).toBe(false);
  });

  it('[PRE-13] the path rules refuse an empty list, a long list, odd entries and unsafe names, in this order, and accept plain files (valid, invalid)', () => {
    const plain = [{ path: 'src/a.ts', regular: true }];
    expect(editProblem(plain)).toBeUndefined();
    expect(editProblem([])).toBe(NO_CHANGE_TEXT);
    expect(
      editProblem(
        Array.from({ length: 101 }, (_, i) => ({ path: `f${String(i)}`, regular: true })),
      ),
    ).toContain('101 files');
    expect(editProblem([{ path: '.husky/x', regular: false }])).toContain('plain files only');
    expect(editProblem([{ path: '.husky/x', regular: true }])).toContain('.husky/x');
    const many = Array.from({ length: 12 }, (_, i) => ({
      path: `.env${String(i)}`,
      regular: true,
    }));
    expect(editProblem(many)).toContain('and 2 more');
    for (const name of [
      'a.ts',
      'a b.ts',
      'docs/readme.md',
      'src/.eslintrc.cjs',
      'my.gitkeep',
      'envs/x',
    ]) {
      expect(editProblem([{ path: name, regular: true }])).toBeUndefined();
    }
  });

  it('[PRE-14] the digest of an edit is the same for any order of the paths and changes with the head or a path (valid, invalid)', () => {
    const one = [
      { path: 'a', regular: true },
      { path: 'b', regular: true },
    ];
    const two = one.toReversed();
    expect(digestOfEdit(one, after)).toBe(digestOfEdit(two, after));
    expect(digestOfEdit(one, after)).not.toBe(digestOfEdit(one, base));
    expect(digestOfEdit(one, after)).not.toBe(digestOfEdit([{ path: 'a', regular: true }], after));
    expect(digestOfEdit(one, after)).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('[PRE-29] a change over a merge in progress whose conflicted file holds no marker concludes the merge: the director stages the resolved file, then the files of the model and not the files that only main staged, and commits with the message (valid) [regression]', async () => {
    const fromMain = Array.from(
      { length: MAX_EDIT_PATHS + 1 },
      (_, i) => `M  main/f${String(i)}.ts`,
    );
    const status = ['UU src/a.ts', ' M src/own.ts', 'A  .github/new.yml', ...fromMain];
    const b = committing(
      await started(
        seedOf({
          git: { head: base, status, operation: MERGE_MARK },
          texts: { [`${WORKTREE}/src/a.ts`]: 'resolved\n' },
        }),
      ),
    );
    await runFinish(b);
    const staged = b.git.calls.filter((c) => c.method === 'stagePaths').map((c) => c.args[1]);
    expect(staged).toStrictEqual([['src/a.ts'], ['src/a.ts', 'src/own.ts']]);
    expect(argsOf(b, 'commitStaged')[1]).toBe(change.message);
    expect(said(b)).not.toContain('You changed');
    expect(said(b)).not.toContain('The director commits no file');
    expect(proposalOf(b)).toMatchObject({ base, head: after });
  });

  it('[PRE-30] a change over a merge in progress whose file still holds conflict markers gets a follow-up that names the file: nothing is staged, nothing is committed and nothing is pushed (invalid) [regression]', async () => {
    const marked = '<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> origin/main\n';
    const b = committing(
      await started(
        seedOf({
          git: { head: base, status: ['UU src/a.ts', 'M  main/b.ts'], operation: MERGE_MARK },
          texts: { [`${WORKTREE}/src/a.ts`]: marked },
        }),
      ),
    );
    const end = await runFinish(b);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(said(b)).toContain(markersText(['src/a.ts']));
    expect(called(b, 'stagePaths')).toBe(false);
    expect(called(b, 'commitStaged')).toBe(false);
    expect(proposalOf(b)).toBeUndefined();
    expect(b.git.shaPushes).toHaveLength(0);
  });

  it('[PRE-31] a change over a merge in progress with no conflict and no file of the model still concludes the merge commit, and is not refused as no change (valid) [regression]', async () => {
    const b = committing(
      await started(
        seedOf({ git: { head: base, status: ['M  main/b.ts'], operation: MERGE_MARK } }),
      ),
    );
    await runFinish(b);
    expect(said(b)).not.toContain(NO_CHANGE_TEXT);
    expect(called(b, 'commitStaged')).toBe(true);
    expect(proposalOf(b)).toMatchObject({ base, head: after });
  });

  it('[PRE-32] a change over a merge in progress is not refused as already verified: the director takes the proposal as not verified, concludes the merge commit and records the new head, and with no merge the refusal stays (valid, invalid) [regression]', async () => {
    const proposal = { base, head: base, digest: 'd', verified: true };
    const b = committing(
      await started(
        seedOf({
          run: { proposal },
          git: { head: base, status: ['UU src/a.ts'], operation: MERGE_MARK },
          texts: { [`${WORKTREE}/src/a.ts`]: 'resolved\n' },
        }),
      ),
    );
    await runFinish(b);
    expect(said(b)).not.toContain('The director already verified');
    expect(called(b, 'commitStaged')).toBe(true);
    expect(proposalOf(b)).toMatchObject({ base, head: after });
    const plain = await started(seedOf({ run: { proposal } }));
    await runFinish(committing(plain));
    expect(said(plain)).toContain('The director already verified');
  });

  it('[PRE-33] a result with no change that is not completed or handed-off over a merge in progress gets no dirty-tree follow-up, and a handed-off result over the same merge still gets it (valid, invalid) [regression]', async () => {
    const git = { head: base, status: ['UU src/a.ts', 'M  main/b.ts'], operation: MERGE_MARK };
    const blocked = await started(seedOf({ git }), BLOCKED);
    await runFinish(blocked);
    expect(said(blocked)).not.toContain(DIRTY_TEXT);
    const pushSeed = seedOf({
      git,
      effects: GREEN_HANDOFF,
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
      noReleaseReason: false,
    });
    const pushing = finishBench(pushSeed);
    await prepareFiles(
      pushing,
      {
        ...pushSeed,
        resultText: JSON.stringify({ ...pushing.input.result, verification: 'checked' }),
      },
      GREEN_READY_BODIES,
    );
    await runFinish(pushing);
    expect(said(pushing)).toContain(DIRTY_TEXT);
  });

  it('[PRE-34] the director keeps the list of the paths that were unmerged in the run folder, and a later round checks each of them for markers, also a path that is no longer unmerged (valid, invalid) [regression]', async () => {
    const marked = 'ours\n=======\ntheirs\n';
    const list = `${SAMPLE_RUN_DIR}/${MERGE_PATHS_FILE}`;
    const first = committing(
      await started(
        seedOf({
          git: { head: base, status: ['UU src/a.ts', 'UU src/c.ts'], operation: MERGE_MARK },
          texts: { [`${WORKTREE}/src/a.ts`]: marked, [`${WORKTREE}/src/c.ts`]: 'done\n' },
        }),
      ),
    );
    await runFinish(first);
    expect(said(first)).toContain(markersText(['src/a.ts']));
    expect(first.files.runFiles()[list]).toBe('["src/a.ts","src/c.ts"]');
    const later = committing(
      await started(
        seedOf({
          git: { head: base, status: ['M  src/a.ts', 'UU src/c.ts'], operation: MERGE_MARK },
          texts: {
            [`${WORKTREE}/src/a.ts`]: marked,
            [`${WORKTREE}/src/c.ts`]: 'done\n',
            [list]: '["src/a.ts","src/c.ts"]',
          },
        }),
      ),
    );
    await runFinish(later);
    expect(said(later)).toContain(markersText(['src/a.ts']));
    expect(called(later, 'stagePaths')).toBe(false);
    expect(called(later, 'commitStaged')).toBe(false);
  });
});

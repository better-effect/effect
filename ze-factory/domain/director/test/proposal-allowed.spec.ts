import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { CommitAllowEntry } from '@better-effect/zf-model';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { addedLinesOf, addsExactly } from '../src/proposal-allowed.ts';
import { editProblem, removeProblem } from '../src/proposal-edit.ts';
import { patchProblem } from '../src/proposal.ts';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BASE = 'b'.repeat(40);
const AFTER = 'c'.repeat(40);
const CI = '.github/workflows/ci.yml';
const LINES = ['      - name: Docs', '        run: pnpm docs'];
const ENTRY: CommitAllowEntry = { issue: SAMPLE_ISSUE, path: CI, addsOnly: LINES };
const CHANGE = { base: BASE, message: 'Run the docs in CI' };
const REFUSED_PATH = 'The director commits no file with these paths';
const REFUSED_LINES = 'only when the change adds exactly these lines';

function diffOf(...body: readonly string[]): string {
  return [
    `diff --git a/${CI} b/${CI}`,
    'index 1111111..2222222 100644',
    `--- a/${CI}`,
    `+++ b/${CI}`,
    '@@ -1,2 +1,4 @@ jobs:',
    ' a: 1',
    ...body,
    ' b: 2',
    '',
  ].join('\n');
}

const ADDED = LINES.map((line) => `+${line}`);
const GOOD = diffOf(...ADDED);

interface Case {
  readonly allow?: readonly CommitAllowEntry[];
  readonly files?: readonly string[];
  readonly diff?: string;
  readonly onBranch?: readonly string[];
  readonly regular?: boolean;
  readonly fail?: 'diffCached' | 'stagedPaths';
}

async function finished(c: Case): Promise<FinishBench> {
  const files = c.files ?? ['src/a.ts', CI];
  const found = files.map((path) => ({ path, regular: c.regular ?? true }));
  const seed: FinishSeed = {
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    git: {
      head: BASE,
      status: files.map((file) => ` M ${file}`),
      changedPaths: { [WORKTREE]: found },
      stagedPaths: found,
      diffCached: c.diff ?? GOOD,
      diff: (c.onBranch ?? []).join('\n'),
    },
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input', change: CHANGE },
    rules: [{ match: ['node'] }, { match: ['pnpm'] }],
  };
  const made = finishBench(seed);
  await prepareFiles(made, {
    ...seed,
    resultText: JSON.stringify({ ...made.input.result, change: CHANGE }),
  });
  const moved = (): boolean => called(made, 'commitStaged');
  const { git } = made.deps;
  const bench: FinishBench = {
    ...made,
    deps: {
      ...made.deps,
      ...(c.allow === undefined ? {} : { commitAllow: c.allow }),
      git: {
        ...git,
        status: (cwd) => (moved() ? async () => Promise.resolve(ok([])) : git.status(cwd)),
        head: () => async () => Promise.resolve(ok(moved() ? AFTER : BASE)),
      },
    },
  };
  if (c.fail !== undefined) made.git.failNext(c.fail, 'git failed');
  await runFinish(bench);
  return bench;
}

function called(bench: FinishBench, method: string): boolean {
  return bench.git.calls.some((call) => call.method === method);
}

function said(bench: FinishBench): string {
  return bench.followUps.flatMap((each) => each.lines).join(' ');
}

describe('an allowed file of one issue: unit tests generated from this BDD description: Given the list commitAllow and a change of a worktree, When the director checks and commits the change, Then the listed file of the listed issue is committed when it adds exactly the listed lines (PAL-01), another issue, another path and a guarded path are refused as before (PAL-02, PAL-03, PAL-04), a diff that adds another line, removes a line or is no text is refused with no commit (PAL-05, PAL-06), the file is committed one time in a branch (PAL-07), a failed read makes no commit (PAL-08), a link in the place of the file is refused (PAL-09), an entry with no lines opens only the file (PAL-10), a list with no entry asks git nothing more (PAL-11), and the ways to remove a file and to send a diff stay closed (PAL-12)', () => {
  it('[PAL-01] the listed file of the listed issue is staged, compared and committed (valid)', async () => {
    const bench = await finished({ allow: [ENTRY] });
    expect(called(bench, 'commitStaged')).toBe(true);
    const staged = bench.git.calls.find((call) => call.method === 'stagePaths');
    expect(staged?.args[1]).toStrictEqual(['src/a.ts', CI]);
    const compared = bench.git.calls.find((call) => call.method === 'diffCached');
    expect(compared?.args).toStrictEqual([WORKTREE, [CI]]);
  });

  it('[PAL-02] the same file for another issue is refused, and nothing is staged (invalid)', async () => {
    const bench = await finished({ allow: [{ ...ENTRY, issue: SAMPLE_ISSUE + 1 }] });
    expect(said(bench)).toContain(`${REFUSED_PATH}: ${JSON.stringify(CI)}`);
    expect(called(bench, 'stagePaths')).toBe(false);
    expect(called(bench, 'commitStaged')).toBe(false);
  });

  it('[PAL-03] another path under .github is refused, also beside the listed file (invalid)', async () => {
    for (const bad of [
      '.github/workflows/ci.yaml',
      '.github/workflows/CI.yml',
      '.github/workflows/ci.yml/x',
      '.github/CODEOWNERS',
      '.github/workflows/../workflows/ci.yml',
      '.github/workflows/ci.yml\n',
      `x/${CI}`,
    ]) {
      const bench = await finished({ allow: [ENTRY], files: [CI, bad] });
      expect(said(bench)).toContain(`${REFUSED_PATH}: ${JSON.stringify(bad)}`);
      expect(called(bench, 'stagePaths')).toBe(false);
    }
  });

  it('[PAL-04] a guarded path stays refused when the list names it past the config check (exceptional)', async () => {
    for (const bad of ['.git/config', '.env', '.husky/x', 'node_modules/x.yml', '../ci.yml']) {
      const bench = await finished({
        allow: [{ issue: SAMPLE_ISSUE, path: bad }],
        files: [bad],
      });
      expect(said(bench)).toContain(`${REFUSED_PATH}: ${JSON.stringify(bad)}`);
      expect(called(bench, 'commitStaged')).toBe(false);
    }
  });

  it('[PAL-05] a diff that adds more, adds less, changes the order or the spaces, or removes a line makes no commit (invalid)', async () => {
    const [first = '', second = ''] = ADDED;
    for (const diff of [
      diffOf(...ADDED, '+        env: x'),
      diffOf('+', ...ADDED),
      diffOf(first),
      diffOf(second, first),
      diffOf(first, `${second} `),
      diffOf(first, `${second}\r`),
      diffOf('-      - name: Old', ...ADDED),
      diffOf('-      - name: Old'),
    ]) {
      const bench = await finished({ allow: [ENTRY], diff });
      expect(said(bench)).toContain(REFUSED_LINES);
      expect(called(bench, 'commitStaged')).toBe(false);
    }
  });

  it('[PAL-06] a binary diff, an empty diff, a second file and a missing last line break are no exact diff (exceptional)', () => {
    expect(addsExactly(GOOD, LINES)).toBe(true);
    expect(addedLinesOf(GOOD)).toStrictEqual(LINES);
    for (const diff of [
      '',
      `diff --git a/${CI} b/${CI}\nGIT binary patch\nliteral 3\nabc\n`,
      `${GOOD}${GOOD}`,
      diffOf(...ADDED, '\\ No newline at end of file'),
    ]) {
      expect(addedLinesOf(diff)).toBeUndefined();
      expect(addsExactly(diff, LINES)).toBe(false);
    }
  });

  it('[PAL-07] a branch that already holds a change of the file gets no second one, and an edit of other files goes on (invalid, valid)', async () => {
    const again = await finished({ allow: [ENTRY], onBranch: [CI] });
    expect(said(again)).toContain('The director commits that file one time');
    expect(called(again, 'commitStaged')).toBe(false);
    const other = await finished({ allow: [ENTRY], onBranch: [CI], files: ['src/a.ts'] });
    expect(called(other, 'commitStaged')).toBe(true);
    expect(called(other, 'diffCached')).toBe(false);
  });

  it('[PAL-08] a git read that fails makes no commit (exceptional)', async () => {
    for (const fail of ['diffCached', 'stagedPaths'] as const) {
      const bench = await finished({ allow: [ENTRY], fail });
      expect(called(bench, 'commitStaged')).toBe(false);
    }
  });

  it('[PAL-09] a link in the place of the file is refused (invalid)', async () => {
    const bench = await finished({ allow: [ENTRY], files: [CI], regular: false });
    expect(said(bench)).toContain('The director commits plain files only');
    expect(called(bench, 'commitStaged')).toBe(false);
  });

  it('[PAL-10] an entry with no lines lets each edit of that one file through (valid)', async () => {
    const allow = [{ issue: SAMPLE_ISSUE, path: CI }];
    const bench = await finished({ allow, diff: diffOf('-x') });
    expect(called(bench, 'commitStaged')).toBe(true);
    expect(called(bench, 'diffCached')).toBe(false);
  });

  it('[PAL-11] an empty list and no list make the same git calls and give the same text (exceptional)', async () => {
    for (const files of [['src/a.ts'], [CI]]) {
      const none = await finished({ files });
      const empty = await finished({ files, allow: [] });
      expect(empty.git.calls).toStrictEqual(none.git.calls);
      expect(said(empty)).toBe(said(none));
      expect(called(none, 'diffCached')).toBe(false);
    }
    expect(editProblem([{ path: CI, regular: true }])).toContain(REFUSED_PATH);
    expect(editProblem([{ path: CI, regular: true }], [], [CI])).toBeUndefined();
  });

  it('[PAL-12] the director removes no such file and takes no diff of it (invalid)', () => {
    expect(removeProblem([CI])).toContain('The director removes no file with these paths');
    expect(patchProblem({ ...CHANGE, patch: GOOD })).toBe('Unsafe or repeated patch path.');
  });
});

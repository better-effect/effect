import { describe, expect, it } from '@rstest/core';
import { FAKE_SHA, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { again, gate, setup, whyOf, WORKTREE } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const ISSUE = `${SAMPLE_RUN_DIR}/inputs/issue.md`;
const MARKERS = `${SAMPLE_RUN_DIR}/inputs/markers.txt`;
const READY = '2026-12-02T10:00:00Z plan-ready issue https://x/1 PLAN READY round=2\n';
const PLAN = [
  '## How',
  '### src/a.ts',
  '### test/a.spec.ts (new)',
  '### test/old.spec.ts (no change)',
  '<!-- red-files',
  'tools/project.json',
  '-->',
  'The reader src/mentioned.ts stays.',
].join('\n');
const ALL = 'test/a.spec.ts\ntools/project.json\n';

function handIn(state: 'red' | 'green', diff: string, patch: Setup = {}): Setup {
  const { commands } = setup().input;
  return {
    ...patch,
    files: { [ISSUE]: PLAN, ...patch.files },
    git: { diff, ...patch.git },
    input: {
      state,
      localGates: ['clean-tree', 'has-commits'],
      commands: { ...commands, planRunOnRecord: 'note' },
      ...patch.input,
    },
  };
}

describe('the hand-in against the file list of the plan: unit tests generated from this BDD description: Given a RED or GREEN run whose gates pass and the plan that its order saved, When the runner compares the branch with the plan, Then a planned RED file that the branch does not change is asked for once (GPL-01, GPL-02), a plan that is newer than the last commit is asked for once (GPL-03), a GREEN change that the plan does not list is asked for once, but not a changeset, a generated file, a test, a file that the plan names or a move-only split (GPL-04, GPL-05), and with the key off, with no saved plan or with a git error nothing is asked (GPL-06, GPL-07)', () => {
  it('[GPL-01] a RED branch that changes each planned RED file passes (valid)', async () => {
    expect((await gate(handIn('red', ALL))).result.kind).toBe('pass');
  });

  it('[GPL-02] a planned RED file that is not changed is a follow-up the first time and a note the second time (invalid)', async () => {
    const { result, s } = await gate(handIn('red', 'test/a.spec.ts\n'));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'plan-files' });
    expect(whyOf(result)).toBe(
      'The plan lists a RED file that the branch does not change: tools/project.json.',
    );
    const second = await again(s);
    expect(second.kind).toBe('pass');
    expect(JSON.stringify(second)).toContain('plan-files: The plan lists a RED file');
  });

  it('[GPL-03] a plan that is newer than the head commit is a follow-up, and a head after the plan is not (invalid, valid)', async () => {
    const range = (since: string): string => `${WORKTREE}|${FAKE_SHA}|origin/main|false${since}`;
    const old = handIn('red', ALL, {
      files: { [MARKERS]: READY },
      tweak: (git) => ({
        ...git,
        listCommits: (cwd, asked) =>
          git.listCommits(cwd, asked.since === undefined ? asked : { ...asked, exclude: ['x'] }),
      }),
      git: { commitLists: { [range('')]: [FAKE_SHA] } },
    });
    expect(whyOf((await gate(old)).result)).toBe('The plan is newer than your last commit.');
    const fresh = handIn('red', ALL, {
      files: { [MARKERS]: READY },
      git: { commitLists: { [range('')]: [FAKE_SHA] } },
    });
    expect((await gate(fresh)).result.kind).toBe('pass');
  });

  it('[GPL-04] a GREEN change that the plan does not list is a follow-up that names it (invalid)', async () => {
    const { result, s } = await gate(handIn('green', 'src/a.ts\nsrc/other.ts\n'));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'plan-files' });
    expect(whyOf(result)).toBe(
      'The branch changes a file that the plan does not list: src/other.ts.',
    );
    expect((await again(s)).kind).toBe('pass');
  });

  it('[GPL-05] a changeset, a generated file, a test, a named file and a move-only split are no finding (valid)', async () => {
    const files = [
      'src/a.ts',
      '.changeset/a.md',
      'gen/out.ts',
      'test/b.spec.ts',
      'src/mentioned.ts',
      'src/split.ts',
    ];
    const made = await gate(
      handIn('green', files.join('\n'), {
        git: { files: { 'origin/main:.gitattributes': 'gen/** linguist-generated=true' } },
        input: {
          state: 'green',
          localGates: ['clean-tree', 'has-commits'],
          commands: { ...setup().input.commands, planRunOnRecord: 'note' },
          pull: { number: 1, branch: 'issue-1', body: '- `src/split.ts`: EA-04 move-only' },
        },
      }),
    );
    expect(made.result.kind).toBe('pass');
  });

  it('[GPL-06] with the key off and with no saved plan nothing is asked (valid)', async () => {
    const { commands } = setup().input;
    const off = handIn('green', 'src/other.ts\n', {
      input: { state: 'green', localGates: ['clean-tree', 'has-commits'], commands },
    });
    expect((await gate(off)).result).toMatchObject({ kind: 'pass', notes: [] });
    const bare = { ...handIn('green', 'src/other.ts\n'), files: {} };
    expect((await gate(bare)).result.kind).toBe('pass');
  });

  it('[GPL-07] a diff that git cannot read and a commit list that git cannot read ask nothing (exceptional)', async () => {
    const broken = handIn('red', ALL, {
      files: { [MARKERS]: READY },
      tweak: (git) => {
        git.failNext('listCommits', 'fatal: x');
        return git;
      },
    });
    expect((await gate(broken)).result.kind).toBe('pass');
    const blind = handIn('green', 'src/other.ts\n', {
      tweak: (git) => {
        git.failNext('diff', 'fatal: x');
        return git;
      },
    });
    expect((await gate(blind)).result.kind).toBe('pass');
  });
});

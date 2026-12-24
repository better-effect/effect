import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { StateError } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import {
  MERGE_MARK,
  hasConflictMarkers,
  markersText,
  mergeBase,
  mergeMessageOf,
  mergeNoteText,
  openMergeOf,
  stageOpenMerge,
  unmergedOf,
} from '../src/merge-base.ts';
import { catchUpOf } from '../src/worktree.ts';

const PATH = '/main/.worktrees/red-12';
const BASE = 'origin/main';
const MARKED = ['<<<<<<< HEAD', 'ours', '=======', 'theirs', `>>>>>>> ${BASE}`, ''].join('\n');

function statusesOf(git: FakeGit, script: readonly (readonly string[])[]): GitPort {
  let at = 0;
  return {
    ...git,
    status: (): Op<readonly string[], GitError> => {
      const lines = script[Math.min(at, script.length - 1)] ?? [];
      at += 1;
      return async () => Promise.resolve(ok(lines));
    },
  };
}

function diverged(seed: Parameters<typeof fakeGit>[0] = {}): FakeGit {
  const git = fakeGit({ mergeLeaves: MERGE_MARK, commits: 3, ...seed });
  git.failNext('merge', 'fatal: Not possible to fast-forward, aborting.');
  return git;
}

function readsOf(
  texts: Readonly<Record<string, string>>,
): (file: string) => Op<string | undefined, StateError> {
  return (file) => async () => Promise.resolve(ok(texts[file]));
}

describe('merge of the base into a worktree: unit tests generated from this BDD description: Given a worktree of an issue branch that cannot fast-forward to origin/main and a fake git, When the director catches it up, Then a clean merge is committed by the director and the worktree is not behind (ADMB-01), a merge with conflicts stays in progress and the conflicted paths are recorded (ADMB-02), the rule "refuse" starts no merge that conflicts (ADMB-03), a worktree with tracked changes or a merge that cannot start is refused as before (ADMB-04), and a commit that fails leaves the merge open with no conflict (ADMB-05); When the director reads an open merge, Then it names the unmerged paths and the paths that only the base staged (ADMB-06, ADMB-07); When the director stages an open merge, Then files with conflict markers stop it with a text that names them and nothing is staged, and files with no marker are staged (ADMB-08, ADMB-09, ADMB-10); and the note for the model names the files and tells no git command (ADMB-11)', () => {
  it('[ADMB-01] a branch that is behind and merges cleanly is merged by the director: the merge runs with no commit, then the director commits it, and the worktree is not behind (valid)', async () => {
    const git = diverged();
    const caught = valueOf(await run(catchUpOf(git, PATH, BASE)));
    expect(caught).toStrictEqual({
      behindMain: 0,
      catchUpRefused: undefined,
      merged: { base: BASE, state: 'committed', conflicts: [] },
    });
    expect(
      git.calls.filter((call) => call.method === 'merge').map((call) => call.args),
    ).toStrictEqual([
      [PATH, BASE, 'ff-only'],
      [PATH, BASE, 'no-commit-no-ff'],
    ]);
    expect(git.calls.find((call) => call.method === 'commitStaged')?.args).toStrictEqual([
      PATH,
      mergeMessageOf(BASE),
    ]);
    expect(git.calls.map((call) => call.method)).not.toContain('countCommits');
  });

  it('[ADMB-02] a branch that is behind and conflicts keeps the merge in progress: no commit, the conflicted paths are recorded and the catch-up is not refused (invalid)', async () => {
    const fake = diverged({ merge: 'conflict' });
    const git = statusesOf(fake, [[], ['UU src/a.ts', 'M  src/main-only.ts', 'AA "docs/b c.md"']]);
    const caught = valueOf(await run(catchUpOf(git, PATH, BASE)));
    expect(caught).toStrictEqual({
      behindMain: 3,
      catchUpRefused: undefined,
      merged: { base: BASE, state: 'open', conflicts: ['docs/b c.md', 'src/a.ts'] },
    });
    expect(fake.calls.map((call) => call.method)).not.toContain('commitStaged');
  });

  it('[ADMB-03] the rule "refuse" checks the merge in the main clone first and starts no merge that conflicts, and it still commits a clean one (invalid, valid)', async () => {
    const sha = 'a'.repeat(40);
    const conflicting = diverged({
      head: sha,
      mergeChecks: { [`${sha}|${BASE}`]: { kind: 'conflict', tree: sha, files: ['a.ts'] } },
    });
    const refused = valueOf(await run(catchUpOf(conflicting, PATH, BASE, 'refuse')));
    expect(refused).toStrictEqual({ behindMain: 3, catchUpRefused: BASE });
    expect(conflicting.calls.filter((call) => call.method === 'merge')).toHaveLength(1);
    const clean = diverged({ head: sha });
    const merged = valueOf(await run(catchUpOf(clean, PATH, BASE, 'refuse')));
    expect(merged.merged?.state).toBe('committed');
  });

  it('[ADMB-04] a worktree with tracked changes starts no merge, and a merge that cannot start or leaves no merge in progress is refused with the count behind (exceptional)', async () => {
    const dirty = diverged({ status: [' M src/a.ts', '?? note.txt'] });
    expect(valueOf(await run(catchUpOf(dirty, PATH, BASE)))).toStrictEqual({
      behindMain: 3,
      catchUpRefused: BASE,
    });
    expect(dirty.calls.filter((call) => call.method === 'merge')).toHaveLength(1);
    const untracked = diverged({ status: ['?? note.txt'] });
    expect(valueOf(await run(catchUpOf(untracked, PATH, BASE))).merged?.state).toBe('committed');
    const nothing = fakeGit({ commits: 3 });
    nothing.failNext('merge', 'fatal: Not possible to fast-forward, aborting.');
    expect(valueOf(await run(catchUpOf(nothing, PATH, BASE)))).toStrictEqual({
      behindMain: 3,
      catchUpRefused: BASE,
    });
    expect(nothing.calls.map((call) => call.method)).not.toContain('commitStaged');
  });

  it('[ADMB-05] a clean merge whose commit fails stays open with no conflict, so the session can conclude it with a change (exceptional)', async () => {
    const git = diverged();
    git.failNext('commitStaged', 'fatal: unable to auto-detect email address');
    expect(valueOf(await run(catchUpOf(git, PATH, BASE)))).toStrictEqual({
      behindMain: 3,
      catchUpRefused: undefined,
      merged: { base: BASE, state: 'open', conflicts: [] },
    });
  });

  it('[ADMB-06] the unmerged paths of a status are the lines with an unmerged code, sorted and with no quotes, and no other line (valid)', () => {
    expect(
      unmergedOf(['UU z.ts', ' M a.ts', 'M  b.ts', 'DU c.ts', 'AA "d e.ts"', '?? f.ts', 'UD g.ts']),
    ).toStrictEqual(['c.ts', 'd e.ts', 'g.ts', 'z.ts']);
    expect(unmergedOf([])).toStrictEqual([]);
  });

  it('[ADMB-07] an open merge names the unmerged paths and the paths that only the base staged, a rename with both names, and a worktree with no merge gives nothing (valid, invalid)', async () => {
    const git = fakeGit({
      operation: MERGE_MARK,
      status: ['UU a.ts', 'M  b.ts', 'A  c.ts', 'MM d.ts', ' M e.ts', '?? f.ts', 'R  g.ts -> h.ts'],
    });
    expect(valueOf(await run(openMergeOf(git, PATH)))).toStrictEqual({
      unmerged: ['a.ts'],
      theirs: ['b.ts', 'c.ts', 'g.ts', 'h.ts'],
    });
    expect(valueOf(await run(openMergeOf(fakeGit({ status: ['UU a.ts'] }), PATH)))).toBeUndefined();
    const other = fakeGit({ operation: 'rebase-merge' });
    expect(valueOf(await run(openMergeOf(other, PATH)))).toBeUndefined();
  });

  it('[ADMB-08] conflict markers are a line that starts with seven "<" or seven ">" or that is seven "=", and a longer line of "=" or a marker inside a line is none (valid, invalid)', () => {
    expect(hasConflictMarkers(MARKED)).toBe(true);
    expect(hasConflictMarkers('a\n>>>>>>> origin/main\n')).toBe(true);
    expect(hasConflictMarkers('<<<<<<<\n')).toBe(true);
    expect(hasConflictMarkers('ours\n=======\ntheirs\n')).toBe(true);
    expect(hasConflictMarkers('Title\n========\ntext\n')).toBe(false);
    expect(hasConflictMarkers('a ======= b\n')).toBe(false);
    expect(hasConflictMarkers('const a = "<<<<<<< HEAD";\n')).toBe(false);
    expect(hasConflictMarkers('<<<<<<<<<< ten\n')).toBe(false);
  });

  it('[ADMB-09] an open merge with a file that still holds markers, or that cannot be read, is not staged, and the text names the files (invalid, exceptional)', async () => {
    const git = fakeGit({ operation: MERGE_MARK, status: ['UU a.ts', 'UU b.ts', 'UU c.ts'] });
    const readText = (file: string): Op<string | undefined, StateError> =>
      file === `${PATH}/c.ts`
        ? async () =>
            Promise.resolve(err(new StateError({ message: 'unreadable', file, problems: [] })))
        : readsOf({ [`${PATH}/a.ts`]: 'resolved\n', [`${PATH}/b.ts`]: MARKED })(file);
    const staged = valueOf(await run(stageOpenMerge({ git, readText }, PATH)));
    expect(staged).toStrictEqual({ kind: 'markers', text: markersText(['b.ts', 'c.ts']) });
    expect(markersText(['b.ts'])).toContain('These files still hold conflict markers: "b.ts".');
    expect(markersText(['b.ts'])).toContain('it pushes nothing before that');
    expect(markersText(['b.ts'])).toContain(
      'A line of exactly seven `=` counts as a marker: write a heading underline with another length.',
    );
    expect(markersText(['b.ts'])).toContain('with `base` and no `patch`');
    expect(git.calls.map((call) => call.method)).not.toContain('stagePaths');
  });

  it('[ADMB-10] an open merge whose files hold no marker is staged by path, a file that is gone counts as resolved, a stage that fails is a failure, and no merge is none (valid, exceptional)', async () => {
    const seed = { operation: MERGE_MARK, status: ['UU a.ts', 'DU gone.ts', 'M  b.ts'] };
    const git = fakeGit(seed);
    const readText = readsOf({ [`${PATH}/a.ts`]: 'resolved\n' });
    expect(valueOf(await run(stageOpenMerge({ git, readText }, PATH)))).toStrictEqual({
      kind: 'merge',
      theirs: ['b.ts'],
    });
    expect(git.calls.find((call) => call.method === 'stagePaths')?.args).toStrictEqual([
      PATH,
      ['a.ts', 'gone.ts'],
    ]);
    const failing = fakeGit(seed);
    failing.failNext('stagePaths', 'fatal: cannot add');
    expect(valueOf(await run(stageOpenMerge({ git: failing, readText }, PATH)))).toStrictEqual({
      kind: 'failed',
    });
    expect(valueOf(await run(stageOpenMerge({ git: fakeGit(), readText }, PATH)))).toStrictEqual({
      kind: 'none',
    });
  });

  it('[ADMB-11] the note of an open merge names the base and each conflicted file, tells how to resolve with file tools and to name the files in the result, and tells no git command (valid)', () => {
    const text = mergeNoteText({ base: BASE, state: 'open', conflicts: ['src/a.ts', 'b.md'] });
    expect(text).toContain('# A merge of origin/main is in progress in your worktree');
    expect(text).toContain('- `src/a.ts`\n- `b.md`');
    expect(text).toContain('You run no git command.');
    expect(text).toContain('Remove every marker line.');
    expect(text).toContain('concludes the merge commit');
    expect(text).toContain('Name each file that you resolved in the result.');
    expect(text).not.toMatch(/git (?:merge|add|commit)/u);
    const none = mergeNoteText({ base: BASE, state: 'open', conflicts: [] });
    expect(none).toContain('No file holds a conflict.');
  });
  it('[ADMB-12] [regression] a worktree that an earlier run left in a merge starts no second merge: the catch-up and mergeBase give the open merge with the unmerged paths, and the note says that an earlier run left it (exceptional)', async () => {
    const seed = { operation: MERGE_MARK, commits: 3, status: ['UU src/a.ts', 'M  src/b.ts'] };
    const git = fakeGit(seed);
    git.failNext('merge', 'fatal: You have not concluded your merge (MERGE_HEAD exists).');
    const open = { base: BASE, state: 'open', conflicts: ['src/a.ts'], earlier: true };
    expect(valueOf(await run(catchUpOf(git, PATH, BASE)))).toStrictEqual({
      behindMain: 3,
      catchUpRefused: undefined,
      merged: open,
    });
    expect(git.calls.filter((call) => call.method === 'merge')).toHaveLength(1);
    const direct = fakeGit(seed);
    expect(valueOf(await run(mergeBase(direct, PATH, BASE, 'refuse')))).toStrictEqual(open);
    expect(direct.calls.map((call) => call.method)).not.toContain('merge');
    const text = mergeNoteText({
      base: BASE,
      state: 'open',
      conflicts: ['src/a.ts'],
      earlier: true,
    });
    expect(text).toContain('# A merge is in progress in your worktree');
    expect(text).toContain('An earlier run of this item left a merge open in your worktree.');
    expect(text).toContain('- `src/a.ts`');
    expect(text).not.toMatch(/git (?:merge|add|commit)/u);
  });

  it('[ADMB-13] [regression] the marker check of an open merge reads each path that was conflicted at the start of the merge, also one that is no longer unmerged, and a file with only the "=======" line is not staged (invalid)', async () => {
    const git = fakeGit({ operation: MERGE_MARK, status: ['UU a.ts', 'M  staged.ts'] });
    const readText = readsOf({
      [`${PATH}/a.ts`]: 'ours\n=======\ntheirs\n',
      [`${PATH}/staged.ts`]: MARKED,
    });
    const staged = valueOf(await run(stageOpenMerge({ git, readText }, PATH, ['staged.ts'])));
    expect(staged).toStrictEqual({ kind: 'markers', text: markersText(['a.ts', 'staged.ts']) });
    expect(git.calls.map((call) => call.method)).not.toContain('stagePaths');
    const unlisted = valueOf(await run(stageOpenMerge({ git, readText }, PATH)));
    expect(unlisted).toStrictEqual({ kind: 'markers', text: markersText(['a.ts']) });
  });

  it('[ADMB-14] [regression] the catch-up rule "forward-only" tries the fast-forward and starts no merge, commits nothing and refuses nothing, so the head of a diverged branch stays (boundary)', async () => {
    const git = diverged();
    expect(valueOf(await run(catchUpOf(git, PATH, BASE, 'forward-only')))).toStrictEqual({
      behindMain: 3,
      catchUpRefused: undefined,
    });
    expect(
      git.calls.filter((call) => call.method === 'merge').map((call) => call.args),
    ).toStrictEqual([[PATH, BASE, 'ff-only']]);
    expect(git.calls.map((call) => call.method)).not.toContain('commitStaged');
    const forward = fakeGit({ commits: 3 });
    expect(valueOf(await run(catchUpOf(forward, PATH, BASE, 'forward-only')))).toStrictEqual({
      behindMain: 0,
      catchUpRefused: undefined,
    });
  });
});

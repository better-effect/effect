import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import {
  foldersOf,
  ignoredLossOf,
  lossyPathOf,
  missingHeaderOf,
  overlapPathOf,
  parseStrayStatus,
  strayFolderOf,
  strayPlanOf,
  unmergedPathOf,
} from '../src/stray-plan.ts';
import type { StrayEntry } from '../src/stray-plan.ts';

function raw(...entries: readonly string[]): string {
  return `${entries.join('\0')}\0`;
}

function entriesOf(text: string): readonly StrayEntry[] {
  const parsed = parseStrayStatus(text);
  return parsed ?? unreachable('the status text did not parse');
}

describe('stray plan: unit tests generated from this BDD description: Given the NUL separated output of git status --porcelain=v1 -z of the main clone, When the runner parses it and plans the heal, Then the folders above the restore paths are listed once, an ignored path at or under a restore path or an ignored file in the place of a folder above one is named as a loss while a prefix of a name or an ignored folder above is not, each entry keeps its two status letters and its whole path, also a path with spaces, a staged rename gives the new path and the old path, an untracked path goes to the move list and never to the restore list, an ignored path is left alone, a path that leaves the clone or names a folder is refused, a text that is cut is no status, and the strays folder is named by the home of the runner and the UTC time (ADSP-01)', () => {
  it('[ADSP-01] a staged add, a staged and a working change and an untracked file parse with their letters and their paths, also a path with spaces (valid)', () => {
    const entries = entriesOf(raw('A  new file.txt', 'MM a.txt', ' M b/c d.txt', '?? u v.txt'));
    expect(entries).toStrictEqual([
      { index: 'A', tree: ' ', path: 'new file.txt', from: undefined },
      { index: 'M', tree: 'M', path: 'a.txt', from: undefined },
      { index: ' ', tree: 'M', path: 'b/c d.txt', from: undefined },
      { index: '?', tree: '?', path: 'u v.txt', from: undefined },
    ]);
  });

  it('[ADSP-02] a staged rename takes the next field as the old path, so that a name with the arrow text stays whole (valid)', () => {
    const entries = entriesOf(raw('R  b -> c.txt', 'a -> b.txt', 'M  z.txt'));
    expect(entries).toStrictEqual([
      { index: 'R', tree: ' ', path: 'b -> c.txt', from: 'a -> b.txt' },
      { index: 'M', tree: ' ', path: 'z.txt', from: undefined },
    ]);
  });

  it('[ADSP-03] the plan restores each listed tracked path once, the new and the old path of a rename, and moves the untracked paths (valid)', () => {
    const plan = strayPlanOf(
      entriesOf(raw('A  new file.txt', 'MM a.txt', 'M  a.txt', 'R  c.txt', 'b.txt', '?? u v.txt')),
    );
    expect(plan).toStrictEqual({
      kind: 'plan',
      plan: {
        restore: ['new file.txt', 'a.txt', 'c.txt', 'b.txt'],
        untracked: ['u v.txt'],
        count: 5,
      },
    });
  });

  it('[ADSP-04] a copied path restores only the new path, because the old path did not change (valid)', () => {
    const plan = strayPlanOf(entriesOf(raw('C  copy.txt', 'orig.txt')));
    expect(plan).toStrictEqual({
      kind: 'plan',
      plan: { restore: ['copy.txt'], untracked: [], count: 1 },
    });
  });

  it('[ADSP-05] an ignored path is in no list and no count (valid)', () => {
    const plan = strayPlanOf(entriesOf(raw('!! node_modules/', '?? u.txt')));
    expect(plan).toStrictEqual({
      kind: 'plan',
      plan: { restore: [], untracked: ['u.txt'], count: 1 },
    });
  });

  it('[ADSP-06] an empty text parses to no entry, and a plan of no entry has count 0 (valid)', () => {
    expect(parseStrayStatus('')).toStrictEqual([]);
    expect(strayPlanOf([])).toStrictEqual({
      kind: 'plan',
      plan: { restore: [], untracked: [], count: 0 },
    });
  });

  it('[ADSP-07] a text that is cut or has no status letters is no status: a short field, a missing space, a rename with no old path (invalid)', () => {
    expect(parseStrayStatus('M\0')).toBeUndefined();
    expect(parseStrayStatus(raw('Mxfile.txt'))).toBeUndefined();
    expect(parseStrayStatus(raw('R  only-new.txt'))).toBeUndefined();
  });

  it('[ADSP-08] a path outside the clone, an absolute path, a path in the git folder, an empty path and a nested folder are refused, so that nothing outside the listed files is touched (invalid)', () => {
    for (const bad of [
      '../x.txt',
      'a/../../x.txt',
      '/etc/passwd',
      '.git/config',
      'sub/.git/x',
      'nested/',
    ]) {
      expect(strayPlanOf(entriesOf(raw(`?? ${bad}`)))).toStrictEqual({ kind: 'unsafe', path: bad });
      expect(strayPlanOf(entriesOf(raw(`M  ${bad}`)))).toStrictEqual({ kind: 'unsafe', path: bad });
    }
    expect(strayPlanOf(entriesOf(raw('R  ok.txt', '../old.txt')))).toStrictEqual({
      kind: 'unsafe',
      path: '../old.txt',
    });
  });

  it('[ADSP-09] the strays folder is the home, the folder name main-clone-strays and the UTC stamp of the time with milliseconds, and a counter after the stamp when the same instant came before (valid)', () => {
    const time = Date.UTC(2026, 11, 21, 10, 5, 9, 42);
    expect(strayFolderOf('/home/octo/.agent-director', time)).toBe(
      '/home/octo/.agent-director/main-clone-strays/20261221T100509042Z',
    );
    expect(strayFolderOf('/home/octo/.agent-director', time, 2)).toBe(
      '/home/octo/.agent-director/main-clone-strays/20261221T100509042Z-2',
    );
  });

  it('[ADSP-10] unmergedPathOf names the first entry with U on either side, AA or DD, and nothing for clean entries (valid, invalid)', () => {
    for (const code of ['UU', 'AU', 'UA', 'DU', 'UD', 'AA', 'DD']) {
      expect(unmergedPathOf(entriesOf(raw('MM a.txt', `${code} c.txt`)))).toBe('c.txt');
    }
    expect(
      unmergedPathOf(entriesOf(raw('MM a.txt', 'A  b.txt', 'D  d.txt', '?? u.txt'))),
    ).toBeUndefined();
    expect(unmergedPathOf([])).toBeUndefined();
  });

  it('[ADSP-11] missingHeaderOf finds the first path that no diff --git line of any patch names with both prefixes, also one with a space (valid, invalid, exceptional)', () => {
    const one = 'diff --git a/a b.txt b/a b.txt\n--- a/a b.txt\n+++ b/a b.txt\n';
    const two = 'diff --git a/c.txt b/c.txt\nnew file mode 100644\n';
    expect(missingHeaderOf(['a b.txt', 'c.txt'], [one, two])).toBeUndefined();
    expect(missingHeaderOf(['a b.txt', 'c.txt', 'd.txt'], [one, two])).toBe('d.txt');
    expect(missingHeaderOf(['c.txt'], [one, ''])).toBe('c.txt');
    expect(
      missingHeaderOf(['b.txt'], ['--- a/b.txt\n+++ b/b.txt\ndiff --git a/b.txt b/other.txt\n']),
    ).toBe('b.txt');
    expect(missingHeaderOf([], [])).toBeUndefined();
  });
  it('[STPL-01] a path that is both tracked and untracked, after git rm --cached or a rename with a new file at the old path, refuses the plan, and a folder of an untracked file refuses it too (invalid)', () => {
    expect(strayPlanOf(entriesOf(raw('D  x.txt', '?? x.txt')))).toStrictEqual({
      kind: 'overlap',
      path: 'x.txt',
    });
    expect(strayPlanOf(entriesOf(raw('R  b.txt', 'a.txt', '?? a.txt')))).toStrictEqual({
      kind: 'overlap',
      path: 'a.txt',
    });
    expect(strayPlanOf(entriesOf(raw('D  dir', '?? dir/x.txt')))).toStrictEqual({
      kind: 'overlap',
      path: 'dir',
    });
    expect(strayPlanOf(entriesOf(raw('D  dir/x.txt', '?? dir')))).toStrictEqual({
      kind: 'overlap',
      path: 'dir/x.txt',
    });
  });

  it('[STPL-02] overlapPathOf names nothing for a tracked and an untracked path that only share a prefix of the name, or for an empty list (valid)', () => {
    expect(overlapPathOf(['x.txt', 'dir/a'], ['x.txt.bak', 'dirt/a', 'di'])).toBeUndefined();
    expect(overlapPathOf([], ['a'])).toBeUndefined();
    expect(overlapPathOf(['a'], [])).toBeUndefined();
    expect(strayPlanOf(entriesOf(raw('D  x.txt', '?? x.txt.bak')))).toStrictEqual({
      kind: 'plan',
      plan: { restore: ['x.txt'], untracked: ['x.txt.bak'], count: 2 },
    });
  });

  it('[STPL-03] lossyPathOf names the file of the first diff section with a replacement character, and a status path with one makes a lossy plan (valid, invalid, exceptional)', () => {
    const clean = 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-a\n+b\n';
    const damaged =
      'diff --git a/l 1.txt b/l 1.txt\n--- a/l 1.txt\n+++ b/l 1.txt\n@@ -1 +1 @@\n-caf\uFFFD\n+cafe\n';
    expect(lossyPathOf([clean, ''])).toBeUndefined();
    expect(lossyPathOf([clean, damaged])).toBe('l 1.txt');
    expect(lossyPathOf([`${clean}${damaged}`])).toBe('l 1.txt');
    expect(lossyPathOf(['\uFFFD before any header'])).toBe('');
    expect(lossyPathOf([])).toBeUndefined();
    expect(strayPlanOf(entriesOf(raw('M  caf\uFFFD.txt')))).toStrictEqual({
      kind: 'lossy',
      path: 'caf\uFFFD.txt',
    });
    expect(strayPlanOf(entriesOf(raw('R  new.txt', 'old\uFFFD.txt')))).toStrictEqual({
      kind: 'lossy',
      path: 'old\uFFFD.txt',
    });
  });

  it('[STPL-04] foldersOf names each folder above each path once, and nothing for a path at the top or for no path (valid)', () => {
    expect(foldersOf(['a/b/c.txt', 'a/d.txt', 'top.txt'])).toStrictEqual(['a', 'a/b']);
    expect(foldersOf(['top.txt'])).toStrictEqual([]);
    expect(foldersOf([])).toStrictEqual([]);
  });

  it('[STPL-05] ignoredLossOf names an ignored path at or under a restore path, and an ignored file where a restore path needs a folder (invalid)', () => {
    expect(ignoredLossOf(['a'], ['a/ignored'], [])).toBe('a/ignored');
    expect(ignoredLossOf(['a'], ['a'], [])).toBe('a');
    expect(ignoredLossOf(['n'], ['n/'], [])).toBe('n/');
    expect(ignoredLossOf(['p/b'], [], ['p'])).toBe('p');
    expect(ignoredLossOf(['x/p/b'], [], ['x/build/', 'x/p'])).toBe('x/p');
  });

  it('[STPL-06] ignoredLossOf names nothing for ignored paths that only share a prefix of the name, for an ignored folder above a restore path, or for no ignored path (valid)', () => {
    expect(
      ignoredLossOf(['x.txt', 'd/a'], ['x.txt.bak', 'd/ab'], ['dist/', 'd/b']),
    ).toBeUndefined();
    expect(ignoredLossOf(['p/b'], [], ['p/'])).toBeUndefined();
    expect(ignoredLossOf(['p/b'], ['p'], [])).toBeUndefined();
    expect(ignoredLossOf(['a'], [], [])).toBeUndefined();
    expect(ignoredLossOf([], ['a'], ['a'])).toBeUndefined();
  });
});

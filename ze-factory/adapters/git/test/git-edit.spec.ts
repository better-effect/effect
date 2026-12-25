import {
  chmodSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '../src/index.ts';
import { DETACH_ARGS } from '../src/git-edit.ts';
import { parseChanged, regularModes } from '../src/git-edit.ts';
import {
  LAB_TEST_MS,
  commit,
  dropLab,
  makeLab,
  markersOf,
  realExec,
  repo,
  script,
  sh,
} from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

function build(lab: Lab): {
  readonly main: string;
  readonly tree: string;
  readonly port: ReturnType<typeof gitPort>;
} {
  const main = repo(lab, 'main');
  commit(lab, main, 'keep.txt', 'keep\n', 'first');
  commit(lab, main, 'edit.txt', 'one\n', 'second');
  commit(lab, main, 'gone.txt', 'gone\n', 'third');
  commit(lab, main, 'old-name.txt', 'moved\n', 'fourth');
  const tree = path.join(lab.root, 'tree');
  sh(lab, main, 'worktree', 'add', '-q', '-b', 'work', tree);
  const port = gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env });
  return { main, tree, port };
}

describe('git edit calls: unit tests generated from this BDD description: Given a worktree of a real repository in which a model edited files, When the runner reads the changed paths and stages exactly those paths, Then an edit, an added file, a deleted file and a rename are listed sorted as regular paths with a rename as a delete and an add (ZGD-01), a clean worktree lists nothing (ZGD-02), a symlink, an executable new file, a mode change, a nested repository and a gitlink are listed as not regular (ZGD-03), a path with a space, a dash or a line break is listed whole (ZGD-04), only the named paths are staged with their deletions and a glob word is a literal name (ZGD-05), no path stages nothing (ZGD-06), a folder that is not a worktree of the main clone fails (ZGD-07), a filter in the local config refuses the call before git runs it (ZGD-08), the status parser keeps the rename, unmerged and unknown records apart (ZGD-09), the mode rule accepts a plain file, a kept executable and a delete only (ZGD-10), a clean worktree moves to a full sha with a detached checkout that touches no other worktree (ZGD-11), a word that is no full sha is refused and a checkout that would overwrite a changed file fails and leaves the file and the head (ZGD-12), and a hook of the local config does not run, a folder that the main clone does not list fails and the call has no reset, clean, stash or force word (ZGD-13), and a restore of unstaged files brings back the staged text and leaves other files, with a failure for a path that git does not know (ZGD-14), and the staged paths are the paths of the index only, a staged link is not regular (ZGD-15), and a detached worktree switches to a new branch at a base and to a branch that is there, and an option word, an empty name, a branch of another worktree and a changed file that the switch would overwrite are refused with no change (ZGD-16)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGD-01] an edit, an add, a delete and a rename are listed sorted and regular, the rename as a delete and an add (valid)',
    async () => {
      const { tree, port } = build(lab);
      writeFileSync(path.join(tree, 'edit.txt'), 'two\n');
      writeFileSync(path.join(tree, 'new.txt'), 'new\n');
      mkdirSync(path.join(tree, 'deep', 'er'), { recursive: true });
      writeFileSync(path.join(tree, 'deep', 'er', 'file.ts'), 'x\n');
      rmSync(path.join(tree, 'gone.txt'));
      renameSync(path.join(tree, 'old-name.txt'), path.join(tree, 'new-name.txt'));
      sh(lab, tree, 'add', 'new-name.txt');
      const found = await run(port.changedPaths(tree));
      expect(found.kind === 'ok' ? found.value : found.kind).toStrictEqual([
        { path: 'deep/er/file.ts', regular: true },
        { path: 'edit.txt', regular: true },
        { path: 'gone.txt', regular: true },
        { path: 'new-name.txt', regular: true },
        { path: 'new.txt', regular: true },
        { path: 'old-name.txt', regular: true },
      ]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-02] a clean worktree lists no path (valid)',
    async () => {
      const { tree, port } = build(lab);
      const found = await run(port.changedPaths(tree));
      expect(found.kind === 'ok' ? found.value : found.kind).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-03] a symlink, an executable new file, a mode change, a nested repository and a gitlink are not regular (invalid)',
    async () => {
      const { tree, port } = build(lab);
      symlinkSync('keep.txt', path.join(tree, 'link'));
      writeFileSync(path.join(tree, 'tool.sh'), '#!/bin/sh\n');
      chmodSync(path.join(tree, 'tool.sh'), 0o755);
      chmodSync(path.join(tree, 'keep.txt'), 0o755);
      sh(lab, tree, 'init', '-q', path.join(tree, 'nested'));
      writeFileSync(path.join(tree, 'nested', 'a.txt'), 'a\n');
      sh(
        lab,
        tree,
        'update-index',
        '--add',
        '--cacheinfo',
        '160000,aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,gitlink',
      );
      const found = await run(port.changedPaths(tree));
      const listed = found.kind === 'ok' ? found.value : [];
      const irregular = listed.filter((each) => !each.regular).map((each) => each.path);
      expect(irregular).toStrictEqual(['gitlink', 'keep.txt', 'link', 'nested/', 'tool.sh']);
      expect(listed.every((each) => !each.regular)).toBe(true);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-04] a path with a space, a leading dash or a line break is listed whole (exceptional)',
    async () => {
      const { tree, port } = build(lab);
      for (const name of ['with space.txt', '-dash.txt', 'line\nbreak.txt', 'üñí.txt']) {
        writeFileSync(path.join(tree, name), 'x\n');
      }
      const found = await run(port.changedPaths(tree));
      expect((found.kind === 'ok' ? found.value : []).map((each) => each.path)).toStrictEqual([
        '-dash.txt',
        'line\nbreak.txt',
        'with space.txt',
        'üñí.txt',
      ]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-05] only the named paths are staged, deletions too, and a glob word is a literal name (valid, exceptional)',
    async () => {
      const { tree, port } = build(lab);
      writeFileSync(path.join(tree, 'edit.txt'), 'two\n');
      writeFileSync(path.join(tree, 'other.txt'), 'other\n');
      writeFileSync(path.join(tree, 'star.txt'), 'star\n');
      writeFileSync(path.join(tree, '*.txt'), 'literal\n');
      writeFileSync(path.join(tree, '-dash.txt'), 'dash\n');
      rmSync(path.join(tree, 'gone.txt'));
      const staged = await run(
        port.stagePaths(tree, ['edit.txt', 'gone.txt', '*.txt', '-dash.txt']),
      );
      expect(staged.kind).toBe('ok');
      expect(
        sh(lab, tree, 'diff', '--cached', '--name-status').split('\n').toSorted(),
      ).toStrictEqual(['A\t*.txt', 'A\t-dash.txt', 'D\tgone.txt', 'M\tedit.txt'].toSorted());
      expect(sh(lab, tree, 'status', '--porcelain')).toContain('?? other.txt');
      expect(sh(lab, tree, 'status', '--porcelain')).toContain('?? star.txt');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-06] no path stages nothing and stages nothing (exceptional)',
    async () => {
      const { tree, port } = build(lab);
      writeFileSync(path.join(tree, 'edit.txt'), 'two\n');
      const staged = await run(port.stagePaths(tree, []));
      expect(staged.kind).toBe('ok');
      expect(sh(lab, tree, 'diff', '--cached', '--name-only')).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-11] the named files are removed from the worktree and the index, a glob word is a literal name, a path that no file has is passed over, a removed file is staged already and a later stage call passes over it, no path removes nothing, and a folder that is no worktree fails (valid, invalid, exceptional)',
    async () => {
      const { tree, port } = build(lab);
      expect((await run(port.removePaths(tree, ['gone.txt', '*.txt', 'absent.txt']))).kind).toBe(
        'ok',
      );
      expect(existsSync(path.join(tree, 'gone.txt'))).toBe(false);
      expect(existsSync(path.join(tree, 'edit.txt'))).toBe(true);
      expect(sh(lab, tree, 'diff', '--cached', '--name-status')).toBe('D\tgone.txt');
      const changed = await run(port.changedPaths(tree));
      const names = changed.kind === 'ok' ? changed.value.map((each) => each.path) : [];
      expect(names).toStrictEqual(['gone.txt']);
      writeFileSync(path.join(tree, 'edit.txt'), 'two\n');
      expect((await run(port.stagePaths(tree, ['edit.txt', 'gone.txt']))).kind).toBe('ok');
      expect(
        sh(lab, tree, 'diff', '--cached', '--name-status').split('\n').toSorted(),
      ).toStrictEqual(['D\tgone.txt', 'M\tedit.txt']);
      expect((await run(port.stagePaths(tree, ['gone.txt']))).kind).toBe('ok');
      expect((await run(port.removePaths(tree, []))).kind).toBe('ok');
      const stranger = path.join(lab.root, 'stranger-rm');
      sh(lab, lab.root, 'init', '-q', stranger);
      expect((await run(port.removePaths(stranger, ['a.txt']))).kind).toBe('failure');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-07] a folder that the main clone does not list as a worktree fails both calls (invalid)',
    async () => {
      const { port } = build(lab);
      const stranger = path.join(lab.root, 'stranger');
      sh(lab, lab.root, 'init', '-q', stranger);
      writeFileSync(path.join(stranger, 'a.txt'), 'a\n');
      expect((await run(port.changedPaths(stranger))).kind).toBe('failure');
      expect((await run(port.stagePaths(stranger, ['a.txt']))).kind).toBe('failure');
      expect(sh(lab, stranger, 'status', '--porcelain')).toBe('?? a.txt');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-08] a clean filter in the local config refuses the call and the filter never runs (exceptional)',
    async () => {
      const { main, tree, port } = build(lab);
      const marker = path.join(lab.root, 'filter-ran');
      sh(lab, main, 'config', 'filter.evil.clean', `touch ${marker}; cat`);
      writeFileSync(path.join(tree, '.gitattributes'), '*.txt filter=evil\n');
      writeFileSync(path.join(tree, 'edit.txt'), 'two\n');
      const found = await run(port.changedPaths(tree));
      const staged = await run(port.stagePaths(tree, ['edit.txt']));
      expect(found.kind).toBe('failure');
      expect(staged.kind).toBe('failure');
      expect(staged.kind === 'failure' ? staged.error.message : '').toContain('git-config-refused');
      expect(existsSync(marker)).toBe(false);
    },
    LAB_TEST_MS,
  );

  it('[ZGD-09] the parser keeps a rename, an unmerged entry and an ignored entry apart and refuses an unknown record (invalid, exceptional)', () => {
    const rename = `2 R. N... 100644 100644 100644 ${'a'.repeat(40)} ${'b'.repeat(40)} R100 new name.txt\0old name.txt\0`;
    const unmerged = `u UU N... 100644 100644 100644 100644 ${'a'.repeat(40)} ${'b'.repeat(40)} ${'c'.repeat(40)} both.txt\0`;
    const tracked = `1 .M N... 100644 100644 100644 ${'a'.repeat(40)} ${'a'.repeat(40)} a b.txt\0`;
    expect(parseChanged(`${rename}${unmerged}! ignored.log\0${tracked}? new.txt\0`)).toStrictEqual({
      kind: 'parsed',
      entries: [
        { kind: 'decided', path: 'new name.txt', regular: false },
        { kind: 'decided', path: 'both.txt', regular: false },
        { kind: 'decided', path: 'a b.txt', regular: true },
        { kind: 'untracked', path: 'new.txt' },
      ],
    });
    expect(parseChanged('')).toStrictEqual({ kind: 'parsed', entries: [] });
    expect(parseChanged('# branch.oid abc\0')).toStrictEqual({
      kind: 'unknown',
      record: '# branch.oid abc',
    });
  });

  it('[ZGD-10] the mode rule accepts a plain file, a kept executable and a delete, and refuses a changed or special mode (valid, invalid)', () => {
    expect(regularModes('100644', '100644', '100644')).toBe(true);
    expect(regularModes('000000', '000000', '100644')).toBe(true);
    expect(regularModes('100644', '000000', '000000')).toBe(true);
    expect(regularModes('100755', '100755', '100755')).toBe(true);
    expect(regularModes('000000', '000000', '100755')).toBe(false);
    expect(regularModes('100644', '100644', '100755')).toBe(false);
    expect(regularModes('120000', '120000', '120000')).toBe(false);
    expect(regularModes('160000', '160000', '160000')).toBe(false);
    expect(regularModes('000000', '000000', '000000')).toBe(false);
  });

  it(
    '[ZGD-11] a clean worktree on a branch moves to a full sha with a detached checkout, and the main clone and its branch stay where they were (valid)',
    async () => {
      const { main, tree, port } = build(lab);
      const older = sh(lab, main, 'rev-parse', 'HEAD~2');
      const mainHead = sh(lab, main, 'rev-parse', 'HEAD');
      const moved = await run(port.checkoutDetached(tree, older));
      expect(moved.kind).toBe('ok');
      expect(sh(lab, tree, 'rev-parse', 'HEAD')).toBe(older);
      expect(sh(lab, tree, 'branch', '--show-current')).toBe('');
      expect(sh(lab, main, 'rev-parse', 'HEAD')).toBe(mainHead);
      expect(sh(lab, main, 'rev-parse', 'refs/heads/work')).toBe(mainHead);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-12] a word that is no full sha is refused before git runs, and a checkout that would overwrite a changed file fails and leaves the file and the head (invalid)',
    async () => {
      const { main, tree, port } = build(lab);
      const head = sh(lab, tree, 'rev-parse', 'HEAD');
      for (const word of ['main', '--force', 'HEAD~1', head.slice(0, 7), '']) {
        const refused = await run(port.checkoutDetached(tree, word));
        expect(refused.kind).toBe('failure');
        expect(refused.kind === 'failure' ? refused.error.message : '').toContain(
          'git-checkout-sha-refused',
        );
      }
      writeFileSync(path.join(tree, 'edit.txt'), 'local\n');
      const older = sh(lab, main, 'rev-parse', 'HEAD~3');
      const failed = await run(port.checkoutDetached(tree, older));
      expect(failed.kind).toBe('failure');
      expect(sh(lab, tree, 'rev-parse', 'HEAD')).toBe(head);
      expect(sh(lab, tree, 'show', ':edit.txt')).toBe('one');
      expect(sh(lab, tree, 'branch', '--show-current')).toBe('work');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-13] a post-checkout hook of the local config does not run, a folder that the main clone does not list fails, and the call has no reset, clean, stash or force word (exceptional)',
    async () => {
      const { main, tree, port } = build(lab);
      const hooks = path.join(lab.root, 'hooks');
      mkdirSync(hooks);
      const hook = script(lab, 'post-checkout');
      writeFileSync(path.join(hooks, 'post-checkout'), `#!/bin/sh\n. '${hook}'\n`, {
        mode: 0o755,
      });
      sh(lab, main, 'config', 'core.hooksPath', hooks);
      const older = sh(lab, main, 'rev-parse', 'HEAD~1');
      expect((await run(port.checkoutDetached(tree, older))).kind).toBe('ok');
      expect(markersOf(lab)).toStrictEqual([]);
      const stranger = path.join(lab.root, 'stranger');
      sh(lab, lab.root, 'init', '-q', stranger);
      expect((await run(port.checkoutDetached(stranger, older))).kind).toBe('failure');
      const words = DETACH_ARGS.join(' ');
      for (const word of ['reset', 'clean', 'stash', '--force', '-f']) {
        expect(words.split(' ')).not.toContain(word);
      }
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-14] a restore of unstaged files brings back the staged text of the named files only, does nothing with no path, and fails for an unknown path (valid, exceptional)',
    async () => {
      const { tree, port } = build(lab);
      writeFileSync(path.join(tree, 'edit.txt'), 'staged\n');
      sh(lab, tree, 'add', 'edit.txt');
      writeFileSync(path.join(tree, 'edit.txt'), 'half written\n');
      writeFileSync(path.join(tree, 'keep.txt'), 'other edit\n');
      expect((await run(port.restoreUnstaged(tree, []))).kind).toBe('ok');
      expect(sh(lab, tree, 'diff', '--name-only')).toBe('edit.txt\nkeep.txt');
      expect((await run(port.restoreUnstaged(tree, ['edit.txt']))).kind).toBe('ok');
      expect(sh(lab, tree, 'diff', '--name-only')).toBe('keep.txt');
      expect(sh(lab, tree, 'show', ':edit.txt')).toBe('staged');
      expect((await run(port.restoreUnstaged(tree, ['no-such.txt']))).kind).toBe('failure');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-15] the staged paths hold each edit, add and delete of the index and no file that is only changed on disk, and a staged link is not regular (valid, invalid)',
    async () => {
      const { tree, port } = build(lab);
      const none = await run(port.stagedPaths(tree));
      expect(none.kind === 'ok' ? none.value : none.kind).toStrictEqual([]);
      writeFileSync(path.join(tree, 'edit.txt'), 'two\n');
      writeFileSync(path.join(tree, 'üñí new.txt'), 'new\n');
      rmSync(path.join(tree, 'gone.txt'));
      symlinkSync('keep.txt', path.join(tree, 'link'));
      sh(lab, tree, 'add', '--all');
      writeFileSync(path.join(tree, 'keep.txt'), 'on disk only\n');
      writeFileSync(path.join(tree, 'loose.txt'), 'untracked\n');
      const found = await run(port.stagedPaths(tree));
      expect(found.kind === 'ok' ? found.value : found.kind).toStrictEqual([
        { path: 'edit.txt', regular: true },
        { path: 'gone.txt', regular: true },
        { path: 'link', regular: false },
        { path: 'üñí new.txt', regular: true },
      ]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGD-16] a detached worktree switches to a new branch at a base and to a branch that is there, and a bad name, a taken branch and a changed file refuse the switch (valid, invalid)',
    async () => {
      const { main, tree, port } = build(lab);
      const base = sh(lab, main, 'rev-parse', 'HEAD~1');
      const tip = sh(lab, main, 'rev-parse', 'HEAD');
      sh(lab, tree, 'switch', '-q', '--detach', tip);
      expect((await run(port.checkoutBranch(tree, 'issue-7', base))).kind).toBe('ok');
      expect(sh(lab, tree, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('issue-7');
      expect(sh(lab, tree, 'rev-parse', 'HEAD')).toBe(base);
      expect((await run(port.checkoutBranch(tree, 'work'))).kind).toBe('ok');
      expect(sh(lab, tree, 'rev-parse', 'HEAD')).toBe(tip);
      const taken = sh(lab, main, 'rev-parse', '--abbrev-ref', 'HEAD');
      for (const [branch, from] of [
        ['--force', undefined],
        ['', undefined],
        ['issue-8', '--force'],
        [taken, undefined],
        ['issue-7', tip],
      ] as const) {
        expect((await run(port.checkoutBranch(tree, branch, from))).kind).toBe('failure');
      }
      writeFileSync(path.join(tree, 'old-name.txt'), 'mine\n');
      expect((await run(port.checkoutBranch(tree, 'issue-7'))).kind).toBe('failure');
      expect(sh(lab, tree, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('work');
      expect(sh(lab, tree, 'diff', '--name-only')).toBe('old-name.txt');
    },
    LAB_TEST_MS,
  );
});

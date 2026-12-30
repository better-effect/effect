import { chmodSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '../src/index.ts';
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

const MARKER_HOOK = ['pre-commit', 'commit-msg', 'post-commit', 'prepare-commit-msg'];

function build(lab: Lab): {
  readonly main: string;
  readonly tree: string;
  readonly port: ReturnType<typeof gitPort>;
} {
  const main = repo(lab, 'main');
  commit(lab, main, 'a.txt', 'one\ntwo\nthree\n', 'first');
  commit(lab, main, 'b.txt', 'bee\n', 'second');
  const tree = path.join(lab.root, 'tree');
  sh(lab, main, 'worktree', 'add', '-q', '-b', 'work', tree);
  const port = gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env });
  return { main, tree, port };
}

const EDIT_PATCH =
  'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,3 @@\n one\n-two\n+2\n three\n';
const ADD_PATCH =
  'diff --git a/c.txt b/c.txt\nnew file mode 100644\n--- /dev/null\n+++ b/c.txt\n@@ -0,0 +1 @@\n+see\n';
const DELETE_PATCH =
  'diff --git a/b.txt b/b.txt\ndeleted file mode 100644\n--- a/b.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-bee\n';

describe('git apply and commit calls: unit tests generated from this BDD description: Given a worktree of a real repository, When the runner applies a text diff to the index and the working files and commits the staged index, Then an edit, an add and a delete apply and stand staged (ZGQ-01), a diff that does not match the files changes nothing (ZGQ-02), a diff with a path outside the worktree, with a trailing space or with no header is refused (ZGQ-03), a commit makes one commit with the given subject of the staged files only (ZGQ-04), a commit with nothing staged fails and moves no head (ZGQ-05), no hook of the repository runs, not with the hooks folder and not with a core.hooksPath of the local config (ZGQ-06), a commit of the files that the runner staged by path moves the head and leaves other files unstaged (ZGQ-07), a subject that starts with a dash is a subject and not an option (ZGQ-08), and a folder that the main clone does not list fails with no change (ZGQ-09)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGQ-01] an edit, an add and a delete apply and stand staged in the index and in the files (valid)',
    async () => {
      const { tree, port } = build(lab);
      for (const patch of [EDIT_PATCH, ADD_PATCH, DELETE_PATCH]) {
        expect((await run(port.applyPatch(tree, patch))).kind).toBe('ok');
      }
      expect(
        sh(lab, tree, 'diff', '--cached', '--name-status').split('\n').toSorted(),
      ).toStrictEqual(['A\tc.txt', 'D\tb.txt', 'M\ta.txt']);
      expect(sh(lab, tree, 'diff', '--name-only')).toBe('');
      expect(existsSync(path.join(tree, 'b.txt'))).toBe(false);
      expect(sh(lab, tree, 'show', ':a.txt')).toBe('one\n2\nthree');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGQ-02] a diff that does not match the files fails and changes no file and no index entry (invalid)',
    async () => {
      const { tree, port } = build(lab);
      const wrong = EDIT_PATCH.replace('-two', '-zwei');
      const applied = await run(port.applyPatch(tree, wrong));
      expect(applied.kind).toBe('failure');
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGQ-03] a path outside the worktree, a trailing space and a text with no header are refused (invalid, exceptional)',
    async () => {
      const { tree, port } = build(lab);
      const outside = ADD_PATCH.replaceAll('c.txt', '../escape.txt');
      const spaced = EDIT_PATCH.replace('+2\n', '+2 \n');
      for (const patch of [outside, spaced, 'not a diff at all\n', '']) {
        expect((await run(port.applyPatch(tree, patch))).kind).toBe('failure');
      }
      expect(existsSync(path.join(lab.root, 'escape.txt'))).toBe(false);
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGQ-04] a commit makes one commit with the subject and holds the staged files only (valid)',
    async () => {
      const { tree, port } = build(lab);
      const before = sh(lab, tree, 'rev-parse', 'HEAD');
      await run(port.applyPatch(tree, EDIT_PATCH));
      writeFileSync(path.join(tree, 'loose.txt'), 'loose\n');
      expect((await run(port.commitStaged(tree, 'Edit a'))).kind).toBe('ok');
      expect(sh(lab, tree, 'rev-list', '--count', `${before}..HEAD`)).toBe('1');
      expect(sh(lab, tree, 'log', '-1', '--format=%s')).toBe('Edit a');
      expect(sh(lab, tree, 'log', '-1', '--format=%an <%ae> %cn <%ce>')).toBe(
        'Test <test@example.test> Test <test@example.test>',
      );
      expect(sh(lab, tree, 'show', '--name-only', '--format=', 'HEAD')).toBe('a.txt');
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('?? loose.txt');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGQ-05] a commit with nothing staged fails and the head stays (invalid)',
    async () => {
      const { tree, port } = build(lab);
      const before = sh(lab, tree, 'rev-parse', 'HEAD');
      writeFileSync(path.join(tree, 'a.txt'), 'changed\n');
      expect((await run(port.commitStaged(tree, 'Nothing'))).kind).toBe('failure');
      expect(sh(lab, tree, 'rev-parse', 'HEAD')).toBe(before);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGQ-06] no hook runs, neither the ones in the hooks folder nor the ones of a local core.hooksPath (exceptional)',
    async () => {
      const { main, tree, port } = build(lab);
      const hooks = path.join(main, '.git', 'hooks');
      mkdirSync(hooks, { recursive: true });
      const own = path.join(lab.root, 'own-hooks');
      mkdirSync(own);
      for (const name of MARKER_HOOK) {
        const file = script(lab, name, 'exit 1');
        writeFileSync(path.join(hooks, name), `#!/bin/sh\n. '${file}'\n`);
        chmodSync(path.join(hooks, name), 0o755);
        writeFileSync(path.join(own, name), `#!/bin/sh\n. '${file}'\n`);
        chmodSync(path.join(own, name), 0o755);
      }
      sh(lab, main, 'config', 'core.hooksPath', own);
      await run(port.applyPatch(tree, EDIT_PATCH));
      expect((await run(port.commitStaged(tree, 'With hooks around'))).kind).toBe('ok');
      expect(markersOf(lab)).toStrictEqual([]);
      expect(sh(lab, tree, 'log', '-1', '--format=%s')).toBe('With hooks around');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGQ-07] a commit after a stage by path moves the head by one commit and leaves the other files unstaged (valid)',
    async () => {
      const { tree, port } = build(lab);
      const before = sh(lab, tree, 'rev-parse', 'HEAD');
      writeFileSync(path.join(tree, 'a.txt'), 'one\n2\nthree\n');
      writeFileSync(path.join(tree, 'new.txt'), 'new\n');
      rmSync(path.join(tree, 'b.txt'));
      writeFileSync(path.join(tree, 'skipped.txt'), 'skipped\n');
      await run(port.stagePaths(tree, ['a.txt', 'b.txt', 'new.txt']));
      expect((await run(port.commitStaged(tree, 'By path'))).kind).toBe('ok');
      const head = await run(port.head(tree));
      expect(head.kind === 'ok' ? head.value : '').not.toBe(before);
      expect(
        sh(lab, tree, 'show', '--name-status', '--format=', 'HEAD').split('\n').toSorted(),
      ).toStrictEqual(['A\tnew.txt', 'D\tb.txt', 'M\ta.txt']);
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('?? skipped.txt');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGQ-08] a subject that starts with a dash is the subject of the commit (exceptional)',
    async () => {
      const { tree, port } = build(lab);
      await run(port.applyPatch(tree, EDIT_PATCH));
      expect((await run(port.commitStaged(tree, '--amend -a'))).kind).toBe('ok');
      expect(sh(lab, tree, 'log', '-1', '--format=%s')).toBe('--amend -a');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGQ-09] a folder that the main clone does not list fails both calls and changes nothing (invalid)',
    async () => {
      const { port } = build(lab);
      const stranger = path.join(lab.root, 'stranger');
      sh(lab, lab.root, 'init', '-q', stranger);
      commit(lab, stranger, 'a.txt', 'one\ntwo\nthree\n', 'first');
      const before = sh(lab, stranger, 'rev-parse', 'HEAD');
      symlinkSync('a.txt', path.join(stranger, 'link'));
      expect((await run(port.applyPatch(stranger, EDIT_PATCH))).kind).toBe('failure');
      expect((await run(port.commitStaged(stranger, 'No'))).kind).toBe('failure');
      expect(sh(lab, stranger, 'rev-parse', 'HEAD')).toBe(before);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGQ-10] [regression] a message with two trailer lines keeps its bytes and git reads both values in order (valid)',
    async () => {
      const { tree, port } = build(lab);
      const message =
        'Edit the parser\n\nRename-only: guideUrl -> guideURL\nRename-only: oldName -> newName';
      await run(port.applyPatch(tree, EDIT_PATCH));
      expect((await run(port.commitStaged(tree, message))).kind).toBe('ok');
      expect(sh(lab, tree, 'log', '-1', '--format=%B')).toBe(message);
      expect(
        sh(lab, tree, 'log', '-1', '--format=%(trailers:key=Rename-only,valueonly,unfold)'),
      ).toBe('guideUrl -> guideURL\noldName -> newName');
    },
    LAB_TEST_MS,
  );
});

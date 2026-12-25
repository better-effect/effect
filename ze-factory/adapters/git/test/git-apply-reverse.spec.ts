import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '../src/index.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo, sh } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

function build(lab: Lab): {
  readonly tree: string;
  readonly port: ReturnType<typeof gitPort>;
} {
  const main = repo(lab, 'main');
  commit(lab, main, 'a.txt', 'one\ntwo\nthree\n', 'first');
  commit(lab, main, 'b.txt', 'bee\n', 'second');
  const tree = path.join(lab.root, 'tree');
  sh(lab, main, 'worktree', 'add', '-q', '-b', 'work', tree);
  const port = gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env });
  return { tree, port };
}

const EDIT_PATCH =
  'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,3 @@\n one\n-two\n+2\n three\n';
const ADD_PATCH =
  'diff --git a/c.txt b/c.txt\nnew file mode 100644\n--- /dev/null\n+++ b/c.txt\n@@ -0,0 +1 @@\n+see\n';
const DELETE_PATCH =
  'diff --git a/b.txt b/b.txt\ndeleted file mode 100644\n--- a/b.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-bee\n';

describe('git apply in reverse: unit tests generated from this BDD description: Given a worktree of a real repository with patches applied to the index and the files, When the same patch is applied in reverse, Then an edit, an add and a delete are undone and the worktree is clean again (ZGR-01), a patch that was never applied is refused and changes nothing (ZGR-02), a file that the tests changed since makes the reverse fail and leaves the later change in place (ZGR-03), and a call with no reverse flag applies forward as before (ZGR-04)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGR-01] a reverse apply undoes an edit, an add and a delete and leaves the status empty (valid)',
    async () => {
      const { tree, port } = build(lab);
      for (const patch of [EDIT_PATCH, ADD_PATCH, DELETE_PATCH]) {
        expect((await run(port.applyPatch(tree, patch))).kind).toBe('ok');
      }
      for (const patch of [DELETE_PATCH, ADD_PATCH, EDIT_PATCH]) {
        expect((await run(port.applyPatch(tree, patch, true))).kind).toBe('ok');
      }
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('');
      expect(existsSync(path.join(tree, 'c.txt'))).toBe(false);
      expect(existsSync(path.join(tree, 'b.txt'))).toBe(true);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGR-02] a reverse apply of a patch that was never applied fails and changes nothing (invalid)',
    async () => {
      const { tree, port } = build(lab);
      expect((await run(port.applyPatch(tree, EDIT_PATCH, true))).kind).toBe('failure');
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGR-03] a patch whose file changed after it was applied fails in reverse and keeps the later change (exceptional)',
    async () => {
      const { tree, port } = build(lab);
      await run(port.applyPatch(tree, EDIT_PATCH));
      const second = EDIT_PATCH.replace('+2\n', '+two again\n').replace('-two\n', '-2\n');
      await run(port.applyPatch(tree, second));
      expect((await run(port.applyPatch(tree, EDIT_PATCH, true))).kind).toBe('failure');
      expect(sh(lab, tree, 'show', ':a.txt')).toContain('two again');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGR-04] a call with the flag false or missing applies forward (valid, regression)',
    async () => {
      const { tree, port } = build(lab);
      expect((await run(port.applyPatch(tree, EDIT_PATCH, false))).kind).toBe('ok');
      expect(sh(lab, tree, 'diff', '--cached', '--name-status')).toBe('M\ta.txt');
    },
    LAB_TEST_MS,
  );
});

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '../src/index.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo, sh } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const FILES = ['a.ts', 'b.ts'] as const;
const TEXT = 'export const one = 1;\nexport const two = 2;\n';

interface Bench {
  readonly tree: string;
  readonly port: ReturnType<typeof gitPort>;
}

function build(lab: Lab): Bench {
  const main = repo(lab, 'main');
  for (const file of FILES) commit(lab, main, file, TEXT, file);
  const tree = path.join(lab.root, 'tree');
  sh(lab, main, 'worktree', 'add', '-q', '--detach', tree);
  return { tree, port: gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env }) };
}

function patchOf(lab: Lab, tree: string, edit: (file: string) => void): string {
  for (const file of FILES) edit(path.join(tree, file));
  const patch = `${sh(lab, tree, 'diff')}\n`;
  sh(lab, tree, 'checkout', '-q', '--', '.');
  return patch;
}

const emptyLineAtEnd = (file: string): void => {
  appendFileSync(file, '\n');
};

describe('git apply in a scratch worktree: unit tests generated from this BDD description: Given a real repository and a patch that git makes from an edit, When the patch adds one empty line at the end of each file, as the text for a changed-lint measurement recommends, Then it applies with nowarn and comes out again (ZGS-01), the default call for a proposal still refuses it and changes nothing (ZGS-02), nowarn still refuses a patch whose context does not match (ZGS-03), and a patch that removes trailing blanks comes out in reverse only with nowarn (ZGS-04), and a patch with wrong hunk counts applies only with nowarn (ZGS-05, ZGS-06)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGS-01] an empty line at the end of each file applies with nowarn and comes out in reverse (valid)',
    async () => {
      const { tree, port } = build(lab);
      const patch = patchOf(lab, tree, emptyLineAtEnd);
      expect((await run(port.applyPatch(tree, patch, false, 'nowarn'))).kind).toBe('ok');
      for (const file of FILES) {
        expect(readFileSync(path.join(tree, file), 'utf8')).toBe(`${TEXT}\n`);
      }
      expect((await run(port.applyPatch(tree, patch, true, 'nowarn'))).kind).toBe('ok');
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGS-02] the default call refuses the same patch and changes nothing (invalid)',
    async () => {
      const { tree, port } = build(lab);
      const patch = patchOf(lab, tree, emptyLineAtEnd);
      expect((await run(port.applyPatch(tree, patch))).kind).toBe('failure');
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGS-03] nowarn refuses a patch whose context does not match and changes nothing (exceptional)',
    async () => {
      const { tree, port } = build(lab);
      const patch = patchOf(lab, tree, (file) => {
        writeFileSync(file, TEXT.replace('two = 2', 'two = 3'));
      });
      const other = patch.replaceAll('one = 1', 'one = 9');
      expect((await run(port.applyPatch(tree, other, false, 'nowarn'))).kind).toBe('failure');
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGS-04] the reverse of a patch that removes trailing blanks fails with the check and works with nowarn (exceptional, valid)',
    async () => {
      const { tree, port } = build(lab);
      for (const file of FILES) {
        writeFileSync(path.join(tree, file), TEXT.replace('two = 2;', 'two = 2;  '));
      }
      sh(lab, tree, 'commit', '-q', '-a', '-m', 'blanks');
      const patch = patchOf(lab, tree, (file) => {
        writeFileSync(file, TEXT);
      });
      expect((await run(port.applyPatch(tree, patch, false, 'nowarn'))).kind).toBe('ok');
      expect((await run(port.applyPatch(tree, patch, true))).kind).toBe('failure');
      expect((await run(port.applyPatch(tree, patch, true, 'nowarn'))).kind).toBe('ok');
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGS-05] a patch whose hunk counts are wrong applies and comes out again with nowarn, and the default call refuses it (valid, invalid)',
    async () => {
      const { tree, port } = build(lab);
      const patch = patchOf(lab, tree, (file) => {
        writeFileSync(file, TEXT.replace('two = 2;', 'two = 3;'));
      }).replaceAll('@@ -1,2 +1,2 @@', '@@ -1,5 +1,7 @@');
      expect(patch).toContain('@@ -1,5 +1,7 @@');
      expect((await run(port.applyPatch(tree, patch))).kind).toBe('failure');
      expect((await run(port.applyPatch(tree, patch, false, 'nowarn'))).kind).toBe('ok');
      expect(readFileSync(path.join(tree, 'a.ts'), 'utf8')).toContain('two = 3;');
      expect((await run(port.applyPatch(tree, patch, true, 'nowarn'))).kind).toBe('ok');
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGS-06] a text that is no patch fails with the message of the first call and changes nothing (exceptional)',
    async () => {
      const { tree, port } = build(lab);
      const failed = await run(port.applyPatch(tree, 'no patch\n', false, 'nowarn'));
      expect(failed.kind).toBe('failure');
      expect(JSON.stringify(failed)).not.toContain('--recount');
      expect(sh(lab, tree, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );
});

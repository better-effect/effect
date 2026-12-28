import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '../src/index.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo, sh } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

function build(lab: Lab): { readonly main: string; readonly port: ReturnType<typeof gitPort> } {
  const main = repo(lab, 'main');
  commit(lab, main, 'f.txt', 'base\n', 'first');
  const port = gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env });
  return { main, port };
}

describe('git branch count: unit tests generated from this BDD description: Given a main clone with local branches, some merged into main and some not, When the runner counts the branches, Then it gets the number of all matching branches and the number merged into the ref (ZGB-01), a pattern narrows the count and the branches stay untouched (ZGB-02), and a ref that starts with a dash is refused before any git call (ZGB-03)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGB-01] all branches and the branches merged into main are counted (valid)',
    async () => {
      const { main, port } = build(lab);
      sh(lab, main, 'branch', 'done-1');
      sh(lab, main, 'branch', 'done-2');
      sh(lab, main, 'checkout', '-q', '-b', 'open-1');
      commit(lab, main, 'o.txt', 'o\n', 'open');
      sh(lab, main, 'checkout', '-q', 'main');
      const counted = await run(port.branchCount('*', 'main'));
      expect(counted.kind === 'ok' ? counted.value : undefined).toStrictEqual({
        all: 4,
        merged: 3,
      });
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGB-02] a pattern narrows the count and no branch is deleted (valid)',
    async () => {
      const { main, port } = build(lab);
      sh(lab, main, 'branch', 'zf/a');
      sh(lab, main, 'branch', 'zf/b');
      sh(lab, main, 'branch', 'other');
      const before = sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)');
      const counted = await run(port.branchCount('zf/*', 'main'));
      expect(counted.kind === 'ok' ? counted.value : undefined).toStrictEqual({
        all: 2,
        merged: 2,
      });
      expect(sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(before);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGB-03] a ref that starts with a dash and an unknown ref fail and count nothing (exceptional)',
    async () => {
      const { port } = build(lab);
      const dash = await run(port.branchCount('*', '--all'));
      const unknown = await run(port.branchCount('*', 'no-such-ref'));
      expect(dash.kind).toBe('failure');
      expect(unknown.kind).toBe('failure');
    },
    LAB_TEST_MS,
  );
});

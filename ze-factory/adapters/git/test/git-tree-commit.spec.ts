import path from 'node:path';
import { readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '../src/index.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo, sh } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const PATCH = [
  'diff --git a/f.txt b/f.txt',
  '--- a/f.txt',
  '+++ b/f.txt',
  '@@ -1 +1 @@',
  '-base',
  '+patched',
  'diff --git a/new.txt b/new.txt',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/new.txt',
  '@@ -0,0 +1 @@',
  '+new',
  '',
].join('\n');

function build(lab: Lab): {
  readonly main: string;
  readonly port: ReturnType<typeof gitPort>;
  readonly first: string;
} {
  const main = repo(lab, 'main');
  const first = commit(lab, main, 'f.txt', 'base\n', 'first');
  const port = gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env });
  return { main, port, first };
}

describe('a commit of a tree with a patch: unit tests generated from this BDD description: Given a main clone, When the runner makes a commit from a base, a merge and a patch, Then the commit holds the patched tree and the clone keeps its files, its index and its refs (ZGC-01), a merge has both parents (ZGC-02), a base with no patch gives the same tree in a new commit (ZGC-03), a patch that does not apply is refused with the reason and leaves no folder (ZGC-04), a merge conflict names its files (ZGC-05), and an unknown base is refused (ZGC-06)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGC-01] a patch goes into a commit, and the clone does not change (valid)',
    async () => {
      const { main, port, first } = build(lab);
      const before = sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)');
      const made = await run(
        port.treeCommit({ ours: 'main', patch: PATCH, message: 'one\n\ntwo' }),
      );
      expect(made).toMatchObject({
        kind: 'ok',
        value: { kind: 'made', ours: first, theirs: undefined },
      });
      const sha = made.kind === 'ok' && made.value.kind === 'made' ? made.value.sha : '';
      expect(sh(lab, main, 'show', `${sha}:f.txt`)).toBe('patched');
      expect(sh(lab, main, 'show', `${sha}:new.txt`)).toBe('new');
      expect(sh(lab, main, 'log', '-1', '--format=%B', sha)).toBe('one\n\ntwo');
      expect(sh(lab, main, 'rev-parse', `${sha}^`)).toBe(first);
      expect(sh(lab, main, 'status', '--porcelain')).toBe('');
      expect(sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(before);
      expect(readdirSync(path.join(main, '.git', 'zf-stage'))).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGC-02] a merge without a conflict has both parents and both changes (valid)',
    async () => {
      const { main, port, first } = build(lab);
      sh(lab, main, 'checkout', '-q', '-b', 'work');
      const work = commit(lab, main, 'a.txt', 'a\n', 'a');
      sh(lab, main, 'checkout', '-q', 'main');
      const later = commit(lab, main, 'b.txt', 'b\n', 'b');
      const made = await run(
        port.treeCommit({ ours: 'work', theirs: 'main', patch: PATCH, message: 'm' }),
      );
      expect(made).toMatchObject({
        kind: 'ok',
        value: { kind: 'made', ours: work, theirs: later },
      });
      const sha = made.kind === 'ok' && made.value.kind === 'made' ? made.value.sha : '';
      expect(sh(lab, main, 'rev-list', '--parents', '-n', '1', sha)).toBe(
        `${sha} ${work} ${later}`,
      );
      expect(sh(lab, main, 'ls-tree', '--name-only', sha).split('\n')).toStrictEqual([
        'a.txt',
        'b.txt',
        'f.txt',
        'new.txt',
      ]);
      expect(first).not.toBe(sha);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGC-03] a base with no patch gives a new commit with the same tree (valid)',
    async () => {
      const { main, port, first } = build(lab);
      const made = await run(port.treeCommit({ ours: first, message: 'm' }));
      const sha = made.kind === 'ok' && made.value.kind === 'made' ? made.value.sha : '';
      expect(sha).toMatch(/^[0-9a-f]{40}$/u);
      expect(sh(lab, main, 'rev-parse', `${sha}^{tree}`)).toBe(
        sh(lab, main, 'rev-parse', `${first}^{tree}`),
      );
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGC-04] a patch that does not apply is refused with the text of git (invalid)',
    async () => {
      const { main, port } = build(lab);
      const patch = PATCH.replace('-base', '-other');
      const made = await run(port.treeCommit({ ours: 'main', patch, message: 'm' }));
      expect(made).toMatchObject({ kind: 'ok', value: { kind: 'refused' } });
      expect(made.kind === 'ok' && made.value.kind === 'refused' ? made.value.why : '').toContain(
        'patch failed: f.txt:1',
      );
      expect(readdirSync(path.join(main, '.git', 'zf-stage'))).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGC-05] a merge conflict names its files and makes no commit (invalid)',
    async () => {
      const { main, port } = build(lab);
      sh(lab, main, 'checkout', '-q', '-b', 'work');
      commit(lab, main, 'f.txt', 'work\n', 'a');
      sh(lab, main, 'checkout', '-q', 'main');
      commit(lab, main, 'f.txt', 'main\n', 'b');
      expect(
        await run(port.treeCommit({ ours: 'work', theirs: 'main', message: 'm' })),
      ).toMatchObject({ kind: 'ok', value: { kind: 'conflict', files: ['f.txt'] } });
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGC-06] a base that does not exist and a base that is an option are refused (exceptional)',
    async () => {
      const { port } = build(lab);
      expect(await run(port.treeCommit({ ours: 'origin/none', message: 'm' }))).toMatchObject({
        kind: 'ok',
        value: { kind: 'refused', why: 'no commit origin/none' },
      });
      expect(await run(port.treeCommit({ ours: '--all', message: 'm' }))).toMatchObject({
        kind: 'failure',
        error: { message: 'ref-invalid: --all' },
      });
    },
    LAB_TEST_MS,
  );
});

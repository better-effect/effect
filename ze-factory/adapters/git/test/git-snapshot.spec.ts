import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { CommitFacts, GitPort } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo, sh } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const MESSAGE = 'Edit the scope';

interface Desk {
  readonly main: string;
  readonly port: GitPort;
  readonly first: string;
}

function build(lab: Lab): Desk {
  const main = repo(lab, 'main');
  const first = commit(lab, main, 'f.txt', 'base\n', 'first');
  return { main, first, port: gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env }) };
}

async function factsOf(desk: Desk, sha: string): Promise<CommitFacts | undefined> {
  const read = await run(desk.port.commitFacts(desk.main, sha));
  return read.kind === 'ok' ? read.value : undefined;
}

describe('a snapshot commit: unit tests generated from this BDD description: Given a worktree with staged files, When the director makes a snapshot commit, Then the commit holds the staged tree on top of the head, and no ref, no index entry and no file changes (ZGF-01), the later commit of the same files has the same tree, parents and message (ZGF-02), another file, message or parent gives other facts (ZGF-03), a file that is not staged is not in the snapshot (ZGF-04), and an index with a conflict, a folder with no repository, a short sha and an unknown sha are refused (ZGF-05)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGF-01] the snapshot holds the staged files, and the worktree keeps its head, refs, status and files (valid)',
    async () => {
      const { main, port, first } = build(lab);
      writeFileSync(path.join(main, 'f.txt'), 'staged\n');
      sh(lab, main, 'add', 'f.txt');
      const refs = sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)');
      const status = sh(lab, main, 'status', '--porcelain');
      const made = await run(port.snapshotCommit(main, MESSAGE));
      expect(made).toMatchObject({ kind: 'ok', value: { parents: [first], message: MESSAGE } });
      const facts = made.kind === 'ok' ? made.value : undefined;
      expect(sh(lab, main, 'show', `${facts?.sha ?? ''}:f.txt`)).toBe('staged');
      expect(facts?.tree).toBe(sh(lab, main, 'write-tree'));
      expect(sh(lab, main, 'rev-parse', 'HEAD')).toBe(first);
      expect(sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(refs);
      expect(sh(lab, main, 'status', '--porcelain')).toBe(status);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGF-02] the commit that the director makes of the same files has the same tree, parents and message (valid)',
    async () => {
      const desk = build(lab);
      const { main, port } = desk;
      writeFileSync(path.join(main, 'f.txt'), 'staged\n');
      sh(lab, main, 'add', 'f.txt');
      const made = await run(port.snapshotCommit(main, `  ${MESSAGE} `));
      await run(port.commitStaged(main, `  ${MESSAGE} `));
      const committed = await factsOf(desk, sh(lab, main, 'rev-parse', 'HEAD'));
      expect(made).toMatchObject({
        value: { tree: committed?.tree, parents: committed?.parents, message: committed?.message },
      });
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGF-03] one more file, another message and a later parent each change the facts (invalid)',
    async () => {
      const desk = build(lab);
      const { main, port, first } = desk;
      writeFileSync(path.join(main, 'f.txt'), 'staged\n');
      sh(lab, main, 'add', 'f.txt');
      const made = await run(port.snapshotCommit(main, MESSAGE));
      const snapshot = made.kind === 'ok' ? made.value : undefined;
      const later = await factsOf(desk, commit(lab, main, 'g.txt', 'one more\n', 'Another'));
      expect(later?.tree).not.toBe(snapshot?.tree);
      expect(later?.message).toBe('Another');
      expect(snapshot?.parents).toStrictEqual([first]);
      const next = await run(port.snapshotCommit(main, MESSAGE));
      expect(next).toMatchObject({ value: { tree: later?.tree, parents: [later?.sha] } });
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGF-04] an edit that is not staged and a new file are not in the snapshot (invalid)',
    async () => {
      const desk = build(lab);
      const { main, port, first } = desk;
      writeFileSync(path.join(main, 'f.txt'), 'not staged\n');
      writeFileSync(path.join(main, 'new.txt'), 'new\n');
      const made = await run(port.snapshotCommit(main, MESSAGE));
      expect(made).toMatchObject({ value: { tree: (await factsOf(desk, first))?.tree } });
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGF-05] an index with a conflict, a folder with no repository, a short sha and an unknown sha are refused (exceptional)',
    async () => {
      const { main, port, first } = build(lab);
      sh(lab, main, 'checkout', '-q', '-b', 'side');
      commit(lab, main, 'f.txt', 'side\n', 'side');
      sh(lab, main, 'checkout', '-q', 'main');
      commit(lab, main, 'f.txt', 'main\n', 'main');
      expect(await run(port.merge(main, 'side', 'no-commit-no-ff'))).toMatchObject({
        value: 'conflict',
      });
      expect((await run(port.snapshotCommit(main, MESSAGE))).kind).toBe('failure');
      expect((await run(port.snapshotCommit(lab.home, MESSAGE))).kind).toBe('failure');
      expect((await run(port.commitFacts(main, first.slice(0, 7)))).kind).toBe('failure');
      expect((await run(port.commitFacts(main, 'a'.repeat(40)))).kind).toBe('failure');
    },
    LAB_TEST_MS,
  );
});

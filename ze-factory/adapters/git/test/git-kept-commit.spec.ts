import { readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '../src/index.ts';
import {
  LAB_TEST_MS,
  commit,
  dropLab,
  makeLab,
  realExec,
  repo,
  sh,
  shAnswer,
} from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const BRANCH = 'wip/12';
const REF = `refs/heads/${BRANCH}`;

function build(lab: Lab) {
  const remote = path.join(lab.root, 'remote.git');
  sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
  const main = repo(lab, 'main');
  const first = commit(lab, main, 'f.txt', 'base\n', 'first');
  sh(lab, main, 'remote', 'add', 'origin', remote);
  sh(lab, main, 'push', '-q', 'origin', 'main');
  sh(lab, main, 'checkout', '-q', '-b', 'old');
  const old = commit(lab, main, 'old.txt', 'old\n', 'old');
  sh(lab, main, 'checkout', '-q', '-b', 'new', first);
  const head = commit(lab, main, 'new.txt', 'new\n', 'new');
  const port = gitPort({
    mainClone: main,
    exec: realExec(lab.env),
    env: lab.env,
    network: { kind: 'url', url: remote },
  });
  return { main, remote, port, first, old, head };
}

async function kept(
  port: ReturnType<typeof gitPort>,
  ask: Parameters<ReturnType<typeof gitPort>['keptCommit']>[0],
): Promise<string> {
  const made = await run(port.keptCommit(ask));
  return made.kind === 'ok' ? made.value : made.kind;
}

describe('kept commit and the wip branch: unit tests generated from this BDD description: Given a main clone and a bare remote, When the runner makes a commit with given parents, Then a commit with no files keeps the tree of the named commit and has both parents (ZKC-01), a commit with files adds them to the tree and leaves the clone as it was (ZKC-02), a path that leaves the tree or a ref that is an option is refused (ZKC-03); When it pushes to wip/<issue>, Then a head that descends goes there, one that does not is refused as moved and the join goes there with no force (ZKC-04), and the branch can be deleted while another name under wip/ cannot (ZKC-05)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZKC-01] a join keeps the tree of the run and has both heads as parents (valid)',
    async () => {
      const { main, port, old, head } = build(lab);
      const sha = await kept(port, { tree: head, parents: [old, head], files: [], message: 'j' });
      expect(sh(lab, main, 'rev-list', '--parents', '-n', '1', sha)).toBe(`${sha} ${old} ${head}`);
      expect(sh(lab, main, 'rev-parse', `${sha}^{tree}`)).toBe(
        sh(lab, main, 'rev-parse', `${head}^{tree}`),
      );
    },
    LAB_TEST_MS,
  );

  it(
    '[ZKC-02] files are added to the tree, a file that is there is replaced, and the clone keeps its index and its refs (valid)',
    async () => {
      const { main, port, head } = build(lab);
      const refs = sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)');
      const files = [
        { path: '.wip/run-1/trace.md', text: 'line one\nline two\n' },
        { path: 'f.txt', text: 'other\n' },
      ];
      const sha = await kept(port, { tree: head, parents: [head], files, message: 'end' });
      expect(sh(lab, main, 'show', `${sha}:.wip/run-1/trace.md`)).toBe('line one\nline two');
      expect(sh(lab, main, 'show', `${sha}:f.txt`)).toBe('other');
      expect(sh(lab, main, 'show', `${sha}:new.txt`)).toBe('new');
      expect(sh(lab, main, 'status', '--porcelain')).toBe('');
      expect(sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(refs);
      expect(readdirSync(path.join(main, '.git', 'zf-stage'))).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZKC-03] a path out of the tree, a path in .git and an option as a ref are refused (invalid)',
    async () => {
      const { port, head } = build(lab);
      const ask = { tree: head, parents: [head], files: [], message: 'm' };
      for (const bad of ['../a', '/a', 'a/../b', '.git/config', 'a b', '']) {
        expect(
          await run(port.keptCommit({ ...ask, files: [{ path: bad, text: '' }] })),
        ).toMatchObject({ kind: 'failure', error: { message: `kept-path-invalid: ${bad}` } });
      }
      expect(await run(port.keptCommit({ ...ask, tree: '--all' }))).toMatchObject({
        kind: 'failure',
        error: { message: 'ref-invalid: --all' },
      });
    },
    LAB_TEST_MS,
  );

  it(
    '[ZKC-04] a push that is not a descendant is refused as moved, and the join of both heads is taken (valid, invalid)',
    async () => {
      const { remote, port, old, head } = build(lab);
      expect((await run(port.pushSha({ sha: old, branch: BRANCH }))).kind).toBe('ok');
      expect(await run(port.pushSha({ sha: head, branch: BRANCH }))).toMatchObject({
        kind: 'failure',
        error: { message: 'remote-moved' },
      });
      const sha = await kept(port, { tree: head, parents: [old, head], files: [], message: 'j' });
      expect((await run(port.pushSha({ sha, branch: BRANCH }))).kind).toBe('ok');
      expect(sh(lab, remote, 'rev-parse', REF)).toBe(sha);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZKC-05] the branch of an issue is deleted, and a name that is no issue is refused by the push and the delete (valid, invalid)',
    async () => {
      const { remote, port, head } = build(lab);
      await run(port.pushSha({ sha: head, branch: BRANCH }));
      expect(await run(port.deleteRemoteRef({ ref: REF, sha: undefined }))).toMatchObject({
        kind: 'ok',
        value: 'deleted',
      });
      expect(shAnswer(lab, remote, 'rev-parse', '--verify', '--quiet', REF).stdout).toBe('');
      for (const name of ['wip/feat/a', 'wip/0', 'wip/12-a']) {
        expect(await run(port.pushSha({ sha: head, branch: name }))).toMatchObject({
          kind: 'failure',
          error: { message: 'push-input-invalid' },
        });
        const drop = port.deleteRemoteRef({ ref: `refs/heads/${name}`, sha: undefined });
        expect(await run(drop)).toMatchObject({
          kind: 'failure',
          error: { message: 'claim-ref-input-invalid' },
        });
      }
    },
    LAB_TEST_MS,
  );
});

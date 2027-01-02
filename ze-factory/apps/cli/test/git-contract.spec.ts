import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { execOf } from '@better-effect/zf-host-node';
import { gitPort } from '@better-effect/zf-git';
import { gitContractCases } from '@better-effect/zf-testkit';
import type { GitContractRig } from '@better-effect/zf-testkit';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});
const CASE_MS = 180_000;

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function commitFile(cwd: string, file: string, text: string): string {
  writeFileSync(path.join(cwd, file), text);
  sh(cwd, 'add', file);
  sh(cwd, 'commit', '-q', '-m', file);
  return sh(cwd, 'rev-parse', 'HEAD');
}

function realRig(root: string): GitContractRig {
  const main = path.join(root, 'main');
  sh(root, 'init', '-q', '-b', 'main', main);
  const base = commitFile(main, 'f.txt', 'base\n');
  sh(main, 'checkout', '-q', '-b', 'issue');
  const own = commitFile(main, 'own.txt', 'own\n');
  sh(main, 'checkout', '-q', 'main');
  const mainTip = commitFile(main, 'main.txt', 'main\n');
  sh(main, 'checkout', '-q', 'issue');
  sh(main, 'merge', '--no-ff', '-q', '-m', 'merge main', 'main');
  const merge = sh(main, 'rev-parse', 'HEAD');
  const mergeTree = sh(main, 'rev-parse', 'HEAD^{tree}');
  sh(main, 'checkout', '-q', 'main');
  commitFile(main, 'later.txt', 'later\n');
  sh(main, 'checkout', '-q', 'issue');
  const remote = path.join(root, 'remote.git');
  sh(root, 'init', '-q', '--bare', '-b', 'main', remote);
  sh(main, 'remote', 'add', 'origin', remote);
  sh(main, 'push', '-q', 'origin', `${base}:refs/heads/main`);
  sh(main, 'push', '-q', 'origin', `${base}:refs/heads/claim/red-2`);
  sh(main, 'push', '-q', 'origin', `${base}:refs/heads/claim/plan-1`);
  sh(main, 'push', '-q', 'origin', `${own}:refs/heads/issue-1`);
  const git = gitPort({
    mainClone: main,
    exec: execOf(ENVIRONMENT),
    network: { kind: 'url', url: remote },
  });
  return { git, world: { cwd: main, base, own, mainTip, merge, mergeTree } };
}

describe('git contract against a real repository: unit tests generated from this BDD description: Given a temporary repository with a base commit, an own commit, a commit of main and a merge of main, When the contract cases of the git members that the gates call run against the real git port, Then each case gives the answer that the fake git gives for the same world, so a fake that is more lenient than git is found', () => {
  let root = '';
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zf-git-contract-')));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  for (const contract of gitContractCases()) {
    it(
      `[R${contract.id}] ${contract.title} (${contract.kind})`,
      async () => {
        const outcome = await contract.run(realRig(root));
        expect(outcome.actual).toStrictEqual(outcome.expected);
      },
      CASE_MS,
    );
  }
});

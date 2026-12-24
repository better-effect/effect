import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { ExecInput } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo, sh } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

function timeoutsOf(seen: readonly ExecInput[], word: string): (number | undefined)[] {
  return seen.filter((call) => call.args.includes(word)).map((call) => call.timeout);
}

describe('git times: unit tests generated from this BDD description: Given a main clone, a bare remote and a port built with or without times, When the port reads the remote head, fetches and pushes a sha, Then each call asks the exec for the time of its kind, and a port with no times keeps the limits of 60 seconds, 30 seconds for the first try of a network read and 30 minutes', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGT-01] a port with no times asks 60 seconds for a plain call, 30 seconds for the first try of ls-remote and 30 minutes for a push (valid)',
    async () => {
      const remote = path.join(lab.root, 'remote.git');
      sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
      const main = repo(lab, 'main');
      commit(lab, main, 'f.txt', 'one\n', 'first');
      sh(lab, main, 'remote', 'add', 'origin', remote);
      sh(lab, main, 'push', '-q', 'origin', 'main');
      const sha = commit(lab, main, 'g.txt', 'two\n', 'second');
      const seen: ExecInput[] = [];
      const port = gitPort({
        mainClone: main,
        exec: realExec(lab.env, seen),
        env: lab.env,
        network: { kind: 'url', url: remote },
      });
      await run(port.remoteHead('main'));
      await run(port.pushSha({ sha, branch: 'issue-7' }));
      expect(new Set(timeoutsOf(seen, 'ls-remote'))).toStrictEqual(new Set([30_000]));
      expect(new Set(timeoutsOf(seen, 'push'))).toStrictEqual(new Set([1_800_000]));
      expect(new Set(timeoutsOf(seen, 'rev-parse'))).toStrictEqual(new Set([60_000]));
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGT-02] a port with times asks the call, fetch and push times of the config (valid)',
    async () => {
      const remote = path.join(lab.root, 'remote.git');
      sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
      const main = repo(lab, 'main');
      commit(lab, main, 'f.txt', 'one\n', 'first');
      sh(lab, main, 'remote', 'add', 'origin', remote);
      sh(lab, main, 'push', '-q', 'origin', 'main');
      const sha = commit(lab, main, 'g.txt', 'two\n', 'second');
      const seen: ExecInput[] = [];
      const port = gitPort({
        mainClone: main,
        exec: realExec(lab.env, seen),
        env: lab.env,
        network: { kind: 'url', url: remote },
        times: { callSeconds: 7, fetchSeconds: 9, pushMinutes: 2 },
      });
      await run(port.remoteHead('main'));
      await run(port.pushSha({ sha, branch: 'issue-7' }));
      expect(new Set(timeoutsOf(seen, 'ls-remote'))).toStrictEqual(new Set([9000]));
      expect(new Set(timeoutsOf(seen, 'push'))).toStrictEqual(new Set([120_000]));
      expect(new Set(timeoutsOf(seen, 'rev-parse'))).toStrictEqual(new Set([7000]));
    },
    LAB_TEST_MS,
  );
});

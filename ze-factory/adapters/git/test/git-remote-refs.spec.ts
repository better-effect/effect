import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { ExecInput } from '@better-effect/zf-ports';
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

const CLAIMS = 'refs/heads/claim/*';

interface World {
  readonly main: string;
  readonly remote: string;
  readonly seen: ExecInput[];
  readonly port: () => ReturnType<typeof gitPort>;
}

function build(lab: Lab): World {
  const remote = path.join(lab.root, 'remote.git');
  sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
  const main = repo(lab, 'main');
  commit(lab, main, 'f.txt', 'one\n', 'first');
  sh(lab, main, 'remote', 'add', 'origin', remote);
  sh(lab, main, 'push', '-q', 'origin', 'main');
  const seen: ExecInput[] = [];
  const port = (): ReturnType<typeof gitPort> =>
    gitPort({
      mainClone: main,
      exec: realExec(lab.env, seen),
      env: { ...lab.env, GH_TOKEN: 'secret', GITHUB_TOKEN: 'secret' },
      network: { kind: 'url', url: remote },
    });
  return { main, remote, seen, port };
}

function valueOf(result: { readonly kind: string; readonly value?: readonly string[] }) {
  return result.kind === 'ok' ? (result.value ?? []) : [result.kind];
}

describe('git remote refs: unit tests generated from this BDD description: Given a main clone and a bare remote that holds claim branches and other branches, When the runner lists the refs of a pattern, Then it lists only the refs of the pattern (ZRR-01) and none when the remote holds none (ZRR-02), the call goes through the hardened git call with no token and no program of the model (ZRR-03, ZRR-04), a pattern that is no ref pattern is refused before git runs (ZRR-05), and an unreachable remote fails with a git error (ZRR-06)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZRR-01] the claim pattern lists the claim branches of the remote and no other branch (valid)',
    async () => {
      const world = build(lab);
      sh(lab, world.main, 'push', '-q', 'origin', 'main:refs/heads/claim/plan-1');
      sh(lab, world.main, 'push', '-q', 'origin', 'main:refs/heads/claim/red-2');
      sh(lab, world.main, 'push', '-q', 'origin', 'main:refs/heads/issue-3');
      const listed = valueOf(await run(world.port().remoteRefs(CLAIMS)));
      expect([...listed].toSorted()).toStrictEqual([
        'refs/heads/claim/plan-1',
        'refs/heads/claim/red-2',
      ]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZRR-02] a remote with no claim branch lists nothing (valid)',
    async () => {
      const world = build(lab);
      expect(valueOf(await run(world.port().remoteRefs(CLAIMS)))).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZRR-03] the call asks the pinned url, with the words of the hardened call and no token in its environment (valid)',
    async () => {
      const world = build(lab);
      await run(world.port().remoteRefs(CLAIMS));
      const call = world.seen.find((item) => item.args.includes('ls-remote'));
      expect(call?.args.slice(-3)).toStrictEqual(['ls-remote', world.remote, CLAIMS]);
      expect(call?.args).toContain('core.hooksPath=/dev/null');
      expect(call?.env?.['GH_TOKEN']).toBeUndefined();
      expect(call?.env?.['GITHUB_TOKEN']).toBeUndefined();
      expect(call?.env?.['GIT_ALLOW_PROTOCOL']).toBe('file');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZRR-04] a core.sshCommand of the model runs no program, and a credential helper in the clone stops the read before git runs (invalid, exceptional)',
    async () => {
      const world = build(lab);
      const marker = script(lab, 'localssh', 'exit 1');
      sh(lab, world.main, 'config', 'core.sshCommand', marker);
      const listed = await run(world.port().remoteRefs(CLAIMS));
      expect(listed.kind).toBe('ok');
      expect(markersOf(lab)).toStrictEqual([]);
      sh(lab, world.main, 'config', 'credential.helper', 'x');
      const refused = await run(world.port().remoteRefs(CLAIMS));
      expect(refused.kind).toBe('failure');
      expect(refused.kind === 'failure' ? refused.error.message : '').toBe(
        'git-config-refused: main-clone: credential.helper',
      );
    },
    LAB_TEST_MS,
  );

  it(
    '[ZRR-05] a pattern that is no ref pattern is refused and no git runs (invalid)',
    async () => {
      const world = build(lab);
      for (const pattern of ['--upload-pack=x', '', 'main', 'refs/heads/a b', '-refs/x']) {
        const refused = await run(world.port().remoteRefs(pattern));
        expect(refused.kind).toBe('failure');
      }
      expect(world.seen.filter((item) => item.args.includes('ls-remote'))).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZRR-06] a remote that does not exist fails with a git error that names ls-remote (exceptional)',
    async () => {
      const world = build(lab);
      const port = gitPort({
        mainClone: world.main,
        exec: realExec(lab.env, world.seen),
        env: lab.env,
        network: { kind: 'url', url: path.join(lab.root, 'missing.git') },
      });
      const result = await run(port.remoteRefs(CLAIMS));
      expect(result.kind).toBe('failure');
      expect(result.kind === 'failure' ? result.error.message : '').toContain('ls-remote');
    },
    LAB_TEST_MS,
  );
});

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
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

interface World {
  readonly main: string;
  readonly remote: string;
  readonly first: string;
  readonly seen: ExecInput[];
  readonly port: (exec?: Exec) => ReturnType<typeof gitPort>;
}

function build(lab: Lab): World {
  const remote = path.join(lab.root, 'remote.git');
  sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
  const main = repo(lab, 'main');
  const first = commit(lab, main, 'f.txt', 'one\n', 'first');
  sh(lab, main, 'remote', 'add', 'origin', remote);
  sh(lab, main, 'push', '-q', 'origin', 'main');
  const seen: ExecInput[] = [];
  const port = (exec: Exec = realExec(lab.env, seen)): ReturnType<typeof gitPort> =>
    gitPort({ mainClone: main, exec, env: lab.env, network: { kind: 'url', url: remote } });
  return { main, remote, first, seen, port };
}

function errorOf(result: {
  readonly kind: string;
  readonly error?: { readonly message: string; readonly stderr?: string };
}): { readonly message: string; readonly stderr: string } {
  return result.kind === 'failure'
    ? { message: result.error?.message ?? '', stderr: result.error?.stderr ?? '' }
    : { message: result.kind, stderr: '' };
}

describe('git push by sha: unit tests generated from this BDD description: Given a main clone, a bare remote and a sha that the gates passed, When the runner pushes the sha to a branch, Then the remote branch and the tracking ref hold the sha (ZGP-01), a moved remote answers remote-moved (ZGP-02), a refusing hook answers remote-refused (ZGP-03), a bad input answers push-input-invalid and starts no push (ZGP-04), a time limit answers push-timeout and a long stderr is cut (ZGP-05), and a local credential helper stops the push before it starts (ZGP-06)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGP-01] a push of a sha sets the remote branch and the tracking ref to the sha (valid)',
    async () => {
      const world = build(lab);
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      const result = await run(world.port().pushSha({ sha, branch: 'issue-7' }));
      expect(result.kind).toBe('ok');
      expect(sh(lab, world.remote, 'rev-parse', 'refs/heads/issue-7')).toBe(sha);
      expect(sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/issue-7')).toBe(sha);
      const pushes = world.seen.filter((call) => call.args.includes('push'));
      expect(pushes).toHaveLength(1);
      const words = pushes[0]?.args ?? [];
      expect(words.slice(-5)).toStrictEqual([
        'push',
        '--porcelain',
        '--no-recurse-submodules',
        world.remote,
        `${sha}:refs/heads/issue-7`,
      ]);
      for (const bad of ['--force', '-f', '--mirror', '--tags', '--delete', '--force-with-lease']) {
        expect(words).not.toContain(bad);
      }
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGP-02] a remote head that moved gives remote-moved (invalid)',
    async () => {
      const world = build(lab);
      const other = path.join(lab.root, 'other');
      sh(lab, lab.root, 'clone', '-q', world.remote, other);
      commit(lab, other, 'x.txt', 'x\n', 'other work');
      sh(lab, other, 'push', '-q', 'origin', 'main:refs/heads/issue-7');
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      const failure = errorOf(await run(world.port().pushSha({ sha, branch: 'issue-7' })));
      expect(failure.message).toBe('remote-moved');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGP-03] a pre-receive hook of the remote that exits 1 gives remote-refused (invalid)',
    async () => {
      const world = build(lab);
      const hook = path.join(world.remote, 'hooks', 'pre-receive');
      writeFileSync(hook, '#!/bin/sh\necho declined >&2\nexit 1\n');
      chmodSync(hook, 0o755);
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      const failure = errorOf(await run(world.port().pushSha({ sha, branch: 'issue-7' })));
      expect(failure.message).toBe('remote-refused');
      expect(failure.stderr).toContain('declined');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGP-04] a bad sha or branch and a sha that is no commit give push-input-invalid and start no push (invalid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      const good = world.first;
      const inputs = [
        { sha: 'abc', branch: 'issue-7' },
        { sha: good.toUpperCase(), branch: 'issue-7' },
        { sha: good, branch: 'main' },
        { sha: good, branch: '-x' },
        { sha: good, branch: 'refs/heads/issue-7' },
        { sha: good, branch: 'a b' },
        { sha: good, branch: 'issue-7..8' },
        { sha: 'f'.repeat(40), branch: 'issue-7' },
      ];
      for (const push of inputs) {
        expect(errorOf(await run(port.pushSha(push))).message).toBe('push-input-invalid');
      }
      expect(world.seen.filter((call) => call.args.includes('push'))).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGP-05] an exec time limit gives push-timeout, and a stderr of 10000 bytes is cut at 4096 (exceptional)',
    async () => {
      const world = build(lab);
      const real = realExec(lab.env);
      const timing: Exec = (input) =>
        input.args.includes('push')
          ? op<{ errors: ExecError }>('timed')(async (ctx) =>
              Promise.resolve(
                ctx.fail(
                  new ExecError({
                    message: 'git: no end after 1 ms',
                    command: ['git'],
                    reason: 'timeout',
                  }),
                ),
              ),
            )
          : real(input);
      expect(
        errorOf(await run(world.port(timing).pushSha({ sha: world.first, branch: 'issue-7' })))
          .message,
      ).toBe('push-timeout');
      const loud: Exec = (input) =>
        input.args.includes('push')
          ? async () => Promise.resolve(ok({ code: 1, stdout: '', stderr: 'x'.repeat(10_000) }))
          : real(input);
      const failure = errorOf(
        await run(world.port(loud).pushSha({ sha: world.first, branch: 'issue-7' })),
      );
      expect(failure.message).toBe('push-failed');
      expect(failure.stderr).toHaveLength(4096);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGP-06] a local credential helper stops the push with git-config-refused before any push runs (invalid)',
    async () => {
      const world = build(lab);
      const helper = script(lab, 'helper');
      sh(lab, world.main, 'config', 'credential.helper', helper);
      const failure = errorOf(
        await run(world.port().pushSha({ sha: world.first, branch: 'issue-7' })),
      );
      expect(failure.message).toBe('git-config-refused: main-clone: credential.helper');
      expect(markersOf(lab)).toStrictEqual([]);
      expect(world.seen.filter((call) => call.args.includes('push'))).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );
  it(
    '[ZGP-07] main, master, the default branch of the tracker and a branch that is no issue branch are refused whatever origin/HEAD says, and the adopted branch is accepted (invalid)',
    async () => {
      const world = build(lab);
      sh(lab, world.main, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/other');
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      const open = gitPort({
        mainClone: world.main,
        exec: realExec(lab.env),
        env: lab.env,
        network: { kind: 'url', url: world.remote },
        defaultBranch: 'trunk',
      });
      for (const branch of ['main', 'master', 'trunk', 'feature/x', 'issue-7x', 'other']) {
        const failure = errorOf(await run(open.pushSha({ sha, branch })));
        expect(failure.message).toBe('push-input-invalid');
      }
      const adopted = await run(open.pushSha({ sha, branch: 'feature/x', adopted: 'feature/x' }));
      expect(adopted.kind).toBe('ok');
      const refused = errorOf(await run(open.pushSha({ sha, branch: 'main', adopted: 'main' })));
      expect(refused.message).toBe('push-input-invalid');
      const issue = await run(open.pushSha({ sha, branch: 'issue-12' }));
      expect(issue.kind).toBe('ok');
      expect(sh(lab, world.remote, 'rev-parse', 'refs/heads/main')).toBe(world.first);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGP-08] a tracking ref that cannot be written after a push that landed gives the fixed word push-tracking-failed and the remote holds the sha (exceptional)',
    async () => {
      const world = build(lab);
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      mkdirSync(path.join(world.main, '.git', 'refs', 'remotes', 'origin'), { recursive: true });
      writeFileSync(path.join(world.main, '.git', 'refs', 'remotes', 'origin', 'issue-9.lock'), '');
      const failure = errorOf(await run(world.port().pushSha({ sha, branch: 'issue-9' })));
      expect(failure.message).toBe('push-tracking-failed');
      expect(sh(lab, world.remote, 'rev-parse', 'refs/heads/issue-9')).toBe(sha);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGP-10] the legacy push checks the config, pushes by the pinned url, writes the tracking ref and runs no core.sshCommand of the model (invalid, valid)',
    async () => {
      const world = build(lab);
      const marker = script(lab, 'localssh', 'exit 1');
      sh(lab, world.main, 'remote', 'set-url', 'origin', 'ssh://git@example.invalid/x.git');
      sh(lab, world.main, 'config', 'core.sshCommand', marker);
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      const pushed = await run(world.port().push(world.main, 'HEAD:refs/heads/issue-1', {}));
      expect(pushed).toStrictEqual({ kind: 'ok', value: sha });
      expect(markersOf(lab)).toStrictEqual([]);
      expect(sh(lab, world.remote, 'rev-parse', 'refs/heads/issue-1')).toBe(sha);
      expect(sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/issue-1')).toBe(sha);
      sh(lab, world.main, 'config', 'credential.helper', 'x');
      const refused = errorOf(
        await run(world.port().push(world.main, 'HEAD:refs/heads/issue-2', {})),
      );
      expect(refused.message).toBe('git-config-refused: main-clone: credential.helper');
    },
    LAB_TEST_MS,
  );
});

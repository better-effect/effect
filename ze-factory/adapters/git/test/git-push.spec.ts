import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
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

describe('git push by sha: unit tests generated from this BDD description: Given a main clone, a bare remote and a sha that the gates passed, When the runner pushes the sha to a branch, Then the remote branch and the tracking ref hold the sha (ZGP-01), a moved remote answers remote-moved (ZGP-02), a refusing hook answers remote-refused (ZGP-03), a bad input answers push-input-invalid and starts no push (ZGP-04), a time limit answers push-timeout and a long stderr is cut (ZGP-05), and a local credential helper stops the push before it starts (ZGP-06), and a gate branch is pushed with no tracking ref (ZGP-14)', () => {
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
      expect(words.slice(-6)).toStrictEqual([
        'push',
        '--porcelain',
        '--no-recurse-submodules',
        '--no-follow-tags',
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
    '[ZGP-14] a gate branch, a test branch and a proof branch of the runner are pushed with no tracking ref, and a branch that only looks like one of them is refused (valid, invalid)',
    async () => {
      const world = build(lab);
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      const branch = 'zf-gates/green/issue-7';
      expect((await run(world.port().pushSha({ sha, branch }))).kind).toBe('ok');
      expect(sh(lab, world.remote, 'rev-parse', `refs/heads/${branch}`)).toBe(sha);
      expect(sh(lab, world.main, 'for-each-ref', 'refs/remotes/origin/zf-gates')).toBe('');
      sh(lab, world.main, 'update-ref', `refs/remotes/origin/${branch}`, sha);
      expect((await run(world.port().pushSha({ sha, branch }))).kind).toBe('ok');
      expect(sh(lab, world.main, 'for-each-ref', 'refs/remotes/origin/zf-gates')).toBe('');
      const tests = 'zf-tests/ze/worker/one/2/issue-7';
      expect((await run(world.port().pushSha({ sha, branch: tests }))).kind).toBe('ok');
      expect(sh(lab, world.remote, 'rev-parse', `refs/heads/${tests}`)).toBe(sha);
      expect(sh(lab, world.main, 'for-each-ref', 'refs/remotes/origin/zf-tests')).toBe('');
      const proof = 'zf-plan/issue-7/octo-w-1@20261201T100000Z';
      expect((await run(world.port().pushSha({ sha, branch: proof }))).kind).toBe('ok');
      expect(sh(lab, world.remote, 'rev-parse', `refs/heads/${proof}`)).toBe(sha);
      expect(sh(lab, world.main, 'for-each-ref', 'refs/remotes/origin/zf-plan')).toBe('');
      const refs = await run(world.port().remoteRefs('refs/heads/zf-plan/issue-7/*'));
      expect(refs).toMatchObject({ value: [`refs/heads/${proof}`] });
      expect((await run(world.port().fetch(proof))).kind).toBe('ok');
      const read = await run(world.port().revParse(`origin/${proof}`, world.main));
      expect(read).toMatchObject({ value: sha });
      const near = ['zf-tests/ze/worker/2/issue-7', 'zf-tests/ze/../one/2/issue-7'];
      for (const bad of [
        'zf-gates/issue-7',
        'zf-gates/blue/issue-7',
        `${branch}x`,
        `${tests}x`,
        'zf-plan/issue-7',
        `${proof}/x`,
        ...near,
      ]) {
        const failure = errorOf(await run(world.port().pushSha({ sha, branch: bad })));
        expect(failure.message).toBe('push-input-invalid');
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
    '[ZGP-11] a pre-receive hook that prints GH013 or GH001 gives push-content-refused, and any other refusal stays remote-refused (invalid)',
    async () => {
      const world = build(lab);
      const hook = path.join(world.remote, 'hooks', 'pre-receive');
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      for (const [line, word] of [
        [
          'remote: error: GH013: Repository rule violations found for refs/heads/issue-7.',
          'push-content-refused',
        ],
        [
          'remote: error: GH001: Large files detected. You may want to try Git Large File Storage',
          'push-content-refused',
        ],
        ['remote: error: GH006: Protected branch update failed', 'remote-refused'],
      ] as const) {
        writeFileSync(hook, `#!/bin/sh\necho '${line}' >&2\nexit 1\n`);
        chmodSync(hook, 0o755);
        const failure = errorOf(await run(world.port().pushSha({ sha, branch: 'issue-7' })));
        expect(failure.message).toBe(word);
        expect(failure.stderr).toContain(line.slice(8, 20));
      }
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGP-12] a tag on the pushed commit is not sent with the branch (valid)',
    async () => {
      const world = build(lab);
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      sh(lab, world.main, 'tag', '-a', '-m', 'release', 'v9', sha);
      const pushed = await run(world.port().pushSha({ sha, branch: 'issue-7' }));
      expect(pushed.kind).toBe('ok');
      expect(sh(lab, world.remote, 'rev-parse', 'refs/heads/issue-7')).toBe(sha);
      expect(sh(lab, world.remote, 'tag', '--list')).toBe('');
      sh(lab, world.main, 'config', 'push.followTags', 'true');
      const second = commit(lab, world.main, 'h.txt', 'three\n', 'third');
      sh(lab, world.main, 'tag', '-a', '-m', 'release', 'v10', second);
      await run(world.port().pushSha({ sha: second, branch: 'issue-8' }));
      expect(sh(lab, world.remote, 'tag', '--list')).toBe('');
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
    '[ZGP-13] a tracking ref that is locked at the first try and free at the second is written, and the push is not a failure (valid)',
    async () => {
      const world = build(lab);
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      const folder = path.join(world.main, '.git', 'refs', 'remotes', 'origin');
      mkdirSync(folder, { recursive: true });
      const lock = path.join(folder, 'issue-9.lock');
      writeFileSync(lock, '');
      const inner = realExec(lab.env, world.seen);
      const freeing: Exec = (input) =>
        op<{ errors: ExecError }>('free-the-lock')(async (ctx) => {
          const done = await ctx.use(inner(input));
          if (input.args.includes('update-ref')) rmSync(lock, { force: true });
          return done;
        });
      const pushed = await run(world.port(freeing).pushSha({ sha, branch: 'issue-9' }));
      expect(pushed).toStrictEqual({ kind: 'ok', value: undefined });
      expect(sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/issue-9')).toBe(sha);
      expect(world.seen.filter((call) => call.args.includes('update-ref'))).toHaveLength(2);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGP-10] the push by sha checks the config, pushes by the pinned url, writes the tracking ref and runs no core.sshCommand of the model (invalid, valid)',
    async () => {
      const world = build(lab);
      const marker = script(lab, 'localssh', 'exit 1');
      sh(lab, world.main, 'remote', 'set-url', 'origin', 'ssh://git@example.invalid/x.git');
      sh(lab, world.main, 'config', 'core.sshCommand', marker);
      const sha = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      const pushed = await run(world.port().pushSha({ sha, branch: 'issue-1' }));
      expect(pushed).toStrictEqual({ kind: 'ok', value: undefined });
      expect(markersOf(lab)).toStrictEqual([]);
      expect(sh(lab, world.remote, 'rev-parse', 'refs/heads/issue-1')).toBe(sha);
      expect(sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/issue-1')).toBe(sha);
      sh(lab, world.main, 'config', 'credential.helper', 'x');
      const refused = errorOf(await run(world.port().pushSha({ sha, branch: 'issue-2' })));
      expect(refused.message).toBe('git-config-refused: main-clone: credential.helper');
    },
    LAB_TEST_MS,
  );
});

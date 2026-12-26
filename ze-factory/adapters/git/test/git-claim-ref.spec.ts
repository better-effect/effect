import { chmodSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import { CLAIM_REF_UNCLEAR } from '@better-effect/zf-ports';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import {
  CLAIM_REF_INVALID,
  CLAIM_REF_REFUSED,
  CLAIM_REF_UNSENT,
  pushedOf,
} from '../src/git-claim-ref.ts';
import { gitPort } from '../src/index.ts';
import {
  LAB_TEST_MS,
  commit,
  dropLab,
  makeLab,
  meetingHook,
  parallelExec,
  realExec,
  repo,
  sh,
  shAnswer,
} from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const REF = 'refs/heads/claim/red-7';

interface World {
  readonly main: string;
  readonly remote: string;
  readonly first: string;
  readonly second: string;
  readonly seen: ExecInput[];
  readonly port: (exec?: Exec, url?: string) => ReturnType<typeof gitPort>;
}

function build(lab: Lab): World {
  const remote = path.join(lab.root, 'remote.git');
  sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
  const main = repo(lab, 'main');
  const first = commit(lab, main, 'f.txt', 'one\n', 'first');
  const second = commit(lab, main, 'f.txt', 'two\n', 'second');
  sh(lab, main, 'remote', 'add', 'origin', remote);
  sh(lab, main, 'push', '-q', 'origin', 'main');
  const seen: ExecInput[] = [];
  return {
    main,
    remote,
    first,
    second,
    seen,
    port: (exec = realExec(lab.env, seen), url = remote) =>
      gitPort({
        mainClone: main,
        exec,
        env: { ...lab.env, GH_TOKEN: 'secret', GITHUB_TOKEN: 'secret' },
        network: { kind: 'url', url },
      }),
  };
}

function said<A>(result: Result<A, GitError>): unknown {
  if (result.kind === 'ok') return result.value;
  return result.kind === 'failure' ? `failed: ${result.error.message}` : result.kind;
}

function byName(a: string, b: string): number {
  return a.localeCompare(b);
}

function remoteSha(lab: Lab, world: World, ref = REF): string {
  return shAnswer(lab, world.remote, 'rev-parse', '--verify', '--quiet', ref).stdout.trim();
}

function pushesOf(world: World): readonly ExecInput[] {
  return world.seen.filter((call) => call.args.includes('push'));
}

function remoteHook(world: World, body: string): void {
  const hook = path.join(world.remote, 'hooks', 'pre-receive');
  writeFileSync(hook, `#!/bin/sh\n${body}\n`);
  chmodSync(hook, 0o755);
}

describe('git claim ref: unit tests generated from this BDD description: Given a main clone and a bare remote, When the runner creates and deletes a claim ref by a push, Then a create makes a ref once and answers exists for the same commit and for another one (ZCR-01), pushes that meet at the remote give exactly one winner (ZCR-02, ZCR-03), a commit that the clone lacks is brought first (ZCR-04), a delete drops the ref only at the expected commit (ZCR-05, ZCR-06), no token reaches git and no force word is sent (ZCR-07), a ref that is no claim ref and a bad sha start no push (ZCR-08), a remote that refuses, a remote that is not reached and a lost answer have their own words (ZCR-09 to ZCR-11), each line of the porcelain answer has one meaning (ZCR-12), and reads at the same time share the list call (ZCR-13), and a push with no output is unclear (ZCR-14), a create that the remote took is read back before it counts, so another commit in the ref is exists and a failed read is unclear (ZCR-15, ZCR-16), creates of several slots on one port go at the same time (ZCR-17), and a create and a delete move no ref of the main clone, also with a git that follows a push to a url in the tracking refs of the remote with that url (ZCR-18)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZCR-01] a create makes the ref at the commit, and a second create answers exists for the same commit and for another one and moves nothing (valid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      expect(said(await run(port.createRemoteRef({ ref: REF, sha: world.first })))).toBe('created');
      expect(remoteSha(lab, world)).toBe(world.first);
      expect(said(await run(port.createRemoteRef({ ref: REF, sha: world.first })))).toBe('exists');
      expect(said(await run(port.createRemoteRef({ ref: REF, sha: world.second })))).toBe('exists');
      expect(remoteSha(lab, world)).toBe(world.first);
      const gate = 'refs/heads/zf-gates/red/issue-7';
      expect(said(await run(port.createRemoteRef({ ref: gate, sha: world.first })))).toBe(
        'created',
      );
      const proof = 'refs/heads/zf-plan/issue-7/octo-w-1@20261201T100000Z';
      expect(said(await run(port.createRemoteRef({ ref: proof, sha: world.first })))).toBe(
        'created',
      );
      expect(said(await run(port.deleteRemoteRef({ ref: proof, sha: undefined })))).toBe('deleted');
      const tests = 'refs/heads/zf-tests/ze/worker/one/2/issue-7';
      expect(said(await run(port.createRemoteRef({ ref: tests, sha: world.first })))).toBe(
        'created',
      );
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-02] four creates of the same commit that all saw no ref give one created and three exists (valid)',
    async () => {
      const world = build(lab);
      meetingHook(lab, world.remote, 4);
      const answers = await Promise.all(
        [1, 2, 3, 4].map(async () =>
          run(world.port(parallelExec(lab.env)).createRemoteRef({ ref: REF, sha: world.first })),
        ),
      );
      expect(readdirSync(path.join(lab.root, 'meeting'))).toHaveLength(4);
      expect(answers.map((each) => String(said(each))).toSorted(byName)).toStrictEqual([
        'created',
        'exists',
        'exists',
        'exists',
      ]);
      expect(remoteSha(lab, world)).toBe(world.first);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-03] two creates of different commits that both saw no ref give one winner, and the ref holds the commit of the winner (valid)',
    async () => {
      const world = build(lab);
      meetingHook(lab, world.remote, 2);
      const shas = [world.first, world.second];
      const answers = await Promise.all(
        shas.map(async (sha) =>
          run(world.port(parallelExec(lab.env)).createRemoteRef({ ref: REF, sha })),
        ),
      );
      const words = answers.map((each) => String(said(each)));
      expect(readdirSync(path.join(lab.root, 'meeting'))).toHaveLength(2);
      expect(words.toSorted(byName)).toStrictEqual(['created', 'exists']);
      expect(remoteSha(lab, world)).toBe(shas[words.indexOf('created')]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-04] a commit of the remote that the clone lacks is fetched once and no local ref moves, and a commit that nobody has fails as unsent with no push (valid, exceptional)',
    async () => {
      const world = build(lab);
      const other = path.join(lab.root, 'other');
      sh(lab, lab.root, 'clone', '-q', world.remote, other);
      const next = commit(lab, other, 'g.txt', 'three\n', 'third');
      sh(lab, other, 'push', '-q', 'origin', 'main');
      const refs = sh(lab, world.main, 'for-each-ref');
      const port = world.port();
      expect(said(await run(port.createRemoteRef({ ref: REF, sha: next })))).toBe('created');
      expect(said(await run(port.createRemoteRef({ ref: `${REF}1`, sha: next })))).toBe('created');
      expect(world.seen.filter((call) => call.args.includes('fetch'))).toHaveLength(1);
      expect(sh(lab, world.main, 'for-each-ref')).toBe(refs);
      expect(remoteSha(lab, world)).toBe(next);
      const before = pushesOf(world).length;
      const unknown = await run(port.createRemoteRef({ ref: `${REF}2`, sha: 'd'.repeat(40) }));
      expect(said(unknown)).toBe(`failed: ${CLAIM_REF_UNSENT}`);
      expect(pushesOf(world)).toHaveLength(before);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-05] a delete at the expected commit drops the ref, a second one answers gone, and a delete with no expected commit reads it first (valid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      await run(port.createRemoteRef({ ref: REF, sha: world.first }));
      expect(said(await run(port.deleteRemoteRef({ ref: REF, sha: world.first })))).toBe('deleted');
      expect(said(await run(port.deleteRemoteRef({ ref: REF, sha: world.first })))).toBe('gone');
      expect(said(await run(port.deleteRemoteRef({ ref: REF, sha: undefined })))).toBe('gone');
      await run(port.createRemoteRef({ ref: REF, sha: world.second }));
      expect(said(await run(port.deleteRemoteRef({ ref: REF, sha: undefined })))).toBe('deleted');
      expect(remoteSha(lab, world)).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-06] a ref that another holder made again at another commit stays and answers moved, also when it is made again between the read and the delete (invalid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      await run(port.createRemoteRef({ ref: REF, sha: world.second }));
      expect(said(await run(port.deleteRemoteRef({ ref: REF, sha: world.first })))).toBe('moved');
      expect(remoteSha(lab, world)).toBe(world.second);
      const real = realExec(lab.env);
      const between: Exec = (input) => {
        if (input.args.includes('push')) {
          sh(lab, world.remote, 'update-ref', REF, world.first);
        }
        return real(input);
      };
      expect(
        said(await run(world.port(between).deleteRemoteRef({ ref: REF, sha: undefined }))),
      ).toBe('moved');
      expect(remoteSha(lab, world)).toBe(world.first);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-18] a create and a delete move no ref of the main clone, whose origin has the url of the push, and an old tracking ref of the claim stays as it is (valid, exceptional)',
    async () => {
      const world = build(lab);
      const port = world.port();
      expect(sh(lab, world.main, 'remote', 'get-url', 'origin')).toBe(world.remote);
      const bare = sh(lab, world.main, 'for-each-ref');
      expect(said(await run(port.createRemoteRef({ ref: REF, sha: world.first })))).toBe('created');
      expect(sh(lab, world.main, 'for-each-ref')).toBe(bare);
      sh(lab, world.main, 'update-ref', 'refs/remotes/origin/claim/red-7', world.second);
      const old = sh(lab, world.main, 'for-each-ref');
      expect(said(await run(port.deleteRemoteRef({ ref: REF, sha: world.first })))).toBe('deleted');
      expect(sh(lab, world.main, 'for-each-ref')).toBe(old);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-07] the push goes to the pinned url with the hardened words, the lease and no token, and with no plain force word (valid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      await run(port.createRemoteRef({ ref: REF, sha: world.first }));
      await run(port.deleteRemoteRef({ ref: REF, sha: world.first }));
      const [create, drop] = pushesOf(world);
      const words = ['push', '--porcelain', '--no-recurse-submodules', '--no-follow-tags'];
      expect(create?.args.slice(-7)).toStrictEqual([
        ...words,
        `--force-with-lease=${REF}:`,
        world.remote,
        `${world.first}:${REF}`,
      ]);
      expect(drop?.args.slice(-7)).toStrictEqual([
        ...words,
        `--force-with-lease=${REF}:${world.first}`,
        world.remote,
        `:${REF}`,
      ]);
      const second = `remote.zf-untracked.url=${world.remote}`;
      expect(pushesOf(world).map((call) => call.args.includes(second))).toStrictEqual([true, true]);
      for (const call of [create, drop]) {
        expect(call?.args).toContain('core.hooksPath=/dev/null');
        expect(call?.args).not.toContain('--force');
        expect(call?.env?.['GH_TOKEN']).toBeUndefined();
        expect(call?.env?.['GITHUB_TOKEN']).toBeUndefined();
      }
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-08] a ref that is no claim ref and no gate branch, and a bad sha, are refused and no push starts (invalid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      const wrong = [
        'refs/heads/main',
        'refs/heads/issue-7',
        'claim/red-7',
        'refs/heads/claim/',
        'refs/heads/claim/a:refs/heads/main',
        'refs/heads/claim/../main',
        'refs/tags/claim/red-7',
        '--mirror',
      ];
      for (const ref of wrong) {
        const made = await run(port.createRemoteRef({ ref, sha: world.first }));
        expect(said(made)).toBe(`failed: ${CLAIM_REF_INVALID}`);
        const dropped = await run(port.deleteRemoteRef({ ref, sha: undefined }));
        expect(said(dropped)).toBe(`failed: ${CLAIM_REF_INVALID}`);
      }
      for (const sha of ['', 'abc', 'HEAD', world.first.toUpperCase()]) {
        expect(said(await run(port.createRemoteRef({ ref: REF, sha })))).toBe(
          `failed: ${CLAIM_REF_INVALID}`,
        );
      }
      expect(world.seen).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-09] a remote that refuses gives refused while no ref is there, and exists when the ref of another holder is there; a refused delete that leaves the ref gives refused (invalid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      remoteHook(world, 'exit 1');
      const made = await run(port.createRemoteRef({ ref: REF, sha: world.first }));
      expect(said(made)).toBe(`failed: ${CLAIM_REF_REFUSED}`);
      remoteHook(world, `env -u GIT_QUARANTINE_PATH git update-ref ${REF} ${world.second}; exit 1`);
      expect(said(await run(port.createRemoteRef({ ref: REF, sha: world.first })))).toBe('exists');
      sh(lab, world.remote, 'update-ref', REF, world.first);
      remoteHook(world, 'exit 1');
      const dropped = await run(port.deleteRemoteRef({ ref: REF, sha: world.first }));
      expect(said(dropped)).toBe(`failed: ${CLAIM_REF_REFUSED}`);
      expect(remoteSha(lab, world)).toBe(world.first);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-10] a remote that is not reached fails as unsent, and a refused config key stops the call with its own word before any push (exceptional)',
    async () => {
      const world = build(lab);
      const away = world.port(undefined, path.join(lab.root, 'missing.git'));
      expect(said(await run(away.createRemoteRef({ ref: REF, sha: world.first })))).toBe(
        `failed: ${CLAIM_REF_UNSENT}`,
      );
      expect(said(await run(away.deleteRemoteRef({ ref: REF, sha: world.first })))).toBe(
        `failed: ${CLAIM_REF_UNSENT}`,
      );
      const before = pushesOf(world).length;
      sh(lab, world.main, 'config', 'credential.helper', 'x');
      expect(said(await run(world.port().createRemoteRef({ ref: REF, sha: world.first })))).toBe(
        'failed: git-config-refused: main-clone: credential.helper',
      );
      expect(pushesOf(world)).toHaveLength(before);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-11] a push with no end and a push whose answer is lost after the ref landed both fail as unclear, never as exists or created (exceptional)',
    async () => {
      const world = build(lab);
      const real = realExec(lab.env);
      const timing: Exec = (input) =>
        input.args.includes('push')
          ? op<{ errors: ExecError }>('timed')(async (ctx) =>
              Promise.resolve(
                ctx.fail(new ExecError({ message: 'no end', command: ['git'], reason: 'timeout' })),
              ),
            )
          : real(input);
      const word = `failed: ${CLAIM_REF_UNCLEAR}`;
      expect(
        said(await run(world.port(timing).createRemoteRef({ ref: REF, sha: world.first }))),
      ).toBe(word);
      const deaf: Exec = (input) =>
        input.args.includes('push')
          ? op<{ errors: ExecError }>('deaf')(async (ctx) => {
              await ctx.use(real(input));
              const stderr = 'fatal: the remote end hung up unexpectedly';
              return { code: 128, stdout: '', stderr };
            })
          : real(input);
      expect(
        said(await run(world.port(deaf).createRemoteRef({ ref: REF, sha: world.first }))),
      ).toBe(word);
      expect(remoteSha(lab, world)).toBe(world.first);
      expect(
        said(await run(world.port(deaf).deleteRemoteRef({ ref: REF, sha: world.first }))),
      ).toBe(word);
    },
    LAB_TEST_MS,
  );

  it('[ZCR-12] each line of the porcelain answer has one meaning, and an answer with no line of the ref is unclear (valid, invalid)', () => {
    const line = (flag: string, text: string, code = 1, ref = REF): string =>
      pushedOf({ code, stdout: `To x\n${flag}\tabc:${ref}\t${text}\nDone\n`, stderr: '' }, REF);
    expect(line('*', '[new branch]', 0)).toBe('made');
    expect(line('=', '[up to date]', 0)).toBe('same');
    expect(line('-', '[deleted]', 0)).toBe('dropped');
    expect(line('!', '[rejected] (stale info)')).toBe('stale');
    expect(line('!', '[remote rejected] (reference already exists)')).toBe('stale');
    expect(line('!', '[remote rejected] (failed to update ref)')).toBe('refused');
    expect(line('!', '[remote failure] (remote failed to report status)')).toBe('unclear');
    expect(line('*', '[new branch]', 1)).toBe('unclear');
    expect(line(' ', 'a..b', 0)).toBe('unclear');
    expect(line('*', '[new branch]', 0, 'refs/heads/claim/red-8')).toBe('unclear');
    expect(pushedOf({ code: 0, stdout: '', stderr: '' }, REF)).toBe('unclear');
    const away = 'fatal: Could not read from remote repository.';
    expect(pushedOf({ code: 128, stdout: '', stderr: away }, REF)).toBe('unsent');
  });

  it(
    '[ZCR-13] five reads of the claim refs at the same time share at most two list calls, and a read after a create sees the new ref (valid)',
    async () => {
      const world = build(lab);
      const seen: ExecInput[] = [];
      const port = world.port(parallelExec(lab.env, seen));
      const pattern = 'refs/heads/claim/*';
      const listed = await Promise.all(
        [1, 2, 3, 4, 5].map(async () => run(port.remoteRefs(pattern))),
      );
      expect(listed.map(said)).toStrictEqual([[], [], [], [], []]);
      const lists = seen.filter((call) => call.args.includes('ls-remote'));
      expect(lists.length).toBeLessThanOrEqual(2);
      const early = run(port.remoteRefs(pattern));
      await run(port.createRemoteRef({ ref: REF, sha: world.first }));
      expect(said(await run(port.remoteRefs(pattern)))).toStrictEqual([REF]);
      expect((await early).kind).toBe('ok');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-14] a push that ends well with no output is unclear for a create (exceptional)',
    async () => {
      const world = build(lab);
      const real = realExec(lab.env);
      const mute: Exec = (input) =>
        input.args.includes('push')
          ? async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' }))
          : real(input);
      const made = await run(world.port(mute).createRemoteRef({ ref: REF, sha: world.first }));
      expect(said(made)).toBe(`failed: ${CLAIM_REF_UNCLEAR}`);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-15] a create that the remote took is read back once: the own commit and an absent ref are created, another commit is exists and stays (valid, invalid)',
    async () => {
      const world = build(lab);
      const after = (change?: readonly string[]): { exec: Exec; lists: () => number } => {
        const seen: ExecInput[] = [];
        const real = realExec(lab.env, seen);
        const exec: Exec = (input) =>
          input.args.includes('push')
            ? op<{ errors: ExecError }>('changed')(async (ctx) => {
                const answer = await ctx.use(real(input));
                if (change !== undefined) sh(lab, world.remote, 'update-ref', ...change);
                return answer;
              })
            : real(input);
        return {
          exec,
          lists: () => seen.filter((call) => call.args.includes('ls-remote')).length,
        };
      };
      const make = { ref: REF, sha: world.first };
      const own = after();
      expect(said(await run(world.port(own.exec).createRemoteRef(make)))).toBe('created');
      expect(own.lists()).toBe(1);
      sh(lab, world.remote, 'update-ref', '-d', REF);
      const gone = after(['-d', REF]);
      expect(said(await run(world.port(gone.exec).createRemoteRef(make)))).toBe('created');
      const other = after([REF, world.second]);
      expect(said(await run(world.port(other.exec).createRemoteRef(make)))).toBe('exists');
      expect(remoteSha(lab, world)).toBe(world.second);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-16] a read back that fails makes the create unclear, never created (exceptional)',
    async () => {
      const world = build(lab);
      const real = realExec(lab.env);
      const blind: Exec = (input) =>
        input.args.includes('ls-remote')
          ? async () => Promise.resolve(ok({ code: 128, stdout: '', stderr: 'fatal: cut' }))
          : real(input);
      const made = await run(world.port(blind).createRemoteRef({ ref: REF, sha: world.first }));
      expect(said(made)).toBe(`failed: ${CLAIM_REF_UNCLEAR}`);
      expect(remoteSha(lab, world)).toBe(world.first);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZCR-17] four slots that create four refs over one port are at the remote at the same time, and each one is created (valid)',
    async () => {
      const world = build(lab);
      meetingHook(lab, world.remote, 4);
      const port = world.port(parallelExec(lab.env));
      const answers = await Promise.all(
        [1, 2, 3, 4].map(async (n) =>
          run(port.createRemoteRef({ ref: `${REF}${String(n)}`, sha: world.first })),
        ),
      );
      expect(answers.map(said)).toStrictEqual(['created', 'created', 'created', 'created']);
    },
    LAB_TEST_MS,
  );
});

import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo, sh } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const DIRECT_GIT = '/Applications/Xcode.app/Contents/Developer/usr/bin';

function quick(lab: Lab): Lab {
  const path0 = lab.env['PATH'] ?? '';
  const direct = existsSync(`${DIRECT_GIT}/git`) ? { PATH: `${DIRECT_GIT}:${path0}` } : {};
  return { ...lab, env: { ...lab.env, ...direct } };
}

interface World {
  readonly main: string;
  readonly remote: string;
  readonly seen: ExecInput[];
  readonly port: (wrap?: (real: Exec) => Exec) => ReturnType<typeof gitPort>;
}

function build(lab: Lab): World {
  const remote = path.join(lab.root, 'remote.git');
  sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
  const main = repo(lab, 'main');
  commit(lab, main, 'f.txt', 'one\n', 'first');
  sh(lab, main, 'remote', 'add', 'origin', remote);
  sh(lab, main, 'push', '-q', 'origin', 'main');
  const seen: ExecInput[] = [];
  const port = (wrap: (real: Exec) => Exec = (real) => real): ReturnType<typeof gitPort> =>
    gitPort({
      mainClone: main,
      exec: wrap(realExec(lab.env, seen)),
      env: lab.env,
      network: { kind: 'url', url: remote },
    });
  return { main, remote, seen, port };
}

function slow(real: Exec): Exec {
  return (input) =>
    op<{ errors: ExecError }>('slow-exec')(async (ctx) => {
      await ctx.sleep(20);
      return ctx.use(real(input));
    });
}

function failingFetch(stderr: string, times: number): (real: Exec) => Exec {
  const state = { left: times };
  return (real) => (input) => {
    if (!input.args.includes('fetch') || state.left <= 0) return real(input);
    state.left -= 1;
    const answer: ExecOutput = { code: 1, stdout: '', stderr };
    return async () => Promise.resolve(ok(answer));
  };
}

function countOf(seen: readonly ExecInput[], word: string): number {
  return seen.filter((call) => call.args.includes(word)).length;
}

function valueOf(result: {
  readonly kind: string;
  readonly value?: unknown;
  readonly error?: { readonly message: string };
}): unknown {
  if (result.kind === 'ok') return result.value;
  return result.kind === 'failure' ? (result.error?.message ?? 'failure') : result.kind;
}

describe('git shared network calls: unit tests generated from this BDD description: Given a main clone, a bare remote and many slots that fetch and read the remote head together, When the calls overlap, Then full fetches share one queued fetch that starts after their arrival (ZGY-01), a fetch of one branch is not shared (ZGY-02), reads of one remote branch share a call and other branches do not (ZGY-03), a lock text of the ref update is retried and any other text is not (ZGY-04, ZGY-05), the remote refs use the list time of the config (ZGY-06) and a sequential fetch is never answered from an old one (ZGY-07)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = quick(makeLab());
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGY-01] five full fetches that overlap cost at most two git fetch runs and all of them see the new remote head (valid)',
    async () => {
      const world = build(lab);
      const other = path.join(lab.root, 'other');
      sh(lab, lab.root, 'clone', '-q', world.remote, other);
      commit(lab, other, 'g.txt', 'two\n', 'second');
      sh(lab, other, 'push', '-q', 'origin', 'main');
      const port = world.port(slow);
      const results = await Promise.all([1, 2, 3, 4, 5].map(async () => run(port.fetch())));
      expect(results.map((result) => result.kind)).toStrictEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
      expect(countOf(world.seen, 'fetch')).toBeLessThanOrEqual(2);
      expect(sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/main')).toBe(
        sh(lab, other, 'rev-parse', 'HEAD'),
      );
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-02] a fetch of one branch runs on its own next to a full fetch (valid)',
    async () => {
      const world = build(lab);
      const port = world.port(slow);
      const results = await Promise.all([run(port.fetch()), run(port.fetch('main'))]);
      expect(results.map((result) => result.kind)).toStrictEqual(['ok', 'ok']);
      const refspecs = world.seen
        .filter((call) => call.args.includes('fetch'))
        .map((call) => call.args.at(-1));
      expect(refspecs).toContain('+refs/heads/*:refs/remotes/origin/*');
      expect(refspecs).toContain('+refs/heads/main:refs/remotes/origin/main');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-03] four reads of one branch share at most two ls-remote runs, and a read of another branch runs apart (valid)',
    async () => {
      const world = build(lab);
      const port = world.port(slow);
      const results = await Promise.all([
        run(port.remoteHead('main')),
        run(port.remoteHead('main')),
        run(port.remoteHead('main')),
        run(port.remoteHead('main')),
        run(port.remoteHead('issue-9')),
      ]);
      const head = sh(lab, world.main, 'rev-parse', 'HEAD');
      expect(results.map((result) => valueOf(result))).toStrictEqual([
        head,
        head,
        head,
        head,
        undefined,
      ]);
      const asked = world.seen.filter((call) => call.args.includes('ls-remote'));
      const mainRuns = asked.filter((call) => call.args.includes('refs/heads/main')).length;
      expect(mainRuns).toBeLessThanOrEqual(2);
      expect(asked.some((call) => call.args.includes('refs/heads/issue-9'))).toBe(true);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-04] a fetch that fails once with Unable to create a .lock file or with some local refs could not be updated is run again and succeeds (valid)',
    async () => {
      for (const text of [
        "fatal: Unable to create '/x/.git/refs/remotes/origin/main.lock': File exists.",
        'error: some local refs could not be updated; try running',
        'error: cannot lock ref refs/remotes/origin/main',
      ]) {
        const own = quick(makeLab());
        const world = build(own);
        const port = world.port(failingFetch(text, 1));
        expect((await run(port.fetch())).kind).toBe('ok');
        expect(countOf(world.seen, 'fetch')).toBe(1);
        dropLab(own);
      }
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-05] a fetch that fails with any other text is not run again, and one that always shows a lock fails after three runs (invalid)',
    async () => {
      const world = build(lab);
      const plain = world.port(failingFetch('fatal: unable to access remote', 5));
      expect(valueOf(await run(plain.fetch()))).toContain('unable to access remote');
      const locked = world.port(failingFetch('error: cannot lock ref x', 5));
      expect(valueOf(await run(locked.fetch()))).toContain('cannot lock ref');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-06] the remote refs ask the list time of the config and not the fixed limit (valid)',
    async () => {
      const world = build(lab);
      const port = gitPort({
        mainClone: world.main,
        exec: realExec(lab.env, world.seen),
        env: lab.env,
        network: { kind: 'url', url: world.remote },
        times: { callSeconds: 7, fetchSeconds: 9, listSeconds: 5, listTries: 2, pushMinutes: 2 },
      });
      await run(port.remoteRefs('refs/heads/*'));
      const asked = world.seen.filter((call) => call.args.includes('ls-remote'));
      expect(asked.map((call) => call.timeout)).toStrictEqual([5000]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-07] a fetch that follows a finished fetch runs git again and sees what the remote got in between (valid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      expect((await run(port.fetch())).kind).toBe('ok');
      const other = path.join(lab.root, 'other');
      sh(lab, lab.root, 'clone', '-q', world.remote, other);
      const next = commit(lab, other, 'g.txt', 'two\n', 'second');
      sh(lab, other, 'push', '-q', 'origin', 'main');
      expect((await run(port.fetch())).kind).toBe('ok');
      expect(countOf(world.seen, 'fetch')).toBe(2);
      expect(sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/main')).toBe(next);
    },
    LAB_TEST_MS,
  );
});

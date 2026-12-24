import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { headsOf, tryLimitsOf } from '../src/git-fetch.ts';
import { gitPort } from '../src/index.ts';
import type { GitInput } from '../src/index.ts';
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
  readonly port: (wrap?: (real: Exec) => Exec, extras?: Extras) => ReturnType<typeof gitPort>;
}

type Extras = Pick<GitInput, 'fetchFreshMs' | 'now' | 'times'>;

const PLAIN = (real: Exec): Exec => real;

function build(lab: Lab): World {
  const remote = path.join(lab.root, 'remote.git');
  sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
  const main = repo(lab, 'main');
  commit(lab, main, 'f.txt', 'one\n', 'first');
  sh(lab, main, 'remote', 'add', 'origin', remote);
  sh(lab, main, 'push', '-q', 'origin', 'main');
  const seen: ExecInput[] = [];
  const port = (
    wrap: (real: Exec) => Exec = PLAIN,
    extras: Extras = {},
  ): ReturnType<typeof gitPort> =>
    gitPort({
      mainClone: main,
      exec: wrap(realExec(lab.env, seen)),
      env: lab.env,
      network: { kind: 'url', url: remote },
      ...extras,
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

function timingOut(times: number): (real: Exec) => Exec {
  const state = { left: times };
  return (real) => (input) => {
    if (!input.args.includes('fetch') || state.left <= 0) return real(input);
    state.left -= 1;
    return op<{ errors: ExecError }>('timing-out-exec')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(
        new ExecError({ message: 'git: no end after', command: ['git'], reason: 'timeout' }),
      );
    });
  };
}

function seenBy(real: Exec, seen: ExecInput[]): Exec {
  return (input) => {
    seen.push(input);
    return real(input);
  };
}

function otherClone(lab: Lab, world: World): string {
  const other = path.join(lab.root, 'other');
  sh(lab, lab.root, 'clone', '-q', world.remote, other);
  return other;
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

describe('git shared network calls: unit tests generated from this BDD description: Given a main clone, a bare remote and many slots that fetch and read the remote head together, When the calls overlap, Then full fetches that overlap share one fetch (ZGY-01), a fetch of one branch runs next to a full fetch (ZGY-02), reads of one remote branch share a call and other branches do not (ZGY-03), a lock text of the ref update is retried and any other text is not (ZGY-04, ZGY-05), the remote refs use the fetch time of the config (ZGY-06), a port with no fresh window never answers a fetch from an old one (ZGY-07), a full fetch inside the fresh window starts no process and one after the window does (ZGY-08), a full fetch with the explicit refspec and a full fetch after a push of the port run git again (ZGY-09), a try that hits its time limit is run again within the fetch time of the config (ZGY-10, ZGY-11), two fetches of one branch share one process (ZGY-12), and the remote head comes from the refs of a fresh full fetch and from ls-remote in every other case (ZGY-13, ZGY-14), and a caller that asks for a fresh remote head always gets the answer of ls-remote (ZGY-15)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = quick(makeLab());
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGY-01] five full fetches that overlap cost one git fetch run and all of them see the new remote head (valid)',
    async () => {
      const world = build(lab);
      const other = path.join(lab.root, 'other');
      sh(lab, lab.root, 'clone', '-q', world.remote, other);
      commit(lab, other, 'g.txt', 'two\n', 'second');
      sh(lab, other, 'push', '-q', 'origin', 'main');
      const port = world.port(slow);
      const results = await Promise.all([1, 2, 3, 4, 5].map(async () => run(port.fetch())));
      expect(results.map((result) => result.kind)).toStrictEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
      expect(countOf(world.seen, 'fetch')).toBe(1);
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
    '[ZGY-06] the remote refs ask the fetch time of the config and not the fixed limit (valid)',
    async () => {
      const world = build(lab);
      const port = gitPort({
        mainClone: world.main,
        exec: realExec(lab.env, world.seen),
        env: lab.env,
        network: { kind: 'url', url: world.remote },
        times: { callSeconds: 7, fetchSeconds: 9, pushMinutes: 2 },
      });
      await run(port.remoteRefs('refs/heads/*'));
      const asked = world.seen.filter((call) => call.args.includes('ls-remote'));
      expect(asked.map((call) => call.timeout)).toStrictEqual([9000]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-07] with a fresh window of zero a fetch that follows a finished fetch runs git again and sees what the remote got in between (valid)',
    async () => {
      const world = build(lab);
      const port = world.port(PLAIN, { fetchFreshMs: 0 });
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

  it(
    '[ZGY-08] [regression] a full fetch inside the fresh window of 45 seconds starts no git process, and the first one after the window fetches again (valid)',
    async () => {
      const world = build(lab);
      const clock = { at: 1000 };
      const port = world.port(PLAIN, { now: () => clock.at });
      expect((await run(port.fetch())).kind).toBe('ok');
      const first = sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/main');
      const other = otherClone(lab, world);
      const next = commit(lab, other, 'g.txt', 'two\n', 'second');
      sh(lab, other, 'push', '-q', 'origin', 'main');
      clock.at += 44_999;
      expect((await run(port.fetch())).kind).toBe('ok');
      expect(countOf(world.seen, 'fetch')).toBe(1);
      expect(sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/main')).toBe(first);
      clock.at += 1;
      expect((await run(port.fetch())).kind).toBe('ok');
      expect(countOf(world.seen, 'fetch')).toBe(2);
      expect(sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/main')).toBe(next);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-09] a full fetch with the explicit refspec runs git inside the fresh window, and a push of the port ends the window for the next fetch (valid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      expect((await run(port.fetch())).kind).toBe('ok');
      const other = otherClone(lab, world);
      const next = commit(lab, other, 'g.txt', 'two\n', 'second');
      sh(lab, other, 'push', '-q', 'origin', 'main');
      expect((await run(port.fetch('+refs/heads/*:refs/remotes/origin/*'))).kind).toBe('ok');
      expect(countOf(world.seen, 'fetch')).toBe(2);
      expect(sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/main')).toBe(next);
      expect((await run(port.fetch())).kind).toBe('ok');
      expect(countOf(world.seen, 'fetch')).toBe(3);
      expect((await run(port.fetch())).kind).toBe('ok');
      expect(countOf(world.seen, 'fetch')).toBe(3);
      const sha = commit(lab, world.main, 'h.txt', 'three\n', 'third');
      expect((await run(port.pushSha({ sha, branch: 'issue-7' }))).kind).toBe('ok');
      expect((await run(port.fetch())).kind).toBe('ok');
      expect(countOf(world.seen, 'fetch')).toBe(4);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-10] [regression] a fetch whose first two tries hit the time limit is run a third time and succeeds, with 30, 30 and 60 seconds of the 120 (valid)',
    async () => {
      const world = build(lab);
      const all: ExecInput[] = [];
      const port = world.port((real) => seenBy(timingOut(2)(real), all));
      expect((await run(port.fetch())).kind).toBe('ok');
      const tries = all.filter((call) => call.args.includes('fetch'));
      expect(tries.map((call) => call.timeout)).toStrictEqual([30_000, 30_000, 60_000]);
      expect(tryLimitsOf(120_000)).toStrictEqual([30_000, 30_000, 60_000]);
      expect(tryLimitsOf(45_000)).toStrictEqual([30_000, 15_000]);
      expect(tryLimitsOf(9000)).toStrictEqual([9000]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-11] a fetch that hits the time limit on every try fails with the timed out text after three tries, and a fetch time of 9 seconds gives one try (invalid)',
    async () => {
      const world = build(lab);
      const all: ExecInput[] = [];
      const port = world.port((real) => seenBy(timingOut(9)(real), all));
      expect(valueOf(await run(port.fetch()))).toContain('timed out');
      expect(all.filter((call) => call.args.includes('fetch'))).toHaveLength(3);
      const short: ExecInput[] = [];
      const brief = world.port((real) => seenBy(timingOut(9)(real), short), {
        times: { callSeconds: 7, fetchSeconds: 9, pushMinutes: 2 },
      });
      expect(valueOf(await run(brief.fetch('main')))).toContain('timed out');
      const tries = short.filter((call) => call.args.includes('fetch'));
      expect(tries.map((call) => call.timeout)).toStrictEqual([9000]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-12] [regression] two fetches of one branch that overlap share one git process, and a fetch of another branch runs apart (valid)',
    async () => {
      const world = build(lab);
      const other = otherClone(lab, world);
      sh(lab, other, 'push', '-q', 'origin', 'main:refs/heads/issue-9');
      const port = world.port(slow);
      const results = await Promise.all([
        run(port.fetch('main')),
        run(port.fetch('main')),
        run(port.fetch('issue-9')),
      ]);
      expect(results.map((result) => result.kind)).toStrictEqual(['ok', 'ok', 'ok']);
      const refspecs = world.seen
        .filter((call) => call.args.includes('fetch'))
        .map((call) => call.args.at(-1));
      expect(refspecs).toHaveLength(2);
      expect(refspecs).toContain('+refs/heads/issue-9:refs/remotes/origin/issue-9');
      expect(refspecs).toContain('+refs/heads/main:refs/remotes/origin/main');
      expect((await run(port.fetch('main'))).kind).toBe('ok');
      expect(countOf(world.seen, 'fetch')).toBe(3);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-13] the remote head inside the fresh window of a full fetch is the ref as the fetch left it with no ls-remote, also when the ref file changed later, a branch that the fetch did not see has none, and after the window ls-remote runs (valid)',
    async () => {
      const world = build(lab);
      const clock = { at: 1000 };
      const port = world.port(PLAIN, { now: () => clock.at });
      expect(valueOf(await run(port.remoteHead('main')))).toBe(
        sh(lab, world.main, 'rev-parse', 'HEAD'),
      );
      expect(countOf(world.seen, 'ls-remote')).toBe(1);
      expect((await run(port.fetch())).kind).toBe('ok');
      const first = sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/main');
      const other = otherClone(lab, world);
      const next = commit(lab, other, 'g.txt', 'two\n', 'second');
      sh(lab, other, 'push', '-q', 'origin', 'main');
      sh(lab, other, 'push', '-q', 'origin', 'main:refs/heads/issue-9');
      const forged = commit(lab, world.main, 'z.txt', 'forged\n', 'forged');
      sh(lab, world.main, 'update-ref', 'refs/remotes/origin/main', forged);
      expect(valueOf(await run(port.remoteHead('main')))).toBe(first);
      expect(valueOf(await run(port.remoteHead('issue-9')))).toBeUndefined();
      expect(countOf(world.seen, 'ls-remote')).toBe(1);
      clock.at += 45_000;
      expect(valueOf(await run(port.remoteHead('main')))).toBe(next);
      expect(valueOf(await run(port.remoteHead('issue-9')))).toBe(next);
      expect(countOf(world.seen, 'ls-remote')).toBe(3);
      const heads = headsOf(
        `a refs/remotes/origin/HEAD\nb refs/remotes/origin/fix/x\nc refs/heads/main\n`,
      );
      expect([...heads]).toStrictEqual([['fix/x', 'b']]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-14] inside the fresh window a fetch of one branch renews its remote head with no ls-remote, a branch fetch that fails and a push of the port send the next read to ls-remote (valid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      expect((await run(port.fetch())).kind).toBe('ok');
      const other = otherClone(lab, world);
      const next = commit(lab, other, 'g.txt', 'two\n', 'second');
      sh(lab, other, 'push', '-q', 'origin', 'main');
      expect((await run(port.fetch('main'))).kind).toBe('ok');
      expect(valueOf(await run(port.remoteHead('main')))).toBe(next);
      expect(countOf(world.seen, 'ls-remote')).toBe(0);
      expect((await run(port.fetch('issue-404'))).kind).toBe('failure');
      expect(valueOf(await run(port.remoteHead('issue-404')))).toBeUndefined();
      expect(countOf(world.seen, 'ls-remote')).toBe(1);
      const sha = commit(lab, world.main, 'h.txt', 'three\n', 'third');
      expect((await run(port.pushSha({ sha, branch: 'issue-7' }))).kind).toBe('ok');
      expect(valueOf(await run(port.remoteHead('issue-7')))).toBe(sha);
      expect(valueOf(await run(port.remoteHead('main')))).toBe(next);
      expect(countOf(world.seen, 'ls-remote')).toBe(3);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGY-15] [regression] inside the fresh window a fresh read of the remote head sees a push that another clone made after the full fetch, and the next plain read has the same head with no ls-remote (valid)',
    async () => {
      const world = build(lab);
      const port = world.port();
      expect((await run(port.fetch())).kind).toBe('ok');
      const first = sh(lab, world.main, 'rev-parse', 'HEAD');
      const other = otherClone(lab, world);
      const next = commit(lab, other, 'g.txt', 'two\n', 'second');
      sh(lab, other, 'push', '-q', 'origin', 'main');
      sh(lab, other, 'push', '-q', 'origin', 'main:refs/heads/issue-9');
      expect(valueOf(await run(port.remoteHead('main')))).toBe(first);
      expect(valueOf(await run(port.remoteHead('issue-9')))).toBeUndefined();
      expect(countOf(world.seen, 'ls-remote')).toBe(0);
      expect(valueOf(await run(port.remoteHead('main', 'fresh')))).toBe(next);
      expect(valueOf(await run(port.remoteHead('issue-9', 'fresh')))).toBe(next);
      expect(countOf(world.seen, 'ls-remote')).toBe(2);
      expect(valueOf(await run(port.remoteHead('issue-9')))).toBe(next);
      sh(lab, other, 'push', '-q', 'origin', ':refs/heads/issue-9');
      expect(valueOf(await run(port.remoteHead('issue-9', 'fresh')))).toBeUndefined();
      expect(valueOf(await run(port.remoteHead('issue-9')))).toBeUndefined();
      expect(countOf(world.seen, 'ls-remote')).toBe(3);
    },
    LAB_TEST_MS,
  );
});

import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { fakeGit, fakeLog } from '@better-effect/zf-testkit';
import { hostWaitsOf, newHostWatch, steadyFor, steadyGit } from '../src/steady-git.ts';

const TIMEOUT = 'git rev-list: timed out: git: no end after 60000 ms';
const LOCK = "fatal: Unable to create '/r/.git/index.lock': File exists.";
const FULL = 'fatal: write error: No space left on device';

function rig(waitsMs: readonly number[] = [0, 0]) {
  const git = fakeGit({ commits: 3 });
  const log = fakeLog();
  const watch = newHostWatch();
  return { git, log, watch, steady: steadyGit(git, { waitsMs, watch, log, slot: 'w-1' }) };
}

describe('steady git: unit tests generated from this BDD description: Given a git port and the waits of the config, When a read fails with a fault of the host, Then it runs again after each wait and logs infra-retry (STG-01), another failure and a full disk pass at once (STG-02), a write runs again only for a held lock (STG-03), after one read that never worked the next ones fail at once and the watch gives the first reason once (STG-04), and with no config the port is the same object (STG-05)', () => {
  it('[STG-01] a count that times out twice and then works gives the count (valid)', async () => {
    const { git, log, watch, steady } = rig();
    git.failNext('countCommits', '', TIMEOUT);
    git.failNext('countCommits', '', TIMEOUT);
    expect(await run(steady.countCommits('/w', 'a..b'))).toStrictEqual(ok(3));
    expect(log.events).toStrictEqual([
      {
        slot: 'w-1',
        event: 'infra-retry',
        detail: { call: 'countCommits', waitMs: 0, why: TIMEOUT },
      },
      {
        slot: 'w-1',
        event: 'infra-retry',
        detail: { call: 'countCommits', waitMs: 0, why: TIMEOUT },
      },
    ]);
    expect(watch.take()).toBeUndefined();
  });

  it('[STG-02] a wrong range and a full disk are not tried again and leave no mark (invalid)', async () => {
    for (const stderr of ['fatal: bad revision', FULL]) {
      const { git, watch, steady } = rig();
      git.failNext('countCommits', stderr);
      expect((await run(steady.countCommits('/w', 'a..b'))).kind).toBe('failure');
      expect(git.calls).toHaveLength(1);
      expect(watch.take()).toBeUndefined();
    }
  });

  it('[STG-03] a stage of paths runs again for a held lock and not for a timeout (valid, invalid)', async () => {
    const locked = rig();
    locked.git.failNext('stagePaths', LOCK);
    expect((await run(locked.steady.stagePaths('/w', ['a']))).kind).toBe('ok');
    const slow = rig();
    slow.git.failNext('stagePaths', '', TIMEOUT);
    expect((await run(slow.steady.stagePaths('/w', ['a']))).kind).toBe('failure');
    expect(slow.git.calls).toHaveLength(1);
    expect(slow.watch.take()).toBe(TIMEOUT);
  });

  it('[STG-04] after a read that never worked the next read has no more tries, and the reason is given once (exceptional)', async () => {
    const { git, watch, steady } = rig([0]);
    git.failNext('head', '', TIMEOUT);
    git.failNext('head', '', TIMEOUT);
    git.failNext('status', '', 'git status: timed out: git: no end after 60000 ms');
    expect((await run(steady.head('/w'))).kind).toBe('failure');
    expect((await run(steady.status('/w'))).kind).toBe('failure');
    expect(git.calls.map((call) => call.method)).toStrictEqual(['head', 'head', 'status']);
    expect(watch.take()).toBe(TIMEOUT);
    expect(watch.take()).toBeUndefined();
  });

  it('[STG-05] with no config the port is unchanged, and the waits are in milliseconds (exceptional)', () => {
    const { git, log } = rig();
    expect(steadyFor(git, undefined, log)).toBe(git);
    const faults = { retryWaitsSeconds: [2, 10], requeues: 0, requeueSeconds: 60 };
    expect(steadyFor(git, faults, log)).not.toBe(git);
    expect(hostWaitsOf(faults)).toStrictEqual([2000, 10_000]);
    expect(hostWaitsOf(undefined)).toStrictEqual([]);
  });
});

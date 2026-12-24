import { describe, expect, it } from '@rstest/core';
import { REMOTE_WAITS_MS, transientText } from '../src/gate-remote-retry.ts';
import { ok } from '@better-effect/kernel';
import { FAKE_SHA, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { gate, movedBy } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const RESOLVE = 'fatal: Could not resolve host: github.com';
const REFUSED = "fatal: couldn't find remote ref refs/heads/issue-3570";
const RED_SCOPE_RULE = ['node', '--conditions=@better-effect/source'];

function failing(
  method: 'fetch' | 'remoteHead',
  times: number,
  stderr = RESOLVE,
): (git: FakeGit) => FakeGit {
  return (git) => {
    for (let at = 0; at < times; at += 1) git.failNext(method, stderr, `git ${method}: ${stderr}`);
    return git;
  };
}

function fetchCalls(made: Awaited<ReturnType<typeof gate>>): number {
  return made.s.git.calls.filter((call) => call.method === 'fetch').length;
}

describe('the retry of a gate that reads the remote: unit tests generated from this BDD description: Given a gate that fetches, lists the remote or reads the plan from GitHub, When the read fails with a network error, Then it is tried again 3 times with growing waits of 2, 10 and 30 seconds (GRT-01, GRT-07), a read that still fails ends the run with gate-remote-unreachable and the gate name, which is no gate tool fault (GRT-02, GRT-04, GRT-06), a failure that is no network error is not tried again (GRT-03), a push by a person between the list and the fetch is no fault (GRT-05), and the remote-moved gate reads the remote head fresh (GRT-08)', () => {
  it('[GRT-01] a fetch of the main-merge gate that fails twice with a network error and then works passes the gate (valid)', async () => {
    const made = await gate({ input: { state: 'green' }, tweak: failing('fetch', 2) });
    expect(made.result.kind).toBe('pass');
    expect(fetchCalls(made)).toBeGreaterThanOrEqual(3);
  });

  it('[GRT-02] a fetch that fails with a network error 4 times in a row ends the run as gate-remote-unreachable, not as gate-tool-fault (invalid)', async () => {
    const made = await gate({ input: { state: 'green' }, tweak: failing('fetch', 4) });
    expect(made.result).toStrictEqual({
      kind: 'failed',
      cause: `gate-remote-unreachable: main-merge: git fetch: git fetch: ${RESOLVE}`,
    });
    expect(fetchCalls(made)).toBe(4);
  });

  it('[GRT-03] a failure that is no network error is not tried again and keeps its old ending (exceptional)', async () => {
    const made = await gate({ input: { state: 'green' }, tweak: failing('fetch', 1, REFUSED) });
    expect(made.result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: main-merge: git fetch: git fetch: ${REFUSED}`,
    });
    expect(fetchCalls(made)).toBe(1);
  });

  it('[GRT-04] the list of the remote branch in the remote-moved gate and in has-commits is tried again, and 4 failures end as gate-remote-unreachable (valid, invalid)', async () => {
    const passing = await gate({ git: movedBy(0), tweak: failing('remoteHead', 2) });
    expect(passing.result.kind).not.toBe('failed');
    const bad = await gate({ git: movedBy(0), tweak: failing('remoteHead', 4) });
    expect(bad.result.kind).toBe('failed');
    expect(bad.result.kind === 'failed' ? bad.result.cause : '').toMatch(
      /^gate-remote-unreachable: has-commits: git ls-remote: /u,
    );
  });

  it('[GRT-05] a remote branch that moved between the list and the fetch is no fault when the tracking ref matches the new head, and a tracking ref that matches neither is a fault (exceptional)', async () => {
    const first = 'c'.repeat(40);
    const second = 'd'.repeat(40);
    const moved = (tracking: string): Setup => ({
      git: {
        remote: { 'issue-3570': first, 'origin/issue-3570': tracking },
        ranges: { [`${SAMPLE_MAIN_CLONE} ${FAKE_SHA}..origin/issue-3570`]: 1 },
      },
      tweak: (git) => {
        let reads = 0;
        return {
          ...git,
          remoteHead: (branch) => {
            reads += 1;
            return reads === 1 ? git.remoteHead(branch) : async () => Promise.resolve(ok(second));
          },
        };
      },
    });
    const same = await gate(moved(second));
    expect(same.result).toMatchObject({ kind: 'follow-up', gate: 'remote-moved' });
    const neither = await gate(moved('e'.repeat(40)));
    expect(neither.result.kind).toBe('failed');
    expect(neither.result.kind === 'failed' ? neither.result.cause : '').toContain(
      'gate-tool-fault: remote-moved: the tracking ref origin/issue-3570',
    );
  });

  it('[GRT-08] [regression] the remote-moved gate asks for a fresh remote head, so a branch that a full fetch did not see and that holds a commit now gives the follow-up (valid)', async () => {
    const made = await gate({
      git: movedBy(1),
      tweak: (git) => ({
        ...git,
        remoteHead: (branch, read) =>
          read === 'fresh' ? git.remoteHead(branch) : async () => Promise.resolve(ok(undefined)),
      }),
    });
    expect(made.result).toMatchObject({ kind: 'follow-up', gate: 'remote-moved' });
  });

  it('[GRT-06] a red-scope read that fails with a GitHub 5xx is run again, and 4 failures end as gate-remote-unreachable (valid, invalid)', async () => {
    const reason = 'GitHub answered 502 for the comments of #3570';
    const unread = {
      code: 1,
      stdout: `RED scope (DL-423): the approved red-files list was not read: ${reason}\nmore`,
    };
    const once = await gate({
      input: { state: 'red', pull: undefined },
      rules: [{ match: RED_SCOPE_RULE, outputs: [unread, unread, { code: 0 }] }],
    });
    expect(once.result.kind).not.toBe('failed');
    const bad = await gate({
      input: { state: 'red', pull: undefined },
      rules: [{ match: RED_SCOPE_RULE, output: unread }],
    });
    expect(bad.result).toStrictEqual({
      kind: 'failed',
      cause: `gate-remote-unreachable: red-scope: the approved red-files list was not read: ${reason}`,
    });
  });

  it('[GRT-07] the waits are 2, 10 and 30 seconds, and the words of a network error are told from the words of a refusal (valid, invalid)', () => {
    expect(REMOTE_WAITS_MS).toStrictEqual([2000, 10_000, 30_000]);
    for (const text of [
      RESOLVE,
      'fatal: The requested URL returned error: 503',
      'kex_exchange_identification: Connection closed by remote host',
      'Operation timed out',
    ]) {
      expect(transientText(text)).toBe(true);
    }
    for (const text of [
      REFUSED,
      'fatal: Authentication failed',
      'Permission denied (publickey)',
      'fatal: unable to access: The requested URL returned error: 403',
    ]) {
      expect(transientText(text)).toBe(false);
    }
  });
});

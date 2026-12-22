import { describe, expect, it } from '@rstest/core';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';

const REFUSED = '! [remote rejected] HEAD -> issue-3562 (pre-receive hook declined)';
const MOVED = '! [rejected]        HEAD -> issue-3562 (non-fast-forward)';
const FETCH_FIRST = '! [rejected]        HEAD -> issue-3562 (fetch first)';

function pushBench() {
  return seedBench({
    state: 'green',
    effects: [{ kind: 'push' }],
    git: { remote: { 'issue-3562': 'f'.repeat(40) } },
  });
}

describe('push failure classes: unit tests generated from this BDD description: Given a push that the remote refuses, When the stderr names a remote rejection (a hook, a protected branch), Then the effect ends blocked with permission-denied and the push is not repeated (PSH-01); When the stderr names a rejected non-fast-forward or fetch first, Then the effect ends failed with stale (PSH-02, PSH-04); When the push works, Then it is written once (PSH-03)', () => {
  it('[PSH-01] a push refused by a hook is permission-denied and blocked, and it is tried once (invalid)', async () => {
    const bench = pushBench();
    bench.git.failNext('pushSha', REFUSED);
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'blocked', cause: 'permission-denied' });
    expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toHaveLength(1);
  });

  it('[PSH-02] a push rejected as non-fast-forward is stale and failed (exceptional)', async () => {
    const bench = pushBench();
    bench.git.failNext('pushSha', MOVED);
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'failed', cause: 'stale' });
  });

  it('[PSH-03] a push that works writes once (valid)', async () => {
    const bench = seedBench({ state: 'green', effects: [{ kind: 'push' }] });
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(bench.git.shaPushes).toHaveLength(1);
  });

  it('[PSH-04] a push rejected with fetch first is stale and failed (exceptional)', async () => {
    const fetchFirst = pushBench();
    fetchFirst.git.failNext('pushSha', FETCH_FIRST);
    expect(await runBench(fetchFirst)).toMatchObject({ kind: 'failed', cause: 'stale' });
  });
});

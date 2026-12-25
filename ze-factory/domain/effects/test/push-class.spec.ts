import { err, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { TrackerError } from '@better-effect/zf-model';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { runEffects } from '../src/effects.ts';
import type { EffectDeps } from '../src/effect-types.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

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

function contentFailure(bench: Bench): void {
  bench.git.failNext('pushSha', 'declined', 'push-content-refused');
}

function contentBench(): Bench {
  const bench = pushBench();
  contentFailure(bench);
  return bench;
}

function needsHuman(bench: Bench): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('NEEDS-HUMAN'));
}

function refusing(bench: Bench, method: 'postComment' | 'addLabel'): EffectDeps {
  const { tracker } = bench.deps;
  const error = new TrackerError({
    message: 'lane',
    class: 'rate-limited',
    status: undefined,
    write: true,
    retryAfterMs: 60_000,
    refused: 'lane',
  });
  const refused = () => async () => Promise.resolve(err(error));
  return { ...bench.deps, tracker: { ...tracker, [method]: refused } };
}

describe('push failure classes: unit tests generated from this BDD description: Given a push that the remote refuses, When the stderr names a remote rejection (a hook, a protected branch), Then the effect ends blocked with permission-denied and the push is not repeated (PSH-01); When the stderr names a rejected non-fast-forward or fetch first, Then the effect ends failed with stale (PSH-02, PSH-04); When the push works, Then it is written once (PSH-03); When the stderr names push protection (GH013) or a size limit (GH001), Then the item is blocked with a NEEDS-HUMAN line and no permission-denied (PSH-09, PSH-10, PSH-11); a NEEDS-HUMAN line that the write lane refuses keeps the run waiting and is posted by the next finish, once (PSH-12, PSH-13)', () => {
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

  it('[PSH-05] a push of an adopted branch names the branch of the run record and says that it is the adopted one (valid)', async () => {
    const bench = seedBench({
      state: 'green',
      effects: [{ kind: 'push' }],
      run: { targetBranch: 'feature/adopted' },
    });
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(bench.git.shaPushes).toMatchObject([
      { branch: 'feature/adopted', adopted: 'feature/adopted' },
    ]);
  });

  it('[PSH-06] a push of an issue branch names no adopted branch (valid)', async () => {
    const bench = seedBench({ state: 'green', effects: [{ kind: 'push' }] });
    await runBench(bench);
    expect(bench.git.shaPushes).toHaveLength(1);
    expect(bench.git.shaPushes[0]?.adopted).toBeUndefined();
  });

  it('[PSH-07] a push that landed and failed only to update the tracking ref counts as pushed and is not sent again (exceptional)', async () => {
    const bench = seedBench({
      state: 'green',
      effects: [{ kind: 'push' }],
      git: { remote: { 'issue-3562': 'e'.repeat(40) } },
    });
    bench.git.failNext('pushSha', 'update-ref failed', 'push-tracking-failed');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toHaveLength(1);
  });

  it('[PSH-08] a refused config of the main clone or a refused remote url is a defect of the runner: failed with the defect cause, one try, no retry (invalid)', async () => {
    for (const message of [
      'git-config-refused: main-clone: credential.helper',
      'remote-refused-url: https://example.com/x.git',
    ]) {
      const bench = pushBench();
      bench.git.failNext('pushSha', 'x', message);
      const end = await runBench(bench);
      expect(end).toMatchObject({ kind: 'failed', cause: `defect: ${message}` });
      expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toHaveLength(1);
    }
  });

  it('[PSH-09] a push refused by push protection (GH013) or a size limit (GH001) blocks the item with a NEEDS-HUMAN line, not with permission-denied, and is tried once (invalid)', async () => {
    for (const code of ['GH013', 'GH001']) {
      const bench = pushBench();
      bench.git.failNext(
        'pushSha',
        `! [remote rejected] HEAD -> issue-3562 (push declined)\nremote: error: ${code}: Push cannot contain secrets`,
        'push-content-refused',
      );
      const end = await runBench(bench);
      expect(end).toMatchObject({ kind: 'blocked' });
      expect(end.kind === 'blocked' ? end.cause : '').toBe(
        `push-content-refused: error: ${code}: Push cannot contain secrets`,
      );
      expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toHaveLength(1);
      const comments = bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
      expect(comments.some((body) => body.startsWith('NEEDS-HUMAN push-content-refused: '))).toBe(
        true,
      );
      expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
    }
  });

  it('[PSH-10] a content refusal with no GH line in its stderr still blocks, with the bare cause (exceptional)', async () => {
    const bench = pushBench();
    bench.git.failNext('pushSha', 'declined', 'push-content-refused');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'blocked', cause: 'push-content-refused' });
  });

  it('[PSH-11] a plain remote rejection by a hook stays permission-denied, and the runner posts no NEEDS-HUMAN line from the effect (valid)', async () => {
    const bench = pushBench();
    bench.git.failNext('pushSha', REFUSED);
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'blocked', cause: 'permission-denied' });
    const comments = bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
    expect(comments.some((body) => body.startsWith('NEEDS-HUMAN'))).toBe(false);
  });

  it('[PSH-12] a NEEDS-HUMAN line that the lane refuses is posted by the next finish (exceptional)', async () => {
    const bench = contentBench();
    const end = await run(runEffects(refusing(bench, 'postComment'), bench.input));
    expect(end).toMatchObject({
      kind: 'ok',
      value: { kind: 'kept', cause: 'rate-limited', retryAfterMs: 60_000 },
    });
    expect(needsHuman(bench)).toHaveLength(0);
    contentFailure(bench);
    expect(await runBench(bench)).toMatchObject({ kind: 'blocked' });
    expect(needsHuman(bench)).toHaveLength(1);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
  });

  it('[PSH-13] a label that is refused after its line was sent posts no second line (exceptional)', async () => {
    const bench = contentBench();
    const end = await run(runEffects(refusing(bench, 'addLabel'), bench.input));
    expect(end).toMatchObject({ kind: 'ok', value: { kind: 'kept' } });
    contentFailure(bench);
    await runBench(bench);
    expect(needsHuman(bench)).toHaveLength(1);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
  });
});

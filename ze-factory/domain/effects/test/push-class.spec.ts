import { err, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { StateError, TrackerError } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_RUN } from '@better-effect/zf-testkit';
import { OWED_NOTICE_FILE, sendStoredNotice } from '../src/effect-notice.ts';
import { runEffects } from '../src/effects.ts';
import type { EffectDeps } from '../src/effect-types.ts';
import { claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

const REFUSED = '! [remote rejected] HEAD -> issue-3562 (pre-receive hook declined)';
const MOVED = '! [rejected]        HEAD -> issue-3562 (non-fast-forward)';
const FETCH_FIRST = '! [rejected]        HEAD -> issue-3562 (fetch first)';

function ownerOfBench() {
  return { issue: SAMPLE_ISSUE, runId: SAMPLE_RUN };
}

function pushBench() {
  return seedBench({
    state: 'green',
    effects: [{ kind: 'push' }],
    git: { remote: { 'issue-3562': 'f'.repeat(40) } },
  });
}

function contentBench(): Bench {
  const bench = pushBench();
  bench.git.failNext('pushSha', 'declined', 'push-content-refused');
  return bench;
}

function pushesOf(bench: Bench): number {
  return bench.git.calls.filter((call) => call.method === 'pushSha').length;
}

function noticesOf(bench: Bench, head: string): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith(head));
}

function withFiles(d: EffectDeps, works: (text: string) => boolean): EffectDeps {
  const write: EffectDeps['files']['write'] = (dir, name, text) =>
    name === OWED_NOTICE_FILE && !works(text)
      ? async () =>
          Promise.resolve(err(new StateError({ message: 'disk', file: name, problems: [] })))
      : d.files.write(dir, name, text);
  return { ...d, files: { ...d.files, write } };
}

function unread(d: EffectDeps, readable = 0): EffectDeps {
  const down = new TrackerError({
    message: 'down',
    class: 'outage',
    status: undefined,
    write: false,
  });
  let calls = 0;
  const comments: EffectDeps['tracker']['comments'] = (n, since) => {
    calls += 1;
    return calls <= readable
      ? d.tracker.comments(n, since)
      : async () => Promise.resolve(err(down));
  };
  return { ...d, tracker: { ...d.tracker, comments } };
}

async function stored(bench: Bench, text: string): Promise<void> {
  await run(bench.deps.files.write(bench.runDir, OWED_NOTICE_FILE, text));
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

describe('push failure classes: unit tests generated from this BDD description: Given a push that the remote refuses, When the stderr names a remote rejection (a hook, a protected branch), Then the effect ends blocked with permission-denied and the push is not repeated (PSH-01); When the stderr names a rejected non-fast-forward or fetch first, Then the effect ends failed with stale (PSH-02, PSH-04); When the push works, Then it is written once (PSH-03); When the stderr names push protection (GH013) or a size limit (GH001), Then the item is blocked with a NEEDS-HUMAN line and no permission-denied (PSH-09, PSH-10, PSH-11); a NEEDS-HUMAN or QUESTION line that the write lane refuses keeps the blocked end, and the next finish sends only the missing notice, with no second push (PSH-12 to PSH-15), after an ownership check (PSH-16), also from the run folder after the run closed (PSH-17); a record that cannot be written gives no retry (PSH-18, PSH-19); a record of another run or issue is ignored (PSH-20) and a broken one blocks with no effect (PSH-21); a sent line is not posted twice (PSH-22); an unread comment list posts nothing (PSH-23); an unknown owner keeps the blocked end (PSH-24)', () => {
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

  it('[PSH-12] a NEEDS-HUMAN line that the lane refuses is sent by the next finish, with one push in all (exceptional)', async () => {
    const bench = contentBench();
    const first = await run(runEffects(refusing(bench, 'postComment'), bench.input));
    expect(first).toMatchObject({
      kind: 'ok',
      value: { kind: 'blocked', held: { refused: 'lane', retryAfterMs: 60_000 } },
    });
    expect(noticesOf(bench, 'NEEDS-HUMAN')).toHaveLength(0);
    const second = await runBench(bench);
    expect(second).toMatchObject({ kind: 'blocked', cause: 'push-content-refused' });
    expect(second).not.toHaveProperty('held');
    expect(pushesOf(bench)).toBe(1);
    expect(noticesOf(bench, 'NEEDS-HUMAN')).toHaveLength(1);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
  });

  it('[PSH-13] a label that is refused after its line was sent adds the label only (exceptional)', async () => {
    const bench = contentBench();
    await run(runEffects(refusing(bench, 'addLabel'), bench.input));
    await runBench(bench);
    expect(pushesOf(bench)).toBe(1);
    expect(noticesOf(bench, 'NEEDS-HUMAN')).toHaveLength(1);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
  });

  it('[PSH-14] a refused QUESTION or label of a permission-denied push is sent later, with one push in all (exceptional)', async () => {
    for (const method of ['postComment', 'addLabel'] as const) {
      const bench = pushBench();
      bench.git.failNext('pushSha', REFUSED);
      const first = await run(runEffects(refusing(bench, method), bench.input));
      expect(first).toMatchObject({ kind: 'ok', value: { kind: 'blocked' } });
      expect(await runBench(bench)).toMatchObject({ kind: 'blocked', cause: 'permission-denied' });
      expect(pushesOf(bench)).toBe(1);
      expect(noticesOf(bench, 'QUESTION')).toHaveLength(1);
      expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
    }
  });

  it('[PSH-15] a notice that is refused again stays owed and pushes nothing (exceptional)', async () => {
    const bench = contentBench();
    const deps = refusing(bench, 'postComment');
    await run(runEffects(deps, bench.input));
    const again = await run(runEffects(deps, bench.input));
    expect(again).toMatchObject({ kind: 'ok', value: { kind: 'blocked', held: {} } });
    expect(pushesOf(bench)).toBe(1);
  });

  it('[PSH-16] an owed notice of a run that lost its claim is not sent (invalid)', async () => {
    const bench = contentBench();
    await run(runEffects(refusing(bench, 'postComment'), bench.input));
    bench.tracker.addComment(SAMPLE_ISSUE, {
      ...claimComment(950, 'someone/else/slot@20261218T095500Z', 'green'),
      author: 'someone',
      createdAt: '2026-12-18T10:00:30Z',
    });
    expect(await runBench(bench)).toMatchObject({ kind: 'ownership-lost' });
    expect(noticesOf(bench, 'NEEDS-HUMAN')).toHaveLength(0);
    expect(pushesOf(bench)).toBe(1);
  });

  it('[PSH-17] the stored notice of a closed run is sent once, and dropped when another run has the claim (valid, invalid)', async () => {
    for (const taken of [false, true]) {
      const bench = contentBench();
      await run(runEffects(refusing(bench, 'postComment'), bench.input));
      if (taken) {
        bench.tracker.addComment(SAMPLE_ISSUE, {
          ...claimComment(950, 'someone/else/slot@20261218T095500Z', 'green'),
          author: 'someone',
          createdAt: '2026-12-18T10:00:30Z',
        });
      }
      await run(sendStoredNotice(bench.deps, bench.runDir, ownerOfBench()));
      await run(sendStoredNotice(bench.deps, bench.runDir, ownerOfBench()));
      expect(noticesOf(bench, 'NEEDS-HUMAN')).toHaveLength(taken ? 0 : 1);
    }
  });

  it('[PSH-18] a record that cannot be written gives the blocked end with no retry (exceptional)', async () => {
    const bench = contentBench();
    const deps = withFiles(refusing(bench, 'postComment'), () => false);
    const first = await run(runEffects(deps, bench.input));
    expect(first).toMatchObject({ kind: 'ok', value: { kind: 'blocked' } });
    expect(first.kind === 'ok' ? first.value : {}).not.toHaveProperty('held');
    expect(pushesOf(bench)).toBe(1);
  });

  it('[PSH-19] a finished step that cannot be recorded gives no retry either (exceptional)', async () => {
    const bench = contentBench();
    const deps = withFiles(refusing(bench, 'addLabel'), (text) => !text.includes('commented'));
    const first = await run(runEffects(deps, bench.input));
    expect(first.kind === 'ok' ? first.value : {}).not.toHaveProperty('held');
    expect(noticesOf(bench, 'NEEDS-HUMAN')).toHaveLength(1);
  });

  it('[PSH-20] a record of another run or issue is ignored and the effects run (invalid)', async () => {
    const own = { issue: SAMPLE_ISSUE, runId: SAMPLE_RUN };
    for (const other of [{ issue: 1 }, { runId: 'someone/else/slot@20261218T095500Z' }]) {
      const bench = contentBench();
      const notice = { ...own, at: 0, index: 0, cause: 'x', text: `QUESTION: ${SAMPLE_RUN}` };
      await stored(bench, JSON.stringify({ ...notice, ...other }));
      expect(await runBench(bench)).toMatchObject({ cause: 'push-content-refused' });
      expect(pushesOf(bench)).toBe(1);
      expect(noticesOf(bench, 'QUESTION')).toHaveLength(0);
      expect(bench.log.events.map((event) => event.event)).toContain('owed-notice-foreign');
    }
  });

  it('[PSH-21] a record that cannot be understood blocks and runs no effect (exceptional)', async () => {
    const base = { issue: SAMPLE_ISSUE, runId: SAMPLE_RUN, at: 0, index: 0, cause: 'x' };
    const broken = [
      'not json',
      JSON.stringify(base),
      JSON.stringify({ ...base, text: `QUESTION: ${SAMPLE_RUN}`, commented: 'yes' }),
      JSON.stringify({ ...base, text: 'anything else' }),
    ];
    for (const text of broken) {
      const bench = contentBench();
      await stored(bench, text);
      expect(await runBench(bench)).toMatchObject({
        kind: 'blocked',
        cause: 'owed-notice-unreadable',
      });
      expect(pushesOf(bench)).toBe(0);
    }
  });

  it('[PSH-22] after a sent line only the label is retried, also when the comment list cannot be read after the owner check (valid)', async () => {
    const bench = contentBench();
    await run(runEffects(refusing(bench, 'addLabel'), bench.input));
    await run(runEffects(unread(bench.deps, 1), bench.input));
    await run(sendStoredNotice(unread(bench.deps, 1), bench.runDir, ownerOfBench()));
    expect(noticesOf(bench, 'NEEDS-HUMAN')).toHaveLength(1);
  });

  it('[PSH-23] an owed line is not posted while the comment list cannot be read (exceptional)', async () => {
    const bench = contentBench();
    await run(runEffects(refusing(bench, 'postComment'), bench.input));
    await run(sendStoredNotice(unread(bench.deps, 1), bench.runDir, ownerOfBench()));
    expect(noticesOf(bench, 'NEEDS-HUMAN')).toHaveLength(0);
    await run(sendStoredNotice(bench.deps, bench.runDir, ownerOfBench()));
    expect(noticesOf(bench, 'NEEDS-HUMAN')).toHaveLength(1);
  });

  it('[PSH-24] a resume with an unknown owner keeps the blocked end and sends nothing (exceptional)', async () => {
    const bench = contentBench();
    await run(runEffects(refusing(bench, 'postComment'), bench.input));
    expect(await run(runEffects(unread(bench.deps), bench.input))).toMatchObject({
      kind: 'ok',
      value: { kind: 'blocked', cause: 'push-content-refused' },
    });
    expect(noticesOf(bench, 'NEEDS-HUMAN')).toHaveLength(0);
    expect(pushesOf(bench)).toBe(1);
  });
});

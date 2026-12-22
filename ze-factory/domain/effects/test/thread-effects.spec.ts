import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ReviewThread } from '@better-effect/zf-model';
import { readLedger } from '../src/effects.ts';
import { LOGIN, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { BenchSeed } from '../src/testkit/effects-bench.ts';
import { samplePull } from '@better-effect/zf-testkit';

const PR = 7;
const OTHER_PR = 8;
const OPEN = 'PRRT_open';
const DONE = 'PRRT_done';
const ELSEWHERE = 'PRRT_elsewhere';
const BODY = 'bodies/reply.md';
const REPLY = 'Fixed in abc1234. Thanks.';

const BEFORE_CLAIM = '2026-12-18T09:00:00Z';

function thread(
  id: string,
  isResolved: boolean,
  own: readonly string[] = [],
  createdAt = BEFORE_CLAIM,
): ReviewThread {
  const first = { author: 'bot', body: 'rename it', createdAt: BEFORE_CLAIM };
  return {
    id,
    isResolved,
    path: 'src/a.ts',
    first,
    recent: [first, ...own.map((body) => ({ author: LOGIN, body, createdAt }))],
  };
}

const reply = (id = OPEN, pr = PR): ResultEffect => ({
  kind: 'reply-thread',
  pr,
  thread: id,
  bodyFile: BODY,
});
const resolve = (id = OPEN, pr = PR): ResultEffect => ({
  kind: 'resolve-thread',
  pr,
  thread: id,
});
const reopen = (id = DONE, pr = PR): ResultEffect => ({ kind: 'reopen-thread', pr, thread: id });

function seedOf(patch: BenchSeed = {}): BenchSeed {
  return {
    state: 'green',
    pulls: [samplePull(PR), samplePull(OTHER_PR, { branch: 'other' })],
    reviewThreads: {
      [PR]: [thread(OPEN, false), thread(DONE, true)],
      [OTHER_PR]: [thread(ELSEWHERE, false)],
    },
    ...patch,
  };
}

function writes(bench: ReturnType<typeof seedBench>, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

async function threadOf(bench: ReturnType<typeof seedBench>, id: string) {
  const result = await run(bench.tracker.reviewThreads(PR));
  return result.kind === 'ok' ? result.value.find((found) => found.id === id) : undefined;
}

describe('thread effects: unit tests generated from this BDD description: Given a run with a PR that holds review threads, When the result asks to reply to, resolve or reopen a thread, Then the runner reads the thread first, writes only when the thread is not yet in the wanted state, refuses a thread that is not a thread of the PR of the run, and carries a GitHub error to the end of the effect', () => {
  it('[EFTH-01] a reply is posted on the thread and the effect is done (valid)', async () => {
    const bench = seedBench(seedOf({ effects: [reply()] }));
    const end = await runBench(bench, { [BODY]: REPLY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench, 'replyThread')).toBe(1);
    expect(bench.tracker.calls.find((call) => call.method === 'replyThread')?.args).toStrictEqual([
      OPEN,
      REPLY,
    ]);
    expect((await threadOf(bench, OPEN))?.recent.at(-1)).toMatchObject({
      author: LOGIN,
      body: REPLY,
    });
  });

  it('[EFTH-02] a reply that an older reply of the runner already has as text is still posted, as the older reply is from before the claim (valid)', async () => {
    const bench = seedBench(
      seedOf({
        effects: [reply()],
        reviewThreads: { [PR]: [thread(OPEN, false, ['older', REPLY])] },
      }),
    );
    const end = await runBench(bench, { [BODY]: `${REPLY}\n` });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench, 'replyThread')).toBe(1);
  });

  it('[EFTH-03] a reply is posted again when its body is an older reply of the runner and not the newest (valid)', async () => {
    const bench = seedBench(
      seedOf({
        effects: [reply()],
        reviewThreads: { [PR]: [thread(OPEN, false, [REPLY, 'a later answer'])] },
      }),
    );
    const end = await runBench(bench, { [BODY]: REPLY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench, 'replyThread')).toBe(1);
  });

  it('[EFTH-04] a resolve changes an open thread, and a thread that is already resolved is done with no write (valid)', async () => {
    const bench = seedBench(seedOf({ effects: [resolve(OPEN), resolve(DONE)] }));
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench, 'resolveThread')).toBe(1);
    expect((await threadOf(bench, OPEN))?.isResolved).toBe(true);
  });

  it('[EFTH-05] a reopen changes a resolved thread in code review, and a thread that is already open is done with no write (valid)', async () => {
    const bench = seedBench(
      seedOf({ state: 'code-review', effects: [reopen(DONE), reopen(OPEN)] }),
    );
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench, 'unresolveThread')).toBe(1);
    expect((await threadOf(bench, DONE))?.isResolved).toBe(false);
  });

  it('[EFTH-06] each thread effect writes an intent line and a done line with an empty receipt (valid)', async () => {
    const bench = seedBench(seedOf({ effects: [resolve(OPEN)] }));
    await runBench(bench);
    const ledger = await run(readLedger(bench.files.runs, bench.runDir));
    expect(
      ledger.kind === 'ok'
        ? ledger.value.map((entry) => ({
            index: entry.index,
            phase: entry.phase,
            kind: entry.kind,
            receipt: entry.receipt,
          }))
        : [],
    ).toStrictEqual([
      { index: 0, phase: 'intent', kind: 'resolve-thread', receipt: {} },
      { index: 0, phase: 'done', kind: 'resolve-thread', receipt: {} },
    ]);
  });

  it('[EFTH-07] a thread of another PR is refused with its name and nothing is written (invalid)', async () => {
    const bench = seedBench(seedOf({ effects: [resolve(ELSEWHERE)] }));
    const end = await runBench(bench);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: `thread ${ELSEWHERE} is no review thread of PR #${String(PR)}`,
    });
    expect(writes(bench, 'resolveThread')).toBe(0);
  });

  it('[EFTH-08] a thread that does not exist is refused for each of the three kinds (invalid)', async () => {
    for (const effect of [reply('PRRT_none'), resolve('PRRT_none'), reopen('PRRT_none')]) {
      const bench = seedBench(seedOf({ state: 'code-review', effects: [effect] }));
      const end = await runBench(bench, { [BODY]: REPLY });
      expect(end).toStrictEqual({
        kind: 'refused',
        index: 0,
        why: `thread PRRT_none is no review thread of PR #${String(PR)}`,
      });
    }
  });

  it('[EFTH-09] an effect that names another PR than the PR of the run is refused (invalid)', async () => {
    const bench = seedBench(seedOf({ effects: [resolve(ELSEWHERE, OTHER_PR)] }));
    const end = await runBench(bench);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: `PR #${String(OTHER_PR)} is not the PR of the run (#${String(PR)})`,
    });
    expect(writes(bench, 'resolveThread')).toBe(0);
  });

  it('[EFTH-10] a thread effect of an item with no PR is refused (invalid)', async () => {
    const bench = seedBench(seedOf({ pulls: [], effects: [resolve()] }));
    const end = await runBench(bench);
    expect(end).toStrictEqual({ kind: 'refused', index: 0, why: 'the item has no pull request' });
  });

  it('[EFTH-11] a reply with a blank body file is refused and a missing body file is refused (invalid)', async () => {
    const blank = seedBench(seedOf({ effects: [reply()] }));
    expect(await runBench(blank, { [BODY]: ' \n' })).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'the reply is empty',
    });
    const missing = seedBench(seedOf({ effects: [reply()] }));
    expect(await runBench(missing)).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: `${BODY} does not exist in the run folder`,
    });
    expect(writes(blank, 'replyThread') + writes(missing, 'replyThread')).toBe(0);
  });

  it('[EFTH-12] a read of the threads that fails on every try of the budget refuses the effect with the reason and writes nothing (exceptional)', async () => {
    const bench = seedBench(seedOf({ effects: [resolve()] }));
    for (let n = 0; n < 3; n += 1) bench.tracker.failNext('reviewThreads', 'outage');
    const end = await runBench(bench);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'the review threads of the PR were not read: fake reviewThreads failed: outage',
    });
    expect(writes(bench, 'resolveThread')).toBe(0);
  });

  it('[EFTH-13] an outage of the write uses up the budget, ends blocked with a retry line and leaves an intent line with no done line (exceptional)', async () => {
    const bench = seedBench(seedOf({ effects: [resolve()] }));
    for (let n = 0; n < 3; n += 1) bench.tracker.failNext('resolveThread', 'outage');
    const end = await runBench(bench);
    expect(end).toMatchObject({
      kind: 'blocked',
      index: 0,
      cause: 'outage',
      retry: 'retry in handle-a-refused-write: outage resolve-thread attempt 3 of 3',
    });
    const ledger = await run(readLedger(bench.files.runs, bench.runDir));
    expect(ledger.kind === 'ok' ? ledger.value.map((entry) => entry.phase) : []).toStrictEqual([
      'intent',
    ]);
    expect((await threadOf(bench, OPEN))?.isResolved).toBe(false);
  });

  it('[EFTH-14] a 404 of GitHub on a reply is carried to the end as the class of the error and the thread stays as it was (exceptional)', async () => {
    const bench = seedBench(seedOf({ effects: [reply()] }));
    for (let n = 0; n < 2; n += 1) bench.tracker.failNext('replyThread', 'unrecognized');
    const end = await runBench(bench, { [BODY]: REPLY });
    expect(end).toMatchObject({
      kind: 'blocked',
      index: 0,
      cause: 'unrecognized',
      retry: 'retry in handle-a-refused-write: unrecognized reply-thread attempt 2 of 2',
    });
    expect((await threadOf(bench, OPEN))?.recent).toHaveLength(1);
  });

  it('[EFTH-15] a lost answer of a resolve that landed is read back and counts as done with one write (exceptional)', async () => {
    const bench = seedBench(seedOf({ effects: [resolve()] }));
    bench.tracker.failNext('resolveThread', 'ambiguous-write', { applied: true });
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench, 'resolveThread')).toBe(1);
  });

  it('[EFTH-16] a lost answer of a reply that did not land is written once more (exceptional)', async () => {
    const bench = seedBench(seedOf({ effects: [reply()] }));
    bench.tracker.failNext('replyThread', 'ambiguous-write');
    const end = await runBench(bench, { [BODY]: REPLY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench, 'replyThread')).toBe(2);
    expect((await threadOf(bench, OPEN))?.recent.filter((c) => c.body === REPLY)).toHaveLength(1);
  });

  it('[EFTH-17] a result applied again after the reply landed does not reply twice (valid)', async () => {
    const bench = seedBench(seedOf({ effects: [reply(), resolve()] }));
    await runBench(bench, { [BODY]: REPLY });
    const again = await runBench(bench, { [BODY]: REPLY });
    expect(again).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench, 'replyThread')).toBe(1);
    expect(writes(bench, 'resolveThread')).toBe(1);
  });

  it('[EFTH-18] a thread of another PR is refused before an earlier push is written (invalid)', async () => {
    const bench = seedBench(seedOf({ effects: [{ kind: 'push' }, resolve(ELSEWHERE)] }));
    const end = await runBench(bench);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 1,
      why: `thread ${ELSEWHERE} is no review thread of PR #${String(PR)}`,
    });
    expect(bench.git.shaPushes).toHaveLength(0);
  });
});

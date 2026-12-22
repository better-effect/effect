import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ReviewThread, ThreadComment } from '@better-effect/zf-model';
import { readBack } from '../src/effect-back.ts';
import type { WriteJob } from '../src/effect-types.ts';
import { LOGIN, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { BenchSeed } from '../src/testkit/effects-bench.ts';
import { SAMPLE_AGENT, SAMPLE_MODEL, SAMPLE_SHA, samplePull } from '@better-effect/zf-testkit';

const PR = 7;
const OPEN = 'PRRT_open';
const BODY = 'bodies/reply.md';
const REPLY = 'Fixed in abc1234. Thanks.';
const BEFORE_CLAIM = '2026-12-18T09:00:00Z';
const AFTER_CLAIM = '2026-12-18T09:59:30Z';
const FIRST: ThreadComment = { author: 'bot', body: 'rename it', createdAt: BEFORE_CLAIM };

function own(body: string, createdAt: string): ThreadComment {
  return { author: LOGIN, body, createdAt };
}

function thread(...recent: readonly ThreadComment[]): ReviewThread {
  return {
    id: OPEN,
    isResolved: false,
    path: 'src/a.ts',
    first: FIRST,
    recent: [FIRST, ...recent],
  };
}

const reply: ResultEffect = { kind: 'reply-thread', pr: PR, thread: OPEN, bodyFile: BODY };
const resolve: ResultEffect = { kind: 'resolve-thread', pr: PR, thread: OPEN };

function seedOf(
  effects: readonly ResultEffect[],
  held: ReviewThread,
  patch: BenchSeed = {},
): BenchSeed {
  return {
    state: 'green',
    pulls: [samplePull(PR)],
    reviewThreads: { [PR]: [held] },
    effects,
    ...patch,
  };
}

function calls(bench: ReturnType<typeof seedBench>, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

describe('reply reads: unit tests generated from this BDD description: Given a thread that holds replies of the runner, When a reply effect is written, resumed after a lost answer or checked, Then the runner writes unless a reply of this run that was posted after the claim stands on the read-back path, reads the thread list once per result for the checks, retries that read within the budget, and refuses a reply that starts with a marker word', () => {
  it('[EFTR-01] a reply of this run with the same text is posted again when there is no intent line and no lost answer (valid)', async () => {
    const bench = seedBench(seedOf([reply], thread(own(REPLY, AFTER_CLAIM))));
    const end = await runBench(bench, { [BODY]: REPLY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(calls(bench, 'replyThread')).toBe(1);
  });

  it('[EFTR-02] a lost answer of a reply that landed is read back by its time after the claim and counts as done with one write (valid)', async () => {
    const bench = seedBench(seedOf([reply], thread()));
    bench.tracker.failNext('replyThread', 'ambiguous-write', { applied: true });
    const end = await runBench(bench, { [BODY]: REPLY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(calls(bench, 'replyThread')).toBe(1);
  });

  it('[EFTR-03] a lost answer of a reply that did not land is written again although a reply of the same text from before the claim stands (exceptional)', async () => {
    const bench = seedBench(seedOf([reply], thread(own(REPLY, BEFORE_CLAIM))));
    bench.tracker.failNext('replyThread', 'ambiguous-write');
    const end = await runBench(bench, { [BODY]: REPLY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(calls(bench, 'replyThread')).toBe(2);
  });

  it('[EFTR-04] a lost answer is read back on a thread of 30 comments from the newest 20 and counts as done with one write (exceptional)', async () => {
    const many = Array.from({ length: 29 }, (_unused, n) => own(`note ${String(n)}`, BEFORE_CLAIM));
    const bench = seedBench(seedOf([reply], thread(...many)));
    bench.tracker.failNext('replyThread', 'ambiguous-write', { applied: true });
    const end = await runBench(bench, { [BODY]: REPLY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(calls(bench, 'replyThread')).toBe(1);
  });

  it('[EFTR-05] a stored reply with line feeds counts as the body file with carriage returns on the read-back path (exceptional)', async () => {
    const bench = seedBench(seedOf([reply], thread(own('line one\nline two', AFTER_CLAIM))));
    bench.tracker.failNext('replyThread', 'ambiguous-write');
    const end = await runBench(bench, { [BODY]: 'line one\r\nline two\r\n' });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(calls(bench, 'replyThread')).toBe(1);
  });

  it('[EFTR-06] a read-back with no known time of the claim treats a stored reply as not standing (exceptional)', async () => {
    const bench = seedBench(seedOf([reply], thread(own(REPLY, AFTER_CLAIM))));
    const job: WriteJob = {
      d: bench.deps,
      i: bench.input,
      index: 0,
      effect: reply,
      body: REPLY,
      refs: { issues: new Map(), urls: new Map() },
      pull: PR,
      prHead: undefined,
    };
    const known = await run(readBack({ ...job, claimAt: BEFORE_CLAIM }));
    const unknown = await run(readBack(job));
    expect(known).toStrictEqual({ kind: 'ok', value: {} });
    expect(unknown).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[EFTR-07] a reply that starts with a marker word is refused with the reason of a none comment and nothing is written (invalid)', async () => {
    const bench = seedBench(seedOf([reply], thread()));
    const end = await runBench(bench, {
      [BODY]: `GREEN READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}\nlooks fine`,
    });
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'a none comment must not start with a marker word',
    });
    expect(calls(bench, 'replyThread')).toBe(0);
  });

  it('[EFTR-08] one outage of the thread read is retried inside the budget and the effect is done (exceptional)', async () => {
    const bench = seedBench(seedOf([resolve], thread()));
    bench.tracker.failNext('reviewThreads', 'outage');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(calls(bench, 'resolveThread')).toBe(1);
  });

  it('[EFTR-09] the thread list is read once for the checks of a result and once more at the write (valid)', async () => {
    const bench = seedBench(
      seedOf([resolve, { kind: 'reopen-thread', pr: PR, thread: OPEN }], thread(), {
        state: 'code-review',
      }),
    );
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(calls(bench, 'reviewThreads')).toBe(3);
  });
});

import { panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { gapUsage, reportedUsage, USAGE_RETRY_MS } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { SAMPLE_ISSUE, SAMPLE_PRICE_DATE, SAMPLE_RUN } from '@better-effect/zf-testkit';

const PRICE = SAMPLE_PRICE_DATE;
const COUNTS = { tokensIn: 100, tokensCached: 800, tokensOut: 20 };
const REPORTED = reportedUsage(COUNTS, 0.0123, PRICE);
const MISSING = gapUsage('no-telemetry', PRICE);
const STALE_MS = 180_000;
const FIRST_LINE_TAIL = `tokens=920 tokens-in=100 tokens-cached=800 tokens-out=20 cost=0.0123 price=${PRICE} usage=reported`;
const UNKNOWN_TAIL = `tokens=unknown tokens-in=unknown tokens-cached=unknown tokens-out=unknown cost=unknown price=${PRICE} usage=no-telemetry`;

function completedSeed(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
    ...patch,
  };
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  return bench;
}

function traces(bench: FinishBench): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('TRACE '));
}

function firstLine(bench: FinishBench): string {
  return (traces(bench).at(0) ?? '').split('\n')[0] ?? '';
}

function events(bench: FinishBench, name: string): readonly unknown[] {
  return bench.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

function lateTask(bench: FinishBench): FinishBench['later'][number] {
  return bench.later.at(0) ?? panic(new Error('no late task'));
}

function rereadTask(bench: FinishBench): FinishBench['later'][number] {
  return (
    bench.later.find((task) => task.key === `usage-reread:${SAMPLE_RUN}`) ??
    panic(new Error('no re-read task'))
  );
}

async function rereadRun(bench: FinishBench): Promise<void> {
  const done = run(rereadTask(bench).work);
  await bench.clock.advance(STALE_MS);
  await done;
}

async function lateRun(bench: FinishBench, steps: number): Promise<void> {
  const done = run(lateTask(bench).work);
  for (let n = 0; n < steps; n += 1) await bench.clock.advance(USAGE_RETRY_MS);
  await done;
}

describe('finish usage: unit tests generated from this BDD description: Given a run that ends, When the runner writes its trace, Then a run with no prompt holds zeros and no-session, a run with telemetry holds its counts and list price, a run with no telemetry yet is posted at once and filled within the stale limit without holding the slot, and the end line counts the traces that stay unknown', () => {
  it('[FIN-68] a made run posts zeros with usage=no-session and calls no telemetry (valid)', async () => {
    const bench = await started(completedSeed({ state: 'decide', labels: ['stage:decide'] }));
    await runFinish(bench, {
      from: 'made',
      made: {
        outcome: 'blocked',
        releaseReason: 'blocked',
        effects: [],
        routeLine: 'blocked by a dependency',
        read: [],
      },
    });
    expect(firstLine(bench)).toContain(
      `tokens=0 tokens-in=0 tokens-cached=0 tokens-out=0 cost=0.0000 price=${PRICE} usage=no-session`,
    );
    expect(bench.usageReads).toHaveLength(0);
    expect(bench.later).toHaveLength(0);
  });

  it('[FIN-69] a run that the runner fails after a prompt posts the reported tokens, not zero (valid)', async () => {
    const bench = await started(completedSeed({ usage: REPORTED }));
    await runFinish(bench, { from: 'release', outcome: 'failed', cause: 'stuck' });
    expect(firstLine(bench)).toContain(FIRST_LINE_TAIL);
    expect(bench.usageReads).toHaveLength(1);
    expect(bench.later.map((task) => task.key)).toStrictEqual([`usage-reread:${SAMPLE_RUN}`]);
    expect(bench.usageUnknown.size).toBe(0);
  });

  it('[FIN-94] a first read with no data posts the trace at once, frees the slot, and a later read edits the comment (valid)', async () => {
    const bench = await started(completedSeed({ usages: [MISSING, REPORTED] }));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(firstLine(bench)).toContain(UNKNOWN_TAIL);
    expect(bench.usageReads).toHaveLength(1);
    expect(bench.later.map((task) => task.key)).toStrictEqual([`usage:${SAMPLE_RUN}`]);
    expect([...bench.usageUnknown]).toStrictEqual([SAMPLE_RUN]);
    expect(events(bench, 'trace-usage-pending')).toHaveLength(1);
    await lateRun(bench, 1);
    expect(bench.usageReads).toHaveLength(2);
    expect(firstLine(bench)).toContain(FIRST_LINE_TAIL);
    expect(traces(bench)).toHaveLength(1);
    expect(bench.usageUnknown.size).toBe(0);
    expect(events(bench, 'trace-usage-filled')).toStrictEqual([
      { runId: SAMPLE_RUN, tokens: 920, cost: 0.0123 },
    ]);
  });

  it('[FIN-95] telemetry that stays empty for the stale limit gives six reads, no edit and a missing event (invalid)', async () => {
    const bench = await started(completedSeed({ usages: [MISSING] }));
    await runFinish(bench);
    await lateRun(bench, STALE_MS / USAGE_RETRY_MS);
    expect(bench.usageReads).toHaveLength(1 + STALE_MS / USAGE_RETRY_MS);
    expect(bench.tracker.calls.filter((call) => call.method === 'editComment')).toHaveLength(0);
    expect(firstLine(bench)).toContain(UNKNOWN_TAIL);
    expect(events(bench, 'trace-usage-missing')).toStrictEqual([
      { runId: SAMPLE_RUN, usage: 'no-telemetry' },
    ]);
    expect([...bench.usageUnknown]).toStrictEqual([SAMPLE_RUN]);
  });

  it('[FIN-96] a harness that reports no tokens posts its reason, starts no late task and counts as unknown (invalid)', async () => {
    const bench = await started(
      completedSeed({ usages: [gapUsage('harness-reports-none', PRICE)] }),
    );
    await runFinish(bench);
    expect(firstLine(bench)).toContain(
      `tokens=unknown tokens-in=unknown tokens-cached=unknown tokens-out=unknown cost=unknown price=${PRICE} usage=harness-reports-none`,
    );
    expect(bench.later).toHaveLength(0);
    expect([...bench.usageUnknown]).toStrictEqual([SAMPLE_RUN]);
  });

  it('[FIN-97] a failed edit is logged and never throws, and a stop before or during the wait ends the loop with no further read (exceptional)', async () => {
    const failing = await started(completedSeed({ usages: [MISSING, REPORTED] }));
    await runFinish(failing);
    failing.tracker.failNext('editComment', 'outage');
    await lateRun(failing, 1);
    expect(events(failing, 'trace-usage-edit-failed')).toHaveLength(1);
    expect(firstLine(failing)).toContain(UNKNOWN_TAIL);
    expect([...failing.usageUnknown]).toStrictEqual([SAMPLE_RUN]);

    const stopped = await started(completedSeed({ usages: [MISSING, MISSING] }));
    await runFinish(stopped);
    stopped.flags.stopping = true;
    await run(lateTask(stopped).work);
    expect(stopped.usageReads).toHaveLength(1);
    expect(events(stopped, 'trace-usage-missing')).toHaveLength(1);

    const sleeping = await started(completedSeed({ usages: [MISSING, MISSING] }));
    await runFinish(sleeping);
    const done = run(lateTask(sleeping).work);
    sleeping.flags.stopping = true;
    await sleeping.clock.advance(USAGE_RETRY_MS);
    await done;
    expect(sleeping.usageReads).toHaveLength(1);
    expect(events(sleeping, 'trace-usage-missing')).toHaveLength(1);
  });

  it('[FIN-98] the finish reads the usage once and the run-ended event holds the usage fields (valid)', async () => {
    const bench = await started(completedSeed({ usage: REPORTED }));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { tokens: 920 } });
    expect(bench.usageReads).toHaveLength(1);
    expect(events(bench, 'run-ended')).toMatchObject([
      {
        tokens: 920,
        tokensIn: 100,
        tokensCached: 800,
        tokensOut: 20,
        cost: 0.0123,
        price: PRICE,
        usage: 'reported',
      },
    ]);
  });

  it('[FIN-99] a run that used a model with no price posts the priced cost and one unpriced line, and the edit of a late fill keeps the line (valid)', async () => {
    const side = [{ model: 'codex-auto-review', tokens: 40 }];
    const priced = reportedUsage(COUNTS, 0.0123, PRICE, side);
    const bench = await started(completedSeed({ usages: [MISSING, priced] }));
    await runFinish(bench);
    await lateRun(bench, 1);
    const lines = (traces(bench).at(0) ?? '').split('\n');
    expect(lines[0]).toContain(FIRST_LINE_TAIL);
    expect(lines[3]).toBe('unpriced: codex-auto-review:40');
  });

  it('[FIN-101] a reported usage is read once more after the late window and the trace is edited when the counts grew (exceptional)', async () => {
    const grown = reportedUsage({ tokensIn: 200, tokensCached: 800, tokensOut: 50 }, 0.02, PRICE);
    const bench = await started(completedSeed({ usages: [REPORTED, grown] }));
    await runFinish(bench);
    expect(firstLine(bench)).toContain(FIRST_LINE_TAIL);
    expect(bench.usageReads).toHaveLength(1);
    await rereadRun(bench);
    expect(bench.usageReads).toHaveLength(2);
    expect(firstLine(bench)).toContain(
      `tokens=1050 tokens-in=200 tokens-cached=800 tokens-out=50 cost=0.0200 price=${PRICE} usage=reported`,
    );
    expect(events(bench, 'trace-usage-reread')).toStrictEqual([{ runId: SAMPLE_RUN, grew: true }]);
    expect(traces(bench)).toHaveLength(1);
  });

  it('[FIN-102] a re-read with the same counts or a smaller report edits nothing, and a stop before the wait reads nothing (invalid)', async () => {
    const same = await started(completedSeed({ usages: [REPORTED, REPORTED] }));
    await runFinish(same);
    await rereadRun(same);
    expect(same.usageReads).toHaveLength(2);
    expect(same.tracker.calls.filter((call) => call.method === 'editComment')).toHaveLength(0);
    expect(events(same, 'trace-usage-reread')).toStrictEqual([{ runId: SAMPLE_RUN, grew: false }]);
    const smaller = await started(
      completedSeed({
        usages: [
          REPORTED,
          reportedUsage({ tokensIn: 10, tokensCached: 0, tokensOut: 1 }, 0.001, PRICE),
        ],
      }),
    );
    await runFinish(smaller);
    await rereadRun(smaller);
    expect(smaller.tracker.calls.filter((call) => call.method === 'editComment')).toHaveLength(0);
    const stopped = await started(completedSeed({ usages: [REPORTED, REPORTED] }));
    await runFinish(stopped);
    stopped.flags.stopping = true;
    await run(rereadTask(stopped).work);
    expect(stopped.usageReads).toHaveLength(1);
  });

  it('[FIN-100] a usage that was filled late is read once more after the late window too (valid)', async () => {
    const grown = reportedUsage({ tokensIn: 300, tokensCached: 800, tokensOut: 50 }, 0.03, PRICE);
    const bench = await started(completedSeed({ usages: [MISSING, REPORTED, grown] }));
    await runFinish(bench);
    await lateRun(bench, 1);
    expect(bench.later.map((task) => task.key)).toStrictEqual([
      `usage:${SAMPLE_RUN}`,
      `usage-reread:${SAMPLE_RUN}`,
    ]);
    await rereadRun(bench);
    expect(firstLine(bench)).toContain('tokens=1150 tokens-in=300');
  });
});

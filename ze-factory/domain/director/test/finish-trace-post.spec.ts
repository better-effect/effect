import { panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { RUN_FILES } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import { finishBench, prepareFiles } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const SEED: FinishSeed = {
  state: 'plan',
  effects: [],
  result: { outcome: 'completed', releaseReason: 'done' },
  run: { leaseUntil: '2026-12-18T09:00:00Z' },
};

function traces(bench: FinishBench): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('TRACE'));
}

async function started(): Promise<FinishBench> {
  const bench = finishBench(SEED);
  await prepareFiles(bench, SEED);
  bench.tracker.failNext('deleteRef', 'permission-denied');
  return bench;
}

async function finish(bench: FinishBench, deps = bench.deps) {
  const outcome = await run(
    finishRun(deps, { slot: bench.input.slot, from: 'result', stopping: 'none' }),
  );
  return outcome.kind === 'ok' ? outcome.value : { kind: 'wait' as const, why: outcome.kind };
}

function unpostedEvents(bench: FinishBench): readonly (readonly [string, unknown])[] {
  return bench.log.events
    .filter((event) => event.event === 'trace-unposted')
    .map((event) => [event.runId ?? '', event.detail?.['why']] as const);
}

async function unpostedText(bench: FinishBench): Promise<string | undefined> {
  const read = await run(bench.files.runs.read(SAMPLE_RUN_DIR, 'trace-unposted.md'));
  return read.kind === 'ok' ? read.value : undefined;
}

describe('finish trace post: unit tests generated from this BDD description: Given a run that ends with no write because the release is unknown, When the tracker takes a post, Then the TRACE is posted once (TRP-01); When the post is refused, Then the text stays in trace-unposted.md, the event trace-unposted is logged and the run keeps tracePosted false (TRP-02); When the presence read fails, Then nothing is posted and the text is kept (TRP-03); When a crash stops the first finish, Then the second finish posts the TRACE once and logs the event trace-posted for the run (TRP-04)', () => {
  it('[TRP-01] a no-write ending tries one post and the TRACE lands once (exceptional)', async () => {
    const bench = await started();
    const end = await finish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(traces(bench)).toHaveLength(1);
    expect(traces(bench)[0]).toContain('cause: release-unknown');
  });

  it('[TRP-02] a refused post keeps the text in trace-unposted.md, logs trace-unposted and leaves tracePosted false (exceptional)', async () => {
    const bench = await started();
    bench.tracker.failNext('postComment', 'permission-denied');
    let posted: boolean | undefined;
    bench.tracker.before('postComment', () => {
      posted = bench.cell.get().slots[0]?.run?.finish.tracePosted;
    });
    await finish(bench);
    expect(traces(bench)).toStrictEqual([]);
    expect(posted).toBe(false);
    expect(await unpostedText(bench)).toContain('TRACE worker=');
    expect(unpostedEvents(bench)).toStrictEqual([[expect.any(String), 'permission-denied']]);
  });

  it('[TRP-03] a presence read that fails posts nothing and keeps the text (exceptional)', async () => {
    const probe = await started();
    await finish(probe);
    const reads = probe.tracker.calls.filter((call) => call.method === 'comments').length;
    const bench = await started();
    for (let at = 1; at < reads; at += 1) bench.tracker.before('comments', () => undefined);
    bench.tracker.before('comments', () => {
      bench.tracker.failNext('comments', 'permission-denied');
    });
    await finish(bench);
    expect(traces(bench)).toStrictEqual([]);
    expect(await unpostedText(bench)).toContain('TRACE worker=');
    expect(unpostedEvents(bench)).toStrictEqual([[expect.any(String), 'presence-unreadable']]);
  });

  it('[TRP-04] a second finish after a crash posts the TRACE once when the first post was refused (valid)', async () => {
    const bench = await started();
    bench.tracker.failNext('postComment', 'permission-denied');
    let crashed = false;
    const deps = {
      ...bench.deps,
      files: {
        ...bench.deps.files,
        write: (dir: string, name: string, text: string) => {
          if (name === RUN_FILES.ended && !crashed) {
            crashed = true;
            panic('crash');
          }
          return bench.deps.files.write(dir, name, text);
        },
      },
    };
    await finish(bench, deps);
    expect(crashed).toBe(true);
    expect(traces(bench)).toStrictEqual([]);
    await finish(bench, deps);
    expect(traces(bench)).toHaveLength(1);
    expect(
      bench.log.events.filter((event) => event.event === 'trace-posted').map((e) => e.runId),
    ).toStrictEqual([bench.log.events.find((e) => e.event === 'trace-unposted')?.runId]);
  });
});

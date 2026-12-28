import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { PullCheck, PullSnapshot, ResultEffect } from '@better-effect/zf-model';
import { DEFAULT_RETRY } from '@better-effect/zf-process-rules';
import { SAMPLE_AGENT, SAMPLE_MODEL, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { claimComment, seedBench, writeBodies } from '../src/testkit/effects-bench.ts';
import type { Bench, BenchSeed } from '../src/testkit/effects-bench.ts';
import type { EffectDeps } from '../src/effect-types.ts';
import { again, openPull, PULL, writes } from './review-kit.ts';

const RERUN: ResultEffect = { kind: 'rerun-verdict' };
const STATUS: ResultEffect = { kind: 'verdict-status', state: 'success', description: 'APPROVED' };
const BEFORE = '2026-12-24T21:57:00Z';
const APPROVED_AT = '2026-12-24T22:13:04Z';

function checkOf(name: string, status: string, at: string): PullCheck {
  const source = name === 'review/verdict' ? 'status' : 'job';
  return { name, status, link: 'https://x/runs/55', runId: 55, source, at };
}

function checksOf(job: string, status = APPROVED_AT): PullSnapshot['checks'] {
  return [checkOf('Verdict', 'failure', job), checkOf('review/verdict', 'success', status)];
}

function benchOf(patch: BenchSeed = {}, checks = checksOf(BEFORE)): Bench {
  const body = `VERDICT: APPROVED\nROUND: 1\nstage=code-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`;
  return seedBench({
    state: 'merge',
    effects: [RERUN],
    pulls: [{ ...openPull(), checks }],
    comments: [{ ...claimComment(901), body }],
    threads: { [PULL]: 0 },
    decisions: { [PULL]: 'APPROVED' },
    ...patch,
  });
}

function pairOf(patch: BenchSeed = {}): Bench {
  return benchOf({ state: 'code-review', effects: [STATUS, RERUN], ...patch });
}

function intentLine(index: number, kind: string): string {
  const receipt = { head: SAMPLE_SHA };
  return `${JSON.stringify({ index, phase: 'intent', kind, at: BEFORE, receipt })}\n`;
}

async function resumed(bench: Bench, line: string): Promise<Bench> {
  await writeBodies(bench, { 'effects.jsonl': line });
  return bench;
}

function changing(
  bench: Bench,
  when: () => boolean,
  change: (pull: PullSnapshot) => PullSnapshot | TrackerError,
): EffectDeps {
  const { tracker } = bench.deps;
  const pull = (pullNumber: number) =>
    op<{ errors: TrackerError }>('changed-pull')(async (ctx) => {
      const found = await ctx.use(tracker.pull(pullNumber));
      const next = when() ? change(found) : found;
      return next instanceof TrackerError ? ctx.fail(next) : next;
    });
  return { ...bench.deps, budgets: DEFAULT_RETRY, tracker: { ...tracker, pull } };
}

function once(counts: () => boolean = () => true): () => boolean {
  let done = false;
  return () => {
    if (done || !counts()) return false;
    done = true;
    return true;
  };
}

function stale(): TrackerError {
  return new TrackerError({
    message: 'first PR stale',
    class: 'stale',
    status: undefined,
    write: false,
  });
}

function endOf(bench: Bench, deps: EffectDeps = bench.deps) {
  return again(bench, bench.input.result.effects, deps);
}

const BAD = [
  checksOf('2026-02-30T21:57:00Z'),
  checksOf(BEFORE, '2026-02-30T22:13:04Z'),
  checksOf('0'),
];

describe('code review round 3', () => {
  it('[TMP-01] a stale first PR read with no rerun intent writes nothing', async () => {
    const benches = [
      benchOf(),
      benchOf({ effects: [RERUN, { kind: 'queue-pr' }] }),
      benchOf({ effects: [RERUN, { kind: 'queue-pr' }, { kind: 'enqueue-pr' }] }),
      benchOf({ state: 'code-review' }),
      pairOf(),
      await resumed(pairOf({ run: { effectsDone: 1 } }), intentLine(0, 'verdict-status')),
    ];
    for (const bench of benches) {
      const index = bench.input.result.effects.findIndex((each) => each.kind === 'rerun-verdict');
      const end = await endOf(bench, changing(bench, once(), stale));
      expect(end).toMatchObject({ kind: 'failed', index, cause: 'stale' });
      expect(JSON.stringify(end)).toContain('first PR stale');
      expect(writes(bench)).toStrictEqual([]);
    }
  });

  it('[TMP-02] a stale PR read after the success write ends at the re-run', async () => {
    const bench = pairOf();
    const after = once(() => writes(bench).includes('setVerdictStatus'));
    const end = await endOf(bench, changing(bench, after, stale));
    expect(end).toMatchObject({ kind: 'failed', index: 1, cause: 'stale' });
    expect(writes(bench)).toStrictEqual(['setVerdictStatus']);
  });

  it('[TMP-03] an invalid time permits no first, resumed or repeated re-run', async () => {
    for (const checks of BAD) {
      const alone = benchOf({}, checks);
      expect(await endOf(alone)).toMatchObject({ kind: 'refused', index: 0 });
      expect(writes(alone)).toStrictEqual([]);

      const resume = await resumed(benchOf({}, checks), intentLine(0, 'rerun-verdict'));
      expect(await endOf(resume)).toMatchObject({ kind: 'failed', cause: 'snapshot-unreadable' });
      expect(writes(resume)).toStrictEqual([]);

      for (const cls of ['outage', 'ambiguous-write'] as const) {
        const retry = benchOf();
        retry.tracker.failNext('rerunVerdict', cls);
        const sent = () => writes(retry).length > 0;
        const deps = changing(retry, sent, (pull) => ({ ...pull, checks }));
        expect(await endOf(retry, deps)).toMatchObject({
          kind: 'failed',
          cause: 'snapshot-unreadable',
        });
        expect(writes(retry)).toStrictEqual(['rerunVerdict']);
      }
    }
  });

  it('[TMP-04] a valid last day of February still permits the re-run', async () => {
    const bench = benchOf({}, checksOf('2026-02-28T21:57:00.000+01:00'));
    expect(await endOf(bench)).toMatchObject({ kind: 'done' });
    expect(writes(bench)).toStrictEqual(['rerunVerdict']);
  });
});

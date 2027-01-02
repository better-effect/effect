import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { ledgerOf } from '@better-effect/zf-state';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { signatureOf } from '../src/effect-applied.ts';
import { bodySigOf } from '../src/effect-normalize.ts';
import { gather } from '../src/effect-gather.ts';
import type { Gathered } from '../src/effect-gather.ts';
import { demandedRow, wantedOn } from '../src/effect-resolve.ts';
import { tableOf } from '../src/transitions.ts';
import type { RowRule } from '../src/transitions.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import {
  again,
  BODIES,
  GOOD_STATUS,
  noWhenVerdictPosted,
  PULL,
  review,
  reviewSeed,
  status,
  verdict,
  writes,
} from './review-kit.ts';

const ISSUE = SAMPLE_ISSUE;
const PLAN_READY = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const WHO = `worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;

const planReady: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: 'bodies/0.md',
};

function planSwap(row: string, to = 'plan-review'): ResultEffect {
  return { kind: 'swap-state-label', from: 'plan', to, row };
}

function codeSwap(row: string): ResultEffect {
  return { kind: 'swap-state-label', from: 'code-review', to: 'green', row };
}

function planSwapEffect(row: string): Extract<ResultEffect, { kind: 'swap-state-label' }> {
  return { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row };
}

function rowOf(key: string): RowRule {
  return {
    key,
    from: ['plan'],
    to: ['plan-review'],
    events: { kind: 'none' },
    release: 'after-swap',
    reason: undefined,
    evidence: undefined,
    labels: [],
  };
}

async function snapshotsOf(bench: Bench): Promise<readonly Gathered[]> {
  const found = await run(gather(bench.deps, bench.input));
  return found.kind === 'ok' ? [found.value] : [];
}

async function setLedger(bench: Bench, lines: readonly object[]): Promise<void> {
  await run(
    bench.files.runs.write(
      bench.runDir,
      'effects.jsonl',
      `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`,
    ),
  );
}

async function crashedAfterNormalized(bodySig: string | undefined): Promise<Bench> {
  const wrong = `VERDICT: CHANGES_REQUESTED\nROUND: 5\nstage=code-review round=5 reviewer=${SAMPLE_AGENT} model=x sha=${SAMPLE_SHA}`;
  const bench = seedBench(reviewSeed([verdict]));
  const deps = { ...bench.deps, eligibility: noWhenVerdictPosted() };
  await runBench({ ...bench, deps }, { 'bodies/verdict.md': wrong });
  const kept = ledgerLines(bench)
    .filter((entry) => entry.phase === 'intent')
    .map((entry) => (bodySig === undefined ? entry : { ...entry, bodySig }));
  await setLedger(bench, kept);
  await run(
    bench.cell.update((state) => ({
      ...state,
      slots: state.slots.map((slot) =>
        slot.run === null ? slot : { ...slot, run: { ...slot.run, effectsDone: 0 } },
      ),
    })),
  );
  return bench;
}

function ledgerLines(bench: Bench): ReturnType<typeof ledgerOf> {
  return ledgerOf(bench.files.runFiles()[`${bench.runDir}/effects.jsonl`]);
}

function eventsOf(bench: Bench, name: string): readonly unknown[] {
  return bench.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

const readyEffect: ResultEffect = {
  kind: 'comment',
  on: 'pr',
  marker: 'tests-ready',
  bodyFile: 'bodies/ready.md',
};

describe('effect resolve: unit tests generated from this BDD description: Given a result whose effect names a wrong target, a wrong row or a marker field that the director computes, When the director applies the result, Then it writes on the one right target, uses the one row that the table demands for the same from and to, writes the normalized body, signs what the model wrote and refuses what it cannot decide', () => {
  it('[RSV-01] a none comment that names the pr is written on the issue (valid)', async () => {
    const bench = seedBench({
      state: 'plan',
      effects: [{ kind: 'comment', on: 'pr', marker: 'none', bodyFile: 'bodies/0.md' }],
    });
    const end = await runBench(bench, { 'bodies/0.md': 'a note' });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(bench.tracker.commentsOf(ISSUE).map((comment) => comment.body)).toContain('a note');
    expect(eventsOf(bench, 'effect-retargeted')).toStrictEqual([
      { replaced: ['effect 0: on pr -> issue'] },
    ]);
  });

  it('[RSV-02] a verdict in code review that names the issue is written on the pr (valid)', async () => {
    const wrongOn: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: 'verdict-changes-requested',
      bodyFile: 'bodies/verdict.md',
    };
    const body = `VERDICT: CHANGES_REQUESTED\nROUND: 1\nstage=code-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`;
    const bench = seedBench(reviewSeed([wrongOn]));
    const end = await runBench(bench, { 'bodies/verdict.md': body });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(bench.tracker.commentsOf(PULL).map((comment) => comment.body)).toStrictEqual([body]);
  });

  it('[RSV-03] the target of a marker is the issue except for a verdict in red or code review (valid)', () => {
    expect(wantedOn('none', 'plan')).toBe('issue');
    expect(wantedOn('tests-ready', 'red')).toBe('issue');
    expect(wantedOn('verdict-approved', 'plan-review')).toBe('issue');
    expect(wantedOn('verdict-approved', 'red-review')).toBe('pr');
    expect(wantedOn('verdict-changes-requested', 'code-review')).toBe('pr');
    expect(wantedOn('verdict-approved', 'green')).toBe('issue');
  });

  it('[RSV-04] a comment with an unknown marker keeps its target and is refused (invalid)', async () => {
    const bench = seedBench({
      state: 'plan',
      effects: [{ kind: 'comment', on: 'pr', marker: 'no-such-marker', bodyFile: 'bodies/0.md' }],
    });
    const end = await runBench(bench, { 'bodies/0.md': 'x' });
    expect(end).toMatchObject({ kind: 'refused', index: 0 });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RSV-05] a wrong row with the from, to, release and reason of the one row that the table demands is replaced by that row (valid)', async () => {
    const bench = seedBench(
      reviewSeed([review, verdict, status(GOOD_STATUS), codeSwap('code-open-threads')]),
    );
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 4 });
    expect(bench.tracker.issueOf(ISSUE)?.labels).toContain('stage:green');
    expect(eventsOf(bench, 'effect-resolved')).toStrictEqual([
      { replaced: ['swap row code-open-threads -> code-changes'] },
    ]);
  });

  it('[RSV-06] a demanded row that releases before the swap is never used for a row that releases after it, and an effect after the swap is never written after the release (invalid)', async () => {
    const note: ResultEffect = {
      kind: 'comment',
      on: 'issue',
      marker: 'none',
      bodyFile: 'bodies/note.md',
    };
    const bench = seedBench({
      state: 'plan',
      effects: [planReady, planSwap('plan-verify'), note],
    });
    const end = await runBench(bench, { 'bodies/0.md': PLAN_READY, 'bodies/note.md': 'a note' });
    expect(end).toMatchObject({ kind: 'refused', index: 1 });
    expect(bench.releases).toStrictEqual([]);
    expect(bench.tracker.commentsOf(ISSUE).map((comment) => comment.body)).not.toContain('a note');
    expect(eventsOf(bench, 'effect-resolved')).toStrictEqual([]);
  });

  it('[RSV-07] a wrong row whose to differs from every row that fits is refused as before (invalid)', async () => {
    const bench = seedBench({
      state: 'plan',
      effects: [planReady, planSwap('plan-handoff', 'merge')],
    });
    const end = await runBench(bench, { 'bodies/0.md': PLAN_READY });
    expect(end).toMatchObject({ kind: 'refused', index: 1 });
    expect(writes(bench)).not.toContain('swapLabel');
  });

  it('[RSV-08] a swap with no named row that exists and no row that fits is refused (invalid)', async () => {
    const bench = seedBench({
      state: 'plan',
      effects: [planReady, planSwap('no-such-row', 'green')],
    });
    const end = await runBench(bench, { 'bodies/0.md': PLAN_READY });
    expect(end).toMatchObject({ kind: 'refused', index: 1 });
  });

  it('[RSV-09] a swap that is already done is not resolved again (exceptional)', async () => {
    const bench = seedBench({
      state: 'plan',
      effects: [planReady, planSwap('plan-verify')],
      run: { effectsDone: 2 },
    });
    const end = await runBench(bench, { 'bodies/0.md': PLAN_READY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(eventsOf(bench, 'effect-resolved')).toStrictEqual([]);
  });

  it('[RSV-10] a RED READY with wrong fields is written with the fields of the director, on the issue, and the replacement is logged (valid)', async () => {
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [{ kind: 'push' }, readyEffect],
      run: { head: 'none' },
    });
    const end = await runBench(bench, {
      'bodies/ready.md': 'RED READY round=4 worker=x model=y sha=none\n\nfailing cases',
    });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    const posted = bench.tracker
      .commentsOf(ISSUE)
      .map((comment) => comment.body)
      .filter((body) => body.startsWith('RED READY'));
    expect(posted).toStrictEqual([`RED READY round=1 ${WHO} sha=${SAMPLE_SHA}\n\nfailing cases`]);
    expect(eventsOf(bench, 'effect-normalized')).toStrictEqual([
      {
        index: 1,
        replaced: [
          'round: 4 -> 1',
          `worker: x -> ${SAMPLE_AGENT}`,
          `model: y -> ${SAMPLE_MODEL}`,
          `sha: none -> ${SAMPLE_SHA}`,
        ],
      },
    ]);
  });

  it('[RSV-11] a ready marker before a push that gives the head is accepted by the up front phase and gets the head in the write phase (valid)', async () => {
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [{ kind: 'push' }, readyEffect],
      run: { head: 'none' },
    });
    const end = await runBench(bench, { 'bodies/ready.md': 'RED READY' });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench)).toStrictEqual(['postComment']);
    const posted = bench.tracker
      .commentsOf(ISSUE)
      .map((comment) => comment.body)
      .filter((body) => body.startsWith('RED READY'));
    expect(posted).toStrictEqual([`RED READY round=1 ${WHO} sha=${SAMPLE_SHA}`]);
  });

  it('[RSV-12] the ledger signs the effect and the body that the model wrote, and keeps the signature of the written body (valid)', async () => {
    const bench = seedBench({
      state: 'red',
      labels: ['stage:red'],
      effects: [{ kind: 'push' }, readyEffect],
      run: { head: 'none' },
    });
    const raw = 'RED READY round=4 worker=x model=y sha=none';
    await runBench(bench, { 'bodies/ready.md': raw });
    const intent = ledgerLines(bench).find(
      (entry) => entry.index === 1 && entry.phase === 'intent',
    );
    const expected = await run(signatureOf(bench.deps, bench.input, readyEffect));
    expect(intent?.sig).toBe(expected.kind === 'ok' ? expected.value : undefined);
    expect(intent?.bodySig).toBe(bodySigOf(`RED READY round=1 ${WHO} sha=${SAMPLE_SHA}`));
  });

  it('[RSV-13] a body that needs no replacement has no body signature in the ledger (valid)', async () => {
    const bench = seedBench({ state: 'plan', effects: [planReady] });
    await runBench(bench, { 'bodies/0.md': PLAN_READY });
    const intent = ledgerLines(bench).find((entry) => entry.phase === 'intent');
    expect(intent?.bodySig).toBeUndefined();
  });

  it('[RSV-14] a resume after a normalized comment that landed finds the comment by the body signature and writes nothing twice (exceptional)', async () => {
    const bench = await crashedAfterNormalized(undefined);
    const before = writes(bench);
    const end = await again(bench, [verdict]);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench)).toStrictEqual(before);
    expect(bench.tracker.commentsOf(PULL)).toHaveLength(1);
  });

  it('[RSV-15] a resume whose intent has a signature of another body is refused with no write (invalid)', async () => {
    const bench = seedBench({ state: 'plan', effects: [planReady] });
    await run(bench.files.runs.write(bench.runDir, 'bodies/0.md', 'RED READY round=1'));
    await run(
      bench.files.runs.write(
        bench.runDir,
        'effects.jsonl',
        `${JSON.stringify({ index: 0, phase: 'intent', kind: 'comment', at: '2026-12-18T10:00:00Z', receipt: {}, sig: 'f'.repeat(64), bodySig: 'e'.repeat(64) })}\n`,
      ),
    );
    const end = await again(bench, [planReady]);
    expect(end).toMatchObject({ kind: 'refused', index: 0 });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RSV-16] the same resume with another body signature in the ledger does not find the comment and writes again, so only the body signature decides (invalid)', async () => {
    const bench = await crashedAfterNormalized('e'.repeat(64));
    const before = writes(bench);
    const end = await again(bench, [verdict]);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench)).toStrictEqual([...before, 'postComment']);
  });

  it('[RSV-17] an old ledger line with a signature and no body signature finds the comment that holds the raw body of the model (valid)', async () => {
    const bench = seedBench(reviewSeed([verdict]));
    const deps = { ...bench.deps, eligibility: noWhenVerdictPosted() };
    await runBench({ ...bench, deps }, BODIES);
    const kept = ledgerLines(bench)
      .filter((entry) => entry.phase === 'intent')
      .map((entry) =>
        Object.fromEntries(Object.entries(entry).filter(([name]) => name !== 'bodySig')),
      );
    await setLedger(bench, kept);
    const before = writes(bench);
    const end = await again(bench, [verdict]);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench)).toStrictEqual(before);
  });

  it('[RSV-18] more than one row fits and the named row is missing: no row is used (exceptional)', async () => {
    const snaps = await snapshotsOf(seedBench({ state: 'plan', effects: [] }));
    expect(snaps).toHaveLength(1);
    for (const g of snaps) {
      const two = demandedRow(planSwapEffect('zzz'), g, [], {
        table: tableOf([rowOf('row-a'), rowOf('row-b')]),
      });
      expect(two.row).toBe('zzz');
      const one = demandedRow(planSwapEffect('zzz'), g, [], {
        table: tableOf([rowOf('row-a')]),
      });
      expect(one.row).toBe('row-a');
    }
  });

  it('[RSV-19] a row that fits but releases before the swap, or with another reason, is not used for a named row that fails (invalid)', async () => {
    const snaps = await snapshotsOf(seedBench({ state: 'plan', effects: [] }));
    expect(snaps).toHaveLength(1);
    const named: RowRule = {
      ...rowOf('row-named'),
      events: { kind: 'all', markers: ['plan-ready'] },
    };
    for (const g of snaps) {
      const pick = (fit: RowRule): string =>
        demandedRow(planSwapEffect('row-named'), g, [], { table: tableOf([fit, named]) }).row;
      expect(pick({ ...rowOf('row-a'), release: 'before-swap' })).toBe('row-named');
      expect(pick({ ...rowOf('row-a'), reason: 'handoff' })).toBe('row-named');
      expect(pick(rowOf('row-a'))).toBe('row-a');
    }
  });
});

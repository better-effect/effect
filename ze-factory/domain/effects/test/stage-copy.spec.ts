import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { PullSnapshot, ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_SHA } from '@better-effect/zf-testkit';
import { readLedger } from '../src/effects.ts';
import { runBench, runOf, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench, BenchSeed } from '../src/testkit/effects-bench.ts';

const ISSUE = SAMPLE_ISSUE;
const BODY = 'bodies/0.md';
const PULL = 50;
const CLOSES = `Closes #${String(ISSUE)}\nThe change.`;
const SWAP: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan',
  to: 'plan-review',
  row: 'plan-handoff',
};
const READY: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: BODY,
};
const PLAN_READY = 'PLAN READY round=1 planner=octo model=m';

function pullOf(patch: Partial<PullSnapshot> = {}): PullSnapshot {
  return {
    number: PULL,
    title: 'pull',
    url: 'https://github.com/octo/repo/pull/50',
    body: CLOSES,
    draft: false,
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(ISSUE)}`,
    headSha: SAMPLE_SHA,
    headRepository: 'octo/repo',
    trusted: true,
    checks: [],
    reviews: [],
    reviewComments: [],
    ...patch,
  };
}

function swapSeed(patch: BenchSeed = {}): BenchSeed {
  return {
    state: 'plan',
    effects: [READY, SWAP],
    pulls: [pullOf()],
    pullLabels: { [PULL]: ['stage:plan', 'scope:tools'] },
    ...patch,
  };
}

function methods(bench: Bench): readonly string[] {
  return bench.tracker.calls.map((call) => call.method);
}

function stageCalls(bench: Bench): readonly string[] {
  return methods(bench).filter((name) => name === 'pullLabels' || name === 'labelPull');
}

async function ledgerLines(bench: Bench): Promise<readonly string[]> {
  const ledger = await run(readLedger(bench.files.runs, bench.runDir));
  return ledger.kind === 'ok'
    ? ledger.value.map((entry) => `${String(entry.index)}:${entry.phase}`)
    : [];
}

describe('stage copy after a write: unit tests generated from this BDD description: Given a result with a swap or an open PR and an issue whose open PR starts with Closes #<n>, When runEffects writes the effect, Then the runner copies the stage label of the issue to the PR after the done line, keeps the other labels, copies again on a resume whose write landed, and a failed copy leaves the swap, the ledger and the end of the run as they were', () => {
  it('[EFSC-01] a swap sets the new stage label on the PR, removes the old one, keeps scope:tools, logs stage-copied, and the ledger holds only the four lines of the two effects (valid)', async () => {
    const bench = seedBench(swapSeed());
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(bench.tracker.pullLabelsOf(PULL)).toStrictEqual(['scope:tools', 'stage:plan-review']);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan-review']);
    expect(bench.log.events.filter((event) => event.event === 'stage-copied')).toHaveLength(1);
    expect(await ledgerLines(bench)).toStrictEqual(['0:intent', '0:done', '1:intent', '1:done']);
  });

  it('[EFSC-02] an opened PR of a red run gets stage:red, and openPull comes before issue, pullLabels and labelPull (valid)', async () => {
    const bench = seedBench({
      state: 'red',
      effects: [{ kind: 'open-pr', draft: true, bodyFile: BODY }],
    });
    const end = await runBench(bench, { [BODY]: `${CLOSES}\nThe tests.` });
    expect(end).toMatchObject({ kind: 'done' });
    const order = methods(bench);
    const opened = order.indexOf('openPull');
    expect(opened).toBeGreaterThanOrEqual(0);
    expect(
      order.slice(opened).filter((name) => ['issue', 'pullLabels', 'labelPull'].includes(name)),
    ).toStrictEqual(['issue', 'pullLabels', 'labelPull']);
    const pull = runOf(bench)?.pull ?? -1;
    expect(bench.tracker.pullLabelsOf(pull)).toStrictEqual(['stage:red']);
  });

  it('[EFSC-03] a PR that already holds the new label gets a pullLabels read and no labelPull (valid)', async () => {
    const bench = seedBench(swapSeed({ pullLabels: { [PULL]: ['stage:plan-review'] } }));
    await runBench(bench, { [BODY]: PLAN_READY });
    expect(stageCalls(bench)).toStrictEqual(['pullLabels']);
    expect(bench.log.events.filter((event) => event.event.startsWith('stage-copy'))).toStrictEqual(
      [],
    );
  });

  it('[EFSC-04] [regression] a PR with no Closes #<n> line gets no labelPull, and stage-copy-skipped names not-closing (invalid)', async () => {
    const bench = seedBench(
      swapSeed({ pulls: [pullOf({ body: `Text\nRefs #${String(ISSUE)}` })] }),
    );
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(stageCalls(bench)).toStrictEqual(['pullLabels']);
    expect(
      bench.log.events.find((event) => event.event === 'stage-copy-skipped')?.detail,
    ).toMatchObject({
      why: 'not-closing',
    });
    expect(bench.tracker.pullLabelsOf(PULL)).toStrictEqual(['stage:plan', 'scope:tools']);
  });

  it('[EFSC-05] an issue with no open PR gets no pullLabels and no labelPull call (invalid)', async () => {
    const bench = seedBench({ state: 'plan', effects: [READY, SWAP] });
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(stageCalls(bench)).toStrictEqual([]);
  });

  it('[EFSC-06] a labelPull outage ends the run done with effectsDone 2, the issue holds the new label, the ledger has no extra line, and stage-copy-failed names outage (exceptional)', async () => {
    const bench = seedBench(swapSeed());
    bench.tracker.failNext('labelPull', 'outage');
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan-review']);
    expect(await ledgerLines(bench)).toStrictEqual(['0:intent', '0:done', '1:intent', '1:done']);
    expect(
      bench.log.events.find((event) => event.event === 'stage-copy-failed')?.detail,
    ).toMatchObject({
      class: 'outage',
      source: 'swap',
    });
    expect(bench.tracker.pullLabelsOf(PULL)).toStrictEqual(['stage:plan', 'scope:tools']);
  });

  it('[EFSC-07] a failed pullLabels read ends the run done and writes nothing on the PR (exceptional)', async () => {
    const bench = seedBench(swapSeed());
    bench.tracker.failNext('pullLabels', 'outage');
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(stageCalls(bench)).toStrictEqual(['pullLabels']);
    expect(bench.tracker.pullLabelsOf(PULL)).toStrictEqual(['stage:plan', 'scope:tools']);
  });

  it('[EFSC-08] a resumed swap with an intent line whose write landed calls no swapLabel and sets the label on the PR (valid)', async () => {
    const bench = seedBench(swapSeed({ effects: [SWAP], labels: ['stage:plan-review'] }));
    await run(
      bench.files.runs.write(
        bench.runDir,
        'effects.jsonl',
        `${JSON.stringify({ index: 0, phase: 'intent', kind: 'swap-state-label', at: 't', receipt: {} })}\n`,
      ),
    );
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done' });
    expect(methods(bench)).not.toContain('swapLabel');
    expect(bench.tracker.pullLabelsOf(PULL)).toStrictEqual(['scope:tools', 'stage:plan-review']);
  });
});

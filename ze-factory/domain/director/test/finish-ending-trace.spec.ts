import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ResultFile } from '@better-effect/zf-model';
import { gapUsage } from '@better-effect/zf-model';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_PRICE_DATE,
  SAMPLE_RUN,
} from '@better-effect/zf-testkit';
import { SAMPLE_RECORD } from '@better-effect/zf-process-rules/testkit';
import { traceBody } from '../src/finish-trace.ts';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const PLAN_READY = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const TRACE: ResultFile['trace'] = {
  read: ['ai-sdlc/common-knowledge/a.md'],
  offPath: [{ kind: 'guess', file: 'b.md', missing: 'the rule' }],
};
const readyComment: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: 'bodies/0.md',
};
const handoffSwap: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan',
  to: 'plan-review',
  row: 'plan-handoff',
};

async function finished(seed: FinishSeed, bodies: Record<string, string> = {}) {
  const bench: FinishBench = finishBench(seed);
  await prepareFiles(bench, seed, bodies);
  const end = await runFinish(bench);
  return { bench, end };
}

function traceOf(bench: FinishBench): string {
  return (
    bench.tracker
      .commentsOf(SAMPLE_ISSUE)
      .map((comment) => comment.body)
      .find((body) => body.startsWith('TRACE')) ?? ''
  );
}

function traceFields(summary: string | undefined): string {
  return traceBody({
    agentId: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    runId: SAMPLE_RUN,
    outcome: 'handed-off',
    offPath: [],
    usage: { ...gapUsage('no-telemetry', SAMPLE_PRICE_DATE), cost: 3 },
    record: SAMPLE_RECORD,
    steps: [],
    read: [],
    selfCheck: 'clean',
    cause: undefined,
    summary,
    kept: [],
    route: undefined,
    retry: undefined,
    stop: undefined,
    processFolder: 'ai-sdlc',
  });
}

describe('finish ending trace: unit tests generated from this BDD description: Given a valid result of a model, When the run ends for a reason of the runner (the gate round limit, a refused effect), Then the TRACE keeps the read list and the off-path lines of the result (TSM-01, TSM-02); When the run hands off, Then the TRACE holds the summary on one line, cut at 500 characters (TSM-03, TSM-04); Given a no-model run, Then the TRACE has no summary line (TSM-05)', () => {
  it('[TSM-01] a gate follow-up limit end keeps the read list and the off-path lines of the result (valid)', async () => {
    const stdout =
      'build-lint  1.0s  FAIL\naffected  1.0s  ok\nrepository  1.0s  ok\nno-stubs  1.0s  ok';
    const { bench, end } = await finished({
      state: 'green',
      effects: [{ kind: 'push' }],
      result: { outcome: 'handed-off', releaseReason: 'waiting', trace: TRACE },
      run: { gateRounds: 3 },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }, { match: ['git', 'rev-list'] }],
    });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(traceOf(bench)).toContain('read: common-knowledge/a.md');
    expect(traceOf(bench)).toContain('guess in b.md: the rule');
  });

  it('[TSM-02] an effect refusal after the release keeps the read list and the off-path lines (valid)', async () => {
    const { bench, end } = await finished(
      {
        state: 'plan',
        effects: [readyComment, handoffSwap],
        result: { outcome: 'handed-off', releaseReason: 'handoff', trace: TRACE },
        run: { gateRounds: 3 },
      },
      { 'bodies/0.md': `${PLAN_READY} {{issue:nope}}` },
    );
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(traceOf(bench)).toContain('read: common-knowledge/a.md');
    expect(traceOf(bench)).toContain('guess in b.md: the rule');
  });

  it('[TSM-03] a handed-off run holds the summary of the result on one line after the cause (valid)', async () => {
    const { bench } = await finished(
      {
        state: 'plan',
        effects: [readyComment, handoffSwap],
        result: {
          outcome: 'handed-off',
          releaseReason: 'handoff',
          summary: 'The plan is ready.\r\nIt has 3 steps.',
          trace: TRACE,
        },
      },
      { 'bodies/0.md': PLAN_READY },
    );
    expect(traceOf(bench)).toContain('\nsummary: The plan is ready. It has 3 steps.');
  });

  it('[TSM-04] a summary with newlines and 600 characters becomes one line of 500 characters and a cut mark (invalid)', () => {
    const text = traceFields(`a\n\n  b${'x'.repeat(600)}`);
    const line = text.split('\n').find((each) => each.startsWith('summary: ')) ?? '';
    expect(line).toBe(`summary: a b${'x'.repeat(492)}[cut]`);
    expect(line).toHaveLength('summary: '.length + 500);
    expect(text.split('\n').filter((each) => each.startsWith('summary:'))).toHaveLength(1);
  });

  it('[TSM-05] a no-model run has no summary line, and a trace with no summary has none (exceptional)', async () => {
    const bench = finishBench({ state: 'decide', labels: ['stage:decide'] });
    await prepareFiles(bench, {});
    await runFinish(bench, {
      from: 'made',
      made: {
        outcome: 'blocked',
        releaseReason: 'blocked',
        effects: [{ kind: 'add-label', label: 'wait:owner' }],
        routeLine: 'blocked by a dependency',
        read: [],
      },
    });
    expect(traceOf(bench)).not.toContain('summary:');
    expect(traceFields(undefined)).not.toContain('summary:');
  });
});

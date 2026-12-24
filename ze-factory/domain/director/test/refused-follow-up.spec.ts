import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gapUsage } from '@better-effect/zf-model';
import type { ResultEffect } from '@better-effect/zf-model';
import { writeRoundFollowUp } from '@better-effect/zf-work-order';
import { runFilesOf } from '@better-effect/zf-state';
import { roundOrFail } from '../src/finish-common.ts';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import {
  fakeFiles,
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_PRICE_DATE,
  SAMPLE_RUN_DIR,
  sampleOrder,
  sampleRun,
} from '@better-effect/zf-testkit';

const PLAN_READY = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const first: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: 'bodies/0.md',
};
const second: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: 'bodies/1.md',
};

const handoffSwap: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan',
  to: 'plan-review',
  row: 'plan-handoff',
};

function seedOf(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects: [first, handoffSwap],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    ...patch,
  };
}

async function started(
  seed: FinishSeed,
  bodies: Readonly<Record<string, string>> = {},
): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, bodies);
  return bench;
}

function endedOf(bench: FinishBench): Readonly<Record<string, unknown>> | undefined {
  return bench.log.events.findLast((event) => event.event === 'run-ended')?.detail;
}

describe('refused follow-up: unit tests generated from this BDD description: Given a result that the finish refuses, an effect that is refused after some effects are done, a worktree that is not clean, or a failed gate, When the finish asks for a follow-up, Then a refusal is asked as the kind refused with the count of effects that are done, a gate stays the kind gate, and the written text says so', () => {
  it('[ADRF-01] a result that does not parse is a refused follow-up with no effect done (invalid)', async () => {
    const bench = await started(seedOf({ resultText: JSON.stringify({ version: 1, runId: 'x' }) }));
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]).toMatchObject({ kind: 'refused', effectsDone: 0 });
  });

  it('[ADRF-02] the first effect that is refused is a refused follow-up with no effect done (invalid)', async () => {
    const bench = await started(seedOf(), { 'bodies/0.md': `${PLAN_READY} {{issue:nope}}` });
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]).toMatchObject({ kind: 'refused', effectsDone: 0 });
    expect(bench.followUps[0]?.lines[0]).toContain('effect 0 (comment) was refused');
  });

  it('[ADRF-03] the second effect that is refused is a refused follow-up with one effect done (valid)', async () => {
    const bench = await started(seedOf({ effects: [first, second, handoffSwap] }), {
      'bodies/0.md': PLAN_READY,
      'bodies/1.md': `${PLAN_READY} {{issue:nope}}`,
    });
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]).toMatchObject({ kind: 'refused', effectsDone: 1 });
  });

  it('[ADRF-04] a worktree that is not clean at the release is a refused follow-up (exceptional)', async () => {
    const rules = [
      {
        match: ['node', '--conditions=@better-effect/source'],
        output: {
          code: 1,
          stdout: 'worker-report: not clean (/work/wt)\n  files not committed: 1',
        },
      },
    ];
    const bench = await started(
      seedOf({
        effects: [],
        result: { outcome: 'completed', releaseReason: 'done' },
        rules,
      }),
    );
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.kind).toBe('refused');
  });

  it('[ADRF-05] the writer gives a refused follow-up the text of a refusal and a gate follow-up the text of a gate (valid)', async () => {
    const files = fakeFiles({});
    const order = sampleOrder();
    const runs = runFilesOf(files.runs);
    const record = sampleRun({ gateRounds: 1, runDir: SAMPLE_RUN_DIR });
    const refused = await run(
      writeRoundFollowUp(runs, order, record, {
        kind: 'refused',
        lines: ['effect 1 (comment) was refused: no body.'],
        files: [],
        effectsDone: 1,
      }),
    );
    const gate = await run(
      writeRoundFollowUp(runs, order, record, {
        kind: 'gate',
        lines: ['The gate lint failed: x'],
        files: [{ name: 'log-0', path: '/l.log', what: 'the log' }],
        effectsDone: 0,
      }),
    );
    expect(refused.kind).toBe('ok');
    expect(gate.kind).toBe('ok');
    const texts = Object.values(files.runFiles()).join('\n---\n');
    expect(texts).toContain('Your result was refused: effect 1 (comment) was refused: no body.');
    expect(texts).toContain('The first 1 effects are done');
    expect(texts).toContain('The gate `gate` failed after your result (round 1 of');
    expect(texts).toContain('- The gate lint failed: x. Logs: `/l.log`.');
  });
  it('[ADRF-06] the run-ended event of a run that ends on its last refused effect carries the message of the refusal (invalid)', async () => {
    const bench = await started(seedOf({ run: { gateRounds: 3 } }), {
      'bodies/0.md': `${PLAN_READY} {{issue:nope}}`,
    });
    expect(await runFinish(bench)).toMatchObject({
      kind: 'finished',
      summary: { outcome: 'failed' },
    });
    expect(endedOf(bench)).toMatchObject({
      outcome: 'failed',
      cause: 'effect-refused',
      reason: 'effect 0 (comment) was refused: unresolved placeholders {{issue:nope}}.',
      at: endedOf(bench)?.['at'],
    });
  });

  it('[ADRF-09] the run-ended event of a run that a release request fails carries the reason of the request, and has none when the request has none (valid, exceptional)', async () => {
    const reasoned = await started(seedOf());
    await runFinish(reasoned, {
      from: 'release',
      outcome: 'failed',
      cause: 'start-exited',
      reason: 'Error: the harness refused its words',
    });
    expect(endedOf(reasoned)).toMatchObject({
      outcome: 'failed',
      cause: 'start-exited',
      reason: 'Error: the harness refused its words',
      at: endedOf(reasoned)?.['at'],
    });
    const plain = await started(seedOf());
    await runFinish(plain, { from: 'release', outcome: 'failed', cause: 'session-not-ready' });
    expect(endedOf(plain)).toMatchObject({
      outcome: 'failed',
      cause: 'session-not-ready',
      reason: null,
      at: endedOf(plain)?.['at'],
    });
  });

  it('[ADRF-07] the run-ended event of a run that ends on a result file that is refused carries the problems (invalid)', async () => {
    const bench = await started(
      seedOf({ resultText: JSON.stringify({ version: 1, runId: 'x' }), run: { intakeRounds: 5 } }),
    );
    expect(await runFinish(bench)).toMatchObject({
      kind: 'finished',
      summary: { outcome: 'failed' },
    });
    const ended = endedOf(bench);
    expect(ended?.['cause']).toBe('result-invalid');
    expect(ended?.['reason']).toBe(
      [
        'Your result file has 5 problems (result round 6 of 5). Fix each one and write result.json again:',
        '- : missing required property outcome',
        '- : missing required property step',
        '- : missing required property summary',
        '- : missing required property effects',
        '- : missing required property trace',
      ].join('\n'),
    );
  });

  it('[ADRF-08] the run-ended event of a run that ends with no refusal has a reason of null (valid)', async () => {
    const bench = await started(
      seedOf({ effects: [], result: { outcome: 'handed-off', releaseReason: 'waiting' } }),
    );
    expect(await runFinish(bench)).toMatchObject({
      kind: 'finished',
      summary: { outcome: 'handed-off' },
    });
    expect(endedOf(bench)?.['reason']).toBeNull();
  });
  it('[ADRF-10] the run-ended event names the state, the issue, the harness, the model and the tokens of the run, and the tokens are null when the usage is unknown (valid, exceptional)', async () => {
    const counted = await started(seedOf());
    await runFinish(counted, { from: 'release', outcome: 'failed', cause: 'session-not-ready' });
    expect(endedOf(counted)).toStrictEqual({
      outcome: 'failed',
      cause: 'session-not-ready',
      reason: null,
      at: endedOf(counted)?.['at'],
      state: 'plan',
      issue: 3562,
      harness: 'claude',
      model: 'claude-sonnet-5-5',
      tokens: 100,
      tokensIn: 100,
      tokensCached: 0,
      tokensOut: 0,
      cost: 1,
      price: SAMPLE_PRICE_DATE,
      usage: 'reported',
    });
    const unknown = await started(seedOf({ usage: gapUsage('no-telemetry', SAMPLE_PRICE_DATE) }));
    await runFinish(unknown, { from: 'release', outcome: 'failed', cause: 'session-not-ready' });
    expect(endedOf(unknown)?.['tokens']).toBeNull();
  });

  it('[ADRF-20] roundOrFail passes the gate findings to the follow-up writer unchanged (valid)', async () => {
    const bench = await started(seedOf());
    const gate = {
      name: 'lint',
      findings: [{ what: 'a rule broke', logs: ['/l/lint.log'], exit: '1' }],
    };
    const step = await run(
      roundOrFail(bench.deps, bench.input.slot, bench.input.run, {
        cause: 'gate-failed: lint',
        lines: ['The gate lint failed: x'],
        files: [],
        gate,
      }),
    );
    expect(step.kind).toBe('ok');
    expect(bench.followUps[0]?.gate).toStrictEqual(gate);
    const plain = await started(seedOf());
    await run(
      roundOrFail(plain.deps, plain.input.slot, plain.input.run, {
        cause: 'gate-failed: lint',
        lines: ['The gate lint failed: x'],
        files: [],
      }),
    );
    expect(plain.followUps[0]?.gate).toBeUndefined();
  });

  it('[ADRF-21] the written follow-up text names the gate and the findings that the stage passes, and falls back to the lines with no findings (valid)', async () => {
    const input = {
      kind: 'gate' as const,
      lines: ['The gate lint failed: x'],
      files: [{ name: 'log-0', path: '/l.log', what: 'the log' }],
      effectsDone: 0,
    };
    const written = async (gate: boolean): Promise<string> => {
      const files = fakeFiles({});
      const record = sampleRun({ gateRounds: 1, runDir: SAMPLE_RUN_DIR });
      const result = await run(
        writeRoundFollowUp(runFilesOf(files.runs), sampleOrder(), record, {
          ...input,
          ...(gate
            ? { gate: { name: 'lint', findings: [{ what: 'w', logs: ['/l'], exit: '1' }] } }
            : {}),
        }),
      );
      expect(result.kind).toBe('ok');
      return Object.values(files.runFiles()).join('\n---\n');
    };
    const withFindings = await written(true);
    expect(withFindings).toContain('The gate `lint` failed after your result');
    expect(withFindings).toContain('- w. Logs: `/l`.\n  1');
    expect(await written(false)).toContain('- The gate lint failed: x. Logs: `/l.log`.');
  });
});

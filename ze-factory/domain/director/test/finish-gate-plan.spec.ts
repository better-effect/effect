import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import type { ResultEffect } from '@better-effect/zf-model';
import { planGateWanted } from '../src/finish-gate-plan.ts';
import {
  finishBench,
  PLAN_BASE_TOOL,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BODY = 'bodies/0.md';
const NEW_BODY = 'bodies/1.md';
const PLAN_TEXT = '# the plan\nBase: 7566a135\n';
const readyComment: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: BODY,
};
const editBody: ResultEffect = { kind: 'edit-issue-body', bodyFile: NEW_BODY };
const handoffSwap: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan',
  to: 'plan-review',
  row: 'plan-handoff',
};
const READY = 'PLAN READY round=1 planner=claude model=claude-sonnet-5-5';
const CHANGED = [
  'plan-base-check: 1 listed file changed on main since the plan base 67508cc3.',
  'Fix: read each file on origin/main, update its block in the plan, then set "Base:" to the new sha.',
  '  .changeset/lint.md (changed in #3545)',
].join('\n');

function seedOf(effects: readonly ResultEffect[], patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    ...patch,
  };
}

function ruleOf(code: number, stdout: string): NonNullable<FinishSeed['rules']>[number] {
  return {
    match: ['node', '--conditions=@better-effect/source', PLAN_BASE_TOOL],
    output: { code, stdout },
  };
}

async function started(seed: FinishSeed, bodies: Record<string, string>): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, bodies);
  return bench;
}

const CLOSED_FILE = 'config/closed.json';
const CLOSED_LIST = JSON.stringify({ folders: [{ folder: 'old/', instead: 'Use packages/a.' }] });
const CLOSED_BODIES = { [BODY]: READY, [NEW_BODY]: `${PLAN_TEXT}\n### old/new.ts (new)\n` };

const closedGit = { git: { files: { [`origin/main:${CLOSED_FILE}`]: CLOSED_LIST } } };

function closedSeed(patch: FinishSeed = {}): FinishSeed {
  return seedOf([editBody, readyComment, handoffSwap], {
    closedFolders: CLOSED_FILE,
    ...closedGit,
    ...patch,
  });
}

function toolCalls(bench: FinishBench): readonly (readonly string[])[] {
  return bench.exec.calls
    .filter((call) => call.args.includes(PLAN_BASE_TOOL))
    .map((call) => call.args);
}

function lastBody(bench: FinishBench): string {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '';
}

describe('the plan-base gate in the finish: unit tests generated from this BDD description: Given a plan run whose result hands the plan off, When the finish reaches the gate stage, Then the check runs on a copy of the new body file in the run folder, or on the saved issue body when the result edits none (GPD-01, GPD-02), runs nothing for a result with no hand-off swap or a state other than plan (GPD-03, GPD-04), turns a listed change into a plan-base follow-up before any effect is done (GPD-05), carries the number of effects of earlier rounds that are done into that follow-up (GPD-05B), turns an oversize body file into a follow-up and reads a saved body of 65536 characters of 4 bytes with its header (GPD-06, GPD-06B), ends a broken tool as a gate-tool-fault (GPD-07), and wants the check only for an unfinished hand-off swap (GPD-08), and with a list of closed folders the same follow-up also names a planned new file of a closed folder (GPD-09), the plan-base check stays alone with no list (GPD-10), and a list that cannot be read lets the hand-off go with a note (GPD-11)', () => {
  it('[GPD-01] a hand-off that edits the body runs the check on a copy of that body file (valid)', async () => {
    const bench = await started(seedOf([editBody, readyComment, handoffSwap]), {
      [BODY]: READY,
      [NEW_BODY]: PLAN_TEXT,
    });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    const copy = `${SAMPLE_RUN_DIR}/logs/plan-base-1.md`;
    expect(toolCalls(bench).map((args) => args.at(-1))).toStrictEqual([copy]);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan-review']);
  });

  it('[GPD-02] a hand-off with no body edit runs the check on the saved inputs/issue.md (valid)', async () => {
    const bench = await started(seedOf([readyComment, handoffSwap]), { [BODY]: READY });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(toolCalls(bench)).toHaveLength(1);
  });

  it('[GPD-03] a plan result with no hand-off swap runs no check (valid)', async () => {
    const bench = await started(
      seedOf([], { result: { outcome: 'completed', releaseReason: 'done' } }),
      {},
    );
    await runFinish(bench);
    expect(toolCalls(bench)).toStrictEqual([]);
  });

  it('[GPD-04] a result of another state runs no plan-base check (valid)', async () => {
    const bench = await started(
      seedOf([], { state: 'red', result: { outcome: 'completed', releaseReason: 'done' } }),
      {},
    );
    await runFinish(bench);
    expect(toolCalls(bench)).toStrictEqual([]);
  });

  it('[GPD-05] a listed file that changed is a plan-base follow-up and no effect is done (invalid)', async () => {
    const bench = await started(
      seedOf([editBody, readyComment, handoffSwap], { rules: [ruleOf(1, CHANGED)] }),
      { [BODY]: READY, [NEW_BODY]: PLAN_TEXT },
    );
    await runFinish(bench);
    expect(bench.followUps).toHaveLength(1);
    expect(bench.followUps[0]?.kind).toBe('gate');
    expect(bench.followUps[0]?.effectsDone).toBe(0);
    expect(bench.followUps[0]?.lines.join('\n')).toContain('.changeset/lint.md');
    expect(bench.followUps[0]?.lines.join('\n')).toContain(
      'The gate plan-base failed: plan-base-check: 1 listed file changed',
    );
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).not.toContain('stage:plan-review');
    expect(bench.tracker.commentsOf(SAMPLE_ISSUE).map((c) => c.body)).not.toContain(READY);
  });

  it('[GPD-05B] a plan gate follow-up after effects of an earlier round carries the number of effects done (exceptional)', async () => {
    const bench = await started(
      seedOf([editBody, readyComment, handoffSwap], {
        rules: [ruleOf(1, CHANGED)],
        run: { effectsDone: 1 },
      }),
      { [BODY]: READY, [NEW_BODY]: PLAN_TEXT },
    );
    await runFinish(bench);
    expect(bench.followUps[0]?.kind).toBe('gate');
    expect(bench.followUps[0]?.effectsDone).toBe(1);
  });

  it('[GPD-06B] a saved issue body of 65536 characters of 4 bytes with the header is read, not refused (exceptional)', async () => {
    const seed = seedOf([readyComment, handoffSwap]);
    const bench = await started(seed, { [BODY]: READY });
    await run(
      bench.files.runs.write(
        `${SAMPLE_RUN_DIR}/inputs`,
        'issue.md',
        `# header\n${'x'.repeat(262_144)}`,
      ),
    );
    await runFinish(bench);
    expect(bench.followUps).toStrictEqual([]);
    expect(toolCalls(bench)).toHaveLength(1);
  });

  it('[GPD-06] a saved issue body larger than 65536 bytes is a plan-base follow-up with no tool run (invalid)', async () => {
    const seed = seedOf([readyComment, handoffSwap]);
    const bench = await started(seed, { [BODY]: READY });
    await run(bench.files.runs.write(`${SAMPLE_RUN_DIR}/inputs`, 'issue.md', 'x'.repeat(270_000)));
    await runFinish(bench);
    expect(bench.followUps).toHaveLength(1);
    expect(bench.followUps[0]?.lines.join('\n')).toContain(
      `The body file inputs/issue.md is not a regular file in the run folder of at most 266240 bytes.`,
    );
    expect(toolCalls(bench)).toStrictEqual([]);
  });

  it('[GPD-07] a tool that reports no origin/main ref ends the run as gate-tool-fault (exceptional)', async () => {
    const bench = await started(
      seedOf([readyComment, handoffSwap], {
        rules: [ruleOf(1, 'plan-base-check: there is no origin/main ref in /work/effect.')],
      }),
      { [BODY]: READY },
    );
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(lastBody(bench)).toContain('cause: gate-tool-fault: plan-base:');
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).not.toContain('stage:plan-review');
  });

  it('[GPD-08] the check is wanted only for a hand-off swap that is not yet done (valid)', () => {
    const order = { state: 'plan' } as const;
    const effects = { effects: [editBody, readyComment, handoffSwap] };
    expect(planGateWanted(order, effects, 0)).toStrictEqual({ bodyName: NEW_BODY });
    expect(planGateWanted(order, effects, 2)).toStrictEqual({ bodyName: NEW_BODY });
    expect(planGateWanted(order, effects, 3)).toBeUndefined();
    expect(planGateWanted(order, { effects: [handoffSwap] }, 0)).toStrictEqual({
      bodyName: undefined,
    });
    expect(planGateWanted(order, { effects: [readyComment] }, 0)).toBeUndefined();
    expect(planGateWanted({ state: 'red' }, effects, 0)).toBeUndefined();
  });

  it('[GPD-09] a plan with a new file of a closed folder gets one follow-up, with the finding of plan-base when that check fails too (invalid)', async () => {
    const alone = await started(closedSeed(), CLOSED_BODIES);
    await runFinish(alone);
    const one = alone.followUps[0]?.lines.join('\n') ?? '';
    expect(one).toContain('The plan lists a new file in a closed folder: old/new.ts.');
    expect(one).toContain('Use packages/a.');
    expect(alone.tracker.labelsOf(SAMPLE_ISSUE)).not.toContain('stage:plan-review');
    const both = await started(closedSeed({ rules: [ruleOf(1, CHANGED)] }), CLOSED_BODIES);
    await runFinish(both);
    const two = both.followUps[0]?.lines.join('\n') ?? '';
    expect(both.followUps).toHaveLength(1);
    expect(two).toContain('.changeset/lint.md');
    expect(two).toContain('old/new.ts');
  });

  it('[GPD-10] with no list in the config the same plan is handed off as before (valid)', async () => {
    const bench = await started(
      seedOf([editBody, readyComment, handoffSwap], closedGit),
      CLOSED_BODIES,
    );
    expect(await runFinish(bench)).toMatchObject({ summary: { outcome: 'handed-off' } });
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[GPD-11] a list that is not on main lets the plan go, and the trace says that the check did not run (exceptional)', async () => {
    const bench = await started(closedSeed({ git: {} }), CLOSED_BODIES);
    expect(await runFinish(bench)).toMatchObject({ summary: { outcome: 'handed-off' } });
    expect(lastBody(bench)).toContain('closed-folders: not checked');
  });
});

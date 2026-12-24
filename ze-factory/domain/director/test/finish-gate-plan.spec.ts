import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR, SAMPLE_SHA } from '@better-effect/zf-testkit';
import type { ResultEffect } from '@better-effect/zf-model';
import { LEDGER_FILE } from '@better-effect/zf-state';
import {
  planBaseOf,
  planGateWanted,
  PLAN_BODY_LIMIT,
  withPlanBase,
} from '../src/finish-gate-plan.ts';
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
const MOVED_NOTE =
  ' (measured on 7566a135; the runner moved the Base: no listed file changed on main)';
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

function toolCalls(bench: FinishBench): readonly (readonly string[])[] {
  return bench.exec.calls
    .filter((call) => call.args.includes(PLAN_BASE_TOOL))
    .map((call) => call.args);
}

function lastBody(bench: FinishBench): string {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '';
}

describe('the plan-base gate in the finish: unit tests generated from this BDD description: Given a plan run whose result hands the plan off, When the finish reaches the gate stage, Then the check runs on a copy of the new body file in the run folder, or on the saved issue body when the result edits none (GPD-01, GPD-02), runs nothing for a result with no hand-off swap or a state other than plan (GPD-03, GPD-04), turns a listed change into a plan-base follow-up before any effect is done (GPD-05), carries the number of effects of earlier rounds that are done into that follow-up (GPD-05B), turns an oversize body file into a follow-up and reads a saved body of 65536 characters of 4 bytes with its header (GPD-06, GPD-06B), ends a broken tool as a gate-tool-fault (GPD-07), wants the check only for an unfinished hand-off swap (GPD-08), moves a Base that is behind main to the sha of main in the body file, and keeps the measured sha in that line, before the body is posted, with no follow-up, when no listed file changed (GPD-09), records the move and rewrites nothing when the result edits no body, when the body edit is already done or when the new body would be too large (GPD-10), leaves a Base that names main as it is (GPD-11), names the changed files and the sha of main in the follow-up (GPD-12), and rewrites only the sha of the first Base line in each form that the check reads (GPD-13)', () => {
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

  function movedEvents(bench: FinishBench): readonly unknown[] {
    return bench.log.events
      .filter((event) => event.event === 'plan-base-moved')
      .map((event) => event.detail);
  }

  async function bodyFile(bench: FinishBench): Promise<string | undefined> {
    const read = await run(bench.files.runs.read(SAMPLE_RUN_DIR, NEW_BODY));
    return read.kind === 'ok' ? read.value : undefined;
  }

  it('[GPD-09] [regression] a Base behind main with no listed file changed is no follow-up: the director writes the sha of main in the body file and posts that body (valid)', async () => {
    const bench = await started(seedOf([editBody, readyComment, handoffSwap]), {
      [BODY]: READY,
      [NEW_BODY]: PLAN_TEXT,
    });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(bench.followUps).toStrictEqual([]);
    const moved = `# the plan\nBase: ${SAMPLE_SHA}${MOVED_NOTE}\n`;
    expect(await bodyFile(bench)).toBe(moved);
    expect(bench.tracker.issueOf(SAMPLE_ISSUE)?.body).toBe(moved);
    expect(movedEvents(bench)).toStrictEqual([
      {
        issue: SAMPLE_ISSUE,
        from: '7566a135',
        main: SAMPLE_SHA,
        rewritten: true,
        note: `base moved, listed files unchanged, checked at ${SAMPLE_SHA}`,
      },
    ]);
  });

  it('[GPD-10] a moved Base is recorded and nothing is rewritten when the result edits no body, when the body edit is already done, or when the new body would be over the limit (exceptional)', async () => {
    const saved = await started(seedOf([readyComment, handoffSwap]), { [BODY]: READY });
    await run(saved.files.runs.write(`${SAMPLE_RUN_DIR}/inputs`, 'issue.md', PLAN_TEXT));
    await runFinish(saved);
    expect(saved.followUps).toStrictEqual([]);
    expect(movedEvents(saved)).toMatchObject([{ from: '7566a135', rewritten: false }]);
    const savedText = await run(saved.files.runs.read(`${SAMPLE_RUN_DIR}/inputs`, 'issue.md'));
    expect(savedText).toMatchObject({ kind: 'ok', value: PLAN_TEXT });

    const done = await started(
      seedOf([editBody, readyComment, handoffSwap], { run: { effectsDone: 1 } }),
      { [BODY]: READY, [NEW_BODY]: PLAN_TEXT },
    );
    await runFinish(done);
    expect(movedEvents(done)).toMatchObject([{ rewritten: false }]);
    expect(await bodyFile(done)).toBe(PLAN_TEXT);

    const full = `${PLAN_TEXT}${'x'.repeat(PLAN_BODY_LIMIT - PLAN_TEXT.length)}`;
    const large = await started(seedOf([editBody, readyComment, handoffSwap]), {
      [BODY]: READY,
      [NEW_BODY]: full,
    });
    await runFinish(large);
    expect(large.followUps).toStrictEqual([]);
    expect(movedEvents(large)).toMatchObject([{ rewritten: false }]);
    expect(await bodyFile(large)).toBe(full);
  });

  it('[GPD-14] [regression] a moved Base rewrites nothing when the ledger holds a write intent for the body edit, so the retry signs the body that the first write sent (exceptional)', async () => {
    const bench = await started(seedOf([editBody, readyComment, handoffSwap]), {
      [BODY]: READY,
      [NEW_BODY]: PLAN_TEXT,
    });
    const intent = {
      index: 0,
      phase: 'intent',
      kind: 'edit-issue-body',
      at: '2026-12-18T10:00:00Z',
      receipt: {},
    };
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, LEDGER_FILE, `${JSON.stringify(intent)}\n`));
    await runFinish(bench);
    expect(movedEvents(bench)).toMatchObject([{ from: '7566a135', rewritten: false }]);
    expect(await bodyFile(bench)).toBe(PLAN_TEXT);
  });

  it('[GPD-11] a Base that names the sha of main, in full or as a prefix, passes as before: no rewrite and no record (valid)', async () => {
    for (const base of [SAMPLE_SHA, SAMPLE_SHA.slice(0, 8)]) {
      const text = `# the plan\nBase: ${base}\n`;
      const bench = await started(seedOf([editBody, readyComment, handoffSwap]), {
        [BODY]: READY,
        [NEW_BODY]: text,
      });
      const end = await runFinish(bench);
      expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
      expect(bench.followUps).toStrictEqual([]);
      expect(await bodyFile(bench)).toBe(text);
      expect(movedEvents(bench)).toStrictEqual([]);
    }
  });

  it('[GPD-12] [regression] a listed file that changed keeps the follow-up, which names the file, says that only it is measured again and gives the sha of main; the body file is not rewritten (invalid)', async () => {
    const bench = await started(
      seedOf([editBody, readyComment, handoffSwap], { rules: [ruleOf(1, CHANGED)] }),
      { [BODY]: READY, [NEW_BODY]: PLAN_TEXT },
    );
    await runFinish(bench);
    expect(bench.followUps).toHaveLength(1);
    const lines = bench.followUps[0]?.lines.join('\n') ?? '';
    expect(lines).toContain('Files: .changeset/lint.md (changed in #3545).');
    expect(lines).toContain('Measure only these files again');
    expect(lines).toContain(`The sha of origin/main is now ${SAMPLE_SHA}`);
    expect(await bodyFile(bench)).toBe(PLAN_TEXT);
    expect(movedEvents(bench)).toStrictEqual([]);
  });

  it('[GPD-13] the rewrite changes only the first Base line, in each form that the check reads: it writes the new sha and keeps the sha that the plan was measured on (valid)', () => {
    const sha = 'c'.repeat(40);
    const listed = '# plan\n- **Base:** `7566a135` of main\nBase: 1234567\n';
    expect(planBaseOf(listed)).toBe('7566a135');
    expect(withPlanBase(listed, sha)).toBe(
      `# plan\n- **Base:** \`${sha}\` of main${MOVED_NOTE}\nBase: 1234567\n`,
    );
    expect(withPlanBase('Base: 7566a135\r\nmore', sha)).toBe(`Base: ${sha}${MOVED_NOTE}\r\nmore`);
    const again = withPlanBase(withPlanBase('Base: 7566a135', 'd'.repeat(40)), sha);
    expect(again).toBe(`Base: ${sha}${MOVED_NOTE}`);
    expect(planBaseOf(again)).toBe(sha);
    expect(planBaseOf('> Base: 7566a135\nBase: origin/main 7566a135')).toBeUndefined();
    expect(withPlanBase('no base here', sha)).toBe('no base here');
  });
});

import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { PLAN_TASKS } from '@better-effect/zf-model';
import type { PlanTask, ResultEffect } from '@better-effect/zf-model';
import type { ProofVerdict } from '@better-effect/zf-work-order';
import {
  SAMPLE_ISSUE,
  SAMPLE_MAIN_CLONE,
  SAMPLE_RUN_DIR,
  SAMPLE_SHA,
} from '@better-effect/zf-testkit';
import {
  finishBench,
  PLAN_BASE_PASS,
  PLAN_BASE_TOOL,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const SHAPE = `${SAMPLE_MAIN_CLONE}/packages/tools/plan-shape/src/main.ts`;
const READERS = `${SAMPLE_MAIN_CLONE}/packages/tools/plan-readers/src/main.ts`;
const PLAN_GUIDE = `${SAMPLE_MAIN_CLONE}/ai-sdlc/common-knowledge/planning/plan-sections.md`;
const BLOCK_GUIDE = `${SAMPLE_MAIN_CLONE}/ai-sdlc/common-knowledge/pipeline/5w1h.md`;
const NODE = ['node', '--conditions=@better-effect/source'];
const PLAN = 'bodies/plan.md';
const READY = 'PLAN READY round=1 planner=claude model=claude-sonnet-5-5';
const CODE_BODY = '# plan\n\n## How\n\n### packages/a/src/a.ts\n\n- What: change `a`.\n';
const DOCS_BODY = '# plan\n\n## How\n\n### docs/a.md\n\n- What: one sentence.\n';
const NOTES_BODY = DOCS_BODY.replace('docs/a.md', 'notes/a.md');
const SHAPE_PASS = 'plan-shape: the plan is complete (1 file block, 1 criterion).';
const MAIN = 'c'.repeat(40);
const PASSED: ProofVerdict = { kind: 'passed', gates: ['lint'] };
const HANDOFF: readonly ResultEffect[] = [
  { kind: 'edit-issue-body', bodyFile: PLAN },
  { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: 'bodies/ready.md' },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
];

type Rule = NonNullable<FinishSeed['rules']>[number];

function refusing(words: readonly string[], text: string): Rule {
  return { match: [...NODE, ...words], output: { code: 1, stdout: text } };
}

function firstRefusing(words: readonly string[], text: string, pass: string): Rule {
  return {
    match: [...NODE, ...words],
    outputs: [
      { code: 1, stdout: text },
      { code: 0, stdout: pass },
    ],
  };
}

const PASSING: readonly Rule[] = [
  {
    match: [...NODE, SHAPE],
    output: { code: 0, stdout: SHAPE_PASS },
  },
  {
    match: [...NODE, READERS],
    output: { code: 0, stdout: 'plan-readers: the plan lists every importer of a changed name.' },
  },
];

interface Session {
  readonly bench: FinishBench;
  readonly end: (task: PlanTask, body?: string) => ReturnType<typeof runFinish>;
  readonly answer: (
    result: Readonly<Record<string, unknown>>,
    body?: string,
  ) => ReturnType<typeof runFinish>;
  readonly last: () => string;
  readonly body: () => Promise<string>;
}

async function sessionOf(patch: FinishSeed = {}, tasks = true): Promise<Session> {
  const seed: FinishSeed = {
    state: 'plan',
    tools: [SHAPE, READERS, PLAN_GUIDE, BLOCK_GUIDE],
    ...patch,
    orderPatch: { originMain: SAMPLE_SHA, ...(tasks ? { planTasks: { repairs: 2 } } : {}) },
    rules: [...(patch.rules ?? []), ...PASSING],
  };
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, { 'bodies/ready.md': READY });
  const write = async (name: string, text: string) =>
    run(bench.files.runs.write(SAMPLE_RUN_DIR, name, text));
  const { version, runId, step, summary, trace } = bench.input.result;
  const base = { version, runId, step, summary, trace };
  const answer: Session['answer'] = async (result, body) => {
    if (body !== undefined) await write(PLAN, body);
    await write('result.json', JSON.stringify({ ...base, effects: [], ...result }));
    return runFinish(bench);
  };
  return {
    bench,
    answer,
    end: async (task, body) =>
      task === 'base'
        ? answer(
            {
              outcome: 'handed-off',
              releaseReason: 'handoff',
              verification: 'checked',
              effects: HANDOFF,
            },
            body,
          )
        : answer({ outcome: 'needs-input', task }, body),
    last: () => bench.followUps.at(-1)?.lines.join('\n') ?? '',
    body: async () => {
      const read = await run(bench.files.runs.readSafe(SAMPLE_RUN_DIR, PLAN, 65_536));
      return read.kind === 'ok' && read.value.kind === 'text' ? read.value.text : '';
    },
  };
}

function traceOf(bench: FinishBench): string {
  const comments = bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
  return comments.findLast((text) => text.startsWith('TRACE')) ?? '';
}

function planLine(bench: FinishBench): string | undefined {
  return traceOf(bench)
    .split('\n')
    .find((line) => line.startsWith('plan-tasks: '));
}

async function upTo(session: Session, last: PlanTask, body = CODE_BODY): Promise<void> {
  for (const task of PLAN_TASKS.slice(0, PLAN_TASKS.indexOf(last))) await session.end(task, body);
}

describe('unit tests generated from this BDD description: Given a plan run whose order has micro tasks, When the session ends a task, Then the director runs the checks of the task and sends the next task, the findings, or the end of the run', () => {
  it('[PTK-01] the tasks go out in order in one session, and the last result hands the plan off (valid)', async () => {
    const session = await sessionOf({ proofs: [PASSED] });
    const asked: string[] = [];
    for (const task of PLAN_TASKS.slice(0, -1)) {
      expect(await session.end(task, CODE_BODY)).toMatchObject({ kind: 'follow-up' });
      asked.push(/^Do the micro task \d of 6 now: `(\w+)`\.$/mu.exec(session.last())?.[1] ?? '');
    }
    expect(asked).toStrictEqual(['design', 'files', 'tests', 'proof', 'base']);
    expect(await session.end('base')).toMatchObject({
      kind: 'finished',
      summary: { outcome: 'handed-off' },
    });
    expect(session.bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan-review']);
  });

  it('[PTK-02] a failed check goes back with its output and keeps the task open (invalid)', async () => {
    const text = 'plan-shape: the criterion 2 has no planned test.\nFix: name it.\nGuide: g';
    const session = await sessionOf({
      rules: [firstRefusing([SHAPE], text, SHAPE_PASS)],
    });
    expect(await session.end('facts', CODE_BODY)).toMatchObject({ kind: 'follow-up' });
    expect(session.last()).toContain(
      'The micro task `facts` is not done: its check `plan-shape` failed. This is repair 1 of 2.',
    );
    expect(session.last()).toContain('the criterion 2 has no planned test.\n  Fix: name it.');
    await session.end('facts');
    expect(session.last()).toContain('Do the micro task 2 of 6 now: `design`.');
  });

  it('[PTK-03] a check that fails after the last repair ends the run and names the task and the check (exceptional)', async () => {
    const text = 'plan-shape: the plan has no file block.';
    const session = await sessionOf({ rules: [refusing([SHAPE], text)] });
    await session.end('facts', CODE_BODY);
    await session.end('facts');
    expect(await session.end('facts')).toMatchObject({
      kind: 'finished',
      summary: { outcome: 'failed' },
    });
    expect(traceOf(session.bench)).toContain(
      'gate-failed: plan-tasks: task facts, check plan-shape',
    );
    expect(session.bench.followUps).toHaveLength(2);
    expect(await session.body()).toBe(CODE_BODY);
    expect(planLine(session.bench)).toMatch(/^plan-tasks: facts:\d+\/2$/u);
  });

  it('[PTK-04] the files task refuses a new file in a closed folder (invalid)', async () => {
    const list = JSON.stringify({ folders: [{ folder: 'old/', instead: 'Use packages/a.' }] });
    const session = await sessionOf({
      closedFolders: 'config/closed.json',
      git: { files: { 'origin/main:config/closed.json': list } },
    });
    await upTo(session, 'files');
    await session.end('files', `${CODE_BODY}\n### old/new.ts (new)\n`);
    expect(session.last()).toContain('its check `closed-folders` failed');
    expect(session.last()).toContain('old/new.ts');
  });

  it('[PTK-05] the files task refuses an importer that the list lacks (invalid)', async () => {
    const text =
      'plan-readers: the plan does not list 1 file that imports a changed name (a).\n  packages/b/src/b.ts (imports a from @x/a)';
    const session = await sessionOf({ rules: [refusing([READERS], text)] });
    await upTo(session, 'files');
    await session.end('files');
    expect(session.last()).toContain('its check `plan-importers` failed');
    expect(session.last()).toContain('packages/b/src/b.ts');
    const { args = [] } =
      session.bench.exec.calls.findLast((call) => call.args.includes(READERS)) ?? {};
    expect(args.slice(-2)).toStrictEqual(['--root', `${SAMPLE_RUN_DIR}/tree-${SAMPLE_SHA}`]);
  });

  it('[PTK-06] the tests task runs plan-shape with the tests requirement (valid)', async () => {
    const session = await sessionOf();
    await upTo(session, 'tests');
    const before = session.bench.exec.calls.length;
    await session.end('tests');
    const args = session.bench.exec.calls.slice(before).flatMap((call) => call.args);
    expect(args.slice(args.indexOf('--require')).slice(0, 2)).toStrictEqual(['--require', 'tests']);
  });

  it('[PTK-07] the proof task sends the failures of the proof gates back, and a code plan with no patch is refused (invalid)', async () => {
    const what = 'lint failed on the proof patch';
    const refused: ProofVerdict = {
      kind: 'refused',
      check: 'lint',
      findings: [{ what, logs: ['logs/proof-lint.log'], exit: undefined }],
    };
    const session = await sessionOf({ proofs: [refused, { kind: 'no-patch' }] });
    await upTo(session, 'proof');
    await session.end('proof');
    expect(session.last()).toContain('its check `lint` failed');
    expect(session.last()).toContain('Log: `logs/proof-lint.log`');
    expect(session.last()).toContain('Send a new `run-tests` request with the repaired `patch`');
    expect(session.last()).not.toContain('Repair `bodies/plan.md`.');
    await session.end('proof');
    expect(session.last()).toContain('its check `proof-patch` failed');
    const docs = await sessionOf({ proofs: [{ kind: 'no-patch' }] });
    await upTo(docs, 'base', NOTES_BODY);
    expect(docs.last()).toContain('Do the micro task 6 of 6 now: `base`.');
  });

  it('[PTK-08] a proof gate that cannot run ends the run as a tool fault, and a stop ends it as stopped (exceptional)', async () => {
    const session = await sessionOf({ proofs: [{ kind: 'fault', why: 'no pnpm' }] });
    await upTo(session, 'proof');
    expect(await session.end('proof')).toMatchObject({
      summary: { outcome: 'failed' },
    });
    expect(traceOf(session.bench)).toContain('gate-tool-fault: plan-tasks: no pnpm');
    const stopped = await sessionOf({ proofs: [{ kind: 'stopped' }] });
    await upTo(stopped, 'proof');
    expect(await stopped.end('proof')).toMatchObject({ summary: { outcome: 'stopped' } });
  });

  it('[PTK-09] the director writes the base line last and replaces a base line of the session (valid)', async () => {
    const session = await sessionOf({ proofs: [PASSED] });
    await upTo(session, 'base');
    expect(await session.body()).not.toContain('Base:');
    await session.end('base', `Base: 1234567\n\n${CODE_BODY}`);
    expect(await session.body()).toBe(`Base: ${SAMPLE_SHA}\n\n${CODE_BODY}`);
    expect(session.bench.tracker.issueOf(SAMPLE_ISSUE)?.body).toContain(`Base: ${SAMPLE_SHA}\n`);
  });

  it('[PTK-10] a listed file that changed on main goes back, and the next base line names the new main (exceptional)', async () => {
    const changed = 'plan-base-check: 1 listed file changed on main since the plan base 1.\n  a.ts';
    const session = await sessionOf({
      proofs: [PASSED],
      rules: [firstRefusing([PLAN_BASE_TOOL], changed, PLAN_BASE_PASS)],
      git: { remote: { main: MAIN, [`issue-${String(SAMPLE_ISSUE)}`]: SAMPLE_SHA } },
    });
    await upTo(session, 'base');
    await session.end('base');
    expect(session.last()).toContain('its check `plan-base` failed');
    expect(await session.end('base')).toMatchObject({ kind: 'finished' });
    expect(await session.body()).toMatch(new RegExp(`^Base: ${MAIN}\n`, 'u'));
    expect(planLine(session.bench)).toMatch(/,base:\d+\/1$/u);
  });

  it('[PTK-11] the director writes the sections that the file list proves empty and does not ask for them (valid)', async () => {
    const session = await sessionOf();
    await upTo(session, 'tests', DOCS_BODY);
    expect(await session.body()).toContain(
      '- Hostile input: none. The plan lists only documents, data and tests.',
    );
    expect(session.last()).toContain('The agent-director wrote these from the file list');
    expect(session.last()).not.toContain('Write these tables');
    const code = await sessionOf();
    await upTo(code, 'tests');
    expect(await code.body()).toBe(CODE_BODY);
    expect(code.last()).toContain('Write these tables');
  });

  it('[PTK-12] the TRACE names each task with its seconds and its repairs (valid)', async () => {
    const session = await sessionOf({ proofs: [PASSED] });
    for (const task of PLAN_TASKS) await session.end(task, CODE_BODY);
    expect(planLine(session.bench)).toMatch(
      /^plan-tasks: facts:\d+\/0,design:\d+\/0,files:\d+\/0,tests:\d+\/0,proof:\d+\/0,base:\d+\/0$/u,
    );
  });

  it('[PTK-13] an order with no micro tasks refuses the field task, and its hand-off runs only the plan-base gate (valid)', async () => {
    const plain = await sessionOf({}, false);
    await plain.answer({ outcome: 'needs-input', task: 'facts' }, CODE_BODY);
    expect(plain.last()).toContain('this order has no micro tasks');
    expect(await plain.end('base')).toMatchObject({ summary: { outcome: 'handed-off' } });
    const tools = plain.bench.exec.calls.flatMap((call) =>
      call.args.filter((word) => [SHAPE, READERS, PLAN_BASE_TOOL].includes(word)),
    );
    expect(tools).toStrictEqual([PLAN_BASE_TOOL]);
    expect(planLine(plain.bench)).toBeUndefined();
    expect(await plain.body()).toBe(CODE_BODY);
  });

  it('[PTK-14] a result that ends another task than the open one gets the open task again (invalid)', async () => {
    const session = await sessionOf();
    await session.end('files', CODE_BODY);
    expect(session.last()).toContain('The open micro task is facts, and your result ends files.');
    expect(session.last()).toContain('Do the micro task 1 of 6 now: `facts`.');
    await session.end('base');
    expect(session.last()).toContain('your result ends base.');
  });

  it('[PTK-15] a request for inputs keeps the task open, and a conclusion Not needed hands off from any task (valid)', async () => {
    const session = await sessionOf();
    const requests = [{ kind: 'issue', number: 12 }];
    expect(await session.answer({ outcome: 'needs-input', requests })).toMatchObject({
      kind: 'needs-input',
      requests,
    });
    expect(session.bench.followUps).toHaveLength(0);
    expect(await session.end('base', 'Not needed: #12 did it.\n')).toMatchObject({
      kind: 'finished',
      summary: { outcome: 'handed-off' },
    });
    expect(await session.body()).toBe(`Base: ${SAMPLE_SHA}\n\nNot needed: #12 did it.\n`);
  });

  it('[PTK-16] a missing body file and a hand-off with no body edit are refused (invalid)', async () => {
    const session = await sessionOf({ proofs: [PASSED] });
    await session.end('facts');
    expect(session.last()).toContain('The body file bodies/plan.md is missing in the run folder.');
    await upTo(session, 'base');
    await session.answer({
      outcome: 'handed-off',
      releaseReason: 'handoff',
      verification: 'checked',
      effects: HANDOFF.slice(1),
    });
    expect(session.last()).toContain('The hand-off has no effect `edit-issue-body`');
  });

  it('[PTK-17] text that the session appends after the section of the director reaches the checks and the issue (valid)', async () => {
    const session = await sessionOf({ proofs: [{ kind: 'no-patch' }] });
    await upTo(session, 'tests', NOTES_BODY);
    const line = 'criterion 1: no test, a document only.';
    const design = '- Base: the class RunTree.';
    await session.end('tests', `${await session.body()}\n${line}\n${design}\n`);
    await session.end('proof');
    await session.end('base');
    const issue = session.bench.tracker.issueOf(SAMPLE_ISSUE)?.body ?? '';
    expect(issue).toContain(line);
    expect(issue).toContain(design);
    const copy = await run(
      session.bench.files.runs.readSafe(SAMPLE_RUN_DIR, 'logs/plan-task-4.md', 65_536),
    );
    expect(copy.kind === 'ok' && copy.value.kind === 'text' ? copy.value.text : '').toContain(line);
  });

  it('[PTK-18] a plan of a shell script with no patch is refused at the proof (invalid)', async () => {
    const session = await sessionOf({ proofs: [{ kind: 'no-patch' }] });
    await upTo(session, 'proof', CODE_BODY.replace('packages/a/src/a.ts', 'scripts/x.sh'));
    await session.end('proof');
    expect(session.last()).toContain('its check `proof-patch` failed');
  });
});

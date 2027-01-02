import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  checkProcessDocs,
  contractProblems,
  cyclesOf,
  EXIT_PASS,
  EXIT_USAGE,
  extensionPoints,
  extensionSteps,
  placesOf,
  readProcessDocs,
  responsibilityProblems,
  run,
  switchProblems,
  taskProblems,
  USAGE,
} from '../src/index.ts';
import type { Check } from '../src/index.ts';

const ENTRY = 'GUIDE.md';
const LAYOUT = Object.freeze({ folder: 'handbook', entry: ENTRY });
const PLACES = placesOf(LAYOUT);
const LAYOUT_ARGS: readonly string[] = ['--folder', LAYOUT.folder, '--entry', ENTRY];
const TEMP_ROOTS: string[] = [];
const TASK = 'handbook/tasks/run.md';
const WORK = 'handbook/responsibilities/work/do.md';
const FACT = 'handbook/common-knowledge/fact.md';
const TRACKER = 'handbook/setup/tracker.md';
const RULES = 'handbook/repository/knowledge/checks.md';
const OWN_STEP = 'handbook/repository/responsibilities/green/convert.md';
const GREEN_STEPS = 'handbook/repository/steps/green.md';
const PLAN_STEPS = 'handbook/repository/steps/plan.md';
const CONFIG = 'handbook/repository/config/models.md';
const BUILD = 'handbook/repository/setup/build.md';
const SWITCH = `<switch>\n\n- When the prompt asks for a run: read \`${TASK}\`.\n- Otherwise: read \`${TASK}\`.\n\n</switch>\n`;
const WORK_TEXT = `# Do\n\n<when>\n\n- Always.\n\n</when>\n\n<do>\n\n- Work.\n\n</do>\n\n<then>\n\n- Go back to your task.\n\n</then>\n\n<knowledge>\n\n- \`${FACT}\`\n\n</knowledge>\n`;
const ROUTE_TEXT = `# Route: the kind of work\n\n<switch>\n\n- When the item is a rename: read \`${WORK}\`.\n- Otherwise: read \`${WORK}\`.\n\n</switch>\n`;
const stepsFile = (steps: readonly string[]): string =>
  `# Task: do the steps of this repository\n\n<steps>\n\n${steps.map((step, index) => `${String(index + 1)}. \`${step}\``).join('\n')}\n\n</steps>\n`;
const EXTENSIONS: Readonly<Record<string, string>> = Object.fromEntries(
  extensionPoints(PLACES).map((file) => {
    const next = extensionSteps(PLACES).get(file);
    if (extensionSteps(PLACES).has(file))
      return [file, stepsFile(next === undefined ? [] : [next])];
    return [file, '# Extension point\n'];
  }),
);
const CONTINUATIONS: Readonly<Record<string, string>> = Object.fromEntries(
  [...extensionSteps(PLACES).values()]
    .filter((next) => next !== undefined)
    .map((next) => [next, next.includes('/routes/') ? ROUTE_TEXT : WORK_TEXT]),
);
const SAMPLE: Readonly<Record<string, string>> = {
  ...EXTENSIONS,
  ...CONTINUATIONS,
  [ENTRY]: `# ${ENTRY}\n\n${SWITCH}`,
  [TASK]: stepsFile([WORK, ...extensionSteps(PLACES).keys()]).replace(
    '# Task: do the steps of this repository',
    '# Task: run',
  ),
  [WORK]: WORK_TEXT,
  [FACT]: `# Fact\n\n- \`queue\`: Queue the PR: <action>tracker:queue-pr</action>.\n\n<setup>\n\n- \`${TRACKER}\`\n\n</setup>\n`,
  [TRACKER]: '# Setup: the tracker\n\n<actions>\n\n- `queue-pr`: `gh pr merge`\n\n</actions>\n',
};

const JOBS = 'work/jobs';
const JOB = `${JOBS}/heal`;
const JOB_TASK = `${JOB}/docs/task.md`;
const JOB_STEP = `${JOB}/docs/find.md`;
const JOB_SIGNS = `${JOB}/docs/knowledge/signs.md`;
const JOB_LAYOUT = Object.freeze({ ...LAYOUT, jobs: JOBS });
const JOB_PLACES = placesOf(JOB_LAYOUT);
const JOB_TREE: Readonly<Record<string, string>> = {
  [ENTRY]: `# ${ENTRY}\n\n${SWITCH.replace('- Otherwise', `- When the prompt asks to heal: read \`${JOB_TASK}\`.\n- Otherwise`)}`,
  [JOB_TASK]: `# Task: heal\n\n<steps>\n\n1. \`${JOB_STEP}\`\n\n</steps>\n`,
  [JOB_STEP]: WORK_TEXT.replace(FACT, JOB_SIGNS),
  [JOB_SIGNS]: '# Signs\n\n- A sign.\n',
};
const LINK_LINE = WORK_TEXT.split('\n').findIndex((line) => line.includes(FACT)) + 1;

const withKnowledge = (file: string): string =>
  WORK_TEXT.replace(`- \`${FACT}\``, `- \`${FACT}\`\n- \`${file}\``);

function problemsOf(checks: readonly Check[]): Readonly<Record<string, readonly string[]>> {
  return Object.fromEntries(
    checks.filter((check) => check.problems.length > 0).map((check) => [check.id, check.problems]),
  );
}

const sampleWith = (changes: Readonly<Record<string, string>>): ReadonlyMap<string, string> =>
  new Map(Object.entries({ ...SAMPLE, ...changes }));

const failuresWith = (
  changes: Readonly<Record<string, string>>,
): Readonly<Record<string, readonly string[]>> =>
  problemsOf(checkProcessDocs(sampleWith(changes), PLACES));

function sampleTree(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'process-doc-'));
  TEMP_ROOTS.push(root);
  for (const [file, text] of Object.entries(SAMPLE)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

afterAll(() => {
  for (const root of TEMP_ROOTS) rmSync(root, { recursive: true, force: true });
});

describe('process-doc: unit tests generated from this BDD description: Given a tree of process documents, When the process-docs check reads it, Then a tree in the right form passes, a setup file may name Herdr and the agent-director, any other file that names them is reported with the other broken rules, and a bad command line gives the usage exit code', () => {
  it('[PD-01] the documents read from a tree in the right form have no problem', () => {
    const docs = readProcessDocs(sampleTree(), LAYOUT);

    expect(docs.kind).toBe('ok');
    expect(
      docs.kind === 'ok' ? problemsOf(checkProcessDocs(docs.value, PLACES)) : {},
    ).toStrictEqual({});
  });

  it('[PD-02] the tool prints the count and passes on a tree in the right form', () => {
    expect(run(LAYOUT_ARGS, sampleTree())).toStrictEqual({
      code: EXIT_PASS,
      lines: ['process-docs: 0 problems'],
    });
  });

  it('[PD-03] the tool takes only the folder and the entry, and needs both', () => {
    const usage = { code: EXIT_USAGE, lines: [USAGE] };
    expect(run([...LAYOUT_ARGS, '--fix'], import.meta.dirname)).toStrictEqual(usage);
    expect(run([], import.meta.dirname)).toStrictEqual(usage);
    expect(run(['--folder', LAYOUT.folder], import.meta.dirname)).toStrictEqual(usage);
    expect(run(['--entry', ENTRY, '--folder'], import.meta.dirname)).toStrictEqual(usage);
  });

  it('[PD-04] a sample set of documents in the right form has no problem', () => {
    expect(failuresWith({})).toStrictEqual({});
  });

  it('[PD-05] a link to a file that does not exist is reported', () => {
    expect(
      failuresWith({
        [TASK]: '# Task: run\n\n<steps>\n\n1. `handbook/tasks/gone.md`\n\n</steps>\n',
      })['links'],
    ).toStrictEqual([`${TASK}:5 names handbook/tasks/gone.md`]);
  });

  it('[PD-06] a file that no link reaches is reported as dead', () => {
    expect(failuresWith({ 'handbook/common-knowledge/alone.md': '# Alone\n' })).toStrictEqual({
      'dead-files': ['handbook/common-knowledge/alone.md is dead'],
    });
  });

  it('[PD-07] a flow that leads back to its start is reported', () => {
    const looped = (SAMPLE[WORK] ?? '').replace('- Go back to your task.', `- Next: \`${TASK}\`.`);

    expect(failuresWith({ [WORK]: looped })['flow-cycles']).toStrictEqual([
      `${TASK} -> ${WORK} -> ${TASK}`,
    ]);
  });

  it('[PD-08] a cycle of two files and a file that names itself are both reported', () => {
    expect(
      cyclesOf(
        new Map([
          ['a.md', ['b.md']],
          ['b.md', ['a.md']],
        ]),
      ),
    ).toStrictEqual(['a.md -> b.md -> a.md']);
    expect(cyclesOf(new Map([['a.md', ['a.md']]]))).toStrictEqual(['a.md -> a.md']);
    expect(
      cyclesOf(
        new Map([
          ['a.md', ['b.md', 'c.md']],
          ['b.md', ['c.md']],
          ['c.md', []],
        ]),
      ),
    ).toStrictEqual([]);
  });

  it('[PD-09] a switch without tags, without a default or with a line of another form is reported', () => {
    expect(switchProblems('r.md', '- When x: read `handbook/a.md`.\n')).toStrictEqual([
      'r.md: no switch tags',
    ]);
    expect(
      switchProblems('r.md', '<switch>\n\n- When x: read `handbook/a.md`.\n\n</switch>\n'),
    ).toStrictEqual(['r.md: the last line is not the one default']);
    expect(
      switchProblems(
        'r.md',
        '<switch>\n\n- Read all files.\n- Otherwise: go back to your task.\n\n</switch>\n',
      ),
    ).toStrictEqual(['r.md: no switch: - Read all files.', 'r.md: no target: - Read all files.']);
  });

  it('[PD-10] a task without a title, without tags or with a line that is no step is reported', () => {
    expect(taskProblems('t.md', '# Task: x\n\n1. `handbook/a.md`\n')).toStrictEqual([
      't.md: no steps tags',
    ]);
    expect(
      taskProblems('t.md', '# Run\n\n<steps>\n\n1. `handbook/a.md`\n- Then stop.\n\n</steps>\n'),
    ).toStrictEqual(['t.md: no task title', 't.md: no step: - Then stop.']);
  });

  it('[PD-11] a responsibility with a missing tag, tags out of order or a heading is reported', () => {
    expect(responsibilityProblems('w.md', '# W\n\n<do>\n\n- x\n\n</do>\n')).toStrictEqual([
      'w.md: no when tags',
      'w.md: no then tags',
    ]);
    expect(
      responsibilityProblems(
        'w.md',
        '# W\n\n<do>\n- x\n</do>\n<when>\n- y\n</when>\n<then>\n- z\n</then>\n\n## Notes\n',
      ),
    ).toStrictEqual([
      'w.md: the tags are out of order',
      'w.md: heading in place of tags: ## Notes',
    ]);
  });

  it('[PD-12] a product name or a command outside a setup file is reported', () => {
    expect(
      failuresWith({
        [FACT]: `${SAMPLE[FACT] ?? ''}\n- The tool is Codex.\n- Run \`gh pr merge\`.\n`,
      }),
    ).toStrictEqual({
      'setup-words': [`${FACT} names a product or a model`],
      commands: [`${FACT} holds a command`],
    });
  });

  it('[PD-12b] the session tool Herdr outside a setup file is reported', () => {
    expect(
      failuresWith({ [FACT]: `${SAMPLE[FACT] ?? ''}\n- The session tool is Herdr.\n` }),
    ).toStrictEqual({ 'setup-words': [`${FACT} names a product or a model`] });
  });

  it('[PD-12e] the session core herdr-core outside a setup file is reported, and a setup file may name it', () => {
    expect(
      failuresWith({ [FACT]: `${SAMPLE[FACT] ?? ''}\n- The session core is herdr-core.\n` }),
    ).toStrictEqual({ 'setup-words': [`${FACT} names a product or a model`] });
    expect(
      failuresWith({
        [TRACKER]: `${SAMPLE[TRACKER] ?? ''}\n- The session core is herdr-core. The runner is agent-director.\n`,
      }),
    ).toStrictEqual({});
  });

  it('[PD-12c] the runner package agent-director outside a setup file is reported', () => {
    expect(
      failuresWith({ [FACT]: `${SAMPLE[FACT] ?? ''}\n- The runner is agent-director.\n` }),
    ).toStrictEqual({ 'setup-words': [`${FACT} names a product or a model`] });
  });

  it('[PD-12d] a setup file may name the session tool Herdr and the runner package', () => {
    expect(
      failuresWith({
        [TRACKER]: `${SAMPLE[TRACKER] ?? ''}\n- The session tool is Herdr. The runner is agent-director.\n`,
      }),
    ).toStrictEqual({});
  });

  it('[PD-14] a decision id outside the inbox is reported', () => {
    expect(
      failuresWith({ [FACT]: `${SAMPLE[FACT] ?? ''}\n- The limit is 400 lines (DL-275).\n` }),
    ).toStrictEqual({ 'decision-ids': [`${FACT} holds a decision id`] });
  });

  it('[PD-13] an action that no setup file defines, and a missing setup link, are reported', () => {
    expect(
      failuresWith({
        [FACT]:
          '# Fact\n\n- Merge: <action>vcs:merge-main</action>. Queue: <action>tracker:queue-pr</action>.\n',
      }),
    ).toStrictEqual({
      'dead-files': [`${TRACKER} is dead`],
      actions: [`${FACT} names vcs:merge-main`],
      'setup-links': [
        `${FACT} does not list the setup file of vcs`,
        `${FACT} does not list the setup file of tracker`,
      ],
    });
  });

  it('[PD-15] a fact that no knowledge entry holds, and an untagged action, are reported', () => {
    expect(
      failuresWith({
        [WORK]: `${SAMPLE[WORK] ?? ''}\n- Post the <fact>fact:queue</fact> and <fact>fact:missing</fact> markers.\n`,
        [FACT]: `${SAMPLE[FACT] ?? ''}\n- Merge with \`tracker.queue-pr\`.\n`,
      }),
    ).toStrictEqual({
      facts: [`${WORK} names fact:missing`],
      'untagged-actions': [`${FACT} names an action without the tag`],
    });
  });

  it('[PD-16] a key that a file holds twice is reported', () => {
    expect(
      failuresWith({ [FACT]: `${SAMPLE[FACT] ?? ''}\n- \`queue\`: Queue it again.\n` }),
    ).toStrictEqual({ keys: [`${FACT} has the key queue twice`] });
  });

  it('[PD-17] a contract is optional and sits between when and do', () => {
    const contract =
      '<contract>\n\n- outputs: result: the count.\n- judgment: none.\n\n</contract>\n\n';
    const text = SAMPLE[WORK] ?? '';
    expect(failuresWith({ [WORK]: text.split('<do>').join(`${contract}<do>`) })).toStrictEqual({});
    expect(
      failuresWith({ [WORK]: text.split('<then>').join(`${contract}<then>`) })['responsibilities'],
    ).toStrictEqual([`${WORK}: the tags are out of order`]);
  });

  it('[PD-18] an unknown field, an unknown kind and a line that is no field are reported with the file', () => {
    expect(
      contractProblems(
        'w.md',
        '<contract>\n\n- outputs:\n  - marker: the tests ready marker.\n  - signal: the remote head.\n- owner: a person.\n- judgment: guess: the round.\nloose text\n\n</contract>\n',
      ),
    ).toStrictEqual([
      'w.md: no contract field: loose text',
      'w.md: unknown contract field: owner',
      'w.md: unknown outputs kind: signal',
      'w.md: unknown judgment kind: guess',
    ]);
  });

  it('[PD-19] a file with a change must give its retry safety, and a read-only file need not', () => {
    const changes = '- changes: push: the work branch.\n';
    expect(contractProblems('w.md', `<contract>\n\n${changes}\n</contract>\n`)).toStrictEqual([
      'w.md: a file with a change gives no retry',
    ]);
    expect(
      contractProblems(
        'w.md',
        `<contract>\n\n${changes}- retry: read-back: the remote head.\n\n</contract>\n`,
      ),
    ).toStrictEqual([]);
    expect(
      contractProblems(
        'w.md',
        '<contract>\n\n- changes: none.\n- outputs: report: the note.\n\n</contract>\n',
      ),
    ).toStrictEqual([]);
    expect(
      contractProblems('w.md', '<contract>\n\n- retry: again\n- retry:\n\n</contract>\n'),
    ).toStrictEqual([
      'w.md: the contract field retry is there twice',
      'w.md: unknown retry kind: again',
      'w.md: the contract field retry is empty',
    ]);
  });

  it('[PD-20] a contract with CRLF line ends reads like one with LF line ends', () => {
    const text =
      '<contract>\r\n\r\n- changes: push: the work branch.\r\n- retry: read-back: the remote head.\r\n\r\n</contract>\r\n';
    expect(contractProblems('w.md', text)).toStrictEqual([]);
  });

  it('[PD-21] a field with a value and nested items is reported once', () => {
    expect(
      contractProblems(
        'w.md',
        '<contract>\n\n- outputs: result: the count.\n  - report: the note.\n  - result: the sum.\n\n</contract>\n',
      ),
    ).toStrictEqual(['w.md: the contract field outputs has a value and items']);
  });

  it('[PD-22] a second contract section is reported', () => {
    const contract = '<contract>\n\n- judgment: none.\n\n</contract>\n';
    expect(contractProblems('w.md', `${contract}${contract}`)).toStrictEqual([
      'w.md: the contract section is there twice',
    ]);
  });

  it('[PD-23] only a changes item whose first word is none counts as no change', () => {
    expect(
      contractProblems('w.md', '<contract>\n\n- changes: nonetheless: x.\n\n</contract>\n'),
    ).toStrictEqual([
      'w.md: unknown changes kind: nonetheless',
      'w.md: a file with a change gives no retry',
    ]);
  });

  it('[PD-24] a field that holds none with other items is reported', () => {
    expect(
      contractProblems(
        'w.md',
        '<contract>\n\n- judgment:\n  - none.\n  - model: the code.\n\n</contract>\n',
      ),
    ).toStrictEqual(['w.md: the contract field judgment holds none with other items']);
  });

  it('[PD-25] a file of the repository level is live: a broken link and a dead file are reported', () => {
    expect(
      failuresWith({
        [WORK]: withKnowledge(RULES),
        [RULES]: '# Rules\n\n- Read `handbook/repository/knowledge/gone.md`.\n',
      })['links'],
    ).toStrictEqual([`${RULES}:3 names handbook/repository/knowledge/gone.md`]);
    expect(failuresWith({ 'handbook/repository/config/alone.md': '# Alone\n' })).toStrictEqual({
      'dead-files': ['handbook/repository/config/alone.md is dead'],
    });
  });

  it('[PD-26] an action of the repository setup resolves, and a key on both levels is reported', () => {
    const fact = (action: string): string =>
      `# Fact\n\n- \`queue\`: Build: <action>${action}</action>.\n\n<setup>\n\n- \`${BUILD}\`\n- \`${TRACKER}\`\n\n</setup>\n`;
    const build = (key: string): string =>
      `# Setup: the build\n\n<actions>\n\n- \`${key}\`: \`make\`\n\n</actions>\n`;
    expect(failuresWith({ [FACT]: fact('build:all'), [BUILD]: build('all') })).toStrictEqual({});
    expect(
      failuresWith({ [FACT]: fact('build:none'), [BUILD]: build('all') })['actions'],
    ).toStrictEqual([`${FACT} names build:none`]);
    expect(
      failuresWith({
        [FACT]: fact('build:all'),
        [BUILD]: build('all'),
        'handbook/setup/build.md': build('all'),
      })['action-levels'],
    ).toStrictEqual([
      'build:all is in handbook/setup/build.md and in handbook/repository/setup/build.md',
    ]);
  });

  it('[PD-27] a fact of the repository knowledge or of the repository config resolves', () => {
    const work = (fact: string): string =>
      withKnowledge(RULES).replace('- Work.', `- Use <fact>${fact}</fact>.`);
    const rules = `# Rules\n\n- \`row\`: one row.\n\n- See \`${CONFIG}\`.\n`;
    const config = '# Config\n\n- `plan`: a model.\n';
    expect(
      failuresWith({ [WORK]: work('checks:row'), [RULES]: rules, [CONFIG]: config }),
    ).toStrictEqual({});
    expect(
      failuresWith({ [WORK]: work('models:plan'), [RULES]: rules, [CONFIG]: config }),
    ).toStrictEqual({});
    expect(
      failuresWith({ [WORK]: work('models:gone'), [RULES]: rules, [CONFIG]: config })['facts'],
    ).toStrictEqual([`${WORK} names models:gone`]);
  });

  it('[PD-28] a setup file links to the repository config, and to no other file of the repository level', () => {
    const tracker = (link: string): string =>
      `# Setup: the tracker\n\n- See \`${link}\`.\n\n<actions>\n\n- \`queue-pr\`: \`gh pr merge\`\n\n</actions>\n`;
    const rules = '# Rules\n';
    const config = '# Config\n';
    expect(failuresWith({ [TRACKER]: tracker(CONFIG), [CONFIG]: config })).toStrictEqual({});
    expect(failuresWith({ [TRACKER]: tracker(RULES), [RULES]: rules })['levels']).toStrictEqual([
      `${TRACKER} names ${RULES}`,
    ]);
  });

  it.each([
    ['an issue number', 'See #3058.', '#3058'],
    ['a question id', 'As Q113 says.', 'Q113'],
    ['a date', 'Since 14 Dec.', '14 Dec'],
    ['a date in the ISO form', 'Since 2026-12-14.', '2026-12-14'],
    ['a model id', 'Run gpt-6-luna.', 'gpt-6-luna'],
    ['a slot name', 'Ask worker-10.', 'worker-10'],
  ])('[PD-29] a core file that holds %s is reported with its line', (_name, text, value) => {
    expect(
      failuresWith({ [FACT]: SAMPLE[FACT]?.replace('# Fact\n', `# Fact\n\n- ${text}\n`) ?? '' })[
        'repository-values'
      ],
    ).toStrictEqual([`${FACT}:3 holds ${value}`]);
  });

  it('[PD-30] a placeholder is no value, and the repository level names a model but no issue', () => {
    expect(
      failuresWith({
        [FACT]: SAMPLE[FACT]?.replace('# Fact\n', '# Fact\n\n- See #<n> and <slot>.\n') ?? '',
      }),
    ).toStrictEqual({});
    const work = withKnowledge(CONFIG);
    expect(
      failuresWith({
        [WORK]: work,
        [CONFIG]: '# Config\n\n- The model: gpt-6-luna on Codex. The slot: worker-1.\n',
      }),
    ).toStrictEqual({});
    expect(
      failuresWith({ [WORK]: work, [CONFIG]: '# Config\n\n- See #3058.\n' })['repository-values'],
    ).toStrictEqual([`${CONFIG}:3 holds #3058`]);
  });

  it('[PD-31] the core names the repository level only at an extension point, and each one exists', () => {
    const other = 'handbook/repository/knowledge/other.md';
    expect(
      failuresWith({ [WORK]: withKnowledge(other), [other]: '# Other\n' })['extension-points'],
    ).toStrictEqual([`${WORK} names ${other}, which is no extension point`]);
    expect(
      failuresWith({ [WORK]: withKnowledge(OWN_STEP), [OWN_STEP]: WORK_TEXT })['extension-points'],
    ).toStrictEqual([`${WORK} names ${OWN_STEP}, which is no extension point`]);
    const without = new Map(sampleWith({}));
    without.delete(RULES);
    expect(problemsOf(checkProcessDocs(without, PLACES))['extension-points']).toStrictEqual([
      `${RULES} is missing: every repository provides it`,
    ]);
  });

  it('[PD-32] a steps file of the repository is a task, its own steps are responsibilities, and a steps file in a chain ends with the core step', () => {
    expect(
      failuresWith({ [GREEN_STEPS]: stepsFile([OWN_STEP]), [OWN_STEP]: WORK_TEXT }),
    ).toStrictEqual({});
    expect(
      failuresWith({
        [GREEN_STEPS]: stepsFile([OWN_STEP]),
        [OWN_STEP]: '# Convert\n\n- Convert.\n',
      })['responsibilities']?.[0],
    ).toContain(OWN_STEP);
    expect(failuresWith({ [GREEN_STEPS]: '# Steps\n\n- one\n' })['tasks']).toStrictEqual([
      `${GREEN_STEPS}: no steps tags`,
    ]);
    expect(
      failuresWith({ [PLAN_STEPS]: stepsFile([OWN_STEP]), [OWN_STEP]: WORK_TEXT })[
        'extension-points'
      ],
    ).toStrictEqual([
      `${PLAN_STEPS} does not end with ${extensionSteps(PLACES).get(PLAN_STEPS) ?? ''}`,
    ]);
  });

  it('[PD-33] the core and the setup level do not hold the name of the owner of the repository', () => {
    const name = 'handbook/repository/config/repository.md';
    const config = '# Repository\n\n- `R`: `acme/app`.\n';
    expect(failuresWith({ [name]: config })).toStrictEqual({});
    expect(
      failuresWith({
        [name]: config,
        [TRACKER]: (SAMPLE[TRACKER] ?? '').replace('gh pr merge', 'gh pr merge -R acme/app'),
      })['repository-values'],
    ).toStrictEqual([`${TRACKER}:5 holds acme`]);
  });

  it('[PD-34] the kind run-stop is no change kind and no output kind, and the kind close still is (valid, invalid)', () => {
    expect(
      contractProblems(
        'w.md',
        '<contract>\n\n- changes: close: the issue.\n- retry: read-back: the issue state.\n\n</contract>\n',
      ),
    ).toStrictEqual([]);
    expect(
      contractProblems(
        'w.md',
        '<contract>\n\n- changes: run-stop: the run of a slot.\n- retry: read-back: the run.\n- outputs: run-stop: the run.\n\n</contract>\n',
      ),
    ).toStrictEqual([
      'w.md: unknown changes kind: run-stop',
      'w.md: unknown outputs kind: run-stop',
    ]);
  });

  it('[PD-5272-1] a responsibility, a route or a task that only a knowledge section names is on no flow (invalid)', () => {
    const alone = 'handbook/responsibilities/work/alone.md';

    expect(failuresWith({ [WORK]: withKnowledge(alone), [alone]: WORK_TEXT })).toStrictEqual({
      'off-flow': [`${alone} is on no flow from ${ENTRY}`],
    });
    for (const [file, text] of [
      ['handbook/routes/alone.md', ROUTE_TEXT],
      ['handbook/tasks/alone.md', SAMPLE[TASK] ?? ''],
    ] as const) {
      expect(failuresWith({ [WORK]: withKnowledge(file), [file]: text })['off-flow']).toStrictEqual(
        [`${file} is on no flow from ${ENTRY}`],
      );
    }
  });

  it('[PD-5272-2] a table, a flow tag, a gone path and a second title are reported in each kind of file they stand in, and the inbox is not read (invalid, valid)', () => {
    const faults = '\n| a | b |\n\n<do>\n\n- x\n\n</do>\n\n- See `handbook/gone`.\n';

    expect(failuresWith({ [FACT]: `${SAMPLE[FACT] ?? ''}${faults}` })).toStrictEqual({
      form: [`${FACT}:11 is a table row`],
      knowledge: [`${FACT}: a knowledge file has do tags`],
      paths: [`${FACT}:19 names handbook/gone`],
    });
    expect(failuresWith({ 'handbook/inbox/Note_1.md': `# Note\n${faults}` })).toStrictEqual({});

    const work = failuresWith({
      [WORK]: WORK_TEXT.replace('- Work.', '- Work.\n- See `handbook/gone`.\n| a | b |\n# Again'),
    });
    expect(work['paths']).toStrictEqual([`${WORK}:12 names handbook/gone`]);
    expect([...(work['form'] ?? [])].toSorted()).toStrictEqual(
      [`${WORK}:13 is a table row`, `${WORK}:14 is a second title`].toSorted(),
    );
    expect(
      failuresWith({ [WORK]: withKnowledge(RULES), [RULES]: '# Rules\n\n<do>\n\n- x\n\n</do>\n' }),
    ).toStrictEqual({ knowledge: [`${RULES}: a knowledge file has do tags`] });
  });

  it('[PD-5272-3] the check reports a wrong route title, a wrong step number, an empty do section, a second title and a wrong file name (invalid)', () => {
    const route = 'handbook/routes/in-red-review-by-kind-of-work.md';
    const name = 'handbook/common-knowledge/a--b.md';
    const failures = failuresWith({
      [route]: ROUTE_TEXT.replace('# Route: the kind of work', '# Routes: x'),
      [TASK]: (SAMPLE[TASK] ?? '').replace('\n2. ', '\n7. '),
      [WORK]: WORK_TEXT.replace('- Work.', 'Work.'),
      [FACT]: `${SAMPLE[FACT] ?? ''}\n# Again\n\n- See \`${name}\`.\n`,
      [name]: '# A\n',
    });

    expect(failures['routes']).toStrictEqual([`${route}:1 does not start with "Route:"`]);
    expect(failures['tasks']).toStrictEqual([`${TASK}: step 2 has the number 7`]);
    expect(failures['responsibilities']).toStrictEqual([`${WORK}: the do section has no step`]);
    expect([...(failures['form'] ?? [])].toSorted()).toStrictEqual(
      [`${name} is not in lower case with hyphens`, `${FACT}:11 is a second title`].toSorted(),
    );
  });

  it('[PD-5295-1] a tree with a job package reads its docs folder: the task, the step and the knowledge pass, and no other file of the package is read (valid)', () => {
    const root = sampleTree();
    const extra = { [`${JOB}/README.md`]: '# x', [`${JOBS}/README.md`]: '# x' };
    for (const [file, text] of Object.entries({ ...JOB_TREE, ...extra })) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
    }
    mkdirSync(path.join(root, JOBS, 'code-only', 'src'), { recursive: true });
    const docs = readProcessDocs(root, JOB_LAYOUT);
    expect(docs.kind).toBe('ok');
    const found = docs.kind === 'ok' ? docs.value : new Map<string, string>();
    expect([...found.keys()].filter((file) => file.startsWith(JOBS))).toStrictEqual([
      JOB_STEP,
      JOB_SIGNS,
      JOB_TASK,
    ]);
    expect(problemsOf(checkProcessDocs(found, JOB_PLACES))).toStrictEqual({});
    expect(run([...LAYOUT_ARGS, '--jobs', JOBS], root).code).toBe(EXIT_PASS);
    expect(run([...LAYOUT_ARGS, '--jobs', 'gone'], sampleTree()).code).toBe(EXIT_PASS);
  });

  it('[PD-5295-2] a job page is held to the rules of its kind: a dead step, a gone link, a wrong form, a product name and a wrong folder are each named (invalid)', () => {
    const lost = `${JOB}/docs/lost.md`;
    const gone = 'handbook/repository/knowledge/gone.md';
    const loose = `${JOB}/docs/steps/x.md`;
    const found = problemsOf(
      checkProcessDocs(
        sampleWith({
          ...JOB_TREE,
          [lost]: WORK_TEXT,
          [loose]: '# X\n',
          [JOB_STEP]: WORK_TEXT.replace('- Work.', '- Work with Codex.').replace(FACT, gone),
          [JOB_TASK]: `# Heal\n\n<steps>\n\n1. \`${JOB_STEP}\`\n\n</steps>\n`,
        }),
        JOB_PLACES,
      ),
    );
    expect(found).toStrictEqual({
      links: [`${JOB_STEP}:${String(LINK_LINE)} names ${gone}`],
      tasks: [`${JOB_TASK}: no task title`],
      folders: [`${loose} is no task, responsibility or knowledge file of a job`],
      'off-flow': [`${lost} is on no flow from ${ENTRY}`],
      'dead-files': [`${lost} is dead`, `${JOB_SIGNS} is dead`],
      'setup-words': [`${JOB_STEP} names a product or a model`],
      'extension-points': [`${JOB_STEP} names ${gone}, which is no extension point`],
    });
  });

  it('[PD-5295-3] a line of the entry may name the task of a job, and not a step of it (valid, invalid)', () => {
    const line = (file: string) => `- When the prompt asks to heal: read \`${file}\`.\n- Otherwise`;
    const entryWith = (file: string) =>
      `# ${ENTRY}\n\n${SWITCH.replace('- Otherwise', line(file))}`;
    const agentsOf = (file: string) =>
      problemsOf(
        checkProcessDocs(sampleWith({ ...JOB_TREE, [ENTRY]: entryWith(file) }), JOB_PLACES),
      )['agents'];
    expect(agentsOf(JOB_TASK)).toBeUndefined();
    expect(agentsOf(JOB_STEP)).toStrictEqual([
      `${ENTRY}: no task: - When the prompt asks to heal: read \`${JOB_STEP}\`.`,
    ]);
  });
});

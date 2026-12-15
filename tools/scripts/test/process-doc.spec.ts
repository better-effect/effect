import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  AGENTS,
  checkProcessDocs,
  contractProblems,
  cyclesOf,
  EXIT_PASS,
  EXIT_USAGE,
  readProcessDocs,
  responsibilityProblems,
  run,
  switchProblems,
  taskProblems,
  USAGE,
} from '../../../packages/tools/process-docs/src/index.ts';
import type { Check } from '../../../packages/tools/process-docs/src/index.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const TASK = 'ai-sdlc/tasks/run.md';
const WORK = 'ai-sdlc/responsibilities/work/do.md';
const FACT = 'ai-sdlc/common-knowledge/fact.md';
const TRACKER = 'ai-sdlc/setup/tracker.md';
const SWITCH = `<switch>\n\n- When the prompt asks for a run: read \`${TASK}\`.\n- Otherwise: read \`${TASK}\`.\n\n</switch>\n`;
const SAMPLE: Readonly<Record<string, string>> = {
  [AGENTS]: `# AGENTS.md\n\n${SWITCH}`,
  [TASK]: `# Task: run\n\n<steps>\n\n1. \`${WORK}\`\n\n</steps>\n`,
  [WORK]: `# Do\n\n<when>\n\n- Always.\n\n</when>\n\n<do>\n\n- Work.\n\n</do>\n\n<then>\n\n- Go back to your task.\n\n</then>\n\n<knowledge>\n\n- \`${FACT}\`\n\n</knowledge>\n`,
  [FACT]: `# Fact\n\n- \`queue\`: Queue the PR: <action>tracker:queue-pr</action>.\n\n<setup>\n\n- \`${TRACKER}\`\n\n</setup>\n`,
  [TRACKER]: '# Setup: the tracker\n\n<actions>\n\n- `queue-pr`: `gh pr merge`\n\n</actions>\n',
};

function problemsOf(checks: readonly Check[]): Readonly<Record<string, readonly string[]>> {
  return Object.fromEntries(
    checks.filter((check) => check.problems.length > 0).map((check) => [check.id, check.problems]),
  );
}

const sampleWith = (changes: Readonly<Record<string, string>>): ReadonlyMap<string, string> =>
  new Map(Object.entries({ ...SAMPLE, ...changes }));

const failuresWith = (
  changes: Readonly<Record<string, string>>,
): Readonly<Record<string, readonly string[]>> => problemsOf(checkProcessDocs(sampleWith(changes)));

describe('[process-doc] the process documents', () => {
  it('[PD-01] the process documents of this repository have no problem', () => {
    const docs = readProcessDocs(REPOSITORY);

    expect(docs.kind).toBe('ok');
    expect(docs.kind === 'ok' ? problemsOf(checkProcessDocs(docs.value)) : {}).toStrictEqual({});
  });

  it('[PD-02] the tool prints the count and passes on this repository', () => {
    expect(run([], REPOSITORY)).toStrictEqual({
      code: EXIT_PASS,
      lines: ['process-docs: 0 problems'],
    });
  });

  it('[PD-03] the tool takes no arguments', () => {
    expect(run(['--fix'], REPOSITORY)).toStrictEqual({ code: EXIT_USAGE, lines: [USAGE] });
  });

  it('[PD-04] a sample set of documents in the right form has no problem', () => {
    expect(failuresWith({})).toStrictEqual({});
  });

  it('[PD-05] a link to a file that does not exist is reported', () => {
    expect(
      failuresWith({
        [TASK]: '# Task: run\n\n<steps>\n\n1. `ai-sdlc/tasks/gone.md`\n\n</steps>\n',
      })['links'],
    ).toStrictEqual([`${TASK} names ai-sdlc/tasks/gone.md`]);
  });

  it('[PD-06] a file that no link reaches is reported as dead', () => {
    expect(failuresWith({ 'ai-sdlc/common-knowledge/alone.md': '# Alone\n' })).toStrictEqual({
      'dead-files': ['ai-sdlc/common-knowledge/alone.md is dead'],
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
    expect(switchProblems('r.md', '- When x: read `ai-sdlc/a.md`.\n')).toStrictEqual([
      'r.md: no switch tags',
    ]);
    expect(
      switchProblems('r.md', '<switch>\n\n- When x: read `ai-sdlc/a.md`.\n\n</switch>\n'),
    ).toStrictEqual(['r.md: the last line is not the one default']);
    expect(
      switchProblems(
        'r.md',
        '<switch>\n\n- Read all files.\n- Otherwise: go back to your task.\n\n</switch>\n',
      ),
    ).toStrictEqual(['r.md: no switch: - Read all files.', 'r.md: no target: - Read all files.']);
  });

  it('[PD-10] a task without a title, without tags or with a line that is no step is reported', () => {
    expect(taskProblems('t.md', '# Task: x\n\n1. `ai-sdlc/a.md`\n')).toStrictEqual([
      't.md: no steps tags',
    ]);
    expect(
      taskProblems('t.md', '# Run\n\n<steps>\n\n1. `ai-sdlc/a.md`\n- Then stop.\n\n</steps>\n'),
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
});

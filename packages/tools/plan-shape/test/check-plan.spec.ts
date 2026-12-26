import { describe, expect, it } from '@rstest/core';
import { checkPlan, EXIT_FAILURE, EXIT_PASS, REQUIRED_LINES } from '../src/index.ts';
import type { PlanProblem } from '../src/index.ts';
import {
  BASE,
  block,
  BLOCK_GUIDE,
  fakeSource,
  GUIDE,
  plan,
  runShape,
  validBlock,
} from './support/plan-text.ts';

const FILE = 'packages/tools/a.ts';
const BLOCK_FIX = 'Fix: add the missing lines.';
const CRITERION_FIX = 'Fix: write the criterion as: Given <state>, when <action>, then <result>.';
const PLACEHOLDER_FIX = 'Fix: replace the placeholder with the content, or delete the line.';
const WHO_HINT = '  - Who: RED or GREEN, and the reviewer.';
const WHAT_HINT = '  - What: the exports, test cases or edits, with names and signatures.';
const WHERE_HINT = '  - Where: the package, the build project and the allowed imports.';
const WHEN_HINT = '  - When: RED commit, before RED READY.';
const WHY_HINT = '  - Why: the acceptance criterion or decision that needs this file.';
const HOW_HINT = '  - How: numbered steps and the command that checks the file.';
const NO_HOW_LINES: readonly string[] = Object.freeze([
  '- Who: RED.',
  '- What: a test.',
  '- Where: tools.',
  '- When: RED.',
  '- Why: the criteria.',
]);

function criteriaPlan(lines: readonly string[]): string {
  return [BASE, '', '## Acceptance criteria', ...lines].join('\n');
}

function blockProblem(name: string, missing: string, hints: readonly string[]): PlanProblem {
  return {
    line: 4,
    guide: 'block',
    message: [`plan-shape: the block for ${name} has ${missing} line.`, BLOCK_FIX, ...hints],
  };
}

function criterionProblem(line: number, quote: string, missing: string): PlanProblem {
  return {
    line,
    guide: 'plan',
    message: [`plan-shape: the criterion "${quote}" has ${missing}.`, CRITERION_FIX],
  };
}

function placeholderProblem(quote: string): PlanProblem {
  return {
    line: 2,
    guide: 'plan',
    message: [`plan-shape: line 2 holds a template placeholder: "${quote}".`, PLACEHOLDER_FIX],
  };
}

describe('checkPlan', () => {
  it('[PSH-01] reports a file block that has no How line with its block guide', async () => {
    const outcome = await runShape(
      ['--file', 'plan.md'],
      fakeSource(plan([block(FILE, NO_HOW_LINES)])),
    );
    expect(outcome).toStrictEqual({
      code: EXIT_FAILURE,
      lines: [
        'plan-shape: the block for packages/tools/a.ts has no "How" line.',
        BLOCK_FIX,
        HOW_HINT,
        `Guide: ${BLOCK_GUIDE}`,
      ],
    });
  });

  it('[PSH-02] reports every missing block label in one group, in label order', () => {
    const two = ['- Who: RED.', '- What: tests.', '- Where: tools.', '- Why: the criteria.'];
    expect(checkPlan(plan([block(FILE, two)]))).toStrictEqual([
      blockProblem(FILE, 'no "When" and no "How"', [WHEN_HINT, HOW_HINT]),
    ]);
    const three = ['- Who: RED.', '- What: tests.', '- Where: tools.'];
    expect(checkPlan(plan([block(FILE, three)]))).toStrictEqual([
      blockProblem(FILE, 'no "When", no "Why" and no "How"', [WHEN_HINT, WHY_HINT, HOW_HINT]),
    ]);
    expect(checkPlan(plan([block(FILE, [])]))).toStrictEqual([
      blockProblem(FILE, 'no "Who", no "What", no "Where", no "When", no "Why" and no "How"', [
        WHO_HINT,
        WHAT_HINT,
        WHERE_HINT,
        WHEN_HINT,
        WHY_HINT,
        HOW_HINT,
      ]),
    ]);
    expect(REQUIRED_LINES).toStrictEqual(['Who', 'What', 'Where', 'When', 'Why', 'How']);
  });

  it('[PSH-03] treats an empty label as missing and ignores sub-bullet labels', () => {
    const lines = [
      '- Who:',
      '- What: a test.',
      '  - How: nested only.',
      '- Where: tools.',
      '- When: RED.',
      '- Why: the criteria.',
    ];
    expect(checkPlan(plan([block(FILE, lines)]))).toStrictEqual([
      blockProblem(FILE, 'no "Who" and no "How"', [WHO_HINT, HOW_HINT]),
    ]);
  });

  it('[PSH-04] reads the supported block label and heading forms', async () => {
    const labels = ['Who', 'What', 'Where', 'When', 'Why', 'How'];
    const complete = [
      labels.map((label) => `**${label}:** text.`),
      labels.map((label) => `* ${label}: text.`),
      labels.map((label) => `${label}: text.`),
      ['- Who: RED.', '- What: tests.', '- Where/When/Why/How: as above'],
    ];
    for (const lines of complete) {
      const source = fakeSource(plan([block(FILE, lines)]));
      expect(await runShape(['--file', 'plan.md'], source)).toStrictEqual({
        code: EXIT_PASS,
        lines: ['plan-shape: the plan is complete (1 file block, 0 criteria).'],
      });
    }
    const headings = [
      ['`packages/tools/a.ts:12`', FILE],
      ['`packages/tools/a.ts:12-20`', FILE],
      [
        'packages/tools/a.ts and packages/tools/b.ts',
        'packages/tools/a.ts and packages/tools/b.ts',
      ],
    ] as const;
    for (const [heading, name] of headings) {
      expect(checkPlan(plan([block(heading, NO_HOW_LINES)]))).toStrictEqual([
        blockProblem(name, 'no "How"', [HOW_HINT]),
      ]);
    }
  });

  it('[PSH-05] quotes the first 80 characters of a long criterion that has no Then', () => {
    const criterion = `Given ${'a'.repeat(90)} when a plan runs`;
    expect(checkPlan(criteriaPlan([`1. ${criterion}`]))).toStrictEqual([
      criterionProblem(4, `${criterion.slice(0, 80)}...`, 'no "Then"'),
    ]);
  });

  it('[PSH-06] finds a missing Given or When and joins the line below a criterion', () => {
    const incomplete = [
      '- When the tool runs,',
      'then it reads the line below.',
      '2. Given a valid plan, then the tool passes.',
    ];
    expect(checkPlan(criteriaPlan(incomplete))).toStrictEqual([
      criterionProblem(4, 'When the tool runs, then it reads the line below.', 'no "Given"'),
      criterionProblem(6, 'Given a valid plan, then the tool passes.', 'no "When"'),
    ]);
    const complete = [
      '- **Given** a plan, **when** it runs, **then** it passes.',
      '2. Given a plan, When it runs, Then it passes.',
    ];
    expect(checkPlan(criteriaPlan(complete))).toStrictEqual([]);
  });

  it('[PSH-07] reports a missing Base line and accepts plain, bold and listed Base lines', () => {
    expect(checkPlan(['## How', validBlock()].join('\n'))).toStrictEqual([
      {
        line: 0,
        guide: 'plan',
        message: [
          'plan-shape: the plan has no "Base:" line.',
          'Fix: add a line "Base: <sha>" with the output of: git rev-parse origin/main',
        ],
      },
    ]);
    const sha = BASE.slice('Base: '.length);
    for (const base of [BASE, `**Base:** ${sha}`, `- Base: ${sha}`]) {
      expect(checkPlan([base, '', '## How', validBlock()].join('\n'))).toStrictEqual([]);
    }
  });

  it('[PSH-08] reports each template placeholder with its line and ignores real text', () => {
    for (const value of ['<!-- draft -->', 'PC-xx', 'EA-xx', 'T-xxxx', '…', '#…']) {
      expect(checkPlan(`${BASE}\n${value}`)).toStrictEqual([placeholderProblem(value)]);
    }
    expect(checkPlan(`${BASE}\n${'x'.repeat(90)} PC-xx`)).toStrictEqual([
      placeholderProblem(`${'x'.repeat(80)}...`),
    ]);
    for (const value of ['T-1234', 'an ellipsis…inside']) {
      expect(checkPlan(`${BASE}\n${value}`)).toStrictEqual([]);
    }
  });

  it('[PSH-10] accepts a plan that has no criteria section and no How section', () => {
    expect(checkPlan(`${BASE}\n\n## What\n\nA short note.`)).toStrictEqual([]);
  });

  it('[PSH-14] ignores fenced text, headings that are no path, blocks outside How and code spans', () => {
    const text = [
      BASE,
      '```md',
      '## How',
      block(FILE, []),
      '## Acceptance criteria',
      '- Given only',
      'PC-xx',
      '```',
      '## Other',
      block('packages/tools/b.ts', []),
      '## How',
      '### Readers',
      '- a reader of the file',
      '### Package scaffold (red-files)',
      'a placeholder inside `PC-xx`',
    ].join('\n');
    expect(checkPlan(text)).toStrictEqual([]);
  });

  it('[PSH-18] names every missing word of a criterion in one group', async () => {
    const text = criteriaPlan([
      '- Given a plan, it passes.',
      '- The gate tests pass.',
      '- Given a plan, then it passes.',
    ]);
    const problems = [
      criterionProblem(4, 'Given a plan, it passes.', 'no "When" and no "Then"'),
      criterionProblem(5, 'The gate tests pass.', 'no "Given", no "When" and no "Then"'),
      criterionProblem(6, 'Given a plan, then it passes.', 'no "When"'),
    ];
    expect(checkPlan(text)).toStrictEqual(problems);
    expect(await runShape(['--file', 'plan.md'], fakeSource(text))).toStrictEqual({
      code: EXIT_FAILURE,
      lines: problems.flatMap((problem) => [...problem.message, `Guide: ${GUIDE}`]),
    });
  });

  it('[PSH-19] ends a criterion at a blank line before a column 0 paragraph', () => {
    const paragraph = ['- Given a plan, when it runs, it passes.', '', 'The gates then pass.'];
    expect(checkPlan(criteriaPlan(paragraph))).toStrictEqual([
      criterionProblem(4, 'Given a plan, when it runs, it passes.', 'no "Then"'),
    ]);
    const indented = ['- Given a plan, when it runs,', '', '  then it passes.'];
    expect(checkPlan(criteriaPlan(indented))).toStrictEqual([]);
  });

  it('[PSH-20] ignores a placeholder inside an indented fenced code block', () => {
    const text = plan([
      validBlock(),
      '## Acceptance criteria',
      '- Given a plan, when it runs, then it passes.',
      '  ```md',
      '  <!-- draft -->',
      '  ```',
    ]);
    expect(checkPlan(text)).toStrictEqual([]);
  });
});

import { describe, expect, it } from '@rstest/core';
import { checkPlan, EXIT_FAILURE, EXIT_PASS, EXIT_USAGE } from '../src/index.ts';
import { BASE, block, fakeSource, runShape, validBlock } from './support/plan-text.ts';

const SPEC = 'packages/a/test/a.spec.ts';
const FULL_CHECK = '4. **Given** the PR, **when** the full check runs, **then** every gate passes.';
const RED_BLOCK = '<!-- red-files\npackages/a/test/a.spec.ts\n-->';

function specBlock(why: string): string {
  const lines = ['Who: RED.', 'What: cases.', 'Where: a.', 'When: RED.', 'How: write it.'];
  return block(
    SPEC,
    [...lines, `Why: ${why}`].map((line) => `- ${line}`),
  );
}

function planWith(parts: readonly string[], criteria = 3): string {
  const items = Array.from(
    { length: criteria },
    (_item, at) => `${String(at + 1)}. Given a, when b, then c.`,
  );
  return [BASE, '', '## Acceptance criteria', ...items, FULL_CHECK, '', '## How', ...parts].join(
    '\n',
  );
}

function headlines(text: string, require?: 'form' | 'files' | 'tests'): readonly string[] {
  return checkPlan(text, require).map((problem) => problem.message[0] ?? '');
}

describe('unit tests generated from this BDD description: Given a plan with acceptance criteria, When plan-shape runs with --require, Then it names each criterion with no planned test and a missing RED block', () => {
  it('[PSH-18] a criterion that no test block names is a problem, the full check is none (invalid)', () => {
    const text = planWith([specBlock('criterion 1.'), validBlock(), RED_BLOCK]);
    expect(headlines(text, 'tests')).toStrictEqual([
      'plan-shape: the criterion 2 has no planned test.',
      'plan-shape: the criterion 3 has no planned test.',
    ]);
    expect(headlines(text, 'form')).toStrictEqual([]);
  });

  it('[PSH-19] a list, a range, a section on tests and a line with a reason each plan a test (valid)', () => {
    const whole = [
      [specBlock('criteria 1, 2 and 3.')],
      [specBlock('criteria 1 to 3.')],
      [
        specBlock('criterion 1.'),
        '### Tests by criterion',
        '- Criterion 2 and criterion 3: [A-1].',
      ],
      [specBlock('criteria 1 and 2.'), 'Criterion 3: no test, the text of a page changes.'],
    ];
    for (const parts of whole) {
      expect(headlines(planWith([...parts, RED_BLOCK]), 'tests')).toStrictEqual([]);
    }
  });

  it('[PSH-20] a mention in the block of a source file plans no test (invalid)', () => {
    const source = validBlock().replace('the acceptance criteria.', 'criterion 1.');
    expect(headlines(planWith([source], 1), 'tests')).toStrictEqual([
      'plan-shape: the criterion 1 has no planned test.',
    ]);
  });

  it('[PSH-22] a plan with a test file needs a RED block or the line RED files: none (invalid)', () => {
    const parts = [specBlock('criteria 1 to 3.')];
    expect(headlines(planWith(parts), 'tests')).toStrictEqual([
      'plan-shape: the plan lists test files and has no RED block and no line "RED files: none".',
    ]);
    expect(headlines(planWith([...parts, 'RED files: none']), 'tests')).toStrictEqual([]);
    expect(headlines(planWith([...parts, RED_BLOCK]), 'tests')).toStrictEqual([]);
  });

  it('[PSH-23] a plan with no file block, no criterion or no criterion number is a problem (invalid)', () => {
    expect(headlines(planWith([]), 'files')).toStrictEqual([
      'plan-shape: the plan has no file block.',
    ]);
    expect(headlines(`${BASE}\n\n## How\n${validBlock()}`, 'tests')).toStrictEqual([
      'plan-shape: the plan has no acceptance criterion.',
    ]);
    const bare = planWith([validBlock()], 0).replace(FULL_CHECK, '- Given a, when b, then c.');
    expect(headlines(bare, 'tests')).toStrictEqual([
      'plan-shape: the criterion "Given a, when b, then c." has no number.',
    ]);
  });

  it('[PSH-24] with --require the red-files comment is no template placeholder, another comment is one (valid)', () => {
    expect(headlines(planWith([validBlock(), RED_BLOCK]), 'form')).toStrictEqual([]);
    const filled = planWith([validBlock(), RED_BLOCK, '<!-- fill this -->']);
    expect(headlines(filled, 'form')).toHaveLength(1);
  });

  it('[PSH-26] with no --require the red-files comment is a placeholder as before (invalid)', () => {
    expect(headlines(planWith([validBlock(), RED_BLOCK]))).toHaveLength(1);
  });

  it('[PSH-25] --require selects the checks, and an unknown value is a usage error (invalid)', async () => {
    const source = fakeSource(planWith([validBlock()], 1));
    const codeWith = async (args: readonly string[]) =>
      (await runShape(['--file', 'plan.md', ...args], source)).code;
    expect(await codeWith([])).toBe(EXIT_PASS);
    expect(await codeWith(['--require', 'files'])).toBe(EXIT_PASS);
    expect(await codeWith(['--require', 'tests'])).toBe(EXIT_FAILURE);
    expect(await codeWith(['--require', 'all'])).toBe(EXIT_USAGE);
  });
});

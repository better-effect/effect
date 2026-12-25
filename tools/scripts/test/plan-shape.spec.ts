import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { op, panic, run as runOp } from '@better-effect/kernel';
import {
  checkPlan,
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  LINE_PREFIX,
  planShape,
  REQUIRED_LINES,
  USAGE,
} from '../../../packages/tools/plan-shape/src/index.ts';
import type { Outcome } from '../../../packages/tools/plan-shape/src/index.ts';
import { PlanBaseError } from '../../../packages/tools/plan-base-check/src/index.ts';
import type { PlanSource } from '../../../packages/tools/plan-base-check/src/index.ts';
import { valueOf } from '@better-effect/tools-test-support/results';
import {
  flagValue,
  nxRunArgs,
  REPOSITORY_ROOT,
} from '../../../packages/tools/repo-checks/src/index.ts';

const TARGET_ARGS = nxRunArgs('packages/tools/plan-shape');
const GUIDE = flagValue(TARGET_ARGS, '--guide');
const BLOCK_GUIDE = flagValue(TARGET_ARGS, '--block-guide');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempFolder(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'plan-shape-'));
  roots.push(root);
  return root;
}

function block(name: string, lines: readonly string[]): string {
  return [`### ${name}`, ...lines].join('\n');
}

function plan(parts: readonly string[]): string {
  return ['Base: e54af2fd1519b0c219876c8be5f8ea1789263daa', '', '## How', ...parts].join('\n');
}

function fakeSource(text: string): PlanSource {
  return () => op('source')(async () => Promise.resolve(text));
}

function failingSource(message: string): PlanSource {
  return () =>
    op<{ errors: PlanBaseError }>('source')(async (ctx) =>
      Promise.resolve(ctx.fail(new PlanBaseError({ message }))),
    );
}

async function runArgs(
  args: readonly string[],
  source: PlanSource = fakeSource(''),
): Promise<Outcome> {
  return valueOf(await runOp(planShape(args, source)));
}

async function runShape(
  args: readonly string[],
  source: PlanSource = fakeSource(''),
): Promise<Outcome> {
  return runArgs([...TARGET_ARGS, ...args], source);
}

function validBlock(name = 'packages/tools/plan-shape/src/index.ts'): string {
  return block(name, [
    '- Who: RED and GREEN.',
    '- What: the plan shape tool.',
    '- Where: packages/tools/plan-shape.',
    '- When: before hand-off.',
    '- Why: the acceptance criteria.',
    '- How: write and check the change.',
  ]);
}

function arrayProperty(target: readonly string[], key: string | symbol): unknown {
  if (key === 'length') return target.length;
  if (typeof key !== 'string') return undefined;
  const index = Number(key);
  return Number.isInteger(index) && index >= 0 && String(index) === key ? target[index] : undefined;
}

describe('plan-shape', () => {
  it('[PSH-01] reports a file block that has no How line with its block guide', async () => {
    const outcome = await runShape(
      [],
      fakeSource(
        plan([
          block('packages/tools/a.ts', [
            '- Who: RED.',
            '- What: a test.',
            '- Where: tools.',
            '- When: RED.',
            '- Why: PSH-01.',
          ]),
        ]),
      ),
    );
    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.lines.join('\n')).toContain('packages/tools/a.ts');
    expect(outcome.lines.join('\n')).toContain('How');
    expect(outcome.lines.filter((line) => line.startsWith('Fix:'))).toHaveLength(1);
    expect(outcome.lines.at(-1)).toBe(`Guide: ${BLOCK_GUIDE}`);
  });

  it('[PSH-02] reports every missing block label in label order and with matching hints', () => {
    const problems = checkPlan(
      plan([
        block('packages/tools/a.ts', [
          '- Who: RED.',
          '- What: tests.',
          '- Where: tools.',
          '- Why: PSH-02.',
        ]),
      ]),
    );
    expect(problems[0]?.message[0]).toContain('When');
    expect(problems[0]?.message[0]).toContain('How');
    const header = problems[0]?.message[0] ?? '';
    expect(header.indexOf('When')).toBeLessThan(header.indexOf('How'));
    expect(problems[0]?.message.filter((line) => line.startsWith('- '))).toHaveLength(2);
    expect(REQUIRED_LINES).toStrictEqual(['Who', 'What', 'Where', 'When', 'Why', 'How']);
    const none = checkPlan(plan([block('packages/tools/a.ts', [])]));
    expect(none[0]?.message[0]).toContain(
      'no "Who", no "What", no "Where", no "When", no "Why" and no "How"',
    );
    const three = checkPlan(
      plan([block('packages/tools/a.ts', ['- Who: RED.', '- What: tests.', '- Where: tools.'])]),
    );
    expect(three[0]?.message[0]).toContain('no "When", no "Why" and no "How"');
  });

  it('[PSH-03] treats an empty label as missing and ignores sub-bullet labels', () => {
    const problems = checkPlan(
      plan([
        block('packages/tools/a.ts', [
          '- Who:',
          '  - How: nested only.',
          '- What: a test.',
          '- Where: tools.',
          '- When: RED.',
          '- Why: PSH-03.',
        ]),
      ]),
    );
    expect(problems[0]?.message[0]).toContain('Who');
    expect(problems[0]?.message[0]).toContain('How');
  });

  it('[PSH-04] reads supported block label and heading forms', () => {
    const text = plan([
      block('`packages/tools/a.ts:12` and packages/tools/b.ts', [
        '**Who:** RED.',
        '* What: tests.',
        'Where/When/Why/How: as above.',
      ]),
    ]);
    expect(checkPlan(text)).toStrictEqual([]);
    expect(
      checkPlan(
        plan([
          block('packages/tools/a.ts', [
            'Who: RED.',
            'What: tests.',
            'Where: tools.',
            'When: RED.',
            'Why: PSH-04.',
            'How: steps.',
          ]),
        ]),
      ),
    ).toStrictEqual([]);
  });

  it('[PSH-05] quotes a criterion without Then and names the missing word', () => {
    const criterion = `Given ${'a'.repeat(90)} when a plan runs`;
    const problems = checkPlan(['## Acceptance criteria', `1. ${criterion}`].join('\n'));
    expect(problems[0]?.message.join('\n')).toContain('Then');
    expect(problems[0]?.message.join('\n')).toContain(`${criterion.slice(0, 80)}...`);
    expect(problems[0]?.guide).toBe('plan');
  });

  it('[PSH-06] finds each missing criterion word and joins continuation lines and numbered items', () => {
    const problems = checkPlan(
      [
        '## Acceptance criteria',
        '- When the tool runs, it reports a complete criterion.',
        '  The continuation belongs to the same criterion.',
        '2. Given a valid plan, Then the tool passes.',
        '3. **Given** a plan, **When** it runs, **Then** it passes.',
      ].join('\n'),
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]?.message.join(' ')).toContain('Given');
    expect(problems[0]?.message.join(' ')).toContain('continuation belongs');
    expect(problems[1]?.message.join(' ')).toContain('When');
    expect(
      checkPlan(
        ['## Acceptance criteria', '1. Given a plan, When it runs, Then it passes.'].join('\n'),
      ),
    ).toStrictEqual([]);
  });

  it('[PSH-07] reports a missing Base line and accepts plain, bold, and listed Base lines', () => {
    const missing = checkPlan(['## How', validBlock()].join('\n'));
    expect(missing[0]?.line).toBe(0);
    expect(missing[0]?.message[0]).toContain('Base');
    for (const base of ['Base: abc', '**Base:** abc', '- Base: abc']) {
      expect(
        checkPlan([base, '', '## How', validBlock()].join('\n')).some((item) => item.line === 0),
      ).toBe(false);
    }
  });

  it('[PSH-08] reports supported placeholders and ignores an ellipsis inside a word', () => {
    const values = ['<!-- draft -->', 'PC-xx', 'EA-xx', 'T-1234', '…', '#…'];
    for (const value of values) {
      const problem = checkPlan(`Base: x\n${value}`)[0];
      expect(problem?.line).toBe(2);
      expect(problem?.message.join(' ')).toContain(value);
    }
    const long = checkPlan(`Base: x\n${'x'.repeat(90)} PC-xx`)[0];
    expect(long?.message.join(' ')).toContain(`${'x'.repeat(80)}...`);
    expect(checkPlan('Base: x\nan ellipsis…inside')).toStrictEqual([]);
  });

  it('[PSH-09] passes complete plans with singular and plural counts from an asynchronous file source', async () => {
    const root = tempFolder();
    const file = path.join(root, 'plan.md');
    writeFileSync(
      file,
      plan([
        validBlock(),
        '## Acceptance criteria',
        '- Given a plan, When checked, Then it passes.',
      ]),
    );
    const one = await runShape(['--file', file]);
    expect(one.code).toBe(EXIT_PASS);
    expect(one.lines).toStrictEqual([
      `${LINE_PREFIX} the plan is complete (1 file block, 1 criterion).`,
    ]);
    const many = await runShape(
      ['--file', file],
      fakeSource(
        plan([
          validBlock('packages/tools/a.ts'),
          validBlock('packages/tools/b.ts'),
          validBlock('packages/tools/c.ts'),
          '## Acceptance criteria',
          '- Given a plan, When checked, Then it passes.',
          '- Given text, When read, Then it works.',
        ]),
      ),
    );
    expect(many.lines[0]).toContain('3 file blocks, 2 criteria');
    expect(readFileSync(file, 'utf8')).toContain('## How');
  });

  it('[PSH-10] passes when the Base line is present and the plan has no criteria or How section', () => {
    expect(checkPlan('Base: abc\n\n## Readers\n### packages/tools/a.ts\nWho: RED')).toStrictEqual(
      [],
    );
  });

  it('[PSH-11] prints the Base group first and then each other problem in plan order', () => {
    const problems = checkPlan(
      [
        '## How',
        block('packages/tools/a.ts', ['- Who: RED.']),
        '## Acceptance criteria',
        '- Given a plan, it has no When or Then.',
        'PC-xx',
      ].join('\n'),
    );
    expect(problems.map((problem) => problem.line)).toStrictEqual([0, 2, 4, 5]);
    expect(problems.map((problem) => problem.guide)).toStrictEqual([
      'plan',
      'block',
      'plan',
      'plan',
    ]);
  });

  it('[PSH-12] rejects wrong options without calling the source and accepts ignored cwd', async () => {
    const invalid: readonly (readonly string[])[] = [
      [],
      ['--guide', GUIDE, '--block-guide', BLOCK_GUIDE],
      ['--guide', GUIDE, '--block-guide', BLOCK_GUIDE, '--file', 'a', '--issue', '1'],
      ['--guide', GUIDE, '--block-guide', BLOCK_GUIDE, '--unknown', 'x', '--file', 'a'],
      ['--guide', GUIDE, '--block-guide', BLOCK_GUIDE, '--issue', 'x'],
      ['--guide', GUIDE, '--block-guide', BLOCK_GUIDE, '--file'],
      ['--unknown', 'x'],
      ['--issue', 'x'],
      ['--file'],
      ['--file', 'a'],
      ['--guide', GUIDE, '--file', 'a'],
      ['--block-guide', BLOCK_GUIDE, '--file', 'a'],
      ['--guide', GUIDE, '--block-guide', '', '--file', 'a'],
      ['--guide', GUIDE, '--block-guide', BLOCK_GUIDE, '--file', 'a', '--block-guide'],
    ];
    for (const args of invalid) {
      let called = false;
      const outcome = await runArgs(args, (options) => {
        called = true;
        return fakeSource('')(options);
      });
      expect(outcome).toStrictEqual({ code: EXIT_USAGE, lines: [USAGE] });
      expect(called).toBe(false);
    }
    const withCwd = await runShape(
      ['--file', 'plan.md', '--cwd', '/ignored'],
      fakeSource('Base: x'),
    );
    expect(withCwd.code).toBe(EXIT_PASS);
  });

  it('[PSH-13] turns a failed source and an unreadable file into one failure line', async () => {
    const failed = await runShape(['--file', 'plan.md'], failingSource('source failed'));
    expect(failed.code).toBe(EXIT_FAILURE);
    expect(failed.lines).toStrictEqual([`${LINE_PREFIX} source failed.`]);
    const missing = await runShape(['--file', path.join(tempFolder(), 'missing.md')]);
    expect(missing.code).toBe(EXIT_FAILURE);
    expect(missing.lines[0]).toMatch(/^plan-shape: /u);
  });

  it('[PSH-14] ignores fenced text, Readers, non-How blocks, scaffold headings, and inline placeholders', () => {
    const text = [
      'Base: x',
      '```md',
      '## How',
      block('packages/tools/a.ts', []),
      '## Acceptance criteria',
      '- Given only',
      'PC-xx',
      '```',
      '## Readers',
      block('packages/tools/b.ts', []),
      '## Other',
      block('packages/tools/c.ts', []),
      '## How',
      '### Readers',
      '### Package scaffold (red-files)',
      'placeholder inside `PC-xx`',
    ].join('\n');
    expect(checkPlan(text)).toStrictEqual([]);
  });

  it('[PSH-15] preserves tool exit codes for complete, incomplete, and invalid command line runs', () => {
    const root = tempFolder();
    const file = path.join(root, 'plan.md');
    writeFileSync(
      file,
      plan([
        validBlock(),
        '## Acceptance criteria',
        '- Given a plan, When checked, Then it passes.',
      ]),
    );
    const run = (args: readonly string[]) =>
      spawnSync(
        process.execPath,
        [SOURCE_CONDITION, 'packages/tools/plan-shape/src/main.ts', ...TARGET_ARGS, ...args],
        { cwd: REPOSITORY_ROOT, encoding: 'utf8' },
      );
    const good = run(['--file', file]);
    expect(good.status).toBe(0);
    expect(good.stdout).toContain('the plan is complete');
    writeFileSync(file, plan([block('packages/tools/a.ts', ['- Who: RED.'])]));
    const bad = run(['--file', file]);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('How');
    const usage = run(['--issue']);
    expect(usage.status).toBe(2);
    expect(usage.stderr).toContain(USAGE);
  });

  it('[PSH-16] reads caller arguments once and calls the source once', async () => {
    let first = true;
    const changing = new Proxy(
      ['--file', 'plan.md', '--guide', GUIDE, '--block-guide', BLOCK_GUIDE],
      {
        get(target, key) {
          if (key === '0') {
            if (first) {
              first = false;
              return '--file';
            }
            return '--issue';
          }
          return arrayProperty(target, key);
        },
      },
    );
    let calls = 0;
    const source: PlanSource = () => {
      calls += 1;
      return fakeSource(calls === 1 ? plan([validBlock()]) : 'unexpected second source result')({
        input: { kind: 'file', path: 'plan.md' },
        cwd: '.',
        guide: GUIDE,
      });
    };
    expect((await runArgs(changing, source)).code).toBe(EXIT_PASS);
    expect(calls).toBe(1);
    const callsBeforeBadArgs = calls;
    for (const args of [
      new Proxy([], {
        get: () => panic(new Error('args')),
      }),
      new Proxy(['x'], {
        get: (target, key) =>
          key === '0' ? panic(new Error('index')) : arrayProperty(target, key),
      }),
      new Proxy([], {
        get: (_target, key) => (key === 'length' ? 65 : undefined),
      }),
      new Proxy([], {
        get: (_target, key) => (key === 'length' ? 1.5 : undefined),
      }),
    ]) {
      const outcome = await runArgs(args, source);
      expect(outcome.lines).toStrictEqual([`${LINE_PREFIX} cannot read the arguments.`]);
      expect(calls).toBe(callsBeforeBadArgs);
    }
    let thrownCalls = 0;
    const throws: PlanSource = () => {
      thrownCalls += 1;
      return panic(new Error('source call'));
    };
    expect((await runShape(['--file', 'plan.md'], throws)).lines).toStrictEqual([
      `${LINE_PREFIX} cannot read the plan source.`,
    ]);
    expect(thrownCalls).toBe(1);
  });

  it('[PSH-17] uses caller guide paths and the last block-guide option', async () => {
    const outcome = await runArgs(
      [
        '--guide',
        'first.md',
        '--block-guide',
        'second.md',
        '--file',
        'plan.md',
        '--block-guide',
        'third.md',
      ],
      fakeSource(
        plan([
          block('packages/tools/a.ts', ['- Who: RED.']),
          '## Acceptance criteria',
          '- Given a plan, Then it fails.',
          'PC-xx',
        ]),
      ),
    );
    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.lines.join('\n')).toContain('Guide: third.md');
    expect(outcome.lines.join('\n')).toContain('Guide: first.md');
    expect(GUIDE).toBeTruthy();
    expect(BLOCK_GUIDE).toBeTruthy();
  });

  it('[PSH-18] groups multiple missing criterion words with one fix line', () => {
    const problems = checkPlan(
      [
        'Base: x',
        '## Acceptance criteria',
        '- Given a plan, it passes.',
        '- A plan fails.',
        '- Given a plan, Then it passes.',
      ].join('\n'),
    );
    expect(problems[0]?.message[0]).toContain('no "When"');
    expect(problems[0]?.message[0]).toContain('no "Then"');
    expect(problems[0]?.message.filter((line) => line.startsWith('Fix:'))).toHaveLength(1);
    expect(problems[1]?.message[0]).toContain('no "Given", no "When" and no "Then"');
    expect(problems[2]?.message[0]).toContain('has no "When".');
    expect(problems[2]?.guide).toBe('plan');
  });
});

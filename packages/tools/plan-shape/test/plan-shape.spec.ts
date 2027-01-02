import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { PlanSource } from '@better-effect/tools-plan-base-check';
import {
  checkPlan,
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  LINE_PREFIX,
  USAGE,
} from '../src/index.ts';
import {
  BASE,
  block,
  BLOCK_GUIDE,
  failingSource,
  fakeSource,
  GUIDE,
  GUIDE_ARGS,
  plan,
  runArgs,
  runShape,
  validBlock,
} from './support/plan-text.ts';

const SOURCE_CONDITION = '--conditions=@better-effect/source';
const ENTRY = path.resolve(import.meta.dirname, '../src/main.ts');
const CRITERION = '- Given a plan, when checked, then it passes.';
const PASS_LINE = `${LINE_PREFIX} the plan is complete (1 file block, 1 criterion).`;
const FILE_ARGS: readonly string[] = Object.freeze(['--file', 'plan.md', ...GUIDE_ARGS]);
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempFile(name: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'plan-shape-'));
  roots.push(root);
  return path.join(root, name);
}

function completePlan(): string {
  return plan([validBlock(), '## Acceptance criteria', CRITERION]);
}

function problemPlan(): string {
  return [
    '## How',
    block('packages/tools/a.ts', ['- Who: RED.']),
    '## Acceptance criteria',
    '- Given a plan, it passes.',
    '',
    'PC-xx',
  ].join('\n');
}

function counted(source: PlanSource): {
  readonly source: PlanSource;
  readonly calls: () => number;
} {
  let calls = 0;
  return {
    source: (options) => {
      calls += 1;
      return source(options);
    },
    calls: () => calls,
  };
}

function argsWith(key: string, read: () => unknown): readonly string[] {
  return new Proxy([...FILE_ARGS], {
    get: (target, name) => {
      const value: unknown = name === key ? read() : Reflect.get(target, name);
      return value;
    },
  });
}

function guideLines(lines: readonly string[]): readonly string[] {
  return lines.filter((line) => line.startsWith('Guide: '));
}

describe('planShape', () => {
  it('[PSH-09] passes complete plans with singular and plural counts', async () => {
    const file = tempFile('plan.md');
    writeFileSync(file, completePlan());
    expect(await runShape(['--file', file])).toStrictEqual({ code: EXIT_PASS, lines: [PASS_LINE] });
    const many = plan([
      validBlock('packages/tools/a.ts'),
      validBlock('packages/tools/b.ts'),
      validBlock('packages/tools/c.ts'),
      '## Acceptance criteria',
      CRITERION,
      CRITERION,
    ]);
    expect(await runShape(['--file', 'plan.md'], fakeSource(many))).toStrictEqual({
      code: EXIT_PASS,
      lines: [`${LINE_PREFIX} the plan is complete (3 file blocks, 2 criteria).`],
    });
  });

  it('[PSH-11] prints the Base group first and then each other problem in plan order', async () => {
    const problems = checkPlan(problemPlan());
    expect(problems.map((problem) => problem.line)).toStrictEqual([0, 2, 5, 7]);
    expect(problems.map((problem) => problem.guide)).toStrictEqual([
      'plan',
      'block',
      'plan',
      'plan',
    ]);
    expect(await runShape(['--file', 'plan.md'], fakeSource(problemPlan()))).toStrictEqual({
      code: EXIT_FAILURE,
      lines: [
        'plan-shape: the plan has no "Base:" line.',
        'Fix: add a line "Base: <sha>" with the output of: git rev-parse origin/main',
        `Guide: ${GUIDE}`,
        'plan-shape: the block for packages/tools/a.ts has no "What", no "Where", no "When", no "Why" and no "How" line.',
        'Fix: add the missing lines.',
        '  - What: the exports, test cases or edits, with names and signatures.',
        '  - Where: the package, the build project and the allowed imports.',
        '  - When: RED commit, before RED READY.',
        '  - Why: the acceptance criterion or decision that needs this file.',
        '  - How: numbered steps and the command that checks the file.',
        `Guide: ${BLOCK_GUIDE}`,
        'plan-shape: the criterion "Given a plan, it passes." has no "When" and no "Then".',
        'Fix: write the criterion as: Given <state>, when <action>, then <result>.',
        `Guide: ${GUIDE}`,
        'plan-shape: line 7 holds a template placeholder: "PC-xx".',
        'Fix: replace the placeholder with the content, or delete the line.',
        `Guide: ${GUIDE}`,
      ],
    });
    const blockLast = [
      BASE,
      'PC-xx',
      '## Acceptance criteria',
      '- Given a plan, it passes.',
      '',
      '## How',
      block('packages/tools/a.ts', ['- Who: RED.']),
    ].join('\n');
    const reordered = checkPlan(blockLast);
    expect(reordered.map((problem) => problem.line)).toStrictEqual([2, 4, 7]);
    expect(reordered.map((problem) => problem.guide)).toStrictEqual(['plan', 'plan', 'block']);
  });

  it('[PSH-12] rejects wrong options without calling the source and ignores cwd', async () => {
    const invalid: readonly (readonly string[])[] = [
      [...GUIDE_ARGS],
      [...GUIDE_ARGS, '--file', 'a', '--issue', '1'],
      [...GUIDE_ARGS, '--unknown', 'x', '--file', 'a'],
      [...GUIDE_ARGS, '--issue'],
      [...GUIDE_ARGS, '--issue', 'x'],
      [...GUIDE_ARGS, '--file'],
      ['--block-guide', BLOCK_GUIDE, '--file', 'a'],
      ['--guide', GUIDE, '--file', 'a'],
      ['--guide', GUIDE, '--block-guide', '', '--file', 'a'],
      [...GUIDE_ARGS, '--file', 'a', '--block-guide'],
      [...GUIDE_ARGS, '--file', 'a', '--repo', 'owner/name'],
    ];
    for (const args of invalid) {
      const spy = counted(fakeSource(BASE));
      expect(await runArgs(args, spy.source)).toStrictEqual({ code: EXIT_USAGE, lines: [USAGE] });
      expect(spy.calls()).toBe(0);
    }
    const withCwd = await runShape(['--file', 'plan.md', '--cwd', 'x'], fakeSource(BASE));
    expect(withCwd.code).toBe(EXIT_PASS);
  });

  it('[PSH-13] turns a failed source and an unreadable file into one failure line', async () => {
    const failed = await runShape(['--file', 'plan.md'], failingSource('source failed'));
    expect(failed).toStrictEqual({ code: EXIT_FAILURE, lines: ['plan-shape: source failed.'] });
    const file = tempFile('missing.md');
    const missing = await runShape(['--file', file]);
    expect(missing.code).toBe(EXIT_FAILURE);
    expect(missing.lines).toHaveLength(1);
    expect(missing.lines[0]?.startsWith(`plan-shape: cannot read ${file}`)).toBe(true);
  });

  it('[PSH-15] exits the process with the code of the outcome', () => {
    const start = (args: readonly string[]) =>
      spawnSync(process.execPath, [SOURCE_CONDITION, ENTRY, ...GUIDE_ARGS, ...args], {
        encoding: 'utf8',
      });
    const file = tempFile('plan.md');
    writeFileSync(file, completePlan());
    const good = start(['--file', file]);
    expect(good.stdout).toBe(`${PASS_LINE}\n`);
    expect(good.status).toBe(0);
    const lines = ['- Who: RED.', '- What: a test.', '- Where/When/Why: as above.'];
    writeFileSync(file, plan([block('packages/tools/a.ts', lines)]));
    const bad = start(['--file', file]);
    expect(bad.stderr).toContain(
      'plan-shape: the block for packages/tools/a.ts has no "How" line.\n',
    );
    expect(bad.status).toBe(1);
    const usage = start(['--issue']);
    expect(usage.stderr).toContain(USAGE);
    expect(usage.status).toBe(2);
  });

  it('[PSH-16] reads the caller arguments once and calls the source once', async () => {
    const refused = [
      argsWith('0', () => panic(new Error('index'))),
      argsWith('length', () => panic(new Error('length'))),
      argsWith('length', () => 65),
      argsWith('length', () => 1.5),
      argsWith('length', () => -1),
    ];
    for (const args of refused) {
      const spy = counted(fakeSource(completePlan()));
      expect(await runArgs(args, spy.source)).toStrictEqual({
        code: EXIT_FAILURE,
        lines: ['plan-shape: cannot read the arguments.'],
      });
      expect(spy.calls()).toBe(0);
    }
    const pairs = Array.from({ length: 30 }, () => ['--file', 'plan.md']).flat();
    const longest = [...GUIDE_ARGS, ...pairs];
    expect(longest).toHaveLength(64);
    expect((await runArgs(longest, fakeSource(completePlan()))).code).toBe(EXIT_PASS);

    let reads = 0;
    const changing = argsWith('0', () => {
      reads += 1;
      return reads === 1 ? '--file' : '--issue';
    });
    const once = counted(fakeSource(completePlan()));
    expect((await runArgs(changing, once.source)).code).toBe(EXIT_PASS);
    expect(once.calls()).toBe(1);

    const throwing = counted(() => panic(new Error('source call')));
    expect(await runShape(['--file', 'plan.md'], throwing.source)).toStrictEqual({
      code: EXIT_FAILURE,
      lines: ['plan-shape: cannot read the plan source.'],
    });
    expect(throwing.calls()).toBe(1);

    const answers = [completePlan()];
    const unstable = counted((options) => fakeSource(answers.pop() ?? 'other text')(options));
    expect((await runShape(['--file', 'plan.md'], unstable.source)).code).toBe(EXIT_PASS);
    expect(unstable.calls()).toBe(1);
  });

  it('[PSH-17] ends each group with the guide that the caller gives for it', async () => {
    const args = ['--guide', 'first.md', '--block-guide', 'second.md', '--file', 'plan.md'];
    const source = fakeSource(problemPlan());
    expect(guideLines((await runArgs(args, source)).lines)).toStrictEqual([
      'Guide: first.md',
      'Guide: second.md',
      'Guide: first.md',
      'Guide: first.md',
    ]);
    const later = await runArgs([...args, '--block-guide', 'third.md'], source);
    expect(guideLines(later.lines)).toStrictEqual([
      'Guide: first.md',
      'Guide: third.md',
      'Guide: first.md',
      'Guide: first.md',
    ]);
  });
});

import { afterAll, describe, expect, it } from '@rstest/core';
import { join } from 'node:path';
import ts from 'typescript';
import {
  EMPTY_ASSERTION_RULE,
  LEFT_CAST_EXPORTED,
  LEFT_CAST_NOT_ARGUMENT,
  LEFT_CAST_NOT_NEEDED,
  LEFT_CAST_NO_PROJECT,
  LEFT_CAST_OTHER_ERROR,
  LEFT_CAST_SAME_LINE,
  LEFT_CAST_SHAPE,
  LEFT_EMPTY_NOT_ARRAY_TYPE,
} from '../src/check/fix-sites.ts';
import {
  cleanupProjects,
  fixtureProject,
  rewrite,
  usePipelineTimeout,
} from './support/check-fix-sites.ts';
import type { Rewritten } from './support/check-fix-sites.ts';
import { readFileText } from './support/project.ts';

usePipelineTimeout();

afterAll(cleanupProjects);

const FILE = 'test/a.spec.ts';
const MARK = 'mechanical (allow-list)';

const WRONG = 'declare const wrong: string;';
const TAKE_NUMBER = 'declare function take(value: number): void;';
const TAKE_GENERIC = 'declare function take<S extends { a: number }>(value: S): S;';

function textOf(lines: readonly string[], eol = '\n'): string {
  return [...lines, 'export {};', ''].join(eol);
}

function directive(callee: string, indent = ''): string {
  return `${indent}// @ts-expect-error -- ${callee} gets an argument of the wrong type, on purpose`;
}

function lineOf(lines: readonly string[], fragment: string): number {
  return lines.findIndex((line) => line.includes(fragment)) + 1;
}

function siteLineOf(line: number, outcome: string): string {
  return `check --fix: ${FILE}:${String(line)} ${EMPTY_ASSERTION_RULE}: ${outcome}`;
}

function leftLine(line: number, reason: string): string {
  return siteLineOf(line, `left for the agent: ${reason}`);
}

function ruleLines(result: Rewritten): readonly string[] {
  return result.lines.filter(
    (line) => line.startsWith('check --fix: ') && line.includes(` ${EMPTY_ASSERTION_RULE}: `),
  );
}

async function rewritten(
  source: string,
  extra: Readonly<Record<string, string>> = {},
): Promise<{ readonly dir: string; readonly result: Rewritten }> {
  const dir = await fixtureProject({ [FILE]: source, ...extra });
  return { dir, result: await rewrite(dir, FILE) };
}

function errorsOf(path: string): readonly string[] {
  const program = ts.createProgram([path], {
    target: ts.ScriptTarget.ES2023,
    strict: true,
    noEmit: true,
    types: [],
  });
  return program.getSemanticDiagnostics().map((diagnostic) => {
    const { file, start } = diagnostic;
    const at =
      file === undefined || start === undefined
        ? undefined
        : file.getLineAndCharacterOfPosition(start);
    const line = at === undefined ? '' : (file?.text.split('\n')[at.line] ?? '');
    const { messageText } = diagnostic;
    const message = typeof messageText === 'string' ? messageText : messageText.messageText;
    return `${String(diagnostic.code)} ${String(at?.character)} ${line} ${message}`;
  });
}

type Rewrite = readonly [string, readonly string[], string, string, string];

const REWRITES: readonly Rewrite[] = [
  [
    'a generic function with a constraint',
    [TAKE_GENERIC, WRONG],
    'take(wrong as never);',
    'take(wrong);',
    '`take`',
  ],
  [
    'a `new` expression',
    ['declare class Box { constructor(value: number); }', WRONG],
    'new Box(wrong as never);',
    'new Box(wrong);',
    '`Box`',
  ],
  ['an angle bracket cast', [TAKE_NUMBER, WRONG], 'take(<never>wrong);', 'take(wrong);', '`take`'],
  [
    'a member callee',
    ['declare const api: { take(value: number): void };', WRONG],
    'api.take(wrong as never);',
    'api.take(wrong);',
    '`api.take`',
  ],
  [
    'a callee that is no plain chain',
    ['declare function make(): { take(value: number): void };', WRONG],
    'make().take(wrong as never);',
    'make().take(wrong);',
    'the call',
  ],
];

type Left = readonly [string, readonly string[], readonly string[], string];

const LEFT: readonly Left[] = [
  [
    'CWA-04',
    ['declare function take(value: string): void;', WRONG],
    ['take(wrong as never);'],
    LEFT_CAST_NOT_NEEDED,
  ],
  [
    'CWA-04',
    ['declare function list(value: readonly string[]): void;'],
    ['list(<never>[]);'],
    LEFT_CAST_NOT_NEEDED,
  ],
  [
    'CWA-05',
    [TAKE_NUMBER, WRONG],
    ['take(wrong as never); take(wrong as never);'],
    LEFT_CAST_SAME_LINE,
  ],
  ['CWA-06', [TAKE_NUMBER, WRONG], ['take(wrong as unknown as never);'], LEFT_CAST_SHAPE],
  ['CWA-06', [TAKE_NUMBER, WRONG], ['take(wrong /* why */ as never);'], LEFT_CAST_SHAPE],
  [
    'CWA-07',
    ['declare function take(value: number): number;', WRONG],
    ['export const result = take(wrong as never);'],
    LEFT_CAST_EXPORTED,
  ],
  [
    'CWA-08',
    [TAKE_GENERIC, WRONG],
    ['const other: { b: number } = take(', '  wrong as never,', ');'],
    LEFT_CAST_OTHER_ERROR,
  ],
  [
    'CWA-13',
    ['declare function identity<T>(value: T): T;', WRONG],
    ['const count: number = identity(wrong as never);'],
    LEFT_CAST_NOT_ARGUMENT,
  ],
  [
    'CWA-14',
    [TAKE_GENERIC, WRONG],
    ['const other: { b: number } = take(wrong as never);'],
    LEFT_CAST_NOT_ARGUMENT,
  ],
  [
    'CWA-14',
    [TAKE_NUMBER, WRONG],
    ["const bad: number = 'old'; take(wrong as never);"],
    LEFT_CAST_NOT_ARGUMENT,
  ],
  [
    'CWA-16',
    ['declare function take(value: { a: number }): void;', WRONG],
    ['take({ a: wrong } as never);'],
    LEFT_CAST_NOT_ARGUMENT,
  ],
];

const CHECKED: readonly string[] = [
  TAKE_NUMBER,
  WRONG,
  "const count: number = 'old';",
  'take(wrong as never);',
  'take(',
  '  wrong as never,',
  ');',
  'void count;',
];

describe('check --fix on a cast test argument', () => {
  it('[CWA-01] removes `as never` and writes a directive with a reason above the line', async () => {
    const before = [TAKE_NUMBER, WRONG, 'take(wrong as never);'];
    const { result } = await rewritten(textOf(before));
    expect(result.text).toBe(textOf([TAKE_NUMBER, WRONG, directive('`take`'), 'take(wrong);']));
    expect(result.lines).toContain(`fixed: ${FILE} (wrong-argument)`);
    expect(ruleLines(result)).toEqual([siteLineOf(3, MARK)]);
  });

  for (const [title, head, call, after, callee] of REWRITES) {
    it(`[CWA-02] rewrites the argument of ${title}`, async () => {
      const { result } = await rewritten(textOf([...head, call]));
      expect(result.text).toBe(textOf([...head, directive(callee), after]));
      expect(ruleLines(result)).toEqual([siteLineOf(head.length + 1, MARK)]);
    });
  }

  for (const [name, eol] of [
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ] as const) {
    it(`[CWA-03] puts the directive above the argument line with its indentation and ${name}`, async () => {
      const head = ['declare function take(first: number, second: number): void;', WRONG];
      const before = [...head, 'take(', '  1,', '  wrong as never,', ');'];
      const after = [...head, 'take(', '  1,', directive('`take`', '  '), '  wrong,', ');'];
      const { result } = await rewritten(textOf(before, eol));
      expect(result.text).toBe(textOf(after, eol));
      expect(ruleLines(result)).toEqual([siteLineOf(lineOf(before, 'as never'), MARK)]);
    });
  }

  for (const [id, head, call, reason] of LEFT) {
    it(`[${id}] leaves ${call.join(' ')} for the agent with its reason`, async () => {
      const lines = [...head, ...call];
      const original = textOf(lines);
      const { result } = await rewritten(original);
      const site = leftLine(lineOf(lines, 'never'), reason);
      const casts = call.join('\n').split('never').length - 1;
      expect(result.text).toBe(original);
      expect(ruleLines(result)).toEqual(Array.from({ length: casts }, () => site));
    });
  }

  it('[CWA-09] leaves a cast in a file that no tsconfig includes', async () => {
    const lines = [TAKE_NUMBER, WRONG, 'take(wrong as never);'];
    const original = textOf(lines);
    const { result } = await rewritten(original, {
      'tsconfig.json': JSON.stringify({
        compilerOptions: { strict: true, noEmit: true, types: [] },
        include: ['src/**/*.ts'],
      }),
      'src/keep.ts': 'export const keep = 1;\n',
    });
    expect(result.text).toBe(original);
    expect(ruleLines(result)).toEqual([leftLine(3, LEFT_CAST_NO_PROJECT)]);
  });

  it('[CWA-10] keeps the type errors of the file and leaves no directive unused', async () => {
    const dir = await fixtureProject({ [FILE]: textOf(CHECKED) });
    const before = errorsOf(join(dir, FILE));
    const result = await rewrite(dir, FILE);
    const after = errorsOf(join(dir, FILE));
    expect(result.text.split(directive('`take`').trim())).toHaveLength(3);
    expect(before.length).toBeGreaterThan(0);
    expect(after).toEqual(before);
    expect(after.filter((error) => error.startsWith('2578 '))).toEqual([]);
  });

  it('[CWA-11] changes nothing on a second run', async () => {
    const { dir, result } = await rewritten(textOf(CHECKED));
    const second = await rewrite(dir, FILE);
    expect(ruleLines(result).some((line) => line.endsWith(MARK))).toBe(true);
    expect(second.text).toBe(result.text);
    expect(second.lines.some((line) => line.endsWith(MARK))).toBe(false);
  });

  it('[CWA-12] [regression] gives no line for another cast or for a file under src', async () => {
    const original = textOf([
      TAKE_NUMBER,
      WRONG,
      'type User = string;',
      'const flags = [1] as const;',
      'take(wrong as User);',
      'const loose = wrong as never;',
      'void [flags, loose];',
    ]);
    const source = textOf([TAKE_NUMBER, WRONG, 'take(wrong as never);']);
    const { dir, result } = await rewritten(original, { 'src/a.ts': source });
    expect(result.text).toBe(original);
    await expect(readFileText(dir, 'src/a.ts')).resolves.toBe(source);
    expect(ruleLines(result)).toEqual([]);
  });

  it('[CWA-15] [regression] gives `[] as never` exactly one line, of the empty-array step', async () => {
    const original = textOf([
      'declare function list(value: readonly string[]): void;',
      'list([] as never);',
    ]);
    const { result } = await rewritten(original);
    expect(result.text).toBe(original);
    expect(ruleLines(result)).toEqual([leftLine(2, LEFT_EMPTY_NOT_ARRAY_TYPE)]);
  });
});

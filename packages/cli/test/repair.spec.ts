import { afterAll, describe, expect, it } from '@rstest/core';
import { parseTscOutput, repairLoop } from '../src/repair.ts';
import type { Exec } from '../src/ports.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { diagnostic, locate, scriptedTsc } from './support/repair-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';

const NOT_FOUND_SOURCE = [
  "import { op } from '@better-effect/core';",
  "class NotFound extends Error { readonly _tag = 'NotFound'; }",
  'export const load = (id: string) =>',
  '  op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound(id)));',
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  "  const s = await use(load('x'));",
  '  return s;',
  '});',
  '',
].join('\n');

const CLASSIFY_SOURCE = [
  "import { airlock } from '@better-effect/core';",
  'export const call = (url: string) =>',
  '  airlock({ classify: (cause) => cause })(() => fetch(url));',
  '',
].join('\n');

const DEEP_CHAIN_SOURCE = [
  "import { op } from '@better-effect/core';",
  "class NotFound extends Error { override readonly name = 'NotFound' as const; }",
  'export const load = (id: string) =>',
  "  op<{ errors: NotFound }>('load')(async ({ fail }) => fail(new NotFound(id)));",
  "export const level1 = op<{ errors: never }>('level1')(async ({ use }) => use(load('x')));",
  "export const level2 = op<{ errors: never }>('level2')(async ({ use }) => use(level1));",
  "export const level3 = op<{ errors: never }>('level3')(async ({ use }) => use(level2));",
  "export const level4 = op<{ errors: never }>('level4')(async ({ use }) => use(level3));",
  "export const level5 = op<{ errors: never }>('level5')(async ({ use }) => use(level4));",
  "export const level6 = op<{ errors: never }>('level6')(async ({ use }) => use(level5));",
  '',
].join('\n');

afterAll(cleanupProjects);

describe('repair', () => {
  it(
    '[repair] the default round limit is 5',
    async () => {
      const dir = await makeProject({
        'src/a.ts': DEEP_CHAIN_SOURCE,
        'package.json': '{"type":"module"}',
      });
      await linkWorkspace(dir, ['core']);
      const at = locate(DEEP_CHAIN_SOURCE, "load('x')));");
      const { ports, calls } = scriptedTsc([
        diagnostic('src/a.ts', at, 2345, 'scripted type error'),
      ]);
      const result = await valueOfOp(repairLoop(await projectInfo(dir), ports));
      const text = await readFileText(dir, 'src/a.ts');
      expect(result.rounds).toBe(5);
      expect(calls).toHaveLength(6);
      expect(text).not.toContain("op<{ errors: never }>('level5')");
      expect(text).toContain("op<{ errors: never }>('level6')");
      expect(result.exitCode).toBe(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[repair] a clean project needs no round', async () => {
    const dir = await makeProject({ 'src/a.ts': NOT_FOUND_SOURCE });
    const { ports, calls } = scriptedTsc(['']);
    const result = await valueOfOp(repairLoop(await projectInfo(dir), ports));
    expect(result).toStrictEqual({
      rounds: 0,
      changedFiles: [],
      remaining: [],
      unknownFailureSites: [],
      exitCode: 0,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toStrictEqual(expect.arrayContaining(['--noEmit', '-p', 'tsconfig.json']));
  });

  it('[repair] an unrelated type error is left, reported, and ends with exit code 3', async () => {
    const dir = await makeProject({ 'src/a.ts': NOT_FOUND_SOURCE });
    const out = diagnostic(
      'src/a.ts',
      { line: 7, column: 10 },
      2322,
      "Type 'string' is not assignable to type 'number'.",
    );
    const { ports } = scriptedTsc([out]);
    const result = await valueOfOp(repairLoop(await projectInfo(dir), ports));
    expect(result.exitCode).toBe(3);
    expect(result.rounds).toBe(0);
    expect(result.changedFiles).toStrictEqual([]);
    expect(result.remaining).toStrictEqual([
      {
        file: 'src/a.ts',
        line: 7,
        column: 10,
        code: 2322,
        message: "Type 'string' is not assignable to type 'number'.",
      },
    ]);
    expect(await readFileText(dir, 'src/a.ts')).toBe(NOT_FOUND_SOURCE);
  });

  it('[repair] a still-failing untyped failure site falls back to UnknownFailure', async () => {
    const dir = await makeProject({ 'src/a.ts': CLASSIFY_SOURCE });
    const at = locate(CLASSIFY_SOURCE, '=> cause');
    const out = diagnostic(
      'src/a.ts',
      { line: at.line, column: at.column + '=> '.length },
      2322,
      "Type 'unknown' is not assignable to type 'FetchFailed'.",
    );
    const { ports } = scriptedTsc([out, '']);
    const result = await valueOfOp(repairLoop(await projectInfo(dir), ports));
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).toMatch(/classify: \(cause\) => new UnknownFailure\(\{ cause \}\)/);
    expect(text).toMatch(/import \{ UnknownFailure \} from '[./]*airlocks\/unknown\.ts';/);
    expect(result.unknownFailureSites).toStrictEqual([{ file: 'src/a.ts', line: 3 }]);
    expect(result.exitCode).toBe(0);
  });

  it('[repair] tsc that cannot start is an error, not a type error', async () => {
    const dir = await makeProject({ 'src/a.ts': NOT_FOUND_SOURCE });
    const exec: Exec = {
      run: async () => Promise.resolve({ code: 127, stdout: '', stderr: 'spawn tsc ENOENT' }),
    };
    const project = await projectInfo(dir);
    const run = async () => await valueOfOp(repairLoop(project, { ...realPorts, exec }));
    await expect(run()).rejects.toThrow(/ENOENT/);
  });

  it('[repair] parseTscOutput reads plain, multi-line and Windows-path diagnostics and ignores the summary', () => {
    const text = [
      "src/a.ts(3,5): error TS2322: Type 'A' is not assignable to type 'B'.",
      "  Type 'X' is missing in type 'Y'.",
      "C:\\proj\\src\\b.ts(10,1): error TS2304: Cannot find name 'z'.",
      '',
      'Found 2 errors in 2 files.',
      '',
    ].join('\n');
    expect(parseTscOutput(text)).toStrictEqual([
      {
        file: 'src/a.ts',
        line: 3,
        column: 5,
        code: 2322,
        message: "Type 'A' is not assignable to type 'B'.\nType 'X' is missing in type 'Y'.",
      },
      {
        file: 'C:\\proj\\src\\b.ts',
        line: 10,
        column: 1,
        code: 2304,
        message: "Cannot find name 'z'.",
      },
    ]);
    expect(parseTscOutput('')).toStrictEqual([]);
  });

  it('[RDIAG-01] a quoted header in the message starts no second diagnostic', () => {
    const message = `Type '"different"' is not assignable to type '"file.ts(1,7): error TS1234: nested"'.`;
    const text = `src/a (copy).ts(1,14): error TS2322: ${message}\r\n  detail\r\n`;

    expect(parseTscOutput(text)).toStrictEqual([
      {
        file: 'src/a (copy).ts',
        line: 1,
        column: 14,
        code: 2322,
        message: `${message}\ndetail`,
      },
    ]);
  });

  it('[RDIAG-02] an indented quoted header stays in the open diagnostic', () => {
    const quoted =
      "Type 'different' is not assignable to type 'file.ts(1,7): error TS1234: nested'.";
    const forms = [
      ['  ', '\n'],
      ['\t', '\n'],
      ['  ', '\r\n'],
      ['\t', '\r\n'],
    ] as const;
    const read = forms.map(([indent, end]) =>
      parseTscOutput(
        [
          'src/a.ts(3,14): error TS2322: Types differ.',
          `${indent}${quoted}`,
          'src/b.ts(4,8): error TS2345: Second.',
        ].join(end),
      ),
    );
    const first = {
      file: 'src/a.ts',
      line: 3,
      column: 14,
      code: 2322,
      message: `Types differ.\n${quoted}`,
    };
    const second = { file: 'src/b.ts', line: 4, column: 8, code: 2345, message: 'Second.' };

    expect(read).toStrictEqual(forms.map(() => [first, second]));
  });
});

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { panic } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import {
  formatModuleStateReport,
  main,
  moduleStateReport,
  runModuleStateReport,
} from '../src/module-state-report.ts';
import type { ModuleStateFinding, ModuleStateReportOptions } from '../src/module-state-report.ts';

const SOURCE = 'export const ONE = 1;\n';
const FIXING_PLUGIN = `export default {
  rules: {
    'no-module-state': {
      meta: { fixable: 'code', schema: false },
      create: (context) => ({
        Program: (node) => {
          if (context.sourceCode.text.includes('fixed')) return;
          const fix = (fixer) => fixer.insertTextBeforeRange([0, 0], '/* fixed */ ');
          context.report({ node, message: 'found', fix });
        },
      }),
    },
  },
};
`;

let errors: string[] = [];
let root = '';

beforeEach(() => {
  errors = [];
  rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]) => {
    errors.push(parts.join(' '));
  });
  root = mkdtempSync(path.join(tmpdir(), 'module-state-arguments-'));
  mkdirSync(path.join(root, 'src'));
  writeFileSync(path.join(root, 'src/one.ts'), SOURCE);
  writeFileSync(path.join(root, 'plugin.mjs'), FIXING_PLUGIN);
  writeFileSync(path.join(root, 'public.mjs'), 'export const publicExportsOf = () => ({});\n');
});

afterEach(() => {
  rs.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const sourceNow = (): string => readFileSync(path.join(root, 'src/one.ts'), 'utf8');

const fixingOptions = (): ModuleStateReportOptions => ({
  root,
  plugin: path.join(root, 'plugin.mjs'),
  glob: 'src/*.ts',
  ignores: [],
  fix: true,
  publicExports: path.join(root, 'public.mjs'),
});

const findingIn = (file: string): ModuleStateFinding => ({
  file,
  line: 1,
  column: 2,
  messageId: 'id',
  message: 'text',
});

const countsOf = (files: readonly string[], glob: string): readonly string[] =>
  formatModuleStateReport({ findings: files.map(findingIn), fixed: [] }, glob)
    .split('\n')
    .slice(files.length);

describe('the arguments of module-state-report', () => {
  it('[MR-16] a call without --plugin or without --glob, or with an empty one, names it and ends with 2', async () => {
    const calls: readonly (readonly string[])[] = [
      ['--glob', 'a/*.ts'],
      ['--plugin=', '--glob', 'a/*.ts'],
      ['--plugin', 'plugin.ts'],
      ['--plugin', 'plugin.ts', '--glob='],
    ];
    for (const call of calls) expect(await main(call), call.join(' ')).toBe(2);
    expect(errors.map((line) => /--\w+ is required/u.exec(line)?.[0])).toStrictEqual([
      '--plugin is required',
      '--plugin is required',
      '--glob is required',
      '--glob is required',
    ]);
  });

  it('[MR-17] the counts use the segment of the first star, and the whole path when the glob has none', () => {
    expect(countsOf(['p/a/src/x.ts', 'p/a/src/y.ts', 'p/b/src/z.ts'], 'p/*/src/**/*.ts')).toEqual([
      'a: 2',
      'b: 1',
      'total: 3',
    ]);
    expect(countsOf(['x/y/a/m.ts', 'x/y/b/n.ts'], 'x/y/*/*.ts')).toEqual([
      'a: 1',
      'b: 1',
      'total: 2',
    ]);
    expect(countsOf(['x/one.ts'], 'x/one.ts')).toEqual(['x/one.ts: 1', 'total: 1']);
  });

  it('[MR-18] a change of files and ignores after the call does not change the report', async () => {
    const ignores: string[] = [];
    const files = ['src/one.ts'];
    const pending = runModuleStateReport({ ...fixingOptions(), ignores, files });
    ignores.push('src/**');
    files.push('src/gone.ts');
    expect(await pending).toMatchObject({
      kind: 'ok',
      value: { findings: [], fixed: ['src/one.ts'] },
    });
  });

  it('[MR-19] a getter of the options that throws rejects the call with the thrown value', async () => {
    const boom = new Error('from the getter');
    const options = Object.defineProperty(fixingOptions(), 'files', { get: () => panic(boom) });
    await expect(runModuleStateReport(options)).rejects.toBe(boom);
    expect(sourceNow()).toBe(SOURCE);
    const listed = Object.defineProperty(fixingOptions(), 'publicExports', {
      get: () => panic(boom),
    });
    await expect(runModuleStateReport(listed)).rejects.toBe(boom);
    expect(sourceNow()).toBe(SOURCE);
  });

  it('[MR-4590-2] a call without --public-exports, or with an empty one, names it and ends with 2', async () => {
    const given: readonly string[] = ['--plugin', 'plugin.ts', '--glob', 'a/*.ts'];
    for (const call of [given, [...given, '--public-exports=']]) {
      expect(await main(call), call.join(' ')).toBe(2);
    }
    expect(errors.map((line) => /--[\w-]+ is required/u.exec(line)?.[0])).toStrictEqual([
      '--public-exports is required',
      '--public-exports is required',
    ]);
  });

  it('[MR-4590-3] a reader with no function, a Map or a list that is a string fails under --fix and writes nothing', async () => {
    const readers: readonly (readonly [source: string, reason: string])[] = [
      ['export const other = 1;\n', 'it exports no function publicExportsOf'],
      [
        'export const publicExportsOf = () => new Map();\n',
        'publicExportsOf gave Map(0) {}, not a plain record',
      ],
      [
        "export const publicExportsOf = () => ({ 'src/one.ts': 'ONE' });\n",
        "publicExportsOf gave 'ONE', not a list of names for src/one.ts",
      ],
    ];
    for (const [index, [source, reason]] of readers.entries()) {
      const file = path.join(root, `reader-${String(index)}.mjs`);
      writeFileSync(file, source);
      const result = await runModuleStateReport({ ...fixingOptions(), publicExports: file });
      expect(
        result.kind === 'failure' ? `${result.error.name}: ${result.error.message}` : result.kind,
      ).toBe(`ScriptIoError: could not read the public exports with ${file}: ${reason}`);
      expect(sourceNow()).toBe(SOURCE);
    }
  });

  it('[MR-20] files that are null or no array throw a TypeError at the call and write nothing, and an empty array still means the whole glob', async () => {
    const refused: readonly unknown[] = [null, new Set(), ''];
    for (const value of refused) {
      const options = Object.defineProperty(fixingOptions(), 'files', { value });
      expect(() => moduleStateReport(options)).toThrow(TypeError);
      await expect(runModuleStateReport(options)).rejects.toBeInstanceOf(TypeError);
    }
    expect(sourceNow()).toBe(SOURCE);
    expect(await runModuleStateReport({ ...fixingOptions(), files: [] })).toMatchObject({
      kind: 'ok',
      value: { fixed: ['src/one.ts'] },
    });
    expect(sourceNow()).toBe(`/* fixed */ ${SOURCE}`);
  });
});

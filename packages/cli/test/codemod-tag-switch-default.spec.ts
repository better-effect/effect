import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const FILE = 'src/errors.ts';
const lines = (...rows: string[]): string => rows.join('\n');

const IMPORT = "import * as Data from 'effect/Data';";
const CLASSES = lines(
  "export class A extends Data.TaggedError('A')<{ readonly message: string }> {}",
  "export class B extends Data.TaggedError('B')<{ readonly message: string }> {}",
  "export class C extends Data.TaggedError('C')<{ readonly message: string }> {}",
);

const switchOf = (cases: readonly string[]): string =>
  lines(
    'export const toStatus = (error: AppError): number => {',
    '  switch (error._tag) {',
    ...cases,
    '  }',
    '};',
  );

const ALL_CASES = [
  "    case 'A':",
  '      return 400;',
  "    case 'B':",
  '      return 502;',
  "    case 'C':",
  '      return 500;',
];

const source = (...rest: string[]): string =>
  lines(IMPORT, '', CLASSES, 'export type AppError = A | B | C;', '', ...rest, '');

async function migrate(text: string): Promise<{ readonly first: string; readonly second: string }> {
  const dir = await makeProject({ [FILE]: text });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  const first = await readFileText(dir, FILE);
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return { first, second: await readFileText(dir, FILE) };
}

const count = (text: string, part: string): number => text.split(part).length - 1;

describe('full codemod closes a migrated tag switch', () => {
  it(
    '[T-1598] a switch over every class of a union alias gets the exhaustive default',
    async () => {
      const { first } = await migrate(source(switchOf(ALL_CASES)));
      expect(first).toContain('switch (error.name) {');
      expect(first).toMatch(/\n\s+default:\n\s+return error satisfies never;\n/u);
      expect(first).not.toContain('_tag');
      expect(count(first, 'default:')).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1598] the default comes after the last case, inside the switch',
    async () => {
      const { first } = await migrate(source(switchOf(ALL_CASES)));
      expect(first).toMatch(
        /case 'C':\n\s+return 500;\n\s+default:\n\s+return error satisfies never;\n\s+\}/u,
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1598] an inline union and a case with several labels count the same',
    async () => {
      const { first } = await migrate(
        lines(
          IMPORT,
          '',
          "export class A extends Data.TaggedError('A')<{ readonly message: string }> {}",
          "export class B extends Data.TaggedError('B')<{ readonly message: string }> {}",
          '',
          'export const one = (e: A | B): number => {',
          '  switch (e._tag) {',
          "    case 'A':",
          "    case 'B':",
          '      return 1;',
          '  }',
          '};',
          '',
        ),
      );
      expect(first).toContain('switch (e.name) {');
      expect(first).toMatch(/\n\s+default:\n\s+return e satisfies never;\n/u);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1598] a second run changes nothing and keeps one default (idempotent)',
    async () => {
      const { first, second } = await migrate(source(switchOf(ALL_CASES)));
      expect(first).toContain('return error satisfies never;');
      expect(second).toBe(first);
      expect(count(second, 'default:')).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1598] a switch that misses a member of the union gets no default (exceptional)',
    async () => {
      const { first } = await migrate(source(switchOf(ALL_CASES.slice(0, 4))));
      expect(first).toContain('switch (error.name) {');
      expect(first).not.toContain('default:');
      expect(first).not.toContain('satisfies never');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1598] a switch that already has a default keeps it (exceptional)',
    async () => {
      const { first } = await migrate(
        source(
          switchOf([...ALL_CASES, '    default:', '      return fallback(error);']).replace(
            'export const toStatus',
            'declare const fallback: (e: AppError) => number;\nexport const toStatus',
          ),
        ),
      );
      expect(first).toContain('switch (error.name) {');
      expect(first).toContain('return fallback(error);');
      expect(first).not.toContain('satisfies never');
      expect(count(first, 'default:')).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1598] a hand-written switch the codemod did not rewrite is not touched (exceptional)',
    async () => {
      const { first } = await migrate(
        source(
          switchOf(ALL_CASES),
          '',
          'export const mine = (e: AppError): number => {',
          '  switch (e.name) {',
          "    case 'A':",
          '      return 1;',
          "    case 'B':",
          '      return 2;',
          "    case 'C':",
          '      return 3;',
          '  }',
          '};',
        ),
      );
      expect(count(first, 'satisfies never')).toBe(1);
      expect(count(first, 'default:')).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1598] a switch over plain data classes is not a failure switch (invalid)',
    async () => {
      const text = lines(
        "export class Circle { readonly _tag = 'Circle'; }",
        "export class Square { readonly _tag = 'Square'; }",
        'export type Shape = Circle | Square;',
        'export const sides = (s: Shape): number => {',
        '  switch (s._tag) {',
        "    case 'Circle':",
        '      return 0;',
        "    case 'Square':",
        '      return 4;',
        '  }',
        '};',
        '',
      );
      const { first } = await migrate(text);
      expect(first).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

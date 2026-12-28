import { afterAll, describe, expect, it } from '@rstest/core';
import {
  awaitSource,
  cleanupProjects,
  fixtureProject,
  rewrite,
  usePipelineTimeout,
} from './support/check-fix-sites.ts';
import type { Rewritten } from './support/check-fix-sites.ts';

usePipelineTimeout();

afterAll(cleanupProjects);

const SOURCE = 'src/a.ts';
const IMPORTED = 'src/b.ts';
const TEST_FILE = 'test/a.spec.ts';
const OTHER_TEST_FILE = 'test/other.spec.ts';
const RULE = '@typescript-eslint/consistent-type-assertions';
const NO_FIXES = 'check --fix: no mechanical fixes';

const LEFT_ANY =
  'the value is `any`, so the assertion is the only type it has: narrow it with a type guard, then remove the assertion';
const LEFT_NOT_A_NAME =
  'only a plain name or property read is rewritten: remove the assertion by hand, then run the type check';
const LEFT_COMMENT =
  'a comment sits inside the assertion: move the comment, then remove the assertion by hand';
const LEFT_UNPROVEN =
  'the declared return type is `any`, or this file or a file that it imports has a type error: fix that first, then run the fix again';
const LEFT_EMPTY_POSITION =
  'the assertion is not a variable initializer or an object property: declare const <name>: <type> = [] before the statement, and use the name';
const LEFT_JSON =
  'declare const <name>: unknown = JSON.parse(<text>), and check its shape with a type guard before use';

function sourceOf(header: readonly string[], body: readonly string[]): string {
  return [...header, ...body, ''].join('\n');
}

function fixedLine(file: string): string {
  return `fixed: ${file} (type-assertion)`;
}

function mechanicalLine(file: string, line: number): string {
  return `check --fix: ${file}:${String(line)} ${RULE}: mechanical (allow-list)`;
}

function leftLine(file: string, line: number, reason: string): string {
  return `check --fix: ${file}:${String(line)} ${RULE}: left for the agent: ${reason}`;
}

function assertionLines(result: Rewritten): readonly string[] {
  return result.lines.filter((line) => line.includes('consistent-type-assertions'));
}

const LISTED_HEADER: readonly string[] = ['export const listed = ('];

const listedBody = (value: string): readonly string[] => [
  '  inputs: unknown,',
  '): readonly unknown[] | undefined =>',
  `  Array.isArray(inputs) ? ${value} : undefined;`,
];

const LISTED = sourceOf(LISTED_HEADER, listedBody('(inputs as readonly unknown[])'));
const LISTED_FIXED = sourceOf(LISTED_HEADER, listedBody('inputs'));
const LISTED_LINE = 4;

const readId = (statement: string): string =>
  sourceOf([], [`export function name(input: { id: string }): string { ${statement} }`]);

interface Left {
  readonly title: string;
  readonly header: readonly string[];
  readonly body: string;
  readonly reason: string;
}

const LEFT: readonly Left[] = [
  {
    title: '[RTA-04] leaves a value of type any for the agent',
    header: ['declare const loose: any;'],
    body: 'export const read = (): string => loose as string;',
    reason: LEFT_ANY,
  },
  {
    title: '[RTA-05] leaves a call for the agent',
    header: ["const make = (): string => 'v';"],
    body: 'export const read = (): string => make() as string;',
    reason: LEFT_NOT_A_NAME,
  },
  {
    title: '[RTA-06] leaves an assertion with a comment inside for the agent',
    header: [],
    body: 'export const read = (input: string): string => (input /* why */ as string);',
    reason: LEFT_COMMENT,
  },
  {
    title: '[RTA-19] leaves a written any return type for the agent',
    header: [],
    body: 'export const read = (input: unknown): any => input as string;',
    reason: LEFT_UNPROVEN,
  },
];

const NOT_A_SITE: readonly (readonly [string, string])[] = [
  [
    '[RTA-08] [regression] keeps an assertion that the return type needs',
    sourceOf([], ['export const read = (input: unknown): string => input as string;']),
  ],
  [
    '[RTA-09] [regression] does not name as const',
    sourceOf([], ['export const pair = (): readonly [1, 2] => [1, 2] as const;']),
  ],
  [
    '[RTA-10] [regression] does not name an assertion outside a declared return type',
    sourceOf(
      ['declare const text: string;', 'declare function take(value: string): void;'],
      [
        'export const held: string = text as string;',
        'take(text as string);',
        'const later = () => text as string;',
      ],
    ),
  ],
];

interface Unproven {
  readonly title: string;
  readonly files: Readonly<Record<string, string>>;
  readonly source: string;
}

const directFrom = (specifier: string): string =>
  sourceOf(
    [`import type { Foo } from '${specifier}';`],
    ['export const read = (input: unknown): Foo => input as Foo;'],
  );

const UNPROVEN: readonly Unproven[] = [
  {
    title: '[RTA-15] leaves a return type from a missing package for the agent',
    files: {},
    source: directFrom('missing-package'),
  },
  {
    title: '[RTA-15] leaves a return type from a missing file for the agent',
    files: {},
    source: directFrom('./generated.ts'),
  },
  {
    title: '[RTA-16] leaves a return type that holds an unresolved type for the agent',
    files: {},
    source: sourceOf(
      ["import type { Foo } from 'missing-package';"],
      [
        'export const read = (input: readonly unknown[]): readonly Foo[] => input as readonly Foo[];',
      ],
    ),
  },
  {
    title: '[RTA-17] leaves a return type from a file with an unresolved import for the agent',
    files: {
      [IMPORTED]: sourceOf(
        ["import type { Bar } from 'missing-package';"],
        ['export interface Foo { readonly a: Bar }'],
      ),
    },
    source: sourceOf(
      ["import type { Foo } from './b.ts';"],
      ['export const read = (input: { readonly a: unknown }): Foo => input as Foo;'],
    ),
  },
];

const joined = (value: string, next: string): string =>
  sourceOf([`export const read = (input: string): string => ${value}`], [next]);

const JOINED: readonly (readonly [string, string])[] = [
  [
    '[RTA-20] ends the edit with a semicolon before a line that starts with a bracket',
    "['a'].forEach((entry) => entry)",
  ],
  ['[RTA-21] ends the edit with a semicolon before a parenthesis', '(() => 1)()'],
  ['[RTA-22] ends the edit with a semicolon before a template literal', '`a`.trim()'],
  [
    '[RTA-23] ends the edit with a semicolon when a comment stands between the statements',
    "// note\n['a'].forEach((entry) => entry)",
  ],
];

const fieldOf = (value: string): string =>
  sourceOf(
    ['export class Reader {', `  readonly read = (input: string): string => ${value}`],
    ["  ['other'] = 1", '}'],
  );

interface Parsed {
  readonly title: string;
  readonly file: string;
  readonly body: string;
  readonly reason: string;
}

const PARSED: readonly Parsed[] = [
  {
    title: '[RTA-25] leaves a returned JSON.parse assertion of a test file to the JSON.parse fix',
    file: TEST_FILE,
    body: 'export const read = (text: string): Foo => JSON.parse(text) as Foo;',
    reason: LEFT_JSON,
  },
  {
    title: '[RTA-26] leaves a returned JSON.parse chain of a test file to the JSON.parse fix',
    file: TEST_FILE,
    body: 'export const read = (text: string): unknown => JSON.parse(text) as unknown as Foo;',
    reason: LEFT_JSON,
  },
  {
    title: '[RTA-27] [regression] names a returned JSON.parse assertion of a source file',
    file: SOURCE,
    body: 'export const read = (text: string): Foo => JSON.parse(text) as Foo;',
    reason: LEFT_ANY,
  },
  {
    title: '[RTA-28] [regression] names a returned assertion on a local JSON of a test file',
    file: TEST_FILE,
    body: "export const read = (JSON: { parse: (text: string) => string }): string => JSON.parse('v') as string;",
    reason: LEFT_NOT_A_NAME,
  },
];

describe('check --fix: assertions that the return type does not need', () => {
  it('[RTA-01] removes the assertion in a conditional branch and its parentheses', async () => {
    const dir = await fixtureProject({ [TEST_FILE]: LISTED });
    const result = await rewrite(dir, TEST_FILE);
    expect(result.text).toBe(LISTED_FIXED);
    expect(result.lines[0]).toBe(fixedLine(TEST_FILE));
    expect(assertionLines(result)).toStrictEqual([mechanicalLine(TEST_FILE, LISTED_LINE)]);
  });

  it('[RTA-02] removes the assertion of a return statement', async () => {
    const dir = await fixtureProject({ [SOURCE]: readId('return input.id as string;') });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(readId('return input.id;'));
    expect(result.lines[0]).toBe(fixedLine(SOURCE));
    expect(assertionLines(result)).toStrictEqual([mechanicalLine(SOURCE, 1)]);
  });

  it('[RTA-03] removes the assertion in a source file', async () => {
    const dir = await fixtureProject({ [SOURCE]: LISTED });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(LISTED_FIXED);
    expect(result.lines[0]).toBe(fixedLine(SOURCE));
    expect(assertionLines(result)).toStrictEqual([mechanicalLine(SOURCE, LISTED_LINE)]);
  });

  for (const { title, header, body, reason } of LEFT) {
    it(title, async () => {
      const original = sourceOf(header, [body]);
      const dir = await fixtureProject({ [SOURCE]: original });
      const result = await rewrite(dir, SOURCE);
      expect(result.text).toBe(original);
      expect(result.lines[0]).toBe(NO_FIXES);
      expect(assertionLines(result)).toStrictEqual([leftLine(SOURCE, header.length + 1, reason)]);
    });
  }

  it('[RTA-07] reaches a fixed point on a second run', async () => {
    const dir = await fixtureProject({ [TEST_FILE]: LISTED });
    const first = await rewrite(dir, TEST_FILE);
    const second = await rewrite(dir, TEST_FILE);
    expect(first.text).toBe(LISTED_FIXED);
    expect(second.text).toBe(first.text);
    expect(second.lines[0]).toBe(NO_FIXES);
    expect(assertionLines(second)).toStrictEqual([]);
  });

  for (const [title, original] of NOT_A_SITE) {
    it(title, async () => {
      const dir = await fixtureProject({ [SOURCE]: original });
      const result = await rewrite(dir, SOURCE);
      expect(result.text).toBe(original);
      expect(assertionLines(result)).toStrictEqual([]);
    });
  }

  it('[RTA-11] [regression] a project with no assertion keeps the lines of the other generators', async () => {
    const dir = await fixtureProject({ [TEST_FILE]: awaitSource('async () => 1') });
    const result = await rewrite(dir, TEST_FILE);
    expect(result.lines[0]).toBe(`fixed: ${TEST_FILE} (require-await)`);
    expect(result.lines.filter((line) => line.includes('type-assertion'))).toStrictEqual([]);
    expect(assertionLines(result)).toStrictEqual([]);
  });

  it('[RTA-12] with file arguments, only the named file is edited and named', async () => {
    const dir = await fixtureProject({ [TEST_FILE]: LISTED, [OTHER_TEST_FILE]: LISTED });
    const named = await rewrite(dir, TEST_FILE, [TEST_FILE]);
    const other = await rewrite(dir, OTHER_TEST_FILE, [TEST_FILE]);
    expect(named.text).toBe(LISTED_FIXED);
    expect(other.text).toBe(LISTED);
    expect(named.lines.filter((line) => line.includes(OTHER_TEST_FILE))).toStrictEqual([]);
  });

  it('[RTA-13] [regression] an empty array assertion in a return gets exactly one line', async () => {
    const original = sourceOf(
      [],
      ['export function none(): readonly string[] { return [] as readonly string[]; }'],
    );
    const dir = await fixtureProject({ [SOURCE]: original });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(original);
    expect(assertionLines(result)).toStrictEqual([leftLine(SOURCE, 1, LEFT_EMPTY_POSITION)]);
  });

  it('[RTA-14] keeps a space after return when the parentheses go', async () => {
    const dir = await fixtureProject({ [SOURCE]: readId('return(input.id as string);') });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(readId('return input.id;'));
    expect(assertionLines(result)).toStrictEqual([mechanicalLine(SOURCE, 1)]);
  });

  for (const { title, files, source } of UNPROVEN) {
    it(title, async () => {
      const dir = await fixtureProject({ ...files, [SOURCE]: source });
      const result = await rewrite(dir, SOURCE);
      expect(result.text).toBe(source);
      expect(assertionLines(result)).toStrictEqual([leftLine(SOURCE, 2, LEFT_UNPROVEN)]);
    });
  }

  it('[RTA-18] removes the assertion when the imported type resolves', async () => {
    const header = ["import type { Foo } from './b.ts';"];
    const dir = await fixtureProject({
      [IMPORTED]: sourceOf([], ['export interface Foo { readonly a: string }']),
      [SOURCE]: sourceOf(header, ['export const read = (input: Foo): Foo => input as Foo;']),
    });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(sourceOf(header, ['export const read = (input: Foo): Foo => input;']));
    expect(assertionLines(result)).toStrictEqual([mechanicalLine(SOURCE, 2)]);
  });

  for (const [title, next] of JOINED) {
    it(title, async () => {
      const dir = await fixtureProject({ [SOURCE]: joined('input as string', next) });
      const result = await rewrite(dir, SOURCE);
      expect(result.text).toBe(joined('input;', next));
      expect(assertionLines(result)).toStrictEqual([mechanicalLine(SOURCE, 1)]);
    });
  }

  it('[RTA-24] ends a class field with a semicolon before a computed member', async () => {
    const dir = await fixtureProject({ [SOURCE]: fieldOf('input as string') });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(fieldOf('input;'));
    expect(assertionLines(result)).toStrictEqual([mechanicalLine(SOURCE, 2)]);
  });

  for (const { title, file, body, reason } of PARSED) {
    it(title, async () => {
      const original = sourceOf(['interface Foo { readonly a: number }'], [body]);
      const dir = await fixtureProject({ [file]: original });
      const result = await rewrite(dir, file);
      expect(result.text).toBe(original);
      expect(assertionLines(result)).toStrictEqual([leftLine(file, 2, reason)]);
    });
  }
});

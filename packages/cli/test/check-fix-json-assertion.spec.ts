import { afterAll, describe, expect, it } from '@rstest/core';
import {
  cleanupProjects,
  fixtureProject,
  rewrite,
  usePipelineTimeout,
} from './support/check-fix-sites.ts';

usePipelineTimeout();

afterAll(cleanupProjects);

const SOURCE = 'src/a.ts';
const TEST_FILE = 'test/a.spec.ts';
const RULE = '@typescript-eslint/consistent-type-assertions';
const LEFT_JSON =
  'left for the agent: declare const <name>: unknown = JSON.parse(<text>), and check its shape with a type guard before use';

const PRELUDE: readonly string[] = [
  'declare const text: string;',
  'declare function use(value: unknown): void;',
  'interface Foo {',
  '  readonly a: number;',
  '}',
];

const SITE_LINE = PRELUDE.length + 1;

function sourceOf(body: readonly string[]): string {
  return [...PRELUDE, ...body, ''].join('\n');
}

interface Observed {
  readonly text: string;
  readonly siteLines: readonly string[];
}

async function observe(file: string, original: string): Promise<Observed> {
  const dir = await fixtureProject({ [file]: original });
  const result = await rewrite(dir, file);
  return { text: result.text, siteLines: result.lines.filter((line) => line.includes(RULE)) };
}

type SiteRow = readonly [id: string, title: string, body: readonly string[]];

const SITES: readonly SiteRow[] = [
  [
    'CFJ-01',
    'names an assertion to a record type',
    ['const value = JSON.parse(text) as Record<string, unknown>;', 'use(value);'],
  ],
  [
    'CFJ-02',
    'names an assertion to unknown',
    ['const value = JSON.parse(text) as unknown;', 'use(value);'],
  ],
  [
    'CFJ-03',
    'names a chain of two assertions once',
    ['const value = JSON.parse(text) as unknown as Foo;', 'use(value);'],
  ],
  [
    'CFJ-04',
    'names an assertion inside a member access',
    ['const value = (JSON.parse(text) as Foo).a;', 'use(value);'],
  ],
  [
    'CFJ-05',
    'names an angle-bracket assertion',
    ['const value = <Foo>JSON.parse(text);', 'use(value);'],
  ],
];

type QuietRow = readonly [id: string, title: string, file: string, body: readonly string[]];

const NOT_A_SITE: readonly QuietRow[] = [
  [
    'CFJ-06',
    'does not name a typed constant without an assertion',
    TEST_FILE,
    ['const value: unknown = JSON.parse(text);', 'use(value);'],
  ],
  [
    'CFJ-07',
    'does not name an assertion on another JSON call',
    TEST_FILE,
    ['const value = JSON.stringify(text) as string;', 'use(value);'],
  ],
  [
    'CFJ-08',
    'does not name a call on a parameter named JSON',
    TEST_FILE,
    [
      'export function read(JSON: { readonly parse: (input: string) => unknown }): Foo {',
      '  return JSON.parse(text) as Foo;',
      '}',
    ],
  ],
  [
    'CFJ-09',
    'does not name an assertion in a file that is no test file',
    SOURCE,
    ['const value = JSON.parse(text) as Record<string, unknown>;', 'use(value);'],
  ],
];

describe('check --fix: type assertions on JSON.parse', () => {
  for (const [id, title, body] of SITES) {
    it(`[${id}] ${title} and leaves the file unchanged`, async () => {
      const original = sourceOf(body);
      const observed = await observe(TEST_FILE, original);
      expect(observed.text).toBe(original);
      expect(observed.siteLines).toStrictEqual([
        `check --fix: ${TEST_FILE}:${String(SITE_LINE)} ${RULE}: ${LEFT_JSON}`,
      ]);
    });
  }

  it('[CFJ-03] names each of two independent JSON.parse assertions and leaves the file unchanged', async () => {
    const original = sourceOf([
      'const chained = JSON.parse(text) as unknown as Foo;',
      'const separate = JSON.parse(text) as Foo;',
      'use(chained);',
      'use(separate);',
    ]);
    const observed = await observe(TEST_FILE, original);
    expect(observed.text).toBe(original);
    expect(observed.siteLines).toStrictEqual([
      `check --fix: ${TEST_FILE}:${String(SITE_LINE)} ${RULE}: ${LEFT_JSON}`,
      `check --fix: ${TEST_FILE}:${String(SITE_LINE + 1)} ${RULE}: ${LEFT_JSON}`,
    ]);
  });

  for (const [id, title, file, body] of NOT_A_SITE) {
    it(`[${id}] [regression] ${title}`, async () => {
      const original = sourceOf(body);
      const observed = await observe(file, original);
      expect(observed.text).toBe(original);
      expect(observed.siteLines).toStrictEqual([]);
    });
  }

  it('[CFJ-08] names a global JSON.parse call inside a function without a JSON binding', async () => {
    const original = sourceOf([
      'export function read(): Foo {',
      '  return JSON.parse(text) as Foo;',
      '}',
    ]);
    const observed = await observe(TEST_FILE, original);
    expect(observed.text).toBe(original);
    expect(observed.siteLines).toStrictEqual([
      `check --fix: ${TEST_FILE}:${String(SITE_LINE + 1)} ${RULE}: ${LEFT_JSON}`,
    ]);
  });
});

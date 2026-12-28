import { afterAll, describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import { parser, plugin } from 'typescript-eslint';
import { join } from 'node:path';
import { FIX_GENERATORS } from '../src/check/fix.ts';
import {
  cleanupProjects,
  fixtureProject,
  rewrite,
  usePipelineTimeout,
} from './support/check-fix-sites.ts';
import { readFileText } from './support/project.ts';

usePipelineTimeout();

afterAll(cleanupProjects);

const SOURCE = 'src/a.ts';
const TEST_FILE = 'test/a.spec.ts';
const RULE = '@typescript-eslint/consistent-type-assertions';
const NO_FIXES = 'check --fix: no mechanical fixes';

const LEFT_MUTABLE =
  'the array type is mutable, so one shared constant is unsafe: declare const <name>: <type> = [] where the value is used, and use the name';
const LEFT_POSITION =
  'the assertion is not a variable initializer or an object property: declare const <name>: <type> = [] before the statement, and use the name';
const LEFT_UNSAFE_HOIST =
  'a named constant before the statement is not safe here (function boundary, name in use, no block, case clause, super call, shared line or comment): declare it by hand';
const LEFT_NOT_ARRAY_TYPE =
  'the type is not an array type: use a typed constant, or change the type by hand';

const PRELUDE: readonly string[] = [
  'declare const flag: boolean;',
  'declare function use(value: unknown): void;',
  'declare class Base {',
  '  constructor(options: { readonly path: readonly string[] });',
  '}',
  'interface Foo {',
  '  readonly a: number;',
  '}',
];

function sourceOf(body: readonly string[], eol = '\n'): string {
  return [...PRELUDE, ...body, ''].join(eol);
}

function siteLineOf(body: readonly string[]): number {
  const index = body.findIndex((line) => line.includes('[]') && line.includes(' as '));
  return PRELUDE.length + index + 1;
}

function fixedLine(file: string): string {
  return `fixed: ${file} (empty-assertion)`;
}

function mechanicalLine(file: string, line: number): string {
  return `check --fix: ${file}:${String(line)} ${RULE}: mechanical (allow-list)`;
}

function leftLine(file: string, line: number, suggestion: string): string {
  return `check --fix: ${file}:${String(line)} ${RULE}: left for the agent: ${suggestion}`;
}

async function assertionFindings(dir: string, file: string, text: string): Promise<number> {
  const eslint = new ESLint({
    cwd: dir,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        plugins: { '@typescript-eslint': plugin },
        rules: { [RULE]: ['error', { assertionStyle: 'never' }] },
        languageOptions: { parser },
      },
    ],
  });
  const [result] = await eslint.lintText(text, { filePath: join(dir, file) });
  return result?.messages.length ?? 0;
}

const hoist = (name: string, type: string): string => `const ${name}: ${type} = [];`;

type Row = readonly [string, readonly string[], readonly string[]];

const DECLARATORS: readonly Row[] = [
  [
    'CFE-01',
    ['export const names = [] as readonly string[];'],
    ['export const names: readonly string[] = [];'],
  ],
  ['CFE-01', ['export let names = [] as string[];'], ['export let names: string[] = [];']],
  [
    'CFE-01',
    ['export const names = [] as Array<string>;'],
    ['export const names: Array<string> = [];'],
  ],
  [
    'CFE-01',
    ['export const names = [] as ReadonlyArray<string>;'],
    ['export const names: ReadonlyArray<string> = [];'],
  ],
  [
    'CFE-01',
    ['const names = [] as readonly string[];', 'use(names);'],
    ['const names: readonly string[] = [];', 'use(names);'],
  ],
];

const HOISTS: readonly Row[] = [
  [
    'CFE-02',
    [
      'export function walk(top: Map<string, number>): number {',
      '  const open = [{ map: top, path: [] as readonly string[] }];',
      '  return open.length;',
      '}',
    ],
    [
      'export function walk(top: Map<string, number>): number {',
      `  ${hoist('emptyPath', 'readonly string[]')}`,
      '  const open = [{ map: top, path: emptyPath }];',
      '  return open.length;',
      '}',
    ],
  ],
  [
    'CFE-02',
    ['const open = [{ path: [] as readonly string[] }];', 'use(open);'],
    [hoist('emptyPath', 'readonly string[]'), 'const open = [{ path: emptyPath }];', 'use(open);'],
  ],
  [
    'CFE-02',
    ['const open = [{ names: [] as ReadonlyArray<string> }];', 'use(open);'],
    [
      hoist('emptyNames', 'ReadonlyArray<string>'),
      'const open = [{ names: emptyNames }];',
      'use(open);',
    ],
  ],
  [
    'CFE-02',
    [
      'export function walk(): void {',
      '  if (flag) {',
      '    use({ path: [] as readonly string[] });',
      '  }',
      '}',
    ],
    [
      'export function walk(): void {',
      '  if (flag) {',
      `    ${hoist('emptyPath', 'readonly string[]')}`,
      '    use({ path: emptyPath });',
      '  }',
      '}',
    ],
  ],
];

type LeftRow = readonly [string, readonly string[], string];

const LEFT: readonly LeftRow[] = [
  ['CFE-04', ['const open = [{ path: [] as string[] }];', 'use(open);'], LEFT_MUTABLE],
  ['CFE-04', ['use({ path: [] as Array<string> });'], LEFT_MUTABLE],
  ['CFE-05', ['use([] as readonly string[]);'], LEFT_POSITION],
  [
    'CFE-05',
    ['export function none(): readonly string[] {', '  return [] as readonly string[];', '}'],
    LEFT_POSITION,
  ],
  ['CFE-05', ['const list = [[] as readonly string[]];', 'use(list);'], LEFT_POSITION],
  [
    'CFE-05',
    [
      'export function size(names = [] as readonly string[]): number {',
      '  return names.length;',
      '}',
    ],
    LEFT_POSITION,
  ],
  ['CFE-05', ['const size = ([] as readonly string[]).length;', 'use(size);'], LEFT_POSITION],
  [
    'CFE-06',
    ['const make = () => ({ path: [] as readonly string[] });', 'use(make);'],
    LEFT_UNSAFE_HOIST,
  ],
  [
    'CFE-06',
    [
      'const make = function (options = { path: [] as readonly string[] }) {',
      '  return options;',
      '};',
      'use(make);',
    ],
    LEFT_UNSAFE_HOIST,
  ],
  [
    'CFE-06',
    [
      'export function walk(top: Map<string, number>): number {',
      '  const emptyPath = 1;',
      '  const open = [{ map: top, path: [] as readonly string[] }];',
      '  return open.length + emptyPath;',
      '}',
    ],
    LEFT_UNSAFE_HOIST,
  ],
  ['CFE-06', ['if (flag) use({ path: [] as readonly string[] });'], LEFT_UNSAFE_HOIST],
  [
    'CFE-06',
    [
      'switch (flag) {',
      '  case true:',
      '    use({ path: [] as readonly string[] });',
      '    break;',
      '}',
    ],
    LEFT_UNSAFE_HOIST,
  ],
  [
    'CFE-06',
    [
      'class Derived extends Base {',
      '  constructor() {',
      '    super({ path: [] as readonly string[] });',
      '  }',
      '}',
      'use(Derived);',
    ],
    LEFT_UNSAFE_HOIST,
  ],
  ['CFE-06', ['use(1); use({ path: [] as readonly string[] });'], LEFT_UNSAFE_HOIST],
  [
    'CFE-06',
    ['const open = [{ path: [] /* kept */ as readonly string[] }];', 'use(open);'],
    LEFT_UNSAFE_HOIST,
  ],
  ['CFE-07', ['const pair = [] as [string];', 'use(pair);'], LEFT_NOT_ARRAY_TYPE],
  ['CFE-07', ['const value = [] as Foo;', 'use(value);'], LEFT_NOT_ARRAY_TYPE],
  [
    'CFE-12',
    [
      'class Holder {',
      '  readonly options = { path: [] as readonly string[] };',
      '}',
      'use(Holder);',
    ],
    LEFT_UNSAFE_HOIST,
  ],
  [
    'CFE-19',
    [
      'declare function decorate(options: unknown): ClassDecorator;',
      '@decorate({ path: [] as readonly string[] })',
      'export class Holder {}',
    ],
    LEFT_UNSAFE_HOIST,
  ],
  [
    'CFE-20',
    [
      'declare function decorate(target: object): void;',
      'declare function mixin(options: object): new () => object;',
      '@decorate',
      'export class Holder extends mixin({ path: [] as readonly string[] }) {}',
    ],
    LEFT_UNSAFE_HOIST,
  ],
  [
    'CFE-21',
    [
      'declare function decorate(target: object): void;',
      'declare function mixin(options: object): new () => object;',
      '@decorate',
      'export default class Holder extends mixin({ path: [] as readonly string[] }) {}',
    ],
    LEFT_UNSAFE_HOIST,
  ],
];

const COMMENTED_DECLARATORS: readonly (readonly [string, readonly string[]])[] = [
  ['CFE-15', ['export const names = [ /* none yet */ ] as readonly string[];']],
  ['CFE-16', ['export const names = [] /* kept */ as readonly string[];']],
  ['CFE-17', ['export const names = [', '  // none yet', '] as readonly string[];']],
];

const NOT_A_SITE: readonly (readonly [string, readonly string[]])[] = [
  ['CFE-08', ['const value = {} as Foo;', 'use(value);']],
  ['CFE-08', ['const list = [1] as number[];', 'use(list);']],
  ['CFE-08', ['declare const input: unknown;', 'const value = input as Foo;', 'use(value);']],
  ['CFE-08', ['const list = [] as const;', 'use(list);']],
  ['CFE-08', ['const list = [] satisfies string[];', 'use(list);']],
  ['CFE-08', ['const list = <string[]>[];', 'use(list);']],
];

const ALL_FORMS: readonly string[] = [
  'export const a = [] as readonly string[];',
  'export let b = [] as string[];',
  'export const c = [] as Array<string>;',
  'export const d = [] as ReadonlyArray<string>;',
  'export function walk(top: Map<string, number>): number {',
  '  const open = [{ map: top, path: [] as readonly string[] }];',
  '  return open.length;',
  '}',
];

describe('check --fix: empty-array type assertions', () => {
  for (const [id, before, after] of [...DECLARATORS, ...HOISTS]) {
    it(`[${id}] rewrites ${before.join(' ')} in a source file`, async () => {
      const dir = await fixtureProject({ [SOURCE]: sourceOf(before) });
      const result = await rewrite(dir, SOURCE);
      expect(result.text).toBe(sourceOf(after));
      expect(result.lines).toContain(fixedLine(SOURCE));
      expect(result.lines).toContain(mechanicalLine(SOURCE, siteLineOf(before)));
    });
  }

  it('[CFE-01] rewrites a declarator in a test file', async () => {
    const dir = await fixtureProject({
      [TEST_FILE]: sourceOf(['export const names = [] as readonly string[];']),
    });
    const result = await rewrite(dir, TEST_FILE);
    expect(result.text).toBe(sourceOf(['export const names: readonly string[] = [];']));
    expect(result.lines).toContain(fixedLine(TEST_FILE));
  });

  it('[CFE-02] hoists a property in a test file', async () => {
    const before = ['const open = [{ path: [] as readonly string[] }];', 'use(open);'];
    const dir = await fixtureProject({ [TEST_FILE]: sourceOf(before) });
    const result = await rewrite(dir, TEST_FILE);
    expect(result.text).toBe(
      sourceOf([
        hoist('emptyPath', 'readonly string[]'),
        'const open = [{ path: emptyPath }];',
        'use(open);',
      ]),
    );
    expect(result.lines).toContain(mechanicalLine(TEST_FILE, siteLineOf(before)));
  });

  it('[CFE-02] gives two sites of one statement two names', async () => {
    const before = [
      'const open = [{ path: [] as readonly string[], names: [] as readonly string[] }];',
      'use(open);',
    ];
    const dir = await fixtureProject({ [SOURCE]: sourceOf(before) });
    const result = await rewrite(dir, SOURCE);
    const path = hoist('emptyPath', 'readonly string[]');
    const names = hoist('emptyNames', 'readonly string[]');
    const statement = 'const open = [{ path: emptyPath, names: emptyNames }];';
    expect([
      sourceOf([path, names, statement, 'use(open);']),
      sourceOf([names, path, statement, 'use(open);']),
    ]).toContain(result.text);
  });

  it('[CFE-02] keeps the line ending of a file with CRLF', async () => {
    const before = [
      'export function walk(top: Map<string, number>): number {',
      '  const open = [{ map: top, path: [] as readonly string[] }];',
      '  return open.length;',
      '}',
    ];
    const dir = await fixtureProject({ [SOURCE]: sourceOf(before, '\r\n') });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(
      sourceOf(
        [
          'export function walk(top: Map<string, number>): number {',
          `  ${hoist('emptyPath', 'readonly string[]')}`,
          '  const open = [{ map: top, path: emptyPath }];',
          '  return open.length;',
          '}',
        ],
        '\r\n',
      ),
    );
    expect(result.text.replaceAll('\r\n', '').includes('\n')).toBe(false);
  });

  it('[CFE-03] leaves the rule with no finding on the output and a second run changes nothing', async () => {
    const original = sourceOf(ALL_FORMS);
    expect(await assertionFindings(await fixtureProject({}), SOURCE, original)).toBe(5);
    const dir = await fixtureProject({ [SOURCE]: original });
    const first = await rewrite(dir, SOURCE);
    expect(first.text).not.toBe(original);
    expect(await assertionFindings(dir, SOURCE, first.text)).toBe(0);
    const second = await rewrite(dir, SOURCE);
    expect(second.text).toBe(first.text);
    expect(second.lines[0]).toBe(NO_FIXES);
  });

  for (const [id, body, suggestion] of LEFT) {
    it(`[${id}] leaves ${body.join(' ')} for the agent`, async () => {
      const original = sourceOf(body);
      const dir = await fixtureProject({ [SOURCE]: original });
      const result = await rewrite(dir, SOURCE);
      expect(result.text).toBe(original);
      expect(result.lines[0]).toBe(NO_FIXES);
      expect(result.lines).toContain(leftLine(SOURCE, siteLineOf(body), suggestion));
    });
  }

  for (const [id, body] of NOT_A_SITE) {
    it(`[${id}] [regression] does not name ${body.join(' ')}`, async () => {
      const original = sourceOf(body);
      const dir = await fixtureProject({ [SOURCE]: original });
      const result = await rewrite(dir, SOURCE);
      expect(result.text).toBe(original);
      expect(result.lines.some((line) => line.includes(RULE))).toBe(false);
    });
  }

  it('[CFE-13] leaves a second statement whose hoisted name is taken', async () => {
    const first = 'const first = [{ path: [] as readonly string[] }];';
    const second = 'const second = [{ path: [] as readonly string[] }];';
    const before = [first, second, 'use([first, second]);'];
    const dir = await fixtureProject({ [SOURCE]: sourceOf(before) });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(
      sourceOf([
        hoist('emptyPath', 'readonly string[]'),
        'const first = [{ path: emptyPath }];',
        second,
        'use([first, second]);',
      ]),
    );
    const line = siteLineOf(before);
    expect(result.lines).toContain(mechanicalLine(SOURCE, line));
    expect(result.lines).toContain(leftLine(SOURCE, line + 1, LEFT_UNSAFE_HOIST));
  });

  it('[CFE-14] takes the line ending of the statement in a mixed file', async () => {
    const head = 'declare const early: number;\r\n';
    const statement = 'const open = [{ path: [] as readonly string[] }];';
    const dir = await fixtureProject({ [SOURCE]: head + sourceOf([statement, 'use(open);']) });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(
      head +
        sourceOf([
          hoist('emptyPath', 'readonly string[]'),
          'const open = [{ path: emptyPath }];',
          'use(open);',
        ]),
    );
  });

  for (const [id, body] of COMMENTED_DECLARATORS) {
    it(`[${id}] leaves ${body.join(' ')} for the agent`, async () => {
      const original = sourceOf(body);
      const dir = await fixtureProject({ [SOURCE]: original });
      const result = await rewrite(dir, SOURCE);
      expect(result.text).toBe(original);
      expect(result.lines[0]).toBe(NO_FIXES);
      expect(result.lines).toContain(leftLine(SOURCE, PRELUDE.length + 1, LEFT_UNSAFE_HOIST));
    });
  }

  it('[CFE-18] keeps the byte order mark and rewrites the declarator', async () => {
    const mark = '\uFEFF';
    const before = ['export const names = [] as readonly string[];'];
    const dir = await fixtureProject({ [SOURCE]: mark + sourceOf(before) });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(mark + sourceOf(['export const names: readonly string[] = [];']));
    expect(result.lines).toContain(mechanicalLine(SOURCE, siteLineOf(before)));
  });

  it('[CFE-09] rewrites only the file that the file arguments name', async () => {
    const before = sourceOf(['export const names = [] as readonly string[];']);
    const after = sourceOf(['export const names: readonly string[] = [];']);
    const dir = await fixtureProject({ 'src/a.ts': before, 'src/b.ts': before });
    const result = await rewrite(dir, 'src/a.ts', ['src/a.ts']);
    expect(result.text).toBe(after);
    expect(await readFileText(dir, 'src/b.ts')).toBe(before);
    expect(result.lines.some((line) => line.startsWith('fixed: src/b.ts'))).toBe(false);
  });

  it('[CFE-10] [regression] leaves a file that does not parse unchanged and does not fail', async () => {
    const original = 'const = ;\n';
    const dir = await fixtureProject({ [SOURCE]: original });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(original);
    expect(result.lines.some((line) => line.includes(RULE))).toBe(false);
  });

  it('[CFE-11] puts the empty-assertion step before the json-assertion step in the default registry', () => {
    expect(FIX_GENERATORS.map((generator) => generator.id)).toStrictEqual([
      'require-await',
      'airlock',
      'type-assertion',
      'missing-named-error',
      'empty-assertion',
      'json-assertion',
    ]);
  });

  it('[CFE-11] [regression] leaves a file with no empty-array assertion alone', async () => {
    const original = sourceOf(['export const names: readonly string[] = [];']);
    const dir = await fixtureProject({ [SOURCE]: original });
    const result = await rewrite(dir, SOURCE);
    expect(result.text).toBe(original);
    expect(result.lines[0]).toBe(NO_FIXES);
  });
});

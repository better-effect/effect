import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { runRuleCases, TYPED_FIXTURE_DIR } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt, reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';

// Syntactic table: every host (ESLint, oxlint). Fix cases carry the fixed text as `output`; the harness adds
// an idempotency case for each. Reports without a fix use `output: null`. The typed table is ESLint only
// (projectService against the typed fixture): its report has a suggestion and no autofix. The untyped hosts
// must stay silent for the @typed scenario (it is also a valid case of the first table).
const lines = (...rows: string[]): string => rows.join('\n');
const call = (line: number, column: number): ExpectedReport =>
  reportAt('floatingCall', line, column);
const op = (line: number, column: number): ExpectedReport => reportAt('floatingOp', line, column);

const valid: ValidCase[] = [
  {
    name: '[no-floating-op] valid, results that are awaited, returned, assigned or passed on are accepted',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'const job = op()(async () => 2);',
      'export const main = op()(async ({ use }) => {',
      '  await use(sub);',
      '  const a = await use(sub);',
      '  return use(sub);',
      '});',
      'export async function go(): Promise<number> {',
      '  const r = await run(job, {});',
      '  const p = run(job, {});',
      '  await Promise.all([run(job, {}), run(job, {})]);',
      '  void p;',
      '  void r;',
      '  return 1;',
      '}',
      'export const lazy = async () => run(job, {});',
    ),
  },
  {
    name: '[no-floating-op] valid, a `use` from another package is not judged',
    code: lines(
      "import { use } from 'react';",
      "import type { Context } from 'react';",
      'declare const theme: Context<string>;',
      'export function Label(): string {',
      '  use(theme);',
      "  return 'x';",
      '}',
    ),
  },
  {
    name: '[no-floating-op] valid, a local function named `use` or `run` that is not the op context or core is not judged',
    code: lines(
      'declare function run(job: unknown, deps: object): Promise<void>;',
      'export async function main(): Promise<void> {',
      '  run({}, {});',
      '}',
      'export const holder = { use(x: number): number { return x; } };',
      'holder.use(1);',
    ),
  },
  {
    name: '[no-floating-op] valid, `fail(...)` as a statement is left to `no-fail-without-return`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'class NotFound extends Error {}',
      'export const main = op<{ errors: NotFound }>()(async ({ fail }) => {',
      '  fail(new NotFound());',
      '});',
    ),
  },
  {
    name: '[no-floating-op] without type information the typed branch stays silent and nothing crashes',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare function verify(id: string): Op<void, never, {}>;',
      'export const main = op()(async ({ use }) => {',
      "  verify('a');",
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-floating-op] `use(sub);` inside an op body is fixed to `await use(sub);`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  use(sub);',
      '});',
    ),
    errors: [call(4, 3)],
    output: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  await use(sub);',
      '});',
    ),
  },
  {
    name: '[no-floating-op] `ctx.use(sub);` through a context identifier is fixed the same way',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async (ctx) => {',
      '  ctx.use(sub);',
      '});',
    ),
    errors: [call(4, 3)],
    output: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async (ctx) => {',
      '  await ctx.use(sub);',
      '});',
    ),
  },
  {
    name: '[no-floating-op] `run(op, deps);` inside an async function is fixed to `await run(op, deps);`',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  run(job, {});',
      '}',
    ),
    errors: [call(4, 3)],
    output: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  await run(job, {});',
      '}',
    ),
  },
  {
    name: '[no-floating-op] `run(op, deps);` at module top level is fixed with top-level await',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'run(job, {});',
      'export {};',
    ),
    errors: [call(3, 1)],
    output: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'await run(job, {});',
      'export {};',
    ),
  },
  {
    name: '[no-floating-op] a dropped `settle(x);` inside an op body is wrapped in `await use(...)`',
    code: lines(
      "import { op, settle } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  settle(sub);',
      '});',
    ),
    errors: [call(4, 3)],
    output: lines(
      "import { op, settle } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  await use(settle(sub));',
      '});',
    ),
  },
  {
    name: '[no-floating-op] a dropped `settle(x);` outside an op body is reported without fix',
    code: lines(
      "import { op, settle } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'settle(sub);',
      'export {};',
    ),
    errors: [call(3, 1)],
    output: null,
  },
  {
    name: '[no-floating-op] `void` is not an accepted discard: `void run(...)` is reported and fixed',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  void run(job, {});',
      '}',
    ),
    errors: [call(4, 3)],
    output: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  await run(job, {});',
      '}',
    ),
  },
  {
    name: '[no-floating-op] a dropped call in a non-async function is reported without fix',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export function main(): void {',
      '  run(job, {});',
      '}',
    ),
    errors: [call(4, 3)],
    output: null,
  },
  {
    name: '[no-floating-op] a dropped `use` in a nested non-async callback of an op body is reported without fix',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  [1, 2].forEach(() => {',
      '    use(sub);',
      '  });',
      '});',
    ),
    errors: [call(5, 5)],
    output: null,
  },
  {
    name: '[no-floating-op] an op built and dropped as a statement is reported, no fix',
    code: lines("import { op } from '@better-effect/core';", 'op()(async () => 1);', 'export {};'),
    errors: [op(2, 1)],
    output: null,
  },
  {
    name: '[no-floating-op] an op constant that is never referenced is reported, no fix',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const unused = op()(async () => 1);',
      'const kept = op()(async () => 2);',
      'export const shared = op()(async () => 3);',
      'export const all = [kept];',
    ),
    errors: [op(2, 7)],
    output: null,
  },
];

/** Expected `floatingOp` report at a 1-based position that carries the given suggestions. */
function awaitUse(
  line: number,
  column: number,
  suggestions: readonly { readonly messageId: string; readonly output: string }[],
): ExpectedReport {
  return { ...reportWithSuggestions('floatingOp', suggestions), line, column };
}

const typedInvalid: InvalidCase[] = [
  {
    name: '[no-floating-op] typed: a dropped call of an op factory is reported with suggestion awaitUse',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare function verify(id: string): Op<void, never, {}>;',
      'export const main = op()(async ({ use }) => {',
      "  verify('a');",
      '});',
    ),
    errors: [
      awaitUse(5, 3, [
        {
          messageId: 'awaitUse',
          output: lines(
            "import { op } from '@better-effect/core';",
            "import type { Op } from '@better-effect/core';",
            'declare function verify(id: string): Op<void, never, {}>;',
            'export const main = op()(async ({ use }) => {',
            "  await use(verify('a'));",
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[no-floating-op] typed: a dropped call whose type is an op behind NoInfer is reported with suggestion awaitUse',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare function softened<A, E, R>(target: Op<A, E, R>, ms: number): NoInfer<Op<A, E | Error, R>>;',
      'export declare const load: Op<number, never, {}>;',
      'export const main = op()(async ({ use }) => {',
      '  softened(load, 10);',
      '});',
    ),
    errors: [
      awaitUse(6, 3, [
        {
          messageId: 'awaitUse',
          output: lines(
            "import { op } from '@better-effect/core';",
            "import type { Op } from '@better-effect/core';",
            'declare function softened<A, E, R>(target: Op<A, E, R>, ms: number): NoInfer<Op<A, E | Error, R>>;',
            'export declare const load: Op<number, never, {}>;',
            'export const main = op()(async ({ use }) => {',
            '  await use(softened(load, 10));',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[no-floating-op] typed: a dropped call whose type is an intersection with an op is reported, without suggestion outside an op body',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      'interface Marked { readonly marked: true }',
      'declare function mark<O>(target: O): O & Marked;',
      'declare function softenedMarked<A, E, R>(target: Op<A, E, R>, ms: number): NoInfer<Op<A, E, R> & Marked>;',
      'export declare const load: Op<number, never, {}>;',
      'export function main(): void {',
      '  mark(load);',
      '  softenedMarked(load, 10);',
      '}',
    ),
    errors: [op(7, 3), op(8, 3)],
    output: null,
  },
  {
    name: '[no-floating-op] typed: a dropped call whose type has a type parameter constrained to an op is reported',
    code: lines(
      "import type { Op } from '@better-effect/core';",
      'interface Marked { readonly marked: true }',
      'declare function mark<O>(target: O): O & Marked;',
      'export function main<O extends Op<unknown, unknown, never>>(target: O): void {',
      '  mark(target);',
      '}',
    ),
    errors: [op(5, 3)],
    output: null,
  },
  {
    name: '[no-floating-op] typed: a file that reaches core only through a local module is judged the same',
    code: lines(
      "import { op, softened } from './op-wrappers';",
      'export const load = op()(async () => 1);',
      'export function main(): void {',
      '  softened(load, 10);',
      '}',
    ),
    errors: [op(4, 3)],
    output: null,
  },
];

const typedValid: ValidCase[] = [
  {
    name: '[no-floating-op] typed: valid [regression], a dropped function, any value or intersection without an op is not reported',
    code: lines(
      'interface Marked { readonly marked: true }',
      'declare function mark<O>(target: O): O & Marked;',
      'declare function counter(): (x: number) => number;',
      'declare function loose(): () => any;',
      'declare function identity(): <T>(x: T) => T;',
      'declare const anything: any;',
      'export function main(): void {',
      '  counter();',
      '  loose();',
      '  identity();',
      '  anything();',
      '  mark(1);',
      '}',
    ),
  },
  {
    name: '[no-floating-op] typed: valid [regression], a local type named Op behind an intersection or NoInfer is not reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'interface Op { readonly label: string }',
      'interface Marked { readonly marked: true }',
      'declare function branded(): Op & Marked;',
      'declare function wrapped(): NoInfer<Op & Marked>;',
      'export const keep = op()(async () => 1);',
      'export function main(): void {',
      '  branded();',
      '  wrapped();',
      '}',
    ),
  },
];

runRuleCases(
  'no-floating-op',
  noFloatingOpRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'no-floating-op (typed)',
  noFloatingOpRule,
  { valid: typedValid, invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);

// Two installations of core in one program: ESLint only. The workspace is built outside the repository,
// because every `node_modules` folder is ignored by git.
const CONSUMER_FOLDERS: readonly string[] = ['a', 'b'];
const twoCoresConsumer = lines(
  "import type { Op } from '@better-effect/core';",
  'declare function softened<A, E, R>(target: Op<A, E, R>, ms: number): NoInfer<Op<A, E | Error, R>>;',
  'export declare const load: Op<number, never, never>;',
  'softened(load, 10);',
);
const installedCoreTypes = lines(
  'export interface Op<A, E = never, R = never> {',
  '  readonly value?: A;',
  '  readonly error?: E;',
  '  readonly deps?: R;',
  '}',
);

function writeTwoCores(root: string): void {
  const fixture: unknown = JSON.parse(
    readFileSync(join(TYPED_FIXTURE_DIR, 'tsconfig.json'), 'utf8'),
  );
  const include = CONSUMER_FOLDERS.map((folder) => `${folder}/*.ts`);
  writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ ...(fixture as object), include }));
  CONSUMER_FOLDERS.forEach((folder, index) => {
    const core = join(root, folder, 'node_modules', '@better-effect', 'core');
    const version = `0.1.0-alpha.${String(index + 1)}`;
    mkdirSync(core, { recursive: true });
    writeFileSync(
      join(core, 'package.json'),
      JSON.stringify({ name: '@better-effect/core', version, types: './index.d.ts' }),
    );
    writeFileSync(join(core, 'index.d.ts'), installedCoreTypes);
    writeFileSync(join(root, folder, 'consumer.ts'), twoCoresConsumer);
  });
}

/** The reports of the rule on the consumer of one folder, as `messageId@line:column`. */
function lintConsumer(root: string, folder: string): readonly string[] {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-harness' },
    rules: { 'no-floating-op': noFloatingOpRule },
  });
  const eslintRule = plugin.rules['no-floating-op'] as unknown as Rule.RuleModule;
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { projectService: true, tsconfigRootDir: root },
      },
      plugins: { h: { rules: { 'no-floating-op': eslintRule } } },
      rules: { 'h/no-floating-op': 'error' },
    },
  ];
  const filename = join(root, folder, 'consumer.ts');
  return new Linter({ cwd: root })
    .verify(twoCoresConsumer, config, { filename })
    .map(({ messageId, message, line, column }) =>
      [messageId ?? message, '@', String(line), ':', String(column)].join(''),
    );
}

describe('[no-floating-op] typed: with two installations of core in one program, the dropped op of each file is reported', () => {
  let root = '';
  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'no-floating-op-two-cores-')));
    writeTwoCores(root);
  });
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each(CONSUMER_FOLDERS)('reports floatingOp in %s/consumer.ts', (folder) => {
    expect(lintConsumer(root, folder)).toStrictEqual(['floatingOp@4:1']);
  });
});

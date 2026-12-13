import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { noCommentsRule } from '../../src/rules/no-comments.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { optionsError } from '../support/options.ts';

const NAME = 'no-comments';
const SAMPLE = 'packages/demo/src/sample.ts';
const SEE = 'https://better-effect.dev/api/core/run';
const DOC = `/** Runs an op. @see ${SEE} */`;
const RUN = 'export function run() {}';
const MIRRORS = '@mirrors @standard-schema/spec';
const OXLINT_CONFIG = new URL('../../../../.oxlintrc.json', import.meta.url);

const BEHAVIOURS = {
  'NC-01': 'a plain comment is reported where it starts',
  'NC-02': 'a block comment is reported once, and the empty-star forms are plain comments',
  'NC-03': 'every comment is reported in source order, tests included',
  'NC-04': 'text that only looks like a comment is not reported',
  'NC-05': 'a shebang line is not a comment',
  'NC-06': 'a workaround line with one https link or one issue number is allowed',
  'NC-07': 'a malformed workaround comment is reported as a workaround target problem',
  'NC-08': 'a tool directive with a reason, and an enable directive, are allowed',
  'NC-09': 'a tool directive without a reason is reported, and an unknown directive is a comment',
  'NC-10': 'a doc block in the DL-217 shape on a public export is allowed',
  'NC-11': 'a doc block anywhere else is reported as not public',
  'NC-12': 'a doc block of a public export outside the DL-217 shape names the first problem',
  'NC-13': 'without a list for the file every doc block is not public',
  'NC-14': 'the file key matches whole path segments, with either separator',
  'NC-16': 'a doc block of a public export with a @mirrors target needs no summary and no @see',
  'NC-17': 'a @mirrors tag without a target, with text after it, or twice is a shape problem',
  'NC-18': '[regression] a @mirrors tag excuses no private block, long summary or look-alike',
  'NC-19': 'a @mirrors that TypeScript can read as prose excuses no summary and no @see',
  'NC-20': 'a doc block with @throws or @todo is reported once as a banned tag',
} as const;

type Behaviour = keyof typeof BEHAVIOURS;

const lines = (...rows: readonly string[]): string => rows.join('\n');
const publicNames = (...names: readonly string[]): unknown[] => [
  { publicExports: { [SAMPLE]: names } },
];
const OPTIONS = publicNames('run');

const title = (id: Behaviour, validity: string, filename: string, code: string): string =>
  `[${id}] ${BEHAVIOURS[id]} (${validity}), ${filename}: ${code.split('\n').slice(0, 2).join(' ')}`;

const allowed = (
  id: Behaviour,
  code: string,
  extra: Pick<ValidCase, 'filename' | 'options'> = {},
): ValidCase => {
  const filename = extra.filename ?? SAMPLE;
  return {
    name: title(id, 'valid', filename, code),
    code,
    filename,
    options: extra.options ?? OPTIONS,
  };
};

const reported = (
  id: Behaviour,
  code: string,
  errors: InvalidCase['errors'],
  extra: Pick<ValidCase, 'filename' | 'options'> = {},
): InvalidCase => {
  const filename = extra.filename ?? SAMPLE;
  return {
    name: title(id, 'invalid', filename, code),
    code,
    errors,
    filename,
    options: extra.options ?? OPTIONS,
  };
};

const comment = (line: number, column: number) => reportAt('comment', line, column);
const workaround = (line: number, column: number) => reportAt('workaroundTarget', line, column);
const reason = (line: number, column: number) => reportAt('directiveReason', line, column);
const notPublic = (line: number, column: number) => reportAt('docNotPublic', line, column);
const shape = (problem: string, line = 1, column = 1) =>
  reportAt('docShape', line, column, { problem });

const NO_SUMMARY = 'it has no summary sentence';
const MANY_SENTENCES = 'its summary is more than one sentence';
const NO_SEE = 'it has no @see link';
const TWO_SEE = 'it has more than one @see link';
const SEE_NOT_HTTPS = 'its @see is not an https link';
const NO_TARGET = 'its @mirrors tag names no target (write "@mirrors <package or host>")';
const AFTER_TARGET = 'text follows the target of its @mirrors tag';
const TWO_MIRRORS = 'it has more than one @mirrors tag';
const tagNotAllowed = (name: string): string => `the tag @${name} is not allowed`;

const valid: readonly ValidCase[] = [
  allowed('NC-04', "const text = '// not a comment';"),
  allowed('NC-04', 'const text = `/* x */`;'),
  allowed('NC-04', 'const pattern = /\\/\\//;'),
  allowed('NC-04', 'const ratio = a / b / c;'),
  allowed('NC-04', ''),
  allowed('NC-04', 'export const value = 1;'),
  allowed('NC-05', lines('#!/usr/bin/env node', 'export const value = 1;')),

  allowed(
    'NC-06',
    lines('// workaround: https://github.com/microsoft/TypeScript/issues/1', 'export const x = 1;'),
  ),
  allowed(
    'NC-06',
    lines('// workaround: https://example.com:8080/a/b?c=d#e', 'export const x = 1;'),
  ),
  allowed('NC-06', lines('// workaround: #123', 'export const x = 1;')),

  allowed('NC-08', lines('// eslint-disable-next-line no-console -- reason', 'console.log(1);')),
  allowed('NC-08', 'console.log(1); // eslint-disable-line no-console -- reason'),
  allowed(
    'NC-08',
    lines('/* eslint-disable no-console, no-debugger -- reason */', 'console.log(1);'),
  ),
  allowed('NC-08', lines('// oxlint-disable-next-line no-x -- reason', 'const x = 1;')),
  allowed('NC-08', lines('/* rslint-disable no-x -- reason */', 'const x = 1;')),
  allowed('NC-08', lines('// @ts-expect-error -- reason', "export const run: number = 'x';")),
  allowed('NC-08', lines('/* eslint-enable no-console */', 'const x = 1;')),
  allowed('NC-08', lines('// eslint-enable', 'const x = 1;')),
  allowed('NC-08', lines('// oxlint-enable', 'const x = 1;')),
  allowed('NC-08', lines('// rslint-enable', 'const x = 1;')),

  allowed('NC-10', lines(DOC, RUN)),
  allowed('NC-10', lines('/**', ' * Runs an op.', ' *', ` * @see ${SEE}`, ' */', RUN)),
  allowed('NC-10', lines(DOC, 'export const run = () => 1;')),
  allowed('NC-10', lines(DOC, 'export class run {}')),
  allowed('NC-10', lines(DOC, 'export interface run {}'), { options: publicNames('run') }),
  allowed('NC-10', lines(DOC, 'export type run = number;')),
  allowed('NC-10', lines(DOC, 'export default function run() {}'), {
    options: publicNames('default'),
  }),
  allowed('NC-10', lines(DOC, 'export declare function run(): void;')),
  allowed(
    'NC-10',
    lines(
      `/** Runs a number. @see ${SEE} */`,
      'export function run(value: number): number;',
      `/** Runs a string. @see ${SEE} */`,
      'export function run(value: string): string;',
      'export function run(value: unknown): unknown { return value; }',
    ),
  ),
  allowed('NC-10', lines(DOC, 'const run = () => 1;', 'export { run };')),
  allowed('NC-10', lines(`/** Runs an op. @deprecated @see ${SEE} */`, RUN)),
  allowed('NC-10', lines(`/** Runs an op. @deprecated Use start. @internal @see ${SEE} */`, RUN)),
  allowed('NC-10', lines('const internal = 1;', DOC, RUN)),

  allowed('NC-14', lines(DOC, RUN), { filename: '/work/repo/packages/demo/src/sample.ts' }),
  allowed('NC-14', lines(DOC, RUN), { filename: 'C:\\work\\repo\\packages\\demo\\src\\sample.ts' }),

  ...[
    `/** ${MIRRORS} */`,
    lines('/**', ` * ${MIRRORS}`, ' */'),
    '/** @mirrors node:fs */',
    `/** Runs an op. ${MIRRORS} */`,
    lines(`/** ${MIRRORS}`, ` * @see ${SEE} */`),
    `/** See {@link run} ${MIRRORS} */`,
    `/** Wraps \`run\`. ${MIRRORS} */`,
    `/** ${MIRRORS} @deprecated Use run. */`,
    '/** @mirrors\u00a0node:fs */',
    `/** Runs. @deprecated Use \`run\`. ${MIRRORS} */`,
    `/** @deprecated Use {@link run}. ${MIRRORS} */`,
    lines('/** @deprecated Use run.', ` * ${MIRRORS} */`),
    lines('/** @deprecated Use ` run.', ` * ${MIRRORS} */`),
    `/** @internal ${MIRRORS} */`,
    `/** @see ${SEE} ${MIRRORS} */`,
    `/** Runs. @deprecated Use {@link run Label: stable}. ${MIRRORS} */`,
    `/** See {@link https://better-effect.dev/api docs} ${MIRRORS} */`,
    `/** @deprecated Use {@link Handle#run \`run\`}. ${MIRRORS} */`,
    `/** Runs. @deprecated Use {@link run .env}. ${MIRRORS} */`,
  ].map((block) => allowed('NC-16', lines(block, RUN))),
];

const invalid: readonly InvalidCase[] = [
  reported('NC-01', lines('// explains the loop', 'export const x = 1;'), [comment(1, 1)]),
  reported('NC-01', 'export const x = 1; // trailing', [comment(1, 21)]),

  reported('NC-02', lines('/* note */', 'export const x = 1;'), [comment(1, 1)]),
  reported('NC-02', lines('/* first', '   second */', 'export const x = 1;'), [comment(1, 1)]),
  reported('NC-02', lines('/***/', 'export const x = 1;'), [comment(1, 1)]),
  reported('NC-02', lines('/** */', 'export const x = 1;'), [comment(1, 1)]),
  reported('NC-02', lines('/*** x */', 'export const x = 1;'), [comment(1, 1)]),
  reported('NC-02', lines('/** */', RUN), [comment(1, 1)]),

  reported('NC-03', lines('// one', 'export const x = 1;', '// two'), [
    comment(1, 1),
    comment(3, 1),
  ]),
  reported('NC-03', lines('// in a spec', 'export const x = 1;'), [comment(1, 1)], {
    filename: 'packages/demo/src/sample.spec.ts',
  }),
  reported('NC-03', lines('// in a test folder', 'export const x = 1;'), [comment(1, 1)], {
    filename: 'packages/demo/test/helpers.ts',
  }),

  ...[
    '// workaround:',
    '// workaround: see the issue',
    '// workaround for the parser',
    '// workaround: #123 because of x',
    '// workaround: #abc',
    '// workaround: #0',
    '// workaround: https://',
    '// workaround: https://?',
    '// workaround: https://#x',
    '// workaround: https://.com',
    '// workaround: https://example.com:99999/a',
    '// workaround: https://x',
    '// workaround: https://exa mple.com',
    '// workaround: http://example.com/bug',
    '/* workaround: #123 */',
    '/* workaround: https://example.com/bug */',
  ].map((text) => reported('NC-07', lines(text, 'export const x = 1;'), [workaround(1, 1)])),

  reported('NC-09', lines('// eslint-disable-next-line no-console', 'console.log(1);'), [
    reason(1, 1),
  ]),
  reported('NC-09', lines('// oxlint-disable-next-line no-x', 'const x = 1;'), [reason(1, 1)]),
  reported('NC-09', lines('/* rslint-disable no-x */', 'const x = 1;'), [reason(1, 1)]),
  reported('NC-09', lines('// @ts-expect-error', "export const run: number = 'x';"), [
    reason(1, 1),
  ]),
  reported('NC-09', lines('/* eslint-disable no-console -- */', 'console.log(1);'), [reason(1, 1)]),
  reported('NC-09', lines('// oxlint-disable-next-line no-x --', 'const x = 1;'), [reason(1, 1)]),
  reported('NC-09', lines('// oxlint-disable-next-line no-x --   ', 'const x = 1;'), [
    reason(1, 1),
  ]),
  reported('NC-09', lines('// oxlint-disable-next-line no-x-- r', 'const x = 1;'), [reason(1, 1)]),
  reported('NC-09', lines('// @ts-ignore', "export const run: number = 'x';"), [comment(1, 1)]),
  reported('NC-09', lines('// @ts-nocheck', 'const x = 1;'), [comment(1, 1)]),
  reported('NC-09', lines('// eslint-disable-nextline x -- r', 'const x = 1;'), [comment(1, 1)]),

  reported('NC-11', lines(DOC, 'function helper() {}'), [notPublic(1, 1)]),
  reported('NC-11', lines(DOC, 'const helper = 1;'), [notPublic(1, 1)]),
  reported('NC-11', lines(DOC, 'export function other() {}'), [notPublic(1, 1)]),
  reported('NC-11', lines('const x = 1;', DOC, 'export { x };'), [notPublic(2, 1)]),
  reported('NC-11', lines(DOC, "import { x } from './x.ts';"), [notPublic(1, 1)]),
  reported('NC-11', lines(DOC, 'console.log(1);'), [notPublic(1, 1)]),
  reported(
    'NC-11',
    lines(
      'export interface run {',
      `  /** Member. @see ${SEE} */`,
      '  readonly size: number;',
      '}',
    ),
    [notPublic(2, 3)],
  ),
  reported(
    'NC-11',
    lines('export class run {', `  /** Member. @see ${SEE} */`, '  size = 1;', '}'),
    [notPublic(2, 3)],
  ),
  reported(
    'NC-11',
    lines('export type run = {', `  /** Member. @see ${SEE} */`, '  readonly size: number;', '};'),
    [notPublic(2, 3)],
  ),
  reported(
    'NC-11',
    lines('export const run = {', `  /** Member. @see ${SEE} */`, '  go() {},', '};'),
    [notPublic(2, 3)],
  ),
  reported(
    'NC-11',
    lines('export function run() {', `  /** Inner. @see ${SEE} */`, '  const x = 1;', '}'),
    [notPublic(2, 3)],
  ),
  reported('NC-11', lines(`/** First. @see ${SEE} */`, `/** Second. @see ${SEE} */`, RUN), [
    notPublic(1, 1),
  ]),
  reported('NC-11', lines(`const internal = 1; /** Runs. @see ${SEE} */`, RUN), [notPublic(1, 21)]),

  reported(
    'NC-12',
    lines('/**', ' * Runs an op.', ' * @example run()', ` * @see ${SEE}`, ' */', RUN),
    [shape(tagNotAllowed('example'))],
  ),
  reported('NC-12', lines(`/** Runs an op. @param x The value. @see ${SEE} */`, RUN), [
    shape(tagNotAllowed('param')),
  ]),
  reported('NC-12', lines(`/** Runs an op. @returns Nothing. @see ${SEE} */`, RUN), [
    shape(tagNotAllowed('returns')),
  ]),
  reported('NC-12', lines(`/** Runs an op. @remarks Slow. @see ${SEE} */`, RUN), [
    shape(tagNotAllowed('remarks')),
  ]),
  reported('NC-12', lines(`/** Runs an op. @link ${SEE} @see ${SEE} */`, RUN), [
    shape(tagNotAllowed('link')),
  ]),
  reported('NC-12', lines(`/** Runs an op. It is fast. @see ${SEE} */`, RUN), [
    shape(MANY_SENTENCES),
  ]),
  reported(
    'NC-12',
    lines('/**', ' * Runs an op.', ' *', ' * It is fast.', ` * @see ${SEE}`, ' */', RUN),
    [shape(MANY_SENTENCES)],
  ),
  reported('NC-12', lines(`/** @see ${SEE} */`, RUN), [shape(NO_SUMMARY)]),
  reported('NC-12', lines('/** Runs an op. */', RUN), [shape(NO_SEE)]),
  reported('NC-12', lines('/** Runs an op. @deprecated Use start. */', RUN), [shape(NO_SEE)]),
  reported('NC-12', lines(`/** Runs an op. @see ${SEE} @see ${SEE} */`, RUN), [shape(TWO_SEE)]),
  ...['{@link x}', 'run', 'http://x', 'https://?', 'https://example.com:99999/a'].map((value) =>
    reported('NC-12', lines(`/** Runs an op. @see ${value} */`, RUN), [shape(SEE_NOT_HTTPS)]),
  ),

  {
    ...reported('NC-20', lines(`/** Runs an op. @throws Boom. @see ${SEE} */`, RUN), [
      shape(tagNotAllowed('throws')),
    ]),
    name: '[NC-20] [regression] a doc block with @throws is reported once as a banned tag (invalid)',
  },
  {
    ...reported('NC-20', lines(`/** Runs an op. @todo Later. @see ${SEE} */`, RUN), [
      shape(tagNotAllowed('todo')),
    ]),
    name: '[NC-20] [regression] a doc block with @todo is reported once as a banned tag (invalid)',
  },

  reported('NC-13', lines(DOC, RUN), [notPublic(1, 1)], { options: [] }),
  reported('NC-13', lines(DOC, RUN), [notPublic(1, 1)], {
    options: [{ publicExports: { 'packages/demo/src/other.ts': ['run'] } }],
  }),

  reported('NC-14', lines(DOC, RUN), [notPublic(1, 1)], {
    filename: '/work/repo/xpackages/demo/src/sample.ts',
  }),

  reported('NC-17', lines('/** @mirrors */', RUN), [shape(NO_TARGET)]),
  reported('NC-17', lines(`/** @mirrors @see ${SEE} */`, RUN), [shape(NO_TARGET)]),
  reported('NC-17', lines(`/** ${MIRRORS} and more prose */`, RUN), [shape(AFTER_TARGET)]),
  reported('NC-17', lines(`/** ${MIRRORS} @mirrors node:fs */`, RUN), [shape(TWO_MIRRORS)]),
  reported('NC-17', lines(`/** ${MIRRORS} @param x The value. */`, RUN), [
    shape(tagNotAllowed('param')),
  ]),

  reported('NC-18', lines(`/** ${MIRRORS} */`, 'function helper() {}'), [notPublic(1, 1)]),
  reported('NC-18', lines(`/** One. Two. ${MIRRORS} */`, RUN), [shape(MANY_SENTENCES)]),
  reported('NC-18', lines('/** @mirrorsx node:fs */', RUN), [shape(NO_SUMMARY)]),

  ...[
    `/** See {@link run .env "x} ${MIRRORS} */`,
    `/** See {@link run "x} ${MIRRORS} */`,
    `/** See {@link demo-'x} ${MIRRORS} */`,
    `/** See {@link run /* x} ${MIRRORS} */`,
    '/** See {@link demo @mirrors node:fs @deprecated old } */',
    `/** See {@link demo ${MIRRORS} */`,
    '/** Runs. @deprecated Use ` @mirrors node:fs @internal old ` */',
    '/** Runs. @deprecated Use {@link a `} ` @mirrors node:fs */',
    `/** Runs. @deprecated Use {@link run}@internal \` ${MIRRORS} */`,
    lines('/** Runs. @deprecated Old.', ` * \u2028@internal \` ${MIRRORS} */`),
  ].map((block) => reported('NC-19', lines(block, RUN), [shape(NO_SEE)])),
  reported('NC-19', lines('/** See {@link demo', ` * ${MIRRORS} } */`, RUN), [shape(AFTER_TARGET)]),
];

runRuleCases('no-comments', noCommentsRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe(`${NAME} options`, () => {
  it('[NC-15][regression] ESLint rejects a wrong option shape (exceptional)', () => {
    const errorOf = (options: readonly unknown[]): string | undefined =>
      optionsError(NAME, noCommentsRule, options);
    expect(errorOf([{ publicExports: 'x' }])).toContain('should be object');
    expect(errorOf([{ publicExports: { a: 'run' } }])).toContain('should be array');
    expect(errorOf([{ publicExports: { a: [1] } }])).toContain('should be string');
    expect(errorOf([{ other: true }])).toContain('should NOT have additional properties');
  });

  it('[NC-15] ESLint accepts the default option and a file list (valid)', () => {
    expect(optionsError(NAME, noCommentsRule, [])).toBeUndefined();
    expect(
      optionsError(NAME, noCommentsRule, [{ publicExports: { [SAMPLE]: ['run'] } }]),
    ).toBeUndefined();
  });
});

const entryOf = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const keysOf = (value: unknown): readonly string[] =>
  typeof value === 'object' && value !== null ? Object.keys(value) : [];

describe(`${NAME} and the oxlint config`, () => {
  it('[NC-21] [regression] the oxlint config enables no jsdoc rule, overrides included (valid)', () => {
    const config: unknown = JSON.parse(readFileSync(OXLINT_CONFIG, 'utf8'));
    const sections = [config, ...listOf(entryOf(config, 'overrides'))];
    const plugins = sections.flatMap((section) => listOf(entryOf(section, 'plugins')));
    const ruleNames = sections.flatMap((section) => keysOf(entryOf(section, 'rules')));
    expect(plugins).toContain('typescript');
    expect(plugins).not.toContain('jsdoc');
    expect(ruleNames.length).toBeGreaterThan(0);
    expect(ruleNames.filter((rule) => rule.startsWith('jsdoc/'))).toStrictEqual([]);
  });
});

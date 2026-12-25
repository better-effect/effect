import { noCommentsRule } from '../../src/rules/no-comments.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

const SAMPLE = 'packages/demo/src/sample.ts';
const SEE = 'https://better-effect.dev/api/core/run';
const DOC = `/** Runs an op. @see ${SEE} */`;
const MEMBER_DOC = `  /** Member. @see ${SEE} */`;
const RUN = 'export function run() {}';
const VALUE = 'export const x = 1;';
const NEXT = 'export const y = 2;';
const LOG = 'console.log(1);';
const DISABLE_NEXT = '// eslint-disable-next-line no-console -- reason';
const OPTIONS: unknown[] = [{ publicExports: { [SAMPLE]: ['run'] } }];

const BEHAVIOURS = {
  'NC-11': 'a doc block anywhere else is reported as not public',
  'NC-13': 'without a list for the file every doc block is not public',
  'NC-14': 'the file key matches whole path segments, with either separator',
  'NCF-01': 'a comment alone on its lines is deleted with its whole lines',
  'NCF-02': 'a comment after code is deleted with the spaces before it, and the line break stays',
  'NCF-03': '[regression] a comment with code after it gets no fix',
  'NCF-04': '[regression] a tool comment gets no fix',
  'NCF-05': '[regression] a comment on the line below a tool comment gets no fix',
  'NCF-06': '[regression] a workaround, directive or doc shape problem gets no fix',
  'NCF-07': 'one pass deletes every second comment of touching comment lines',
  'NCF-08': 'prose that only starts like a tool comment is deleted',
  'NCF-09': 'a comment that is not directly below a tool comment is deleted',
} as const;

type Behaviour = keyof typeof BEHAVIOURS;
type Extra = Pick<InvalidCase, 'filename' | 'followUp' | 'options'>;

const lines = (...rows: readonly string[]): string => rows.join('\n');

const title = (id: Behaviour, filename: string, code: string): string =>
  `[${id}] ${BEHAVIOURS[id]} (invalid), ${filename}: ${code.split('\n').slice(0, 2).join(' ')}`;

const fixed = (
  id: Behaviour,
  code: string,
  errors: InvalidCase['errors'],
  output: string | null,
  extra: Extra = {},
): InvalidCase => {
  const filename = extra.filename ?? SAMPLE;
  return {
    name: title(id, filename, code),
    code,
    errors,
    filename,
    options: extra.options ?? OPTIONS,
    output,
    ...(extra.followUp === undefined ? {} : { followUp: extra.followUp }),
  };
};

const kept = (id: Behaviour, code: string, errors: InvalidCase['errors']): InvalidCase =>
  fixed(id, code, errors, null);

const comment = (line: number, column: number) => reportAt('comment', line, column);
const notPublic = (line: number, column: number) => reportAt('docNotPublic', line, column);

const movedCases: readonly InvalidCase[] = [
  ...[
    'function helper() {}',
    'const helper = 1;',
    'export function other() {}',
    "import { x } from './x.ts';",
    LOG,
  ].map((code) => fixed('NC-11', lines(DOC, code), [notPublic(1, 1)], code)),
  fixed(
    'NC-11',
    lines('const x = 1;', DOC, 'export { x };'),
    [notPublic(2, 1)],
    lines('const x = 1;', 'export { x };'),
  ),
  fixed(
    'NC-11',
    lines('export interface run {', MEMBER_DOC, '  readonly size: number;', '}'),
    [notPublic(2, 3)],
    lines('export interface run {', '  readonly size: number;', '}'),
  ),
  fixed(
    'NC-11',
    lines('export class run {', MEMBER_DOC, '  size = 1;', '}'),
    [notPublic(2, 3)],
    lines('export class run {', '  size = 1;', '}'),
  ),
  fixed(
    'NC-11',
    lines('export type run = {', MEMBER_DOC, '  readonly size: number;', '};'),
    [notPublic(2, 3)],
    lines('export type run = {', '  readonly size: number;', '};'),
  ),
  fixed(
    'NC-11',
    lines('export const run = {', MEMBER_DOC, '  go() {},', '};'),
    [notPublic(2, 3)],
    lines('export const run = {', '  go() {},', '};'),
  ),
  fixed(
    'NC-11',
    lines('export function run() {', `  /** Inner. @see ${SEE} */`, '  const x = 1;', '}'),
    [notPublic(2, 3)],
    lines('export function run() {', '  const x = 1;', '}'),
  ),
  fixed(
    'NC-11',
    lines(`/** First. @see ${SEE} */`, `/** Second. @see ${SEE} */`, RUN),
    [notPublic(1, 1)],
    lines(`/** Second. @see ${SEE} */`, RUN),
  ),
  fixed(
    'NC-11',
    lines(`const internal = 1; /** Runs. @see ${SEE} */`, RUN),
    [notPublic(1, 21)],
    lines('const internal = 1;', RUN),
  ),

  fixed('NC-13', lines(DOC, RUN), [notPublic(1, 1)], RUN, { options: [] }),
  fixed('NC-13', lines(DOC, RUN), [notPublic(1, 1)], RUN, {
    options: [{ publicExports: { 'packages/demo/src/other.ts': ['run'] } }],
  }),

  fixed('NC-14', lines(DOC, RUN), [notPublic(1, 1)], RUN, {
    filename: '/work/repo/xpackages/demo/src/sample.ts',
  }),
];

const deletedCases: readonly InvalidCase[] = [
  fixed('NCF-01', lines('// explains the value', VALUE), [comment(1, 1)], VALUE),
  fixed(
    'NCF-01',
    lines(RUN, '/* first', '   second */', VALUE),
    [comment(2, 1)],
    lines(RUN, VALUE),
  ),
  fixed(
    'NCF-01',
    lines('export function go() {', '  // indented', '  return 1;', '}'),
    [comment(2, 3)],
    lines('export function go() {', '  return 1;', '}'),
  ),
  fixed(
    'NCF-01',
    lines('export function stop() {', '\t/* spaces after it */  ', '  return 1;', '}'),
    [comment(2, 2)],
    lines('export function stop() {', '  return 1;', '}'),
  ),
  fixed(
    'NCF-01',
    lines(VALUE, '', '// between blank lines', '', NEXT),
    [comment(3, 1)],
    lines(VALUE, '', '', NEXT),
  ),
  fixed('NCF-01', lines(VALUE, '// at the end'), [comment(2, 1)], lines(VALUE, '')),
  fixed('NCF-01', '// the whole file', [comment(1, 1)], ''),
  fixed('NCF-01', `// carriage return\r\n${VALUE}\r\n`, [comment(1, 1)], `${VALUE}\r\n`),

  fixed('NCF-02', `${VALUE} // trailing`, [comment(1, 21)], VALUE),
  fixed('NCF-02', `${VALUE} /* spaces after it */  `, [comment(1, 21)], VALUE),
  fixed(
    'NCF-02',
    lines(`${VALUE}   /* first`, '   second */', NEXT),
    [comment(1, 23)],
    lines(VALUE, NEXT),
  ),
  fixed(
    'NCF-02',
    `${VALUE}\t// carriage return\r\n${NEXT}`,
    [comment(1, 21)],
    `${VALUE}\r\n${NEXT}`,
  ),
  fixed(
    'NCF-02',
    lines('export function go() {', '  return /* value */', '    1;', '}'),
    [comment(2, 10)],
    lines('export function go() {', '  return', '    1;', '}'),
  ),
  fixed(
    'NCF-02',
    lines(`${VALUE} // trailing`, '// own line', NEXT),
    [comment(1, 21), comment(2, 1)],
    lines(VALUE, NEXT),
  ),

  fixed(
    'NCF-07',
    lines('// one', '// two', VALUE),
    [comment(1, 1), comment(2, 1)],
    lines('// two', VALUE),
    { followUp: true },
  ),
  fixed(
    'NCF-07',
    lines('// first', '// second', '// third', VALUE),
    [comment(1, 1), comment(2, 1), comment(3, 1)],
    lines('// second', VALUE),
    { followUp: true },
  ),

  ...[
    '// globally unique',
    '// exports the op',
    '// webpack builds this',
    '// v8x',
    '// # heading',
    '// Global state lives here',
  ].map((text) => fixed('NCF-08', lines(text, VALUE), [comment(1, 1)], VALUE)),

  fixed(
    'NCF-09',
    lines(DISABLE_NEXT, '', '// after a blank line', LOG),
    [comment(3, 1)],
    lines(DISABLE_NEXT, '', LOG),
  ),
  fixed(
    'NCF-09',
    lines(DISABLE_NEXT, '// first', '// second', LOG),
    [comment(2, 1), comment(3, 1)],
    lines(DISABLE_NEXT, '// first', LOG),
    { followUp: true },
  ),
];

const TOOL_PREFIXES: readonly string[] = [
  '// @ts-check',
  '/*! banner */',
  '/// <reference types="node" />',
  '/* #__PURE__ */',
  '// #region sample',
  '// #endregion',
  '//# sourceMappingURL=sample.js.map',
  '//# sourceURL=sample.js',
  '//# debugId=1',
  '// eslint-disable-nextline no-x -- reason',
  '// oxlint-disable-nextline no-x -- reason',
  '// rslint-disable-nextline no-x -- reason',
  '// tslint:disable-next-line',
  '// oxfmt-ignore',
  '// prettier-ignore',
  '// biome-ignore lint: reason',
  '// dprint-ignore',
  '// deno-lint-ignore no-x',
  '/* node:coverage ignore next */',
  '/* jscpd:ignore-start */',
  '// cspell:disable-next-line',
  '/* webpackChunkName: "sample" */',
  '/* rspackChunkName: "sample" */',
  '/* turbopackIgnore: true */',
];

const TOOL_WORDS: readonly string[] = [
  '/* eslint no-console: 0 */',
  '/* global process */',
  '/* globals setup, teardown */',
  '/* exported run */',
  '/* jshint esversion: 6 */',
  '/* jslint browser */',
  '/* istanbul ignore next */',
  '/* c8 ignore next */',
  '/* v8 ignore next */',
  '/* v8 */',
  lines('/* istanbul', '   ignore next */'),
];

const TOOL_TAGS: readonly string[] = [
  '@jsx h',
  '@license MIT',
  '@preserve',
  '@jest-environment jsdom',
  '@vitest-environment jsdom',
];

const keptCases: readonly InvalidCase[] = [
  kept('NCF-03', 'export const x = /* inline */ 1;', [comment(1, 18)]),
  kept('NCF-03', `/* before */ ${VALUE}`, [comment(1, 1)]),
  kept('NCF-03', lines('/* first', '   second */ export const x = 1;'), [comment(1, 1)]),
  kept('NCF-03', '/** Helps. */ const helper = 1;', [notPublic(1, 1)]),

  ...[...TOOL_PREFIXES, ...TOOL_WORDS].map((text) =>
    kept('NCF-04', lines(text, VALUE), [comment(1, 1)]),
  ),
  ...TOOL_TAGS.map((tag) =>
    kept('NCF-04', lines('/* Renders the page.', ` * ${tag} */`, VALUE), [comment(1, 1)]),
  ),
  kept('NCF-04', lines('/** @type {number} */', 'const size = 1;'), [notPublic(1, 1)]),

  kept('NCF-05', lines(DISABLE_NEXT, '// below', LOG), [comment(2, 1)]),
  kept('NCF-05', `${DISABLE_NEXT}\r\n  // below\r\n${LOG}\r\n`, [comment(2, 3)]),
  kept(
    'NCF-05',
    lines('// @ts-expect-error -- reason', '// below', "export const run: number = 'x';"),
    [comment(2, 1)],
  ),
  kept('NCF-05', lines('// oxfmt-ignore', '// below', VALUE), [comment(1, 1), comment(2, 1)]),
  kept('NCF-05', lines('/* eslint-disable no-console --', '   reason */', '// below', LOG), [
    comment(3, 1),
  ]),

  kept('NCF-06', lines('// workaround: see the issue', VALUE), [
    reportAt('workaroundTarget', 1, 1),
  ]),
  kept('NCF-06', lines('// eslint-disable-next-line no-console', LOG), [
    reportAt('directiveReason', 1, 1),
  ]),
  kept('NCF-06', lines('/** Runs an op. */', RUN), [
    reportAt('docShape', 1, 1, { problem: 'it has no @see link' }),
  ]),
];

runRuleCases(
  'no-comments',
  noCommentsRule,
  { valid: [], invalid: [...movedCases, ...deletedCases, ...keptCases] },
  { hosts: ['eslint', 'oxlint'] },
);

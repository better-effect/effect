import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { unwrapAtEdgesRule } from '../../src/rules/unwrap-at-edges.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] valid, an exported handler function is an edge',
    code: lines(
      "import { op, run, unwrap } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function handler(): Promise<number> {',
      '  return unwrap(await run(job, {}));',
      '}',
      'export const fetcher = async (): Promise<number> => unwrap(await run(job, {}));',
    ),
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DL-16
  {
    name: '[unwrap-at-edges] valid, a file under airlocks/ is an edge module even around an op body',
    code: lines(
      "import { op, unwrap } from '@better-effect/core';",
      "declare const incoming: { kind: 'ok'; value: number };",
      'export const read = op()(async () => unwrap(incoming));',
    ),
    filename: 'src/airlocks/lambda.ts',
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] valid, a test file may unwrap anywhere',
    code: lines(
      "import { op, unwrap } from '@better-effect/core';",
      "declare const known: { kind: 'ok'; value: number };",
      'export const inTest = op()(async () => unwrap(known));',
    ),
    filename: 'src/sample.test.ts',
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] valid, an unwrap of another library is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { unwrap } from 'neverthrow-like';",
      'declare const box: { value: number };',
      'export const main = op()(async () => unwrap(box));',
    ),
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] valid, a local function named unwrap is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'function unwrap(value: number): number {',
      '  return value;',
      '}',
      'export const main = op()(async () => unwrap(2));',
    ),
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] option edgeDirs replaces the default: a custom directory is an edge',
    code: lines(
      "import { op, unwrap } from '@better-effect/core';",
      "declare const incoming: { kind: 'ok'; value: number };",
      'export const read = op()(async () => unwrap(incoming));',
    ),
    filename: 'src/gateways/http.ts',
    options: [{ edgeDirs: ['gateways'] }],
  },
];

const invalid: InvalidCase[] = [
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DV-36 @⚑LB-02
  {
    name: '[unwrap-at-edges] unwrap(await use(settle(x))) inside an op body is reported',
    code: lines(
      "import { op, settle, unwrap } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  return unwrap(await use(settle(sub)));',
      '});',
    ),
    errors: [reportAt('unwrapInOp', 4, 10)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] an unwrap in a callback nested inside an op body is reported',
    code: lines(
      "import { op, unwrap } from '@better-effect/core';",
      "declare const results: ReadonlyArray<{ kind: 'ok'; value: number }>;",
      'export const main = op()(async () => {',
      '  const items = results;',
      '  return items.map((r) => unwrap(r));',
      '});',
    ),
    errors: [reportAt('unwrapInOp', 5, 27)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] an aliased unwrap is recognised',
    code: lines(
      "import { op, unwrap as take } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async (ctx) => {',
      '  return take(await ctx.use(sub));',
      '});',
    ),
    errors: [reportAt('unwrapInOp', 4, 10)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DL-16
  {
    name: '[unwrap-at-edges] an unwrap in an airlock callback outside an edge directory is reported',
    code: lines(
      "import { airlock, unwrap } from '@better-effect/core';",
      "declare const ledger: { readonly last: { kind: 'ok'; value: number } };",
      "const guard = airlock({ classify: () => 'defect' });",
      'export const lastValue = guard(async () => {',
      '  return ((r) => unwrap(r))(ledger.last);',
      '});',
    ),
    filename: 'src/clients/payments.ts',
    errors: [reportAt('unwrapInOp', 5, 18)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62
  {
    name: '[unwrap-at-edges] option edgeDirs replaces the default: airlocks no longer is an edge',
    code: lines(
      "import { op, unwrap } from '@better-effect/core';",
      "declare const incoming: { kind: 'ok'; value: number };",
      'export const read = op()(async () => {',
      '  return unwrap(incoming);',
      '});',
    ),
    filename: 'src/airlocks/http.ts',
    options: [{ edgeDirs: ['gateways'] }],
    errors: [reportAt('unwrapInOp', 4, 10)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:none @DL-62 @DV-36
  {
    name: '[unwrap-at-edges] same output in all hosts',
    code: lines(
      "import { op, settle, unwrap } from '@better-effect/core';",
      "const other = op()(async () => 'y');",
      'export const main = op()(async ({ use }) => {',
      '  const v = unwrap(await use(settle(other)));',
      '  return v;',
      '});',
    ),
    errors: [reportAt('unwrapInOp', 4, 13)],
    output: null,
  },
];

const withSuggestion = (
  line: number,
  column: number,
  output: string,
): ReturnType<typeof reportAt> => ({
  ...reportAt('unwrapInOp', line, column),
  suggestions: [{ messageId: 'useUse', output }],
});
const noSuggestion = (line: number, column: number): ReturnType<typeof reportAt> => ({
  ...reportAt('unwrapInOp', line, column),
  suggestions: [],
});

const suggestCases: InvalidCase[] = [
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:suggestion @DL-62 @T-1132
  {
    name: '[unwrap-at-edges] unwrap(await run(x, deps)) in an op with a destructured use offers await use(x)',
    code: lines(
      "import { op, run, unwrap } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  return unwrap(await run(job, { retries: 1 }, { signal: AbortSignal.timeout(5) }));',
      '});',
    ),
    errors: [
      withSuggestion(
        4,
        10,
        lines(
          "import { op, run, unwrap } from '@better-effect/core';",
          'const job = op()(async () => 1);',
          'export const main = op()(async ({ use }) => {',
          '  return await use(job);',
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:suggestion @DL-62 @T-1132
  {
    name: '[unwrap-at-edges] a context parameter reached by member access offers await ctx.use(x)',
    code: lines(
      "import { op, run, unwrap } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export const main = op()(async (ctx) => {',
      '  const v = unwrap(await run(job, {}));',
      '  return v;',
      '});',
    ),
    errors: [
      withSuggestion(
        4,
        13,
        lines(
          "import { op, run, unwrap } from '@better-effect/core';",
          'const job = op()(async () => 1);',
          'export const main = op()(async (ctx) => {',
          '  const v = await ctx.use(job);',
          '  return v;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:suggestion @DL-62 @T-1132
  {
    name: '[unwrap-at-edges] an aliased run is recognised from a nested callback',
    code: lines(
      "import { op, run as exec, unwrap } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  const later = async () => unwrap(await exec(job, {}));',
      '  return later();',
      '});',
    ),
    errors: [
      withSuggestion(
        4,
        29,
        lines(
          "import { op, run as exec, unwrap } from '@better-effect/core';",
          'const job = op()(async () => 1);',
          'export const main = op()(async ({ use }) => {',
          '  const later = async () => await use(job);',
          '  return later();',
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:suggestion @DL-62 @T-1132
  {
    name: '[unwrap-at-edges] other arguments get the report without a suggestion',
    code: lines(
      "import { op, run, unwrap } from '@better-effect/core';",
      "import { run as other } from 'elsewhere';",
      'const job = op()(async () => 1);',
      "declare const known: { kind: 'ok'; value: number };",
      'export const a = op()(async ({ use }) => unwrap(known));',
      'export const b = op()(async ({ use }) => unwrap(run(job, {})));',
      'export const c = op()(async ({ use }) => unwrap(await other(job)));',
      'export const d = op()(async () => unwrap(await run(job, {})));',
    ),
    errors: [noSuggestion(5, 42), noSuggestion(6, 42), noSuggestion(7, 42), noSuggestion(8, 35)],
    output: null,
  },
  // @rule:unwrap-at-edges @phase3 @catalogue:unwrap-at-edges @fix:suggestion @DL-62 @T-1132
  {
    name: '[unwrap-at-edges] an airlock callback outside an edge gets no suggestion',
    code: lines(
      "import { airlock, op, run, unwrap } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      "const guard = airlock({ classify: () => 'defect' });",
      'export const value = guard(async () => unwrap(await run(job, {})));',
    ),
    filename: 'src/clients/x.ts',
    errors: [noSuggestion(4, 40)],
    output: null,
  },
];

runRuleCases(
  'unwrap-at-edges',
  unwrapAtEdgesRule,
  { valid, invalid: [...invalid, ...suggestCases] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('unwrap-at-edges options', () => {
  it('[unwrap-at-edges] accepts no option and a list of edge directories', () => {
    expect(acceptsOptions('unwrap-at-edges', unwrapAtEdgesRule, [])).toBe(true);
    expect(
      acceptsOptions('unwrap-at-edges', unwrapAtEdgesRule, [{ edgeDirs: ['edges', 'airlocks'] }]),
    ).toBe(true);
  });
  it('[unwrap-at-edges] rejects a string, an empty entry and an unknown property', () => {
    expect(acceptsOptions('unwrap-at-edges', unwrapAtEdgesRule, [{ edgeDirs: 'airlocks' }])).toBe(
      false,
    );
    expect(acceptsOptions('unwrap-at-edges', unwrapAtEdgesRule, [{ edgeDirs: [''] }])).toBe(false);
    expect(acceptsOptions('unwrap-at-edges', unwrapAtEdgesRule, [{ other: true }])).toBe(false);
  });
});

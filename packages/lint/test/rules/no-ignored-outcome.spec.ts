import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noIgnoredOutcomeRule } from '../../src/rules/no-ignored-outcome.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const TEST_FILE = 'src/sample.test.ts';
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @DL-62 @T-1137
  {
    name: '[no-ignored-outcome] valid, a stored result handed to unwrap is accepted',
    code: lines(
      "import { op, run, unwrap } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function edge(): Promise<number> {',
      '  const r = await run(job, {});',
      '  return unwrap(r);',
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] valid, results that are branched on kind are accepted',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function viaSwitch(): Promise<number> {',
      '  const r = await run(job, {});',
      '  switch (r.kind) {',
      "    case 'ok':",
      '      return r.value;',
      '    default:',
      '      return 0;',
      '  }',
      '}',
      'export async function viaIf(): Promise<void> {',
      '  const r = await run(job, {});',
      "  if (r.kind !== 'ok') throw r.kind === 'failure' ? r.error : r.kind === 'defect' ? r.defect : r.reason;",
      '}',
      'export async function viaPattern(): Promise<string> {',
      '  const { kind } = await run(job, {});',
      '  return kind;',
      '}',
      'export async function viaIndex(): Promise<string> {',
      '  const r = await run(job, {});',
      "  return r['kind'];",
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] valid, results that are returned, passed on or stored elsewhere are accepted',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare function handle(result: unknown): void;',
      'const job = op()(async () => 1);',
      'const kept: unknown[] = [];',
      'export async function returned() {',
      '  const r = await run(job, {});',
      '  return r;',
      '}',
      'export async function passed(): Promise<void> {',
      '  const r = await run(job, {});',
      '  handle(r);',
      '}',
      'export async function stored(): Promise<void> {',
      '  const r = await run(job, {});',
      '  kept.push({ r });',
      '}',
      'export async function direct() {',
      '  return await run(job, {});',
      '}',
      'export async function inline(): Promise<void> {',
      '  handle(await run(job, {}));',
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-62
  {
    name: '[no-ignored-outcome] valid, an edge helper consumes the result',
    code: lines(
      "import { op, run, unwrap } from '@better-effect/core';",
      "import { expectOk } from '@better-effect/test';",
      'const job = op()(async () => 1);',
      'export async function edge(): Promise<number> {',
      '  return unwrap(await run(job, {}));',
      '}',
      'export async function check(): Promise<void> {',
      '  expectOk(await run(job, {}));',
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-15
  {
    name: '[no-ignored-outcome] valid, a call that is not awaited belongs to no-floating-op',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main() {',
      '  run(job, {});',
      '  const pending = run(job, {});',
      '  return pending;',
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10
  {
    name: '[no-ignored-outcome] valid, a run that is not the core runner is not judged',
    code: lines(
      "import { run } from './runner';",
      'declare function settle(job: unknown): Promise<void>;',
      'export async function main(): Promise<void> {',
      "  await run('job');",
      "  await settle('job');",
      '}',
    ),
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:suggest @QG-10
  {
    name: '[no-ignored-outcome] the suggested output is clean (second pass)',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "import { expectOk } from '@better-effect/test';",
      'const other = op()(async () => 4);',
      'export async function check(): Promise<void> {',
      '  expectOk(await run(other, {}));',
      '  expectOk(await run(other, {}));',
      '}',
    ),
    filename: TEST_FILE,
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @DL-62 @T-1137
  {
    name: '[no-ignored-outcome] a result read only through .ok is reported on the declarator',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare function log(value: unknown): void;',
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  const r = await run(job, {});',
      "  if (r.ok) log('fine');",
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 5, 9)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] an awaited run whose result is dropped is reported',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  await run(job, {});',
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 4, 3)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] a dropped await use(settle(x)) inside an op body is reported',
    code: lines(
      "import { op, settle } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  await use(settle(sub));',
      '});',
    ),
    errors: [reportAt('ignoredOutcome', 4, 3)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10
  {
    name: '[no-ignored-outcome] the same through the context identifier and an aliased settle',
    code: lines(
      "import { op, settle as settled } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async (ctx) => {',
      '  await ctx.use(settled(sub));',
      '});',
    ),
    errors: [reportAt('ignoredOutcome', 4, 3)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] an aliased run is recognised',
    code: lines(
      "import { op, run as exec } from '@better-effect/core';",
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  await exec(job, {});',
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 4, 3)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] a result that is stored and then read without looking at kind is reported on the declarator',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare function log(value: unknown): void;',
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      "  log('start');",
      '  const r = await run(job, {});',
      "  if ('value' in r) log(r.value);",
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 6, 9)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] a stored result that is never read is reported on the declarator',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare function log(value: unknown): void;',
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  const outcome = await run(job, {});',
      "  log('done');",
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 5, 9)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] a destructuring that does not name kind is reported on the declarator',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare function log(value: unknown): void;',
      'const job = op()(async () => 1);',
      'export async function main(): Promise<void> {',
      '  const { value } = await run(job, {});',
      '  log(value);',
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 5, 9)],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:suggest @QG-10 @DL-27 @S-core-12
  {
    name: '[no-ignored-outcome] in a test file with expectOk imported the report carries the suggestion expectOk',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "import { expectOk } from '@better-effect/test';",
      'const job = op()(async () => 1);',
      'export async function check(): Promise<void> {',
      '  expectOk(await run(job, {}));',
      '  await run(job, {});',
      '}',
    ),
    filename: TEST_FILE,
    errors: [
      suggest(reportAt('ignoredOutcome', 6, 3), [
        {
          messageId: 'expectOk',
          output: lines(
            "import { op, run } from '@better-effect/core';",
            "import { expectOk } from '@better-effect/test';",
            'const job = op()(async () => 1);',
            'export async function check(): Promise<void> {',
            '  expectOk(await run(job, {}));',
            '  expectOk(await run(job, {}));',
            '}',
          ),
        },
      ]),
    ],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @S-core-16
  {
    name: '[no-ignored-outcome] in a test file without the expectOk import no suggestion is offered',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'const job = op()(async () => 2);',
      'export async function check(): Promise<void> {',
      '  await run(job, {});',
      '}',
    ),
    filename: TEST_FILE,
    errors: [suggest(reportAt('ignoredOutcome', 4, 3), [])],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @S-core-16
  {
    name: '[no-ignored-outcome] in a test file an unchecked declarator gets no suggestion even with expectOk imported',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "import { expectOk } from '@better-effect/test';",
      'const job = op()(async () => 3);',
      'export async function check(): Promise<void> {',
      '  const r = await run(job, {});',
      '  expectOk(await run(job, {}));',
      '}',
    ),
    filename: TEST_FILE,
    errors: [suggest(reportAt('ignoredOutcome', 5, 9), [])],
    output: null,
  },
  // @rule:no-ignored-outcome @phase3 @catalogue:11 @fix:none @QG-10 @DL-27
  {
    name: '[no-ignored-outcome] same output in all hosts',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      "const task = op()(async () => 'x');",
      'export async function main(deps: object): Promise<void> {',
      '  await run(task, deps);',
      '}',
    ),
    errors: [reportAt('ignoredOutcome', 4, 3)],
    output: null,
  },
];

runRuleCases(
  'no-ignored-outcome',
  noIgnoredOutcomeRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-ignored-outcome options', () => {
  it('[no-ignored-outcome] accepts no options', () => {
    expect(acceptsOptions('no-ignored-outcome', noIgnoredOutcomeRule, [])).toBe(true);
  });
  it('[no-ignored-outcome] rejects any option value, the schema is empty', () => {
    expect(acceptsOptions('no-ignored-outcome', noIgnoredOutcomeRule, [{ strict: true }])).toBe(
      false,
    );
  });
});

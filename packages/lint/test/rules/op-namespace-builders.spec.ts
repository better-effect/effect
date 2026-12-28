import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { lintWith } from '../support/parse.ts';
import { isOpBuild } from '../../src/kit/core-ops.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { checkSignalInLoopsRule } from '../../src/rules/check-signal-in-loops.ts';
import { forwardSignalRule } from '../../src/rules/forward-signal.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { nameYourOpsRule } from '../../src/rules/name-your-ops.ts';
import { noAmbientClockRule } from '../../src/rules/no-ambient-clock.ts';
import { noAmbientDepsRule } from '../../src/rules/no-ambient-deps.ts';
import { noCatchAllInOpRule } from '../../src/rules/no-catch-all-in-op.ts';
import { noDetachedWorkRule } from '../../src/rules/no-detached-work.ts';
import { noDurationStringRule } from '../../src/rules/no-duration-string.ts';
import { noFailWithoutReturnRule } from '../../src/rules/no-fail-without-return.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';
import { noForeignFailRule } from '../../src/rules/no-foreign-fail.ts';
import { noHandRolledCacheRule } from '../../src/rules/no-hand-rolled-cache.ts';
import { noHandleInOpBodyRule } from '../../src/rules/no-handle-in-op-body.ts';
import { noIgnoredOutcomeRule } from '../../src/rules/no-ignored-outcome.ts';
import { noNestedRunRule } from '../../src/rules/no-nested-run.ts';
import { noOrphanPromiseRule } from '../../src/rules/no-orphan-promise.ts';
import { noPlatformDuplicateRule } from '../../src/rules/no-platform-duplicate.ts';
import { noPromiseAllInOpRule } from '../../src/rules/no-promise-all-in-op.ts';
import { noRawLibraryCallRule } from '../../src/rules/no-raw-library-call.ts';
import { noSharedOpStateRule } from '../../src/rules/no-shared-op-state.ts';
import { noSignalSwallowRule } from '../../src/rules/no-signal-swallow.ts';
import { noSuspiciousDurationRule } from '../../src/rules/no-suspicious-duration.ts';
import { noThrowInOpRule } from '../../src/rules/no-throw-in-op.ts';
import { noThrowingParseRule } from '../../src/rules/no-throwing-parse.ts';
import { noUnusedDepsRule } from '../../src/rules/no-unused-deps.ts';
import { noUseInStreamCallbackRule } from '../../src/rules/no-use-in-stream-callback.ts';
import { unwrapAtEdgesRule } from '../../src/rules/unwrap-at-edges.ts';

type Row = readonly [id: string, rule: YagniRule, messageId: string, source: string];

const ROWS: readonly Row[] = [
  ['01', nameYourOpsRule, 'unnamedOp', 'export const main = OP()(async () => 1);'],
  [
    '02',
    noUnusedDepsRule,
    'unusedDep',
    "export const main = OP<{ deps: { db: Db } }>('main')(async () => 1);",
  ],
  [
    '03',
    noHandRolledCacheRule,
    'handRolledCache',
    "export const main = OP()(async () => {\n  const entry = entries.get('a');\n  if (Date.now() - entry.at < 1000) return entry.value;\n  return 1;\n});",
  ],
  [
    '04',
    checkSignalInLoopsRule,
    'loopIgnoresSignal',
    'export const main = OP()(async () => { while (busy()) tick(); });',
  ],
  [
    '05',
    noFailWithoutReturnRule,
    'failNotReturned',
    'export const main = OP()(async ({ fail }) => { fail(new Lost()); });',
  ],
  [
    '06',
    noCatchAllInOpRule,
    'catchAllToFailure',
    'export const main = OP()(async ({ fail }) => { try { await work(); } catch (error) { return fail(new Lost()); } });',
  ],
  ['07', noDetachedWorkRule, 'detachedWork', 'setTimeout(() => { OP()(async () => 1); }, 1);'],
  [
    '08',
    noDurationStringRule,
    'durationString',
    "export const main = OP()(async ({ sleep }) => { await sleep('5s'); });",
  ],
  ['09', noAmbientClockRule, 'ambientClock', 'export const main = OP()(async () => Date.now());'],
  [
    '10',
    noAmbientDepsRule,
    'ambientDep',
    "export const main = OP()(async () => { console.log('a'); });",
  ],
  [
    '11',
    noForeignFailRule,
    'foreignFail',
    'export const main = OP()(async ({ fail, use }) => { await use(OP()(async () => fail(new Lost()))); });',
  ],
  [
    '12',
    noHandleInOpBodyRule,
    'handleInOpBody',
    "import { memo } from '@better-effect/cache';\nexport const main = OP()(async () => memo(load));",
  ],
  [
    '13',
    noIgnoredOutcomeRule,
    'ignoredOutcome',
    "import { settle } from '@better-effect/core';\nexport const main = OP()(async ({ use }) => { await use(settle(sub)); });",
  ],
  [
    '14',
    noNestedRunRule,
    'nestedRun',
    "import { run } from '@better-effect/core';\nexport const main = OP()(async () => { await run(sub); });",
  ],
  [
    '15',
    noPlatformDuplicateRule,
    'platformDuplicate',
    "import { setTimeout } from 'node:timers/promises';\nexport const main = OP()(async () => { await setTimeout(5); });",
  ],
  [
    '16',
    noPromiseAllInOpRule,
    'promiseCombinator',
    'export const main = OP()(async () => Promise.all([first(), second()]));',
  ],
  [
    '17',
    noRawLibraryCallRule,
    'rawLibraryCall',
    "import got from 'got';\nexport const main = OP()(async () => { await got('a'); });",
  ],
  [
    '18',
    noSharedOpStateRule,
    'sharedOpState',
    'let count = 0;\nexport const main = OP()(async () => { count += 1; });',
  ],
  [
    '19',
    noSignalSwallowRule,
    'abortSwallowed',
    'export const main = OP()(async ({ use }) => { try { await use(sub); } catch { tidy(); } });',
  ],
  [
    '20',
    noSuspiciousDurationRule,
    'suspiciousDuration',
    'export const main = OP()(async ({ sleep }) => { await sleep(5); });',
  ],
  [
    '21',
    noThrowInOpRule,
    'throwInOp',
    "export const main = OP()(async () => { throw new Error('a'); });",
  ],
  [
    '22',
    noThrowingParseRule,
    'throwingParse',
    "import { parse } from 'valibot';\nexport const main = OP()(async () => parse(Schema, input));",
  ],
  [
    '23',
    noUseInStreamCallbackRule,
    'useInStreamCallback',
    "import { forEach } from '@better-effect/stream';\nexport const main = OP()(async ({ use }) => forEach(items, async (item) => use(item)));",
  ],
  [
    '24',
    unwrapAtEdgesRule,
    'unwrapInOp',
    "import { unwrap } from '@better-effect/core';\nexport const main = OP()(async () => unwrap(outcome));",
  ],
  [
    '25',
    forwardSignalRule,
    'missingSignal',
    "export const main = OP()(async () => { await fetch('a'); });",
  ],
  [
    '26',
    migrateGenRule,
    'autoOpContext',
    'export const main = OP()(async ({ use, fail }) => use(sub));',
  ],
];

const CORE_IMPORT = "import * as core from '@better-effect/core';";
const FOREIGN_IMPORT = "import * as core from './other';";

const lines = (...rows: readonly string[]): string => rows.join('\n');

const namedForm = (source: string): string =>
  lines("import { op } from '@better-effect/core';", source.replaceAll('OP', 'op'));

const memberForm = (header: string, source: string): string =>
  lines(header, source.replaceAll('OP', 'core.op'));

const reportsOf = (rule: YagniRule, code: string): readonly unknown[] =>
  lintWith(rule, code).map((message) => message.messageId);

describe('op builders through a core namespace', () => {
  for (const [id, rule, messageId, source] of ROWS) {
    it(`[ONB-${id}] ${messageId} is reported once through op and through core.op`, () => {
      expect(reportsOf(rule, namedForm(source))).toStrictEqual([messageId]);
      expect(reportsOf(rule, memberForm(CORE_IMPORT, source))).toStrictEqual([messageId]);
    });

    it(`[ONB-1${id}] [regression] ${messageId} is not reported for a foreign core`, () => {
      expect(reportsOf(rule, memberForm(FOREIGN_IMPORT, source))).toStrictEqual([]);
    });
  }

  it('[ONB-27] [regression] a missing or malformed builder callee is no op build', () => {
    const names = new Map([['op', 'op']]);
    const property = { type: 'Identifier', name: 'op' };
    const object = { type: 'Identifier', name: 'core' };
    const isBuild = (callee: unknown): boolean =>
      isOpBuild({ type: 'CallExpression', callee: { type: 'CallExpression', callee } }, names);
    const malformed: readonly unknown[] = [
      undefined,
      null,
      {},
      { type: 'MemberExpression', computed: false, property },
      { type: 'MemberExpression', computed: false, object, property },
    ];
    expect(isBuild(property)).toBe(true);
    expect(malformed.map(isBuild)).toStrictEqual([false, false, false, false, false]);
  });

  it('[ONB-36] [regression] a computed core member is no builder for name-your-ops', () => {
    const code = lines(CORE_IMPORT, "export const main = core['op']()(async () => 1);");
    expect(reportsOf(nameYourOpsRule, code)).toStrictEqual([]);
  });

  it('[ONB-37] [regression] a type-only core namespace is no builder for name-your-ops', () => {
    const code = lines(
      "import type * as core from '@better-effect/core';",
      'export const main = core.op()(async () => 1);',
    );
    expect(reportsOf(nameYourOpsRule, code)).toStrictEqual([]);
  });
});

runRuleCases(
  'no-floating-op (namespace builders)',
  noFloatingOpRule,
  {
    valid: [
      {
        name: '[ONB-28] [regression] a parameter that shadows the core namespace builds no op',
        code: lines(
          CORE_IMPORT,
          'export function make(core: Tools) {',
          '  core.op()(async ({ use }) => { use(sub); });',
          '}',
        ),
      },
      {
        name: '[ONB-29] [regression] a type-only namespace and a computed member build no op',
        code: lines(
          "import type * as typed from '@better-effect/core';",
          CORE_IMPORT,
          'typed.op()(async ({ use }) => { use(sub); });',
          "core['op']()(async ({ use }) => { use(sub); });",
        ),
      },
    ],
    invalid: [
      {
        name: '[ONB-30] a dropped use call in a core.op body gets an await fix',
        code: lines(
          CORE_IMPORT,
          'export const main = core.op()(async ({ use }) => {',
          '  use(sub);',
          '});',
        ),
        errors: [reportAt('floatingCall', 3, 3)],
        output: lines(
          CORE_IMPORT,
          'export const main = core.op()(async ({ use }) => {',
          '  await use(sub);',
          '});',
        ),
      },
      {
        name: '[ONB-31] a dropped core.settle call in a core.op body is wrapped in use',
        code: lines(
          CORE_IMPORT,
          'export const main = core.op()(async ({ use }) => {',
          '  core.settle(sub);',
          '});',
        ),
        errors: [reportAt('floatingCall', 3, 3)],
        output: lines(
          CORE_IMPORT,
          'export const main = core.op()(async ({ use }) => {',
          '  await use(core.settle(sub));',
          '});',
        ),
      },
      {
        name: '[ONB-32] dropped core.op and core.airlock builds and an unused build are floating ops',
        code: lines(
          CORE_IMPORT,
          'core.op()(async () => 1);',
          'core.airlock({ classify })(async () => 1);',
          'const lost = core.op()(async () => 1);',
        ),
        errors: [
          reportAt('floatingOp', 2, 1),
          reportAt('floatingOp', 3, 1),
          reportAt('floatingOp', 4, 7),
        ],
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-orphan-promise (namespace builders)',
  noOrphanPromiseRule,
  {
    valid: [
      {
        name: '[ONB-33] [regression] typed: a dropped promise in a build of a shadowed core is ignored',
        code: lines(
          CORE_IMPORT,
          'declare function save(): Promise<void>;',
          'export function make(core: { op: () => (body: () => Promise<void>) => number }): void {',
          '  core.op()(async () => { save(); });',
          '}',
        ),
      },
      {
        name: '[ONB-34] [regression] typed: a dropped use call in a core.op body stays with no-floating-op',
        code: lines(
          CORE_IMPORT,
          'const sub = core.op()(async () => 1);',
          'export const main = core.op()(async ({ use }) => {',
          '  use(sub);',
          '});',
        ),
      },
    ],
    invalid: [
      {
        name: '[ONB-35] typed: a dropped promise in a core.op body is reported',
        code: lines(
          CORE_IMPORT,
          'declare function save(): Promise<void>;',
          'export const main = core.op()(async () => {',
          '  save();',
          '});',
        ),
        errors: [reportAt('orphanPromise', 4, 3)],
        output: null,
      },
    ],
  },
  { hosts: ['eslint'], typed: true },
);
